import test from 'node:test'
import assert from 'node:assert/strict'
import {
  JOB_CANCELLED_STATUS,
  JOB_CANCEL_MESSAGES,
  isTerminalJobStatus,
  isJobActiveStatus,
  buildCancelledRecordPatch,
  buildCancelledSnapshot,
  resolveCancelOutcome,
} from '../src/server/job-cancel.js'
import { createServerContext } from '../src/server/context.js'
import { createEngineService } from '../src/server/engine.js'
import { createLongFilmService } from '../src/server/longfilm.js'
import { createRoutes as createMediaRoutes } from '../src/server/routes/media-routes.js'
import { deriveTelaStatus, detectStatusEvents } from '../src/client/status-derive.js'
import { EN_DICT } from '../src/client/i18n/en-dict.js'

// Build a fake upstream Tela serve /v1/videos endpoint with real DELETE semantics:
// DELETE erases from map and returns 200; subsequent GET returns 404.
function createFakeUpstream(initialJobs = {}) {
  const jobs = new Map(Object.entries(initialJobs))
  const calls = []
  let deleteStatusOverride = null
  let networkFailPattern = null
  const delays = { getMs: 0, deleteMs: 0 }

  const fetchMock = async (url, init = {}) => {
    const u = new URL(String(url))
    const method = String(init.method || 'GET').toUpperCase()
    calls.push({ method, path: u.pathname })
    if (networkFailPattern && networkFailPattern.test(u.pathname)) {
      throw new Error('simulated network failure')
    }
    const m = /^\/v1\/videos\/([^/]+)(?:\/content)?$/.exec(u.pathname)
    if (!m) return { ok: false, status: 404, json: async () => ({}) }
    const id = decodeURIComponent(m[1])
    if (method === 'DELETE') {
      if (delays.deleteMs) await new Promise((r) => setTimeout(r, delays.deleteMs))
      if (deleteStatusOverride !== null) {
        const st = deleteStatusOverride
        return { ok: st >= 200 && st < 300, status: st, json: async () => (st === 409 ? { error: { message: 'cannot delete a video job while in_progress' } } : {}) }
      }
      if (!jobs.has(id)) {
        return { ok: false, status: 404, json: async () => ({ error: { message: 'video job not found: ' + id } }) }
      }
      jobs.delete(id)
      return { ok: true, status: 200, json: async () => ({ id, object: 'video.deleted', deleted: true }) }
    }
    if (delays.getMs) await new Promise((r) => setTimeout(r, delays.getMs))
    if (!jobs.has(id)) {
      return { ok: false, status: 404, json: async () => ({ error: { message: 'video job not found: ' + id } }) }
    }
    const body = { ...jobs.get(id) }
    return { ok: true, status: 200, json: async () => body }
  }

  return {
    jobs,
    calls,
    fetchMock,
    get deleteCount() { return calls.filter((c) => c.method === 'DELETE').length },
    setDeleteStatus(s) { deleteStatusOverride = s },
    setNetworkFail(re) { networkFailPattern = re },
    delays,
  }
}

function createLocalEngineEnv(upstream, initialLocalJobs = {}) {
  const ctx = createServerContext()
  const historyRows = []
  ctx.services.telemetry = {
    pushState: () => undefined,
    pushLog: () => undefined,
    diag: () => undefined,
    sampleSystem: async () => ({ computeCap: '12.0' }),
  }
  ctx.services.history = {
    newHistoryId: () => 'hist_cancel_test',
    recordHistory: (row) => {
      historyRows.push(row)
      return Promise.resolve()
    },
    patchHistory: () => Promise.resolve(true),
  }
  for (const [id, patch] of Object.entries(initialLocalJobs)) {
    ctx.jobs.set(id, Object.assign({
      id,
      historyId: id,
      name: 'clip ' + id,
      prompt: 'prompt',
      promptHead: 'prompt',
      size: '736x1312',
      frames: 22,
      seed: '42',
      createdAt: Date.now() - 5000,
      completedAt: null,
      savedTo: '',
      snapshot: { id, status: 'in_progress', progress: 35 },
    }, patch))
  }
  const prevFetch = globalThis.fetch
  globalThis.fetch = upstream.fetchMock
  const engineService = createEngineService(ctx)
  return {
    ctx,
    engineService,
    historyRows,
    restore() { globalThis.fetch = prevFetch },
  }
}

