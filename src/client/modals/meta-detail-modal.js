// Shared generation metadata detail modal for library items, image results, and history entries.
import React from 'react'
import { h, uiLang } from '../i18n/runtime.js'
import { API, c, mono, call, formatElapsed, formatFullTime } from '../api.js'

const KIND_LABELS = {
  video: { zh: '视频', en: 'Video' },
  image: { zh: '图片', en: 'Image' },
  'long-video': { zh: '长视频', en: 'Long video' },
  upscale: { zh: '超分', en: 'Upscale' },
}

const MODE_LABELS = {
  text: { zh: '文生图', en: 'Text-to-image' },
  edit: { zh: '图生图', en: 'Image edit' },
  redraw: { zh: '重绘', en: 'Redraw' },
  auto: { zh: 'AI 动态', en: 'AI dynamic' },
  manual: { zh: '手动分镜', en: 'Manual' },
  upscale: { zh: '超分', en: 'Upscale' },
  concat: { zh: '合并', en: 'Merge' },
}

const STATUS_LABELS = {
  completed: { zh: '完成', en: 'Done' },
  failed: { zh: '失败', en: 'Failed' },
  cancelled: { zh: '已取消', en: 'Canceled' },
}

export function formatHistoryKindLabel(kind, mode, en) {
  if (kind === 'image' && mode && MODE_LABELS[mode]) {
    return en ? MODE_LABELS[mode].en : MODE_LABELS[mode].zh
  }
  const entry = KIND_LABELS[kind]
  const base = entry ? (en ? entry.en : entry.zh) : (kind || (en ? 'Unknown' : '未知'))
  if (mode && MODE_LABELS[mode] && kind !== 'image' && mode !== kind) {
    return base + ' · ' + (en ? MODE_LABELS[mode].en : MODE_LABELS[mode].zh)
  }
  return base
}

