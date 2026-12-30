// Pure ControlNet-Union, RefMod, and Dials rules aligned with Tela v0.6.1
// (engine/options.{h,cpp}, models/h3/options.cpp, models/h3/pipeline.cpp,
// models/h3/controlnet.cpp, models/h3/refmod.cpp, models/common/dial.cpp,
// models/h3/lora_policy.cpp, models/h3/pipeline/upscale.cpp,
// models/ideogram4/options.cpp).
//
// Zero Node built-in imports so both backend and browser bundle can share it.

import { isBareAssetSpec } from './upscale-rules.js'

export const CONTROLNET_REQUIRED_KEYS = [
  'control_proj_in.weight',
  'control_blocks.0.adaln_proj.linear.weight',
  'control_blocks.0.after_proj.weight',
  'control_blocks.0.before_proj.weight',
  'control_blocks.0.attn.qkv_proj.weight',
  'control_blocks.0.attn.q_norm.weight',
  'control_blocks.0.mlp.fc1.weight',
]

export const CONTROLNET_IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.bmp']
export const CONTROLNET_VIDEO_EXTS = ['.mp4', '.mov', '.mkv', '.webm', '.avi']
export const CONTROLNET_MAX_BLOCKS = 10

export const REFMOD_RETENTION_PRESETS = [
  'fully_preserved',
  'partially_preserved',
  'attribute_transfer',
  'weak_reference',
]

export const REFMOD_DTYPES = ['f32', 'f16', 'bf16']
export const REFMOD_MAX_COPIES = 10

export const DIAL_SHIFT_NAMES = [
  'diffusion_model.token_refiner.dials_shift',
  'token_refiner.dials_shift',
]

export const DIAL_BIAS_NAMES = [
  'diffusion_model.condition_proj.diff_b',
  'condition_proj.diff_b',
]

export const CONTROLNET_ALLOWED_DIT_QUANTS = ['', 'auto', 'int8', 'bf16']

function baseName(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  const parts = text.split(/[\\/]/)
  return parts[parts.length - 1] || ''
}

function fileExt(value) {
  const name = baseName(value).toLowerCase()
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot) : ''
}

function trimNumber(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return ''
  if (Number.isInteger(num)) return String(num)
  return String(Number(num.toFixed(4)))
}

function parseStrictFinite(raw, fallback) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback
  const num = Number(String(raw).trim())
  return Number.isFinite(num) ? num : NaN
}

function stripSafetensorsExt(name) {
  const base = baseName(name)
  return base.toLowerCase().endsWith('.safetensors') ? base.slice(0, -'.safetensors'.length) : base
}

export function bareAssetId(value, { stripExt = false, allowPath = false } = {}) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  if (!allowPath && !isBareAssetSpec(raw, false)) return ''
  const base = stripExt ? stripSafetensorsExt(raw) : baseName(raw)
  if (!base || !isBareAssetSpec(base, false)) return ''
  return base
}

// ---------------------------------------------------------------------------
// ControlNet-Union
// ---------------------------------------------------------------------------

export function hasControlNetTensorKeys(tensorKeys) {
  if (!Array.isArray(tensorKeys) || !tensorKeys.length) return false
  const set = new Set(tensorKeys)
  return CONTROLNET_REQUIRED_KEYS.every((key) => set.has(key))
}

export function isControlNetFileName(value) {
  const name = baseName(value).toLowerCase()
  return /controlnet|control[_-]?net/.test(name)
}

export function isControlMediaFile(value) {
  const ext = fileExt(value)
  return CONTROLNET_IMAGE_EXTS.includes(ext) || CONTROLNET_VIDEO_EXTS.includes(ext)
}

export function normalizeControlNetConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const strength = parseStrictFinite(src.strength, 1)
  const start = parseStrictFinite(src.start, 0)
  const end = parseStrictFinite(src.end, 1)
  return {
    strength: Number.isFinite(strength) && strength >= 0 ? strength : 1,
    start: Number.isFinite(start) && start >= 0 && start <= 1 ? start : 0,
    end: Number.isFinite(end) && end >= 0 && end <= 1 ? end : 1,
  }
}

