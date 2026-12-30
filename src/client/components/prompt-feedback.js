// Compact persistent inline feedback banner for AI prompt expansion, formatting, and planning.
import React from 'react'
import { h, uiLang } from '../i18n/runtime.js'
import { c, mono } from '../api.js'

export function PromptFeedbackBanner({ feedback, onDismiss, style }) {
  const [expanded, setExpanded] = React.useState(false)
  React.useEffect(() => {
    setExpanded(false)
  }, [feedback])

  if (!feedback || (!feedback.text && !(Array.isArray(feedback.details) && feedback.details.length))) {
    return null
  }
  const en = uiLang === 'en'
  const isError = feedback.tone !== 'warn'
  const tone = isError ? c.error : c.warn
  const details = Array.isArray(feedback.details) ? feedback.details : []
  const label = isError
    ? (en ? 'AI prompt error' : 'AI 失败')
    : (en ? 'AI notice' : 'AI 提示')

  return h('div', {
    role: isError ? 'alert' : 'status',
    'aria-live': isError ? 'assertive' : 'polite',
    style: Object.assign({
      display: 'grid',
      gap: 6,
      padding: '8px 10px',
      borderRadius: 8,
      fontSize: 12,
      lineHeight: 1.5,
      color: c.text,
      border: '1px solid color-mix(in srgb, ' + tone + ' 45%, transparent)',
      background: 'color-mix(in srgb, ' + tone + ' 10%, ' + c.layer1 + ')',
      userSelect: 'text',
      minWidth: 0,
      boxSizing: 'border-box',
    }, style || null),
  },
    h('div', {
      style: {
        display: 'flex',
        alignItems: 'flex-start',
        gap: 8,
        minWidth: 0,
      },
    },
      h('span', {
        style: {
          flex: '0 0 auto',
          marginTop: 1,
          padding: '1px 6px',
          borderRadius: 999,
          fontSize: 10.5,
          fontWeight: 600,
          lineHeight: '16px',
          color: tone,
          border: '1px solid color-mix(in srgb, ' + tone + ' 40%, transparent)',
          background: 'color-mix(in srgb, ' + tone + ' 12%, transparent)',
          whiteSpace: 'nowrap',
        },
      }, label),
      h('div', {
        style: {
          flex: '1 1 auto',
          minWidth: 0,
          color: isError ? tone : c.text,
          whiteSpace: 'normal',
          overflowWrap: 'anywhere',
        },
      },
        feedback.at ? h('span', {
          style: {
            color: c.text2,
            fontFamily: mono,
            fontSize: 11,
            marginRight: feedback.text ? 6 : 0,
          },
        }, feedback.text ? feedback.at + ' ·' : feedback.at) : null,
        feedback.text || null),
      onDismiss ? h('button', {
        type: 'button',
        onClick: onDismiss,
        'aria-label': en ? 'Dismiss message' : '关闭提示',
        title: en ? 'Dismiss' : '关闭',
        style: {
          flex: '0 0 auto',
          width: 22,
          height: 22,
          padding: 0,
          border: 'none',
          borderRadius: 6,
          background: 'transparent',
          color: c.text2,
          fontSize: 15,
          lineHeight: '22px',
          cursor: 'pointer',
          textAlign: 'center',
        },
      }, '×') : null),
    details.length ? h('div', { style: { display: 'grid', gap: 4, minWidth: 0 } },
      h('button', {
        type: 'button',
        onClick: () => setExpanded((prev) => !prev),
        style: {
          justifySelf: 'start',
          padding: 0,
          border: 'none',
          background: 'transparent',
          color: tone,
          fontSize: 11,
          cursor: 'pointer',
          textDecoration: 'underline',
          textUnderlineOffset: 2,
        },
      }, expanded
        ? (en ? 'Hide details' : '收起明细')
        : (en ? 'Show details (' + details.length + ')' : '查看明细（' + details.length + ' 条）')),
      expanded ? h('ul', {
        style: {
          margin: 0,
          paddingLeft: 18,
          display: 'grid',
          gap: 3,
          fontSize: 11,
          color: c.text2,
          fontFamily: mono,
          overflowWrap: 'anywhere',
        },
      }, details.map((item, idx) => h('li', { key: idx }, item))) : null) : null)
}
