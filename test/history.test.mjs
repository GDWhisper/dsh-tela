import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fsp } from 'node:fs'
import { Readable } from 'node:stream'
import { createServerContext, sendJson, readJsonBody } from '../src/server/context.js'
import { createRoutes as createMediaRoutes } from '../src/server/routes/media-routes.js'
import { createRoutes as createWorkflowRoutes } from '../src/server/routes/workflow-routes.js'
import {
  HISTORY_LIMIT,
  roundSeconds,
  normalizePromptHead,
  compactObject,
  buildSessionParamsSummary,
  normalizeHistoryEntry,
  summarizeHistory,
  filterHistoryEntries,
  createHistoryService,
} from '../src/server/history.js'

async function withTempDir(fn) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-tela-history-'))
  try {
    await fn(dir)
  } finally {
    await fsp.rm(dir, { recursive: true, force: true })
  }
}

test('history pure helpers compute elapsed seconds, params summary, filtering, and summary stats', () => {
  assert.equal(roundSeconds(12345), 12.3)
  assert.equal(roundSeconds(0), 0)
  assert.equal(roundSeconds(-5), null)
  assert.equal(roundSeconds('bad'), null)

  assert.equal(normalizePromptHead('  hello\n  world   ', 8), 'hello wo')
  assert.deepEqual(compactObject({ a: 1, b: '', c: null, d: undefined, e: [], f: false }), { a: 1, f: false })

  const summaryParams = buildSessionParamsSummary({
    scheduleMode: 'steps',
    params: { steps: '6', cfg: '1.0', sampler: 'euler', empty: '' },
    loras: [{ path: 'D:/models/loras/pika_6step.safetensors', strength: 0.8, apply: 'branch' }, null],
  }, 'fl')
  assert.equal(summaryParams.steps, '6')
  assert.equal(summaryParams.loras.length, 1)
  assert.equal(summaryParams.loras[0].name, 'pika_6step.safetensors')
  assert.equal(summaryParams.loras[0].apply, 'branch')

  const normalized = normalizeHistoryEntry({
    id: 'vid_1',
    kind: 'video',
    status: 'completed',
    prompt: 'A quiet rain scene in Tokyo',
    startedAt: 1000,
    completedAt: 15500,
    seed: '42',
  })
  assert.equal(normalized.elapsedMs, 14500)
  assert.equal(normalized.elapsedS, 14.5)
  assert.equal(normalized.promptHead, 'A quiet rain scene in Tokyo')

  const entries = [
    normalizeHistoryEntry({ id: '1', kind: 'video', status: 'completed', elapsedS: 10, name: 'cat walk', prompt: 'orange cat', seed: '11' }),
    normalizeHistoryEntry({ id: '2', kind: 'video', status: 'completed', elapsedS: 20, name: 'dog run', prompt: 'happy dog', seed: '22' }),
    normalizeHistoryEntry({ id: '3', kind: 'image', status: 'failed', elapsedS: 4, name: 'sunset', error: 'OOM' }),
    normalizeHistoryEntry({ id: '4', kind: 'upscale', status: 'cancelled', elapsedS: 8, name: 'up1' }),
  ]
  const stats = summarizeHistory(entries)
  assert.equal(stats.total, 4)
  assert.equal(stats.completed, 2)
  assert.equal(stats.failed, 1)
  assert.equal(stats.cancelled, 1)
  assert.deepEqual(stats.byKind.video, { count: 2, avgElapsedS: 15 })
  assert.deepEqual(stats.byKind.image, { count: 1, avgElapsedS: null })

  assert.equal(filterHistoryEntries(entries, { kind: 'video' }).length, 2)
  assert.equal(filterHistoryEntries(entries, { status: 'failed' }).length, 1)
  assert.equal(filterHistoryEntries(entries, { q: 'ORANGE' }).length, 1)
  assert.equal(filterHistoryEntries(entries, { q: '22' }).length, 1)
  assert.equal(filterHistoryEntries(entries, { q: 'oom' }).length, 1)
})

