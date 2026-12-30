// Windows folder picker, chunked curl downloader, and one-click ffmpeg / tela installers.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, promises as fsp } from 'node:fs'
import path from 'node:path'
import { createDownloadSpeedTracker } from './download-speed.js'

export function parseSemverParts(input) {
  const clean = String(input || '').trim().replace(/^v/i, '')
  const match = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?/.exec(clean)
  if (!match) return null
  return {
    major: Number(match[1]) || 0,
    minor: Number(match[2]) || 0,
    patch: Number(match[3]) || 0,
    pre: match[4] || '',
  }
}

export function comparePrerelease(a, b) {
  if (a === b) return 0
  if (!a) return 1
  if (!b) return -1
  const pa = a.split('.')
  const pb = b.split('.')
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    if (i >= pa.length) return -1
    if (i >= pb.length) return 1
    const sa = pa[i]
    const sb = pb[i]
    if (sa === sb) continue
    const na = /^\d+$/.test(sa)
    const nb = /^\d+$/.test(sb)
    if (na && nb) return Number(sa) < Number(sb) ? -1 : 1
    if (na) return -1
    if (nb) return 1
    return sa < sb ? -1 : 1
  }
  return 0
}

export function compareVersions(a, b) {
  const pa = parseSemverParts(a)
  const pb = parseSemverParts(b)
  if (!pa || !pb) return null
  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1
  return comparePrerelease(pa.pre, pb.pre)
}

