import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { spawnSync } from 'node:child_process'
import { promises as fsp, existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  RESUME_TTL_MS,
  canResumeParts,
  planChunkRanges,
  planPartDownload,
  selectStaleCacheEntries,
} from '../src/server/download-resume.js'
import { createInstaller } from '../src/server/installer.js'

const MB = 1024 * 1024
const hasCurl = spawnSync('curl.exe', ['--version'], { stdio: 'ignore' }).status === 0

function makePatternBuffer(size) {
  const buf = Buffer.alloc(size)
  for (let i = 0; i < size; i += 1) buf[i] = (i * 31 + (i >> 8)) % 251
  return buf
}

async function makeTempDir(t, prefix) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix))
  t.after(async () => {
    await fsp.rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }).catch(() => undefined)
  })
  return dir
}

function createInstallerForTest(tempDir, overrides = {}) {
  const exe = path.join(tempDir, 'app', 'bin', 'tela.exe')
  return createInstaller({
    runOnce: async () => ({ stdout: '' }),
    TELA_EXE: exe,
    TELA_DOWNLOAD_MIRRORS: [],
    TELA_DOWNLOAD_CHUNKS: 4,
    getPort: () => 0,
    getEngineStartPending: () => 0,
    getDetection: () => ({ exe }),
    setInstalledVersionCache: () => {},
    firstExisting: (list) => list.find(Boolean) || '',
    profileDir: () => tempDir,
    engine: { child: null, adopted: false },
    pushState: () => {},
    pushLog: () => {},
    listenerPids: async () => [],
    health: async () => null,
    stopEngine: async () => {},
    probeCache: new Map(),
    realFrameCache: new Map(),
    readConfig: async () => ({ installDir: path.join(tempDir, 'app') }),
    writeConfig: async () => {},
    parseVersion: (s) => String(s || ''),
    detectTela: async () => {},
    latestRelease: async () => ({ tag: 'v0.0.0', assets: [] }),
    hasActiveWork: () => false,
    ...overrides,
  })
}

function startServer(t, handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler)
    server.listen(0, '127.0.0.1', () => {
      t.after(async () => {
        server.closeAllConnections?.()
        await new Promise((r) => server.close(r))
      })
      resolve({ server, port: server.address().port, url: `http://127.0.0.1:${server.address().port}/pkg.zip` })
    })
  })
}

test('planChunkRanges partitions any size into contiguous non-overlapping chunks', () => {
  for (const [total, requested] of [[25, 24], [1000, 6], [100, 3], [1, 24], [5 * MB, 24], [12345, 4]]) {
    const ranges = planChunkRanges(total, requested)
    assert.ok(ranges.length >= 1 && ranges.length <= Math.min(24, total))
    assert.equal(ranges[0].start, 0)
    assert.equal(ranges[ranges.length - 1].end, total - 1)
    let expectedStart = 0
    for (const r of ranges) {
      assert.equal(r.start, expectedStart)
      assert.equal(r.need, r.end - r.start + 1)
      assert.ok(r.need > 0)
      expectedStart = r.end + 1
    }
    assert.equal(expectedStart, total)
  }
  assert.throws(() => planChunkRanges(0, 6))
})

test('canResumeParts enforces asset identity, chunk count, and 24h hard TTL', () => {
  const now = 1_800_000_000_000
  const base = { version: 1, key: 'sha-abc', size: 1000, count: 4, createdAt: now - 1000 }
  const expected = { key: 'sha-abc', total: 1000, count: 4, now }
  assert.equal(canResumeParts(base, expected), true)
  assert.equal(canResumeParts({ ...base, key: 'other-release' }, expected), false)
  assert.equal(canResumeParts({ ...base, size: 999 }, expected), false)
  assert.equal(canResumeParts({ ...base, count: 6 }, expected), false)
  assert.equal(canResumeParts({ ...base, createdAt: now - RESUME_TTL_MS - 1 }, expected), false, 'older than 24h must not resume')
  assert.equal(canResumeParts({ ...base, createdAt: now - RESUME_TTL_MS + 1000 }, expected), true)
  assert.equal(canResumeParts(null, expected), false)
  assert.equal(canResumeParts({}, expected), false)
})

