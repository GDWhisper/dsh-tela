/**
 * dsh-creative-studio — Host half.
 *
 * Owns exactly three things, because the engine already owns the rest:
 *   1. the `tela serve` process (weights stay warm between jobs),
 *   2. the keyframe job queue (tela serializes GPU work itself),
 *   3. the local output folder.
 *
 * Node builtins only. The panel talks to these routes under /api/studio-workbench.
 */
import { createServerContext, PLUGIN_NAME } from './src/server/context.js'
import { createConfigStore } from './src/server/config-store.js'
import { createRuntimeLog } from './src/server/runtime-log.js'
import { createTelemetry } from './src/server/telemetry.js'
import { createEngineService } from './src/server/engine.js'
import { createHistoryService } from './src/server/history.js'
import { createUpscaleService } from './src/server/upscale.js'
import { createLongFilmService } from './src/server/longfilm.js'
import { createModelConfigService } from './src/server/model-config.js'
import { createImageToolsService } from './src/server/image-tools.js'
import { createPromptProfileStore } from './src/server/prompt-profiles.js'
import { createLlmBridge } from './src/server/llm-bridge.js'
import { createMediaFfmpeg } from './src/server/media-ffmpeg.js'
import { createInstaller } from './src/server/installer.js'
import { createInspirationService } from './src/server/inspiration.js'
import { createDeveloperModeService } from './src/server/developer-mode.js'
import { createEcologyService } from './src/server/ecology.js'
import { createRoutes as createEngineRoutes } from './src/server/routes/engine-routes.js'
import { createRoutes as createModelRoutes } from './src/server/routes/model-routes.js'
import { createRoutes as createWorkflowRoutes } from './src/server/routes/workflow-routes.js'
import { createRoutes as createLlmRoutes } from './src/server/routes/llm-routes.js'
import { createRoutes as createInstallerRoutes } from './src/server/routes/installer-routes.js'
import { createRoutes as createMediaRoutes } from './src/server/routes/media-routes.js'
import { isTerminalJobStatus } from './src/server/job-cancel.js'
import { createRoutes as createInspirationRoutes } from './src/server/routes/inspiration-routes.js'
import { createRoutes as createEcologyRoutes } from './src/server/routes/ecology-routes.js'
import { createRoutes as createLogRoutes } from './src/server/routes/log-routes.js'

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
  sendJson,
  services,
} = serverCtx

services.configStore = createConfigStore(serverCtx)
services.runtimeLog = createRuntimeLog({ getWorkbenchFile: () => state.DIAG_FILE })
services.telemetry = createTelemetry(serverCtx)
services.history = createHistoryService(serverCtx)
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
  llmLog: services.runtimeLog.llm,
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
  TELA_EXE: env.TELA_EXE,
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

services.developerMode = createDeveloperModeService({
  runOnce,
  diag: services.telemetry.diag,
})
services.inspiration = createInspirationService(serverCtx, {
  isDeveloperUnlocked: services.developerMode.isVerified,
  ensureDeveloperFresh: services.developerMode.ensureFresh,
})

services.ecology = createEcologyService(serverCtx)
const routeHandlers = [
  createEngineRoutes(serverCtx),
  createModelRoutes(serverCtx),
  createWorkflowRoutes(serverCtx),
  createLlmRoutes(serverCtx),
  createInstallerRoutes(serverCtx),
  createMediaRoutes(serverCtx),
  createInspirationRoutes(serverCtx),
  createEcologyRoutes(serverCtx),
  createLogRoutes(serverCtx),
]

async function handle(req, res, host) {
  const url = new URL(req.url, 'http://127.0.0.1')
  const sub = url.pathname.slice(ROUTE.length)
  const method = req.method || 'GET'
  // Cheap after the first call; guarantees profile paths exist before any route
  // that needs them runs.
  await services.configStore.ensureProfileDir().catch(() => '')
  await services.configStore.refreshPaths().catch(() => undefined)
  await services.modelConfig.ensureConfigMigrated()

  for (const route of routeHandlers) {
    if (await route(req, res, host, url, sub, method)) return undefined
  }

  return sendJson(res, 404, { error: 'unknown route' })
}

