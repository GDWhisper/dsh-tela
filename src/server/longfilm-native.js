// Pure validation and option builders for Tela v0.6.1 native windowed
// long-video generation (window_*) and storyboard shots (`shots` array).
//
// Zero Node built-in imports so both backend and browser bundle can share it.

export const MAX_STORYBOARD_SHOTS = 64
export const WINDOW_BLEND_MODES = ['auto', 'average', 'pin', 'warmup']
export const WINDOW_ROPE_MODES = ['local', 'global']
export const MULTISTEP_SAMPLERS = [
  'res_multistep', 'dpmpp_2m', 'dpmpp_2m_sde', 'er_sde', 'dpmpp_3m_sde',
]

export function normalizeWindowBlend(raw) {
  const text = String(raw === undefined || raw === null ? '' : raw).trim().toLowerCase()
  if (!text || text === 'auto') return { ok: true, value: 'auto', mode: 'auto', steps: null, carry: null, error: '' }
  if (text === 'average') return { ok: true, value: 'average', mode: 'average', steps: 0, carry: null, error: '' }
  const parts = text.split(':')
  const mode = parts[0]
  if (mode !== 'pin' && mode !== 'warmup') {
    return { ok: false, value: '', mode: '', steps: null, carry: null, error: 'window-blend 仅支持 auto、average、pin[:帧数] 或 warmup[:步数[:帧数]]' }
  }
  if (mode === 'pin') {
    if (parts.length > 2) {
      return { ok: false, value: '', mode: '', steps: null, carry: null, error: 'window-blend pin 最多带 1 个 carry_frames 参数' }
    }
    if (parts.length === 1 || !parts[1] || parts[1] === 'auto' || parts[1] === 'full') {
      return { ok: true, value: parts[1] ? `pin:${parts[1]}` : 'pin', mode: 'pin', steps: null, carry: parts[1] || 'auto', error: '' }
    }
    if (!/^\d+$/.test(parts[1]) || Number(parts[1]) < 5) {
      return { ok: false, value: '', mode: '', steps: null, carry: null, error: 'window-blend carry_frames 必须是 >= 5 的整数，或 auto / full' }
    }
    return { ok: true, value: `pin:${parts[1]}`, mode: 'pin', steps: null, carry: Number(parts[1]), error: '' }
  }
  // warmup[:steps[:carry_frames]]
  if (parts.length > 3) {
    return { ok: false, value: '', mode: '', steps: null, carry: null, error: 'window-blend warmup 最多带 2 个参数（steps:carry_frames）' }
  }
  let steps = null
  if (parts.length >= 2 && parts[1] && parts[1] !== 'auto') {
    if (!/^\d+$/.test(parts[1]) || Number(parts[1]) < 1) {
      return { ok: false, value: '', mode: '', steps: null, carry: null, error: 'window-blend warmup steps 必须是 >= 1 的整数（0 步请改用 average）' }
    }
    steps = Number(parts[1])
  }
  let carry = null
  if (parts.length === 3 && parts[2] && parts[2] !== 'auto') {
    if (!/^\d+$/.test(parts[2]) || Number(parts[2]) < 5) {
      return { ok: false, value: '', mode: '', steps: null, carry: null, error: 'window-blend carry_frames 必须是 >= 5 的整数，或 auto' }
    }
    carry = Number(parts[2])
  }
  const normalized = ['warmup']
  if (parts.length >= 2 && parts[1]) normalized.push(parts[1])
  if (parts.length === 3 && parts[2]) normalized.push(parts[2])
  return { ok: true, value: normalized.join(':'), mode: 'warmup', steps, carry, error: '' }
}