test('planPartDownload skips complete parts, appends partial, and resets oversized parts', () => {
  assert.deepEqual(planPartDownload(100, 199, 100), { complete: true, reset: false, append: false, rangeStart: 100 })
  assert.deepEqual(planPartDownload(100, 199, 30), { complete: false, reset: false, append: true, rangeStart: 130 })
  assert.deepEqual(planPartDownload(100, 199, 0), { complete: false, reset: false, append: false, rangeStart: 100 })
  assert.equal(planPartDownload(100, 199, 250).reset, true)
})

test('selectStaleCacheEntries protects running installs, symlinks, and unknown files', () => {
  const now = 1_800_000_000_000
  const freshMeta = { key: 'k', size: 100, count: 2, createdAt: now - 3600_000 }
  const oldMeta = { key: 'k', size: 100, count: 2, createdAt: now - RESUME_TTL_MS - 1000 }
  const entries = [
    { name: 'fresh.zip.parts', kind: 'dir', mtimeMs: now, meta: freshMeta },
    { name: 'expired.zip.parts', kind: 'dir', mtimeMs: now, meta: oldMeta },
    { name: 'legacy.zip.parts', kind: 'dir', mtimeMs: now, meta: null },
    { name: 'old.zip', kind: 'file', mtimeMs: now - 3600_000 },
    { name: 'active.zip', kind: 'file', mtimeMs: now },
    { name: 'old.7z', kind: 'file', mtimeMs: now - 3600_000 },
    { name: 'extract-old', kind: 'dir', mtimeMs: now - 7200_000 },
    { name: 'ffmpeg-extract', kind: 'dir', mtimeMs: now - 7200_000 },
    { name: 'extract-new', kind: 'dir', mtimeMs: now },
    { name: 'link.zip', kind: 'symlink', mtimeMs: 0 },
    { name: 'notes.txt', kind: 'file', mtimeMs: 0 },
    { name: 'user-data', kind: 'dir', mtimeMs: 0 },
  ]
  const toDelete = selectStaleCacheEntries(entries, { now })
  assert.deepEqual(toDelete.sort(), [
    'expired.zip.parts', 'extract-old', 'ffmpeg-extract', 'legacy.zip.parts', 'old.7z', 'old.zip',
  ].sort())
  assert.deepEqual(selectStaleCacheEntries(entries, { running: true, now }), [])
})

