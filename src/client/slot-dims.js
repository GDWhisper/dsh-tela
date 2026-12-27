// Pure helpers for tracking natural image dimensions per shot slot without
// leaking stale resolutions after clear, replace, broken load, or shot removal.

export function getSlotDims(dimsMap, key, file) {
  if (!dimsMap || !key || !file) return ''
  const entry = dimsMap[key]
  if (!entry || entry.path !== file) return ''
  return typeof entry.text === 'string' ? entry.text : ''
}

export function setSlotDims(dimsMap, key, file, width, height) {
  if (!key || !file) return dimsMap || {}
  if (!(width > 0 && height > 0)) {
    return clearSlotDims(dimsMap, key, file)
  }
  const prev = dimsMap || {}
  const text = width + '×' + height
  const current = prev[key]
  if (current && current.path === file && current.text === text) return prev
  return Object.assign({}, prev, { [key]: { path: file, text } })
}

export function clearSlotDims(dimsMap, key, expectedFile) {
  const prev = dimsMap || {}
  if (!key || !Object.prototype.hasOwnProperty.call(prev, key)) return prev
  if (expectedFile !== undefined && prev[key] && prev[key].path !== expectedFile) return prev
  const next = Object.assign({}, prev)
  delete next[key]
  return next
}

export function clearShotDims(dimsMap, shotId) {
  const prev = dimsMap || {}
  if (!shotId) return prev
  const prefix = shotId + ':'
  let changed = false
  const next = {}
  for (const [k, v] of Object.entries(prev)) {
    if (k.startsWith(prefix)) changed = true
    else next[k] = v
  }
  return changed ? next : prev
}