export function validateControlNetSchedule(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const strength = parseStrictFinite(src.strength, 1)
  const start = parseStrictFinite(src.start, 0)
  const end = parseStrictFinite(src.end, 1)
  if (!Number.isFinite(strength) || strength < 0) {
    return { ok: false, error: 'ControlNet 强度必须是大于等于 0 的有限数字', normalized: null }
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || end > 1) {
    return { ok: false, error: 'ControlNet 起止范围必须满足 0 <= start <= end <= 1', normalized: null }
  }
  return { ok: true, error: '', normalized: { strength, start, end } }
}

export function buildControlNetSpec(fileOrName, schedule) {
  const raw = String(fileOrName || '').trim()
  if (!raw) return ''
  // Reject bare drive-letter tricks like "C:evil.safetensors" and any relative/traversal paths.
  if (/^[a-zA-Z]:(?![\\/])/.test(raw)) return ''
  if (raw.includes('..')) return ''
  const hasSep = raw.includes('/') || raw.includes('\\')
  const isAbs = hasSep && (/^[a-zA-Z]:[\\/]/.test(raw) || raw.startsWith('/') || raw.startsWith('\\\\'))
  if (hasSep && !isAbs) return ''
  const id = bareAssetId(raw, { allowPath: isAbs })
  if (!id) return ''
  const checked = validateControlNetSchedule(schedule)
  if (!checked.ok) return ''
  const { strength, start, end } = checked.normalized
  if (strength === 1 && start === 0 && end === 1) return id
  if (start === 0 && end === 1) return `${id}:${trimNumber(strength)}`
  return `${id}:${trimNumber(strength)}:${trimNumber(start)}:${trimNumber(end)}`
}

function isFlagOn(value) {
  if (value === undefined || value === null || value === false) return false
  if (value === true) return true
  const text = String(value).trim().toLowerCase()
  return text !== '' && text !== 'off' && text !== 'none' && text !== '0' && text !== 'false'
}

function hasPositiveInt(value) {
  if (value === undefined || value === null || value === '') return false
  const n = Number(String(value).trim())
  return Number.isFinite(n) && n > 0
}

function isPreQuantLowBitCheckpointName(name) {
  const low = baseName(name).toLowerCase()
  if (!low) return false
  return /(?:^|[^a-z0-9])(?:int4|w4a8|w4a4|nvfp4|fp4)(?:[^a-z0-9]|$)/.test(low)
}

/**
 * Full Tela v0.6.1 ControlNet-Union compatibility check aligned with
 * h3/pipeline.cpp (check_control_compat, supports_controlnet, dit quant, pruned),
 * h3/options.cpp (check_spectral), h3/pipeline/upscale.cpp (two-stage guard),
 * and engine/options.cpp (validate_control).
 */
