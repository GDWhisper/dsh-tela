// Tela engine process supervisor, runtime preset writer, latent/DWD job specs,
// video job queue, H3-Image execution, and library output index.
import { spawn } from 'node:child_process'
import { existsSync, promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  VRAM_CHOICES,
  GPU_CHOICES,
  IMAGE_OUTPUT_FORMATS,
  DEFAULT_ENGINE_OPTIONS,
  normalizeEngineOptions,
  parseExtraArgs,
  validateQuantSpec,
  assertQuantMapForGpu,
  QUANT_GPU_MESSAGES,
  validatePort,
  validateIdleMinutes,
  buildEngineServeArgs,
  engineLaunchSignature,
} from '../../engine-settings.js'
import { resolveReferenceAudioMode } from './media-ffmpeg.js'
import { buildSessionParamsSummary, compactObject, normalizePromptHead, roundSeconds } from './history.js'
import {
  parseImageBatchCount,
  resolveImageSeed,
  parseImageOutputCompression,
  encodedImageDimensions,
} from './image-format.js'
import { serializeLoraSpec } from './lora-rules.js'
import {
  JOB_CANCELLED_STATUS,
  JOB_CANCEL_MESSAGES,
  isTerminalJobStatus,
  buildCancelledRecordPatch,
  resolveCancelOutcome,
} from './job-cancel.js'
import {
  checkInferenceRules,
  parseSpectralSpec,
  extraArgsInferenceParams,
  presetLinesToParams,
  normalizeKnotText,
  PIKA_KNOTS,
  LIGHTX2V_KNOTS,
} from './inference-rules.js'
import {
  buildControlNetSpec,
  validateControlNetSchedule,
  checkControlNetCompatibility,
  isControlMediaFile,
  validateRefModList,
  buildRefModSpec,
  validateDialList,
  buildDialSpec,
} from './ecology-rules.js'
import {
  parseAudioWindowSpec,
  parseExtendSpec,
  validateVideoEditInput,
} from './video-edit-rules.js'
import {
  validateWindowConfig,
  validateShotsArray,
} from './longfilm-native.js'
import {
  isIdeogramKind,
  isPikaFile,
  detectPrequantizedLabel,
} from './model-registry.js'
import { isSafePresetFileName, parseTelaPresetText } from './tela-discovery.js'
import {
  validateRefItems,
  validatePinsSpec,
  buildRefJsonItem,
} from './reference-rules.js'
import {
  parseSizePair,
  validateIdeogramGeometry,
  validateH3ImageSize,
  analyzeSnapback,
} from './ideogram-rules.js'
import {
  isBareAssetSpec,
  hasSpatialResidualTensorKeys,
  validateUpscaleModifiers,
  buildUpscalerSpec,
  normaliseLatentMode,
  validateLatentConfig,
  buildLatentUpscalerSpec,
} from './upscale-rules.js'
import { isRemoteModelUrl, remoteModelDisplayLabel } from './model-assets.js'
import { checkExtraArgsAgainstVersion } from './extra-args-rules.js'

