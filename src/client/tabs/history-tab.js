// Persistent generation history tab: filterable across workflows, showing timing, model, params, and errors.
import React from 'react'
import { h, uiLang } from '../i18n/runtime.js'
import { API, c, mono, call, formatElapsed, formatShortTime } from '../api.js'
import { formatHistoryKindLabel } from '../modals/meta-detail-modal.js'

export function HistoryTabView(ctx) {
  const { flash, run, setMetaDetail, setPlaying, setZoom, historyRefreshTick } = ctx
  const en = uiLang === 'en'
  const tr = (zh, eng) => (en ? eng : zh)

  const [items, setItems] = React.useState(null)
  const [summary, setSummary] = React.useState(null)
  const [page, setPage] = React.useState(1)
  const [pageInfo, setPageInfo] = React.useState({ page: 1, pages: 1, total: 0 })
  const [kindFilter, setKindFilter] = React.useState('all')
  const [statusFilter, setStatusFilter] = React.useState('all')
  const [queryInput, setQueryInput] = React.useState('')
  const [query, setQuery] = React.useState('')
  const [clearConfirm, setClearConfirm] = React.useState(false)
  const seqRef = React.useRef(0)
  const mountedRef = React.useRef(true)
  const flashRef = React.useRef(flash)
  flashRef.current = flash
  const prevQueryRef = React.useRef(queryInput.trim())

  React.useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  React.useEffect(() => {
    const trimmed = queryInput.trim()
    if (trimmed === prevQueryRef.current) return undefined
    const timer = setTimeout(() => {
      prevQueryRef.current = trimmed
      setPage(1)
      setQuery(trimmed)
    }, 220)
    return () => clearTimeout(timer)
  }, [queryInput])

  React.useEffect(() => {
    setClearConfirm(false)
  }, [kindFilter])

  const loadHistory = React.useCallback((targetPage, nextKind, nextStatus, nextQuery) => {
    const seq = ++seqRef.current
    const params = new URLSearchParams({
      page: String(targetPage),
      size: '50',
      kind: nextKind,
      status: nextStatus,
    })
    if (nextQuery) params.set('q', nextQuery)
    call('GET', '/history?' + params.toString())
      .then((info) => {
        if (!mountedRef.current || seq !== seqRef.current) return
        setItems(Array.isArray(info.items) ? info.items : [])
        setSummary(info.summary || null)
        setPageInfo({ page: info.page || 1, pages: info.pages || 1, total: info.total || 0 })
        if (info.page && info.page !== targetPage) setPage(info.page)
      })
      .catch((error) => {
        if (!mountedRef.current || seq !== seqRef.current) return
        setItems([])
        if (flashRef.current) flashRef.current(String((error && error.message) || error), c.error)
      })
  }, [])

  React.useEffect(() => {
    loadHistory(page, kindFilter, statusFilter, query)
  }, [page, kindFilter, statusFilter, query, historyRefreshTick, loadHistory])

  const deleteOne = (id) => run(async () => {
    await call('POST', '/history/delete', { id })
    loadHistory(page, kindFilter, statusFilter, query)
    flash(tr('已删除该条记录', 'History entry deleted'), c.ok)
  })

  const clearCurrent = () => run(async () => {
    setClearConfirm(false)
    const out = await call('POST', '/history/clear', { kind: kindFilter })
    loadHistory(1, kindFilter, statusFilter, query)
    flash(tr('已清空 ' + (out.removed || 0) + ' 条历史记录', 'Cleared ' + (out.removed || 0) + ' history record(s)'), c.ok)
  })

  const pillStyle = (active) => ({
    padding: '4px 10px', borderRadius: 999, fontSize: 11.5, cursor: 'pointer', whiteSpace: 'nowrap',
    border: '1px solid ' + (active ? c.brand : c.border),
    background: active ? 'color-mix(in srgb, ' + c.brand + ' 14%, transparent)' : c.layer2,
    color: active ? c.brand : c.text2,
    fontWeight: active ? 600 : 400,
  })

  const avgChips = []
  if (summary && summary.byKind) {
    const order = [['video', tr('视频', 'Video')], ['image', tr('图片', 'Image')], ['long-video', tr('长视频', 'Long')], ['upscale', tr('超分', 'Upscale')]]
    for (const [k, label] of order) {
      const bucket = summary.byKind[k]
      if (bucket && bucket.avgElapsedS !== null && bucket.avgElapsedS !== undefined) {
        avgChips.push(label + (en ? ' avg ' : ' 均耗 ') + formatElapsed(bucket.avgElapsedS, uiLang))
      }
    }
  }

  return h('section', {
    style: {
      border: '1px solid ' + c.borderStrong, borderRadius: 12, background: c.layer1,
      boxShadow: '0 1px 3px rgba(0,0,0,0.07)', padding: 16, display: 'grid', gap: 12,
    },
  },
  h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
    h('div', { style: { fontSize: 13, fontWeight: 600, color: c.text } },
      tr('生成历史（' + pageInfo.total + '）', 'History (' + pageInfo.total + ')')),
    summary ? h('span', { style: { fontSize: 11.5, color: c.text2 } },
      tr(
        '完成 ' + summary.completed + ' · 失败 ' + summary.failed + (summary.cancelled ? ' · 取消 ' + summary.cancelled : ''),
        summary.completed + ' done · ' + summary.failed + ' failed' + (summary.cancelled ? ' · ' + summary.cancelled + ' canceled' : ''),
      )) : null,
    avgChips.length ? h('span', {
      style: {
        fontSize: 11, color: c.text2, fontFamily: mono,
        padding: '2px 8px', borderRadius: 999,
        border: '1px solid ' + c.border, background: c.layer2,
      },
    }, avgChips.join(' · ')) : null,
    h('div', { style: { flex: 1 } }),
    h('button', {
      type: 'button',
      className: 'tw-file-btn',
      onClick: () => loadHistory(page, kindFilter, statusFilter, query),
      style: { padding: '4px 10px', fontSize: 12 },
    }, tr('刷新', 'Refresh')),
    clearConfirm
      ? h('div', { style: { display: 'inline-flex', gap: 6, alignItems: 'center' } },
        h('button', {
          type: 'button',
          onClick: clearCurrent,
          style: {
            padding: '4px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
            border: '1px solid ' + c.error, background: c.error, color: '#fff',
          },
        }, tr('确认清空', 'Confirm clear')),
        h('button', {
          type: 'button',
          className: 'tw-file-btn',
          onClick: () => setClearConfirm(false),
          style: { padding: '4px 10px', fontSize: 12 },
        }, tr('取消', 'Cancel')))
      : (() => {
        const clearCount = !summary
          ? 0
          : (kindFilter === 'all'
            ? (summary.total || 0)
            : ((summary.byKind && summary.byKind[kindFilter] && summary.byKind[kindFilter].count) || 0))
        return h('button', {
          type: 'button',
          disabled: clearCount === 0,
          onClick: () => setClearConfirm(true),
          style: {
            padding: '4px 10px', borderRadius: 8, fontSize: 12,
            cursor: clearCount > 0 ? 'pointer' : 'default',
            opacity: clearCount > 0 ? 1 : 0.5,
            border: '1px solid ' + c.error, background: 'transparent', color: c.error,
          },
        }, kindFilter === 'all' ? tr('清空全部', 'Clear all') : tr('清空当前类型', 'Clear type'))
      })()),
  h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
    h('div', { style: { display: 'flex', gap: 5, flexWrap: 'wrap' } },
      [['all', tr('全部', 'All')], ['video', tr('视频', 'Video')], ['image', tr('图片', 'Image')], ['long-video', tr('长视频', 'Long video')], ['upscale', tr('超分', 'Upscale')]].map(([id, label]) =>
        h('button', {
          key: 'kind-' + id, type: 'button',
          style: pillStyle(kindFilter === id),
          onClick: () => { setPage(1); setKindFilter(id) },
        }, label))),
    h('select', {
      value: statusFilter,
      'aria-label': tr('状态筛选', 'Filter by status'),
      onChange: (event) => { setPage(1); setStatusFilter(event.target.value) },
      style: {
        padding: '4px 9px', borderRadius: 8, fontSize: 12, color: c.text,
        background: c.layer2, border: '1px solid ' + c.border, outline: 'none',
      },
    },
    h('option', { value: 'all' }, tr('全部状态', 'All statuses')),
    h('option', { value: 'completed' }, tr('完成', 'Completed')),
    h('option', { value: 'failed' }, tr('失败', 'Failed')),
    h('option', { value: 'cancelled' }, tr('已取消', 'Canceled'))),
    h('input', {
      value: queryInput,
      onChange: (event) => setQueryInput(event.target.value),
      placeholder: tr('搜索名称 / 提示词 / 模型 / 种子…', 'Search name / prompt / model / seed…'),
      style: {
        flex: '1 1 200px', minWidth: 160, maxWidth: 320,
        padding: '5px 10px', borderRadius: 8, fontSize: 12, color: c.text,
        background: c.layer2, border: '1px solid ' + c.border, outline: 'none',
      },
    })),
  items === null
    ? h('div', {
        className: 'tw-skel-rows', role: 'status', 'aria-busy': 'true', 'aria-label': tr('读取中…', 'Loading…'),
      }, [0, 1, 2, 3, 4].map((i) => h('div', { key: 'h-skel-' + i, className: 'tw-skel tw-skel-row', 'aria-hidden': 'true' })))
    : items.length
      ? h('div', null,
        h('div', { className: 'tw-hist-table' },
          h('div', { className: 'tw-hist-head' },
            h('span', null, tr('类型', 'Type')),
            h('span', null, tr('名称 / 提示词', 'Name / Prompt')),
            h('span', { className: 'tw-hist-stat' }, tr('模型', 'Model')),
            h('span', { className: 'tw-hist-stat' }, tr('耗时', 'Elapsed')),
            h('span', { className: 'tw-hist-stat' }, tr('状态', 'Status')),
            h('span', { className: 'tw-hist-stat' }, tr('时间', 'Time')),
            h('span', { className: 'tw-hist-stat' }, tr('操作', 'Actions'))),
          items.map((row) => {
            const statusTone = row.status === 'completed' ? c.ok : (row.status === 'cancelled' ? c.warn : c.error)
            const statusText = row.status === 'completed'
              ? tr('完成', 'Done')
              : (row.status === 'cancelled' ? tr('取消', 'Canceled') : tr('失败', 'Failed'))
            const hasFile = Boolean(row.path) && row.fileExists !== false
            const canZoom = hasFile && (row.kind === 'image' || /\.(?:png|jpe?g|webp)$/i.test(row.path))
            const canPlay = hasFile && !canZoom && /\.(?:mp4|mov|webm|mkv)$/i.test(row.path)
            const elapsedText = row.elapsedS !== undefined && row.elapsedS !== null
              ? formatElapsed(row.elapsedS, uiLang) : '—'
            const whenMs = row.completedAt || row.savedAt || row.startedAt || row.createdAt
            const missingTag = row.path && row.fileExists === false ? tr('文件已删除', 'File deleted') : ''
            const subLine = [missingTag, row.promptHead, row.size ? row.size.replace('x', '×') : '', row.seed !== undefined && row.seed !== null ? (en ? 'seed ' : '种子 ') + row.seed : '']
              .filter(Boolean).join(' · ')
            return h('div', { key: row.id, className: 'tw-hist-row' },
              h('span', { className: 'tw-hist-kind' }, formatHistoryKindLabel(row.kind, row.mode, en)),
              h('div', { className: 'tw-hist-main' },
                h('div', {
                  className: 'tw-hist-name',
                  title: row.name || row.file || row.id,
                }, row.name || row.file || row.id),
                subLine ? h('div', { className: 'tw-hist-sub', title: row.promptHead || subLine }, subLine) : null,
                row.error ? h('div', { className: 'tw-hist-err', title: row.error }, row.error) : null),
              h('div', { className: 'tw-hist-stats' },
                h('span', { className: 'tw-hist-stat tw-hist-model', title: row.model || row.checkpoint || '' },
                  row.model || row.checkpoint || '—'),
                h('span', { className: 'tw-hist-stat', style: { fontFamily: mono, fontVariantNumeric: 'tabular-nums' } },
                  elapsedText),
                h('span', { className: 'tw-hist-stat', style: { color: statusTone, fontWeight: 500 } }, statusText),
                h('span', { className: 'tw-hist-stat', style: { fontSize: 11, fontVariantNumeric: 'tabular-nums' } },
                  formatShortTime(whenMs, uiLang) || '—')),
              h('div', { className: 'tw-hist-actions' },
                h('button', {
                  type: 'button',
                  className: 'tw-file-btn',
                  onClick: () => setMetaDetail(Object.assign({}, row, { historyId: row.id })),
                  style: { padding: '4px 8px', fontSize: 11.5 },
                }, tr('详情', 'Details')),
                canZoom ? h('button', {
                  type: 'button',
                  className: 'tw-file-btn',
                  onClick: () => setZoom({ path: row.path }),
                  style: { padding: '4px 8px', fontSize: 11.5 },
                }, tr('查看', 'View')) : null,
                canPlay ? h('button', {
                  type: 'button',
                  className: 'tw-file-btn',
                  onClick: () => setPlaying({
                    name: row.file || row.name,
                    url: API + '/clip?path=' + encodeURIComponent(row.path),
                    saved: true,
                    path: row.path,
                  }),
                  style: { padding: '4px 8px', fontSize: 11.5 },
                }, tr('播放', 'Play')) : null,
                h('button', {
                  type: 'button',
                  onClick: () => deleteOne(row.id),
                  style: {
                    padding: '4px 8px', borderRadius: 7, fontSize: 11.5, cursor: 'pointer',
                    border: '1px solid transparent', background: 'transparent', color: c.error,
                  },
                }, tr('删除', 'Delete'))))
          })),
        pageInfo.pages > 1 ? h('div', {
          style: {
            display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'center',
            marginTop: 12, fontSize: 12, color: c.text2, flexWrap: 'wrap',
          },
        },
        h('button', {
          type: 'button', disabled: pageInfo.page <= 1,
          onClick: () => setPage(Math.max(1, pageInfo.page - 1)),
          className: 'tw-file-btn',
          style: { padding: '5px 12px', fontSize: 12, opacity: pageInfo.page <= 1 ? 0.5 : 1 },
        }, tr('‹ 上一页', '‹ Prev')),
        h('span', null, tr(
          '第 ' + pageInfo.page + ' / ' + pageInfo.pages + ' 页 · 共 ' + pageInfo.total + ' 条',
          'Page ' + pageInfo.page + ' / ' + pageInfo.pages + ' · ' + pageInfo.total + ' items',
        )),
        h('button', {
          type: 'button', disabled: pageInfo.page >= pageInfo.pages,
          onClick: () => setPage(Math.min(pageInfo.pages, pageInfo.page + 1)),
          className: 'tw-file-btn',
          style: { padding: '5px 12px', fontSize: 12, opacity: pageInfo.page >= pageInfo.pages ? 0.5 : 1 },
        }, tr('下一页 ›', 'Next ›'))) : null)
      : h('div', { style: { fontSize: 12, color: c.text2, padding: '12px 0' } },
        tr('还没有匹配的生成历史记录。之后完成的视频、图片、长视频、超分及失败记录都会保存在这里。',
          'No matching history records yet. Completed and failed videos, images, long videos, and upscales will appear here.')))
}

export function renderHistoryTab(ctx) {
  return h(HistoryTabView, ctx)
}