test('pure cancel state helpers and outcome decisions cover terminal / 404 / race branches', () => {
  assert.equal(isTerminalJobStatus('completed'), true)
  assert.equal(isTerminalJobStatus('failed'), true)
  assert.equal(isTerminalJobStatus('cancelled'), true)
  assert.equal(isTerminalJobStatus('queued'), false)
  assert.equal(isTerminalJobStatus('in_progress'), false)
  assert.equal(isJobActiveStatus('in_progress'), true)
  assert.equal(isJobActiveStatus('cancelled'), false)

  const snap = buildCancelledSnapshot({ id: 'a', status: 'in_progress', progress: 40, error: 'old' }, 'a')
  assert.equal(snap.status, 'cancelled')
  assert.equal(snap.error, null)
  assert.equal(snap.progress, 40)

  const patch = buildCancelledRecordPatch({ id: 'a', createdAt: Date.now() - 2000, snapshot: { status: 'in_progress' } }, Date.now())
  assert.equal(patch.cancelled, true)
  assert.equal(patch.cancelRequested, false)
  assert.equal(patch.snapshot.status, 'cancelled')
  assert.ok(patch.elapsedMs >= 1900 && patch.elapsedMs < 5000)
  assert.ok(patch.elapsedS > 0)

  assert.equal(resolveCancelOutcome({ networkError: true }).httpStatus, 502)
  assert.equal(resolveCancelOutcome({ upstream: { getStatus: 404 } }).action, 'cancelled')
  assert.equal(resolveCancelOutcome({ upstream: { getStatus: 500 } }).action, 'error')
  assert.equal(resolveCancelOutcome({ upstream: { getStatus: 200, body: { status: 'completed' } } }).action, 'already-completed')
  assert.equal(resolveCancelOutcome({ upstream: { getStatus: 200, body: { status: 'failed' } } }).action, 'already-failed')
  assert.equal(resolveCancelOutcome({ upstream: { getStatus: 200, body: { status: 'in_progress' } } }).action, 'send-delete')
  assert.equal(resolveCancelOutcome({ upstream: { deleteStatus: 200, deleteOk: true } }).action, 'cancelled')
  assert.equal(resolveCancelOutcome({ upstream: { deleteStatus: 404, deleteOk: false } }).action, 'cancelled')
  assert.equal(resolveCancelOutcome({ upstream: { deleteStatus: 409 } }).httpStatus, 409)
  assert.equal(resolveCancelOutcome({ upstream: { deleteStatus: 500 } }).httpStatus, 502)
})

test('cancelVideoJob deletes upstream immediately, polls 404 as cancelled, and records cancelled history once', async () => {
  const up = createFakeUpstream({ j1: { id: 'j1', status: 'in_progress', progress: 40 } })
  const env = createLocalEngineEnv(up, { j1: {} })
  try {
    const out = await env.engineService.cancelVideoJob('j1')
    assert.equal(out.cancelled, true)
    assert.equal(out.status, JOB_CANCELLED_STATUS)
    assert.equal(up.jobs.has('j1'), false, 'job must be erased upstream')
    assert.equal(up.deleteCount, 1)

    const rec = env.ctx.jobs.get('j1')
    assert.equal(rec.cancelled, true)
    assert.equal(rec.cancelRequested, false)
    assert.equal(rec.snapshot.status, 'cancelled')
    assert.equal(rec.snapshot.error, null)

    // Subsequent polling after upstream erase must return cancelled snapshot, never throw or mark failed.
    const polled = await env.engineService.pollJob('j1')
    assert.equal(polled.status, 'cancelled')
    assert.equal(env.historyRows.length, 1)
    assert.equal(env.historyRows[0].status, 'cancelled')
    assert.equal(env.historyRows[0].id, 'j1')

    // Double-click / repeat cancel after terminal is idempotent and sends no extra DELETE.
    const again = await env.engineService.cancelVideoJob('j1')
    assert.equal(again.alreadyCancelled, true)
    assert.equal(up.deleteCount, 1)
  } finally {
    env.restore()
  }
})

