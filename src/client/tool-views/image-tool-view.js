// DSH chat tool card view for studio_generate_image and studio_edit_image.
import React from 'react'
import { h, uiLang, useUiLang } from '../i18n/runtime.js'
import { API } from '../api.js'

function telaToolImageUrl(filePath) {
  return API + '/image?path=' + encodeURIComponent(String(filePath || ''))
}

function TelaToolImage(props) {
  const attachment = props && props.attachment
  const fallbackSrc = props && props.fallbackSrc ? props.fallbackSrc : ''
  const loadImage = props && props.loadImage
  const alt = props && props.alt ? props.alt : ''
  const [src, setSrc] = React.useState(() => {
    if (attachment && loadImage && typeof loadImage.peek === 'function') {
      try { return loadImage.peek(attachment) || '' } catch { return '' }
    }
    return ''
  })
  const [failed, setFailed] = React.useState(false)

  React.useEffect(() => {
    let alive = true
    if (src) return () => { alive = false }
    if (!attachment || !loadImage) {
      if (fallbackSrc) setSrc(fallbackSrc)
      else setFailed(true)
      return () => { alive = false }
    }
    Promise.resolve().then(() => loadImage(attachment)).then((loaded) => {
      if (!alive) return
      if (loaded) setSrc(loaded)
      else if (fallbackSrc) setSrc(fallbackSrc)
      else setFailed(true)
    }).catch(() => {
      if (!alive) return
      if (fallbackSrc) setSrc(fallbackSrc)
      else setFailed(true)
    })
    return () => { alive = false }
  }, [src, attachment, loadImage, fallbackSrc])

  const emptyStyle = {
    marginTop: '8px', padding: '28px 12px', borderRadius: '10px',
    background: 'var(--dsw-alias-bg-base)', color: 'var(--dsw-alias-label-secondary)',
    fontSize: '12px', textAlign: 'center',
  }
  if (failed) {
    return h('div', { style: emptyStyle }, uiLang === 'en' ? 'Image unavailable' : '图片无法显示')
  }
  if (!src) {
    return h('div', { style: emptyStyle }, uiLang === 'en' ? 'Loading image…' : '正在加载图片…')
  }
  return h('a', {
    href: src, target: '_blank', rel: 'noreferrer',
    style: { display: 'block', marginTop: '8px', lineHeight: 0 },
  }, h('img', {
    src,
    alt: alt || (uiLang === 'en' ? 'Creative Studio generated image' : '创作台生成的图片'),
    style: {
      display: 'block', maxWidth: '100%', height: 'auto', maxHeight: '560px',
      borderRadius: '10px', background: 'var(--dsw-alias-bg-base)',
    },
    onError: () => {
      if (fallbackSrc && src !== fallbackSrc) setSrc(fallbackSrc)
      else setFailed(true)
    },
  }))
}

function TelaImageToolView(props) {
  useUiLang()
  const phase = props && props.phase
  const block = props && props.block
  const isEdit = props && props.toolName === 'studio_edit_image'
  const title = uiLang === 'en'
    ? (isEdit ? 'Creative Studio image edit' : 'Creative Studio image generation')
    : (isEdit ? '创作台改图' : '创作台生图')
  const result = phase === 'result' ? block : null
  const content = result && Array.isArray(result.content) ? result.content : []
  const imageParts = []
  const textParts = []
  for (const part of content) {
    if (!part) continue
    if (part.type === 'image' && part.attachment) imageParts.push(part.attachment)
    else if (part.type === 'text' && typeof part.text === 'string') textParts.push(part.text)
  }
  const meta = result && result.meta && typeof result.meta === 'object' ? result.meta : null
  const metaImages = meta && Array.isArray(meta.images)
    ? meta.images.filter((item) => item && typeof item.path === 'string')
    : []
  const summary = textParts.join('\n')
    || (meta && typeof meta.summary === 'string' ? meta.summary : '')
    || (result && typeof result.error === 'string' ? result.error : '')
  const isError = phase === 'result' && Boolean(result && result.isError)
  const body = []

  if (phase === 'result') {
    if (isError) {
      body.push(h('div', {
        key: 'error',
        style: {
          padding: '10px 0 0', color: 'var(--dsw-alias-state-error-primary)',
          fontSize: '12px', lineHeight: 1.55, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
        },
      }, summary || (uiLang === 'en' ? 'Image tool failed' : '图片工具执行失败')))
    } else {
      const count = Math.max(imageParts.length, metaImages.length)
      if (count > 0) {
        const tiles = []
        for (let index = 0; index < count; index += 1) {
          const attachment = imageParts[index]
          const metaImage = metaImages[index] || null
          tiles.push(h(TelaToolImage, {
            key: 'studio-image-' + index,
            attachment,
            fallbackSrc: metaImage && metaImage.path ? telaToolImageUrl(metaImage.path) : '',
            loadImage: props.loadImage,
            alt: (metaImage && metaImage.name) || '',
          }))
        }
        body.push(h('div', { key: 'images', style: { display: 'flex', flexDirection: 'column' } }, tiles))
      }
      if (summary) {
        body.push(h('div', {
          key: 'summary',
          style: {
            marginTop: '8px', color: 'var(--dsw-alias-label-secondary)',
            fontSize: '12px', lineHeight: 1.55, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
          },
        }, summary))
      }
      if (!body.length) {
        body.push(h('div', {
          key: 'empty',
          style: { paddingTop: '8px', color: 'var(--dsw-alias-label-secondary)', fontSize: '12px' },
        }, uiLang === 'en' ? 'No result returned' : '没有返回结果'))
      }
    }
  }

  const statusText = phase !== 'result'
    ? (uiLang === 'en' ? 'Generating…' : '正在生成…')
    : (isError ? (uiLang === 'en' ? 'Failed' : '失败') : '')
  const dotColor = phase !== 'result'
    ? 'var(--dsw-alias-state-idle-primary)'
    : (isError ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-state-success-primary)')
  return h('div', {
    role: 'group',
    className: 'tw-tool-card',
    'aria-label': title,
    style: {
      margin: '10px 0', maxWidth: '820px', overflow: 'hidden',
      border: '1px solid var(--tw-border, var(--dsw-alias-border-l1))', borderRadius: '14px',
      background: 'var(--dsw-alias-bg-layer-1)',
      boxShadow: 'var(--tw-shadow-chip)',
    },
  },
  h('div', {
    style: {
      display: 'flex', alignItems: 'center', gap: '8px',
      padding: '10px 12px', color: 'var(--dsw-alias-label-primary)',
      fontSize: '13px', lineHeight: 1.4,
    },
  },
  h('span', { 'aria-hidden': true, style: { width: '7px', height: '7px', borderRadius: '50%', background: dotColor, flex: '0 0 auto' } }),
  h('span', { style: { fontWeight: 600 } }, title),
  statusText ? h('span', { style: { color: dotColor, fontSize: '12px' } }, statusText) : null),
  body.length ? h('div', { style: { padding: '0 12px 12px' } }, body) : null)
}

export { telaToolImageUrl, TelaToolImage, TelaImageToolView }