export function createEngineService(ctx) {
  const { runOnce, env, paths, engine, jobs, engineBase, state, services } = ctx
  const { TELA_EXE, MODEL_ROOT, PRESET_FILE, DEFAULT_PORT, DEFAULT_IDLE_FREE_MIN, DEFAULT_IDLE_STOP_MIN } = env

  function childEnv(extraEnv) {
    const env = {
      ...process.env,
      TELA_MODELS: paths.models || MODEL_ROOT,
      // Only point tela at ComfyUI when we actually know a directory; otherwise
      // leave tela's own fallback alone instead of forcing it off.
      ...(paths.comfy ? { COMFYUI_MODELS: paths.comfy } : {}),
      // Keep tela's own prompt/quant/spill cache on the same drive as the install
      // instead of defaulting to ~/.cache/tela on C.
      ...(state.CACHE_DIR ? { TELA_CACHE: state.CACHE_DIR } : {}),
      TELA_SPILL_DIR: state.SPILL_DIR,
      NO_COLOR: '1',
    }
    // tela 0.5.x finds ffmpeg/ffprobe through PATH on Windows (even its own bin
    // folder is not enough). Put the tela bin folder first so the binaries our
    // installer drops there are visible to `serve` and `render`.
    const exe = state.detection.exe || TELA_EXE
    const binDir = exe ? path.dirname(exe) : ''
    if (binDir) {
      const current = env.PATH || env.Path || ''
      delete env.Path
      env.PATH = current ? binDir + path.delimiter + current : binDir
    }
    // One process may need a different ComfyUI root than the one found during
    // startup (currently the latent upscaler lives under a ComfyUI models tree).
    Object.assign(env, extraEnv || {})
    return env
  }

  // Kill whatever is listening on our port. Windows has no parent-child kill here:
  // an engine left behind by a previous DSH process has no handle to call.
  async function listenerPids(port) {
    try {
      const { stdout } = await runOnce('netstat.exe', ['-ano', '-p', 'TCP'], { timeout: 15000 })
      const pids = new Set()
      for (const line of String(stdout).split(/\r?\n/)) {
        if (!/LISTENING/i.test(line)) continue
        if (!new RegExp('[:.]' + port + '\\s').test(line)) continue
        const pid = line.trim().split(/\s+/).pop()
        if (/^\d+$/.test(pid) && pid !== '0') pids.add(pid)
      }
      return [...pids]
    } catch {
      return null
    }
  }

  async function killByPort(port) {
    const pids = (await listenerPids(port)) || []
    for (const pid of pids) {
      await runOnce('taskkill.exe', ['/PID', pid, '/F'], { timeout: 10000 }).catch(() => undefined)
    }
    return pids
  }

  function isTelaHealth(value) {
    return Boolean(value && typeof value === 'object' && !Array.isArray(value)
      && typeof value.ready === 'boolean'
      && typeof value.version === 'string'
      && typeof value.abi_version === 'number')
  }

  async function health() {
    try {
      const res = await fetch(`${engineBase()}/health`, { signal: AbortSignal.timeout(2500) })
      if (!res.ok) return null
      const data = await res.json()
      // Another local service may also answer /health. Treat the Tela-specific
      // shape as the identity check before ever adopting or killing a port owner.
      return isTelaHealth(data) ? data : null
    } catch {
      return null
    }
  }

  async function waitReady(expectedChild = null, timeoutMs = 180000) {
    const started = Date.now()
    const assertChild = () => {
      if (!engine.child || (expectedChild && engine.child !== expectedChild)
        || (expectedChild && (expectedChild.exitCode !== null || expectedChild.signalCode !== null))) {
        throw new Error(engine.error || 'engine process exited before it became ready')
      }
    }
    while (Date.now() - started < timeoutMs) {
      assertChild()
      const snapshot = await health()
      // A slow /health response must not make a process that died meanwhile look ready.
      assertChild()
      if (snapshot && snapshot.ready) {
        if (expectedChild && expectedChild.pid) {
          const pids = await listenerPids(state.PORT)
          // netstat can be unavailable in a stripped environment; only enforce a
          // positive mismatch. This catches a different tela process owning the port.
          if (pids && pids.length && !pids.includes(String(expectedChild.pid))) {
            throw new Error('the port is served by another tela process (pid ' + pids.join(',') + ')')
          }
          assertChild()
        }
        engine.status = 'ready'
        engine.readyAt = Date.now()
        services.telemetry.pushLog(`[engine] ready (${snapshot.version}) in ${Math.round((engine.readyAt - engine.startedAt) / 1000)}s`)
        return { status: 'ready', health: snapshot }
      }
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
    engine.status = 'error'
    engine.error = 'engine did not become ready'
    throw new Error(engine.error)
  }

  // Presets: the plugin ships quickstart (official INT4) and a ComfyUI example;
  // tela's own preset folder is listed too. The picked one is remembered.
  // A filename alone says nothing. Read the preset and summarise what it will
  // actually load: pipeline, precision, and whether a distillation LoRA is used.
  async function describePreset(file) {
    try {
      const text = (await fsp.readFile(file, 'utf8')).replace(/^\uFEFF/, '')
      const map = {}
      for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith('#')) continue
        const index = trimmed.indexOf('=')
        if (index < 0) continue
        map[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim()
      }
      const checkpoint = map.checkpoint || ''
      const lora = map.lora || ''
      // A preset may name itself in Chinese via a leading `# 名称: ...` comment, so
      // the picker can stay readable while the filename stays ASCII.
      const titleLine = text.split(/\r?\n/).find((line) => /^#\s*(名称|名字|title|name)\s*[:：=]/.test(line.trim()))
      const title = titleLine ? titleLine.replace(/^#\s*(名称|名字|title|name)\s*[:：=]\s*/i, '').trim() : ''
      // Absolute paths only work on the machine that wrote them.
      const localPath = /^[A-Za-z]:[\\/]/.test(checkpoint) || /^[A-Za-z]:[\\/]/.test(lora)
      const pipeline = /ref2va/i.test(checkpoint) ? 'Ref2VA' : (/fl2va/i.test(checkpoint) ? 'FL2VA' : 'Unknown')
      const precision = /int4|w4a8/i.test(checkpoint)
        ? 'INT4'
        : (/int8/i.test(checkpoint) ? 'INT8' : (/nvfp4/i.test(checkpoint) ? 'NVFP4' : '?'))
      // Step count: the filename wins when it says so, then the knots ladder, then
      // the known distillation families (pika ships 6-step, AnyFlow2 ships 4-step).
      let steps = '25 steps (base)'
      if (lora && !/^(none|off)$/i.test(lora)) {
        const named = /(\d+)step/i.exec(lora)
        const knots = String(map.knots || '').split(',').map((part) => part.trim()).filter(Boolean)
        if (named) steps = named[1] + ' steps'
        else if (knots.length > 1) steps = (knots.length - 1) + ' steps'
        else if (/pika/i.test(lora)) steps = '6 steps'
        else if (/anyflow2/i.test(lora)) steps = '4 steps'
        else steps = 'LoRA'
      }
      return {
        pipeline, precision, steps, title, localPath,
        summary: (title ? '' : pipeline + ' ' + precision + ' · ' + steps),
      }
    } catch {
      return {}
    }
  }

  async function listPresets() {
    const rows = []
    const scan = async (dir, source, prefix) => {
      let names = []
      try { names = await fsp.readdir(dir) } catch { return }
      for (const name of names) {
        if (!name.toLowerCase().endsWith('.txt')) continue
        if (prefix && !name.toLowerCase().startsWith(prefix)) {
          const known = Object.values(TARGET_PRESET_NAMES).some((names) => names.includes(name.toLowerCase()))
          if (!known) continue
        }
        const full = path.join(dir, name)
        rows.push({ name, path: full, source, ...(await describePreset(full)) })
      }
    }
    const userDir = services.configStore.userPresetsDir()
    if (userDir) await scan(userDir, 'custom')
    // Presets that live next to tela itself are picked up only when they carry our
    // dsh- names, so tela's own shipped presets never pollute the picker.
    const telaDir = telaPresetsDir()
    if (telaDir) await scan(telaDir, 'custom', 'dsh-')
    // tela's own presets are deliberately not listed: they are tuned for other
    // pipelines (Viggle, AnyFlow) and only made the picker look wrong. A preset
    // chosen from outside is still shown, because the select must match the value.
    const current = await resolvePreset()
    if (current && !rows.some((row) => row.path === current) && existsSync(current)) {
      rows.push({ name: path.basename(current), path: current, source: 'custom', ...(await describePreset(current)) })
    }
    // The same file can arrive twice (scan used backslashes, the stored config used
    // forward slashes); collapse those so the picker never lists one preset twice.
    const seen = new Set()
    return rows.filter((row) => {
      const key = String(row.path).toLowerCase().replace(/\//g, '\\')
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }

  // One fixed preset file per feature tab, so a page and its weights cannot drift
  // apart. Order matters: tela's own folder first, then the profile folder.
  const TARGET_PRESET_NAMES = {
    fl: ['dsh-fl2va.txt'],
    ref: ['dsh-ref2va.txt'],
    remake: ['dsh-viggle-swap.txt'],
    scene: ['dsh-viggle-edit.txt'],
  }
  const TARGET_LABELS = { fl: '首尾帧', ref: '参考图', remake: '人物替换', scene: '场景替换' }

  function telaPresetsDir() {
    const exe = state.detection.exe || TELA_EXE
    return exe ? path.join(path.dirname(exe), '..', 'presets') : ''
  }

  function isPathStrictlyInsideDir(candidateReal, dirReal) {
    const rootLower = path.resolve(dirReal).toLowerCase()
    const prefix = rootLower.endsWith(path.sep) ? rootLower : rootLower + path.sep
    return path.resolve(candidateReal).toLowerCase().startsWith(prefix)
  }

  function clearSessionDiscovery() {
    if (!engine.session) return
    engine.session.served = ''
    engine.session.servedModels = []
    engine.session.unknownFamilies = []
    engine.session.servedModelsAt = 0
  }

  // Read-only listing of Tela's own shipped presets (non-`dsh-` .txt files) so
  // users can import upstream recipes into a draft without waiting for a plugin release.
  async function listTelaShippedPresets() {
    const dir = telaPresetsDir()
    if (!dir) return { dir: '', presets: [] }
    let realDir
    let names = []
    try {
      realDir = await fsp.realpath(dir)
      names = await fsp.readdir(realDir)
    } catch { return { dir, presets: [] } }
    const presets = []
    for (const name of names) {
      if (!isSafePresetFileName(name)) continue
      if (name.toLowerCase().startsWith('dsh-')) continue
      const candidate = path.join(realDir, name)
      try {
        const realFile = await fsp.realpath(candidate)
        if (!isPathStrictlyInsideDir(realFile, realDir)) continue
        if (path.basename(realFile).toLowerCase().startsWith('dsh-')) continue
        const st = await fsp.stat(realFile)
        if (!st.isFile() || st.size > 256 * 1024) continue
        const text = await fsp.readFile(realFile, 'utf8')
        presets.push(parseTelaPresetText(text, { name }))
      } catch { /* skip unreadable preset */ }
    }
    presets.sort((a, b) => a.name.localeCompare(b.name))
    return { dir, presets }
  }

  async function readTelaShippedPreset(name) {
    if (!isSafePresetFileName(name) || name.toLowerCase().startsWith('dsh-')) {
      throw Object.assign(new Error('非法的 Tela 预设文件名'), { status: 400 })
    }
    const dir = telaPresetsDir()
    if (!dir) throw Object.assign(new Error('尚未检测到 Tela 安装目录'), { status: 400 })
    let realDir
    let realFile
    let st
    try {
      realDir = await fsp.realpath(dir)
      const full = path.join(realDir, name)
      realFile = await fsp.realpath(full)
      if (!isPathStrictlyInsideDir(realFile, realDir)) {
        throw Object.assign(new Error('非法的 Tela 预设路径'), { status: 400 })
      }
      if (path.basename(realFile).toLowerCase().startsWith('dsh-')) {
        throw Object.assign(new Error('非法的 Tela 预设文件名'), { status: 400 })
      }
      st = await fsp.stat(realFile)
    } catch (err) {
      if (err && err.status === 400) throw err
      throw Object.assign(new Error('找不到 Tela 预设文件：' + name), { status: 404 })
    }
    if (!st.isFile() || st.size > 256 * 1024) {
      throw Object.assign(new Error('Tela 预设文件不可读取或过大'), { status: 400 })
    }
    const text = await fsp.readFile(realFile, 'utf8')
    return parseTelaPresetText(text, { name })
  }

  async function resolveTargets() {
    const dirs = []
    const telaDir = telaPresetsDir()
    if (existsSync(telaDir)) dirs.push(telaDir)
    const userDir = services.configStore.userPresetsDir()
    if (userDir) dirs.push(userDir)
    const rows = []
    for (const id of ['fl', 'ref', 'remake', 'scene']) {
      let found = ''
      for (const name of TARGET_PRESET_NAMES[id]) {
        for (const dir of dirs) {
          const candidate = path.join(dir, name)
          if (existsSync(candidate)) { found = candidate; break }
        }
        if (found) break
      }
      rows.push({ id, label: TARGET_LABELS[id], preset: found, exists: Boolean(found) })
    }
    return rows
  }
  async function resolvePreset() {
    const config = await services.configStore.readConfig()
    // A saved preset must belong to the current tela install or the profile
    // folder; an old install path surviving on disk must not shadow a new one.
    const inside = (value, dir) => {
      if (!value || !dir) return false
      const full = path.resolve(value).toLowerCase()
      const base = path.resolve(dir).toLowerCase().replace(/[\\/]+$/, '')
      return full.startsWith(base + path.sep)
    }
    const allowed = (value) => Boolean(value) && existsSync(value)
      && (inside(value, telaPresetsDir()) || inside(value, services.configStore.userPresetsDir()))
    if (allowed(config.preset)) return config.preset
    const fromEnv = process.env.STUDIO_WORKBENCH_PRESET
    if (fromEnv && existsSync(fromEnv)) return fromEnv
    if (existsSync(PRESET_FILE)) return PRESET_FILE
    // No bundled presets any more: fall back to the first fixed target that
    // actually exists on disk.
    const targets = await resolveTargets()
    const first = targets.find((item) => item.exists)
    return first && first.preset ? first.preset : ''
  }

  // Finished jobs are downloaded automatically unless the user turns this off.

  // Resource caps and native engine flags are start-up options stored in the
  // profile config and applied on the next engine start.

  async function resolveResources() {
    const config = await services.configStore.readConfig()
    const vramBudget = VRAM_CHOICES.includes(config.vramBudget) ? config.vramBudget : 'auto'
    const gpuLimit = GPU_CHOICES.includes(Number(config.gpuLimit)) ? Number(config.gpuLimit) : 100
    return { vramBudget, gpuLimit }
  }

  async function resolveEngineOptions() {
    const config = await services.configStore.readConfig()
    return normalizeEngineOptions(config.engineOptions || DEFAULT_ENGINE_OPTIONS)
  }

  async function loadRuntimeSettingsFromConfig() {
    const config = await services.configStore.readConfig().catch(() => ({}))
    if (typeof config.autoSave === 'boolean') state.autoSaveEnabled = config.autoSave
    try { state.configuredPort = validatePort(config.port, DEFAULT_PORT) } catch { state.configuredPort = DEFAULT_PORT }
    if (!engine.child && !engine.adopted && state.engineStartPending === 0) state.PORT = state.configuredPort
    try { state.IDLE_FREE_MIN = validateIdleMinutes(config.idleFreeMin, '闲置释放显存时间', DEFAULT_IDLE_FREE_MIN) } catch { state.IDLE_FREE_MIN = DEFAULT_IDLE_FREE_MIN }
    try { state.IDLE_STOP_MIN = validateIdleMinutes(config.idleStopMin, '闲置自动停止时间', DEFAULT_IDLE_STOP_MIN) } catch { state.IDLE_STOP_MIN = DEFAULT_IDLE_STOP_MIN }
  }

  // Effective settings written into the runtime preset. Kept pure so the
  // engine-session fingerprint below compares the same values that are written.
  function versionPresetLines(pageId, version) {
    const lines = [
      'checkpoint=' + String(version.files.checkpoint || '').replace(/\r?\n/g, ' '),
    ]
    const latent = (pageId === 'fl' || pageId === 'ref') && version.kind === 'latent'
    const latentMode = latent ? (normaliseLatentMode(version.latentMode) || 'split') : ''
    const latentPlan = latent && latentMode === 'split' ? normaliseLatentPlan(version.latentPlan) : ''
    const latentPlanSteps = latent && latentMode === 'split' ? latentPlanTotal(version) : 0
    const latentRecipe = latent ? normaliseLatentRecipe(version.latentRecipe) : ''
    const latentPika = latent && latentRecipe === 'pika'
    const dwd = pageId === 'fl' && version.kind === 'dwd'
    const pikaH3 = (pageId === 'fl' || pageId === 'ref') && version.kind === 'pika'
    const fasth3 = (pageId === 'fl' || pageId === 'ref') && version.kind === 'fasth3'
    const anyflow2 = (pageId === 'fl' || pageId === 'ref') && version.kind === 'anyflow2'
    const lightx2v = pageId === 'fl' && version.kind === 'lightx2v'
    const pih3Overlay = pageId === 'fl' && version.kind === 'pih3'
    const ref2vaStill = (pageId === 'image' || pageId === 'imgedit') && version.kind === 'ref2va'
    const fixedRecipe = fasth3 || anyflow2 || lightx2v || pih3Overlay || ref2vaStill
    const ordinaryH3 = (pageId === 'fl' || pageId === 'ref') && version.kind === 'standard'
    const ideogram = isIdeogramKind(pageId, version.kind)
    const ordinaryScheduleMode = ordinaryH3 ? normaliseScheduleMode(version.scheduleMode) : ''
    const fastH3ScheduleMode = fasth3
      ? ((['steps', 'sigma'].includes(String(version.scheduleMode || '').trim().toLowerCase()))
        ? String(version.scheduleMode || '').trim().toLowerCase()
        : 'auto')
      : ''
    let hasStepSetting = false
    const modelPathKeys = (services.modelConfig && services.modelConfig.MODEL_PATH_KEYS) || []
    for (const [key, value] of Object.entries(version.params || {})) {
      if (modelPathKeys.includes(key)) continue
        let text = String(value === undefined || value === null ? '' : value).replace(/\r?\n/g, ' ').trim()
        if (text) {
          // The two-stage total is controlled by latentPlan, not by a raw steps
          // parameter left in an old config or hidden from the form.
          if ((latent || dwd) && key === 'steps') continue
          // Ideogram 4.6 is CFG-free Euler; strip H3-only or conflicting keys.
          if (ideogram && (key === 'knots' || key === 'shift' || key === 'spark' || key === 'cfg' || key === 'sampler'
            || key === 'prompt-neg' || key === 'guidance' || key === 'slg' || key === 'ref-tokens')) continue
          // Pi-H3 DWD always runs the fixed pi-H3 1.5 recipe. Sampling
          // parameters left in older configs are deliberately ignored.
          if (dwd && (key === 'knots' || key === 'sampler' || key === 'cfg' || key === 'shift')) continue
          // Pika H3 deliberately uses Tela's built-in Pika default. Ignore any
          // sampling parameters left over from an old ordinary-H3 version.
          if (pikaH3 && (key === 'steps' || key === 'knots' || key === 'sampler' || key === 'cfg' || key === 'shift')) continue
          // Fixed-recipe kinds emit their canonical schedule keys below so stale
          // steps/knots never collide inside Tela's apply_h3_pair parser.
          if (fixedRecipe && (key === 'steps' || key === 'knots' || key === 'sampler' || key === 'cfg' || key === 'shift' || key === 'spark')) continue
          // Pika 二采 uses the same fixed Tela Pika default. Ignore stale
          // sampling parameters from old generic two-stage versions.
          if (latentPika && (key === 'knots' || key === 'sampler' || key === 'cfg' || key === 'shift')) continue
          if (ordinaryH3 && key === 'steps' && ordinaryScheduleMode === 'sigma') continue
          if (ordinaryH3 && key === 'knots' && ordinaryScheduleMode === 'steps') continue
          // Tela parses each knot with std::from_chars, which rejects the spaces
          // many users put after commas. Normalize every preset that emits knots.
          if (key === 'knots') {
            text = normalizeKnotText(text) || text.replace(/\s+/g, '')
          }
          lines.push(key + '=' + text)
        if (key === 'steps' || key === 'knots') hasStepSetting = true
      }
    }
    if (fasth3) {
      // Auto mode intentionally omits steps/knots/shift/sampler so Tela loads
      // the checkpoint's embedded pdd_sigmas with Euler automatically.
      lines.push('cfg=1.0')
      lines.push('spark=' + (String((version.params || {}).spark || 'on').trim() || 'on'))
      if (fastH3ScheduleMode === 'steps') {
        const s = String((version.params || {}).steps || '8').trim() || '8'
        lines.push('sampler=' + (String((version.params || {}).sampler || 'euler').trim() || 'euler'))
        lines.push('steps=' + s)
        const sh = String((version.params || {}).shift || '').trim()
        if (sh) lines.push('shift=' + sh)
      } else if (fastH3ScheduleMode === 'sigma') {
        const k = normalizeKnotText((version.params || {}).knots)
        lines.push('sampler=' + (String((version.params || {}).sampler || 'euler').trim() || 'euler'))
        if (k) lines.push('knots=' + k)
      }
    }
    if (anyflow2) {
      // Matches official native/presets/anyflow2-*.txt: steps=4 clears pack.knots
      // so apply_head_defaults derives the horizon_basis schedule automatically.
      lines.push('sampler=euler')
      lines.push('cfg=1.0')
      lines.push('shift=' + (String((version.params || {}).shift || '12/3').trim() || '12/3'))
      lines.push('steps=' + (String((version.params || {}).steps || '4').trim() || '4'))
      lines.push('spark=' + (String((version.params || {}).spark || 'on').trim() || 'on'))
    }
    if (lightx2v) {
      lines.push('sampler=euler')
      lines.push('cfg=1.0')
      lines.push('shift=6/3')
      lines.push('knots=' + LIGHTX2V_KNOTS)
      lines.push('spark=' + (String((version.params || {}).spark || 'on').trim() || 'on'))
    }
    if (pih3Overlay) {
      const steps = String((version.params || {}).steps || '4').trim() || '4'
      lines.push('sampler=piflow')
      lines.push('cfg=1.0')
      lines.push('shift=12/3')
      lines.push('steps=' + steps)
      lines.push('spark=' + (String((version.params || {}).spark || 'on').trim() || 'on'))
    }
    if (ref2vaStill) {
      if (versionHasPikaLora(version)) {
        lines.push('sampler=lcm')
        lines.push('knots=' + PIKA_KNOTS)
        lines.push('cfg=1.0')
        lines.push('shift=12/3')
        lines.push('spark=on')
      } else {
        lines.push('steps=25')
        lines.push('sampler=euler')
        lines.push('cfg=1.0')
        lines.push('shift=3/3')
        lines.push('spark=on')
      }
    }
    if (latent && !latentPika && !hasStepSetting && latentPlanSteps >= 2) {
      // Other-H3 二采 must not fall back to Tela's Pika default, so write an
      // explicit step schedule for 6, 8, and custom totals when no Sigma list was
      // supplied. Pika 二采 deliberately leaves the scheduling fields absent.
      lines.push('steps=' + String(latentPlanSteps))
    }
    if (dwd) {
      // Pi-H3 1.5 DWD has a fixed recipe: piflow, CFG 1.0, shift 12/3, a Sigma
      // schedule generated by piflow, and the step count belonging to the 2step /
      // 4step adapter. The user-facing form only chooses the adapter/step; these
      // values must still be sent to Tela explicitly.
      lines.push('sampler=piflow')
      lines.push('cfg=1.0')
      lines.push('shift=12/3')
      const dwdSteps = dwdStepsForVersion(version)
      if (dwdSteps >= 1) lines.push('steps=' + String(dwdSteps))
    }
    if (ideogram) {
      lines.push('sampler=euler')
      if (!hasStepSetting) lines.push('steps=12')
    }
    return lines
  }

  async function writeRuntimePreset(pageId, version) {
    const profDir = services.configStore.profileDir()
    const dir = profDir ? path.join(profDir, 'studio-runtime') : path.join(os.tmpdir(), 'dsh-creative-studio-runtime')
    await fsp.mkdir(dir, { recursive: true })
    const safeId = String(version.id || 'version').replace(/[^A-Za-z0-9_.-]/g, '_')
    const file = path.join(dir, `${pageId}-${safeId}.txt`)
    const lines = [
      '# generated by dsh-creative-studio; page=' + pageId + ' version=' + version.name,
      '# model paths are passed explicitly on the command line',
      ...versionPresetLines(pageId, version),
    ]
    await fsp.writeFile(file, lines.join('\r\n') + '\r\n', 'utf8')
    return file
  }

  function loraSpecValue(item) {
    return serializeLoraSpec(item.path, item.strength, item.apply)
  }

  function videoDecodeQuant(version) {
    const name = path.basename(String(version.files.videoVae || '')).toLowerCase()
    if (/fp16|f16|float16/.test(name)) return 'fp16'
    return /int4|w4a4/.test(name) ? 'int4' : 'int8'
  }

  // Effective --quant part=type map passed to tela serve: explicit engine options,
  // plus vae-video-dec filename inference (non-dwd video pages only), overlaid with
  // any extraArgs --quant flags (which appear last in argv and override earlier ones).
  function effectiveServeQuantMap(pageId, version, engineOptions) {
    const opts = normalizeEngineOptions(engineOptions || DEFAULT_ENGINE_OPTIONS)
    const imagePage = Boolean(services.modelConfig && services.modelConfig.PAGE_DEFS
      && services.modelConfig.PAGE_DEFS[pageId]
      && services.modelConfig.PAGE_DEFS[pageId].pipeline === 'image')
    const map = {
      dit: opts.quantDit || '',
      attn: opts.quantAttn || '',
      'attn-dense': opts.quantAttnDense || '',
      'attn-sparse': opts.quantAttnSparse || '',
      'vae-video-enc': opts.quantVaeVideoEnc || '',
      text: (version && version.quantText) || opts.quantText || 'auto',
    }
    if (!imagePage && version && version.kind !== 'dwd') {
      map['vae-video-dec'] = opts.quantVaeVideoDec || videoDecodeQuant(version)
    }
    if (opts.extraArgs) {
      try {
        const { tokens } = parseExtraArgs(opts.extraArgs, opts, {})
        for (let i = 0; i < tokens.length - 1; i += 1) {
          if (tokens[i] !== '--quant') continue
          try {
            const spec = validateQuantSpec(tokens[i + 1])
            map[spec.part] = spec.type
          } catch { /* surfaced by parseExtraArgs validation below */ }
          i += 1
        }
      } catch { /* surfaced by parseExtraArgs validation below */ }
    }
    return map
  }

  // Last-line guard before spawning tela serve: catches GPU swaps, legacy settings,
  // filename-inferred int4 VAE decode, and extraArgs --quant bypasses.
  function assertServeQuantSupported(pageId, version, engineOptions, resources, gpu) {
    const opts = normalizeEngineOptions(engineOptions || DEFAULT_ENGINE_OPTIONS)
    if (opts.extraArgs) {
      try {
        parseExtraArgs(opts.extraArgs, opts, resources || {}, gpu)
      } catch (error) {
        if (error && !error.status) error.status = 400
        throw error
      }
    }
    const map = effectiveServeQuantMap(pageId, version, opts)
    try {
      assertQuantMapForGpu(map, gpu)
    } catch (error) {
      const optsVaeAuto = !opts.quantVaeVideoDec && map['vae-video-dec'] === 'int4'
      if (optsVaeAuto) error.message += ' ' + QUANT_GPU_MESSAGES.vaeAutoHint
      throw error
    }
  }

  function latentUpscalerInfo(version) {
    if (!version || version.kind !== 'latent') return null
    const file = String((version.files && version.files.latentUpscaler) || '').trim()
    if (!file) return null
    const parent = path.dirname(file)
    const folderOk = path.basename(parent).toLowerCase() === services.modelConfig.LATENT_UPSCALER_FOLDER
    return {
      file,
      id: path.basename(file),
      root: folderOk ? path.dirname(parent) : '',
      folderOk,
      exists: existsSync(file),
    }
  }

  function latentKnotsText(version) {
    const params = (version && version.params) || {}
    return String(params.knots === undefined || params.knots === null ? '' : params.knots).trim()
  }

  function normaliseLatentPlan(value) {
    const text = String(value === undefined || value === null ? '' : value).trim()
    return text === '6' || text === '8' || text === 'custom' ? text : ''
  }

  function normaliseLatentRecipe(value) {
    const text = String(value === undefined || value === null ? '' : value).trim()
    return text === 'pika' || text === 'h3' ? text : ''
  }

  function legacyLatentStepCountFromParams(params) {
    const source = params && typeof params === 'object' ? params : {}
    const knots = String(source.knots === undefined || source.knots === null ? '' : source.knots).trim()
    if (knots) {
      const normalized = normalizeKnotText(knots)
      if (!normalized) return 0
      const parts = normalized.split(',')
      return parts.length > 1 ? parts.length - 1 : 0
    }
    if (source.steps !== undefined) {
      const raw = String(source.steps === undefined || source.steps === null ? '' : source.steps).trim()
      if (!raw) return services.modelConfig.LATENT_DEFAULT_STEPS
      if (!/^\d+$/.test(raw)) return 0
      const steps = Number(raw)
      return Number.isInteger(steps) && steps > 0 && steps <= 2147483647 ? steps : 0
    }
    return services.modelConfig.LATENT_DEFAULT_STEPS
  }

  function latentPlanTotal(version) {
    const plan = normaliseLatentPlan(version && version.latentPlan)
    if (plan === '6') return 6
    if (plan === '8') return 8
    if (plan === 'custom') {
      const raw = String(version && version.latentCustomSteps !== undefined
        && version.latentCustomSteps !== null ? version.latentCustomSteps : '').trim()
      if (!/^\d+$/.test(raw)) return 0
      const steps = Number(raw)
      return Number.isInteger(steps) && steps >= 2 && steps <= 2147483647 ? steps : 0
    }
    return 0
  }

  function dwdAdapterStepCount(version) {
    const file = String(version && version.files && version.files.dwdAdapter || '').trim()
    if (!file) return 0
    const name = path.basename(file).toLowerCase()
    const matches = [...name.matchAll(/(\d+)[\s_-]*step/gi)]
    if (!matches.length) return 0
    const steps = Number(matches[matches.length - 1][1])
    return Number.isInteger(steps) && steps >= 1 && steps <= 64 ? steps : 0
  }

  // Explicit version.dwdSteps ('2'|'4'|'8') overrides the step count inferred
  // from the adapter filename. Never mutates the adapter file path: Tela's
  // piflow builds its schedule from --steps + --shift directly.
  function dwdStepsForVersion(version) {
    const explicit = String(version && version.dwdSteps !== undefined && version.dwdSteps !== null
      ? version.dwdSteps : '').trim()
    if (/^\d+$/.test(explicit)) return Number(explicit)
    return dwdAdapterStepCount(version)
  }

  function normaliseScheduleMode(value) {
    const text = String(value === undefined || value === null ? '' : value).trim()
    return text === 'steps' || text === 'sigma' ? text : ''
  }

  function versionHasPikaLora(version) {
    return ((version && version.loras) || [])
      .some((item) => isPikaFile((item && item.path) || ''))
  }

  function scheduleModeFromLegacy(params) {
    const source = params && typeof params === 'object' ? params : {}
    const knots = String(source.knots === undefined || source.knots === null ? '' : source.knots).trim()
    if (knots) return 'sigma'
    const steps = String(source.steps === undefined || source.steps === null ? '' : source.steps).trim()
    if (steps) return 'steps'
    return ''
  }

  function prequantizedCheckpointLabel(file) {
    return detectPrequantizedLabel(file)
  }

  function latentStepCount(version) {
    if (version && Object.prototype.hasOwnProperty.call(version, 'latentPlan')) {
      return latentPlanTotal(version)
    }
    // Old configs without the plan field used the old steps/knots fallback.
    return legacyLatentStepCountFromParams((version && version.params) || {})
  }

  function parseLatentSplit(value) {
    const match = /^(\d+)\+(\d+)$/.exec(String(value || '').trim())
    if (!match) return null
    const s1 = Number(match[1])
    const s2 = Number(match[2])
    if (!Number.isInteger(s1) || !Number.isInteger(s2) || s1 < 1 || s2 < 1) return null
    return { s1, s2 }
  }

  function latentDefaultSplit(total) {
    if (!Number.isInteger(total) || total < 2) return null
    const s2 = Math.max(1, Math.floor(total / 3))
    return { s1: total - s2, s2 }
  }

  function latentScaleValue(value) {
    const scale = Number(value)
    if (!Number.isFinite(scale)) return 2
    return Math.min(4, Math.max(1, scale))
  }

  function latentHighSize(lowSize, scale) {
    const match = /^(\d+)x(\d+)$/i.exec(String(lowSize || '').trim())
    if (!match) return ''
    const snap = (value) => Math.max(32, Math.round(value / 32) * 32)
    return snap(Number(match[1]) * scale) + 'x' + snap(Number(match[2]) * scale)
  }

  async function buildLatentJobSpec(session, size, input) {
    if (!session || !session.pageId) return ''
    const config = await services.configStore.readConfig()
    const version = services.modelConfig.pageVersionFor(config, session.pageId, session.versionId)
    if (!version || version.kind !== 'latent') return ''
    const lMode = normaliseLatentMode(version.latentMode) || 'split'
    const info = latentUpscalerInfo(version)
    let hasSpatialResidual = false
    if (info && info.exists) {
      const stInfo = await services.modelConfig.inspectSafetensors(info.file)
      if (stInfo && stInfo.ok && hasSpatialResidualTensorKeys(stInfo.tensorKeys)) {
        hasSpatialResidual = true
      }
    }
    const effectiveMode = hasSpatialResidual && lMode === 'refine' ? 'refvsr' : lMode
    const totalSteps = effectiveMode === 'split' ? latentStepCount(version) : 2
    let split = null
    if (effectiveMode === 'split') {
      const provided = input && input.latentSplit
      split = parseLatentSplit(provided)
      if (!split && provided !== undefined && provided !== null && String(provided).trim() !== '') {
        throw new Error('二采拆分格式应为“一采步数+二采步数”，例如 6+2')
      }
      if (!split) split = latentDefaultSplit(totalSteps)
    }
    const scale = effectiveMode === 'same_size' ? null : latentScaleValue(input && input.latentScale)
    const high = effectiveMode === 'same_size' ? '' : latentHighSize(size, scale)
    const denoise = version.latentDenoise !== undefined && version.latentDenoise !== '' ? Number(version.latentDenoise) : null
    const stepsOverride = version.latentStepsOverride !== undefined && version.latentStepsOverride !== '' ? Number(version.latentStepsOverride) : null
    const splitSigma = version.latentSplitSigma !== undefined && version.latentSplitSigma !== '' ? Number(version.latentSplitSigma) : null
    const sparkWarmup = version.latentSparkWarmup !== undefined && version.latentSparkWarmup !== '' ? Number(version.latentSparkWarmup) : null
    const sampler = String(version.latentSampler || '').trim().toLowerCase()
    const check = validateLatentConfig({
      mode: lMode,
      hasSpatialResidual,
      file: info ? info.file : '',
      folderOk: info ? info.folderOk : (lMode === 'same_size'),
      exists: info ? info.exists : (lMode === 'same_size'),
      split,
      splitSigma,
      totalSteps,
      denoise,
      steps: stepsOverride,
      scale,
      size: high,
      sampler,
      sparkWarmup,
    })
    if (!check.ok) throw new Error(check.errors.join('；'))
    return buildLatentUpscalerSpec({
      mode: effectiveMode,
      fileId: info ? info.id : '',
      scale,
      size: high,
      split,
      splitSigma,
      denoise,
      steps: stepsOverride,
      sampler,
      sparkWarmup,
    })
  }

  function versionFingerprint(pageId, version) {
    // Engine identity is the effective recipe: the preset settings and the
    // version-specific serve arguments. The page that opened the engine is not
    // part of it, so 文生图 / 图生图 / 重绘 sharing one Ideogram version compare
    // equal and do not restart the engine when the user switches pages.
    // Host-level launch options (quant, VRAM, port) are tracked separately in
    // session.launchSignature.
    const args = buildServeArgs(pageId, version, '', { vramBudget: 'auto', gpuLimit: 100 })
    const normalized = []
    for (let index = 0; index < args.length; index += 1) {
      const arg = args[index]
      if (arg === '--listen') { index += 1; continue }
      if (arg === '--preset') { index += 1; normalized.push(arg, '<runtime>'); continue }
      normalized.push(arg)
    }
    // Windows paths are case-insensitive; normalize local paths the way the old
    // fingerprint did while preserving case on remote HF/Civitai URLs (repo IDs are case-sensitive).
    const normalizedArgs = normalized.map((arg) => (
      !isRemoteModelUrl(arg) && /[\\/]/.test(arg) ? arg.toLowerCase() : arg
    ))
    // Preset lines are a key/value bag, so compare them order-insensitively.
    // Otherwise {steps:'12'} and the Ideogram default steps=12 would differ.
    const preset = versionPresetLines(pageId, version).map((line) => (
      line.startsWith('checkpoint=') && !isRemoteModelUrl(line.slice('checkpoint='.length))
        ? 'checkpoint=' + line.slice('checkpoint='.length).toLowerCase()
        : line
    )).sort()
    // The kind and latent plan do not always change the serve args or preset
    // (Pika H3 and Pika 二采 strip the same keys), yet they change how the host
    // submits jobs and which COMFYUI_MODELS root the engine needs. Keep them in
    // the identity so those switches still restart the engine.
    const latent = version.kind === 'latent'
      ? {
          mode: normaliseLatentMode(version.latentMode) || 'split',
          recipe: normaliseLatentRecipe(version.latentRecipe),
          plan: normaliseLatentPlan(version.latentPlan),
          customSteps: String(version.latentCustomSteps === undefined || version.latentCustomSteps === null
            ? '' : version.latentCustomSteps).trim(),
          steps: latentStepCount(version),
          denoise: String(version.latentDenoise || '').trim(),
          stepsOverride: String(version.latentStepsOverride || '').trim(),
          splitSigma: String(version.latentSplitSigma || '').trim(),
          sampler: String(version.latentSampler || '').trim().toLowerCase(),
          sparkWarmup: String(version.latentSparkWarmup || '').trim(),
          upscaler: String((version.files && version.files.latentUpscaler) || '').toLowerCase(),
        }
      : null
    return JSON.stringify({ args: normalizedArgs, preset, kind: String(version.kind || ''), latent })
  }

  function buildServeArgs(pageId, version, runtimePreset, resources, engineOptions = DEFAULT_ENGINE_OPTIONS) {
    const opts = normalizeEngineOptions(engineOptions)
    const textQuant = (version && version.quantText) || opts.quantText || 'auto'
    const args = [
      'serve',
      '--preset', runtimePreset,
      '--quant', 'text=' + textQuant,
    ]
    const imagePage = services.modelConfig.PAGE_DEFS[pageId] && services.modelConfig.PAGE_DEFS[pageId].pipeline === 'image'
    const ideogram = imagePage && version.kind === 'ideogram4'
    if (imagePage) {
      if (ideogram) {
        // Ideogram 4.6 uses Flux.2 32-ch VAE via --vae (no H3 image/video VAE).
        args.push('--vae', version.files.imageVae)
      } else {
        // H3-Image imageVae supports 'auto' or empty (upstream defaults to auto
        // and falls back to Video VAE when no 2D image VAE is present).
        if (version.files.imageVae) args.push('--image-vae', version.files.imageVae)
        // Reference images (image-to-image / redraw) and Ref2VA stills use the
        // H3 video VAE encoder/decoder. Pass it explicitly when configured.
        if (version.files.videoVae) args.push('--video-vae', version.files.videoVae)
      }
    } else {
      if (version.kind !== 'dwd') {
        args.push('--quant', 'vae-video-dec=' + (opts.quantVaeVideoDec || videoDecodeQuant(version)))
        args.push('--video-vae', version.files.videoVae)
        // The decoder is a separate path inside Tela. Passing the selected VAE
        // explicitly avoids Tela falling back to a bare filename under its own
        // model root, which fails for models kept in nested ComfyUI folders.
        args.push('--video-vae-decode', version.files.videoVae)
      }
      args.push('--audio-vae', version.files.audioVae)
    }
    args.push('--text-encoder', version.files.textEncoder)
    if (!ideogram && version.files.platoKey) {
      args.push('--plato-key', version.files.platoKey)
    }
    args.push('--listen', `127.0.0.1:${state.PORT}`)
    if (version.kind === 'dwd') args.push('--dwd-adapter', version.files.dwdAdapter)
    for (const lora of version.loras || []) {
      if (lora && lora.path) args.push('--lora', loraSpecValue(lora))
    }
    if (resources.vramBudget !== 'auto') args.push('--vram-budget', resources.vramBudget)
    if (resources.gpuLimit < 100) args.push('--gpu-limit', String(resources.gpuLimit) + '%')
    args.push(...buildEngineServeArgs(opts, resources))
    return args
  }

  async function resolveEngineTarget(pageId, versionId) {
    const config = await services.configStore.readConfig()
    const page = services.modelConfig.pageConfigFor(config, pageId)
    if (!page) {
      const pageWithoutVersions = config && config.pageConfigs && config.pageConfigs[pageId]
      const message = pageWithoutVersions && Array.isArray(pageWithoutVersions.versions)
        ? '这个功能还没有模型版本，请先在「修改模型配置」中新增版本'
        : '未知功能：' + pageId
      throw Object.assign(new Error(message), { status: 400 })
    }
    const version = services.modelConfig.pageVersionFor(config, pageId, versionId)
    if (!version) throw Object.assign(new Error('这个功能还没有模型版本'), { status: 400 })
    if (pageId === 'upscale') {
      throw Object.assign(new Error('超分使用独立的渲染进程，不需要启动生成引擎'), { status: 400 })
    }
    const validation = await services.modelConfig.validateVersion(pageId, version)
    if (!validation.ok) throw services.modelConfig.makeConfigPreflightError(pageId, version, validation)
    const runtimePreset = await writeRuntimePreset(pageId, version)
    const latent = latentUpscalerInfo(version)
    return {
      pageId,
      versionId: version.id,
      versionName: version.name,
      kind: version.kind,
      version,
      validation,
      runtimePreset,
      pipeline: services.modelConfig.PAGE_DEFS[pageId].pipeline,
      checkpoint: isRemoteModelUrl(version.files.checkpoint || '')
        ? remoteModelDisplayLabel(version.files.checkpoint)
        : path.basename(version.files.checkpoint || ''),
      latentRoot: latent && latent.folderOk ? latent.root : '',
      fingerprint: versionFingerprint(pageId, version),
    }
  }

  // True when the running engine was launched with the same effective recipe
  // as this page's active version, regardless of which page started it.
  async function sessionMatchesPage(pageId) {
    if (engine.session && engine.session.pageId === pageId) return true
    if (!engine.session || !engine.session.fingerprint) return false
    const config = await services.configStore.readConfig()
    const version = services.modelConfig.pageVersionFor(config, pageId, '')
    if (!version) return false
    return versionFingerprint(pageId, version) === engine.session.fingerprint
  }

  let engineStartChain = Promise.resolve()

  function recordVideoJobHistory(job, status, errorMsg = '') {
    if (!job || job.historyRecorded || !services.history) return
    if (status === 'failed' && job.savedTo) return
    job.historyRecorded = true
    const snap = job.snapshot || {}
    const completedAt = snap.completed_at
      ? Math.round(snap.completed_at * 1000)
      : Date.now()
    const createdAt = Number(job.createdAt) || completedAt
    const rawElapsedS = Number(snap.elapsed_s)
    const elapsedMs = Number.isFinite(rawElapsedS) && rawElapsedS > 0
      ? Math.round(rawElapsedS * 1000)
      : Math.max(0, completedAt - createdAt)
    const elapsedS = Number.isFinite(rawElapsedS) && rawElapsedS > 0
      ? Number(rawElapsedS.toFixed(1))
      : roundSeconds(elapsedMs)
    job.completedAt = completedAt
    job.elapsedMs = elapsedMs
    job.elapsedS = elapsedS
    services.history.recordHistory({
      id: job.historyId || job.id,
      kind: 'video',
      pageId: job.pageId || '',
      mode: job.modelKind || '',
      status,
      name: job.name || '',
      file: job.savedTo ? path.basename(job.savedTo) : '',
      path: job.savedTo || '',
      source: job.source || '',
      prompt: job.prompt || job.promptHead || '',
      promptHead: job.promptHead || '',
      model: job.model || '',
      modelKind: job.modelKind || '',
      checkpoint: job.checkpoint || '',
      seed: job.seed,
      seedRandom: Boolean(job.seedRandom),
      size: job.size || '',
      frames: job.frames || null,
      seconds: job.seconds || null,
      params: job.params || null,
      createdAt,
      startedAt: createdAt,
      completedAt,
      elapsedMs,
      elapsedS,
      error: errorMsg || snap.error || null,
    }).catch((err) => services.telemetry.diag(`video history write failed: ${String((err && err.message) || err)}`, 'warn'))
  }

  function failUnfinishedJobs(message) {
    let changed = false
    for (const job of jobs.values()) {
      const jobStatus = job.snapshot && job.snapshot.status
      if (isTerminalJobStatus(jobStatus)) continue
      job.snapshot = Object.assign({}, job.snapshot || {}, {
        status: 'failed',
        error: message,
        progress: (job.snapshot && job.snapshot.progress) || 0,
      })
      recordVideoJobHistory(job, 'failed', message)
      changed = true
    }
    return changed
  }

  async function spawnEngineForTarget(target) {
    await fsp.mkdir(state.OUTPUT_DIR, { recursive: true })
    await fsp.mkdir(state.SPILL_DIR, { recursive: true })
    const exe = state.detection.exe || TELA_EXE
    if (!exe) {
      const error = new Error('还没有安装 tela：先点「一键下载并安装」')
      error.status = 400
      throw error
    }
    const resources = await resolveResources()
    const engineOptions = await resolveEngineOptions()
    const gpuSys = services.telemetry && typeof services.telemetry.sampleSystem === 'function'
      ? await services.telemetry.sampleSystem().catch(() => null)
      : null
    const gpu = gpuSys ? { computeCap: gpuSys.computeCap || '', gpuName: gpuSys.gpuName || '' } : null
    assertServeQuantSupported(target.pageId, target.version, engineOptions, resources, gpu)
    const effectiveParams = presetLinesToParams(versionPresetLines(target.pageId, target.version))
    const extraCheck = checkExtraArgsAgainstVersion({
      pageId: target.pageId,
      version: target.version,
      extraArgs: engineOptions && engineOptions.extraArgs,
      engineOptions,
      effectiveParams,
      latentMode: target.version && target.version.kind === 'latent'
        ? (normaliseLatentMode(target.version.latentMode) || 'split')
        : '',
      hasControlnet: Boolean(target.version && target.version.files && target.version.files.controlnet),
      hasRefLora: Boolean(target.version && Array.isArray(target.version.loras)
        && target.version.loras.some((l) => l && l.path && String(l.apply || '').toLowerCase() === 'ref')),
    })
    if (extraCheck.errors.length) {
      throw Object.assign(
        new Error('全局 extraArgs 与当前模型版本冲突：' + extraCheck.errors.map((e) => e.message).join(' ‖ ')),
        { status: 400, statusCode: 400, code: 'EXTRA_ARGS_CONFLICT', details: extraCheck },
      )
    }
    // A start may have been queued or validated while an upscale was admitted.
    // Re-check immediately before spawning so the two GPU clients cannot overlap.
    if (services.modelConfig.hasActiveWork()) {
      const error = new Error('当前还有任务或超分在使用显卡，等完成后再启动引擎')
      error.status = 409
      throw error
    }
    const args = buildServeArgs(target.pageId, target.version, target.runtimePreset, resources, engineOptions)
    const session = {
      preset: target.runtimePreset,
      checkpoint: target.checkpoint,
      pipeline: target.pipeline,
      pageId: target.pageId,
      versionId: target.versionId,
      versionName: target.versionName,
      kind: target.kind,
      fingerprint: target.fingerprint,
      paramsSummary: buildSessionParamsSummary(target.version, target.pageId),
      launchSignature: engineLaunchSignature(resources, engineOptions),
      latentRoot: target.latentRoot || '',
      modelRoots: [...new Set([paths.models, target.latentRoot || paths.comfy, MODEL_ROOT].filter(Boolean))],
      controlnet: (target.version && target.version.files && target.version.files.controlnet) || '',
      controlnetConfig: (target.version && target.version.controlnetConfig) || { strength: 1, start: 0, end: 1 },
      refmods: (target.version && Array.isArray(target.version.refmods)) ? target.version.refmods : [],
      dials: (target.version && Array.isArray(target.version.dials)) ? target.version.dials : [],
      startedAt: Date.now(),
      served: '',
      servedModels: [],
      unknownFamilies: [],
      servedModelsAt: 0,
    }
    engine.session = session
    services.telemetry.pushLog(`[engine] ${exe} ${args.join(' ')}`)
    services.telemetry.diag(`engine start page=${target.pageId} version=${target.versionId} kind=${target.kind} resources vram=${resources.vramBudget} gpu=${resources.gpuLimit}%`)
    const child = spawn(exe, args, {
      env: childEnv(target.latentRoot ? { COMFYUI_MODELS: target.latentRoot } : undefined),
      windowsHide: true,
    })
    engine.child = child
    engine.parked = false
    engine.adopted = false
    services.telemetry.pushState(true)
    engine.status = 'starting'
    engine.startedAt = Date.now()
    engine.readyAt = 0
    engine.error = null
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', services.telemetry.pushLog)
    child.stderr.on('data', services.telemetry.pushLog)
    child.on('error', (error) => {
      const message = String((error && error.message) || error || 'unknown error')
      services.telemetry.pushLog(`[engine] error: ${message}`, 'error')
      services.telemetry.diag(`engine error: ${message}`, 'error')
      if (engine.child !== child) return
      engine.child = null
      engine.readyAt = 0
      engine.status = 'error'
      engine.error = 'engine failed: ' + message
      clearSessionDiscovery()
      failUnfinishedJobs('引擎进程错误：' + message)
      services.telemetry.pushState(true)
    })
    child.on('exit', (code) => {
      services.telemetry.pushLog(`[engine] exited with code ${code}`, code === 0 || code === null ? 'info' : 'warn')
      if (engine.child === child) {
        engine.child = null
        engine.readyAt = 0
        if (engine.status !== 'stopped') engine.status = 'stopped'
        clearSessionDiscovery()
        failUnfinishedJobs('引擎进程意外退出（退出码 ' + code + '）')
        services.telemetry.pushState(true)
      }
    })
    return waitReady(child)
  }

  async function startEngineLocked(pageId = 'fl', versionId = '') {
    if (services.installer.telaInstall.running) {
      const error = new Error('正在安装或更新 tela，请完成后再启动引擎')
      error.status = 409
      throw error
    }
    await services.configStore.refreshPaths().catch(() => undefined)
    await services.modelConfig.ensureConfigMigrated()
    const target = await resolveEngineTarget(pageId, versionId)
    const live = Boolean(engine.child || engine.adopted)
    if (live) {
      const nextResources = await resolveResources()
      const nextEngineOptions = await resolveEngineOptions()
      const nextLaunchSignature = engineLaunchSignature(nextResources, nextEngineOptions)
      const sameTarget = state.configuredPort === state.PORT
        && engine.session && engine.session.fingerprint === target.fingerprint
        && engine.session.launchSignature === nextLaunchSignature
      if (sameTarget) {
        const snapshot = await health()
        if ((snapshot && snapshot.ready) || engine.status === 'ready' || engine.readyAt) {
          engine.status = 'ready'
          if (!engine.readyAt) engine.readyAt = Date.now()
          return { status: 'ready', session: engine.session, health: snapshot }
        }
        if (engine.status === 'starting') {
          await waitReady(engine.child)
          return { status: 'ready', session: engine.session }
        }
      }
      if (services.modelConfig.hasActiveWork()) {
        const error = new Error('当前有生成任务正在运行，完成后再切换引擎模型')
        error.status = 409
        throw error
      }
      await stopEngine().catch(() => undefined)
      state.PORT = state.configuredPort
    } else {
      state.PORT = state.configuredPort
      if (services.modelConfig.hasActiveWork()) {
        const error = new Error('当前还有生成任务或超分在使用显卡，等完成后再启动引擎')
        error.status = 409
        throw error
      }
      // A crash of the previous Host can leave a tela process on the port. Adopt
      // it only long enough to stop it, so the page's explicit version is what
      // this Host actually runs. If tracked work exists, never replace it.
      const orphan = await health()
      // A health response means something is already listening on our port, even
      // if that tela is still loading. It is not tracked by this Host, so replace
      // it; otherwise the new child would race it for the port and health checks
      // could be answered by the wrong process.
      if (orphan) {
        engine.adopted = true
        engine.status = orphan.ready ? 'ready' : 'starting'
        engine.readyAt = Date.now()
        engine.parked = false
        engine.session = {
          preset: '', checkpoint: '', pipeline: 'unknown', pageId: '', versionId: '',
          versionName: '', kind: '', fingerprint: '', startedAt: 0, served: '',
          servedModels: [], unknownFamilies: [], servedModelsAt: 0,
        }
        services.telemetry.diag(`found orphan engine ready=${Boolean(orphan.ready)}; replacing with explicit page version`)
        services.telemetry.pushState(true)
        if (services.modelConfig.hasActiveWork()) {
          const error = new Error('检测到已有 tela 引擎在运行，且当前有任务进行中；完成后再切换模型')
          error.status = 409
          throw error
        }
        await stopEngine().catch(() => undefined)
      } else {
        // health() returning null may mean "nothing listening" or "something that
        // is not Tela". Never kill a foreign service on our port; report it instead.
        const portPids = await listenerPids(state.PORT)
        if (portPids && portPids.length) {
          const error = new Error(`端口 ${state.PORT} 正被其他程序占用（PID ${portPids.join(', ')}）；关闭该程序后再启动引擎`)
          error.status = 409
          throw error
        }
      }
    }
    const result = await spawnEngineForTarget(target)
    return Object.assign({ pageId: target.pageId, versionId: target.versionId }, result)
  }

  function startEngine(pageId = 'fl', versionId = '') {
    state.engineStartPending += 1
    const run = async () => {
      try { return await startEngineLocked(pageId, versionId) }
      finally { state.engineStartPending = Math.max(0, state.engineStartPending - 1) }
    }
    const next = engineStartChain.then(run, run)
    engineStartChain = next.catch(() => undefined)
    return next
  }

  async function stopEngine() {
    const child = engine.child
    engine.status = 'stopped'
    engine.readyAt = 0
    clearSessionDiscovery()
    failUnfinishedJobs('引擎已停止')
    // An adopted engine was not spawned here, so there is no child handle to kill:
    // find whatever owns the port and terminate that.
    if (engine.adopted) {
      engine.adopted = false
      const pids = await killByPort(state.PORT)
      services.telemetry.diag(`stopped adopted engine pids=${pids.join(',') || 'none'}`)
      services.telemetry.pushState(true)
      return { status: 'stopped', pids }
    }
    if (!child) {
      services.telemetry.pushState(true)
      return { status: 'stopped' }
    }
    engine.child = null
    try { child.kill() } catch { /* already gone */ }
    services.telemetry.pushLog('[engine] stop requested')
    services.telemetry.pushState(true)
    return { status: 'stopped' }
  }

  // Cross-check the effective preset (plus global extraArgs and job media facts)
  // against upstream inference rules before sending a job to a running engine.
  async function assertInferenceParamsForJob(overrides = {}) {
    const session = engine.session || {}
    const pageId = overrides.pageId || session.pageId || ''
    const config = services.configStore && typeof services.configStore.readConfig === 'function'
      ? await services.configStore.readConfig().catch(() => ({}))
      : {}
    const version = session.pageId && services.modelConfig && typeof services.modelConfig.pageVersionFor === 'function'
      ? services.modelConfig.pageVersionFor(config, session.pageId, session.versionId)
      : null
    const kind = version ? version.kind : (overrides.kind || session.kind || '')
    const presetParams = version && session.pageId
      ? presetLinesToParams(versionPresetLines(session.pageId, version))
      : {}
    const engineOpts = await resolveEngineOptions()
    const params = Object.assign(
      {},
      presetParams,
      extraArgsInferenceParams(engineOpts && engineOpts.extraArgs),
      overrides.paramOverrides || {},
    )
    const check = checkInferenceRules({
      pageId,
      kind,
      params,
      hasCanvas: overrides.hasCanvas,
      hasMask: overrides.hasMask,
      facefix: overrides.facefix,
      denoise: overrides.denoise,
      diffDiffusion: overrides.diffDiffusion,
      hasDub: overrides.hasDub,
      hasExtend: overrides.hasExtend,
      latentUpscalerActive: overrides.latentUpscalerActive,
      controlnet: overrides.controlnet,
    })
    if (check.errors.length) {
      const message = '推理参数组合不被引擎支持：'
        + check.errors.map((e) => e.roleLabel + '：' + e.message).join(' ‖ ')
      throw Object.assign(new Error(message), {
        status: 400,
        statusCode: 400,
        code: 'INFERENCE_PARAMS_INVALID',
        details: { errors: check.errors },
      })
    }
  }

  // Wraps video submission so in-flight file reads/uploads count as active work
  // (preventing a concurrent startEngine/model switch from killing our engine
  // underneath us) and re-checks session identity before POSTing upstream.
  async function submitJob(input) {
    if (state.engineStartPending > 0 || engine.status === 'starting') {
      throw Object.assign(new Error('引擎正在启动或切换模型，请稍后再提交任务'), { status: 409, statusCode: 409 })
    }
    const submitChild = engine.child
    const submitSession = engine.session
    state.jobSubmitPending = (state.jobSubmitPending || 0) + 1
    try {
      return await submitJobInner(input, submitChild, submitSession)
    } finally {
      state.jobSubmitPending = Math.max(0, (state.jobSubmitPending || 0) - 1)
    }
  }

  function refMediaMime(filePath) {
    const ext = path.extname(String(filePath || '')).toLowerCase()
    const MAP = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.bmp': 'image/bmp',
      '.mp4': 'video/mp4',
      '.mov': 'video/quicktime',
      '.mkv': 'video/x-matroska',
      '.webm': 'video/webm',
      '.avi': 'video/x-msvideo',
      '.wav': 'audio/wav',
      '.mp3': 'audio/mpeg',
      '.flac': 'audio/flac',
      '.ogg': 'audio/ogg',
      '.m4a': 'audio/mp4',
      '.aac': 'audio/aac',
      '.safetensors': 'application/x-safetensors',
    }
    return MAP[ext] || 'application/octet-stream'
  }

  async function resolveChainedUpscalerSpec(input, options = {}) {
    const rawId = String((input && input.upscalerVersionId) || '').trim()
    const rawSpec = String((input && input.upscalerSpec) || '').trim()
    if (!rawId && !rawSpec) return { spec: '', label: '' }
    if (options.latentActive) {
      throw Object.assign(new Error('像素超分（upscaler）不能与潜空间二采放大同时使用'), { status: 400, statusCode: 400 })
    }
    if (rawSpec) {
      if (!isBareAssetSpec(rawSpec, true)) {
        throw Object.assign(new Error('HTTP 超分参数只能包含裸文件名与合法修饰符，不能含路径分隔符'), { status: 400, statusCode: 400 })
      }
      return { spec: rawSpec, label: rawSpec.split(':')[0] }
    }
    const config = await services.configStore.readConfig()
    const version = services.modelConfig.pageVersionFor(config, 'upscale', rawId)
    if (!version) {
      throw Object.assign(new Error('找不到指定的超分模型版本：' + rawId), { status: 400, statusCode: 400 })
    }
    const validation = await services.modelConfig.validateVersion('upscale', version)
    if (!validation.ok) throw services.modelConfig.makeConfigPreflightError('upscale', version, validation)
    const info = services.upscale.upscaleModelInfo(version)
    if (isRemoteModelUrl(info.file) || (info.vae && isRemoteModelUrl(info.vae))) {
      throw Object.assign(new Error('HTTP 超分模式不支持远程 URL 权重；请改用 CLI 独占模式或先下载到本地模型目录'), { status: 409, statusCode: 409 })
    }
    const meta = await services.upscale.readUpscaleMeta(version)
    const rawScale = input.upscalerScale !== undefined && input.upscalerScale !== null && input.upscalerScale !== ''
      ? input.upscalerScale : info.scale
    const rawMods = input.upscalerOptions && typeof input.upscalerOptions === 'object' ? input.upscalerOptions : {}
    const check = validateUpscaleModifiers(info.family, Object.assign({}, rawMods, { scale: rawScale }), meta)
    if (!check.ok) {
      throw Object.assign(new Error(check.errors.join('；')), { status: 400, statusCode: 400 })
    }
    if (typeof services.upscale.engineHasModelRootFor === 'function') {
      if (!services.upscale.engineHasModelRootFor(info.file, 'upscaler')
        || (info.vae && !services.upscale.engineHasModelRootFor(info.vae, 'upscalerVae'))) {
        throw Object.assign(new Error('所选超分权重不在当前引擎模型根目录下，HTTP 模式无法按裸文件名解析；请移动权重到模型根目录或改用 CLI 独占模式'), { status: 409, statusCode: 409 })
      }
    }
    const spec = buildUpscalerSpec({
      file: info.file,
      vaeFile: info.vae,
      family: info.family,
      scale: check.scale,
      modifiers: check.normalized,
      bare: true,
    })
    return { spec, label: `${info.label} x${check.scale}` }
  }

  async function submitJobInner(input, submitChild, submitSession) {
    engine.parked = false
    const size = String(input.size || '736x1312').replace(/[×✕✖＊*]/g, 'x').replace(/\s+/g, '')
    const latentSpec = await buildLatentJobSpec(engine.session, size, input)
    const chainedUpscaler = await resolveChainedUpscalerSpec(input, { latentActive: Boolean(latentSpec) })
    const jobSession = engine.session || {}
    const jobPageId = String(jobSession.pageId || input.page || '')
    const jobKind = String(jobSession.kind || '')
    const jobIdeogram = jobKind === 'ideogram4'
    const jobConfig = await services.configStore.readConfig().catch(() => ({}))
    const jobVersion = jobSession.pageId && services.modelConfig
      ? services.modelConfig.pageVersionFor(jobConfig, jobSession.pageId, jobSession.versionId)
      : null
    const jobPresetParams = jobVersion && jobSession.pageId
      ? presetLinesToParams(versionPresetLines(jobSession.pageId, jobVersion))
      : {}
    const jobEngineOpts = await resolveEngineOptions()
    const jobEffectiveParams = Object.assign(
      {},
      jobPresetParams,
      extraArgsInferenceParams(jobEngineOpts && jobEngineOpts.extraArgs),
    )

    const framesValue = String(input.frames || 362)
    // Empty or -1 means "surprise me": draw one concrete seed here, send that, and
    // keep it, so the clip can be reproduced later. Any other value is literal.
    const rawSeed = input.seed === undefined || input.seed === null ? '' : String(input.seed).trim()
    const randomSeed = rawSeed === '' || rawSeed === '-1'
    const seed = randomSeed ? String(Math.floor(Math.random() * 2147483646) + 1) : rawSeed

    // Validate references against Tela v0.6.1 limits (16 images / 16 videos / 16 audios),
    // extension whitelist, and modifier syntax (no silent truncation).
    const refCheck = validateRefItems(input.refs, input.audios)
    if (!refCheck.ok) {
      throw Object.assign(new Error(refCheck.errors.join('；')), { status: 400, statusCode: 400 })
    }
    const allRefs = [...refCheck.images, ...refCheck.videos]
    const allAudios = refCheck.audios
    const refPaths = allRefs.map((item) => item.path)
    const audioPaths = allAudios.map((item) => item.path)

    // Parse HTTP audio mode (supports forced:START-END partial audio window lock).
    const audioSpecCheck = parseAudioWindowSpec(input.audio)
    if (!audioSpecCheck.ok) {
      throw Object.assign(new Error(audioSpecCheck.error), { status: 400, statusCode: 400 })
    }
    let audioMode = audioSpecCheck.normalized
    const hasDubInput = Boolean(String(input.dub || '').trim())
    let hasVoicedGuideForDub = false
    if (String(input.page || '') === 'ref') {
      // Auto/forced are only resolved for the Ref2VA page. Other callers keep
      // their historical explicit audio values.
      const referenceMap = await services.mediaFfmpeg.buildReferenceMap(refPaths, audioPaths)
      hasVoicedGuideForDub = Boolean(referenceMap && referenceMap.forcedAllowed)
      if (hasDubInput && audioMode === 'auto') {
        // dub rejects full-clip audio=forced; default auto to generate.
        audioMode = 'generate'
      } else {
        try {
          audioMode = resolveReferenceAudioMode(audioMode, referenceMap)
        } catch (error) {
          if (error && typeof error === 'object') error.statusCode = 400
          throw error
        }
      }
    } else if (audioMode === 'auto') {
      audioMode = 'generate'
    }
    const resolvedAudioSpec = parseAudioWindowSpec(audioMode)
    if (!resolvedAudioSpec.ok) {
      throw Object.assign(new Error(resolvedAudioSpec.error), { status: 400, statusCode: 400 })
    }
    audioMode = resolvedAudioSpec.normalized

    // Parse optional repeatable extend items (video or latent .safetensors).
    const rawExtend = input.extend === undefined || input.extend === null
      ? []
      : (Array.isArray(input.extend) ? input.extend : [input.extend])
    const extendItems = []
    for (const rawExt of rawExtend) {
      if (rawExt === '' || rawExt === null || rawExt === undefined) continue
      const parsedExt = parseExtendSpec(rawExt)
      if (!parsedExt.ok) {
        throw Object.assign(new Error(parsedExt.error), { status: 400, statusCode: 400 })
      }
      extendItems.push(parsedExt.normalized)
    }

    const facefixOn = input.facefix === true || input.facefix === 'on'
      || (input.params && ['on', '1', 'true'].includes(String(input.params.facefix || '').toLowerCase()))
    const remakeOn = String(input.page || '') === 'remake' || String(input.page || '') === 'scene'
    if (remakeOn && ([...refCheck.images, ...refCheck.videos].some((item) => item.promptOnly))) {
      throw Object.assign(new Error('Remake 模式不支持仅文本提示参考图（prompt_only）'), { status: 400, statusCode: 400 })
    }
    const pinsCheck = validatePinsSpec({
      rawPins: input.pins,
      imageRefs: refCheck.images,
      frames: Number(framesValue),
      hasFirst: Boolean(input.first),
      hasLast: Boolean(input.last),
      facefix: facefixOn,
      remake: remakeOn,
    })
    if (!pinsCheck.ok) {
      throw Object.assign(new Error(pinsCheck.error), { status: 400, statusCode: 400 })
    }
    const pinsValue = pinsCheck.normalized

    const videoEditCheck = validateVideoEditInput({
      canvas: input.canvas,
      mask: input.mask,
      maskInvert: input.maskInvert === true,
      maskGrow: input.maskGrow,
      maskFeather: input.maskFeather,
      denoise: input.denoise,
      diffDiffusion: input.diffDiffusion,
      facefix: facefixOn,
      dub: input.dub,
      extendItems,
      audioSpec: resolvedAudioSpec,
      audioRefCount: allAudios.length,
      hasVoicedGuide: hasVoicedGuideForDub,
      frames: Number(framesValue),
      hasFirst: Boolean(input.first),
      hasLast: Boolean(input.last),
      hasPins: Boolean(pinsValue),
      remake: remakeOn,
      hasAudioCheckpoint: !(jobIdeogram || (jobPageId === 'image' && jobKind !== 'ref2va')),
      isDwd: jobKind === 'dwd',
      latentActive: Boolean(latentSpec),
      latentMode: jobVersion && jobVersion.kind === 'latent' ? (normaliseLatentMode(jobVersion.latentMode) || 'split') : '',
      hasUpscaler: Boolean(chainedUpscaler.spec),
      spectralOn: parseSpectralSpec(jobEffectiveParams.spectral).active,
    })
    if (!videoEditCheck.ok) {
      throw Object.assign(new Error(videoEditCheck.errors.join('；')), { status: 400, statusCode: 400 })
    }
    const ve = videoEditCheck.normalized

    // ControlNet-Union per-job resolution (bare_model_id + upload_only control media).
    const controlMediaPath = String(input.control || '').trim()
    const explicitControlnet = input.controlnet !== undefined ? String(input.controlnet || '').trim() : null
    const controlnetFile = explicitControlnet !== null ? explicitControlnet : String((jobVersion && jobVersion.files && jobVersion.files.controlnet) || jobSession.controlnet || '').trim()
    const controlnetActive = Boolean(controlMediaPath) || Boolean(explicitControlnet)
    let controlnetSpec = ''
    if (controlnetActive) {
      if (explicitControlnet !== null && explicitControlnet !== '' && !isBareAssetSpec(explicitControlnet, false)) {
        throw Object.assign(new Error('ControlNet 权重名称不合法，须为 model_patches/ 下的裸文件名'), { status: 400, statusCode: 400 })
      }
      if (controlMediaPath && !isControlMediaFile(controlMediaPath)) {
        throw Object.assign(new Error('ControlNet 控制素材格式不受支持（仅支持 png/jpg/jpeg/webp/bmp 图片或 mp4/mov/mkv/webm/avi 视频）'), { status: 400, statusCode: 400 })
      }
      const rawCnCfg = input.controlnetConfig && typeof input.controlnetConfig === 'object'
        ? input.controlnetConfig
        : ((jobVersion && jobVersion.controlnetConfig) || jobSession.controlnetConfig || {})
      const cnSchedule = validateControlNetSchedule(rawCnCfg)
      if (!cnSchedule.ok) {
        throw Object.assign(new Error(cnSchedule.error), { status: 400, statusCode: 400 })
      }
      const jobLoras = (jobVersion && Array.isArray(jobVersion.loras)) ? jobVersion.loras : []
      const hasRefLora = jobLoras.some((l) => l && l.path && String(l.apply || '').toLowerCase() === 'ref')
      const effDitQuant = effectiveServeQuantMap(jobPageId, jobVersion, jobEngineOpts).dit || ''
      let isUnprunedCheckpoint = false
      if (jobSession.checkpoint && services.modelConfig && typeof services.modelConfig.inspectSafetensors === 'function' && existsSync(jobSession.checkpoint)) {
        const ckInfo = await services.modelConfig.inspectSafetensors(jobSession.checkpoint)
        if (ckInfo && ckInfo.ok && Array.isArray(ckInfo.tensorKeys) && ckInfo.tensorKeys.length > 0) {
          isUnprunedCheckpoint = !ckInfo.tensorKeys.some((k) => k === 'adaln_t_table' || k.endsWith('.adaln_t_table'))
        }
      }
      const cnCompat = checkControlNetCompatibility({
        active: Boolean(controlnetFile),
        hasControlMedia: Boolean(controlMediaPath),
        requireMedia: Boolean(controlnetFile),
        pageId: jobPageId,
        kind: jobKind,
        ideogram: jobIdeogram,
        ditQuant: effDitQuant,
        checkpointPath: jobSession.checkpoint || '',
        isUnprunedCheckpoint,
        hasRefLora,
        hasCanvas: ve.hasCanvas,
        hasMask: ve.hasMask,
        facefix: ve.facefix,
        hasDub: ve.hasDub,
        latentActive: Boolean(latentSpec),
        latentMode: jobVersion && jobVersion.kind === 'latent' ? (normaliseLatentMode(jobVersion.latentMode) || 'split') : '',
        params: jobEffectiveParams,
      })
      if (!cnCompat.ok) {
        throw Object.assign(new Error(cnCompat.errors.join('；')), { status: 400, statusCode: 400 })
      }
      controlnetSpec = buildControlNetSpec(controlnetFile, cnSchedule.normalized)
      if (!controlnetSpec) {
        throw Object.assign(new Error('ControlNet 权重名称不合法，须为 model_patches/ 下的裸文件名'), { status: 400, statusCode: 400 })
      }
    }

    // RefMod & Dials per-job resolution (bare_model_id HTTP options; no restart needed).
    const rawRefmods = input.refmods !== undefined
      ? (Array.isArray(input.refmods) ? input.refmods : (input.refmods ? [input.refmods] : []))
      : ((jobVersion && Array.isArray(jobVersion.refmods)) ? jobVersion.refmods : (Array.isArray(jobSession.refmods) ? jobSession.refmods : []))
    const refmodCheck = validateRefModList(rawRefmods, { isIdeogram: jobIdeogram })
    if (!refmodCheck.ok) {
      throw Object.assign(new Error(refmodCheck.errors.join('；')), { status: 400, statusCode: 400 })
    }
    const refmodSpecs = refmodCheck.normalized.map((item) => buildRefModSpec(item)).filter(Boolean)

    const rawDials = input.dials !== undefined
      ? (Array.isArray(input.dials) ? input.dials : (input.dials ? [input.dials] : []))
      : ((jobVersion && Array.isArray(jobVersion.dials)) ? jobVersion.dials : (Array.isArray(jobSession.dials) ? jobSession.dials : []))
    const dialCheck = validateDialList(rawDials, { isIdeogram: jobIdeogram })
    if (!dialCheck.ok) {
      throw Object.assign(new Error(dialCheck.errors.join('；')), { status: 400, statusCode: 400 })
    }
    const dialSpecs = dialCheck.normalized.map((item) => buildDialSpec(item)).filter(Boolean)

    await assertInferenceParamsForJob({
      pageId: jobPageId,
      kind: jobKind,
      hasCanvas: ve.hasCanvas || undefined,
      hasMask: ve.hasMask || undefined,
      facefix: ve.facefix || undefined,
      denoise: ve.denoise !== null ? ve.denoise : undefined,
      diffDiffusion: ve.diffDiffusion || undefined,
      hasDub: ve.hasDub || undefined,
      hasExtend: ve.hasExtend || undefined,
      latentUpscalerActive: latentSpec ? true : undefined,
      controlnet: controlnetSpec || undefined,
    })
    const uploadedRefs = []
    let requestBody
    let requestHeaders

    const rawPrompt = String(input.prompt || '')
    const hasShotsInput = Array.isArray(input.shots)
    let validatedShots = []
    if (hasShotsInput) {
      const shotsCheck = validateShotsArray(input.shots, {
        hasTopLevelPrompt: Boolean(rawPrompt.trim()),
        isRemix: Boolean(input.remixFrom),
      })
      if (!shotsCheck.ok) {
        throw Object.assign(new Error(shotsCheck.errors.join('；')), { status: 400, statusCode: 400 })
      }
      validatedShots = shotsCheck.normalized
    }

    const windowCheck = validateWindowConfig({
      windowFrames: input.windowFrames !== undefined ? input.windowFrames : jobEffectiveParams['window-frames'],
      windowOverlap: input.windowOverlap !== undefined ? input.windowOverlap : jobEffectiveParams['window-overlap'],
      windowBlend: input.windowBlend !== undefined ? input.windowBlend : jobEffectiveParams['window-blend'],
      windowRope: input.windowRope !== undefined ? input.windowRope : jobEffectiveParams['window-rope'],
    }, {
      kind: jobKind,
      hasControlnet: Boolean(controlnetSpec),
      spectralOn: parseSpectralSpec(jobEffectiveParams.spectral).active,
      latentActive: Boolean(latentSpec),
      latentMode: jobVersion && jobVersion.kind === 'latent' ? (normaliseLatentMode(jobVersion.latentMode) || 'split') : '',
      cfgScale: jobEffectiveParams.cfg !== undefined ? Number(jobEffectiveParams.cfg) : 1,
      hasGuidance: Boolean(jobEffectiveParams.guidance && !['off', 'none', 'linear'].includes(String(jobEffectiveParams.guidance).toLowerCase())),
      hasSlg: Boolean(jobEffectiveParams.slg && !['off', 'none'].includes(String(jobEffectiveParams.slg).toLowerCase())),
      sampler: jobEffectiveParams.sampler || '',
    })
    if (!windowCheck.ok) {
      throw Object.assign(new Error(windowCheck.errors.join('；')), { status: 400, statusCode: 400 })
    }

    // Top-level HTTP `preview` field (options[] `preview` is HttpPolicy::deny).
    const rawPreview = input.preview !== undefined ? input.preview : (jobEngineOpts && jobEngineOpts.previewMode)
    let previewField = ''
    if (rawPreview === true) previewField = 'on'
    else if (rawPreview === false) previewField = 'off'
    else if (rawPreview !== undefined && rawPreview !== null) {
      const pText = String(rawPreview).trim().toLowerCase()
      if (['on', 'off', 'auto', 'linear', 'vae'].includes(pText)) previewField = pText
    }
    const jobOptions = ['audio=' + audioMode]
    if (ve.diffDiffusion) jobOptions.push('diff-diffusion=' + ve.diffDiffusion)
    if (controlnetSpec) jobOptions.push('controlnet=' + controlnetSpec)
    for (const rm of refmodSpecs) jobOptions.push('refmod=' + rm)
    for (const dl of dialSpecs) jobOptions.push('dial=' + dl)
    // Only append explicit per-job window options when caller passed them so presets stay canonical.
    if (input.windowFrames !== undefined || input.windowOverlap !== undefined || input.windowBlend !== undefined || input.windowRope !== undefined) {
      for (const wo of windowCheck.options) {
        if (!jobOptions.includes(wo)) jobOptions.push(wo)
      }
    }

    const isSentinelRef = (val) => {
      const low = String(val || '').trim().toLowerCase()
      return !low || low === 'prev' || low === 'chain' || low === 'none' || low === 'off' || low.startsWith('data:')
    }
    const shotLocalFiles = []
    if (hasShotsInput) {
      for (const s of validatedShots) {
        if (s.first_frame && !isSentinelRef(s.first_frame)) shotLocalFiles.push(s.first_frame)
        if (s.last_frame && !isSentinelRef(s.last_frame)) shotLocalFiles.push(s.last_frame)
        if (typeof s.ref === 'string' && !isSentinelRef(s.ref)) shotLocalFiles.push(s.ref)
        else if (Array.isArray(s.ref)) {
          for (const r of s.ref) if (typeof r === 'string' && !isSentinelRef(r)) shotLocalFiles.push(r)
        }
      }
    }
    if (refCheck.hasModifiers || ve.hasExtendModifiers || hasShotsInput) {
      // Pre-check estimated base64 JSON payload size via stat before reading files into memory.
      let rawTotalBytes = 0
      for (const file of [
        hasShotsInput && validatedShots[0] && validatedShots[0].first_frame ? '' : input.first,
        input.last,
        controlMediaPath,
        ve.canvas,
        ve.mask,
        ve.dub,
        ...shotLocalFiles,
        ...ve.extendItems.map((e) => e.path),
        ...refCheck.images.map((i) => i.path),
        ...refCheck.videos.map((v) => v.path),
        ...allAudios.map((a) => a.path),
      ]) {
        if (!file) continue
        const st = await fsp.stat(file)
        rawTotalBytes += st.size
      }
      if (Math.ceil((rawTotalBytes * 4) / 3) > 240 * 1024 * 1024) {
        throw Object.assign(new Error('携带修饰符的参考素材编码后体积超过 240 MB 上限，请缩小参考文件或去掉修饰符'), { status: 400, statusCode: 400 })
      }
      // Tela forbids appending :size/:w/:prompt after a base64 data URI string;
      // use JSON object entries inside images/videos/audios instead.
      const jsonBody = {
        size,
        frames: framesValue,
        seed,
        options: jobOptions,
      }
      if (hasShotsInput) {
        // Upstream /v1/videos rejects top-level prompt when shots is supplied,
        // and rejects raw local paths without --allow-local-paths.
        const encodeIfLocal = async (val) => {
          if (isSentinelRef(val)) return val
          const bytes = await fsp.readFile(val)
          return `data:${refMediaMime(val)};base64,${bytes.toString('base64')}`
        }
        const encodedShots = []
        for (const s of validatedShots) {
          const copy = Object.assign({}, s)
          if (copy.first_frame) copy.first_frame = await encodeIfLocal(copy.first_frame)
          if (copy.last_frame) copy.last_frame = await encodeIfLocal(copy.last_frame)
          if (typeof copy.ref === 'string') copy.ref = await encodeIfLocal(copy.ref)
          else if (Array.isArray(copy.ref)) {
            const nextRefs = []
            for (const r of copy.ref) nextRefs.push(typeof r === 'string' ? await encodeIfLocal(r) : r)
            copy.ref = nextRefs
          }
          encodedShots.push(copy)
        }
        jsonBody.shots = encodedShots
      } else {
        jsonBody.prompt = rawPrompt
      }
      if (latentSpec) jsonBody.latent_upscaler = latentSpec
      if (chainedUpscaler.spec) jsonBody.upscaler = chainedUpscaler.spec
      if (previewField && previewField !== 'off') jsonBody.preview = previewField
      if (pinsValue) jsonBody.pins = pinsValue
      if (ve.denoise !== null) jsonBody.denoise = ve.denoise
      if (ve.facefix) jsonBody.facefix = true
      if (ve.hasMask) {
        if (ve.maskInvert) jsonBody.mask_invert = true
        if (ve.maskGrow > 0) jsonBody.mask_grow = ve.maskGrow
        if (ve.maskFeather > 0) jsonBody.mask_feather = ve.maskFeather
      }
      for (const [field, file] of [
        ['first_frame', hasShotsInput && validatedShots[0] && validatedShots[0].first_frame ? '' : input.first],
        ['last_frame', input.last],
        ['control', controlnetSpec ? controlMediaPath : ''],
        ['canvas', ve.canvas],
        ['mask', ve.mask],
        ['dub', ve.dub],
      ]) {
        if (!file) continue
        const bytes = await fsp.readFile(file)
        jsonBody[field] = `data:${refMediaMime(file)};base64,${bytes.toString('base64')}`
      }
      if (ve.extendItems.length) {
        jsonBody.extend = []
        for (const extItem of ve.extendItems) {
          const bytes = await fsp.readFile(extItem.path)
          const uri = `data:${refMediaMime(extItem.path)};base64,${bytes.toString('base64')}`
          jsonBody.extend.push(uri + (extItem.suffix || ''))
        }
      }
      if (refCheck.images.length) {
        jsonBody.images = []
        for (const item of refCheck.images) {
          const bytes = await fsp.readFile(item.path)
          const uri = `data:${refMediaMime(item.path)};base64,${bytes.toString('base64')}`
          jsonBody.images.push(buildRefJsonItem(uri, item))
          uploadedRefs.push(path.basename(item.path))
        }
      }
      if (refCheck.videos.length) {
        jsonBody.videos = []
        for (const item of refCheck.videos) {
          const bytes = await fsp.readFile(item.path)
          const uri = `data:${refMediaMime(item.path)};base64,${bytes.toString('base64')}`
          jsonBody.videos.push(buildRefJsonItem(uri, item))
          uploadedRefs.push(path.basename(item.path))
        }
      }
      if (allAudios.length) {
        jsonBody.audios = []
        for (const item of allAudios) {
          const bytes = await fsp.readFile(item.path)
          const uri = `data:${refMediaMime(item.path)};base64,${bytes.toString('base64')}`
          jsonBody.audios.push(uri)
          uploadedRefs.push(path.basename(item.path))
        }
      }
      const jsonText = JSON.stringify(jsonBody)
      if (Buffer.byteLength(jsonText, 'utf8') > 240 * 1024 * 1024) {
        throw Object.assign(new Error('携带修饰符的参考素材编码后体积超过 240 MB 上限，请缩小参考文件或去掉修饰符'), { status: 400, statusCode: 400 })
      }
      requestBody = jsonText
      requestHeaders = { 'Content-Type': 'application/json' }
    } else {
      const form = new FormData()
      form.set('prompt', String(input.prompt || ''))
      form.set('size', size)
      if (latentSpec) form.set('latent_upscaler', latentSpec)
      if (chainedUpscaler.spec) form.set('upscaler', chainedUpscaler.spec)
      if (previewField && previewField !== 'off') form.set('preview', previewField)
      form.set('frames', framesValue)
      form.set('seed', seed)
      if (ve.denoise !== null) form.set('denoise', String(ve.denoise))
      if (ve.facefix) form.set('facefix', 'true')
      if (ve.hasMask) {
        if (ve.maskInvert) form.set('mask_invert', 'true')
        if (ve.maskGrow > 0) form.set('mask_grow', String(ve.maskGrow))
        if (ve.maskFeather > 0) form.set('mask_feather', String(ve.maskFeather))
      }
      for (const [field, file] of [
        ['first_frame', hasShotsInput && validatedShots[0] && validatedShots[0].first_frame ? '' : input.first],
        ['last_frame', input.last],
        ['control', controlnetSpec ? controlMediaPath : ''],
        ['canvas', ve.canvas],
        ['mask', ve.mask],
        ['dub', ve.dub],
      ]) {
        if (!file) continue
        const bytes = await fsp.readFile(file)
        form.append(field, new Blob([bytes], (field === 'control' || field === 'canvas' || field === 'mask' || field === 'dub') ? { type: refMediaMime(file) } : undefined), path.basename(file))
      }
      for (const extItem of ve.extendItems) {
        const bytes = await fsp.readFile(extItem.path)
        form.append('extend', new Blob([bytes], { type: refMediaMime(extItem.path) }), path.basename(extItem.path))
      }
      // Tela's multipart parser treats a form field named "audio" as an audio ref
      // file, not as the audio mode. Pass the mode through its options list instead.
      form.set('options', JSON.stringify(jobOptions))
      if (pinsValue) form.set('pins', pinsValue)
      for (const item of [...refCheck.images, ...refCheck.videos, ...allAudios]) {
        const bytes = await fsp.readFile(item.path)
        form.append('ref', new Blob([bytes], { type: refMediaMime(item.path) }), path.basename(item.path))
        uploadedRefs.push(path.basename(item.path))
      }
      requestBody = form
      requestHeaders = undefined
    }
    if (state.engineStartPending > 0 || engine.child !== submitChild || engine.session !== submitSession) {
      throw Object.assign(new Error('提交准备期间引擎会话发生了变化，任务未提交，请重新提交'), { status: 409, statusCode: 409 })
    }
    const res = await fetch(`${engineBase()}/v1/videos`, {
      method: 'POST',
      headers: requestHeaders,
      body: requestBody,
    })
    const payload = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(payload?.error?.message || `HTTP ${res.status}`)
    const session = engine.session || {}
    const jobParams = compactObject(Object.assign({}, session.paramsSummary || {}, {
      pageId: String(input.page || session.pageId || ''),
      audioMode,
      latentSpec: latentSpec || '',
      upscalerSpec: chainedUpscaler.spec || '',
      upscalerLabel: chainedUpscaler.label || '',
      hasFirst: Boolean(input.first),
      hasLast: Boolean(input.last),
      refCount: allRefs.length || null,
      audioRefCount: allAudios.length || null,
      pins: pinsValue || '',
      controlnetSpec: controlnetSpec || '',
      refmods: refmodSpecs.length ? refmodSpecs : null,
      dials: dialSpecs.length ? dialSpecs : null,
      hasCanvas: ve.hasCanvas || null,
      hasMask: ve.hasMask || null,
      hasDub: ve.hasDub || null,
      extendCount: ve.extendItems.length || null,
      denoise: ve.denoise !== null ? ve.denoise : null,
      diffDiffusion: ve.diffDiffusion || null,
      facefix: ve.facefix || null,
      windowFrames: windowCheck.active ? windowCheck.normalized.windowFrames : null,
      shotsCount: hasShotsInput ? validatedShots.length : null,
      preview: (previewField && previewField !== 'off') ? previewField : null,
    }))
    const record = {
      id: payload.id,
      historyId: payload.id,
      source: String(input.source || ''),
      pageId: String(input.page || session.pageId || ''),
      model: String(session.versionName || ''),
      modelKind: String(session.kind || ''),
      checkpoint: String(session.checkpoint || ''),
      name: String(input.name || '').trim() || String(rawPrompt || (validatedShots[0] && validatedShots[0].prompt) || '').replace(/\s+/g, ' ').slice(0, 60),
      size: payload.size,
      frames: payload.frames,
      seconds: payload.seconds,
      seed,
      seedRandom: randomSeed,
      prompt: rawPrompt || (validatedShots[0] && validatedShots[0].prompt) || '',
      promptHead: normalizePromptHead(rawPrompt || (validatedShots[0] && validatedShots[0].prompt) || '', 160),
      params: jobParams,
      first: input.first || '',
      last: input.last || '',
      refs: uploadedRefs,
      createdAt: Date.now(),
      completedAt: null,
      elapsedMs: null,
      elapsedS: null,
      savedTo: null,
      historyRecorded: false,
      snapshot: payload,
    }
    jobs.set(payload.id, record)
    services.telemetry.pushState(true)
    return record
  }

  function finalizeLocalCancelledJob(record) {
    if (!record) return null
    const alreadyCancelled = Boolean(record.cancelled && record.snapshot && record.snapshot.status === JOB_CANCELLED_STATUS)
    const patch = buildCancelledRecordPatch(record, Date.now())
    patch.snapshot.elapsed_s = patch.elapsedS
    Object.assign(record, patch)
    record.autoSaved = true
    recordVideoJobHistory(record, JOB_CANCELLED_STATUS, '')
    return { snapshot: record.snapshot, alreadyCancelled }
  }

  // Immediate video job cancellation: DELETE /v1/videos/{id} on Tela erases the job
  // upstream (subsequent GETs are 404). We guard against cancelling an already-finished
  // artifact, dedupe concurrent clicks, and never leave local state cancelled while
  // upstream is still running when DELETE is rejected.
  async function cancelVideoJob(rawId) {
    const id = String(rawId || '').trim()
    if (!id) throw Object.assign(new Error(JOB_CANCEL_MESSAGES.missingId), { status: 400 })
    const record = jobs.get(id)
    if (!record) throw Object.assign(new Error(JOB_CANCEL_MESSAGES.jobNotFound), { status: 404 })
    if (record.cancelled && record.snapshot && record.snapshot.status === JOB_CANCELLED_STATUS) {
      return { ok: true, id, cancelled: true, alreadyCancelled: true, status: JOB_CANCELLED_STATUS }
    }
    const prevStatus = (record.snapshot && record.snapshot.status) || 'queued'
    if (prevStatus === 'completed') {
      return { ok: true, id, cancelled: false, alreadyCompleted: true, status: 'completed' }
    }
    if (prevStatus === 'failed') {
      return { ok: true, id, cancelled: false, alreadyFinished: true, status: 'failed' }
    }
    if (record.cancelPromise) return record.cancelPromise
    record.cancelRequested = true
    services.telemetry.pushState(true)
    const run = (async () => {
      const unreachableMsg = JOB_CANCEL_MESSAGES.cancelUnreachable
      try {
        let getRes
        try {
          getRes = await fetch(`${engineBase()}/v1/videos/${encodeURIComponent(id)}`, {
            signal: AbortSignal.timeout(8000),
          })
        } catch {
          throw Object.assign(new Error(unreachableMsg), { status: 502, code: 'CANCEL_UNREACHABLE' })
        }
        const getBody = await getRes.json().catch(() => ({}))
        const step1 = resolveCancelOutcome({ upstream: { getStatus: getRes.status, body: getBody } })
        if (step1.action === 'cancelled') {
          const fin = finalizeLocalCancelledJob(record)
          services.telemetry.pushState(true)
          return { ok: true, id, cancelled: true, via: step1.via, status: JOB_CANCELLED_STATUS, alreadyCancelled: fin.alreadyCancelled }
        }
        if (getBody && getBody.error && typeof getBody.error === 'object') {
          getBody.error = String(getBody.error.message || getBody.error.code || JSON.stringify(getBody.error))
        }
        if (step1.action === 'already-completed') {
          record.snapshot = getBody
          record.cancelRequested = false
          record.cancelled = false
          recordVideoJobHistory(record, 'completed', '')
          services.telemetry.pushState(true)
          return { ok: true, id, cancelled: false, alreadyCompleted: true, status: 'completed' }
        }
        if (step1.action === 'already-failed') {
          record.snapshot = getBody
          record.cancelRequested = false
          record.cancelled = false
          recordVideoJobHistory(record, 'failed', getBody.error || '')
          services.telemetry.pushState(true)
          throw Object.assign(new Error(JOB_CANCEL_MESSAGES.alreadyFailed), { status: 409, code: 'JOB_ALREADY_FAILED' })
        }
        if (step1.action === 'error') {
          throw Object.assign(new Error(step1.message), { status: step1.httpStatus, code: step1.code })
        }

        let delRes
        try {
          delRes = await fetch(`${engineBase()}/v1/videos/${encodeURIComponent(id)}`, {
            method: 'DELETE',
            signal: AbortSignal.timeout(10000),
          })
        } catch {
          throw Object.assign(new Error(unreachableMsg), { status: 502, code: 'CANCEL_UNREACHABLE' })
        }
        await delRes.json().catch(() => ({}))
        const step2 = resolveCancelOutcome({
          upstream: { deleteStatus: delRes.status, deleteOk: delRes.ok },
        })
        if (step2.action === 'cancelled') {
          finalizeLocalCancelledJob(record)
          services.telemetry.pushState(true)
          return { ok: true, id, cancelled: true, via: step2.via, status: JOB_CANCELLED_STATUS }
        }
        // Upstream refused or failed: clear cancelRequested BEFORE refreshing via
        // pollJob so a real failure in this window is never mislabelled cancelled.
        record.cancelRequested = false
        await pollJob(id).catch(() => undefined)
        throw Object.assign(new Error(step2.message || JOB_CANCEL_MESSAGES.cancelDeleteFailed), {
          status: step2.httpStatus || 502,
          code: step2.code || 'CANCEL_DELETE_FAILED',
        })
      } catch (error) {
        if (!record.cancelled) record.cancelRequested = false
        services.telemetry.pushState(true)
        throw error
      }
    })()
    record.cancelPromise = run
    try {
      return await run
    } finally {
      if (record.cancelPromise === run) record.cancelPromise = null
    }
  }

  async function pollJob(id) {
    const record = jobs.get(id)
    if (record && record.cancelled && record.snapshot && record.snapshot.status === JOB_CANCELLED_STATUS) {
      return record.snapshot
    }
    const res = await fetch(`${engineBase()}/v1/videos/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(10000) })
    const payload = await res.json().catch(() => ({}))
    if (!res.ok) {
      // Upstream DELETE removes the job immediately; a 404 on a job we are cancelling
      // means it stopped, not that it failed.
      if (res.status === 404 && record && (record.cancelRequested || record.cancelled)) {
        finalizeLocalCancelledJob(record)
        services.telemetry.pushState(true)
        return record.snapshot
      }
      throw new Error(payload?.error?.message || `HTTP ${res.status}`)
    }
    // The engine reports errors as an object; flatten it so the panel can show text.
    if (payload && payload.error && typeof payload.error === 'object') {
      payload.error = String(payload.error.message || payload.error.code || JSON.stringify(payload.error))
    }
    if (record) {
      if (record.cancelRequested && (payload.status === 'completed' || payload.status === 'failed')) {
        // Job already reached a real terminal status before cancel completed:
        // trust the upstream terminal outcome instead of inventing cancelled.
        record.cancelRequested = false
        record.cancelled = false
      }
      record.snapshot = payload
      if (payload.status === 'completed' || payload.status === 'failed') {
        recordVideoJobHistory(record, payload.status, payload.error || '')
      }
    }
    return payload
  }

  // Windows-safe file stem: no reserved characters, no trailing dots or spaces,
  // and short enough to stay usable in Explorer.
  function safeStem(text) {
    const cleaned = String(text || '')
      .replace(/[\\/:*?"<>|\r\n\t]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. ]+$/, '')
    return cleaned.slice(0, 60) || ''
  }

  // Uploaded files carry `<epoch>-<original>` chains; strip those prefixes so tool
  // output stays readable instead of compounding timestamps.
  function cleanStem(name) {
    const base = path.basename(String(name || ''), path.extname(String(name || '')))
    return safeStem(base.replace(/^(\d+-)+/, '')) || 'clip'
  }

  // Append `_2`, `_3` … until the target name is free.
  async function uniqueFile(dir, stem, ext) {
    await fsp.mkdir(dir, { recursive: true })
    let target = path.join(dir, stem + ext)
    let counter = 2
    for (;;) {
      try {
        await fsp.access(target)
        target = path.join(dir, `${stem}_${counter}${ext}`)
        counter += 1
      } catch {
        return target
      }
    }
  }

  // Generated media is separated by kind inside the output root. These folders
  // are created as soon as the plugin resolves the tela install (see
  // refreshPaths), so both libraries work before the first render.
  function videoOutputDir() {
    return state.OUTPUT_DIR ? path.join(state.OUTPUT_DIR, 'video') : ''
  }

  function imageOutputDir() {
    return state.OUTPUT_DIR ? path.join(state.OUTPUT_DIR, 'image') : ''
  }

  async function listImages(limit = 200) {
    const dir = imageOutputDir()
    if (!dir) return []
    try {
      const names = await fsp.readdir(dir)
      const rows = []
      for (const entry of names) {
        if (!/\.(?:png|jpe?g|webp)$/i.test(entry)) continue
        const full = path.join(dir, entry)
        const info = await fsp.stat(full)
        if (info.isFile()) rows.push({ name: entry, path: full, bytes: info.size, at: info.mtimeMs })
      }
      rows.sort((a, b) => b.at - a.at)
      const index = await readIndex()
      const withMeta = rows.map((row) => Object.assign({}, row, { meta: index[row.name] || null }))
      return Number.isFinite(Number(limit)) ? withMeta.slice(0, Number(limit)) : withMeta
    } catch {
      return []
    }
  }

  async function listImagesPage(page, size) {
    const rows = await listImages(Infinity)
    const total = rows.length
    const pages = Math.max(1, Math.ceil(total / size))
    const current = Math.min(Math.max(1, page), pages)
    return {
      images: rows.slice((current - 1) * size, current * size),
      total,
      page: current,
      pages,
      size,
      dir: imageOutputDir(),
    }
  }

  function imageBytesFromDataUrl(value) {
    const match = /^data:image\/[a-z0-9.+-]+;base64,(.+)$/i.exec(String(value || ''))
    if (!match) return null
    return Buffer.from(match[1], 'base64')
  }

  async function decodeImageResult(payload) {
    const items = Array.isArray(payload && payload.data) ? payload.data : []
    const outputs = []
    for (const item of items) {
      if (!item) continue
      if (item.b64_json) {
        outputs.push(Buffer.from(String(item.b64_json), 'base64'))
        continue
      }
      if (item.url) {
        const embedded = imageBytesFromDataUrl(item.url)
        if (embedded) {
          outputs.push(embedded)
          continue
        }
        if (/^https?:\/\//i.test(String(item.url))) {
          const response = await fetch(item.url, { signal: AbortSignal.timeout(120000) })
          if (!response.ok) throw new Error('下载生成的图片失败：HTTP ' + response.status)
          outputs.push(Buffer.from(await response.arrayBuffer()))
        }
      }
    }
    return outputs
  }

  function imageUploadType(filePath) {
    const ext = path.extname(String(filePath || '')).toLowerCase()
    if (ext === '.png') return 'image/png'
    if (ext === '.webp') return 'image/webp'
    return 'image/jpeg'
  }

  function pngImageDimensions(buffer) {
    if (!buffer || buffer.length < 24) return null
    if (buffer.readUInt32BE(0) !== 0x89504e47 || buffer.readUInt32BE(4) !== 0x0d0a1a0a) return null
    if (buffer.toString('ascii', 12, 16) !== 'IHDR') return null
    const width = buffer.readUInt32BE(16)
    const height = buffer.readUInt32BE(20)
    return width > 0 && height > 0 ? { width, height } : null
  }

  async function pngFileDimensions(file) {
    let handle = null
    try {
      handle = await fsp.open(file, 'r')
      const buffer = Buffer.alloc(24)
      const { bytesRead } = await handle.read(buffer, 0, 24, 0)
      return bytesRead === 24 ? pngImageDimensions(buffer) : null
    } catch {
      return null
    } finally {
      if (handle) await handle.close().catch(() => undefined)
    }
  }

  async function readSourceImage(filePath, label) {
    const supplied = String(filePath || '').trim()
    if (!supplied) {
      throw Object.assign(new Error('请先上传' + (label || '图片')), { status: 400 })
    }
    const resolved = path.resolve(supplied)
    if (!['.png', '.jpg', '.jpeg', '.webp'].includes(path.extname(resolved).toLowerCase())) {
      throw Object.assign(new Error((label || '输入') + '只支持 PNG / JPG / JPEG / WebP'), { status: 400 })
    }
    let bytes
    try {
      bytes = await fsp.readFile(resolved)
    } catch {
      throw Object.assign(new Error('找不到' + (label || '图片') + '：' + path.basename(resolved)), { status: 400 })
    }
    if (!bytes.length) throw Object.assign(new Error((label || '图片') + '是空文件'), { status: 400 })
    return {
      path: resolved,
      name: path.basename(resolved),
      type: imageUploadType(resolved),
      bytes,
    }
  }

  const IMAGE_EDIT_MAX_REFS = 16

  // Tela's image endpoints are synchronous, so the panel saves the returned
  // bytes immediately and gives the user file paths it can show and reopen.
  async function generateImage(input) {
    const mode = input.mode === 'edit' || input.mode === 'redraw' ? input.mode : 'text'
    const prompt = String(input.prompt || '').trim()
    if (!prompt) throw Object.assign(new Error('请先写图片提示词'), { status: 400 })
    // Tela 0.6.1 serves n=1..10 in one request and derives base_seed+i per item
    // (or re-randomizes internally when seed=0). Always send one concrete base
    // seed so per-image derived seeds stay known and reproducible.
    const batchCount = parseImageBatchCount(input.n)
    const sessionKind = String((engine.session && engine.session.kind) || '')
    const rawSize = String(input.size || '').trim().replace(/[×✕✖＊*]/g, 'x').replace(/\s+/g, '')
    // Ref2VA stills default to 4 MP (2048x2048) instead of H3-Image's 16 MP default.
    const defaultTextSize = sessionKind === 'ref2va' ? '2048x2048' : '1024x1024'
    const size = mode === 'redraw' ? '' : (rawSize || (mode === 'text' ? defaultTextSize : ''))
    if (size && !/^\d{2,5}x\d{2,5}$/i.test(size)) {
      throw Object.assign(new Error('图片尺寸格式不对，应为 宽x高'), { status: 400 })
    }
    const engineOpts = await resolveEngineOptions()
    const rawFormat = String(input.outputFormat || engineOpts.imageOutputFormat || '').toLowerCase()
    const outputFormat = IMAGE_OUTPUT_FORMATS.includes(rawFormat) ? rawFormat : 'png'
    const outputCompression = parseImageOutputCompression(input.outputCompression)
    const seedInfo = resolveImageSeed(input.seed)
    const seedNumber = seedInfo.seedNumber
    const randomSeed = seedInfo.randomSeed
    const seed = seedInfo.seed
    if (!Number.isSafeInteger(seedNumber + batchCount - 1)) {
      throw Object.assign(new Error('种子数值过大，无法派生多张图片的种子'), { status: 400, statusCode: 400 })
    }
    const fields = {
      prompt,
      n: batchCount,
      seed: seedNumber,
      output_format: outputFormat,
      response_format: 'b64_json',
    }
    if (outputCompression !== null) fields.output_compression = outputCompression
    if (size) fields.size = size
    const chainedUpscaler = await resolveChainedUpscalerSpec(input)
    if (chainedUpscaler.spec) fields.upscaler = chainedUpscaler.spec
    const isIdeogramSession = Boolean(engine.session && engine.session.kind === 'ideogram4')
    let snapbackOption = ''
    if (mode === 'edit' && isIdeogramSession && input.snapback !== undefined && input.snapback !== null && String(input.snapback).trim() !== '') {
      const rawSnap = input.snapback
      const snapOn = rawSnap === true || rawSnap === 1 || String(rawSnap).trim().toLowerCase() === 'on' || String(rawSnap).trim().toLowerCase() === 'true'
      snapbackOption = snapOn ? 'snapback=on' : 'snapback=off'
    }
    let response
    let sources = []
    let denoise = null
    let mask = null
    let maskGrow = 0
    let maskFeather = 0
    let maskInvert = false
    let extraRefs = []
    let facefix = false
    if (mode !== 'text') {
      if (mode === 'edit') {
        const rawPaths = Array.isArray(input.images)
          ? input.images
          : (Array.isArray(input.refs) ? input.refs : [input.image || input.ref || input.canvas || ''])
        const paths = rawPaths.filter((item) => typeof item === 'string' && item.trim())
        if (!paths.length) throw Object.assign(new Error('请先上传参考图'), { status: 400 })
        if (paths.length > IMAGE_EDIT_MAX_REFS) {
          throw Object.assign(new Error('最多支持 ' + IMAGE_EDIT_MAX_REFS + ' 张参考图'), { status: 400 })
        }
        for (const file of paths) sources.push(await readSourceImage(file, '参考图'))
      } else {
        sources = [await readSourceImage(
          input.image || input.ref || input.canvas || '',
          '底图',
        )]
      }
      if (mode === 'redraw') {
        const rawDenoise = input.denoise === undefined || input.denoise === null || String(input.denoise).trim() === ''
          ? '0.65' : String(input.denoise).trim()
        denoise = Number(rawDenoise)
        if (!Number.isFinite(denoise) || denoise <= 0 || denoise > 1) {
          throw Object.assign(new Error('降噪必须在 0 到 1 之间（不能为 0）'), { status: 400 })
        }
        if (input.mask) mask = await readSourceImage(input.mask, '遮罩')
        const maskPx = (value, label) => {
          if (value === undefined || value === null || String(value).trim() === '') return 0
          const number = Number(value)
          if (!Number.isInteger(number) || number < 0 || number > 256) {
            throw Object.assign(new Error(label + '必须是 0 到 256 的整数'), { status: 400 })
          }
          return number
        }
        maskGrow = maskPx(input.maskGrow, '遮罩扩张')
        maskFeather = maskPx(input.maskFeather, '遮罩羽化')
        maskInvert = input.maskInvert === true || input.maskInvert === 'on'
          || input.maskInvert === 'true' || input.maskInvert === 1
        if (!mask && (maskGrow > 0 || maskFeather > 0 || maskInvert)) {
          throw Object.assign(new Error('遮罩修饰需要先绘制遮罩'), { status: 400 })
        }
        facefix = input.facefix === true || input.facefix === 'on'
          || input.facefix === 'true' || input.facefix === 1
        if (facefix && !mask) {
          throw Object.assign(new Error('facefix 需要先绘制遮罩'), { status: 400 })
        }
        const rawRefs = Array.isArray(input.refs) ? input.refs : []
        const refPaths = rawRefs.filter((item) => typeof item === 'string' && item.trim())
        if (refPaths.length > IMAGE_EDIT_MAX_REFS) {
          throw Object.assign(new Error('最多支持 ' + IMAGE_EDIT_MAX_REFS + ' 张额外参考图'), { status: 400 })
        }
        for (const file of refPaths) extraRefs.push(await readSourceImage(file, '参考图'))
      }
    }
    // Geometry & token-budget preflight before submitting to Tela.
    const sizePair = size ? parseSizePair(size) : null
    const refDimsForCheck = mode === 'edit'
      ? sources.map((s) => encodedImageDimensions(s.bytes)).filter(Boolean)
      : (mode === 'redraw'
        ? extraRefs.map((s) => encodedImageDimensions(s.bytes)).filter(Boolean)
        : [])
    if (isIdeogramSession) {
      const geo = validateIdeogramGeometry({
        width: sizePair ? sizePair.width : 0,
        height: sizePair ? sizePair.height : 0,
        refDims: refDimsForCheck,
        checkSize: mode !== 'redraw' && Boolean(size),
      })
      if (!geo.ok) {
        const hint = geo.suggestedSize ? `（建议尺寸 ${geo.suggestedSize.text}）` : ''
        throw Object.assign(new Error(geo.errors.join('；') + hint), {
          status: 400,
          statusCode: 400,
          code: 'IMAGE_GEOMETRY_INVALID',
        })
      }
    } else if (size) {
      const h3Geo = validateH3ImageSize(size)
      if (!h3Geo.ok) {
        throw Object.assign(new Error(h3Geo.error), {
          status: 400,
          statusCode: 400,
          code: 'IMAGE_GEOMETRY_INVALID',
        })
      }
    }
    const snapbackInfo = (mode === 'edit' && isIdeogramSession)
      ? analyzeSnapback({
        enabled: snapbackOption ? snapbackOption === 'snapback=on' : true,
        hasCanvas: false,
        firstRefDims: refDimsForCheck[0] || null,
        targetWidth: sizePair ? sizePair.width : 0,
        targetHeight: sizePair ? sizePair.height : 0,
      })
      : null
    await assertInferenceParamsForJob({
      pageId: imagePageIdForMode(mode),
      kind: (engine.session && engine.session.kind) || '',
      hasCanvas: mode === 'redraw' ? true : undefined,
      hasMask: mask ? true : undefined,
      facefix: facefix ? true : undefined,
      denoise: denoise !== null ? denoise : undefined,
    })
    const session = engine.session || {}
    const imagePageId = imagePageIdForMode(mode)
    const imageIdeogram = session.kind === 'ideogram4'
    const imageCfg = services.configStore && typeof services.configStore.readConfig === 'function'
      ? await services.configStore.readConfig().catch(() => ({}))
      : {}
    const imageVersion = session.pageId && services.modelConfig && typeof services.modelConfig.pageVersionFor === 'function'
      ? services.modelConfig.pageVersionFor(imageCfg, session.pageId, session.versionId)
      : null
    const rawImageRefmods = input.refmods !== undefined
      ? (Array.isArray(input.refmods) ? input.refmods : (input.refmods ? [input.refmods] : []))
      : ((imageVersion && Array.isArray(imageVersion.refmods)) ? imageVersion.refmods : (Array.isArray(session.refmods) ? session.refmods : []))
    const imageRefmodCheck = validateRefModList(rawImageRefmods, { isIdeogram: imageIdeogram })
    if (!imageRefmodCheck.ok) {
      throw Object.assign(new Error(imageRefmodCheck.errors.join('；')), { status: 400, statusCode: 400 })
    }
    const imageRefmodSpecs = imageRefmodCheck.normalized.map((item) => buildRefModSpec(item)).filter(Boolean)
    const rawImageDials = input.dials !== undefined
      ? (Array.isArray(input.dials) ? input.dials : (input.dials ? [input.dials] : []))
      : ((imageVersion && Array.isArray(imageVersion.dials)) ? imageVersion.dials : (Array.isArray(session.dials) ? session.dials : []))
    const imageDialCheck = validateDialList(rawImageDials, { isIdeogram: imageIdeogram })
    if (!imageDialCheck.ok) {
      throw Object.assign(new Error(imageDialCheck.errors.join('；')), { status: 400, statusCode: 400 })
    }
    const imageDialSpecs = imageDialCheck.normalized.map((item) => buildDialSpec(item)).filter(Boolean)
    const imageEcoOptions = [
      ...imageRefmodSpecs.map((rm) => 'refmod=' + rm),
      ...imageDialSpecs.map((dl) => 'dial=' + dl),
    ]
    const imageParams = compactObject(Object.assign({}, session.paramsSummary || {}, {
      pageId: imagePageId,
      denoise: denoise !== null ? denoise : null,
      maskUsed: Boolean(mask),
      maskGrow: mask && maskGrow > 0 ? maskGrow : null,
      maskFeather: mask && maskFeather > 0 ? maskFeather : null,
      maskInvert: mask && maskInvert ? true : null,
      facefix: facefix ? true : null,
      snapback: snapbackOption ? snapbackOption === 'snapback=on' : null,
      snapbackSilentNoop: snapbackInfo && snapbackInfo.silentNoop ? true : null,
      upscalerSpec: chainedUpscaler.spec || '',
      upscalerLabel: chainedUpscaler.label || '',
      refmods: imageRefmodSpecs.length ? imageRefmodSpecs : null,
      dials: imageDialSpecs.length ? imageDialSpecs : null,
      refCount: mode === 'edit' ? sources.length : (extraRefs.length || null),
    }))
    const startedAt = Date.now()
    const historyIdBase = services.history
      ? services.history.newHistoryId('img')
      : ('img_' + startedAt.toString(36))
    let payload
    let buffers
    try {
      if (mode === 'text') {
        const textBody = imageEcoOptions.length ? { ...fields, options: imageEcoOptions } : fields
        response = await fetch(`${engineBase()}/v1/images/generations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(textBody),
          signal: AbortSignal.timeout(600000),
        })
      } else if (mode === 'redraw') {
        // Tela's multipart /v1/images/edits requires at least one image/ref
        // upload. A redraw can legitimately have no extra reference images, so
        // use the JSON form, where a canvas-only edit is accepted.
        const imageDataUri = (image) => 'data:' + (image.type || 'image/png') + ';base64,'
          + Buffer.from(image.bytes).toString('base64')
        const body = { ...fields, canvas: imageDataUri(sources[0]) }
        if (imageEcoOptions.length) body.options = imageEcoOptions
        if (denoise !== null) body.denoise = denoise
        if (facefix) body.facefix = true
        if (mask) {
          body.mask = imageDataUri(mask)
          body.mask_grow = maskGrow
          body.mask_feather = maskFeather
          body.mask_invert = maskInvert
        }
        if (extraRefs.length) body.refs = extraRefs.map(imageDataUri)
        response = await fetch(`${engineBase()}/v1/images/edits`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(600000),
        })
      } else {
        const form = new FormData()
        for (const [key, value] of Object.entries(fields)) {
          if (Array.isArray(value)) {
            for (const item of value) form.append(key, String(item))
          } else {
            form.set(key, String(value))
          }
        }
        const editOptions = []
        if (snapbackOption) editOptions.push(snapbackOption)
        editOptions.push(...imageEcoOptions)
        if (editOptions.length) {
          form.set('options', JSON.stringify(editOptions))
        }
        for (const source of sources) {
          form.append('image', new Blob([source.bytes], { type: source.type }), source.name)
        }
        response = await fetch(`${engineBase()}/v1/images/edits`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(600000),
        })
      }
      payload = await response.json().catch(() => ({}))
      if (!response.ok) {
        const message = payload && (payload.error?.message || payload.error || payload.message)
        throw new Error(message ? String(message) : `图片生成失败 HTTP ${response.status}`)
      }
      buffers = await decodeImageResult(payload)
      if (!buffers.length) throw new Error('引擎没有返回图片')
    } catch (error) {
      const failedAt = Date.now()
      const elapsedMs = Math.max(0, failedAt - startedAt)
      if (services.history) {
        services.history.recordHistory({
          id: historyIdBase,
          kind: 'image',
          pageId: imagePageId,
          mode,
          status: 'failed',
          name: safeStem(input.name) || '',
          source: sources.map((item) => item.name).join(', '),
          prompt,
          promptHead: normalizePromptHead(prompt, 160),
          model: session.versionName || '',
          modelKind: session.kind || '',
          checkpoint: session.checkpoint || '',
          seed: Number(seed),
          seedRandom: randomSeed,
          size: size || '',
          format: outputFormat,
          params: imageParams,
          createdAt: startedAt,
          startedAt,
          completedAt: failedAt,
          elapsedMs,
          elapsedS: roundSeconds(elapsedMs),
          error: String((error && error.message) || error),
        }).catch(() => undefined)
      }
      throw error
    }
    const completedAt = Date.now()
    const elapsedMs = Math.max(0, completedAt - startedAt)
    const elapsedS = roundSeconds(elapsedMs)
    const dir = imageOutputDir()
    const saved = []
    try {
      if (!dir) throw new Error('还没有输出目录')
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
      const fallbackPrefix = mode === 'edit' ? 'image-edit' : (mode === 'redraw' ? 'redraw' : 'image')
      const stemBase = safeStem(input.name) || `${fallbackPrefix}-${stamp}`
      const requestedDimensions = size ? size.split('x').map(Number) : [0, 0]
      for (let index = 0; index < buffers.length; index += 1) {
        const suffix = buffers.length > 1 ? '-' + String(index + 1).padStart(2, '0') : ''
        const fileExt = outputFormat === 'jpeg' ? '.jpg' : '.' + outputFormat
        const target = await uniqueFile(dir, stemBase + suffix, fileExt)
        await fsp.writeFile(target, buffers[index])
        const info = await fsp.stat(target)
        const fileName = path.basename(target)
        const actual = encodedImageDimensions(buffers[index])
        const imageSeed = seedNumber + index
        const imageWidth = actual ? actual.width : requestedDimensions[0]
        const imageHeight = actual ? actual.height : requestedDimensions[1]
        const imageSize = imageWidth && imageHeight ? `${imageWidth}x${imageHeight}` : size
        const historyId = buffers.length > 1 ? `${historyIdBase}_${index + 1}` : historyIdBase
        const promptHead = normalizePromptHead(prompt, 160)
        const modelName = session.versionName || ''
        const modelKind = session.kind || ''
        const checkpoint = session.checkpoint || ''
        const indexEntry = compactObject({
          file: fileName,
          kind: 'image',
          pageId: imagePageId,
          historyId,
          name: stemBase,
          job: '',
          source: sources.map((item) => item.name).join(', '),
          promptHead,
          seed: imageSeed,
          seedRandom: randomSeed,
          size: imageSize || '',
          width: imageWidth,
          height: imageHeight,
          format: outputFormat,
          bytes: info.size,
          model: modelName,
          modelKind,
          checkpoint,
          params: imageParams,
          startedAt,
          completedAt,
          elapsedMs,
          elapsedS,
          savedAt: completedAt,
          mode,
        })
        if (denoise !== null) indexEntry.denoise = denoise
        await writeIndexEntry(indexEntry).catch((error) => services.telemetry.diag(`image index write failed: ${String((error && error.message) || error)}`, 'warn'))
        if (services.history) {
          await services.history.recordHistory({
            id: historyId,
            kind: 'image',
            pageId: imagePageId,
            mode,
            status: 'completed',
            name: stemBase,
            file: fileName,
            path: target,
            source: sources.map((item) => item.name).join(', '),
            prompt,
            promptHead,
            model: modelName,
            modelKind,
            checkpoint,
            seed: imageSeed,
            seedRandom: randomSeed,
            size: imageSize || '',
            width: imageWidth,
            height: imageHeight,
            format: outputFormat,
            bytes: info.size,
            params: imageParams,
            createdAt: startedAt,
            startedAt,
            completedAt,
            savedAt: completedAt,
            elapsedMs,
            elapsedS,
          }).catch((error) => services.telemetry.diag(`image history write failed: ${String((error && error.message) || error)}`, 'warn'))
        }
        const resultRow = compactObject({
          name: fileName,
          path: target,
          bytes: info.size,
          at: info.mtimeMs,
          historyId,
          seed: imageSeed,
          seedRandom: randomSeed,
          promptHead,
          size: imageSize || '',
          width: imageWidth,
          height: imageHeight,
          format: outputFormat,
          model: modelName,
          modelKind,
          startedAt,
          completedAt,
          elapsedMs,
          elapsedS,
          mode,
        })
        if (denoise !== null) resultRow.denoise = denoise
        saved.push(resultRow)
      }
    } catch (error) {
      const failedAt = Date.now()
      const totalElapsedMs = Math.max(0, failedAt - startedAt)
      if (services.history) {
        services.history.recordHistory({
          id: historyIdBase,
          kind: 'image',
          pageId: imagePageId,
          mode,
          status: 'failed',
          name: safeStem(input.name) || '',
          source: sources.map((item) => item.name).join(', '),
          prompt,
          promptHead: normalizePromptHead(prompt, 160),
          model: session.versionName || '',
          modelKind: session.kind || '',
          checkpoint: session.checkpoint || '',
          seed: Number(seed),
          seedRandom: randomSeed,
          size: size || '',
          format: outputFormat,
          params: imageParams,
          createdAt: startedAt,
          startedAt,
          completedAt: failedAt,
          elapsedMs: totalElapsedMs,
          elapsedS: roundSeconds(totalElapsedMs),
          error: String((error && error.message) || error),
        }).catch(() => undefined)
      }
      throw error
    }
    const resultSize = saved.length ? saved[0].size : (size || '')
    services.telemetry.diag(`image generated mode=${mode} n=${saved.length} size=${resultSize} seed=${seed} format=${outputFormat} ${elapsedS}s`)
    return {
      images: saved, seed: seedNumber, seedRandom: randomSeed, seeds: saved.map((row) => row.seed),
      size: resultSize, n: saved.length, format: outputFormat, mode, elapsedMs, elapsedS,
    }
  }

  function imagePageIdForMode(mode) {
    if (mode === 'redraw') return 'repaint'
    if (mode === 'edit') return 'imgedit'
    return 'image'
  }

  // One image operation shared by the image page routes and the chat tools. The
  // page route requires the engine to be ready already; the tools ask for it to
  // be started/switched first, but only when there is no other active work.
  async function executeImageWork(mode, input, options = {}) {
    if (services.installer.telaInstall.running) {
      throw Object.assign(new Error('正在安装或更新 tela，请完成后再生成图片'), { status: 409 })
    }
    const pageId = imagePageIdForMode(mode)
    if (options.ensure) {
      if (services.modelConfig.hasActiveWork()) {
        throw Object.assign(new Error('当前有生成任务正在运行，完成后再生成图片'), { status: 409 })
      }
      await startEngine(pageId)
    }
    if (state.imageWork > 0) {
      throw Object.assign(new Error('已有一张图片正在生成，完成后再试'), { status: 409 })
    }
    state.imageWork += 1
    try {
      services.telemetry.pushState(true)
      const live = Boolean(engine.child || engine.adopted)
      const snapshot = live ? await health() : null
      if (!snapshot || !snapshot.ready) {
        throw Object.assign(new Error(live
          ? '引擎还在加载' + (mode === 'redraw' ? '重绘模型' : '图片模型') + '，稍等它就绪'
          : (mode === 'redraw'
            ? '引擎没有在运行，请先在「重绘」页启动重绘模型'
            : '引擎没有在运行，请先在「文生图」或「图生图」页启动图片模型')), { status: 409 })
      }
      if (!(await sessionMatchesPage(pageId))) {
        throw Object.assign(new Error(mode === 'redraw'
          ? '当前引擎运行的模型配置与「重绘」页不一致；请先在「重绘」页启动对应模型版本'
          : '当前引擎运行的模型配置与图片页不一致；请先在图片页启动对应模型版本'), { status: 409 })
      }
      return await generateImage({ ...(input || {}), mode })
    } finally {
      state.imageWork = Math.max(0, state.imageWork - 1)
      services.telemetry.pushState(true)
    }
  }


  async function readIndex() {
    if (services.history) return services.history.readIndex()
    try {
      return JSON.parse(await fsp.readFile(state.INDEX_FILE, 'utf8'))
    } catch {
      return {}
    }
  }

  async function writeIndexEntry(entry) {
    if (services.history) return services.history.writeIndexEntry(entry)
    const index = await readIndex()
    index[entry.file] = entry
    await fsp.mkdir(path.dirname(state.INDEX_FILE), { recursive: true })
    await fsp.writeFile(state.INDEX_FILE, JSON.stringify(index, null, 2), 'utf8')
  }

  async function remixVideoJob(sourceId, overrides = {}) {
    const id = String(sourceId || '').trim()
    if (!id) throw Object.assign(new Error('缺少源任务 ID'), { status: 400, code: 'MISSING_JOB_ID' })
    if (Array.isArray(overrides.shots) && overrides.shots.length > 0) {
      throw Object.assign(new Error('shots 故事板不能与 remix 重混同时使用'), { status: 400, code: 'REMIX_SHOTS_CONFLICT' })
    }
    const source = jobs.get(id)
    const srcStatus = (source && source.snapshot && source.snapshot.status) || ''
    if (source && srcStatus !== 'completed') {
      throw Object.assign(new Error('只有已完成的视频任务才能重混（remix）'), { status: 400, code: 'REMIX_NOT_COMPLETED' })
    }
    const body = {}
    if (overrides.prompt !== undefined && String(overrides.prompt).trim()) body.prompt = String(overrides.prompt).trim()
    if (overrides.size !== undefined && String(overrides.size).trim()) body.size = String(overrides.size).trim()
    if (overrides.frames !== undefined && overrides.frames !== null && String(overrides.frames).trim() !== '') {
      const f = Number(overrides.frames)
      if (!Number.isInteger(f) || f < 1) {
        throw Object.assign(new Error('remix frames 必须是正整数'), { status: 400, code: 'INVALID_FRAMES' })
      }
      body.frames = f
    }
    if (overrides.seed !== undefined && overrides.seed !== null && String(overrides.seed).trim() !== '') {
      const s = String(overrides.seed).trim()
      if (s !== '-1') body.seed = s
    }
    const engineOpts = await resolveEngineOptions()
    const rawPreview = overrides.preview !== undefined ? overrides.preview : (engineOpts && engineOpts.previewMode)
    if (rawPreview !== undefined && rawPreview !== null && String(rawPreview).trim() !== '') {
      if (rawPreview === true) body.preview = 'on'
      else if (rawPreview === false) body.preview = 'off'
      else {
        const pText = String(rawPreview).trim().toLowerCase()
        if (!['on', 'off', 'auto', 'linear', 'vae'].includes(pText)) {
          throw Object.assign(new Error('实时预览模式不支持：' + pText), { status: 400, code: 'INVALID_PREVIEW' })
        }
        if (pText !== 'off') body.preview = pText
      }
    }
    let res
    try {
      res = await fetch(`${engineBase()}/v1/videos/${encodeURIComponent(id)}/remix`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30000),
      })
    } catch (error) {
      throw Object.assign(new Error('无法连接引擎执行重混：' + String((error && error.message) || error)), { status: 502, code: 'REMIX_UNREACHABLE' })
    }
    const payload = await res.json().catch(() => ({}))
    if (!res.ok) {
      const msg = (payload && payload.error && (payload.error.message || payload.error)) || `HTTP ${res.status}`
      const code = (payload && payload.error && payload.error.code) || 'REMIX_FAILED'
      throw Object.assign(new Error(String(msg)), { status: res.status === 404 ? 404 : (res.status >= 400 && res.status < 500 ? res.status : 502), code })
    }
    if (!payload || !payload.id) {
      throw Object.assign(new Error('引擎未返回有效的重混任务 ID'), { status: 502, code: 'REMIX_INVALID_RESPONSE' })
    }
    const session = engine.session || {}
    const baseParams = Object.assign({}, (source && source.params) || {})
    delete baseParams.shotsCount
    delete baseParams.windowFrames
    if (!body.preview) delete baseParams.preview
    const record = {
      id: payload.id,
      historyId: payload.id,
      source: (source && source.source) || 'remix',
      pageId: (source && source.pageId) || session.pageId || 'fl',
      model: (source && source.model) || String(session.versionName || ''),
      modelKind: (source && source.modelKind) || String(session.kind || ''),
      checkpoint: (source && source.checkpoint) || String(session.checkpoint || ''),
      name: String(overrides.name || '').trim() || (((source && source.name) || id.slice(0, 12)) + ' · remix'),
      size: payload.size || (source && source.size) || '',
      frames: payload.frames || (source && source.frames) || 0,
      seconds: payload.seconds || (source && source.seconds) || 0,
      seed: body.seed || '',
      seedRandom: !body.seed,
      prompt: body.prompt || (source && source.prompt) || '',
      promptHead: normalizePromptHead(body.prompt || (source && source.prompt) || '', 160),
      params: compactObject(Object.assign(baseParams, {
        remixedFromVideoId: id,
        preview: body.preview || null,
      })),
      first: '',
      last: '',
      refs: [],
      remixedFromVideoId: payload.remixed_from_video_id || id,
      createdAt: Date.now(),
      completedAt: null,
      elapsedMs: null,
      elapsedS: null,
      historyRecorded: false,
      snapshot: payload,
      savedTo: null,
    }
    jobs.set(record.id, record)
    services.telemetry.pushState(true)
    return record
  }

  return {
    TARGET_PRESET_NAMES,
    TARGET_LABELS,
    IMAGE_EDIT_MAX_REFS,
    childEnv,
    listenerPids,
    killByPort,
    isTelaHealth,
    health,
    waitReady,
    describePreset,
    listPresets,
    telaPresetsDir,
    listTelaShippedPresets,
    readTelaShippedPreset,
    resolveTargets,
    resolvePreset,
    resolveResources,
    resolveEngineOptions,
    loadRuntimeSettingsFromConfig,
    writeRuntimePreset,
    versionPresetLines,
    loraSpecValue,
    videoDecodeQuant,
    effectiveServeQuantMap,
    assertServeQuantSupported,
    latentUpscalerInfo,
    latentKnotsText,
    normaliseLatentPlan,
    normaliseLatentRecipe,
    legacyLatentStepCountFromParams,
    latentPlanTotal,
    dwdAdapterStepCount,
    dwdStepsForVersion,
    normaliseScheduleMode,
    versionHasPikaLora,
    scheduleModeFromLegacy,
    prequantizedCheckpointLabel,
    latentStepCount,
    parseLatentSplit,
    latentDefaultSplit,
    latentScaleValue,
    latentHighSize,
    buildLatentJobSpec,
    versionFingerprint,
    buildServeArgs,
    resolveEngineTarget,
    failUnfinishedJobs,
    spawnEngineForTarget,
    startEngineLocked,
    startEngine,
    stopEngine,
    submitJob,
    remixVideoJob,
    cancelVideoJob,
    pollJob,
    safeStem,
    cleanStem,
    uniqueFile,
    videoOutputDir,
    imageOutputDir,
    listImages,
    listImagesPage,
    imageUploadType,
    pngFileDimensions,
    readSourceImage,
    generateImage,
    imagePageIdForMode,
    executeImageWork,
    readIndex,
    writeIndexEntry,
  }
}
