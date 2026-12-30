// Pure cross-parameter inference rules for Tela 0.6.1 (spectral, guidance, slg, cfg,
// knots / windowing prerequisites, and H3-only parameter boundaries).
// Zero Node built-in imports so both server services and the browser bundle can
// share one source of truth. Mirrors upstream v0.6.1:
// - engine/options.cpp apply_spectral + validate_spectral_trace
// - models/common/spectral.cpp validate_config / validate_sigmas / parse_items
// - models/common/sampler.h supports_spectral_trace
// - models/common/guidance.h needs_cfg / has_slg / is_default
// - models/h3/options.cpp apply_guidance / apply_slg / parse_knots / check_spectral
// - models/h3/pipeline/encode.cpp guidance cfg / slg controlnet / windowed guards
// - models/h3/pack.cpp cfg > 1 prompt-neg / windowed compatibility guards

import { parseExtraArgs } from '../../engine-settings.js'

export const SPECTRAL_SAMPLERS = Object.freeze(['lcm', 'euler', 'piflow', 'res_multistep', 'dpmpp_2m'])
export const SLG_MAX_BLOCK = 49 // model::block_count === 50 (indices 0..49)
export const SPECTRAL_MIN_START_SIGMA = 0.999
export const PIKA_KNOTS = '1.0,0.972973,0.923077,0.8,0.571429,0.333333,0.0'
export const LIGHTX2V_KNOTS = '1.0,0.976744,0.947368,0.909091,0.857143,0.782609,0.666667,0.461538,0.0'

