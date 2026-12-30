// Pure pixel-upscale (RelayVSR / SeedVR2) and H3 latent-upscaler rules aligned
// with Tela v0.6.1 (render_spec.cpp, engine/upscaler_lifecycle.h,
// models/relayvsr/options.cpp, models/seedvr2/options.cpp,
// models/h3/options.cpp, models/h3/latent_upscaler.cpp, models/h3/pipeline/upscale.cpp).
//
// Zero Node built-in imports so both backend and browser bundle can share it.

import { LATENT_DEFAULT_STEPS } from './model-registry.js'

export const UPSCALE_QUANT_VALUES = ['auto', 'int8', 'bf16', 'fp16']
export const SEEDVR2_COLOR_FIX_VALUES = ['lab', 'wavelet', 'adain', 'off']
export const LATENT_MODE_VALUES = ['split', 'refine', 'upscale_only', 'same_size', 'refvsr']
export { LATENT_DEFAULT_STEPS }

export const SPATIAL_RESIDUAL_TENSOR_KEYS = [
  'spatial_residual.depthwise.weight',
  'spatial_residual.depthwise.bias',
  'spatial_residual.pointwise.weight',
  'spatial_residual.pointwise.bias',
]

function baseName(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  const parts = text.split(/[\\/]/)
  return parts[parts.length - 1] || ''
}

export function upscaleFamilyOf(...values) {
  const text = values.filter(Boolean).join(' ').toLowerCase()
  if (/seedvr/.test(text)) return 'seedvr2'
  if (/relay/.test(text)) return 'relayvsr'
  return 'custom'
}

export function upscaleScaleFromNames(...values) {
  const text = values.filter(Boolean).join(' ').toLowerCase()
  if (/x4|_4x/.test(text)) return 4
  if (/x2|_2x/.test(text)) return 2
  return 0
}

// Parse RelayVSR __metadata__.config JSON for integer upscale_factor (2 or 4).
export function parseRelayVsrMetaFactor(metadata) {
  if (!metadata || typeof metadata !== 'object') return 0
  const raw = metadata.config
  if (raw === undefined || raw === null || raw === '') return 0
  let obj = raw
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw) } catch { return 0 }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return 0
  const factor = obj.upscale_factor
  if (typeof factor === 'number' && Number.isInteger(factor) && factor > 0) return factor
  return 0
}

export function hasSpatialResidualTensorKeys(tensorKeys) {
  if (!Array.isArray(tensorKeys) || !tensorKeys.length) return false
  const set = new Set(tensorKeys)
  return SPATIAL_RESIDUAL_TENSOR_KEYS.some((key) => set.has(key))
}

export function isPreQuantInt8Filename(file) {
  const name = baseName(file).toLowerCase()
  return /(?:^|[^a-z0-9])int8(?:[^a-z0-9]|$)/.test(name)
}

// Mirror Tela render_spec.cpp is_bare_asset_spec(value, allow_colon_suffix).
export function isBareAssetSpec(value, allowColonSuffix = true) {
  const text = String(value || '').trim()
  if (!text) return false
  if (text.includes('/') || text.includes('\\') || text.includes('..')) return false
  if (/^[a-zA-Z]:/.test(text)) return false
  if (!allowColonSuffix) {
    if (text.includes(':')) return false
    return true
  }
  const segments = text.split(':')
  const head = segments[0]
  if (!head) return false
  for (let i = 1; i < segments.length; i += 1) {
    const seg = segments[i]
    if (!seg) return false
    const eq = seg.indexOf('=')
    if (eq >= 0) {
      const val = seg.slice(eq + 1)
      if (!val || val.includes('/') || val.includes('\\') || val.includes('..')) return false
      if (/^[a-zA-Z]:/.test(val)) return false
      // Guard against drive-letter prefix split across colon segments (e.g. vae=C:evil.safetensors).
      if (/^[a-zA-Z]$/.test(val) && i + 1 < segments.length) return false
    } else if (/^[a-zA-Z]$/.test(seg)) {
      return false
    }
  }
  return true
}

function parseOptionalNumber(raw) {
  if (raw === undefined || raw === null || raw === '') return null
  const text = String(raw).trim()
  if (!text) return null
  const num = Number(text)
  return Number.isFinite(num) ? num : NaN
}

function formatScale(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return '2'
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(4)))
}