test('createHistoryService serializes concurrent library index writes and deletes stale entries', async () => {
  await withTempDir(async (dir) => {
    const ctx = createServerContext()
    ctx.state.INDEX_FILE = path.join(dir, 'library.json')
    ctx.state.HISTORY_FILE = ''
    const history = createHistoryService(ctx)

    // Fallback history path derives cleanly beside INDEX_FILE.
    assert.equal(history.historyFilePath(), path.join(dir, 'history.json'))

    // Concurrent writes must not lose any entry.
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => history.writeIndexEntry({
        file: `clip_${i}.mp4`,
        seed: i,
        elapsedS: i + 0.5,
      })),
    )
    const indexAfterWrites = await history.readIndex()
    assert.equal(Object.keys(indexAfterWrites).length, 20)
    assert.equal(indexAfterWrites['clip_7.mp4'].elapsedS, 7.5)

    // Deleting entries removes them from disk and leaves others intact.
    const removed = await history.deleteIndexEntries(['clip_1.mp4', 'clip_2.mp4', 'missing.mp4'])
    assert.equal(removed, 2)
    const indexAfterDelete = await history.readIndex()
    assert.equal(Object.keys(indexAfterDelete).length, 18)
    assert.equal(indexAfterDelete['clip_1.mp4'], undefined)
    assert.equal(indexAfterDelete['clip_3.mp4'].seed, 3)
  })
})

test('createHistoryService persists, patches, filters, trims, and clears history records', async () => {
  await withTempDir(async (dir) => {
    const ctx = createServerContext()
    ctx.state.INDEX_FILE = path.join(dir, 'library.json')
    ctx.state.HISTORY_FILE = path.join(dir, 'history.json')
    const history = createHistoryService(ctx)

    await Promise.all([
      history.recordHistory({
        id: 'job_1', kind: 'video', status: 'completed', name: 'Shot A',
        prompt: 'A very long prompt text preserved in full',
        model: 'FL2VA INT8', startedAt: 1000, completedAt: 11000,
        params: { steps: 6, audioMode: 'generate' },
      }),
      history.recordHistory({
        id: 'img_1', kind: 'image', mode: 'text', status: 'completed', name: 'Poster',
        prompt: 'Neon city', model: 'Ideogram 4.6', startedAt: 2000, completedAt: 6200,
      }),
      history.recordHistory({
        id: 'up_1', kind: 'upscale', mode: 'video', status: 'failed', name: 'clip.mp4',
        model: 'RelayVSR', startedAt: 3000, completedAt: 5000, error: 'VRAM exceeded',
      }),
    ])

    // Patch existing video history when saved to disk.
    const patched = await history.patchHistory('job_1', {
      file: 'shot_a.mp4',
      path: path.join(dir, 'shot_a.mp4'),
      bytes: 123456,
      savedAt: 11500,
      params: { latentSpec: 'upscaler:4+2:size=1280x720' },
    })
    assert.equal(patched.file, 'shot_a.mp4')
    assert.equal(patched.params.steps, 6)
    assert.equal(patched.params.latentSpec, 'upscaler:4+2:size=1280x720')

    const listed = await history.listHistory({ kind: 'video', page: 1, size: 10 })
    assert.equal(listed.total, 1)
    assert.equal(listed.items[0].elapsedS, 10)
    assert.equal(listed.summary.total, 3)

    const fetched = await history.getHistoryEntry('img_1')
    assert.equal(fetched.elapsedS, 4.2)

    const clearedUpscale = await history.clearHistory('upscale')
    assert.equal(clearedUpscale, 1)
    const afterClearOne = await history.listHistory({})
    assert.equal(afterClearOne.total, 2)

    const deleted = await history.deleteHistory(['job_1'])
    assert.equal(deleted, 1)
    const afterDelete = await history.listHistory({})
    assert.equal(afterDelete.total, 1)
    assert.equal(afterDelete.items[0].id, 'img_1')

    // Verify bounded retention never exceeds HISTORY_LIMIT.
    assert.equal(HISTORY_LIMIT, 500)
  })
})