const M = {
  spectralFormat: 'spectral 格式不正确：仅支持 off、on 或 speed（可带 :delta[:min_scale] 或 :<scale>@<step> 调度表），留空表示不传',
  spectralScheduleEmpty: 'spectral 固定调度表格式不正确：不能为空项，每项须写为 <比例>@<步数> 或 <宽>x<高>@<步数>',
  spectralScheduleStep: 'spectral 固定调度表的步数必须是非负整数，且尺度为正数（(0, 1]）或正偶数宽x高',
  spectralScheduleStart: 'spectral 固定调度表必须从第 0 步开始，且不能有重复步数',
  spectralScheduleShrink: 'spectral 固定调度表的尺寸必须逐级不减（不能从大尺寸往回缩小）',
  spectralDelta: 'spectral 的 delta 必须在 (0, 0.25] 之间（例如 on:0.01 或 speed:0.01）',
  spectralMinScale: 'spectral 的 min_scale 必须为 0（自动）或 (0, 1] 之间的小数（格式为 on:<delta>:<min_scale>）',
  guidanceFormat: 'guidance 格式不正确：支持 off、linear、zero-star[:zero-init]、apg[:eta[:norm_thresh[:momentum]]]、tcfg、norm=<值>[:pre|:post]（多阶段用英文逗号分隔）',
  guidanceOffCombined: 'guidance 的 off / none 不能与其他阶段组合使用',
  guidanceDuplicate: 'guidance 中同类阶段重复（CFG 合并模式 linear/zero-star/apg 只能选一种，tcfg 和 norm 各最多一个）',
  guidanceNormValue: 'guidance 的 norm=<值> 必须是 >= 0 的数字，可选修饰符仅支持 :pre 或 :post',
  guidanceLinearMod: 'guidance 的 linear 不能带修饰参数',
  guidanceZeroStarMod: 'guidance 的 zero-star 仅支持可选修饰符 :zero-init',
  guidanceApgMod: 'guidance 的 apg 格式应为 apg[:eta[:norm_thresh[:momentum]]]，其中 norm_thresh 必须 >= 0',
  guidanceStageUnknown: 'guidance 含无法识别的阶段名：仅支持 linear、zero-star、apg、tcfg、norm=<值> 或 off',
  guidanceNeedsCfg: 'guidance 的非线性阶段（zero-star、apg、tcfg、norm>0）要求 cfg > 1.0；请调高 CFG 或改用 linear / off',
  guidanceWindowed: '窗口化（window-frames > 0）不支持非线性 guidance 或 slg；请将 window-frames 设为 0 或关闭它们',
  slgFormat: 'slg 格式不正确：支持 off 或 <层索引>[:scale=<值>][:range=<起>..<止>][:rescale=<值>]，例如 7,8:scale=2.5:range=0.1..0.5',
  slgBlocks: 'slg 层索引必须是 0 到 49 的整数或起止范围（如 7,8 或 7..9），且满足 起 <= 止',
  slgOffMod: 'slg 的 off / none 不能带修饰参数',
  slgModifierFormat: 'slg 修饰参数格式应为 key=value（仅支持 scale、range、rescale，且各不能重复）',
  slgScale: 'slg 的 scale 必须是 >= 0 的数字',
  slgRange: 'slg 的 range 必须满足 0 <= 起始 <= 结束 <= 1（例如 range=0.01..0.15）',
  slgRescale: 'slg 的 rescale 必须在 [0, 1] 之间',
  slgControlnet: 'slg 不能与 ControlNet 同用（跳层后没有残差可注入；请关闭 slg 或移除 controlnet）',
  cfgNegative: 'CFG 必须是非负数字',
  cfgNeedsPromptNeg: 'cfg > 1.0 时必须填写非空的负面提示词（prompt-neg），否则引擎会拒绝渲染',
  windowedCfg: '窗口化（window-frames > 0）不支持 cfg > 1.0（请将 cfg 设为 1.0 或关闭窗口化）',
  dwdCfg: 'DWD（pi-H3 1.5）不支持 cfg > 1.0（请保持 cfg 为 1.0）',
  spectralIdeogram: 'spectral 仅 H3 模型支持，Ideogram 4.6 不支持频谱加速（请留空或设为 off）',
  guidanceIdeogram: 'guidance 是 H3 专属参数，Ideogram 4.6 不支持（请留空或设为 off）',
  slgIdeogram: 'slg 是 H3 专属参数，Ideogram 4.6 不支持（请留空或设为 off）',
  spectralWindowFrames: 'spectral 不能与 window-frames 窗口化同用（请关闭 spectral 或将 window-frames 设为 0）',
  spectralDub: 'spectral 不能与 dub（音画锁定）同用（请关闭 spectral 或移除 dub）',
  spectralExtend: 'spectral 不能与 extend（视频续写）同用（请关闭 spectral 或移除 extend）',
  spectralGuidance: 'spectral 不能与 guidance 非线性引导阶段同用（可将 guidance 改为 linear / off，或关闭 spectral）',
  spectralSlg: 'spectral 不能与 slg 跳层引导同用（请将 slg 设为 off 或关闭 spectral）',
  spectralRemake: 'spectral 不能与 remake 模式同用（人物/场景替换默认 remake=on；请关闭 spectral 或关闭 remake）',
  spectralDiffDiffusion: 'spectral 不能与 diff-diffusion=on 同用（请改为 off/auto 或关闭 spectral）',
  spectralCanvas: 'spectral 不能与 canvas（底图）同用（请关闭 spectral 或不使用 canvas 底图）',
  spectralRepaintCanvas: '重绘（repaint）任务始终上传底图 canvas，而 spectral 禁止与 canvas 同用，因此重绘版本不能开启 spectral',
  spectralMask: 'spectral 不能与 mask（局部重绘遮罩）同用（请关闭 spectral 或不使用遮罩）',
  spectralFacefix: 'spectral 不能与 facefix（面部修复）同用（请关闭 spectral 或关闭 facefix）',
  spectralStopAfter: 'spectral 不能与 stop-after-step（提前停止）同用',
  spectralResumeStep: 'spectral 不能与 resume-step（断点续采）同用',
  spectralControlnet: 'spectral 不能与 ControlNet 同用',
  spectralLatentUpscaler: 'spectral 不能与 latent-upscaler（二采潜空间放大）同用（二采版本不能开启 spectral）',
  spectralKeyframeUntil: 'spectral 要求 keyframe-until 为 0（当前设置 > 0；替换类默认 0.9，请在调度参数中改为 0 或关闭 spectral）',
  spectralDenoise: 'spectral 要求 denoise = 1 从纯噪声完整去噪，不支持 denoise < 1（请提高降噪强度至 1 或关闭 spectral）',
  spectralSampler: 'spectral 需要单阶段采样器（lcm、euler、piflow、res_multistep 或 dpmpp_2m）；当前 sampler 不支持，请更换采样器或关闭 spectral',
  spectralKnotsStart: 'spectral 要求从纯噪声起步（Sigma 首值必须 >= 0.999）；当前 Sigma 首值偏小，请调整 Sigma 列表或关闭 spectral',
}

