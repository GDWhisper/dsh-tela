// Serialized library index (library.json) and persistent generation history store (history.json).
import { existsSync, promises as fsp } from 'node:fs'
import path from 'node:path'

export const HISTORY_LIMIT = 500
export const MAX_PROMPT_CHARS = 16000
export const MAX_PROMPT_HEAD = 160
export const MAX_ERROR_CHARS = 1000

const VALID_KINDS = new Set(['video', 'image', 'long-video', 'upscale'])
const VALID_STATUSES = new Set(['completed', 'failed', 'cancelled'])

export function roundSeconds(ms) {
  const num = Number(ms)
  if (!Number.isFinite(num) || num < 0) return null
  return Number((num / 1000).toFixed(1))
}

export function normalizePromptHead(text, limit = MAX_PROMPT_HEAD) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  return clean.length > limit ? clean.slice(0, limit) : clean
}

export function compactObject(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {}
  const out = {}
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined || value === null || value === '') continue
    if (Array.isArray(value) && value.length === 0) continue
    out[key] = value
  }
  return out
}

export function buildSessionParamsSummary(version, pageId) {
  if (!version || typeof version !== 'object') return {}
  const params = version.params && typeof version.params === 'object' ? version.params : {}
  const loras = Array.isArray(version.loras)
    ? version.loras
        .filter((item) => item && item.path)
        .map((item) => ({
          name: path.basename(String(item.path)),
          strength: Number.isFinite(Number(item.strength)) ? Number(item.strength) : 1,
          apply: String(item.apply || 'fold').toLowerCase(),
        }))
    : []
  return compactObject({
    pageId: pageId || '',
    scheduleMode: version.scheduleMode || '',
    latentRecipe: version.latentRecipe || '',
    latentPlan: version.latentPlan || '',
    steps: params.steps,
    knots: params.knots,
    cfg: params.cfg,
    sampler: params.sampler,
    shift: params.shift,
    loras,
  })
}

export function normalizeHistoryEntry(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = String(raw.id || '').trim()
  if (!id) return null
  const kind = VALID_KINDS.has(raw.kind) ? raw.kind : 'video'
  const status = VALID_STATUSES.has(raw.status) ? raw.status : 'completed'
  const prompt = String(raw.prompt || '').slice(0, MAX_PROMPT_CHARS)
  const promptHead = normalizePromptHead(raw.promptHead || prompt)
  const createdAt = Number(raw.createdAt) > 0 ? Number(raw.createdAt) : 0
  const startedAt = Number(raw.startedAt) > 0 ? Number(raw.startedAt) : createdAt
  const completedAt = Number(raw.completedAt) > 0 ? Number(raw.completedAt) : 0
  let elapsedMs = Number.isFinite(Number(raw.elapsedMs)) && Number(raw.elapsedMs) >= 0
    ? Math.round(Number(raw.elapsedMs))
    : null
  let elapsedS = Number.isFinite(Number(raw.elapsedS)) && Number(raw.elapsedS) >= 0
    ? Number(Number(raw.elapsedS).toFixed(1))
    : null
  if (elapsedMs === null && elapsedS !== null) elapsedMs = Math.round(elapsedS * 1000)
  if (elapsedS === null && elapsedMs !== null) elapsedS = roundSeconds(elapsedMs)
  if (elapsedMs === null && startedAt > 0 && completedAt >= startedAt) {
    elapsedMs = Math.round(completedAt - startedAt)
    elapsedS = roundSeconds(elapsedMs)
  }
  const errorText = raw.error ? String(raw.error).slice(0, MAX_ERROR_CHARS) : ''
  return compactObject({
    id,
    kind,
    pageId: String(raw.pageId || ''),
    mode: String(raw.mode || ''),
    status,
    name: String(raw.name || ''),
    file: String(raw.file || ''),
    path: String(raw.path || ''),
    source: String(raw.source || ''),
    prompt,
    promptHead,
    model: String(raw.model || ''),
    modelKind: String(raw.modelKind || ''),
    checkpoint: String(raw.checkpoint || ''),
    seed: raw.seed === undefined || raw.seed === null || raw.seed === '' ? null : raw.seed,
    seedRandom: typeof raw.seedRandom === 'boolean' ? raw.seedRandom : null,
    size: String(raw.size || ''),
    width: Number(raw.width) > 0 ? Math.round(Number(raw.width)) : null,
    height: Number(raw.height) > 0 ? Math.round(Number(raw.height)) : null,
    frames: Number(raw.frames) > 0 ? Math.round(Number(raw.frames)) : null,
    seconds: Number.isFinite(Number(raw.seconds)) && Number(raw.seconds) > 0 ? Number(raw.seconds) : null,
    format: String(raw.format || ''),
    bytes: Number(raw.bytes) > 0 ? Math.round(Number(raw.bytes)) : null,
    params: raw.params && typeof raw.params === 'object' && !Array.isArray(raw.params)
      ? compactObject(raw.params)
      : null,
    createdAt: createdAt || null,
    startedAt: startedAt || null,
    completedAt: completedAt || null,
    savedAt: Number(raw.savedAt) > 0 ? Number(raw.savedAt) : null,
    elapsedMs,
    elapsedS,
    error: errorText || null,
  })
}