test('cancelVideoJob dedupes concurrent clicks into a single upstream DELETE', async () => {
  const up = createFakeUpstream({ j2: { id: 'j2', status: 'queued', progress: 0 } })
  up.delays.getMs = 40
  up.delays.deleteMs = 40
  const env = createLocalEngineEnv(up, { j2: { snapshot: { id: 'j2', status: 'queued', progress: 0 } } })
  try {
    const [a, b] = await Promise.all([
      env.engineService.cancelVideoJob('j2'),
      env.engineService.cancelVideoJob('j2'),
    ])
    assert.equal(a.cancelled, true)
    assert.equal(b.cancelled, true)
    assert.equal(up.deleteCount, 1, 'concurrent cancels must share one in-flight promise')
  } finally {
    env.restore()
  }
})

test('cancelVideoJob preserves a job that completed before cancel (never deletes finished artifact)', async () => {
  const up = createFakeUpstream({ j3: { id: 'j3', status: 'completed', progress: 100, completed_at: Date.now() / 1000 } })
  const env = createLocalEngineEnv(up, { j3: {} })
  try {
    const out = await env.engineService.cancelVideoJob('j3')
    assert.equal(out.cancelled, false)
    assert.equal(out.alreadyCompleted, true)
    assert.equal(out.status, 'completed')
    assert.equal(up.deleteCount, 0, 'DELETE must not be sent for already-completed job')
    assert.equal(up.jobs.has('j3'), true, 'finished artifact must remain in engine')
    assert.equal(env.ctx.jobs.get('j3').snapshot.status, 'completed')
    assert.equal(env.historyRows[0].status, 'completed')
  } finally {
    env.restore()
  }
})

test('cancelVideoJob treats already-gone upstream 404 as cancelled', async () => {
  const up = createFakeUpstream({}) // nothing upstream, stale local job
  const env = createLocalEngineEnv(up, { j4: {} })
  try {
    const out = await env.engineService.cancelVideoJob('j4')
    assert.equal(out.cancelled, true)
    assert.equal(up.deleteCount, 0)
    assert.equal(env.ctx.jobs.get('j4').snapshot.status, 'cancelled')
  } finally {
    env.restore()
  }
})

test('cancelVideoJob rolls back local cancel flag on 409 conflict or network failure (never fake cancelled)', async () => {
  const up409 = createFakeUpstream({ j5: { id: 'j5', status: 'in_progress', progress: 50 } })
  up409.setDeleteStatus(409)
  const env409 = createLocalEngineEnv(up409, { j5: {} })
  try {
    await assert.rejects(env409.engineService.cancelVideoJob('j5'), (err) => err.status === 409)
    const rec = env409.ctx.jobs.get('j5')
    assert.equal(rec.cancelled, undefined)
    assert.equal(rec.cancelRequested, false)
    assert.equal(rec.snapshot.status, 'in_progress', 'job still running upstream must stay active locally')
    assert.equal(up409.jobs.has('j5'), true)
    assert.equal(env409.historyRows.length, 0, 'no failed/cancelled history on rejected cancel')
  } finally {
    env409.restore()
  }

  const upNet = createFakeUpstream({ j6: { id: 'j6', status: 'in_progress', progress: 50 } })
  upNet.setNetworkFail(/j6/)
  const envNet = createLocalEngineEnv(upNet, { j6: {} })
  try {
    await assert.rejects(envNet.engineService.cancelVideoJob('j6'), (err) => err.status === 502)
    const rec = envNet.ctx.jobs.get('j6')
    assert.equal(rec.cancelRequested, false)
    assert.equal(rec.snapshot.status, 'in_progress')
  } finally {
    envNet.restore()
  }
})

test('pollJob treats cancel-requested in-flight failure or 404 as cancelled instead of failed', async () => {
  // Worker returns failed status during cancel request -> projects cancelled.
  const upFail = createFakeUpstream({ j7: { id: 'j7', status: 'failed', error: 'cancelled by user' } })
  const env = createLocalEngineEnv(upFail, { j7: {} })
  try {
    const rec = env.ctx.jobs.get('j7')
    rec.cancelRequested = true
    const out = await env.engineService.pollJob('j7')
    assert.equal(out.status, 'cancelled')
    assert.ok(!env.historyRows.some((r) => r.status === 'failed'))
    assert.ok(env.historyRows.some((r) => r.status === 'cancelled'))
  } finally {
    env.restore()
  }

  // Normal job with 404 while NOT cancelled still surfaces error (existing behavior preserved).
  const up404 = createFakeUpstream({})
  const env404 = createLocalEngineEnv(up404, { j8: {} })
  try {
    await assert.rejects(env404.engineService.pollJob('j8'))
  } finally {
    env404.restore()
  }
})

