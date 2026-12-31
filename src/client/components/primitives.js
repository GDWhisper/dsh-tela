// Reusable low-level UI primitives, dialogs, lightbox, and job row component.
import React from 'react'
import { h } from '../i18n/runtime.js'
import { API, c, mono } from '../api.js'
import { aspectPreviewRect } from '../media-aspect.js'

  function Icon(owner) {
  const size = (owner && owner.size) || 18
  return h('svg', {
    viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': true,
    style: { display: 'block', color: 'currentColor' },
  },
  h('rect', { x: 2.5, y: 5, width: 19, height: 14, rx: 2.5, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 }),
  h('path', { d: 'M10 9.2 L15 12 L10 14.8 Z', fill: 'currentColor' }),
  h('path', { d: 'M2.5 9 H21.5 M2.5 15 H21.5', stroke: 'currentColor', strokeWidth: 1.1, opacity: 0.55 }))
}

function ZoomInIcon({ size = 16, strokeWidth = 1.9 } = {}) {
  return h('svg', {
    viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': true,
    fill: 'none', stroke: 'currentColor', strokeWidth, strokeLinecap: 'round',
    style: { display: 'block' },
  },
  h('circle', { cx: 10.5, cy: 10.5, r: 6.5 }),
  h('path', { d: 'M15.6 15.6 L21 21' }),
  h('path', { d: 'M8 10.5 H13 M10.5 8 V13' }))
}

function LockIcon({ size = 16, style } = {}) {
  return h('svg', {
    viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': true, focusable: 'false',
    fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
    style: Object.assign({ display: 'block', flex: '0 0 auto' }, style || null),
  },
  h('rect', { x: 5, y: 10.5, width: 14, height: 9.5, rx: 2.2 }),
  h('path', { d: 'M8.5 10.5V7.7a3.5 3.5 0 0 1 7 0v2.8' }),
  h('path', { d: 'M12 14.4v2.1' }))
}

const chip = (label, tone) => h('span', {
  style: {
    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '2px 9px',
    borderRadius: 999, fontSize: 12, lineHeight: '18px',
    border: '1px solid ' + c.border, color: tone || c.text2, background: c.layer2,
  },
}, h('span', { style: { width: 6, height: 6, borderRadius: 999, background: tone || c.idle } }), label)

const button = (label, onClick, opts) => h('button', {
  type: 'button',
  className: 'tw-btn',
  onClick,
  title: opts && opts.title,
  disabled: opts && opts.disabled,
  style: {
    height: 36, padding: '0 14px', borderRadius: 8, fontSize: 13,
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    cursor: (opts && opts.disabled) ? 'default' : 'pointer',
    border: '1px solid ' + ((opts && opts.primary) ? 'transparent' : 'color-mix(in srgb, var(--dsw-alias-label-primary) 20%, transparent)'),
    background: (opts && opts.primary) ? c.brand : c.layer2,
    color: (opts && opts.primary) ? 'var(--dsw-alias-bg-base)' : c.text,
    opacity: (opts && opts.disabled) ? 0.55 : 1,
    whiteSpace: 'nowrap',
    boxSizing: 'border-box',
    ...((opts && opts.style) || {}),
  },
}, label)

// Live aspect-ratio preview: the inner frame keeps the computed W×H shape so
// the output format is visible before submitting, not only after generation.
function AspectPreview({ width, height, size = 40, style }) {
  const box = Math.max(20, Number(size) || 40)
  const rect = aspectPreviewRect(width, height, box)
  if (!rect) return null
  const label = Math.round(Number(width)) + '×' + Math.round(Number(height))
  return h('div', {
    title: label,
    'aria-label': label,
    style: Object.assign({
      width: box, height: box, flex: '0 0 auto', display: 'grid', placeItems: 'center',
      borderRadius: 8, background: c.layer1, border: '1px solid ' + c.border,
      boxSizing: 'border-box',
    }, style || null),
  }, h('div', {
    style: {
      width: rect.w, height: rect.h, borderRadius: 3, boxSizing: 'border-box',
      border: '1.5px solid ' + c.brand,
      background: 'color-mix(in srgb, ' + c.brand + ' 16%, transparent)',
    },
  }))
}