export function normalizeUpscaleModifiers(family, rawOpts = {}) {
  const src = rawOpts && typeof rawOpts === 'object' ? rawOpts : {}
  const out = {}
  const quant = String(src.quant || '').trim().toLowerCase()
  if (quant && quant !== 'auto') out.quant = quant
  const seedRaw = parseOptionalNumber(src.seed)
  if (seedRaw !== null && Number.isFinite(seedRaw) && Number.isInteger(seedRaw) && seedRaw >= 0) {
    out.seed = seedRaw
  }
  if (family === 'relayvsr') {
    const detail = parseOptionalNumber(src.detail)
    if (detail !== null) out.detail = detail
    const interval = parseOptionalNumber(src.interval)
    if (interval !== null) out.interval = interval
  } else if (family === 'seedvr2') {
    const rawColor = String(src.colorFix ?? src['color-fix'] ?? '').trim().toLowerCase()
    if (rawColor) out.colorFix = rawColor === 'none' ? 'off' : rawColor
    const batch = parseOptionalNumber(src.batch)
    if (batch !== null) out.batch = batch
    const overlap = parseOptionalNumber(src.overlap)
    if (overlap !== null) out.overlap = overlap
    const tile = parseOptionalNumber(src.tile)
    if (tile !== null) out.tile = tile
    const tileOverlap = parseOptionalNumber(src.tileOverlap ?? src['tile-overlap'])
    if (tileOverlap !== null) out.tileOverlap = tileOverlap
    const noise = parseOptionalNumber(src.noise)
    if (noise !== null) out.noise = noise
  }
  return out
}

