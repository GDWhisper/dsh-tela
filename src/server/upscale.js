// Super-resolution (RelayVSR / SeedVR2) queue, standalone `tela render` runner, and orphan recovery.
import { spawn } from 'node:child_process'
import { existsSync, promises as fsp } from 'node:fs'
import path from 'node:path'
import { buildEngineRenderArgs } from '../../engine-settings.js'
import { compactObject, roundSeconds } from './history.js'
import {
  upscaleFamilyOf as pureUpscaleFamilyOf,
  upscaleScaleFromNames,
  parseRelayVsrMetaFactor,
  isPreQuantInt8Filename,
  validateUpscaleModifiers,
  buildUpscalerSpec,
} from './upscale-rules.js'
import { isRemoteModelUrl } from './model-assets.js'

export function createUpscaleService(ctx) {
  const { runOnce, env, paths, engine, engineBase, state, services } = ctx
  const { TELA_EXE, MODEL_ROOT } = env

  // --- super-resolution ------------------------------------------------------
  // Supports both standalone CLI (`tela render --upscaler ...`, exclusive GPU)
  // and Tela v0.6.1 HTTP standalone upscaling (`POST /v1/videos` or
  // `/v1/images/edits` with `model` and `prompt` omitted, `upscaler=<bare>`).
  const upscales = new Map()
  // Survives a plugin reload: without it a running render becomes an untracked
  // orphan and the panel silently forgets it was ever started.
  function upscaleStateFile() {
    if (process.env.STUDIO_WORKBENCH_UPSCALE_STATE) return process.env.STUDIO_WORKBENCH_UPSCALE_STATE
    return state.DIAG_FILE ? path.join(path.dirname(state.DIAG_FILE), 'studio-upscale-run.json') : ''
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
    return upscaleScaleFromNames(...values)
  }

  function upscaleFamilyOf(...values) {
    return pureUpscaleFamilyOf(...values)
  }

  let upscaleStarting = false

  function isPathInExpectedModelSubdir(file, root, subdirs) {
    if (!file || !root) return false
    const resolvedFile = path.resolve(file)
    const resolvedRoot = path.resolve(root)
    const rel = path.relative(resolvedRoot, resolvedFile)
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return false
    const parts = rel.split(/[\\/]/)
    if (parts.length !== 2) return false
    return subdirs.includes(parts[0].toLowerCase())
  }

  function engineHasModelRootFor(file, role = 'upscaler') {
    if (!file) return true
    const subdirs = role === 'upscalerVae'
      ? ['vae', 'seedvr2', 'upscale_models', 'diffusion_models']
      : ['upscale_models', 'diffusion_models', 'seedvr2']
    const sessionRoots = (engine.session && Array.isArray(engine.session.modelRoots))
      ? engine.session.modelRoots
      : []
    const latentRoot = engine.session && engine.session.latentRoot ? [engine.session.latentRoot] : []
    const roots = [...new Set([...sessionRoots, ...latentRoot, paths.models, paths.comfy, MODEL_ROOT].filter(Boolean))]
    return roots.some((root) => isPathInExpectedModelSubdir(file, root, subdirs))
  }

  async function readUpscaleMeta(version) {
    const modelFile = (version && version.files && version.files.upscaler) || ''
    const vaeFile = (version && version.files && version.files.upscalerVae) || ''
    const family = upscaleFamilyOf(version && version.kind, version && version.name, modelFile, vaeFile)
    const meta = {
      ditFactor: 0,
      vaeFactor: 0,
      isPreQuantInt8: isPreQuantInt8Filename(modelFile),
    }
    if (family === 'relayvsr' && services.modelConfig && typeof services.modelConfig.inspectSafetensors === 'function') {
      if (modelFile && existsSync(modelFile)) {
        const upInfo = await services.modelConfig.inspectSafetensors(modelFile)
        if (upInfo && upInfo.ok) meta.ditFactor = parseRelayVsrMetaFactor(upInfo.metadata)
      }
      if (vaeFile && existsSync(vaeFile)) {
        const vaeInfo = await services.modelConfig.inspectSafetensors(vaeFile)
        if (vaeInfo && vaeInfo.ok) meta.vaeFactor = parseRelayVsrMetaFactor(vaeInfo.metadata)
      }
    }
    return meta
  }

  async function upscaleVersionsPayload(config) {
    const upscalePage = services.modelConfig.pageConfigFor(config, 'upscale')
    const versions = upscalePage && Array.isArray(upscalePage.versions) ? upscalePage.versions : []
    const items = []
    for (const version of versions) {
      const info = upscaleModelInfo(version)
      const meta = await readUpscaleMeta(version)
      items.push({
        id: version.id,
        name: version.name,
        kind: version.kind,
        family: info.family,
        label: info.label,
        defaultScale: meta.ditFactor || meta.vaeFactor || info.scale,
        ditFactor: meta.ditFactor,
        vaeFactor: meta.vaeFactor,
        isPreQuantInt8: meta.isPreQuantInt8,
        active: version.id === (upscalePage && upscalePage.activeVersionId),
        httpReady: Boolean(info.file && engineHasModelRootFor(info.file, 'upscaler') && (!info.vae || engineHasModelRootFor(info.vae, 'upscalerVae'))),
      })
    }
    return items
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

  function upscaleLaunchArgs(file, output, version, factor, modifiers = {}) {
    const info = upscaleModelInfo(version)
    const spec = buildUpscalerSpec({
      file: info.file,
      vaeFile: info.vae,
      family: info.family,
      scale: factor,
      modifiers,
      bare: false,
    })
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
    const extra = process.env.STUDIO_WORKBENCH_UPSCALERS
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

  function resolveUpscaleExecutionMode(requestedMode) {
    const mode = String(requestedMode || 'auto').trim().toLowerCase()
    const engineRunning = Boolean(engine.child || engine.adopted)
    if (mode === 'cli') return 'cli'
    if (mode === 'http') return 'http'
    return engineRunning ? 'http' : 'cli'
  }

  function resolveUpscaleVersion(config, modelId) {
    const upscalePage = services.modelConfig.pageConfigFor(config, 'upscale')
    const id = String(modelId || '').trim() || (upscalePage && upscalePage.activeVersionId)
    return services.modelConfig.pageVersionFor(config, 'upscale', id)
  }

  async function finalizeUpscaleSuccess({ id, record, file, output, kind, model, factor, modifiers, executionMode }) {
    if (record.terminalHandled) return
    if (record.cancelled) {
      await finalizeUpscaleFailure({ id, record, file, output, kind, model, factor, errorMessage: '已取消', executionMode })
      return
    }
    record.terminalHandled = true
    const completedAt = Date.now()
    const elapsedMs = Math.max(0, completedAt - record.startedAt)
    const elapsedS = roundSeconds(elapsedMs)
    record.elapsed = Math.round(elapsedMs / 1000)
    record.completedAt = completedAt
    record.elapsedMs = elapsedMs
    record.elapsedS = elapsedS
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
        executionMode,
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
        params: compactObject({ scale: factor, mediaKind: kind, executionMode, ...(modifiers || {}) }),
        createdAt: record.createdAt || record.startedAt,
        startedAt: record.startedAt,
        completedAt,
        savedAt: completedAt,
        elapsedMs,
        elapsedS,
      }).catch(() => undefined)
    }
    services.telemetry.diag(`upscale done id=${id} mode=${executionMode} kind=${kind} out=${path.basename(output)} ${elapsedS}s`)
  }

  async function finalizeUpscaleFailure({ id, record, file, output, kind, model, factor, errorMessage, executionMode }) {
    if (record.terminalHandled) return
    record.terminalHandled = true
    const completedAt = Date.now()
    const elapsedMs = Math.max(0, completedAt - record.startedAt)
    const elapsedS = roundSeconds(elapsedMs)
    record.elapsed = Math.round(elapsedMs / 1000)
    record.completedAt = completedAt
    record.elapsedMs = elapsedMs
    record.elapsedS = elapsedS
    record.status = 'failed'
    record.error = record.cancelled ? '已取消' : String(errorMessage || '超分失败').slice(-300)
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
        params: compactObject({ scale: factor, mediaKind: kind, executionMode }),
        createdAt: record.createdAt || record.startedAt,
        startedAt: record.startedAt,
        completedAt,
        elapsedMs,
        elapsedS,
        error: record.error,
      }).catch(() => undefined)
    }
    services.telemetry.diag(`upscale failed id=${id} mode=${executionMode} err=${record.error}`, 'error')
    await fsp.rm(output, { force: true }).catch(() => undefined)
  }

  function mediaMimeForUpscale(file) {
    const ext = path.extname(String(file || '')).toLowerCase()
    if (ext === '.png') return 'image/png'
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
    if (ext === '.webp') return 'image/webp'
    if (ext === '.mov') return 'video/quicktime'
    if (ext === '.webm') return 'video/webm'
    if (ext === '.mkv') return 'video/x-matroska'
    if (ext === '.avi') return 'video/x-msvideo'
    return 'video/mp4'
  }

  function sleepAbortable(ms, signal) {
    return new Promise((resolve) => {
      if (signal && signal.aborted) { resolve(); return }
      const onAbort = () => { clearTimeout(timer); resolve() }
      const timer = setTimeout(() => {
        if (signal) signal.removeEventListener('abort', onAbort)
        resolve()
      }, ms)
      if (signal) signal.addEventListener('abort', onAbort, { once: true })
    })
  }

  async function runHttpUpscale({ id, record, file, output, kind, model, version, factor, modifiers }) {
    const bareSpec = buildUpscalerSpec({
      file: model.path,
      vaeFile: model.vae,
      family: model.family,
      scale: factor,
      modifiers,
      bare: true,
    })
    const abortController = new AbortController()
    record.abortController = abortController
    record.stage = 'HTTP 超分提交中…'
    const timer = setInterval(() => {
      record.elapsed = Math.round((Date.now() - record.startedAt) / 1000)
    }, 1000)
    timer.unref?.()
    try {
      const bytes = await fsp.readFile(file)
      if (kind === 'image') {
        const form = new FormData()
        // Omit both model and prompt so Tela v0.6.1 runs standalone HTTP upscaling
        // instead of chaining onto startup_checkpoint.
        form.set('upscaler', bareSpec)
        form.set('response_format', 'b64_json')
        const ext = path.extname(output).toLowerCase()
        form.set('output_format', (ext === '.jpg' || ext === '.jpeg') ? 'jpeg' : (ext === '.webp' ? 'webp' : 'png'))
        form.append('image', new Blob([bytes], { type: mediaMimeForUpscale(file) }), path.basename(file))
        record.stage = 'HTTP 图片超分处理中…'
        services.telemetry.pushState(true)
        const res = await fetch(`${engineBase()}/v1/images/edits`, {
          method: 'POST',
          body: form,
          signal: abortController.signal,
        })
        const payload = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(payload?.error?.message || payload?.error || `HTTP ${res.status}`)
        const item = Array.isArray(payload.data) ? payload.data[0] : null
        const b64 = item && (item.b64_json || item.base64)
        if (!b64) throw new Error('引擎没有返回超分后的图片')
        await fsp.mkdir(path.dirname(output), { recursive: true })
        await fsp.writeFile(output, Buffer.from(b64, 'base64'))
      } else {
        const form = new FormData()
        // Omit both model and prompt so Tela v0.6.1 runs standalone HTTP upscaling
        // instead of chaining onto startup_checkpoint (http.cpp:211-213).
        form.set('upscaler', bareSpec)
        form.append('video', new Blob([bytes], { type: mediaMimeForUpscale(file) }), path.basename(file))
        record.stage = 'HTTP 视频超分处理中…'
        services.telemetry.pushState(true)
        const submitRes = await fetch(`${engineBase()}/v1/videos`, {
          method: 'POST',
          body: form,
          signal: abortController.signal,
        })
        const submitPayload = await submitRes.json().catch(() => ({}))
        if (!submitRes.ok) throw new Error(submitPayload?.error?.message || submitPayload?.error || `HTTP ${submitRes.status}`)
        const remoteId = submitPayload && submitPayload.id
        if (!remoteId) throw new Error('引擎未返回超分任务 ID')
        record.remoteJobId = remoteId
        while (true) {
          if (record.cancelled) throw new Error('已取消')
          await sleepAbortable(1500, abortController.signal)
          if (record.cancelled) throw new Error('已取消')
          const pollRes = await fetch(`${engineBase()}/v1/videos/${encodeURIComponent(remoteId)}`, {
            signal: abortController.signal,
          })
          if (pollRes.status === 404 && record.cancelled) throw new Error('已取消')
          const pollPayload = await pollRes.json().catch(() => ({}))
          if (!pollRes.ok) throw new Error(pollPayload?.error?.message || `HTTP ${pollRes.status}`)
          const status = String(pollPayload.status || '').toLowerCase()
          if (typeof pollPayload.progress === 'number') {
            record.progress = Math.max(record.progress, Math.min(99, Math.round(pollPayload.progress)))
          }
          if (pollPayload.stage || pollPayload.message) {
            record.stage = String(pollPayload.stage || pollPayload.message).slice(0, 160)
          }
          services.telemetry.pushState(true)
          if (status === 'completed' || status === 'done') break
          if (status === 'failed' || status === 'error' || status === 'cancelled') {
            throw new Error(pollPayload?.error?.message || pollPayload?.error || 'HTTP 超分失败')
          }
        }
        record.stage = '正在下载超分结果…'
        services.telemetry.pushState(true)
        const dlRes = await fetch(`${engineBase()}/v1/videos/${encodeURIComponent(remoteId)}/content`, {
          signal: abortController.signal,
        })
        if (!dlRes.ok) throw new Error(`下载超分视频失败 HTTP ${dlRes.status}`)
        const arrayBuf = await dlRes.arrayBuffer()
        await fsp.mkdir(path.dirname(output), { recursive: true })
        await fsp.writeFile(output, Buffer.from(arrayBuf))
      }
      if (record.cancelled) throw new Error('已取消')
      await finalizeUpscaleSuccess({ id, record, file, output, kind, model, factor, modifiers, executionMode: 'http' })
    } catch (error) {
      await finalizeUpscaleFailure({
        id, record, file, output, kind, model, factor,
        errorMessage: record.cancelled ? '已取消' : String((error && error.message) || error),
        executionMode: 'http',
      })
    } finally {
      clearInterval(timer)
      record.abortController = null
      services.telemetry.pushState(true)
      pumpUpscale()
    }
  }

  async function startUpscaleUnlocked({ source, modelId, scale, modifiers, mode, createdAt }) {
    const executionMode = resolveUpscaleExecutionMode(mode)
    const engineRunning = Boolean(engine.child || engine.adopted)
    if (executionMode === 'cli' && engineRunning) {
      const error = new Error('引擎正在运行，CLI 独占模式需要独占显存：请先停止引擎或切换为 HTTP 模式')
      error.status = 409
      throw error
    }
    if (executionMode === 'http' && !engineRunning) {
      const error = new Error('当前没有运行中的引擎，无法使用 HTTP 超分模式（请先启动引擎或改用 CLI 独占模式）')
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
    const version = resolveUpscaleVersion(config, modelId)
    if (!version) {
      const error = new Error('超分功能还没有模型版本')
      error.status = 400
      throw error
    }
    const validation = await services.modelConfig.validateVersion('upscale', version)
    if (!validation.ok) throw services.modelConfig.makeConfigPreflightError('upscale', version, validation)
    const kind = upscaleSourceKind(file)
    const info = upscaleModelInfo(version)
    const meta = await readUpscaleMeta(version)
    const requestedScale = scale !== undefined && scale !== null && scale !== '' ? scale : info.scale
    const check = validateUpscaleModifiers(info.family, Object.assign({}, modifiers || {}, { scale: requestedScale }), meta)
    if (!check.ok) {
      const error = new Error(check.errors.join('；'))
      error.status = 400
      throw error
    }
    if (executionMode === 'http') {
      if (isRemoteModelUrl(info.file) || (info.vae && isRemoteModelUrl(info.vae))) {
        const error = new Error('HTTP 超分模式不支持远程 URL 权重；请改用 CLI 独占模式或先下载到本地模型目录')
        error.status = 409
        throw error
      }
      if (!engineHasModelRootFor(info.file, 'upscaler') || (info.vae && !engineHasModelRootFor(info.vae, 'upscalerVae'))) {
        const error = new Error('所选超分权重不在当前引擎模型根目录下，HTTP 模式无法按裸文件名解析；请移动权重到模型根目录或改用 CLI 独占模式')
        error.status = 409
        throw error
      }
    }
    const factor = check.scale
    const normalizedMods = check.normalized
    const model = {
      label: info.label,
      path: info.file,
      vae: info.vae,
      family: info.family,
      needMB: 0,
    }
    const stem = upscaleStem(path.basename(file, path.extname(file)), factor, kind)
    const output = await uniqueOutput(stem, kind)

    const id = 'up_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
    const created = Number(createdAt) > 0 ? Number(createdAt) : Date.now()
    const record = {
      id, source: file, output, model: model.label, modelKind: model.family, modelPath: model.path,
      modelId: version.id, executionMode,
      kind, scale: factor, modifiers: normalizedMods, status: 'running', progress: 0, elapsed: 0, error: null,
      createdAt: created, startedAt: Date.now(), log: [],
    }
    upscales.set(id, record)
    upscaleStarting = false
    services.telemetry.pushLog(`[upscale:${executionMode}] ${model.label} x${factor} <- ${path.basename(file)}`)
    services.telemetry.diag(`upscale start id=${id} mode=${executionMode} kind=${kind} model=${model.label} x${factor} src=${file}`)
    services.telemetry.pushState(true)

    if (executionMode === 'http') {
      runHttpUpscale({ id, record, file, output, kind, model, version, factor, modifiers: normalizedMods })
      return { id, output: path.basename(output), model: model.label, scale: factor, kind, executionMode, needMB: 0 }
    }

    const args = upscaleLaunchArgs(file, output, version, factor, normalizedMods)
    const resources = await services.engine.resolveResources()
    const engineOptions = await services.engine.resolveEngineOptions()
    args.push(...buildEngineRenderArgs(engineOptions, resources))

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
        services.telemetry.diag(`upscale failed id=${id} code=${code}`, 'error')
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
      model: record.model, kind: record.kind || upscaleSourceKind(record.source), scale: record.scale,
      executionMode: record.executionMode || 'cli',
      status: record.status,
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
        id: item.queueId || ('q_' + index + '_' + path.basename(item.source)),
        source: path.basename(item.source), output: '',
        model: item.modelLabel || '', kind: item.kind || upscaleSourceKind(item.source), scale: item.scale,
        executionMode: item.mode || 'auto',
        status: 'queued',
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
      if (record.status === 'done' || (record.status === 'failed' && !record.child && !record.abortController)) {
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

  async function enqueueUpscalesUnlocked({ sources, modelId, scale, modifiers, mode }) {
    const executionMode = resolveUpscaleExecutionMode(mode)
    const engineRunning = Boolean(engine.child || engine.adopted)
    if (executionMode === 'cli' && engineRunning) {
      const error = new Error('引擎正在运行，CLI 独占模式需要独占显存：请先停止引擎或切换为 HTTP 模式')
      error.status = 409
      throw error
    }
    if (executionMode === 'http' && !engineRunning) {
      const error = new Error('当前没有运行中的引擎，无法使用 HTTP 超分模式（请先启动引擎或改用 CLI 独占模式）')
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
    const version = resolveUpscaleVersion(config, modelId)
    if (!version) {
      const error = new Error('超分功能还没有模型版本')
      error.status = 400
      throw error
    }
    const validation = await services.modelConfig.validateVersion('upscale', version)
    if (!validation.ok) throw services.modelConfig.makeConfigPreflightError('upscale', version, validation)
    const info = upscaleModelInfo(version)
    const meta = await readUpscaleMeta(version)
    const requestedScale = scale !== undefined && scale !== null && scale !== '' ? scale : info.scale
    const check = validateUpscaleModifiers(info.family, Object.assign({}, modifiers || {}, { scale: requestedScale }), meta)
    if (!check.ok) {
      const error = new Error(check.errors.join('；'))
      error.status = 400
      throw error
    }
    if (executionMode === 'http') {
      if (isRemoteModelUrl(info.file) || (info.vae && isRemoteModelUrl(info.vae))) {
        const error = new Error('HTTP 超分模式不支持远程 URL 权重；请改用 CLI 独占模式或先下载到本地模型目录')
        error.status = 409
        throw error
      }
      if (!engineHasModelRootFor(info.file, 'upscaler') || (info.vae && !engineHasModelRootFor(info.vae, 'upscalerVae'))) {
        const error = new Error('所选超分权重不在当前引擎模型根目录下，HTTP 模式无法按裸文件名解析；请移动权重到模型根目录或改用 CLI 独占模式')
        error.status = 409
        throw error
      }
    }
    const queuedAt = Date.now()
    for (let index = 0; index < list.length; index += 1) {
      const source = list[index]
      const file = path.resolve(String(source))
      if (!existsSync(file)) {
        const error = new Error('找不到源文件：' + path.basename(String(source)))
        error.status = 400
        throw error
      }
      upscaleQueue.push({
        queueId: 'q_' + queuedAt.toString(36) + '_' + index + '_' + Math.random().toString(36).slice(2, 5),
        source: file,
        kind: upscaleSourceKind(file),
        modelId: version.id,
        modelLabel: info.label,
        scale: check.scale,
        modifiers: check.normalized,
        mode: executionMode,
        createdAt: queuedAt,
      })
    }
    pumpUpscale()
    return { queued: list.length, running: upscaleQueue.length, mode: executionMode, scale: check.scale }
  }

  async function cancelUpscale(id) {
    const targetId = String(id || '')
    const queuedIdx = upscaleQueue.findIndex((item) => item.queueId === targetId)
    if (queuedIdx >= 0) {
      upscaleQueue.splice(queuedIdx, 1)
      services.telemetry.pushState(true)
      return { id: targetId, status: 'cancelled' }
    }
    const record = upscales.get(targetId)
    if (!record) return null
    if (record.status === 'orphan') {
      const error = new Error('这是上次会话遗留的进程，面板无法取消：请在任务管理器结束 tela.exe')
      error.status = 409
      throw error
    }
    if (record.terminalHandled || record.status === 'done' || record.status === 'failed') {
      const error = new Error('超分任务已结束')
      error.status = 409
      throw error
    }
    record.cancelled = true
    if (record.executionMode === 'http') {
      const remoteJobId = record.remoteJobId
      const hadAbort = Boolean(record.abortController)
      // Abort synchronously FIRST so runHttpUpscale's catch/finally owns the
      // terminal transition & single history write without racing DELETE.
      if (record.abortController) {
        try { record.abortController.abort() } catch { /* best effort */ }
      }
      if (remoteJobId) {
        fetch(`${engineBase()}/v1/videos/${encodeURIComponent(remoteJobId)}`, {
          method: 'DELETE',
          signal: AbortSignal.timeout(5000),
        }).catch(() => undefined)
      }
      if (!hadAbort && !record.terminalHandled) {
        record.terminalHandled = true
        record.status = 'failed'
        record.error = '已取消'
        if (services.history) {
          const now = Date.now()
          const elapsedMs = Math.max(0, now - (record.startedAt || now))
          services.history.recordHistory({
            id: record.id,
            kind: 'upscale',
            pageId: 'upscale',
            mode: record.kind || '',
            status: 'cancelled',
            name: path.basename(record.source || ''),
            source: path.basename(record.source || ''),
            model: record.model || '',
            params: { scale: record.scale, mediaKind: record.kind, executionMode: 'http' },
            createdAt: record.createdAt || record.startedAt || now,
            startedAt: record.startedAt || now,
            completedAt: now,
            elapsedMs,
            elapsedS: Number((elapsedMs / 1000).toFixed(1)),
            error: '已取消',
          }).catch(() => undefined)
        }
      }
    } else {
      if (record.child) {
        try { record.child.kill() } catch { /* already gone */ }
      }
      record.status = 'failed'
      record.error = '已取消'
      if (!record.child && !record.terminalHandled && services.history) {
        record.terminalHandled = true
        const now = Date.now()
        const elapsedMs = Math.max(0, now - (record.startedAt || now))
        services.history.recordHistory({
          id: record.id,
          kind: 'upscale',
          pageId: 'upscale',
          mode: record.kind || '',
          status: 'cancelled',
          name: path.basename(record.source || ''),
          source: path.basename(record.source || ''),
          model: record.model || '',
          params: { scale: record.scale, mediaKind: record.kind, executionMode: 'cli' },
          createdAt: record.createdAt || record.startedAt || now,
          startedAt: record.startedAt || now,
          completedAt: now,
          elapsedMs,
          elapsedS: Number((elapsedMs / 1000).toFixed(1)),
          error: '已取消',
        }).catch(() => undefined)
      }
    }
    services.telemetry.pushState(true)
    return { id: record.id, status: record.cancelled ? 'cancelled' : record.status }
  }

  function pumpUpscale() {
    const running = [...upscales.values()].some((record) => record.status === 'running' || record.abortController)
    if (running || upscaleStarting || !upscaleQueue.length) return
    upscaleStarting = true
    const next = upscaleQueue.shift()
    startUpscale(next).catch((error) => {
      upscaleStarting = false
      services.telemetry.diag(`upscale start failed: ${String((error && error.message) || error)}`, 'error')
      services.telemetry.pushState(true)
      pumpUpscale()
    }).finally(() => {
      upscaleStarting = false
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
    engineHasModelRootFor,
    readUpscaleMeta,
    upscaleVersionsPayload,
    upscaleLaunchArgs,
    upscaleStateFile,
    recoverUpscaleRun,
    refreshOrphanUpscales,
    isSeedvrParentDir,
    findRelayVae,
    findUpscalers,
    uniqueOutput,
    startUpscale,
    cancelUpscale,
    upscaleSnapshot,
    clearFinishedUpscales,
    enqueueUpscales,
    pumpUpscale,
  }
}
