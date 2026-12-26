/**
 * dsh-tela — Host half.
 *
 * Owns exactly three things, because the engine already owns the rest:
 *   1. the `tela serve` process (weights stay warm between jobs),
 *   2. the keyframe job queue (tela serializes GPU work itself),
 *   3. the local output folder.
 *
 * Node builtins only. The panel talks to these routes under /api/tela-workbench.
 */
import { spawn } from 'node:child_process'
import { createReadStream, existsSync, promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  parseRemakeJson,
  readRemakeSkills,
  remakePlanSystem,
  validateRemakePlan,
  remakeWriterSystem,
  remakeWriterTaskText,
  validateRemakeSections,
  renderRemakeSections,
} from './remake-harness.js'
import {
  validateLongVideoPlan,
  longVideoFramesToSeconds,
} from './longfilm-harness.js'
import {
  DEFAULT_PI_AI_NS,
  SUPPORTED_PI_AI_PROTOCOLS,
  deriveKeyRef,
  extractPiAiProviders,
  isModelVisionCapable,
  isRefUsedByOtherProvider,
  isValidHttpUrl,
  normalizeApiKeyInput,
  normalizeLlmSelection,
  validateCustomProviderInput,
} from './llm-config.js'
import {
  VRAM_CHOICES,
  GPU_CHOICES,
  IMAGE_OUTPUT_FORMATS,
  DEFAULT_ENGINE_OPTIONS,
  normalizeEngineOptions,
  validateEngineOptions,
  validatePort,
  validateIdleMinutes,
  engineLaunchSignature,
  parseExtraArgs,
} from './engine-settings.js'
import {
  classifyGpuProfile,
  suggestCompanionsForCheckpoint,
  rankCandidatesForPage,
  detectPrecisionTier,
} from './model-recipes.js'
import { createServerContext, PLUGIN_NAME } from './src/server/context.js'
import { createConfigStore } from './src/server/config-store.js'
import { createTelemetry } from './src/server/telemetry.js'
import { createEngineService } from './src/server/engine.js'
import { createUpscaleService } from './src/server/upscale.js'
import { createLongFilmService } from './src/server/longfilm.js'
import { createModelConfigService } from './src/server/model-config.js'
import { createImageToolsService } from './src/server/image-tools.js'
import {
  createPromptProfileStore,
  promptSystem,
  normalizeImagePromptLanguage,
  cleanImagePromptOutput,
  imagePromptSystem,
  imageRedrawPromptSystem,
  imageEditPromptSystem,
  expandPromptSystem,
} from './src/server/prompt-profiles.js'
import { createLlmBridge } from './src/server/llm-bridge.js'
import {
  createMediaFfmpeg,
  TELA_VIDEO_RE,
  resolveReferenceAudioMode,
  referenceMapPromptText,
  validatePromptReferenceTags,
  streamFileWithRange,
} from './src/server/media-ffmpeg.js'
import {
  createInstaller,
  compareVersions,
} from './src/server/installer.js'

export const name = PLUGIN_NAME

// --- Server runtime context & domain service wiring ------------------------
const serverCtx = createServerContext()
const {
  runOnce,
  ROUTE,
  TELA_DOWNLOAD_MIRRORS,
  TELA_DOWNLOAD_CHUNKS,
  env,
  paths,
  engine,
  state,
  jobs,
  sseClients,
  engineBase,
  sendJson,
  readJsonBody,
  services,
} = serverCtx
const { TELA_EXE, MODEL_ROOT, DEFAULT_PORT, DEFAULT_IDLE_FREE_MIN, DEFAULT_IDLE_STOP_MIN } = env

services.configStore = createConfigStore(serverCtx)
services.telemetry = createTelemetry(serverCtx)
services.engine = createEngineService(serverCtx)
services.upscale = createUpscaleService(serverCtx)
services.longfilm = createLongFilmService(serverCtx)
services.modelConfig = createModelConfigService(serverCtx)
services.imageTools = createImageToolsService(serverCtx)

services.promptProfiles = createPromptProfileStore({
  promptProfilesPath: services.configStore.promptProfilesPath,
  paths,
})

services.llmBridge = createLlmBridge({
  readConfig: services.configStore.readConfig,
  diag: services.telemetry.diag,
})

services.mediaFfmpeg = createMediaFfmpeg({
  runOnce,
  getFfmpeg: () => state.FFMPEG,
  getFfprobe: () => state.FFPROBE,
  getInputDir: () => state.INPUT_DIR,
  diag: services.telemetry.diag,
  cleanStem: services.engine.cleanStem,
  uniqueFile: services.engine.uniqueFile,
  uniqueOutput: services.upscale.uniqueOutput,
  writeIndexEntry: services.engine.writeIndexEntry,
})

services.installer = createInstaller({
  runOnce,
  TELA_EXE,
  TELA_DOWNLOAD_MIRRORS,
  TELA_DOWNLOAD_CHUNKS,
  getPort: () => state.PORT,
  getEngineStartPending: () => state.engineStartPending,
  getDetection: () => state.detection,
  setInstalledVersionCache: (value) => { state.installedVersionCache = value },
  firstExisting: services.configStore.firstExisting,
  profileDir: services.configStore.profileDir,
  engine,
  pushState: services.telemetry.pushState,
  pushLog: services.telemetry.pushLog,
  listenerPids: services.engine.listenerPids,
  health: services.engine.health,
  stopEngine: services.engine.stopEngine,
  probeCache: services.mediaFfmpeg.probeCache,
  realFrameCache: services.mediaFfmpeg.realFrameCache,
  readConfig: services.configStore.readConfig,
  writeConfig: services.configStore.writeConfig,
  parseVersion: services.configStore.parseVersion,
  detectTela: services.configStore.detectTela,
  latestRelease: services.configStore.latestRelease,
  hasActiveWork: services.modelConfig.hasActiveWork,
})

// Local aliases used by handle() and apply() before Phase 2b route extraction
const {
  applyProfileDirs,
  refreshPaths,
  profileDir,
  ensureProfileDir,
  userPresetsDir,
  installedVersion,
  readConfig,
  withConfigMutationLock,
  readConfigForWrite,
  writeConfigFileUnlocked,
  writeConfig,
  detectTela,
  detectionSummary,
  latestRelease,
} = services.configStore

const {
  sampleSystem,
  quickState,
  pushState,
  idleTick,
  diag,
  pushLog,
} = services.telemetry

const {
  TARGET_PRESET_NAMES,
  health,
  listPresets,
  resolveTargets,
  resolvePreset,
  resolveResources,
  resolveEngineOptions,
  loadRuntimeSettingsFromConfig,
  startEngine,
  stopEngine,
  submitJob,
  pollJob,
  safeStem,
  cleanStem,
  uniqueFile,
  videoOutputDir,
  imageOutputDir,
  listImages,
  listImagesPage,
  executeImageWork,
  writeIndexEntry,
} = services.engine

const {
  upscales,
  upscaleQueue,
  recoverUpscaleRun,
  refreshOrphanUpscales,
  findRelayVae,
  findUpscalers,
  startUpscale,
  upscaleSnapshot,
  clearFinishedUpscales,
  enqueueUpscales,
  pumpUpscale,
} = services.upscale

const {
  longFilm,
  longFilmSnapshot,
  saveJob,
  startLongFilm,
  listOutputsWithProbe,
  listOutputsPage,
} = services.longfilm

const {
  SETTINGS_KEYS,
  PAGE_DEFS,
  presetConfigFor,
  savePresetFromForm,
  normaliseVersion,
  pageConfigFor,
  pageVersionFor,
  ensureConfigMigrated,
  validateVersion,
  modelPagesSnapshot,
  scanModelCandidates,
  rescanModelCandidates,
  modelConfigPayload,
  saveModelVersion,
  setActiveModelVersion,
  deleteModelVersion,
  duplicateModelVersion,
  hasActiveWork,
} = services.modelConfig

const {
  setHostCtx,
  attachToolsService,
  imageToolsSnapshot,
  loadImageToolsPreference,
  setImageToolsEnabled,
  dismissImageToolsIssue,
  recheckImageToolsAfterConfigChange,
  telaImageToolsModelNote,
} = services.imageTools

const {
  listPromptProfiles,
  savePromptProfiles,
  resolvePromptProfile,
} = services.promptProfiles

const {
  readLlmSelection,
  readNtrLlm,
  normalizeReasoningInfo,
  resolveNtrModelReasoning,
  listNtrLlmAgents,
  isSelectionBackendAvailable,
  streamActiveModel,
  resolveActiveLlmState,
  resolveActiveLlm,
  trFor,
  noModelMessage,
  noVisionMessage,
  inspectPiAiHost,
  buildLlmConfigSnapshot,
  LONG_VIDEO_IMAGE_EXTS,
  prepareLongVideoStyleProfile,
  generateLongVideoPlan,
} = services.llmBridge

const {
  probeCache,
  realFrameCache,
  extractLastFrameFile,
  concatVideos,
  probeRealFrames,
  probeAudio,
  probeClip,
  buildReferenceMap,
  extractFrames,
} = services.mediaFfmpeg

const {
  telaInstall,
  ffmpegInstall,
  pickFolder,
  readLastPickDir,
  rememberLastPickDir,
  installFfmpeg,
  installTela,
} = services.installer