test('real curl resumes partial chunks after cancel and leaves no parts or archive debris on completion', { skip: !hasCurl, timeout: 60000 }, async (t) => {
  const tempDir = await makeTempDir(t, 'dsh-resume-')
  const total = 4 * MB
  const payload = makePatternBuffer(total)
  const ranges = planChunkRanges(total, 4)
  const requestLog = []
  const flow = { dripBytes: 16 * 1024, intervalMs: 50 } // ~320 KB/s per chunk -> slow enough to cancel mid-part

  const srv = await startServer(t, (req, res) => {
    const m = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range || ''))
    if (!m) { res.writeHead(200); res.end(payload); return }
    const start = Number(m[1])
    const end = Math.min(total - 1, m[2] ? Number(m[2]) : total - 1)
    requestLog.push({ start, end })
    if (start > end || start >= total) { res.writeHead(416); res.end(); return }
    const body = payload.subarray(start, end + 1)
    res.writeHead(206, {
      'Content-Type': 'application/octet-stream',
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(body.length),
    })
    if (!flow.dripBytes || body.length <= flow.dripBytes) {
      res.end(body)
      return
    }
    let offset = 0
    const timer = setInterval(() => {
      if (res.destroyed || res.writableEnded) { clearInterval(timer); return }
      res.write(body.subarray(offset, offset + flow.dripBytes))
      offset += flow.dripBytes
      if (offset >= body.length) { clearInterval(timer); res.end() }
    }, flow.intervalMs)
    res.on('close', () => clearInterval(timer))
  })

  const installer = createInstallerForTest(tempDir)
  const target = path.join(tempDir, 'pkg.zip')
  const partsDir = target + '.parts'

  let cancelled = false
  await assert.rejects(
    installer.downloadChunks(srv.url, target, total, () => cancelled, () => {
      // Trigger cancellation once enough bytes are on disk; chunks are still partial.
      if (existsSync(path.join(partsDir, 'part-0'))) cancelled = true
    }, 4, 'release-key-v1'),
    /已取消/,
  )

  assert.equal(existsSync(partsDir), true, 'partial .parts must survive cancellation for resume')
  const meta = JSON.parse(await fsp.readFile(path.join(partsDir, 'meta.json'), 'utf8'))
  assert.equal(meta.key, 'release-key-v1')
  assert.equal(meta.size, total)
  let partialCount = 0
  for (const r of ranges) {
    const p = path.join(partsDir, 'part-' + r.index)
    if (!existsSync(p)) continue
    const sz = (await fsp.stat(p)).size
    assert.ok(sz > 0 && sz < r.need, `part ${r.index} should be partial, got ${sz}/${r.need}`)
    partialCount += 1
  }
  assert.ok(partialCount >= 1, 'at least one chunk was interrupted mid-transfer')

  // Now serve at full local speed and verify resume from non-zero offsets.
  flow.dripBytes = 0
  requestLog.length = 0
  let firstProgress = null
  await installer.downloadChunks(srv.url, target, total, () => false, (percent, received) => {
    if (firstProgress === null) firstProgress = received
  }, 4, 'release-key-v1')

  assert.ok(firstProgress !== null && firstProgress > 0, 'first progress callback already reports resumed bytes on disk')
  const downloaded = await fsp.readFile(target)
  assert.equal(downloaded.length, total)
  assert.equal(Buffer.compare(downloaded, payload), 0, 'reassembled archive must match source byte-for-byte')
  assert.equal(existsSync(partsDir), false, '.parts removed after verified concatenation')

  // Every network range requested in run 2 must start strictly inside a chunk (not at chunk start 0-byte offset).
  assert.ok(requestLog.length >= 1 && requestLog.length <= ranges.length, `expected resumed range requests only, got ${JSON.stringify(requestLog)}`)
  for (const req of requestLog) {
    const owner = ranges.find((r) => req.start >= r.start && req.start <= r.end)
    assert.ok(owner, `request start ${req.start} belongs to an original chunk`)
    assert.ok(req.start > owner.start, `resumed request must start after original chunk start (${req.start} > ${owner.start})`)
    assert.equal(req.end, owner.end)
  }
})