export function validateWindowConfig(input = {}, compat = {}) {
  const errors = []
  const warnings = []
  const add = (msg) => { if (!errors.includes(msg)) errors.push(msg) }

  const rawWin = input.windowFrames
  const rawOvl = input.windowOverlap
  const rawRope = String(input.windowRope || 'local').trim().toLowerCase() || 'local'

  const parseNonNeg = (val, label) => {
    if (val === undefined || val === null || val === '') return 0
    const text = String(val).trim().toLowerCase()
    if (!text || text === 'auto' || text === 'off') return 0
    if (!/^\d+$/.test(text)) {
      add(`${label} 必须是非负整数（或 auto / off）`)
      return null
    }
    return Number(text)
  }

  const windowFrames = parseNonNeg(rawWin, 'window-frames')
  const windowOverlap = parseNonNeg(rawOvl, 'window-overlap')
  if (!WINDOW_ROPE_MODES.includes(rawRope)) {
    add('window-rope 仅支持 local 或 global')
  }
  const blend = normalizeWindowBlend(input.windowBlend)
  if (!blend.ok) add(blend.error)

  const active = Boolean(windowFrames && windowFrames > 0)
  if (active) {
    if (compat.kind === 'dwd') add('窗口化长视频（window-frames）不能与 DWD 适配器同用')
    if (compat.hasControlnet) add('窗口化长视频（window-frames）不能与 ControlNet 同用')
    if (compat.spectralOn) add('窗口化长视频（window-frames）不能与 spectral 同用')
    if (compat.latentActive && compat.latentMode === 'split') {
      add('窗口化长视频（window-frames）不能与两阶段拆步（S1+S2）同用，请改用 refine 或同尺寸精修')
    }
    if (Number.isFinite(Number(compat.cfgScale)) && Number(compat.cfgScale) > 1) {
      add('窗口化长视频（window-frames）要求 cfg <= 1.0')
    }
    if (compat.hasGuidance || compat.hasSlg) {
      add('窗口化长视频（window-frames）不能与非线性 guidance 或 slg 同用')
    }
    if (Number(compat.keyframeUntil) > 0) {
      add('窗口化长视频（window-frames）不能与 keyframe-until > 0 同用')
    }
    if (windowOverlap !== null && windowFrames !== null && windowOverlap >= windowFrames) {
      add('window-overlap 必须小于 window-frames')
    }
    const sampler = String(compat.sampler || '').trim().toLowerCase()
    if (blend.ok && (blend.mode === 'average' || blend.mode === 'warmup') && MULTISTEP_SAMPLERS.includes(sampler)) {
      add(`多步采样器 ${sampler} 不能与混合窗口（${blend.mode}）同用，请改用 pin 混合或 euler/lcm/piflow`)
    } else if (blend.ok && blend.mode === 'auto' && MULTISTEP_SAMPLERS.includes(sampler)) {
      warnings.push(`多步采样器 ${sampler} 与混合窗口（${blend.mode}）不兼容，请改用 pin 混合或 euler/lcm/piflow`)
    }
  }

  const options = []
  if (active && windowFrames !== null && windowFrames > 0) options.push('window-frames=' + windowFrames)
  if (active && windowOverlap !== null && windowOverlap > 0) options.push('window-overlap=' + windowOverlap)
  if (active && blend.ok && blend.value && blend.value !== 'auto') options.push('window-blend=' + blend.value)
  if (active && WINDOW_ROPE_MODES.includes(rawRope) && rawRope !== 'local') options.push('window-rope=' + rawRope)

  return {
    ok: errors.length === 0,
    active,
    errors,
    warnings,
    normalized: {
      windowFrames: windowFrames || 0,
      windowOverlap: windowOverlap || 0,
      windowBlend: blend.ok ? blend.value : 'auto',
      windowRope: WINDOW_ROPE_MODES.includes(rawRope) ? rawRope : 'local',
    },
    options,
  }
}