async function handle(req, res, host) {
  const url = new URL(req.url, 'http://127.0.0.1')
  const sub = url.pathname.slice(ROUTE.length)
  const method = req.method || 'GET'
  // Cheap after the first call; guarantees profile paths exist before any route
  // that needs them runs.
  await ensureProfileDir().catch(() => '')
  await refreshPaths().catch(() => undefined)
  await ensureConfigMigrated()

  // One long-lived connection replaces polling: the Host pushes engine status and
  // job progress as they change, and sends a comment every 20 s to keep it open.
  if (sub === '/events' && method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    res.write(': connected\n\n')
    sseClients.add(res)
    diag(`sse connected (clients=${sseClients.size})`)
    const drop = () => {
      if (sseClients.delete(res)) diag(`sse closed (clients=${sseClients.size})`)
    }
    res.on('close', drop)
    res.on('error', drop)
    try { res.write(`data: ${JSON.stringify(quickState())}\n\n`) } catch { drop() }
    return undefined
  }

  if (sub === '/state' && method === 'GET') {
    // A failed probe must never rewrite durable state: the engine keeps 21 GB
    // pinned and /health can miss a 2.5 s deadline under load, which used to
    // flip a live engine to "stopped" and disable the submit button forever.
    // An adopted engine has no child handle, so the process check has to include it.
    const live = Boolean(engine.child || engine.adopted)
    const snapshot = live ? await health() : null
    // `starting` means "never became ready yet". Once it has, a missed health
    // probe (the engine holds ~21 GB and the probe has a 2.5 s budget) must not
    // send the panel back to the loading state.
    const status = !live ? 'stopped' : (snapshot && snapshot.ready ? 'ready' : (engine.readyAt ? 'ready' : 'starting'))
    const probeStale = Boolean(live && !snapshot && engine.readyAt)
    if (snapshot && snapshot.ready && !engine.readyAt) engine.readyAt = Date.now()
    if (status === 'ready' && engine.status !== 'ready') engine.status = 'ready'
    // Cross-check the preset's checkpoint against what the engine actually
    // serves; they can differ when a preset omits `checkpoint=`.
    if (status === 'ready' && !engine.session.served) {
      try {
        const served = await fetch(`${engineBase()}/v1/models`, { signal: AbortSignal.timeout(2000) })
        if (served.ok) {
          const payload = await served.json()
          const list = Array.isArray(payload) ? payload : (payload && Array.isArray(payload.data) ? payload.data : [])
          const first = list[0]
          engine.session.served = (first && (first.id || first.name)) || ''
        }
      } catch { /* endpoint is optional */ }
    }

    // This route is the panel's only feed, so unfinished jobs have to be pulled
    // here: nothing else asks the engine for progress, and a cached snapshot
    // would freeze every row at "排队 0%" while the render actually finishes.
    const unfinished = [...jobs.values()].filter((job) => {
      const state = job.snapshot && job.snapshot.status
      return state !== 'completed' && state !== 'failed'
    })
    if (live) {
      await Promise.all(unfinished.slice(0, 12).map((job) => pollJob(job.id).catch(() => undefined)))
    }

    const llmState = await resolveActiveLlmState(host)
    return sendJson(res, 200, {
      engine: {
        status,
        version: await installedVersion(),
        model: llmState.model,
        llmConfig: llmState.llmConfig,
        configFile: profileDir() ? path.join(profileDir(), 'cordis.patch.yml') : null,
        running: Boolean(engine.child || engine.adopted),
        parked: Boolean(engine.parked),
        adopted: Boolean(engine.adopted),
        healthOnline: Boolean(snapshot),
        probeStale,
        canSubmit: Boolean(live && ((snapshot && snapshot.ready) || engine.readyAt)),
        port: state.PORT,
        configuredPort: state.configuredPort,
        idleFreeMin: state.IDLE_FREE_MIN,
        idleStopMin: state.IDLE_STOP_MIN,
        imageOutputFormat: (await resolveEngineOptions()).imageOutputFormat,
      readyAt: engine.readyAt,
      startedAt: engine.startedAt,
        error: engine.error,
        health: snapshot,
        session: engine.session,
        preset: await resolvePreset(),
        resources: await resolveResources(),
        presets: await listPresets(),
      targets: await resolveTargets(),
        presetDir: userPresetsDir() || null,
        exe: state.detection.exe || TELA_EXE,
        models: paths.models,
        output: state.OUTPUT_DIR,
        detected: detectionSummary(),
        install: {
          running: telaInstall.running, stage: telaInstall.stage, percent: telaInstall.percent,
          received: telaInstall.received, total: telaInstall.total, asset: telaInstall.asset,
          version: telaInstall.version, error: telaInstall.error, finishedAt: telaInstall.finishedAt,
        },
        ffmpegInstall: {
          running: ffmpegInstall.running, stage: ffmpegInstall.stage, percent: ffmpegInstall.percent,
          received: ffmpegInstall.received, total: ffmpegInstall.total, error: ffmpegInstall.error,
          finishedAt: ffmpegInstall.finishedAt,
        },
      },
      modelPages: await modelPagesSnapshot(),
      promptProfiles: await listPromptProfiles(),
      jobs: [...jobs.values()].filter((job) => !job.hidden).map((job) => ({
        id: job.id,
        source: job.source,
        name: job.name,
        seed: job.seed,
        seedRandom: Boolean(job.seedRandom),
        size: job.size,
        frames: job.frames,
        seconds: job.seconds,
        promptHead: job.promptHead,
        first: job.first,
        last: job.last,
        refs: job.refs || [],
        createdAt: job.createdAt,
        completedAt: job.snapshot && job.snapshot.completed_at ? job.snapshot.completed_at * 1000 : null,
        savedTo: job.savedTo,
        status: job.snapshot?.status || 'queued',
        progress: job.snapshot?.progress ?? 0,
        elapsed: job.snapshot?.elapsed_s ?? 0,
        error: job.snapshot?.error || null,
      })),
      outputs: await listOutputsWithProbe(),
      outputDir: state.OUTPUT_DIR,
      videoDir: videoOutputDir(),
      imageDir: imageOutputDir(),
      imageBusy: state.imageWork > 0,
      imageTools: imageToolsSnapshot(),
      autoSave: state.autoSaveEnabled,
      upscales: upscaleSnapshot(),
      longFilm: longFilmSnapshot(),
      sys: await sampleSystem().catch(() => null),
      log: engine.log.slice(-200),
    })
  }

  if ((sub === '/engine/start' || sub === '/engine/ensure') && method === 'POST') {
    try {
      const body = await readJsonBody(req).catch(() => ({}))
      const pageId = String(body.page || body.pageId || 'fl')
      const versionId = String(body.versionId || '')
      const result = await startEngine(pageId, versionId)
      return sendJson(res, 200, Object.assign({ ok: true, pageId, versionId }, result))
    } catch (error) {
      return sendJson(res, error.status || 500, {
        error: String((error && error.message) || error),
        code: error.code || null,
        pageId: error.pageId || null,
        versionId: error.versionId || null,
        details: error.details || null,
      })
    }
  }

  if (sub === '/engine/stop' && method === 'POST') {
    const result = await stopEngine()
    return sendJson(res, 200, result)
  }

  // Global permission for the two chat image tools. Turning it on only
  // validates the image page configuration; it neither starts nor stops Tela.
  if (sub === '/image-tools' && method === 'GET') {
    return sendJson(res, 200, { imageTools: imageToolsSnapshot() })
  }

  if (sub === '/image-tools' && method === 'POST') {
    try {
      const body = await readJsonBody(req)
      if (body && body.dismiss === true && body.enabled === undefined) {
        const snapshot = await dismissImageToolsIssue()
        return sendJson(res, 200, { ok: true, imageTools: snapshot })
      }
      if (!body || typeof body.enabled !== 'boolean') {
        return sendJson(res, 400, { error: 'enabled 必须是 true 或 false', imageTools: imageToolsSnapshot() })
      }
      await ensureConfigMigrated().catch(() => undefined)
      const snapshot = await setImageToolsEnabled(body.enabled)
      return sendJson(res, 200, { ok: true, imageTools: snapshot })
    } catch (error) {
      return sendJson(res, error.status || 500, {
        error: String((error && error.message) || error),
        code: error.code || null,
        pageId: error.pageId || null,
        versionId: error.versionId || null,
        details: error.details || null,
        imageTools: imageToolsSnapshot(),
      })
    }
  }

if (sub === '/model-config' && method === 'GET') {
    const pageId = String(url.searchParams.get('page') || 'fl')
    if (!PAGE_DEFS[pageId]) return sendJson(res, 400, { error: '未知功能：' + pageId })
  const payload = await modelConfigPayload(pageId)
  return sendJson(res, 200, payload)
}

if (sub === '/model-candidates' && (method === 'GET' || method === 'POST')) {
  const [candidates, sys] = await Promise.all([
    method === 'POST' ? rescanModelCandidates() : scanModelCandidates(),
    sampleSystem(),
  ])
  return sendJson(res, 200, {
    candidates,
    gpuProfile: classifyGpuProfile(sys),
    scanDirs: { tela: paths.models || '', comfy: paths.comfy || '' },
  })
}

if (sub === '/model-config/suggest-companions' && method === 'POST') {
  const body = await readJsonBody(req)
  const pageId = String(body.page || '')
  if (!PAGE_DEFS[pageId]) return sendJson(res, 400, { error: '未知功能：' + pageId })
  const validKinds = PAGE_DEFS[pageId].kinds.map((k) => k.id)
  const rawKind = String(body.kind || '')
  const kind = validKinds.includes(rawKind) ? rawKind : (validKinds[0] || '')
  const checkpointPath = String(body.checkpoint || '')
  const currentFiles = body.files && typeof body.files === 'object' ? body.files : {}
  const currentLoras = Array.isArray(body.loras) ? body.loras : []
  const [candidates, sys] = await Promise.all([scanModelCandidates(), sampleSystem()])
  const gpuProfile = classifyGpuProfile(sys)
  const suggestion = suggestCompanionsForCheckpoint(
    pageId, kind, checkpointPath, currentFiles, currentLoras, candidates, gpuProfile,
  )
  const targetTier = detectPrecisionTier(checkpointPath) || gpuProfile.recommendedTier
  const rankedCandidates = rankCandidatesForPage(pageId, kind, candidates, {
    targetTier,
    gpu: gpuProfile,
  })
  return sendJson(res, 200, { ok: true, suggestion, rankedCandidates, gpuProfile })
}

if (sub === '/model-config/save' && method === 'POST') {
    const body = await readJsonBody(req)
    const pageId = String(body.page || '')
    if (!PAGE_DEFS[pageId]) return sendJson(res, 400, { error: '未知功能：' + pageId })
    try {
      const result = await saveModelVersion(pageId, body)
      return sendJson(res, 200, result)
    } catch (error) {
      return sendJson(res, error.status || 400, { error: String((error && error.message) || error) })
    }
  }

  if (sub === '/model-config/check' && method === 'POST') {
    const body = await readJsonBody(req)
    const pageId = String(body.page || '')
    if (!PAGE_DEFS[pageId]) return sendJson(res, 400, { error: '未知功能：' + pageId })
    try {
      const result = await saveModelVersion(pageId, body, { dryRun: true })
      return sendJson(res, 200, result)
    } catch (error) {
      return sendJson(res, error.status || 400, { error: String((error && error.message) || error) })
    }
  }

  if (sub === '/prompt-profiles' && method === 'GET') {
    return sendJson(res, 200, { promptProfiles: await listPromptProfiles() })
  }

  if (sub === '/prompt-profiles/save' && method === 'POST') {
    const body = await readJsonBody(req)
    try {
      const promptProfiles = await savePromptProfiles(body && body.profiles)
      return sendJson(res, 200, { ok: true, promptProfiles })
    } catch (error) {
      return sendJson(res, error.status || 400, { error: String((error && error.message) || error) })
    }
  }

  if (sub === '/model-config/active' && method === 'POST') {
    if (hasActiveWork()) return sendJson(res, 409, { error: '当前有任务正在运行，完成后再切换模型版本' })
    const body = await readJsonBody(req)
    const pageId = String(body.page || '')
    if (!PAGE_DEFS[pageId]) return sendJson(res, 400, { error: '未知功能：' + pageId })
    try {
      const result = await setActiveModelVersion(pageId, String(body.versionId || ''))
      return sendJson(res, 200, result)
    } catch (error) {
      return sendJson(res, error.status || 400, { error: String((error && error.message) || error) })
    }
  }

  if (sub === '/model-config/delete' && method === 'POST') {
    if (hasActiveWork()) return sendJson(res, 409, { error: '当前有任务正在运行，完成后再删除模型版本' })
    const body = await readJsonBody(req)
    const pageId = String(body.page || '')
    if (!PAGE_DEFS[pageId]) return sendJson(res, 400, { error: '未知功能：' + pageId })
    try {
      const result = await deleteModelVersion(pageId, String(body.versionId || ''))
      return sendJson(res, 200, result)
    } catch (error) {
      return sendJson(res, error.status || 400, { error: String((error && error.message) || error) })
    }
  }

  if (sub === '/model-config/duplicate' && method === 'POST') {
    const body = await readJsonBody(req)
    const pageId = String(body.page || '')
    if (!PAGE_DEFS[pageId]) return sendJson(res, 400, { error: '未知功能：' + pageId })
    try {
      const result = await duplicateModelVersion(pageId, String(body.versionId || ''))
      return sendJson(res, 200, result)
    } catch (error) {
      return sendJson(res, error.status || 400, { error: String((error && error.message) || error) })
    }
  }

  if (sub === '/jobs' && method === 'POST') {
    if (telaInstall.running) {
      return sendJson(res, 409, { error: '正在安装或更新 tela，请完成后再提交任务' })
    }
    // An adopted engine has no child handle but is perfectly usable.
    const live = Boolean(engine.child || engine.adopted)
    const snapshot = live ? await health() : null
    if (!snapshot || !snapshot.ready) {
      diag(`jobs rejected child=${Boolean(engine.child)} adopted=${Boolean(engine.adopted)} health=${Boolean(snapshot)}`)
      return sendJson(res, 409, {
        error: live ? '引擎还在加载权重，稍等它就绪' : '引擎没有在运行，先点「启动当前功能引擎」',
      })
    }
    const body = await readJsonBody(req)
    diag(`jobs submit first=${body.first || '-'} last=${body.last || '-'} size=${body.size} frames=${body.frames} prompt=${String(body.prompt || '').length}ch`)
  try {
    const record = await submitJob(body)
    diag(`jobs accepted id=${record.id}`)
    return sendJson(res, 200, record)
  } catch (error) {
    diag(`jobs failed: ${String(error && error.message || error)}`)
    if (error && error.statusCode === 400) {
      return sendJson(res, 400, { error: String(error.message || error) })
    }
    throw error
  }
  }

  // Synchronous image work. Unlike a video job there is no queue id to poll:
  // the engine returns the finished bytes in this request. The three routes
  // share one lock because only one request may use the engine at a time.
  const imageRoute = sub === '/image/generate'
    ? 'text'
    : (sub === '/image/edit' ? 'edit' : (sub === '/image/redraw' ? 'redraw' : ''))
  if (imageRoute && method === 'POST') {
    try {
      const body = await readJsonBody(req).catch(() => ({}))
      const result = await executeImageWork(imageRoute, body)
      return sendJson(res, 200, result)
    } catch (error) {
      const message = String(error && error.message || error)
      diag(`image generation failed: ${message}`)
      const videoVaeHint = imageRoute !== 'text' && /video VAE encoder not found/i.test(message)
        ? '。图生图/改图需要视频 VAE：请在对应的图片模型版本里选择「视频 VAE」'
        : ''
      return sendJson(res, error.status || 400, { error: message + videoVaeHint })
    }
  }

  // Long-video dynamic plan: the model decides the segment count and each
  // segment's frame count before any final prompt is written. Segment prompts
  // are written later, during the long-film run, from the real first frames.
  if (sub === '/long-video/plan' && method === 'POST') {
    const body = await readJsonBody(req)
    const language = body.language === 'en' ? 'en' : 'zh'
    const mode = body.mode === 'firstframe' ? 'firstframe' : 'text'
    const idea = String(body.idea || '').trim()
    const firstFile = String(body.first || '').trim()
    const tr = (zh, en) => (language === 'en' ? en : zh)
    if (mode === 'text' && !idea) {
      return sendJson(res, 400, { error: tr('先写整体想法', 'Write the overall story idea first.') })
    }
    if (mode === 'firstframe') {
      if (!firstFile) {
        return sendJson(res, 400, { error: tr('先上传第 1 段首帧', 'Upload the first frame for the first clip first.') })
      }
      if (!existsSync(firstFile) || !LONG_VIDEO_IMAGE_EXTS.has(path.extname(firstFile).toLowerCase())) {
        return sendJson(res, 400, { error: tr('首帧图片不存在或格式不支持', 'The first-frame image is missing or not a supported image file.') })
      }
    }
    const llm = host && host.ctx ? host.ctx.get('llm') : undefined
    const selection = await resolveActiveLlm(host)
    const attachments = host && host.ctx ? host.ctx.get('attachments') : undefined
    if (!selection || !isSelectionBackendAvailable(host, selection)) {
      return sendJson(res, 503, { error: noModelMessage(selection, language) })
    }
    if (mode === 'firstframe' && selection.source !== 'ntr' && !attachments) {
      return sendJson(res, 503, { error: tr('这个 DSH 里没有可用的附件服务', 'No DSH attachment service is available.') })
    }
    try {
      const result = await generateLongVideoPlan({
        host, llm, selection, attachments, mode, idea, firstFile,
      })
      const totalFrames = result.plan.segments.reduce((sum, segment) => sum + segment.frames, 0)
      diag(`long-video plan ${selection.provider}${selection.model ? '/' + selection.model : ''} mode=${mode} segments=${result.plan.segments.length} frames=${totalFrames} images=${mode === 'firstframe' ? 1 : 0} repairs=${result.retries}`)
      return sendJson(res, 200, {
        plan: result.plan,
        mode,
        provider: selection.provider,
        model: selection.model,
        images: mode === 'firstframe' ? 1 : 0,
        retries: result.retries,
        totalFrames,
        totalSeconds: Number(longVideoFramesToSeconds(totalFrames).toFixed(3)),
      })
    } catch (error) {
      const issues = Array.isArray(error && error.details) ? error.details : []
      const message = issues.length
        ? tr('AI 长视频计划未通过校验：' + issues.join('；'), 'The AI long-video plan failed validation: ' + issues.join('; '))
        : tr('生成 AI 长视频计划失败：' + String((error && error.message) || error), 'Failed to generate the AI long-video plan: ' + String((error && error.message) || error))
      diag(`long-video plan failed: ${message}`)
      return sendJson(res, Number(error && error.status) || 502, {
        error: message,
        details: issues.length ? issues : null,
      })
    }
  }

  // Long video: run the segment list in order, chaining the last frame of each
  // clip into the next shot's first frame, then merge everything at the end.
  if (sub === '/long-film/start' && method === 'POST') {
    if (telaInstall.running) {
      return sendJson(res, 409, { error: '正在安装或更新 tela，请完成后再开始长视频' })
    }
    const live = Boolean(engine.child || engine.adopted)
    const snapshot = live ? await health() : null
    if (!snapshot || !snapshot.ready) {
      return sendJson(res, 409, {
        error: live ? '引擎还在加载权重，等它就绪' : '引擎没有在运行，先点「启动当前功能引擎」',
      })
    }
    if (longFilm.running) return sendJson(res, 409, { error: '已经有一条长视频在跑' })
    const longConfig = await readConfig()
    const longFl = pageVersionFor(longConfig, 'fl', pageConfigFor(longConfig, 'fl') && pageConfigFor(longConfig, 'fl').activeVersionId)
    if ((longFl && longFl.kind === 'latent')
      || (engine.session && engine.session.kind === 'latent')) {
    return sendJson(res, 400, { error: '长视频暂不支持二采；请先在首尾帧页切换回 Pika H3 或其他 H3。' })
    }
    const body = await readJsonBody(req)
    const shots = Array.isArray(body.shots) ? body.shots : []
    const language = body.lang === 'en' ? 'en' : 'zh'
    const tr = (zh, en) => (language === 'en' ? en : zh)
    const dynamicInput = body.dynamic && typeof body.dynamic === 'object' && !Array.isArray(body.dynamic)
      ? body.dynamic
      : null
    let dynamic = null
    if (dynamicInput) {
      const checkedPlan = validateLongVideoPlan(dynamicInput.plan)
      if (!checkedPlan.ok) {
        return sendJson(res, 400, {
          error: tr(
            'AI 长视频计划无效：' + checkedPlan.issues.join('；'),
            'Invalid AI long-video plan: ' + checkedPlan.issues.join('; '),
          ),
          details: checkedPlan.issues,
        })
      }
      const plan = checkedPlan.plan
      if (shots.length !== plan.segments.length) {
        return sendJson(res, 400, {
          error: tr(
            '片段列表与 AI 计划数量不一致，请重新生成 AI 计划',
            'The shot list does not match the AI plan. Regenerate the AI plan.',
          ),
        })
      }
      const mode = dynamicInput.mode === 'firstframe' ? 'firstframe' : 'text'
      if (mode === 'firstframe') {
        const firstFrame = String(shots[0] && shots[0].first || '').trim()
        if (!firstFrame) {
          return sendJson(res, 400, {
            error: tr('先上传第 1 段首帧', 'Upload the first frame for the first clip first.'),
          })
        }
        if (!existsSync(firstFrame) || !LONG_VIDEO_IMAGE_EXTS.has(path.extname(firstFrame).toLowerCase())) {
          return sendJson(res, 400, {
            error: tr('首帧图片不存在或格式不支持', 'The first-frame image is missing or not a supported image file.'),
          })
        }
      }
      for (let i = 0; i < shots.length; i += 1) {
        if (!shots[i].size) {
          return sendJson(res, 400, {
            error: tr('第 ' + (i + 1) + ' 段缺少尺寸', 'Clip ' + (i + 1) + ' is missing its size.'),
          })
        }
        shots[i].frames = plan.segments[i].frames
        shots[i].prompt = ''
      }
      // Text-only plans promise that clip 1 has no real starting image. Never
      // let an uploaded first frame leak into that mode; first-frame plans are
      // the only dynamic mode that uses it.
      if (mode === 'text' && shots[0]) shots[0].first = ''
      const llm = host && host.ctx ? host.ctx.get('llm') : undefined
      const selection = await resolveActiveLlm(host)
      const attachments = host && host.ctx ? host.ctx.get('attachments') : undefined
      if (!selection || !isSelectionBackendAvailable(host, selection)) {
        return sendJson(res, 503, { error: noModelMessage(selection, language) })
      }
      if (selection.source !== 'ntr' && !attachments) {
        return sendJson(res, 503, { error: tr('这个 DSH 里没有可用的附件服务', 'No DSH attachment service is available.') })
      }
      const profile = prepareLongVideoStyleProfile(
        await resolvePromptProfile('long', dynamicInput.promptProfileId),
      )
      dynamic = {
        plan,
        mode,
        idea: String(dynamicInput.idea || body.idea || '').trim(),
        profile,
        host,
        llm,
        selection,
        attachments,
      }
    } else {
      if (shots.length < 2) return sendJson(res, 400, { error: '至少需要 2 个片段，每段都要有提示词' })
      for (let i = 0; i < shots.length; i += 1) {
        if (!String(shots[i].prompt || '').trim()) {
          return sendJson(res, 400, { error: '第 ' + (i + 1) + ' 段没有提示词' })
        }
        if (!shots[i].size || !shots[i].frames) {
          return sendJson(res, 400, { error: '第 ' + (i + 1) + ' 段缺少尺寸或帧数' })
        }
      }
    }
    const result = await startLongFilm(shots, String(body.name || '').trim(), body.lang, dynamic)
    return sendJson(res, 200, result)
  }

  if (sub === '/long-film/cancel' && method === 'POST') {
    if (!longFilm.running) return sendJson(res, 400, { error: '现在没有在跑长视频' })
    longFilm.cancelRequested = true
    pushState(true)
    return sendJson(res, 200, longFilmSnapshot())
  }

  // Read-only: compare the installed binary with the latest GitHub release.
  if (sub === '/update' && method === 'GET') {
    if (url.searchParams.get('refresh') === '1') state.installedVersionCache = null
    const installed = await installedVersion()
    let latest = null
    let error = null
    try {
      latest = await latestRelease()
    } catch (failure) {
      error = String((failure && failure.message) || failure)
    }
    const cmp = installed && latest && latest.tag ? compareVersions(installed, latest.tag) : null
    const hasUpdate = Boolean(
      installed && latest && latest.tag
      && (cmp !== null ? cmp < 0 : installed.replace(/^v/i, '') !== latest.tag.replace(/^v/i, '')),
    )
    const upToDate = Boolean(installed && latest && latest.tag && !hasUpdate)
    diag(`update check installed=${installed} latest=${latest && latest.tag} cmp=${cmp} hasUpdate=${hasUpdate} error=${error || '-'}`)
    return sendJson(res, 200, {
      installed,
      latest: latest ? latest.tag : null,
      publishedAt: latest ? latest.publishedAt : null,
      url: latest ? latest.url : null,
      upToDate,
      hasUpdate,
      newerThanLatest: cmp !== null && cmp > 0,
      error,
    })
  }

  // Client-side capability probe: the page reports what it actually resolved.
  if (sub === '/diag' && method === 'POST') {
    const body = await readJsonBody(req)
    diag(`client diag: ${String(body && body.text || '').slice(0, 400)}`)
    return sendJson(res, 200, { ok: true })
  }

  // Re-run discovery: the user may have installed or moved tela since load.
  if (sub === '/scan' && method === 'POST') {
    await detectTela()
    return sendJson(res, 200, { detected: detectionSummary() })
  }

  if (sub === '/upscalers' && method === 'GET') {
    const config = await readConfig().catch(() => ({}))
    const upscalePage = pageConfigFor(config, 'upscale')
    const active = pageVersionFor(config, 'upscale', upscalePage && upscalePage.activeVersionId)
    const vaePath = (active && active.files && active.files.upscalerVae) || findRelayVae(2) || ''
    return sendJson(res, 200, {
      items: await findUpscalers(),
      vae: {
        path: vaePath,
        expected: vaePath,
      },
      configured: {
        model: (active && active.files && active.files.upscaler) || config.upscaleModel || '',
        modelsDir: paths.models || '',
      },
      vramTotalMB: sysCache.value ? sysCache.value.vramTotalMB : null,
    })
  }

  if (sub === '/upscale' && method === 'POST') {
    const body = await readJsonBody(req)
    try {
      const started = await enqueueUpscales({
        sources: body.sources || body.source,
      })
      return sendJson(res, 200, started)
    } catch (error) {
      return sendJson(res, error.status || 500, {
        error: String((error && error.message) || error),
        code: error.code || null,
        pageId: error.pageId || null,
        versionId: error.versionId || null,
        details: error.details || null,
      })
    }
  }

  if (sub === '/upscale/clear' && method === 'POST') {
    const removed = clearFinishedUpscales()
    if (removed) pushState(true)
    return sendJson(res, 200, { removed })
  }

  // "Clear draft" clears finished Person replacement results. Active/queued jobs are
  // left alone: the engine cannot interrupt them, and they have their own list
  // in the panel. Hidden completed/failed jobs stay in memory for auto-save but
  // are omitted from the state lists.
  if (sub === '/jobs/clear' && method === 'POST') {
    const body = await readJsonBody(req)
    if (String(body.kind || '') !== 'remake') {
      return sendJson(res, 400, { error: 'Unsupported result kind.' })
    }
    let cleared = 0
    for (const job of jobs.values()) {
      if (job.hidden) continue
      if (!/^(?:人物替换|换人|person-replacement-|person-swap-)/i.test(job.name || '')) continue
      const status = (job.snapshot && job.snapshot.status) || 'queued'
      if (status !== 'completed' && status !== 'failed') continue
      job.hidden = true
      cleared += 1
    }
    if (cleared) pushState(true)
    return sendJson(res, 200, { kind: 'remake', cleared })
  }

  if (sub === '/upscale/cancel' && method === 'POST') {
    const body = await readJsonBody(req)
    const record = upscales.get(String(body.id || ''))
    if (!record) return sendJson(res, 404, { error: '没有这条超分任务' })
    // An adopted orphan has no handle here; marking it failed would lie while the
    // GPU keeps working.
    if (record.status === 'orphan' || !record.child) {
      if (record.status === 'orphan') {
        return sendJson(res, 409, { error: '这是上次会话遗留的进程，面板无法取消：请在任务管理器结束 tela.exe' })
      }
    }
    if (record.child) {
      try { record.child.kill() } catch { /* already gone */ }
    }
    record.cancelled = true
    record.status = 'failed'
    record.error = '已取消'
    pushState(true)
    return sendJson(res, 200, { id: record.id, status: record.status })
  }

  // Manual equivalent of the idle policy: park the weights, keep the process.
  if (sub === '/free' && method === 'POST') {
    if (!(engine.child || engine.adopted)) return sendJson(res, 409, { error: '引擎没有在运行' })
    try {
      const upstream = await fetch(`${engineBase()}/free`, { method: 'POST', signal: AbortSignal.timeout(60000) })
      engine.parked = true
      state.lastAction = Date.now()
      pushState(true)
      diag(`manual free: engine parked (http ${upstream.status})`)
      return sendJson(res, 200, { parked: true, ok: upstream.ok })
    } catch (error) {
      return sendJson(res, 502, { error: '释放失败：' + String((error && error.message) || error) })
    }
  }

  // Remember which preset to start with. Takes effect on the next engine start.
  if (sub === '/preset' && method === 'POST') {
    const body = await readJsonBody(req)
    const target = String(body.path || '')
    if (!target || !existsSync(target)) return sendJson(res, 400, { error: '这个预设文件不存在' })
    await writeConfig({ preset: target })
    diag(`preset selected ${target}`)
    return sendJson(res, 200, { preset: target })
  }

  if (sub === '/settings' && method === 'GET') {
    const config = await readConfig()
    const resources = await resolveResources()
    const engineOptions = normalizeEngineOptions(config.engineOptions || DEFAULT_ENGINE_OPTIONS)
    let extraArgsWarnings = []
    if (engineOptions.extraArgs) {
      try {
        extraArgsWarnings = parseExtraArgs(engineOptions.extraArgs, engineOptions, resources).warnings
      } catch (error) {
        extraArgsWarnings = [String((error && error.message) || error)]
      }
    }
    return sendJson(res, 200, {
      settings: {
        exe: config.exe || '',
        modelsDir: config.modelsDir || '',
        comfyDir: config.comfyDir || '',
        textEncoder: config.textEncoder || '',
        upscaleModel: config.upscaleModel || '',
        port: state.configuredPort,
        idleFreeMin: state.IDLE_FREE_MIN,
        idleStopMin: state.IDLE_STOP_MIN,
        vramBudget: resources.vramBudget,
        gpuLimit: resources.gpuLimit,
        engineOptions,
      },
      effective: {
        ...paths,
        port: state.PORT,
        configuredPort: state.configuredPort,
        engineRunning: Boolean(engine.child || engine.adopted),
        idleFreeMin: state.IDLE_FREE_MIN,
        idleStopMin: state.IDLE_STOP_MIN,
        vramBudget: resources.vramBudget,
        gpuLimit: resources.gpuLimit,
        imageOutputFormat: engineOptions.imageOutputFormat,
      },
      detected: {
        exe: state.detection.exe || '',
        version: state.detection.version || '',
        modelsDir: state.detection.doctor && state.detection.doctor.models ? state.detection.doctor.models.dir : '',
      },
      extraArgsWarnings,
    })
  }

  if (sub === '/settings' && method === 'POST') {
    const body = await readJsonBody(req)
    let result
    try {
      result = await withConfigMutationLock(async () => {
        const currentConfig = await readConfigForWrite()
        const currentResources = {
          vramBudget: VRAM_CHOICES.includes(currentConfig.vramBudget) ? currentConfig.vramBudget : 'auto',
          gpuLimit: GPU_CHOICES.includes(Number(currentConfig.gpuLimit)) ? Number(currentConfig.gpuLimit) : 100,
        }
        const currentEngineOptions = normalizeEngineOptions(currentConfig.engineOptions || DEFAULT_ENGINE_OPTIONS)
        const patch = {}
        let pathChanged = false
        let restartAffecting = false

        for (const key of SETTINGS_KEYS) {
          if (!(key in body)) continue
          if (body[key] !== undefined && body[key] !== null && typeof body[key] !== 'string') {
            throw Object.assign(new Error(key + ' 必须是字符串'), { status: 400 })
          }
          const value = String(body[key] || '').trim()
          if (value) {
            let stats = null
            try { stats = await fsp.stat(value) } catch { stats = null }
            if (!stats) {
              throw Object.assign(new Error(key + ' 指向的路径不存在：' + value), { status: 400 })
            }
            const wantsDir = key === 'modelsDir' || key === 'comfyDir'
            if (wantsDir && !stats.isDirectory()) {
              throw Object.assign(new Error(key + ' 要填文件夹，不是文件：' + value), { status: 400 })
            }
            if (!wantsDir && !stats.isFile()) {
              throw Object.assign(new Error(key + ' 要填文件，不是文件夹：' + value), { status: 400 })
            }
          }
          if ((currentConfig[key] || '') !== value) {
            pathChanged = true
            restartAffecting = true
          }
          patch[key] = value
        }

        let nextPort = state.configuredPort
        if ('port' in body) {
          nextPort = validatePort(body.port, DEFAULT_PORT)
          patch.port = nextPort
          if (nextPort !== state.configuredPort) restartAffecting = true
        }

        let nextIdleFree = state.IDLE_FREE_MIN
        if ('idleFreeMin' in body) {
          nextIdleFree = validateIdleMinutes(body.idleFreeMin, '闲置释放显存时间', DEFAULT_IDLE_FREE_MIN)
          patch.idleFreeMin = nextIdleFree
        }

        let nextIdleStop = state.IDLE_STOP_MIN
        if ('idleStopMin' in body) {
          nextIdleStop = validateIdleMinutes(body.idleStopMin, '闲置自动停止时间', DEFAULT_IDLE_STOP_MIN)
          patch.idleStopMin = nextIdleStop
        }

        const nextResources = { ...currentResources }
        if ('vramBudget' in body) {
          const value = String(body.vramBudget || 'auto')
          if (!VRAM_CHOICES.includes(value)) throw Object.assign(new Error('不支持的显存上限'), { status: 400 })
          patch.vramBudget = value
          nextResources.vramBudget = value
          if (value !== currentResources.vramBudget) restartAffecting = true
        }
        if ('gpuLimit' in body) {
          const limit = Number(body.gpuLimit)
          if (!GPU_CHOICES.includes(limit)) throw Object.assign(new Error('不支持的 GPU 上限'), { status: 400 })
          patch.gpuLimit = limit
          nextResources.gpuLimit = limit
          if (limit !== currentResources.gpuLimit) restartAffecting = true
        }

        let nextEngineOptions = currentEngineOptions
        let extraArgsWarnings = []
        if ('engineOptions' in body) {
          const validated = validateEngineOptions(body.engineOptions, currentEngineOptions, nextResources)
          nextEngineOptions = validated.options
          extraArgsWarnings = validated.warnings
          if (JSON.stringify(nextEngineOptions) !== JSON.stringify(currentEngineOptions)) {
            const nonRestart = nextEngineOptions.imageOutputFormat !== currentEngineOptions.imageOutputFormat
              && JSON.stringify({ ...nextEngineOptions, imageOutputFormat: 'png' })
                === JSON.stringify({ ...currentEngineOptions, imageOutputFormat: 'png' })
            if (!nonRestart) restartAffecting = true
          }
          patch.engineOptions = nextEngineOptions
        } else if (nextEngineOptions.extraArgs) {
          try {
            extraArgsWarnings = parseExtraArgs(nextEngineOptions.extraArgs, nextEngineOptions, nextResources).warnings
          } catch { /* surfaced via GET /settings */ }
        }

        await writeConfigFileUnlocked(Object.assign({}, currentConfig, patch))
        return {
          patch, pathChanged, restartAffecting,
          nextPort, nextIdleFree, nextIdleStop,
          nextResources, nextEngineOptions, extraArgsWarnings,
        }
      })
    } catch (error) {
      return sendJson(res, error.status || 400, { error: error.message })
    }

    state.configuredPort = result.nextPort
    if (!engine.child && !engine.adopted && state.engineStartPending === 0) state.PORT = state.configuredPort
    state.IDLE_FREE_MIN = result.nextIdleFree
    state.IDLE_STOP_MIN = result.nextIdleStop

    if ('exe' in result.patch) {
      telaInstall.error = ''
      telaInstall.finishedAt = 0
    }
    if (result.pathChanged) {
      await refreshPaths()
      await detectTela()
    }
    const engineRunning = Boolean(engine.child || engine.adopted)
    diag(`settings updated models=${paths.models} comfy=${paths.comfy || '-'} port=${state.PORT}/${state.configuredPort} restart=${result.restartAffecting && engineRunning}`)
    pushState(true)
    return sendJson(res, 200, {
      effective: {
        ...paths,
        port: state.PORT,
        configuredPort: state.configuredPort,
        engineRunning,
        idleFreeMin: state.IDLE_FREE_MIN,
        idleStopMin: state.IDLE_STOP_MIN,
        vramBudget: result.nextResources.vramBudget,
        gpuLimit: result.nextResources.gpuLimit,
        imageOutputFormat: result.nextEngineOptions.imageOutputFormat,
      },
      detected: detectionSummary(),
      engineOptions: result.nextEngineOptions,
      extraArgsWarnings: result.extraArgsWarnings,
      restartRequired: Boolean(result.restartAffecting && engineRunning),
    })
  }

  if (sub === '/llm-config' && method === 'GET') {
    return sendJson(res, 200, await buildLlmConfigSnapshot(host))
  }

  if (sub === '/llm-model-info' && method === 'GET') {
    const provider = String(url.searchParams.get('provider') || '').trim()
    const model = String(url.searchParams.get('model') || '').trim()
    if (!provider || !model) {
      return sendJson(res, 400, { error: 'provider and model are required' })
    }
    const llm = host && host.ctx ? host.ctx.get('llm') : undefined
    if (!llm || typeof llm.resolveModelInfo !== 'function') {
      return sendJson(res, 200, { provider, model, reasoning: null, vision: null })
    }
    const resolved = await llm.resolveModelInfo(provider, model).catch(() => null)
    return sendJson(res, 200, {
      provider,
      model,
      reasoning: normalizeReasoningInfo(resolved && resolved.reasoning),
      vision: resolved ? isModelVisionCapable(resolved) : null,
    })
  }

  if (sub === '/llm-config' && method === 'POST') {
    const body = await readJsonBody(req)
    const lang = body && body.language === 'en' ? 'en' : 'zh'
    const tr = (zh, en) => trFor(lang, zh, en)
    if (body && body.reasoningEffort !== undefined && body.reasoningEffort !== null && typeof body.reasoningEffort !== 'string') {
      return sendJson(res, 400, { error: tr('思考等级参数必须是字符串', 'Thinking level must be a string.') })
    }
    const next = normalizeLlmSelection(body)
    if (next.reasoningEffort && next.reasoningEffort.length > 128) {
      return sendJson(res, 400, { error: tr('思考等级参数过长', 'Thinking level value is too long.') })
    }
    if (body && body.mode === 'dsh' && next.mode !== 'dsh') {
      return sendJson(res, 400, { error: tr('请选择具体的提供方和模型', 'Select both a provider and a model.') })
    }
    if (body && body.mode === 'ntr' && next.mode !== 'ntr') {
      return sendJson(res, 400, { error: tr('请选择具体的 NTR ACP 智能体', 'Select an NTR ACP agent.') })
    }
    if (next.mode === 'ntr') {
      const ntrLlm = readNtrLlm(host)
      if (!ntrLlm) {
        return sendJson(res, 503, { error: tr('当前 DSH 未检测到 dsh-ntr 的 ntrLlm 服务', 'The dsh-ntr ntrLlm service is unavailable.') })
      }
      const agents = listNtrLlmAgents(host)
      const matchedAgent = agents.find((a) => a.id === next.provider)
      if (!matchedAgent) {
        return sendJson(res, 400, { error: tr(`未找到 NTR ACP 智能体「${next.provider}」`, `NTR ACP agent "${next.provider}" was not found.`) })
      }
      if (next.model && matchedAgent.models.length > 0 && !matchedAgent.models.some((m) => m.id === next.model)) {
        return sendJson(res, 400, {
          error: tr(
            `NTR ACP 智能体「${next.provider}」下未找到模型「${next.model}」`,
            `Model "${next.model}" was not found under NTR ACP agent "${next.provider}".`,
          ),
        })
      }
      if (next.reasoningEffort) {
        const reasoning = resolveNtrModelReasoning(matchedAgent, next.model)
        if (reasoning && !reasoning.efforts.some((e) => e.id === next.reasoningEffort)) {
          return sendJson(res, 400, {
            error: tr(
              `NTR ACP 智能体「${next.provider}」${next.model ? `（${next.model}）` : ''}不支持思考等级「${next.reasoningEffort}」`,
              `NTR ACP agent "${next.provider}"${next.model ? ` (${next.model})` : ''} does not support thinking level "${next.reasoningEffort}".`,
            ),
          })
        }
      }
    } else if (next.mode === 'dsh') {
      const llm = host && host.ctx ? host.ctx.get('llm') : undefined
      if (!llm) {
        return sendJson(res, 503, { error: tr('当前 DSH 没有可用的 LLM 服务', 'The host LLM service is unavailable.') })
      }
      if (typeof llm.listProviders === 'function' && typeof llm.listModels === 'function') {
        let providerList = []
        try {
          providerList = await llm.listProviders()
        } catch { providerList = [] }
        const hasProvider = Array.isArray(providerList) && providerList.some((p) => p && p.id === next.provider)
        if (!hasProvider) {
          return sendJson(res, 400, { error: tr(`未找到提供方「${next.provider}」`, `Provider "${next.provider}" was not found.`) })
        }
        const modelList = await llm.listModels(next.provider).catch(() => null)
        if (Array.isArray(modelList) && !modelList.some((m) => m && m.id === next.model)) {
          return sendJson(res, 400, {
            error: tr(
              `提供方「${next.provider}」下未找到模型「${next.model}」（若刚添加自定义提供方，请确认 API Key 已配置）`,
              `Model "${next.model}" was not found under provider "${next.provider}" (check the API key if it was just added).`,
            ),
          })
        }
      }
      if (next.reasoningEffort && typeof llm.resolveModelInfo === 'function') {
        const resolved = await llm.resolveModelInfo(next.provider, next.model).catch(() => null)
        const reasoning = normalizeReasoningInfo(resolved && resolved.reasoning)
        if (reasoning && !reasoning.efforts.some((e) => e.id === next.reasoningEffort)) {
          return sendJson(res, 400, {
            error: tr(
              `模型「${next.provider}/${next.model}」不支持思考等级「${next.reasoningEffort}」`,
              `Model "${next.provider}/${next.model}" does not support thinking level "${next.reasoningEffort}".`,
            ),
          })
        }
      }
    }
    await writeConfig({ llm: next })
    diag(`llm-config updated mode=${next.mode}${next.mode !== 'default' ? ` ${next.provider}/${next.model || '(default)'}${next.reasoningEffort ? ` effort=${next.reasoningEffort}` : ''}` : ''}`)
    return sendJson(res, 200, await buildLlmConfigSnapshot(host))
  }

  if (sub === '/llm-config/discover' && method === 'POST') {
    const body = await readJsonBody(req)
    const lang = body && body.language === 'en' ? 'en' : 'zh'
    const tr = (zh, en) => trFor(lang, zh, en)
    const info = await inspectPiAiHost(host)
    if (!info.canDiscover) {
      return sendJson(res, 501, {
        error: tr('当前 DSH 宿主不支持自动拉取模型列表，请手动填写模型 ID', 'This DSH host does not support model discovery. Enter model IDs manually.'),
      })
    }
    const api = String(body.api || 'openai-completions').trim() || 'openai-completions'
    if (!SUPPORTED_PI_AI_PROTOCOLS.includes(api)) {
      return sendJson(res, 400, { error: tr(`不支持的协议：${api}`, `Unsupported protocol: ${api}`) })
    }
    const provider = String(body.provider || '').trim()
    const baseURL = String(body.baseURL || '').trim().replace(/\/+$/, '')
    if (!provider && (!baseURL || !isValidHttpUrl(baseURL))) {
      return sendJson(res, 400, { error: tr('请先填写有效的接口地址（http:// 或 https://，不含查询参数或用户名密码）', 'Enter a valid base URL (http:// or https:// without query or credentials) first.') })
    }
    const keyCheck = normalizeApiKeyInput(body.apiKey)
    if (!keyCheck.ok) return sendJson(res, 400, { error: keyCheck.error })
    const request = { api }
    // Omit provider when it matches a built-in catalog route so discoverModels queries baseURL instead of the offline catalog.
    if (provider && !info.catalogRoutes.includes(provider)) request.provider = provider
    if (baseURL) request.baseURL = baseURL
    // Omit apiKey when blank so DSH reuses the stored credential for an existing provider.
    if (keyCheck.value) request.apiKey = keyCheck.value
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 25000)
    try {
      const discovered = await info.llm.discoverModels(info.settingsNs, request, controller.signal)
      const models = (Array.isArray(discovered) ? discovered : []).map((m) => {
        const modalities = Array.isArray(m && m.inputModalities) ? m.inputModalities : []
        const entry = {
          id: String(m && m.id || '').trim(),
          name: typeof m.name === 'string' && m.name.trim() ? m.name.trim() : String(m && m.id || '').trim(),
          vision: modalities.includes('image'),
        }
        if (Number.isInteger(m.contextWindow) && m.contextWindow > 0) entry.contextWindow = m.contextWindow
        if (Number.isInteger(m.maxTokens) && m.maxTokens > 0) entry.maxTokens = m.maxTokens
        return entry
      }).filter((m) => m.id)
      return sendJson(res, 200, { models })
    } catch (error) {
      return sendJson(res, 502, { error: String(error && error.message || error) })
    } finally {
      clearTimeout(timer)
    }
  }

  if (sub === '/llm-config/provider' && method === 'POST') {
    const body = await readJsonBody(req)
    const lang = body && body.language === 'en' ? 'en' : 'zh'
    const tr = (zh, en) => trFor(lang, zh, en)
    const info = await inspectPiAiHost(host)
    if (!info.canManageProviders) {
      return sendJson(res, 501, {
        error: tr(
          '当前 DSH 宿主未开放可写的 llm-pi-ai 模型配置，请在 DSH 官方「设置 → 模型」中添加自定义提供方',
          'This DSH host does not expose writable llm-pi-ai settings. Add the custom provider in DSH Settings -> Models.',
        ),
      })
    }
    const editing = Boolean(body.editing)
    const valueProviders = info.descriptor && info.descriptor.value && info.descriptor.value.providers
      && typeof info.descriptor.value.providers === 'object'
      ? info.descriptor.value.providers
      : {}
    const userProviders = info.descriptor && info.descriptor.user && info.descriptor.user.providers
      && typeof info.descriptor.user.providers === 'object'
      ? info.descriptor.user.providers
      : {}
    const rawRoute = String(body.route || '').trim()
    // Clone strictly from user-layer overrides so schema defaults and evaluated expressions never leak into cordis.patch.yml.
    const existingProfile = Object.prototype.hasOwnProperty.call(userProviders, rawRoute)
      ? userProviders[rawRoute]
      : null
    if (editing && !existingProfile) {
      return sendJson(res, 404, {
        error: tr(
          `未找到用户自定义的提供方「${rawRoute}」，无法在此编辑`,
          `User-configured provider "${rawRoute}" was not found for editing.`,
        ),
      })
    }
    let liveProviderIds = []
    if (info.llm && typeof info.llm.listProviders === 'function') {
      try {
        const rawLive = await info.llm.listProviders()
        liveProviderIds = (Array.isArray(rawLive) ? rawLive : []).map((p) => p && p.id).filter(Boolean)
      } catch { liveProviderIds = [] }
    }
    const takenRoutes = Array.from(new Set([
      ...Object.keys(valueProviders),
      ...Object.keys(userProviders),
      ...liveProviderIds,
      ...info.catalogRoutes,
    ]))
    const validated = validateCustomProviderInput(body, {
      editing,
      existingProfile,
      takenRoutes,
      catalogRoutes: info.catalogRoutes,
    })
    if (!validated.ok) return sendJson(res, 400, { error: validated.error })

    if (validated.apiKey && !info.credentialsWritable) {
      return sendJson(res, 503, {
        error: tr(
          '当前 DSH 宿主没有可写的凭据服务，无法安全保存 API Key；请在 DSH 官方配置或环境变量中设置 ' + validated.apiKeyEnv,
          'This DSH host has no writable credential store to save the API key securely. Set ' + validated.apiKeyEnv + ' in DSH settings or environment.',
        ),
      })
    }

    // Protect pre-existing credentials on create so a new route never silently overwrites an unrelated env/file secret.
    let keyAlreadyConfigured = false
    if (!editing && validated.apiKey && info.credentials && typeof info.credentials.describe === 'function') {
      try {
        const described = await info.credentials.describe(validated.apiKeyEnv)
        keyAlreadyConfigured = Boolean(described && described.configured)
      } catch {
        keyAlreadyConfigured = false
      }
      if (keyAlreadyConfigured && !body.overwriteExistingKey) {
        return sendJson(res, 409, {
          error: tr(
            `凭据 ${validated.apiKeyEnv} 已存在；为避免覆盖现有密钥，请换一个提供方 ID，或在 DSH 官方「设置 → 模型」中配置`,
            `Credential ${validated.apiKeyEnv} already exists. Pick a different provider ID to avoid overwriting it, or configure it in DSH Settings -> Models.`,
          ),
        })
      }
    }

    // On create, store the fresh key before mutating settings so llm-pi-ai never sees a transient MISSING_CREDENTIAL window.
    let preStoredKey = false
    if (!editing && validated.apiKey) {
      try {
        await info.credentials.set(validated.apiKeyEnv, validated.apiKey)
        preStoredKey = true
      } catch (error) {
        const msg = String(error && error.message || error)
        return sendJson(res, 502, {
          error: tr(
            `保存 API Key（${validated.apiKeyEnv}）失败：${msg}`,
            `Failed to store API key (${validated.apiKeyEnv}): ${msg}`,
          ),
        })
      }
    }

    try {
      await info.settings.mutate(
        info.settingsNs,
        [{ op: 'set', path: ['providers', validated.route], value: validated.profile }],
        info.revision,
      )
    } catch (error) {
      if (preStoredKey && !keyAlreadyConfigured && info.credentials && typeof info.credentials.unset === 'function') {
        await info.credentials.unset(validated.apiKeyEnv).catch(() => undefined)
      }
      const msg = String(error && error.message || error)
      const status = /conflict|revision/i.test(msg) ? 409 : 500
      return sendJson(res, status, {
        error: status === 409
          ? tr('DSH 模型配置刚刚被其他地方修改，请刷新后重试', 'DSH model settings changed elsewhere. Refresh and try again.')
          : tr('写入 DSH 模型配置失败：' + msg, 'Failed to write DSH model settings: ' + msg),
      })
    }

    let keySaved = true
    let keyCleared = true
    let keyError = ''
    if (editing && validated.apiKey) {
      try {
        await info.credentials.set(validated.apiKeyEnv, validated.apiKey)
      } catch (error) {
        keySaved = false
        keyError = String(error && error.message || error)
      }
    } else if (
      validated.clearKey
      && validated.previousKeyEnv
      && !info.catalogRoutes.includes(validated.route)
      && validated.previousKeyEnv === deriveKeyRef(validated.route)
      && info.credentials
      && typeof info.credentials.unset === 'function'
    ) {
      const allProviders = extractPiAiProviders(info.descriptor, { catalogRoutes: info.catalogRoutes })
      if (!isRefUsedByOtherProvider(allProviders, validated.route, validated.previousKeyEnv)) {
        try {
          await info.credentials.unset(validated.previousKeyEnv)
        } catch (error) {
          keyCleared = false
          keyError = String(error && error.message || error)
        }
      }
    }

    if (!keySaved) {
      return sendJson(res, 502, {
        error: tr(
          `提供方已写入 DSH，但保存 API Key（${validated.apiKeyEnv}）失败：${keyError}`,
          `Provider profile was saved in DSH, but storing API key (${validated.apiKeyEnv}) failed: ${keyError}`,
        ),
        savedProfile: true,
        keySaved: false,
        route: validated.route,
        apiKeyEnv: validated.apiKeyEnv,
        snapshot: await buildLlmConfigSnapshot(host),
      })
    }

    let activated = false
    let activationError = ''
    if (body.setAsActive) {
      const preferred = String(body.activeModel || '').trim()
      const chosenModel = validated.profile.models.some((m) => m.id === preferred)
        ? preferred
        : validated.profile.models[0].id
      let modelUsable = true
      if (info.llm && typeof info.llm.listModels === 'function') {
        const listed = await info.llm.listModels(validated.route).catch(() => null)
        if (Array.isArray(listed) && !listed.some((m) => m && m.id === chosenModel)) {
          modelUsable = false
          activationError = tr(
            `提供方已保存，但模型「${chosenModel}」暂未出现在 DSH 可用列表中（请检查 API Key 或提供方配置）`,
            `Provider saved, but model "${chosenModel}" is not listed as available yet (check the API key or provider settings).`,
          )
        }
      }
      if (modelUsable) {
        await writeConfig({ llm: { mode: 'dsh', provider: validated.route, model: chosenModel } })
        activated = true
      }
    }
    diag(`llm-config provider ${editing ? 'updated' : 'created'} route=${validated.route} api=${validated.profile.api} models=${validated.profile.models.length} activated=${activated}`)
    return sendJson(res, 200, {
      route: validated.route,
      apiKeyEnv: validated.apiKeyEnv,
      savedProfile: true,
      keySaved: true,
      keyCleared,
      ...(keyError ? { keyError } : {}),
      activated,
      ...(activationError ? { activationError } : {}),
      snapshot: await buildLlmConfigSnapshot(host),
    })
  }

  if (sub === '/llm-config/provider/delete' && method === 'POST') {
    const body = await readJsonBody(req)
    const lang = body && body.language === 'en' ? 'en' : 'zh'
    const tr = (zh, en) => trFor(lang, zh, en)
    const route = String(body.route || '').trim()
    if (!route) return sendJson(res, 400, { error: tr('缺少提供方 ID', 'Missing provider route id.') })
    const info = await inspectPiAiHost(host)
    if (!info.canManageProviders) {
      return sendJson(res, 501, {
        error: tr('当前 DSH 宿主未开放可写的 llm-pi-ai 模型配置', 'This DSH host does not expose writable llm-pi-ai settings.'),
      })
    }
    if (info.catalogRoutes.includes(route)) {
      return sendJson(res, 403, {
        error: tr(
          `「${route}」是 DSH 内置目录提供方，请前往 DSH 官方「设置 → 模型」管理`,
          `"${route}" is a built-in DSH catalog provider. Manage it in DSH Settings -> Models.`,
        ),
      })
    }
    const userProviders = info.descriptor && info.descriptor.user && info.descriptor.user.providers
      && typeof info.descriptor.user.providers === 'object'
      ? info.descriptor.user.providers
      : {}
    if (!Object.prototype.hasOwnProperty.call(userProviders, route)) {
      return sendJson(res, 404, {
        error: tr(`「${route}」不是用户自定义的提供方，不能在此删除`, `"${route}" is not a user-configured provider and cannot be deleted here.`),
      })
    }
    const previousProviders = extractPiAiProviders(info.descriptor, { catalogRoutes: info.catalogRoutes })
    const targetEntry = previousProviders.find((entry) => entry.route === route)
    try {
      await info.settings.mutate(
        info.settingsNs,
        [{ op: 'unset', path: ['providers', route] }],
        info.revision,
      )
    } catch (error) {
      const msg = String(error && error.message || error)
      const status = /conflict|revision/i.test(msg) ? 409 : 500
      return sendJson(res, status, { error: tr('删除提供方失败：' + msg, 'Failed to delete provider: ' + msg) })
    }
    if (
      targetEntry
      && targetEntry.deletable
      && targetEntry.apiKeyEnv
      && targetEntry.apiKeyEnv === deriveKeyRef(route)
      && info.credentials
      && typeof info.credentials.unset === 'function'
      && !isRefUsedByOtherProvider(previousProviders, route, targetEntry.apiKeyEnv)
    ) {
      await info.credentials.unset(targetEntry.apiKeyEnv).catch(() => undefined)
    }
    const currentSelection = await readLlmSelection()
    let resetSelection = false
    if (currentSelection.mode === 'dsh' && currentSelection.provider === route) {
      await writeConfig({ llm: { mode: 'default', provider: '', model: '' } })
      resetSelection = true
    }
    diag(`llm-config provider deleted route=${route} resetSelection=${resetSelection}`)
    return sendJson(res, 200, {
      deleted: route,
      resetSelection,
      snapshot: await buildLlmConfigSnapshot(host),
    })
  }

  if (sub === '/preset-config' && method === 'GET') {
    const target = String(url.searchParams.get('target') || 'fl')
    if (!TARGET_PRESET_NAMES[target]) return sendJson(res, 400, { error: '未知页签：' + target })
    return sendJson(res, 200, await presetConfigFor(target))
  }

  // Native file picker: the browser cannot reveal a real path, so the Host
  // opens a Windows dialog and returns the chosen file.
  if (sub === '/pick-file' && method === 'POST') {
    const body = await readJsonBody(req)
    const kind = String(body.kind || 'model')
    if (kind === 'folder') {
      return sendJson(res, 200, { path: await pickFolder(body.description) })
    }
    const filter = kind === 'safetensors'
      ? '模型 (*.safetensors)|*.safetensors|所有文件 (*.*)|*.*'
      : '所有文件 (*.*)|*.*'
    let startDir = ''
    const current = String(body.current || '').trim()
    if (current) {
      try {
        const stats = await fsp.stat(current)
        startDir = stats.isDirectory() ? current : path.dirname(current)
      } catch { /* missing path: fall back to the default directory */ }
    }
    if (!startDir) startDir = await readLastPickDir()
    if (!startDir) startDir = kind === 'video' ? state.INPUT_DIR : (paths.models || MODEL_ROOT)
    const escaped = (value) => String(value || '').replace(/'/g, "''")
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$d = New-Object System.Windows.Forms.OpenFileDialog',
      "$d.Title = '选择文件'",
      "$d.Filter = '" + filter.replace(/'/g, "''") + "'",
      startDir && existsSync(startDir) ? "$d.InitialDirectory = '" + escaped(startDir) + "'" : '',
      "if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.FileName }",
    ].filter(Boolean).join('; ')
    try {
      const { stdout } = await runOnce('powershell.exe', ['-NoProfile', '-STA', '-Command', script], { timeout: 300000 })
      const picked = String(stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || ''
      if (picked) await rememberLastPickDir(path.dirname(picked))
      return sendJson(res, 200, { path: picked })
    } catch (error) {
      return sendJson(res, 200, { path: '', error: String((error && error.message) || error) })
    }
  }
  if (sub === '/install-tela' && method === 'POST') {
    try {
      const body = await readJsonBody(req).catch(() => ({}))
      const result = await installTela(body.dir)
      return sendJson(res, 200, result)
    } catch (error) {
      return sendJson(res, error.status || 500, { error: String((error && error.message) || error) })
    }
  }
  if (sub === '/install-tela/cancel' && method === 'POST') {
    if (telaInstall.running) telaInstall.cancel = true
    if (telaInstall.running && ffmpegInstall.running) ffmpegInstall.cancel = true
    return sendJson(res, 200, { canceling: telaInstall.running })
  }
  if (sub === '/install-ffmpeg' && method === 'POST') {
    try {
      const result = await installFfmpeg()
      await detectTela()
      // Earlier probes failed while ffmpeg was missing; drop those cached
      // failures so thumbnails/durations/estimates fill in immediately.
      probeCache.clear()
      realFrameCache.clear()
      return sendJson(res, 200, result)
    } catch (error) {
      return sendJson(res, error.status || 500, { error: String((error && error.message) || error) })
    }
  }
  if (sub === '/install-ffmpeg/cancel' && method === 'POST') {
    if (ffmpegInstall.running) ffmpegInstall.cancel = true
    return sendJson(res, 200, { canceling: ffmpegInstall.running })
  }
  if (sub === '/preset-save' && method === 'POST') {
    const body = await readJsonBody(req)
    const target = String(body.target || '')
    try {
      const saved = await savePresetFromForm(target, body)
      return sendJson(res, 200, { ok: true, ...saved })
    } catch (error) {
      return sendJson(res, error.status || 400, { error: String((error && error.message) || error) })
    }
  }

  // Auto-save toggle: when on, a finished job is downloaded without asking.
  if (sub === '/autosave' && method === 'POST') {
    const body = await readJsonBody(req)
    state.autoSaveEnabled = Boolean(body.enabled)
    await writeConfig({ autoSave: state.autoSaveEnabled })
    diag(`auto-save ${state.autoSaveEnabled ? 'on' : 'off'}`)
    return sendJson(res, 200, { autoSave: state.autoSaveEnabled })
  }

  // Resource caps are start-up flags: remember them, apply on next start.
  if (sub === '/resources' && method === 'POST') {
    const body = await readJsonBody(req)
    const patch = {}
    if (body.vramBudget !== undefined) {
      if (!VRAM_CHOICES.includes(String(body.vramBudget))) {
        return sendJson(res, 400, { error: '不支持的显存上限' })
      }
      patch.vramBudget = String(body.vramBudget)
    }
    if (body.gpuLimit !== undefined) {
      const limit = Number(body.gpuLimit)
      if (!GPU_CHOICES.includes(limit)) return sendJson(res, 400, { error: '不支持的 GPU 上限' })
      patch.gpuLimit = limit
    }
    if (!Object.keys(patch).length) return sendJson(res, 400, { error: '没有要改的项' })
    await writeConfig(patch)
    diag(`resources set ${JSON.stringify(patch)}`)
    return sendJson(res, 200, await resolveResources())
  }

  // Switching pipeline means switching checkpoint, which only a restart can do.
  // One call so the tab can offer a single button.
  if (sub === '/switch' && method === 'POST') {
    const body = await readJsonBody(req)
    let pageId = String(body.page || body.pageId || '')
    if (!PAGE_DEFS[pageId] && body.preset) {
      const presetName = path.basename(String(body.preset)).toLowerCase()
      pageId = /fl2va/.test(presetName) ? 'fl'
        : (/ref2va/.test(presetName) ? 'ref'
          : (/viggle-swap|remake/.test(presetName) ? 'remake'
            : (/viggle-edit/.test(presetName) ? 'scene' : '')))
    }
    if (!PAGE_DEFS[pageId] || pageId === 'upscale') return sendJson(res, 400, { error: '未知功能' })
    try {
      const result = await startEngine(pageId, String(body.versionId || ''))
      return sendJson(res, 200, Object.assign({ pageId, status: engine.status, session: engine.session }, result))
    } catch (error) {
      return sendJson(res, error.status || 200, {
        pageId,
        error: String((error && error.message) || error),
        code: error.code || null,
        details: error.details || null,
      })
    }
  }

  // One rough idea in, one H3-shaped prompt out, using the model this DSH is
  // already configured with.
  if (sub === '/prompt' && method === 'POST') {
    const body = await readJsonBody(req)
    const idea = String(body.idea || '').trim()
    if (!idea) return sendJson(res, 400, { error: '先在提示词框里写一句话' })
    const seconds = Math.max(0.2, Math.min(60, Number(body.seconds) || 15))
    const kind = body.mode === 'format' ? 'format' : 'expand'
    const llm = host && host.ctx ? host.ctx.get('llm') : undefined
    const selection = await resolveActiveLlm(host)
    if (!selection || !isSelectionBackendAvailable(host, selection)) {
      return sendJson(res, 503, { error: noModelMessage(selection, body && body.language === 'en' ? 'en' : 'zh') })
    }
    // Images go to the model as image parts when it can see them, labelled so the
    // prompt describes the actual people instead of guessing. Ref2VA sends the
    // reference pictures as <Picture N>; FL2VA sends the keyframes.
    const pipeline = body.pipeline === 'image'
      ? 'image'
      : (body.pipeline === 'ref2va' ? 'ref2va' : 'fl2va')
    const redrawPrompt = pipeline === 'image' && body.task === 'redraw'
    const imageEditTask = pipeline === 'image' && body.task === 'edit'
    const promptLanguage = normalizeImagePromptLanguage(body.promptLanguage)
    if (pipeline === 'image' && kind === 'format') {
      return sendJson(res, 400, { error: '图片模式只支持 AI 扩写' })
    }
    const content = [{ type: 'text', text: idea }]
    const refList = Array.isArray(body.refs) ? body.refs.filter(Boolean) : []
    let referenceMap = null
    let referenceAudioMode = ''
    if (pipeline === 'ref2va') {
      const promptRefs = Array.isArray(body.refItems) && body.refItems.length ? body.refItems : refList
      const promptAudios = Array.isArray(body.audioItems) && body.audioItems.length
        ? body.audioItems
        : (Array.isArray(body.audios) ? body.audios.filter(Boolean) : [])
      referenceMap = await buildReferenceMap(promptRefs, promptAudios)
      try {
        referenceAudioMode = resolveReferenceAudioMode(body.audioMode || 'auto', referenceMap)
      } catch (error) {
        return sendJson(res, 400, { error: String((error && error.message) || error) })
      }
      if (referenceMap.items.length) {
        content.push({
          type: 'text',
          text: '参考素材清单（输入槽号只用于理解用户说法，最终提示词必须使用规范标签）：\n'
            + referenceMapPromptText(referenceMap, referenceAudioMode),
        })
      }
    }
    // The model cannot hear the clips, but it must know they exist so it labels
    // the speakers as <Audio N> in the prompt it writes. Ref2VA uses the full
    // reference map above, so the old loose-only numbering is only a fallback
    // for non-reference pipelines.
    const audioRefs = pipeline === 'ref2va' || pipeline === 'image' || !Array.isArray(body.audios)
      ? []
      : body.audios.filter(Boolean)
    if (audioRefs.length) {
      const labels = audioRefs.map((_, index) => '<Audio ' + (index + 1) + '>').join('、')
      content.push({
        type: 'text',
        text: '附加信息：本次提交还带有 ' + audioRefs.length + ' 个参考音频（'
          + labels + '），用于指定说话人的音色。请在有对白的段落里用 <Audio N> 标注是谁在说话；'
          + '你听不到音频内容，不要描述声音本身。',
      })
    }
    let imagesSent = 0
    let imageNote = null
    let labelIssues = []
    // A video reference cannot be attached as an image: stills are sent as-is and
    // clips contribute two sampled frames so the model can describe their content.
    const isClip = (file) => TELA_VIDEO_RE.test(String(file || ''))
    const temporary = []
    let images = []
    let imageModelInfo = null
    if (pipeline === 'image' && selection.source !== 'ntr' && llm && typeof llm.resolveModelInfo === 'function') {
      imageModelInfo = await llm.resolveModelInfo(selection.provider, selection.model).catch(() => null)
    }
    if (pipeline === 'ref2va') {
      const stills = refList.filter((file) => !isClip(file)).slice(0, 6)
      const clips = refList.filter(isClip).slice(0, 2)
      images = stills.map((file, index) => ['<Picture ' + (index + 1) + '>', file])
      for (let index = 0; index < clips.length; index += 1) {
        const frames = await extractFrames(clips[index])
        for (const frame of frames) temporary.push(frame)
        frames.forEach((frame, order) => {
          images.push(['<Video ' + (index + 1) + '> 第 ' + (order + 1) + ' 帧', frame])
        })
      }
    } else if (pipeline !== 'image') {
      images = [['首帧', body.first], ['尾帧', body.last]].filter(([, file]) => file)
    } else if (redrawPrompt) {
      const canvas = String(body.canvas || '').trim()
      if (canvas) images.push(['底图（canvas，没有 Picture 编号）', canvas])
      const mask = String(body.mask || '').trim()
      if (mask && existsSync(mask)) {
        images.push(['遮罩图（白色=需要重绘的区域，黑色=保持不动的区域；这是辅助定位图，不是目标画面）', mask])
      }
      const stills = refList.filter((file) => !isClip(file)).slice(0, 6)
      stills.forEach((file, index) => images.push(['<Picture ' + (index + 1) + '>', file]))
    } else if (imageEditTask) {
      const editFiles = (Array.isArray(body.images) ? body.images : [])
        .filter((file) => typeof file === 'string' && file && !isClip(file))
        .slice(0, 16)
      if (!editFiles.length) return sendJson(res, 400, { error: '请先上传参考图' })
      editFiles.forEach((file, index) => images.push(['<Picture ' + (index + 1) + '>', file]))
    }
    if (images.length) {
      if (selection.source === 'ntr') {
        try {
          for (const [label, file] of images) {
            const bytes = await fsp.readFile(file)
            const ext = path.extname(file).toLowerCase()
            const mediaType = ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg')
            content.push({ type: 'text', text: label + '：' })
            content.push({ type: 'image', data: bytes.toString('base64'), mimeType: mediaType })
            imagesSent += 1
          }
        } catch (error) {
          imageNote = '图片没能发给模型：' + String((error && error.message) || error)
        }
      } else {
        const attachments = host.ctx.get('attachments')
        try {
          const info = pipeline === 'image'
            ? imageModelInfo
            : (llm && typeof llm.resolveModelInfo === 'function'
              ? await llm.resolveModelInfo(selection.provider, selection.model).catch(() => null)
              : null)
          const vision = Boolean(info && Array.isArray(info.inputModalities) && info.inputModalities.includes('image'))
          if (!attachments) {
            imageNote = '没有附件服务，只用了文字'
          } else if (!vision) {
            imageNote = '当前模型不支持读图，只用了文字'
          } else {
            for (const [label, file] of images) {
              const bytes = await fsp.readFile(file)
              const ext = path.extname(file).toLowerCase()
              const mediaType = ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg')
              const ref = await attachments.saveImage({ data: bytes, mediaType, name: path.basename(file) })
              content.push({ type: 'text', text: label + '：' })
              content.push({ type: 'image', attachment: ref })
              imagesSent += 1
            }
          }
        } catch (error) {
          imageNote = '图片没能发给模型：' + String((error && error.message) || error)
        }
      }
    }
    const promptProfile = kind === 'format' || pipeline === 'image'
      ? null
      : await resolvePromptProfile(pipeline === 'ref2va' ? 'ref' : 'fl', body.promptProfileId)
    const explicitEffort = selection && selection.reasoningEffort ? String(selection.reasoningEffort).trim() : ''
    const reasoningEfforts = pipeline === 'image' && imageModelInfo && imageModelInfo.reasoning
      && Array.isArray(imageModelInfo.reasoning.efforts)
      ? imageModelInfo.reasoning.efforts : []
    const pickEffort = (ids) => ids.find((id) => reasoningEfforts.some((item) => item && item.id === id)) || ''
    // Prompt writing is a utility task, not agent reasoning.  When the user
    // leaves thinking level at model default, keep a small reasoning budget so
    // the model reliably returns the prompt body instead of spending the whole
    // call on thinking.  Explicit user selections always win.
    const imagePromptEffort = explicitEffort ? '' : pickEffort(['low', 'off'])
    const imageFallbackEffort = !explicitEffort && imagePromptEffort === 'low' && pickEffort(['off']) ? 'off' : ''
    const options = {
      host,
      llm,
      selection,
      system: pipeline === 'image'
        ? (redrawPrompt
            ? imageRedrawPromptSystem(promptLanguage)
            : (imageEditTask
                ? imageEditPromptSystem(promptLanguage)
                : imagePromptSystem(body.aspectRatio, promptLanguage)))
        : (kind === 'format'
          ? promptSystem('format', seconds, imagesSent > 0, pipeline)
          : expandPromptSystem(seconds, imagesSent > 0, pipeline, promptProfile)),
      content,
      temperature: 0.7,
      maxTokens: pipeline === 'image' ? 4096 : 1500,
    }
    if (pipeline === 'image' && imagePromptEffort) options.reasoningEffort = imagePromptEffort
    const streamPrompt = async (streamOptions) => {
      let output = ''
      let finishKind = ''
      let usage = null
      for await (const chunk of streamActiveModel(streamOptions)) {
        if (chunk.type === 'text-delta') output += chunk.text
        if (chunk.type === 'usage') usage = chunk.usage || usage
        if (chunk.type === 'finish') {
          finishKind = chunk.reason && chunk.reason.kind ? chunk.reason.kind : ''
          if (finishKind === 'error' || finishKind === 'aborted') {
            throw new Error((chunk.reason.failure && chunk.reason.failure.message) || '模型调用失败')
          }
        }
      }
      return { output, finishKind, usage }
    }
    let text = ''
    let finishKind = ''
    let usedEffort = imagePromptEffort || explicitEffort
    let rawLength = 0
    try {
      let result = await streamPrompt(options)
      let rawText = result.output
      let cleaned = pipeline === 'image' ? cleanImagePromptOutput(rawText) : rawText
      if (pipeline === 'image' && !cleaned.trim() && imageFallbackEffort) {
        diag(`prompt empty retry provider=${selection.provider}/${selection.model} effort=${usedEffort || 'default'}→${imageFallbackEffort} finish=${result.finishKind || 'none'}`)
        usedEffort = imageFallbackEffort
        result = await streamPrompt(Object.assign({}, options, { reasoningEffort: imageFallbackEffort }))
        rawText = result.output
        cleaned = cleanImagePromptOutput(rawText)
      }
      rawLength = rawText.length
      finishKind = result.finishKind
      text = cleaned
    } catch (error) {
      const message = String((error && error.message) || error)
      diag(`prompt expansion failed: ${message}`)
      return sendJson(res, Number(error && error.status) || 502, { error: message })
    } finally {
      // Sampled frames were only needed for this call.
      for (const file of temporary) {
        await fsp.rm(file, { force: true }).catch(() => undefined)
      }
    }
    if (referenceMap) {
      labelIssues = validatePromptReferenceTags(text, referenceMap, referenceAudioMode)
    }
    if (!text.trim()) {
      diag(`prompt empty provider=${selection.provider}/${selection.model} images=${imagesSent} raw=${rawLength} finish=${finishKind || 'none'} effort=${usedEffort || 'default'}${imageNote ? ' note=' + imageNote : ''}`)
      return sendJson(res, 502, { error: '模型没有返回内容' })
    }
    diag(`prompt ${kind} ${selection.provider}/${selection.model} in=${idea.length} out=${text.length} raw=${rawLength} images=${imagesSent} finish=${finishKind || 'none'}${usedEffort ? ' effort=' + usedEffort : ''}${imageNote ? ' note=' + imageNote : ''}`)
    const responseNote = [imageNote].concat(labelIssues).filter(Boolean).join('；') || null
    return sendJson(res, 200, {
      text: text.trim(),
      provider: selection.provider,
      model: selection.model,
      mode: kind,
      images: imagesSent,
      note: responseNote,
      labelIssues,
      profileId: promptProfile ? promptProfile.id : null,
      profileName: promptProfile ? promptProfile.name : null,
    })
  }

  // Person-replacement prompt harness. The harness first validates the explicit
  // reference-to-target mapping with the current DSH vision model, loads the
  // matching fixed skills, lets the model write the six MiniMax-H3 section
  // bodies itself, then validates the result and allows at most one repair.
  // No tools are exposed to the model; photo/video contents are sent to the
  // configured DSH provider only when its model supports image input.
  if (sub === '/remake/prompt' && method === 'POST') {
    const body = await readJsonBody(req)
    const language = body.language === 'en' ? 'en' : 'zh'
    const seconds = Number(body.seconds) > 0 ? Number(body.seconds) : 0
    const idea = String(body.idea || '').trim()
    const customSkill = String(body.skillNotes || '').trim()
    const guide = String(body.guide || '').trim()
    const refs = (Array.isArray(body.refs) ? body.refs : [])
      .map((file) => String(file || '').trim())
      .filter(Boolean)
    const tr = (zh, en) => (language === 'en' ? en : zh)
    if (!idea) {
      return sendJson(res, 400, { error: tr(
        '先在「目标与参考图映射」里写清哪张参考图替换视频中的哪个人',
        'Write the target/reference mapping first, for example "picture 1 replaces the person on the right".',
      ) })
    }
    if (customSkill.length > 4000) {
      return sendJson(res, 400, { error: tr(
        '可编辑经验最多 4000 字',
        'Editable experience is limited to 4000 characters.',
      ) })
    }
    if (!guide || !existsSync(guide)) {
      return sendJson(res, 400, { error: tr('先上传引导视频', 'Upload the guide video first.') })
    }
    if (refs.length < 1 || refs.length > 4) {
      return sendJson(res, 400, { error: tr(
        '人物替换需要 1–4 张参考图',
        'Person replacement needs 1–4 reference images.',
      ) })
    }
    const imageExt = new Set(['.png', '.jpg', '.jpeg', '.webp'])
    for (const file of refs) {
      if (!existsSync(file) || !imageExt.has(path.extname(file).toLowerCase())) {
        return sendJson(res, 400, { error: tr(
          '参考图不存在或格式不支持',
          'A reference image is missing or not a supported format.',
        ) })
      }
    }
    const llm = host && host.ctx ? host.ctx.get('llm') : undefined
    const selection = await resolveActiveLlm(host)
    const attachments = host && host.ctx ? host.ctx.get('attachments') : undefined
    if (!selection || !isSelectionBackendAvailable(host, selection)) {
      return sendJson(res, 503, { error: noModelMessage(selection, language) })
    }
    if (selection.source !== 'ntr') {
      if (!attachments) {
        return sendJson(res, 503, { error: tr('这个 DSH 里没有可用的附件服务', 'No DSH attachment service is available.') })
      }
      const info = typeof llm.resolveModelInfo === 'function'
        ? await llm.resolveModelInfo(selection.provider, selection.model).catch(() => null)
        : null
      const vision = Boolean(info && Array.isArray(info.inputModalities) && info.inputModalities.includes('image'))
      if (!vision) {
        return sendJson(res, 400, { error: noVisionMessage(selection, language) })
      }
    }
    const refLabels = refs.map((_, index) => '<Picture ' + (index + 1) + '>')
    const guideFrames = await extractFrames(guide)
    const temporary = guideFrames.slice()
    let imagesSent = 0
    try {
      if (!guideFrames.length) {
        return sendJson(res, 400, { error: tr(
          '引导视频没有抽到可用帧，无法判断视频人物',
          'No usable guide-video frames could be sampled, so the video people cannot be identified.',
        ) })
      }
      const mediaParts = []
      for (let index = 0; index < refs.length; index += 1) {
        const file = refs[index]
        const bytes = await fsp.readFile(file)
        const ext = path.extname(file).toLowerCase()
        const mediaType = ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg')
        mediaParts.push({
          type: 'text',
          text: '参考图 ' + refLabels[index] + '：',
        })
        if (selection.source === 'ntr') {
          mediaParts.push({ type: 'image', data: bytes.toString('base64'), mimeType: mediaType })
        } else {
          const ref = await attachments.saveImage({ data: bytes, mediaType, name: path.basename(file) })
          mediaParts.push({ type: 'image', attachment: ref })
        }
        imagesSent += 1
      }
      for (let index = 0; index < guideFrames.length; index += 1) {
        const file = guideFrames[index]
        const bytes = await fsp.readFile(file)
        mediaParts.push({
          type: 'text',
          text: '<Video 1> 引导帧 ' + (index + 1) + '/' + guideFrames.length + '：',
        })
        if (selection.source === 'ntr') {
          mediaParts.push({ type: 'image', data: bytes.toString('base64'), mimeType: 'image/png' })
        } else {
          const ref = await attachments.saveImage({ data: bytes, mediaType: 'image/png', name: path.basename(file) })
          mediaParts.push({ type: 'image', attachment: ref })
        }
        imagesSent += 1
      }
      const withTask = (text) => [{ type: 'text', text }, ...mediaParts]
      const runModel = async (system, content, maxTokens) => {
        let output = ''
        try {
          for await (const chunk of streamActiveModel({
            host,
            llm,
            selection,
            system,
            content,
            temperature: 0.2,
            maxTokens,
          })) {
            if (chunk.type === 'text-delta') output += chunk.text
            if (chunk.type === 'finish' && chunk.reason && (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted')) {
              throw new Error((chunk.reason.failure && chunk.reason.failure.message) || '模型调用失败')
            }
          }
        } catch (error) {
          const failure = new Error(String((error && error.message) || error))
          failure.status = 502
          throw failure
        }
        return output
      }
      const referenceList = refLabels.join('、')
      const planPrompt = [
        '用户的目标与参考图映射说明（最高优先级）：',
        idea,
        '',
        '根据引导帧、参考图和上面的说明，识别视频主人物，把每张参考图映射到目标，并只按用户明确写出的映射生成规划 JSON。',
        '可用参考图：' + referenceList + '（按上传顺序；每张图独立，没有预设配对或固定角色）。',
        '只返回规划 JSON，不要写最终提示词。',
      ].join('\n')
      const planOutput = await runModel(remakePlanSystem(refs.length), withTask(planPrompt), 2200)
      const planObject = parseRemakeJson(planOutput)
      if (!planObject) {
        diag('remake plan invalid JSON provider=' + selection.provider + '/' + selection.model + ' out=' + planOutput.length)
        return sendJson(res, 502, { error: tr(
          '模型返回的规划不是有效 JSON，请重试',
          'The model returned invalid planning JSON; please try again.',
        ) })
      }
      const planResult = validateRemakePlan(planObject, refs.length)
      if (!planResult.ok) {
        diag('remake plan rejected: ' + planResult.issues.join(' | '))
        const mappingIssue = planResult.reason === 'mapping'
        return sendJson(res, 400, {
          error: mappingIssue ? tr(
            '替换关系还不明确。请写清每张参考图替换视频中的哪个人；例如“图1 → 右边的人，图2 → 左边的人”。没有明确对应时不会自动猜。',
            'The replacement mapping is not explicit. State which person each reference picture replaces, e.g. "picture 1 -> the person on the right; picture 2 -> the person on the left". The harness will not guess.',
          ) : tr(
            '无法确认视频中的主人物或参考图对应关系。请检查素材；当前只支持一个或两个主人物，且每位目标至少一张参考图。',
            'The video principal people or reference mapping could not be confirmed. Check the inputs; this version supports one or two principal people and at least one reference picture per target.',
          ),
          details: planResult.issues,
        })
      }
      const plan = planResult.plan
      const skillText = await readRemakeSkills(plan.scenario)
      const writerSystem = remakeWriterSystem({ plan, refCount: refs.length, skillText, customSkill })
      const writerTask = remakeWriterTaskText(idea, seconds)
      const parseWriter = (raw) => {
        const value = parseRemakeJson(raw)
        return value
          ? validateRemakeSections(value, plan, refs.length)
          : { ok: false, issues: ['Output is not valid JSON'], sections: null }
      }
      let writerOutput = await runModel(writerSystem, withTask(writerTask), 6000)
      let checked = parseWriter(writerOutput)
      let retries = 0
      if (!checked.ok) {
        retries = 1
        const repairPrompt = [
          writerTask,
          '',
          '上一次输出没有通过 harness 校验，错误：',
          ...checked.issues.map((issue) => '- ' + issue),
          '',
          '上一次输出：',
          String(writerOutput).trim().slice(0, 8000),
          '',
          '请修正后重新输出六段正文 JSON；只返回 JSON。',
        ].join('\n')
        writerOutput = await runModel(writerSystem, withTask(repairPrompt), 6000)
        checked = parseWriter(writerOutput)
        if (!checked.ok) {
          diag('remake prompt rejected after repair: ' + checked.issues.join(' | '))
          return sendJson(res, 502, {
            error: tr(
              'AI 生成的提示词没有通过校验，请重试或检查目标对应关系',
              'The generated prompt failed validation; retry or check the target mapping.',
            ),
            details: checked.issues,
          })
        }
      }
      const text = renderRemakeSections(checked.sections)
      diag('remake prompt provider=' + selection.provider + '/' + selection.model
        + ' images=' + imagesSent + ' targets=' + plan.targets.length
        + ' preservedMain=' + plan.preservedMain.length + ' retries=' + retries
        + ' scenario=' + plan.scenario)
      return sendJson(res, 200, {
        text,
        targets: plan.targets.length,
        preservedMain: plan.preservedMain.length,
        retries,
        provider: selection.provider,
        model: selection.model,
        images: imagesSent,
        note: null,
      })
    } catch (error) {
      const message = String((error && error.message) || error)
      diag('remake prompt failed: ' + message)
      return sendJson(res, error && error.status ? error.status : 500, { error: tr(
        '生成提示词失败：' + message,
        'Failed to generate the prompt: ' + message,
      ) })
    } finally {
      for (const file of temporary) {
        await fsp.rm(file, { force: true }).catch(() => undefined)
      }
    }
  }

  if (sub === '/upload' && method === 'POST') {
    const raw = path.basename(url.searchParams.get('name') || `paste-${Date.now()}.png`)
    const ext = path.extname(raw).toLowerCase()
    // Reference videos are a first-class input for Ref2VA, so the uploader takes
    // clips too; keyframes stay image-only and are checked at submit time.
    const isVideo = ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v', '.wmv', '.flv', '.ts'].includes(ext)
    const isAudio = ['.wav', '.mp3', '.flac', '.ogg', '.m4a'].includes(ext)
    if (!isVideo && !isAudio && !['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
      return sendJson(res, 400, { error: '只支持 图片 / mp4 / mov / webm / wav / mp3 / flac / ogg / m4a' })
    }
    const chunks = []
    let total = 0
    const limit = isVideo ? 512 * 1024 * 1024 : 64 * 1024 * 1024
    for await (const chunk of req) {
      total += chunk.length
      if (total > limit) {
        return sendJson(res, 413, { error: (isVideo ? '视频' : '图片') + '太大（上限 ' + Math.round(limit / 1024 / 1024) + ' MB）' })
      }
      chunks.push(chunk)
    }
    if (!total) return sendJson(res, 400, { error: '收到 0 字节' })
    await fsp.mkdir(state.INPUT_DIR, { recursive: true })
    const target = path.join(state.INPUT_DIR, `${Date.now()}-${raw.replace(/[^\w.\-]/g, '_')}`)
    await fsp.writeFile(target, Buffer.concat(chunks))
    diag(`upload ${raw} -> ${target} ${total}B`)
    // Send the probe back so the upscale list can show real facts for dropped
    // files, which are not part of the output folder listing.
    const probe = isVideo ? await probeClip(target) : (isAudio ? await probeAudio(target) : null)
    return sendJson(res, 200, { path: target, bytes: total, probe })
  }

  if (sub === '/clip-meta' && method === 'GET') {
    const target = url.searchParams.get('path') || ''
    if (!target || !existsSync(target)) return sendJson(res, 404, { error: '文件不存在' })
    const info = await probeClip(target)
    if (!info) return sendJson(res, 400, { error: '无法读取视频信息' })
    return sendJson(res, 200, info)
  }

  if (sub === '/job' && method === 'GET') {
    const id = url.searchParams.get('id')
    if (!id) return sendJson(res, 400, { error: 'missing id' })
    return sendJson(res, 200, await pollJob(id))
  }

  if (sub === '/save' && method === 'POST') {
    const body = await readJsonBody(req)
    if (!body.id) return sendJson(res, 400, { error: 'missing id' })
    return sendJson(res, 200, await saveJob(body.id, body.name))
  }

  // Stream the engine's temporary copy straight to the page: previewing does not
  // create a file in the output folder.
  if (sub === '/preview' && method === 'GET') {
    const id = url.searchParams.get('id')
    if (!id) return sendJson(res, 400, { error: 'missing id' })
    // Cache the engine copy once, then serve it with range support so the
    // player can seek instead of only playing straight through.
    const cacheDir = path.join(os.tmpdir(), 'tela-preview')
    const file = path.join(cacheDir, String(id).replace(/[^A-Za-z0-9._-]/g, '_') + '.mp4')
    if (!existsSync(file)) {
      const upstream = await fetch(`${engineBase()}/v1/videos/${encodeURIComponent(id)}/content`, {
        signal: AbortSignal.timeout(120000),
      })
      if (!upstream.ok || !upstream.body) {
        return sendJson(res, upstream.status === 404 ? 404 : 502, { error: '引擎没有返回这个视频' })
      }
      await fsp.mkdir(cacheDir, { recursive: true })
      await fsp.writeFile(file, Buffer.from(await upstream.arrayBuffer()))
    }
    await streamFileWithRange(req, res, file, 'video/mp4')
    return undefined
  }

  // Drop the engine-side temp file and forget the job.
  if (sub === '/discard' && method === 'POST') {
    const body = await readJsonBody(req)
    if (!body.id) return sendJson(res, 400, { error: 'missing id' })
    let engineResult = null
    try {
      const upstream = await fetch(`${engineBase()}/v1/videos/${encodeURIComponent(body.id)}`, {
        method: 'DELETE',
        signal: AbortSignal.timeout(15000),
      })
      engineResult = await upstream.json().catch(() => null)
    } catch (error) {
      diag(`discard engine call failed ${body.id}: ${String((error && error.message) || error)}`)
    }
    jobs.delete(body.id)
    diag(`discarded ${body.id}`)
    return sendJson(res, 200, { discarded: true, engine: engineResult })
  }

  // Open the containing folder in Explorer, selecting the file when it is one.
  if (sub === '/reveal' && method === 'POST') {
    const body = await readJsonBody(req)
    const target = String(body.path || '')
    if (!target) return sendJson(res, 400, { error: 'missing path' })
    try {
      const info = await fsp.stat(target)
      const args = info.isDirectory() ? [target] : ['/select,', target]
      spawn('explorer.exe', args, { detached: true, stdio: 'ignore' }).unref()
      diag(`reveal ${target}`)
      return sendJson(res, 200, { ok: true })
    } catch (error) {
      // A draft can point at a file deleted outside the panel; opening its
      // folder is still useful instead of a dead "path not found" toast.
      try {
        const folder = path.dirname(target)
        const info = await fsp.stat(folder)
        if (info.isDirectory()) {
          spawn('explorer.exe', [folder], { detached: true, stdio: 'ignore' }).unref()
          diag(`reveal fallback ${folder} (missing ${target})`)
          return sendJson(res, 200, { ok: true, fallback: folder })
        }
      } catch { /* fall through */ }
      return sendJson(res, 404, { error: '路径不存在：' + target })
    }
  }

  // Let the page drop localStorage drafts that point at files deleted outside
  // the panel (old install folder, cleaned input dir, ...).
  if (sub === '/check-paths' && method === 'POST') {
    const body = await readJsonBody(req).catch(() => ({}))
    const paths = Array.isArray(body.paths) ? body.paths.slice(0, 500) : []
    const exists = {}
    for (const item of paths) {
      if (typeof item === 'string' && item) exists[item] = existsSync(item)
    }
    return sendJson(res, 200, { exists })
  }

  // Saved clips with duration and pixel size, for the library tab.
  if (sub === '/outputs' && method === 'GET') {
    const size = Math.max(1, Math.min(200, Number(url.searchParams.get('size')) || 50))
    const page = Number(url.searchParams.get('page')) || 1
    return sendJson(res, 200, await listOutputsPage(page, size))
  }

  if (sub === '/images' && method === 'GET') {
    const size = Math.max(1, Math.min(200, Number(url.searchParams.get('size')) || 48))
    const page = Number(url.searchParams.get('page')) || 1
    return sendJson(res, 200, await listImagesPage(page, size))
  }

  // Only files inside the output folder can be deleted this way.
  if (sub === '/delete-file' && method === 'POST') {
    const body = await readJsonBody(req)
    const target = path.resolve(String(body.path || ''))
    const root = path.resolve(state.OUTPUT_DIR)
    if (!target.startsWith(root + path.sep)) {
      return sendJson(res, 400, { error: '只能删除输出目录里的文件' })
    }
    try {
      await fsp.unlink(target)
      probeCache.delete(target)
      diag(`deleted ${path.basename(target)}`)
      return sendJson(res, 200, { deleted: true })
    } catch (error) {
      return sendJson(res, 404, { error: '删不掉：' + String((error && error.message) || error) })
    }
  }

  if (sub === '/delete-files' && method === 'POST') {
    const body = await readJsonBody(req)
    const list = Array.isArray(body.paths) ? body.paths : []
    const root = path.resolve(state.OUTPUT_DIR) + path.sep
    const deleted = []
    const failed = []
    for (const raw of list) {
      const target = path.resolve(String(raw || ''))
      if (!target.startsWith(root)) {
        failed.push({ path: String(raw || ''), error: '不在输出目录里' })
        continue
      }
      try {
        await fsp.unlink(target)
        probeCache.delete(target)
        deleted.push(path.basename(target))
      } catch (error) {
        failed.push({ path: path.basename(target), error: String((error && error.message) || error) })
      }
    }
    diag(`deleted ${deleted.length} file(s)${failed.length ? ', ' + failed.length + ' failed' : ''}`)
    return sendJson(res, 200, { deleted, failed })
  }

  // Thumbnails and the zoom view read whatever image path the form holds.
  // Extension is the gate; the route still needs the page's session cookie.
  if (sub === '/image' && method === 'GET') {
    const target = url.searchParams.get('path') || ''
    const ext = path.extname(target).toLowerCase()
    if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
      return sendJson(res, 400, { error: '不是支持的图片格式' })
    }
    try {
      const info = await fsp.stat(target)
      if (!info.isFile()) throw new Error('not a file')
      const type = ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg')
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': String(info.size),
        'Cache-Control': 'no-store',
      })
      createReadStream(target).pipe(res)
    } catch (error) {
      diag(`image miss path=${JSON.stringify(target)} ${String((error && error.message) || error)}`)
      sendJson(res, 404, { error: '读不到这个文件' })
    }
    return undefined
  }

  // Play back an uploaded reference clip. Byte ranges are not supported, which is
  // fine for short references and keeps the response a single seek-free stream.
  // Exact decoded frame count: what the engine will compare against.
  if (sub === '/frame-count' && method === 'GET') {
    const target = url.searchParams.get('path') || ''
    if (!target || !existsSync(target)) return sendJson(res, 404, { error: '文件不存在' })
    const frames = await probeRealFrames(target)
    if (!frames) return sendJson(res, 500, { error: '读不到帧数' })
    return sendJson(res, 200, { frames })
  }

  // Small ffmpeg toolbox: convert to 24 fps, trim a segment, or re-encode smaller.
  // Everything lands in the input folder; the panel then switches the guide clip.
  if (sub === '/video-tool' && method === 'POST') {
    const body = await readJsonBody(req)
    const source = String(body.path || '')
    const action = String(body.action || '')
    if (!source || !existsSync(source)) return sendJson(res, 400, { error: '找不到视频文件' })
    if (!existsSync(state.FFMPEG)) return sendJson(res, 400, { error: '没有找到 ffmpeg：' + state.FFMPEG })
    await fsp.mkdir(state.INPUT_DIR, { recursive: true })
    const stem = cleanStem(source)
    const args = []
    let suffix = ''
    if (action === 'fps') {
      const fps = Math.max(1, Math.min(60, Number(body.fps) || 24))
      suffix = '-' + fps + 'fps'
      args.push('-i', source, '-vf', 'fps=' + fps, '-c:v', 'libx264', '-crf', '18',
        '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k')
    } else if (action === 'trim') {
      const start = Math.max(0, Number(body.start) || 0)
      const end = Math.max(0, Number(body.end) || 0)
      if (!(end > start)) return sendJson(res, 400, { error: '结束时间必须大于开始时间' })
      suffix = '-trim-' + String(start).replace('.', '_') + '-' + String(end).replace('.', '_')
      args.push('-ss', String(start), '-to', String(end), '-i', source,
        '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k')
    } else if (action === 'transcode') {
      const crf = Math.max(0, Math.min(51, Number(body.crf) || 20))
      const height = Math.max(0, Math.min(4096, Number(body.height) || 0))
      suffix = '-crf' + crf + (height ? '-h' + height : '')
      if (height) args.push('-i', source, '-vf', 'scale=-2:' + height)
      else args.push('-i', source)
      args.push('-c:v', 'libx264', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k')
    } else if (action === 'frames') {
      // Viggle needs `17n+5` frames, and the guide must match exactly.
      // No arbitrary upper clamp: the old 345 cap silently produced a different
      // file than the panel asked for.
      const target = Math.max(5, Math.min(2000, Number(body.frames) || 0))
      if (!target) return sendJson(res, 400, { error: '帧数无效' })
      const keep = 5 + 17 * Math.floor((target - 5) / 17)
      if (keep !== target) return sendJson(res, 400, { error: '帧数必须是 17n+5，例如 ' + keep })
      suffix = '-f' + target
      // `-t` gets one extra frame of slack so rounding never cuts the last frame.
      args.push('-i', source, '-frames:v', String(target), '-t', String((target + 1) / 24),
        '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k')
    } else if (action === 'normalize') {
      // Anything the user drops gets turned into a plain H.264/AAC mp4, which is
      // what both the engine and the browser player handle best.
      suffix = '-mp4'
      args.push('-i', source, '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart')
    } else {
      return sendJson(res, 400, { error: '不认识的操作：' + action })
    }
    const target = await uniqueFile(state.INPUT_DIR, stem + suffix, '.mp4')
    const name = path.basename(target)
    try {
      await runOnce(state.FFMPEG, args.concat(['-y', target]), { timeout: 15 * 60 * 1000 })
      if (!existsSync(target)) throw new Error('没有生成文件')
      const probe = await probeClip(target)
      diag(`video-tool ${action} ${path.basename(source)} -> ${name}`)
      return sendJson(res, 200, { path: target, name, probe })
    } catch (error) {
      return sendJson(res, 500, { error: '处理失败：' + String((error && error.message) || error) })
    }
  }

  // Grab one frame out of a clip: the base image a user paints before handing it
  // to Viggle Remake as a reference. It is a work file, never a reference itself.
  if (sub === '/extract-frame' && method === 'POST') {
    const body = await readJsonBody(req)
    const source = String(body.path || '')
    if (!source || !existsSync(source)) return sendJson(res, 400, { error: '找不到视频文件' })
    if (!existsSync(state.FFMPEG)) return sendJson(res, 400, { error: '没有找到 ffmpeg：' + state.FFMPEG })
    const at = Math.max(0, Number(body.at) || 0)
    // Frame index is what `pins` needs; seconds is what ffmpeg needs. Keep both.
    const frame = Number.isFinite(Number(body.frame))
      ? Math.max(0, Math.round(Number(body.frame)))
      : Math.round(at * 24)
    const seekSeconds = Number.isFinite(Number(body.frame)) ? frame / 24 : at
    await fsp.mkdir(state.INPUT_DIR, { recursive: true })
    const stem = safeStem(path.basename(source, path.extname(source))) || 'clip'
    const target = await uniqueFile(state.INPUT_DIR, `base-f${frame}`, '.png')
    const name = path.basename(target)
    try {
      await runOnce(state.FFMPEG, [
        '-ss', String(seekSeconds), '-i', source, '-frames:v', '1', '-y', target,
      ], { timeout: 60000 })
      if (!existsSync(target)) throw new Error('没有生成图片')
      diag(`extract frame ${path.basename(source)} #${frame} -> ${name}`)
      return sendJson(res, 200, { path: target, name, at: seekSeconds, frame })
    } catch (error) {
      return sendJson(res, 500, { error: '抽帧失败：' + String((error && error.message) || error) })
    }
  }

  // Continue from the previous clip: grab the last frame as a PNG that can be
  // fed back as the next clip's first frame (or reference image).
  if (sub === '/extract-last-frame' && method === 'POST') {
    const body = await readJsonBody(req)
    try {
      const out = await extractLastFrameFile(String(body.path || ''), body.lang)
      diag(`extract last frame ${path.basename(String(body.path || ''))} -> ${out.name}`)
      return sendJson(res, 200, out)
    } catch (error) {
      return sendJson(res, 500, { error: '提取尾帧失败：' + String((error && error.message) || error) })
    }
  }

  // Merge library clips in the order the user chose.
  if (sub === '/concat' && method === 'POST') {
    const body = await readJsonBody(req)
    const wanted = Array.isArray(body.paths) ? body.paths : []
    if (wanted.length < 2) return sendJson(res, 400, { error: '至少选择 2 个视频才能合并' })
    const root = path.resolve(state.OUTPUT_DIR)
    const files = []
    for (const item of wanted) {
      const abs = path.resolve(String(item || ''))
      if (!abs.toLowerCase().startsWith(root.toLowerCase() + path.sep)) {
        return sendJson(res, 400, { error: '只能合并视频库里的视频' })
      }
      if (existsSync(abs)) files.push(abs)
    }
    if (files.length < 2) return sendJson(res, 400, { error: '至少需要 2 个存在的视频' })
    const now = new Date()
    const pad = (value) => String(value).padStart(2, '0')
    const stamp = pad(now.getMonth() + 1) + pad(now.getDate()) + '-' + pad(now.getHours()) + pad(now.getMinutes())
    try {
      const requested = safeStem(String(body.name || '').replace(/\.mp4$/i, '').trim()).slice(0, 40)
      const out = await concatVideos(files, requested || `长视频-${stamp}`, 'long-video')
      return sendJson(res, 200, out)
    } catch (error) {
      return sendJson(res, 500, { error: String((error && error.message) || error) })
    }
  }

  // A restored draft only stores the audio path, so the panel asks for its
  // duration once instead of probing on every render.
  if (sub === '/audio-meta' && method === 'GET') {
    const target = url.searchParams.get('path') || ''
    if (!target || !existsSync(target)) return sendJson(res, 404, { error: '音频不存在' })
    return sendJson(res, 200, (await probeAudio(target)) || { duration: 0 })
  }

  if (sub === '/clip' && method === 'GET') {
    const target = url.searchParams.get('path') || ''
    const ext = path.extname(target).toLowerCase()
    const AUDIO_TYPES = {
      '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.flac': 'audio/flac',
      '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
    }
    if (!['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v'].includes(ext) && !AUDIO_TYPES[ext]) {
      return sendJson(res, 400, { error: '不是支持的视频或音频格式' })
    }
    try {
      const info = await fsp.stat(target)
      if (!info.isFile()) throw new Error('not a file')
      await streamFileWithRange(req, res, target,
        AUDIO_TYPES[ext] || (ext === '.webm' ? 'video/webm' : 'video/mp4'))
    } catch (error) {
      diag(`clip miss path=${JSON.stringify(target)} ${String((error && error.message) || error)}`)
      sendJson(res, 404, { error: '读不到这个文件' })
    }
    return undefined
  }

  return sendJson(res, 404, { error: 'unknown route' })
}


export function apply(ctx) {
  setHostCtx(ctx)
  ensureProfileDir().catch(() => undefined)

  // A render left over from the previous Host is adopted (never killed): the user
  // must still be able to see that something is running.
  recoverUpscaleRun().catch(() => undefined)

  // Discovery runs once at load in the background: the panel asks for /state
  // immediately and should not wait on two child processes.
  // Profile first, so working dirs/logs never fall back to a hardcoded D:\tela.
  ensureProfileDir().then(async () => {
    applyProfileDirs()
    await loadRuntimeSettingsFromConfig()
    await ensureConfigMigrated()
    await loadImageToolsPreference()
    return detectTela()
  }).catch((error) => diag(`detect failed: ${String((error && error.message) || error)}`))

  // Stop the engine when the plugin unloads: an orphaned `tela serve` keeps
  // ~14 GB of weights resident and the next start fights it for VRAM.
  ctx.effect(() => () => { stopEngine().catch(() => undefined) }, `${name}: engine cleanup`)

  // One minute is plenty for a 10/60 minute policy and costs nothing when idle.
  const idleTimer = setInterval(() => { idleTick().catch(() => undefined) }, 60000)
  idleTimer.unref?.()
  ctx.effect(() => () => { clearInterval(idleTimer) }, `${name}: idle policy`)

  // The Host pumps job progress itself and pushes it; the page never asks.
  const pump = setInterval(async () => {
    try {
      const live = Boolean(engine.child || engine.adopted)
      if (!state.orphanCheckBusy && Date.now() - state.lastOrphanCheckAt >= 5000) {
        const hasOrphan = [...upscales.values()].some((record) => record && record.status === 'orphan')
        if (hasOrphan) {
          state.orphanCheckBusy = true
          state.lastOrphanCheckAt = Date.now()
          refreshOrphanUpscales()
            .catch((error) => diag(`orphan upscale refresh failed: ${String((error && error.message) || error)}`))
            .finally(() => { state.orphanCheckBusy = false })
        }
      }
      const unfinished = [...jobs.values()].filter((job) => {
        const jobState = job.snapshot && job.snapshot.status
        return jobState !== 'completed' && jobState !== 'failed'
      })
      // With nothing to watch and nothing running there is no reason to poll:
      // the page closed, the queue is empty, so stay idle until something happens.
      if (!sseClients.size && (!live || !unfinished.length)) return
      if (live && unfinished.length) {
        await Promise.all(unfinished.slice(0, 12).map((job) => pollJob(job.id).catch(() => undefined)))
      }
      // Auto-save: a finished job is downloaded before the engine can forget it.
      if (state.autoSaveEnabled) {
        for (const job of jobs.values()) {
          const jobState = job.snapshot && job.snapshot.status
          if (jobState !== 'completed' || job.savedTo || job.autoSaved) continue
          job.autoSaved = true
          try {
            await saveJob(job.id, job.name)
            pushLog('[auto-save] ' + (job.name || job.id))
            diag(`auto-saved ${job.id}`)
          } catch (error) {
            job.autoSaved = false
            diag(`auto-save failed ${job.id}: ${String((error && error.message) || error)}`)
          }
        }
      }
      // Telemetry only while someone is watching: one nvidia-smi spawn per 3 s.
      if (sseClients.size) await sampleSystem().catch(() => undefined)
      pushState()
    } catch (error) {
      diag(`pump error: ${String((error && error.message) || error)}`)
    }
  }, 2000)
  const ping = setInterval(() => {
    for (const client of sseClients) {
      try { client.write(': ping\n\n') } catch { sseClients.delete(client) }
    }
  }, 20000)
  pump.unref?.()
  ping.unref?.()
  ctx.effect(() => () => { clearInterval(pump); clearInterval(ping) }, `${name}: state pump`)

  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => {
      const dispose = webCtx.webServer.register({
        kind: 'prefix',
        path: ROUTE,
        handler: async (req, res) => {
          const started = Date.now()
          const heartbeat = req.method === 'GET' && /\/state(\?|$)/.test(String(req.url || ''))
          // A heartbeat is not user activity: it must never keep the engine awake,
          // and it must not fill the diagnostic log with one line every 10 s.
          if (!heartbeat) state.lastAction = Date.now()
          res.on('finish', () => {
            const took = Date.now() - started
            if (heartbeat && res.statusCode === 200 && took < 1000) return
            diag(`${req.method} ${req.url} -> ${res.statusCode} ${took}ms`)
          })
          try {
            await handle(req, res, { ctx })
          } catch (error) {
            diag(`handler error on ${req.method} ${req.url}: ${String(error && error.stack || error)}`)
            if (!res.headersSent) sendJson(res, 500, { error: String(error?.message || error) })
            else res.end()
          }
        },
      })
      return () => { try { dispose() } catch { /* ignore */ } }
    }, `${name}: routes`)
  })

  // The chat image tools are registered on the optional tools service only
  // while the global image-tools switch is on and the image config passes.
  ctx.inject(['tools'], (toolsCtx) => {
    attachToolsService(toolsCtx)
  })

  // Keep the model aware of unavailable local image capabilities using a
  // constant note so state changes do not emit system prompt update rows.
  ctx.inject(['systemPrompt'], (promptCtx) => {
    promptCtx.effect(() => promptCtx.systemPrompt.section({
      name: 'tela-workbench:image-tools',
      order: 4000,
      replacement: '',
      interpolate: false,
      text: () => telaImageToolsModelNote(),
    }), `${name}: image tools prompt`)
  })
}

export { handle as __handleForTest }
