// Media upload slots and video preview modal components.
import React from 'react'
import { h, uiLang, useUiLang } from '../i18n/runtime.js'
import {
  API,
  c,
  EMPTY_SLOT_BG,
  EMPTY_SLOT_BORDER,
  SLOT_BUTTON_BORDER,
  mono,
  BOX,
  pathName,
} from '../api.js'
import { button } from './primitives.js'

// ComfyUI's LoadImage shape: one square, a plus when empty, the picture when
// filled. The path is never shown; the file lives in the input folder.
function ImageBox({ file, active, onFile, onOpen, onMeta, onClear, accept, fill }) {
  const [broken, setBroken] = React.useState(false)
  const [over, setOver] = React.useState(false)
  const [hovered, setHovered] = React.useState(false)
  const lastPointerTypeRef = React.useRef('')
  React.useEffect(() => { setBroken(false) }, [file])
  const showImage = Boolean(file) && !broken

  return h('div', {
    className: 'tw-slot',
    onDragOver: (event) => { event.preventDefault(); setOver(true) },
    onDragLeave: () => setOver(false),
    onPointerDown: (event) => { lastPointerTypeRef.current = event.pointerType || '' },
    onPointerEnter: (event) => { if (event.pointerType === 'mouse') setHovered(true) },
    onPointerLeave: (event) => { if (event.pointerType === 'mouse') setHovered(false) },
    onDrop: (event) => {
      event.preventDefault()
      event.stopPropagation()
      setOver(false)
      const dropped = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
      if (dropped) onFile(dropped)
    },
  style: {
position: 'relative', width: fill ? '100%' : BOX, height: fill ? undefined : BOX,
maxWidth: '100%', boxSizing: 'border-box',
aspectRatio: fill ? '1' : undefined, flex: fill ? undefined : '0 0 auto',
borderRadius: 12, overflow: 'hidden',
background: over ? c.layer1 : (showImage ? c.layer2 : EMPTY_SLOT_BG),
border: '1px ' + (showImage ? 'solid' : 'dashed') + ' '
  + (over || active ? c.brand : (showImage ? c.borderStrong : EMPTY_SLOT_BORDER)),
boxShadow: active ? 'inset 0 0 0 1px ' + c.brand : 'none',
  },
  },
  showImage
    ? h('img', {
        key: file,
        src: API + '/image?path=' + encodeURIComponent(file),
        alt: '', draggable: false,
        onClick: (event) => {
          const nonHover = typeof window !== 'undefined' && window.matchMedia && !window.matchMedia('(hover: hover)').matches
          if (onOpen && (lastPointerTypeRef.current === 'touch' || lastPointerTypeRef.current === 'pen' || nonHover)) {
            event.stopPropagation()
            onOpen()
          }
        },
        onError: () => {
          setBroken(true)
          if (onMeta) onMeta(0, 0)
        },
        onLoad: (event) => { if (onMeta) onMeta(event.target.naturalWidth, event.target.naturalHeight) },
        style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
      })
    : h('div', {
        // No click here on purpose: picking a file is the button's job, so this
        // square stays a drop target and a preview.
        style: {
          width: '100%', height: '100%', padding: 8, boxSizing: 'border-box',
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          gap: 4, color: c.text2, textAlign: 'center',
        },
      },
      h('div', { style: { fontSize: 34, lineHeight: 1, fontWeight: 200 } }, '+'),
      h('div', { className: 'tw-slot-hint', style: { fontSize: 11, lineHeight: 1.5 } }, '拖入或粘贴',
        h('br'),
        '图片到这里')),
  broken ? h('div', {
    style: {
      position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: 11, color: c.error, background: c.layer2, padding: 8, textAlign: 'center',
    },
  }, '路径读不到') : null,
  showImage && hovered ? h('button', {
    type: 'button', title: '放大查看',
    onClick: onOpen,
    style: {
      position: 'absolute', inset: 0, padding: 0, border: 'none', cursor: 'zoom-in',
      background: 'rgba(0,0,0,0.38)', color: '#fff',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    },
  }, h('svg', {
    viewBox: '0 0 24 24', width: 36, height: 36, 'aria-hidden': true,
    fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round',
  },
  h('circle', { cx: 10.5, cy: 10.5, r: 6.5 }),
  h('path', { d: 'M15.6 15.6 L21 21' }),
  h('path', { d: 'M8 10.5 H13 M10.5 8 V13' }))) : null,
  showImage ? h('button', {
    type: 'button', title: '清除', className: 'tw-slot-clear',
    onClick: (event) => { event.stopPropagation(); onClear() },
  }, '×') : null,
  )
}

