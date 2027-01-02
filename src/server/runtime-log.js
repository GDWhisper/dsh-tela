// Bounded runtime logs for the Host: leveled, size-rotated files for workbench
// diagnostics, engine stdout/stderr, and LLM calls, plus the tail reader that
// feeds the in-panel log viewer.
import { promises as fsp } from 'node:fs'
import path from 'node:path'

export const LOG_SOURCES = ['workbench', 'engine', 'llm']
// The workbench file keeps its historical path (state.DIAG_FILE); the other two
// live next to it so STUDIO_WORKBENCH_LOG also relocates them in isolated runs.
export const LOG_SECONDARY_NAMES = {
  engine: 'studio-engine.log',
  llm: 'studio-llm.log',
}
export const LOG_ROTATE_BYTES = 2 * 1024 * 1024
export const LOG_KEEP_FILES = 3
export const LOG_PAGE_DEFAULT = 500
export const LOG_PAGE_MAX = 2000
export const LOG_TEXT_LIMIT = 6000
export const LOG_MESSAGE_LIMIT = 20000

const LEVELS = { INFO: 'INFO', WARN: 'WARN', WARNING: 'WARN', ERROR: 'ERROR' }

export function normalizeLogLevel(level, fallback = 'INFO') {
  const key = String(level || '').trim().toUpperCase()
  return LEVELS[key] || fallback
}

function isoNow(now) {
  const value = now()
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
}

function stripAnsi(value) {
  return String(value ?? '').replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
}

// One physical line per entry keeps tailing and pagination line-based.
export function cleanLogLine(value, limit = LOG_MESSAGE_LIMIT) {
  let text = stripAnsi(value).replace(/\r\n|\r|\n/g, ' ⏎ ')
  if (text.length > limit) text = text.slice(0, limit) + ` …[truncated ${text.length - limit} chars]`
  return text
}

function clipText(value, limit = LOG_TEXT_LIMIT) {
  const text = stripAnsi(value)
  if (text.length <= limit) return text
  return text.slice(0, limit) + `\n…[truncated ${text.length - limit} chars]`
}

function clipLabel(value, limit = 160) {
  const text = stripAnsi(value).replace(/\r\n|\r|\n/g, ' ').trim()
  return text.length > limit ? text.slice(0, limit) + '…' : text
}