test('/discard rejects active jobs with 409 without touching upstream, and cleans terminal jobs safely', async () => {
  const up = createFakeUpstream({
    run1: { id: 'run1', status: 'in_progress' },
    que1: { id: 'que1', status: 'queued' },
    done1: { id: 'done1', status: 'completed' },
    err1: { id: 'err1', status: 'failed' },
  })
  const ctx = createServerContext()
  ctx.services.telemetry = { pushState: () => undefined, diag: () => undefined }
  ctx.services.engine = { pollJob: async () => ({}), safeStem: (s) => s, cleanStem: (s) => s, uniqueFile: async () => '' }
  ctx.services.longfilm = { saveJob: async () => ({}), listOutputsPage: async () => [] }
  ctx.services.mediaFfmpeg = {}
  ctx.readJsonBody = async (req) => req.body
  const callsRes = []
  ctx.sendJson = (res, code, obj) => { res.statusCode = code; res.json = obj; return true }
  const prevFetch = globalThis.fetch
  globalThis.fetch = up.fetchMock
  const route = createMediaRoutes(ctx)
  const callDiscard = async (id) => {
    const res = {}
    await route({ body: { id } }, res, null, new URL('http://localhost/api/tela-workbench/discard'), '/discard', 'POST')
    callsRes.push(res)
    return res
  }
  try {
    ctx.jobs.set('run1', { id: 'run1', snapshot: { status: 'in_progress' } })
    ctx.jobs.set('que1', { id: 'que1', snapshot: { status: 'queued' } })
    ctx.jobs.set('done1', { id: 'done1', snapshot: { status: 'completed' } })
    ctx.jobs.set('err1', { id: 'err1', snapshot: { status: 'failed' } })
    ctx.jobs.set('canc1', { id: 'canc1', cancelled: true, snapshot: { status: 'cancelled' } })

    const r1 = await callDiscard('run1')
    assert.equal(r1.statusCode, 409)
    assert.equal(r1.json.code, 'JOB_STILL_ACTIVE')
    const r2 = await callDiscard('que1')
    assert.equal(r2.statusCode, 409)
    assert.equal(up.deleteCount, 0, 'active /discard must not send upstream DELETE')
    assert.equal(ctx.jobs.has('run1'), true)
    assert.equal(ctx.jobs.has('que1'), true)

    // Completed job with upstream 200 cleans local.
    const r3 = await callDiscard('done1')
    assert.equal(r3.statusCode, 200)
    assert.equal(r3.json.discarded, true)
    assert.equal(ctx.jobs.has('done1'), false)

    // Failed job with upstream 500 is preserved locally and returns error.
    up.setDeleteStatus(500)
    const r4 = await callDiscard('err1')
    assert.equal(r4.statusCode, 502)
    assert.equal(ctx.jobs.has('err1'), true, 'local record kept when upstream cleanup fails')

    // Cancelled job with upstream 404 is cleanable (404 = already gone upstream).
    up.setDeleteStatus(null)
    const r5 = await callDiscard('canc1')
    assert.equal(r5.statusCode, 200)
    assert.equal(ctx.jobs.has('canc1'), false)
  } finally {
    globalThis.fetch = prevFetch
  }
})