export function MetaDetailModal({ item, onClose, onPlay, onZoom, onReveal, flash }) {
  const en = uiLang === 'en'
  const tr = (zh, eng) => (en ? eng : zh)
  const [fullRecord, setFullRecord] = React.useState(null)
  const [loading, setLoading] = React.useState(false)
  const seqRef = React.useRef(0)
  const mountedRef = React.useRef(true)

  React.useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  React.useEffect(() => {
    const seq = ++seqRef.current
    setFullRecord(null)
    if (!item || item.prompt || !item.historyId) {
      setLoading(false)
      return undefined
    }
    setLoading(true)
    call('GET', '/history/item?id=' + encodeURIComponent(item.historyId))
      .then((res) => {
        if (!mountedRef.current || seq !== seqRef.current) return
        if (res && res.item) setFullRecord(res.item)
      })
      .catch(() => { /* fallback to library metadata */ })
      .finally(() => {
        if (mountedRef.current && seq === seqRef.current) setLoading(false)
      })
    return undefined
  }, [item && item.historyId, item && item.path, item && item.name])

  React.useEffect(() => {
    if (!item) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [item, onClose])

  if (!item) return null
  const merged = Object.assign({}, item, fullRecord || {}, {
    params: Object.assign({}, (item && item.params) || {}, (fullRecord && fullRecord.params) || {}),
  })
  const kind = merged.kind || (merged.mediaKind === 'image' ? 'image' : 'video')
  const status = merged.status || 'completed'
  const statusTone = status === 'completed' ? c.ok : (status === 'cancelled' ? c.warn : c.error)
  const elapsedText = merged.elapsedS !== undefined && merged.elapsedS !== null && merged.elapsedS !== ''
    ? formatElapsed(merged.elapsedS, uiLang)
    : (merged.elapsedMs !== undefined && merged.elapsedMs !== null
      ? formatElapsed(merged.elapsedMs / 1000, uiLang)
      : '')
  const promptText = merged.prompt || merged.promptHead || ''
  const sizeText = merged.width && merged.height
    ? merged.width + '×' + merged.height
    : (merged.size ? String(merged.size).replace('x', '×') : '')
  const params = merged.params || {}
  const facts = [
    [tr('类型', 'Type'), formatHistoryKindLabel(kind, merged.mode, en)],
    [tr('状态', 'Status'), STATUS_LABELS[status] ? (en ? STATUS_LABELS[status].en : STATUS_LABELS[status].zh) : status, statusTone],
    elapsedText ? [tr('生成耗时', 'Gen time'), elapsedText, c.brand] : null,
    merged.model ? [tr('模型版本', 'Model'), merged.model + (merged.modelKind ? ' (' + merged.modelKind + ')' : '')] : null,
    merged.checkpoint ? [tr('权重文件', 'Checkpoint'), merged.checkpoint] : null,
    sizeText ? [tr('分辨率', 'Resolution'), sizeText] : null,
    merged.frames ? [tr('帧数', 'Frames'), String(merged.frames)] : null,
    merged.seconds ? [tr('视频时长', 'Clip length'), Number(merged.seconds).toFixed(2) + (en ? 's' : ' 秒')] : null,
    merged.seed !== undefined && merged.seed !== null && merged.seed !== ''
      ? [tr('种子', 'Seed'), String(merged.seed) + (merged.seedRandom ? (en ? ' (random)' : '（随机）') : '')]
      : null,
    merged.bytes ? [tr('文件大小', 'Size'), merged.bytes >= 1048576
      ? (merged.bytes / 1048576).toFixed(1) + ' MB'
      : Math.max(1, Math.round(merged.bytes / 1024)) + ' KB'] : null,
    merged.startedAt ? [tr('开始时间', 'Started'), formatFullTime(merged.startedAt, uiLang)] : null,
    merged.completedAt ? [tr('完成时间', 'Completed'), formatFullTime(merged.completedAt, uiLang)] : null,
    merged.savedAt && merged.savedAt !== merged.completedAt
      ? [tr('保存时间', 'Saved'), formatFullTime(merged.savedAt, uiLang)] : null,
    merged.source ? [tr('来源', 'Source'), merged.source] : null,
    merged.file ? [tr('文件名', 'File'), merged.file] : null,
  ].filter(Boolean)

  const paramRows = [
    params.steps ? ['steps', String(params.steps)] : null,
    params.knots ? ['knots', String(params.knots)] : null,
    params.sampler ? ['sampler', String(params.sampler)] : null,
    params.cfg !== undefined ? ['cfg', String(params.cfg)] : null,
    params.shift ? ['shift', String(params.shift)] : null,
    params.scheduleMode ? [tr('调度模式', 'Schedule'), String(params.scheduleMode)] : null,
    params.latentPlan ? [tr('二采步数', 'Latent plan'), String(params.latentPlan)] : null,
    params.latentSpec ? [tr('二采参数', 'Latent spec'), String(params.latentSpec)] : null,
    params.audioMode ? [tr('音频模式', 'Audio mode'), String(params.audioMode)] : null,
    params.denoise !== undefined || merged.denoise !== undefined
      ? [tr('降噪', 'Denoise'), String(params.denoise !== undefined ? params.denoise : merged.denoise)] : null,
    params.maskUsed ? [tr('遮罩', 'Mask'), tr('已使用', 'Used')
      + (params.maskGrow ? ' · ' + tr('扩张 ', 'grow ') + params.maskGrow : '')
      + (params.maskFeather ? ' · ' + tr('羽化 ', 'feather ') + params.maskFeather : '')
      + (params.maskInvert ? ' · ' + tr('反选', 'invert') : '')] : null,
    params.facefix ? ['facefix', tr('开启', 'On')] : null,
    params.snapback !== undefined ? ['snapback', params.snapback ? tr('开启', 'On') : tr('关闭', 'Off')] : null,
    params.refCount ? [tr('参考素材数', 'Ref count'), String(params.refCount)] : null,
    params.audioRefCount ? [tr('参考音频数', 'Audio refs'), String(params.audioRefCount)] : null,
    params.pins ? ['pins', String(params.pins)] : null,
    params.scale || merged.scale ? [tr('超分倍率', 'Scale'), '×' + (params.scale || merged.scale)] : null,
    params.clipCount || merged.clipCount
      ? [tr('分段数', 'Clips'), String(params.clipCount || merged.clipCount)] : null,
    params.concatMode || merged.concatMode
      ? [tr('拼接方式', 'Merge mode'), String(params.concatMode || merged.concatMode)] : null,
    Array.isArray(params.loras) && params.loras.length
      ? ['LoRA', params.loras.map((l) => l.name + ' (' + l.strength + ', ' + l.apply + ')').join('\n')] : null,
  ].filter(Boolean)

  const clipList = Array.isArray(params.clips) && params.clips.length
    ? params.clips
    : (Array.isArray(merged.clips) ? merged.clips : [])

  const copyText = (text, label) => {
    if (!text) return
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text)
        .then(() => flash && flash(tr('已复制', 'Copied ') + label, c.ok))
        .catch(() => flash && flash(tr('复制失败', 'Copy failed'), c.error))
      return
    }
    if (flash) flash(tr('当前环境不支持自动复制', 'Clipboard copy is unavailable here'), c.warn)
  }

  const hasFile = Boolean(merged.path) && merged.fileExists !== false
  const canOpenImage = hasFile && (kind === 'image' || (kind === 'upscale' && /\.(?:png|jpe?g|webp)$/i.test(merged.path || merged.file || '')))
  const canPlayVideo = hasFile && !canOpenImage && /\.(?:mp4|mov|webm|mkv)$/i.test(merged.path || merged.file || '')

  return h('div', {
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': tr('生成详情', 'Generation details'),
    onClick: onClose,
    style: {
      position: 'fixed', inset: 0, zIndex: 10020,
      background: 'rgba(0,0,0,0.52)', display: 'flex',
      alignItems: 'center', justifyContent: 'center', padding: 16,
    },
  },
  h('div', {
    className: 'tw-modal-card',
    onClick: (event) => event.stopPropagation(),
    style: {
      width: 'min(680px, 100%)', maxHeight: 'min(86vh, 780px)',
      display: 'grid', gridTemplateRows: 'auto minmax(0,1fr) auto',
      borderRadius: 14, border: '1px solid ' + c.borderStrong,
      background: c.layer1, boxShadow: '0 24px 64px rgba(0,0,0,0.34)',
      overflow: 'hidden',
    },
  },
  h('div', {
    style: {
      display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px',
      borderBottom: '1px solid ' + c.border,
    },
  },
  h('div', {
    style: {
      flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, color: c.text,
      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
    },
    title: merged.name || merged.file || '',
  }, merged.name || merged.file || tr('生成详情', 'Generation details')),
  h('button', {
    type: 'button', onClick: onClose, className: 'tw-file-btn',
    style: { padding: '4px 10px', fontSize: 12 },
  }, tr('关闭', 'Close'))),
  h('div', {
    style: { padding: 16, overflowY: 'auto', display: 'grid', gap: 14, alignContent: 'start' },
  },
  merged.error ? h('div', {
    style: {
      padding: '8px 12px', borderRadius: 8, fontSize: 12, color: c.error,
      border: '1px solid color-mix(in srgb, ' + c.error + ' 40%, transparent)',
      background: 'color-mix(in srgb, ' + c.error + ' 10%, transparent)',
      whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
    },
  }, merged.error) : null,
  h('div', { className: 'tw-meta-grid' },
    facts.map(([label, value, color], idx) => h('div', {
      key: 'fact-' + idx,
      className: 'tw-meta-cell',
    },
    h('span', { className: 'tw-meta-label' }, label),
    h('span', {
      className: 'tw-meta-val',
      style: { color: color || c.text, fontFamily: mono },
      title: String(value),
    }, String(value))))),
  promptText || loading ? h('div', { style: { display: 'grid', gap: 6 } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
      h('span', { style: { fontSize: 12, fontWeight: 600, color: c.text } },
        tr('提示词', 'Prompt') + (loading ? tr('（加载完整内容…）', ' (loading full prompt…)') : '')),
      promptText ? h('button', {
        type: 'button', className: 'tw-file-btn',
        onClick: () => copyText(promptText, tr('提示词', 'prompt')),
        style: { padding: '2px 8px', fontSize: 11, marginLeft: 'auto' },
      }, tr('复制提示词', 'Copy prompt')) : null),
    h('pre', {
      style: {
        margin: 0, padding: '10px 12px', borderRadius: 9,
        border: '1px solid ' + c.border, background: c.layer2,
        fontSize: 12, lineHeight: 1.6, color: c.text, fontFamily: mono,
        whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 220, overflow: 'auto',
      },
    }, promptText || '—')) : null,
  paramRows.length ? h('div', { style: { display: 'grid', gap: 6 } },
    h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, tr('生成参数', 'Parameters')),
    h('div', {
      style: {
        display: 'grid', gap: 6, padding: '10px 12px', borderRadius: 9,
        border: '1px solid ' + c.border, background: c.layer2,
      },
    }, paramRows.map(([k, v], idx) => h('div', {
      key: 'param-' + idx,
      style: { display: 'grid', gridTemplateColumns: '110px minmax(0,1fr)', gap: 8, fontSize: 11.5 },
    },
    h('span', { style: { color: c.text2 } }, k),
    h('span', { style: { color: c.text, fontFamily: mono, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, v))))) : null,
  clipList.length ? h('div', { style: { display: 'grid', gap: 6 } },
    h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } },
      tr('合并片段（' + clipList.length + '）', 'Merged clips (' + clipList.length + ')')),
    h('div', {
      style: {
        padding: '8px 12px', borderRadius: 9, border: '1px solid ' + c.border,
        background: c.layer2, fontSize: 11.5, fontFamily: mono, color: c.text2,
        display: 'grid', gap: 3,
      },
    }, clipList.map((clip, i) => h('div', { key: 'clip-' + i }, (i + 1) + '. ' + clip)))) : null),
  h('div', {
    style: {
      display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
      padding: '10px 16px', borderTop: '1px solid ' + c.border, background: c.layer2,
    },
  },
  merged.seed !== undefined && merged.seed !== null && merged.seed !== '' ? h('button', {
    type: 'button', className: 'tw-file-btn',
    onClick: () => copyText(String(merged.seed), tr('种子', 'seed')),
    style: { padding: '5px 11px', fontSize: 12 },
  }, tr('复制种子', 'Copy seed')) : null,
  canOpenImage && merged.path && onZoom ? h('button', {
    type: 'button', className: 'tw-file-btn',
    onClick: () => { onClose(); onZoom({ path: merged.path }) },
    style: { padding: '5px 11px', fontSize: 12 },
  }, tr('查看图片', 'View image')) : null,
  canPlayVideo && onPlay ? h('button', {
    type: 'button', className: 'tw-file-btn',
    onClick: () => {
      onClose()
      onPlay({
        name: merged.file || merged.name,
        url: API + '/clip?path=' + encodeURIComponent(merged.path),
        saved: true,
        path: merged.path,
      })
    },
    style: { padding: '5px 11px', fontSize: 12 },
  }, tr('播放视频', 'Play video')) : null,
  hasFile && onReveal ? h('button', {
    type: 'button', className: 'tw-file-btn',
    onClick: () => onReveal(merged.path),
    style: { padding: '5px 11px', fontSize: 12 },
  }, tr('打开所在文件夹', 'Open folder')) : null,
  h('div', { style: { flex: 1 } }),
  h('button', {
    type: 'button', className: 'tw-file-btn',
    onClick: onClose,
    style: { padding: '5px 14px', fontSize: 12 },
  }, tr('关闭', 'Close')))))
}