export function apply(ctx) {
  const { applyProfileDirs, ensureProfileDir, detectTela } = services.configStore
  const { sampleSystem, pushState, idleTick, diag, pushLog } = services.telemetry
  const { loadRuntimeSettingsFromConfig, stopEngine, pollJob } = services.engine
  const { upscales, recoverUpscaleRun, refreshOrphanUpscales } = services.upscale
  const { saveJob } = services.longfilm
  const { ensureConfigMigrated } = services.modelConfig
  const { setHostCtx, attachToolsService, loadImageToolsPreference, telaImageToolsModelNote } = services.imageTools

  setHostCtx(ctx)

  // Discovery runs once at load in the background: the panel asks for /state
  // immediately and should not wait on two child processes.
  // Profile first, so working dirs/logs never fall back to a hardcoded D:\tela.
  ensureProfileDir().then(async () => {
    applyProfileDirs()
    await loadRuntimeSettingsFromConfig()
    await ensureConfigMigrated()
    await loadImageToolsPreference()
    await detectTela()
    services.installer.cleanupInstallCache?.({ force: true }).catch(() => undefined)
    // A render left over from the previous Host is adopted (never killed): run
    // after applyProfileDirs()/detectTela() so state.DIAG_FILE points to the real base.
    await recoverUpscaleRun()
  }).catch((error) => diag(`detect failed: ${String((error && error.message) || error)}`, 'warn'))

  // Stop the engine when the plugin unloads: an orphaned `tela serve` keeps
  // ~14 GB of weights resident and the next start fights it for VRAM.
  ctx.effect(() => () => {
    stopEngine().catch(() => undefined)
    services.ecology?.cancelRefModBake?.()
  }, `${name}: engine cleanup`)

  // One minute is plenty for a 10/60 minute policy and costs nothing when idle.
  // The installer throttles its own stale-cache sweep to once per 10 minutes.
  const idleTimer = setInterval(() => {
    idleTick().catch(() => undefined)
    services.installer.cleanupInstallCache?.().catch(() => undefined)
  }, 60000)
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
            .catch((error) => diag(`orphan upscale refresh failed: ${String((error && error.message) || error)}`, 'warn'))
            .finally(() => { state.orphanCheckBusy = false })
        }
      }
      const unfinished = [...jobs.values()].filter((job) => {
        const jobState = job.snapshot && job.snapshot.status
        return !isTerminalJobStatus(jobState)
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
            diag(`auto-save failed ${job.id}: ${String((error && error.message) || error)}`, 'warn')
          }
        }
      }
      // Telemetry only while someone is watching: one nvidia-smi spawn per 3 s.
      if (sseClients.size) await sampleSystem().catch(() => undefined)
      pushState()
    } catch (error) {
      diag(`pump error: ${String((error && error.message) || error)}`, 'error')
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
            // Viewer polling must not feed itself: /logs GETs never grow the log.
            if (req.method === 'GET' && /\/logs(\?|$)/.test(String(req.url || ''))) return
            diag(`${req.method} ${req.url} -> ${res.statusCode} ${took}ms`, res.statusCode >= 500 ? 'error' : (res.statusCode >= 400 ? 'warn' : 'info'))
          })
          try {
            await handle(req, res, { ctx })
          } catch (error) {
            diag(`handler error on ${req.method} ${req.url}: ${String(error && error.stack || error)}`, 'error')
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
      name: 'studio-workbench:image-tools',
      order: 4000,
      replacement: '',
      interpolate: false,
      text: () => telaImageToolsModelNote(),
    }), `${name}: image tools prompt`)
  })
}

export { handle as __handleForTest }