function formatDuration(ms) {
  if (!Number.isFinite(ms)) return ''
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`
}

function finiteNumber(value) {
  const num = Number(value)
  return Number.isFinite(num) ? num : undefined
}

export function normalizeLlmEntry(entry, ts) {
  const source = entry && typeof entry === 'object' ? entry : {}
  const out = {
    ts: ts === undefined ? new Date().toISOString() : ts,
    level: normalizeLogLevel(source.level, source.ok === false ? 'ERROR' : 'INFO'),
    task: clipLabel(source.task || 'llm', 120),
  }
  if (typeof source.ok === 'boolean') out.ok = source.ok
  for (const key of ['provider', 'model', 'source', 'effort', 'finish']) {
    if (source[key]) out[key] = clipLabel(source[key], 200)
  }
  for (const key of ['durationMs', 'inputChars', 'outputChars', 'images', 'maxTokens']) {
    const num = finiteNumber(source[key])
    if (num !== undefined) out[key] = num
  }
  if (source.usage && typeof source.usage === 'object') {
    const usage = {}
    for (const key of ['inputTokens', 'outputTokens', 'reasoningTokens', 'totalTokens', 'cachedInputTokens']) {
      const num = finiteNumber(source.usage[key])
      if (num !== undefined) usage[key] = num
    }
    if (Object.keys(usage).length) out.usage = usage
  }
  if (source.error) out.error = clipText(source.error, 2000)
  if (source.summary) out.summary = clipLabel(source.summary, 1000)
  for (const key of ['system', 'prompt', 'output']) {
    if (typeof source[key] === 'string' && source[key]) out[key] = clipText(source[key])
  }
  return out
}

export function summarizeLlmEntry(data) {
  if (!data || typeof data !== 'object') return ''
  if (data.summary) return data.summary
  const parts = [data.task || 'llm']
  if (data.provider || data.model) parts.push([data.provider, data.model].filter(Boolean).join('/'))
  if (Number.isFinite(data.durationMs)) parts.push(formatDuration(data.durationMs))
  if (data.ok === false) parts.push('FAILED')
  if (data.finish) parts.push('finish=' + data.finish)
  if (data.usage && typeof data.usage === 'object') {
    const tokens = []
    if (Number.isFinite(data.usage.inputTokens)) tokens.push('in=' + data.usage.inputTokens)
    if (Number.isFinite(data.usage.outputTokens)) tokens.push('out=' + data.usage.outputTokens)
    if (Number.isFinite(data.usage.reasoningTokens)) tokens.push('think=' + data.usage.reasoningTokens)
    if (tokens.length) parts.push(tokens.join(' '))
  }
  if (Number.isFinite(data.inputChars)) parts.push('promptChars=' + data.inputChars)
  if (Number.isFinite(data.outputChars)) parts.push('outChars=' + data.outputChars)
  if (Number.isFinite(data.images) && data.images > 0) parts.push('images=' + data.images)
  if (data.error) parts.push('error=' + clipLabel(data.error, 240))
  return parts.join(' · ')
}

export function createRuntimeLog({
  getWorkbenchFile,
  rotateBytes = LOG_ROTATE_BYTES,
  keepFiles = LOG_KEEP_FILES,
  now = () => new Date(),
}) {
  const maxBytes = Math.max(256, Number(rotateBytes) || LOG_ROTATE_BYTES)
  const maxFiles = Math.max(1, Math.floor(Number(keepFiles) || LOG_KEEP_FILES))
  const states = new Map()

  function stateFor(file) {
    let state = states.get(file)
    if (!state) {
      state = { queue: Promise.resolve(), size: null }
      states.set(file, state)
    }
    return state
  }

  function workbenchFile() {
    try {
      return String(getWorkbenchFile() || '')
    } catch {
      return ''
    }
  }

  function fileFor(source) {
    if (source === 'workbench') return workbenchFile()
    if (source === 'engine' || source === 'llm') {
      const base = workbenchFile()
      if (!base) return ''
      return path.join(path.dirname(base), LOG_SECONDARY_NAMES[source])
    }
    return ''
  }

  async function rotate(file) {
    if (maxFiles <= 1) {
      await fsp.rm(file, { force: true }).catch(() => undefined)
      return
    }
    for (let index = maxFiles - 1; index >= 1; index -= 1) {
      const target = `${file}.${index}`
      const from = index === 1 ? file : `${file}.${index - 1}`
      if (index === maxFiles - 1) await fsp.rm(target, { force: true }).catch(() => undefined)
      try {
        await fsp.rename(from, target)
      } catch (error) {
        if (!error || error.code !== 'ENOENT') throw error
      }
    }
  }

  async function writeLine(file, state, line) {
    let buf = Buffer.from(line, 'utf8')
    // A single oversized entry must never blow past the per-file bound.
    if (buf.length > maxBytes) {
      buf = Buffer.concat([buf.subarray(0, Math.max(0, maxBytes - 1)), Buffer.from('\n')])
    }
    if (state.size === null) {
      state.size = await fsp.stat(file).then((stats) => stats.size).catch(() => 0)
    }
    if (state.size > 0 && state.size + buf.length > maxBytes) {
      await rotate(file).catch(() => undefined)
      state.size = 0
    }
    let appended = false
    try {
      await fsp.appendFile(file, buf)
      appended = true
    } catch (error) {
      if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
        await fsp.mkdir(path.dirname(file), { recursive: true }).catch(() => undefined)
        try {
          await fsp.appendFile(file, buf)
          appended = true
        } catch { /* diagnostics never break the request */ }
      }
    }
    if (appended) state.size += buf.length
  }

  function enqueue(file, line) {
    if (!file) return
    const state = stateFor(file)
    const task = () => writeLine(file, state, line).catch(() => undefined)
    state.queue = state.queue.then(task, task)
  }

  function writePlain(source, level, message) {
    const file = fileFor(source)
    if (!file) return
    const line = `${isoNow(now)} ${normalizeLogLevel(level)} ${cleanLogLine(message)}\n`
    enqueue(file, line)
  }

  // Workbench diagnostics: HTTP requests, engine lifecycle, config changes,
  // client-reported errors, and similar Host-side events.
  function diag(line, level = 'info') {
    writePlain('workbench', level, line)
  }

  // Engine source: tela stdout/stderr lines and workbench-side engine events.
  function engine(line, level = 'info') {
    writePlain('engine', level, line)
  }

  // LLM source: one JSON object per call so prompt/output previews never break
  // line-based tailing.
  function llm(entry) {
    const file = fileFor('llm')
    if (!file) return
    const data = normalizeLlmEntry(entry, isoNow(now))
    enqueue(file, JSON.stringify(data) + '\n')
  }

  function resolveFileKey(source, key) {
    if (!LOG_SOURCES.includes(source)) {
      throw Object.assign(new Error('unknown log source'), { status: 400 })
    }
    const raw = key === undefined || key === null || key === '' ? 'active' : String(key)
    if (raw === 'active') return 'active'
    const match = /^(\d+)$/.exec(raw)
    if (!match) throw Object.assign(new Error('invalid log file'), { status: 400 })
    const index = Number(match[1])
    if (index < 1 || index >= maxFiles) throw Object.assign(new Error('log file out of range'), { status: 400 })
    return String(index)
  }

  function fileForKey(source, key) {
    const active = fileFor(source)
    if (!active) return ''
    return key === 'active' ? active : `${active}.${key}`
  }

  async function listFiles(source) {
    const active = fileFor(source)
    if (!active) return []
    const files = []
    for (let index = 0; index < maxFiles; index += 1) {
      const key = index === 0 ? 'active' : String(index)
      const target = index === 0 ? active : `${active}.${index}`
      const stats = await fsp.stat(target).catch(() => null)
      if (!stats || !stats.isFile()) continue
      files.push({
        id: key,
        name: path.basename(target),
        size: stats.size,
        mtimeMs: stats.mtimeMs,
        active: key === 'active',
      })
    }
    return files
  }

  function parseEntry(source, line, seq) {
    const entry = { seq, ts: '', level: 'INFO', kind: 'event', text: '' }
    let search = ''
    if (source === 'llm') {
      try {
        const parsed = JSON.parse(line)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const data = normalizeLlmEntry(parsed, typeof parsed.ts === 'string' ? parsed.ts : '')
          entry.ts = data.ts || ''
          entry.level = normalizeLogLevel(data.level)
          entry.kind = 'llm'
          entry.text = summarizeLlmEntry(data)
          entry.data = data
          search = [entry.text, data.task, data.provider, data.model, data.error, data.system, data.prompt, data.output]
            .filter(Boolean).join('\n').toLowerCase()
          return { entry, search }
        }
      } catch { /* malformed or legacy line: fall through to plain parsing */ }
    }
    let message = line
    const leveled = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\s+(INFO|WARN|ERROR)\s+([\s\S]*)$/.exec(line)
    if (leveled) {
      entry.ts = leveled[1]
      entry.level = leveled[2]
      message = leveled[3]
    } else {
      // Pre-level files wrote "<timestamp> <message>"; continuation lines (old
      // stack traces) have no timestamp at all.
      const legacy = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\s+([\s\S]*)$/.exec(line)
      if (legacy) {
        entry.ts = legacy[1]
        message = legacy[2]
      }
    }
    entry.text = message
    search = message.toLowerCase()
    if (source === 'workbench' || source === 'engine') {
      const http = /^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+\S+\s+->\s+(\d{3})\s+(\d+)ms$/.exec(message)
      if (http) {
        entry.kind = 'http'
        entry.status = Number(http[2])
        entry.durationMs = Number(http[3])
        entry.level = entry.status >= 500 ? 'ERROR' : (entry.status >= 400 ? 'WARN' : 'INFO')
      }
    }
    return { entry, search }
  }

  async function read(source, options = {}) {
    const key = resolveFileKey(source, options.file)
    const active = fileFor(source)
    const limitRaw = Number(options.limit)
    const limit = Number.isFinite(limitRaw) && limitRaw > 0
      ? Math.min(LOG_PAGE_MAX, Math.floor(limitRaw))
      : LOG_PAGE_DEFAULT
    const query = String(options.q || '').trim().toLowerCase()
    const levelFilter = options.level && String(options.level).toLowerCase() !== 'all'
      ? normalizeLogLevel(options.level)
      : ''
    const hideHttp = options.hideHttp === true || options.hideHttp === 1 || options.hideHttp === '1'
    const beforeRaw = options.before === undefined || options.before === null || options.before === ''
      ? NaN
      : Number(options.before)
    if (!active) {
      return {
        source,
        file: { id: key, name: '', path: '', size: 0, mtimeMs: 0, active: key === 'active', exists: false },
        files: [],
        dir: '',
        entries: [],
        hasMore: false,
        total: 0,
        matched: 0,
        limit,
        rotateBytes: maxBytes,
        keepFiles: maxFiles,
      }
    }
    const target = fileForKey(source, key)
    const files = await listFiles(source)
    const info = files.find((item) => item.id === key) || null
    if (key !== 'active' && !info) {
      throw Object.assign(new Error('log file not found'), { status: 404 })
    }
    let raw = ''
    try {
      raw = await fsp.readFile(target, 'utf8')
    } catch (error) {
      if (!error || error.code !== 'ENOENT') throw error
    }
    const lines = raw ? raw.replace(/\r\n/g, '\n').split('\n') : []
    if (lines.length && lines[lines.length - 1] === '') lines.pop()
    const parsed = []
    for (let index = 0; index < lines.length; index += 1) {
      parsed.push(parseEntry(source, lines[index], index))
    }
    const filtered = parsed.filter(({ entry, search }) => {
      if (hideHttp && entry.kind === 'http') return false
      if (levelFilter && entry.level !== levelFilter) return false
      if (query && !search.includes(query)) return false
      return true
    })
    const pool = Number.isFinite(beforeRaw)
      ? filtered.filter(({ entry }) => entry.seq < beforeRaw)
      : filtered
    const page = pool.slice(-limit).map(({ entry }) => entry)
    return {
      source,
      file: {
        id: key,
        name: path.basename(target),
        path: target,
        size: info ? info.size : 0,
        mtimeMs: info ? info.mtimeMs : 0,
        active: key === 'active',
        exists: Boolean(info),
      },
      files,
      dir: path.dirname(active),
      entries: page,
      hasMore: pool.length > page.length,
      total: lines.length,
      matched: pool.length,
      limit,
      rotateBytes: maxBytes,
      keepFiles: maxFiles,
    }
  }

  async function clear(source) {
    if (!LOG_SOURCES.includes(source)) {
      throw Object.assign(new Error('unknown log source'), { status: 400 })
    }
    const active = fileFor(source)
    if (!active) return { ok: true, removed: 0 }
    const state = stateFor(active)
    let removed = 0
    const task = async () => {
      for (let index = 0; index < maxFiles; index += 1) {
        const target = index === 0 ? active : `${active}.${index}`
        const stats = await fsp.stat(target).catch(() => null)
        if (stats && stats.isFile()) removed += 1
        await fsp.rm(target, { force: true }).catch(() => undefined)
      }
      state.size = 0
    }
    state.queue = state.queue.then(task, task)
    await state.queue
    return { ok: true, removed }
  }

  async function flush(source) {
    const files = source ? [fileFor(source)] : [...states.keys()]
    await Promise.all(files.filter(Boolean).map((file) => states.get(file)?.queue).filter(Boolean))
  }

  function directoryFor(source = 'workbench') {
    const file = fileFor(source)
    return file ? path.dirname(file) : ''
  }

  function pathFor(source) {
    return fileFor(source)
  }

  return {
    sources: LOG_SOURCES,
    rotateBytes: maxBytes,
    keepFiles: maxFiles,
    diag,
    engine,
    llm,
    read,
    clear,
    listFiles,
    flush,
    directoryFor,
    pathFor,
  }
}