export const INFERENCE_MESSAGES = Object.freeze(Object.assign({}, M))

export const INFERENCE_ROLE_LABELS = {
  spectral: '频谱加速 (spectral)',
  guidance: '引导策略 (guidance)',
  slg: '跳层引导 (slg)',
  cfg: 'CFG',
  'prompt-neg': '负面提示词 (prompt-neg)',
  sampler: '采样方式',
  'window-frames': '窗口化 (window-frames)',
  knots: 'Sigma 值',
}

export function normalizeKnotText(value) {
  const parts = String(value === undefined || value === null ? '' : value)
    .split(',')
    .map((item) => item.trim())
  // Tela splits on commas and then parses every item, including an empty tail.
  // Reject empties here and normalize accepted numeric spellings for the preset.
  if (parts.length < 2 || parts.some((item) => !/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(item))) {
    return ''
  }
  const numbers = parts.map((item) => Number(item))
  if (numbers.some((n) => !Number.isFinite(n))) return ''
  return numbers.map((n) => String(n)).join(',')
}

export function knotsValid(value) {
  const normalized = normalizeKnotText(value)
  if (!normalized) return false
  const parts = normalized.split(',').map((item) => Number(item))
  if (parts.length < 2 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 1)) return false
  if (Math.abs(parts[parts.length - 1]) > 1e-9) return false
  for (let i = 1; i < parts.length; i += 1) if (!(parts[i] < parts[i - 1])) return false
  return true
}

function strictNumber(text) {
  const t = String(text === undefined || text === null ? '' : text).trim()
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(t)) return NaN
  const n = Number(t)
  return Number.isFinite(n) ? n : NaN
}

function strictInt(text) {
  const t = String(text === undefined || text === null ? '' : text).trim()
  if (!/^[+-]?\d+$/.test(t)) return NaN
  const n = Number(t)
  return Number.isSafeInteger(n) ? n : NaN
}

function isToggleOn(value) {
  if (value === true) return true
  if (value === false || value === undefined || value === null) return false
  return ['on', '1', 'true'].includes(String(value).trim().toLowerCase())
}

function isDiffDiffusionOn(value) {
  return ['on', '1', 'true'].includes(String(value === undefined || value === null ? '' : value).trim().toLowerCase())
}

function pathValueActive(value) {
  const text = String(value === undefined || value === null ? '' : value).trim()
  if (!text) return false
  return !['off', 'none', '0', 'false'].includes(text.toLowerCase())
}

function latentUpscalerParamActive(value) {
  const text = String(value === undefined || value === null ? '' : value).trim().toLowerCase()
  if (!text || text === 'off' || text === 'none') return false
  return true
}

