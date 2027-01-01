// Legacy preset builder and Schema v2 page-scoped model configuration,
// safetensors inspection, candidate scanning, validation, migration, and version CRUD.
import { existsSync, promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  classifyGpuProfile,
  buildRecommendedStacks,
  analyzeVersionCompatibility,
  rankCandidatesForPage,
  isIdeogramKind,
  isFlux2SmallVae,
  isSmallQwenEncoder,
  isFastH3File,
  isAnyFlow2File,
  isLightX2VFile,
  isPiH3OverlayFile,
  isPlatoKeyFile,
  DWD_ALLOWED_STEPS,
  PIH3_ALLOWED_STEPS,
} from '../../model-recipes.js'
import {
  LORA_APPLY_MODES,
  normalizeLoraStrength,
  supportsRefLora,
  isCodecOpsdFile,
  checkLoraItemRules,
  checkLoraGroupRules,
  checkHeadCompatibilityRules,
  collectLoraDownFactors,
  hasH3BasisTensorKeys,
  hasH3DitOverlayTensorKeys,
  hasPlatoKeyTensorKeys,
} from './lora-rules.js'
import { isTerminalJobStatus } from './job-cancel.js'
import {
  hasControlNetTensorKeys,
  isControlNetFileName,
  normalizeControlNetConfig,
  validateControlNetSchedule,
  checkControlNetCompatibility,
  validateRefModList,
  validateDialList,
} from './ecology-rules.js'
import {
  parseRelayVsrMetaFactor,
  hasSpatialResidualTensorKeys,
  isPreQuantInt8Filename,
  validateUpscaleModifiers,
  normaliseLatentMode,
  validateLatentConfig,
} from './upscale-rules.js'
import {
  checkInferenceRules,
  extraArgsInferenceParams,
  presetLinesToParams,
  normalizeKnotText,
  knotsValid,
  PIKA_KNOTS,
  LIGHTX2V_KNOTS,
} from './inference-rules.js'
import {
  isRemoteModelUrl,
  parseRemoteModelUrl,
  remoteModelDisplayLabel,
  REMOTE_MODEL_MESSAGES,
  inspectSafetensorsVariant,
  isSmallEncoderHidden,
} from './model-assets.js'
import { checkExtraArgsAgainstVersion } from './extra-args-rules.js'
import {
  MODEL_PATH_KEYS,
  LATENT_DEFAULT_STEPS,
  TARGET_SWAP_KNOTS,
  TARGET_EDIT_KNOTS,
  detectCheckpointFamilyFlags,
} from './model-registry.js'

