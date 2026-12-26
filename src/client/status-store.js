// Shared live running-status store for out-of-panel surfaces (sidebar icon/trailing,
// conversation header shortcut icon, right-sidebar tab title, and global toast).
// Keeps a single EventSource connection alive independently of Panel mount lifecycle.
import React from 'react'
import { API } from './api.js'
import { IDLE_STATUS, deriveTelaStatus, detectStatusEvents } from './status-derive.js'

const DONE_BADGE_TTL_MS = 30000
const TOAST_DONE_TTL_MS = 6000
const TOAST_ERROR_TTL_MS = 12000

function freshTracker() {
  return {
    initialized: false,
    jobs: new Map(),
    upscales: new Map(),
    longFilmRunning: false,
    longFilmJobId: null,
    telaInstalling: false,
    ffmpegInstalling: false,
    engineStatus: 'stopped',
  }
}

let currentSnapshot = null
let currentOutcome = null
let currentToast = null
let currentStatus = IDLE_STATUS
let tracker = freshTracker()
let lastFrameAt = 0
let outcomeTimer = null
let toastTimer = null
let sseStream = null
let reconnectNoticeCount = 0
let started = false
let startCount = 0

const statusListeners = new Set()
const frameListeners = new Set()
const toastListeners = new Set()
const streamStateListeners = new Set()
const panelVisibilityProbes = new Set()

function clearTimer(ref) {
  if (ref) clearTimeout(ref)
  return null
}

function isPanelCurrentlyVisible() {
  if (typeof document !== 'undefined' && document.hidden) return false
  for (const probe of panelVisibilityProbes) {
    try {
      if (probe()) return true
    } catch { /* ignore stale probe */ }
  }
  return false
}

function emitStatus() {
  const next = deriveTelaStatus(currentSnapshot, currentOutcome)
  const changed = next.phase !== currentStatus.phase
    || next.progress !== currentStatus.progress
    || next.activeCount !== currentStatus.activeCount
    || next.queuedCount !== currentStatus.queuedCount
    || next.runningCount !== currentStatus.runningCount
    || next.badgeCount !== currentStatus.badgeCount
    || next.labelZh !== currentStatus.labelZh
    || next.labelEn !== currentStatus.labelEn
    || next.ariaZh !== currentStatus.ariaZh
    || next.ariaEn !== currentStatus.ariaEn
    || next.source !== currentStatus.source
    || next.detail !== currentStatus.detail
  if (!changed) return
  currentStatus = next
  for (const fn of statusListeners) {
    try { fn(currentStatus) } catch { /* listener error isolated */ }
  }
}

function emitToast() {
  for (const fn of toastListeners) {
    try { fn(currentToast) } catch { /* listener error isolated */ }
  }
}

function emitStreamState(connected) {
  for (const fn of streamStateListeners) {
    try { fn(connected) } catch { /* listener error isolated */ }
  }
}

function clearOutcome() {
  outcomeTimer = clearTimer(outcomeTimer)
  if (!currentOutcome) return
  currentOutcome = null
  emitStatus()
}

function dismissGlobalToast() {
  toastTimer = clearTimer(toastTimer)
  if (!currentToast) return
  currentToast = null
  emitToast()
}

function showGlobalToast(event) {
  toastTimer = clearTimer(toastTimer)
  currentToast = Object.assign({ at: Date.now() }, event)
  emitToast()
  const ttl = event.phase === 'error' ? TOAST_ERROR_TTL_MS : TOAST_DONE_TTL_MS
  if (typeof setTimeout === 'function') {
    toastTimer = setTimeout(() => {
      toastTimer = null
      if (currentToast && currentToast.id === event.id) {
        currentToast = null
        emitToast()
      }
    }, ttl)
  }
}

function ingestFrame(frame, options) {
  if (!frame || typeof frame !== 'object') return
  const fromFullState = Boolean(options && options.fromFullState)
  const frameAt = Number(frame.at)
  if (Number.isFinite(frameAt) && frameAt > 0) {
    if (lastFrameAt > 0 && frameAt < lastFrameAt) return
    lastFrameAt = frameAt
  }
  const { events, nextTracker } = detectStatusEvents(tracker, frame)
  tracker = nextTracker
  currentSnapshot = frame

  // If panel is open right now, clear stale sticky badges on next frame.
  const panelVisible = isPanelCurrentlyVisible()
  if (panelVisible && currentOutcome) {
    outcomeTimer = clearTimer(outcomeTimer)
    currentOutcome = null
  }

  // Emit transitions from both live SSE frames and fallback /state polls once
  // baseline initialization has happened (fromFullState only suppresses echoing
  // the payload back into frameListeners).
  if (events.length > 0) {
    // Error wins if multiple events finish in the same tick.
    const chosen = events.find((e) => e.phase === 'error') || events[events.length - 1]
    if (!panelVisible) {
      outcomeTimer = clearTimer(outcomeTimer)
      currentOutcome = {
        phase: chosen.phase,
        source: chosen.source,
        titleZh: chosen.titleZh,
        titleEn: chosen.titleEn,
        detail: chosen.detail,
        at: Date.now(),
      }
      if (chosen.phase === 'done' && typeof setTimeout === 'function') {
        outcomeTimer = setTimeout(() => {
          outcomeTimer = null
          if (currentOutcome && currentOutcome.phase === 'done') {
            currentOutcome = null
            emitStatus()
          }
        }, DONE_BADGE_TTL_MS)
      }
      showGlobalToast(chosen)
    }
  }

  emitStatus()

  if (!fromFullState) {
    for (const fn of frameListeners) {
      try { fn(frame) } catch { /* listener error isolated */ }
    }
  }
}