test('createHistoryService merges upserts, evicts beyond HISTORY_LIMIT, backs up corrupt JSON, and marks fileExists', async () => {
  await withTempDir(async (dir) => {
    const ctx = createServerContext()
    ctx.state.INDEX_FILE = path.join(dir, 'library.json')
    ctx.state.HISTORY_FILE = path.join(dir, 'history.json')
    const diags = []
    ctx.services.telemetry = { diag: (msg) => diags.push(msg) }
    const history = createHistoryService(ctx)

    // Seed corrupt JSON and verify a backup copy is preserved before writing.
    await fsp.writeFile(ctx.state.INDEX_FILE, '{not valid json', 'utf8')
    await history.writeIndexEntry({ file: 'recovered.mp4', elapsedS: 3.2 })
    const dirEntries = await fsp.readdir(dir)
    assert.ok(dirEntries.some((name) => name.startsWith('library.json.corrupt.')))
    assert.equal((await history.readIndex())['recovered.mp4'].elapsedS, 3.2)

    // Upsert merge preserves earlier prompt and merges params.
    await history.recordHistory({
      id: 'merge_1', kind: 'video', status: 'completed', name: 'Shot M',
      prompt: 'Full original prompt', startedAt: 1000, completedAt: 5000,
      params: { steps: '6', audioMode: 'generate' },
    })
    await history.recordHistory({
      id: 'merge_1', kind: 'video', status: 'completed', name: 'Shot M',
      file: 'shot_m.mp4', path: path.join(dir, 'missing_shot.mp4'),
      params: { latentSpec: 'upscaler:4+2:size=1280x720' },
    })
    const merged = await history.getHistoryEntry('merge_1')
    assert.equal(merged.prompt, 'Full original prompt')
    assert.equal(merged.params.steps, '6')
    assert.equal(merged.params.latentSpec, 'upscaler:4+2:size=1280x720')
    assert.equal(merged.fileExists, false)

    // Real file reports fileExists: true without persisting fileExists into JSON.
    const existingPath = path.join(dir, 'exists.mp4')
    await fsp.writeFile(existingPath, Buffer.from([1, 2, 3]))
    await history.recordHistory({
      id: 'exists_1', kind: 'video', status: 'completed', file: 'exists.mp4', path: existingPath,
      completedAt: 999999,
    })
    const fetchedExists = await history.getHistoryEntry('exists_1')
    assert.equal(fetchedExists.fileExists, true)
    const rawJson = JSON.parse(await fsp.readFile(ctx.state.HISTORY_FILE, 'utf8'))
    assert.equal('fileExists' in rawJson[0], false)

    // Actual eviction beyond HISTORY_LIMIT keeps newest 500 entries and drops oldest.
    const bulk = Array.from({ length: HISTORY_LIMIT + 5 }, (_, i) => ({
      id: `bulk_${i}`,
      kind: 'image',
      status: 'completed',
      name: `img_${i}`,
      completedAt: 2000 + i,
    }))
    await fsp.writeFile(ctx.state.HISTORY_FILE, JSON.stringify(bulk), 'utf8')
    await history.recordHistory({
      id: 'bulk_newest',
      kind: 'image',
      status: 'completed',
      completedAt: 2000 + HISTORY_LIMIT + 100,
    })
    const afterTrim = await history.readHistory()
    assert.equal(afterTrim.length, HISTORY_LIMIT)
    assert.equal(afterTrim[0].id, 'bulk_newest')
    assert.equal(afterTrim.some((row) => row.id === 'bulk_0'), false)
    assert.equal(afterTrim.some((row) => row.id === 'bulk_5'), false)
    assert.equal(afterTrim.some((row) => row.id === 'bulk_6'), true)
  })
})

function makeMockRes() {
  const chunks = []
  return {
    statusCode: 0,
    headers: {},
    writeHead(code, headers = {}) { this.statusCode = code; this.headers = headers },
    write(chunk) { chunks.push(Buffer.from(chunk)) },
    end(chunk) { if (chunk !== undefined) chunks.push(Buffer.from(chunk)) },
    json() { return JSON.parse(Buffer.concat(chunks).toString('utf8')) },
  }
}

function makeMockReq(method, urlPath, body) {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const req = Readable.from(payload ? [Buffer.from(payload, 'utf8')] : [])
  req.method = method
  req.url = '/api/tela-workbench' + urlPath
  req.headers = { 'content-type': 'application/json' }
  return req
}