function nonNegIntOrOff(value) {
  const text = String(value === undefined || value === null ? '' : value).trim().toLowerCase()
  if (!text || text === 'auto' || text === 'off') return 0
  const n = strictInt(text)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

// ---------------------------------------------------------------------------
// spectral syntax & config validation (engine/options.cpp apply_spectral)
// ---------------------------------------------------------------------------

function validateSpectralSchedule(scheduleText) {
  const rawItems = String(scheduleText || '').split(',')
  const items = []
  for (const raw of rawItems) {
    const piece = raw.trim()
    if (!piece) return M.spectralScheduleEmpty
    const at = piece.indexOf('@')
    if (at <= 0) return M.spectralScheduleEmpty
    const step = strictInt(piece.slice(at + 1))
    if (!Number.isFinite(step) || step < 0) return M.spectralScheduleStep
    const sizeText = piece.slice(0, at).trim()
    if (!sizeText) return M.spectralScheduleStep
    if (sizeText.includes('x')) {
      const parts = sizeText.split('x')
      if (parts.length !== 2) return M.spectralScheduleStep
      const h = strictInt(parts[0])
      const w = strictInt(parts[1])
      if (!Number.isFinite(h) || !Number.isFinite(w) || h <= 0 || w <= 0 || h % 2 !== 0 || w % 2 !== 0) {
        return M.spectralScheduleStep
      }
      items.push({ step, isScale: false, h, w, scale: 0 })
    } else {
      const scale = strictNumber(sizeText)
      if (!(scale > 0 && scale <= 1)) return M.spectralScheduleStep
      items.push({ step, isScale: true, h: 0, w: 0, scale })
    }
  }
  if (!items.length) return M.spectralScheduleEmpty
  items.sort((a, b) => a.step - b.step)
  for (let i = 0; i < items.length; i += 1) {
    if (i === 0 && items[i].step !== 0) return M.spectralScheduleStart
    if (i > 0 && items[i].step === items[i - 1].step) return M.spectralScheduleStart
    if (i > 0) {
      const prev = items[i - 1]
      const next = items[i]
      if (prev.isScale === next.isScale) {
        const shrinks = prev.isScale
          ? next.scale < prev.scale
          : (next.h < prev.h || next.w < prev.w)
        if (shrinks) return M.spectralScheduleShrink
      }
    }
  }
  return ''
}

export function parseSpectralSpec(value) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return { specified: false, active: false, head: '', error: '' }
  }
  const spec = String(value).trim()
  const colon = spec.indexOf(':')
  const head = (colon === -1 ? spec : spec.slice(0, colon)).toLowerCase()
  const rest = colon === -1 ? '' : spec.slice(colon + 1)
  if (head === 'off') {
    if (colon !== -1) return { specified: true, active: false, head, error: M.spectralFormat }
    return { specified: true, active: false, head, error: '' }
  }
  if (head !== 'on' && head !== 'speed') {
    return { specified: true, active: false, head, error: M.spectralFormat }
  }
  if (colon !== -1 && rest.trim() === '') {
    return { specified: true, active: false, head, error: M.spectralFormat }
  }
  if (rest.includes('@')) {
    const scheduleError = validateSpectralSchedule(rest.trim())
    return { specified: true, active: !scheduleError, head, error: scheduleError }
  }
  const parts = colon === -1 ? [] : rest.split(':')
  if (parts.length > 2) {
    return { specified: true, active: false, head, error: M.spectralFormat }
  }
  const delta = parts.length >= 1 ? strictNumber(parts[0]) : 0.01
  if (!(delta > 0 && delta <= 0.25)) {
    return { specified: true, active: false, head, error: M.spectralDelta }
  }
  const minScale = parts.length >= 2 ? strictNumber(parts[1]) : 0
  if (!(minScale === 0 || (minScale > 0 && minScale <= 1))) {
    return { specified: true, active: false, head, error: M.spectralMinScale }
  }
  return { specified: true, active: true, head, error: '' }
}

// ---------------------------------------------------------------------------
// guidance syntax (models/h3/options.cpp apply_guidance, common/guidance.h needs_cfg)
// ---------------------------------------------------------------------------