export function checkControlNetCompatibility(input = {}) {
  const errors = []
  const warnings = []
  const addErr = (msg) => { if (!errors.includes(msg)) errors.push(msg) }
  const addWarn = (msg) => { if (!warnings.includes(msg)) warnings.push(msg) }

  const active = Boolean(input.active)
  const hasControlMedia = Boolean(input.hasControlMedia)
  const params = input.params && typeof input.params === 'object' ? input.params : {}

  if (!active) {
    if (hasControlMedia) addErr('已上传 ControlNet 控制图/视频，但未配置 ControlNet 权重')
    return { ok: errors.length === 0, errors, warnings }
  }

  const ideogram = input.ideogram === true || String(input.kind || '') === 'ideogram4'
  const pageId = String(input.pageId || '')
  const hasAudio = input.hasAudio !== undefined
    ? Boolean(input.hasAudio)
    : !(ideogram || pageId === 'upscale' || ((pageId === 'image' || pageId === 'imgedit') && String(input.kind || '') !== 'ref2va'))

  if (ideogram) addErr('Ideogram 4.6 不支持 ControlNet-Union')
  else if (!hasAudio) addErr('ControlNet-Union 仅支持 pruned H3 音视频模型（不支持 H3-Image 纯图模型）')

  if (input.ditQuant !== undefined && input.ditQuant !== null) {
    const q = String(input.ditQuant).trim().toLowerCase()
    if (!CONTROLNET_ALLOWED_DIT_QUANTS.includes(q)) {
      addErr('ControlNet-Union 要求主模型精度为 int8 或 bf16（不支持 INT4/W4A8/W4A4/NVFP4）')
    }
  }
  if (input.checkpointPath && isPreQuantLowBitCheckpointName(input.checkpointPath)) {
    addErr('ControlNet-Union 要求主模型为 INT8 或 BF16（不支持预量化 INT4/NVFP4 权重）')
  }
  if (input.isUnprunedCheckpoint === true) {
    addErr('ControlNet-Union 要求 pruned H3 主模型（缺少 adaln_t_table）')
  }

  if (isFlagOn(params['step-cache'])) addErr('ControlNet 不能与 step-cache 同用（请设为 off）')
  if (hasPositiveInt(params.reuse) || hasPositiveInt(params['reuse-blocks'])) addErr('ControlNet 不能与 reuse / block reuse 同用（请设为 off）')
  if (isFlagOn(params['ref-cache'])) addErr('ControlNet 不能与 ref-cache 同用（请设为 off）')

  const windowFrames = input.windowFrames !== undefined
    ? Number(input.windowFrames)
    : (hasPositiveInt(params['window-frames']) ? Number(params['window-frames']) : 0)
  if (Number.isFinite(windowFrames) && windowFrames > 0) {
    addErr('ControlNet 不能与 window-frames 窗口化长视频同用')
  }

  const refTokens = String(params['ref-tokens'] || input.refTokens || '').trim().toLowerCase()
  if (refTokens === 'pcrg') addErr('ControlNet 不能与 ref-tokens=pcrg 同用')

  if (input.hasCanvas || isFlagOn(params.canvas) || input.hasMask || isFlagOn(params.mask) || input.facefix || isFlagOn(params.facefix)) {
    addErr('ControlNet 不能与 canvas / mask / facefix 同用')
  }
  if (input.hasDub || isFlagOn(params.dub)) {
    addErr('ControlNet 不能与 dub 配音同用')
  }
  if (input.hasRefLora) {
    addErr('ControlNet 不能与 CodecOPSD :ref LoRA 同用')
  }
  if (isFlagOn(params.slg) || input.hasSlg) {
    addErr('ControlNet 不能与 slg 同用（跳层后没有残差可注入）')
  }
  if (isFlagOn(params.spectral) || input.spectralActive) {
    addErr('ControlNet 不能与 spectral 同用')
  }
  if (isFlagOn(params['capture-hessians'])) {
    addErr('ControlNet 不能与 capture-hessians 同用')
  }

  const latentActive = Boolean(input.latentActive)
  const latentMode = String(input.latentMode || '').trim().toLowerCase()
  if (latentActive && latentMode && latentMode !== 'upscale_only') {
    addErr('ControlNet 不能与两阶段潜空间二采同用（仅支持 upscale_only 纯放大模式）')
  }

  if (input.requireMedia && !hasControlMedia) {
    addErr('启用 ControlNet-Union 时必须提供已预处理好的控制图或控制视频')
  }

  if (isFlagOn(params.spark)) {
    addWarn('ControlNet 控制块在 spark 开启时仍按稠密注意力执行，显存与耗时略有增加')
  }

  return { ok: errors.length === 0, errors, warnings }
}

// ---------------------------------------------------------------------------
// RefMod
// ---------------------------------------------------------------------------

export function normalizeRefModEntry(raw) {
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (!text) return { id: '', strength: 1, copies: 1 }
    const parts = text.split(':')
    const id = bareAssetId(parts[0], { stripExt: true })
    const strength = parts.length > 1 && parts[1] !== '' ? parseStrictFinite(parts[1], 1) : 1
    const copies = parts.length > 2 && parts[2] !== '' ? parseStrictFinite(parts[2], 1) : 1
    return { id, strength, copies }
  }
  const src = raw && typeof raw === 'object' ? raw : {}
  const id = bareAssetId(src.id || src.name || src.path || '', { stripExt: true })
  const strength = parseStrictFinite(src.strength, 1)
  const copies = parseStrictFinite(src.copies, 1)
  return { id, strength, copies }
}