export function sortHistoryEntries(entries) {
  return entries.slice().sort((a, b) => {
    const ta = Number(a.completedAt || a.savedAt || a.startedAt || a.createdAt || 0)
    const tb = Number(b.completedAt || b.savedAt || b.startedAt || b.createdAt || 0)
    return tb - ta
  })
}

export function summarizeHistory(entries) {
  const summary = {
    total: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
    byKind: {},
  }
  const sums = {}
  for (const entry of entries || []) {
    summary.total += 1
    if (entry.status === 'completed') summary.completed += 1
    else if (entry.status === 'cancelled') summary.cancelled += 1
    else summary.failed += 1
    const kind = entry.kind || 'video'
    if (!sums[kind]) sums[kind] = { count: 0, timedCount: 0, elapsedSum: 0 }
    sums[kind].count += 1
    if (entry.status === 'completed' && Number.isFinite(Number(entry.elapsedS)) && Number(entry.elapsedS) >= 0) {
      sums[kind].timedCount += 1
      sums[kind].elapsedSum += Number(entry.elapsedS)
    }
  }
  for (const [kind, bucket] of Object.entries(sums)) {
    summary.byKind[kind] = {
      count: bucket.count,
      avgElapsedS: bucket.timedCount > 0 ? Number((bucket.elapsedSum / bucket.timedCount).toFixed(1)) : null,
    }
  }
  return summary
}

export function filterHistoryEntries(entries, options = {}) {
  const kind = String(options.kind || 'all').trim().toLowerCase()
  const status = String(options.status || 'all').trim().toLowerCase()
  const query = String(options.q || '').trim().toLowerCase()
  return (entries || []).filter((entry) => {
    if (kind && kind !== 'all' && entry.kind !== kind) return false
    if (status && status !== 'all' && entry.status !== status) return false
    if (!query) return true
    const haystack = [
      entry.name,
      entry.file,
      entry.prompt,
      entry.promptHead,
      entry.model,
      entry.checkpoint,
      entry.source,
      entry.seed !== undefined && entry.seed !== null ? String(entry.seed) : '',
      entry.error,
      entry.size,
      entry.mode,
    ].filter(Boolean).join('\n').toLowerCase()
    return haystack.includes(query)
  })
}

