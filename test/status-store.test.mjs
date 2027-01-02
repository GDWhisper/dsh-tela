import test from 'node:test'
import assert from 'node:assert/strict'
import { deriveTelaStatus, detectStatusEvents } from '../src/client/status-derive.js'
import { createTelemetry } from '../src/server/telemetry.js'

test('deriveTelaStatus returns idle when nothing is running or queued', () => {
  const status = deriveTelaStatus({ engine: { status: 'ready' }, jobs: [], upscales: [], longFilm: { running: false }, imageBusy: false })
  assert.equal(status.phase, 'idle')
  assert.equal(status.labelZh, '')
  assert.equal(status.labelEn, '')
  assert.equal(status.badgeCount, 0)
})

test('deriveTelaStatus tracks single running job progress and clamps bounds', () => {
  const status = deriveTelaStatus({
    engine: { status: 'ready' },
    jobs: [{ id: 'j1', name: 'shot-1', status: 'in_progress', progress: 63.7 }],
  })
  assert.equal(status.phase, 'running')
  assert.equal(status.progress, 63.7)
  assert.equal(status.labelZh, '64%')
  assert.equal(status.labelEn, '64%')
  assert.equal(status.badgeCount, 0)

  const clamped = deriveTelaStatus({
    engine: { status: 'ready' },
    jobs: [{ id: 'j2', status: 'in_progress', progress: 140 }],
  })
  assert.equal(clamped.progress, 100)
  assert.equal(clamped.labelZh, '100%')
})

test('deriveTelaStatus handles multi-task queue and avoids double-counting longFilm currentJobId', () => {
  const multi = deriveTelaStatus({
    engine: { status: 'ready' },
    jobs: [
      { id: 'j1', status: 'in_progress', progress: 42 },
      { id: 'j2', status: 'queued', progress: 0 },
    ],
    upscales: [{ id: 'u1', status: 'queued', progress: 0 }],
  })
  assert.equal(multi.phase, 'queued')
  assert.equal(multi.activeCount, 3)
  assert.equal(multi.badgeCount, 3)
  assert.equal(multi.labelZh, '排队 3')
  assert.equal(multi.labelEn, 'Queue 3')
  assert.equal(multi.progress, 42)

  const longOnly = deriveTelaStatus({
    engine: { status: 'ready' },
    jobs: [{ id: 'clip2', status: 'in_progress', progress: 50 }],
    longFilm: { running: true, index: 1, total: 4, currentJobId: 'clip2', outputName: 'movie.mp4' },
  })
  assert.equal(longOnly.phase, 'running')
  assert.equal(longOnly.activeCount, 1)
  assert.equal(longOnly.badgeCount, 0)
  assert.equal(longOnly.source, 'longFilm')
  assert.equal(longOnly.progress, 37.5)
  assert.equal(longOnly.labelZh, '38%')
})

test('deriveTelaStatus distinguishes starting engine, imageBusy, single queued, and sticky outcomes', () => {
  const starting = deriveTelaStatus({ engine: { status: 'starting' } })
  assert.equal(starting.phase, 'starting')
  assert.equal(starting.progress, null)
  assert.equal(starting.labelZh, '启动中')
  assert.equal(starting.labelEn, 'Starting')

  const imaging = deriveTelaStatus({ engine: { status: 'ready' }, imageBusy: true })
  assert.equal(imaging.phase, 'running')
  assert.equal(imaging.progress, null)
  assert.equal(imaging.labelZh, '生图中')
  assert.equal(imaging.labelEn, 'Imaging')

  const singleQueued = deriveTelaStatus({
    engine: { status: 'ready' },
    jobs: [{ id: 'q1', status: 'queued', progress: 0 }],
  })
  assert.equal(singleQueued.phase, 'queued')
  assert.equal(singleQueued.badgeCount, 0)
  assert.equal(singleQueued.labelZh, '排队中')
  assert.equal(singleQueued.labelEn, 'Queued')

  const errOutcome = deriveTelaStatus({ engine: { status: 'stopped' } }, {
    phase: 'error', titleZh: '创作台生成失败', titleEn: 'Creative Studio generation failed', source: 'job', detail: 'shot.mp4',
  })
  assert.equal(errOutcome.phase, 'error')
  assert.equal(errOutcome.labelZh, '失败')
  assert.equal(errOutcome.labelEn, 'Failed')

  const doneOutcome = deriveTelaStatus({ engine: { status: 'stopped' } }, {
    phase: 'done', titleZh: '创作台完成', titleEn: 'Creative Studio done', source: 'job', detail: 'shot.mp4',
  })
  assert.equal(doneOutcome.phase, 'done')
  assert.equal(doneOutcome.labelZh, '完成')
  assert.equal(doneOutcome.labelEn, 'Done')
})