export function parseGuidanceSpec(value) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return { specified: false, needsCfg: false, isDefault: true, error: '' }
  }
  const low = String(value).trim().toLowerCase()
  const tokens = low.split(',')
  let mode = 'linear'
  let hasMode = false
  let tcfg = false
  let hasTcfg = false
  let normStrength = 0
  let hasNorm = false
  for (const rawTok of tokens) {
    const tok = rawTok.trim()
    if (!tok) return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceFormat }
    if (tok === 'off' || tok === 'none') {
      if (tokens.length > 1) {
        return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceOffCombined }
      }
      break
    }
    if (tok === 'tcfg') {
      if (hasTcfg) return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceDuplicate }
      tcfg = true
      hasTcfg = true
      continue
    }
    if (tok.startsWith('norm=')) {
      if (hasNorm) return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceDuplicate }
      const parts = tok.slice(5).split(':')
      if (!parts[0] || parts.length > 2) {
        return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceNormValue }
      }
      const s = strictNumber(parts[0])
      if (!(s >= 0)) {
        return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceNormValue }
      }
      if (parts.length === 2 && parts[1] !== 'pre' && parts[1] !== 'post') {
        return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceNormValue }
      }
      normStrength = s
      hasNorm = true
      continue
    }
    const parts = tok.split(':')
    const head = parts[0]
    if (head === 'linear') {
      if (hasMode) return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceDuplicate }
      if (parts.length > 1) return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceLinearMod }
      mode = 'linear'
      hasMode = true
    } else if (head === 'zero-star' || head === 'zero_star') {
      if (hasMode) return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceDuplicate }
      if (parts.length > 2 || (parts.length === 2 && parts[1] !== 'zero-init' && parts[1] !== 'zero_init')) {
        return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceZeroStarMod }
      }
      mode = 'zero_star'
      hasMode = true
    } else if (head === 'apg') {
      if (hasMode) return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceDuplicate }
      if (parts.length > 4) return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceApgMod }
      if (parts.length >= 2 && !Number.isFinite(strictNumber(parts[1]))) {
        return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceApgMod }
      }
      if (parts.length >= 3 && !(strictNumber(parts[2]) >= 0)) {
        return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceApgMod }
      }
      if (parts.length === 4 && !Number.isFinite(strictNumber(parts[3]))) {
        return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceApgMod }
      }
      mode = 'apg'
      hasMode = true
    } else {
      return { specified: true, needsCfg: false, isDefault: false, error: M.guidanceStageUnknown }
    }
  }
  const needsCfg = mode !== 'linear' || tcfg || normStrength > 0
  return { specified: true, needsCfg, isDefault: !needsCfg, mode, error: '' }
}

// ---------------------------------------------------------------------------
// slg syntax (models/h3/options.cpp apply_slg, common/guidance.h has_slg)
// ---------------------------------------------------------------------------

export function parseSlgSpec(value) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return { specified: false, hasSlg: false, error: '' }
  }
  const low = String(value).trim().toLowerCase()
  if (low === 'off' || low === 'none') return { specified: true, hasSlg: false, error: '' }
  const parts = low.split(':')
  const blocksSv = parts[0].trim()
  if (blocksSv === 'off' || blocksSv === 'none') {
    return { specified: true, hasSlg: false, error: M.slgOffMod }
  }
  if (!blocksSv) return { specified: true, hasSlg: false, error: M.slgBlocks }
  let hasBlocks = false
  for (const rawTok of blocksSv.split(',')) {
    const tok = rawTok.trim()
    if (!tok) return { specified: true, hasSlg: false, error: M.slgBlocks }
    if (tok.includes('..')) {
      const rangeParts = tok.split('..')
      if (rangeParts.length !== 2) return { specified: true, hasSlg: false, error: M.slgBlocks }
      const lo = strictInt(rangeParts[0])
      const hi = strictInt(rangeParts[1])
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo < 0 || hi > SLG_MAX_BLOCK || lo > hi) {
        return { specified: true, hasSlg: false, error: M.slgBlocks }
      }
    } else {
      const b = strictInt(tok)
      if (!Number.isFinite(b) || b < 0 || b > SLG_MAX_BLOCK) {
        return { specified: true, hasSlg: false, error: M.slgBlocks }
      }
    }
    hasBlocks = true
  }
  let scale = 3
  const seenMod = new Set()
  for (const rawMod of parts.slice(1)) {
    const mod = rawMod.trim()
    const eq = mod.indexOf('=')
    if (!mod || eq <= 0 || eq + 1 >= mod.length) {
      return { specified: true, hasSlg: false, error: M.slgModifierFormat }
    }
    const mk = mod.slice(0, eq).trim()
    const mv = mod.slice(eq + 1).trim()
    if (seenMod.has(mk)) return { specified: true, hasSlg: false, error: M.slgModifierFormat }
    seenMod.add(mk)
    if (mk === 'scale') {
      const s = strictNumber(mv)
      if (!(s >= 0)) return { specified: true, hasSlg: false, error: M.slgScale }
      scale = s
    } else if (mk === 'range') {
      const rParts = mv.split('..')
      if (rParts.length !== 2) return { specified: true, hasSlg: false, error: M.slgRange }
      const a = strictNumber(rParts[0])
      const b = strictNumber(rParts[1])
      if (!(a >= 0 && b <= 1 && a <= b)) return { specified: true, hasSlg: false, error: M.slgRange }
    } else if (mk === 'rescale') {
      const r = strictNumber(mv)
      if (!(r >= 0 && r <= 1)) return { specified: true, hasSlg: false, error: M.slgRescale }
    } else {
      return { specified: true, hasSlg: false, error: M.slgModifierFormat }
    }
  }
  const hasSlg = scale > 0 && hasBlocks
  return { specified: true, hasSlg, error: '' }
}