function createLongFilmHarness(overrides = {}) {
  const ctx = createServerContext()
  const historyRows = []
  ctx.services.telemetry = { pushState: () => undefined, pushLog: () => undefined, diag: () => undefined }
  ctx.services.history = {
    newHistoryId: () => 'long_hist_test',
    recordHistory: (row) => {
      historyRows.push(row)
      return Promise.resolve()
    },
  }
  ctx.services.mediaFfmpeg = {
    extractLastFrameFile: async () => ({ path: '/tmp/frame.png', name: 'frame.png' }),
    concatVideos: async () => ({ path: '/tmp/out.mp4', name: 'out.mp4', mode: 'copy' }),
  }
  ctx.services.llmBridge = {
    writeLongVideoSegmentPrompt: async () => ({ prompt: 'p', retries: 0 }),
  }
  const calls = { submit: [], cancel: [], save: 0 }
  const lf = createLongFilmService(ctx)
  ctx.services.engine = {
    safeStem: (s) => String(s || 'film').slice(0, 20) || 'film',
    submitJob: overrides.submitJob || (async (payload) => {
      const id = 'seg-' + (calls.submit.length + 1)
      calls.submit.push(payload)
      const rec = { id, name: payload.name, autoSaved: false, savedTo: '', snapshot: { id, status: 'in_progress', progress: 1 } }
      ctx.jobs.set(id, rec)
      return rec
    }),
    pollJob: overrides.pollJob || (async (id) => {
      const rec = ctx.jobs.get(id)
      return rec ? rec.snapshot : { status: 'failed' }
    }),
    cancelVideoJob: overrides.cancelVideoJob || (async (id) => {
      calls.cancel.push(id)
      const rec = ctx.jobs.get(id)
      if (rec) {
        rec.cancelled = true
        rec.snapshot = { ...rec.snapshot, status: 'cancelled', error: null }
      }
      return { ok: true, cancelled: true, status: 'cancelled' }
    }),
  }
  // Patch longfilm's view of saveJob through uniqueOutput + fetch never reached on cancel.
  return { ctx, lf, historyRows, calls, longFilm: lf.longFilm }
}

async function waitFor(predicate, timeoutMs = 2000, intervalMs = 10) {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out')
    await new Promise((r) => setTimeout(r, intervalMs))
  }
}

test('long-film cancel immediately cancels current segment upstream and finishes as cancelled without retries', async () => {
  const h = createLongFilmHarness()
  const shots = [
    { prompt: 's1', size: '736x1312', frames: 22 },
    { prompt: 's2', size: '736x1312', frames: 22 },
  ]
  await h.lf.startLongFilm(shots, 'test-film', 'zh')
  // Ensure runner has submitted clip 1 and entered its poll sleep.
  await waitFor(() => h.calls.submit.length >= 1 || h.longFilm.currentJobId, 500)

  const t0 = Date.now()
  const snap = await h.lf.cancelLongFilm()
  assert.equal(snap.cancelRequested, true)
  await waitFor(() => !h.longFilm.running, 1500)
  const elapsedMs = Date.now() - t0
  assert.ok(elapsedMs < 700, `cancel should be immediate, took ${elapsedMs}ms`)

  assert.equal(h.longFilm.cancelled, true)
  assert.equal(h.longFilm.currentJobId, '')
  assert.equal(h.longFilm.error, '')
  assert.equal(h.longFilm.stage, '已取消')
  assert.equal(h.calls.submit.length, 1, 'second clip must never be submitted after cancel')
  assert.ok(h.calls.cancel.includes(h.ctx.jobs.keys().next().value) || h.calls.cancel.length >= 1, 'cancelVideoJob called on current segment')
  assert.equal(h.historyRows.length, 1, 'exactly one terminal long-film history row')
  assert.equal(h.historyRows[0].status, 'cancelled')
})

test('long-film cancel clicked while submitJob POST is still in flight cancels the job once id returns', async () => {
  let releaseSubmit = null
  const submitted = []
  const h = createLongFilmHarness({
    submitJob: async (payload) => {
      submitted.push(payload)
      await new Promise((resolve) => { releaseSubmit = resolve })
      const rec = { id: 'seg-inflight', name: payload.name, autoSaved: false, snapshot: { status: 'in_progress' } }
      h.ctx.jobs.set(rec.id, rec)
      return rec
    },
  })
  const runPromise = h.lf.startLongFilm([{ prompt: 'a', size: '512x512', frames: 22 }], 'race', 'en')
  await waitFor(() => submitted.length === 1, 500)
  // currentJobId is still '' because submitJob has not resolved.
  const snap = await h.lf.cancelLongFilm()
  assert.equal(snap.cancelRequested, true)
  assert.equal(snap.currentJobId, '')

  releaseSubmit()
  await runPromise
  await waitFor(() => !h.longFilm.running, 1000)
  assert.equal(h.longFilm.cancelled, true)
  assert.equal(h.longFilm.error, '')
  assert.ok(h.calls.cancel.includes('seg-inflight'), 'job returned after cancel request must be cancelled upstream')
  assert.equal(h.historyRows.length, 1)
  assert.equal(h.historyRows[0].status, 'cancelled')
})