test('detectStatusEvents ignores initial baseline and emits transitions only for active -> terminal', () => {
  const baseTracker = {
    initialized: false,
    jobs: new Map(),
    upscales: new Map(),
    longFilmRunning: false,
    longFilmJobId: null,
    telaInstalling: false,
    ffmpegInstalling: false,
    engineStatus: 'ready',
  }

  // Initial snapshot already containing completed/failed rows must produce zero notifications
  const t0 = detectStatusEvents(baseTracker, {
    engine: { status: 'ready' },
    jobs: [
      { id: 'old-done', status: 'completed', savedTo: 'C:\\out\\old.mp4' },
      { id: 'live-1', name: 'scene-a', status: 'in_progress', progress: 20 },
    ],
    upscales: [{ id: 'up-1', status: 'running', source: 'C:\\in\\a.mp4' }],
  })
  assert.equal(t0.events.length, 0)

  // Live job completes + upscale fails
  const t1 = detectStatusEvents(t0.nextTracker, {
    engine: { status: 'ready' },
    jobs: [
      { id: 'old-done', status: 'completed', savedTo: 'C:\\out\\old.mp4' },
      { id: 'live-1', name: 'scene-a', status: 'completed', savedTo: 'C:\\out\\scene-a.mp4' },
    ],
    upscales: [{ id: 'up-1', status: 'failed', error: 'Out of memory' }],
  })
  assert.equal(t1.events.length, 2)
  assert.equal(t1.events[0].phase, 'done')
  assert.match(t1.events[0].subZh, /scene-a\.mp4/)
  assert.equal(t1.events[1].phase, 'error')
  assert.equal(t1.events[1].subEn, 'Out of memory')
})

test('detectStatusEvents suppresses per-clip longFilm toast and emits summary when longFilm finishes', () => {
  const init = detectStatusEvents({
    initialized: false,
    jobs: new Map(),
    upscales: new Map(),
    longFilmRunning: false,
    longFilmJobId: null,
    telaInstalling: false,
    ffmpegInstalling: false,
    engineStatus: 'ready',
  }, {
    engine: { status: 'ready' },
    jobs: [{ id: 'clip1', status: 'in_progress', progress: 80 }],
    longFilm: { running: true, index: 0, total: 2, currentJobId: 'clip1', outputName: 'film.mp4' },
  })
  assert.equal(init.events.length, 0)

  const mid = detectStatusEvents(init.nextTracker, {
    engine: { status: 'ready' },
    jobs: [
      { id: 'clip1', status: 'completed', savedTo: 'clip1.mp4' },
      { id: 'clip2', status: 'in_progress', progress: 10 },
    ],
    longFilm: { running: true, index: 1, total: 2, currentJobId: 'clip2', outputName: 'film.mp4' },
  })
  assert.equal(mid.events.length, 0, 'per-clip completion must stay silent during longFilm')

  const done = detectStatusEvents(mid.nextTracker, {
    engine: { status: 'ready' },
    jobs: [
      { id: 'clip1', status: 'completed', savedTo: 'clip1.mp4' },
      { id: 'clip2', status: 'completed', savedTo: 'clip2.mp4' },
    ],
    longFilm: { running: false, index: 2, total: 2, currentJobId: null, outputName: 'film.mp4', output: 'film.mp4', finishedAt: 123 },
  })
  assert.equal(done.events.length, 1)
  assert.equal(done.events[0].source, 'longFilm')
  assert.equal(done.events[0].phase, 'done')
})

