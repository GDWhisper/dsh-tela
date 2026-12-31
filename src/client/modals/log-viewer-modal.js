// Runtime log viewer modal: tails the bounded workbench / engine / LLM log files
// with filters, auto-refresh, rotation history, copy, clear, and open-folder.
import React from 'react'
import { rawH, uiLang } from '../i18n/runtime.js'
import { c, mono, call } from '../api.js'

const SOURCE_TABS = [
  { id: 'workbench', zh: '工作台', en: 'Workbench' },
  { id: 'engine', zh: '引擎', en: 'Engine' },
  { id: 'llm', zh: 'LLM', en: 'LLM' },
]
const LEVEL_FILTERS = [
  { id: 'all', zh: '全部级别', en: 'All levels' },
  { id: 'error', zh: '错误', en: 'Error' },
  { id: 'warn', zh: '警告', en: 'Warning' },
  { id: 'info', zh: '信息', en: 'Info' },
]
const PAGE_LIMIT = 500
const POLL_MS = 2500

const wt = (zh, en) => (uiLang === 'en' ? en : zh)

function pad2(value) {
  return String(value).padStart(2, '0')
}

function fmtFullTime(ts) {
  if (!ts) return ''
  const date = new Date(ts)
  if (Number.isNaN(date.getTime())) return ''
  return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate())
    + ' ' + pad2(date.getHours()) + ':' + pad2(date.getMinutes()) + ':' + pad2(date.getSeconds())
}

function fmtShortTime(ts) {
  if (!ts) return ''
  const date = new Date(ts)
  if (Number.isNaN(date.getTime())) return ''
  return pad2(date.getMonth() + 1) + '-' + pad2(date.getDate())
    + ' ' + pad2(date.getHours()) + ':' + pad2(date.getMinutes()) + ':' + pad2(date.getSeconds())
}

function fmtDuration(ms) {
  if (!Number.isFinite(ms)) return ''
  return ms < 1000 ? Math.round(ms) + 'ms' : (ms / 1000).toFixed(1) + 's'
}

function fmtBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '-'
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / 1048576).toFixed(1) + ' MB'
}

function levelColor(level) {
  if (level === 'ERROR') return c.error
  if (level === 'WARN') return c.warn
  return c.text2
}

function buildQuery(state, before) {
  const parts = []
  const add = (key, value) => parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)))
  add('source', state.source)
  add('file', state.file)
  add('limit', PAGE_LIMIT)
  if (state.level && state.level !== 'all') add('level', state.level)
  if (state.hideHttp) add('hideHttp', '1')
  const query = String(state.query || '').trim()
  if (query) add('q', query)
  if (before !== null && before !== undefined) add('before', before)
  return parts.join('&')
}

function entryToText(entry) {
  const stamp = fmtFullTime(entry.ts)
  const level = entry.level || 'INFO'
  let text = (stamp ? stamp + ' ' : '') + '[' + level + '] ' + entry.text
  const data = entry.data
  if (entry.kind === 'llm' && data) {
    const extra = []
    if (data.error) extra.push('error: ' + data.error)
    for (const key of ['system', 'prompt', 'output']) {
      if (typeof data[key] === 'string' && data[key]) extra.push(key + ':\n' + data[key])
    }
    if (extra.length) text += '\n' + extra.join('\n')
  }
  return text
}

export class LogViewerModal extends React.Component {
  constructor(props) {
    super(props)
    this.state = {
      source: 'workbench',
      file: 'active',
      level: 'all',
      query: '',
      hideHttp: true,
      autoRefresh: true,
      entries: [],
      files: [],
      fileInfo: null,
      dir: '',
      hasMore: false,
      olderLoaded: false,
      total: 0,
      matched: 0,
      loading: true,
      loadingMore: false,
      error: '',
      notice: '',
      confirmClear: false,
      rotateBytes: 0,
      keepFiles: 0,
    }
    this.reqSeq = 0
    this.mounted = false
    this.pollTimer = null
    this.searchTimer = null
    this.noticeTimer = null
    this.listRef = null
    this.onKeyDown = this.onKeyDown.bind(this)
    this.setListRef = (node) => { this.listRef = node }
  }