test('media-routes cleans library.json on delete and workflow-routes guards upscale cancel on finished jobs', async () => {
  await withTempDir(async (dir) => {
    const outDir = path.join(dir, 'output')
    const vidDir = path.join(outDir, 'video')
    await fsp.mkdir(vidDir, { recursive: true })
    const fileA = path.join(vidDir, 'a.mp4')
    const fileB = path.join(vidDir, 'b.mp4')
    await fsp.writeFile(fileA, Buffer.from([1]))
    await fsp.writeFile(fileB, Buffer.from([2]))

    const ctx = createServerContext()
    ctx.state.OUTPUT_DIR = outDir
    ctx.state.INDEX_FILE = path.join(dir, 'library.json')
    ctx.state.HISTORY_FILE = path.join(dir, 'history.json')
    ctx.services.telemetry = {
      sysCache: { value: null },
      pushState: () => undefined,
      diag: () => undefined,
    }
    ctx.services.history = createHistoryService(ctx)
    ctx.services.engine = {
      pollJob: async () => ({}),
      safeStem: (s) => s,
      cleanStem: (s) => s,
      uniqueFile: async () => '',
      videoOutputDir: () => vidDir,
      imageOutputDir: () => path.join(outDir, 'image'),
      listImagesPage: async () => ({ images: [] }),
      writeIndexEntry: ctx.services.history.writeIndexEntry,
      health: async () => null,
      submitJob: async () => ({}),
      executeImageWork: async () => ({}),
    }
    ctx.services.longfilm = {
      longFilm: { running: false },
      longFilmSnapshot: () => ({}),
      startLongFilm: async () => ({}),
      saveJob: async () => ({}),
      listOutputsPage: async () => ({ outputs: [] }),
    }
    ctx.services.mediaFfmpeg = {
      probeCache: new Map(),
      realFrameCache: new Map(),
      extractLastFrameFile: async () => ({}),
      concatVideos: async () => ({}),
      probeRealFrames: async () => 0,
      probeAudio: async () => null,
      probeClip: async () => null,
    }
    const upscales = new Map()
    ctx.services.upscale = {
      upscales,
      upscaleQueue: [],
      findRelayVae: () => '',
      findUpscalers: async () => [],
      startUpscale: async () => ({}),
      upscaleSnapshot: () => [],
      clearFinishedUpscales: () => 0,
      enqueueUpscales: async () => ({}),
      pumpUpscale: () => undefined,
    }
    ctx.services.configStore = { readConfig: async () => ({}) }
    ctx.services.modelConfig = { pageConfigFor: () => null, pageVersionFor: () => null, validateVersion: async () => ({ ok: true }) }
    ctx.services.promptProfiles = { resolvePromptProfile: async () => null }
    ctx.services.llmBridge = { LONG_VIDEO_IMAGE_EXTS: new Set() }
    ctx.services.installer = { telaInstall: { running: false } }

    await ctx.services.history.writeIndexEntry({ file: 'a.mp4', elapsedS: 12 })
    await ctx.services.history.writeIndexEntry({ file: 'b.mp4', elapsedS: 34 })

    const mediaRoute = createMediaRoutes(ctx)
    const wfRoute = createWorkflowRoutes(ctx)

    // Delete single file -> removes a.mp4 from library.json.
    const r1 = makeMockRes()
    await mediaRoute(makeMockReq('POST', '/delete-file', { path: fileA }), r1, null, new URL('http://127.0.0.1/api/tela-workbench/delete-file'), '/delete-file', 'POST')
    assert.equal(r1.statusCode, 200)
    assert.equal((await ctx.services.history.readIndex())['a.mp4'], undefined)
    assert.equal((await ctx.services.history.readIndex())['b.mp4'].elapsedS, 34)

    // Batch delete -> removes b.mp4 from library.json.
    const r2 = makeMockRes()
    await mediaRoute(makeMockReq('POST', '/delete-files', { paths: [fileB] }), r2, null, new URL('http://127.0.0.1/api/tela-workbench/delete-files'), '/delete-files', 'POST')
    assert.equal(r2.statusCode, 200)
    assert.equal(Object.keys(await ctx.services.history.readIndex()).length, 0)

    // POST /upscale/cancel on finished job returns 409 and preserves completed history.
    await ctx.services.history.recordHistory({ id: 'up_done_1', kind: 'upscale', status: 'completed', elapsedS: 15, file: 'out.mp4' })
    upscales.set('up_done_1', { id: 'up_done_1', status: 'done', child: null, source: 'in.mp4', kind: 'video', scale: 2, startedAt: Date.now() - 15000 })
    const r3 = makeMockRes()
    await wfRoute(makeMockReq('POST', '/upscale/cancel', { id: 'up_done_1' }), r3, null, new URL('http://127.0.0.1/api/tela-workbench/upscale/cancel'), '/upscale/cancel', 'POST')
    assert.equal(r3.statusCode, 409)
    assert.equal((await ctx.services.history.getHistoryEntry('up_done_1')).status, 'completed')
  })
})
