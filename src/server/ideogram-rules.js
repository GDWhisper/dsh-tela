// Pure geometry, reference-token budget, and snapback rules aligned with Tela v0.6.1
// (models/ideogram4/options.cpp, models/ideogram4/pipeline.cpp, models/h3/geometry.cpp).
// Zero Node built-in imports so both server services and the browser bundle share one source of truth.

export const IDEOGRAM_ALIGN = 16
export const IDEOGRAM_MIN_SIDE = 256
export const IDEOGRAM_MAX_SIDE = 8192
export const IDEOGRAM_MAX_AREA = 4096 * 4096 // 16,777,216 pixels
export const IDEOGRAM_MAX_ASPECT = 6
export const IDEOGRAM_REF_MAX_TOKENS = 20480
export const H3_SIZE_ALIGN = 32

export const IDEOGRAM_MESSAGES = Object.freeze({
  badSizeFormat: '尺寸格式不正确：应为 宽x高（例如 1024x1024）',
  notMultiple16: 'Ideogram 4.6 要求宽高为 16 的倍数',
  outOfRangeSide: 'Ideogram 4.6 要求短边 >= 256 且长边 <= 8192',
  maxArea: 'Ideogram 4.6 要求总像素不超过 4096x4096（16.77 MP）',
  maxAspect: 'Ideogram 4.6 要求宽高比不超过 6:1',
  refTokensExceeded: 'Ideogram 4.6 参考图总 token 预算超过上限 20480',
  h3NotMultiple32: 'H3 模型要求输出宽高为 32 的正整数倍',
  snapbackNoRefs: '未添加参考图，snapback 不会生效',
  snapbackCanvas: '使用底图 canvas 重绘时，snapback 不会生效',
  snapbackMismatch: '输出尺寸与第一张参考图原始尺寸不一致，snapback 将静默失效',
})

export function parseSizePair(raw) {
  const text = String(raw === undefined || raw === null ? '' : raw).trim().replace(/[×✕✖＊*]/g, 'x')
  if (!text) return null
  const m = /^(\d{1,6})x(\d{1,6})$/i.exec(text)
  if (!m) return null
  const width = Number(m[1])
  const height = Number(m[2])
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) return null
  return { width, height }
}

// Mirrors Ideogram 4.6 reference snap:
// scale = min(1, sqrt(16777216 / (w * h))), nw = max(32, floor(w * scale) / 32 * 32)
export function snapIdeogramRefDims(width, height) {
  const w = Number(width)
  const h = Number(height)
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null
  const area = w * h
  const scale = Math.min(1, Math.sqrt(IDEOGRAM_MAX_AREA / area))
  const nw = Math.max(32, Math.floor(Math.floor(w * scale) / 32) * 32)
  const nh = Math.max(32, Math.floor(Math.floor(h * scale) / 32) * 32)
  return { width: nw, height: nh }
}

export function ideogramRefTokens(refDims) {
  let total = 0
  const perRef = []
  for (const dim of Array.isArray(refDims) ? refDims : []) {
    if (!dim || !(Number(dim.width) > 0) || !(Number(dim.height) > 0)) continue
    const snapped = snapIdeogramRefDims(dim.width, dim.height)
    if (!snapped) continue
    const tokens = (snapped.width / 32) * (snapped.height / 32)
    perRef.push({ width: snapped.width, height: snapped.height, tokens })
    total += tokens
  }
  return { total, perRef }
}

export function suggestIdeogramSize(width, height) {
  const w = Number(width)
  const h = Number(height)
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null
  let rw = w
  let rh = h
  const maxDim = Math.max(rw, rh)
  const minDim = Math.min(rw, rh)
  if (minDim > 0 && maxDim / minDim > IDEOGRAM_MAX_ASPECT) {
    if (rw >= rh) rw = rh * IDEOGRAM_MAX_ASPECT
    else rh = rw * IDEOGRAM_MAX_ASPECT
  }
  if (Math.max(rw, rh) > IDEOGRAM_MAX_SIDE) {
    const s = IDEOGRAM_MAX_SIDE / Math.max(rw, rh)
    rw *= s
    rh *= s
  }
  if (rw * rh > IDEOGRAM_MAX_AREA) {
    const s = Math.sqrt(IDEOGRAM_MAX_AREA / (rw * rh))
    rw *= s
    rh *= s
  }
  if (Math.min(rw, rh) < IDEOGRAM_MIN_SIDE) {
    const s = IDEOGRAM_MIN_SIDE / Math.min(rw, rh)
    rw *= s
    rh *= s
  }
  let sw = Math.max(IDEOGRAM_MIN_SIDE, Math.min(IDEOGRAM_MAX_SIDE, Math.round(rw / IDEOGRAM_ALIGN) * IDEOGRAM_ALIGN))
  let sh = Math.max(IDEOGRAM_MIN_SIDE, Math.min(IDEOGRAM_MAX_SIDE, Math.round(rh / IDEOGRAM_ALIGN) * IDEOGRAM_ALIGN))
  while (sw * sh > IDEOGRAM_MAX_AREA && Math.max(sw, sh) > IDEOGRAM_MIN_SIDE) {
    if (sw >= sh) sw -= IDEOGRAM_ALIGN
    else sh -= IDEOGRAM_ALIGN
  }
  return { width: sw, height: sh, text: `${sw}x${sh}` }
}