function item(role, message, path = '') {
  return { role, roleLabel: INFERENCE_ROLE_LABELS[role] || role, message, path }
}

function mergeQuantSpec(existing, incoming) {
  const map = new Map()
  for (const source of [existing, incoming]) {
    const text = String(source || '').trim()
    if (!text) continue
    for (const part of text.split(',')) {
      const seg = part.trim()
      if (!seg) continue
      const eq = seg.indexOf('=')
      if (eq > 0) map.set(seg.slice(0, eq).trim().toLowerCase(), seg.slice(eq + 1).trim())
      else map.set(seg.toLowerCase(), '')
    }
  }
  return [...map.entries()].map(([k, v]) => (v ? `${k}=${v}` : k)).join(',')
}

// Parse global extraArgs (normalized --flag value tokens) into a key/value overlay.
// extraArgs are appended after --preset in serve argv, so later flags win upstream.
export function extraArgsInferenceParams(extraArgsRaw) {
  const text = String(extraArgsRaw || '').trim()
  if (!text) return {}
  let tokens = []
  try {
    tokens = parseExtraArgs(text).tokens
  } catch {
    return {}
  }
  const out = {}
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    if (token === '--offline') continue
    if (!token.startsWith('--')) continue
    const key = token.slice(2)
    const value = tokens[i + 1]
    const strVal = value === undefined ? '' : String(value)
    out[key] = key === 'quant' ? mergeQuantSpec(out[key], strVal) : strVal
    i += 1
  }
  return out
}

export function presetLinesToParams(lines) {
  const out = {}
  for (const line of Array.isArray(lines) ? lines : []) {
    const text = String(line || '').trim()
    if (!text || text.startsWith('#')) continue
    const eq = text.indexOf('=')
    if (eq < 1) continue
    const key = text.slice(0, eq).trim()
    const val = text.slice(eq + 1).trim()
    out[key] = key === 'quant' ? mergeQuantSpec(out[key], val) : val
  }
  return out
}

function effectiveDenoise(params, override) {
  if (override !== undefined && override !== null && String(override).trim() !== '') {
    const n = Number(override)
    return Number.isFinite(n) ? n : null
  }
  const raw = params.denoise
  if (raw === undefined || raw === null || String(raw).trim() === '') return 1
  const n = strictNumber(raw)
  return Number.isFinite(n) ? n : null
}

function effectiveCfg(params) {
  const raw = params.cfg
  if (raw === undefined || raw === null || String(raw).trim() === '') return 1
  return strictNumber(raw)
}

function effectiveWindowFrames(params) {
  return nonNegIntOrOff(params['window-frames'])
}

function effectiveKeyUntil(params) {
  const raw = params['keyframe-until']
  if (raw === undefined || raw === null || String(raw).trim() === '') return 0
  const n = strictNumber(raw)
  return Number.isFinite(n) ? n : 0
}

/**
 * Spectral-specific analysis (also used directly by the model config modal so the
 * dropdown and one-click off action stay aligned with backend validation).
 * conflicts only contains engine-level incompatibilities when spectral itself is active.
 */