test('telemetry quickState includes job name and source for closed-panel notifications', () => {
  const jobs = new Map([
    ['j1', { id: 'j1', name: 'shot-03', source: 'fl', savedTo: '', snapshot: { status: 'in_progress', progress: 45, elapsed_s: 12, error: null } }],
    ['j2', { id: 'j2', name: 'hidden', source: 'fl', hidden: true, snapshot: { status: 'completed' } }],
  ])
  const telemetry = createTelemetry({
    engine: { status: 'ready', parked: false, child: {}, adopted: false, readyAt: 1 },
    jobs,
    sseClients: new Set(),
    state: { imageWork: 0 },
    services: {
      installer: { telaInstall: { running: false }, ffmpegInstall: { running: false } },
      configStore: { detectionSummary: () => ({}) },
      imageTools: { imageToolsSnapshot: () => ({}) },
      upscale: { upscaleSnapshot: () => [] },
      longfilm: { longFilmSnapshot: () => ({ running: false }) },
    },
  })
  const frame = telemetry.quickState()
  assert.equal(frame.jobs.length, 1)
  assert.equal(frame.engine.install.speedBps, 0, 'quickState defaults installer speedBps to 0 for older stubs')
  assert.equal(frame.engine.ffmpegInstall.speedBps, 0)
  assert.equal(frame.jobs[0].name, 'shot-03')
  assert.equal(frame.jobs[0].source, 'fl')
  assert.equal('session' in frame.engine, false, 'absent engine.session must be omitted so SSE merge cannot wipe it')

  const liveSession = {
    pageId: 'image',
    versionId: 'v-ideogram',
    versionName: 'Ideogram 4.6 (INT8)',
    kind: 'ideogram4',
    fingerprint: '{"pageId":"image"}',
  }
  const telemetryWithSession = createTelemetry({
    engine: { status: 'ready', parked: false, child: {}, adopted: false, readyAt: 1, session: liveSession },
    jobs: new Map(),
    sseClients: new Set(),
    state: { imageWork: 1 },
    services: {
      installer: { telaInstall: { running: false }, ffmpegInstall: { running: false } },
      configStore: { detectionSummary: () => ({}) },
      imageTools: { imageToolsSnapshot: () => ({}) },
      upscale: { upscaleSnapshot: () => [] },
      longfilm: { longFilmSnapshot: () => ({ running: false }) },
    },
  })
  const sessionFrame = telemetryWithSession.quickState()
  assert.deepEqual(sessionFrame.engine.session, liveSession)
  assert.notEqual(sessionFrame.engine.session, liveSession, 'quickState should clone engine.session')
})

test('deriveTelaStatus handles orphan upscales and concurrent running tasks cleanly', () => {
  const orphan = deriveTelaStatus({
    engine: { status: 'stopped' },
    upscales: [{ id: 'u1', status: 'orphan', source: 'clip.mp4', progress: 0 }],
  })
  assert.equal(orphan.phase, 'running')
  assert.equal(orphan.progress, null)
  assert.equal(orphan.source, 'upscale')

  const parallel = deriveTelaStatus({
    engine: { status: 'ready' },
    jobs: [{ id: 'j1', status: 'in_progress', progress: 50 }],
    imageBusy: true,
  })
  assert.equal(parallel.phase, 'running')
  assert.equal(parallel.badgeCount, 2)
  assert.equal(parallel.labelZh, '并行 2')
  assert.equal(parallel.labelEn, '2 active')
})

test('detectStatusEvents ignores cancelled upscales, detects ready->error engine crash and install completion', () => {
  const init = detectStatusEvents({
    initialized: false,
    jobs: new Map(),
    upscales: new Map(),
    longFilmRunning: false,
    longFilmJobId: null,
    telaInstalling: false,
    ffmpegInstalling: false,
    engineStatus: 'ready',
  }, {
    engine: { status: 'ready', install: { running: true }, ffmpegInstall: { running: false } },
    upscales: [{ id: 'up-cancel', status: 'running', source: 'a.mp4' }],
  })
  assert.equal(init.events.length, 0)

  const next = detectStatusEvents(init.nextTracker, {
    engine: { status: 'error', install: { running: false, finishedAt: 456, error: null }, ffmpegInstall: { running: false } },
    upscales: [{ id: 'up-cancel', status: 'failed', cancelled: true, error: '已取消' }],
  })
  assert.equal(next.events.some((e) => e.source === 'upscale'), false, 'cancelled upscale must not emit error toast')
  assert.equal(next.events.some((e) => e.source === 'install' && e.phase === 'done'), true)
  assert.equal(next.events.some((e) => e.source === 'engine' && e.phase === 'error'), true)
})

