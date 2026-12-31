// Aspect-ratio helpers for "auto" output sizing. Pure so the resolution rules
// can be unit-tested without React. The generation page turns a ratio pair
// plus the megapixel budget into WxH (solveSize), so "auto" only has to pick
// the source media's own dimensions instead of a fixed preset.

export const AUTO_ASPECT = 'auto'

// Parse a preset such as '9:16' into [9, 16]. Anything else (including 'auto')
// returns null so callers can fall back to detected dimensions.
export function parseRatioPreset(value) {
  const parts = String(value || '').split(':').map(Number)
  if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return null
  if (parts[0] <= 0 || parts[1] <= 0) return null
  return parts
}

// Slot dimensions are stored as the display text 'W×H' (see slot-dims.js).
export function parseDimsText(text) {
  const match = /^(\d+)\s*[×xX]\s*(\d+)$/.exec(String(text || '').trim())
  if (!match) return null
  const w = Number(match[1])
  const h = Number(match[2])
  return w > 0 && h > 0 ? { w, h } : null
}

// First filled source slot for the pipeline, in priority order. The slot is
// returned even when its dimensions are still loading (w/h stay 0) so the UI
// can show which source will define the ratio and wait for its probe.
export function firstAutoAspectSource(shot, fields, resolveDims) {
  if (!shot || !Array.isArray(fields)) return null
  for (const field of fields) {
    const path = shot[field]
    if (!path) continue
    const dims = typeof resolveDims === 'function' ? resolveDims(field, path) : null
    const known = dims && Number(dims.w) > 0 && Number(dims.h) > 0
    return {
      field,
      path,
      w: known ? Number(dims.w) : 0,
      h: known ? Number(dims.h) : 0,
    }
  }
  return null
}

// Fit a W×H frame inside a square preview box while preserving its aspect
// ratio. Keeps the preview readable even for extreme panoramas.
export function aspectPreviewRect(width, height, boxSize) {
  const w = Number(width)
  const h = Number(height)
  const box = Number(boxSize)
  if (!(w > 0 && h > 0 && box > 0)) return null
  const scale = Math.min(box / w, box / h)
  return {
    w: Math.max(4, Math.round(w * scale)),
    h: Math.max(4, Math.round(h * scale)),
  }
}

// Common display ratios used to add a familiar approximation when the exact
// reduced ratio is awkward (e.g. 1184×896 -> 37:28 ≈ 4:3).
const COMMON_RATIO_PRESETS = [
  [9, 16], [16, 9], [1, 1], [4, 3], [3, 4], [21, 9], [3, 2], [2, 3],
  [5, 4], [4, 5], [16, 10], [10, 16], [2, 1], [1, 2],
]

function gcd(a, b) {
  while (b) {
    const next = a % b
    a = b
    b = next
  }
  return a
}

// Human-readable ratio for a pixel size. Uses the nearest familiar preset
// (16:9, 4:3, ...) instead of awkward reduced ratios like 37:28 or 43:24;
// exact matches omit 约, close matches read 约4:3 / ≈ 4:3, and only truly
// unusual shapes fall back to the reduced ratio.
export function formatAspectRatio(width, height, lang = 'zh') {
  const w = Math.round(Number(width))
  const h = Math.round(Number(height))
  if (!(w > 0 && h > 0)) return ''
  const value = w / h
  let nearest = null
  for (const [cw, ch] of COMMON_RATIO_PRESETS) {
    const diff = Math.abs(Math.log(value / (cw / ch)))
    if (!nearest || diff < nearest.diff) nearest = { diff, label: cw + ':' + ch }
  }
  if (nearest && nearest.diff <= 0.001) return nearest.label
  if (nearest && nearest.diff <= 0.025) {
    return lang === 'en' ? '≈ ' + nearest.label : '约' + nearest.label
  }
  const divisor = gcd(w, h)
  return (w / divisor) + ':' + (h / divisor)
}

// Preset ratios always win. "auto" uses the detected source dimensions when
// available; otherwise the pipeline default keeps the page usable until the
// image/video probe finishes.
export function resolveAspectParts(ratio, autoSource, fallback) {
  const preset = parseRatioPreset(ratio)
  if (preset) return preset
  if (autoSource && Number(autoSource.w) > 0 && Number(autoSource.h) > 0) {
    return [Number(autoSource.w), Number(autoSource.h)]
  }
  const fallbackParts = parseRatioPreset(Array.isArray(fallback) ? fallback.join(':') : fallback)
  return fallbackParts || [9, 16]
}