// One keyframe slot: caption, the square, and its own "choose file" control,
// so selecting a paste target never has to open the file dialog.
// A reference slot can hold a clip as well as a still, so it needs its own
// tile instead of an <img> that would just fail to load.
function VideoSlot({ label, file, reserveDims, onPlay, onClear, fill }) {
  return h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, width: fill ? '100%' : BOX, maxWidth: '100%', minWidth: 0, fontSize: 12 } },
    h('div', {
      className: 'tw-slot-label',
    },
      h('span', { className: 'tw-slot-label-text' }, label),
      reserveDims ? h('span', { className: 'tw-slot-dims', 'aria-hidden': true }, '') : null),
    h('div', {
      style: {
        width: fill ? '100%' : BOX, height: fill ? undefined : BOX, aspectRatio: fill ? '1' : undefined,
        maxWidth: '100%', overflow: 'hidden',
        borderRadius: 10, background: c.layer2,
        border: '1px solid ' + c.borderStrong, display: 'grid', placeItems: 'center',
        gap: 8, padding: 12, boxSizing: 'border-box', alignContent: 'center', minWidth: 0,
      },
    },
    h('button', {
      type: 'button', onClick: onPlay,
      style: {
        padding: '6px 14px', borderRadius: 999, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap',
        maxWidth: '100%', boxSizing: 'border-box',
        border: '1px solid ' + c.borderStrong, background: c.layer1, color: c.text,
      },
    }, '▶ 播放'),
    h('span', {
      title: file,
      style: {
        fontSize: 11, color: c.text2, fontFamily: mono, maxWidth: '100%',
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      },
    }, String(file).split(/[\\/]/).pop()),
    h('button', {
      type: 'button', onClick: onClear,
      style: {
        padding: '3px 10px', borderRadius: 999, fontSize: 11, cursor: 'pointer', whiteSpace: 'nowrap',
        maxWidth: '100%', boxSizing: 'border-box',
        border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
      },
    }, '移除')))
}

