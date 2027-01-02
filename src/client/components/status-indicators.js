// Style F out-of-panel live status indicators:
// - TelaStatusIcon: ring progress badge hugging the play glyph (idle keeps original film Icon)
// - TelaSidebarIcon: sidebar.panellist entry icon
// - TelaSidebarTrailing: sidebar.panellist.trailing tabular status / collapsed queue pill
// - TelaRightTabTitle: sidebar.right.pane.tab.title reactive tab title with dot + short state
// - TelaGlobalToast: shell.overlay non-blocking completion/failure notification
import React from 'react'
import { rawH, useUiLang, brandTitle } from '../i18n/runtime.js'
import { WORKBENCH_KIND, getClientCtx } from '../api.js'
import { Icon } from './primitives.js'
import {
  useTelaStatus,
  useGlobalToast,
  clearOutcome,
  dismissGlobalToast,
} from '../status-store.js'

const RING_RADIUS = 9.3
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

function TelaStatusIcon(props) {
  const size = (props && props.size) || 16
  const status = props && props.status
  const phase = status ? status.phase : 'idle'

  if (phase === 'idle') {
    return rawH(Icon, { size })
  }

  const toneClass = phase === 'starting'
    ? 'is-starting'
    : (phase === 'done' ? 'is-done' : (phase === 'error' ? 'is-error' : 'is-running'))

  const svgProps = {
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    className: 'tw-status-icon ' + toneClass,
    'aria-hidden': true,
  }

  if (phase === 'done') {
    return rawH('svg', svgProps,
      rawH('circle', {
        cx: 12, cy: 12, r: RING_RADIUS,
        fill: 'none', stroke: 'currentColor', strokeWidth: 2.1,
      }),
      rawH('path', {
        d: 'M8.3 12.2 L10.9 14.8 L15.9 9.5',
        fill: 'none', stroke: 'currentColor', strokeWidth: 2.2,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
  }

  if (phase === 'error') {
    return rawH('svg', svgProps,
      rawH('circle', {
        cx: 12, cy: 12, r: RING_RADIUS,
        fill: 'none', stroke: 'currentColor', strokeWidth: 2.1,
      }),
      rawH('path', {
        d: 'M12 7.6 v5.1',
        stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round',
      }),
      rawH('circle', { cx: 12, cy: 16, r: 1.25, fill: 'currentColor' }))
  }

  const isIndeterminate = phase === 'starting' || status.progress === null || status.progress === undefined
  if (isIndeterminate) {
    return rawH('svg', svgProps,
      rawH('circle', {
        cx: 12, cy: 12, r: RING_RADIUS,
        className: 'tw-status-ring-track',
        fill: 'none', strokeWidth: 2.1,
      }),
      rawH('circle', {
        cx: 12, cy: 12, r: RING_RADIUS,
        className: 'tw-status-ring-spin',
        fill: 'none', stroke: 'currentColor', strokeWidth: 2.2,
        strokeLinecap: 'round',
        strokeDasharray: (RING_CIRCUMFERENCE * 0.36).toFixed(2) + ' ' + RING_CIRCUMFERENCE.toFixed(2),
      }),
      rawH('path', {
        d: 'M10.2 8.7 L15.4 12 L10.2 15.3 Z',
        className: 'tw-status-play',
        fill: 'currentColor',
      }))
  }

  const pct = Math.max(0, Math.min(100, Number(status.progress) || 0))
  const offset = RING_CIRCUMFERENCE * (1 - pct / 100)
  return rawH('svg', svgProps,
    rawH('circle', {
      cx: 12, cy: 12, r: RING_RADIUS,
      className: 'tw-status-ring-track',
      fill: 'none', strokeWidth: 2.1,
    }),
    rawH('circle', {
      cx: 12, cy: 12, r: RING_RADIUS,
      className: 'tw-status-ring-arc',
      fill: 'none', stroke: 'currentColor', strokeWidth: 2.2,
      strokeLinecap: 'round',
      strokeDasharray: RING_CIRCUMFERENCE.toFixed(2),
      strokeDashoffset: offset.toFixed(2),
      transform: 'rotate(-90 12 12)',
    }),
    rawH('path', {
      d: 'M10.2 8.7 L15.4 12 L10.2 15.3 Z',
      className: 'tw-status-play',
      fill: 'currentColor',
    }))
}

function TelaSidebarIcon(props) {
  const status = useTelaStatus()
  return rawH(TelaStatusIcon, { size: (props && props.size) || 16, status })
}

function TelaSidebarTrailing(props) {
  const lang = useUiLang()
  const status = useTelaStatus()
  if (!status || status.phase === 'idle') return null

  const wide = Boolean(props && props.wide)
  const ariaText = lang === 'en' ? status.ariaEn : status.ariaZh
  const labelText = lang === 'en' ? status.labelEn : status.labelZh
  const toneClass = status.phase === 'error'
    ? 'is-error'
    : (status.phase === 'done'
      ? 'is-done'
      : (status.phase === 'starting' ? 'is-starting' : 'is-running'))

  if (!wide) {
    // Collapsed 56px rail: ring icon already communicates single-task progress/state;
    // only overlay a compact count pill when multiple tasks are active/queued.
    if (!(status.badgeCount > 1)) {
      return rawH('span', { className: 'tw-sr-only' }, ariaText)
    }
    const pillText = status.badgeCount > 99 ? '99+' : String(status.badgeCount)
    return rawH('span', { className: 'tw-rail-pill-wrap' },
      rawH('span', { className: 'tw-rail-pill ' + toneClass, 'aria-hidden': true }, pillText),
      rawH('span', { className: 'tw-sr-only' }, ariaText))
  }

  return rawH('span', { className: 'tw-nav-trailing ' + toneClass },
    rawH('span', { 'aria-hidden': true }, labelText),
    rawH('span', { className: 'tw-sr-only' }, ariaText))
}

function TelaRightTabTitle() {
  const lang = useUiLang()
  const status = useTelaStatus()
  const title = brandTitle()

  if (!status || status.phase === 'idle') {
    return rawH('span', { className: 'tw-tab-title' }, title)
  }

  const toneClass = status.phase === 'error'
    ? 'is-error'
    : (status.phase === 'done'
      ? 'is-done'
      : (status.phase === 'starting' ? 'is-starting' : 'is-running'))
  const isLive = status.phase === 'running' || status.phase === 'starting' || status.phase === 'queued'
  const metaText = status.phase === 'queued' && status.badgeCount > 1
    ? String(status.badgeCount)
    : (lang === 'en' ? status.labelEn : status.labelZh)

  const ariaText = lang === 'en' ? status.ariaEn : status.ariaZh
  return rawH('span', { className: 'tw-tab-title', title: ariaText },
    rawH('span', {
      className: 'tw-status-dot ' + toneClass + (isLive ? ' is-live' : ''),
      'aria-hidden': true,
    }),
    rawH('span', { className: 'tw-tab-title-label' }, title),
    metaText ? rawH('span', { className: 'tw-tab-title-meta ' + toneClass, 'aria-hidden': true }, metaText) : null,
    rawH('span', { className: 'tw-sr-only' }, ariaText))
}

function openTelaWorkbench() {
  try {
    const currentCtx = getClientCtx()
    const right = currentCtx && (currentCtx.sidebarRight || currentCtx.get('sidebarRight'))
    if (right && typeof right.openTab === 'function') {
      right.openTab(WORKBENCH_KIND)
    }
  } catch (error) {
    console.error('[studio-workbench] open from toast failed:', error && error.message)
  }
  clearOutcome()
  dismissGlobalToast()
}

function TelaGlobalToast() {
  const lang = useUiLang()
  const toast = useGlobalToast()
  if (!toast) return null

  const isError = toast.phase === 'error'
  const title = lang === 'en' ? toast.titleEn : toast.titleZh
  const sub = lang === 'en' ? toast.subEn : toast.subZh
  const openLabel = lang === 'en' ? 'Open' : '查看'
  const closeLabel = lang === 'en' ? 'Dismiss notification' : '关闭通知'

  return rawH('div', { className: 'tw-global-toast-layer' },
    rawH('div', {
      className: 'tw-global-toast ' + (isError ? 'is-error' : 'is-done'),
      role: isError ? 'alert' : 'status',
      'aria-live': isError ? 'assertive' : 'polite',
    },
    rawH('span', { className: 'tw-global-toast-glyph', 'aria-hidden': true }, isError ? '!' : '✓'),
    rawH('div', { className: 'tw-global-toast-body' },
      rawH('div', { className: 'tw-global-toast-title' }, title),
      sub ? rawH('div', { className: 'tw-global-toast-sub' }, sub) : null),
    rawH('button', {
      type: 'button',
      className: 'tw-global-toast-action',
      onClick: openTelaWorkbench,
    }, openLabel),
    rawH('button', {
      type: 'button',
      className: 'tw-global-toast-close',
      onClick: dismissGlobalToast,
      'aria-label': closeLabel,
      title: closeLabel,
    }, '×')))
}

export {
  TelaStatusIcon,
  TelaSidebarIcon,
  TelaSidebarTrailing,
  TelaRightTabTitle,
  TelaGlobalToast,
}
