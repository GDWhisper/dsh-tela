// Pure rules for resumable chunked downloads and bounded installer-cache
// cleanup. Zero Node built-in imports so tests exercise every branch directly.

export const RESUME_TTL_MS = 24 * 60 * 60 * 1000
export const STALE_ARCHIVE_IDLE_MS = 10 * 60 * 1000
export const STALE_STAGE_DIR_IDLE_MS = 60 * 60 * 1000
export const CACHE_SWEEP_INTERVAL_MS = 10 * 60 * 1000

// Split [0, total) into contiguous, non-empty byte ranges whose `index` maps
// directly to the part-<index> file name on disk.
export function planChunkRanges(total, requestedCount = 6) {
  const safeTotal = Math.max(0, Math.floor(Number(total) || 0))
  if (safeTotal <= 0) throw new Error('下载大小未知')
  const wantCount = Math.max(1, Math.min(24, Math.floor(Number(requestedCount) || 6), safeTotal))
  const size = Math.ceil(safeTotal / wantCount)
  const ranges = []
  for (let i = 0; i < wantCount; i += 1) {
    const start = i * size
    if (start >= safeTotal) break
    const end = Math.min(safeTotal - 1, (i + 1) * size - 1)
    ranges.push({ index: ranges.length, start, end, need: end - start + 1 })
  }
  return ranges
}

export function hasValidResumeMetaShape(meta) {
  return Boolean(
    meta && typeof meta === 'object'
    && typeof meta.key === 'string' && meta.key.length > 0
    && Number.isFinite(meta.size) && meta.size > 0
    && Number.isInteger(meta.count) && meta.count > 0
    && Number.isFinite(meta.createdAt) && meta.createdAt > 0,
  )
}

// A .parts folder is resumable only for the exact same release asset, chunk
// layout, and first-download timestamp within `ttlMs` (no indefinite renewal).
export function canResumeParts(meta, { key, total, count, now = Date.now() }, ttlMs = RESUME_TTL_MS) {
  if (!hasValidResumeMetaShape(meta)) return false
  const age = now - meta.createdAt
  return meta.key === key
    && meta.size === total
    && meta.count === count
    && age >= -60000
    && age < ttlMs
}

// Decide how to run one chunk attempt from the bytes already persisted on disk.
export function planPartDownload(start, end, existingSize) {
  const need = end - start + 1
  const raw = Number(existingSize)
  const existing = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0
  if (existing === need) return { complete: true, reset: false, append: false, rangeStart: start }
  if (existing > need) return { complete: false, reset: true, append: false, rangeStart: start }
  return { complete: false, reset: false, append: existing > 0, rangeStart: start + existing }
}

// Given entries inside the dedicated tela-install folder, return names that may
// be deleted right now. Never touches symlinks, unknown file types, or anything
// while an installer is running. `meta` is the parsed .parts meta.json (or null).
export function selectStaleCacheEntries(entries, { running = false, now = Date.now(), resumeTtlMs = RESUME_TTL_MS } = {}) {
  if (running) return []
  const remove = []
  for (const entry of entries || []) {
    if (!entry || typeof entry.name !== 'string' || entry.kind === 'symlink') continue
    if (entry.kind === 'dir') {
      if (entry.name.endsWith('.parts')) {
        const meta = entry.meta
        const fresh = hasValidResumeMetaShape(meta)
          && (now - meta.createdAt) >= -60000
          && (now - meta.createdAt) < resumeTtlMs
        if (!fresh) remove.push(entry.name)
      } else if (entry.name.startsWith('extract-') || entry.name === 'ffmpeg-extract') {
        if (now - Number(entry.mtimeMs || 0) > STALE_STAGE_DIR_IDLE_MS) remove.push(entry.name)
      }
    } else if (entry.kind === 'file' && /\.(?:zip|7z)$/i.test(entry.name)) {
      if (now - Number(entry.mtimeMs || 0) > STALE_ARCHIVE_IDLE_MS) remove.push(entry.name)
    }
  }
  return remove
}