export function splitWindowPromptBeats(text) {
  const raw = String(text || '').trim()
  if (!raw) return { beats: [], warning: '' }
  if (raw.includes('||') && !/\s\|\|\s/.test(raw)) {
    return { beats: [raw], warning: '检测到 || 但两侧缺少空格；Tela 要求用 " || " 分隔分窗提示词' }
  }
  if (/\s\|\|\s/.test(raw)) {
    const beats = raw.split(/\s+\|\|\s+/).map((s) => s.trim()).filter(Boolean)
    return { beats, warning: beats.length < 2 ? '有效分窗提示词不足 2 段，将对全部窗口使用整段提示词' : '' }
  }
  return { beats: [raw], warning: '' }
}

export function validateShotsArray(rawShots, { hasTopLevelPrompt = false, isRemix = false } = {}) {
  const errors = []
  const add = (msg) => { if (!errors.includes(msg)) errors.push(msg) }
  if (!Array.isArray(rawShots) || rawShots.length === 0) {
    return { ok: false, errors: ['shots 必须是非空镜头数组'], normalized: [] }
  }
  if (rawShots.length > MAX_STORYBOARD_SHOTS) {
    add(`shots 最多支持 ${MAX_STORYBOARD_SHOTS} 个镜头，当前为 ${rawShots.length} 个`)
  }
  if (hasTopLevelPrompt) {
    add('shots 故事板不能与顶层 prompt 同时使用（请在各镜头内填写 prompt）')
  }
  if (isRemix) {
    add('shots 故事板不能与 remix 重混同时使用')
  }
  const normalized = []
  for (let i = 0; i < rawShots.length; i += 1) {
    const raw = rawShots[i]
    if (!raw || typeof raw !== 'object') {
      add(`第 ${i + 1} 个镜头格式无效`)
      continue
    }
    const prompt = String(raw.prompt || '').trim()
    if (!prompt) {
      add(`第 ${i + 1} 个镜头缺少 prompt 提示词`)
      continue
    }
    const shot = { prompt }
    if (raw.prompt_neg !== undefined && String(raw.prompt_neg).trim()) {
      shot.prompt_neg = String(raw.prompt_neg).trim()
    }
    const hasFramesField = raw.frames !== undefined && raw.frames !== null && String(raw.frames).trim() !== ''
    const hasSecondsField = raw.seconds !== undefined && raw.seconds !== null && String(raw.seconds).trim() !== ''
    if (hasFramesField && hasSecondsField) {
      add(`第 ${i + 1} 个镜头不能同时指定 frames 和 seconds`)
      continue
    }
    if (hasFramesField) {
      const f = Number(raw.frames)
      if (!Number.isInteger(f) || f < 1) {
        add(`第 ${i + 1} 个镜头 frames 必须是正整数`)
        continue
      }
      shot.frames = f
    } else if (hasSecondsField) {
      const s = Number(raw.seconds)
      if (!Number.isFinite(s) || s <= 0) {
        add(`第 ${i + 1} 个镜头 seconds 必须是大于 0 的数字`)
        continue
      }
      shot.seconds = s
    }
    if (raw.seed !== undefined && raw.seed !== null && String(raw.seed).trim() !== '') {
      shot.seed = raw.seed
    }
    if (raw.cfg !== undefined && raw.cfg !== null && String(raw.cfg).trim() !== '') {
      const cfgVal = Number(raw.cfg)
      if (!Number.isFinite(cfgVal) || cfgVal < 0) {
        add(`第 ${i + 1} 个镜头 cfg 必须是非负数字`)
        continue
      }
      shot.cfg = cfgVal
    }
    if (raw.chain !== undefined) shot.chain = Boolean(raw.chain)
    else if (raw.continue !== undefined) shot.chain = Boolean(raw.continue)
    if (raw.first_frame) shot.first_frame = String(raw.first_frame).trim()
    if (raw.last_frame) shot.last_frame = String(raw.last_frame).trim()
    if (raw.refmod) shot.refmod = raw.refmod
    if (raw.ref) shot.ref = raw.ref
    normalized.push(shot)
  }
  return { ok: errors.length === 0, errors, normalized }
}