// The one player used by every page. Load the complete file into a Blob
// before playback so seeking never depends on whether Chromium considers
// the streamed clip seekable. Once loaded, use the browser's native controls.
function VideoModal({ playing, onClose, onReveal }) {
  useUiLang()
  const [blobUrl, setBlobUrl] = React.useState('')
  const [loading, setLoading] = React.useState(true)
  const [loadError, setLoadError] = React.useState('')
  const [attempt, setAttempt] = React.useState(0)

  React.useEffect(() => {
    let cancelled = false
    let objectUrl = ''
    const controller = new AbortController()
    setBlobUrl('')
    setLoading(true)
    setLoadError('')
    ;(async () => {
      try {
        const response = await fetch(playing.url, { signal: controller.signal })
        if (!response.ok) {
          let detail = 'HTTP ' + response.status
          try {
            const payload = await response.json()
            if (payload && typeof payload.error === 'string') detail = payload.error
          } catch { /* non-JSON error body */ }
          throw new Error(detail)
        }
        const blob = await response.blob()
        if (cancelled) return
        if (!blob.size) throw new Error('empty file')
        objectUrl = URL.createObjectURL(blob)
        setBlobUrl(objectUrl)
        setLoading(false)
      } catch (error) {
        if (cancelled || (error && error.name === 'AbortError')) return
        setLoadError(String((error && error.message) || error))
        setLoading(false)
      }
    })()
    return () => {
      cancelled = true
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [playing.url, playing.audio, attempt])

  const toneButton = {
    padding: '4px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
    border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
    whiteSpace: 'nowrap', flex: '0 0 auto',
  }
  const loadingText = uiLang === 'en' ? 'Loading media…' : '正在加载媒体…'
  const errorText = uiLang === 'en' ? 'Media failed to load' : '媒体加载失败'
  const retryText = uiLang === 'en' ? 'Retry' : '重试'
  const playbackErrorText = uiLang === 'en'
    ? 'The browser cannot play this file.'
    : '浏览器无法播放这个文件。'
  const handleMediaError = () => setLoadError(playbackErrorText)
  const mediaStyle = {
    width: '100%', marginTop: 10, borderRadius: 8, background: '#000',
    display: 'block', flex: '0 1 auto', minHeight: 0, maxHeight: 'min(62dvh, 520px)',
    objectFit: 'contain',
  }
  const audioStyle = { width: '100%', marginTop: 10, display: 'block' }
  const messageStyle = {
    minHeight: 180, marginTop: 10, padding: 24, borderRadius: 8,
    display: 'grid', placeItems: 'center', gap: 10, textAlign: 'center',
    background: c.layer2, border: '1px solid ' + c.border, color: c.text,
  }
  const errorStyle = Object.assign({}, messageStyle, { border: '1px solid ' + c.error })
  return h('div', {
    className: 'tw-panel-overlay',
    onClick: onClose,
    style: {
      background: 'rgba(0,0,0,0.55)', zIndex: 9000,
      display: 'grid', placeItems: 'center', padding: 16, cursor: 'default',
    },
  },
  h('div', {
    onClick: (event) => event.stopPropagation(),
    style: {
      width: 'min(760px, 100%)',
      maxHeight: '100%', display: 'flex', flexDirection: 'column', overflowY: 'auto',
      boxSizing: 'border-box',
      background: c.layer1, border: '1px solid ' + c.borderStrong,
      borderRadius: 12, boxShadow: '0 20px 60px rgba(0,0,0,0.35)', padding: 12,
    },
  },
  h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
    h('div', {
      style: {
        fontSize: 13, fontWeight: 600, color: c.text, minWidth: 0, flex: '1 1 160px',
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      },
    }, '播放 · ' + playing.name),
    playing.path && onReveal ? h('button', {
      type: 'button', onClick: () => onReveal(playing.path), style: toneButton,
    }, '在文件夹中查看') : null,
    playing.saved ? h('a', {
      href: playing.url, download: playing.name,
      style: { fontSize: 12, color: c.brand, whiteSpace: 'nowrap', flex: '0 0 auto' },
    }, '下载') : h('span', { style: { fontSize: 11.5, color: c.text2, whiteSpace: 'nowrap', flex: '0 0 auto' } }, '临时预览（未保存）'),
    h('button', { type: 'button', onClick: onClose, style: toneButton }, '关闭')),
  loading
    ? h('div', { style: messageStyle, role: 'status', 'aria-live': 'polite' },
        h('div', { className: 'tw-indet', style: { width: 160, height: 5 } }),
        h('div', null, loadingText))
    : loadError
      ? h('div', { style: errorStyle, role: 'alert' },
          h('div', { style: { fontSize: 13, fontWeight: 600, color: c.error } }, errorText),
          h('div', { style: { fontSize: 11.5, color: c.text2, wordBreak: 'break-word' } }, loadError),
          h('button', {
            type: 'button',
            onClick: () => setAttempt((value) => value + 1),
            style: toneButton,
          }, retryText))
      : playing.audio
        ? h('audio', {
            key: blobUrl, src: blobUrl, controls: true, autoPlay: true,
            preload: 'auto', onError: handleMediaError, style: audioStyle,
          })
        : h('video', {
            key: blobUrl, src: blobUrl, controls: true, autoPlay: true,
            preload: 'auto', playsInline: true, controlsList: 'nodownload',
            onError: handleMediaError, style: mediaStyle,
          })
  ))
}
function ImageSlot({ label, file, dims, reserveDims, active, onSelect, onFile, onOpen, onMeta, onClear, accept, fill }) {
  const inputRef = React.useRef(null)
  const visibleDims = file && dims ? dims : ''
  const showDimsSlot = Boolean(reserveDims || visibleDims)
  const pick = (event) => {
    event.stopPropagation()
    onSelect()
    if (inputRef.current) inputRef.current.click()
  }
  return h('div', {
    // Focusable so Ctrl+V lands here instead of the chat composer, and the
    // click itself is the selection gesture.
    tabIndex: 0,
    onClick: (event) => { event.currentTarget.focus({ preventScroll: true }); onSelect() },
    onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(event); } },
    style: {
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
      width: fill ? '100%' : BOX, maxWidth: '100%', minWidth: 0,
      fontSize: 12, outline: 'none', cursor: 'default',
      color: active ? c.brand : (file ? c.text : c.text2),
    },
  },
    h('div', {
      className: 'tw-slot-label',
    },
      h('span', { className: 'tw-slot-label-text' }, label),
      showDimsSlot ? h('span', { className: 'tw-slot-dims' }, visibleDims) : null),
    h(ImageBox, { file, active, onFile, onOpen, onMeta, onClear, accept, fill }),
    h('div', { style: { display: 'flex', gap: 6, marginTop: 2, flexWrap: 'wrap', justifyContent: 'center' } },
      h('button', {
        type: 'button', onClick: pick, className: 'tw-slot-upload-btn',
        style: {
          padding: '5px 14px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
          border: '1px solid ' + SLOT_BUTTON_BORDER, background: c.layer2, color: c.text,
          boxShadow: '0 1px 2px rgba(0,0,0,0.08)', fontWeight: 500, whiteSpace: 'nowrap',
        },
      },
      h('span', { className: 'tw-slot-btn-full' }, file ? '更换素材' : (accept && accept.includes('video') ? '上传图片/视频' : '上传图片')),
      h('span', { className: 'tw-slot-btn-short' }, file ? (uiLang === 'en' ? 'Change' : '更换') : (uiLang === 'en' ? 'Upload' : '上传'))),
    ),
    h('input', {
      ref: inputRef, type: 'file',
      accept: accept || 'image/png,image/jpeg,image/webp',
      style: { display: 'none' },
      onChange: (event) => {
        const picked = event.target.files && event.target.files[0]
        event.target.value = ''
        if (picked) onFile(picked)
      },
    }),
  )
}