const field = (label, input, opts) => h('label', {
  title: opts && opts.title,
  style: { display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5, lineHeight: 1.35, color: c.text2, minWidth: 0, wordBreak: 'break-word' },
}, label, input)

const input = (props) => h('input', Object.assign({
  style: {
    height: 36, padding: '0 12px', fontSize: 13, outline: 'none', width: '100%',
    boxSizing: 'border-box',
  },
}, props))

// A number field that lets people clear and retype freely; the value is
// clamped and applied only on blur / Enter, so typing "5" after "2" does
// not jump to 12 mid-keystroke.
function NumberBox({ value, min, max, step, onCommit, placeholder, title, style }) {
  const shown = value === undefined || value === null ? '' : String(value)
  const [text, setText] = React.useState(shown)
  const [focused, setFocused] = React.useState(false)
  React.useEffect(() => {
    if (!focused) setText(shown)
  }, [shown, focused])
  const commit = () => {
    const raw = String(text).trim()
    if (raw === '') { setText(shown); return }
    let number = Number(raw)
    if (!Number.isFinite(number)) { setText(shown); return }
    number = Math.max(min, Math.min(max, number))
    if (step === 1 || Number(step) === 1) number = Math.round(number)
    setText(String(number))
    onCommit(number)
  }
  return input({
    type: 'number', value: text, min, max, step, placeholder, title,
    onChange: (event) => setText(event.target.value),
    onFocus: () => setFocused(true),
    onBlur: () => { setFocused(false); commit() },
    onKeyDown: (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        commit()
        event.currentTarget.blur()
      }
    },
    style,
  })
}

function bar(progress, tone) {
  return h('div', {
    style: { height: 5, borderRadius: 999, background: c.layer2, overflow: 'hidden' },
  }, h('div', {
    style: {
      width: Math.max(0, Math.min(100, progress || 0)) + '%', height: '100%',
      background: 'linear-gradient(90deg, ' + (tone || c.brand) + ', color-mix(in srgb, ' + (tone || c.brand) + ' 55%, #ffffff))',
      transition: 'width 300ms linear',
    },
  }))
}

function ConfirmDialog({ title, detail, confirmLabel, cancelLabel, onConfirm, onCancel, extraLabel, onExtra }) {
  React.useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])
  return h('div', {
    className: 'tw-panel-overlay',
    onClick: onCancel,
    style: {
      background: 'rgba(0,0,0,0.55)', zIndex: 10000,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, cursor: 'default',
    },
  },
  h('div', {
    onClick: (event) => event.stopPropagation(),
    style: {
      width: 'min(460px, 100%)', maxHeight: '100%', overflowY: 'auto', boxSizing: 'border-box',
      background: c.layer1, border: '1px solid ' + c.borderStrong,
      borderRadius: 12, boxShadow: '0 24px 70px rgba(0,0,0,0.35)', padding: 18, display: 'grid', gap: 12,
    },
  },
  h('div', { style: { fontSize: 14, fontWeight: 600, color: c.text } }, title),
  detail ? h('div', { style: { fontSize: 12, color: c.text2, lineHeight: 1.7, whiteSpace: 'pre-wrap' } }, detail) : null,
  h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4, flexWrap: 'wrap' } },
    h('button', {
      type: 'button', onClick: onCancel,
      style: {
        padding: '7px 16px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
        border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
      },
    }, cancelLabel || '取消'),
    h('button', {
      type: 'button', onClick: onConfirm,
      style: {
        padding: '7px 16px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
        border: '1px solid ' + (extraLabel ? c.borderStrong : 'transparent'),
        background: extraLabel ? c.layer2 : c.error, color: extraLabel ? c.text : 'var(--dsw-alias-bg-base)',
      },
  }, confirmLabel),
    extraLabel ? h('button', {
      type: 'button', onClick: onExtra,
      style: {
        padding: '7px 16px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
        border: '1px solid transparent', background: c.brand, color: 'var(--dsw-alias-bg-base)',
      },
    }, extraLabel) : null)))
}

