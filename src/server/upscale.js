// Super-resolution (RelayVSR / SeedVR2) queue, standalone `tela render` runner, and orphan recovery.
import { spawn } from 'node:child_process'
import { existsSync, promises as fsp } from 'node:fs'
import path from 'node:path'
import { buildEngineRenderArgs } from '../../engine-settings.js'
import { compactObject, roundSeconds } from './history.js'

export function createUpscaleService(ctx) {
  const { runOnce, env, paths, engine, state, services } = ctx
  const { TELA_EXE, MODEL_ROOT } = env

  // --- super-resolution ------------------------------------------------------
  // Upscaling is a different model on the same GPU, so it is a standalone
  // `tela render -i <clip> --upscaler ...` run, never a `serve` request.
  const upscales = new Map()
  // Survives a plugin reload: without it a running render becomes an untracked
  // orphan and the panel silently forgets it was ever started.
  function upscaleStateFile() {
    if (process.env.TELA_WORKBENCH_UPSCALE_STATE) return process.env.TELA_WORKBENCH_UPSCALE_STATE
    return state.DIAG_FILE ? path.join(path.dirname(state.DIAG_FILE), 'tela-upscale-run.json') : ''
  }

  function upscaleStem(base, factor, kind = 'video') {
    // Keep generated names readable even when the source came from a long upload
    // name or a previous output.
    const clean = services.engine.safeStem(base) || (kind === 'image' ? 'image' : 'clip')
    const short = clean.length > 28 ? clean.slice(0, 28).trim() : clean
    return short + '_upscale' + factor + 'x'
  }

  const UPSCALE_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp'])

  function upscaleSourceKind(file) {
    return UPSCALE_IMAGE_EXTS.has(path.extname(String(file || '')).toLowerCase()) ? 'image' : 'video'
  }

  function upscaleScaleDetected(...values) {
    const text = values.filter(Boolean).join(' ').toLowerCase()
    if (/x4|_4x/.test(text)) return 4
    if (/x2|_2x/.test(text)) return 2
    return 0
  }

  function upscaleFamilyOf(...values) {
    const text = values.filter(Boolean).join(' ').toLowerCase()
    if (/seedvr/.test(text)) return 'seedvr2'
    if (/relay/.test(text)) return 'relayvsr'
    return 'custom'
  }

  function upscaleFamilyLabel(family, fallback, file) {
    if (family === 'relayvsr') return 'RelayVSR'
    if (family === 'seedvr2') {
      const name = path.basename(String(file || '')).toLowerCase()
      if (/7b/.test(name)) return 'SeedVR2 7B'
      if (/3b/.test(name)) return 'SeedVR2 3B'
      return 'SeedVR2'
    }
    return String(fallback || '').trim() || path.basename(String(file || '')) || 'Upscaler'
  }

  function upscaleModelInfo(version) {
    const modelFile = (version && version.files && version.files.upscaler) || ''
    const vaeFile = (version && version.files && version.files.upscalerVae) || ''
    const family = upscaleFamilyOf(version && version.kind, version && version.name, modelFile, vaeFile)
    return {
      family,
      label: upscaleFamilyLabel(family, version && version.name, modelFile),
      file: modelFile,
      vae: vaeFile,
      scale: upscaleScaleDetected(modelFile, vaeFile) || 2,
    }
  }

  function upscaleLaunchArgs(file, output, version, factor) {
    const vae = version && version.files ? version.files.upscalerVae : ''
    const spec = version.files.upscaler + ':x' + factor + (vae ? ':vae=' + vae : '')
    return ['render', '-i', file, '--upscaler', spec, '-o', output]
  }

  async function rememberUpscaleRun(runState) {
    const targetFile = upscaleStateFile()
    if (!targetFile) return
    try {
      await fsp.mkdir(path.dirname(targetFile), { recursive: true })
      if (!runState) await fsp.rm(targetFile, { force: true })
      else await fsp.writeFile(targetFile, JSON.stringify(runState, null, 2), 'utf8')
    } catch { /* best effort */ }
  }

  async function telaPidStatus(pid) {
    if (!pid) return false
    try {
      const { stdout } = await runOnce('tasklist.exe', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { timeout: 10000 })
      return /^"tela\.exe"/im.test(String(stdout).trim())
    } catch {
      return null
    }
  }

  async function pidIsTela(pid) {
    return (await telaPidStatus(pid)) === true
  }

  // Called once on load: adopt the record of a render that outlived the last Host.
  async function recoverUpscaleRun() {
    const targetFile = upscaleStateFile()
    if (!targetFile) return
    let saved = null
    try {
      saved = JSON.parse(await fsp.readFile(targetFile, 'utf8'))
    } catch {
      return
    }
    if (!saved || !saved.pid) return
    const alive = await telaPidStatus(saved.pid)
    if (alive === false) {
      await rememberUpscaleRun(null)
      return
    }
    if (alive === null) services.telemetry.diag(`could not verify orphan upscale pid=${saved.pid}; keeping it tracked`)
    upscales.set(saved.id || ('up_orphan_' + saved.pid), {
      id: saved.id || ('up_orphan_' + saved.pid),
      source: saved.source || '',
      output: saved.output || '',
      model: saved.model || '',
      modelKind: saved.modelKind || '',
      scale: saved.scale || 2,
      kind: saved.kind || upscaleSourceKind(saved.source || saved.output || ''),
      status: 'orphan',
      progress: 0,
      elapsed: Math.round((Date.now() - (saved.startedAt || Date.now())) / 1000),
      error: null,
      stage: '上次会话遗留的超分进程，仍在运行（结束后文件会出现在视频库或图片库）',
      createdAt: saved.createdAt || saved.startedAt || Date.now(),
      startedAt: saved.startedAt || Date.now(),
      pid: saved.pid || 0,
      log: [],
    })
    services.telemetry.diag(`recovered orphan upscale pid=${saved.pid}`)
  }


  async function pngTailHasIend(file) {
    const handle = await fsp.open(file, 'r')
    try {
      const stats = await handle.stat()
      const length = Math.min(65536, stats.size)
      if (length < 12) return false
      const buffer = Buffer.alloc(length)
      await handle.read(buffer, 0, length, stats.size - length)
      const marker = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82])
      return buffer.indexOf(marker) >= 0
    } finally {
      await handle.close().catch(() => undefined)
    }
  }

  async function verifyRecoveredImage(file) {
    if (path.extname(file).toLowerCase() !== '.png') return { state: 'unknown' }
    const dims = await services.engine.pngFileDimensions(file)
    if (!dims || !dims.width || !dims.height) return { state: 'invalid' }
    try {
      return { state: (await pngTailHasIend(file)) ? 'ok' : 'invalid' }
    } catch {
      return { state: 'unknown' }
    }
  }

  async function verifyRecoveredVideo(file) {
    const args = [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height,nb_frames,avg_frame_rate',
      '-show_entries', 'format=duration',
      '-of', 'json', file,
    ]
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const { stdout } = await runOnce(state.FFPROBE, args, { timeout: 20000 })
        let parsed = null
        try { parsed = JSON.parse(stdout) } catch { return { state: 'unknown' } }
        const stream = (parsed.streams && parsed.streams[0]) || {}
        const duration = Number((parsed.format && parsed.format.duration) || 0)
        const ok = Number(stream.width) > 0 && Number(stream.height) > 0 && duration > 0
        // A successful ffprobe that finds no usable video/length is evidence of a
        // bad render. If ffprobe itself cannot run, do not delete the file.
        return { state: ok ? 'ok' : 'invalid' }
      } catch {
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 300))
      }
    }
    return { state: 'unknown' }
  }

  // A render adopted from a previous Host is not our child, so there is no close
  // event to wait for. Poll its PID until it finishes, then release the GPU slot.
  async function refreshOrphanUpscales() {
    const orphans = [...upscales.values()].filter((record) => record && record.status === 'orphan')
    if (!orphans.length) return false
    let changed = false
    for (const record of orphans) {
      if (!record.pid) continue
      const alive = await telaPidStatus(record.pid)
      if (alive !== false) continue
      const outputPresent = Boolean(record.output && existsSync(record.output))
      let outcome = 'missing'
      if (outputPresent) {
        // A crashed render can leave a truncated file. Only call it done when it
        // is actually readable (the normal child-close path can trust exit code 0).
        const outputKind = record.kind || upscaleSourceKind(record.output || record.source || '')
        const verification = outputKind === 'image'
          ? await verifyRecoveredImage(record.output)
          : await verifyRecoveredVideo(record.output)
        outcome = verification.state
        // Only delete when we have positive evidence the output is unusable.
        // An unavailable ffprobe must not destroy a valid render.
        if (outcome === 'invalid') await fsp.rm(record.output, { force: true }).catch(() => undefined)
      }
      const done = outcome === 'ok'
      const message = done
        ? '上次会话遗留的超分已完成，文件在视频库或图片库'
        : (outcome === 'missing'
          ? '上次会话遗留的超分进程已结束，但没有生成输出文件'
          : (outcome === 'invalid'
            ? '上次会话遗留的超分进程已结束，但输出文件不完整，已删除'
            : '上次会话遗留的超分进程已结束，但无法验证输出完整性，文件已保留（请确认 ffprobe 或人工检查）'))
      record.child = null
      record.status = done ? 'done' : 'failed'
      record.progress = done ? 100 : 0
      const completedAt = Date.now()
      const elapsedMs = Math.max(0, completedAt - (record.startedAt || completedAt))
      record.elapsed = Math.round(elapsedMs / 1000)
      record.completedAt = completedAt
      record.elapsedMs = elapsedMs
      const elapsedS = roundSeconds(elapsedMs)
      record.elapsedS = elapsedS
      record.stage = message
      record.error = done ? null : message
      const mediaKind = record.kind || upscaleSourceKind(record.output || record.source || '')
      let outputBytes = 0
      let dimensions = null
      if (done && record.output) {
        try { outputBytes = (await fsp.stat(record.output)).size } catch { /* best effort */ }
        if (mediaKind === 'image') {
          dimensions = await services.engine.pngFileDimensions(record.output).catch(() => null)
        }
        try {
          const entry = compactObject({
            file: path.basename(record.output),
            historyId: record.id,
            kind: mediaKind,
            source: path.basename(record.source || ''),
            model: record.model || '',
            modelKind: record.modelKind || '',
            scale: record.scale,
            bytes: outputBytes || null,
            startedAt: record.startedAt || completedAt,
            completedAt,
            elapsedMs,
            elapsedS,
            at: completedAt,
            savedAt: completedAt,
          })
          if (mediaKind === 'image') {
            entry.name = path.basename(record.output, path.extname(record.output))
            entry.mode = 'upscale'
            entry.width = dimensions ? dimensions.width : 0
            entry.height = dimensions ? dimensions.height : 0
            entry.size = dimensions ? dimensions.width + 'x' + dimensions.height : ''
            entry.format = path.extname(record.output).slice(1).toLowerCase()
          }
          await services.engine.writeIndexEntry(entry)
        } catch { /* index is best effort */ }
      }
      if (services.history) {
        services.history.recordHistory({
          id: record.id,
          kind: 'upscale',
          pageId: 'upscale',
          mode: mediaKind,
          status: done ? 'completed' : 'failed',
          name: path.basename(record.output || record.source || ''),
          file: done ? path.basename(record.output) : '',
          path: done ? record.output : '',
          source: path.basename(record.source || ''),
          model: record.model || '',
          modelKind: record.modelKind || '',
          width: dimensions ? dimensions.width : null,
          height: dimensions ? dimensions.height : null,
          size: dimensions ? dimensions.width + 'x' + dimensions.height : '',
          bytes: outputBytes || null,
          params: compactObject({ scale: record.scale, mediaKind }),
          createdAt: record.createdAt || record.startedAt || completedAt,
          startedAt: record.startedAt || completedAt,
          completedAt,
          savedAt: done ? completedAt : null,
          elapsedMs,
          elapsedS,
          error: done ? null : message,
        }).catch(() => undefined)
      }
      changed = true
      services.telemetry.diag(`orphan upscale finished pid=${record.pid} status=${record.status}`)
    }
    if (!changed) return false
    const stillActive = [...upscales.values()].some((record) => record
      && (record.status === 'running' || record.status === 'orphan'))
    if (!stillActive) await rememberUpscaleRun(null)
    services.telemetry.pushState(true)
    return true
  }

  function upscaleRoots() {
    const roots = []
    const extra = process.env.TELA_WORKBENCH_UPSCALERS
    if (extra) {
      for (const dir of extra.split(path.delimiter)) {
        if (dir.trim()) roots.push(dir.trim())
      }
    }
    roots.push(path.join(paths.models || MODEL_ROOT, 'upscale_models'))
    const comfyBases = [paths.comfy].filter(Boolean)
    for (const base of comfyBases) {
      roots.push(path.join(base, 'upscale_models'))
      roots.push(path.join(base, 'upscale_models', 'SEEDVR2'))
      roots.push(path.join(base, 'SEEDVR2'))
      roots.push(path.join(base, 'diffusion_models'))
      roots.push(path.join(base, 'diffusion_models', 'seedvr2'))
      roots.push(path.join(base, 'diffusion_models', 'upscale_models'))
    }
    return [...new Set(roots)]
  }

  function isSeedvrParentDir(file) {
    return /seedvr/i.test(path.basename(path.dirname(String(file || ''))))
  }

  function findVaeFor(file) {
    // Prefer tela's own model root, with a local fallback beside the chosen model
    // (e.g. ComfyUI's SEEDVR2 folder) when the VAE lives in the same directory.
    const candidates = [
      path.join(paths.models || MODEL_ROOT, 'vae', 'seedvr2_ema_vae_fp16.safetensors'),
      path.join(path.dirname(file), 'seedvr2_ema_vae_fp16.safetensors'),
      path.join(path.dirname(path.dirname(file)), 'vae', 'seedvr2', 'seedvr2_ema_vae_fp16.safetensors'),
    ]
    if (upscaleFamilyOf(file) === 'seedvr2') {
      candidates.splice(2, 0, path.join(path.dirname(file), 'ema_vae_fp16.safetensors'))
    }
    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate
    }
    return null
  }

  function findRelayVae(scale) {
    // VAEs always live in tela's own model root so generation and upscaling see
    // the same layout.
    const candidate = path.join(paths.models || MODEL_ROOT, 'vae', `relayvsr_flash_vae_x${scale}_fp32.safetensors`)
    return existsSync(candidate) ? candidate : null
  }

  // Only report upscalers that are actually on disk: a greyed-out entry beats a
  // button that fails at runtime.
  async function findUpscalers() {
    const found = []
    const seen = new Set()
    for (const root of upscaleRoots()) {
      let names = []
      try { names = await fsp.readdir(root) } catch { continue }
      for (const name of names) {
        if (!/\.safetensors$/i.test(name)) continue
        if (!/seedvr|relayvsr|relay[_-]?vsr|esrgan|upscal/i.test(name)) continue
        if (/vae|latent[_-]?upscaler/i.test(name)) continue
        const full = path.join(root, name)
        if (seen.has(full.toLowerCase())) continue
        seen.add(full.toLowerCase())
        let bytes = 0
        try { bytes = (await fsp.stat(full)).size } catch { /* unreadable */ }
        const family = upscaleFamilyOf(name)
        const scale = upscaleScaleDetected(name) || 2
        found.push({
          id: full.toLowerCase(),
          path: full,
          name,
          label: upscaleFamilyLabel(family, name, full),
          kind: family === 'seedvr2' ? 'seedvr2' : (family === 'relayvsr' ? 'relayvsr' : 'custom'),
          scale,
          vae: family === 'relayvsr' ? findRelayVae(scale) : findVaeFor(full),
          bytes,
          // Rough VRAM need, used to warn before a small card tries something big.
          needMB: Math.round(bytes / 1048576 * 1.25) + 1500,
        })
      }
    }
    // A model picked explicitly on the upscale page may live outside the usual
    // folders; still offer it.
    const config = await services.configStore.readConfig().catch(() => ({}))
    const picked = String(config.upscaleModel || '').trim()
    if (picked && existsSync(picked) && !seen.has(picked.toLowerCase())) {
      let bytes = 0
      try { bytes = (await fsp.stat(picked)).size } catch { /* unreadable */ }
      const name = path.basename(picked)
      const family = upscaleFamilyOf(name)
      const scale = upscaleScaleDetected(name) || 2
      found.push({
        id: picked.toLowerCase(),
        path: picked,
        name,
        label: upscaleFamilyLabel(family, name, picked),
        kind: family === 'seedvr2' ? 'seedvr2' : (family === 'relayvsr' ? 'relayvsr' : 'custom'),
        scale,
        vae: family === 'relayvsr' ? findRelayVae(scale) : findVaeFor(picked),
        bytes,
        needMB: Math.round(bytes / 1048576 * 1.25) + 1500,
      })
    }
    found.sort((a, b) => a.needMB - b.needMB)
    return found
  }

  async function uniqueOutput(stem, kind = 'video') {
    const dir = kind === 'image' ? services.engine.imageOutputDir() : services.engine.videoOutputDir()
    if (!dir) throw new Error('还没有输出目录')
    await fsp.mkdir(dir, { recursive: true })
    const extension = kind === 'image' ? '.png' : '.mp4'
    let target = path.join(dir, stem + extension)
    let counter = 2
    for (;;) {
      // Legacy clips may still live in the output root; never create a second
      // file with the same name across the two locations.
      if (!existsSync(target) && !existsSync(path.join(state.OUTPUT_DIR, path.basename(target)))) {
        return target
      }
      target = path.join(dir, `${stem}_${counter}${extension}`)
      counter += 1
    }
  }

  // `tela render -i <clip> --upscaler <file>:x2[:vae=...]` — pure super-resolution.

  async function startUpscale(input) {
    if (services.installer.telaInstall.running) {
      const error = new Error('正在安装或更新 tela，请完成后再开始超分')
      error.status = 409
      throw error
    }
    if (state.engineStartPending > 0) {
      const error = new Error('生成引擎正在启动或切换，等它完成后再开始超分')
      error.status = 409
      throw error
    }
    state.upscaleLaunchPending += 1
    try { return await startUpscaleUnlocked(input) }
    finally { state.upscaleLaunchPending = Math.max(0, state.upscaleLaunchPending - 1) }
  }

  async function startUpscaleUnlocked({ source, modelId, scale, createdAt }) {
    if (engine.child || engine.adopted) {
      const error = new Error('引擎正在运行，超分需要独占显存：请先停止引擎')
      error.status = 409
      throw error
    }
    const file = path.resolve(String(source || ''))
    if (!existsSync(file)) {
      const error = new Error('找不到源文件：' + (source || ''))
      error.status = 400
      throw error
    }
    const config = await services.configStore.readConfig()
    const upscalePage = services.modelConfig.pageConfigFor(config, 'upscale')
    const version = services.modelConfig.pageVersionFor(config, 'upscale', upscalePage && upscalePage.activeVersionId)
    if (!version) {
      const error = new Error('超分功能还没有模型版本')
      error.status = 400
      throw error
    }
    const validation = await services.modelConfig.validateVersion('upscale', version)
    if (!validation.ok) throw services.modelConfig.makeConfigPreflightError('upscale', version, validation)
    const kind = upscaleSourceKind(file)
    const info = upscaleModelInfo(version)
    // The selected version is the source of truth.  Its filename can carry an
    // explicit x4 marker; otherwise both RelayVSR and SeedVR2 default to x2.
    const factor = info.scale
    const model = {
      label: info.label,
      path: info.file,
      vae: info.vae,
      family: info.family,
      needMB: 0,
    }
    const stem = upscaleStem(path.basename(file, path.extname(file)), factor, kind)
    const output = await uniqueOutput(stem, kind)
    const args = upscaleLaunchArgs(file, output, version, factor)
    const resources = await services.engine.resolveResources()
    const engineOptions = await services.engine.resolveEngineOptions()
    args.push(...buildEngineRenderArgs(engineOptions, resources))

    const id = 'up_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
    const created = Number(createdAt) > 0 ? Number(createdAt) : Date.now()
    const record = {
      id, source: file, output, model: model.label, modelKind: model.family, modelPath: model.path,
      kind, scale: factor, status: 'running', progress: 0, elapsed: 0, error: null,
      createdAt: created, startedAt: Date.now(), log: [],
    }
    upscales.set(id, record)
    services.telemetry.pushLog(`[upscale] ${model.label} x${factor} <- ${path.basename(file)}`)
    services.telemetry.diag(`upscale start id=${id} kind=${kind} model=${model.label} x${factor} src=${file}`)
    services.telemetry.pushState(true)
    await rememberUpscaleRun({
      id, pid: null, kind, source: file, output, model: model.label, modelKind: model.family, scale: factor, createdAt: record.createdAt, startedAt: record.startedAt,
    })

    const child = spawn(state.detection.exe || TELA_EXE, args, { env: services.engine.childEnv(), windowsHide: true })
    record.child = child
    await rememberUpscaleRun({
      id, pid: child.pid, kind, source: file, output, model: model.label, modelKind: model.family, scale: factor, createdAt: record.createdAt, startedAt: record.startedAt,
    })
    const feed = (chunk) => {
      const text = String(chunk)
      record.log.push(text)
      if (record.log.length > 200) record.log.splice(0, record.log.length - 200)
      // Without a TTY tela prints no percentage, so keep the latest meaningful line
      // as a stage hint instead of pretending a bar knows where it is.
      const line = text.split(/\r?\n/).map((row) => row.trim()).filter(Boolean).pop()
      if (line) record.stage = line.replace(/\s+/g, ' ').slice(0, 160)
      const percent = text.match(/(\d{1,3})\s*%/)
      const frames = text.match(/(\d+)\s*\/\s*(\d+)\s*(?:帧|frames?)/i)
      if (frames && Number(frames[2]) > 0) {
        record.progress = Math.min(99, Math.round((Number(frames[1]) / Number(frames[2])) * 100))
      } else if (percent && Number(percent[1]) <= 100) {
        record.progress = Math.max(record.progress, Number(percent[1]))
      }
    }
    child.stdout.on('data', feed)
    child.stderr.on('data', feed)
    const timer = setInterval(() => {
      record.elapsed = Math.round((Date.now() - record.startedAt) / 1000)
    }, 1000)
    timer.unref?.()
    let terminalHandled = false
    child.on('close', async (code) => {
      if (terminalHandled) return
      terminalHandled = true
      clearInterval(timer)
      record.child = null
      const completedAt = Date.now()
      const elapsedMs = Math.max(0, completedAt - record.startedAt)
      const elapsedS = roundSeconds(elapsedMs)
      record.elapsed = Math.round(elapsedMs / 1000)
      record.completedAt = completedAt
      record.elapsedMs = elapsedMs
      record.elapsedS = elapsedS
      if (!record.cancelled && code === 0 && existsSync(output)) {
        record.status = 'done'
        record.progress = 100
        let outputBytes = 0
        let dimensions = null
        try { outputBytes = (await fsp.stat(output)).size } catch { /* best effort */ }
        if (kind === 'image') {
          dimensions = await services.engine.pngFileDimensions(output).catch(() => null)
        }
        try {
          const entry = compactObject({
            file: path.basename(output),
            historyId: id,
            kind,
            source: path.basename(file),
            model: model.label,
            modelKind: model.family,
            scale: factor,
            bytes: outputBytes || null,
            startedAt: record.startedAt,
            completedAt,
            elapsedMs,
            elapsedS,
            at: completedAt,
            savedAt: completedAt,
          })
          if (kind === 'image') {
            entry.name = path.basename(output, path.extname(output))
            entry.mode = 'upscale'
            entry.width = dimensions ? dimensions.width : 0
            entry.height = dimensions ? dimensions.height : 0
            entry.size = dimensions ? dimensions.width + 'x' + dimensions.height : ''
            entry.format = path.extname(output).slice(1).toLowerCase()
          }
          await services.engine.writeIndexEntry(entry)
        } catch { /* index is best effort */ }
        if (services.history) {
          services.history.recordHistory({
            id,
            kind: 'upscale',
            pageId: 'upscale',
            mode: kind,
            status: 'completed',
            name: path.basename(output, path.extname(output)),
            file: path.basename(output),
            path: output,
            source: path.basename(file),
            model: model.label,
            modelKind: model.family,
            checkpoint: path.basename(model.path || ''),
            width: dimensions ? dimensions.width : null,
            height: dimensions ? dimensions.height : null,
            size: dimensions ? dimensions.width + 'x' + dimensions.height : '',
            bytes: outputBytes || null,
            params: compactObject({ scale: factor, mediaKind: kind }),
            createdAt: record.createdAt || record.startedAt,
            startedAt: record.startedAt,
            completedAt,
            savedAt: completedAt,
            elapsedMs,
            elapsedS,
          }).catch(() => undefined)
        }
        services.telemetry.diag(`upscale done id=${id} kind=${kind} out=${path.basename(output)} ${elapsedS}s`)
      } else {
        record.status = 'failed'
        const tail = record.log.join('').split(/\r?\n/).filter(Boolean).slice(-3).join(' ')
        // A user cancel is not a crash: keep the reason the user actually caused.
        record.error = record.cancelled ? '已取消' : (tail.slice(-300) || ('退出码 ' + code))
        if (services.history) {
          services.history.recordHistory({
            id,
            kind: 'upscale',
            pageId: 'upscale',
            mode: kind,
            status: record.cancelled ? 'cancelled' : 'failed',
            name: path.basename(file),
            source: path.basename(file),
            model: model.label,
            modelKind: model.family,
            checkpoint: path.basename(model.path || ''),
            params: compactObject({ scale: factor, mediaKind: kind }),
            createdAt: record.createdAt || record.startedAt,
            startedAt: record.startedAt,
            completedAt,
            elapsedMs,
            elapsedS,
            error: record.error,
          }).catch(() => undefined)
        }
        services.telemetry.diag(`upscale failed id=${id} code=${code}`)
        // A killed or crashed render leaves a truncated file behind; drop it so the
        // library never shows an unplayable clip or image.
        await fsp.rm(output, { force: true }).catch(() => undefined)
      }
      await rememberUpscaleRun(null)
      services.telemetry.pushState(true)
      pumpUpscale()
    })
    child.on('error', (error) => {
      if (terminalHandled) return
      terminalHandled = true
      clearInterval(timer)
      const completedAt = Date.now()
      const elapsedMs = Math.max(0, completedAt - record.startedAt)
      const elapsedS = roundSeconds(elapsedMs)
      record.status = 'failed'
      record.error = String((error && error.message) || error)
      record.elapsed = Math.round(elapsedMs / 1000)
      record.completedAt = completedAt
      record.elapsedMs = elapsedMs
      record.elapsedS = elapsedS
      record.child = null
      if (services.history) {
        services.history.recordHistory({
          id,
          kind: 'upscale',
          pageId: 'upscale',
          mode: kind,
          status: record.cancelled ? 'cancelled' : 'failed',
          name: path.basename(file),
          source: path.basename(file),
          model: model.label,
          modelKind: model.family,
          checkpoint: path.basename(model.path || ''),
          params: compactObject({ scale: factor, mediaKind: kind }),
          createdAt: record.createdAt || record.startedAt,
          startedAt: record.startedAt,
          completedAt,
          elapsedMs,
          elapsedS,
          error: record.error,
        }).catch(() => undefined)
      }
      fsp.rm(output, { force: true }).catch(() => undefined)
      rememberUpscaleRun(null)
      services.telemetry.pushState(true)
      pumpUpscale()
    })
    return { id, output: path.basename(output), model: model.label, scale: factor, kind, needMB: model.needMB }
  }

  function upscaleSnapshot() {
    const rows = [...upscales.values()].map((record) => ({
      id: record.id, source: path.basename(record.source), output: path.basename(record.output),
      model: record.model, kind: record.kind || upscaleSourceKind(record.source), scale: record.scale, status: record.status,
      path: record.output,
      createdAt: record.createdAt || record.startedAt || 0,
      progress: record.progress,
      // An adopted orphan has no timer of its own: derive its age from startedAt.
      elapsed: record.status === 'orphan'
        ? Math.round((Date.now() - (record.startedAt || Date.now())) / 1000)
        : record.elapsed,
      error: record.error,
      cancelled: Boolean(record.cancelled),
      stage: record.stage || '',
    }))
    // Queued sources are visible too: a list that only shows the running item made
    // a five-file queue look like a single file.
    upscaleQueue.forEach((item, index) => {
      rows.push({
        // Index keeps two queued copies of the same file from sharing a React key.
        id: 'q_' + index + '_' + path.basename(item.source),
        source: path.basename(item.source), output: '',
        model: '', kind: item.kind || upscaleSourceKind(item.source), scale: item.scale, status: 'queued',
        createdAt: item.createdAt || 0,
        progress: 0, elapsed: 0, error: null, stage: '等待前面的任务',
      })
    })
    return rows
  }

  function clearFinishedUpscales() {
    let removed = 0
    for (const [id, record] of upscales) {
      if (!record) continue
      // A just-cancelled process can still be alive briefly; keep its row until
      // the close handler releases the child so it can still be seen as active.
      if (record.status === 'done' || (record.status === 'failed' && !record.child)) {
        upscales.delete(id)
        removed += 1
      }
    }
    return removed
  }

  // One GPU, one upscale at a time: extra sources wait in this queue and start as
  // the previous process exits.
  const upscaleQueue = []

  async function enqueueUpscales(input) {
    if (services.installer.telaInstall.running) {
      const error = new Error('正在安装或更新 tela，请完成后再开始超分')
      error.status = 409
      throw error
    }
    if (state.engineStartPending > 0) {
      const error = new Error('生成引擎正在启动或切换，等它完成后再开始超分')
      error.status = 409
      throw error
    }
    state.upscaleLaunchPending += 1
    try { return await enqueueUpscalesUnlocked(input) }
    finally { state.upscaleLaunchPending = Math.max(0, state.upscaleLaunchPending - 1) }
  }

  async function enqueueUpscalesUnlocked({ sources }) {
    if (engine.child || engine.adopted) {
      const error = new Error('引擎正在运行，超分需要独占显存：请先停止引擎')
      error.status = 409
      throw error
    }
    // A render adopted from the previous Host still owns the GPU.
    const orphan = [...upscales.values()].find((record) => record.status === 'orphan')
    if (orphan) {
      const error = new Error('上次会话的超分进程仍在运行，等它结束再开始（或到任务管理器结束 tela.exe）')
      error.status = 409
      throw error
    }
    const list = (Array.isArray(sources) ? sources : [sources]).filter(Boolean)
    if (!list.length) {
      const error = new Error('没有选择要超分的文件')
      error.status = 400
      throw error
    }
    const config = await services.configStore.readConfig()
    const upscalePage = services.modelConfig.pageConfigFor(config, 'upscale')
    const version = services.modelConfig.pageVersionFor(config, 'upscale', upscalePage && upscalePage.activeVersionId)
    if (!version) {
      const error = new Error('超分功能还没有模型版本')
      error.status = 400
      throw error
    }
    const validation = await services.modelConfig.validateVersion('upscale', version)
    if (!validation.ok) throw services.modelConfig.makeConfigPreflightError('upscale', version, validation)
    const queuedAt = Date.now()
    for (const source of list) {
      const file = path.resolve(String(source))
      if (!existsSync(file)) {
        const error = new Error('找不到源文件：' + path.basename(String(source)))
        error.status = 400
        throw error
      }
      upscaleQueue.push({ source: file, kind: upscaleSourceKind(file), createdAt: queuedAt })
    }
    pumpUpscale()
    return { queued: list.length, running: upscaleQueue.length }
  }

  function pumpUpscale() {
    const running = [...upscales.values()].some((record) => record.status === 'running')
    if (running || !upscaleQueue.length) return
    const next = upscaleQueue.shift()
    startUpscale(next).catch((error) => {
      services.telemetry.diag(`upscale start failed: ${String((error && error.message) || error)}`)
      services.telemetry.pushState(true)
      pumpUpscale()
    })
  }

  return {
    upscales,
    upscaleQueue,
    upscaleStem,
    upscaleSourceKind,
    upscaleScaleDetected,
    upscaleFamilyOf,
    upscaleFamilyLabel,
    upscaleModelInfo,
    upscaleLaunchArgs,
    upscaleStateFile,
    recoverUpscaleRun,
    refreshOrphanUpscales,
    isSeedvrParentDir,
    findRelayVae,
    findUpscalers,
    uniqueOutput,
    startUpscale,
    upscaleSnapshot,
    clearFinishedUpscales,
    enqueueUpscales,
    pumpUpscale,
  }
}