test('mismatched asset key in .parts discards stale chunks and downloads fresh', { skip: !hasCurl, timeout: 30000 }, async (t) => {
  const tempDir = await makeTempDir(t, 'dsh-resume-key-')
  const total = 256 * 1024
  const payload = makePatternBuffer(total)
  const srv = await startServer(t, (req, res) => {
    const m = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range || ''))
    const start = m ? Number(m[1]) : 0
    const end = m && m[2] ? Math.min(total - 1, Number(m[2])) : total - 1
    res.writeHead(206, { 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${total}` })
    res.end(payload.subarray(start, end + 1))
  })
  const installer = createInstallerForTest(tempDir)
  const target = path.join(tempDir, 'pkg.zip')
  const partsDir = target + '.parts'
  await fsp.mkdir(partsDir, { recursive: true })
  await fsp.writeFile(path.join(partsDir, 'part-0'), payload.subarray(0, 50 * 1024))
  await fsp.writeFile(path.join(partsDir, 'meta.json'), JSON.stringify({
    version: 1, key: 'OLD-VERSION', size: total, count: 4, createdAt: Date.now(),
  }))

  await installer.downloadChunks(srv.url, target, total, () => false, () => {}, 4, 'NEW-VERSION')
  const out = await fsp.readFile(target)
  assert.equal(Buffer.compare(out, payload), 0)
})

test('non-Range server responses never pass chunk checks and oversized parts self-heal on next run', { skip: !hasCurl, timeout: 60000 }, async (t) => {
  const tempDir = await makeTempDir(t, 'dsh-resume-200-')
  const total = 512 * 1024
  const payload = makePatternBuffer(total)
  let respectRange = false
  const srv = await startServer(t, (req, res) => {
    const m = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range || ''))
    if (!respectRange || !m) {
      res.writeHead(200, { 'Content-Length': String(payload.length) })
      res.end(payload)
      return
    }
    const start = Number(m[1])
    const end = m[2] ? Math.min(total - 1, Number(m[2])) : total - 1
    res.writeHead(206, { 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${total}` })
    res.end(payload.subarray(start, end + 1))
  })
  const installer = createInstallerForTest(tempDir)
  const target = path.join(tempDir, 'pkg.zip')
  const partsDir = target + '.parts'

  // Speed up retries by letting curl fail fast on size mismatch? Outer retry delay is 800ms x 2; still <5s.
  await assert.rejects(
    installer.downloadChunks(srv.url, target, total, () => false, () => {}, 4, 'v1'),
  )
  assert.equal(existsSync(target), false, 'concatenated archive must never be produced from bad chunks')

  // Leave whatever oversized parts exist on disk; next valid run must detect and reset them.
  respectRange = true
  await installer.downloadChunks(srv.url, target, total, () => false, () => {}, 4, 'v1')
  const out = await fsp.readFile(target)
  assert.equal(Buffer.compare(out, payload), 0)
  assert.equal(existsSync(partsDir), false)
})