export function createModelConfigService(ctx) {
  const { env, paths, engine, jobs, state, services } = ctx
  const { TELA_EXE, MODEL_ROOT } = env

  // ---------------------------------------------------------------------------
  // Path settings + preset builder
  // ---------------------------------------------------------------------------
  const SETTINGS_KEYS = ['exe', 'modelsDir', 'comfyDir', 'textEncoder', 'upscaleModel']
  const TARGET_REFINE_KNOTS = PIKA_KNOTS
  const QUANT_TEXT_ALLOWED = ['', 'auto', 'int8', 'int4', 'w4a8', 'w4a16', 'nvfp4', 'nvfp4a8', 'bf16']
  const PREFERRED_PIPELINE = { fl: 'FL2VA', ref: 'Ref2VA', remake: '', scene: '' }

  function presetDirNow() {
    const exe = state.detection.exe || TELA_EXE
    if (!exe) throw Object.assign(new Error('还没有安装 tela：先点「一键下载并安装」'), { status: 400 })
    return path.join(path.dirname(exe), '..', 'presets')
  }

  async function walkSafetensors(dir, out, depth = 0, limit = 1200, followSymlinks = false) {
    if (depth > 6 || out.length >= limit) return
    let entries = []
    try { entries = await fsp.readdir(dir, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (out.length >= limit) return
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        await walkSafetensors(full, out, depth + 1, limit, followSymlinks)
      } else if (entry.isFile() && /\.safetensors$/i.test(entry.name)) {
        out.push(full)
      } else if (followSymlinks && entry.isSymbolicLink() && /\.safetensors$/i.test(entry.name)) {
        try {
          const st = await fsp.stat(full)
          if (st.isFile()) out.push(full)
        } catch { /* skip broken symlink */ }
      }
    }
  }

  function rootPos(file, root) {
    if (!root) return false
    const a = path.resolve(file).toLowerCase()
    const b = path.resolve(root).toLowerCase()
    return a === b || a.startsWith(b + path.sep)
  }

  async function listSafetensors(kind) {
    const sub = kind === 'lora' ? 'loras' : 'diffusion_models'
    const roots = [paths.models, paths.comfy].filter(Boolean)
    const seen = new Set()
    const rows = []
    for (const root of roots) {
      const files = []
      await walkSafetensors(path.join(root, sub), files)
      for (const file of files) {
        const key = file.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        let bytes = 0
        try { bytes = (await fsp.stat(file)).size } catch { /* unreadable */ }
        rows.push({
          name: path.basename(file),
          path: file,
          root: rootPos(file, paths.models) ? 'tela' : 'comfy',
          bytes,
        })
      }
    }
    rows.sort((a, b) => a.name.localeCompare(b.name))
    return rows
  }

  // Values written with a bare filename travel between machines; absolute paths
  // only survive on this one, so we prefer filenames whenever the file lives in a
  // known model root.
  function portableValue(file) {
    // Only tela's own model root is guaranteed to be scanned by tela; files in a
    // ComfyUI root stay absolute (the directory is machine-specific anyway).
    if (paths.models && rootPos(file, paths.models)) return path.basename(file)
    return file
  }

  function parsePresetText(text) {
    const keys = {}
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.trim()
      if (!line || line.startsWith('#')) continue
      const at = line.indexOf('=')
      if (at < 1) continue
      keys[line.slice(0, at).trim()] = line.slice(at + 1).trim()
    }
    return keys
  }

  function buildPresetText(target, keys) {
    const order = ['remake', 'checkpoint', 'lora', 'sampler', 'cfg', 'knots', 'audio', 'megapixels', 'keyframe-until', 'spark']
    const lines = ['# name: ' + services.engine.TARGET_LABELS[target] + '（dsh 工作台）', '# 由插件的预设配置生成，可直接修改']
    const done = new Set()
    for (const key of order) {
      if (keys[key] === undefined) continue
      lines.push(key + '=' + keys[key])
      done.add(key)
    }
    for (const key of Object.keys(keys)) {
      if (done.has(key)) continue
      lines.push(key + '=' + keys[key])
    }
    return lines.join('\r\n') + '\r\n'
  }

  async function presetConfigFor(target) {
    const file = await resolveTargetFile(target)
    let keys = {}
    if (file && existsSync(file)) {
      try { keys = parsePresetText(await fsp.readFile(file, 'utf8')) } catch { /* keep empty */ }
    }
    const models = await listSafetensors('model')
    const loras = await listSafetensors('lora')
    // `lora=path:strength:fold` — Windows drive colons mean we must split from
    // the right, not on every colon.
    let loraFile = 'none'
    let loraStrength = '1.0'
    const loraRaw = String(keys.lora || 'none')
    if (loraRaw !== 'none') {
      const match = /^(.+):([+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+))(?::[A-Za-z]+)?$/.exec(loraRaw)
      if (match) { loraFile = match[1]; loraStrength = match[2] } else { loraFile = loraRaw }
    }
    const preferred = PREFERRED_PIPELINE[target]
    const hintName = preferred.toLowerCase()
    for (const row of models) {
      const name = row.name.toLowerCase()
      row.looksLike = preferred
        ? name.includes(hintName)
        : (target === 'remake' ? /viggle/i.test(name) && /swap/i.test(name)
          : /viggle/i.test(name) && /edit/i.test(name))
    }
    return {
      target,
      label: services.engine.TARGET_LABELS[target],
      file,
      exists: Boolean(file && existsSync(file)),
      keys,
      loraFile,
      loraStrength,
      models,
      loras,
      textEncoder: paths.text || '',
      fixed: target === 'remake' || target === 'scene',
    }
  }

  async function resolveTargetFile(target) {
    const names = services.engine.TARGET_PRESET_NAMES[target]
    if (!names) return ''
    const targets = await services.engine.resolveTargets()
    const row = targets.find((item) => item.id === target)
    if (row && row.preset) return row.preset
    return path.join(presetDirNow(), names[0])
  }

  async function savePresetFromForm(target, body) {
    const names = services.engine.TARGET_PRESET_NAMES[target]
    if (!names) throw Object.assign(new Error('未知页签'), { status: 400 })
    const file = await resolveTargetFile(target)
    let checkpoint = String(body.checkpoint || '').trim()
    if (!checkpoint) throw Object.assign(new Error('请选择模型'), { status: 400 })
    let checkpointFile = checkpoint
    if (!existsSync(checkpointFile)) {
      const models = await listSafetensors('model')
      const found = models.find((row) => row.path.toLowerCase() === checkpoint.toLowerCase())
        || models.find((row) => row.name.toLowerCase() === path.basename(checkpoint).toLowerCase())
      if (!found) throw Object.assign(new Error('找不到模型文件：' + checkpoint), { status: 400 })
      checkpointFile = found.path
    }
    const keys = {}
    keys.checkpoint = body.keepAbsolute ? checkpointFile : portableValue(checkpointFile)
    if (target === 'remake' || target === 'scene') {
      keys.remake = 'on'
      keys.lora = 'none'
      keys.sampler = 'euler'
      keys.cfg = '1.0'
      keys.knots = target === 'remake' ? TARGET_SWAP_KNOTS : TARGET_EDIT_KNOTS
      keys.audio = 'forced'
      keys.megapixels = '0.38'
      keys['keyframe-until'] = '0.9'
      keys.spark = 'on'
    } else {
      const lora = String(body.lora === undefined ? '' : body.lora).trim()
      if (lora && lora !== 'none') {
        let loraFile = lora
        if (!existsSync(loraFile)) {
          const loras = await listSafetensors('lora')
          const found = loras.find((row) => row.path.toLowerCase() === lora.toLowerCase())
            || loras.find((row) => row.name.toLowerCase() === path.basename(lora).toLowerCase())
          if (!found) throw Object.assign(new Error('找不到 LoRA 文件：' + lora), { status: 400 })
          loraFile = found.path
        }
        const strengthText = String(normalizeLoraStrength(body.loraStrength, 1))
        keys.lora = portableValue(loraFile) + ':' + strengthText + ':fold'
      } else if (body.lora === 'none') {
        keys.lora = 'none'
      }
      if (body.sampler) keys.sampler = String(body.sampler)
      if (body.cfg !== undefined && String(body.cfg).trim() !== '' && Number.isFinite(Number(body.cfg))) {
        keys.cfg = String(Number(body.cfg))
      }
      if (body.knots !== undefined && String(body.knots).trim() !== '') {
        if (!knotsValid(body.knots)) throw Object.assign(new Error('knots 格式不对：必须递减并以 0 结尾'), { status: 400 })
        keys.knots = String(body.knots).replace(/\s+/g, '')
      }
      if (body.spark !== undefined) keys.spark = body.spark ? 'on' : 'off'
    }
    // Keep unrelated existing keys (e.g. shift) so power users do not lose them.
    const previous = existsSync(file) ? parsePresetText(await fsp.readFile(file, 'utf8')) : {}
    for (const key of Object.keys(previous)) {
      if (keys[key] === undefined && !['remake', 'checkpoint', 'lora', 'sampler', 'cfg', 'knots', 'audio', 'megapixels', 'keyframe-until', 'spark'].includes(key)) {
        keys[key] = previous[key]
      }
    }
    await fsp.mkdir(path.dirname(file), { recursive: true })
    await fsp.writeFile(file, buildPresetText(target, keys), 'utf8')
    services.telemetry.diag('preset saved target=' + target + ' file=' + file)
    return { file, keys }
  }

  // ---------------------------------------------------------------------------
  // Page-scoped explicit model versions (schema 2)
  // ---------------------------------------------------------------------------
  //
  // A version is a complete, named recipe for one page: every model file is an
  // absolute path, and the runtime writes a private preset that carries the
  // sampling options while the model paths are passed as explicit CLI flags.
  // Nothing below falls back to a flat model root when a version is missing a
  // file: an incomplete version is a preflight error, not a silent substitution.

  const CONFIG_SCHEMA_VERSION = 2
  const PAGE_IDS = ['fl', 'ref', 'image', 'imgedit', 'repaint', 'remake', 'scene', 'upscale']
  const PAGE_DEFS = {
    fl: {
      label: '首尾帧',
      pipeline: 'fl2va',
      kinds: [
        { id: 'pika', label: 'Pika H3' },
        { id: 'fasth3', label: 'FastH3 Omni' },
        { id: 'anyflow2', label: 'AnyFlow 2.0' },
        { id: 'lightx2v', label: 'LightX2V 8步' },
        { id: 'dwd', label: 'Pi-H3 1.5（DWD）' },
        { id: 'pih3', label: 'pi-H3 1.5（LoRA）' },
        { id: 'latent', label: '二采' },
        { id: 'standard', label: '其他 H3' },
      ],
      roles: ['checkpoint', 'textEncoder', 'videoVae', 'audioVae', 'dwdAdapter', 'latentUpscaler', 'platoKey', 'controlnet'],
    },
    ref: {
      label: '参考图',
      pipeline: 'ref2va',
      kinds: [
        { id: 'pika', label: 'Pika H3' },
        { id: 'fasth3', label: 'FastH3 Omni' },
        { id: 'anyflow2', label: 'AnyFlow 2.0' },
        { id: 'latent', label: '二采' },
        { id: 'standard', label: '其他 H3' },
      ],
      roles: ['checkpoint', 'textEncoder', 'videoVae', 'audioVae', 'latentUpscaler', 'platoKey', 'controlnet'],
    },
    image: {
      label: '文生图',
      pipeline: 'image',
      kinds: [
        { id: 'image', label: 'H3-Image' },
        { id: 'ref2va', label: 'Ref2VA 静帧' },
        { id: 'ideogram4', label: 'Ideogram 4.6' },
      ],
      roles: ['checkpoint', 'textEncoder', 'imageVae', 'videoVae', 'platoKey'],
    },
    imgedit: {
      label: '图生图',
      pipeline: 'image',
      kinds: [
        { id: 'image', label: 'H3-Image' },
        { id: 'ref2va', label: 'Ref2VA 静帧' },
        { id: 'ideogram4', label: 'Ideogram 4.6' },
      ],
      roles: ['checkpoint', 'textEncoder', 'imageVae', 'videoVae', 'platoKey'],
    },
    repaint: {
      label: '重绘',
      pipeline: 'image',
      kinds: [
        { id: 'ref2va', label: 'Ref2VA' },
        { id: 'ideogram4', label: 'Ideogram 4.6' },
      ],
      roles: ['checkpoint', 'textEncoder', 'imageVae', 'videoVae', 'platoKey'],
    },
    remake: {
      label: '人物替换',
      pipeline: 'remake',
      kinds: [{ id: 'standard', label: 'Viggle' }],
      roles: ['checkpoint', 'textEncoder', 'videoVae', 'audioVae', 'platoKey'],
    },
    scene: {
      label: '场景替换',
      pipeline: 'scene',
      kinds: [{ id: 'standard', label: 'Viggle' }],
      roles: ['checkpoint', 'textEncoder', 'videoVae', 'audioVae', 'platoKey'],
    },
    upscale: {
      label: '超分',
      pipeline: 'upscale',
      kinds: [
        { id: 'relayvsr', label: 'RelayVSR' },
        { id: 'seedvr2', label: 'SeedVR2' },
      ],
      roles: ['upscaler', 'upscalerVae'],
    },
  }
  const ROLE_LABELS = {
    checkpoint: '大模型',
    textEncoder: '文本编码器',
    videoVae: '视频 VAE',
    audioVae: '音频 VAE',
    imageVae: '图片 VAE',
    dwdAdapter: 'DWD Adapter',
    latentUpscaler: '潜空间放大器',
    platoKey: 'Plato Key',
    controlnet: 'ControlNet',
    upscaler: '超分模型',
    upscalerVae: '超分 VAE',
  }
  const CANDIDATE_ROLES = [
    'checkpoint', 'textEncoder', 'videoVae', 'audioVae', 'imageVae', 'dwdAdapter', 'latentUpscaler', 'platoKey', 'controlnet', 'upscaler', 'upscalerVae', 'lora',
  ]
  const LATENT_UPSCALER_FOLDER = 'latent_upscale_models'
  let modelCandidateCache = { at: 0, key: '', value: null }
  let modelCandidatePromise = null
  let configMigrationPromise = null

  function newModelVersionId() {
    return 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
  }

  function defaultParamsFor(pageId, kind) {
    if (pageId === 'upscale') return {}
    if (isIdeogramKind(pageId, kind)) return { steps: '12', sampler: 'euler' }
    if ((pageId === 'image' || pageId === 'imgedit') && kind === 'ref2va') {
      return { steps: '25', sampler: 'euler', cfg: '1.0', shift: '3/3', spark: 'on' }
    }
    if (pageId === 'image' || pageId === 'imgedit') return {}
    if (pageId === 'repaint') {
      return { sampler: 'lcm', knots: TARGET_REFINE_KNOTS, cfg: '1.0', spark: 'on' }
    }
    if (pageId === 'remake') {
      return {
        remake: 'on', sampler: 'euler', cfg: '1.0', knots: TARGET_SWAP_KNOTS,
        audio: 'forced', megapixels: '0.38', 'keyframe-until': '0.9', spark: 'on',
      }
    }
    if (pageId === 'scene') {
      return {
        remake: 'on', sampler: 'euler', cfg: '1.0', knots: TARGET_EDIT_KNOTS,
        audio: 'forced', megapixels: '0.38', 'keyframe-until': '0.9', spark: 'on',
      }
    }
    if ((pageId === 'fl' || pageId === 'ref') && kind === 'fasth3') {
      return { cfg: '1.0', spark: 'on' }
    }
    if ((pageId === 'fl' || pageId === 'ref') && kind === 'anyflow2') {
      return { steps: '4', sampler: 'euler', cfg: '1.0', shift: '12/3', spark: 'on' }
    }
    if (pageId === 'fl' && kind === 'lightx2v') {
      return { sampler: 'euler', cfg: '1.0', shift: '6/3', knots: LIGHTX2V_KNOTS, spark: 'on' }
    }
    if (pageId === 'fl' && kind === 'pih3') {
      return { steps: '4', sampler: 'piflow', cfg: '1.0', shift: '12/3', spark: 'on' }
    }
    if (pageId === 'fl' && kind === 'dwd') {
      return { sampler: 'piflow', shift: '12/3', spark: 'on' }
    }
    if ((pageId === 'fl' || pageId === 'ref') && kind === 'latent') {
      return { spark: 'on' }
    }
    return { spark: 'on' }
  }

  function defaultVersionName(pageId, kind) {
    if (pageId === 'fl') {
      if (kind === 'pika') return 'Pika H3'
      if (kind === 'fasth3') return 'FastH3 Omni'
      if (kind === 'anyflow2') return 'AnyFlow 2.0'
      if (kind === 'lightx2v') return 'LightX2V 8步'
      if (kind === 'dwd') return 'Pi-H3 1.5（DWD）'
      if (kind === 'pih3') return 'pi-H3 1.5（LoRA）'
      return kind === 'latent' ? '二采' : '其他 H3'
    }
    if (pageId === 'ref') {
      if (kind === 'pika') return 'Pika H3'
      if (kind === 'fasth3') return 'FastH3 Omni'
      if (kind === 'anyflow2') return 'AnyFlow 2.0'
      return kind === 'latent' ? '二采' : '其他 H3'
    }
    if (isIdeogramKind(pageId, kind)) return 'Ideogram 4.6'
    if ((pageId === 'image' || pageId === 'imgedit') && kind === 'ref2va') return 'Ref2VA 静帧'
    if (pageId === 'image' || pageId === 'imgedit') return 'H3-Image'
    if (pageId === 'repaint') return 'Ref2VA 官方重绘'
    if (pageId === 'remake') return '默认人物替换'
    if (pageId === 'scene') return '默认场景替换'
    if (pageId === 'upscale') return kind === 'seedvr2' ? 'SeedVR2' : 'RelayVSR'
    return '默认'
  }

  function normaliseLora(raw, context = {}) {
    if (!raw) return null
    const item = typeof raw === 'string' ? { path: raw } : raw
    const file = String(item.path || '').trim()
    if (!file) return null
    // Tela accepts finite positive, zero (disable temporarily), and negative
    // strengths; only non-finite or blank values fall back to 1.
    const strength = normalizeLoraStrength(item.strength, 1)
    const rawApply = String(item.apply || '').toLowerCase()
    const apply = LORA_APPLY_MODES.includes(rawApply)
      ? rawApply
      : (isCodecOpsdFile(file) && supportsRefLora(context.pageId, context.kind) ? 'ref' : 'fold')
    return { path: file, strength, apply }
  }

  function normaliseVersion(pageId, raw) {
    const def = PAGE_DEFS[pageId]
    const source = raw && typeof raw === 'object' ? raw : {}
    const kinds = def.kinds.map((item) => item.id)
    let kind = kinds.includes(String(source.kind || ''))
      ? String(source.kind)
      : (kinds.includes('standard') ? 'standard' : kinds[0])
    const files = {}
    const sourceFiles = source.files && typeof source.files === 'object' ? source.files : {}
    for (const role of def.roles) {
      files[role] = typeof sourceFiles[role] === 'string' ? sourceFiles[role].trim() : ''
    }
    const loras = (Array.isArray(source.loras) ? source.loras : [])
      .map((item) => normaliseLora(item, { pageId, kind }))
      .filter(Boolean)
    let params
    if (source.params && typeof source.params === 'object' && !Array.isArray(source.params)) {
      params = {}
      for (const [key, value] of Object.entries(source.params)) {
        const cleanKey = String(key || '').trim()
        if (!cleanKey || /[\r\n=\x00-\x1f\x7f]/.test(cleanKey)) continue
        if (MODEL_PATH_KEYS.includes(cleanKey.toLowerCase())) continue
        if (value === undefined || value === null) continue
        const text = typeof value === 'boolean' ? (value ? 'on' : 'off') : String(value).trim()
        if (text) params[cleanKey] = text
      }
    } else {
      params = defaultParamsFor(pageId, kind)
    }
    let latentPlan = ''
    let latentCustomSteps = ''
    let latentRecipe = ''
    let latentMode = ''
    let latentDenoise = ''
    let latentStepsOverride = ''
    let latentSplitSigma = ''
    let latentSampler = ''
    let latentSparkWarmup = ''
    let dwdSteps = ''
    if (kind === 'latent') {
      latentMode = normaliseLatentMode(source.latentMode) || 'split'
      latentDenoise = source.latentDenoise === undefined || source.latentDenoise === null ? '' : String(source.latentDenoise).trim()
      latentStepsOverride = source.latentStepsOverride === undefined || source.latentStepsOverride === null ? '' : String(source.latentStepsOverride).trim()
      latentSplitSigma = source.latentSplitSigma === undefined || source.latentSplitSigma === null ? '' : String(source.latentSplitSigma).trim()
      latentSampler = source.latentSampler === undefined || source.latentSampler === null ? '' : String(source.latentSampler).trim().toLowerCase()
      latentSparkWarmup = source.latentSparkWarmup === undefined || source.latentSparkWarmup === null ? '' : String(source.latentSparkWarmup).trim()
      if (latentMode === 'same_size') {
        files.latentUpscaler = ''
      }
      if (latentMode === 'split' || latentMode === 'upscale_only') {
        latentDenoise = ''
        latentStepsOverride = ''
      }
      if (latentMode === 'upscale_only') {
        latentSampler = ''
        latentSparkWarmup = ''
      }
      if (latentMode !== 'split') {
        latentSplitSigma = ''
      }
      if (Object.prototype.hasOwnProperty.call(source, 'latentPlan')) {
        latentPlan = services.engine.normaliseLatentPlan(source.latentPlan)
        latentCustomSteps = String(source.latentCustomSteps === undefined
          || source.latentCustomSteps === null ? '' : source.latentCustomSteps).trim()
      } else {
        // Old configurations stored their two-stage total in steps/knots. Derive
        // a plan once so the form can show the new radios immediately.
        const legacyTotal = services.engine.legacyLatentStepCountFromParams(params)
        if (legacyTotal === 6) latentPlan = '6'
        else if (legacyTotal === 8) latentPlan = '8'
        else if (legacyTotal >= 2) {
          latentPlan = 'custom'
          latentCustomSteps = String(legacyTotal)
        }
      }
      if (Object.prototype.hasOwnProperty.call(source, 'latentRecipe')) {
        latentRecipe = services.engine.normaliseLatentRecipe(source.latentRecipe)
      } else if (latentPlan === '6' && services.engine.versionHasPikaLora({ loras })) {
        latentRecipe = 'pika'
      } else {
        latentRecipe = 'h3'
      }
      if (latentRecipe === 'pika') {
        latentPlan = '6'
        latentCustomSteps = ''
        for (const key of ['steps', 'knots', 'sampler', 'cfg', 'shift']) delete params[key]
      }
      // For latent versions the plan is the single source of truth for the total.
      // Keep knots as an optional custom Sigma list, but never leave a raw steps
      // value around that could silently contradict the plan.
      delete params.steps
    }
    if (pageId === 'fl' && kind === 'dwd') {
      // Pi-H3 1.5 DWD uses a fixed piflow recipe. Steps come from the explicit
      // dwdSteps selector when set, otherwise inferred from the adapter name.
      // Never swap the adapter file path to change steps.
      delete params.steps
      dwdSteps = source.dwdSteps === undefined || source.dwdSteps === null
        ? '' : String(source.dwdSteps).trim()
    }
    let scheduleMode = ''
    if ((pageId === 'fl' || pageId === 'ref') && kind === 'standard') {
      scheduleMode = Object.prototype.hasOwnProperty.call(source, 'scheduleMode')
        ? services.engine.normaliseScheduleMode(source.scheduleMode)
        : services.engine.scheduleModeFromLegacy(params)
    }
    if ((pageId === 'fl' || pageId === 'ref') && kind === 'fasth3') {
      const rawMode = String(source.scheduleMode || '').trim().toLowerCase()
      scheduleMode = (rawMode === 'steps' || rawMode === 'sigma') ? rawMode : 'auto'
      params.cfg = '1.0'
      if (!params.spark) params.spark = 'on'
      if (scheduleMode === 'auto') {
        for (const key of ['steps', 'knots', 'shift', 'sampler']) delete params[key]
      } else if (scheduleMode === 'steps') {
        delete params.knots
      } else if (scheduleMode === 'sigma') {
        delete params.steps
      }
    }
    if ((pageId === 'fl' || pageId === 'ref') && kind === 'anyflow2') {
      delete params.knots
      if (!params.steps) params.steps = '4'
      params.sampler = 'euler'
      params.cfg = '1.0'
      if (!params.shift) params.shift = '12/3'
      if (!params.spark) params.spark = 'on'
      scheduleMode = ''
    }
    if (pageId === 'fl' && kind === 'lightx2v') {
      delete params.steps
      params.sampler = 'euler'
      params.cfg = '1.0'
      params.shift = '6/3'
      params.knots = LIGHTX2V_KNOTS
      if (!params.spark) params.spark = 'on'
      scheduleMode = ''
    }
    if (pageId === 'fl' && kind === 'pih3') {
      delete params.knots
      if (!params.steps) params.steps = '4'
      params.sampler = 'piflow'
      params.cfg = '1.0'
      params.shift = '12/3'
      if (!params.spark) params.spark = 'on'
      scheduleMode = ''
    }
    if (kind === 'pika') {
      // Pika H3 is fixed to Tela's Pika six-step default. Keep only parameters
      // that are independent of that sampling recipe (for example spark).
      for (const key of ['steps', 'knots', 'sampler', 'cfg', 'shift']) delete params[key]
      scheduleMode = ''
    }
    if (pageId === 'image' && kind !== 'ref2va') {
      files.videoVae = ''
    }
    if (isIdeogramKind(pageId, kind)) {
      // Ideogram 4.6 is CFG-free Euler only; clear H3-only scheduling fields and Plato Key.
      for (const key of ['knots', 'shift', 'spark', 'prompt-neg']) delete params[key]
      if (!params.sampler) params.sampler = 'euler'
      if (!params.steps) params.steps = '12'
      files.videoVae = ''
      files.platoKey = ''
    }
    const controlnetAllowed = ['fl', 'ref'].includes(pageId)
    if (!controlnetAllowed && files.controlnet) files.controlnet = ''
    const controlnetConfig = controlnetAllowed ? normalizeControlNetConfig(source.controlnetConfig) : { strength: 1, start: 0, end: 1 }
    const ideogramPage = isIdeogramKind(pageId, kind)
    const refmods = (!ideogramPage && pageId !== 'upscale' && Array.isArray(source.refmods))
      ? source.refmods.filter((item) => item && (typeof item === 'string' ? item.trim() : String(item.id || item.name || item.path || '').trim()))
      : []
    const dials = (!ideogramPage && pageId !== 'upscale' && Array.isArray(source.dials))
      ? source.dials.filter((item) => item && (typeof item === 'string' ? item.trim() : String(item.name || item.id || item.path || '').trim()))
      : []
    const rawQuantText = String(source.quantText === undefined || source.quantText === null ? '' : source.quantText).trim().toLowerCase()
    const quantText = QUANT_TEXT_ALLOWED.includes(rawQuantText) ? rawQuantText : ''
    const confirmations = {}
    if (source.confirmations && typeof source.confirmations === 'object') {
      for (const [role, record] of Object.entries(source.confirmations)) {
        if (!record || typeof record !== 'object' || !record.path) continue
        confirmations[role] = {
          path: String(record.path),
          size: Number(record.size) || 0,
          mtimeMs: Number(record.mtimeMs) || 0,
          at: Number(record.at) || Date.now(),
        }
      }
    }
    return {
      id: String(source.id || '').trim() || newModelVersionId(),
      name: String(source.name || '').trim() || defaultVersionName(pageId, kind),
      kind,
      files,
      loras,
      params,
      quantText,
      latentPlan,
      latentCustomSteps,
      latentRecipe,
      latentMode,
      latentDenoise,
      latentStepsOverride,
      latentSplitSigma,
      latentSampler,
      latentSparkWarmup,
      dwdSteps,
      scheduleMode,
      controlnetConfig,
      refmods,
      dials,
      confirmations,
      migrationPending: Boolean(source.migrationPending),
    }
  }

  function ensurePageConfigsInConfig(config, options = {}) {
    if (!config.pageConfigs || typeof config.pageConfigs !== 'object') config.pageConfigs = {}
    for (const pageId of PAGE_IDS) {
      let raw = config.pageConfigs[pageId]
      if (!raw || typeof raw !== 'object') raw = {}
      const versions = (Array.isArray(raw.versions) ? raw.versions : [])
        .map((item) => normaliseVersion(pageId, item))
        .filter((item) => item && item.id)
      const seenIds = new Set()
      for (const version of versions) {
        while (seenIds.has(version.id)) version.id = newModelVersionId()
        seenIds.add(version.id)
      }
      const wanted = raw.activeVersionId && versions.some((item) => item.id === raw.activeVersionId)
        ? raw.activeVersionId
        : (versions[0] ? versions[0].id : '')
      const next = { activeVersionId: wanted, versions }
      if (options.pending) {
        for (const version of next.versions) version.migrationPending = true
      }
      config.pageConfigs[pageId] = next
    }

    config.schemaVersion = CONFIG_SCHEMA_VERSION
    return config
  }

  async function writeConfigFile(config) {
    return services.configStore.withConfigMutationLock(() => services.configStore.writeConfigFileUnlocked(config))
  }

  function pageConfigFor(config, pageId) {
    const page = config && config.pageConfigs ? config.pageConfigs[pageId] : null
    return page && Array.isArray(page.versions) && page.versions.length ? page : null
  }

  function pageVersionFor(config, pageId, versionId) {
    const page = pageConfigFor(config, pageId)
    if (!page) return null
    if (versionId) return page.versions.find((item) => item.id === versionId) || null
    return page.versions.find((item) => item.id === page.activeVersionId) || page.versions[0] || null
  }

  function requiredRolesFor(pageId, version) {
    if (pageId === 'upscale') return ['upscaler', 'upscalerVae']
    if (isIdeogramKind(pageId, version && version.kind)) return ['checkpoint', 'textEncoder', 'imageVae']
    const needsPlato = Boolean(
      version && version.files && version.files.textEncoder && isSmallQwenEncoder(version.files.textEncoder),
    )
    let roles
    if ((pageId === 'image' || pageId === 'imgedit') && version && version.kind === 'ref2va') {
      roles = ['checkpoint', 'textEncoder', 'videoVae']
    } else if (pageId === 'image') {
      // H3-Image imageVae supports 'auto' or empty (engine falls back to Video VAE).
      roles = ['checkpoint', 'textEncoder']
    } else if (pageId === 'imgedit' || pageId === 'repaint') {
      roles = ['checkpoint', 'textEncoder', 'imageVae', 'videoVae']
    } else if ((pageId === 'fl' || pageId === 'ref') && version.kind === 'latent') {
      const lMode = normaliseLatentMode(version.latentMode) || 'split'
      roles = lMode === 'same_size'
        ? ['checkpoint', 'textEncoder', 'videoVae', 'audioVae']
        : ['checkpoint', 'textEncoder', 'videoVae', 'audioVae', 'latentUpscaler']
    } else if (pageId === 'fl' && version.kind === 'dwd') {
      roles = ['checkpoint', 'textEncoder', 'audioVae', 'dwdAdapter']
    } else {
      roles = ['checkpoint', 'textEncoder', 'videoVae', 'audioVae']
    }
    return needsPlato ? [...roles, 'platoKey'] : roles
  }

  function visibleRolesFor(pageId, version) {
    if (pageId === 'upscale') return ['upscaler', 'upscalerVae']
    if (isIdeogramKind(pageId, version && version.kind)) return ['checkpoint', 'textEncoder', 'imageVae']
    if ((pageId === 'image' || pageId === 'imgedit') && version && version.kind === 'ref2va') {
      return ['checkpoint', 'textEncoder', 'imageVae', 'videoVae', 'platoKey']
    }
    if (pageId === 'image') return ['checkpoint', 'textEncoder', 'imageVae', 'platoKey']
    if (pageId === 'imgedit' || pageId === 'repaint') {
      return ['checkpoint', 'textEncoder', 'imageVae', 'videoVae', 'platoKey']
    }
    if (pageId === 'fl' && version && version.kind === 'dwd') {
      return ['checkpoint', 'textEncoder', 'audioVae', 'dwdAdapter', 'platoKey', 'controlnet']
    }
    if ((pageId === 'fl' || pageId === 'ref') && version && version.kind === 'latent') {
      return ['checkpoint', 'textEncoder', 'videoVae', 'audioVae', 'latentUpscaler', 'platoKey', 'controlnet']
    }
    if (pageId === 'fl' || pageId === 'ref') {
      return ['checkpoint', 'textEncoder', 'videoVae', 'audioVae', 'platoKey', 'controlnet']
    }
    return ['checkpoint', 'textEncoder', 'videoVae', 'audioVae', 'platoKey']
  }

  function pageUsesLoras(pageId) {
    return pageId !== 'upscale'
  }

  function migrationSearchRoots(raw) {
    const installRoot = state.detection.exe
      ? path.dirname(path.dirname(state.detection.exe))
      : (raw.installDir || (raw.exe ? path.dirname(path.dirname(raw.exe)) : ''))
    const modelRoot = services.configStore.firstExisting([
      raw.modelsDir,
      installRoot ? path.join(installRoot, 'model') : '',
      installRoot ? path.join(installRoot, 'models') : '',
      path.join(os.homedir(), '.tela', 'models'),
      MODEL_ROOT,
    ]) || raw.modelsDir || (installRoot ? path.join(installRoot, 'model') : path.join(os.homedir(), '.tela', 'models'))
    const comfyRoot = raw.comfyDir
      || (process.env.COMFYUI_MODELS && process.env.COMFYUI_MODELS !== 'none' ? process.env.COMFYUI_MODELS : '')
      || services.configStore.firstExisting([path.join(os.homedir(), 'ComfyUI', 'models')])
      || ''
    return { installRoot, modelRoot, comfyRoot }
  }

  function migrationPresetDirs(raw) {
    const dirs = []
    const exe = state.detection.exe || raw.exe || TELA_EXE
    if (exe) dirs.push(path.join(path.dirname(exe), '..', 'presets'))
    const userDir = services.configStore.userPresetsDir()
    if (userDir) dirs.push(userDir)
    return [...new Set(dirs.filter(Boolean))]
  }

  function legacyPresetPath(raw, pageId) {
    const names = services.engine.TARGET_PRESET_NAMES[pageId] || []
    const dirs = migrationPresetDirs(raw)
    for (const name of names) {
      for (const dir of dirs) {
        const candidate = path.join(dir, name)
        if (existsSync(candidate)) return candidate
      }
    }
    return ''
  }

  function splitLegacyLoraSpec(value, resolve) {
    const raw = String(value || '').trim()
    if (!raw || /^(none|off)$/i.test(raw)) return null
    let rest = raw
    let apply = 'fold'
    const applyMatch = /^(.*):(fold|branch|ref)$/i.exec(rest)
    if (applyMatch) {
      rest = applyMatch[1]
      apply = applyMatch[2].toLowerCase()
    }
    let strength = 1
    const strengthMatch = /^(.*):([+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+))$/.exec(rest)
    if (strengthMatch) {
      rest = strengthMatch[1]
      strength = normalizeLoraStrength(strengthMatch[2], 1)
    }
    return { path: resolve(rest), strength, apply }
  }

  function renameLegacyVersionNames(config) {
    const mapping = {
      'pika fl2va': 'Pika H3',
      'pika ref2va': 'Pika H3',
      '默认 fl2va': '其他 H3',
      '默认 ref2va': '其他 H3',
      'pi-h3 dwd': 'Pi-H3 1.5（DWD）',
    }
    let changed = false
    for (const pageId of PAGE_IDS) {
      const page = pageConfigFor(config, pageId)
      if (!page) continue
      for (const version of page.versions) {
        const current = String(version.name || '')
        const next = mapping[current.trim().toLowerCase()]
        if (!next || next === current) continue
        const taken = page.versions.some((other) => other.id !== version.id
          && String(other.name || '').trim().toLowerCase() === next.toLowerCase())
        if (taken) continue
        version.name = next
        changed = true
      }
    }
    return changed
  }

  // The old single image page served both text-to-image and image-to-image.
  // Keep it as 文生图 and give 图生图 one editable copy of its base files so an
  // existing setup keeps working without a copy button.
  function seedImageEditConfigFromImage(config) {
    if (!config || !config.pageConfigs) return false
    const image = config.pageConfigs.image
    if (!image || !Array.isArray(image.versions) || !image.versions.length) return false
    const existing = config.pageConfigs.imgedit
    if (existing && Array.isArray(existing.versions) && existing.versions.length) return false
    const sourceRaw = image.versions.find((item) => item && item.id === image.activeVersionId)
      || image.versions.find(Boolean)
    if (!sourceRaw) return false
    const sourceFiles = sourceRaw.files && typeof sourceRaw.files === 'object' ? sourceRaw.files : {}
    const files = {}
    for (const role of ['checkpoint', 'textEncoder', 'imageVae', 'videoVae']) {
      if (typeof sourceFiles[role] === 'string' && sourceFiles[role].trim()) {
        files[role] = sourceFiles[role].trim()
      }
    }
    const confirmations = {}
    if (sourceRaw.confirmations && typeof sourceRaw.confirmations === 'object') {
      for (const role of ['checkpoint', 'textEncoder', 'imageVae', 'videoVae']) {
        const record = sourceRaw.confirmations[role]
        if (record && record.path) confirmations[role] = record
      }
    }
    const version = normaliseVersion('imgedit', {
      id: newModelVersionId(),
      name: sourceRaw.name || '',
      kind: sourceRaw.kind || 'image',
      files,
      loras: [],
      params: sourceRaw.params,
      migrationPending: Boolean(sourceRaw.migrationPending),
      confirmations,
    })
    if (!config.pageConfigs.imgedit || typeof config.pageConfigs.imgedit !== 'object') {
      config.pageConfigs.imgedit = {}
    }
    config.pageConfigs.imgedit = { activeVersionId: version.id, versions: [version] }
    return true
  }

  async function migrateConfigOnce() {
    const target = services.configStore.configPath()
    if (!target) return {}
    let raw = {}
    let rawText = ''
    let existed = false
    try {
      rawText = await fsp.readFile(target, 'utf8')
      existed = true
      raw = JSON.parse(rawText.replace(/^\uFEFF/, ''))
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) raw = {}
    } catch (error) {
      if (existed) {
        // Never discard an unreadable config silently. Preserve the text in the
        // normal backup and start from defaults; the user can inspect the backup.
        raw = {}
      }
    }

    if (Number(raw.schemaVersion) === CONFIG_SCHEMA_VERSION && raw.pageConfigs) {
      const before = JSON.stringify(raw.pageConfigs)
      const splitPending = !raw.imageEditSplitDone
      if (splitPending) seedImageEditConfigFromImage(raw)
      ensurePageConfigsInConfig(raw)
      if (splitPending) raw.imageEditSplitDone = true
      const renamed = renameLegacyVersionNames(raw)
      if (renamed || splitPending || JSON.stringify(raw.pageConfigs) !== before) {
        await services.configStore.writeConfigFileUnlocked(raw)
      }
      return raw
    }

    // An existing pre-schema-2 config is a migration. A missing config is a
    // fresh install and must not ask the user to "confirm" empty defaults.
    const legacy = existed
    if (!legacy) {
      const pageConfigs = {}
      for (const pageId of PAGE_IDS) pageConfigs[pageId] = { activeVersionId: '', versions: [] }
      const fresh = { schemaVersion: CONFIG_SCHEMA_VERSION, imageEditSplitDone: true, pageConfigs }
      await services.configStore.writeConfigFileUnlocked(fresh)
      services.telemetry.diag('config initialized without model versions')
      return fresh
    }
    let backupName = ''
    if (existed) {
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
      backupName = path.basename(target).replace(/\.json$/i, '') + `.v1-backup-${stamp}.json`
      await fsp.copyFile(target, path.join(path.dirname(target), backupName))
    }

    const roots = migrationSearchRoots(raw)
    const files = []
    const seen = new Set()
    for (const root of [roots.modelRoot, roots.comfyRoot].filter(Boolean)) {
      const found = []
      await walkSafetensors(root, found)
      for (const file of found) {
        const key = path.resolve(file).toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        files.push(file)
      }
    }
    const byBase = new Map()
    for (const file of files) {
      const base = path.basename(file).toLowerCase()
      if (!byBase.has(base)) byBase.set(base, file)
    }
    const resolveFile = (value) => {
      const text = String(value || '').trim().replace(/^"(.*)"$/, '$1')
      if (!text) return ''
      if (path.isAbsolute(text) || /^[A-Za-z]:[\\/]/.test(text)) return text
      const base = path.basename(text).toLowerCase()
      if (byBase.has(base)) return byBase.get(base)
      for (const root of [roots.modelRoot, roots.comfyRoot].filter(Boolean)) {
        const candidate = path.join(root, text)
        if (existsSync(candidate)) return candidate
      }
      return text
    }
    const firstMatching = (regex) => files.find((file) => regex.test(path.basename(file))) || ''
    const sharedText = (raw.textEncoder && resolveFile(raw.textEncoder))
      || (paths.text && existsSync(paths.text) ? paths.text : '')
      || firstMatching(/qwen3vl.*32b|qwen3-vl.*32b/i)
      || firstMatching(/qwen3vl|qwen3-vl/i)
    const sharedVideoVae = firstMatching(/minimax_h3_video_vae.*int8/i)
      || firstMatching(/minimax_h3_video_vae/i)
    const sharedAudioVae = firstMatching(/minimax_h3_audio_vae/i)

    const pages = {}
    for (const pageId of ['fl', 'ref', 'remake', 'scene']) {
      const presetPath = legacyPresetPath(raw, pageId)
      let keys = {}
      if (presetPath) {
        try { keys = parsePresetText(await fsp.readFile(presetPath, 'utf8')) } catch { keys = {} }
      }
      const loras = []
      const lora = splitLegacyLoraSpec(keys.lora, resolveFile)
      if (lora && lora.path) loras.push(lora)
      const params = {}
      for (const [key, value] of Object.entries(keys)) {
        if (key === 'checkpoint' || key === 'lora') continue
        if (value !== undefined && value !== null && String(value).trim()) params[key] = String(value)
      }
      const allFiles = Object.assign(
        {
          checkpoint: resolveFile(keys.checkpoint),
          textEncoder: sharedText,
          videoVae: sharedVideoVae,
          audioVae: sharedAudioVae,
        },
        pageId === 'fl' ? { dwdAdapter: '' } : {},
      )
      const pika = loras.some((item) => /pika/i.test(path.basename(item.path || '')))
      let name = defaultVersionName(pageId, 'standard')
      if ((pageId === 'fl' || pageId === 'ref') && pika) name = 'Pika H3'
      const version = normaliseVersion(pageId, {
        name, kind: 'standard', files: allFiles, loras, params, migrationPending: legacy,
      })
      pages[pageId] = { activeVersionId: version.id, versions: [version] }
    }

    const upscaler = resolveFile(raw.upscaleModel)
      || files.find((file) => /relayvsr/i.test(path.basename(file)) && !/vae/i.test(path.basename(file)))
      || ''
    const relayVae = firstMatching(/relayvsr.*vae|relayvsr_flash_vae/i)
      || firstMatching(/relayvsr_flash_vae/i)
      || ''
    const upscaleVersion = normaliseVersion('upscale', {
      name: 'RelayVSR', kind: 'relayvsr',
      files: { upscaler, upscalerVae: relayVae }, params: {}, migrationPending: legacy,
    })
    pages.upscale = { activeVersionId: upscaleVersion.id, versions: [upscaleVersion] }

    const migrated = Object.assign({}, raw, {
      schemaVersion: CONFIG_SCHEMA_VERSION,
      imageEditSplitDone: true,
      pageConfigs: pages,
    })
    ensurePageConfigsInConfig(migrated)
    if (legacy) {
      migrated.migration = {
        from: Number(raw.schemaVersion) || 1,
        at: Date.now(),
        backup: backupName || null,
      }
    }
    await services.configStore.writeConfigFileUnlocked(migrated)
    services.telemetry.diag(`config migrated schema=${migrated.schemaVersion} backup=${backupName || '-'} root=${roots.modelRoot || '-'} comfy=${roots.comfyRoot || '-'}`)
    return migrated
  }

  function ensureConfigMigrated() {
    if (!configMigrationPromise) {
      configMigrationPromise = services.configStore.withConfigMutationLock(() => migrateConfigOnce()).catch((error) => {
        configMigrationPromise = null
        throw error
      })
    }
    return configMigrationPromise
  }

  function assertAbsoluteModelFile(file) {
    const value = String(file || '').trim()
    return Boolean(value && (path.isAbsolute(value) || /^[A-Za-z]:[\\/]/.test(value)))
  }

  async function inspectSafetensors(file) {
    let stats
    try {
      stats = await fsp.stat(file)
    } catch {
      return { ok: false, code: 'missing', message: '文件不存在或无法访问' }
    }
    if (!stats.isFile()) return { ok: false, code: 'not-file', message: '路径不是文件' }
    if (!/\.safetensors$/i.test(file)) return { ok: false, code: 'not-safetensors', message: '不是 .safetensors 文件' }
    if (stats.size < 9) return { ok: false, code: 'empty', message: '文件为空或损坏' }
    let handle = null
    try {
      handle = await fsp.open(file, 'r')
      const sizeBytes = Buffer.alloc(8)
      const { bytesRead } = await handle.read(sizeBytes, 0, 8, 0)
      if (bytesRead !== 8) return { ok: false, code: 'bad-header', message: '无法读取 safetensors 文件头' }
      const headerLength = Number(sizeBytes.readBigUInt64LE(0))
      if (!Number.isFinite(headerLength) || headerLength < 2 || headerLength > 64 * 1024 * 1024
        || headerLength > stats.size - 8) {
        return { ok: false, code: 'bad-header', message: 'safetensors 文件头长度异常' }
      }
      const buffer = Buffer.alloc(headerLength)
      const headerRead = await handle.read(buffer, 0, headerLength, 8)
      if (headerRead.bytesRead !== headerLength) return { ok: false, code: 'bad-header', message: 'safetensors 文件头不完整' }
      let header
      try { header = JSON.parse(buffer.toString('utf8')) } catch { return { ok: false, code: 'bad-header', message: 'safetensors 文件头不是合法 JSON' } }
      if (!header || typeof header !== 'object' || Array.isArray(header)) {
        return { ok: false, code: 'bad-header', message: 'safetensors 文件头格式不对' }
      }
      const tensorCount = Object.keys(header).filter((key) => key !== '__metadata__').length
      if (!tensorCount) return { ok: false, code: 'empty', message: 'safetensors 文件里没有张量' }
      return {
        ok: true, size: stats.size, mtimeMs: stats.mtimeMs, tensorCount,
        headerKeys: Object.keys(header).slice(0, 12),
        // Internal only (never spread into public role/LoRA result objects).
        metadata: header.__metadata__ && typeof header.__metadata__ === 'object' ? header.__metadata__ : null,
        tensorKeys: Object.keys(header).filter((key) => key !== '__metadata__'),
        loraDownFactors: collectLoraDownFactors(header),
        variant: inspectSafetensorsVariant(header),
      }
    } catch (error) {
      return { ok: false, code: 'unreadable', message: '读取失败：' + String((error && error.message) || error) }
    } finally {
      if (handle) await handle.close().catch(() => undefined)
    }
  }

  function recogniseFileRole(pageId, version, role, file) {
    const ckptFlags = detectCheckpointFamilyFlags(file)
    const name = ckptFlags.name
    const isH3Fl = ckptFlags.isFl
    const isH3Ref = ckptFlags.isRef
    const isIdeogram = ckptFlags.isIdeogram
    const ideogram = isIdeogramKind(pageId, version && version.kind)
    if (role === 'checkpoint') {
      if (ideogram) {
        if (/vae|audio|text[_-]?encoder|qwen3|lora/i.test(name)) {
          return { state: 'wrong', message: '这不是 Ideogram 4.6 主模型' }
        }
        if (isIdeogram) return { state: 'ok' }
        if (isH3Fl || isH3Ref || /h3[_-]?image|image[_-]?h3|viggle/.test(name)) {
          return { state: 'wrong', message: '这不是 Ideogram 4.6 主模型（请选 ideogram_4.6_* 文件）' }
        }
        return { state: 'unknown', message: '无法从文件名确认这是 Ideogram 4.6 主模型' }
      }
      if (pageId === 'fl') {
        if (version && version.kind === 'fasth3') {
          if (isFastH3File(name)) return { state: 'ok' }
          if (isH3Ref || isIdeogram || /h3[_-]?image|viggle/.test(name)) return { state: 'wrong', message: '这不是 FastH3 Omni 主模型' }
          return { state: 'unknown', message: '无法从文件名确认这是 FastH3 Omni 主模型' }
        }
        if (isH3Fl || isFastH3File(name)) return { state: 'ok' }
        if (isH3Ref || isIdeogram || /h3[_-]?image|viggle/.test(name)) return { state: 'wrong', message: '这不是 FL2VA 主模型（功能需要 FL2VA 系列）' }
        return { state: 'unknown', message: '无法从文件名确认这是 FL2VA 主模型' }
      }
      if (pageId === 'ref') {
        if (version && version.kind === 'fasth3') {
          if (isFastH3File(name)) return { state: 'ok' }
          if (isH3Fl || isIdeogram || /h3[_-]?image|viggle/.test(name)) return { state: 'wrong', message: '这不是 FastH3 Omni 主模型' }
          return { state: 'unknown', message: '无法从文件名确认这是 FastH3 Omni 主模型' }
        }
        if (isH3Ref || isFastH3File(name)) return { state: 'ok' }
        if (isH3Fl || isIdeogram || /h3[_-]?image|viggle/.test(name)) return { state: 'wrong', message: '这不是 Ref2VA 主模型（功能需要 Ref2VA 系列）' }
        return { state: 'unknown', message: '无法从文件名确认这是 Ref2VA 主模型' }
      }
      if (pageId === 'remake') {
        if (/viggle/.test(name) && /swap/.test(name)) return { state: 'ok' }
        if (/viggle/.test(name) && /edit/.test(name)) return { state: 'wrong', message: '这是场景替换模型，不是人物替换模型' }
        if (isH3Fl || isH3Ref || isIdeogram || /h3[_-]?image/.test(name)) return { state: 'wrong', message: '这不是 Viggle Remake Swap 模型' }
        return { state: 'unknown', message: '无法从文件名确认这是 Viggle Remake Swap 模型' }
      }
      if (pageId === 'scene') {
        if (/viggle/.test(name) && /edit/.test(name)) return { state: 'ok' }
        if (/viggle/.test(name) && /swap/.test(name)) return { state: 'wrong', message: '这是人物替换模型，不是场景替换模型' }
        if (isH3Fl || isH3Ref || isIdeogram || /h3[_-]?image/.test(name)) return { state: 'wrong', message: '这不是 Viggle Remake Edit 模型' }
        return { state: 'unknown', message: '无法从文件名确认这是 Viggle Remake Edit 模型' }
      }
      if (pageId === 'image' || pageId === 'imgedit') {
        if (version && version.kind === 'ref2va') {
          if (/vae|audio|text[_-]?encoder|qwen3/i.test(name)) {
            return { state: 'wrong', message: '这不是 Ref2VA 主模型' }
          }
          if (isH3Ref) return { state: 'ok' }
          if (isH3Fl || isIdeogram || /h3[_-]?image|image[_-]?h3|viggle/.test(name)) {
            return { state: 'wrong', message: '这不是 Ref2VA 主模型（静帧模式需要 Ref2VA 系列）' }
          }
          return { state: 'unknown', message: '无法从文件名确认这是 Ref2VA 主模型' }
        }
        if (/vae|audio|text[_-]?encoder|qwen3/i.test(name)) {
          return { state: 'wrong', message: '这不是 MiniMax-H3-Image 主模型' }
        }
        if (/h3[_-]?image|image[_-]?h3/.test(name)) return { state: 'ok' }
        if (isH3Fl || isH3Ref || isIdeogram || /viggle/.test(name)) {
          return { state: 'wrong', message: '这不是 MiniMax-H3-Image 主模型' }
        }
        return { state: 'unknown', message: '无法从文件名确认这是 MiniMax-H3-Image 主模型' }
      }
      if (pageId === 'repaint') {
        if (/vae|audio|text[_-]?encoder|qwen3/i.test(name)) {
          return { state: 'wrong', message: '这不是 Ref2VA 主模型（重绘需要 Ref2VA 系列）' }
        }
        if (isH3Ref) return { state: 'ok' }
        if (isH3Fl || isIdeogram || /h3[_-]?image|viggle/.test(name)) {
          return { state: 'wrong', message: '这不是 Ref2VA 主模型（重绘需要 Ref2VA 系列）' }
        }
        return { state: 'unknown', message: '无法从文件名确认这是 Ref2VA 主模型' }
      }
    }
    if (role === 'textEncoder') {
      if (ideogram) {
        if (/qwen3[_-]?vl/.test(name)) {
          if (/(?:^|[_-])8b(?:[_.-]|$)/.test(name)) return { state: 'ok' }
          if (/32b/.test(name)) {
            return { state: 'wrong', message: 'Ideogram 4.6 需要 Qwen3-VL-8B 文本编码器，不能使用 H3 的 32B 编码器' }
          }
          if (/(?:^|[_-])(?:2|4)b(?:[_.-]|$)/.test(name)) {
            return { state: 'wrong', message: 'Ideogram 4.6 需要 Qwen3-VL-8B 文本编码器' }
          }
          return { state: 'unknown', message: '无法确认是否为 Qwen3-VL-8B 文本编码器' }
        }
        if (/vae|fl2va|ref2va|viggle|ideogram|relayvsr|seedvr|dwd/.test(name)) {
          return { state: 'wrong', message: '这不是 Qwen3-VL-8B 文本编码器' }
        }
        return { state: 'unknown', message: '无法从文件名确认这是 Qwen3-VL-8B 文本编码器' }
      }
      if (/qwen3[_-]?vl/.test(name)) {
        if (/32b/.test(name) || isSmallQwenEncoder(name)) return { state: 'ok' }
        return { state: 'unknown', message: '无法确认 Qwen3-VL 编码器规格；若为 2B/4B/8B 小型编码器需要同时配置 Plato Key' }
      }
      if (/vae|fl2va|ref2va|viggle|relayvsr|seedvr|dwd/.test(name)) {
        return { state: 'wrong', message: '这不是 Qwen3-VL 文本编码器' }
      }
      return { state: 'unknown', message: '无法从文件名确认这是 Qwen3-VL 文本编码器' }
    }
    if (role === 'videoVae') {
      if (/audio[_-]?vae|image[_-]?vae|seedvr|relayvsr|flux2|qwen/.test(name)) {
        return { state: 'wrong', message: '这不是 MiniMax-H3 视频 VAE' }
      }
      if (/video[_-]?vae|minimax_h3_video_vae|h3_video_vae/.test(name)) return { state: 'ok' }
      return { state: 'unknown', message: '无法从文件名确认这是 MiniMax-H3 视频 VAE' }
    }
    if (role === 'audioVae') {
      if (/video[_-]?vae|image[_-]?vae|seedvr|relayvsr|flux2|qwen/.test(name)) {
        return { state: 'wrong', message: '这不是 MiniMax-H3 音频 VAE' }
      }
      if (/audio[_-]?vae|minimax_h3_audio_vae|h3_audio_vae/.test(name)) return { state: 'ok' }
      return { state: 'unknown', message: '无法从文件名确认这是 MiniMax-H3 音频 VAE' }
    }
    if (role === 'imageVae') {
      if (ideogram) {
        if (isFlux2SmallVae(name)) {
          return { state: 'wrong', message: 'Ideogram 4.6 需要完整版 flux2-vae.safetensors（512 通道）；精简版 Flux.2 VAE（如 flux2-vae_small，384 通道）会导致解码器维度不匹配报错' }
        }
        if (/flux2[_-]?vae/.test(name)) return { state: 'ok' }
        if (/video[_-]?vae|audio[_-]?vae|image[_-]?vae|ostris|minimax|seedvr|relayvsr|qwen/.test(name)) {
          return { state: 'wrong', message: 'Ideogram 4.6 需要 Flux.2 VAE（flux2-vae.safetensors），不能使用 H3 VAE' }
        }
        return { state: 'unknown', message: '无法从文件名确认这是 Flux.2 VAE（flux2-vae.safetensors）' }
      }
      if (/video[_-]?vae|audio[_-]?vae|seedvr|relayvsr|flux2|qwen/.test(name)) {
        return { state: 'wrong', message: '这不是 MiniMax-H3 图片 VAE' }
      }
      if (/image[_-]?vae|h3[_-]?image[_-]?vae/.test(name)) return { state: 'ok' }
      return { state: 'unknown', message: '无法从文件名确认这是 MiniMax-H3 图片 VAE' }
    }
    if (role === 'dwdAdapter') {
      if (/dwd/.test(name) && /(adapter|pi[_-]?h3|dwd)/.test(name)) return { state: 'ok' }
      if (/vae|fl2va|ref2va|pika|relayvsr|seedvr/.test(name)) {
        return { state: 'wrong', message: '这不是 pi-H3 DWD Adapter' }
      }
      return { state: 'unknown', message: '无法从文件名确认这是 pi-H3 DWD Adapter' }
    }
    if (role === 'upscaler') {
      if (/vae/.test(name)) return { state: 'wrong', message: '这是 VAE，不是超分模型' }
      if (/latent[_-]?upscaler/.test(name)) return { state: 'wrong', message: '这是潜空间放大器，不是像素超分模型' }
      if (/seedvr|relayvsr|relay[_-]?vsr/.test(name)) return { state: 'ok' }
      if (/minimax_h3|fl2va|ref2va|pika/.test(name)) return { state: 'wrong', message: '这不是可用的超分模型' }
      return { state: 'unknown', message: '无法从文件名确认这是 RelayVSR 或 SeedVR2 超分模型' }
    }
    if (role === 'upscalerVae') {
      if (/seedvr.*vae|relayvsr.*vae|relayvsr_flash_vae|flash[_-]?vae/.test(name)) return { state: 'ok' }
      if (/^ema[_-]?vae/.test(name) && services.upscale.isSeedvrParentDir(file)) return { state: 'ok' }
      if (/minimax_h3|flux2|qwen/.test(name)) return { state: 'wrong', message: '这不是超分 VAE' }
      if (/seedvr|relayvsr|relay[_-]?vsr/.test(name)) {
        return { state: 'wrong', message: '这是超分模型，不是配套 VAE' }
      }
      return { state: 'unknown', message: '无法从文件名确认这是 RelayVSR 或 SeedVR2 的配套 VAE' }
    }
    if (role === 'latentUpscaler') {
      if (/latent[_-]?upscaler/i.test(name)) return { state: 'ok' }
      if (/vae|fl2va|ref2va|pika|relayvsr|seedvr/.test(name)) {
        return { state: 'wrong', message: '这不是 Minimax H3 潜空间放大器模型' }
      }
      return { state: 'unknown', message: '无法从文件名确认这是 Minimax H3 潜空间放大器' }
    }
    if (role === 'platoKey') {
      if (ideogram) return { state: 'wrong', message: 'Ideogram 4.6 不支持 Plato Key' }
      if (isPlatoKeyFile(file)) return { state: 'ok' }
      if (/vae|fl2va|ref2va|viggle|qwen3[_-]?vl|relayvsr|seedvr|dwd/.test(name)) {
        return { state: 'wrong', message: '这不是 Plato Key 文件' }
      }
      return { state: 'unknown', message: '无法从文件名确认这是 Plato Key 文件' }
    }
    if (role === 'controlnet') {
      if (ideogram) return { state: 'wrong', message: 'Ideogram 4.6 不支持 ControlNet-Union' }
      if (!['fl', 'ref'].includes(pageId)) {
        return { state: 'wrong', message: 'ControlNet-Union 仅支持 pruned H3 音视频模型（不支持纯图页面）' }
      }
      if (isControlNetFileName(file)) return { state: 'ok' }
      if (/vae|fl2va|ref2va|viggle|qwen3[_-]?vl|relayvsr|seedvr|dwd|plato/.test(name)) {
        return { state: 'wrong', message: '这不是 MiniMax-H3 ControlNet-Union 权重' }
      }
      return { state: 'unknown', message: '无法从文件名确认这是 MiniMax-H3 ControlNet-Union 权重' }
    }
    return { state: 'unknown', message: '无法确认这个文件的角色' }
  }

  function confirmationMatches(version, role, file, stats) {
    const record = version.confirmations && version.confirmations[role]
    if (!record) return false
    return String(record.path || '').toLowerCase() === String(file || '').toLowerCase()
      && Number(record.size) === Number(stats.size)
      && Number(record.mtimeMs) === Number(stats.mtimeMs)
  }

  function roleResultBase(role, file, required) {
    return {
      role,
      path: file || '',
      name: file ? path.basename(file) : '',
      required: Boolean(required),
      state: required ? 'missing' : 'empty',
      value: '无',
      title: file || '',
    }
  }

  async function validateRole(pageId, version, role, file, required) {
    const base = roleResultBase(role, file, required)
    if (!file) {
      if (required) base.message = role === 'platoKey'
        ? '使用 2B/4B/8B 小型文本编码器时必须配置 Plato Key'
        : '还没有配置这个文件'
      return base
    }
    if (role === 'imageVae' && !isIdeogramKind(pageId, version && version.kind) && String(file).trim().toLowerCase() === 'auto') {
      return Object.assign(base, {
        state: 'ok',
        value: 'auto',
        title: '自动查找默认图片 VAE（找不到时回退 Video VAE）',
      })
    }
    if (isRemoteModelUrl(file)) {
      const parsed = parseRemoteModelUrl(file)
      if (!parsed.ok) {
        return Object.assign(base, {
          state: 'invalid',
          value: parsed.label || file,
          title: file,
          remote: true,
          message: parsed.error || REMOTE_MODEL_MESSAGES.badUrl,
        })
      }
      return Object.assign(base, {
        state: 'ok',
        value: parsed.label || remoteModelDisplayLabel(file),
        title: file,
        remote: true,
        provider: parsed.provider,
        warning: pageId === 'upscale' ? REMOTE_MODEL_MESSAGES.upscaleHttpWarn : REMOTE_MODEL_MESSAGES.serveHint,
      })
    }
    if (!assertAbsoluteModelFile(file)) {
      return Object.assign(base, {
        state: 'invalid',
        value: path.basename(file) || file,
        title: file,
        message: '必须使用绝对路径：' + file,
      })
    }
    if (role === 'latentUpscaler' && path.basename(path.dirname(file)).toLowerCase() !== LATENT_UPSCALER_FOLDER) {
      return Object.assign(base, {
        state: 'invalid',
        value: path.basename(file) || file,
        title: file,
        message: '潜空间放大器必须放在 ' + LATENT_UPSCALER_FOLDER + ' 目录下（例如 ComfyUI/models/' + LATENT_UPSCALER_FOLDER + '）',
      })
    }
    const info = await inspectSafetensors(file)
    if (!info.ok) {
      return Object.assign(base, {
        state: 'invalid',
        value: path.basename(file) || file,
        title: file,
        message: info.message || '文件无法读取',
      })
    }
    if (info.ok && role === 'platoKey' && !isIdeogramKind(pageId, version && version.kind) && hasPlatoKeyTensorKeys(info.tensorKeys)) {
      return Object.assign(base, {
        state: 'ok',
        value: path.basename(file),
        title: file,
        stats: { size: info.size, mtimeMs: info.mtimeMs },
      })
    }
    if (info.ok && role === 'latentUpscaler' && hasSpatialResidualTensorKeys(info.tensorKeys)) {
      return Object.assign(base, {
        state: 'ok',
        value: path.basename(file),
        title: file,
        isRefVsr: true,
        stats: { size: info.size, mtimeMs: info.mtimeMs },
      })
    }
    if (info.ok && role === 'controlnet' && !isIdeogramKind(pageId, version && version.kind) && hasControlNetTensorKeys(info.tensorKeys)) {
      const inPatches = path.basename(path.dirname(file)).toLowerCase() === 'model_patches'
      return Object.assign(base, {
        state: 'ok',
        value: path.basename(file),
        title: file,
        warning: inPatches ? '' : '建议将 ControlNet 权重放在 model_patches/ 目录下，以便 HTTP 按裸文件名覆盖',
        stats: { size: info.size, mtimeMs: info.mtimeMs },
      })
    }
    const v = info.variant || null
    const ideogram = isIdeogramKind(pageId, version && version.kind)
    // Header-level variant checks run before filename heuristics so renamed
    // files cannot slip into "unknown" and bypass hard incompatibilities via confirmRoles.
    if (v && role === 'checkpoint') {
      const failVariant = (message) => Object.assign(base, {
        state: 'invalid',
        value: path.basename(file),
        title: file,
        message,
      })
      if (ideogram) {
        if (v.family === 'h3') return failVariant('这不是 Ideogram 4.6 主模型（检测到 H3 架构张量）')
        if (v.family === 'qwen3vl') return failVariant('这是文本编码器，不是 Ideogram 4.6 主模型')
        if (v.family === 'ideogram4' && (v.ditQuant === 'int4' || v.ditQuant === 'nvfp4')) {
          return failVariant('Ideogram 4.6 仅支持 INT8 或 BF16 主模型，检测到文件为 ' + v.ditQuant.toUpperCase() + ' 量化格式')
        }
        if (v.family === 'ideogram4') {
          return Object.assign(base, {
            state: 'ok',
            value: path.basename(file),
            title: file,
            stats: { size: info.size, mtimeMs: info.mtimeMs },
            _variant: v,
          })
        }
      } else if (pageId === 'image' || pageId === 'imgedit') {
        const isRef2vaStill = version && version.kind === 'ref2va'
        if (v.family === 'ideogram4') return failVariant('这是 Ideogram 4.6 主模型，不是当前 H3 模型')
        if (v.family === 'qwen3vl') return failVariant('这是文本编码器，不是主模型')
        if (isRef2vaStill && v.family === 'h3' && v.hasAudio === false) {
          return failVariant('检测到 H3-Image 纯图模型（不含音频分支）；Ref2VA 静帧模式需要 Ref2VA 音视频主模型')
        }
        if (!isRef2vaStill && v.family === 'h3' && v.hasAudio === true) {
          return failVariant('检测到 H3 音视频主模型（含音频分支）；H3-Image 模式需要纯图主模型，请改用 Ref2VA 静帧模式')
        }
        if (!isRef2vaStill && v.family === 'h3' && v.isComfyLayoutNvfp4) {
          return failVariant('检测到 ComfyUI / diffusers 布局的 NVFP4 H3-Image 权重，Tela 不支持；请改用 Sfumato 校准版或 INT8 / INT4')
        }
      } else {
        if (v.family === 'ideogram4') return failVariant('这是 Ideogram 4.6 主模型，不能用于 H3 视频/重绘功能')
        if (v.family === 'qwen3vl') return failVariant('这是文本编码器，不是主模型')
        if (v.family === 'h3' && v.hasAudio === false) {
          return failVariant('检测到 H3-Image 纯图主模型（不含音频分支），当前功能需要 H3 音视频主模型')
        }
        if (pageId === 'fl' && (version.kind === 'dwd' || version.kind === 'pih3')
          && v.family === 'h3' && (v.ditQuant === 'int4' || v.ditQuant === 'nvfp4')) {
          const modeLabel = version.kind === 'pih3' ? 'pi-H3 1.5（LoRA overlay）' : 'DWD（pi-H3 1.5）'
          return failVariant(`${modeLabel} 仅支持 INT8 或 BF16 主模型，检测到文件为 ${v.ditQuant.toUpperCase()} 量化格式`)
        }
      }
    }
    if (v && role === 'textEncoder' && v.family === 'qwen3vl') {
      if (ideogram) {
        if (v.encoderHidden && v.encoderHidden !== 4096) {
          const sizeLabel = v.encoderSize ? v.encoderSize.toUpperCase() : `hidden=${v.encoderHidden}`
          return Object.assign(base, {
            state: 'invalid',
            value: path.basename(file),
            title: file,
            message: `Ideogram 4.6 需要 Qwen3-VL-8B 文本编码器（hidden=4096），检测到 ${sizeLabel}`,
          })
        }
        if (v.encoderHidden === 4096) {
          return Object.assign(base, {
            state: 'ok',
            value: path.basename(file),
            title: file,
            stats: { size: info.size, mtimeMs: info.mtimeMs },
            _variant: v,
          })
        }
      } else {
        if (isSmallEncoderHidden(v)) {
          return Object.assign(base, {
            state: 'ok',
            value: path.basename(file),
            title: file,
            isSmallEncoder: true,
            stats: { size: info.size, mtimeMs: info.mtimeMs },
            _variant: v,
          })
        }
        if (v.encoderHidden === 5120) {
          return Object.assign(base, {
            state: 'ok',
            value: path.basename(file),
            title: file,
            stats: { size: info.size, mtimeMs: info.mtimeMs },
            _variant: v,
          })
        }
      }
    }
    if (v && role === 'imageVae' && ideogram && v.family === 'flux2_vae') {
      if (v.isFlux2SmallVae) {
        return Object.assign(base, {
          state: 'invalid',
          value: path.basename(file),
          title: file,
          message: 'Ideogram 4.6 需要完整版 flux2-vae.safetensors（512 通道）；检测到精简版 Flux.2 VAE（384 通道），会导致解码器维度不匹配报错',
        })
      }
      if (v.flux2DecoderChannels === 512) {
        return Object.assign(base, {
          state: 'ok',
          value: path.basename(file),
          title: file,
          stats: { size: info.size, mtimeMs: info.mtimeMs },
          _variant: v,
        })
      }
    }
    const recognition = recogniseFileRole(pageId, version, role, file)
    if (recognition.state === 'wrong') {
      return Object.assign(base, {
        state: 'invalid',
        value: path.basename(file),
        title: file,
        message: recognition.message || '文件角色不匹配',
      })
    }
    if (recognition.state === 'unknown') {
      if (confirmationMatches(version, role, file, info)) {
        return Object.assign(base, {
          state: 'ok',
          value: path.basename(file),
          title: file,
          warning: (recognition.message || '文件角色无法确认') + '（已确认使用）',
          stats: { size: info.size, mtimeMs: info.mtimeMs },
          _variant: v,
        })
      }
      return Object.assign(base, {
        state: 'confirm',
        value: path.basename(file),
        title: file,
        message: recognition.message || '无法确认文件角色，请确认是否使用此文件',
        stats: { size: info.size, mtimeMs: info.mtimeMs },
        _variant: v,
      })
    }
    return Object.assign(base, {
      state: 'ok',
      value: path.basename(file),
      title: file,
      stats: { size: info.size, mtimeMs: info.mtimeMs },
      _variant: v,
    })
  }

  async function validateVersion(pageId, version) {
    const required = new Set(requiredRolesFor(pageId, version))
    const visible = visibleRolesFor(pageId, version)
    const rolesToCheck = new Set([...visible, ...required])
    if (pageId === 'fl' && version.kind === 'standard') rolesToCheck.delete('dwdAdapter')
    const results = {}
    const errors = []
    const warnings = []
    const confirmRequired = []
    const addMessage = (target, role, message) => {
      target.push({
        role,
        roleLabel: ROLE_LABELS[role] || role,
        message: String(message || ''),
        path: (version.files && version.files[role]) || '',
      })
    }
    for (const role of rolesToCheck) {
      if (!PAGE_DEFS[pageId].roles.includes(role)) continue
      const file = version.files ? version.files[role] : ''
      const result = await validateRole(pageId, version, role, file, required.has(role))
      results[role] = result
      if (result.state === 'missing' || result.state === 'invalid') {
        addMessage(errors, role, result.message || (result.state === 'missing' ? '未配置' : '文件无效'))
      } else if (result.state === 'confirm') {
        addMessage(confirmRequired, role, result.message || '需要确认文件')
      } else if (result.state === 'ok' && result.warning) {
        addMessage(warnings, role, result.warning)
      }
    }
    if ((pageId === 'fl' || pageId === 'ref') && version.kind === 'fasth3') {
      const rawMode = String(version.scheduleMode || 'auto').trim().toLowerCase()
      const mode = (rawMode === 'steps' || rawMode === 'sigma') ? rawMode : 'auto'
      const stepsText = String(version.params && version.params.steps !== undefined
        && version.params.steps !== null ? version.params.steps : '').trim()
      const knotsText = String(version.params && version.params.knots !== undefined
        && version.params.knots !== null ? version.params.knots : '').trim()
      if (mode === 'steps') {
        const stepsNumber = Number(stepsText)
        if (!stepsText) {
          errors.push({ role: 'scheduleMode', roleLabel: '调度方案', message: '按步数调度需要填写步数', path: '' })
        } else if (!/^\d+$/.test(stepsText) || !Number.isInteger(stepsNumber) || stepsNumber < 1 || stepsNumber > 2147483647) {
          errors.push({ role: 'scheduleMode', roleLabel: '调度方案', message: '步数必须是 1 到 2147483647 的整数', path: '' })
        }
      } else if (mode === 'sigma') {
        if (!knotsText) {
          errors.push({ role: 'scheduleMode', roleLabel: '调度方案', message: '手动 Sigma 需要填写 Sigma 值列表', path: '' })
        } else if (!knotsValid(knotsText)) {
          errors.push({ role: 'scheduleMode', roleLabel: '调度方案', message: 'Sigma 值格式不对：必须是严格递减、最后一个为 0 的列表（至少 2 项）', path: '' })
        }
      }
    }
    if ((pageId === 'fl' || pageId === 'ref') && version.kind === 'anyflow2') {
      const stepsText = String(version.params && version.params.steps !== undefined
        && version.params.steps !== null ? version.params.steps : '').trim()
      if (stepsText) {
        const n = Number(stepsText)
        if (!/^\d+$/.test(stepsText) || !Number.isInteger(n) || n < 1 || n > 2147483647) {
          errors.push({ role: 'steps', roleLabel: '步数', message: 'AnyFlow 2.0 步数必须是 1 到 2147483647 的整数', path: '' })
        } else if (![4, 6, 8].includes(n)) {
          warnings.push({ role: 'steps', roleLabel: '步数', message: 'AnyFlow 2.0 推荐 4 步（也常用 6 或 8 步），当前为 ' + n + ' 步', path: '' })
        }
      }
    }
    if (pageId === 'fl' && version.kind === 'pih3') {
      const stepsText = String(version.params && version.params.steps !== undefined
        && version.params.steps !== null ? version.params.steps : '4').trim()
      const n = Number(stepsText)
      if (!/^\d+$/.test(stepsText) || !PIH3_ALLOWED_STEPS.includes(n)) {
        errors.push({ role: 'steps', roleLabel: 'pi-H3 步数', message: 'pi-H3 1.5（LoRA overlay）步数仅支持 2、4 或 8 步', path: '' })
      }
    }
    if ((pageId === 'fl' || pageId === 'ref') && version.kind === 'standard') {
      const mode = services.engine.normaliseScheduleMode(version.scheduleMode)
      const stepsText = String(version.params && version.params.steps !== undefined
        && version.params.steps !== null ? version.params.steps : '').trim()
      const knotsText = String(version.params && version.params.knots !== undefined
        && version.params.knots !== null ? version.params.knots : '').trim()
      const stepsNumber = Number(stepsText)
      const stepsFormatOk = !stepsText || (/^\d+$/.test(stepsText)
        && Number.isInteger(stepsNumber) && stepsNumber > 0 && stepsNumber <= 2147483647)
      if (!mode) {
        errors.push({
          role: 'scheduleMode',
          roleLabel: '调度方案',
          message: '请选择调度方案：按步数或手动 Sigma',
          path: '',
        })
      } else if (mode === 'steps') {
        if (!stepsText) {
          errors.push({
            role: 'scheduleMode',
            roleLabel: '调度方案',
            message: '按步数调度需要填写步数',
            path: '',
          })
        } else if (!stepsFormatOk) {
          errors.push({
            role: 'scheduleMode',
            roleLabel: '调度方案',
            message: '步数必须是 1 到 2147483647 的整数',
            path: '',
          })
        }
        if (knotsText) {
          warnings.push({
            role: 'scheduleMode',
            roleLabel: '调度方案',
            message: '当前调度方案按步数运行，已填写的 Sigma 值会被忽略',
            path: '',
          })
        }
      } else if (mode === 'sigma') {
        if (!knotsText) {
          errors.push({
            role: 'scheduleMode',
            roleLabel: '调度方案',
            message: '手动 Sigma 需要填写 Sigma 值列表',
            path: '',
          })
        } else if (!knotsValid(knotsText)) {
          errors.push({
            role: 'scheduleMode',
            roleLabel: '调度方案',
            message: 'Sigma 值格式不对：必须是严格递减、最后一个为 0 的列表（至少 2 项）',
            path: '',
          })
        }
        if (stepsText) {
          warnings.push({
            role: 'scheduleMode',
            roleLabel: '调度方案',
            message: '当前调度方案使用手动 Sigma，步数会被忽略',
            path: '',
          })
        }
      }
    }
    const globalConfig = await services.configStore.readConfig().catch(() => ({}))
    const globalExtraArgs = globalConfig && globalConfig.engineOptions ? globalConfig.engineOptions.extraArgs : ''
    if ((pageId === 'fl' || pageId === 'ref') && version.kind === 'latent') {
      const lMode = normaliseLatentMode(version.latentMode) || 'split'
      const recipe = services.engine.normaliseLatentRecipe(version.latentRecipe)
      const plan = services.engine.normaliseLatentPlan(version.latentPlan)
      const planCustomText = String(version.latentCustomSteps === undefined
        || version.latentCustomSteps === null ? '' : version.latentCustomSteps).trim()
      const planSteps = services.engine.latentPlanTotal(version)
      const knotsText = services.engine.latentKnotsText(version)
      const knotsOk = !knotsText || knotsValid(knotsText)
      const luPath = version.files && version.files.latentUpscaler ? String(version.files.latentUpscaler).trim() : ''
      let hasSpatialResidual = false
      if (luPath && existsSync(luPath)) {
        const luInfo = await inspectSafetensors(luPath)
        if (luInfo.ok && hasSpatialResidualTensorKeys(luInfo.tensorKeys)) hasSpatialResidual = true
      }
      if (!recipe) {
        errors.push({
          role: 'latentRecipe',
          roleLabel: '二采配方',
          message: '请选择二采配方：Pika 二采或 其他 H3 二采',
          path: '',
        })
      }
      if (recipe === 'pika' && lMode === 'split' && plan !== '6') {
        errors.push({
          role: 'latentRecipe',
          roleLabel: '二采配方',
          message: 'Pika 二采固定为 6 步，不能改成其他总步数',
          path: '',
        })
      }
      if (lMode === 'split' && !plan) {
        errors.push({
          role: 'latentSteps',
          roleLabel: '二采步数方案',
          message: '请选择二采总步数方案：6步二采、8步二采，或自定义步数',
          path: '',
        })
      }
      if (lMode === 'split' && plan === 'custom') {
        const customNumber = Number(planCustomText)
        if (!/^\d+$/.test(planCustomText) || !Number.isInteger(customNumber)
          || customNumber < 2 || customNumber > 2147483647) {
          errors.push({
            role: 'latentSteps',
            roleLabel: '二采步数方案',
            message: '自定义二采总步数必须是 2 到 2147483647 的整数',
            path: '',
          })
        }
      }
      if (!knotsOk) {
        errors.push({
          role: 'latentSteps',
          roleLabel: '二采步数方案',
          message: 'Sigma 值格式不对：必须是严格递减、最后一个为 0 的列表（至少 2 项）',
          path: '',
        })
      }
      if (lMode === 'split' && knotsOk && knotsText && planSteps >= 2) {
        const normalized = normalizeKnotText(knotsText)
        const sigmaSteps = normalized ? normalized.split(',').length - 1 : 0
        if (sigmaSteps !== planSteps) {
          errors.push({
            role: 'latentSteps',
            roleLabel: '二采步数方案',
            message: 'Sigma 值列表对应 ' + sigmaSteps + ' 步，与总步数方案 ' + planSteps
              + ' 步不一致；请清空 Sigma 值让 Tela 自动生成，或改成对应步数的列表',
            path: '',
          })
        }
      }
      if (lMode === 'split' && recipe !== 'pika' && plan === '8') {
        warnings.push({
          role: 'latentSteps',
          roleLabel: '二采步数方案',
          message: '8步二采只把总步数设为 8；Tela 不会自动识别 8步 LoRA 的采样器和 Sigma 值。'
            + '如有专用采样方案，请在下方「Sigma 值」按该 LoRA 的说明填写（8步对应 9 个值）。',
          path: '',
        })
      }
      const modeCheck = validateLatentConfig({
        mode: lMode,
        hasSpatialResidual,
        file: luPath,
        folderOk: !luPath || path.basename(path.dirname(luPath)).toLowerCase() === LATENT_UPSCALER_FOLDER,
        exists: !luPath || existsSync(luPath),
        splitSigma: version.latentSplitSigma || null,
        totalSteps: lMode === 'split' ? planSteps : 2,
        denoise: version.latentDenoise || null,
        steps: version.latentStepsOverride || null,
        sampler: version.latentSampler || '',
        sparkWarmup: version.latentSparkWarmup || null,
        hasWindowFrames: Number(
          (extraArgsInferenceParams(globalExtraArgs)['window-frames'] !== undefined
            ? extraArgsInferenceParams(globalExtraArgs)['window-frames']
            : (version.params && version.params['window-frames'])) || 0,
        ) > 0,
        hasSpectral: ['on', 'speed'].includes(String((version.params && version.params.spectral) || '').trim().toLowerCase()),
        hasControlnet: Boolean(
          (version.files && version.files.controlnet)
          || (version.params && String(version.params.controlnet || '').trim() && String(version.params.controlnet || '').trim().toLowerCase() !== 'none'),
        ),
      })
      for (const msg of modeCheck.errors) {
        if (results.latentUpscaler && luPath && (hasSpatialResidual || /潜空间放大器|TaoMate-RefVSR/.test(msg))) {
          results.latentUpscaler.state = 'invalid'
          results.latentUpscaler.message = msg
          const ci = confirmRequired.findIndex((item) => item.role === 'latentUpscaler')
          if (ci >= 0) confirmRequired.splice(ci, 1)
        }
        if (!errors.some((item) => item.message === msg)) {
          errors.push({ role: 'latentUpscaler', roleLabel: '潜空间放大器', message: msg, path: luPath })
        }
      }
      for (const msg of modeCheck.warnings) {
        warnings.push({ role: 'latentUpscaler', roleLabel: '潜空间放大器', message: msg, path: luPath })
      }
    }
    if (pageId === 'fl' && (version.kind === 'dwd' || version.kind === 'pih3')) {
      const addDwdError = (role, roleLabel, message, path = '') => {
        errors.push({ role, roleLabel, message, path })
      }
      if (version.kind === 'dwd') {
        const explicitSteps = String(version.dwdSteps || '').trim()
        if (explicitSteps) {
          const n = Number(explicitSteps)
          if (!/^\d+$/.test(explicitSteps) || !DWD_ALLOWED_STEPS.includes(n)) {
            addDwdError('steps', 'DWD 步数', 'DWD（pi-H3 1.5）步数仅支持 2、4 或 8 步')
          }
        } else {
          const inferred = services.engine.dwdAdapterStepCount(version)
          if (!inferred) {
            addDwdError('steps', 'DWD 步数', '无法从 DWD 适配器文件名识别步数，请显式选择 2、4 或 8 步')
          } else if (!DWD_ALLOWED_STEPS.includes(inferred)) {
            addDwdError('steps', 'DWD 步数', 'DWD（pi-H3 1.5）步数仅支持 2、4 或 8 步')
          }
        }
      }

      // Tela skips pruned verification until DiT load; verify adaln_t_table and
      // audio branch from the safetensors header now (and never leave a
      // contradictory confirmRequired entry once we mark the role invalid).
      const ckptPath = version.files && version.files.checkpoint
      const ckRole = results.checkpoint
      if (ckptPath && ckRole && ckRole.state !== 'invalid' && ckRole.state !== 'missing') {
        const ckInfo = await inspectSafetensors(ckptPath)
        if (ckInfo.ok && Array.isArray(ckInfo.tensorKeys)) {
          const keys = ckInfo.tensorKeys
          const hasAdaLnTable = keys.some((k) => k === 'adaln_t_table' || k.endsWith('.adaln_t_table'))
          const hasAudioBranch = keys.some((k) => k === 'audio_patch_proj.weight' || k.endsWith('.audio_patch_proj.weight'))
          const failCheckpoint = (message) => {
            results.checkpoint.state = 'invalid'
            results.checkpoint.message = message
            results.checkpoint.value = path.basename(ckptPath)
            for (let i = confirmRequired.length - 1; i >= 0; i -= 1) {
              if (confirmRequired[i].role === 'checkpoint') confirmRequired.splice(i, 1)
            }
            for (let i = warnings.length - 1; i >= 0; i -= 1) {
              if (warnings[i].role === 'checkpoint') warnings.splice(i, 1)
            }
            addDwdError('checkpoint', ROLE_LABELS.checkpoint, message, ckptPath)
          }
          const modeLabel = version.kind === 'pih3' ? 'pi-H3 1.5（LoRA overlay）' : 'DWD'
          if (!hasAdaLnTable) {
            failCheckpoint(`${modeLabel} 需要剪枝（pruned）H3 主模型：文件缺少 adaln_t_table 张量，非剪枝主模型不能搭配 ${modeLabel}`)
          } else if (!hasAudioBranch) {
            failCheckpoint(`该主模型不含音频分支（不是 H3 音视频主模型），${modeLabel} 仅支持 FL2VA 音视频主模型`)
          }
        }
      }

      // Windowed rendering and DWD are incompatible upstream. Global extraArgs
      // come after --preset in argv, so extraArgs --window-frames overrides the
      // version param (e.g. --window-frames 0 explicitly disables windowing).
      if (version.kind === 'dwd') {
        const extraWin = extraArgsInferenceParams(globalExtraArgs)['window-frames']
        const effWinText = extraWin !== undefined
          ? String(extraWin).trim()
          : String((version.params || {})['window-frames'] || '').trim()
        if (effWinText && Number.isFinite(Number(effWinText)) && Number(effWinText) > 0) {
          addDwdError('window-frames', '窗口化 (window-frames)', 'DWD（pi-H3 1.5）只支持单段渲染，不能与窗口化参数 window-frames 同时使用（请关闭 window-frames 或改用非 DWD 版本）')
        }
      }
    }
    if (pageId === 'remake' || pageId === 'scene' || pageId === 'repaint') {
      if (isIdeogramKind(pageId, version.kind)) {
        // Ideogram 4.6 parameter rules are validated below across all image pages.
      } else {
      const p = version.params || {}
      if (p.knots && !knotsValid(p.knots)) {
        errors.push({ role: 'knots', roleLabel: 'Sigma 值', message: 'Sigma 值格式不对：必须是严格递减、最后一个为 0 的列表（至少 2 项）', path: '' })
      }
      if (p['keyframe-until'] !== undefined && String(p['keyframe-until']).trim() !== ''
        && !(Number.isFinite(Number(p['keyframe-until'])) && Number(p['keyframe-until']) >= 0 && Number(p['keyframe-until']) <= 1)) {
        errors.push({ role: 'keyframe-until', roleLabel: 'keyframe-until', message: 'keyframe-until 必须在 0 到 1 之间', path: '' })
      }
      if (p.megapixels !== undefined && String(p.megapixels).trim() !== ''
        && !(Number.isFinite(Number(p.megapixels)) && Number(p.megapixels) > 0)) {
        errors.push({ role: 'megapixels', roleLabel: 'megapixels', message: 'megapixels 必须是大于 0 的数字', path: '' })
      }
      if (p.audio && !['forced', 'generate', 'none'].includes(String(p.audio).trim())) {
        errors.push({ role: 'audio', roleLabel: 'audio', message: 'audio 仅支持 forced、generate 或 none', path: '' })
      }
      }
    }
    if (isIdeogramKind(pageId, version.kind)) {
      const p = version.params || {}
      const stepsText = String(p.steps === undefined || p.steps === null ? '' : p.steps).trim()
      if (stepsText) {
        const n = Number(stepsText)
        if (!/^\d+$/.test(stepsText) || !Number.isInteger(n) || n < 1 || n > 200) {
          errors.push({ role: 'steps', roleLabel: '步数', message: 'Ideogram 4.6 步数必须是 1 到 200 的整数（默认 12）', path: '' })
        }
      }
      const samplerText = String(p.sampler || '').trim().toLowerCase()
      if (samplerText && samplerText !== 'euler') {
        errors.push({ role: 'sampler', roleLabel: '采样方式', message: 'Ideogram 4.6 仅支持 euler 采样器', path: '' })
      }
      const cfgText = String(p.cfg === undefined || p.cfg === null ? '' : p.cfg).trim()
      if (cfgText && !(Number.isFinite(Number(cfgText)) && Math.abs(Number(cfgText) - 1) < 1e-6)) {
        errors.push({ role: 'cfg', roleLabel: 'CFG', message: 'Ideogram 4.6 是 CFG-free 模型，CFG 必须为 1.0（或留空）', path: '' })
      }
    }
    // Cross-parameter rules run against the effective runtime preset (plus global
    // extraArgs which are appended after --preset), so ignored legacy params from
    // DWD/Pika/latent recipes never produce false positives.
    const extraInference = extraArgsInferenceParams(globalExtraArgs)
    const effectiveParams = Object.assign(
      {},
      presetLinesToParams(services.engine.versionPresetLines(pageId, version)),
      extraInference,
    )
    const sourceParams = Object.assign({}, version.params || {}, extraInference)
    const crossRules = checkInferenceRules({
      pageId,
      kind: version.kind,
      params: effectiveParams,
      rawParams: sourceParams,
      controlnet: (version.files && version.files.controlnet) || '',
    })
    for (const item of crossRules.errors) {
      if (!errors.some((existing) => existing.role === item.role && existing.message === item.message)) {
        errors.push(item)
      }
    }
    const extraArgsCheck = checkExtraArgsAgainstVersion({
      pageId,
      version,
      extraArgs: globalExtraArgs,
      engineOptions: (globalConfig && globalConfig.engineOptions) || null,
      effectiveParams,
      latentMode: version.kind === 'latent' ? (normaliseLatentMode(version.latentMode) || 'split') : '',
      hasControlnet: Boolean(version.files && version.files.controlnet),
      hasRefLora: (version.loras || []).some((item) => item && item.path && String(item.apply || '').toLowerCase() === 'ref'),
    })
    for (const item of extraArgsCheck.errors) {
      // Skip errors that are owned with full detail by validateLatentConfig or checkControlNetCompatibility below.
      if (item.role === 'controlnet' && Boolean(version.files && version.files.controlnet)) continue
      if (item.role === 'window-frames' && version.kind === 'latent'
        && (normaliseLatentMode(version.latentMode) || 'split') === 'split') continue
      if (results[item.role]) {
        results[item.role].state = 'invalid'
        results[item.role].message = results[item.role].message
          ? (results[item.role].message.includes(item.message) ? results[item.role].message : results[item.role].message + '；' + item.message)
          : item.message
      }
      if (!errors.some((existing) => existing.role === item.role && existing.message === item.message)) {
        errors.push(item)
      }
    }
    for (const item of extraArgsCheck.warnings) {
      if (!warnings.some((existing) => existing.role === item.role && existing.message === item.message)) {
        warnings.push(item)
      }
    }
    // Dynamic Plato Key enforcement from safetensors header (catches renamed 2B/4B/8B encoders).
    if (!isIdeogramKind(pageId, version.kind)
      && results.textEncoder && results.textEncoder.isSmallEncoder
      && (!version.files || !String(version.files.platoKey || '').trim())) {
      const msg = '检测到 2B/4B/8B 小型文本编码器（按张量维度识别），必须配置 Plato Key'
      if (!errors.some((e) => e.role === 'platoKey')) {
        if (results.platoKey) {
          results.platoKey.state = 'missing'
          results.platoKey.message = msg
        }
        addMessage(errors, 'platoKey', msg)
      }
    }
    // ControlNet-Union version-level schedule and full v0.6.1 mutex checks.
    const cnPath = String((version.files && version.files.controlnet) || '').trim()
    if (cnPath) {
      const cnSchedule = validateControlNetSchedule(version.controlnetConfig)
      if (!cnSchedule.ok) {
        if (results.controlnet) {
          results.controlnet.state = 'invalid'
          results.controlnet.message = cnSchedule.error
        }
        addMessage(errors, 'controlnet', cnSchedule.error)
      }
      const ckptPath = String((version.files && version.files.checkpoint) || '').trim()
      let isUnprunedCheckpoint = false
      if (ckptPath && existsSync(ckptPath)) {
        const ckInfo = await inspectSafetensors(ckptPath)
        if (ckInfo.ok && Array.isArray(ckInfo.tensorKeys) && ckInfo.tensorKeys.length > 0) {
          isUnprunedCheckpoint = !ckInfo.tensorKeys.some((k) => k === 'adaln_t_table' || k.endsWith('.adaln_t_table'))
        }
      }
      const hasRefLora = (version.loras || []).some((item) => item && item.path && String(item.apply || '').toLowerCase() === 'ref')
      const latentActive = version.kind === 'latent'
      const latentMode = latentActive ? (normaliseLatentMode(version.latentMode) || 'split') : ''
      const globalOpts = (globalConfig && globalConfig.engineOptions) || {}
      const effDitQuant = (services.engine && typeof services.engine.effectiveServeQuantMap === 'function')
        ? (services.engine.effectiveServeQuantMap(pageId, version, globalOpts).dit || '')
        : ((extraInference.quant && /dit=([^,\s]+)/i.exec(extraInference.quant)?.[1])
          || globalOpts.quantDit
          || (effectiveParams.quant && /dit=([^,\s]+)/i.exec(effectiveParams.quant)?.[1])
          || '')
      const cnCompat = checkControlNetCompatibility({
        active: true,
        pageId,
        kind: version.kind,
        ideogram: isIdeogramKind(pageId, version.kind),
        ditQuant: effDitQuant,
        checkpointPath: ckptPath,
        isUnprunedCheckpoint,
        hasRefLora,
        latentActive,
        latentMode,
        params: effectiveParams,
      })
      for (const msg of cnCompat.errors) {
        if (results.controlnet) {
          results.controlnet.state = 'invalid'
          results.controlnet.message = msg
        }
        if (!errors.some((existing) => existing.role === 'controlnet' && existing.message === msg)) {
          addMessage(errors, 'controlnet', msg)
        }
      }
      for (const msg of cnCompat.warnings) {
        addMessage(warnings, 'controlnet', msg)
      }
    }
    const refmodCheck = validateRefModList(version.refmods, { isIdeogram: isIdeogramKind(pageId, version.kind) })
    for (const msg of refmodCheck.errors) {
      errors.push({ role: 'refmod', roleLabel: 'RefMod', message: msg, path: '' })
    }
    const dialCheck = validateDialList(version.dials, { isIdeogram: isIdeogramKind(pageId, version.kind) })
    for (const msg of dialCheck.errors) {
      errors.push({ role: 'dial', roleLabel: 'Dials', message: msg, path: '' })
    }
    // Upscaler and its VAE are a pair; a mismatch would only fail after model
    // loading, so catch it before the engine is allowed to start.
    if (pageId === 'upscale') {
      const upPath = results.upscaler && results.upscaler.path ? results.upscaler.path : ''
      const vaePath = results.upscalerVae && results.upscalerVae.path ? results.upscalerVae.path : ''
      const up = upPath ? path.basename(upPath).toLowerCase() : ''
      const vae = vaePath ? path.basename(vaePath).toLowerCase() : ''
      const upFamily = services.upscale.upscaleFamilyOf(version.kind, version.name, up, vae)
      if (up && vae) {
        const upScale = services.upscale.upscaleScaleDetected(up)
        const vaeScale = services.upscale.upscaleScaleDetected(vae)
        // SeedVR2 filenames often do not carry an x2 marker.  Only reject a
        // mismatch when both files explicitly advertise a different factor.
        if (upScale && vaeScale && upScale !== vaeScale) {
          const message = '超分模型和超分 VAE 的倍率不一致（例如 x2 配 x4）'
          results.upscaler.state = 'invalid'
          results.upscaler.message = message
          addMessage(errors, 'upscaler', message)
        }
      }
      if (upFamily === 'relayvsr' && (upPath || vaePath)) {
        const upInfo = upPath && existsSync(upPath) ? await inspectSafetensors(upPath) : null
        const vaeInfo = vaePath && existsSync(vaePath) ? await inspectSafetensors(vaePath) : null
        const ditFactor = upInfo && upInfo.ok ? parseRelayVsrMetaFactor(upInfo.metadata) : 0
        const vaeFactor = vaeInfo && vaeInfo.ok ? parseRelayVsrMetaFactor(vaeInfo.metadata) : 0
        if (ditFactor || vaeFactor) {
          const check = validateUpscaleModifiers('relayvsr', { scale: ditFactor || vaeFactor || 2 }, {
            ditFactor,
            vaeFactor,
            isPreQuantInt8: isPreQuantInt8Filename(upPath),
          })
          if (!check.ok) {
            for (const msg of check.errors) {
              if (!errors.some((item) => item.message === msg)) {
                results.upscaler.state = 'invalid'
                results.upscaler.message = msg
                for (const targetList of [confirmRequired, warnings]) {
                  for (let i = targetList.length - 1; i >= 0; i -= 1) {
                    if (targetList[i].role === 'upscaler') targetList.splice(i, 1)
                  }
                }
                addMessage(errors, 'upscaler', msg)
              }
            }
          }
        }
      }
    }
    const loras = []
    let loraGroupInvalid = false
    if (pageUsesLoras(pageId)) {
      let prequantized = services.engine.prequantizedCheckpointLabel(version.files && version.files.checkpoint)
      const ckptHeaderVariant = results.checkpoint && results.checkpoint._variant
      if (!prequantized && ckptHeaderVariant) {
        if (ckptHeaderVariant.ditQuant === 'int4') prequantized = 'INT4/W4A8'
        else if (ckptHeaderVariant.ditQuant === 'nvfp4') prequantized = 'NVFP4'
      }
      const activeLoras = (version.loras || []).filter((item) => item && item.path)
      const refLoraCount = activeLoras
        .filter((item) => String(item.apply || '').toLowerCase() === 'ref').length
      const basisFlags = []
      const overlayFlags = []
      let ckptHasPdd = Boolean(ckptHeaderVariant && ckptHeaderVariant.hasPdd)
      let ckptHasBasis = Boolean(ckptHeaderVariant && ckptHeaderVariant.hasBasis)
      const ckptPathForHead = version.files && version.files.checkpoint
      if (ckptPathForHead && !ckptHeaderVariant && !isRemoteModelUrl(ckptPathForHead) && !isIdeogramKind(pageId, version.kind)) {
        if (isFastH3File(ckptPathForHead)) ckptHasPdd = true
        const ckHeadInfo = await inspectSafetensors(ckptPathForHead)
        if (ckHeadInfo.ok) {
          if (hasH3BasisTensorKeys(ckHeadInfo.tensorKeys)) ckptHasBasis = true
          if (!ckptHasPdd && ckHeadInfo.metadata && typeof ckHeadInfo.metadata.config === 'string') {
            try {
              const rawCfg = JSON.parse(ckHeadInfo.metadata.config)
              const cfgNode = rawCfg && typeof rawCfg.transformer === 'object' && rawCfg.transformer
                ? rawCfg.transformer
                : rawCfg
              if (Number(cfgNode.pdd_steps) > 1 || (Array.isArray(cfgNode.pdd_sigmas) && cfgNode.pdd_sigmas.length >= 3)) {
                ckptHasPdd = true
              }
            } catch { /* ignore non-JSON metadata config */ }
          }
        }
      }
      for (const item of activeLoras) {
        const file = item.path
        const result = {
          role: 'lora', path: file, name: path.basename(file),
          strength: item.strength, apply: item.apply,
        }
        let itemErrors = []
        let isBasis = false
        let isOverlay = false
        if (isRemoteModelUrl(file)) {
          const parsedUrl = parseRemoteModelUrl(file)
          if (!parsedUrl.ok) {
            result.state = 'invalid'
            result.message = parsedUrl.error || REMOTE_MODEL_MESSAGES.badUrl
          } else {
            result.state = 'ok'
            result.remote = true
            result.warning = REMOTE_MODEL_MESSAGES.serveHint
            addMessage(warnings, 'lora', result.warning + '：' + (parsedUrl.label || file))
            itemErrors = checkLoraItemRules({
              pageId,
              kind: version.kind,
              apply: item.apply,
              strength: item.strength,
              prequantized,
              tensorKeys: null,
              loraDownFactors: null,
              refLoraCount,
            }).errors
          }
        } else if (!assertAbsoluteModelFile(file)) {
          result.state = 'invalid'; result.message = 'LoRA 必须使用绝对路径：' + file
        } else {
          const info = await inspectSafetensors(file)
          if (!info.ok) {
            result.state = 'invalid'; result.message = info.message || 'LoRA 文件无法读取'
          } else {
            result.state = 'ok'
            if (/dwd/i.test(path.basename(file))) {
              result.warning = '这个文件看起来像 DWD Adapter，不要把它当普通 LoRA 使用'
              addMessage(warnings, 'lora', result.warning + '：' + path.basename(file))
            }
            isBasis = hasH3BasisTensorKeys(info.tensorKeys)
            isOverlay = hasH3DitOverlayTensorKeys(info.tensorKeys)
            itemErrors = checkLoraItemRules({
              pageId,
              kind: version.kind,
              apply: item.apply,
              strength: item.strength,
              prequantized,
              tensorKeys: info.tensorKeys,
              loraDownFactors: info.loraDownFactors,
              refLoraCount,
            }).errors
          }
        }
        if (pageId === 'fl' && version.kind === 'pih3' && String(item.apply || 'fold').toLowerCase() !== 'fold' && !isOverlay) {
          itemErrors.push('pi-H3 1.5（LoRA overlay）要求应用方式为 fold（需 INT8/BF16 主模型）')
        }
        basisFlags.push(isBasis)
        overlayFlags.push(isOverlay)
        if (itemErrors.length) {
          result.state = 'invalid'
          result.messages = itemErrors
          result.message = itemErrors.join('；')
        }
        loras.push(result)
        if (itemErrors.length) {
          // Keep one entry per error so UI prefix rules translate each message cleanly.
          for (const itemError of itemErrors) addMessage(errors, 'lora', itemError + '：' + path.basename(file))
        } else if (result.state !== 'ok') {
          addMessage(errors, 'lora', (result.message || 'LoRA 无效') + '：' + path.basename(file))
        }
      }
      const groupRules = checkLoraGroupRules({
        pageId,
        kind: version.kind,
        loras: activeLoras,
        params: version.params || {},
      })
      for (const item of groupRules.errors) {
        if (!errors.some((existing) => existing.role === item.role && existing.message === item.message)) {
          errors.push(item)
        }
      }
      if (!isIdeogramKind(pageId, version.kind)) {
        const headRules = checkHeadCompatibilityRules({
          loras: activeLoras,
          basisFlags,
          overlayFlags,
          hasDwdAdapter: Boolean(pageId === 'fl' && version.kind === 'dwd' && version.files && version.files.dwdAdapter),
          checkpointHasPdd: ckptHasPdd,
          checkpointHasBasis: ckptHasBasis,
          dwdAdapterPath: (version.files && version.files.dwdAdapter) || '',
        })
        for (const item of headRules.errors) {
          if (!errors.some((existing) => existing.role === item.role && existing.message === item.message)) {
            errors.push(item)
          }
        }
        if (headRules.errors.length) loraGroupInvalid = true
      }
      if (groupRules.errors.length) loraGroupInvalid = true
    }
    let loraOk = !loraGroupInvalid && loras.every((item) => item.state === 'ok')
    const needsPikaLora = version.kind === 'pika'
      || (version.kind === 'latent' && services.engine.normaliseLatentRecipe(version.latentRecipe) === 'pika')
    if ((pageId === 'fl' || pageId === 'ref') && needsPikaLora
      && !services.engine.versionHasPikaLora(version)) {
      loraOk = false
      errors.push({
        role: 'pikaLora',
        roleLabel: 'Pika LoRA',
        message: (version.kind === 'pika' ? 'Pika H3' : 'Pika 二采')
          + ' 需要至少一个 Pika LoRA（文件名需要包含 Pika）',
        path: '',
      })
    }
    if ((pageId === 'fl' || pageId === 'ref') && version.kind === 'anyflow2'
      && !(version.loras || []).some((item) => item && item.path && isAnyFlow2File(item.path))) {
      loraOk = false
      errors.push({
        role: 'lora',
        roleLabel: 'LoRA',
        message: 'AnyFlow 2.0 需要挂载对应的 AnyFlow 2.0 LoRA（文件名含 anyflow）',
        path: '',
      })
    }
    if (pageId === 'fl' && version.kind === 'lightx2v'
      && !(version.loras || []).some((item) => item && item.path && isLightX2VFile(item.path))) {
      loraOk = false
      errors.push({
        role: 'lora',
        roleLabel: 'LoRA',
        message: 'LightX2V 8步 需要挂载对应的 LightX2V 8步 LoRA（文件名含 lightx2v）',
        path: '',
      })
    }
    if (pageId === 'fl' && version.kind === 'pih3'
      && !(version.loras || []).some((item) => item && item.path && isPiH3OverlayFile(item.path))) {
      loraOk = false
      errors.push({
        role: 'lora',
        roleLabel: 'LoRA',
        message: 'pi-H3 1.5（LoRA overlay）需要挂载对应的 pi-H3 overlay 权重',
        path: '',
      })
    }
    const ckptVariant = (results.checkpoint && results.checkpoint._variant) || null
    const textVariant = (results.textEncoder && results.textEncoder._variant) || null
    // Strip internal _variant payload before returning validation JSON.
    for (const r of Object.values(results)) {
      if (r && Object.prototype.hasOwnProperty.call(r, '_variant')) delete r._variant
    }
    const sys = await services.telemetry.sampleSystem()
    const gpuProfile = classifyGpuProfile(sys)
    // Variant-level GPU / quantText enforcement (catches renamed NVFP4 or mismatched W4A8/INT8 encoders).
    if (ckptVariant && ckptVariant.ditQuant === 'nvfp4' && gpuProfile && gpuProfile.supportsNvfp4 === false) {
      const gpuDesc = gpuProfile.gpuName || gpuProfile.arch || '当前显卡'
      const msg = `${gpuDesc} 不支持 NVFP4 主模型（按文件头张量识别，仅 Blackwell 可运行）；请改选 INT8 或 INT4/W4A8`
      if (results.checkpoint && results.checkpoint.state !== 'invalid') {
        results.checkpoint.state = 'invalid'
        results.checkpoint.message = msg
        if (!errors.some((e) => e.role === 'checkpoint' && e.message === msg)) addMessage(errors, 'checkpoint', msg)
      }
    }
    if (textVariant && textVariant.family === 'qwen3vl' && textVariant.encoderQuant) {
      const eq = textVariant.encoderQuant
      const qt = String(version.quantText || '').trim().toLowerCase()
      const isNvfp4Enc = eq === 'native_nvfp4' || eq === 'comfy_nvfp4'
      if (isNvfp4Enc && gpuProfile && gpuProfile.supportsNvfp4 === false) {
        const gpuDesc = gpuProfile.gpuName || gpuProfile.arch || '当前显卡'
        const msg = `${gpuDesc} 不支持 NVFP4 文本编码器（按文件头张量识别，仅 Blackwell 可运行）；请改选 INT8 或 INT4/W4A8`
        if (results.textEncoder && results.textEncoder.state !== 'invalid') {
          results.textEncoder.state = 'invalid'
          results.textEncoder.message = msg
          if (!errors.some((e) => e.role === 'textEncoder' && e.message === msg)) addMessage(errors, 'textEncoder', msg)
        }
      } else if ((qt === 'int4' || qt === 'w4a8') && (eq === 'int8' || eq === 'bf16')) {
        const msg = `text=${qt} 需要预烘焙 W4A8 INT4 编码器，但文件头检测到为 ${eq.toUpperCase()}；如需在线压缩请改用 text=w4a16`
        if (results.textEncoder && results.textEncoder.state !== 'invalid') {
          results.textEncoder.state = 'invalid'
          results.textEncoder.message = msg
          if (!errors.some((e) => e.role === 'textEncoder' && e.message === msg)) addMessage(errors, 'textEncoder', msg)
        }
      } else if (isNvfp4Enc && qt && !['auto', 'nvfp4', 'nvfp4a8'].includes(qt)) {
        const msg = `文件头检测到 NVFP4 编码器，与 text=${qt} 不匹配；请设为 auto、nvfp4 或 nvfp4a8`
        if (results.textEncoder && results.textEncoder.state !== 'invalid') {
          results.textEncoder.state = 'invalid'
          results.textEncoder.message = msg
          if (!errors.some((e) => e.role === 'textEncoder' && e.message === msg)) addMessage(errors, 'textEncoder', msg)
        }
      }
    }
    const compat = analyzeVersionCompatibility(pageId, version, gpuProfile)
    for (const item of compat.errors) {
      const existing = results[item.role]
      if (existing && (existing.state === 'missing' || existing.state === 'invalid')) continue
      if (existing) {
        if (existing.state === 'confirm') {
          for (let i = confirmRequired.length - 1; i >= 0; i -= 1) {
            if (confirmRequired[i].role === item.role) confirmRequired.splice(i, 1)
          }
        }
        results[item.role].state = 'invalid'
        results[item.role].message = item.message
      }
      if (!errors.some((e) => e.role === item.role && e.message === item.message)) errors.push(item)
    }
    for (const item of compat.warnings) {
      const existing = results[item.role]
      if (existing && (existing.state === 'missing' || existing.state === 'invalid')) continue
      if (existing && existing.state === 'ok' && !existing.warning) {
        results[item.role].warning = item.message
      }
      warnings.push(item)
    }
    // Never leave contradictory confirmRequired entries for roles that became invalid.
    for (let i = confirmRequired.length - 1; i >= 0; i -= 1) {
      const role = confirmRequired[i].role
      if ((results[role] && results[role].state === 'invalid') || errors.some((e) => e.role === role)) {
        confirmRequired.splice(i, 1)
      }
    }
    const visibleRoleResults = visible.map((role) => results[role] || roleResultBase(role, '', required.has(role)))
    const visibleOk = visibleRoleResults.every((item) => item.state === 'ok' || item.state === 'empty') && loraOk
    const migrationPending = Boolean(version.migrationPending)
    const ok = errors.length === 0 && confirmRequired.length === 0 && !migrationPending
    return {
      pageId,
      versionId: version.id,
      kind: version.kind,
      requiredRoles: [...required],
      visibleRoles: visible,
      results,
      loras,
      loraOk,
      supportsRefLora: supportsRefLora(pageId, version.kind),
      errors,
      warnings,
      confirmRequired,
      migrationPending,
      combo: compat.combo,
      visibleOk,
      ok,
    }
  }

  function loraSummary(version) {
    const rows = (version.loras || []).filter((item) => item && item.path)
    if (!rows.length) return { value: '无', state: 'empty', title: '' }
    const first = path.basename(rows[0].path)
    if (rows.length === 1) {
      return {
        value: first,
        state: 'ok',
        title: rows[0].path,
      }
    }
    return {
      value: first + ' +' + (rows.length - 1),
      state: 'ok',
      title: rows.map((item) => item.path + ' · ' + item.strength + ' · ' + item.apply).join('\n'),
    }
  }

  function summaryFieldsFor(pageId, version, validation) {
    const fields = []
    fields.push({
      label: '模型版本',
      value: version.name,
      title: PAGE_DEFS[pageId].label + ' · ' + (PAGE_DEFS[pageId].kinds.find((item) => item.id === version.kind) || {}).label,
      state: version.migrationPending ? 'warning' : 'ok',
      role: '__version',
    })
    if (pageId === 'upscale') {
      fields.push({ label: ROLE_LABELS.upscaler, value: validation.results.upscaler?.value || '无', title: validation.results.upscaler?.title || '', state: validation.results.upscaler?.state || 'empty', role: 'upscaler' })
      fields.push({ label: ROLE_LABELS.upscalerVae, value: validation.results.upscalerVae?.value || '无', title: validation.results.upscalerVae?.title || '', state: validation.results.upscalerVae?.state || 'empty', role: 'upscalerVae' })
      while (fields.length < 6) fields.push({ label: '', value: '', title: '', state: 'empty', role: null, pad: true })
      return fields
    }
    if (pageId === 'image' || pageId === 'imgedit' || pageId === 'repaint') {
      const ideogram = isIdeogramKind(pageId, version.kind)
      const isRef2vaStill = (pageId === 'image' || pageId === 'imgedit') && version.kind === 'ref2va'
      const summaryRoles = isRef2vaStill
        ? ['checkpoint', 'textEncoder', 'videoVae']
        : (!ideogram && (pageId === 'imgedit' || pageId === 'repaint')
          ? ['checkpoint', 'textEncoder', 'imageVae', 'videoVae']
          : ['checkpoint', 'textEncoder', 'imageVae'])
      for (const role of summaryRoles) {
        const result = validation.results[role] || { state: 'empty', value: '无', title: '' }
        fields.push({
          label: (ideogram && role === 'imageVae') ? 'VAE（Flux.2）' : ROLE_LABELS[role],
          value: result.value || '无',
          title: result.title || '',
          state: result.state,
          role,
        })
      }
      const lora = loraSummary(version)
      let loraState = lora.state
      if (lora.state !== 'empty' && !validation.loraOk) loraState = 'invalid'
      fields.push({ label: 'LoRA', value: lora.value, title: lora.title, state: loraState, role: 'lora' })
      while (fields.length < 6) fields.push({ label: '', value: '', title: '', state: 'empty', role: null, pad: true })
      return fields
    }
    const videoRoles = version.kind === 'dwd'
      ? ['checkpoint', 'textEncoder', 'dwdAdapter', 'audioVae']
      : (version.kind === 'latent'
        ? ['checkpoint', 'textEncoder', 'videoVae', 'latentUpscaler']
        : ['checkpoint', 'textEncoder', 'videoVae', 'audioVae'])
    for (const role of videoRoles) {
      const result = validation.results[role] || { state: 'empty', value: '无', title: '' }
      fields.push({
        label: ROLE_LABELS[role],
        value: result.value || '无',
        title: result.title || '',
        state: result.state,
        role,
      })
    }
    const lora = loraSummary(version)
    let loraState = lora.state
    if (lora.state !== 'empty' && !validation.loraOk) loraState = 'invalid'
    fields.push({ label: 'LoRA', value: lora.value, title: lora.title, state: loraState, role: 'lora' })
    while (fields.length < 6) fields.push({ label: '', value: '', title: '', state: 'empty', role: null, pad: true })
    return fields.slice(0, 6)
  }

  function publicVersion(version) {
    const copy = JSON.parse(JSON.stringify(version))
    return copy
  }

  async function modelPageSnapshot(config, pageId) {
    const page = pageConfigFor(config, pageId)
    const version = pageVersionFor(config, pageId, page && page.activeVersionId)
    if (!page || !version) {
      return {
        pageId,
        label: PAGE_DEFS[pageId].label,
        activeVersionId: '',
        versions: page ? page.versions.map((item) => ({
          id: item.id, name: item.name, kind: item.kind,
          migrationPending: Boolean(item.migrationPending),
        })) : [],
        summary: {
          versionId: '',
          versionName: '',
          kind: '',
          latentSteps: null,
          latentMode: '',
          fingerprint: '',
          migrationPending: false,
          visibleOk: false,
          ok: false,
          fields: [],
        },
      }
    }
    const validation = await validateVersion(pageId, version)
    return {
      pageId,
      label: PAGE_DEFS[pageId].label,
      activeVersionId: version.id,
      versions: page.versions.map((item) => ({
        id: item.id, name: item.name, kind: item.kind,
        migrationPending: Boolean(item.migrationPending),
      })),
      summary: {
        versionId: version.id,
          versionName: version.name,
          kind: version.kind,
          latentSteps: version.kind === 'latent' ? services.engine.latentStepCount(version) : null,
          latentMode: version.kind === 'latent' ? (normaliseLatentMode(version.latentMode) || 'split') : '',
          fingerprint: services.engine.versionFingerprint(pageId, version),
        migrationPending: validation.migrationPending,
        visibleOk: validation.visibleOk,
        ok: validation.ok,
        fields: summaryFieldsFor(pageId, version, validation),
      },
    }
  }

  async function modelPagesSnapshot() {
    const config = await services.configStore.readConfig()
    const pages = {}
    for (const pageId of PAGE_IDS) pages[pageId] = await modelPageSnapshot(config, pageId)
    return pages
  }

  function classifyCandidate(role, file) {
    const name = path.basename(file).toLowerCase()
    if (role === 'checkpoint') {
      if (/vae|qwen3|text.encoder|dwd|relay[_-]?vsr|seedvr|upscaler|lora/i.test(name)) return false
      if (/seedvr|esrgan/i.test(name)) return false
      return /fl2va|ref2va|viggle|h3[_-]?image|ideogram|fasth3|anyflow|minimax|turbo|singularity|pruned|int4|nvfp4|int8|bf16/i.test(name)
    }
    if (role === 'textEncoder') return /qwen3[_-]?vl|qwen3vl|text[_-]?encoder/i.test(name)
        if (role === 'videoVae') return /video[_-]?vae|minimax_h3_video_vae|h3_video_vae/i.test(name)
        if (role === 'audioVae') return /audio[_-]?vae|minimax_h3_audio_vae|h3_audio_vae/i.test(name)
    if (role === 'imageVae') return (/image[_-]?vae|h3[_-]?image[_-]?vae|flux2[_-]?vae/i.test(name)) && !/video[_-]?vae|audio[_-]?vae/i.test(name)
    if (role === 'dwdAdapter') return /dwd/i.test(name) && /adapter|pi[_-]?h3/i.test(name)
    if (role === 'latentUpscaler') return /latent[_-]?upscaler/i.test(name) && /\.safetensors$/i.test(name)
    if (role === 'upscalerVae') {
      if (/(relayvsr|relay[_-]?vsr|seedvr2?).*vae|flash[_-]?vae/i.test(name)) return true
      return /^ema[_-]?vae/i.test(name) && services.upscale.isSeedvrParentDir(file)
    }
    if (role === 'upscaler') return /relayvsr|relay[_-]?vsr|seedvr|upscal|esrgan/i.test(name) && !/vae|latent[_-]?upscaler/i.test(name)
    if (role === 'platoKey') return isPlatoKeyFile(file) && /\.safetensors$/i.test(name)
    if (role === 'controlnet') return isControlNetFileName(file) && /\.safetensors$/i.test(name)
    if (role === 'lora') return /\.safetensors$/i.test(name) && !/dwd/i.test(name) && !/plato/i.test(name) && !isControlNetFileName(file)
    return false
  }

  function resolveHfCacheRoots() {
    const rawHub = process.env.HF_HUB_CACHE
    const rawHome = process.env.HF_HOME
    const isOff = (v) => v !== undefined && /^(off|none|0|false)$/i.test(String(v).trim())
    if (isOff(rawHub) || isOff(rawHome)) return []
    const candidates = []
    if (rawHub && String(rawHub).trim()) candidates.push(String(rawHub).trim())
    if (rawHome && String(rawHome).trim()) candidates.push(path.join(String(rawHome).trim(), 'hub'))
    if (process.env.XDG_CACHE_HOME && String(process.env.XDG_CACHE_HOME).trim()) {
      candidates.push(path.join(String(process.env.XDG_CACHE_HOME).trim(), 'huggingface', 'hub'))
    }
    candidates.push(path.join(os.homedir(), '.cache', 'huggingface', 'hub'))
    const unique = []
    const seen = new Set()
    for (const dir of candidates) {
      const resolved = path.resolve(dir)
      const key = resolved.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      if (existsSync(resolved)) unique.push(resolved)
    }
    return unique
  }

  async function walkHfSnapshotFiles(hfRoot, out, seenReal, limit = 1200) {
    let entries = []
    try { entries = await fsp.readdir(hfRoot, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (out.length >= limit) return
      if (!entry.isDirectory() || !entry.name.startsWith('models--')) continue
      const snapParent = path.join(hfRoot, entry.name, 'snapshots')
      let revs = []
      try { revs = await fsp.readdir(snapParent, { withFileTypes: true }) } catch { continue }
      for (const rev of revs) {
        if (out.length >= limit) return
        if (!rev.isDirectory()) continue
        const snapDir = path.join(snapParent, rev.name)
        const files = []
        await walkSafetensors(snapDir, files, 0, Math.max(0, limit - out.length), true)
        for (const file of files) {
          let real = file
          try { real = await fsp.realpath(file) } catch { continue } // skip broken symlink
          const rk = real.toLowerCase()
          if (seenReal.has(rk)) continue
          seenReal.add(rk)
          out.push(file)
        }
      }
    }
  }

  async function scanModelCandidates() {
    const config = await services.configStore.readConfig()
    const roots = [...new Set([paths.models, paths.comfy, config.modelsDir, config.comfyDir].filter(Boolean))]
    const hfRoots = resolveHfCacheRoots()
    const cacheKey = roots.join('|').toLowerCase() + '::hf::' + hfRoots.join('|').toLowerCase()
    if (modelCandidateCache.value && modelCandidateCache.key === cacheKey && Date.now() - modelCandidateCache.at < 30000) {
      return modelCandidateCache.value
    }
    if (modelCandidatePromise) return modelCandidatePromise
    modelCandidatePromise = (async () => {
      const out = {}
      for (const role of CANDIDATE_ROLES) out[role] = []
      const seenByRole = new Map()
      const add = (role, file, source = '') => {
        if (!classifyCandidate(role, file)) return
        const key = path.resolve(file).toLowerCase()
        if (!seenByRole.has(role)) seenByRole.set(role, new Set())
        if (seenByRole.get(role).has(key)) return
        seenByRole.get(role).add(key)
        const row = {
          name: path.basename(file),
          path: file,
          bytes: 0,
        }
        if (source) row.source = source
        out[role].push(row)
      }
          const subdirs = {
            checkpoint: ['diffusion_models'],
            textEncoder: ['text_encoders'],
            videoVae: ['vae'],
            audioVae: ['vae'],
            imageVae: ['vae'],
        dwdAdapter: ['loras', 'model_patches'],
        latentUpscaler: ['latent_upscale_models'],
        platoKey: ['plato_keys'],
        controlnet: ['model_patches'],
        upscalerVae: ['vae', 'SEEDVR2', 'upscale_models', 'diffusion_models'],
        upscaler: ['upscale_models', 'SEEDVR2', 'diffusion_models'],
        lora: ['loras'],
      }
      for (const root of roots) {
        const walked = new Map()
        for (const role of CANDIDATE_ROLES) {
          for (const sub of subdirs[role]) {
            const dir = path.join(root, sub)
            const walkKey = path.resolve(dir).toLowerCase()
            let files = walked.get(walkKey)
            if (!files) {
              files = []
              await walkSafetensors(dir, files)
              walked.set(walkKey, files)
            }
            for (const file of files) add(role, file)
          }
        }
        // TaoMate-RefVSR weights often omit "latent_upscaler" in their filename
        // (e.g. upsampler.safetensors) and are identified by spatial_residual tensors.
        const latentDir = path.join(root, LATENT_UPSCALER_FOLDER)
        const latentFiles = walked.get(path.resolve(latentDir).toLowerCase()) || []
        for (const file of latentFiles) {
          if (classifyCandidate('latentUpscaler', file)) continue
          const key = path.resolve(file).toLowerCase()
          if (!seenByRole.has('latentUpscaler')) seenByRole.set('latentUpscaler', new Set())
          if (seenByRole.get('latentUpscaler').has(key)) continue
          const info = await inspectSafetensors(file)
          if (info.ok && hasSpatialResidualTensorKeys(info.tensorKeys)) {
            seenByRole.get('latentUpscaler').add(key)
            out.latentUpscaler.push({
              name: path.basename(file),
              path: file,
              bytes: info.size || 0,
              isRefVsr: true,
            })
          }
        }
        // ControlNet-Union weights may be renamed; detect via official tensor keys.
        const patchesDir = path.join(root, 'model_patches')
        const patchFiles = walked.get(path.resolve(patchesDir).toLowerCase()) || []
        for (const file of patchFiles) {
          if (classifyCandidate('controlnet', file)) continue
          const key = path.resolve(file).toLowerCase()
          if (!seenByRole.has('controlnet')) seenByRole.set('controlnet', new Set())
          if (seenByRole.get('controlnet').has(key)) continue
          const info = await inspectSafetensors(file)
          if (info.ok && hasControlNetTensorKeys(info.tensorKeys)) {
            seenByRole.get('controlnet').add(key)
            out.controlnet.push({
              name: path.basename(file),
              path: file,
              bytes: info.size || 0,
            })
          }
        }
      }
      // Read-only HuggingFace Hub cache fallback (mirrors Tela v0.6.1 root order).
      const hfSeenReal = new Set()
      for (const hfRoot of hfRoots) {
        const hfFiles = []
        await walkHfSnapshotFiles(hfRoot, hfFiles, hfSeenReal)
        for (const file of hfFiles) {
          for (const role of CANDIDATE_ROLES) add(role, file, 'hf')
        }
      }
      for (const role of CANDIDATE_ROLES) {
        for (const row of out[role]) {
          try { row.bytes = (await fsp.stat(row.path)).size } catch { /* keep 0 */ }
        }
        out[role].sort((a, b) => a.name.localeCompare(b.name))
      }
      modelCandidateCache = { at: Date.now(), key: cacheKey, value: out }
      return out
    })().finally(() => { modelCandidatePromise = null })
    return modelCandidatePromise
  }

  async function rescanModelCandidates() {
    if (modelCandidatePromise) await modelCandidatePromise.catch(() => undefined)
    modelCandidateCache = { at: 0, key: '', value: null }
    return scanModelCandidates()
  }

  function modelConfigDefaults() {
    const defaults = {}
    for (const pageId of PAGE_IDS) {
      defaults[pageId] = {}
      for (const kind of PAGE_DEFS[pageId].kinds) {
        defaults[pageId][kind.id] = {
          name: defaultVersionName(pageId, kind.id),
          params: defaultParamsFor(pageId, kind.id),
        }
      }
    }
    return defaults
  }

  async function modelConfigPayload(pageId) {
    const config = await services.configStore.readConfig()
    const rawPage = config && config.pageConfigs ? config.pageConfigs[pageId] : null
    const page = rawPage && Array.isArray(rawPage.versions) ? rawPage : null
    const [candidates, sys] = await Promise.all([scanModelCandidates(), services.telemetry.sampleSystem()])
    const gpuProfile = classifyGpuProfile(sys)
    const versions = []
    for (const version of (page ? page.versions : [])) {
      const validation = await validateVersion(pageId, version)
      versions.push(Object.assign(publicVersion(version), { validation }))
    }
    const recommendedStacksByKind = {}
    const rankedCandidatesByKind = {}
    for (const kind of PAGE_DEFS[pageId].kinds) {
      recommendedStacksByKind[kind.id] = buildRecommendedStacks(pageId, kind.id, candidates, gpuProfile)
      const kindTargetTier = isIdeogramKind(pageId, kind.id) ? 'int8' : gpuProfile.recommendedTier
      rankedCandidatesByKind[kind.id] = rankCandidatesForPage(pageId, kind.id, candidates, {
        targetTier: kindTargetTier,
        gpu: gpuProfile,
      })
    }
    return {
      pageId,
      label: PAGE_DEFS[pageId].label,
      pipeline: PAGE_DEFS[pageId].pipeline,
      kinds: PAGE_DEFS[pageId].kinds,
      activeVersionId: page && page.activeVersionId || '',
      versions,
      defaults: modelConfigDefaults()[pageId],
      candidates,
      rankedCandidatesByKind,
      recommendedStacksByKind,
      gpuProfile,
      discovery: (engine.child || engine.adopted)
        ? {
            servedModels: (engine.session && Array.isArray(engine.session.servedModels)) ? engine.session.servedModels : [],
            unknownFamilies: (engine.session && Array.isArray(engine.session.unknownFamilies)) ? engine.session.unknownFamilies : [],
            servedModelsAt: (engine.session && engine.session.servedModelsAt) || 0,
          }
        : { servedModels: [], unknownFamilies: [], servedModelsAt: 0 },
      scanDirs: { tela: paths.models || '', comfy: paths.comfy || '', hf: resolveHfCacheRoots()[0] || '' },
    }
  }

  function confirmationForRole(role, file, info) {
    return {
      path: file,
      size: info.size,
      mtimeMs: info.mtimeMs,
      at: Date.now(),
      role,
    }
  }

  async function saveModelVersionUnlocked(pageId, body, options = {}) {
    const config = await services.configStore.readConfigForWrite()
    const page = config && config.pageConfigs ? config.pageConfigs[pageId] : null
    if (!page || !Array.isArray(page.versions)) {
      throw Object.assign(new Error('未知功能：' + pageId), { status: 400 })
    }
    const raw = body && body.version && typeof body.version === 'object' ? body.version : {}
    const previousId = String(raw.id || '').trim()
    const previous = previousId ? page.versions.find((item) => item.id === previousId) || null : null
    const wantedName = String(raw.name || '').trim()
    if (!wantedName) {
      throw Object.assign(new Error('请填写模型版本名称'), { status: 400 })
    }
    if (page.versions.some((item) => item.id !== previousId
      && String(item.name || '').trim().toLowerCase() === wantedName.toLowerCase())) {
      throw Object.assign(new Error('同一功能下的模型版本名称不能重复：' + wantedName), { status: 400 })
    }
    if (hasActiveWork()) {
      if (body && body.activate) {
        throw Object.assign(new Error('当前有任务正在运行，完成后再切换模型版本'), { status: 409 })
      }
      if (previous && page.activeVersionId === previous.id) {
        throw Object.assign(new Error('当前有任务正在运行，完成后再修改当前使用的模型版本'), { status: 409 })
      }
    }
    const next = normaliseVersion(pageId, raw)
    // Validate raw ecology fields before normaliseVersion defaults/strips invalid inputs.
    if (['fl', 'ref'].includes(pageId) && raw.controlnetConfig && typeof raw.controlnetConfig === 'object') {
      const rawCnCheck = validateControlNetSchedule(raw.controlnetConfig)
      if (!rawCnCheck.ok) {
        throw Object.assign(new Error(rawCnCheck.error), { status: 400 })
      }
    }
    if (isIdeogramKind(pageId, next.kind)) {
      const rawRmCheck = validateRefModList(raw.refmods, { isIdeogram: true })
      if (!rawRmCheck.ok) {
        throw Object.assign(new Error(rawRmCheck.errors.join('；')), { status: 400 })
      }
      const rawDlCheck = validateDialList(raw.dials, { isIdeogram: true })
      if (!rawDlCheck.ok) {
        throw Object.assign(new Error(rawDlCheck.errors.join('；')), { status: 400 })
      }
    }
    if ((pageId === 'fl' || pageId === 'ref') && next.kind === 'standard'
      && !Object.prototype.hasOwnProperty.call(raw, 'scheduleMode')) {
      throw Object.assign(new Error('请选择调度方案：按步数或手动 Sigma'), { status: 400 })
    }
    if (next.kind === 'latent' && !Object.prototype.hasOwnProperty.call(raw, 'latentRecipe')) {
      throw Object.assign(new Error('请选择二采配方：Pika 二采 或 其他 H3 二采'), { status: 400 })
    }
    if (next.kind === 'latent' && services.engine.normaliseLatentRecipe(next.latentRecipe) !== 'pika'
      && !Object.prototype.hasOwnProperty.call(raw, 'latentPlan')) {
      // Existing legacy configs are converted once on startup by normaliseVersion.
      // A save request, however, must explicitly choose the new step plan.
      throw Object.assign(new Error('请选择二采总步数方案：6步二采、8步二采，或自定义步数'), { status: 400 })
    }
    if (previous) next.id = previous.id
    if (!previous && raw.id) next.id = raw.id
    // Keep a prior unknown-file confirmation only when the same path is still in
    // the same slot. Any path change removes the old acknowledgement.
    if (previous && previous.confirmations) {
      for (const [role, record] of Object.entries(previous.confirmations)) {
        if (!record || !record.path) continue
        const now = next.files[role]
        if (now && String(now).toLowerCase() === String(record.path).toLowerCase()) {
          next.confirmations[role] = Object.assign({}, record)
        }
      }
    }
    if (previous) {
      next.migrationPending = body && body.confirmMigration ? false : Boolean(previous.migrationPending)
    } else {
      next.migrationPending = false
    }
    let validation = await validateVersion(pageId, next)
    const confirmRoles = Array.isArray(body && body.confirmRoles) ? body.confirmRoles.map(String) : []
    if (confirmRoles.length) {
      // Acceptance is only allowed for files whose role was not identified. A
      // clearly wrong role (e.g. a SeedVR2 VAE in the video VAE slot) can never be
      // acknowledged into validity.
      const withoutConfirmations = normaliseVersion(pageId, Object.assign({}, next, { confirmations: {} }))
      const base = await validateVersion(pageId, withoutConfirmations)
      for (const role of confirmRoles) {
        const result = base.results[role]
        if (!result || result.state !== 'confirm' || !result.path) continue
        const info = await inspectSafetensors(result.path)
        if (!info.ok) continue
        next.confirmations[role] = confirmationForRole(role, result.path, info)
      }
      validation = await validateVersion(pageId, next)
    }
    if (options.dryRun) {
      return {
        ok: true,
        saved: false,
        version: Object.assign(publicVersion(next), { validation }),
        activeVersionId: page.activeVersionId,
        versions: page.versions.map((item) => ({ id: item.id, name: item.name, kind: item.kind })),
      }
    }
    if (!validation.ok) {
      const parts = []
      for (const error of validation.errors || []) {
        parts.push((error.roleLabel || error.role) + '：' + error.message)
      }
      for (const item of validation.confirmRequired || []) {
        parts.push((item.roleLabel || item.role) + '：需要确认使用的文件')
      }
      if (validation.migrationPending) parts.push('旧版本迁移的配置尚未确认')
      throw Object.assign(
        new Error('模型配置未通过检查，不能保存' + (parts.length ? '：' + parts.join('；') : '')),
        { status: 400, code: 'MODEL_CONFIG_INVALID', pageId, versionId: next.id, details: validation },
      )
    }
    const versions = page.versions.slice()
    const at = versions.findIndex((item) => item.id === next.id)
    if (at >= 0) versions[at] = next
    else versions.push(next)
    let activeVersionId = page.activeVersionId
    if (!versions.some((item) => item.id === activeVersionId)) activeVersionId = next.id
    if (body && body.activate) activeVersionId = next.id
    config.pageConfigs[pageId] = { activeVersionId, versions }
    await services.configStore.writeConfigFileUnlocked(config)
    const saved = await modelConfigPayload(pageId)
    return {
      ok: true,
      saved: true,
      version: Object.assign(publicVersion(next), { validation }),
      activeVersionId,
      versions: saved ? saved.versions.map((item) => ({ id: item.id, name: item.name, kind: item.kind })) : [],
    }
  }

  async function setActiveModelVersionUnlocked(pageId, versionId) {
    const config = await services.configStore.readConfigForWrite()
    const page = pageConfigFor(config, pageId)
    if (!page) throw Object.assign(new Error('未知功能：' + pageId), { status: 400 })
    if (!page.versions.some((item) => item.id === versionId)) {
      throw Object.assign(new Error('版本不存在'), { status: 404 })
    }
    config.pageConfigs[pageId].activeVersionId = versionId
    await services.configStore.writeConfigFileUnlocked(config)
    return { ok: true, pageId, activeVersionId: versionId }
  }

  async function deleteModelVersionUnlocked(pageId, versionId) {
    const config = await services.configStore.readConfigForWrite()
    const page = pageConfigFor(config, pageId)
    if (!page) throw Object.assign(new Error('未知功能：' + pageId), { status: 400 })
    if (page.versions.length <= 1) {
      throw Object.assign(new Error('至少要保留一个模型版本'), { status: 400 })
    }
    const target = page.versions.find((item) => item.id === versionId)
    if (!target) throw Object.assign(new Error('版本不存在'), { status: 404 })
    const versions = page.versions.filter((item) => item.id !== versionId)
    if (versions.length === page.versions.length) {
      throw Object.assign(new Error('版本不存在'), { status: 404 })
    }
    const activeVersionId = versions.some((item) => item.id === page.activeVersionId)
      ? page.activeVersionId
      : versions[0].id
    config.pageConfigs[pageId] = { activeVersionId, versions }
    await services.configStore.writeConfigFileUnlocked(config)
    return { ok: true, pageId, activeVersionId, versions: versions.map((item) => ({ id: item.id, name: item.name, kind: item.kind })) }
  }

  async function duplicateModelVersionUnlocked(pageId, versionId) {
    const config = await services.configStore.readConfigForWrite()
    const page = pageConfigFor(config, pageId)
    if (!page) throw Object.assign(new Error('未知功能：' + pageId), { status: 400 })
    const source = page.versions.find((item) => item.id === versionId)
    if (!source) throw Object.assign(new Error('版本不存在'), { status: 404 })
    const copy = normaliseVersion(pageId, Object.assign({}, source, {
      id: '', name: source.name + ' 副本', migrationPending: source.migrationPending,
    }))
    page.versions.push(copy)
    await services.configStore.writeConfigFileUnlocked(config)
    return { ok: true, pageId, versionId: copy.id, version: publicVersion(copy) }
  }

  // Model edits read, validate, and rewrite the whole config. Hold the config
  // mutation lock across that sequence, then re-run image-tool checks after the
  // write (which itself needs the config lock). This avoids both lost updates and
  // a lock cycle with imageToolsLock.
  async function saveModelVersion(pageId, body, options = {}) {
    const result = await services.configStore.withConfigMutationLock(() => saveModelVersionUnlocked(pageId, body, options))
    if (!options.dryRun) await services.imageTools.recheckImageToolsForPage(pageId)
    return result
  }

  async function setActiveModelVersion(pageId, versionId) {
    const result = await services.configStore.withConfigMutationLock(() => setActiveModelVersionUnlocked(pageId, versionId))
    await services.imageTools.recheckImageToolsForPage(pageId)
    return result
  }

  async function deleteModelVersion(pageId, versionId) {
    const result = await services.configStore.withConfigMutationLock(() => deleteModelVersionUnlocked(pageId, versionId))
    await services.imageTools.recheckImageToolsForPage(pageId)
    return result
  }

  async function duplicateModelVersion(pageId, versionId) {
    const result = await services.configStore.withConfigMutationLock(() => duplicateModelVersionUnlocked(pageId, versionId))
    await services.imageTools.recheckImageToolsForPage(pageId)
    return result
  }

  function hasActiveWork() {
    const jobRunning = [...jobs.values()].some((job) => {
      const jobStatus = job.snapshot && job.snapshot.status
      return !isTerminalJobStatus(jobStatus)
    })
    const upscaleRunning = services.upscale.upscaleQueue.length > 0
      || [...services.upscale.upscales.values()].some((item) => item.status === 'running' || item.status === 'orphan')
    return jobRunning || services.longfilm.longFilm.running || upscaleRunning
      || state.upscaleLaunchPending > 0 || state.imageWork > 0 || (state.jobSubmitPending || 0) > 0
  }

  function makeConfigPreflightError(pageId, version, validation) {
    const messageParts = []
    if (validation.migrationPending) messageParts.push('旧版本迁移的配置尚未确认')
    for (const error of validation.errors) messageParts.push((error.roleLabel || error.role) + '：' + error.message)
    for (const item of validation.confirmRequired) messageParts.push((item.roleLabel || item.role) + '：需要确认使用的文件')
    const error = new Error('当前功能的模型配置未通过检查：' + (messageParts.join('；') || '请打开配置检查'))
    error.status = 400
    error.code = 'MODEL_CONFIG_INVALID'
    error.pageId = pageId
    error.versionId = version.id
    error.details = {
      pageId,
      versionId: version.id,
      versionName: version.name,
      migrationPending: validation.migrationPending,
      errors: validation.errors,
      warnings: validation.warnings,
      confirmRequired: validation.confirmRequired,
    }
    return error
  }

  // ---------------------------------------------------------------------------
  // End of page-scoped model helpers
  // ---------------------------------------------------------------------------

  return {
    SETTINGS_KEYS,
    CONFIG_SCHEMA_VERSION,
    PAGE_IDS,
    PAGE_DEFS,
    ROLE_LABELS,
    MODEL_PATH_KEYS,
    CANDIDATE_ROLES,
    LATENT_UPSCALER_FOLDER,
    LATENT_DEFAULT_STEPS,
    resolveHfCacheRoots,
    inspectSafetensors,
    walkSafetensors,
    listSafetensors,
    normalizeKnotText,
    knotsValid,
    presetConfigFor,
    savePresetFromForm,
    normaliseLora,
    supportsRefLora,
    normaliseVersion,
    ensurePageConfigsInConfig,
    writeConfigFile,
    pageConfigFor,
    pageVersionFor,
    requiredRolesFor,
    visibleRolesFor,
    pageUsesLoras,
    ensureConfigMigrated,
    validateVersion,
    modelPageSnapshot,
    modelPagesSnapshot,
    scanModelCandidates,
    rescanModelCandidates,
    modelConfigDefaults,
    modelConfigPayload,
    saveModelVersion,
    setActiveModelVersion,
    deleteModelVersion,
    duplicateModelVersion,
    hasActiveWork,
    makeConfigPreflightError,
  }
}
