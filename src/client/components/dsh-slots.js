// DSH host integration wrappers: conversation header entry button, plugin settings toggles, and error boundary.
import React from 'react'
import { rawH, h, useUiLang, useShowHeaderEntry, setShowHeaderEntry } from '../i18n/runtime.js'
import { API, WORKBENCH_KIND, getClientCtx, c, mono } from '../api.js'
import { TelaStatusIcon } from './status-indicators.js'
import { useTelaStatus } from '../status-store.js'

// Lives in the conversation header: one click puts the workbench beside the
// conversation, where a page tab is allowed to open.
function OpenInSidebar() {
  const lang = useUiLang()
  const visible = useShowHeaderEntry()
  const status = useTelaStatus()
  if (!visible) return null
  const baseLabel = lang === 'en'
    ? 'Open Creative Studio in the right sidebar'
    : '在右侧栏打开创作台'
  const statusNote = status && status.phase !== 'idle'
    ? (lang === 'en' ? status.ariaEn : status.ariaZh)
    : ''
  const label = statusNote ? baseLabel + ' — ' + statusNote : baseLabel
  const open = () => {
    try {
      const currentCtx = getClientCtx()
      const right = currentCtx && (currentCtx.sidebarRight || currentCtx.get('sidebarRight'))
      if (!right || typeof right.openTab !== 'function') return
      right.openTab(WORKBENCH_KIND)
    } catch (error) {
      console.error('[studio-workbench] open failed:', error && error.message)
    }
  }
  return rawH('button', {
    type: 'button',
    className: 'tw-header-util-btn',
    onClick: open,
    title: label,
    'aria-label': label,
  }, rawH(TelaStatusIcon, { size: 15, status }))
}

function HeaderEntrySetting() {
  const lang = useUiLang()
  const visible = useShowHeaderEntry()
  const isEn = lang === 'en'
  const title = isEn ? 'Conversation header shortcut icon' : '对话右上角快捷图标'
  const desc = isEn
    ? 'Show the compact Creative Studio icon in the conversation top-right bar to open the studio in the right sidebar. When hidden, you can still open it from the left sidebar or the right-sidebar guide. Takes effect immediately.'
    : '在对话右上角显示创作台快捷图标，点击即可在右侧栏打开创作台。隐藏后仍可从左侧栏「创作台」或右侧栏引导页打开；切换后立即生效。'
  const label = isEn
    ? (visible ? 'Hide conversation header shortcut icon' : 'Show conversation header shortcut icon')
    : (visible ? '隐藏对话右上角快捷图标' : '显示对话右上角快捷图标')
  return rawH('div', { className: 'tw-entry-setting' },
    rawH('div', { className: 'tw-entry-setting-text' },
      rawH('div', { className: 'tw-entry-setting-title' }, title),
      rawH('div', { className: 'tw-entry-setting-desc' }, desc)),
    rawH('button', {
      type: 'button',
      role: 'switch',
      'aria-checked': visible,
      'aria-label': label,
      title: label,
      className: 'tw-switch' + (visible ? ' is-on' : ''),
      onClick: () => setShowHeaderEntry(!visible),
    }, rawH('span', { className: 'tw-switch-thumb', 'aria-hidden': true })))
}

function PluginBundleConfig(props) {
  const lang = useUiLang()
  if (props && props.view && props.view !== 'page') return null
  return rawH('div', { className: 'tw-plugin-config' },
    rawH('div', { className: 'tw-plugin-config-title' }, lang === 'en' ? 'Interface' : '界面显示'),
    rawH(HeaderEntrySetting))
}

// A render crash used to leave a blank panel with no clue. Show the stack and
// report it, so the cause is visible without a browser console.
class PanelBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }
  static getDerivedStateFromError(error) {
    return { error }
  }
  componentDidCatch(error) {
    try {
      fetch(API + '/diag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'render crash: ' + String((error && error.stack) || error).slice(0, 900) }),
      }).catch(() => undefined)
    } catch { /* diagnostics never throw */ }
  }
  render() {
    if (this.state.error) {
      return h('div', {
        style: {
          padding: 20, fontFamily: mono, fontSize: 12, lineHeight: 1.6,
          color: c.error, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
        },
      }, '创作台面板渲染失败：\n\n' + String((this.state.error && this.state.error.stack) || this.state.error))
    }
    return this.props.children
  }
}

export { OpenInSidebar, HeaderEntrySetting, PluginBundleConfig, PanelBoundary }