  componentDidMount() {
    this.mounted = true
    document.addEventListener('keydown', this.onKeyDown)
    this.reload()
    this.pollTimer = setInterval(() => {
      if (!this.mounted || !this.state.autoRefresh) return
      if (this.state.loading || this.state.loadingMore) return
      this.refresh()
    }, POLL_MS)
  }

  componentWillUnmount() {
    this.mounted = false
    this.reqSeq += 1
    document.removeEventListener('keydown', this.onKeyDown)
    clearInterval(this.pollTimer)
    clearTimeout(this.searchTimer)
    clearTimeout(this.noticeTimer)
    this.pollTimer = null
    this.searchTimer = null
    this.noticeTimer = null
  }

  onKeyDown(event) {
    if (event.key !== 'Escape') return
    if (this.state.confirmClear) this.setState({ confirmClear: false })
    else this.props.onClose()
  }

  showNotice(text) {
    clearTimeout(this.noticeTimer)
    this.setState({ notice: text })
    this.noticeTimer = setTimeout(() => {
      if (this.mounted) this.setState({ notice: '' })
    }, 2800)
  }

  reload() {
    const seq = ++this.reqSeq
    const state = this.state
    this.setState({
      loading: true, loadingMore: false, error: '', notice: '', entries: [],
      hasMore: false, olderLoaded: false, confirmClear: false,
    })
    this.requestLog(state, null, seq, 'replace')
  }

  refresh() {
    const seq = ++this.reqSeq
    this.requestLog(this.state, null, seq, 'refresh')
  }

  async requestLog(state, before, seq, mode) {
    try {
      const out = await call('GET', '/logs?' + buildQuery(state, before))
      if (!this.mounted || seq !== this.reqSeq) return
      this.applyResult(state, out || {}, mode)
    } catch (error) {
      if (!this.mounted || seq !== this.reqSeq) return
      this.setState({
        loading: false, loadingMore: false,
        error: String((error && error.message) || error),
      })
    }
  }

  applyResult(state, out, mode) {
    const files = Array.isArray(out.files) ? out.files : []
    const fileInfo = out.file || null
    const meta = {
      files,
      fileInfo,
      dir: out.dir || '',
      rotateBytes: Number(out.rotateBytes) || 0,
      keepFiles: Number(out.keepFiles) || 0,
      total: Number(out.total) || 0,
      matched: Number(out.matched) || 0,
    }
    const page = Array.isArray(out.entries) ? out.entries : []
    if (mode === 'replace') {
      this.setState(Object.assign({}, meta, {
        entries: page,
        hasMore: Boolean(out.hasMore),
        olderLoaded: false,
        loading: false,
        loadingMore: false,
        error: '',
      }))
      return
    }
    if (mode === 'older') {
      const current = state.entries
      const seen = new Set(current.map((entry) => entry.seq))
      const older = page.filter((entry) => !seen.has(entry.seq))
      const list = this.listRef.current
      const prevHeight = list ? list.scrollHeight : 0
      const prevTop = list ? list.scrollTop : 0
      this.setState(Object.assign({}, meta, {
        entries: older.concat(current),
        hasMore: Boolean(out.hasMore),
        olderLoaded: true,
        loadingMore: false,
        error: '',
      }), () => {
        const node = this.listRef.current
        if (node && node === list) node.scrollTop = prevTop + (node.scrollHeight - prevHeight)
      })
      return
    }

    // Poll / manual refresh: merge new lines into loaded pages, but reset when
    // the active file was rotated or cleared (line numbers restarted).
    const current = state.entries
    let nextEntries = current
    let nextOlder = state.olderLoaded
    let nextHasMore = state.hasMore
    let entriesChanged = false
    if (!state.olderLoaded) {
      entriesChanged = true
      nextEntries = page
      nextHasMore = Boolean(out.hasMore)
    } else {
      const last = current[current.length - 1]
      if (!page.length) {
        nextEntries = []
        nextOlder = false
        nextHasMore = Boolean(out.hasMore)
        entriesChanged = true
      } else if (!last) {
        nextEntries = page
        nextOlder = false
        nextHasMore = Boolean(out.hasMore)
        entriesChanged = true
      } else {
        const overlap = page.some((entry) => entry.seq === last.seq && entry.text === last.text && entry.level === last.level)
        if (!overlap) {
          nextEntries = page
          nextOlder = false
          nextHasMore = Boolean(out.hasMore)
          entriesChanged = true
        } else {
          const merged = new Map(current.map((entry) => [entry.seq, entry]))
          for (const entry of page) {
            const prev = merged.get(entry.seq)
            if (!prev || prev.text !== entry.text || prev.level !== entry.level) {
              merged.set(entry.seq, entry)
              entriesChanged = true
            }
          }
          if (entriesChanged) nextEntries = Array.from(merged.values()).sort((a, b) => a.seq - b.seq)
        }
      }
    }
    if (!entriesChanged) {
      const filesChanged = JSON.stringify(state.files) !== JSON.stringify(files)
      const infoChanged = !state.fileInfo || !fileInfo
        || state.fileInfo.size !== fileInfo.size || state.fileInfo.mtimeMs !== fileInfo.mtimeMs
        || state.fileInfo.name !== fileInfo.name || state.fileInfo.exists !== fileInfo.exists
      const totalsChanged = state.total !== meta.total || state.matched !== meta.matched
      if (!filesChanged && !infoChanged && !totalsChanged) return
    }
    const list = this.listRef.current
    const nearBottom = list ? list.scrollHeight - list.scrollTop - list.clientHeight < 48 : false
    this.setState(Object.assign({}, meta, {
      entries: nextEntries,
      hasMore: nextHasMore,
      olderLoaded: nextOlder,
      loading: false,
      loadingMore: false,
      error: '',
    }), () => {
      const node = this.listRef.current
      if (node && nearBottom && entriesChanged && nextEntries.length > current.length) node.scrollTop = node.scrollHeight
    })
  }