export function analyzeSpectralCompatibility(input = {}) {
  const params = input.params || {}
  const kind = String(input.kind || '')
  const pageId = String(input.pageId || '')
  const parsed = parseSpectralSpec(params.spectral)
  const conflicts = []
  const add = (role, message) => conflicts.push(item(role, message))

  if (parsed.active) {
    const windowFrames = input.windowFrames !== undefined
      ? Number(input.windowFrames)
      : effectiveWindowFrames(params)
    if (Number.isFinite(windowFrames) && windowFrames > 0) add('window-frames', M.spectralWindowFrames)

    if (input.hasDub || pathValueActive(params.dub)) add('spectral', M.spectralDub)
    if (input.hasExtend || pathValueActive(params.extend)) add('spectral', M.spectralExtend)

    const guidance = parseGuidanceSpec(params.guidance)
    if (!guidance.error && guidance.needsCfg) add('guidance', M.spectralGuidance)
    const slg = parseSlgSpec(params.slg)
    if (!slg.error && slg.hasSlg) add('slg', M.spectralSlg)

    if (isToggleOn(params.remake)) add('spectral', M.spectralRemake)
    const diffDiffVal = input.diffDiffusion !== undefined ? input.diffDiffusion : params['diff-diffusion']
    if (isDiffDiffusionOn(diffDiffVal)) add('spectral', M.spectralDiffDiffusion)

    // Every job submitted for a non-Ideogram repaint version is a redraw that
    // uploads body.canvas (see engine.js generateImage mode='redraw').
    if (pageId === 'repaint' && kind !== 'ideogram4') {
      add('spectral', M.spectralRepaintCanvas)
    } else {
      const canvasPresent = input.hasCanvas !== undefined ? Boolean(input.hasCanvas) : pathValueActive(params.canvas)
      if (canvasPresent) add('spectral', M.spectralCanvas)
    }
    const maskPresent = input.hasMask !== undefined ? Boolean(input.hasMask) : pathValueActive(params.mask)
    if (maskPresent) add('spectral', M.spectralMask)

    const facefixActive = input.facefix !== undefined ? isToggleOn(input.facefix) : isToggleOn(params.facefix)
    if (facefixActive) add('spectral', M.spectralFacefix)

    if (nonNegIntOrOff(params['stop-after-step']) > 0) add('spectral', M.spectralStopAfter)
    if (nonNegIntOrOff(params['resume-step']) > 0) add('spectral', M.spectralResumeStep)
    if (pathValueActive(params.controlnet) || pathValueActive(input.controlnet)) add('spectral', M.spectralControlnet)

    const latentUp = input.latentUpscalerActive !== undefined
      ? Boolean(input.latentUpscalerActive)
      : (kind === 'latent' || latentUpscalerParamActive(params['latent-upscaler']))
    if (latentUp) add('spectral', M.spectralLatentUpscaler)

    if (effectiveKeyUntil(params) > 0) add('spectral', M.spectralKeyframeUntil)

    const denoise = effectiveDenoise(params, input.denoise)
    if (denoise !== null && denoise < 1) add('spectral', M.spectralDenoise)

    const samplerRaw = String(params.sampler === undefined || params.sampler === null ? '' : params.sampler).trim().toLowerCase()
    // Upstream H3 default is lcm (euler on H3-Image) — both are spectral-compatible.
    const sampler = samplerRaw || 'lcm'
    if (!SPECTRAL_SAMPLERS.includes(sampler)) add('sampler', M.spectralSampler)

    if (params.knots !== undefined && String(params.knots).trim() !== '') {
      const pieces = String(params.knots).split(',').map((s) => Number(String(s).trim()))
      if (pieces.length >= 2 && pieces.every((n) => Number.isFinite(n))) {
        if (pieces[0] < SPECTRAL_MIN_START_SIGMA - 1e-6) add('knots', M.spectralKnotsStart)
      }
    }
  }

  return {
    specified: parsed.specified,
    active: parsed.active,
    formatError: parsed.error,
    conflicts,
    compatible: parsed.active && conflicts.length === 0,
  }
}

/**
 * Unified inference cross-parameter check for H3 and Ideogram model versions or
 * job submissions. Returns { errors: [{ role, roleLabel, message, path }] }.
 */