function MergeDialog({ paths, onMove, onRemove, onConfirm, onCancel }) {
  React.useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])
  const tone = {
    padding: '4px 9px', borderRadius: 7, fontSize: 11.5, cursor: 'pointer',
    border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
  }
  return h('div', {
    className: 'tw-panel-overlay',
    onClick: onCancel,
    style: {
      background: 'rgba(0,0,0,0.55)', zIndex: 10000,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, cursor: 'default',
    },
  },
  h('div', {
    onClick: (event) => event.stopPropagation(),
    style: {
      width: 'min(540px, 100%)', maxHeight: '100%', overflowY: 'auto', boxSizing: 'border-box',
      background: c.layer1, border: '1px solid ' + c.borderStrong,
      borderRadius: 12, boxShadow: '0 24px 70px rgba(0,0,0,0.35)', padding: 18, display: 'grid', gap: 12,
    },
  },
  h('div', { style: { fontSize: 14, fontWeight: 600, color: c.text } }, '合并视频（按顺序）'),
  h('div', { style: { fontSize: 12, color: c.text2, lineHeight: 1.7 } },
    '按下面的顺序拼接。分辨率/编码一致时无损拼接；不一致会自动重新编码，时间会更久。'),
  h('div', { style: { display: 'grid', gap: 6, maxHeight: '46vh', overflow: 'auto' } },
    paths.map((file, index) => h('div', {
      key: file + '-' + index,
      style: {
        display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', padding: '6px 8px', borderRadius: 8,
        border: '1px solid ' + c.border, background: c.layer2, fontSize: 12, color: c.text,
      },
    },
    h('span', { style: { width: 22, fontFamily: mono, color: c.text2 } }, String(index + 1)),
    h('span', {
      title: file,
      style: { flex: '1 1 160px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
    }, String(file).split(/[\\/]/).pop()),
    h('button', {
      type: 'button', disabled: index === 0, onClick: () => onMove(index, -1),
      style: Object.assign({}, tone, { opacity: index === 0 ? 0.55 : 1, cursor: index === 0 ? 'default' : 'pointer' }),
    }, '上移'),
    h('button', {
      type: 'button', disabled: index === paths.length - 1, onClick: () => onMove(index, 1),
      style: Object.assign({}, tone, {
        opacity: index === paths.length - 1 ? 0.55 : 1,
        cursor: index === paths.length - 1 ? 'default' : 'pointer',
      }),
    }, '下移'),
    h('button', { type: 'button', onClick: () => onRemove(index), style: tone }, '移除')))),
  h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4, flexWrap: 'wrap' } },
    h('button', {
      type: 'button', onClick: onCancel,
      style: {
        padding: '7px 16px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
        border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
      },
    }, '取消'),
    h('button', {
      type: 'button', onClick: onConfirm, disabled: paths.length < 2,
      style: {
        padding: '7px 16px', borderRadius: 8, fontSize: 13,
        cursor: paths.length < 2 ? 'default' : 'pointer', opacity: paths.length < 2 ? 0.55 : 1,
        border: '1px solid transparent', background: c.brand, color: 'var(--dsw-alias-bg-base)',
      },
    }, '开始合并'))))
}