  loadOlder() {
    const state = this.state
    if (state.loading || state.loadingMore || !state.hasMore || !state.entries.length) return
    const seq = ++this.reqSeq
    this.setState({ loadingMore: true }, () => {
      if (this.mounted && seq === this.reqSeq) this.requestLog(state, state.entries[0].seq, seq, 'older')
    })
  }

  manualRefresh() {
    if (this.state.loading) return
    const seq = ++this.reqSeq
    const state = this.state
    this.setState({ error: '', notice: '', loadingMore: false }, () => {
      if (this.mounted && seq === this.reqSeq) {
        this.requestLog(state, null, seq, state.olderLoaded ? 'refresh' : 'replace')
      }
    })
  }

  selectSource(id) {
    if (id === this.state.source) return
    clearTimeout(this.searchTimer)
    this.setState({ source: id, file: 'active', entries: [], olderLoaded: false, confirmClear: false }, () => this.reload())
  }

  selectFile(id) {
    if (id === this.state.file) return
    clearTimeout(this.searchTimer)
    this.setState({ file: id, entries: [], olderLoaded: false, confirmClear: false }, () => this.reload())
  }

  setLevel(level) {
    if (level === this.state.level) return
    this.setState({ level }, () => this.reload())
  }

  onQueryChange(event) {
    const query = event.target.value
    this.setState({ query })
    clearTimeout(this.searchTimer)
    this.searchTimer = setTimeout(() => {
      this.searchTimer = null
      if (this.mounted) this.reload()
    }, 260)
  }

  toggleHttp() {
    this.setState({ hideHttp: !this.state.hideHttp }, () => this.reload())
  }

  toggleAuto() {
    const autoRefresh = !this.state.autoRefresh
    this.setState({ autoRefresh }, () => {
      if (autoRefresh && this.mounted && !this.state.loading) this.refresh()
    })
  }

  async copyLogs() {
    const entries = this.state.entries
    if (!entries.length) return
    const text = entries.map(entryToText).join('\n')
    try {
      const clipboard = window.navigator && window.navigator.clipboard
      if (!clipboard || typeof clipboard.writeText !== 'function') {
        throw new Error(wt('当前环境不支持写入剪贴板', 'Clipboard is unavailable in this environment'))
      }
      await clipboard.writeText(text)
      this.showNotice(wt('已复制 ' + entries.length + ' 条日志', 'Copied ' + entries.length + ' entries'))
    } catch (error) {
      this.showNotice(wt('复制失败：', 'Copy failed: ') + String((error && error.message) || error))
    }
  }