export function validateUpscaleModifiers(family, opts = {}, meta = {}) {
  const errors = []
  const fam = family || 'custom'
  const src = opts && typeof opts === 'object' ? opts : {}
  const scaleRaw = src.scale !== undefined && src.scale !== null && src.scale !== ''
    ? parseOptionalNumber(src.scale)
    : null
  const ditFactor = Number(meta.ditFactor) || 0
  const vaeFactor = Number(meta.vaeFactor) || 0

  let scale = scaleRaw
  if (scale !== null) {
    if (!Number.isFinite(scale) || scale <= 0 || scale > 8) {
      errors.push('超分倍率必须在 (0, 8] 范围内')
    } else if (fam === 'relayvsr') {
      if (Math.abs(scale - 2) > 1e-3 && Math.abs(scale - 4) > 1e-3) {
        errors.push('RelayVSR 仅支持 x2 或 x4 倍率')
      } else {
        scale = Math.abs(scale - 4) <= 1e-3 ? 4 : 2
      }
    }
  } else if (fam === 'relayvsr') {
    scale = ditFactor || vaeFactor || 2
  } else {
    scale = 2
  }

  if (fam === 'relayvsr') {
    if (ditFactor && ditFactor !== 2 && ditFactor !== 4) {
      errors.push(`RelayVSR 模型内嵌倍率 x${ditFactor} 不受支持（仅支持 x2 / x4）`)
    }
    if (vaeFactor && vaeFactor !== 2 && vaeFactor !== 4) {
      errors.push(`RelayVSR Flash VAE 内嵌倍率 x${vaeFactor} 不受支持（仅支持 x2 / x4）`)
    }
    if (ditFactor && vaeFactor && ditFactor !== vaeFactor) {
      errors.push(`RelayVSR 模型倍率 (x${ditFactor}) 与 Flash VAE 倍率 (x${vaeFactor}) 不一致`)
    }
    if (Number.isFinite(scale) && (scale === 2 || scale === 4)) {
      if (ditFactor && Math.abs(scale - ditFactor) > 1e-3) {
        errors.push(`请求倍率 x${scale} 与 RelayVSR 模型内嵌倍率 x${ditFactor} 不一致`)
      } else if (!ditFactor && vaeFactor && Math.abs(scale - vaeFactor) > 1e-3) {
        errors.push(`请求倍率 x${scale} 与 RelayVSR Flash VAE 内嵌倍率 x${vaeFactor} 不一致`)
      }
    }
  }

  const quant = String(src.quant || '').trim().toLowerCase()
  if (quant) {
    if (!UPSCALE_QUANT_VALUES.includes(quant)) {
      errors.push(`超分量化 :quant 仅支持 ${UPSCALE_QUANT_VALUES.join(' / ')}`)
    } else if ((quant === 'bf16' || quant === 'fp16') && meta.isPreQuantInt8) {
      errors.push('预量化 INT8 超分权重不支持 :quant=' + quant + '（需要 FP16/BF16 权重）')
    }
  }

  const seed = parseOptionalNumber(src.seed)
  if (seed !== null && (!Number.isInteger(seed) || seed < 0)) {
    errors.push('超分种子 :seed 必须是非负整数')
  }

  if (fam === 'relayvsr') {
    const detail = parseOptionalNumber(src.detail)
    if (detail !== null && (!Number.isFinite(detail) || detail < 0 || detail > 1)) {
      errors.push('RelayVSR :detail 必须在 [0, 1] 范围内')
    }
    const interval = parseOptionalNumber(src.interval)
    if (interval !== null && (!Number.isInteger(interval) || interval < 1)) {
      errors.push('RelayVSR :interval 必须是 >= 1 的整数')
    }
  } else if (fam === 'seedvr2') {
    const rawColor = String(src.colorFix ?? src['color-fix'] ?? '').trim().toLowerCase()
    const colorFix = rawColor === 'none' ? 'off' : rawColor
    if (colorFix && !SEEDVR2_COLOR_FIX_VALUES.includes(colorFix)) {
      errors.push('SeedVR2 :color-fix 仅支持 lab / wavelet / adain / off')
    }
    const batch = parseOptionalNumber(src.batch)
    if (batch !== null && (!Number.isInteger(batch) || batch < 0 || (batch > 0 && (batch - 1) % 4 !== 0))) {
      errors.push('SeedVR2 :batch 必须是 0（自动）或 4n+1（1, 5, 9, 13, ...）')
    }
    const overlap = parseOptionalNumber(src.overlap)
    if (overlap !== null && (!Number.isInteger(overlap) || overlap < 0)) {
      errors.push('SeedVR2 :overlap 必须是非负整数')
    }
    const tile = parseOptionalNumber(src.tile)
    if (tile !== null && (!Number.isInteger(tile) || tile < 0 || (tile > 0 && (tile < 64 || tile % 16 !== 0)))) {
      errors.push('SeedVR2 :tile 必须是 0（自动）或 >= 64 的 16 倍数')
    }
    const tileOverlap = parseOptionalNumber(src.tileOverlap ?? src['tile-overlap'])
    if (tileOverlap !== null && (!Number.isInteger(tileOverlap) || tileOverlap < 0 || tileOverlap % 8 !== 0)) {
      errors.push('SeedVR2 :tile-overlap 必须是 8 的非负倍数')
    }
    const noise = parseOptionalNumber(src.noise)
    if (noise !== null && (!Number.isFinite(noise) || noise < 0 || noise > 2)) {
      errors.push('SeedVR2 :noise 必须在 [0, 2] 范围内')
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    scale: Number.isFinite(scale) ? scale : 2,
    normalized: normalizeUpscaleModifiers(fam, src),
  }
}

export function buildUpscalerSpec({
  file,
  vaeFile = '',
  family = 'custom',
  scale = 2,
  modifiers = {},
  bare = false,
} = {}) {
  const modelToken = bare ? baseName(file) : String(file || '').trim()
  if (!modelToken) throw new Error('缺少超分权重文件')
  const parts = [modelToken]
  if (scale !== undefined && scale !== null && scale !== '') {
    parts.push('x' + formatScale(scale))
  }
  const vaeToken = bare ? baseName(vaeFile) : String(vaeFile || '').trim()
  if (vaeToken) parts.push('vae=' + vaeToken)
  const norm = normalizeUpscaleModifiers(family, modifiers)
  if (norm.quant) parts.push('quant=' + norm.quant)
  if (family === 'relayvsr') {
    if (norm.detail !== undefined) parts.push('detail=' + String(norm.detail))
    if (norm.interval !== undefined) parts.push('interval=' + String(norm.interval))
  } else if (family === 'seedvr2') {
    if (norm.colorFix) parts.push('color-fix=' + norm.colorFix)
    if (norm.batch !== undefined) parts.push('batch=' + String(norm.batch))
    if (norm.overlap !== undefined) parts.push('overlap=' + String(norm.overlap))
    if (norm.tile !== undefined) parts.push('tile=' + String(norm.tile))
    if (norm.tileOverlap !== undefined) parts.push('tile-overlap=' + String(norm.tileOverlap))
    if (norm.noise !== undefined) parts.push('noise=' + String(norm.noise))
  }
  if (norm.seed !== undefined) parts.push('seed=' + String(norm.seed))
  const spec = parts.join(':')
  if (bare && !isBareAssetSpec(spec, true)) {
    throw new Error('HTTP 超分参数只能包含裸文件名与合法修饰符，不能含路径分隔符：' + spec)
  }
  return spec
}

// --- H3 Latent Upscaler helpers -------------------------------------------

export function normaliseLatentMode(value) {
  const text = String(value === undefined || value === null ? '' : value).trim().toLowerCase()
  return LATENT_MODE_VALUES.includes(text) ? text : ''
}

export function latentModeRequiresFile(mode) {
  return normaliseLatentMode(mode) !== 'same_size'
}

export function latentModeAllowsWindowed(mode) {
  const m = normaliseLatentMode(mode)
  return m === 'refine' || m === 'same_size'
}

export function parseLatentSplitSpec(value) {
  const match = /^(\d+)\+(\d+)$/.exec(String(value || '').trim())
  if (!match) return null
  const s1 = Number(match[1])
  const s2 = Number(match[2])
  if (!Number.isInteger(s1) || !Number.isInteger(s2) || s1 < 1 || s2 < 1 || s1 > 1000 || s2 > 1000) return null
  return { s1, s2 }
}

function parsePositiveSize32(size) {
  const match = /^(\d+)x(\d+)$/i.exec(String(size || '').trim())
  if (!match) return null
  const w = Number(match[1])
  const h = Number(match[2])
  if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) return null
  return { w, h, ok32: w % 32 === 0 && h % 32 === 0 }
}