export function validateRefModEntry(raw) {
  const entry = normalizeRefModEntry(raw)
  if (!entry.id) {
    return { ok: false, error: 'RefMod 名称必须是不含路径分隔符或盘符的裸文件名', normalized: null }
  }
  if (!Number.isFinite(entry.strength) || entry.strength < 0 || entry.strength > 1) {
    return { ok: false, error: `RefMod「${entry.id}」强度必须在 0 到 1 之间`, normalized: null }
  }
  if (!Number.isInteger(entry.copies) || entry.copies < 1 || entry.copies > REFMOD_MAX_COPIES) {
    return { ok: false, error: `RefMod「${entry.id}」copies 必须是 1 到 ${REFMOD_MAX_COPIES} 的整数`, normalized: null }
  }
  return { ok: true, error: '', normalized: entry }
}

export function validateRefModList(list, { isIdeogram = false } = {}) {
  const items = Array.isArray(list) ? list : (list ? [list] : [])
  const errors = []
  const normalized = []
  if (!items.length) return { ok: true, errors, normalized }
  if (isIdeogram) {
    return { ok: false, errors: ['Ideogram 4.6 不支持 RefMod'], normalized: [] }
  }
  for (const raw of items) {
    const res = validateRefModEntry(raw)
    if (!res.ok) errors.push(res.error)
    else normalized.push(res.normalized)
  }
  return { ok: errors.length === 0, errors, normalized }
}

export function buildRefModSpec(raw) {
  const res = validateRefModEntry(raw)
  if (!res.ok) return ''
  const { id, strength, copies } = res.normalized
  if (copies !== 1) return `${id}:${trimNumber(strength)}:${copies}`
  if (strength !== 1) return `${id}:${trimNumber(strength)}`
  return id
}