test('long-film runner treats cancelled current job snapshot as cancelled (not failed), English locale', async () => {
  const h = createLongFilmHarness({
    pollJob: async (id) => {
      const rec = h.ctx.jobs.get(id)
      // Simulate user cancelling this single segment via /jobs/cancel from another page.
      rec.snapshot = { ...rec.snapshot, status: 'cancelled', error: null }
      return rec.snapshot
    },
  })
  await h.lf.startLongFilm([{ prompt: 'x', size: '512x512', frames: 22 }], 'en-film', 'en')
  await waitFor(() => !h.longFilm.running, 3000)
  assert.equal(h.longFilm.cancelled, true)
  assert.equal(h.longFilm.stage, 'Canceled')
  assert.equal(h.longFilm.error, '')
  assert.equal(h.historyRows[0].status, 'cancelled')
})

test('status derivation and global toast events stay quiet and idle for cancelled video jobs', () => {
  const sIdle = deriveTelaStatus({ engine: { status: 'ready' }, jobs: [{ id: 'c1', status: 'cancelled', name: 'x' }] })
  assert.equal(sIdle.phase, 'idle')
  assert.equal(sIdle.activeCount, 0)

  const tracker0 = {
    initialized: true,
    jobs: new Map([['c1', 'in_progress']]),
    upscales: new Map(),
    longFilmRunning: false,
    longFilmJobId: null,
    telaInstalling: false,
    ffmpegInstalling: false,
    engineStatus: 'ready',
  }
  const { events, nextTracker } = detectStatusEvents(tracker0, {
    engine: { status: 'ready' },
    jobs: [{ id: 'c1', status: 'cancelled', name: 'x' }],
    upscales: [],
    longFilm: { running: false },
  })
  assert.deepEqual(events, [], 'cancelled job transition must emit neither failure toast nor completion toast')
  assert.equal(nextTracker.jobs.get('c1'), 'cancelled')

  // Long-film cancelled outcome emits no failure toast either.
  const trackerLong = Object.assign({}, tracker0, { longFilmRunning: true, longFilmJobId: null })
  const longRes = detectStatusEvents(trackerLong, {
    engine: { status: 'ready' },
    jobs: [],
    upscales: [],
    longFilm: { running: false, cancelled: true, stage: '已取消', error: '' },
  })
  assert.deepEqual(longRes.events, [])
})

test('all JOB_CANCEL_MESSAGES and new flash strings have clean English translations', () => {
  for (const [key, zh] of Object.entries(JOB_CANCEL_MESSAGES)) {
    const en = EN_DICT[zh]
    assert.ok(en, 'missing EN translation for JOB_CANCEL_MESSAGES.' + key + ': ' + zh)
    assert.ok(!/[\u4e00-\u9fff]/.test(en), 'Chinese leaked in ' + key + ': ' + en)
  }
})

test('long-film cancel wakes the runner out of an active 1s poll sleep immediately', async () => {
  let polls = 0
  const h = createLongFilmHarness({
    pollJob: async (id) => {
      polls += 1
      const rec = h.ctx.jobs.get(id)
      return rec.snapshot
    },
  })
  await h.lf.startLongFilm([{ prompt: 'a', size: '512x512', frames: 22 }], 'sleepy', 'zh')
  // Wait until first poll completed -> runner is now inside cancellableSleep(1000) with ~1s left.
  await waitFor(() => polls >= 1, 1500)
  const t0 = Date.now()
  const out = await h.lf.cancelLongFilm()
  assert.equal(out.immediateCancel, true)
  await waitFor(() => !h.longFilm.running, 800)
  const elapsedMs = Date.now() - t0
  assert.ok(elapsedMs < 350, `expected wake from sleep in <350ms, took ${elapsedMs}ms`)
  assert.equal(h.longFilm.cancelled, true)
  assert.equal(h.calls.submit.length, 1)
  assert.equal(h.historyRows.length, 1)
  assert.equal(h.historyRows[0].status, 'cancelled')
})