test('installTela deletes the downloaded zip after both successful install and SHA-256 failure', { skip: !hasCurl, timeout: 60000 }, async (t) => {
  const crypto = await import('node:crypto')
  const tempDir = await makeTempDir(t, 'dsh-install-clean-')
  const installDir = path.join(tempDir, 'app')
  await fsp.mkdir(path.join(installDir, 'bin'), { recursive: true })
  const exe = path.join(installDir, 'bin', 'tela.exe')
  await fsp.writeFile(exe, 'old-exe')

  // Build a real zip-free fake archive payload and serve it with byte ranges.
  const total = 512 * 1024
  const payload = makePatternBuffer(total)
  const sha256 = crypto.createHash('sha256').update(payload).digest('hex')
  const srv = await startServer(t, (req, res) => {
    const m = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range || ''))
    const start = m ? Number(m[1]) : 0
    const end = m && m[2] ? Math.min(total - 1, Number(m[2])) : total - 1
    res.writeHead(206, { 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${total}` })
    res.end(payload.subarray(start, end + 1))
  })

  const runOnceStub = async (cmd, args) => {
    if (cmd === 'nvidia-smi') return { stdout: '590.00' }
    const cmdText = Array.isArray(args) ? args.join(' ') : ''
    if (cmdText.includes('Expand-Archive')) {
      const m = /-DestinationPath '([^']+)'/.exec(cmdText)
      const dest = m && m[1]
      await fsp.mkdir(path.join(dest, 'bin'), { recursive: true })
      await fsp.writeFile(path.join(dest, 'bin', 'tela.exe'), 'fake-tela-binary')
      return { stdout: '' }
    }
    if (Array.isArray(args) && args[0] === '--version') return { stdout: 'sfumato tela 0.6.3 (abi v5)' }
    return { stdout: '' }
  }

  const makeRunner = (digest) => createInstallerForTest(tempDir, {
    getDetection: () => ({ exe, doctor: { media: { ffmpeg: true, ffprobe: true } } }),
    runOnce: runOnceStub,
    firstExisting: (list) => list.find((p) => existsSync(p)) || '',
    parseVersion: (s) => (String(s).match(/(\d+\.\d+\.\d+)/) || [])[1] || '',
    latestRelease: async () => ({
      tag: 'v0.6.3',
      assets: [{ name: 'tela-windows-x86_64-cu134.zip', url: srv.url, size: total, digest }],
    }),
  })

  const okRunner = makeRunner('sha256:' + sha256)
  const ok = await okRunner.installTela(installDir)
  assert.equal(ok.ok, true)
  const installRoot = path.join(tempDir, 'tela-install')
  assert.deepEqual(await fsp.readdir(installRoot), [], 'tela-install has no leftover zip, .parts, or extract dir after success')

  const badRunner = makeRunner('sha256:' + '0'.repeat(64))
  await assert.rejects(badRunner.installTela(installDir), /SHA-256/)
  assert.deepEqual(await fsp.readdir(installRoot), [], 'tela-install cleaned up after SHA-256 failure too')
})

test('cleanupInstallCache deletes expired parts, old archives, and stale staging dirs but keeps fresh or user files', async (t) => {
  const tempDir = await makeTempDir(t, 'dsh-cache-clean-')
  const cacheDir = path.join(tempDir, 'tela-install')
  await fsp.mkdir(cacheDir, { recursive: true })
  const now = Date.now()
  const setAge = async (p, ageMs) => {
    const d = new Date(now - ageMs)
    await fsp.utimes(p, d, d)
  }

  const makeParts = async (name, ageMs, withMeta = true) => {
    const dir = path.join(cacheDir, name)
    await fsp.mkdir(dir)
    await fsp.writeFile(path.join(dir, 'part-0'), 'partial')
    if (withMeta) {
      await fsp.writeFile(path.join(dir, 'meta.json'), JSON.stringify({
        version: 1, key: 'k', size: 1024, count: 1, createdAt: now - ageMs,
      }))
    }
  }
  await makeParts('fresh.zip.parts', 3600_000)
  await makeParts('expired.zip.parts', RESUME_TTL_MS + 1000)
  await makeParts('orphan.zip.parts', 1000, false)

  await fsp.writeFile(path.join(cacheDir, 'old.zip'), 'old')
  await setAge(path.join(cacheDir, 'old.zip'), 3600_000)
  await fsp.writeFile(path.join(cacheDir, 'active.zip'), 'new')
  await fsp.writeFile(path.join(cacheDir, 'old.7z'), 'old7z')
  await setAge(path.join(cacheDir, 'old.7z'), 3600_000)

  await fsp.mkdir(path.join(cacheDir, 'extract-old'))
  await setAge(path.join(cacheDir, 'extract-old'), 2 * 3600_000)
  await fsp.mkdir(path.join(cacheDir, 'extract-new'))

  await fsp.writeFile(path.join(cacheDir, 'user-notes.txt'), 'keep me')
  await fsp.mkdir(path.join(cacheDir, 'user-folder'))

  const installer = createInstallerForTest(tempDir)
  const res = await installer.cleanupInstallCache({ force: true })
  assert.equal(res.cleaned, 5)

  assert.equal(existsSync(path.join(cacheDir, 'fresh.zip.parts')), true)
  assert.equal(existsSync(path.join(cacheDir, 'expired.zip.parts')), false)
  assert.equal(existsSync(path.join(cacheDir, 'orphan.zip.parts')), false)
  assert.equal(existsSync(path.join(cacheDir, 'old.zip')), false)
  assert.equal(existsSync(path.join(cacheDir, 'active.zip')), true)
  assert.equal(existsSync(path.join(cacheDir, 'old.7z')), false)
  assert.equal(existsSync(path.join(cacheDir, 'extract-old')), false)
  assert.equal(existsSync(path.join(cacheDir, 'extract-new')), true)
  assert.equal(existsSync(path.join(cacheDir, 'user-notes.txt')), true)
  assert.equal(existsSync(path.join(cacheDir, 'user-folder')), true)

  // While an installer is running, nothing may be swept.
  await setAge(path.join(cacheDir, 'active.zip'), 3600_000)
  installer.telaInstall.running = true
  const skipped = await installer.cleanupInstallCache({ force: true })
  assert.equal(skipped.cleaned, 0)
  assert.equal(existsSync(path.join(cacheDir, 'active.zip')), true)
  installer.telaInstall.running = false
})