export function validateLatentConfig({
  mode = 'split',
  hasSpatialResidual = false,
  file = '',
  folderOk = true,
  exists = true,
  split = null,
  splitSigma = null,
  totalSteps = 0,
  denoise = null,
  steps = null,
  scale = null,
  size = '',
  sampler = '',
  sparkWarmup = null,
  hasDwd = false,
  hasWindowFrames = false,
  hasPixelUpscaler = false,
  hasSpectral = false,
  hasControlnet = false,
  hasDub = false,
  hasRemake = false,
  hasFacefix = false,
} = {}) {
  const errors = []
  const warnings = []
  const m = normaliseLatentMode(mode) || 'split'
  const effectiveRefvsr = m === 'refvsr' || (hasSpatialResidual && m === 'refine')

  if (m === 'same_size') {
    if (size) errors.push('同尺寸精修（same_size）不能指定 :size')
    if (scale !== null && scale !== undefined && scale !== '') {
      const s = Number(scale)
      if (Number.isFinite(s) && Math.abs(s - 1) > 1e-3) {
        errors.push('同尺寸精修（same_size）不能指定缩放倍率')
      }
    }
    if (split) errors.push('同尺寸精修（same_size）不能使用 S1+S2 拆步')
    if (splitSigma !== null && splitSigma !== undefined && splitSigma !== '') {
      errors.push('同尺寸精修（same_size）不能指定 :split')
    }
  } else {
    if (!file) {
      errors.push('当前潜空间放大模式需要选择放大模型权重')
    } else {
      if (!folderOk) errors.push('潜空间放大器必须放在 latent_upscale_models 目录下')
      if (!exists) errors.push('潜空间放大器文件不存在：' + file)
    }
  }

  if (hasSpatialResidual && m === 'split') {
    errors.push('TaoMate-RefVSR 权重（含 spatial_residual）严禁使用 S1+S2 拆步模式，请切换到 TaoMate-RefVSR 2K 模式')
  }
  if (hasSpatialResidual && m === 'upscale_only') {
    errors.push('TaoMate-RefVSR 权重（含 spatial_residual）会自动进入 refvsr 精修流程，请切换到 TaoMate-RefVSR 2K 模式')
  }
  if (!hasSpatialResidual && m === 'refvsr' && file && exists) {
    warnings.push('所选权重文件中未检测到 spatial_residual 张量，请确认它是 TaoMate-RefVSR 2K 模型')
  }

  if (effectiveRefvsr) {
    if (split && !(hasSpatialResidual && m === 'split')) errors.push('TaoMate-RefVSR 不支持 S1+S2 拆步')
    const st = parseOptionalNumber(steps)
    if (st !== null) {
      if (!Number.isInteger(st) || (st !== 1 && st !== 2)) {
        errors.push('TaoMate-RefVSR 二采步数 :steps 仅支持 1 或 2')
      }
    }
    const dn = parseOptionalNumber(denoise)
    if (dn !== null && (!Number.isFinite(dn) || dn <= 0 || dn > 1)) {
      errors.push('TaoMate-RefVSR :denoise 必须在 (0, 1] 范围内')
    }
  } else if (m === 'split') {
    if (!Number.isInteger(totalSteps) || totalSteps < 2) {
      errors.push('二采拆步模式需要有效的总步数（>= 2）')
    }
    if (denoise !== null && denoise !== undefined && denoise !== '') {
      errors.push('S1+S2 拆步模式不能同时设置 :denoise')
    }
    if (steps !== null && steps !== undefined && steps !== '') {
      errors.push('S1+S2 拆步模式不能同时设置 :steps（请使用拆分或总步数方案）')
    }
    if (splitSigma !== null && splitSigma !== undefined && splitSigma !== '') {
      const sig = parseOptionalNumber(splitSigma)
      if (!Number.isFinite(sig) || sig <= 0 || sig >= 1) {
        errors.push('二采 :split sigma 必须在 (0, 1) 范围内')
      }
    }
    if (split && Number.isInteger(totalSteps) && totalSteps >= 2 && split.s1 + split.s2 !== totalSteps) {
      errors.push(`二采拆分 ${split.s1}+${split.s2} 与当前模型总步数 ${totalSteps} 不一致`)
    }
  } else if (m === 'upscale_only') {
    if (split) errors.push('纯放大（upscale_only）不能使用 S1+S2 拆步')
    if (denoise !== null && denoise !== undefined && denoise !== '') {
      errors.push('纯放大（upscale_only）不能设置 :denoise')
    }
    if (steps !== null && steps !== undefined && steps !== '') {
      errors.push('纯放大（upscale_only）不能设置 :steps')
    }
    if (sampler) errors.push('纯放大（upscale_only）不支持 :sampler')
    if (sparkWarmup !== null && sparkWarmup !== undefined && sparkWarmup !== '') {
      errors.push('纯放大（upscale_only）不支持 :spark-warmup')
    }
  } else if (m === 'refine' || m === 'same_size') {
    const dn = parseOptionalNumber(denoise)
    if (dn === null) {
      errors.push(m === 'same_size' ? '同尺寸精修必须设置 :denoise（0 < d <= 1）' : '精修二采（refine）必须设置 :denoise（0 < d <= 1）')
    } else if (!Number.isFinite(dn) || dn <= 0 || dn > 1) {
      errors.push('潜空间精修 :denoise 必须在 (0, 1] 范围内')
    }
    const st = parseOptionalNumber(steps)
    if (st !== null && (!Number.isInteger(st) || st < 1 || st > 1000)) {
      errors.push('潜空间精修 :steps 必须是 1..1000 之间的整数')
    }
  }

  if (m !== 'same_size') {
    if (size) {
      const parsed = parsePositiveSize32(size)
      if (!parsed || !parsed.ok32) {
        errors.push('潜空间目标尺寸 :size 必须是 32 的正整数倍（如 1472x2624）')
      }
    }
    if (scale !== null && scale !== undefined && scale !== '') {
      const s = parseOptionalNumber(scale)
      if (!Number.isFinite(s) || s < 1 || s > 4) {
        errors.push('潜空间缩放倍率必须在 [1, 4] 范围内')
      }
    }
  }

  if (sparkWarmup !== null && sparkWarmup !== undefined && sparkWarmup !== '') {
    const sw = parseOptionalNumber(sparkWarmup)
    if (!Number.isFinite(sw) || sw < 0 || sw > 1) {
      errors.push(':spark-warmup 必须在 [0, 1] 范围内')
    }
  }

  if (hasPixelUpscaler) errors.push('潜空间放大不能与像素超分（--upscaler）同时使用')
  if (hasSpectral) errors.push('潜空间放大不能与 spectral 同时使用')
  if (hasDub) errors.push('潜空间放大不能与 dub 配音同时使用')
  if (hasRemake) errors.push('潜空间放大不能与 remake 同时使用')
  if (hasFacefix) errors.push('潜空间放大不能与 facefix 同时使用')
  if (hasDwd && m === 'upscale_only') errors.push('纯放大（upscale_only）不能与 DWD 适配器同时使用')
  if (hasControlnet && m !== 'upscale_only') errors.push('当前潜空间二采模式不能与 ControlNet 同时使用（仅 upscale_only 允许）')
  if (hasWindowFrames && !latentModeAllowsWindowed(m)) {
    errors.push('当前潜空间模式不支持窗口化（window-frames）；如需窗口化请使用 refine 或同尺寸精修')
  }

  return { ok: errors.length === 0, errors, warnings, effectiveMode: effectiveRefvsr ? 'refvsr' : m }
}