export function checkInferenceRules(input = {}) {
  const errors = []
  const pageId = String(input.pageId || '')
  const kind = String(input.kind || '')
  const params = input.params && typeof input.params === 'object' ? input.params : {}
  const rawParams = input.rawParams && typeof input.rawParams === 'object' ? input.rawParams : params
  const push = (role, message) => {
    const it = item(role, message)
    if (!errors.some((e) => e.role === it.role && e.message === it.message)) errors.push(it)
  }

  if (pageId === 'upscale') return { errors }

  const ideogram = kind === 'ideogram4' || input.ideogram === true
  if (ideogram) {
    // Ideogram 4.6 is CFG-free Euler and does not support spectral trace; guidance
    // and slg are H3-only option keys and must not leak onto Ideogram sessions.
    for (const source of [rawParams, params]) {
      const sp = source.spectral
      if (sp !== undefined && sp !== null) {
        const text = String(sp).trim().toLowerCase()
        if (text && text !== 'off') push('spectral', M.spectralIdeogram)
      }
      for (const key of ['guidance', 'slg']) {
        const v = source[key]
        if (v === undefined || v === null) continue
        const text = String(v).trim().toLowerCase()
        if (text && text !== 'off' && text !== 'none') push(key, key === 'guidance' ? M.guidanceIdeogram : M.slgIdeogram)
      }
    }
    return { errors }
  }

  // 1. Syntax validation for native specs (suppress dependent cross-errors on bad syntax).
  const guidance = parseGuidanceSpec(params.guidance)
  if (guidance.error) push('guidance', guidance.error)
  const slg = parseSlgSpec(params.slg)
  if (slg.error) push('slg', slg.error)

  const spectral = analyzeSpectralCompatibility(Object.assign({}, input, {
    kind,
    pageId,
    params,
    // On repaint version checks redraw always supplies canvas; callers pass hasCanvas.
  }))
  if (spectral.formatError) push('spectral', spectral.formatError)

  // 2. CFG numeric & prerequisites (upstream cfg_scale default is 1.0).
  const cfg = effectiveCfg(params)
  if (!Number.isFinite(cfg) || cfg < 0) {
    push('cfg', M.cfgNegative)
  } else {
    const promptNeg = String(params['prompt-neg'] === undefined || params['prompt-neg'] === null ? '' : params['prompt-neg']).trim()
    if (cfg > 1 && !promptNeg) push('prompt-neg', M.cfgNeedsPromptNeg)
    const windowFrames = effectiveWindowFrames(params)
    if (windowFrames > 0 && cfg > 1) push('window-frames', M.windowedCfg)
    if (kind === 'dwd' && cfg > 1) push('cfg', M.dwdCfg)
  }

  // 3. Windowed composable guidance / slg bans (pack.cpp has_guidance = !is_default()).
  const windowFrames = effectiveWindowFrames(params)
  if (windowFrames > 0 && ((!guidance.error && guidance.needsCfg) || (!slg.error && slg.hasSlg))) {
    push('window-frames', M.guidanceWindowed)
  }

  // 4. guidance needs cfg > 1.0; slg cannot pair with controlnet (does not itself need cfg>1).
  if (!guidance.error && guidance.needsCfg && Number.isFinite(cfg) && cfg >= 0 && cfg <= 1) {
    push('guidance', M.guidanceNeedsCfg)
  }
  if (!slg.error && slg.hasSlg && (pathValueActive(params.controlnet) || pathValueActive(input.controlnet))) {
    push('slg', M.slgControlnet)
  }

  // 5. Spectral conflicts (only when spectral config itself is valid & active).
  if (!spectral.formatError && spectral.active) {
    for (const conflict of spectral.conflicts) {
      // Avoid noisy duplicate slg/window-frames/guidance/cfg messages already pushed above:
      // spectral conflict messages are distinct and actionable, but dedupe identical role+message.
      if (!errors.some((e) => e.role === conflict.role && e.message === conflict.message)) errors.push(conflict)
    }
  }

  return { errors }
}
