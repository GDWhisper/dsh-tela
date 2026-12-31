// HTTP routes for live state/SSE, engine lifecycle, image-tools switch, and runtime settings.
import { existsSync, promises as fsp } from 'node:fs'
import path from 'node:path'
import { isTerminalJobStatus } from '../job-cancel.js'
import {
  VRAM_CHOICES,
  GPU_CHOICES,
  DEFAULT_ENGINE_OPTIONS,
  normalizeEngineOptions,
  validateEngineOptions,
  validatePort,
  validateIdleMinutes,
  parseExtraArgs,
  engineQuantWarnings,
} from '../../../engine-settings.js'
import { checkExtraArgsAgainstVersion } from '../extra-args-rules.js'
import { presetLinesToParams } from '../inference-rules.js'
import { normalizeServedModels, summarizeUnknownFamilies } from '../tela-discovery.js'

export function createRoutes(ctx) {
  const { runOnce, env, paths, engine, state, jobs, sseClients, engineBase, sendJson, readJsonBody, services } = ctx
  const { TELA_EXE, MODEL_ROOT, DEFAULT_PORT, DEFAULT_IDLE_FREE_MIN, DEFAULT_IDLE_STOP_MIN } = env
  const { profileDir, userPresetsDir, installedVersion, readConfig, withConfigMutationLock, readConfigForWrite, writeConfigFileUnlocked, writeConfig, detectTela, detectionSummary, refreshPaths } = services.configStore
  const { sampleSystem, quickState, pushState, diag } = services.telemetry
  const { TARGET_PRESET_NAMES, health, listPresets, resolveTargets, resolvePreset, resolveResources, resolveEngineOptions, startEngine, stopEngine, pollJob, videoOutputDir, imageOutputDir, listImages } = services.engine
  const { upscaleSnapshot, findUpscalers } = services.upscale
  const { longFilmSnapshot, listOutputsWithProbe } = services.longfilm
  const { SETTINGS_KEYS, PAGE_DEFS, ensureConfigMigrated, modelPagesSnapshot, hasActiveWork } = services.modelConfig
  const { rescanModelCandidates } = services.modelConfig
  const { imageToolsSnapshot, setImageToolsEnabled, dismissImageToolsIssue, recheckImageToolsAfterConfigChange } = services.imageTools
  const { listPromptProfiles } = services.promptProfiles
  const { resolveActiveLlmState } = services.llmBridge
  const { telaInstall, ffmpegInstall } = services.installer
  let reloadInFlight = null
  let lastModelsProbe = { sessionRef: null, at: 0 }

  function computeExtraArgsVersionWarnings(config, engineOptions) {
    const out = []
    const pageConfigs = (config && config.pageConfigs) || {}
    for (const [pageId, page] of Object.entries(pageConfigs)) {
      if (pageId === 'upscale' || !page || !Array.isArray(page.versions)) continue
      for (const version of page.versions) {
        if (!version) continue
        const effectiveParams = presetLinesToParams(services.engine.versionPresetLines(pageId, version))
        const res = checkExtraArgsAgainstVersion({
          pageId,
          version,
          extraArgs: engineOptions && engineOptions.extraArgs,
          engineOptions,
          effectiveParams,
        })
        for (const item of res.errors.concat(res.warnings)) {
          const prefix = `[${(PAGE_DEFS[pageId] && PAGE_DEFS[pageId].label) || pageId} · ${version.name}] `
          const line = prefix + item.message
          if (!out.includes(line)) out.push(line)
        }
      }
    }
    return out
  }

  return async function route(req, res, host, url, sub, method) {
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
      return true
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
      // Cross-check the preset's checkpoint and discover runtime model families/capabilities
      // reported by the engine; back off 30s on failure so we never hammer a busy engine.
      if (status === 'ready' && !engine.session.servedModelsAt) {
        const probeSession = engine.session
        const now = Date.now()
        const backedOff = lastModelsProbe.sessionRef === probeSession && (now - lastModelsProbe.at) < 30000
        if (!backedOff) {
          lastModelsProbe = { sessionRef: probeSession, at: now }
          try {
            const served = await fetch(`${engineBase()}/v1/models`, { signal: AbortSignal.timeout(2000) })
            if (served.ok) {
              const payload = await served.json()
              // Guard against stop/restart/adoption completing while /v1/models was in flight.
              if (engine.session === probeSession && Boolean(engine.child || engine.adopted)) {
                const models = normalizeServedModels(payload)
                probeSession.servedModels = models
                probeSession.unknownFamilies = summarizeUnknownFamilies(models)
                probeSession.servedModelsAt = now
                probeSession.served = (models[0] && models[0].id) || ''
              }
            }
          } catch { /* endpoint is optional */ }
        }
      }

      // This route is the panel's only feed, so unfinished jobs have to be pulled
      // here: nothing else asks the engine for progress, and a cached snapshot
      // would freeze every row at "排队 0%" while the render actually finishes.
      const unfinished = [...jobs.values()].filter((job) => {
        const jobStatus = job.snapshot && job.snapshot.status
        return !isTerminalJobStatus(jobStatus)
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
            received: telaInstall.received, total: telaInstall.total, speedBps: telaInstall.speedBps || 0,
            asset: telaInstall.asset,
            version: telaInstall.version, error: telaInstall.error, finishedAt: telaInstall.finishedAt,
          },
          ffmpegInstall: {
            running: ffmpegInstall.running, stage: ffmpegInstall.stage, percent: ffmpegInstall.percent,
            received: ffmpegInstall.received, total: ffmpegInstall.total, speedBps: ffmpegInstall.speedBps || 0,
            error: ffmpegInstall.error,
            finishedAt: ffmpegInstall.finishedAt,
          },
        },
        modelPages: await modelPagesSnapshot(),
        promptProfiles: await listPromptProfiles(),
        jobs: [...jobs.values()].filter((job) => !job.hidden).map((job) => ({
          id: job.id,
          source: job.source,
          name: job.name,
          model: job.model || '',
          modelKind: job.modelKind || '',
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
          completedAt: job.completedAt || (job.snapshot && job.snapshot.completed_at ? job.snapshot.completed_at * 1000 : null),
          savedTo: job.savedTo,
          status: job.snapshot?.status || 'queued',
          progress: job.snapshot?.progress ?? 0,
          elapsed: job.snapshot?.elapsed_s ?? job.elapsedS ?? 0,
          elapsedMs: job.elapsedMs ?? null,
          previewAvailable: Boolean(job.snapshot && job.snapshot.preview_available),
          previewSeq: Number((job.snapshot && job.snapshot.preview_seq) || 0),
          remixedFromVideoId: job.remixedFromVideoId || '',
          error: job.snapshot?.error || null,
        })),
        outputs: await listOutputsWithProbe(),
        outputDir: state.OUTPUT_DIR,
        videoDir: videoOutputDir(),
        imageDir: imageOutputDir(),
        imageBusy: state.imageWork > 0,
        imageTools: imageToolsSnapshot(),
        at: Date.now(),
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
      const sys = await sampleSystem().catch(() => null)
      const gpu = sys ? { computeCap: sys.computeCap || '', gpuName: sys.gpuName || '' } : null
      const extraArgsVersionWarnings = computeExtraArgsVersionWarnings(config, engineOptions)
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
        extraArgsWarnings: extraArgsWarnings.concat(extraArgsVersionWarnings),
        extraArgsVersionWarnings,
        gpu,
        quantWarnings: engineQuantWarnings(engineOptions, gpu),
      })
    }

    if (sub === '/settings' && method === 'POST') {
      const body = await readJsonBody(req)
      const gpuSys = await sampleSystem().catch(() => null)
      const gpu = gpuSys ? { computeCap: gpuSys.computeCap || '', gpuName: gpuSys.gpuName || '' } : null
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
            const validated = validateEngineOptions(body.engineOptions, currentEngineOptions, nextResources, gpu)
            nextEngineOptions = validated.options
            extraArgsWarnings = validated.warnings
            if (JSON.stringify(nextEngineOptions) !== JSON.stringify(currentEngineOptions)) {
              const stripPerReq = (o) => {
                const { imageOutputFormat: _i, previewMode: _p, metadata: _m, ...rest } = o || {}
                return JSON.stringify(rest)
              }
              if (stripPerReq(nextEngineOptions) !== stripPerReq(currentEngineOptions)) {
                restartAffecting = true
              }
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
      const savedConfigAfter = await readConfig().catch(() => ({}))
      const extraArgsVersionWarnings = computeExtraArgsVersionWarnings(savedConfigAfter, result.nextEngineOptions)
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
        extraArgsWarnings: result.extraArgsWarnings.concat(extraArgsVersionWarnings),
        extraArgsVersionWarnings,
        restartRequired: Boolean(result.restartAffecting && engineRunning),
      })
    }

    if (sub === '/autosave' && method === 'POST') {
      const body = await readJsonBody(req)
      state.autoSaveEnabled = Boolean(body.enabled)
      await writeConfig({ autoSave: state.autoSaveEnabled })
      diag(`auto-save ${state.autoSaveEnabled ? 'on' : 'off'}`)
      return sendJson(res, 200, { autoSave: state.autoSaveEnabled })
    }

    // Reload plugin host state: clear cached version/candidate probes, re-read
    // profile paths/settings, re-detect tela/ffmpeg, and re-check DSH image tools.
    if (sub === '/reload' && method === 'POST') {
      if (!reloadInFlight) {
        reloadInFlight = (async () => {
          const busyInstallOrStart = Boolean(telaInstall.running || ffmpegInstall.running || state.engineStartPending > 0)
          await services.engine.loadRuntimeSettingsFromConfig()
          if (busyInstallOrStart) {
            await refreshPaths()
          } else {
            state.installedVersionCache = null
            await detectTela()
          }
          await rescanModelCandidates().catch((err) => diag(`reload rescan failed: ${String((err && err.message) || err)}`, 'warn'))
          await recheckImageToolsAfterConfigChange('').catch((err) => diag(`reload imageTools failed: ${String((err && err.message) || err)}`, 'warn'))
          diag(`plugin reloaded exe=${state.detection.exe || '-'} models=${paths.models || '-'} skippedDetect=${busyInstallOrStart}`)
          pushState(true)
          return {
            ok: true,
            version: state.detection.exe ? await installedVersion() : null,
            detected: detectionSummary(),
            imageTools: imageToolsSnapshot(),
          }
        })().finally(() => { reloadInFlight = null })
      }
      return sendJson(res, 200, await reloadInFlight)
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

    return false
  }
}