export function buildLatentUpscalerSpec({
  mode = 'split',
  fileId = '',
  scale = null,
  size = '',
  split = null,
  splitSigma = null,
  denoise = null,
  steps = null,
  sampler = '',
  sparkWarmup = null,
} = {}) {
  const m = normaliseLatentMode(mode) || 'split'
  const parts = [m === 'same_size' ? 'none' : baseName(fileId)]
  if (!parts[0]) throw new Error('缺少潜空间放大器文件名')

  if (m === 'split') {
    if (!split || !Number.isInteger(split.s1) || !Number.isInteger(split.s2)) {
      throw new Error('缺少有效的 S1+S2 拆步参数')
    }
    parts.push(`${split.s1}+${split.s2}`)
    const sig = parseOptionalNumber(splitSigma)
    if (sig !== null && Number.isFinite(sig) && sig > 0 && sig < 1) {
      parts.push('split=' + String(sig))
    }
    if (size) parts.push('size=' + size)
    else if (scale !== null && scale !== undefined && scale !== '') parts.push('x' + formatScale(scale))
    if (sampler) parts.push('sampler=' + String(sampler).trim().toLowerCase())
    const sw = parseOptionalNumber(sparkWarmup)
    if (sw !== null && Number.isFinite(sw)) parts.push('spark-warmup=' + String(sw))
  } else if (m === 'upscale_only') {
    if (size) parts.push('size=' + size)
    else if (scale !== null && scale !== undefined && scale !== '') parts.push('x' + formatScale(scale))
    else parts.push('x2')
  } else if (m === 'same_size') {
    const dn = parseOptionalNumber(denoise)
    if (dn === null || !Number.isFinite(dn)) throw new Error('同尺寸精修缺少 :denoise 参数')
    parts.push('denoise=' + String(dn))
    const st = parseOptionalNumber(steps)
    if (st !== null && Number.isInteger(st) && st >= 1) parts.push('steps=' + String(st))
    if (sampler) parts.push('sampler=' + String(sampler).trim().toLowerCase())
    const sw = parseOptionalNumber(sparkWarmup)
    if (sw !== null && Number.isFinite(sw)) parts.push('spark-warmup=' + String(sw))
  } else if (m === 'refine') {
    const dn = parseOptionalNumber(denoise)
    if (dn === null || !Number.isFinite(dn)) throw new Error('精修二采缺少 :denoise 参数')
    parts.push('denoise=' + String(dn))
    const st = parseOptionalNumber(steps)
    if (st !== null && Number.isInteger(st) && st >= 1) parts.push('steps=' + String(st))
    if (sampler) parts.push('sampler=' + String(sampler).trim().toLowerCase())
    if (size) parts.push('size=' + size)
    else if (scale !== null && scale !== undefined && scale !== '') parts.push('x' + formatScale(scale))
    const sw = parseOptionalNumber(sparkWarmup)
    if (sw !== null && Number.isFinite(sw)) parts.push('spark-warmup=' + String(sw))
  } else if (m === 'refvsr') {
    if (size) parts.push('size=' + size)
    else if (scale !== null && scale !== undefined && scale !== '') parts.push('x' + formatScale(scale))
    else parts.push('x2')
    const dn = parseOptionalNumber(denoise)
    if (dn !== null && Number.isFinite(dn)) parts.push('denoise=' + String(dn))
    const st = parseOptionalNumber(steps)
    if (st !== null && Number.isInteger(st) && (st === 1 || st === 2)) parts.push('steps=' + String(st))
    if (sampler) parts.push('sampler=' + String(sampler).trim().toLowerCase())
    const sw = parseOptionalNumber(sparkWarmup)
    if (sw !== null && Number.isFinite(sw)) parts.push('spark-warmup=' + String(sw))
  }

  return parts.join(':')
}
