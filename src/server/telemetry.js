// Host GPU/RAM telemetry (nvidia-smi), SSE live state stream, idle policy, and diagnostics logging.
import { appendFile } from 'node:fs'
import os from 'node:os'
import { isTerminalJobStatus } from './job-cancel.js'

export function createTelemetry(ctx) {
  const { runOnce, LOG_LIMIT, engineBase, engine, jobs, sseClients, state, services } = ctx

  let lastPushed = ''

  // Machine telemetry for the strip at the top of the panel. nvidia-smi is a
  // process spawn, so it is throttled and only sampled while someone is watching.
  const sysCache = { at: 0, value: null }
  let sysSamplePromise = null

  async function sampleSystem() {
    if (Date.now() - sysCache.at < 3000 && sysCache.value) return sysCache.value
    if (sysSamplePromise) return sysSamplePromise
    sysSamplePromise = (async () => {
      const value = {
        ramTotalMB: Math.round(os.totalmem() / 1048576),
        ramFreeMB: Math.round(os.freemem() / 1048576),
        vramTotalMB: null, vramUsedMB: null, gpuUtil: null, gpuTempC: null, computeCap: '', gpuName: '',
      }
      try {
        let stdout = ''
        let hasComputeCap = true
        try {
          ({ stdout } = await runOnce('nvidia-smi.exe', [
            '--query-gpu=utilization.gpu,temperature.gpu,memory.used,memory.total,compute_cap,name',
            '--format=csv,noheader,nounits',
          ], { timeout: 5000 }))
        } catch (err) {
          const msg = String((err && (err.stderr || err.message)) || '')
          const isMissingOrHung = Boolean(err && (err.code === 'ENOENT' || err.killed || err.signal))
          const unsupportedField = /compute_cap|not a valid|field/i.test(msg)
          if (isMissingOrHung || !unsupportedField) throw err
          hasComputeCap = false
          ({ stdout } = await runOnce('nvidia-smi.exe', [
            '--query-gpu=utilization.gpu,temperature.gpu,memory.used,memory.total,name',
            '--format=csv,noheader,nounits',
          ], { timeout: 5000 }))
        }
        const first = String(stdout).trim().split(/\r?\n/)[0] || ''
        const parts = first.split(',').map((part) => part.trim())
        if (hasComputeCap && parts.length >= 6) {
          value.gpuUtil = Number(parts[0])
          value.gpuTempC = Number(parts[1])
          value.vramUsedMB = Number(parts[2])
          value.vramTotalMB = Number(parts[3])
          value.computeCap = parts[4]
          value.gpuName = parts.slice(5).join(', ')
        } else if (!hasComputeCap && parts.length >= 5) {
          value.gpuUtil = Number(parts[0])
          value.gpuTempC = Number(parts[1])
          value.vramUsedMB = Number(parts[2])
          value.vramTotalMB = Number(parts[3])
          value.gpuName = parts.slice(4).join(', ')
        }
      } catch { /* no NVIDIA driver or no nvidia-smi: RAM only */ }
      sysCache.at = Date.now()
      sysCache.value = value
      return value
    })().finally(() => { sysSamplePromise = null })
    return sysSamplePromise
  }

  function quickState() {
    return {
      engine: {
        status: engine.status,
        parked: Boolean(engine.parked),
        running: Boolean(engine.child || engine.adopted),
        readyAt: engine.readyAt,
        ...(engine.session ? { session: { ...engine.session } } : {}),
        // The page's event handler only merges this frame, so anything it must
        // redraw live (installer progress, exe detection, active model session)
        // has to be in here.
        install: {
          running: services.installer.telaInstall.running, stage: services.installer.telaInstall.stage, percent: services.installer.telaInstall.percent,
          received: services.installer.telaInstall.received, total: services.installer.telaInstall.total, speedBps: services.installer.telaInstall.speedBps || 0,
          asset: services.installer.telaInstall.asset,
          version: services.installer.telaInstall.version, error: services.installer.telaInstall.error, finishedAt: services.installer.telaInstall.finishedAt,
        },
        ffmpegInstall: {
          running: services.installer.ffmpegInstall.running, stage: services.installer.ffmpegInstall.stage, percent: services.installer.ffmpegInstall.percent,
          received: services.installer.ffmpegInstall.received, total: services.installer.ffmpegInstall.total, speedBps: services.installer.ffmpegInstall.speedBps || 0,
          error: services.installer.ffmpegInstall.error,
          finishedAt: services.installer.ffmpegInstall.finishedAt,
        },
        detected: services.configStore.detectionSummary(),
      },
      jobs: [...jobs.values()].filter((job) => !job.hidden).map((job) => ({
        id: job.id,
        source: job.source || '',
        name: job.name || '',
        model: job.model || '',
        modelKind: job.modelKind || '',
        status: (job.snapshot && job.snapshot.status) || 'queued',
        progress: (job.snapshot && job.snapshot.progress) ?? 0,
        elapsed: (job.snapshot && job.snapshot.elapsed_s) ?? job.elapsedS ?? 0,
        elapsedMs: job.elapsedMs ?? null,
        completedAt: job.completedAt || (job.snapshot && job.snapshot.completed_at ? job.snapshot.completed_at * 1000 : null),
        error: (job.snapshot && job.snapshot.error) || null,
        previewAvailable: Boolean(job.snapshot && job.snapshot.preview_available),
        previewSeq: Number((job.snapshot && job.snapshot.preview_seq) || 0),
        remixedFromVideoId: job.remixedFromVideoId || '',
        savedTo: job.savedTo,
      })),
      imageBusy: state.imageWork > 0,
      imageTools: services.imageTools.imageToolsSnapshot(),
      at: Date.now(),
      sys: sysCache.value,
      upscales: services.upscale.upscaleSnapshot(),
      longFilm: services.longfilm.longFilmSnapshot(),
    }
  }

  function pushState(force) {
    if (!sseClients.size) return
    const payload = quickState()
    const text = JSON.stringify(payload)
    if (!force && text === lastPushed) return
    lastPushed = text
    const frame = `data: ${text}\n\n`
    for (const client of sseClients) {
      try { client.write(frame) } catch { sseClients.delete(client) }
    }
  }

  async function idleTick() {
    if (!engine.child) return
    const unfinished = [...jobs.values()].some((job) => {
      const jobStatus = job.snapshot && job.snapshot.status
      return !isTerminalJobStatus(jobStatus)
    })
    if (unfinished) return
    const idleMinutes = (Date.now() - state.lastAction) / 60000
    if (!engine.parked && state.IDLE_FREE_MIN > 0 && idleMinutes >= state.IDLE_FREE_MIN) {
      try {
        await fetch(`${engineBase()}/free`, { method: 'POST', signal: AbortSignal.timeout(20000) })
        engine.parked = true
        pushState(true)
        diag(`idle ${state.IDLE_FREE_MIN}m: freed VRAM (process kept)`)
      } catch (error) {
        diag(`idle free failed: ${String((error && error.message) || error)}`, 'warn')
      }
    }
    if (state.IDLE_STOP_MIN > 0 && idleMinutes >= state.IDLE_STOP_MIN) {
      diag(`idle ${state.IDLE_STOP_MIN}m: stopping engine`)
      await services.engine.stopEngine().catch(() => undefined)
    }
  }


  // Written next to the engine, so a failure survives the page that produced it.
  // services.runtimeLog owns elevation + size rotation; the appendFile fallback
  // keeps unit stubs that only provide state.DIAG_FILE working.
  function diag(line, level = 'info') {
    const runtimeLog = services && services.runtimeLog
    if (runtimeLog && typeof runtimeLog.diag === 'function') {
      runtimeLog.diag(line, level)
      return
    }
    if (!state.DIAG_FILE) return
    try {
      appendFile(state.DIAG_FILE, `${new Date().toISOString()} ${line}\n`, () => undefined)
    } catch { /* diagnostics never break the request */ }
  }

  function pushLog(text, level = 'info') {
    const runtimeLog = services && services.runtimeLog
    for (const line of String(text).split(/\r?\n/)) {
      if (!line.trim()) continue
      engine.log.push(line)
      if (runtimeLog && typeof runtimeLog.engine === 'function') runtimeLog.engine(line, level)
    }
    if (engine.log.length > LOG_LIMIT) engine.log.splice(0, engine.log.length - LOG_LIMIT)
  }

  return {
    sysCache,
    sampleSystem,
    quickState,
    pushState,
    idleTick,
    diag,
    pushLog,
  }
}