export function isValidRefModOutputName(raw) {
  const original = String(raw || '').trim()
  if (!original || original.includes('/') || original.includes('\\') || original.includes('..')) return false
  const text = stripSafetensorsExt(original).trim()
  if (!text || text === '.' || text === '..') return false
  if (/[\\/:*?"<>|\x00-\x1f]/.test(text)) return false
  return isBareAssetSpec(text, false)
}

export function validateRefModBuildRequest(input = {}) {
  const errors = []
  const refs = Array.isArray(input.refs) ? input.refs.filter((r) => String(r || '').trim()) : []
  if (!refs.length) errors.push('至少需要 1 个参考素材文件用于烘焙 RefMod')
  const rawOutput = String(input.output || '').trim()
  const output = stripSafetensorsExt(rawOutput).trim()
  if (!isValidRefModOutputName(rawOutput)) {
    errors.push('RefMod 输出名称不能为空，且不能包含路径分隔符或特殊字符')
  }
  const dtype = String(input.dtype || 'f32').trim().toLowerCase()
  if (!REFMOD_DTYPES.includes(dtype)) {
    errors.push('RefMod dtype 仅支持 f32、f16 或 bf16')
  }
  let retention = ''
  if (input.retention !== undefined && input.retention !== null && String(input.retention).trim() !== '') {
    const rText = String(input.retention).trim().toLowerCase()
    if (REFMOD_RETENTION_PRESETS.includes(rText)) {
      retention = rText
    } else {
      const rNum = Number(rText)
      if (!Number.isFinite(rNum) || rNum < 0 || rNum > 1) {
        errors.push('RefMod retention 必须是 0 到 1 的数字，或官方预设名')
      } else {
        retention = trimNumber(rNum)
      }
    }
  }
  let maxSeconds = null
  if (input.maxSeconds !== undefined && input.maxSeconds !== null && String(input.maxSeconds).trim() !== '') {
    const n = Number(String(input.maxSeconds).trim())
    if (!Number.isFinite(n) || n <= 0) errors.push('RefMod max-seconds 必须是大于 0 的数字')
    else maxSeconds = n
  }
  let frames = null
  if (input.frames !== undefined && input.frames !== null && String(input.frames).trim() !== '') {
    const n = Number(String(input.frames).trim())
    if (!Number.isInteger(n) || n < 1) errors.push('RefMod frames 必须是大于等于 1 的整数')
    else frames = n
  }
  let size = ''
  if (input.size !== undefined && input.size !== null && String(input.size).trim() !== '') {
    const sText = String(input.size).trim().toLowerCase()
    if (!/^(?:\d+(?:\.\d+)?mp|\d+x\d+)$/.test(sText)) {
      errors.push('RefMod size 格式须为 <数字>mp 或 WxH')
    } else {
      size = sText
    }
  }
  return {
    ok: errors.length === 0,
    errors,
    normalized: errors.length === 0 ? {
      refs,
      output,
      name: String(input.name || '').trim(),
      concept: String(input.concept || '').trim(),
      description: String(input.description || '').trim(),
      mask: String(input.mask || '').trim(),
      retention,
      maxSeconds,
      frames,
      size,
      dtype,
    } : null,
  }
}

// ---------------------------------------------------------------------------
// Dials
// ---------------------------------------------------------------------------

export function isDialTensorName(name) {
  const text = String(name || '')
  return text.includes('dials_shift')
    || text === DIAL_BIAS_NAMES[0]
    || text === DIAL_BIAS_NAMES[1]
    || text.endsWith('.condition_proj.diff_b')
}

export function hasDialTensorKeys(tensorKeys) {
  if (!Array.isArray(tensorKeys) || !tensorKeys.length) return false
  return tensorKeys.some((key) => isDialTensorName(key))
}

export function isDialFileName(value) {
  const name = baseName(value).toLowerCase()
  return /(?:^|[^a-z0-9])dials?(?:[^a-z0-9]|$)/.test(name)
}

export function normalizeDialEntry(raw) {
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (!text) return { name: '', strength: 1, hold: false }
    const parts = text.split(':')
    const name = bareAssetId(parts[0], { stripExt: true })
    const strength = parts.length > 1 && parts[1] !== '' ? parseStrictFinite(parts[1], 1) : 1
    const holdText = parts.length > 2 ? String(parts[2] || '').trim().toLowerCase() : ''
    const hold = holdText === 'hold' || holdText === 'on' || holdText === 'true' || holdText === '1'
    return { name, strength, hold }
  }
  const src = raw && typeof raw === 'object' ? raw : {}
  const name = bareAssetId(src.name || src.id || src.path || '', { stripExt: true })
  const strength = parseStrictFinite(src.strength, 1)
  const hold = src.hold === true || ['hold', 'on', 'true', '1'].includes(String(src.hold || '').trim().toLowerCase())
  return { name, strength, hold }
}

export function validateDialEntry(raw) {
  const entry = normalizeDialEntry(raw)
  if (!entry.name) {
    return { ok: false, error: 'Dial 名称必须是不含路径分隔符或盘符的裸文件名', normalized: null }
  }
  if (!Number.isFinite(entry.strength)) {
    return { ok: false, error: `Dial「${entry.name}」强度必须是有限数字`, normalized: null }
  }
  return { ok: true, error: '', normalized: entry }
}

export function validateDialList(list, { isIdeogram = false } = {}) {
  const items = Array.isArray(list) ? list : (list ? [list] : [])
  const errors = []
  const normalized = []
  if (!items.length) return { ok: true, errors, normalized }
  if (isIdeogram) {
    return { ok: false, errors: ['Ideogram 4.6 不支持 Dials 转向向量'], normalized: [] }
  }
  for (const raw of items) {
    const res = validateDialEntry(raw)
    if (!res.ok) errors.push(res.error)
    else normalized.push(res.normalized)
  }
  return { ok: errors.length === 0, errors, normalized }
}

export function buildDialSpec(raw) {
  const res = validateDialEntry(raw)
  if (!res.ok) return ''
  const { name, strength, hold } = res.normalized
  if (hold) return `${name}:${trimNumber(strength)}:hold`
  if (strength !== 1) return `${name}:${trimNumber(strength)}`
  return name
}