function Lightbox({ file, src, caption, alt, fixed, zIndex, onClose }) {
  const imgSrc = src || (file ? API + '/image?path=' + encodeURIComponent(file) : '')
  const label = caption !== undefined ? caption : (file || '')
  const isFilePath = !src && Boolean(file)
  const [view, setView] = React.useState({ scale: 1, x: 0, y: 0 })
  const [dragging, setDragging] = React.useState(false)
  const overlayRef = React.useRef(null)
  const dragRef = React.useRef(null)
  const dragMovedRef = React.useRef(false)
  const suppressClickRef = React.useRef(false)
  React.useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    // Capture phase ensures Escape closes only the top-most lightbox without
    // also dismissing an underlying modal (e.g. Inspiration detail modal).
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  React.useEffect(() => {
    setView({ scale: 1, x: 0, y: 0 })
    setDragging(false)
    dragRef.current = null
    dragMovedRef.current = false
    suppressClickRef.current = false
  }, [imgSrc])
  React.useEffect(() => {
    const node = overlayRef.current
    if (!node) return undefined
    const onWheel = (event) => {
      event.preventDefault()
      const box = node.getBoundingClientRect()
      const dx = event.clientX - (box.left + box.width / 2)
      const dy = event.clientY - (box.top + box.height / 2)
      const factor = Math.min(2, Math.max(0.5, Math.exp(-Number(event.deltaY || 0) * 0.002)))
      setView((prev) => {
        const scale = Math.min(8, Math.max(1, prev.scale * factor))
        if (scale === prev.scale) return prev
        if (scale <= 1) return { scale: 1, x: 0, y: 0 }
        const k = scale / prev.scale
        return {
          scale,
          x: dx - k * (dx - prev.x),
          y: dy - k * (dy - prev.y),
        }
      })
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [])
  const startDrag = (event) => {
    if (view.scale <= 1 || event.button !== 0) return
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: view.x,
      originY: view.y,
    }
    dragMovedRef.current = false
    suppressClickRef.current = false
    setDragging(true)
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* unavailable */ }
  }
  const moveDrag = (event) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId || view.scale <= 1) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (Math.abs(dx) + Math.abs(dy) > 3) dragMovedRef.current = true
    setView((prev) => ({ scale: prev.scale, x: drag.originX + dx, y: drag.originY + dy }))
  }
  const endDrag = (event) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragging(false)
    suppressClickRef.current = dragMovedRef.current
    try { event.currentTarget.releasePointerCapture(event.pointerId) } catch { /* ignore */ }
    window.setTimeout(() => {
      suppressClickRef.current = false
      dragMovedRef.current = false
    }, 60)
  }
  const handleOverlayClick = (event) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      event.stopPropagation()
      return
    }
    onClose()
  }
  return h('div', {
    ref: overlayRef,
    className: 'tw-panel-overlay',
    onClick: handleOverlayClick,
    style: {
      position: fixed ? 'fixed' : undefined,
      background: 'rgba(0,0,0,0.72)', zIndex: zIndex || 9999, overflow: 'hidden',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, cursor: 'zoom-out',
    },
  },
  h('button', {
    type: 'button',
    className: 'tw-lightbox-close',
    title: '关闭',
    'aria-label': '关闭',
    onClick: (event) => { event.stopPropagation(); onClose() },
  }, '×'),
  h('img', {
    src: imgSrc, alt: alt || label || '',
    draggable: false,
    onPointerDown: startDrag,
    onPointerMove: moveDrag,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onClick: (event) => {
      if (suppressClickRef.current || view.scale > 1 || dragging) {
        event.stopPropagation()
        if (!dragging) suppressClickRef.current = false
      }
    },
    onDoubleClick: (event) => {
      event.stopPropagation()
      setView({ scale: 1, x: 0, y: 0 })
      setDragging(false)
    },
    style: {
      maxWidth: '100%', maxHeight: '100%', borderRadius: 10,
      boxShadow: '0 16px 60px rgba(0,0,0,0.55)',
      transform: 'translate(' + view.x + 'px, ' + view.y + 'px) scale(' + view.scale + ')',
      transformOrigin: 'center center',
      cursor: view.scale > 1 ? (dragging ? 'grabbing' : 'grab') : 'zoom-out',
      userSelect: 'none', touchAction: 'none',
    },
  }),
  label ? h('div', {
    style: {
      position: 'absolute', bottom: 18, left: '50%', transform: 'translateX(-50%)',
      maxWidth: 'calc(100% - 48px)', textAlign: 'center',
      color: '#fff', fontSize: 12, lineHeight: 1.4,
      background: 'rgba(15,23,42,0.68)', backdropFilter: 'blur(4px)',
      padding: '4px 12px', borderRadius: 8, wordBreak: 'break-word',
      fontFamily: isFilePath ? mono : undefined,
      pointerEvents: 'none',
    },
  }, label) : null)
}