function reportFullState(fullState) {
  ingestFrame(fullState, { fromFullState: true })
}

function openStream() {
  if (sseStream) return
  if (typeof window === 'undefined' || typeof window.EventSource !== 'function') return
  try {
    const stream = new window.EventSource(API + '/events')
    sseStream = stream
    stream.onmessage = (event) => {
      let frame = null
      try { frame = JSON.parse(event.data) } catch { return }
      ingestFrame(frame, { fromFullState: false })
    }
    stream.onopen = () => {
      reconnectNoticeCount = 0
      emitStreamState(true)
    }
    stream.onerror = () => {
      reconnectNoticeCount += 1
      emitStreamState(false)
    }
  } catch {
    sseStream = null
    emitStreamState(false)
  }
}

function closeStream() {
  if (!sseStream) return
  try { sseStream.close() } catch { /* already closed */ }
  sseStream = null
}

function startStatusStore() {
  startCount += 1
  if (!started) {
    started = true
    openStream()
  }
  let stopped = false
  return () => {
    if (stopped) return
    stopped = true
    startCount = Math.max(0, startCount - 1)
    if (startCount === 0) {
      started = false
      closeStream()
      outcomeTimer = clearTimer(outcomeTimer)
      toastTimer = clearTimer(toastTimer)
      currentSnapshot = null
      currentOutcome = null
      currentToast = null
      currentStatus = IDLE_STATUS
      tracker = freshTracker()
      lastFrameAt = 0
      reconnectNoticeCount = 0
      for (const fn of statusListeners) {
        try { fn(currentStatus) } catch { /* listener error isolated */ }
      }
      emitToast()
    }
  }
}

function registerPanelVisibility(probe) {
  if (typeof probe !== 'function') return () => {}
  panelVisibilityProbes.add(probe)
  if (isPanelCurrentlyVisible()) {
    clearOutcome()
    dismissGlobalToast()
  }
  return () => {
    panelVisibilityProbes.delete(probe)
  }
}

function notifyPanelVisible() {
  if (isPanelCurrentlyVisible()) {
    clearOutcome()
    dismissGlobalToast()
  }
}

function getTelaStatus() {
  return currentStatus
}

function getGlobalToast() {
  return currentToast
}

function subscribeStatus(fn) {
  statusListeners.add(fn)
  return () => statusListeners.delete(fn)
}

function subscribeFrame(fn) {
  frameListeners.add(fn)
  return () => frameListeners.delete(fn)
}

function subscribeToast(fn) {
  toastListeners.add(fn)
  return () => toastListeners.delete(fn)
}

function subscribeStreamState(fn) {
  streamStateListeners.add(fn)
  return () => streamStateListeners.delete(fn)
}

function useTelaStatus() {
  const [status, setStatus] = React.useState(getTelaStatus)
  React.useEffect(() => {
    setStatus(getTelaStatus())
    return subscribeStatus(setStatus)
  }, [])
  return status
}

function useGlobalToast() {
  const [toast, setToast] = React.useState(getGlobalToast)
  React.useEffect(() => {
    setToast(getGlobalToast())
    return subscribeToast(setToast)
  }, [])
  return toast
}

function getStreamHealth() {
  return {
    connected: Boolean(sseStream && sseStream.readyState === 1),
    reconnectErrors: reconnectNoticeCount,
  }
}

export {
  IDLE_STATUS,
  DONE_BADGE_TTL_MS,
  TOAST_DONE_TTL_MS,
  TOAST_ERROR_TTL_MS,
  deriveTelaStatus,
  detectStatusEvents,
  startStatusStore,
  reportFullState,
  ingestFrame,
  registerPanelVisibility,
  notifyPanelVisible,
  clearOutcome,
  dismissGlobalToast,
  getTelaStatus,
  getGlobalToast,
  getStreamHealth,
  subscribeStatus,
  subscribeFrame,
  subscribeToast,
  subscribeStreamState,
  useTelaStatus,
  useGlobalToast,
}