  async openFolder() {
    const target = (this.state.fileInfo && this.state.fileInfo.path) || this.state.dir
    if (!target) return
    try {
      await call('POST', '/reveal', { path: target })
    } catch (error) {
      this.showNotice(wt('打开目录失败：', 'Failed to open folder: ') + String((error && error.message) || error))
    }
  }

  async confirmClear() {
    const source = this.state.source
    const seq = ++this.reqSeq
    try {
      await call('POST', '/logs/clear', { source })
      if (!this.mounted || seq !== this.reqSeq) return
      this.setState({ confirmClear: false, file: 'active' }, () => this.reload())
    } catch (error) {
      if (!this.mounted || seq !== this.reqSeq) return
      this.setState({ confirmClear: false, error: String((error && error.message) || error) })
    }
  }

  renderEntry(entry) {
    const key = this.state.source + ':' + this.state.file + ':' + entry.seq
    const stamp = fmtShortTime(entry.ts) || '—'
    const full = fmtFullTime(entry.ts)
    const level = entry.level || 'INFO'
    const data = entry.data
    const rich = entry.kind === 'llm' && data && (
      data.system || data.prompt || data.output || data.error || data.usage
      || Number.isFinite(data.durationMs) || data.finish
    )
    if (rich) {
      return rawH('details', { key, className: 'tw-log-details' },
        rawH('summary', { title: full },
          rawH('span', { style: { color: c.text2, fontFamily: mono, fontSize: 11, marginRight: 8, fontVariantNumeric: 'tabular-nums' } }, stamp),
          rawH('span', { style: { color: levelColor(level), fontFamily: mono, fontSize: 11, fontWeight: 600, marginRight: 8 } }, level),
          rawH('span', { style: { color: c.text, fontFamily: mono, fontSize: 11.5, wordBreak: 'break-word' } }, entry.text)),
        this.renderLlmDetail(data))
    }
    return rawH('div', { key, className: 'tw-log-row', title: full },
      rawH('span', { style: { flex: '0 0 auto', color: c.text2, fontFamily: mono, fontSize: 11, fontVariantNumeric: 'tabular-nums', lineHeight: '1.55' } }, stamp),
      rawH('span', { style: { flex: '0 0 42px', color: levelColor(level), fontFamily: mono, fontSize: 11, fontWeight: 600, lineHeight: '1.55' } }, level),
      rawH('span', { style: { flex: '1 1 220px', minWidth: 0, color: c.text, fontFamily: mono, fontSize: 11.5, lineHeight: '1.55', whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, entry.text))
  }

  renderLlmDetail(data) {
    const rows = []
    const pushRow = (label, value) => {
      if (value === undefined || value === null || value === '') return
      rows.push(rawH('div', { key: 'meta-' + label, style: { display: 'flex', gap: 8, fontSize: 11.5, lineHeight: 1.6 } },
        rawH('span', { style: { flex: '0 0 84px', color: c.text2 } }, label),
        rawH('span', { style: { flex: '1 1 auto', minWidth: 0, color: c.text, fontFamily: mono, wordBreak: 'break-word' } }, String(value))))
    }
    pushRow('task', data.task)
    pushRow('model', [data.provider, data.model].filter(Boolean).join(' / '))
    pushRow('source', data.source)
    if (data.effort) pushRow('effort', data.effort)
    if (Number.isFinite(data.durationMs)) pushRow('duration', fmtDuration(data.durationMs))
    if (data.finish) pushRow('finish', data.finish)
    if (data.ok !== undefined) pushRow('ok', String(data.ok))
    if (data.usage && typeof data.usage === 'object') {
      pushRow('tokens', Object.keys(data.usage).map((key) => key + '=' + data.usage[key]).join(' '))
    }
    if (Number.isFinite(data.inputChars)) {
      pushRow('input', data.inputChars + ' chars' + (Number.isFinite(data.images) && data.images ? ' · ' + data.images + ' image(s)' : ''))
    }
    if (Number.isFinite(data.outputChars)) pushRow('output', data.outputChars + ' chars')
    if (data.error) pushRow('error', data.error)
    const blocks = []
    for (const label of ['system', 'prompt', 'output']) {
      const value = data[label]
      if (typeof value !== 'string' || !value) continue
      blocks.push(rawH('div', { key: 'block-' + label, style: { marginTop: 8 } },
        rawH('div', { style: { fontSize: 11, color: c.text2, marginBottom: 2 } }, label),
        rawH('pre', {
          style: {
            margin: 0, padding: '8px 10px', borderRadius: 8, background: c.layer1,
            border: '1px solid ' + c.border, color: c.text, fontFamily: mono, fontSize: 11.5,
            lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 260, overflow: 'auto',
          },
        }, value)))
    }
    return rawH('div', { style: { padding: '6px 8px 8px 24px', borderLeft: '2px solid ' + c.border, margin: '2px 0 6px 8px' } }, rows, blocks)
  }

  render() {
    const state = this.state
    const toolBtn = (label, onClick, opts = {}) => rawH('button', {
      key: opts.key || label,
      type: 'button',
      onClick,
      title: opts.title,
      disabled: Boolean(opts.disabled),
      className: 'tw-btn',
      style: {
        height: 30, padding: '0 10px', borderRadius: 8, fontSize: 12,
        cursor: opts.disabled ? 'default' : 'pointer', whiteSpace: 'nowrap', boxSizing: 'border-box',
        border: '1px solid ' + (opts.active ? c.brand : c.border),
        background: opts.active
          ? 'color-mix(in srgb, ' + c.brand + ' 16%, transparent)'
          : (opts.danger ? 'color-mix(in srgb, ' + c.error + ' 10%, transparent)' : c.layer2),
        color: opts.danger ? c.error : c.text,
        opacity: opts.disabled ? 0.5 : 1,
      },
    }, label)
    const tabStyle = (active) => ({
      height: 28, padding: '0 12px', borderRadius: 8, border: 'none',
      background: active ? c.brand : 'transparent',
      color: active ? 'var(--dsw-alias-bg-base)' : c.text2,
      fontSize: 12, fontWeight: active ? 600 : 500, cursor: 'pointer', whiteSpace: 'nowrap',
    })
    const fieldStyle = {
      height: 30, borderRadius: 8, border: '1px solid ' + c.border, background: c.layer1,
      color: c.text, fontSize: 12, padding: '0 8px', outline: 'none', boxSizing: 'border-box',
      minWidth: 0,
    }
    const currentSource = SOURCE_TABS.find((tab) => tab.id === state.source) || SOURCE_TABS[0]
    const currentFile = state.files.find((item) => item.id === state.file)
    const hasFilters = Boolean(state.query.trim()) || state.level !== 'all' || state.hideHttp
    const emptyText = state.loading
      ? wt('加载中…', 'Loading…')
      : (state.fileInfo && !state.fileInfo.exists && state.file === 'active'
          ? wt('该日志源还没有记录，文件会在第一次写入时创建。', 'This source has no records yet; the file is created on first write.')
          : (hasFilters
              ? wt('当前筛选条件下没有匹配的日志。', 'No entries match the current filters.')
              : wt('暂无日志。', 'No log entries.')))

    const rows = []
    if (state.hasMore) {
      rows.push(rawH('div', { key: 'older-row', style: { display: 'flex', justifyContent: 'center', padding: '6px 0 8px' } },
        toolBtn(state.loadingMore ? wt('加载中…', 'Loading…') : wt('加载更早', 'Load older'), () => this.loadOlder(), { disabled: state.loadingMore })))
    }
    if (state.entries.length) {
      for (const entry of state.entries) rows.push(this.renderEntry(entry))
    } else {
      rows.push(rawH('div', {
        key: 'empty',
        style: { padding: '36px 16px', textAlign: 'center', fontSize: 12.5, color: c.text2, lineHeight: 1.7 },
      }, emptyText))
    }

    const fileSelect = state.files.length > 1 || state.file !== 'active'
      ? rawH('select', {
          'aria-label': wt('日志文件', 'Log file'),
          value: state.file,
          onChange: (event) => this.selectFile(event.target.value),
          style: Object.assign({}, fieldStyle, { maxWidth: 220 }),
        }, state.files.map((item) => rawH('option', { key: item.id, value: item.id },
          (item.active ? wt('当前', 'Current') : wt('历史 ', 'Archive ') + item.id) + ' · ' + fmtBytes(item.size))))
      : null

    return rawH('div', {
      key: 'log-viewer-modal',
      className: 'tw-panel-overlay',
      style: { background: 'rgba(0,0,0,0.55)', zIndex: 10020, display: 'grid', placeItems: 'center', padding: 18 },
      onClick: (event) => { if (event.target === event.currentTarget) this.props.onClose() },
    },
    rawH('section', {
      role: 'dialog',
      'aria-modal': true,
      'aria-label': wt('运行日志', 'Runtime logs'),
      className: 'tw-card',
      style: {
        width: 'min(920px, 100%)', maxWidth: '100%', height: 'min(760px, 100%)', maxHeight: '100%',
        display: 'flex', flexDirection: 'column', overflow: 'hidden', boxSizing: 'border-box',
        padding: 0, wordBreak: 'break-word',
      },
    },
    rawH('div', {
      style: { display: 'flex', alignItems: 'center', gap: 10, padding: '13px 16px', borderBottom: '1px solid ' + c.border, background: c.layer1, flex: '0 0 auto' },
    },
      rawH('div', { style: { fontSize: 15, fontWeight: 600, color: c.text } }, wt('运行日志', 'Runtime logs')),
      rawH('div', { style: { flex: 1, minWidth: 0 } }),
      state.fileInfo && state.fileInfo.exists
        ? rawH('span', { style: { fontSize: 11.5, color: c.text2, whiteSpace: 'nowrap' } },
            fmtBytes(state.fileInfo.size) + (state.matched ? ' · ' + wt(state.matched + ' 条', state.matched + ' entries') : ''))
        : null,
      rawH('button', {
        type: 'button', onClick: () => this.props.onClose(), title: wt('关闭', 'Close'), 'aria-label': wt('关闭', 'Close'),
        style: { border: 'none', background: 'transparent', color: c.text2, fontSize: 15, cursor: 'pointer', padding: 4, lineHeight: 1 },
      }, '✕')),

    rawH('div', {
      style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '10px 16px 0', flex: '0 0 auto' },
    },
      rawH('div', {
        role: 'tablist',
        'aria-label': wt('日志来源', 'Log source'),
        style: { display: 'inline-flex', gap: 3, padding: 3, borderRadius: 10, border: '1px solid ' + c.border, background: c.layer1 },
      }, SOURCE_TABS.map((tab) => rawH('button', {
        key: tab.id,
        type: 'button',
        role: 'tab',
        'aria-selected': state.source === tab.id,
        onClick: () => this.selectSource(tab.id),
        style: tabStyle(state.source === tab.id),
      }, wt(tab.zh, tab.en)))),
      rawH('div', { style: { flex: 1, minWidth: 8 } }),
      fileSelect),

    rawH('div', {
      style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '8px 16px 10px', flex: '0 0 auto' },
    },
      rawH('input', {
        type: 'search',
        value: state.query,
        onChange: (event) => this.onQueryChange(event),
        placeholder: wt('搜索日志…', 'Search logs…'),
        'aria-label': wt('搜索日志', 'Search logs'),
        style: Object.assign({}, fieldStyle, { flex: '1 1 170px', padding: '0 10px' }),
      }),
      rawH('select', {
        'aria-label': wt('级别筛选', 'Level filter'),
        value: state.level,
        onChange: (event) => this.setLevel(event.target.value),
        style: Object.assign({}, fieldStyle, { padding: '0 6px' }),
      }, LEVEL_FILTERS.map((item) => rawH('option', { key: item.id, value: item.id }, wt(item.zh, item.en)))),
      toolBtn(wt('HTTP 请求', 'HTTP requests'), () => this.toggleHttp(), {
        active: !state.hideHttp,
        title: wt('显示或隐藏 HTTP 访问记录', 'Show or hide HTTP access lines'),
      }),
      toolBtn(state.autoRefresh ? wt('自动刷新：开', 'Auto: on') : wt('自动刷新：关', 'Auto: off'), () => this.toggleAuto(), {
        active: state.autoRefresh,
        title: wt('每 2.5 秒自动拉取最新日志', 'Fetch the latest entries every 2.5 s'),
      }),
      toolBtn(wt('刷新', 'Refresh'), () => this.manualRefresh(), { disabled: state.loading }),
      toolBtn(wt('复制', 'Copy'), () => this.copyLogs(), { disabled: !state.entries.length }),
      toolBtn(wt('打开目录', 'Open folder'), () => this.openFolder(), { disabled: !state.fileInfo && !state.dir }),
      toolBtn(wt('清空', 'Clear'), () => this.setState({ confirmClear: true, notice: '' }), {
        danger: true,
        disabled: !state.fileInfo && !state.dir,
      })),

    state.error ? rawH('div', {
      style: {
        margin: '0 16px 8px', padding: '8px 10px', borderRadius: 8, fontSize: 12, lineHeight: 1.55,
        color: c.error, background: 'color-mix(in srgb, ' + c.error + ' 8%, transparent)',
        border: '1px solid color-mix(in srgb, ' + c.error + ' 30%, transparent)', flex: '0 0 auto',
      },
    }, state.error) : null,
    state.notice ? rawH('div', {
      style: {
        margin: '0 16px 8px', padding: '7px 10px', borderRadius: 8, fontSize: 12, lineHeight: 1.55,
        color: c.text, background: c.layer1, border: '1px solid ' + c.border, flex: '0 0 auto',
      },
    }, state.notice) : null,
    state.confirmClear ? rawH('div', {
      style: {
        margin: '0 16px 8px', padding: '8px 10px', borderRadius: 8, fontSize: 12, lineHeight: 1.55,
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, flex: '0 0 auto',
        color: c.text, background: 'color-mix(in srgb, ' + c.error + ' 8%, transparent)',
        border: '1px solid color-mix(in srgb, ' + c.error + ' 30%, transparent)',
      },
    },
      rawH('span', { style: { flex: '1 1 220px', minWidth: 0 } },
        wt('清空「' + wt(currentSource.zh, currentSource.en) + '」日志？当前文件和历史轮转文件都会被删除。',
          'Clear ' + wt(currentSource.zh, currentSource.en) + ' logs? The current file and rotated archives will be deleted.')),
      toolBtn(wt('取消', 'Cancel'), () => this.setState({ confirmClear: false })),
      toolBtn(wt('确认清空', 'Clear now'), () => this.confirmClear(), { danger: true })) : null,

    rawH('div', {
      ref: this.setListRef,
      className: 'tw-log-scroll',
      style: { flex: '1 1 auto', minHeight: 0, overflow: 'auto', padding: '2px 10px 10px', display: 'flex', flexDirection: 'column', gap: 1 },
    }, rows),

    rawH('div', {
      style: {
        flex: '0 0 auto', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8,
        padding: '9px 16px', borderTop: '1px solid ' + c.border, background: c.layer1,
        fontSize: 11.5, color: c.text2,
      },
    },
      rawH('span', {
        title: (state.fileInfo && state.fileInfo.path) || state.dir,
        style: { flex: '1 1 260px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: mono },
      }, state.fileInfo && state.fileInfo.path
        ? wt('位置：', 'Path: ') + state.fileInfo.path
        : (state.dir ? wt('目录：', 'Folder: ') + state.dir : wt('日志文件尚未配置', 'Log file is not configured'))),
      state.rotateBytes
        ? rawH('span', { style: { flex: '0 0 auto', whiteSpace: 'nowrap' } },
            wt('自动轮转：单文件 ' + fmtBytes(state.rotateBytes) + '，最多保留 ' + state.keepFiles + ' 个文件',
              'Rotation: ' + fmtBytes(state.rotateBytes) + ' per file, keeping ' + state.keepFiles + ' files'))
        : (currentFile ? rawH('span', { style: { flex: '0 0 auto' } }, currentFile.name) : null))))
  }
}