function JobRow({ job, onSave, onPreview, onDiscard, onCancel, onReveal, onContinue, onRemix }) {
  const [cancelling, setCancelling] = React.useState(false)
  const [remixing, setRemixing] = React.useState(false)
  const [previewUrl, setPreviewUrl] = React.useState('')
  const [previewStep, setPreviewStep] = React.useState('')
  const done = job.status === 'completed'
  const failed = job.status === 'failed'
  const cancelled = job.status === 'cancelled'
  const active = !done && !failed && !cancelled
  const tone = done ? c.ok : (failed ? c.error : (cancelled ? c.warn : c.brand))
  const previewUrlRef = React.useRef('')
  const mountedRef = React.useRef(true)
  React.useEffect(() => () => {
    mountedRef.current = false
    if (previewUrlRef.current) { URL.revokeObjectURL(previewUrlRef.current); previewUrlRef.current = '' }
  }, [])
  React.useEffect(() => {
    if (!previewUrlRef.current || previewUrlRef.current === previewUrl) return
    const oldUrl = previewUrlRef.current
    previewUrlRef.current = previewUrl
    URL.revokeObjectURL(oldUrl)
  }, [previewUrl])
  React.useEffect(() => {
    if (!active || !job.previewAvailable) {
      setPreviewUrl('')
      setPreviewStep('')
      return undefined
    }
    let alive = true
    const ac = new AbortController()
    const seq = Number(job.previewSeq || 0)
    const loadFrame = async () => {
      try {
        const res = await fetch(API + '/preview-frame?id=' + encodeURIComponent(job.id) + '&seq=' + seq, { signal: ac.signal })
        if (!res.ok || !alive) return
        const step = res.headers.get('x-tela-preview-step') || ''
        const steps = res.headers.get('x-tela-preview-steps') || ''
        const blob = await res.blob()
        if (!alive) return
        const nextUrl = URL.createObjectURL(blob)
        if (!previewUrlRef.current) previewUrlRef.current = nextUrl
        setPreviewUrl(nextUrl)
        setPreviewStep(step && steps ? (step + '/' + steps) : (step || ''))
      } catch { /* transient preview fetch miss or abort */ }
    }
    loadFrame()
    return () => { alive = false; ac.abort() }
  }, [active, job.id, job.previewAvailable, job.previewSeq])
  const clock = (ms) => {
    if (!ms) return '—'
    const d = new Date(ms)
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
      + ':' + String(d.getSeconds()).padStart(2, '0')
  }
  const elapsed = Math.round(job.elapsed || 0)
  const took = elapsed >= 60 ? Math.floor(elapsed / 60) + '分' + String(elapsed % 60).padStart(2, '0') + '秒' : elapsed + '秒'
  const actionButton = (label, onClick, tone, disabled = false) => h('button', {
    type: 'button', onClick, className: 'tw-btn tw-soft',
    disabled: Boolean(disabled),
    style: {
      padding: '6px 12px', borderRadius: 8, fontSize: 12, cursor: disabled ? 'default' : 'pointer',
      opacity: disabled ? 0.55 : 1,
      whiteSpace: 'nowrap',
      border: '1px solid ' + (tone === 'primary' ? 'transparent' : 'transparent'),
      background: tone === 'primary' ? c.brand : undefined,
      color: tone === 'primary' ? 'var(--dsw-alias-bg-base)' : (tone === 'danger' ? c.error : c.text),
      fontWeight: tone === 'primary' ? 600 : 500,
    },
  }, label)
  const handleCancel = async () => {
    if (cancelling) return
    setCancelling(true)
    try {
      if (onCancel) await onCancel(job.id)
      else if (onDiscard) await onDiscard(job.id)
    } finally {
      if (mountedRef.current) setCancelling(false)
    }
  }
  const handleRemix = async () => {
    if (remixing || !onRemix) return
    setRemixing(true)
    try {
      await onRemix(job)
    } finally {
      if (mountedRef.current) setRemixing(false)
    }
  }
  // Two full-width lines: nothing is left floating in an empty middle column.
  return h('div', {
    className: 'tw-row',
    style: {
      display: 'grid', gap: 7, padding: '10px 12px',
      borderTop: '1px solid ' + c.border, borderRadius: 8,
    },
  },
  h('div', { className: 'tw-job-top' },
    h('div', {
      className: 'tw-job-title',
      title: job.name || job.promptHead || job.id,
    }, job.name || job.promptHead || job.id),
    h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: tone, flex: '0 0 auto' } },
      h('span', { style: { width: 6, height: 6, borderRadius: 999, background: tone, flex: '0 0 auto' } }),
      job.status === 'in_progress' ? '渲染中' : (done ? '完成' : (cancelled ? '已取消' : (failed ? '失败' : '排队')))),
    active ? actionButton(cancelling ? '取消中…' : '取消', handleCancel, 'danger', cancelling) : null,
    done && !job.savedTo ? actionButton('预览', () => onPreview(job), 'neutral') : null,
    done && !job.savedTo ? actionButton('保存', () => onSave(job.id), 'primary') : null,
    done && onRemix ? actionButton(remixing ? '重混中…' : '重混', handleRemix, 'neutral', remixing) : null,
    done && !job.savedTo ? actionButton('放弃', () => onDiscard(job.id), 'danger') : null,
    job.savedTo ? h('span', {
      style: {
        fontSize: 11, color: c.ok, whiteSpace: 'nowrap', flex: '0 0 auto',
        padding: '2px 8px', borderRadius: 999,
        background: 'color-mix(in srgb, ' + c.ok + ' 15%, transparent)',
        border: '1px solid color-mix(in srgb, ' + c.ok + ' 35%, transparent)',
      },
    }, '已保存') : null,
    job.savedTo ? actionButton('播放', () => onPreview(job), 'neutral') : null,
    job.savedTo ? actionButton('在文件夹中查看', () => onReveal(job), 'neutral') : null,
    job.savedTo ? actionButton('续首尾帧', () => onContinue(job.savedTo, 'fl'), 'neutral') : null,
    job.savedTo ? actionButton('续参考图', () => onContinue(job.savedTo, 'ref'), 'neutral') : null,
    (failed || cancelled) ? actionButton('放弃', () => onDiscard(job.id), 'danger') : null),
  // Second line: facts on the left, the bar fills the rest, timings on the right.
  h('div', { className: 'tw-job-meta' },
    // The facts line gets the flexible width so a long seed is never cut for
    // the sake of the bar; the bar itself stays a fixed, short block.
    h('div', {
      title: job.id,
      className: 'tw-job-facts',
      style: { fontFamily: mono },
    }, [
      job.id.slice(0, 18),
      job.size,
      job.frames + ' 帧',
      job.seed ? '种子 ' + job.seed : null,
    ].filter(Boolean).join('  ·  ')),
    h('div', { className: 'tw-job-bar' },
      bar(job.progress, tone)),
    h('div', { style: { flex: '0 0 auto', fontSize: 10.5, color: c.text2, fontFamily: mono, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } },
      Math.round(job.progress || 0) + '% · ' + took),
    h('div', { style: { flex: '0 0 auto', fontSize: 10.5, color: c.text2, fontFamily: mono, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } },
      clock(job.createdAt) + ((done || cancelled) && job.completedAt ? ' → ' + clock(job.completedAt) : '')),
    failed && job.error ? h('span', {
      title: job.error,
      className: 'tw-job-error',
    }, job.error) : null),
  active && previewUrl ? h('div', {
    style: { display: 'flex', alignItems: 'center', gap: 10, paddingTop: 4, flexWrap: 'wrap' },
  },
    h('img', {
      src: previewUrl,
      alt: '预览帧',
      onError: () => setPreviewUrl(''),
      style: { maxHeight: 110, maxWidth: 180, borderRadius: 6, border: '1px solid ' + c.border, objectFit: 'contain', background: c.layer2 },
    }),
    previewStep ? h('span', { style: { fontSize: 11, color: c.text2, fontFamily: mono } }, '步数 ' + previewStep) : null) : null,
  )
}

export {
  Icon,
  ZoomInIcon,
  LockIcon,
  chip,
  button,
  AspectPreview,
  field,
  input,
  NumberBox,
  bar,
  ConfirmDialog,
  MergeDialog,
  Lightbox,
  JobRow,
}