export function validateIdeogramGeometry({ width, height, refDims = [], checkSize = true } = {}) {
  const errors = []
  let suggestedSize = null
  if (checkSize) {
    const w = Number(width)
    const h = Number(height)
    if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w <= 0 || h <= 0) {
      errors.push(IDEOGRAM_MESSAGES.badSizeFormat)
    } else {
      const minSide = Math.min(w, h)
      const maxSide = Math.max(w, h)
      if (w % IDEOGRAM_ALIGN !== 0 || h % IDEOGRAM_ALIGN !== 0) {
        errors.push(`${IDEOGRAM_MESSAGES.notMultiple16}（当前 ${w}x${h}）`)
      }
      if (minSide < IDEOGRAM_MIN_SIDE || maxSide > IDEOGRAM_MAX_SIDE) {
        errors.push(`${IDEOGRAM_MESSAGES.outOfRangeSide}（当前 ${w}x${h}）`)
      }
      if (w * h > IDEOGRAM_MAX_AREA) {
        errors.push(`${IDEOGRAM_MESSAGES.maxArea}（当前 ${w}x${h}，${(w * h / 1000000).toFixed(2)} MP）`)
      }
      if (minSide > 0 && maxSide > IDEOGRAM_MAX_ASPECT * minSide) {
        errors.push(`${IDEOGRAM_MESSAGES.maxAspect}（当前 ${(maxSide / minSide).toFixed(2)}:1）`)
      }
      if (errors.length) suggestedSize = suggestIdeogramSize(w, h)
    }
  }
  const { total: tokenCount, perRef } = ideogramRefTokens(refDims)
  if (tokenCount > IDEOGRAM_REF_MAX_TOKENS) {
    errors.push(`${IDEOGRAM_MESSAGES.refTokensExceeded}（当前约 ${tokenCount}，请减少参考图或降低分辨率）`)
  }
  return {
    ok: errors.length === 0,
    errors,
    tokenCount,
    maxTokens: IDEOGRAM_REF_MAX_TOKENS,
    perRef,
    suggestedSize,
  }
}

export function validateH3ImageSize(rawSize) {
  const text = String(rawSize === undefined || rawSize === null ? '' : rawSize).trim()
  if (!text) return { ok: true, error: '', width: 0, height: 0, suggestedSize: null }
  const pair = parseSizePair(text)
  if (!pair) return { ok: false, error: IDEOGRAM_MESSAGES.badSizeFormat, width: 0, height: 0, suggestedSize: null }
  if (pair.width % H3_SIZE_ALIGN !== 0 || pair.height % H3_SIZE_ALIGN !== 0) {
    const sw = Math.max(H3_SIZE_ALIGN, Math.round(pair.width / H3_SIZE_ALIGN) * H3_SIZE_ALIGN)
    const sh = Math.max(H3_SIZE_ALIGN, Math.round(pair.height / H3_SIZE_ALIGN) * H3_SIZE_ALIGN)
    return {
      ok: false,
      error: `${IDEOGRAM_MESSAGES.h3NotMultiple32}（当前 ${pair.width}x${pair.height}，建议 ${sw}x${sh}）`,
      width: pair.width,
      height: pair.height,
      suggestedSize: { width: sw, height: sh, text: `${sw}x${sh}` },
    }
  }
  return { ok: true, error: '', width: pair.width, height: pair.height, suggestedSize: null }
}

// Mirrors ideogram4/pipeline.cpp:807-813:
// opts.snapback && !refs.empty() && !canvas.active && finalW === refs[0].width && finalH === refs[0].height
export function analyzeSnapback({ enabled = true, hasCanvas = false, firstRefDims = null, targetWidth = 0, targetHeight = 0 } = {}) {
  const isOn = Boolean(enabled)
  if (!isOn) {
    return { active: false, silentNoop: false, reason: '', targetSize: '' }
  }
  if (hasCanvas) {
    return { active: false, silentNoop: true, reason: IDEOGRAM_MESSAGES.snapbackCanvas, targetSize: '' }
  }
  const rw = firstRefDims ? Number(firstRefDims.width) : 0
  const rh = firstRefDims ? Number(firstRefDims.height) : 0
  if (!(rw > 0) || !(rh > 0)) {
    return { active: false, silentNoop: false, reason: '', targetSize: '' }
  }
  const targetSize = `${rw}x${rh}`
  const tw = Number(targetWidth)
  const th = Number(targetHeight)
  // Upstream ideogram4/pipeline.cpp:355-361, 804-813: when --size is omitted,
  // output_size defaults to exact refs[0] dims and bicubic-resizes back before
  // apply_snapback, so snapback is always active when !hasCanvas.
  if (!(tw > 0) || !(th > 0)) {
    return { active: true, silentNoop: false, reason: '', targetSize }
  }
  if (tw === rw && th === rh) {
    return { active: true, silentNoop: false, reason: '', targetSize }
  }
  return {
    active: false,
    silentNoop: true,
    reason: `${IDEOGRAM_MESSAGES.snapbackMismatch}（当前 ${tw}x${th}，首图 ${rw}x${rh}）`,
    targetSize,
  }
}