export function createInstaller({
  runOnce,
  TELA_EXE,
  TELA_DOWNLOAD_MIRRORS,
  TELA_DOWNLOAD_CHUNKS,
  getPort,
  getEngineStartPending,
  getDetection,
  setInstalledVersionCache,
  firstExisting,
  profileDir,
  engine,
  pushState,
  pushLog,
  listenerPids,
  health,
  stopEngine,
  probeCache,
  realFrameCache,
  readConfig,
  writeConfig,
  parseVersion,
  detectTela,
  latestRelease,
  hasActiveWork,
}) {
  // ---------------------------------------------------------------------------
  // One-click tela install (Windows)
  // ---------------------------------------------------------------------------

  async function pickFolder(description = '选择文件夹') {
    const safeDescription = String(description || '选择文件夹').replace(/'/g, "''")
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
      "$d.Description = '" + safeDescription + "'",
      "if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }",
    ].join('; ')
    try {
      const { stdout } = await runOnce('powershell.exe', ['-NoProfile', '-STA', '-Command', script], { timeout: 300000 })
      return String(stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || ''
    } catch {
      return ''
    }
  }

  const LAST_PICK_DIR_FILE = 'tela-last-pick-dir.txt'

  function lastPickDirPath() {
    const dir = profileDir()
    return dir ? path.join(dir, LAST_PICK_DIR_FILE) : ''
  }

  async function readLastPickDir() {
    const target = lastPickDirPath()
    if (!target) return ''
    try {
      const value = String(await fsp.readFile(target, 'utf8')).trim().split(/\r?\n/).filter(Boolean).pop() || ''
      if (!value) return ''
      const stats = await fsp.stat(value)
      return stats.isDirectory() ? value : ''
    } catch {
      return ''
    }
  }

  async function rememberLastPickDir(value) {
    const target = lastPickDirPath()
    const dir = String(value || '').trim()
    if (!target || !dir) return
    try {
      await fsp.mkdir(path.dirname(target), { recursive: true })
      await fsp.writeFile(target, dir, 'utf8')
    } catch {
      // The dialog must still work if remembering the folder fails.
    }
  }

  async function findFileInTree(dir, fileName, depth = 0) {
    if (depth > 5) return ''
    let entries = []
    try { entries = await fsp.readdir(dir, { withFileTypes: true }) } catch { return '' }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isFile() && entry.name.toLowerCase() === fileName.toLowerCase()) return full
      if (entry.isDirectory()) {
        const hit = await findFileInTree(full, fileName, depth + 1)
        if (hit) return hit
      }
    }
    return ''
  }

  async function detectCudaTag() {
    try {
      const { stdout } = await runOnce('nvidia-smi', ['--query-gpu=driver_version', '--format=csv,noheader'], { timeout: 8000 })
      const major = Number(String(stdout).trim().split('.')[0]) || 0
      return major >= 580 ? 'cu134' : 'cu128'
    } catch {
      return 'cu128'
    }
  }

  const telaInstall = {
    running: false, stage: '', percent: 0, received: 0, total: 0, speedBps: 0,
    asset: '', version: '', error: '', cancel: false, finishedAt: 0,
  }
  const telaSpeedTracker = createDownloadSpeedTracker()

  const FFMPEG_SOURCES = [
    { url: 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.7z', kind: '7z' },
    { url: 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip', kind: 'zip' },
    { url: 'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip', kind: 'zip' },
  ]

  const ffmpegInstall = {
    running: false, stage: '', percent: 0, received: 0, total: 0, speedBps: 0,
    error: '', cancel: false, finishedAt: 0,
  }
  const ffmpegSpeedTracker = createDownloadSpeedTracker()

  async function archiveSize(url) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'dsh-tela', Range: 'bytes=0-0' },
        signal: AbortSignal.timeout(30000),
      })
      const range = res.headers.get('content-range') || ''
      try { await res.body?.cancel?.() } catch { /* ignore */ }
      if (res.status !== 206) return 0
      return Number((range.split('/')[1] || '').trim()) || 0
    } catch {
      return 0
    }
  }

  const CHUNK_STALL_MS = 30000
  const CHUNK_ATTEMPTS = 3

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }

  function spawnCurlPart(url, start, end, out) {
    return spawn('curl.exe', [
      '-sS', '-L', '--fail', '--retry', '3', '--retry-delay', '2',
      '--connect-timeout', '15', '--speed-limit', '1000', '--speed-time', '60',
      '--max-time', '600',
      '-r', start + '-' + end, '-o', out, url,
    ], { windowsHide: true, stdio: 'ignore' })
  }

  async function runCurlChunkOnce(url, start, end, out, need, cancelCheck) {
    await fsp.rm(out, { force: true }).catch(() => undefined)
    return await new Promise((resolve, reject) => {
      const child = spawnCurlPart(url, start, end, out)
      let settled = false
      let lastSize = 0
      let lastChange = Date.now()
      const settle = (error) => {
        if (settled) return
        settled = true
        if (!error) return resolve()
        try { child.kill() } catch { /* ignore */ }
        let done = false
        const finish = () => {
          if (done) return
          done = true
          reject(error)
        }
        child.once('exit', finish)
        setTimeout(finish, 2000)
      }
      child.on('error', (error) => settle(error))
      child.on('exit', async (code) => {
        if (settled) return
        let size = 0
        try { size = (await fsp.stat(out)).size } catch { /* ignore */ }
        if (code === 0 && size === need) {
          settled = true
          resolve()
        } else {
          settled = true
          reject(new Error('分块下载失败'))
        }
      })
      ;(async () => {
        while (!settled) {
          await delay(1000)
          if (settled) break
          if (cancelCheck()) {
            settle(new Error('已取消'))
            break
          }
          let size = 0
          try { size = (await fsp.stat(out)).size } catch { /* not created yet */ }
          if (size !== lastSize) {
            lastSize = size
            lastChange = Date.now()
          } else if (Date.now() - lastChange > CHUNK_STALL_MS) {
            settle(new Error('分块下载超时'))
            break
          }
        }
      })()
    })
  }

  async function downloadChunkWithRetry(url, start, end, out, need, cancelCheck) {
    let lastError = null
    for (let attempt = 0; attempt < CHUNK_ATTEMPTS; attempt += 1) {
      if (cancelCheck()) throw new Error('已取消')
      try {
        await runCurlChunkOnce(url, start, end, out, need, cancelCheck)
        return
      } catch (error) {
        lastError = error
        const message = String((error && error.message) || '')
        if (cancelCheck() || message === '已取消') throw new Error('已取消')
        await delay(800)
      }
    }
    throw lastError || new Error('分块下载失败')
  }

  async function downloadChunks(url, target, total, cancelCheck, onProgress, requestedCount = 6) {
    const count = Math.max(1, Math.min(24, Math.floor(Number(requestedCount) || 6)))
    const size = Math.ceil(total / count)
    const partsDir = target + '.parts'
    await fsp.rm(partsDir, { recursive: true, force: true })
    await fsp.mkdir(partsDir, { recursive: true })
    const parts = []
    const tasks = []
    try {
      for (let i = 0; i < count; i += 1) {
        const start = i * size
        const end = Math.min(total - 1, (i + 1) * size - 1)
        const out = path.join(partsDir, 'part-' + i)
        parts.push(out)
        tasks.push(downloadChunkWithRetry(url, start, end, out, end - start + 1, cancelCheck))
      }
      let settled = false
      const all = Promise.allSettled(tasks).then((results) => {
        settled = true
        return results
      })
      while (!settled) {
        let got = 0
        for (const part of parts) {
          try { got += (await fsp.stat(part)).size } catch { /* not created yet */ }
        }
        onProgress(total ? Math.min(100, Math.round(got * 100 / total)) : 0, got)
        await Promise.race([all, delay(500)])
      }
      const results = await all
      if (cancelCheck()) throw new Error('已取消')
      const failed = results.find((result) => result.status === 'rejected')
      if (failed) {
        throw new Error(String((failed.reason && failed.reason.message) || '分块下载失败'))
      }
      const sink = createWriteStream(target)
      try {
        for (const part of parts) {
          await new Promise((resolve, reject) => {
            const source = createReadStream(part)
            source.on('error', reject)
            source.on('end', resolve)
            source.pipe(sink, { end: false })
          })
        }
      } finally {
        await new Promise((resolve) => sink.end(() => resolve()))
      }
      const stats = await fsp.stat(target)
      if (total && stats.size !== total) throw new Error('下载大小不对')
    } finally {
      await fsp.rm(partsDir, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  async function downloadStream(url, target, cancelCheck, onProgress) {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'dsh-tela' },
      signal: AbortSignal.timeout(30 * 60 * 1000),
    })
    if (!res.ok || !res.body) throw new Error('HTTP ' + res.status)
    const total = Number(res.headers.get('content-length')) || 0
    const reader = res.body.getReader()
    const file = createWriteStream(target)
    let got = 0
    try {
      for (;;) {
        if (cancelCheck()) throw new Error('已取消')
        const { done, value } = await reader.read()
        if (done) break
        got += value.length
        await new Promise((resolve, reject) => {
          file.write(value, (error) => (error ? reject(error) : resolve()))
        })
        onProgress(total ? Math.min(100, Math.round(got * 100 / total)) : 0, got, total)
      }
    } finally {
      await new Promise((resolve) => file.end(() => resolve()))
    }
  }

  async function sha256File(file) {
    const hash = createHash('sha256')
    await new Promise((resolve, reject) => {
      const source = createReadStream(file)
      source.on('error', reject)
      source.on('data', (chunk) => hash.update(chunk))
      source.on('end', resolve)
    })
    return hash.digest('hex')
  }

  async function installFfmpeg() {
    if (ffmpegInstall.running) throw Object.assign(new Error('正在安装 ffmpeg，请稍等'), { status: 409 })
    const exe = getDetection().exe || TELA_EXE
    if (!exe) throw Object.assign(new Error('请先安装 tela'), { status: 400 })
    const installBase = path.dirname(path.dirname(exe))
    const binDir = path.join(installBase, 'bin')
    const cacheDir = path.join(path.dirname(installBase), 'tela-install')
    const extractDir = path.join(cacheDir, 'ffmpeg-extract')
    ffmpegInstall.running = true
    ffmpegInstall.stage = '下载 ffmpeg'
    ffmpegInstall.percent = 0
    ffmpegInstall.received = 0
    ffmpegInstall.total = 0
    ffmpegInstall.speedBps = 0
    ffmpegSpeedTracker.reset()
    ffmpegInstall.error = ''
    ffmpegInstall.cancel = false
    ffmpegInstall.finishedAt = 0
    pushState(true)
    let lastError = null
    try {
      await fsp.mkdir(cacheDir, { recursive: true })
      let installed = false
      for (const source of FFMPEG_SOURCES) {
        if (ffmpegInstall.cancel) throw new Error('已取消')
        const archivePath = path.join(cacheDir, source.url.split('/').pop())
        try {
          pushLog('[ffmpeg] downloading ' + source.url)
          ffmpegInstall.stage = '下载 ffmpeg'
          ffmpegInstall.percent = 0
          ffmpegInstall.received = 0
          ffmpegInstall.speedBps = 0
          ffmpegSpeedTracker.reset()
          pushState(true)
          const total = await archiveSize(source.url)
          const onProgress = (percent, received, totalSize) => {
            ffmpegInstall.percent = percent
            ffmpegInstall.received = received
            ffmpegInstall.speedBps = ffmpegSpeedTracker.sample(received)
            if (totalSize) ffmpegInstall.total = totalSize
            pushState()
          }
          if (total > 0) {
            ffmpegInstall.total = total
            try {
              await downloadChunks(source.url, archivePath, total, () => ffmpegInstall.cancel, onProgress)
            } catch (error) {
              if (String((error && error.message) || '') === '已取消') throw error
              pushLog('[ffmpeg] chunked download failed: ' + String((error && error.message) || error))
              await downloadStream(source.url, archivePath, () => ffmpegInstall.cancel, onProgress)
            }
          } else {
            await downloadStream(source.url, archivePath, () => ffmpegInstall.cancel, onProgress)
          }
          if (ffmpegInstall.cancel) throw new Error('已取消')
          pushLog('[ffmpeg] downloaded -> ' + archivePath)
          ffmpegInstall.stage = '解压 ffmpeg'
          ffmpegInstall.speedBps = 0
          ffmpegInstall.percent = 100
          pushState(true)
          await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => undefined)
          await fsp.mkdir(extractDir, { recursive: true })
          let extracted = false
          if (source.kind === '7z') {
            try {
              await runOnce('tar.exe', ['-xf', archivePath, '-C', extractDir], { timeout: 10 * 60 * 1000 })
              extracted = true
            } catch (error) {
              pushLog('[ffmpeg] tar extract failed: ' + String((error && error.message) || error))
            }
          }
          if (!extracted) {
            await runOnce('powershell.exe', ['-NoProfile', '-Command',
              "Expand-Archive -LiteralPath '" + archivePath.replace(/'/g, "''") + "' -DestinationPath '" + extractDir.replace(/'/g, "''") + "' -Force",
            ], { timeout: 10 * 60 * 1000 })
            extracted = true
          }
          if (ffmpegInstall.cancel) throw new Error('已取消')
          const ffmpeg = await findFileInTree(extractDir, 'ffmpeg.exe')
          const ffprobe = await findFileInTree(extractDir, 'ffprobe.exe')
          if (!ffmpeg || !ffprobe) throw new Error('下载包里没有找到 ffmpeg.exe / ffprobe.exe')
          ffmpegInstall.stage = '安装 ffmpeg'
          pushState(true)
          await fsp.mkdir(binDir, { recursive: true })
          await fsp.copyFile(ffmpeg, path.join(binDir, 'ffmpeg.exe'))
          await fsp.copyFile(ffprobe, path.join(binDir, 'ffprobe.exe'))
          await runOnce(path.join(binDir, 'ffmpeg.exe'), ['-version'], { timeout: 20000 })
          await runOnce(path.join(binDir, 'ffprobe.exe'), ['-version'], { timeout: 20000 })
          await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => undefined)
          installed = true
          break
        } catch (error) {
          const message = String((error && error.message) || error)
          if (message === '已取消') throw error
          lastError = message
          pushLog('[ffmpeg] source failed (' + source.url + '): ' + message)
        }
      }
      if (!installed) throw new Error('下载 ffmpeg 失败：' + String(lastError || '没有可用的下载源'))
      ffmpegInstall.stage = '完成'
      ffmpegInstall.percent = 100
      ffmpegInstall.finishedAt = Date.now()
      pushLog('[ffmpeg] installed -> ' + binDir)
      return { ok: true, dir: binDir }
    } catch (error) {
      const message = String((error && error.message) || error)
      if (message === '已取消') {
        ffmpegInstall.stage = '已取消'
        ffmpegInstall.error = ''
      } else {
        ffmpegInstall.stage = '出错'
        ffmpegInstall.error = message
      }
      throw error
    } finally {
      ffmpegInstall.running = false
      ffmpegInstall.speedBps = 0
      pushState(true)
    }
  }
  // Mirrors are tried first when GitHub's API supplied a SHA-256 digest for the
  // file; GitHub remains the fallback. A mirror can never make a different
  // archive eligible for extraction.
  function telaDownloadSources(asset) {
    const url = String((asset && asset.url) || '')
    const match = /^sha256:([0-9a-f]{64})$/i.exec(String((asset && asset.digest) || '').trim())
    const sha256 = match ? match[1].toLowerCase() : ''
    const sources = []
    if (sha256 && /^https:\/\/github\.com\//i.test(url)) {
      for (const prefix of TELA_DOWNLOAD_MIRRORS) {
        sources.push({ label: new URL(prefix).hostname, url: prefix + url })
      }
    }
    sources.push({ label: 'GitHub', url })
    return { sources, sha256 }
  }

  async function resolveTelaInstallDir(requestedDir) {
    const explicit = String(requestedDir || '').trim()
    if (explicit) return explicit
    const config = await readConfig().catch(() => ({}))
    const exe = getDetection().exe || config.exe || ''
    if (exe) {
      const exeDir = path.dirname(exe)
      if (path.basename(exeDir).toLowerCase() === 'bin') return path.dirname(exeDir)
      return exeDir
    }
    return String(config.installDir || '').trim()
  }

  async function waitEngineExit(child, wasAdopted, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs
    if (child && child.exitCode === null && child.signalCode === null) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          cleanup()
          reject(new Error('旧引擎进程未能在规定时间内退出，请先手动停止后再更新'))
        }, Math.max(500, deadline - Date.now()))
        const onDone = () => {
          cleanup()
          resolve()
        }
        const cleanup = () => {
          clearTimeout(timer)
          if (typeof child.off === 'function') {
            child.off('exit', onDone)
            child.off('close', onDone)
          } else {
            child.removeListener('exit', onDone)
            child.removeListener('close', onDone)
          }
        }
        child.once('exit', onDone)
        child.once('close', onDone)
        if (child.exitCode !== null || child.signalCode !== null) onDone()
      })
    }
    if (wasAdopted) {
      let sawNetstatError = false
      while (Date.now() < deadline) {
        const pids = await listenerPids(getPort()).catch(() => null)
        if (Array.isArray(pids) && pids.length === 0) return
        if (pids === null) sawNetstatError = true
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
      throw new Error(sawNetstatError
        ? '无法确认旧引擎端口是否已释放（netstat 检查失败），请先手动停止后再更新'
        : '旧引擎端口仍未释放，请先手动停止后再更新')
    }
  }

  async function copyTreeWithRetry(srcRoot, destRoot, attempts = 5) {
    let lastError = null
    for (let i = 0; i < attempts; i++) {
      try {
        await fsp.mkdir(destRoot, { recursive: true })
        await fsp.cp(srcRoot, destRoot, { recursive: true, force: true })
        return
      } catch (error) {
        lastError = error
        if (i < attempts - 1) await new Promise((resolve) => setTimeout(resolve, 500 * (i + 1)))
      }
    }
    throw lastError
  }

  async function installTela(requestedDir) {
    if (telaInstall.running) throw Object.assign(new Error('已经在安装或更新了，请稍等'), { status: 409 })
    if (hasActiveWork()) {
      throw Object.assign(new Error('当前有任务正在执行或排队，请等任务完成后再安装或更新 tela'), { status: 409 })
    }
    if (getEngineStartPending() > 0) {
      throw Object.assign(new Error('引擎正在启动中，请稍后再安装或更新 tela'), { status: 409 })
    }
    // Claim the lock synchronously before any await so concurrent install/start
    // or job requests cannot slip through.
    telaInstall.running = true
    telaInstall.stage = '准备中'
    telaInstall.percent = 0
    telaInstall.received = 0
    telaInstall.total = 0
    telaInstall.speedBps = 0
    telaSpeedTracker.reset()
    telaInstall.asset = ''
    telaInstall.version = ''
    telaInstall.error = ''
    telaInstall.cancel = false
    telaInstall.finishedAt = 0
    let stageDir = ''
    let enteredDownload = false
    let copyStarted = false
    pushState(true)
    try {
      const outDir = await resolveTelaInstallDir(requestedDir)
      if (!outDir) throw Object.assign(new Error('请先选择安装目录（建议选空间大的盘，比如 D 盘）'), { status: 400 })
      const config = await readConfig().catch(() => ({}))
      const prevExe = getDetection().exe || config.exe || ''
      const release = await latestRelease()
      const cuda = await detectCudaTag()
      const assets = release.assets || []
      const isWin = (asset) => /windows/i.test(asset.name) && /x86_64/i.test(asset.name) && /\.zip$/i.test(asset.name)
      const asset = assets.find((item) => isWin(item) && item.name.toLowerCase().includes(cuda))
        || assets.find((item) => isWin(item) && !/cu1\d\d/i.test(item.name))
        || assets.find(isWin)
      if (!asset) throw new Error('发布页里没有找到 Windows 的压缩包')
      if (telaInstall.cancel) throw new Error('已取消')
      // Keep the download next to where the program goes, never on C just because
      // the default profile lives there.
      const installRoot = path.join(path.dirname(outDir), 'tela-install')
      const zipPath = path.join(installRoot, asset.name)
      stageDir = path.join(installRoot, 'extract-' + Date.now())
      enteredDownload = true
      telaInstall.stage = '下载中'
      telaInstall.total = asset.size || 0
      telaInstall.asset = asset.name
      pushLog('[tela] downloading ' + asset.name + ' (' + Math.round((asset.size || 0) / 1048576) + ' MB)')
      pushState(true)
      await fsp.mkdir(installRoot, { recursive: true })
      const { sources, sha256 } = telaDownloadSources(asset)
      const failures = []
      let downloaded = false
      const cached = await fsp.stat(zipPath).catch(() => null)
      if (cached) {
        let cachedOk = false
        if (cached.size === (asset.size || 0) && sha256) {
          const cachedHash = await sha256File(zipPath).catch(() => '')
          cachedOk = cachedHash === sha256
        }
        if (cachedOk) {
          downloaded = true
          telaInstall.percent = 100
          telaInstall.received = asset.size || cached.size
          telaInstall.total = asset.size || cached.size
          pushLog('[tela] using verified cached archive -> ' + zipPath)
          pushState(true)
        } else {
          await fsp.rm(zipPath, { force: true }).catch(() => undefined)
        }
      }
      let lastPush = 0
      const onProgress = (percent, received) => {
        telaInstall.percent = percent
        telaInstall.received = received
        telaInstall.speedBps = telaSpeedTracker.sample(received)
        const now = Date.now()
        if (now - lastPush > 800) { lastPush = now; pushState() }
      }
      for (let attempt = 0; !downloaded && attempt < sources.length; attempt++) {
        const source = sources[attempt]
        telaInstall.stage = attempt > 0 ? '下载中（备用镜像）' : '下载中'
        pushLog('[tela] source: ' + source.label + ' ' + source.url)
        telaInstall.received = 0
        telaInstall.percent = 0
        telaInstall.speedBps = 0
        telaSpeedTracker.reset()
        pushState(true)
        try {
          await downloadChunks(
            source.url, zipPath, asset.size || 0, () => telaInstall.cancel,
            onProgress, TELA_DOWNLOAD_CHUNKS,
          )
          if (telaInstall.cancel) throw new Error('已取消')
          if (sha256) {
            const actual = await sha256File(zipPath)
            if (actual !== sha256) throw new Error('SHA-256 校验失败')
          }
          telaInstall.percent = 100
          telaInstall.received = asset.size || 0
          pushState(true)
          pushLog('[tela] downloaded from ' + source.label + ' -> ' + zipPath)
          downloaded = true
        } catch (error) {
          await fsp.rm(zipPath, { force: true }).catch(() => undefined)
          if (telaInstall.cancel) throw new Error('已取消')
          const message = String((error && error.message) || error)
          failures.push(source.label + '：' + message)
          pushLog('[tela] source failed (' + source.label + '): ' + message)
          if (attempt === sources.length - 1) {
            throw new Error('下载 tela 安装包失败（已尝试 ' + sources.length + ' 个源）：' + failures.join('；'))
          }
        }
      }
      if (!downloaded) throw new Error('下载 tela 安装包失败')
      telaInstall.stage = '解压中'
      telaInstall.speedBps = 0
      telaInstall.percent = 100
      pushState(true)
      await fsp.rm(stageDir, { recursive: true, force: true }).catch(() => undefined)
      await fsp.mkdir(stageDir, { recursive: true })
      await runOnce('powershell.exe', ['-NoProfile', '-Command',
        "Expand-Archive -LiteralPath '" + zipPath.replace(/'/g, "''") + "' -DestinationPath '" + stageDir.replace(/'/g, "''") + "' -Force",
      ], { timeout: 10 * 60 * 1000 })
      if (telaInstall.cancel) throw new Error('已取消')
      const stagedExe = await findFileInTree(stageDir, 'tela.exe')
      if (!stagedExe) throw new Error('压缩包里没有找到 tela.exe')
      pushLog('[tela] extracted to staging -> ' + stageDir)

      if (hasActiveWork()) {
        throw Object.assign(new Error('下载期间出现了运行中的任务，已取消覆盖；请等任务完成后重试'), { status: 409 })
      }
      if (getEngineStartPending() > 0) {
        throw Object.assign(new Error('引擎正在启动中，已取消覆盖；请稍后重试'), { status: 409 })
      }
      const prevChild = engine.child
      const wasAdopted = Boolean(engine.adopted)
      const orphanHealth = !prevChild && !wasAdopted ? await health().catch(() => null) : null
      if (prevChild || wasAdopted || orphanHealth) {
        if (hasActiveWork()) {
          throw Object.assign(new Error('准备停止引擎时检测到运行中的任务，已取消覆盖；请等任务完成后重试'), { status: 409 })
        }
        if (getEngineStartPending() > 0) {
          throw Object.assign(new Error('引擎正在启动中，已取消覆盖；请稍后重试'), { status: 409 })
        }
        telaInstall.stage = '停止引擎中'
        pushState(true)
        if (!prevChild && !wasAdopted && orphanHealth) engine.adopted = true
        pushLog('[tela] stopping running engine before replacing binaries')
        await stopEngine()
        await waitEngineExit(prevChild, wasAdopted || Boolean(orphanHealth), 10000)
      }
      if (telaInstall.cancel) throw new Error('已取消')

      let srcRoot = stageDir
      let destRoot = outDir
      const stagedParentName = path.basename(path.dirname(stagedExe)).toLowerCase()
      const prevIsInBin = Boolean(prevExe) && path.basename(path.dirname(prevExe)).toLowerCase() === 'bin'
      const prevMatchesOutDir = prevIsInBin
        && path.resolve(path.dirname(path.dirname(prevExe))).toLowerCase() === path.resolve(outDir).toLowerCase()
      if (stagedParentName === 'bin') {
        srcRoot = path.dirname(path.dirname(stagedExe))
        destRoot = prevMatchesOutDir ? path.dirname(path.dirname(prevExe)) : outDir
      } else if (prevMatchesOutDir) {
        srcRoot = path.dirname(stagedExe)
        destRoot = path.dirname(prevExe)
      } else if (path.dirname(stagedExe) !== stageDir) {
        srcRoot = path.dirname(stagedExe)
      }

      telaInstall.stage = '覆盖文件'
      pushState(true)
      copyStarted = true
      await copyTreeWithRetry(srcRoot, destRoot, 5)
      const candidateExe = path.join(destRoot, path.relative(srcRoot, stagedExe))
      const exe = firstExisting([candidateExe]) || await findFileInTree(outDir, 'tela.exe')
      if (!exe) throw new Error('覆盖后没有找到 tela.exe')
      pushLog('[tela] installed files -> ' + destRoot)

      telaInstall.stage = '验证中'
      pushState(true)
      const { stdout } = await runOnce(exe, ['--version'], { timeout: 20000 })
      const version = parseVersion(stdout)
      setInstalledVersionCache(version || null)
      await writeConfig({ exe, installDir: outDir })
      await detectTela()
      // tela needs ffmpeg/ffprobe for probing clips and muxing audio. Install them
      // next to tela.exe as part of the same one-click setup so a non-technical
      // user never has to fetch binaries by hand.
      const media = getDetection().doctor && getDetection().doctor.media ? getDetection().doctor.media : null
      if (!media || !media.ffmpeg || !media.ffprobe) {
        telaInstall.stage = '下载并安装 ffmpeg'
        pushState(true)
        try {
          await installFfmpeg()
          await detectTela()
          probeCache.clear()
          realFrameCache.clear()
        } catch (ffmpegError) {
          if (telaInstall.cancel) throw new Error('已取消')
          pushLog('[tela] ffmpeg install failed: ' + String((ffmpegError && ffmpegError.message) || ffmpegError))
        }
      }
      if (telaInstall.cancel) throw new Error('已取消')
      telaInstall.stage = '完成'
      telaInstall.version = version
      telaInstall.percent = 100
      telaInstall.finishedAt = Date.now()
      pushLog('[tela] installed ' + exe + ' v' + version)
      return { ok: true, exe, version, dir: path.dirname(exe), release: release.tag, asset: asset.name }
    } catch (error) {
      if (copyStarted) setInstalledVersionCache(null)
      const message = String((error && error.message) || error)
      if (message === '已取消') {
        telaInstall.stage = '已取消'
        telaInstall.error = ''
        telaInstall.finishedAt = Date.now()
      } else if (enteredDownload) {
        telaInstall.stage = '出错'
        telaInstall.error = message
        telaInstall.finishedAt = Date.now()
      } else {
        telaInstall.stage = ''
        telaInstall.error = ''
      }
      throw error
    } finally {
      if (stageDir) await fsp.rm(stageDir, { recursive: true, force: true }).catch(() => undefined)
      telaInstall.running = false
      telaInstall.speedBps = 0
      pushState(true)
    }
  }

  return {
    telaInstall,
    ffmpegInstall,
    pickFolder,
    readLastPickDir,
    rememberLastPickDir,
    installFfmpeg,
    installTela,
  }
}