export function createHistoryService(ctx) {
  const { state } = ctx
  let indexQueue = Promise.resolve()
  let historyQueue = Promise.resolve()
  let tmpCounter = 0

  function withIndexLock(task) {
    const next = indexQueue.then(task, task)
    indexQueue = next.catch(() => undefined)
    return next
  }

  function withHistoryLock(task) {
    const next = historyQueue.then(task, task)
    historyQueue = next.catch(() => undefined)
    return next
  }

  function indexFilePath() {
    return state.INDEX_FILE || ''
  }

  function historyFilePath() {
    if (state.HISTORY_FILE) return state.HISTORY_FILE
    if (state.INDEX_FILE) return path.join(path.dirname(state.INDEX_FILE), 'history.json')
    return ''
  }

  async function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }

  async function readJsonForRead(filePath, fallback) {
    if (!filePath) return fallback
    try {
      const text = (await fsp.readFile(filePath, 'utf8')).replace(/^\uFEFF/, '')
      const parsed = JSON.parse(text)
      return parsed === null || parsed === undefined ? fallback : parsed
    } catch {
      return fallback
    }
  }

  async function readJsonForWrite(filePath, fallback) {
    if (!filePath) return fallback
    let text = ''
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        text = await fsp.readFile(filePath, 'utf8')
        break
      } catch (err) {
        if (err && err.code === 'ENOENT') return fallback
        if (attempt < 2 && err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES')) {
          await sleep(25 * (attempt + 1))
          continue
        }
        throw err
      }
    }
    try {
      const parsed = JSON.parse(text.replace(/^\uFEFF/, ''))
      return parsed === null || parsed === undefined ? fallback : parsed
    } catch (err) {
      // Preserve unreadable JSON for inspection instead of silently discarding it.
      const backup = `${filePath}.corrupt.${Date.now()}`
      await fsp.copyFile(filePath, backup).catch(() => undefined)
      if (ctx.services && ctx.services.telemetry && typeof ctx.services.telemetry.diag === 'function') {
        ctx.services.telemetry.diag(`corrupt json backed up ${path.basename(filePath)} -> ${path.basename(backup)}: ${String((err && err.message) || err)}`, 'warn')
      }
      return fallback
    }
  }

  async function writeJsonAtomic(filePath, data) {
    if (!filePath) return
    const dir = path.dirname(filePath)
    await fsp.mkdir(dir, { recursive: true })
    tmpCounter += 1
    const tmp = `${filePath}.${process.pid}.${tmpCounter}.tmp`
    const payload = JSON.stringify(data, null, 2)
    try {
      await fsp.writeFile(tmp, payload, 'utf8')
      let lastErr = null
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          await fsp.rename(tmp, filePath)
          return
        } catch (err) {
          lastErr = err
          if (err && (err.code === 'EPERM' || err.code === 'EACCES' || err.code === 'EBUSY')) {
            await sleep(25 * (attempt + 1))
            continue
          }
          break
        }
      }
      // On Windows an existing file with a transient reader may reject rename;
      // keep a .bak copy before attempting overwrite so the previous data is never lost.
      if (lastErr && (lastErr.code === 'EPERM' || lastErr.code === 'EACCES' || lastErr.code === 'EEXIST')) {
        const bak = `${filePath}.bak`
        await fsp.copyFile(filePath, bak).catch(() => undefined)
        await fsp.copyFile(tmp, filePath)
        await fsp.rm(tmp, { force: true }).catch(() => undefined)
        return
      }
      throw lastErr
    } catch (error) {
      await fsp.rm(tmp, { force: true }).catch(() => undefined)
      throw error
    }
  }

  async function readIndex() {
    const data = await readJsonForRead(indexFilePath(), {})
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  }

  function writeIndexEntry(entry) {
    return withIndexLock(async () => {
      const file = indexFilePath()
      if (!file || !entry || !entry.file) return
      const existing = await readJsonForWrite(file, {})
      const index = existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {}
      index[entry.file] = entry
      await writeJsonAtomic(file, index)
    })
  }

  function deleteIndexEntries(names) {
    return withIndexLock(async () => {
      const file = indexFilePath()
      const list = (Array.isArray(names) ? names : [names])
        .map((item) => path.basename(String(item || '')))
        .filter(Boolean)
      if (!file || !list.length) return 0
      const existing = await readJsonForWrite(file, {})
      const index = existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {}
      let removed = 0
      for (const name of list) {
        if (Object.prototype.hasOwnProperty.call(index, name)) {
          delete index[name]
          removed += 1
        }
      }
      if (removed > 0) await writeJsonAtomic(file, index)
      return removed
    })
  }

  function normalizeHistoryArray(raw) {
    if (!Array.isArray(raw)) return []
    const rows = []
    for (const item of raw) {
      const normalized = normalizeHistoryEntry(item)
      if (normalized) rows.push(normalized)
    }
    return sortHistoryEntries(rows)
  }

  async function readHistory() {
    return normalizeHistoryArray(await readJsonForRead(historyFilePath(), []))
  }

  async function readHistoryForWrite() {
    return normalizeHistoryArray(await readJsonForWrite(historyFilePath(), []))
  }

  function decorateFileExists(entry) {
    if (!entry) return entry
    if (!entry.path) return entry
    return Object.assign({}, entry, { fileExists: existsSync(entry.path) })
  }

  function recordHistory(entry) {
    return withHistoryLock(async () => {
      const file = historyFilePath()
      if (!file) return null
      const normalized = normalizeHistoryEntry(entry)
      if (!normalized) return null
      const rows = await readHistoryForWrite()
      const existingIdx = rows.findIndex((item) => item.id === normalized.id)
      let saved = normalized
      if (existingIdx >= 0) {
        const prev = rows[existingIdx]
        saved = normalizeHistoryEntry(Object.assign({}, prev, normalized, {
          params: normalized.params || prev.params ? compactObject(Object.assign({}, prev.params || {}, normalized.params || {})) : null,
        }))
        rows[existingIdx] = saved
      } else {
        rows.unshift(saved)
      }
      const trimmed = sortHistoryEntries(rows).slice(0, HISTORY_LIMIT)
      await writeJsonAtomic(file, trimmed)
      return saved
    })
  }

  function patchHistory(id, patch) {
    return withHistoryLock(async () => {
      const targetId = String(id || '').trim()
      const file = historyFilePath()
      if (!file || !targetId || !patch || typeof patch !== 'object') return null
      const rows = await readHistoryForWrite()
      const idx = rows.findIndex((item) => item.id === targetId)
      if (idx < 0) return null
      const prev = rows[idx]
      const merged = normalizeHistoryEntry(Object.assign({}, prev, patch, {
        id: targetId,
        params: patch.params ? compactObject(Object.assign({}, prev.params || {}, patch.params)) : prev.params,
      }))
      rows[idx] = merged
      await writeJsonAtomic(file, sortHistoryEntries(rows).slice(0, HISTORY_LIMIT))
      return merged
    })
  }

  async function getHistoryEntry(id) {
    const targetId = String(id || '').trim()
    if (!targetId) return null
    const rows = await readHistory()
    const match = rows.find((item) => item.id === targetId) || null
    return match ? decorateFileExists(match) : null
  }

  async function listHistory(options = {}) {
    const size = Math.max(1, Math.min(200, Number(options.size) || 50))
    const page = Math.max(1, Number(options.page) || 1)
    const all = await readHistory()
    const summary = summarizeHistory(all)
    const filtered = filterHistoryEntries(all, options)
    const total = filtered.length
    const pages = Math.max(1, Math.ceil(total / size))
    const current = Math.min(page, pages)
    return {
      items: filtered.slice((current - 1) * size, current * size).map(decorateFileExists),
      total,
      page: current,
      pages,
      size,
      summary,
      historyFile: historyFilePath(),
    }
  }

  function deleteHistory(ids) {
    return withHistoryLock(async () => {
      const file = historyFilePath()
      const idSet = new Set((Array.isArray(ids) ? ids : [ids]).map((item) => String(item || '').trim()).filter(Boolean))
      if (!file || !idSet.size) return 0
      const rows = await readHistoryForWrite()
      const kept = rows.filter((item) => !idSet.has(item.id))
      const removed = rows.length - kept.length
      if (removed > 0) await writeJsonAtomic(file, kept)
      return removed
    })
  }

  function clearHistory(kind) {
    return withHistoryLock(async () => {
      const file = historyFilePath()
      if (!file) return 0
      const filterKind = String(kind || '').trim().toLowerCase()
      const rows = await readHistoryForWrite()
      const kept = !filterKind || filterKind === 'all'
        ? []
        : rows.filter((item) => item.kind !== filterKind)
      const removed = rows.length - kept.length
      if (removed > 0) await writeJsonAtomic(file, kept)
      return removed
    })
  }

  function newHistoryId(prefix = 'h') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
  }

  return {
    HISTORY_LIMIT,
    indexFilePath,
    historyFilePath,
    readIndex,
    writeIndexEntry,
    deleteIndexEntries,
    readHistory,
    recordHistory,
    patchHistory,
    getHistoryEntry,
    listHistory,
    deleteHistory,
    clearHistory,
    newHistoryId,
  }
}