function ImageAddTile({ label, reserveDims, onAdd }) {
  const [hovered, setHovered] = React.useState(false)
  return h('div', {
    style: {
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
      width: BOX, maxWidth: '100%', minWidth: 0, fontSize: 12, color: c.text2,
    },
  },
    h('div', { className: 'tw-slot-label' },
      h('span', { className: 'tw-slot-label-text' }, label || '添加参考图'),
      reserveDims ? h('span', { className: 'tw-slot-dims', 'aria-hidden': true }, '') : null),
    h('button', {
      type: 'button',
      title: '添加参考图方框',
      'aria-label': '添加参考图方框',
      onClick: onAdd,
      onPointerEnter: (event) => { if (event.pointerType === 'mouse') setHovered(true) },
      onPointerLeave: (event) => { if (event.pointerType === 'mouse') setHovered(false) },
      style: {
        width: BOX, height: BOX, maxWidth: '100%', boxSizing: 'border-box', padding: 0, borderRadius: 12,
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        cursor: 'pointer', color: hovered ? c.brand : c.text2,
        border: '1px dashed ' + (hovered ? c.brand : EMPTY_SLOT_BORDER),
        background: hovered ? c.layer1 : EMPTY_SLOT_BG,
      },
    },
      h('span', { style: { fontSize: 40, lineHeight: 1, fontWeight: 200 } }, '+')),
  )
}

  // Reference audio: tela reads a voice clip as `--ref file.wav` and labels it
  // <Audio N> in the prompt, so it needs the same drop affordances as images.
function AudioSlot({ file, label, tag, onFile, onClear, onPlay }) {
    const [over, setOver] = React.useState(false)
    const [meta, setMeta] = React.useState(null)
    React.useEffect(() => {
      if (!file) { setMeta(null); return undefined }
      let alive = true
      fetch(API + '/audio-meta?path=' + encodeURIComponent(file))
        .then((response) => (response.ok ? response.json() : null))
        .then((info) => { if (alive) setMeta(info) })
        .catch(() => undefined)
      return () => { alive = false }
    }, [file])
    const pick = (input) => {
      const chosen = input && input.files && input.files[0]
      if (chosen) onFile(chosen)
      if (input) input.value = ''
    }
    return h('div', {
      className: 'tw-slot',
      onDragOver: (event) => { event.preventDefault(); setOver(true) },
      onDragLeave: () => setOver(false),
      onDrop: (event) => {
        event.preventDefault()
        event.stopPropagation()
        setOver(false)
        const dropped = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
        if (dropped) onFile(dropped)
      },
  style: {
display: 'grid', gap: 6, padding: '8px 10px', borderRadius: 10,
minHeight: 74, alignContent: 'center',
background: over ? c.layer1 : (file ? c.layer2 : EMPTY_SLOT_BG),
border: '1px ' + (file ? 'solid' : 'dashed') + ' '
  + (file ? c.borderStrong : EMPTY_SLOT_BORDER),
      },
    },
    file
      ? h('div', { style: { display: 'grid', gap: 4 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('span', {
              title: file,
              style: {
                flex: '1 1 auto', minWidth: 0, fontSize: 12,
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              },
            }, pathName(file)),
            h('button', {
              type: 'button', className: 'tw-btn tw-soft', onClick: onPlay,
              style: { padding: '2px 8px', borderRadius: 7, fontSize: 11, cursor: 'pointer', color: c.text },
            }, '▶'),
            h('button', {
              type: 'button', className: 'tw-btn tw-soft', onClick: onClear,
              style: { padding: '2px 8px', borderRadius: 7, fontSize: 11, cursor: 'pointer', color: c.error },
            }, '✕')),
  h('div', { style: { fontSize: 11, color: c.text, fontFamily: mono } },
(tag || '<Audio ?>')
+ (meta && meta.duration ? ' · ' + meta.duration.toFixed(2) + ' 秒' : '')))
      : h('label', { style: { display: 'grid', gap: 3, justifyItems: 'center', cursor: 'pointer' } },
          h('input', {
            type: 'file', accept: 'audio/wav,audio/mpeg,audio/flac,audio/ogg,audio/mp4,.wav,.mp3,.flac,.ogg,.m4a',
            style: { display: 'none' },
            onChange: (event) => pick(event.target),
          }),
          h('span', { style: { fontSize: 19, lineHeight: 1, color: c.text2 } }, '＋'),
          h('span', { style: { fontSize: 12, color: c.text, fontWeight: 500 } }, label),
          h('span', { style: { fontSize: 11, color: c.text2 } }, '点击或拖入')))
  }

export {
  ImageBox,
  AudioSlot,
  VideoSlot,
  VideoModal,
  ImageSlot,
  ImageAddTile,
}
