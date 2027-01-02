// Creative Studio client entry point (built into ./client.js via scripts/build-client.mjs).
import React from 'react'
import { h, uiLang, useUiLang, brandTitle, brandDescription, translateString } from './i18n/runtime.js'
import { ensureStyles } from './styles/workbench-styles.js'
import { getSlotDims, setSlotDims, clearSlotDims, clearShotDims } from './slot-dims.js'
import { AUTO_ASPECT, firstAutoAspectSource, parseDimsText, resolveAspectParts } from './media-aspect.js'
import { isLatentFile } from '../server/video-edit-rules.js'
import {
  PROMPT_PREF_KEY,
  PROMPT_GROUP_IDS,
  PROMPT_DEFAULT_IDS,
  PROMPT_DEFAULT_NAME,
  loadPromptPrefs,
  fallbackPromptProfiles,
  promptGroupForTab,
  PANEL_ID,
  API,
  DRAFT_KEY,
  REMAKE_KEY,
  readRemakeDraft,
  SCENE_KEY,
  LONG_KEY,
  IMAGE_KEY,
  IMAGE_RESULTS_KEY,
  IMAGE_PROMPT_SETTINGS_KEY,
  IMAGE_EDIT_MAX_REFS,
  readSceneDraft,
  readImageDraft,
  readImagePromptDraft,
  readImageResults,
  readImageModeDraft,
  sanitizeImageTemplates,
  readImagePromptSettings,
  normalizeRefSlots,
  TAB_KEY,
  WORKBENCH_TAB_ID,
  WORKBENCH_KIND,
  setClientCtx,
  MODEL_PAGE_FOR_TAB,
  NAV_PAGE_FOR_TAB,
  MODEL_PAGE_LABELS,
  FUNCTION_BY_ID,
  FUNCTION_BY_TAB,
  TAB_HINTS,
  pageModelNeedsConfig,
  c,
  mono,
  isVideoPath,
  REFERENCE_SLOT_KEYS,
  AUDIO_SLOT_KEYS,
  buildTelaReferenceLabels,
  shortStamp,
  defaultNamePrefix,
  ShellMenuContext,
  computeShellMenuPos,
  freshShotId,
  newShot,
  newLongSegment,
  freshLongForm,
  parseLongSegments,
  FPS,
  solveSize,
  snapFrameCount,
  framesForSeconds,
  normalizeSize,
  resolveLatentSplit,
  call,
  PROMPT_REQUEST_TIMEOUT_MS,
  buildPromptFeedback,
  formatPromptError,
  uploadWithProgress,
} from './api.js'
import {
  Icon,
  button,
  field,
  input,
  bar,
  ConfirmDialog,
  MergeDialog,
  Lightbox,
  JobRow,
} from './components/primitives.js'
import { VideoSlot, VideoModal, ImageSlot } from './components/media-slots.js'
import { isTerminalJobStatus } from '../server/job-cancel.js'
import { maskPxValue, MaskEditorModal } from './components/mask-editor.js'
import { DocModal, GuideDoc, ModelDownloadDoc, ThanksDoc } from './components/docs.js'
import { EngineCard, PreflightModal, ModelVersionSwitcher, EngineModelBar, EngineStartControl } from './components/engine-controls.js'
import { OpenInSidebar, PluginBundleConfig, PanelBoundary } from './components/dsh-slots.js'
import {
  TelaSidebarIcon,
  TelaSidebarTrailing,
  TelaRightTabTitle,
  TelaGlobalToast,
} from './components/status-indicators.js'
import {
  startStatusStore,
  reportFullState,
  registerPanelVisibility,
  notifyPanelVisible,
  subscribeFrame,
  subscribeStreamState,
  getStreamHealth,
} from './status-store.js'
import { PromptManagerModal, ImagePromptTemplateModal } from './modals/prompt-modals.js'
import { PromptFeedbackBanner } from './components/prompt-feedback.js'
import { ModelConfigHomeModal } from './modals/model-config-home-modal.js'
import { ModelConfigModal } from './modals/model-config-modal.js'
import { TelaImageToolView } from './tool-views/image-tool-view.js'
import { renderLongVideoTab } from './tabs/long-video-tab.js'
import { createShotTabRenderers } from './tabs/shot-tab.js'
import { renderUpscaleTab } from './tabs/upscale-tab.js'
import { createImageTabRenderers } from './tabs/image-tab.js'
import { renderRemakeTab } from './tabs/remake-tab.js'
import { renderSceneTab } from './tabs/scene-tab.js'
import { renderLibraryTab } from './tabs/library-tab.js'
import { renderHistoryTab } from './tabs/history-tab.js'
import { renderInspirationTab } from './tabs/inspiration-tab.js'
import { MetaDetailModal } from './modals/meta-detail-modal.js'
import { renderPresetModal } from './modals/preset-modal.js'
import { renderEngineSettingsModal, renderWorkbenchSettingsModal } from './modals/settings-modals.js'
import { renderDeveloperModeModal, useDeveloperMode } from './modals/developer-mode-modal.js'
import { renderLlmModal } from './modals/llm-modal.js'
import { LogViewerModal } from './modals/log-viewer-modal.js'


function PanelSafe() {
  return h(PanelBoundary, null, h(Panel))
}

function Panel() {
  useUiLang()
  // The tab survives unmounting: leaving the panel and coming back used to
  // drop the user on the first tab every time.
  const [tab, setTab] = React.useState(() => {
    try {
      const saved = window.localStorage.getItem(TAB_KEY) || 'fl'
      return saved === 'jobs' ? 'fl' : saved
    } catch { return 'fl' }
  })
  const panelRootRef = React.useRef(null)
  // Keyboard paste is handled on the window, so remember whether the pointer
  // or keyboard focus is currently inside this panel. Without this gate, a
  // screenshot pasted into the chat composer can be consumed by the workbench.
  const panelEngagedRef = React.useRef(false)
  React.useEffect(() => {
const mark = (event) => {
  const root = panelRootRef.current
  const target = event.target
  const engaged = Boolean(
    root && target && target.nodeType && root.contains(target))
  panelEngagedRef.current = engaged
  if (engaged) notifyPanelVisible()
}
document.addEventListener('pointerdown', mark, true)
document.addEventListener('focusin', mark, true)
const unregisterVisibility = registerPanelVisibility(() => {
  const root = panelRootRef.current
  if (!root || typeof root.getClientRects !== 'function' || root.getClientRects().length === 0) return false
  if (typeof root.closest === 'function' && root.closest('[inert], [aria-hidden="true"], [hidden]')) return false
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const cs = window.getComputedStyle(root)
    if (cs && (cs.visibility === 'hidden' || cs.display === 'none')) return false
  }
  if (typeof root.getBoundingClientRect === 'function' && typeof window !== 'undefined') {
    const rect = root.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return false
    if (rect.right <= 0 || rect.left >= window.innerWidth || rect.bottom <= 0 || rect.top >= window.innerHeight) return false
  }
  return true
})
const onDocVisible = () => {
  if (!document.hidden) notifyPanelVisible()
}
document.addEventListener('visibilitychange', onDocVisible)
let observer = null
if (typeof IntersectionObserver === 'function' && panelRootRef.current) {
  observer = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) notifyPanelVisible()
  })
  observer.observe(panelRootRef.current)
}
return () => {
  document.removeEventListener('pointerdown', mark, true)
  document.removeEventListener('focusin', mark, true)
  document.removeEventListener('visibilitychange', onDocVisible)
  if (observer) observer.disconnect()
  unregisterVisibility()
}
  }, [])
  const workbenchOwnsPaste = (event) => {
const root = panelRootRef.current
if (!root) return false
if (panelEngagedRef.current) return true
const target = event.target
const active = document.activeElement
return Boolean(
  (target && target.nodeType && root.contains(target))
  || (active && root.contains(active)))
  }
  const shellRef = React.useRef(null)
  const [shellMenu, setShellMenu] = React.useState(null)
  const shellMenuRef = React.useRef(null)
  const shellMenuApi = React.useMemo(() => ({
    show(id, node, onClose) {
      const prev = shellMenuRef.current
      if (prev && prev.id !== id && typeof prev.onClose === 'function') {
        try { prev.onClose() } catch { /* ignore */ }
      }
      const next = { id, node, onClose: onClose || null }
      shellMenuRef.current = next
      setShellMenu(next)
    },
    hide(id) {
      const prev = shellMenuRef.current
      if (prev && prev.id === id) {
        shellMenuRef.current = null
        setShellMenu(null)
      }
    },
  }), [])
  const remakeToolRunnerRef = React.useRef(null)
  const navCardRef = React.useRef(null)
  const navScrollRef = React.useRef(null)
  const tabScrollRef = React.useRef({})
  const pendingScrollRef = React.useRef(null)
  const [returnOrigin, setReturnOrigin] = React.useState(null)
  const tabRef = React.useRef(tab)
  tabRef.current = tab
  const returnOriginRef = React.useRef(returnOrigin)
  returnOriginRef.current = returnOrigin
  const [navOverflow, setNavOverflow] = React.useState({ left: false, right: false })
  const syncNavOverflow = React.useCallback(() => {
    const container = navScrollRef.current
    if (!container) return
    const left = container.scrollLeft > 1
    const right = container.scrollLeft + container.clientWidth < container.scrollWidth - 1
    setNavOverflow((prev) => (prev.left === left && prev.right === right ? prev : { left, right }))
  }, [])
  const mobileMenuElRef = React.useRef(null)
  const mobileMenuBtnRef = React.useRef(null)
  const mobileMenuIdRef = React.useRef('head-menu')
  const mobileMenuActionsRef = React.useRef(null)
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false)
  const [mobileMenuPos, setMobileMenuPos] = React.useState(null)
  const [mobileEngineOpen, setMobileEngineOpen] = React.useState(false)
  const refreshMenuElRef = React.useRef(null)
  const refreshMenuBtnRef = React.useRef(null)
  const refreshMenuIdRef = React.useRef('refresh-menu')
  const [refreshMenuOpen, setRefreshMenuOpen] = React.useState(false)
  const [refreshMenuPos, setRefreshMenuPos] = React.useState(null)
  const [reloadConfirmOpen, setReloadConfirmOpen] = React.useState(false)
  const [reloadingPlugin, setReloadingPlugin] = React.useState(false)
  const reloadingPluginRef = React.useRef(false)
  const toggleRefreshMenu = React.useCallback(() => {
    if (refreshMenuOpen) {
      setRefreshMenuOpen(false)
      return
    }
    const btn = refreshMenuBtnRef.current
    if (btn) {
      const pos = computeShellMenuPos(btn, shellRef.current, {
        minWidth: 210, maxWidth: 260, align: 'right', minFlip: 140, maxHeight: 260,
      })
      setRefreshMenuPos({
        position: 'absolute',
        top: pos.top, bottom: pos.bottom, left: pos.left, right: 'auto',
        width: pos.width, minWidth: 0, maxWidth: 'none',
        maxHeight: pos.maxHeight, overflowY: 'auto',
      })
    } else {
      setRefreshMenuPos(null)
    }
    setRefreshMenuOpen(true)
  }, [refreshMenuOpen])
  const toggleMobileMenu = React.useCallback(() => {
    if (mobileMenuOpen) {
      setMobileMenuOpen(false)
      return
    }
    const btn = mobileMenuBtnRef.current
    if (btn) {
      const pos = computeShellMenuPos(btn, shellRef.current, {
        minWidth: 176, maxWidth: 240, align: 'right', minFlip: 180, maxHeight: 420,
      })
      setMobileMenuPos({
        position: 'absolute',
        top: pos.top, bottom: pos.bottom, left: pos.left, right: 'auto',
        width: pos.width, minWidth: 0, maxWidth: 'none',
        maxHeight: pos.maxHeight, overflowY: 'auto',
      })
    } else {
      setMobileMenuPos(null)
    }
    setMobileMenuOpen(true)
  }, [mobileMenuOpen])
  React.useEffect(() => {
    if (!mobileMenuOpen) return undefined
    const onPointerDown = (event) => {
      const target = event.target
      if (mobileMenuBtnRef.current && mobileMenuBtnRef.current.contains(target)) return
      if (mobileMenuElRef.current && mobileMenuElRef.current.contains(target)) return
      setMobileMenuOpen(false)
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false)
        if (mobileMenuBtnRef.current && typeof mobileMenuBtnRef.current.focus === 'function') {
          mobileMenuBtnRef.current.focus({ preventScroll: true })
        }
      }
    }
    const onScroll = (event) => {
      if (mobileMenuElRef.current && mobileMenuElRef.current.contains(event.target)) return
      setMobileMenuOpen(false)
    }
    let observer = null
    const shellEl = shellRef.current
    if (shellEl && typeof ResizeObserver === 'function') {
      const prevW = shellEl.clientWidth
      const prevH = shellEl.clientHeight
      observer = new ResizeObserver(() => {
        if (shellEl.clientWidth !== prevW || shellEl.clientHeight !== prevH) setMobileMenuOpen(false)
      })
      observer.observe(shellEl)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('scroll', onScroll, true)
      if (observer) observer.disconnect()
    }
  }, [mobileMenuOpen])
  React.useEffect(() => {
    if (!mobileMenuOpen) {
      shellMenuApi.hide(mobileMenuIdRef.current)
      return undefined
    }
    const close = () => setMobileMenuOpen(false)
    const node = h('div', {
      ref: mobileMenuElRef,
      id: 'tw-head-menu',
      className: 'tw-head-menu',
      role: 'menu',
      'aria-label': uiLang === 'en' ? 'More actions' : '更多操作',
      style: mobileMenuPos || undefined,
    },
    h('button', { type: 'button', role: 'menuitem', className: 'tw-head-menu-item', onClick: () => { close(); mobileMenuActionsRef.current.openLlmModal('select') } }, uiLang === 'en' ? 'LLM Settings' : 'LLM 设置'),
    h('button', { type: 'button', role: 'menuitem', className: 'tw-head-menu-item', onClick: () => { close(); mobileMenuActionsRef.current.setWorkbenchSettingsOpen(true) } }, uiLang === 'en' ? 'Workbench Settings' : '工作台设置'),
    h('button', { type: 'button', role: 'menuitem', className: 'tw-head-menu-item', onClick: () => { close(); mobileMenuActionsRef.current.setHelpModal('guide') } }, uiLang === 'en' ? 'Documentation' : '说明文档'),
    h('button', { type: 'button', role: 'menuitem', className: 'tw-head-menu-item', onClick: () => { close(); mobileMenuActionsRef.current.setHelpModal('models') } }, uiLang === 'en' ? 'Model downloads' : '模型下载'),
    h('button', { type: 'button', role: 'menuitem', className: 'tw-head-menu-item', onClick: () => { close(); mobileMenuActionsRef.current.setHelpModal('thanks') } }, uiLang === 'en' ? 'Credits' : '致谢'),
    h('div', { className: 'tw-head-menu-sep' }),
    h('button', { type: 'button', role: 'menuitem', className: 'tw-head-menu-item', onClick: () => { close(); mobileMenuActionsRef.current.requestPluginReload() } }, uiLang === 'en' ? 'Reload plugin UI…' : '重载插件界面…'),
    h('button', { type: 'button', role: 'menuitem', className: 'tw-head-menu-item is-danger', onClick: () => { close(); mobileMenuActionsRef.current.setClearOpen(true) } }, uiLang === 'en' ? 'Clear drafts…' : '清空草稿…'))
    shellMenuApi.show(mobileMenuIdRef.current, node, close)
    return undefined
  }, [mobileMenuOpen, mobileMenuPos, uiLang, shellMenuApi])
  React.useEffect(() => () => {
    shellMenuApi.hide(mobileMenuIdRef.current)
    shellMenuApi.hide(refreshMenuIdRef.current)
  }, [shellMenuApi])
  React.useEffect(() => {
    if (!refreshMenuOpen) return undefined
    const onPointerDown = (event) => {
      const target = event.target
      if (refreshMenuBtnRef.current && refreshMenuBtnRef.current.contains(target)) return
      if (refreshMenuElRef.current && refreshMenuElRef.current.contains(target)) return
      setRefreshMenuOpen(false)
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setRefreshMenuOpen(false)
        if (refreshMenuBtnRef.current && typeof refreshMenuBtnRef.current.focus === 'function') {
          refreshMenuBtnRef.current.focus({ preventScroll: true })
        }
      }
    }
    const onScroll = (event) => {
      if (refreshMenuElRef.current && refreshMenuElRef.current.contains(event.target)) return
      setRefreshMenuOpen(false)
    }
    let observer = null
    const shellEl = shellRef.current
    if (shellEl && typeof ResizeObserver === 'function') {
      const prevW = shellEl.clientWidth
      const prevH = shellEl.clientHeight
      observer = new ResizeObserver(() => {
        if (shellEl.clientWidth !== prevW || shellEl.clientHeight !== prevH) setRefreshMenuOpen(false)
      })
      observer.observe(shellEl)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('scroll', onScroll, true)
      if (observer) observer.disconnect()
    }
  }, [refreshMenuOpen])
  const syncPanelVars = () => {
    const element = shellRef.current || panelRootRef.current
    if (!element) return
    const width = element.clientWidth || element.getBoundingClientRect().width
    const narrow = [900, 820, 760, 720, 680, 640, 560, 540, 440, 320]
      .filter((bp) => width > 0 && width <= bp)
      .join(' ')
    if (element.getAttribute('data-tw-narrow') !== narrow) {
      element.setAttribute('data-tw-narrow', narrow)
    }
    if (width > 680) setMobileMenuOpen(false)
    if (width <= 680) setRefreshMenuOpen(false)
  }
  React.useEffect(() => {
    syncPanelVars()
    const onResize = () => syncPanelVars()
    window.addEventListener('resize', onResize)
    let observer = null
    const target = shellRef.current || panelRootRef.current
    if (typeof ResizeObserver === 'function' && target) {
      observer = new ResizeObserver(onResize)
      observer.observe(target)
    }
    return () => {
      window.removeEventListener('resize', onResize)
      if (observer) observer.disconnect()
    }
  }, [])
  React.useEffect(() => {
    try { window.localStorage.setItem(TAB_KEY, tab) } catch { /* storage blocked */ }
  }, [tab])
  React.useEffect(() => {
    const intent = pendingScrollRef.current
    if (!intent) return undefined
    pendingScrollRef.current = null
    const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const raf = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(() => {
        const root = panelRootRef.current
        if (!root) return
        if (intent.kind === 'top') {
          root.scrollTo({ top: 0, behavior: 'auto' })
          return
        }
        if (intent.kind === 'restore') {
          root.scrollTo({ top: Math.max(0, intent.top), behavior: 'auto' })
          return
        }
        if (intent.kind === 'nav-top') {
          const navCard = navCardRef.current
          if (!navCard) return
          const targetTop = Math.max(
            0,
            root.scrollTop + (navCard.getBoundingClientRect().top - root.getBoundingClientRect().top) - 12,
          )
          root.scrollTo({ top: targetTop, behavior: intent.smooth && !reduced ? 'smooth' : 'auto' })
          if (intent.focusBack) {
            const backBtn = root.querySelector('.tw-lib-back')
            if (backBtn && typeof backBtn.focus === 'function') {
              try { backBtn.focus({ preventScroll: true }) } catch { backBtn.focus() }
            }
          }
        }
      })
      : null
    return () => { if (raf !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf) }
  }, [tab])
  React.useEffect(() => {
    const container = navScrollRef.current
    if (!container) return undefined
    const onWheel = (event) => {
      if (container.scrollWidth <= container.clientWidth + 1) return
      if (event.ctrlKey || event.metaKey) return
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      const scale = event.deltaMode === 1 ? 16 : (event.deltaMode === 2 ? container.clientWidth : 1)
      const delta = event.deltaY * scale
      if (!delta) return
      const maxScroll = container.scrollWidth - container.clientWidth
      const next = Math.max(0, Math.min(maxScroll, container.scrollLeft + delta))
      if (Math.abs(next - container.scrollLeft) < 0.5) return
      event.preventDefault()
      container.scrollLeft = next
    }
    container.addEventListener('scroll', syncNavOverflow, { passive: true })
    container.addEventListener('wheel', onWheel, { passive: false })
    let observer = null
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(syncNavOverflow)
      observer.observe(container)
    }
    window.addEventListener('resize', syncNavOverflow)
    syncNavOverflow()
    return () => {
      container.removeEventListener('scroll', syncNavOverflow)
      container.removeEventListener('wheel', onWheel)
      window.removeEventListener('resize', syncNavOverflow)
      if (observer) observer.disconnect()
    }
  }, [syncNavOverflow])
  const [playing, setPlaying] = React.useState(null)
  const [zoom, setZoom] = React.useState(null)
  const [dims, setDims] = React.useState({})
  const [toast, setToast] = React.useState(null)
  // Super-resolution tab: sources to process, chosen model, factor.
  const [upscaleSel, setUpscaleSel] = React.useState({})
  const [upscaleExtra, setUpscaleExtra] = React.useState([])
  const [upscaleSourceKind, setUpscaleSourceKind] = React.useState('video')
  const [upscaleLibraryImages, setUpscaleLibraryImages] = React.useState(null)
  // Viggle Remake: one guide clip, up to four painted reference frames.
  // Restored from localStorage so switching panels does not wipe the draft.
  const [remakeGuide, setRemakeGuide] = React.useState(() => readRemakeDraft().guide || '')
  const [remakeGuideFrames, setRemakeGuideFrames] = React.useState(() => readRemakeDraft().frames || 0)
  const [remakeGuideFps, setRemakeGuideFps] = React.useState(() => readRemakeDraft().fps || 0)
  const [remakeGuideSeconds, setRemakeGuideSeconds] = React.useState(() => readRemakeDraft().seconds || 0)
  const [remakeGuideW, setRemakeGuideW] = React.useState(() => readRemakeDraft().width || 0)
  const [remakeGuideH, setRemakeGuideH] = React.useState(() => readRemakeDraft().height || 0)
  const [remakeRefs, setRemakeRefs] = React.useState(() => normalizeRefSlots(readRemakeDraft().refs, 4))
  const [remakeRefmods, setRemakeRefmods] = React.useState([])
  const [remakePrompt, setRemakePrompt] = React.useState(() => readRemakeDraft().prompt || '')
  const [remakeIdea, setRemakeIdea] = React.useState(() => readRemakeDraft().idea || '')
  const [remakeSkillNotes, setRemakeSkillNotes] = React.useState(() => readRemakeDraft().skillNotes || '')
  const [remakePinsOpen, setRemakePinsOpen] = React.useState(false)
  const [remakeActiveRef, setRemakeActiveRef] = React.useState(null)
  const [remakePromptBusy, setRemakePromptBusy] = React.useState(false)
  const [remakePromptFeedback, setRemakePromptFeedback] = React.useState(null)
  // Output = aspect × megapixels; the concrete WxH is computed from both.
  const [remakeAspect, setRemakeAspect] = React.useState(() => readRemakeDraft().aspect || 'auto')
  const [remakeMP, setRemakeMP] = React.useState(() => readRemakeDraft().mp || '0.38')
  // Base frame extracted for painting; never submitted as a reference by itself.
  const [remakeBase, setRemakeBase] = React.useState(() => readRemakeDraft().base || '')
  const [remakeBaseAt, setRemakeBaseAt] = React.useState('0')
  const [remakeBaseFrame, setRemakeBaseFrame] = React.useState(() => readRemakeDraft().baseFrame || 0)
  // Modal for the ffmpeg tools (trim / transcode).
  const [remakeTool, setRemakeTool] = React.useState(null)
  // 预设配置 / 路径设置 弹窗
  const [presetForm, setPresetForm] = React.useState(null)
  const [presetCloseOpen, setPresetCloseOpen] = React.useState(false)
  const [presetTextEncoder, setPresetTextEncoder] = React.useState('')
  const presetTextEncoderBase = React.useRef('')
  // Unsaved edits per tab, so switching 首尾帧/参考图/人物替换/场景替换 keeps them.
  const presetDrafts = React.useRef({})
  const [modelEditor, setModelEditor] = React.useState(null)
  const [modelConfigHome, setModelConfigHome] = React.useState(false)
  const [versionManager, setVersionManager] = React.useState(null)
  const [preflight, setPreflight] = React.useState(null)
  const [settingsForm, setSettingsForm] = React.useState(null)
  const [workbenchSettingsOpen, setWorkbenchSettingsOpen] = React.useState(false)
  const [logViewerOpen, setLogViewerOpen] = React.useState(false)
  const [llmModal, setLlmModal] = React.useState(null)
  const [llmDeleteConfirm, setLlmDeleteConfirm] = React.useState(null)
  const llmReqSeqRef = React.useRef(0)
  const llmModelInfoSeqRef = React.useRef(0)
  const llmModalSessionRef = React.useRef(0)
  const llmRowSeqRef = React.useRef(1)
  const [comfyDirHint, setComfyDirHint] = React.useState(null)
  const [installingTela, setInstallingTela] = React.useState(false)
  // Persist the remake draft whenever anything in it changes.
  React.useEffect(() => {
    try {
      window.localStorage.setItem(REMAKE_KEY, JSON.stringify({
        guide: remakeGuide,
        frames: remakeGuideFrames,
        fps: remakeGuideFps,
        seconds: remakeGuideSeconds,
        width: remakeGuideW,
        height: remakeGuideH,
        refs: remakeRefs,
        refSemantics: 'generic-references',
        prompt: remakePrompt,
        idea: remakeIdea,
        skillNotes: remakeSkillNotes,
        aspect: remakeAspect,
        mp: remakeMP,
        base: remakeBase,
        baseFrame: remakeBaseFrame,
      }))
    } catch { /* storage blocked */ }
  }, [remakeGuide, remakeGuideFrames, remakeGuideFps, remakeGuideSeconds, remakeGuideW, remakeGuideH, remakeRefs, remakePrompt, remakeIdea, remakeSkillNotes, remakeAspect, remakeMP, remakeBase, remakeBaseFrame])
  // Viggle Edit (场景替换): same engine family, edit LoRA checkpoint.
  const [sceneGuide, setSceneGuide] = React.useState(() => readSceneDraft().guide || '')
  const [sceneFrames, setSceneFrames] = React.useState(() => readSceneDraft().frames || 0)
  const [sceneFps, setSceneFps] = React.useState(() => readSceneDraft().fps || 0)
  const [sceneSeconds, setSceneSeconds] = React.useState(() => readSceneDraft().seconds || 0)
  const [scenePxW, setScenePxW] = React.useState(() => readSceneDraft().width || 0)
  const [scenePxH, setScenePxH] = React.useState(() => readSceneDraft().height || 0)
  const [sceneRefs, setSceneRefs] = React.useState(() => normalizeRefSlots(readSceneDraft().refs, 2))
  const [scenePrompt, setScenePrompt] = React.useState(() => readSceneDraft().prompt || '')
  const [sceneActiveRef, setSceneActiveRef] = React.useState(null)
  const [sceneAspect, setSceneAspect] = React.useState(() => readSceneDraft().aspect || 'auto')
  const [sceneMP, setSceneMP] = React.useState(() => readSceneDraft().mp || '0.38')
  const [sceneUpload, setSceneUpload] = React.useState(null)
  // H3-Image text-to-image draft. The image-edit mode will reuse this
  // function page and model version, so it gets its own compact draft.
  const [imageName, setImageName] = React.useState(() => readImageModeDraft().text.name)
  const [imageEditName, setImageEditName] = React.useState(() => readImageModeDraft().edit.name)
  const [imageRedrawName, setImageRedrawName] = React.useState(() => readImageModeDraft().redraw.name)
  const [imagePrompt, setImagePrompt] = React.useState(() => readImagePromptDraft(tab).text)
  const [imageEditPrompt, setImageEditPrompt] = React.useState(() => readImagePromptDraft(tab).edit)
  const [imageRedrawPrompt, setImageRedrawPrompt] = React.useState(() => readImagePromptDraft(tab).redraw)
  const [imageAspect, setImageAspect] = React.useState(() => readImageModeDraft().text.aspect)
  const [imageMP, setImageMP] = React.useState(() => readImageModeDraft().text.mp)
  const [imageSeed, setImageSeed] = React.useState(() => readImageModeDraft().text.seed)
  const [imageCount, setImageCount] = React.useState(() => readImageModeDraft().text.count)
  const [imageOutputQuality, setImageOutputQualityState] = React.useState(() => {
    try { return window.localStorage.getItem('studio-workbench.image-quality.v1') || '' } catch { return '' }
  })
  const setImageOutputQuality = (value) => {
    const next = String(value === undefined || value === null ? '' : value)
    setImageOutputQualityState(next)
    try { window.localStorage.setItem('studio-workbench.image-quality.v1', next) } catch { /* storage blocked */ }
  }
  const [imageEditMP, setImageEditMP] = React.useState(() => readImageModeDraft().edit.mp)
  const [imageEditSeed, setImageEditSeed] = React.useState(() => readImageModeDraft().edit.seed)
  const [imageEditCount, setImageEditCount] = React.useState(() => readImageModeDraft().edit.count)
  const [imageEditSources, setImageEditSources] = React.useState(() => {
    const draft = readImageDraft()
    const saved = Array.isArray(draft.editSlots)
      ? draft.editSlots
      : (Array.isArray(draft.editSources) ? draft.editSources : (draft.editSource ? [draft.editSource] : []))
    const slots = saved.filter((item) => typeof item === 'string').slice(0, IMAGE_EDIT_MAX_REFS)
    while (slots.length < 2) slots.push('')
    return slots
  })
  const [imageEditAspect, setImageEditAspect] = React.useState(() => readImageModeDraft().edit.aspect)
  const [imageEditSnapback, setImageEditSnapback] = React.useState(() => readImageDraft().editSnapback !== false)
  const [imageEditDims, setImageEditDims] = React.useState({})
  const [imageEditActive, setImageEditActive] = React.useState(null)
  const [imageRedrawFocus, setImageRedrawFocus] = React.useState('')
  const [imageRedrawSource, setImageRedrawSource] = React.useState(() => readImageDraft().redrawSource || '')
  const [imageRedrawDenoise, setImageRedrawDenoise] = React.useState(() => {
    const saved = readImageDraft().denoise
    const value = Number(saved)
    return saved === undefined || saved === null || saved === ''
      || !Number.isFinite(value) || value <= 0 || value > 1 ? '0.65' : String(value)
  })
  const [imageRedrawDims, setImageRedrawDims] = React.useState(null)
  const [imageRedrawSeed, setImageRedrawSeed] = React.useState(() => readImageModeDraft().redraw.seed)
  const [imageRedrawCount, setImageRedrawCount] = React.useState(() => readImageModeDraft().redraw.count)
  const [imageRedrawMask, setImageRedrawMask] = React.useState(() => readImageDraft().redrawMask || '')
  const [imageRedrawMaskDims, setImageRedrawMaskDims] = React.useState(null)
  const [imageRedrawFacefix, setImageRedrawFacefix] = React.useState(() => Boolean(readImageDraft().redrawFacefix))
  const [imageRedrawMaskGrow, setImageRedrawMaskGrow] = React.useState(
    () => maskPxValue(readImageDraft().redrawMaskGrow),
  )
  const [imageRedrawMaskFeather, setImageRedrawMaskFeather] = React.useState(
    () => maskPxValue(readImageDraft().redrawMaskFeather),
  )
  const [imageRedrawMaskInvert, setImageRedrawMaskInvert] = React.useState(
    () => Boolean(readImageDraft().redrawMaskInvert),
  )
  const [imageRedrawRefs, setImageRedrawRefs] = React.useState(() => {
    const saved = readImageDraft().redrawRefs
    const slots = (Array.isArray(saved) ? saved : [])
      .filter((item) => typeof item === 'string').slice(0, IMAGE_EDIT_MAX_REFS)
    while (slots.length < 2) slots.push('')
    return slots
  })
  const [redrawMaskOpen, setRedrawMaskOpen] = React.useState(false)
  const [imageProgress, setImageProgress] = React.useState(null)
  const [imageOutcomes, setImageOutcomes] = React.useState({})
  const [imagePromptBusy, setImagePromptBusy] = React.useState(false)
  const [imagePromptUndo, setImagePromptUndo] = React.useState('')
  const [imageEditPromptBusy, setImageEditPromptBusy] = React.useState(false)
  const [imageEditPromptUndo, setImageEditPromptUndo] = React.useState('')
  const [imageRedrawPromptBusy, setImageRedrawPromptBusy] = React.useState(false)
  const [imageRedrawPromptUndo, setImageRedrawPromptUndo] = React.useState('')
  const [imageTextPromptSettings, setImageTextPromptSettings] = React.useState(() => readImagePromptSettings().text)
  const [imageEditPromptSettings, setImageEditPromptSettings] = React.useState(() => readImagePromptSettings().edit)
  const [imageRedrawPromptSettings, setImageRedrawPromptSettings] = React.useState(() => readImagePromptSettings().redraw)
  const [imagePromptFeedback, setImagePromptFeedback] = React.useState({})
  const [imageTemplateManager, setImageTemplateManager] = React.useState(null)
  const [imageResults, setImageResults] = React.useState(() => readImageResults())
  const [longForm, setLongForm] = React.useState(() => {
    const fallback = freshLongForm()
    try {
      const raw = window.localStorage.getItem(LONG_KEY)
      if (!raw) return fallback
      const saved = JSON.parse(raw) || {}
      const segments = Array.isArray(saved.segments) && saved.segments.length
        ? saved.segments.map((seg) => ({
            id: seg && seg.id ? seg.id : freshShotId(),
            prompt: String(seg && seg.prompt || ''),
            seconds: seg && seg.seconds !== undefined && seg.seconds !== '' ? seg.seconds : 5,
          }))
        : fallback.segments
      return {
        name: String(saved.name || ''),
        idea: String(saved.idea || ''), master: String(saved.master || ''),
        first: String(saved.first || ''),
        // Version < 4 had no "auto" option, so its old default 9:16 becomes
        // "follow the first frame" once instead of silently staying fixed.
        ratio: saved.version !== 4 && (!saved.ratio || saved.ratio === '9:16')
          ? AUTO_ASPECT
          : (saved.ratio || fallback.ratio),
        mp: saved.mp === undefined || saved.mp === '' ? fallback.mp : saved.mp,
        audio: ['generate', 'none'].includes(saved.audio) ? saved.audio : fallback.audio,
        segments,
        mode: saved.mode === 'manual' ? 'manual' : 'auto',
        execMode: ['windowed', 'shots'].includes(saved.execMode) ? saved.execMode : 'concat',
        nativePage: saved.nativePage === 'ref' ? 'ref' : 'fl',
        windowFrames: saved.windowFrames !== undefined && saved.windowFrames !== '' ? saved.windowFrames : fallback.windowFrames,
        windowOverlap: saved.windowOverlap !== undefined && saved.windowOverlap !== '' ? saved.windowOverlap : fallback.windowOverlap,
        windowBlend: saved.windowBlend || fallback.windowBlend,
        windowRope: saved.windowRope === 'global' ? 'global' : 'local',
        windowSeconds: saved.windowSeconds !== undefined && saved.windowSeconds !== '' ? saved.windowSeconds : fallback.windowSeconds,
        shotsChain: saved.shotsChain !== false,
        plan: saved.plan && Array.isArray(saved.plan.segments) ? saved.plan : null,
        planMode: saved.plan && Array.isArray(saved.plan.segments)
          ? (saved.planMode === 'firstframe' ? 'firstframe' : 'text')
          : '',
      }
    } catch { return fallback }
  })
  const [longPromptBusy, setLongPromptBusy] = React.useState(false)
  const [longPromptFeedback, setLongPromptFeedback] = React.useState(null)
  React.useEffect(() => {
    try {
      window.localStorage.setItem(LONG_KEY, JSON.stringify({
        version: 4,
        name: longForm.name, idea: longForm.idea, master: longForm.master, first: longForm.first,
        ratio: longForm.ratio, mp: longForm.mp, audio: longForm.audio,
        segments: longForm.segments,
        mode: longForm.mode, plan: longForm.plan, planMode: longForm.planMode,
        execMode: longForm.execMode || 'concat',
        nativePage: longForm.nativePage === 'ref' ? 'ref' : 'fl',
        windowFrames: longForm.windowFrames,
        windowOverlap: longForm.windowOverlap,
        windowBlend: longForm.windowBlend,
        windowRope: longForm.windowRope,
        windowSeconds: longForm.windowSeconds,
        shotsChain: longForm.shotsChain !== false,
      }))
    } catch { /* storage blocked */ }
  }, [longForm])
  // First-frame dimensions for the long-video tab's auto ratio.
  const longFirstDims = getSlotDims(dims, 'long:first', longForm.first)
  const onLongFirstMeta = (width, height) => {
    setDims((prev) => setSlotDims(prev, 'long:first', longForm.first, width, height))
  }
  const clearLongFirstDims = () => {
    setDims((prev) => clearSlotDims(prev, 'long:first'))
  }
  React.useEffect(() => {
    try {
      window.localStorage.setItem(SCENE_KEY, JSON.stringify({
        guide: sceneGuide, frames: sceneFrames, fps: sceneFps, seconds: sceneSeconds,
        width: scenePxW, height: scenePxH, refs: sceneRefs, prompt: scenePrompt,
        aspect: sceneAspect, mp: sceneMP,
      }))
    } catch { /* storage blocked */ }
  }, [sceneGuide, sceneFrames, sceneFps, sceneSeconds, scenePxW, scenePxH, sceneRefs, scenePrompt, sceneAspect, sceneMP])
  React.useEffect(() => {
    try {
      window.localStorage.setItem(IMAGE_KEY, JSON.stringify({
        name: imageName, prompt: imagePrompt, aspect: imageAspect, mp: imageMP, seed: imageSeed, count: imageCount,
        editPrompt: imageEditPrompt, redrawPrompt: imageRedrawPrompt,
        editName: imageEditName, editMP: imageEditMP, editSeed: imageEditSeed, editCount: imageEditCount,
        redrawName: imageRedrawName, redrawSeed: imageRedrawSeed, redrawCount: imageRedrawCount,
        editSlots: imageEditSources, editAspect: imageEditAspect,
        editSnapback: imageEditSnapback,
        redrawSource: imageRedrawSource, denoise: imageRedrawDenoise,
        redrawMask: imageRedrawMask, redrawFacefix: imageRedrawFacefix, redrawRefs: imageRedrawRefs,
        redrawMaskGrow: imageRedrawMaskGrow, redrawMaskFeather: imageRedrawMaskFeather,
        redrawMaskInvert: imageRedrawMaskInvert,
      }))
    } catch { /* storage blocked */ }
  }, [
    imageName, imagePrompt, imageEditPrompt, imageRedrawPrompt, imageAspect, imageMP, imageSeed, imageCount,
    imageEditName, imageEditMP, imageEditSeed, imageEditCount,
    imageRedrawName, imageRedrawSeed, imageRedrawCount,
    imageEditSources, imageEditAspect, imageRedrawSource, imageRedrawDenoise,
    imageEditSnapback,
    imageRedrawMask, imageRedrawFacefix, imageRedrawRefs,
    imageRedrawMaskGrow, imageRedrawMaskFeather, imageRedrawMaskInvert,
  ])
  React.useEffect(() => {
    try {
      window.sessionStorage.setItem(IMAGE_RESULTS_KEY, JSON.stringify(imageResults || []))
    } catch { /* storage blocked */ }
  }, [imageResults])
  React.useEffect(() => {
    try {
      window.localStorage.setItem(IMAGE_PROMPT_SETTINGS_KEY, JSON.stringify({
        text: imageTextPromptSettings,
        edit: imageEditPromptSettings,
        redraw: imageRedrawPromptSettings,
      }))
    } catch { /* storage blocked */ }
  }, [imageTextPromptSettings, imageEditPromptSettings, imageRedrawPromptSettings])
  // Result of the last ffmpeg tool, shown in place so it is not just a toast.
  const [remakeToolResult, setRemakeToolResult] = React.useState(null)
  // Live upload progress for the (possibly large) guide video.
  const [remakeUpload, setRemakeUpload] = React.useState(null)
  const columnRef = React.useRef(null)
  const [promptBusy, setPromptBusy] = React.useState(null)
  const [promptFeedbackByShot, setPromptFeedbackByShot] = React.useState({})
  const liveShotIdsRef = React.useRef(new Set())
  const [undoMap, setUndoMap] = React.useState({})
  const [checkingUpdate, setCheckingUpdate] = React.useState(false)
  const [updateInfo, setUpdateInfo] = React.useState(null)
  const [scanning, setScanning] = React.useState(false)
  const [clips, setClips] = React.useState(null)
  const [selected, setSelected] = React.useState({})
  const [pendingDelete, setPendingDelete] = React.useState(null)
  const [imageClips, setImageClips] = React.useState(null)
  const [imagePage, setImagePage] = React.useState(1)
  const [imagePageInfo, setImagePageInfo] = React.useState({ page: 1, pages: 1, total: 0 })
  const [pendingImageDelete, setPendingImageDelete] = React.useState(null)
  const [imageSelected, setImageSelected] = React.useState({})
  const [metaDetail, setMetaDetail] = React.useState(null)
  const [historyRefreshTick, setHistoryRefreshTick] = React.useState(0)
  const [inspUsedTick, setInspUsedTick] = React.useState(0)
  async function loadImageLibrary(targetPage) {
    const info = await call('GET', '/images?page=' + targetPage + '&size=48')
    setImageClips(info.images || [])
    setImagePageInfo({ page: info.page || 1, pages: info.pages || 1, total: info.total || 0 })
    if (info.page !== targetPage) setImagePage(info.page || 1)
  }
  const toggleImageSelected = (target) => setImageSelected((prev) => {
    const next = Object.assign({}, prev)
    if (next[target]) delete next[target]
    else next[target] = true
    return next
  })
  async function loadAllImagesForUpscale() {
    const rows = []
    let page = 1
    let pages = 1
    // /images caps one page at 200 rows; walk until the last page so the
    // upscale source list is not silently limited to the first page.
    while (page <= pages && page <= 200) {
      const info = await call('GET', '/images?page=' + page + '&size=200')
      rows.push(...(info.images || []))
      pages = info.pages || 1
      page += 1
    }
    return rows
  }
  const [clearOpen, setClearOpen] = React.useState(false)
  const [helpModal, setHelpModal] = React.useState('')
  const [mergeList, setMergeList] = React.useState(null)
  const [page, setPage] = React.useState(1)
  const [pageInfo, setPageInfo] = React.useState({ page: 1, pages: 1, total: 0 })

  const logClientError = (text) => {
    fetch(API + '/diag', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'client error: ' + String(text).slice(0, 600) }),
    }).catch(() => undefined)
  }

  // One transient surface for every message, so nothing shifts the page.
  const flash = (text, tone) => {
    setToast({ text, tone: tone || c.ok })
    // Errors also go to the Host log: the toast is transient and a screenshot
    // is a poor debugging channel.
    if (tone === c.error) logClientError(text)
  }

  React.useEffect(() => {
    if (!toast) return undefined
    const delay = toast.tone === c.error ? 10000 : (toast.tone === c.warn ? 6000 : 2600)
    const timer = setTimeout(() => setToast(null), delay)
    return () => clearTimeout(timer)
  }, [toast])
  const devMode = useDeveloperMode({ flash })
  const [state, setState] = React.useState(null)
  const [promptPrefs, setPromptPrefs] = React.useState(loadPromptPrefs)
  const [promptManager, setPromptManager] = React.useState(null)
  const promptProfilesView = React.useMemo(() => {
    const source = state && state.promptProfiles
    const base = fallbackPromptProfiles()
    if (!source || typeof source !== 'object') return base
    const out = {}
    for (const group of PROMPT_GROUP_IDS) {
      const list = Array.isArray(source[group]) ? source[group] : []
      out[group] = list.length ? list : base[group]
    }
    return out
  }, [state && state.promptProfiles])
  React.useEffect(() => {
    try { window.localStorage.setItem(PROMPT_PREF_KEY, JSON.stringify(promptPrefs)) } catch { /* storage blocked */ }
  }, [promptPrefs])
  React.useEffect(() => {
    const source = state && state.promptProfiles
    if (!source) return
    setPromptPrefs((prev) => {
      let changed = false
      const next = Object.assign({}, prev)
      for (const group of PROMPT_GROUP_IDS) {
        const list = Array.isArray(source[group]) ? source[group] : []
        const current = prev[group] || {}
        if (list.length && !list.some((item) => item.id === current.profileId)) {
          next[group] = Object.assign({}, current, { profileId: list[0].id })
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [state && state.promptProfiles])
  function promptProfilesForGroup(group) {
    return promptProfilesView[group] || fallbackPromptProfiles()[group] || []
  }
  function activePromptProfile(group) {
    const list = promptProfilesForGroup(group)
    const wanted = promptPrefs[group] && promptPrefs[group].profileId
    return list.find((item) => item.id === wanted) || list[0] || {
      id: PROMPT_DEFAULT_IDS[group], group, name: PROMPT_DEFAULT_NAME, rules: [], extra: '',
    }
  }
  function changePromptProfile(group, profileId) {
    const list = promptProfilesForGroup(group)
    if (!list.some((item) => item.id === profileId)) return
    setPromptPrefs((prev) => Object.assign({}, prev, {
      [group]: Object.assign({}, prev[group] || {}, { profileId }),
    }))
  }
  function openPromptManager(group) {
    if (!state || !state.promptProfiles) {
      flash('提示词风格还在读取，请稍后再试', c.warn)
      return
    }
    setPromptManager({
      group: PROMPT_GROUP_IDS.includes(group) ? group : promptGroupForTab(tab),
      stamp: Date.now() + Math.random(),
    })
  }
  async function savePromptProfileEdits(profileList) {
    const out = await call('POST', '/prompt-profiles/save', { profiles: profileList })
    if (out && out.promptProfiles) {
      setState((prev) => (prev ? Object.assign({}, prev, { promptProfiles: out.promptProfiles }) : prev))
    }
    flash('提示词风格已保存', c.ok)
  }
  const updateImagePromptTemplates = (mode, templates) => {
    const apply = (setter) => setter((prev) => {
      const nextTemplates = sanitizeImageTemplates(templates)
      return Object.assign({}, prev, {
        templates: nextTemplates,
        fixedBaseId: nextTemplates.some((item) => item.id === prev.fixedBaseId) ? prev.fixedBaseId : '',
      })
    })
    if (mode === 'edit') apply(setImageEditPromptSettings)
    else if (mode === 'redraw') apply(setImageRedrawPromptSettings)
    else apply(setImageTextPromptSettings)
  }
  const setImagePromptFixedBase = (mode, fixedBaseId) => {
    const apply = (setter) => setter((prev) => Object.assign({}, prev, { fixedBaseId }))
    if (mode === 'edit') apply(setImageEditPromptSettings)
    else if (mode === 'redraw') apply(setImageRedrawPromptSettings)
    else apply(setImageTextPromptSettings)
  }
  function imagePromptSettingsForMode(mode) {
    if (mode === 'edit') return imageEditPromptSettings
    if (mode === 'redraw') return imageRedrawPromptSettings
    return imageTextPromptSettings
  }
  const openImageTemplateManager = (mode, modeLabel, options) => {
    setImageTemplateManager(Object.assign({
      mode,
      modeLabel,
      startNew: false,
      initialName: '',
      initialText: '',
      stamp: Date.now() + Math.random(),
    }, options || {}))
  }
  const [busy, setBusy] = React.useState(false)
  // Two pipelines, two independent drafts: keyframes never leak into
  // references. `form` always points at the active queue tab.
  const [drafts, setDrafts] = React.useState(() => {
    const fresh = (mode) => ({
      version: 2,
      shots: [newShot(mode === 'fl' ? 'generate' : 'auto')],
    })
    try {
      const raw = window.localStorage.getItem(DRAFT_KEY)
      if (!raw) return { fl: fresh('fl'), ref: fresh('ref') }
      const saved = JSON.parse(raw)
      // Drafts written before the seed default changed hold an empty seed,
      // which reads as "fixed 0". Fold those into the new random default once.
      const migrating = saved.version !== 2
      // Version < 4 had no "auto" ratio; the old fixed 9:16 default becomes
      // "follow the clip's own media" once, keeping explicit other presets.
      const ratioAutoMigration = saved.version !== 4
      // Drafts written before every clip carried its own settings keep those
      // values on the first clip only.
      const carried = {
        ratio: saved.ratio || AUTO_ASPECT,
        mp: saved.mp === undefined || saved.mp === '' ? 1 : saved.mp,
        audio: saved.audio || 'generate',
        manual: Boolean(saved.manual),
        sizeText: saved.sizeText || '',
        framesText: saved.framesText || '',
      }
      const reviveWith = (shot, mode) => {
        const merged = Object.assign(newShot(mode === 'fl' ? 'generate' : 'auto'), carried, shot)
        merged.id = shot && shot.id ? shot.id : freshShotId()
        if (migrating && !merged.seed) merged.seed = '-1'
        if (ratioAutoMigration && merged.ratio === '9:16') merged.ratio = AUTO_ASPECT
        if (mode === 'fl' && merged.audio === 'auto') merged.audio = 'generate'
        return merged
      }
      const reviveForm = (bucket, mode) => {
        if (!bucket) return null
        if (Array.isArray(bucket.shots) && bucket.shots.length) {
          return { version: 2, shots: bucket.shots.map((shot) => reviveWith(shot, mode)) }
        }
        if (bucket.first || bucket.last || bucket.prompt) {
          return {
            version: 2,
            shots: [reviveWith({
              first: bucket.first, last: bucket.last, prompt: bucket.prompt,
              seconds: bucket.seconds, seed: bucket.seed,
            }, mode)],
          }
        }
        return null
      }
      if (saved.version >= 3 && saved.tabs) {
        return {
          fl: reviveForm(saved.tabs.fl, 'fl') || fresh('fl'),
          ref: reviveForm(saved.tabs.ref, 'ref') || fresh('ref'),
        }
      }
      return { fl: reviveForm(saved, 'fl') || fresh('fl'), ref: fresh('ref') }
    } catch { /* first run, or storage blocked */ }
    return { fl: fresh('fl'), ref: fresh('ref') }
  })
  const bucket = tab === 'ref' ? 'ref' : 'fl'
  const form = drafts[bucket]
  const setForm = React.useCallback((updater) => {
    setDrafts((prev) => {
      const current = prev[bucket]
      const next = typeof updater === 'function' ? updater(current) : updater
      return Object.assign({}, prev, { [bucket]: next })
    })
  }, [bucket])
  const [slot, setSlot] = React.useState(null)
  React.useEffect(() => { setSlot(null) }, [tab])
  const [longSlot, setLongSlot] = React.useState(false)
  const [videoAudioMeta, setVideoAudioMeta] = React.useState({})
  const [videoDims, setVideoDims] = React.useState({})
  const [audioPanelsOpen, setAudioPanelsOpen] = React.useState({})
  const referenceVideoKey = ((form && form.shots) || [])
    .flatMap((shot) => REFERENCE_SLOT_KEYS.map((key) => shot[key]))
    .filter((file) => file && isVideoPath(file))
    .join('|')
  React.useEffect(() => {
    const paths = Array.from(new Set(referenceVideoKey ? referenceVideoKey.split('|') : []))
    const missing = paths.filter((file) => !Object.prototype.hasOwnProperty.call(videoAudioMeta, file))
    if (!missing.length) return undefined
    let alive = true
    Promise.all(missing.map(async (file) => {
      try {
        const response = await fetch(API + '/clip-meta?path=' + encodeURIComponent(file))
        const info = response.ok ? await response.json() : null
        const dims = info && Number(info.width) > 0 && Number(info.height) > 0
          ? { w: Number(info.width), h: Number(info.height) }
          : null
        return [file, info && typeof info.hasAudio === 'boolean' ? info.hasAudio : null, dims]
      } catch {
        return [file, null, null]
      }
    })).then((pairs) => {
      if (!alive) return
      setVideoAudioMeta((prev) => {
        const next = Object.assign({}, prev)
        for (const [file, hasAudio] of pairs) next[file] = hasAudio
        return next
      })
      setVideoDims((prev) => {
        const next = Object.assign({}, prev)
        for (const [file, , dims] of pairs) next[file] = dims
        return next
      })
    })
    return () => { alive = false }
  }, [referenceVideoKey, videoAudioMeta])
  // A forced-audio selection can become invalid after the user removes the
  // only guide video, adds a second video, adds a standalone audio, or the
  // probe discovers the guide is silent. Once that is known, fall back to
  // auto instead of leaving a form that the Host must reject.
  React.useEffect(() => {
    if (!form || !Array.isArray(form.shots)) return
    const needsFix = form.shots.some((shot) => {
      if (shot.audio !== 'forced') return false
      if (shot.dub) return true
      const map = buildTelaReferenceLabels(shot, videoAudioMeta)
      return !map.forcedAllowed
    })
    if (!needsFix) return
    setForm((prev) => {
      let changed = false
      const shots = prev.shots.map((shot) => {
        if (shot.audio !== 'forced') return shot
        if (shot.dub) {
          changed = true
          return Object.assign({}, shot, { audio: 'generate' })
        }
        const map = buildTelaReferenceLabels(shot, videoAudioMeta)
        if (map.forcedAllowed) return shot
        changed = true
        return Object.assign({}, shot, { audio: 'auto' })
      })
      return changed ? Object.assign({}, prev, { shots }) : prev
    })
  }, [form.shots, videoAudioMeta, setForm])
  // Drop draft file references that no longer exist (old install folder,
  // cleaned input dir, ...) so stale previews don't pile up forever.
  React.useEffect(() => {
    const candidates = new Set()
    const add = (value) => {
      if (typeof value === 'string' && /^([A-Za-z]:[\\/]|\\\\)/.test(value)) candidates.add(value)
    }
    add(remakeGuide)
    add(remakeBase)
    for (const row of remakeRefs || []) add(row && row.path)
    add(sceneGuide)
    for (const row of sceneRefs || []) add(row && row.path)
    for (const bucketName of ['fl', 'ref']) {
      for (const shot of (drafts[bucketName] && drafts[bucketName].shots) || []) {
        add(shot.first)
        add(shot.last)
        for (const key of REFERENCE_SLOT_KEYS) add(shot[key])
        for (const key of AUDIO_SLOT_KEYS) add(shot[key])
      }
    }
    const list = [...candidates]
    if (!list.length) return undefined
    let alive = true
    call('POST', '/check-paths', { paths: list }).then((out) => {
      if (!alive) return
      const map = (out && out.exists) || {}
      const ok = (value) => !value || map[value] !== false
      const missing = list.filter((item) => map[item] === false)
      if (!missing.length) return
      flash('草稿里有 ' + missing.length + ' 个文件已不在（目录变了或被删了），已自动去掉', c.warn)
      if (remakeGuide && !ok(remakeGuide)) {
        setRemakeGuide('')
        setRemakeGuideFrames(0)
        setRemakeGuideFps(0)
        setRemakeGuideSeconds(0)
        setRemakeGuideW(0)
        setRemakeGuideH(0)
      }
      if (remakeBase && !ok(remakeBase)) {
        setRemakeBase('')
        setRemakeBaseFrame(0)
      }
      setRemakeRefs((prev) => normalizeRefSlots((prev || []).map((row) => (
        ok(row && row.path) ? row : { path: '', pin: '' }
      )), 4))
      if (sceneGuide && !ok(sceneGuide)) {
        setSceneGuide('')
        setSceneFrames(0)
        setSceneFps(0)
        setSceneSeconds(0)
        setScenePxW(0)
        setScenePxH(0)
      }
      setSceneRefs((prev) => normalizeRefSlots((prev || []).map((row) => (
        ok(row && row.path) ? row : { path: '', pin: '' }
      )), 2))
      setDrafts((prev) => {
        let changed = false
        const fixBucket = (bucketName) => {
          if (!prev[bucketName]) return prev[bucketName]
          let bucketChanged = false
          const shots = (prev[bucketName].shots || []).map((shot) => {
            const copy = Object.assign({}, shot)
            for (const key of ['first', 'last']) {
              if (copy[key] && !ok(copy[key])) { copy[key] = ''; bucketChanged = true }
            }
            for (const key of REFERENCE_SLOT_KEYS) {
              if (copy[key] && !ok(copy[key])) { copy[key] = ''; bucketChanged = true }
            }
            for (const key of AUDIO_SLOT_KEYS) {
              if (copy[key] && !ok(copy[key])) { copy[key] = ''; bucketChanged = true }
            }
            return copy
          })
          if (!bucketChanged) return prev[bucketName]
          changed = true
          return Object.assign({}, prev[bucketName], { shots })
        }
        const next = Object.assign({}, prev, { fl: fixBucket('fl'), ref: fixBucket('ref') })
        return changed ? next : prev
      })
    }).catch(() => undefined)
    return () => { alive = false }
  }, [])
  const patch = (part) => setForm((prev) => Object.assign({}, prev, part))
  const patchShot = (id, part) => setForm((prev) => Object.assign({}, prev, {
    shots: prev.shots.map((shot) => (shot.id === id ? Object.assign({}, shot, part) : shot)),
  }))
  const addShot = () => setForm((prev) => {
    const last = prev.shots[prev.shots.length - 1]
    const defaultAudio = bucket === 'fl' ? 'generate' : 'auto'
    return Object.assign({}, prev, {
      shots: prev.shots.concat([Object.assign(newShot(defaultAudio), {
        seconds: last ? last.seconds : 15,
        seed: last ? last.seed : '',
        ratio: last ? last.ratio : AUTO_ASPECT,
        mp: last ? last.mp : 1,
        audio: last
          ? (bucket === 'fl' && last.audio === 'auto' ? 'generate' : last.audio)
          : defaultAudio,
      })]),
    })
  })
  const clearDimsKey = (key, expectedFile) => {
    setDims((prev) => clearSlotDims(prev, key, expectedFile))
  }
  React.useEffect(() => {
    const ids = new Set()
    for (const group of ['fl', 'ref']) {
      const list = drafts && drafts[group] && Array.isArray(drafts[group].shots) ? drafts[group].shots : []
      for (const s of list) {
        if (s && s.id) ids.add(s.id)
      }
    }
    liveShotIdsRef.current = ids
  }, [drafts])

  const removeShot = (id) => {
    if (form.shots.length <= 1) return
    if (slot && slot.shotId === id) setSlot(null)
    setDims((prev) => clearShotDims(prev, id))
    setPromptFeedbackByShot((prev) => {
      if (!prev || !prev[id]) return prev
      const next = Object.assign({}, prev)
      delete next[id]
      return next
    })
    setForm((prev) => (prev.shots.length <= 1
      ? prev
      : Object.assign({}, prev, { shots: prev.shots.filter((shot) => shot.id !== id) })))
  }

  const framesFor = (shot) => (shot.manual
    ? snapFrameCount(Number(shot.framesText) || framesForSeconds(shot.seconds))
    : framesForSeconds(shot.seconds))
  // Resolve the media source that "auto" follows: keyframes first, then
  // optional FL2VA refs; Ref2VA walks the reference slots in order; long
  // video only has the optional clip-1 first frame. Images report dimensions
  // from their <img> load; reference videos from the /clip-meta probe.
  const autoAspectFor = (shot, mode) => {
    if (mode === 'long') {
      const path = longForm.first
      if (!path) return null
      const parsed = parseDimsText(getSlotDims(dims, 'long:first', path))
      return {
        field: 'first',
        path,
        w: parsed ? parsed.w : 0,
        h: parsed ? parsed.h : 0,
      }
    }
    const fields = mode === 'ref'
      ? REFERENCE_SLOT_KEYS
      : ['first', 'last'].concat(REFERENCE_SLOT_KEYS)
    return firstAutoAspectSource(shot, fields, (field, file) => (
      isVideoPath(file)
        ? (videoDims[file] || null)
        : parseDimsText(getSlotDims(dims, shot.id + ':' + field, file))
    ))
  }
  const sizeFor = (shot, mode) => {
    if (shot.manual) {
      const manual = normalizeSize(shot.sizeText)
      if (manual) return manual
    }
    const autoSource = shot.ratio === AUTO_ASPECT ? autoAspectFor(shot, mode) : null
    const solved = solveSize(resolveAspectParts(shot.ratio, autoSource, [9, 16]), shot.mp)
    return solved.w + 'x' + solved.h
  }
  const mpFor = (shot, mode) => {
    const [w, hh] = sizeFor(shot, mode).split('x').map(Number)
    return ((w * hh) / 1048576).toFixed(2)
  }
  // One measured point: 362 frames at 736x1312 took 606 s on this machine.
  // Scaled by frame count and pixel area, with a floor for fixed overheads.
  const estimate = (shot, mode) => {
    const [w, hh] = sizeFor(shot, mode).split('x').map(Number)
    const mp = (w * hh) / 1048576
    const seconds = Math.max(20, Math.round(framesFor(shot) * 1.674 * (mp / 0.9216)))
    return seconds < 120 ? seconds + ' 秒' : (Math.round(seconds / 30) / 2).toFixed(1) + ' 分钟'
  }

  // Selecting another sidebar entry unmounts this panel, so the draft has to
  // live outside React or the image paths vanish on every round trip.
  React.useEffect(() => {
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ version: 4, tab, tabs: drafts }))
    } catch { /* quota */ }
  }, [drafts, tab])

  // Ctrl+V on the long-video tab drops a screenshot into segment 1's first
  // frame (the same affordance the keyframe/remake/scene slots have).
  React.useEffect(() => {
    if (tab !== 'feature') return undefined
    const onPaste = (event) => {
      if (!workbenchOwnsPaste(event)) return
      const items = event.clipboardData && event.clipboardData.items
        ? Array.from(event.clipboardData.items)
        : []
      const image = items.find((entry) => entry.type && entry.type.indexOf('image/') === 0)
      if (!image) return
      const file = image.getAsFile()
      if (!file) return
      const name = file.name || ('paste-' + Date.now() + '.png')
      fetch(API + '/upload?name=' + encodeURIComponent(name), {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'image/png' },
        body: file,
      })
        .then((response) => response.json())
        .then((payload) => {
          if (!payload || !payload.path) return
          setLongForm((prev) => Object.assign({}, prev, { first: payload.path }))
          flash('已粘贴为第 1 段首帧', c.ok)
        })
        .catch(() => undefined)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [tab])

  const refresh = React.useCallback(async () => {
    try {
      const next = await call('GET', '/state')
      reportFullState(next)
      setState(next)
    } catch (error) {
      flash(String(error.message || error), c.error)
    }
  }, [])

  const upscaleDoneCount = state && Array.isArray(state.upscales)
    ? state.upscales.filter((row) => row && row.status === 'done').length
    : 0
  React.useEffect(() => {
    // The SSE frame only carries engine/job progress, not the output list;
    // refresh when entering the tab and whenever a new upscale finishes.
    if (tab !== 'upscale') return undefined
    refresh()
    let alive = true
    loadAllImagesForUpscale()
      .then((rows) => { if (alive) setUpscaleLibraryImages(rows) })
      .catch(() => { if (alive) setUpscaleLibraryImages((prev) => prev || []) })
    return () => { alive = false }
  }, [tab, upscaleDoneCount, refresh])

  const stateRef = React.useRef(null)
  React.useEffect(() => { stateRef.current = state }, [state])

  React.useEffect(() => {
    // One fetch for the full picture, then subscribe to the shared EventSource
    // owned by status-store so leaving the panel never duplicates streams.
    refresh()
    let fallback = null
    if (typeof window.EventSource !== 'function') {
      fallback = setInterval(refresh, 10000)
      return () => clearInterval(fallback)
    }
    const offFrame = subscribeFrame((frame) => {
      setState((prev) => {
        if (!prev) return prev
        const known = new Map((prev.jobs || []).map((job) => [job.id, job]))
        const jobs = (frame.jobs || []).map((job) => Object.assign({}, known.get(job.id) || {}, job))
        return Object.assign({}, prev, {
          engine: Object.assign({}, prev.engine, frame.engine || {}),
          jobs,
          imageBusy: Boolean(frame.imageBusy),
          imageTools: frame.imageTools || prev.imageTools,
          sys: frame.sys || prev.sys,
          // Without this the upscale list only refreshed on a full /state,
          // so a running job looked frozen at "排队中".
          upscales: Array.isArray(frame.upscales) ? frame.upscales : prev.upscales,
          longFilm: frame.longFilm || prev.longFilm,
        })
      })
    })
    const syncFallback = (connected) => {
      if (connected) {
        if (fallback) { clearInterval(fallback); fallback = null }
      } else if (!fallback) {
        fallback = setInterval(refresh, 15000)
      }
    }
    const offStream = subscribeStreamState(syncFallback)
    if (!getStreamHealth().connected && getStreamHealth().reconnectErrors > 0) {
      syncFallback(false)
    }
    return () => {
      offFrame()
      offStream()
      if (fallback) clearInterval(fallback)
    }
  }, [refresh])

  const run = async (fn, opts) => {
    setBusy(true)
    try { await fn() } catch (error) {
      const payload = error && error.payload
      if (payload && payload.code === 'MODEL_CONFIG_INVALID') {
        setPreflight({
          pageId: payload.pageId || '',
          versionId: payload.versionId || '',
          details: payload.details || {},
          message: payload.error || String(error.message || error),
        })
      } else {
        const at = new Date().toLocaleTimeString()
        const text = at + ' · ' + translateString(String(error.message || error), false)
        if (opts && opts.suppressErrorToast) logClientError(text)
        else flash(text, c.error)
      }
    } finally {
      setBusy(false)
      refresh()
    }
  }
  const toggleImageTools = () => run(async () => {
    const enabled = Boolean(state && state.imageTools && state.imageTools.enabled)
    const out = await call('POST', '/image-tools', { enabled: !enabled })
    const nextInfo = out && out.imageTools ? out.imageTools : null
    if (nextInfo) {
      setState((prev) => prev ? Object.assign({}, prev, { imageTools: nextInfo }) : prev)
    }
    if (!enabled && nextInfo && nextInfo.enabled && nextInfo.partial) {
      const readyPages = Array.isArray(nextInfo.readyPages) ? nextInfo.readyPages : []
      const hasText = readyPages.includes('image')
      const activeLabel = uiLang === 'en'
        ? (hasText ? 'text to image' : 'image edit')
        : (hasText ? '文生图' : '图生图')
      const missingLabel = uiLang === 'en'
        ? (hasText ? 'image edit' : 'text to image')
        : (hasText ? '图生图' : '文生图')
      const detail = String(nextInfo.errorDetail || nextInfo.error || '')
      flash(uiLang === 'en'
        ? ('Enabled ' + activeLabel + '; ' + missingLabel + ' is not ready yet' + (detail ? ': ' + detail : '.'))
        : ('已开启' + activeLabel + '；' + missingLabel + '暂不可用' + (detail ? '：' + detail : '')), c.warn)
      return
    }
    if (!enabled && nextInfo && nextInfo.error) {
      flash(String(nextInfo.errorDetail || nextInfo.error), c.error)
      return
    }
    flash(uiLang === 'en'
      ? (enabled ? 'Disabled DSH local image generation / editing.' : 'Enabled DSH local image generation / editing.')
      : (enabled ? '已关闭 DSH 本地生图 / 改图能力' : '已开启 DSH 本地生图 / 改图能力'), c.ok)
  })
  const dismissImageToolsIssue = async () => {
    try {
      const out = await call('POST', '/image-tools', { dismiss: true })
      if (out && out.imageTools) {
        setState((prev) => prev ? Object.assign({}, prev, { imageTools: out.imageTools }) : prev)
      }
    } catch (error) {
      flash(String((error && error.message) || error), c.error)
    }
  }
  const openModelEditor = (pageId, versionId, options) => {
    const opts = options || {}
    setVersionManager(null)
    setModelConfigHome(false)
    setModelEditor({
      pageId: pageId || 'fl',
      versionId: versionId || '',
      newKind: opts.newKind || '',
      startNew: Boolean(opts.startNew),
      returnHome: Boolean(opts.returnHome),
      stamp: Date.now() + Math.random(),
    })
  }
  const openModelHome = () => {
    setVersionManager(null)
    setModelEditor(null)
    setModelConfigHome(true)
  }
  const openVersionManager = (pageId) => setVersionManager({ pageId })
  const activateModelVersion = (pageId, versionId) => run(async () => {
    await call('POST', '/model-config/active', { page: pageId, versionId })
    flash('已切换模型版本，生成时会自动应用', c.ok)
  })
  const duplicateModelVersion = (pageId, versionId) => run(async () => {
    await call('POST', '/model-config/duplicate', { page: pageId, versionId })
    flash('已复制模型版本', c.ok)
  })
  const deleteModelVersion = (pageId, versionId) => run(async () => {
    await call('POST', '/model-config/delete', { page: pageId, versionId })
    flash('已删除模型版本', c.ok)
  })
  const ensureEngineForPage = async (pageId, versionId) => {
    const body = { page: pageId }
    if (versionId) body.versionId = versionId
    await call('POST', '/engine/ensure', body)
  }
  const switchCurrentEngine = (pageId) => run(async () => {
    await ensureEngineForPage(pageId)
    flash('引擎已切换到当前模型版本', c.ok)
  })

  // Switching the pipeline means switching the checkpoint, which only a
  // restart can do; one call does both.
  const [switching, setSwitching] = React.useState(false)
  const switchPipeline = (presetPath) => run(async () => {
    setSwitching(true)
    try {
      const out = await call('POST', '/switch', { preset: presetPath })
      if (out && out.error) throw new Error(out.error)
      flash('引擎启动成功', c.ok)
    } finally {
      setSwitching(false)
    }
  })

  // 预设配置：读取固定预设 → 表单 → 写回。
  const closePresetForm = () => {
    const dirty = Boolean(presetForm && presetForm.dirty)
      || String(presetTextEncoder).trim() !== String(presetTextEncoderBase.current).trim()
      || Object.values(presetDrafts.current).some((draft) => draft && draft.dirty
        && (!presetForm || draft.target !== presetForm.target))
    if (dirty) setPresetCloseOpen(true)
    else setPresetForm(null)
  }

  const openPresetForm = (target) => run(async () => {
    const opening = !presetForm
    if (presetForm) {
      if (presetForm.target && presetForm.target !== target) {
        presetDrafts.current[presetForm.target] = Object.assign({}, presetForm, { saving: false, error: '' })
      }
    } else {
      presetDrafts.current = {}
    }
    const cached = presetDrafts.current[target]
    if (cached) {
      setPresetForm(Object.assign({}, cached, { saving: false, error: '' }))
      return
    }
    const data = await call('GET', '/preset-config?target=' + encodeURIComponent(target))
    if (opening) {
      const encoder = String(data.textEncoder || '')
      presetTextEncoderBase.current = encoder
      setPresetTextEncoder(encoder)
    }
    const keys = data.keys || {}
    const form = {
      target: data.target, label: data.label, file: data.file, exists: data.exists,
      fixed: data.fixed, models: data.models || [], loras: data.loras || [],
      checkpoint: keys.checkpoint || '', manualPath: '',
      lora: data.loraFile || 'none',
      loraStrength: data.loraStrength || '1.0', sampler: keys.sampler || '',
      cfg: keys.cfg || '', knots: keys.knots || '', spark: (keys.spark || 'on') !== 'off',
      saving: false, error: '', dirty: false,
    }
    presetDrafts.current[target] = form
    setPresetForm(form)
  })

  const savePresetForm = () => {
    const form = presetForm
    if (!form) return
    const encoderValue = String(presetTextEncoder).trim()
    const encoderChanged = encoderValue !== String(presetTextEncoderBase.current).trim()
    const valid = (item) => Boolean(item && (item.checkpoint || String(item.manualPath || '').trim()))
    // One "保存" saves every tab that was edited in this session, not just
    // the one currently on screen.
    const pending = new Map()
    for (const [key, draft] of Object.entries(presetDrafts.current)) {
      if (draft && draft.dirty) pending.set(draft.target || key, Object.assign({}, draft, { target: draft.target || key }))
    }
    if (form.dirty || valid(form)) pending.set(form.target, form)
    const order = ['fl', 'ref', 'remake', 'scene']
    const forms = [...pending.values()].sort((a, b) => {
      const ia = order.indexOf(a.target)
      const ib = order.indexOf(b.target)
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
    })
    if (!forms.length && !encoderChanged) {
      flash('没有需要保存的改动', c.warn)
      return
    }
    run(async () => {
      setPresetForm(Object.assign({}, form, { saving: true, error: '' }))
      try {
        const saved = []
        for (const item of forms) {
          const body = {
            target: item.target,
            checkpoint: String(item.manualPath || '').trim() || item.checkpoint,
          }
          if (!item.fixed) {
            body.lora = item.lora
            body.loraStrength = Number(item.loraStrength)
            body.sampler = item.sampler
            body.cfg = item.cfg
            body.knots = item.knots
            body.spark = item.spark
          }
          try {
            const out = await call('POST', '/preset-save', body)
            saved.push(String(out.file || '').split(/[\\/]/).pop())
          } catch (error) {
            throw new Error((item.label || item.target) + '：' + String(error.message || error))
          }
        }
        if (encoderChanged) {
          await call('POST', '/settings', { textEncoder: encoderValue })
          presetTextEncoderBase.current = encoderValue
          setPresetTextEncoder(encoderValue)
        }
        const bits = []
        if (saved.length) bits.push('已保存：' + saved.join('、'))
        if (encoderChanged) bits.push('文本编码器已更新')
        flash(bits.join('；'), c.ok)
        presetDrafts.current = {}
        setPresetForm(null)
      } catch (error) {
        setPresetForm(Object.assign({}, form, { saving: false, error: String(error.message || error) }))
      }
    })
  }

  const DEFAULT_ENGINE_OPTS = {
    ramBudget: '', qkvChunk: '', preloadCodecs: '', refinerResidency: '',
    cudaGraph: '', strictFastpath: '', swigluQuant: '', sparkReblockReuse: '',
    quantText: 'auto', quantDit: '', quantAttn: '', quantAttnDense: '',
    quantAttnSparse: '', quantVaeVideoEnc: '', quantVaeVideoDec: '',
    videoCodec: '', crf: '', pixFmt: '', videoPreset: '', metadata: '',
    imageOutputFormat: 'png', previewMode: '', extraArgs: '',
  }
  const openSettings = () => run(async () => {
    const info = await call('GET', '/settings')
    const s = (info && info.settings) || {}
    const eff = (info && info.effective) || {}
    setSettingsForm({
      exe: s.exe || '',
      modelsDir: s.modelsDir || '',
      comfyDir: s.comfyDir || '',
      port: String(s.port || eff.configuredPort || 8765),
      activePort: eff.port || 8765,
      engineRunning: Boolean(eff.engineRunning),
      idleFreeMin: String(s.idleFreeMin ?? 10),
      idleStopMin: String(s.idleStopMin ?? 60),
      vramBudget: s.vramBudget || 'auto',
      gpuLimit: String(s.gpuLimit ?? 100),
      engineOptions: Object.assign({}, DEFAULT_ENGINE_OPTS, s.engineOptions || {}),
      extraArgsWarnings: Array.isArray(info && info.extraArgsWarnings) ? info.extraArgsWarnings : [],
      gpu: info && info.gpu ? info.gpu : null,
      quantWarnings: Array.isArray(info && info.quantWarnings) ? info.quantWarnings : [],
      saving: false, error: '',
    })
  })

  const persistSettings = (form) => {
    run(async () => {
      setSettingsForm(Object.assign({}, form, { saving: true, error: '' }))
      try {
        const out = await call('POST', '/settings', {
          exe: form.exe,
          modelsDir: form.modelsDir,
          comfyDir: form.comfyDir,
          port: form.port,
          idleFreeMin: form.idleFreeMin,
          idleStopMin: form.idleStopMin,
          vramBudget: form.vramBudget,
          gpuLimit: Number(form.gpuLimit),
          engineOptions: form.engineOptions,
        })
        setUpdateInfo(null)
        if (out && out.extraArgsWarnings && out.extraArgsWarnings.length) {
          flash(uiLang === 'en'
            ? (out.restartRequired ? 'Saved with warnings; restart engine to apply' : 'Saved with warnings')
            : (out.restartRequired ? '已保存（存在参数冲突提示），重启引擎后生效' : '已保存（存在参数冲突提示）'), c.warn)
        } else {
          flash(uiLang === 'en'
            ? (out && out.restartRequired ? 'Engine settings saved; restart engine to apply' : 'Engine settings saved')
            : (out && out.restartRequired ? '引擎设置已保存，重启引擎后生效' : '引擎设置已保存'), out && out.restartRequired ? c.warn : c.ok)
        }
        setSettingsForm(null)
        refresh()
      } catch (error) {
        setSettingsForm(Object.assign({}, form, { saving: false, error: String(error.message || error) }))
      }
    })
  }
  const saveSettings = () => {
    const form = settingsForm
    if (!form) return
    persistSettings(form)
  }

  const suggestLlmRoute = (source) => {
    let candidate = String(source || '').trim()
    if (!candidate) return ''
    if (/^https?:\/\//i.test(candidate)) {
      try {
        const host = new URL(candidate).hostname.toLowerCase()
        candidate = host.replace(/^api\./, '').replace(/\.(com|cn|io|ai|net|org|dev|app|co|local)$/i, '')
      } catch { /* ignore */ }
    }
    let slug = candidate.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-')
    if (!slug) return ''
    if (!/^[a-z]/.test(slug)) slug = 'custom-' + slug
    return slug.slice(0, 48).replace(/-+$/g, '')
  }

  const nextLlmRowKey = () => {
    const key = 'llm-row-' + llmRowSeqRef.current
    llmRowSeqRef.current += 1
    return key
  }

  const emptyProviderDraft = () => ({
    editing: false,
    isCatalog: false,
    baseURLDirty: false,
    route: '',
    routeTouched: false,
    displayName: '',
    api: 'openai-completions',
    baseURL: '',
    apiKey: '',
    clearKey: false,
    apiKeyEnv: '',
    apiKeyConfigured: false,
    models: [],
    discovered: [],
    discoverFilter: '',
    discovering: false,
    setAsActive: true,
    saving: false,
    error: '',
  })

  const syncHostLlmState = (snapshot) => {
    if (!snapshot) return
    const sel = snapshot.selection ? snapshot.selection : { mode: 'default', provider: '', model: '' }
    setState((curr) => curr && Object.assign({}, curr, {
      engine: Object.assign({}, curr.engine, {
        model: snapshot.active || null,
        llmConfig: sel,
      }),
    }))
  }

  const nextLlmModalFromSnapshot = (prev, snapshot, extra) => {
    if (!prev) return prev
    const sel = snapshot && snapshot.selection ? snapshot.selection : { mode: 'default', provider: '', model: '' }
    const active = snapshot && snapshot.active ? snapshot.active : null
    const providers = snapshot && Array.isArray(snapshot.providers) ? snapshot.providers : []
    const ntrAgents = snapshot && Array.isArray(snapshot.ntrAgents) ? snapshot.ntrAgents : []
    const pickedProvider = sel.mode === 'dsh' && sel.provider
      ? sel.provider
      : (prev.provider && providers.some((p) => p.id === prev.provider)
        ? prev.provider
        : (providers[0] ? providers[0].id : ''))
    const providerObj = providers.find((p) => p.id === pickedProvider)
    const providerModels = providerObj && Array.isArray(providerObj.models) ? providerObj.models : []
    const pickedModel = sel.mode === 'dsh' && sel.provider === pickedProvider && sel.model
      ? sel.model
      : (prev.provider === pickedProvider && providerModels.some((m) => m.id === prev.model)
        ? prev.model
        : (providerModels[0] ? providerModels[0].id : ''))
    const pickedDshEffort = sel.mode === 'dsh' && sel.provider === pickedProvider && sel.model === pickedModel
      ? (sel.reasoningEffort || '')
      : (prev.provider === pickedProvider && prev.model === pickedModel ? (prev.dshEffort || '') : '')
    const pickedNtrAgent = sel.mode === 'ntr' && sel.provider
      ? sel.provider
      : (prev.ntrAgent && ntrAgents.some((a) => a.id === prev.ntrAgent)
        ? prev.ntrAgent
        : (ntrAgents[0] ? ntrAgents[0].id : ''))
    const pickedNtrModel = sel.mode === 'ntr' && sel.provider === pickedNtrAgent
      ? (sel.model || '')
      : (prev.ntrAgent === pickedNtrAgent ? (prev.ntrModel || '') : '')
    const pickedNtrEffort = sel.mode === 'ntr' && sel.provider === pickedNtrAgent && (sel.model || '') === pickedNtrModel
      ? (sel.reasoningEffort || '')
      : (prev.ntrAgent === pickedNtrAgent && (prev.ntrModel || '') === pickedNtrModel ? (prev.ntrEffort || '') : '')
    const nextProvider = extra && extra.keepDraft ? prev.provider : pickedProvider
    const nextModel = extra && extra.keepDraft ? prev.model : pickedModel
    const nextModelKey = nextProvider && nextModel ? (nextProvider + '\0' + nextModel) : ''
    const nextModelObj = (providers.find((p) => p.id === nextProvider) || { models: [] }).models.find((m) => m.id === nextModel) || null
    const keepPrevReasoning = Boolean(extra && extra.keepDraft && prev.dshModelReasoningKey === nextModelKey && prev.dshModelReasoning !== null)
    const reuseActiveReasoning = !extra?.keepDraft
      && active && active.source !== 'ntr'
      && active.provider === nextProvider && active.model === nextModel
      && snapshot && snapshot.activeReasoning !== undefined && snapshot.activeReasoning !== null
    const hasSeededReasoning = Boolean(keepPrevReasoning || reuseActiveReasoning || (nextModelObj && nextModelObj.reasoning))
    const seededReasoning = keepPrevReasoning
      ? prev.dshModelReasoning
      : (reuseActiveReasoning
        ? snapshot.activeReasoning
        : (nextModelObj && nextModelObj.reasoning ? nextModelObj.reasoning : null))
    if (!keepPrevReasoning) {
      llmModelInfoSeqRef.current += 1
    }
    return Object.assign({}, prev, {
      loading: false,
      snapshot,
      mode: extra && extra.keepDraft ? prev.mode : sel.mode,
      provider: nextProvider,
      model: nextModel,
      dshEffort: extra && extra.keepDraft ? (prev.dshEffort || '') : pickedDshEffort,
      ntrAgent: extra && extra.keepDraft ? prev.ntrAgent : pickedNtrAgent,
      ntrModel: extra && extra.keepDraft ? prev.ntrModel : pickedNtrModel,
      ntrEffort: extra && extra.keepDraft ? (prev.ntrEffort || '') : pickedNtrEffort,
      dshModelReasoning: hasSeededReasoning ? seededReasoning : null,
      dshModelReasoningKey: hasSeededReasoning ? nextModelKey : '',
      dshModelReasoningLoading: false,
      error: extra && extra.keepError ? prev.error : '',
    }, extra && extra.patch ? extra.patch : {})
  }

  const closeLlmModal = () => {
    llmModalSessionRef.current += 1
    llmReqSeqRef.current += 1
    llmModelInfoSeqRef.current += 1
    setLlmDeleteConfirm(null)
    setLlmModal(null)
  }

  const loadLlmModalData = async (sessionId, options) => {
    const reqSeq = llmReqSeqRef.current + 1
    llmReqSeqRef.current = reqSeq
    setLlmModal((prev) => prev && prev.sessionId === sessionId ? Object.assign({}, prev, { loading: true, error: '' }) : prev)
    try {
      const snapshot = await call('GET', '/llm-config')
      if (llmModalSessionRef.current !== sessionId || llmReqSeqRef.current !== reqSeq) return
      syncHostLlmState(snapshot)
      setLlmModal((prev) => prev && prev.sessionId === sessionId
        ? nextLlmModalFromSnapshot(prev, snapshot, options)
        : prev)
    } catch (error) {
      if (llmModalSessionRef.current !== sessionId || llmReqSeqRef.current !== reqSeq) return
      setLlmModal((prev) => prev && prev.sessionId === sessionId ? Object.assign({}, prev, {
        loading: false,
        error: String(error && error.message || error),
      }) : prev)
    }
  }

  const openLlmModal = (initialTab) => {
    const sessionId = llmModalSessionRef.current + 1
    llmModalSessionRef.current = sessionId
    setLlmDeleteConfirm(null)
    const draft = {
      sessionId,
      tab: initialTab || 'select',
      loading: true,
      saving: false,
      error: '',
      notice: '',
      snapshot: null,
      mode: 'default',
      provider: '',
      model: '',
      dshEffort: '',
      ntrAgent: '',
      ntrModel: '',
      ntrEffort: '',
      dshModelReasoning: null,
      dshModelReasoningKey: '',
      dshModelReasoningLoading: false,
      providerDraft: emptyProviderDraft(),
    }
    setLlmModal(draft)
    void loadLlmModalData(sessionId)
  }
  mobileMenuActionsRef.current = { openLlmModal, setWorkbenchSettingsOpen, setHelpModal, setClearOpen }

  const llmModalSessionId = llmModal ? llmModal.sessionId : 0
  const llmModalTab = llmModal ? llmModal.tab : ''
  const llmModalMode = llmModal ? llmModal.mode : ''
  const llmModalHasSnap = Boolean(llmModal && llmModal.snapshot)
  const llmModalDshProvider = llmModal ? (llmModal.provider || '') : ''
  const llmModalDshModel = llmModal ? (llmModal.model || '') : ''
  const llmModalReasoningKey = llmModal ? (llmModal.dshModelReasoningKey || '') : ''
  React.useEffect(() => {
    if (!llmModalSessionId || !llmModalHasSnap || llmModalTab !== 'select' || llmModalMode !== 'dsh') return
    if (!llmModalDshProvider || !llmModalDshModel) return
    const targetKey = llmModalDshProvider + '\0' + llmModalDshModel
    if (llmModalReasoningKey === targetKey) return
    const reqSeq = llmModelInfoSeqRef.current + 1
    llmModelInfoSeqRef.current = reqSeq
    setLlmModal((prev) => prev && prev.sessionId === llmModalSessionId
      && prev.provider === llmModalDshProvider && prev.model === llmModalDshModel
      ? Object.assign({}, prev, { dshModelReasoningLoading: true, dshModelReasoningKey: targetKey, dshModelReasoning: null })
      : prev)
    call('GET', '/llm-model-info?provider=' + encodeURIComponent(llmModalDshProvider) + '&model=' + encodeURIComponent(llmModalDshModel))
      .then((info) => {
        if (llmModalSessionRef.current !== llmModalSessionId || llmModelInfoSeqRef.current !== reqSeq) return
        setLlmModal((prev) => prev && prev.sessionId === llmModalSessionId
          && prev.provider === llmModalDshProvider && prev.model === llmModalDshModel
          ? Object.assign({}, prev, {
            dshModelReasoning: info && info.reasoning ? info.reasoning : null,
            dshModelReasoningKey: targetKey,
            dshModelReasoningLoading: false,
          })
          : prev)
      })
      .catch(() => {
        if (llmModalSessionRef.current !== llmModalSessionId || llmModelInfoSeqRef.current !== reqSeq) return
        setLlmModal((prev) => prev && prev.sessionId === llmModalSessionId
          && prev.provider === llmModalDshProvider && prev.model === llmModalDshModel
          ? Object.assign({}, prev, {
            dshModelReasoning: null,
            dshModelReasoningKey: targetKey,
            dshModelReasoningLoading: false,
          })
          : prev)
      })
  }, [llmModalSessionId, llmModalHasSnap, llmModalTab, llmModalMode, llmModalDshProvider, llmModalDshModel, llmModalReasoningKey])

  const saveLlmSelection = async () => {
    const current = llmModal
    if (!current) return
    const sessionId = current.sessionId
    const payload = current.mode === 'dsh'
      ? {
        mode: 'dsh',
        provider: current.provider,
        model: current.model,
        reasoningEffort: current.dshEffort || '',
        language: uiLang,
      }
      : (current.mode === 'ntr'
        ? {
          mode: 'ntr',
          provider: current.ntrAgent,
          model: current.ntrModel || '',
          reasoningEffort: current.ntrEffort || '',
          language: uiLang,
        }
        : { mode: 'default', language: uiLang })
    setLlmModal((prev) => prev && prev.sessionId === sessionId ? Object.assign({}, prev, { saving: true, error: '', notice: '' }) : prev)
    try {
      const snapshot = await call('POST', '/llm-config', payload)
      syncHostLlmState(snapshot)
      if (llmModalSessionRef.current !== sessionId) return
      setLlmModal((prev) => prev && prev.sessionId === sessionId ? null : prev)
      setLlmDeleteConfirm(null)
      const effortSuffix = payload.reasoningEffort ? ' · ' + payload.reasoningEffort : ''
      flash(
        payload.mode === 'dsh'
          ? (uiLang === 'en' ? 'Switched Tela LLM: ' : '已切换 Tela 对话模型：') + payload.provider + '/' + payload.model + effortSuffix
          : (payload.mode === 'ntr'
            ? (uiLang === 'en' ? 'Switched Tela LLM to NTR ACP: ' : '已切换至 NTR ACP 智能体：') + payload.provider + (payload.model ? '/' + payload.model : '') + effortSuffix
            : (uiLang === 'en' ? 'Reverted to following DSH default model' : '已恢复跟随 DSH 默认对话模型')),
        c.ok,
      )
    } catch (error) {
      if (llmModalSessionRef.current !== sessionId) return
      setLlmModal((prev) => prev && prev.sessionId === sessionId ? Object.assign({}, prev, {
        saving: false,
        error: String(error && error.message || error),
      }) : prev)
    }
  }

  const updateProviderDraft = (patch, sessionId) => {
    setLlmModal((prev) => {
      if (!prev) return prev
      if (sessionId !== undefined && prev.sessionId !== sessionId) return prev
      return Object.assign({}, prev, {
        providerDraft: Object.assign({}, prev.providerDraft, patch),
      })
    })
  }

  const discoverCustomModels = async () => {
    const current = llmModal
    if (!current) return
    const sessionId = current.sessionId
    const draft = current.providerDraft
    updateProviderDraft({ discovering: true, error: '' }, sessionId)
    try {
      const reqBody = {
        api: draft.api || 'openai-completions',
        baseURL: String(draft.baseURL || '').trim(),
        language: uiLang,
      }
      if (draft.editing && draft.route && !draft.isCatalog && !draft.baseURLDirty) {
        reqBody.provider = draft.route
      }
      if (String(draft.apiKey || '').trim()) reqBody.apiKey = String(draft.apiKey).trim()
      const out = await call('POST', '/llm-config/discover', reqBody)
      if (llmModalSessionRef.current !== sessionId) return
      const list = out && Array.isArray(out.models) ? out.models : []
      updateProviderDraft({
        discovering: false,
        discovered: list,
        error: list.length ? '' : (uiLang === 'en' ? 'No models returned by endpoint. Add model IDs manually.' : '接口没有返回可用模型，请手动添加模型 ID'),
      }, sessionId)
    } catch (error) {
      if (llmModalSessionRef.current !== sessionId) return
      updateProviderDraft({
        discovering: false,
        error: String(error && error.message || error),
      }, sessionId)
    }
  }

  const saveCustomProvider = async () => {
    const current = llmModal
    if (!current) return
    const sessionId = current.sessionId
    const draft = current.providerDraft
    updateProviderDraft({ saving: true, error: '' }, sessionId)
    try {
      const body = {
        editing: Boolean(draft.editing),
        route: String(draft.route || '').trim(),
        displayName: String(draft.displayName || '').trim(),
        api: draft.api || 'openai-completions',
        baseURL: String(draft.baseURL || '').trim(),
        apiKey: String(draft.apiKey || '').trim(),
        clearKey: Boolean(draft.clearKey),
        language: uiLang,
        models: (draft.models || []).map((m) => {
          const entry = {
            id: String(m.id || '').trim(),
            name: String(m.name || '').trim(),
            vision: Boolean(m.vision),
          }
          if (m.contextWindow !== undefined && m.contextWindow !== null && String(m.contextWindow).trim() !== '') {
            entry.contextWindow = m.contextWindow
          }
          if (m.maxTokens !== undefined && m.maxTokens !== null && String(m.maxTokens).trim() !== '') {
            entry.maxTokens = m.maxTokens
          }
          return entry
        }),
        setAsActive: Boolean(draft.setAsActive),
      }
      const out = await call('POST', '/llm-config/provider', body)
      const snap = out && out.snapshot ? out.snapshot : null
      // Invalidate any older in-flight GET /llm-config response.
      llmReqSeqRef.current += 1
      if (snap) syncHostLlmState(snap)
      if (llmModalSessionRef.current !== sessionId) return
      const warnParts = []
      if (out && out.keyCleared === false && out.keyError) {
        warnParts.push((uiLang === 'en' ? 'key unset warning: ' : '密钥清除提示：') + out.keyError)
      }
      if (body.setAsActive && out && out.activated === false && out.activationError) {
        warnParts.push(out.activationError)
      }
      const noticeText = (uiLang === 'en'
        ? (draft.editing ? 'Updated provider "' : 'Added provider "') + out.route + '" in DSH'
          + (out.activated ? ' and set as active Tela LLM.' : '.')
        : (draft.editing ? '已更新提供方「' : '已添加提供方「') + out.route + '」到 DSH'
          + (out.activated ? '，并已设为当前 Tela 对话模型。' : '。'))
        + (warnParts.length ? ' ' + warnParts.join(' ') : '')
      setLlmModal((prev) => {
        if (!prev || prev.sessionId !== sessionId) return prev
        const next = snap ? nextLlmModalFromSnapshot(prev, snap, { patch: { notice: '' } }) : Object.assign({}, prev)
        next.providerDraft = emptyProviderDraft()
        next.notice = noticeText
        next.error = warnParts.length ? warnParts.join(' ') : ''
        return next
      })
      flash((uiLang === 'en' ? 'Saved to DSH model settings: ' : '已保存到 DSH 模型配置：') + out.route, warnParts.length ? c.warn : c.ok)
    } catch (error) {
      const payload = error && error.payload ? error.payload : null
      const snap = payload && payload.snapshot ? payload.snapshot : null
      const savedProfile = Boolean(payload && payload.savedProfile)
      if (snap) {
        llmReqSeqRef.current += 1
        syncHostLlmState(snap)
      }
      if (llmModalSessionRef.current !== sessionId) return
      setLlmModal((prev) => {
        if (!prev || prev.sessionId !== sessionId) return prev
        const next = snap ? nextLlmModalFromSnapshot(prev, snap, { keepDraft: true }) : Object.assign({}, prev)
        next.providerDraft = Object.assign({}, prev.providerDraft, {
          saving: false,
          editing: savedProfile ? true : prev.providerDraft.editing,
          apiKeyEnv: savedProfile && payload.apiKeyEnv ? payload.apiKeyEnv : prev.providerDraft.apiKeyEnv,
          apiKeyConfigured: savedProfile ? false : prev.providerDraft.apiKeyConfigured,
          error: String(error && error.message || error),
        })
        return next
      })
    }
  }

  const confirmDeleteCustomProvider = async (route) => {
    const current = llmModal
    const sessionId = current ? current.sessionId : llmModalSessionRef.current
    setLlmDeleteConfirm(null)
    setLlmModal((prev) => prev && prev.sessionId === sessionId ? Object.assign({}, prev, { saving: true, error: '', notice: '' }) : prev)
    try {
      const out = await call('POST', '/llm-config/provider/delete', { route, language: uiLang })
      const snap = out && out.snapshot ? out.snapshot : null
      llmReqSeqRef.current += 1
      if (snap) syncHostLlmState(snap)
      if (llmModalSessionRef.current !== sessionId) return
      setLlmModal((prev) => {
        if (!prev || prev.sessionId !== sessionId) return prev
        const next = snap ? nextLlmModalFromSnapshot(prev, snap, { patch: { saving: false } }) : Object.assign({}, prev, { saving: false })
        if (prev.providerDraft && prev.providerDraft.editing && prev.providerDraft.route === route) {
          next.providerDraft = emptyProviderDraft()
        }
        next.notice = uiLang === 'en'
          ? 'Deleted custom provider "' + route + '"' + (out && out.resetSelection ? '; reverted to DSH default model.' : '.')
          : '已删除自定义提供方「' + route + '」' + (out && out.resetSelection ? '，Tela 已恢复跟随 DSH 默认模型。' : '。')
        return next
      })
      flash((uiLang === 'en' ? 'Deleted provider: ' : '已删除提供方：') + route, c.ok)
    } catch (error) {
      if (llmModalSessionRef.current !== sessionId) return
      setLlmModal((prev) => prev && prev.sessionId === sessionId ? Object.assign({}, prev, {
        saving: false,
        error: String(error && error.message || error),
      }) : prev)
    }
  }

  const installTela = (dir) => run(async () => {
    setInstallingTela(true)
    try {
      const out = await call('POST', '/install-tela', dir ? { dir } : {})
      setUpdateInfo(null)
      flash(
        dir
          ? (uiLang === 'en' ? 'tela installed: v' : 'tela 已安装：v') + (out.version || '?')
          : (uiLang === 'en' ? 'tela updated to v' : 'tela 已更新至 v') + (out.version || '?'),
        c.ok,
      )
      await refresh()
    } finally {
      setInstallingTela(false)
    }
  })

  const pickTela = () => run(async () => {
    const out = await call('POST', '/pick-file', { kind: 'all' })
    if (out && out.path) {
      await call('POST', '/settings', { exe: out.path })
      setUpdateInfo(null)
      flash('已选择 tela.exe', c.ok)
    }
  })

  const cancelInstall = () => run(async () => {
    await call('POST', '/install-tela/cancel', {})
    flash('正在取消安装…', c.warn)
  })

  const installFfmpeg = () => run(async () => {
    await call('POST', '/install-ffmpeg', {})
    flash('ffmpeg 已安装', c.ok)
  })

  const cancelFfmpeg = () => run(async () => {
    await call('POST', '/install-ffmpeg/cancel', {})
    flash('正在取消安装 ffmpeg…', c.warn)
  })

  const clearDraftsNow = () => {
    try {
      window.localStorage.removeItem(DRAFT_KEY)
      window.localStorage.removeItem(REMAKE_KEY)
      window.localStorage.removeItem(SCENE_KEY)
      window.localStorage.removeItem(LONG_KEY)
      window.localStorage.removeItem(IMAGE_KEY)
      window.sessionStorage.removeItem(IMAGE_RESULTS_KEY)
    } catch { /* storage blocked */ }
    const blank = (mode) => ({
      version: 2,
      shots: [newShot(mode === 'fl' ? 'generate' : 'auto')],
    })
    setDrafts({ fl: blank('fl'), ref: blank('ref') })
    setReturnOrigin(null)
    pendingScrollRef.current = null
    tabScrollRef.current = {}
    setSlot(null)
    setRemakeGuide('')
    setRemakeGuideFrames(0)
    setRemakeGuideFps(0)
    setRemakeGuideSeconds(0)
    setRemakeGuideW(0)
    setRemakeGuideH(0)
    setRemakeRefs(normalizeRefSlots([], 4))
    setRemakeActiveRef(null)
    setRemakePinsOpen(false)
    setRemakePrompt('')
    setRemakeIdea('')
    setRemakeSkillNotes('')
    setRemakeAspect('auto')
    setRemakeMP('0.38')
    setRemakeBase('')
    setRemakeBaseAt('0')
    setRemakeBaseFrame(0)
    setRemakeTool(null)
    setRemakeToolResult(null)
    setRemakeUpload(null)
    setSceneGuide('')
    setSceneFrames(0)
    setSceneFps(0)
    setSceneSeconds(0)
    setScenePxW(0)
    setScenePxH(0)
    setSceneRefs(normalizeRefSlots([], 2))
    setSceneActiveRef(null)
    setScenePrompt('')
    setSceneAspect('auto')
    setSceneMP('0.38')
    setSceneUpload(null)
    setImageName('')
    setImageEditName('')
    setImageRedrawName('')
    setImagePrompt('')
    setImageEditPrompt('')
    setImageRedrawPrompt('')
    setImagePromptBusy(false)
    setImagePromptUndo('')
    setImageEditPromptBusy(false)
    setImageEditPromptUndo('')
    setImageRedrawPromptBusy(false)
    setImageRedrawPromptUndo('')
    setImagePromptFeedback({})
    setRemakePromptFeedback(null)
    setLongPromptFeedback(null)
    setPromptFeedbackByShot({})
    setImageAspect('1:1')
    setImageMP('4')
    setImageSeed('-1')
    setImageCount('1')
    setImageEditMP('4')
    setImageEditSeed('-1')
    setImageEditCount('1')
    setImageRedrawSeed('-1')
    setImageRedrawCount('1')
    setImageEditSources(['', ''])
    setImageEditAspect('auto')
    setImageEditDims({})
    setDims({})
    setImageEditActive(null)
    setImageRedrawFocus('')
    setImageRedrawSource('')
    setImageRedrawDenoise('0.65')
    setImageRedrawDims(null)
    setImageRedrawMask('')
    setImageRedrawMaskDims(null)
    setImageRedrawFacefix(false)
    setImageRedrawMaskGrow('0')
    setImageRedrawMaskFeather('0')
    setImageRedrawMaskInvert(false)
    setImageRedrawRefs(['', ''])
    setRedrawMaskOpen(false)
    setImageProgress(null)
    setImageOutcomes({})
    setImageResults([])
    setUpscaleSel({})
    setUpscaleExtra([])
    setSelected({})
    setLongForm(freshLongForm())
    setZoom(null)
    setClearOpen(false)
    const en = uiLang === 'en'
    const clearRecords = (endpoint, payload) => call('POST', endpoint, payload || {})
      .catch((error) => ({ error: String((error && error.message) || error) }))
    Promise.all([
      clearRecords('/upscale/clear'),
      clearRecords('/jobs/clear', { kind: 'remake' }),
    ]).then(([upscale, remake]) => {
      const removed = Number(upscale && upscale.removed) || 0
      const cleared = Number(remake && remake.cleared) || 0
      const parts = [en ? 'Draft cleared; configuration and files untouched' : '草稿已清空，配置和文件没动']
      if (removed) parts.push(en ? 'cleared ' + removed + ' upscale record(s)' : '已清除 ' + removed + ' 条超分任务记录')
      if (cleared) parts.push(en ? 'cleared ' + cleared + ' Person replacement result(s)' : '已清空 ' + cleared + ' 条人物替换结果')
      const failures = []
      if (upscale && upscale.error) failures.push((en ? 'upscale records: ' : '超分任务记录：') + upscale.error)
      if (remake && remake.error) failures.push((en ? 'Person replacement results: ' : '人物替换结果：') + remake.error)
      if (failures.length) {
        flash((en ? 'Draft cleared, but not cleared: ' : '草稿已清空，但没清掉：')
          + failures.join(en ? '; ' : '；'), c.error)
      } else {
        flash(parts.join(en ? ' · ' : '；'), c.ok)
      }
      refresh()
    })
  }

  const softRefresh = () => run(async () => {
    await refresh()
    if (tab === 'outputs') {
      const info = await call('GET', '/outputs?page=' + page + '&size=50')
      setClips(info.outputs || [])
      setPageInfo({ page: info.page || 1, pages: info.pages || 1, total: info.total || 0 })
      if (info.page !== page) setPage(info.page)
    }
    if (tab === 'images') await loadImageLibrary(imagePage)
    if (tab === 'history') setHistoryRefreshTick((tick) => tick + 1)
    flash('已刷新当前数据', c.ok)
  })

  const executePluginReload = async () => {
    if (reloadingPluginRef.current) return
    reloadingPluginRef.current = true
    setReloadConfirmOpen(false)
    setReloadingPlugin(true)
    try {
      await call('POST', '/reload', {})
    } catch { /* still reload UI even if host probe errored */ }
    try {
      window.location.reload()
    } catch {
      reloadingPluginRef.current = false
      setReloadingPlugin(false)
    }
  }

  const requestPluginReload = () => {
    if (reloadingPluginRef.current) return
    const installingNow = Boolean(
      (state && state.engine && state.engine.install && state.engine.install.running)
      || (state && state.engine && state.engine.ffmpegInstall && state.engine.ffmpegInstall.running)
      || (engine && engine.status === 'starting'),
    )
    if (workInProgress || installingNow) {
      setReloadConfirmOpen(true)
      return
    }
    executePluginReload()
  }
  mobileMenuActionsRef.current.softRefresh = softRefresh
  mobileMenuActionsRef.current.requestPluginReload = requestPluginReload

  React.useEffect(() => {
    if (!refreshMenuOpen) {
      shellMenuApi.hide(refreshMenuIdRef.current)
      return undefined
    }
    const close = () => setRefreshMenuOpen(false)
    const node = h('div', {
      ref: refreshMenuElRef,
      id: 'tw-refresh-menu',
      className: 'tw-head-menu',
      role: 'menu',
      'aria-label': uiLang === 'en' ? 'Refresh and reload' : '刷新与重载',
      style: refreshMenuPos || undefined,
    },
    h('button', {
      type: 'button', role: 'menuitem', className: 'tw-head-menu-item',
      onClick: () => { close(); mobileMenuActionsRef.current.softRefresh() },
    }, h('span', null,
      uiLang === 'en' ? 'Refresh data' : '刷新数据',
      h('span', { className: 'tw-head-menu-sub' }, uiLang === 'en' ? 'Re-fetch engine, library, and upscale status' : '重新读取引擎状态、成片与超分列表'))),
    h('div', { className: 'tw-head-menu-sep' }),
    h('button', {
      type: 'button', role: 'menuitem', className: 'tw-head-menu-item',
      onClick: () => { close(); mobileMenuActionsRef.current.requestPluginReload() },
    }, h('span', null,
      uiLang === 'en' ? 'Reload plugin UI' : '重载插件界面',
      h('span', { className: 'tw-head-menu-sub' }, uiLang === 'en' ? 'Rescan models & config, then reload page' : '重检环境与模型缓存，并刷新页面加载最新界面'))))
    shellMenuApi.show(refreshMenuIdRef.current, node, close)
    return undefined
  }, [refreshMenuOpen, refreshMenuPos, uiLang, shellMenuApi])

  // Pull the last frame of a finished clip and start the next shot with it:
  // as the first frame (首尾帧) or as reference image 1 (参考图).
  const continueFromFrame = (sourcePath, target) => run(async () => {
    const out = await call('POST', '/extract-last-frame', { path: sourcePath, lang: uiLang })
    setDrafts((prev) => {
      const bucket = prev[target] || { version: 2, shots: [] }
      const shots = Array.isArray(bucket.shots) ? bucket.shots : []
      const previous = shots[shots.length - 1]
      const fresh = newShot(target === 'fl' ? 'generate' : 'auto')
      if (previous) {
        for (const key of ['ratio', 'mp', 'seconds', 'audio', 'manual', 'sizeText', 'framesText']) {
          if (previous[key] !== undefined) fresh[key] = previous[key]
        }
      }
      if (target === 'fl' && fresh.audio === 'auto') fresh.audio = 'generate'
      fresh.seed = '-1'
      fresh.name = ''
      if (target === 'ref') fresh.ref1 = out.path
      else fresh.first = out.path
      return Object.assign({}, prev, {
        [target]: Object.assign({}, bucket, { shots: [fresh].concat(shots) }),
      })
    })
    if (panelRootRef.current) tabScrollRef.current[tabRef.current] = panelRootRef.current.scrollTop
    setReturnOrigin(null)
    pendingScrollRef.current = { kind: 'top' }
    setTab(target)
    flash(target === 'ref'
      ? '已新建参考图镜头（在最上面）：参考图 1 = 上段尾帧，填好提示词再生成'
      : '已新建首尾帧镜头（在最上面）：首帧 = 上段尾帧，填好提示词再生成', c.ok)
  })

  const collectActiveDraftPaths = () => {
    const out = new Set()
    const add = (value) => {
      if (typeof value === 'string' && value.trim()) out.add(value.trim())
    }
    add(remakeGuide)
    add(remakeBase)
    for (const row of remakeRefs || []) add(row && row.path)
    add(sceneGuide)
    for (const row of sceneRefs || []) add(row && row.path)
    for (const p of imageEditSources || []) add(p)
    add(imageRedrawSource)
    add(imageRedrawMask)
    for (const p of imageRedrawRefs || []) add(p)
    if (longForm) add(longForm.first)
    for (const p of upscaleExtra || []) add(p)
    for (const [k, v] of Object.entries(upscaleSel || {})) {
      if (v) add(k)
    }
    for (const bucketName of ['fl', 'ref']) {
      for (const shot of (drafts[bucketName] && drafts[bucketName].shots) || []) {
        add(shot.first)
        add(shot.last)
        for (const key of REFERENCE_SLOT_KEYS) add(shot[key])
        for (const key of AUDIO_SLOT_KEYS) add(shot[key])
      }
    }
    return [...out]
  }

  const sendInspirationToWorkflow = async ({ target, items, prompt, rawPrompt, label, meta }) => {
    const en = uiLang === 'en'
    const originTab = tabRef.current
    const list = Array.isArray(items) ? items : []
    const recordUsedIndex = () => {
      const refs = list.map((it) => ({
        type: it.type,
        role: it.role || it.type,
        id: it.id,
        label: it.label || '',
        name_en: it.name_en || '',
        image_url: it.image_url,
        thumbnail_url: it.thumbnail_url || it.image_url,
        mannequin_url: it.mannequin_url || '',
        depth_url: it.depth_url || '',
        depth_thumbnail_url: it.depth_thumbnail_url || '',
        variant: it.variant === 'depth' ? 'depth' : 'default',
        is_nsfw: Boolean(it.is_nsfw),
        source: it.source || '',
        license: it.license || '',
        category: it.category || '',
        angle: it.angle || '',
        tier: it.tier || '',
        style: it.style || '',
      }))
      call('POST', '/inspiration/used', {
        kind: refs.length === 1 && !(meta && meta.slots && Object.keys(meta.slots).length > 1) ? 'item' : 'recipe',
        target,
        name: label || '',
        mode: meta && meta.mode,
        useDepth: Boolean(meta && meta.useDepth),
        stylePreset: meta && meta.stylePreset,
        lang: meta && meta.lang,
        prompt: String(rawPrompt !== undefined ? rawPrompt : (prompt || '')),
        refs,
        slots: meta && meta.slots ? meta.slots : {},
      }).then(() => setInspUsedTick((v) => v + 1))
        .catch((err) => {
          if (err && err.payload && err.payload.code === 'developer_mode_required') {
            flash(en
              ? 'Developer mode is not verified; the 18+ history entry was not saved.'
              : '开发者模式未验证，未写入 18+ 使用记录。', c.warn)
          } else {
            flash(en
              ? ('Failed to save used index: ' + String((err && err.message) || err))
              : ('未能保存使用记录：' + String((err && err.message) || err)), c.warn)
          }
        })
    }
    const downloaded = []
    if (target !== 'image' && list.length > 0) {
      const out = await call('POST', '/inspiration/download', {
        items: list.map((it) => ({
          type: it.type,
          id: it.id,
          url: it.image_url,
          variant: it.variant === 'depth' ? 'depth' : 'default',
          label: it.label || '',
          is_nsfw: Boolean(it.is_nsfw),
        })),
      })
      const files = Array.isArray(out && out.files) ? out.files : []
      for (const f of files) {
        if (f && f.path) downloaded.push(f.path)
      }
      if (!downloaded.length) {
        throw new Error(en ? 'No reference images downloaded.' : '未能下载到参考图')
      }
    }
    const shouldNavigate = tabRef.current === originTab
    if (shouldNavigate) {
      if (panelRootRef.current) tabScrollRef.current[tabRef.current] = panelRootRef.current.scrollTop
      setReturnOrigin(null)
      pendingScrollRef.current = { kind: 'top' }
    }

    if (target === 'imgedit') {
      const nextSlots = downloaded.slice(0, IMAGE_EDIT_MAX_REFS)
      while (nextSlots.length < 2) nextSlots.push('')
      setImageEditSources(nextSlots)
      setImageEditDims({})
      setImageEditActive(0)
      if (prompt) {
        setImageEditPromptUndo(imageEditPrompt.trim() ? imageEditPrompt : '')
        setImageEditPrompt(prompt)
      }
      if (shouldNavigate) setTab('imgedit')
      recordUsedIndex()
      flash(en
        ? ('Sent ' + downloaded.length + ' reference image(s) to Image Edit.')
        : ('已将 ' + downloaded.length + ' 张参考图' + (prompt ? '与配方提示词' : '') + '发送到图生图'), c.ok)
      return
    }
    if (target === 'image') {
      if (prompt) {
        setImagePromptUndo(imagePrompt.trim() ? imagePrompt : '')
        setImagePrompt(prompt)
      }
      if (shouldNavigate) setTab('image')
      recordUsedIndex()
      flash(en ? 'Sent prompt to Text-to-Image.' : '已将提示词发送到文生图', c.ok)
      return
    }
    if (target === 'ref') {
      const refs = downloaded.slice(0, 9)
      setDrafts((prev) => {
        const bucket = prev.ref || { version: 2, shots: [] }
        const shots = Array.isArray(bucket.shots) ? bucket.shots : []
        const previous = shots[shots.length - 1]
        const fresh = newShot('auto')
        if (previous) {
          for (const key of ['ratio', 'mp', 'seconds', 'audio', 'manual', 'sizeText', 'framesText']) {
            if (previous[key] !== undefined) fresh[key] = previous[key]
          }
        }
        fresh.seed = '-1'
        fresh.name = label ? String(label).slice(0, 32) : ''
        if (prompt) fresh.prompt = prompt
        refs.forEach((p, idx) => { fresh['ref' + (idx + 1)] = p })
        return Object.assign({}, prev, {
          ref: Object.assign({}, bucket, { shots: [fresh].concat(shots) }),
        })
      })
      if (shouldNavigate) setTab('ref')
      recordUsedIndex()
      flash(en
        ? ('Created Reference shot with ' + refs.length + ' image(s).')
        : ('已新建参考图镜头（在最上面）：已填入 ' + refs.length + ' 张参考图' + (prompt ? '与 <Picture N> 提示词' : '')), c.ok)
      return
    }
    if (target === 'fl-first' || target === 'fl-last') {
      const filePath = downloaded[0]
      setDrafts((prev) => {
        const bucket = prev.fl || { version: 2, shots: [] }
        const shots = Array.isArray(bucket.shots) ? bucket.shots : []
        const previous = shots[shots.length - 1]
        const fresh = newShot('generate')
        if (previous) {
          for (const key of ['ratio', 'mp', 'seconds', 'audio', 'manual', 'sizeText', 'framesText']) {
            if (previous[key] !== undefined) fresh[key] = previous[key]
          }
        }
        if (fresh.audio === 'auto') fresh.audio = 'generate'
        fresh.seed = '-1'
        fresh.name = label ? String(label).slice(0, 32) : ''
        if (prompt) fresh.prompt = prompt
        if (target === 'fl-last') fresh.last = filePath
        else fresh.first = filePath
        return Object.assign({}, prev, {
          fl: Object.assign({}, bucket, { shots: [fresh].concat(shots) }),
        })
      })
      if (shouldNavigate) setTab('fl')
      recordUsedIndex()
      flash(en
        ? ('Created First/Last shot with ' + (target === 'fl-last' ? 'last' : 'first') + ' frame.')
        : ('已新建首尾帧镜头（在最上面）：已填入' + (target === 'fl-last' ? '尾帧' : '首帧')), c.ok)
      return
    }
    if (target === 'remake') {
      const nextRefs = normalizeRefSlots(
        downloaded.slice(0, 4).map((p) => ({ path: p, pin: '' })),
        4,
      )
      setRemakeRefs(nextRefs)
      setRemakeActiveRef(0)
      if (shouldNavigate) setTab('remake')
      recordUsedIndex()
      flash(en
        ? ('Sent ' + Math.min(4, downloaded.length) + ' reference image(s) to Person Replacement.')
        : ('已将 ' + Math.min(4, downloaded.length) + ' 张参考图填入人物替换'), c.ok)
    }
  }

  // The same task rows are used by every page: keyframe shots, Viggle
  // remake and scene replacements all get the same preview/save/discard/continue
  // actions instead of page-specific result cards.
  const renderTaskPanel = (rows, title, saveName) => {
    if (!rows || !rows.length) return null
    const ordered = rows.slice().sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
    return h('div', {
      style: {
        border: '1px solid ' + c.borderStrong, borderRadius: 10, background: c.layer1,
        boxShadow: '0 1px 3px rgba(0,0,0,0.07)', padding: '2px 12px 8px',
      },
    },
    h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text2, padding: '8px 0 2px' } },
      title),
    ordered.map((job) => h(JobRow, {
      key: job.id, job,
      onContinue: (source, target) => continueFromFrame(source, target),
      onCancel: (id) => run(async () => {
        const out = await call('POST', '/jobs/cancel', { id })
        if (out && out.alreadyCompleted) flash('任务刚刚已完成，成片已为你保留', c.ok)
        else if (out && out.alreadyCancelled) flash('该任务此前已取消', c.warn)
        else if (out && out.cancelled) flash('已取消任务，引擎已停止当前生成', c.warn)
      }),
      onReveal: (target) => run(async () => {
        await call('POST', '/reveal', { path: target.savedTo })
      }),
      onPreview: (target) => setPlaying({
        name: target.savedTo ? target.savedTo.split(/[\\/]/).pop() : (target.name || target.id),
        url: target.savedTo
          ? API + '/clip?path=' + encodeURIComponent(target.savedTo)
          : API + '/preview?id=' + encodeURIComponent(target.id),
        saved: Boolean(target.savedTo),
        path: target.savedTo || '',
      }),
      onSave: (id) => run(async () => {
        const saved = await call('POST', '/save', { id, name: saveName || '' })
        flash('已保存到 ' + saved.path)
      }),
      onRemix: (target) => run(async () => {
        const next = await call('POST', '/jobs/remix', { id: target.id })
        flash((uiLang === 'en' ? 'Remix started: ' : '已发起重混任务：') + (next && (next.name || next.id) || ''), c.ok)
      }),
      onDiscard: (id) => run(async () => {
        const out = await call('POST', '/discard', { id })
        if (out && out.engineCleaned === false) {
          flash(uiLang === 'en' ? 'Removed task record (engine temp file not cleaned)' : '已移除任务记录（引擎临时文件未清理）')
        } else {
          flash('已放弃这条，临时文件已删除')
        }
      }),
    })))
  }

  const moveMerge = (index, delta) => setMergeList((prev) => {
    if (!prev) return prev
    const next = prev.slice()
    const to = index + delta
    if (to < 0 || to >= next.length) return prev
    const item = next.splice(index, 1)[0]
    next.splice(to, 0, item)
    return next
  })

  const removeMerge = (index) => setMergeList((prev) => (prev ? prev.filter((_, at) => at !== index) : prev))

  const confirmMerge = () => {
    const paths = mergeList
    if (!paths || paths.length < 2) return
    run(async () => {
      const out = await call('POST', '/concat', {
        paths, name: defaultNamePrefix('long') + shortStamp(),
      })
      setMergeList(null)
      setSelected({})
      const info = await call('GET', '/outputs?page=' + page + '&size=50')
      setClips(info.outputs || [])
      setPageInfo({ page: info.page || 1, pages: info.pages || 1, total: info.total || 0 })
      if (info.page !== page) setPage(info.page)
      flash('已合并：' + out.name + (out.mode === 'reencode' ? '（参数不一致，已重新编码）' : '（无损拼接）'), c.ok)
    })
  }

  const startLongFilm = () => run(async () => {
    const execMode = longForm.execMode === 'windowed' || longForm.execMode === 'shots'
      ? longForm.execMode
      : 'concat'
    if (execMode === 'windowed') {
      const prompt = String(longForm.idea || '').trim()
      if (!prompt) throw new Error(uiLang === 'en' ? 'Fill in the prompt for native windowed mode' : '请先在「整体想法」填写提示词（可用 " || " 分隔）')
      const targetPage = longForm.nativePage === 'ref' ? 'ref' : 'fl'
      const settingShot = longShotOf({ seconds: Number(longForm.windowSeconds) || 30 })
      await ensureEngineForPage(targetPage)
      await call('POST', '/long-film/start', {
        execMode: 'windowed',
        page: targetPage,
        name: longForm.name || (uiLang === 'en' ? defaultNamePrefix('long') + shortStamp() : ''),
        lang: uiLang,
        prompt,
        first: String(longForm.first || ''),
        size: sizeFor(settingShot, 'long'),
        frames: framesFor(settingShot),
        audio: longForm.audio || 'generate',
        windowFrames: longForm.windowFrames === '' || longForm.windowFrames === undefined || longForm.windowFrames === null
          ? 124
          : Number(longForm.windowFrames),
        windowOverlap: longForm.windowOverlap === '' || longForm.windowOverlap === undefined || longForm.windowOverlap === null
          ? 0
          : Number(longForm.windowOverlap),
        windowBlend: String(longForm.windowBlend || 'auto'),
        windowRope: String(longForm.windowRope || 'local'),
      })
      flash(uiLang === 'en' ? 'Native windowed long video started' : '原生窗口化长视频已启动', c.ok)
      return
    }
    if (execMode === 'shots') {
      const segments = longForm.segments || []
      if (!segments.length) throw new Error(uiLang === 'en' ? 'Add at least 1 shot' : '故事板至少需要 1 个镜头')
      const targetPage = longForm.nativePage === 'ref' ? 'ref' : 'fl'
      const settingShot = longShotOf({ seconds: Number(segments[0].seconds) || 5 })
      const shots = segments.map((seg, idx) => ({
        prompt: String(seg.prompt || '').trim(),
        seconds: Number(seg.seconds) || 5,
        chain: idx > 0 ? (longForm.shotsChain !== false) : undefined,
        first_frame: idx === 0 && longForm.first ? String(longForm.first) : undefined,
      }))
      if (shots.some((s) => !s.prompt)) throw new Error(uiLang === 'en' ? 'Every shot needs a prompt' : '每个镜头都需要填写提示词')
      await ensureEngineForPage(targetPage)
      await call('POST', '/long-film/start', {
        execMode: 'shots',
        page: targetPage,
        name: longForm.name || (uiLang === 'en' ? defaultNamePrefix('long') + shortStamp() : ''),
        lang: uiLang,
        size: sizeFor(settingShot, 'long'),
        audio: longForm.audio || 'generate',
        shots,
      })
      flash(uiLang === 'en' ? 'Storyboard job started' : '故事板多镜头任务已启动', c.ok)
      return
    }
    if (longForm.mode !== 'manual') {
      const plan = longForm.plan
      if (!plan || !Array.isArray(plan.segments)) {
        throw new Error(uiLang === 'en' ? 'Generate an AI plan first' : '先生成 AI 动态计划')
      }
      if (longForm.planMode === 'firstframe' && !String(longForm.first || '').trim()) {
        throw new Error(uiLang === 'en'
          ? 'Upload the first frame for clip 1 first, or regenerate the plan with text-only mode'
          : '先上传「第 1 段首帧」，或改用纯文字规划重新生成计划')
      }
      await ensureEngineForPage('fl')
      const shots = plan.segments.map((segment, index) => {
        const settingShot = longShotOf({ seconds: Number(segment.frames) / 24, frames: segment.frames })
        return {
          source: 'long-film-plan-' + index,
          name: '',
          prompt: '',
          first: index === 0 && longForm.planMode === 'firstframe' ? String(longForm.first || '') : '',
          last: '',
          size: sizeFor(settingShot, 'long'),
          frames: segment.frames,
          seed: '-1',
          audio: longForm.audio || 'generate',
        }
      })
      const dynamic = {
        plan,
        mode: longForm.planMode === 'firstframe' ? 'firstframe' : 'text',
        idea: String(longForm.idea || ''),
        promptProfileId: activePromptProfile('long').id,
      }
      await call('POST', '/long-film/start', {
        shots,
        name: longForm.name || (uiLang === 'en' ? defaultNamePrefix('long') + shortStamp() : ''),
        lang: uiLang,
        dynamic,
      })
      flash(uiLang === 'en'
        ? 'Dynamic long-video generation started'
        : '长视频开始动态生成', c.ok)
      return
    }
    const segments = longForm.segments || []
    if (segments.length < 2) throw new Error('长视频至少需要 2 个片段')
    for (let i = 0; i < segments.length; i += 1) {
      if (!String(segments[i].prompt || '').trim()) throw new Error('第 ' + (i + 1) + ' 段还没有提示词')
    }
    await ensureEngineForPage('fl')
    const shots = segments.map((segment, index) => {
      const shot = Object.assign({}, segment, {
        ratio: longForm.ratio, mp: longForm.mp, audio: longForm.audio,
        manual: false, sizeText: '', framesText: '',
      })
      return {
        source: segment.id, name: '',
        prompt: shot.prompt,
        first: index === 0 ? String(longForm.first || '') : '',
        last: '',
        size: sizeFor(shot, 'long'), frames: framesFor(shot), seed: '-1', audio: longForm.audio || 'generate',
      }
    })
    await call('POST', '/long-film/start', {
      shots,
      name: longForm.name || (uiLang === 'en' ? defaultNamePrefix('long') + shortStamp() : ''),
      lang: uiLang,
    })
    flash('长视频开始生成', c.ok)
  })

  const cancelLongFilm = () => run(async () => {
    const out = await call('POST', '/long-film/cancel', {})
    if (out && out.alreadyStopped) {
      flash(uiLang === 'en' ? 'The long video is not running' : '当前没有在运行的长视频', c.warn)
    } else if (out && out.segmentCancelRetried) {
      flash(out.cancelledWithActiveSegment
        ? (uiLang === 'en' ? 'That clip still has not confirmed stopping; you can retry again' : '该片段仍未确认停止，可继续点击重试取消')
        : (uiLang === 'en' ? 'Unconfirmed clip has been resolved; no clips are running now' : '未停止片段已处理完毕，当前没有仍在运行的片段'), c.warn)
    } else if (out && out.immediateCancel) {
      flash(uiLang === 'en' ? 'Current clip cancelled; stopping long video…' : '已取消当前片段，长视频正在停止…', c.warn)
    } else {
      flash(uiLang === 'en' ? 'Stop requested; stopping long video…' : '已请求停止，长视频正在停止…', c.warn)
    }
  })

  const uploadLongFirst = (file) => run(async () => {
    if (!file) throw new Error('没有读到文件')
    const payload = await uploadWithProgress(file, () => undefined)
    setLongForm((prev) => Object.assign({}, prev, { first: payload.path || payload.name || '' }))
    flash('已上传第 1 段首帧', c.ok)
  })

  const longWriteSegments = (withFirst) => run(async () => {
    const en = uiLang === 'en'
    const idea = String(longForm.idea || '').trim()
    if (!withFirst && !idea) {
      const msg = en
        ? 'Write the overall story idea first.'
        : '先在「整体想法」里写一句或一段故事'
      setLongPromptFeedback(buildPromptFeedback({ tone: 'warn', text: msg }))
      return
    }
    if (withFirst && !String(longForm.first || '').trim()) {
      const msg = en
        ? 'Upload the first frame for clip 1 first, or use the text-only plan.'
        : '先上传「第 1 段首帧」，或者改用纯文字规划'
      setLongPromptFeedback(buildPromptFeedback({ tone: 'warn', text: msg }))
      return
    }
    setLongPromptFeedback(null)
    setLongPromptBusy(true)
    try {
      const out = await call('POST', '/long-video/plan', {
        mode: withFirst ? 'firstframe' : 'text',
        idea,
        first: withFirst ? longForm.first : '',
        language: en ? 'en' : 'zh',
      }, { timeoutMs: PROMPT_REQUEST_TIMEOUT_MS })
      const plan = out.plan
      const planSegments = plan && Array.isArray(plan.segments) ? plan.segments : []
      const totalFrames = planSegments.reduce((sum, segment) => sum + (Number(segment.frames) || 0), 0)
      setLongForm((prev) => Object.assign({}, prev, {
        plan,
        planMode: out.mode === 'firstframe' ? 'firstframe' : 'text',
      }))
      flash(en
        ? 'AI plan ready: ' + planSegments.length + ' clips · ' + (totalFrames / 24).toFixed(2) + ' s total; review it, then start generation.'
        : 'AI 计划已生成：' + planSegments.length + ' 段 · 总时长约 ' + (totalFrames / 24).toFixed(2) + ' 秒；检查后开始生成',
      c.ok)
    } catch (error) {
      setLongPromptFeedback(formatPromptError(error, { lang: uiLang }))
      throw error
    } finally {
      setLongPromptBusy(false)
    }
  }, { suppressErrorToast: true })

  const splitLongMaster = () => {
    try {
      const parts = parseLongSegments(longForm.master)
      if (!parts.length) throw new Error('没有找到「片段1：」「片段2：」这样的分段标记')
      if (parts.length < 2) throw new Error('至少要拆出 2 个片段')
      setLongForm((prev) => {
        const old = prev.segments || []
        const fallbackSeconds = old[0] && Number(old[0].seconds) ? old[0].seconds : 5
        const segments = parts.map((prompt, index) => {
          const previous = old[index]
          return {
            id: previous ? previous.id : freshShotId(),
            prompt,
            seconds: previous && previous.seconds !== undefined ? previous.seconds : fallbackSeconds,
          }
        })
        return Object.assign({}, prev, { segments })
      })
      flash('已拆分 ' + parts.length + ' 段，填进下面的片段提示词框', c.ok)
    } catch (error) {
      flash(String((error && error.message) || error), c.error)
    }
  }

  const patchLongSegment = (id, patch) => setLongForm((prev) => Object.assign({}, prev, {
    segments: prev.segments.map((seg) => (seg.id === id ? Object.assign({}, seg, patch) : seg)),
  }))

  const addLongSegment = () => setLongForm((prev) => {
    const last = prev.segments[prev.segments.length - 1]
    return Object.assign({}, prev, {
      segments: prev.segments.concat([newLongSegment(last ? last.seconds : 5)]),
    })
  })

  const setLongSegmentCount = (value) => {
    const isShots = longForm.execMode === 'shots'
    const minCount = isShots ? 1 : 2
    const maxCount = isShots ? 64 : 12
    const raw = Math.max(minCount, Math.min(maxCount, Math.round(Number(value) || longForm.segments.length)))
    const current = longForm.segments
    if (raw === current.length) return
    if (raw > current.length) {
      const last = current[current.length - 1]
      const extra = []
      for (let i = current.length; i < raw; i += 1) extra.push(newLongSegment(last ? last.seconds : 5))
      setLongForm((prev) => Object.assign({}, prev, { segments: prev.segments.concat(extra) }))
      return
    }
    const removed = current.slice(raw)
    if (removed.some((seg) => String(seg.prompt || '').trim())) {
      flash('后面还有填了提示词的片段；先在片段列表里清空或删除，再减少片段数量', c.warn)
      return
    }
    setLongForm((prev) => Object.assign({}, prev, { segments: prev.segments.slice(0, raw) }))
  }

  const setAllLongSeconds = (value) => {
    const raw = String(value || '').trim()
    if (!raw) return
    setLongForm((prev) => Object.assign({}, prev, {
      segments: prev.segments.map((seg) => Object.assign({}, seg, { seconds: raw })),
    }))
  }

  const removeLongSegment = (id) => setLongForm((prev) => (prev.segments.length <= 1
    ? prev
    : Object.assign({}, prev, { segments: prev.segments.filter((seg) => seg.id !== id) })))

  const moveLongSegment = (id, delta) => setLongForm((prev) => {
    const index = prev.segments.findIndex((seg) => seg.id === id)
    const to = index + delta
    if (index < 0 || to < 0 || to >= prev.segments.length) return prev
    const segments = prev.segments.slice()
    const item = segments.splice(index, 1)[0]
    segments.splice(to, 0, item)
    return Object.assign({}, prev, { segments })
  })

  // A pasted or dropped image is uploaded to the Host, saved under
  // D:\tela\input, and its path lands in the armed shot field.
  const acceptImage = (file, target, allowVideo) => run(async () => {
    if (!file) throw new Error('没有读到文件')
    const video = /^video\//.test(file.type || '') || isVideoPath(file.name)
    if (video && !allowVideo) throw new Error('这个位置只收图片，参考视频请放到「参考图」槽')
    if (!video && file.type && !/^image\//.test(file.type)) {
      throw new Error('只支持图片或视频：' + (file.type || '未知类型'))
    }
    const name = file.name || ('paste-' + Date.now() + '.png')
    const res = await fetch(API + '/upload?name=' + encodeURIComponent(name), {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    })
    const payload = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(payload.error || ('上传失败 HTTP ' + res.status))
    const dest = target || pasteSlot()
    if (!dest) throw new Error('没有可以放置图片的位置')
    clearDimsKey(dest.shotId + ':' + dest.field)
    patchShot(dest.shotId, { [dest.field]: payload.path })
    flash((isVideoPath(payload.path) ? '视频' : '图片') + '已存入输入文件夹')
  })

  // The field you clicked takes the paste; with nothing selected yet, fill the
  // first empty field of the first shot that still has room.
  // Voice references travel the same upload path as images; the Host stores
  // them under D:\tela\input and returns the absolute path the draft keeps.
  const acceptAudio = (file, target) => run(async () => {
    if (!file) throw new Error('没有读到文件')
    if (!/\.(wav|mp3|flac|ogg|m4a)$/i.test(file.name || '')) {
      throw new Error('只支持 wav / mp3 / flac / ogg / m4a')
    }
    const name = file.name || ('audio-' + Date.now() + '.wav')
    const response = await fetch(API + '/upload?name=' + encodeURIComponent(name), {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'audio/wav' },
      body: file,
    })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(payload.error || ('上传失败 HTTP ' + response.status))
    if (!target) throw new Error('没有可以放置音频的位置')
    patchShot(target.shotId, { [target.field]: payload.path })
    flash('音频已存入输入文件夹')
  })

  const uploadImageSourceFile = async (file) => {
    if (!file) throw new Error('没有读到文件')
    const looksLikeImage = /^image\//.test(file.type || '')
      || /\.(png|jpe?g|webp)$/i.test(file.name || '')
    if (!looksLikeImage) throw new Error('这里只收图片文件：' + (file.type || '未知类型'))
    const name = file.name || ('paste-' + Date.now() + '.png')
    const response = await fetch(API + '/upload?name=' + encodeURIComponent(name), {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(payload.error || ('上传失败 HTTP ' + response.status))
    if (!payload.path) throw new Error('上传后没有返回文件路径')
    return payload.path
  }

  const acceptImageSource = (file, onPath, onDims) => run(async () => {
    const path = await uploadImageSourceFile(file)
    onPath(path)
    if (onDims) onDims(null)
    flash('图片已存入输入文件夹')
  })

  const acceptRedrawBase = (file) => run(async () => {
    const path = await uploadImageSourceFile(file)
    setImageRedrawSource(path)
    setImageRedrawDims(null)
    setImageRedrawMask('')
    setImageRedrawMaskDims(null)
    setImageRedrawFacefix(false)
    setImageRedrawMaskGrow('0')
    setImageRedrawMaskFeather('0')
    setImageRedrawMaskInvert(false)
    flash('图片已存入输入文件夹')
  })

  const saveRedrawMask = async (blob, dims, modifiers) => {
    const file = new File(
      [blob], 'redraw-mask-' + Date.now() + '.png', { type: 'image/png' },
    )
    const path = await uploadImageSourceFile(file)
    setImageRedrawMask(path)
    setImageRedrawMaskDims({ w: dims.w, h: dims.h })
    setImageRedrawMaskGrow(maskPxValue(modifiers && modifiers.grow))
    setImageRedrawMaskFeather(maskPxValue(modifiers && modifiers.feather))
    setImageRedrawMaskInvert(Boolean(modifiers && modifiers.invert))
    flash('遮罩已保存')
  }

  const removeRedrawMask = () => {
    setImageRedrawMask('')
    setImageRedrawMaskDims(null)
    setImageRedrawFacefix(false)
    setImageRedrawMaskGrow('0')
    setImageRedrawMaskFeather('0')
    setImageRedrawMaskInvert(false)
    flash('遮罩已移除')
  }

  const openRedrawMaskEditor = () => {
    if (!imageRedrawSource) {
      flash('请先上传底图，再编辑遮罩', c.warn)
      return
    }
    setRedrawMaskOpen(true)
  }

  const appendImageEditRef = (file) => run(async () => {
    const path = await uploadImageSourceFile(file)
    const nextIndex = imageEditSources.length
    setImageEditSources((prev) => (prev.length >= IMAGE_EDIT_MAX_REFS ? prev : prev.concat(path)))
    if (nextIndex < IMAGE_EDIT_MAX_REFS) setImageEditActive(nextIndex)
    flash('参考图已存入输入文件夹')
  })

  const appendImageEditSlot = () => {
    const nextIndex = imageEditSources.length
    if (nextIndex >= IMAGE_EDIT_MAX_REFS) return
    setImageEditSources((prev) => (prev.length >= IMAGE_EDIT_MAX_REFS ? prev : prev.concat('')))
    setImageEditActive(nextIndex)
  }

  const replaceImageEditRef = (index, file) => run(async () => {
    const path = await uploadImageSourceFile(file)
    setImageEditSources((prev) => {
      if (index < 0 || index >= prev.length) return prev
      const next = prev.slice()
      next[index] = path
      return next
    })
    setImageEditActive(index)
    flash('参考图已更新')
  })

  const clearImageEditRef = (index) => {
    setImageEditSources((prev) => prev.map((item, i) => (i === index ? '' : item)))
  }

  const removeImageEditSlot = (index) => {
    if (index < 2) return
    setImageEditSources((prev) => prev.filter((_, i) => i !== index))
    setImageEditActive((current) => {
      if (typeof current !== 'number') return current
      if (current === index) return null
      if (current > index) return current - 1
      return current
    })
  }

  const appendImageRedrawRefSlot = () => {
    const nextIndex = imageRedrawRefs.length
    if (nextIndex >= IMAGE_EDIT_MAX_REFS) return
    setImageRedrawRefs((prev) => (prev.length >= IMAGE_EDIT_MAX_REFS ? prev : prev.concat('')))
    setImageRedrawFocus('ref:' + nextIndex)
  }

  const replaceImageRedrawRef = (index, file) => run(async () => {
    const path = await uploadImageSourceFile(file)
    setImageRedrawRefs((prev) => {
      if (index < 0 || index >= prev.length) return prev
      const next = prev.slice()
      next[index] = path
      return next
    })
    setImageRedrawFocus('ref:' + index)
    flash('参考图已更新')
  })

  const clearImageRedrawRef = (index) => {
    setImageRedrawRefs((prev) => prev.map((item, i) => (i === index ? '' : item)))
  }

  const removeImageRedrawRefSlot = (index) => {
    if (index < 2) return
    setImageRedrawRefs((prev) => prev.filter((_, i) => i !== index))
    setImageRedrawFocus((current) => {
      if (typeof current !== 'string' || !current.startsWith('ref:')) return current
      const currentIndex = Number(current.slice(4))
      if (currentIndex === index) return ''
      if (currentIndex > index) return 'ref:' + (currentIndex - 1)
      return current
    })
  }

  // Paste fills the selected slot; with nothing selected it fills the first
  // empty box, or appends one more when every box is already full.
  React.useEffect(() => {
    if (redrawMaskOpen || (tab !== 'imgedit' && tab !== 'redraw')) return undefined
    const onPaste = (event) => {
      if (!workbenchOwnsPaste(event)) return
      const items = event.clipboardData && event.clipboardData.items
        ? Array.from(event.clipboardData.items)
        : []
      const image = items.find((entry) => entry.type && entry.type.indexOf('image/') === 0)
      if (!image) return
      const file = image.getAsFile()
      if (!file) return
      event.preventDefault()
      if (tab === 'imgedit') {
        let target = -1
        if (typeof imageEditActive === 'number'
          && imageEditActive >= 0 && imageEditActive < imageEditSources.length) {
          target = imageEditActive
        } else {
          target = imageEditSources.findIndex((item) => !item)
        }
        if (target >= 0) {
          replaceImageEditRef(target, file)
        } else if (imageEditSources.length >= IMAGE_EDIT_MAX_REFS) {
          flash('最多支持 ' + IMAGE_EDIT_MAX_REFS + ' 张参考图', c.warn)
        } else {
          appendImageEditRef(file)
        }
      } else {
        const focus = imageRedrawFocus
        if (focus.startsWith('ref:')) {
          const index = Number(focus.slice(4))
          if (Number.isInteger(index) && index >= 0 && index < imageRedrawRefs.length) {
            replaceImageRedrawRef(index, file)
            return
          }
        }
        setImageRedrawFocus('base')
        acceptRedrawBase(file)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [tab, imageEditActive, imageEditSources, imageRedrawFocus, imageRedrawRefs, redrawMaskOpen])

  const emptyRefField = (shot) => {
    for (let index = 1; index <= REFERENCE_SLOT_KEYS.length; index += 1) {
      if (!shot['ref' + index]) return 'ref' + index
    }
    return 'ref' + REFERENCE_SLOT_KEYS.length
  }
  const validSlot = () => (slot && form.shots.some((shot) => shot.id === slot.shotId) ? slot : null)
  const pasteSlot = () => {
    const currentSlot = validSlot()
    if (currentSlot) return currentSlot
    // In the reference tab the visible slots are the ref ones; filling an
    // invisible `first` field would swallow the file silently.
    if (tab === 'ref') {
      const shot = form.shots[0]
      return shot ? { shotId: shot.id, field: emptyRefField(shot) } : null
    }
    for (const shot of form.shots) {
      if (!shot.first) return { shotId: shot.id, field: 'first' }
      if (!shot.last) return { shotId: shot.id, field: 'last' }
    }
    return form.shots[0] ? { shotId: form.shots[0].id, field: 'first' } : null
  }

  const onPaste = (event) => {
    const items = event.clipboardData && event.clipboardData.items
    if (!items) return
    for (const item of items) {
      if (item.kind !== 'file') continue
      const file = item.getAsFile()
      if (!file) continue
      const video = /^video\//.test(file.type || '') || isVideoPath(file.name)
      if (!video && !/^image\//.test(file.type || '')) continue
      const dest = validSlot() || pasteSlot()
      if (video && !(dest && String(dest.field).startsWith('ref'))) {
        flash('视频只能放在「参考图」槽，切到参考图页签再粘贴', c.warn)
        return
      }
      event.preventDefault()
      acceptImage(file, dest, video)
      return
    }
  }

  const onDrop = (event) => {
    event.preventDefault()
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
    if (!file) return
    const dest = validSlot() || pasteSlot()
    const allowVideo = Boolean(dest && String(dest.field).startsWith('ref'))
    acceptImage(file, dest, allowVideo)
  }

  const imageField = (shot, field, label, opts) => {
    const key = shot.id + ':' + field
    const currentFile = shot[field] || ''
    const allowVideo = field.startsWith('ref')
    const fill = Boolean(opts && opts.fill)
    const currentDims = getSlotDims(dims, key, currentFile)
    const clearField = () => {
      clearDimsKey(key)
      patchShot(shot.id, { [field]: '' })
    }
    if (allowVideo && isVideoPath(currentFile)) {
      const videoInfo = videoDims[currentFile]
      return h(VideoSlot, {
        label,
        file: currentFile,
        dims: videoInfo && videoInfo.w > 0 ? videoInfo.w + '×' + videoInfo.h : '',
        fill,
        reserveDims: true,
        onPlay: () => setPlaying({
          name: String(currentFile).split(/[\\/]/).pop(),
          url: API + '/clip?path=' + encodeURIComponent(currentFile),
          saved: false,
          path: currentFile,
        }),
        onClear: clearField,
      })
    }
    return h(ImageSlot, {
      label,
      file: currentFile,
      dims: currentDims,
      reserveDims: true,
      active: Boolean(slot && slot.shotId === shot.id && slot.field === field),
      fill,
      onSelect: () => setSlot({ shotId: shot.id, field }),
      onFile: (file) => acceptImage(file, { shotId: shot.id, field }, allowVideo),
      onOpen: () => setZoom({ path: currentFile }),
      onMeta: (w, hh) => {
        setDims((prev) => setSlotDims(prev, key, currentFile, w, hh))
      },
      onClear: clearField,
      accept: allowVideo ? 'image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm' : undefined,
    })
  }

  // Two different jobs on the same box: `format` only restructures and
  // translates what is already written; `expand` invents the missing detail.
  const runPrompt = (shot, mode, pipeline) => run(async () => {
    const en = uiLang === 'en'
    const setShotFeedback = (next) => {
      if (next && !liveShotIdsRef.current.has(shot.id)) return
      setPromptFeedbackByShot((prev) => {
        if (!next) {
          if (!prev || !prev[shot.id]) return prev
          const copy = Object.assign({}, prev)
          delete copy[shot.id]
          return copy
        }
        return Object.assign({}, prev, { [shot.id]: next })
      })
    }
    const idea = shot.prompt.trim()
    if (!idea) {
      const msg = mode === 'format'
        ? (en ? 'Enter the text to format in the prompt box first.' : '先把要转换的文字写进提示词框')
        : (en ? 'Write a short idea in the prompt box first.' : '先在提示词框里写一句话，比如「两个人在夕阳下接吻」')
      setShotFeedback(buildPromptFeedback({ tone: 'warn', text: msg }))
      return
    }
    setShotFeedback(null)
    setPromptBusy({ shotId: shot.id, mode })
    try {
      const request = {
        idea, seconds: framesFor(shot) / FPS, mode,
        language: en ? 'en' : 'zh',
        first: shot.first || '', last: shot.last || '',
        // The tab id is 'ref'; the Host wants the pipeline name.
        pipeline: (pipeline === 'ref' || pipeline === 'ref2va') ? 'ref2va' : 'fl2va',
        refs: (pipeline === 'ref' || pipeline === 'ref2va')
          ? REFERENCE_SLOT_KEYS.map((key) => shot[key]).filter(Boolean)
          : [],
        audios: (pipeline === 'ref' || pipeline === 'ref2va')
          ? AUDIO_SLOT_KEYS.map((key) => shot[key]).filter(Boolean)
          : [],
        refItems: (pipeline === 'ref' || pipeline === 'ref2va')
          ? REFERENCE_SLOT_KEYS.map((key, index) => ({
              slot: key, slotIndex: index + 1, path: shot[key],
            })).filter((item) => item.path)
          : [],
        audioItems: (pipeline === 'ref' || pipeline === 'ref2va')
          ? AUDIO_SLOT_KEYS.map((key, index) => ({
              slot: key, slotIndex: index + 1, path: shot[key],
            })).filter((item) => item.path)
          : [],
        audioMode: shot.audio || 'auto',
      }
      if (mode === 'expand') {
        const promptGroup = (pipeline === 'ref' || pipeline === 'ref2va') ? 'ref' : 'fl'
        request.promptProfileId = activePromptProfile(promptGroup).id
      }
      const out = await call('POST', '/prompt', request, { timeoutMs: PROMPT_REQUEST_TIMEOUT_MS })
      if (!out || typeof out.text !== 'string' || !out.text.trim()) {
        throw new Error(en ? 'The model returned no prompt content.' : '模型没有返回内容')
      }
      setUndoMap((prev) => Object.assign({}, prev, { [shot.id]: shot.prompt }))
      patchShot(shot.id, { prompt: out.text })
      const noteText = typeof out.note === 'string' && out.note.trim() ? out.note.trim() : ''
      if (noteText) {
        setShotFeedback(buildPromptFeedback({ tone: 'warn', text: noteText }))
      }
      flash(
        (mode === 'format' ? '已转成 H3 格式 · ' : '已扩写 · ') + (out.model || '模型')
          + (out.profileName ? ' · ' + out.profileName : '')
          + (out.images ? ' · 读取 ' + out.images + ' 张图/帧' : ' · 未读取任何图片'),
        (noteText || !out.images) ? c.warn : c.ok,
      )
    } catch (error) {
      setShotFeedback(formatPromptError(error, { lang: uiLang }))
      throw error
    } finally {
      setPromptBusy(null)
    }
  }, { suppressErrorToast: true })

  // Read-only: never replaces the binary, just compares versions.
  const checkUpdate = () => run(async () => {
    setCheckingUpdate(true)
    try {
      const info = await call('GET', '/update?refresh=1')
      if (info.error) {
        setUpdateInfo(null)
        throw new Error((uiLang === 'en' ? 'Check failed: ' : '检查失败：') + info.error)
      }
      if (!info.installed) {
        setUpdateInfo(null)
        throw new Error(uiLang === 'en' ? 'Could not read local tela version' : '读不到本地 tela 版本')
      }
      setUpdateInfo(info)
      if (info.hasUpdate) {
        flash(uiLang === 'en'
          ? 'New version available: v' + info.latest + ' (current v' + info.installed + ')'
          : '发现新版本 v' + info.latest + '（当前 v' + info.installed + '），可点「一键更新」')
      } else if (info.newerThanLatest) {
        flash(uiLang === 'en'
          ? 'Current v' + info.installed + ' is newer than latest release v' + info.latest
          : '当前 v' + info.installed + ' 高于最新发布 v' + info.latest)
      } else {
        flash(uiLang === 'en'
          ? 'Up to date: v' + info.installed
          : '已是最新 v' + info.installed)
      }
    } finally {
      setCheckingUpdate(false)
    }
  })

  const scanTela = async () => {
    setScanning(true)
    try {
      const result = await call('POST', '/scan')
      const detected = result.detected || {}
      if (!detected.exe) {
        flash('没有找到 tela.exe，请先安装 tela', c.error)
        return
      }
      flash('找到 tela ' + (detected.version || '') + '；模型文件请在页签栏右侧「修改模型配置」里检查', c.ok)
    } finally {
      setScanning(false)
      refresh()
    }
  }

  const engine = state ? state.engine : { status: 'stopped', canSubmit: false, healthOnline: false, version: '', port: 0, exe: '', preset: '', models: '', health: null }
  const jobs = state ? state.jobs : []
  const outputs = state ? state.outputs : []
  const log = state ? state.log : []
  const modelPagesState = state && state.modelPages
  const modelPages = modelPagesState || {}
  React.useEffect(() => {
    const container = navScrollRef.current
    if (!container) return
    const active = container.querySelector('.tw-nav-tab.is-active')
    if (active) {
      const view = container.getBoundingClientRect()
      const item = active.getBoundingClientRect()
      const leftPad = container.scrollLeft > 1 ? 40 : 8
      const rightPad = container.scrollLeft + container.clientWidth < container.scrollWidth - 1 ? 40 : 8
      if (item.left < view.left + leftPad) {
        container.scrollLeft = Math.max(0, container.scrollLeft - (view.left + leftPad - item.left))
      } else if (item.right > view.right - rightPad) {
        const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth)
        container.scrollLeft = Math.min(maxScroll, container.scrollLeft + (item.right - (view.right - rightPad)))
      }
    }
    syncNavOverflow()
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(syncNavOverflow) : null
    return () => { if (raf !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf) }
  }, [tab, uiLang, modelPagesState, syncNavOverflow])

  const longFilmInfo = (state && state.longFilm) || {
    running: false, stage: '', index: 0, total: 0, clips: [], error: '',
    output: '', outputName: '', currentJobId: '', cancelRequested: false, cancelled: false, mode: '',
  }
  const longFilmJob = longFilmInfo.currentJobId
    ? jobs.find((job) => job.id === longFilmInfo.currentJobId)
    : null
  const longFilmFinishedAt = longFilmInfo.finishedAt || 0
  React.useEffect(() => {
    if (!longFilmFinishedAt) return undefined
    // quickState does not carry the output list; refresh once the run ends
    // so the finished long video shows up in the record area.
    refresh()
    return undefined
  }, [longFilmFinishedAt, refresh])
  const longShotOf = (segment) => Object.assign({}, segment, {
    ratio: longForm.ratio, mp: longForm.mp, audio: longForm.audio,
    manual: false, sizeText: '', framesText: '',
  })
  const imageBusyNow = Boolean(state && state.imageBusy)
  const upscalesActiveNow = Boolean(state && Array.isArray(state.upscales)
    && state.upscales.some((row) => row.status === 'running' || row.status === 'queued' || row.status === 'orphan'))
  const workInProgress = Boolean(longFilmInfo.running
    || jobs.some((job) => !isTerminalJobStatus(job.status))
    || imageBusyNow
    || upscalesActiveNow)

  // One click, one clip: the segment owns its own submission.
  const submitShot = (shot) => run(async () => {
    if (!shot.prompt.trim()) throw new Error('这一段还没有提示词')
    const pageId = tab === 'ref' ? 'ref' : 'fl'
    const summary = (modelPages[pageId] || {}).summary || {}
    let latentSplit = shot.latentSplit || '4+2'
    if (summary.kind === 'latent') {
      latentSplit = resolveLatentSplit(Number(summary.latentSteps), shot.latentSplit)
      if (!latentSplit) {
    throw new Error('当前二采版本的步数方案无效，请先在模型配置的「二采总步数方案」里重新选择')
      }
    }
    const refMods = shot.refMods && typeof shot.refMods === 'object' ? shot.refMods : {}
    const refs = REFERENCE_SLOT_KEYS.map((key) => {
      const filePath = shot[key]
      if (!filePath) return null
      const mod = refMods[key]
      if (mod && (mod.size || mod.window || mod.promptOnly)) {
        return {
          path: filePath,
          size: mod.size || undefined,
          window: mod.window || undefined,
          promptOnly: Boolean(mod.promptOnly) || undefined,
        }
      }
      return filePath
    }).filter(Boolean)
    const audios = AUDIO_SLOT_KEYS.map((key) => shot[key]).filter(Boolean)
    const pins = String(shot.pins || '').trim()
    const hasCnOverrides = String(shot.controlnetStrength ?? '') !== ''
      || String(shot.controlnetStart ?? '') !== ''
      || String(shot.controlnetEnd ?? '') !== ''
    const controlnetConfig = (shot.control && hasCnOverrides)
      ? {
          strength: String(shot.controlnetStrength ?? '') !== '' ? shot.controlnetStrength : undefined,
          start: String(shot.controlnetStart ?? '') !== '' ? shot.controlnetStart : undefined,
          end: String(shot.controlnetEnd ?? '') !== '' ? shot.controlnetEnd : undefined,
        }
      : undefined
    const refmodItems = Array.isArray(shot.refmodItems) && shot.refmodItems.length ? shot.refmodItems : undefined
    const dialItems = Array.isArray(shot.dialItems) && shot.dialItems.length ? shot.dialItems : undefined
    const winStart = String(shot.audioWindowStart ?? '').trim()
    const winEnd = String(shot.audioWindowEnd ?? '').trim()
    const audioValue = (winStart !== '' || winEnd !== '')
      ? `forced:${winStart}-${winEnd}`
      : shot.audio
    const extendItems = Array.isArray(shot.extendItems) && shot.extendItems.length
      ? shot.extendItems.filter((e) => e && String(e.path || '').trim())
      : undefined
    const canvasActive = Boolean(shot.canvas)
    const canvasMediaMaskOk = canvasActive && !isLatentFile(shot.canvas)
    const maskActive = canvasMediaMaskOk && Boolean(shot.mask)
    await ensureEngineForPage(pageId)
  await call('POST', '/jobs', {
name: shot.name || (defaultNamePrefix(tab === 'ref' ? 'ref' : 'fl') + shortStamp()),
source: shot.id,
page: pageId,
first: shot.first, last: shot.last, prompt: shot.prompt,
      size: sizeFor(shot, pageId), frames: framesFor(shot), seed: shot.seed, audio: audioValue,
      latentSplit, latentScale: shot.latentScale || '2',
      pins: pins || undefined,
      control: shot.control || undefined,
      controlnetConfig,
      refmods: refmodItems,
      dials: dialItems,
      canvas: canvasActive ? shot.canvas : undefined,
      mask: maskActive ? shot.mask : undefined,
      maskInvert: maskActive ? Boolean(shot.maskInvert) : undefined,
      maskGrow: maskActive && String(shot.maskGrow ?? '').trim() !== '' ? shot.maskGrow : undefined,
      maskFeather: maskActive && String(shot.maskFeather ?? '').trim() !== '' ? shot.maskFeather : undefined,
      denoise: canvasActive && String(shot.denoise ?? '').trim() !== '' ? shot.denoise : undefined,
      diffDiffusion: canvasActive && shot.diffDiffusion ? shot.diffDiffusion : undefined,
      facefix: maskActive && shot.facefix ? true : undefined,
      dub: shot.dub || undefined,
      extend: extendItems,
      refs, audios,
    })
    flash(new Date().toLocaleTimeString() + ' · 已提交「' + (shot.name || ('片段 ' + (form.shots.indexOf(shot) + 1))) + '」')
  })

  // 首尾帧 and 参考图 are separate queues: different checkpoint, different
  // material, and a preset that only applies after a restart.
  const tabs = [['fl', '首尾帧'], ['ref', '参考图'], ['image', '文生图'], ['imgedit', '图生图'], ['redraw', '重绘'], ['feature', '长视频'], ['remake', '人物替换'], ['scene', '场景替换'], ['upscale', '超分']]
  const utilityTabs = [['inspiration', '灵感'], ['outputs', '视频库'], ['images', '图片库'], ['history', '生成历史'], ['logs', '引擎日志']]
  const tabLabelOf = (targetId) => {
    const match = tabs.concat(utilityTabs).find(([id]) => id === targetId)
    return match ? match[1] : targetId
  }
  const navigateTab = (nextTab, opts = {}) => {
    const activeTab = tabRef.current
    const activeOrigin = returnOriginRef.current
    if (!nextTab || nextTab === activeTab) return
    const root = panelRootRef.current
    const currentTop = root ? root.scrollTop : 0
    tabScrollRef.current[activeTab] = currentTop
    if (opts.fromShortcut) {
      setReturnOrigin({ fromTab: activeTab, label: tabLabelOf(activeTab), scrollTop: currentTop })
      pendingScrollRef.current = { kind: 'nav-top', smooth: true, focusBack: true }
    } else if (opts.returnToOrigin && activeOrigin) {
      const targetTop = activeOrigin.scrollTop
      setReturnOrigin(null)
      pendingScrollRef.current = { kind: 'restore', top: targetTop }
    } else {
      setReturnOrigin(null)
      if (Object.prototype.hasOwnProperty.call(tabScrollRef.current, nextTab)) {
        pendingScrollRef.current = { kind: 'restore', top: tabScrollRef.current[nextTab] }
      } else if (root && navCardRef.current) {
        const navOffset = root.scrollTop + (navCardRef.current.getBoundingClientRect().top - root.getBoundingClientRect().top) - 12
        if (currentTop > Math.max(0, navOffset) + 20) {
          pendingScrollRef.current = { kind: 'nav-top', smooth: true }
        } else {
          pendingScrollRef.current = null
        }
      } else {
        pendingScrollRef.current = null
      }
    }
    setTab(nextTab)
  }
  const returnFromLibrary = () => {
    const activeOrigin = returnOriginRef.current
    if (!activeOrigin) return
    navigateTab(activeOrigin.fromTab, { returnToOrigin: true })
  }


  // Selection is page-local, like a mail list: turning the page forgets it,
  // so an accidental tick on page 3 can never delete something on page 1.
  const pageSelected = (clips || []).filter((row) => selected[row.path]).length
  const pager = h('div', {
    style: {
      display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'center',
      marginTop: 12, fontSize: 12, color: c.text2, flexWrap: 'wrap',
    },
  },
  h('button', {
    type: 'button', disabled: pageInfo.page <= 1,
    onClick: () => setPage(Math.max(1, pageInfo.page - 1)),
    style: {
      padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap',
      cursor: pageInfo.page <= 1 ? 'default' : 'pointer', opacity: pageInfo.page <= 1 ? 0.55 : 1,
      border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
    },
  }, '‹ 上一页'),
  h('span', null, '第 ' + pageInfo.page + ' / ' + pageInfo.pages + ' 页 · 共 ' + pageInfo.total + ' 条'),
  h('button', {
    type: 'button', disabled: pageInfo.page >= pageInfo.pages,
    onClick: () => setPage(Math.min(pageInfo.pages, pageInfo.page + 1)),
    style: {
      padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap',
      cursor: pageInfo.page >= pageInfo.pages ? 'default' : 'pointer',
      opacity: pageInfo.page >= pageInfo.pages ? 0.55 : 1,
      border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
    },
  }, '下一页 ›'))
  // Deletion always goes through one dialog, whether it is one clip or many.
  const askDelete = (paths) => { if (paths && paths.length) setPendingDelete(paths) }

  const confirmDeleteNow = () => run(async () => {
    const paths = pendingDelete || []
    setPendingDelete(null)
    if (!paths.length) return
    const result = await call('POST', '/delete-files', { paths })
    setSelected({})
    const info = await call('GET', '/outputs?page=' + page + '&size=50')
    setClips(info.outputs || [])
    setPageInfo({ page: info.page || 1, pages: info.pages || 1, total: info.total || 0 })
    setPage(info.page || 1)
    const failed = (result.failed || []).length
    flash('已删除 ' + (result.deleted || []).length + ' 条' + (failed ? '，失败 ' + failed + ' 条' : ''))
  })

  const confirmImageDeleteNow = () => run(async () => {
    const paths = pendingImageDelete || []
    setPendingImageDelete(null)
    if (!paths.length) return
    const result = await call('POST', '/delete-files', { paths })
    await loadImageLibrary(imagePage)
    setImageSelected({})
    setImageResults((prev) => (prev || []).filter((row) => !paths.includes(row.path)))
    const failed = (result.failed || []).length
    flash('已删除 ' + (result.deleted || []).length + ' 张图片' + (failed ? '，失败 ' + failed + ' 张' : ''))
  })

  const toggleSelected = (target) => setSelected((prev) => {
    const next = Object.assign({}, prev)
    if (next[target]) delete next[target]
    else next[target] = true
    return next
  })

  React.useEffect(() => {
    setSelected({})
  }, [page])

  // Auto-save changes job.savedTo over SSE; refetch the library right away
  // instead of waiting for the 5 s poll, so a freshly generated clip is
  // already the first row when the user reaches for Play.
  const savedJobsKey = state && Array.isArray(state.jobs)
    ? state.jobs.map((job) => String(job.id) + ':' + String(job.savedTo || '')).join('|')
    : ''
  React.useEffect(() => {
    if (tab !== 'outputs') return undefined
    let alive = true
    const load = async () => {
      try {
        const info = await call('GET', '/outputs?page=' + page + '&size=50')
        if (!alive) return
        setClips(info.outputs || [])
        setPageInfo({ page: info.page || 1, pages: info.pages || 1, total: info.total || 0 })
        if (info.page !== page) setPage(info.page)
      } catch { /* keep the previous list */ }
    }
    load()
    const timer = setInterval(load, 5000)
    return () => { alive = false; clearInterval(timer) }
  }, [tab, page, savedJobsKey])
  React.useEffect(() => {
    if (tab !== 'images') return undefined
    loadImageLibrary(imagePage).catch(() => undefined)
    return undefined
  }, [tab, imagePage])
  // Like the video library, selection is page-local: turning the page or
  // leaving the tab forgets it, so a tick on one page cannot delete items
  // the user is no longer looking at.
  React.useEffect(() => {
    setImageSelected({})
  }, [tab, imagePage])
  const currentModelPageId = tab === 'feature' ? 'fl' : (MODEL_PAGE_FOR_TAB[tab] || null)
  const currentFunction = FUNCTION_BY_TAB[tab] || null
  const currentEnginePageId = currentModelPageId && currentModelPageId !== 'upscale'
    ? currentModelPageId : null
  const configTargetPage = currentModelPageId || 'fl'
  const configPageInfo = modelPages[configTargetPage] || null
  const currentPageInfo = currentModelPageId ? (modelPages[currentModelPageId] || null) : null
  const currentPageNeedsConfig = pageModelNeedsConfig(currentPageInfo)
  const currentPageKind = (currentPageInfo && currentPageInfo.summary && currentPageInfo.summary.kind) || ''
  const navHint = currentPageNeedsConfig
    ? (currentPageInfo.summary.migrationPending
      ? '旧配置待确认：请在右侧「修改模型配置」里核对并勾选确认。'
      : '先完成模型配置：点右侧「修改模型配置」填写模型文件。')
    : (currentPageKind === 'ideogram4' && tab === 'image'
      ? '用 Ideogram 4.6 从文字生成图片；生成结果保存在输出目录的 image 文件夹。'
      : (currentPageKind === 'ideogram4' && tab === 'imgedit'
        ? '用 Ideogram 4.6 按参考图改图；结果和文生图保存在同一个 image 文件夹。'
        : (currentPageKind === 'ideogram4' && tab === 'redraw'
          ? '用 Ideogram 4.6 对单张底图重绘；结果保存在同一个 image 文件夹。'
          : (TAB_HINTS[tab] || ''))))
  const startEngineAtPage = (targetPage, displayLabel) => run(async () => {
    await ensureEngineForPage(targetPage)
    const targetInfo = modelPages[targetPage]
    const targetLabel = displayLabel
      || (targetInfo && targetInfo.label) || MODEL_PAGE_LABELS[targetPage] || targetPage
    const targetVersion = targetInfo && targetInfo.summary && targetInfo.summary.versionName
    flash('引擎启动成功：' + targetLabel + (targetVersion ? ' · ' + targetVersion : ''), c.ok)
  })
  const startEngineFromControl = (targetPage, switchTab) => {
    if (switchTab) navigateTab(targetPage)
    const targetFunction = currentFunction && currentFunction.pageId === targetPage
      ? currentFunction : null
    startEngineAtPage(targetPage, targetFunction && targetFunction.label)
  }
  const chooseStartFunctionVersion = (functionId, versionId) => run(async () => {
    const startTab = tabRef.current
    const targetFunction = FUNCTION_BY_ID[functionId]
    if (!targetFunction) throw new Error('找不到这个功能')
    const targetPage = targetFunction.pageId
    const targetInfo = modelPages[targetPage]
    if (!targetInfo) throw new Error('找不到这个功能的模型配置')
    const targetVersion = Array.isArray(targetInfo.versions)
      ? targetInfo.versions.find((item) => item.id === versionId)
      : null
    if (!targetVersion) throw new Error('找不到这个模型版本')
    const activeChanged = targetInfo.activeVersionId !== versionId
    if (activeChanged) {
      await call('POST', '/model-config/active', { page: targetPage, versionId })
    }
    if (activeChanged) await refresh()
    if (tabRef.current === startTab) navigateTab(targetFunction.tab)
    if (targetFunction.id === 'upscale') {
      flash('已选择超分模型版本：' + targetVersion.name + '；引擎运行时自动走 HTTP 独立超分（免停机），停止时走 CLI 模式', c.ok)
      return
    }
    flash('已选择 ' + targetFunction.label + ' · ' + targetVersion.name
      + '；请点击「启动当前功能引擎」', c.ok)
  })
  const configureEnginePage = (targetPage, switchTab) => {
    if (switchTab) navigateTab(targetPage)
    const info = modelPages[targetPage]
    openModelEditor(targetPage, (info && info.activeVersionId) || '')
  }
  const hasOpenModal = Boolean(
    playing || metaDetail || (tab === 'remake' && remakeTool) || presetForm || settingsForm || llmModal || llmDeleteConfirm
    || comfyDirHint || zoom || (redrawMaskOpen && imageRedrawSource) || helpModal
    || mergeList || presetCloseOpen || modelConfigHome || modelEditor
    || promptManager || imageTemplateManager || preflight || clearOpen
    || reloadConfirmOpen || pendingDelete || pendingImageDelete
    || workbenchSettingsOpen || logViewerOpen || devMode.devDialogOpen,
  )
  const remakeToolOverlay = tab === 'remake' && remakeTool
    ? h('div', {
        key: 'tool-modal',
        className: 'tw-panel-overlay',
        style: {
          background: 'rgba(0,0,0,0.55)', zIndex: 10000,
          display: 'grid', placeItems: 'center', padding: 18,
        },
        onClick: (event) => { if (event.target === event.currentTarget) setRemakeTool(null) },
      },
      h('section', {
        className: 'tw-card',
        style: {
          padding: 16, display: 'grid', gap: 12, width: 'min(400px, 100%)',
          maxHeight: '100%', overflowY: 'auto', boxSizing: 'border-box',
        },
      },
      h('div', { style: { fontSize: 13, fontWeight: 600 } },
        remakeTool.type === 'trim' ? '截取片段' : '压缩 / 转码'),
      h('div', { style: { fontSize: 11.5, color: c.text2 } },
        remakeTool.type === 'trim'
          ? '取一段做新的引导视频（Viggle 建议 3–12 秒）'
          : '重新编码成更小的文件；高度留空则保持原分辨率'),
      remakeTool.type === 'trim'
        ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12 } },
            h('span', { style: { color: c.text2 } }, '从'),
            h('input', {
              value: remakeTool.start, inputMode: 'decimal',
              onChange: (event) => setRemakeTool((prev) => Object.assign({}, prev, { start: event.target.value })),
              style: { width: 78, flex: '1 1 72px', minWidth: 0, padding: '5px 10px', borderRadius: 8, fontSize: 12, color: c.text, background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border, outline: 'none', boxSizing: 'border-box' },
            }),
            h('span', { style: { color: c.text2 } }, '秒 到'),
            h('input', {
              value: remakeTool.end, inputMode: 'decimal',
              onChange: (event) => setRemakeTool((prev) => Object.assign({}, prev, { end: event.target.value })),
              style: { width: 78, flex: '1 1 72px', minWidth: 0, padding: '5px 10px', borderRadius: 8, fontSize: 12, color: c.text, background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border, outline: 'none', boxSizing: 'border-box' },
            }),
            h('span', { style: { color: c.text2 } }, '秒'))
        : h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12 } },
            h('span', { style: { color: c.text2 } }, 'CRF'),
            h('input', {
              value: remakeTool.crf, inputMode: 'numeric',
              onChange: (event) => setRemakeTool((prev) => Object.assign({}, prev, { crf: event.target.value })),
              style: { width: 78, flex: '1 1 72px', minWidth: 0, padding: '5px 10px', borderRadius: 8, fontSize: 12, color: c.text, background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border, outline: 'none', boxSizing: 'border-box' },
            }),
            h('span', { style: { color: c.text2 } }, '高度'),
            h('input', {
              value: remakeTool.height, inputMode: 'numeric', placeholder: '保持',
              onChange: (event) => setRemakeTool((prev) => Object.assign({}, prev, { height: event.target.value })),
              style: { width: 78, flex: '1 1 72px', minWidth: 0, padding: '5px 10px', borderRadius: 8, fontSize: 12, color: c.text, background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border, outline: 'none', boxSizing: 'border-box' },
            })),
      h('div', { style: { display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' } },
        button('取消', () => setRemakeTool(null)),
        button('开始', () => {
          const runner = remakeToolRunnerRef.current
          if (!runner) return
          if (remakeTool.type === 'trim') {
            runner({ action: 'trim', start: Number(remakeTool.start) || 0, end: Number(remakeTool.end) || 0 })
          } else {
            runner({ action: 'transcode', crf: Number(remakeTool.crf) || 20, height: Number(remakeTool.height) || 0 })
          }
        }, { primary: true }))))
    : null

  // Shared Panel render context passed to extracted workflow tabs and inline modals.
  const panelViewCtx = {
    DEFAULT_ENGINE_OPTS, acceptAudio, acceptRedrawBase, activePromptProfile, addLongSegment,
    addShot, appendImageEditSlot, appendImageRedrawRefSlot, askDelete, audioPanelsOpen, autoAspectFor, busy,
    cancelLongFilm, changePromptProfile, clearImageEditRef, clearImageRedrawRef, clearLongFirstDims, clips,
    closeLlmModal, closePresetForm, continueFromFrame, discoverCustomModels, emptyProviderDraft,
    engine, ensureEngineForPage, estimate, flash, form, framesFor, imageAspect, imageBusyNow,
    imageClips, imageCount, imageEditActive, imageEditAspect, imageEditCount, imageEditDims,
    imageEditMP, imageEditName, imageEditPrompt, imageEditPromptBusy, imageEditPromptSettings,
    imageEditPromptUndo, imageEditSeed, imageEditSources, imageField, imageMP, imageName,
    imageEditSnapback, imageOutputQuality,
    imagePageInfo, imageOutcomes, imageProgress, imagePrompt, imagePromptBusy, imagePromptFeedback, imagePromptUndo, imageRedrawCount,
    imageRedrawDenoise, imageRedrawDims, imageRedrawFacefix, imageRedrawFocus, imageRedrawMask,
    imageRedrawMaskDims, imageRedrawMaskFeather, imageRedrawMaskGrow, imageRedrawMaskInvert,
    imageRedrawName, imageRedrawPrompt, imageRedrawPromptBusy, imageRedrawPromptSettings,
    imageRedrawPromptUndo, imageRedrawRefs, imageRedrawSeed, imageRedrawSource, imageResults,
    imageSeed, imageSelected, imageTextPromptSettings, llmModal, loadAllImagesForUpscale,
    loadLlmModalData, longFilmInfo, longFilmJob, longFirstDims, longForm, longPromptBusy, longPromptFeedback, longShotOf, longSlot,
    onLongFirstMeta,
    longWriteSegments, modelPages, moveLongSegment, mpFor, nextLlmRowKey, openImageTemplateManager,
    openPresetForm, openPromptManager, openRedrawMaskEditor, outputs, pageInfo, pageSelected,
    pager, patchLongSegment, patchShot, presetDrafts, presetForm, presetTextEncoder, promptBusy, promptFeedbackByShot,
    promptProfilesForGroup, refresh, remakeActiveRef, remakeAspect, remakeBase, remakeBaseAt,
    remakeBaseFrame, remakeGuide, remakeGuideFps, remakeGuideFrames, remakeGuideH,
    remakeGuideSeconds, remakeGuideW, remakeIdea, remakeMP, remakePinsOpen, remakePrompt,
    remakePromptBusy, remakePromptFeedback, remakeRefs, remakeRefmods, remakeSkillNotes, remakeToolResult, remakeToolRunnerRef,
    remakeUpload, removeImageEditSlot, removeImageRedrawRefSlot, removeLongSegment, removeShot,
    renderTaskPanel, replaceImageEditRef, replaceImageRedrawRef, run, runPrompt,
    saveCustomProvider, saveLlmSelection, savePresetForm, saveSettings, sceneActiveRef,
    sceneAspect, sceneFps, sceneFrames, sceneGuide, sceneMP, scenePrompt, scenePxH, scenePxW,
    sceneRefs, sceneSeconds, sceneUpload, selected, setAllLongSeconds, setAudioPanelsOpen,
    setImageAspect, setImageCount, setImageEditActive, setImageEditAspect, setImageEditCount,
    setImageEditDims, setImageEditMP, setImageEditName, setImageEditPrompt, setImageEditPromptBusy,
    setImageEditPromptSettings, setImageEditPromptUndo, setImageEditSeed, setImageMP, setImageName,
    setImageEditSnapback, setImageOutputQuality,
    setImagePage, setImageOutcomes, setImageProgress, setImagePrompt, setImagePromptBusy, setImagePromptFeedback, setImagePromptUndo,
    setImageRedrawCount, setImageRedrawDenoise, setImageRedrawDims, setImageRedrawFacefix,
    setImageRedrawFocus, setImageRedrawMask, setImageRedrawMaskDims, setImageRedrawMaskFeather,
    setImageRedrawMaskGrow, setImageRedrawMaskInvert, setImageRedrawName, setImageRedrawPrompt,
    setImageRedrawPromptBusy, setImageRedrawPromptSettings, setImageRedrawPromptUndo,
    setImageRedrawSeed, setImageRedrawSource, setImageResults, setImageSeed, setImageSelected,
    setImageTextPromptSettings, setLlmDeleteConfirm, setLlmModal, setLongForm, setLongPromptFeedback, setLongSegmentCount,
    setLongSlot, setMergeList, setMetaDetail, setPendingImageDelete, setPlaying, setPresetForm,
    historyRefreshTick,
    setPresetTextEncoder, setRemakeActiveRef, setRemakeAspect, setRemakeBase, setRemakeBaseAt,
    setRemakeBaseFrame, setRemakeGuide, setRemakeGuideFps, setRemakeGuideFrames, setRemakeGuideH,
    setRemakeGuideSeconds, setRemakeGuideW, setRemakeIdea, setRemakeMP, setRemakePinsOpen,
    setPromptFeedbackByShot, setRemakePrompt, setRemakePromptBusy, setRemakePromptFeedback, setRemakeRefs, setRemakeRefmods, setRemakeSkillNotes, setRemakeTool,
    setRemakeToolResult, setRemakeUpload, setSceneActiveRef, setSceneAspect, setSceneFps,
    setSceneFrames, setSceneGuide, setSceneMP, setScenePrompt, setScenePxH, setScenePxW,
    setSceneRefs, setSceneSeconds, setSceneUpload, setSelected, setSettingsForm, setTab,
    navigateTab, returnOrigin, returnFromLibrary,
    setUndoMap, setUpscaleExtra, setUpscaleLibraryImages, setUpscaleSel, setUpscaleSourceKind,
    setWorkbenchSettingsOpen, setLogViewerOpen, logViewerOpen, setZoom, settingsForm, shellRef, sizeFor, splitLongMaster,
    startLongFilm, state, submitShot, suggestLlmRoute, toggleImageSelected, toggleImageTools,
    toggleSelected, undoMap, updateProviderDraft, uploadLongFirst, upscaleExtra,
    upscaleLibraryImages, upscaleSel, upscaleSourceKind, upscalesActiveNow, videoAudioMeta,
    workInProgress, workbenchSettingsOpen, devMode,
  }
  const { shotCard, shotTasks, addBlock } = createShotTabRenderers(panelViewCtx)
  const { imageView, imageLibraryView } = createImageTabRenderers(panelViewCtx)
  const longVideoView = () => renderLongVideoTab(panelViewCtx)
  const upscaleView = () => renderUpscaleTab(panelViewCtx)
  const remakeView = () => renderRemakeTab(panelViewCtx)
  const sceneView = () => renderSceneTab(panelViewCtx)

  return h(ShellMenuContext.Provider, { value: shellMenuApi },
    h('div', {
      ref: shellRef,
      className: 'tw-shell',
    },
    h('div', {
      ref: panelRootRef,
      className: 'tw-panel-root' + (hasOpenModal ? ' is-locked' : ''),
    },
    h('div', { ref: columnRef, className: 'tw-panel' },
      h('div', { className: 'tw-head-bar' },
        h('div', { className: 'tw-head-brand' },
          h('h1', { style: { margin: 0, fontSize: 19, fontWeight: 600, letterSpacing: '-0.01em' } }, '创作台'),
          h('span', { style: { fontSize: 13, color: c.text2 } }, 'MiniMax-H3 本地引擎')),
        h('div', { className: 'tw-head-tools' },
          h('button', {
            type: 'button',
            className: 'tw-head-link',
            title: '查看创作台的说明',
            onClick: () => setHelpModal('guide'),
          }, '说明文档'),
          h('button', {
            type: 'button',
            className: 'tw-head-link',
            title: '模型下载地址：国内 HF 镜像 / 国外 Hugging Face；含 H3-Image 兼容说明',
            onClick: () => setHelpModal('models'),
          }, '模型下载'),
          h('button', {
            type: 'button',
            className: 'tw-head-link',
            title: '感谢 tela 团队',
            onClick: () => setHelpModal('thanks'),
          }, '致谢'),
          h('span', { className: 'tw-head-sep', 'aria-hidden': true }),
          h('button', {
            type: 'button',
            className: 'tw-head-btn',
            title: (() => {
              const active = state && state.engine && state.engine.model ? state.engine.model : null
              const cfg = state && state.engine && state.engine.llmConfig ? state.engine.llmConfig : null
              if (active && active.provider && (active.model || active.source === 'ntr')) {
                const effortSuffix = active.reasoningEffort ? ' · ' + active.reasoningEffort : ''
                const label = active.provider + (active.model ? '/' + active.model : (uiLang === 'en' ? ' (agent default)' : '（默认模型）')) + effortSuffix
                if (active.source === 'ntr' || (cfg && cfg.mode === 'ntr')) {
                  return (uiLang === 'en' ? 'Current NTR ACP: ' : '当前 NTR ACP：') + label
                }
                return (cfg && cfg.mode === 'dsh'
                  ? (uiLang === 'en' ? 'Current Tela LLM: ' : '当前 Tela LLM：')
                  : (uiLang === 'en' ? 'Following DSH default: ' : '跟随 DSH 默认：'))
                  + label
              }
              return uiLang === 'en'
                ? 'Configure the chat model used for prompt expansion, long-video planning, and person replacement'
                : '配置用于 AI 扩写、长视频规划、人物替换的对话模型'
            })(),
            onClick: () => openLlmModal('select'),
          }, uiLang === 'en' ? 'LLM Settings' : 'LLM 设置'),
          h('button', {
            type: 'button',
            className: 'tw-head-btn',
            title: uiLang === 'en'
              ? 'Workbench interface preferences (shortcut icon, language, auto-save, DSH local image tools). Takes effect immediately.'
              : '工作台界面与插件偏好（快捷图标、语言、自动保存、DSH 本地生图开关），修改后立即生效',
            onClick: () => setWorkbenchSettingsOpen(true),
          }, uiLang === 'en' ? 'Workbench Settings' : '工作台设置'),
          h('div', { className: 'tw-head-split' },
            h('button', {
              type: 'button',
              className: 'tw-head-btn',
              disabled: reloadingPlugin,
              title: '重新读取引擎状态、视频库、图片库和超分列表（不会离开当前页签）',
              onClick: softRefresh,
            }, reloadingPlugin ? '重载中…' : '刷新'),
            h('button', {
              ref: refreshMenuBtnRef,
              type: 'button',
              className: 'tw-head-btn tw-head-split-caret',
              disabled: reloadingPlugin,
              'aria-label': uiLang === 'en' ? 'Refresh or reload plugin' : '刷新或重载插件',
              'aria-haspopup': 'menu',
              'aria-controls': refreshMenuOpen ? 'tw-refresh-menu' : undefined,
              'aria-expanded': refreshMenuOpen,
              title: uiLang === 'en' ? 'More refresh & reload options' : '更多刷新与重载选项',
              onClick: toggleRefreshMenu,
            }, '▾')),
          h('button', {
            type: 'button',
            className: 'tw-head-btn is-danger',
            title: uiLang === 'en'
              ? 'Clear the workbench drafts, Person replacement results, and completed/failed upscale records; configuration and generated files are untouched'
              : '清空工作台里填写的草稿、人物替换结果和已完成/已失败的超分记录（不会动配置和已生成的文件）',
            onClick: () => setClearOpen(true),
          }, '清空草稿…')),
        h('div', { className: 'tw-head-mobile-actions' },
          h('button', {
            type: 'button',
            className: 'tw-head-icon-btn',
            disabled: reloadingPlugin,
            'aria-label': uiLang === 'en' ? 'Refresh' : '刷新',
            title: uiLang === 'en' ? 'Refresh' : '刷新',
            onClick: softRefresh,
          },
          h('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
            h('path', { d: 'M21 12a9 9 0 1 1-2.64-6.36' }),
            h('path', { d: 'M21 3v6h-6' }))),
          h('button', {
            ref: mobileMenuBtnRef,
            type: 'button',
            className: 'tw-head-icon-btn',
            'aria-label': uiLang === 'en' ? 'More actions' : '更多操作',
            'aria-haspopup': 'menu',
            'aria-controls': mobileMenuOpen ? 'tw-head-menu' : undefined,
            'aria-expanded': mobileMenuOpen,
            onClick: toggleMobileMenu,
          },
          h('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'currentColor', 'aria-hidden': true },
            h('circle', { cx: 5, cy: 12, r: 1.8 }),
            h('circle', { cx: 12, cy: 12, r: 1.8 }),
            h('circle', { cx: 19, cy: 12, r: 1.8 }))))),
      // Machine telemetry (collapsible on narrow screens). The DSH image-tools
      // switch lives exclusively in Workbench Settings; anomalies still show below.
      (() => {
        const sys = state && state.sys
        if (!sys) return null
        const gb = (mb) => (mb === null || mb === undefined ? '—' : (mb / 1024).toFixed(1) + 'G')
        const cell = (label, value, tone) => h('span', { style: { whiteSpace: 'nowrap' } },
          h('span', { style: { color: c.text2 } }, label + ' '),
          h('span', { style: { color: tone || c.text, fontFamily: mono, fontWeight: 500, fontVariantNumeric: 'tabular-nums' } }, value))
        const vramRatio = sys.vramUsedMB && sys.vramTotalMB ? sys.vramUsedMB / sys.vramTotalMB : 0
        const ramRatio = sys.ramTotalMB ? (sys.ramTotalMB - sys.ramFreeMB) / sys.ramTotalMB : 0
        const vramTone = vramRatio >= 0.9 ? c.error : vramRatio >= 0.7 ? c.warn : (vramRatio >= 0.15 ? c.brand : c.text)
        const gpuTone = sys.gpuUtil === null ? c.text : sys.gpuUtil >= 90 ? c.error : sys.gpuUtil >= 60 ? c.warn : sys.gpuUtil >= 10 ? c.brand : c.text
        const tempTone = sys.gpuTempC === null ? c.text : sys.gpuTempC >= 85 ? c.error : sys.gpuTempC >= 72 ? c.warn : c.text
        const ramTone = ramRatio >= 0.9 ? c.error : ramRatio >= 0.75 ? c.warn : c.text
        return h('div', {
          className: 'tw-strip' + (mobileEngineOpen ? ' is-open' : ''),
        },
        h('div', { className: 'tw-strip-sys' },
          cell('显存', gb(sys.vramUsedMB) + ' / ' + gb(sys.vramTotalMB), vramTone),
          cell('GPU', sys.gpuUtil === null ? '—' : sys.gpuUtil + '%', gpuTone),
          cell('温度', sys.gpuTempC === null ? '—' : sys.gpuTempC + '°C', tempTone),
          cell('内存', gb(sys.ramTotalMB - sys.ramFreeMB) + ' / ' + gb(sys.ramTotalMB), ramTone),
          h('span', {
            style: {
              color: c.text2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              flex: '0 1 auto', minWidth: 0,
            },
          }, sys.gpuName || '')))
      })(),
      (() => {
        const info = state && state.imageTools ? state.imageTools : null
        if (!info || !info.anomaly) return null
        const detail = String(info.errorDetail || info.error || (uiLang === 'en' ? 'configuration error' : '配置异常'))
        const targetPage = (info.pageId === 'image' || info.pageId === 'imgedit') ? info.pageId : ''
        const readyPages = Array.isArray(info.readyPages) ? info.readyPages : []
        const hasText = readyPages.includes('image')
        const activeLabel = uiLang === 'en'
          ? (hasText ? 'text to image' : 'image edit')
          : (hasText ? '文生图' : '图生图')
        const prefix = (info.enabled && info.ready && info.partial)
          ? (uiLang === 'en'
              ? ('DSH local image generation / editing partially enabled (' + activeLabel + ' only): ')
              : ('DSH 本地生图 / 改图能力已部分开启（当前仅启用' + activeLabel + '）：'))
          : (info.enabled
              ? (uiLang === 'en' ? 'DSH local image generation / editing issue: ' : 'DSH 本地生图 / 改图能力异常：')
              : (uiLang === 'en'
                  ? 'DSH local image generation / editing was turned off automatically: '
                  : 'DSH 本地生图 / 改图能力已自动关闭：'))
        const btnStyle = {
          flex: '0 0 auto', padding: '3px 10px', borderRadius: 6,
          border: '1px solid ' + c.borderStrong, background: c.layer2,
          color: c.text, fontSize: 12, lineHeight: 1.4, fontWeight: 500,
          cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.55 : 1,
          whiteSpace: 'nowrap',
        }
        return h('div', {
          role: 'status',
          style: {
            display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
            padding: '8px 12px', borderRadius: 10,
            border: '1px solid color-mix(in srgb, ' + c.warn + ' 45%, transparent)',
            background: 'color-mix(in srgb, ' + c.warn + ' 10%, transparent)',
            color: c.warn, fontSize: 12.5, lineHeight: 1.5,
          },
        },
        h('span', {
          'aria-hidden': true,
          style: { width: 7, height: 7, borderRadius: '50%', background: c.warn, flex: '0 0 auto' },
        }),
        h('span', { style: { flex: '1 1 260px', minWidth: 0, overflowWrap: 'anywhere' } }, prefix + detail),
        h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, marginLeft: 'auto', flex: '0 0 auto' } },
          targetPage ? h('button', {
            type: 'button',
            disabled: busy,
            style: btnStyle,
            onClick: () => {
              const targetInfo = modelPages[targetPage]
              const versions = targetInfo && Array.isArray(targetInfo.versions) ? targetInfo.versions : []
              const activeVersionId = (targetInfo && targetInfo.activeVersionId) || ''
              if (versions.length === 0) {
                openModelEditor(targetPage, '', { startNew: true })
              } else {
                openModelEditor(targetPage, activeVersionId || versions[0].id)
              }
            },
          }, uiLang === 'en' ? 'Open config' : '查看配置') : null,
          h('button', {
            type: 'button',
            disabled: busy,
            style: btnStyle,
            onClick: dismissImageToolsIssue,
          }, uiLang === 'en' ? 'Dismiss' : '关闭')))
      })(),
      h(EngineCard, {
        engine, busy, checking: checkingUpdate, onCheck: checkUpdate,
        updateInfo,
        onDismissUpdate: () => setUpdateInfo(null),
        workRunning: workInProgress,
        onSettings: openSettings,
        onInstallTela: installTela,
        installingTela,
        onPickTela: pickTela,
        onCancelInstall: cancelInstall,
        onInstallFfmpeg: installFfmpeg,
        onCancelFfmpeg: cancelFfmpeg,
        modelStatus: h(EngineModelBar, {
          tab, pages: modelPages, engine, busy, workRunning: workInProgress,
          onSwitch: switchCurrentEngine,
        }),
        startControl: currentEnginePageId ? h(EngineStartControl, {
          key: 'start-' + tab,
          pageId: currentEnginePageId,
          functionId: currentFunction ? currentFunction.id : null,
          pages: modelPages,
          engine,
          busy,
          workRunning: workInProgress,
          onStart: startEngineFromControl,
          onChooseVersion: chooseStartFunctionVersion,
          onConfigure: configureEnginePage,
          panelRef: shellRef,
        }) : null,
        startDisabled: !currentEnginePageId,
        startTitle: tab === 'upscale'
          ? '超分默认自动切换：引擎运行时走 HTTP 独立超分（免停机），停止时走 CLI 独占模式'
          : '当前页签没有可启动的模型；请切到首尾帧 / 参考图 / 长视频 / 人物替换 / 场景替换等功能',
        mobileExpanded: mobileEngineOpen,
        onToggleMobileExpanded: () => setMobileEngineOpen((v) => !v),
        mobileSysSummary: (() => {
          const sys = state && state.sys
          if (!sys) return ''
          const gb = (mb) => (mb === null || mb === undefined ? '—' : (mb / 1024).toFixed(1) + 'G')
          const parts = []
          if (sys.vramTotalMB) parts.push((uiLang === 'en' ? 'VRAM ' : '显存 ') + gb(sys.vramUsedMB) + '/' + gb(sys.vramTotalMB))
          if (sys.gpuUtil !== null && sys.gpuUtil !== undefined) parts.push('GPU ' + sys.gpuUtil + '%')
          if (sys.gpuTempC !== null && sys.gpuTempC !== undefined) parts.push(sys.gpuTempC + '°C')
          return parts.join(' · ')
        })(),
        mobileModelLabel: (() => {
          if (!currentEnginePageId) return ''
          const info = modelPages[currentEnginePageId]
          const fnLabel = currentFunction ? currentFunction.label : ''
          const verName = info && info.summary && info.summary.versionName ? info.summary.versionName : ''
          return [fnLabel, verName].filter(Boolean).join(' · ')
        })(),
        mobileAlert: Boolean(currentPageNeedsConfig),
        mobileNeedsConfig: currentPageNeedsConfig,
        onMobileConfigure: () => {
          if (currentEnginePageId) configureEnginePage(currentEnginePageId, false)
          else openModelHome()
        },
        utilityTabs,
        activeTab: tab,
        onSetTab: (id) => {
          if (id === tab) return
          navigateTab(id)
        },
        onStart: () => {
          if (currentEnginePageId) startEngineAtPage(currentEnginePageId)
        },
        onStop: () => run(() => call('POST', '/engine/stop')),
        onScan: scanTela, scanning,
        onFree: () => run(async () => {
          await call('POST', '/free')
          flash('显存已释放，进程保留；下次出片约 0.5 秒恢复')
        }),
        resources: engine.resources || { vramBudget: 'auto', gpuLimit: 100 },
        vramTotalMB: state && state.sys ? state.sys.vramTotalMB : null,
        onResources: (patch) => run(async () => {
          await call('POST', '/resources', patch)
          flash('已保存，重启引擎后生效', c.warn)
        }),
      }),
      // Tabs and their hint live on ONE card, so the caption belongs to the
      // navigation instead of floating on the page background below it.
      h('div', {
        ref: navCardRef,
        className: 'tw-card tw-nav-card',
        // Pulled up so the navigation hugs the queue below it (6px instead of
        // the 16px column rhythm), which reads as "tab bar + its panel".
        style: { padding: '10px 12px', display: 'grid', gap: 8 },
      },
      h('div', { className: 'tw-nav' },
        h('div', { className: 'tw-nav-scroll-wrap' },
          navOverflow.left ? h('button', {
            type: 'button',
            className: 'tw-nav-arrow is-left',
            'aria-label': uiLang === 'en' ? 'Scroll tabs left' : '向左滚动标签',
            title: uiLang === 'en' ? 'Scroll tabs left' : '向左滚动标签',
            onClick: () => {
              const el = navScrollRef.current
              if (el) el.scrollBy({ left: -Math.max(160, Math.round(el.clientWidth * 0.6)), behavior: 'smooth' })
            },
          },
          h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
            h('path', { d: 'M10 3.5 5.5 8 10 12.5' }))) : null,
          h('div', {
            ref: navScrollRef,
            className: 'tw-nav-scroll'
              + (navOverflow.left ? ' has-fade-left' : '')
              + (navOverflow.right ? ' has-fade-right' : ''),
          },
            tabs.map(([id, label]) => h('button', {
              key: id,
              type: 'button',
              onClick: () => { if (id !== tab) navigateTab(id) },
              className: 'tw-nav-tab' + (tab === id ? ' is-active' : ''),
              'aria-current': tab === id ? 'page' : undefined,
              title: label,
            }, label))),
          navOverflow.right ? h('button', {
            type: 'button',
            className: 'tw-nav-arrow is-right',
            'aria-label': uiLang === 'en' ? 'Scroll tabs right' : '向右滚动标签',
            title: uiLang === 'en' ? 'Scroll tabs right' : '向右滚动标签',
            onClick: () => {
              const el = navScrollRef.current
              if (el) el.scrollBy({ left: Math.max(160, Math.round(el.clientWidth * 0.6)), behavior: 'smooth' })
            },
          },
          h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
            h('path', { d: 'M6 3.5 10.5 8 6 12.5' }))) : null),
        h('button', {
          type: 'button',
          className: 'tw-nav-config' + (currentPageNeedsConfig ? ' needs-config' : ''),
          title: '修改模型配置：模型文件、版本和采样参数',
          onClick: openModelHome,
        },
        h('span', { className: 'tw-nav-config-icon', 'aria-hidden': 'true' },
          h('svg', {
            viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none',
            stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round',
          },
          h('path', { d: 'M4 7h8M17 7h3M4 17h3M12 17h8' }),
          h('circle', { cx: 15, cy: 7, r: 2.4 }),
          h('circle', { cx: 9, cy: 17, r: 2.4 }))),
        h('span', { className: 'tw-nav-config-title' }, '修改模型配置'),
        h('span', { className: 'tw-nav-config-sub' }, '模型文件 · 版本 · 参数'))),
      (() => {
        const navPageId = NAV_PAGE_FOR_TAB[tab] || null
        const navPageInfo = navPageId ? (modelPages[navPageId] || null) : null
        const navTabLabel = (tabs.find(([id]) => id === tab) || [])[1] || ''
        return h('div', {
          className: 'tw-nav-meta' + (navPageId && navPageInfo ? '' : ' is-empty'),
        },
        h('div', { className: 'tw-nav-hint', title: navHint }, navHint),
        navPageId && navPageInfo
          ? h(ModelVersionSwitcher, {
              key: navPageId + ':' + tab,
              tabLabel: navTabLabel,
              pageId: navPageId,
              pageInfo: navPageInfo,
              busy, workRunning: workInProgress,
              onActivate: activateModelVersion,
              onOpenConfig: () => openModelHome(),
              onNewVersion: (pageId) => openModelEditor(pageId, '', { startNew: true }),
              panelRef: shellRef,
            })
          : null)
      })(),
      h('div', { className: 'tw-nav-subbar' },
        h('div', { className: 'tw-nav-util-links' },
          utilityTabs.map(([id, label]) => h('button', {
            key: 'm-' + id,
            type: 'button',
            className: 'tw-nav-util-btn' + (tab === id ? ' is-active' : ''),
            'aria-current': tab === id ? 'page' : undefined,
            onClick: () => { if (id !== tab) navigateTab(id) },
          }, label))),
        h('button', {
          type: 'button',
          className: 'tw-nav-config-compact' + (currentPageNeedsConfig ? ' needs-config' : ''),
          title: '修改模型配置：模型文件、版本和采样参数',
          onClick: openModelHome,
        },
        h('svg', { viewBox: '0 0 24 24', width: 14, height: 14, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', 'aria-hidden': true },
          h('path', { d: 'M4 7h8M17 7h3M4 17h3M12 17h8' }),
          h('circle', { cx: 15, cy: 7, r: 2.3 }),
          h('circle', { cx: 9, cy: 17, r: 2.3 })),
        h('span', null, uiLang === 'en' ? 'Models' : '模型配置')))),
      h('div', { key: tab, className: 'tw-tab-stage' },
      tab === 'fl' || tab === 'ref' ? h('div', { style: { display: 'grid', gap: 16 } },
        currentPageInfo && currentPageInfo.summary && currentPageInfo.summary.kind === 'latent'
          ? h('div', {
              style: {
                padding: '10px 12px', borderRadius: 10, border: '1px solid ' + c.borderStrong,
                background: c.layer2, display: 'grid', gap: 4, fontSize: 11.5, lineHeight: 1.7,
              },
            },
            h('div', { style: { color: currentPageInfo.summary.ok ? c.text : c.warn, fontWeight: 600 } },
    currentPageInfo.summary.ok ? '二采已启用' : '二采尚未配置完整'),
            !currentPageInfo.summary.ok
              ? h('div', { style: { color: c.warn } },
                  '请先在「修改模型配置」里补全或修正模型文件和采样参数；当前还不能生成。')
              : null,
            h('div', null,
              h('span', { style: { color: c.ok, fontWeight: 600, marginRight: 6 } }, '可用'),
              '标准 H3 的首尾帧（含文生、首帧、尾帧）和参考图（Ref2VA，含参考图/视频/音频），可搭配 Pika 或其它兼容 LoRA；按模型总步数自由拆分（一采 + 二采 = 总步数）；普通音频生成。'),
            h('div', null,
              h('span', { style: { color: c.error, fontWeight: 600, marginRight: 6 } }, '不可用'),
    'Pi-H3 1.5（DWD）、人物替换、场景替换、重绘/局部重绘、分窗长视频、文生图/改图、成品超分。'))
          : null,
        h('div', {
          onPaste, onDrop,
          onDragOver: (event) => event.preventDefault(),
          style: { display: 'grid', gap: 12 },
        },
          form.shots.map((shot, index) => h('div', {
            key: shot.id + '-block',
            style: { display: 'grid', gap: 10 },
          },
          shotCard(shot, index, tab),
          shotTasks(shot))),
          // One add button, at the bottom of the queue: repeating it under
          // every clip made the list look like it grew another one each time.
          addBlock(),
        ),
      ) : null,
      tab === 'outputs' ? renderLibraryTab(panelViewCtx) : null,
      tab === 'images' ? imageLibraryView() : null,
      tab === 'history' ? renderHistoryTab(panelViewCtx) : null,
      tab === 'inspiration' ? renderInspirationTab({
        flash,
        onSendToWorkflow: sendInspirationToWorkflow,
        onZoom: (target) => setZoom(target),
        getActiveDraftPaths: collectActiveDraftPaths,
        usedTick: inspUsedTick,
        devMode,
        onOpenWorkbenchSettings: () => setWorkbenchSettingsOpen(true),
      }) : null,
  tab === 'feature' ? longVideoView() : null,
  tab === 'image' ? imageView('text') : null,
  tab === 'imgedit' ? imageView('edit') : null,
  tab === 'redraw' ? imageView('redraw') : null,
  tab === 'upscale' ? upscaleView() : null,
  tab === 'scene' ? sceneView() : null,
      tab === 'remake' ? remakeView() : null,
      tab === 'logs' ? h('pre', {
        style: {
          margin: 0, padding: 16, borderRadius: 12, fontSize: 11.5, lineHeight: 1.5,
          background: c.layer1, border: '1px solid ' + c.border, color: c.text2,
          fontFamily: mono, whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 520, overflow: 'auto',
        },
      }, log.length ? log.join('\n') : '（引擎未启动）') : null,
      ),
    ),
    ),
    // Floating dropdown menu layer: direct child of .tw-shell, outside the
    // scrolled .tw-panel-root and outside .tw-nav-scroll's mask context.
    shellMenu ? h('div', { className: 'tw-shell-menu-layer' }, shellMenu.node) : null,
    // Toast / engine-starting stack sits at bottom-center on the main workbench
    // so it never covers header utility actions, and moves to top-center when a
    // modal is open so it never blocks bottom-row Cancel/Save buttons.
    toast || engine.status === 'starting' ? h('div', {
      style: {
        position: 'absolute',
        top: hasOpenModal ? 12 : undefined,
        bottom: hasOpenModal ? undefined : 18,
        left: '50%',
        transform: 'translateX(-50%)', zIndex: 10010,
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10,
        pointerEvents: 'none', maxWidth: 'min(760px, calc(100% - 24px))', width: 'max-content',
      },
    },
    engine.status === 'starting' ? h('div', {
      style: {
        display: 'flex', alignItems: 'center', gap: 10, padding: '12px 20px', borderRadius: 12,
        fontSize: 13.5, color: c.warn, background: c.layer1, border: '1px solid ' + c.warn,
        boxShadow: '0 12px 36px rgba(0,0,0,0.22)', maxWidth: '100%', boxSizing: 'border-box',
      },
    },
    h('span', { style: { width: 8, height: 8, borderRadius: 999, background: c.warn, flex: '0 0 auto' } }),
    h('span', { style: { minWidth: 0, overflowWrap: 'break-word' } }, '引擎正在启动或切换模型，加载约 19 GB 权重，通常 20–30 秒，请勿重复点击')) : null,
    toast ? h('div', {
      style: {
        display: 'flex', alignItems: 'center', gap: 10, padding: '12px 20px',
        borderRadius: 12,
        fontSize: 13.5, color: toast.tone, background: c.layer1, border: '1px solid ' + toast.tone,
        boxShadow: '0 12px 36px rgba(0,0,0,0.22)',
        maxWidth: '100%',
        pointerEvents: 'auto', userSelect: 'text', cursor: 'text', boxSizing: 'border-box',
      },
    },
    h('span', {
      style: { width: 8, height: 8, borderRadius: 999, background: toast.tone, flex: '0 0 auto' },
    }),
    h('span', {
      style: {
        minWidth: 0, whiteSpace: 'normal', overflowWrap: 'anywhere',
      },
    }, toast.text),
    toast.tone === c.error || toast.tone === c.warn ? h('button', {
      type: 'button',
      onClick: () => setToast(null),
      'aria-label': uiLang === 'en' ? 'Dismiss message' : '关闭提示',
      title: uiLang === 'en' ? 'Dismiss' : '关闭',
      style: {
        flex: '0 0 auto', width: 22, height: 22, padding: 0, border: 'none', borderRadius: 6,
        background: 'transparent', color: c.text2, fontSize: 16, lineHeight: '22px',
        cursor: 'pointer', textAlign: 'center', marginLeft: 2,
      },
    }, '×') : null) : null,
    ) : null,
    playing ? h(VideoModal, {
      key: playing.url,
      playing,
      onClose: () => setPlaying(null),
      onReveal: (target) => run(async () => { await call('POST', '/reveal', { path: target }) }),
    }) : null,
    metaDetail ? h(MetaDetailModal, {
      item: metaDetail,
      flash,
      onClose: () => setMetaDetail(null),
      onPlay: (target) => setPlaying(target),
      onZoom: (target) => setZoom(target),
      onReveal: (target) => run(async () => { await call('POST', '/reveal', { path: target }) }),
    }) : null,
    remakeToolOverlay,
    renderPresetModal(panelViewCtx),
    renderEngineSettingsModal(panelViewCtx),
    renderWorkbenchSettingsModal(panelViewCtx),
    logViewerOpen ? h(LogViewerModal, { key: 'log-viewer-modal', onClose: () => setLogViewerOpen(false) }) : null,
    renderDeveloperModeModal(devMode),
    renderLlmModal(panelViewCtx),
    llmDeleteConfirm ? h(ConfirmDialog, {
      title: uiLang === 'en' ? 'Delete custom provider?' : '删除自定义提供方？',
      detail: uiLang === 'en'
        ? 'Remove "' + llmDeleteConfirm + '" from DSH host settings (llm-pi-ai). If Tela is currently using it, Tela will revert to following the DSH default model.'
        : '将从 DSH 宿主配置（llm-pi-ai）中移除「' + llmDeleteConfirm + '」。如果 Tela 当前正在使用它，会自动恢复为跟随 DSH 默认模型。',
      confirmLabel: uiLang === 'en' ? 'Delete' : '删除',
      cancelLabel: uiLang === 'en' ? 'Cancel' : '取消',
      onCancel: () => setLlmDeleteConfirm(null),
      onConfirm: () => confirmDeleteCustomProvider(llmDeleteConfirm),
    }) : null,
    comfyDirHint ? h(ConfirmDialog, {
      title: '模型目录看起来是 ComfyUI 的文件夹',
      detail: '「模型目录」填的是 ComfyUI 的 models 文件夹。\n\n如果要用 ComfyUI 的模型，请把它填到「ComfyUI 模型目录」，并清空「模型目录」；否则 tela 只会识别这个目录 vae 根文件夹里的 VAE，不会识别 ComfyUI 子文件夹里的 VAE，可能会一直提示缺 vae。\n\n你可以让插件自动改填并保存，也可以按当前设置继续保存。',
      extraLabel: '自动改填并保存',
      onExtra: () => {
        const form = comfyDirHint
        setComfyDirHint(null)
        persistSettings(Object.assign({}, form, {
          comfyDir: form.modelsDir,
          modelsDir: '',
          saving: false,
          error: '',
        }))
      },
      confirmLabel: '仍然保存',
      onConfirm: () => {
        const form = comfyDirHint
        setComfyDirHint(null)
        persistSettings(Object.assign({}, form, { saving: false, error: '' }))
      },
      onCancel: () => setComfyDirHint(null),
    }) : null,
    zoom ? h(Lightbox, {
      file: zoom.path,
      src: zoom.src,
      caption: zoom.caption,
      alt: zoom.alt,
      fixed: Boolean(zoom.fixed),
      zIndex: zoom.zIndex,
      onClose: () => setZoom(null),
    }) : null,
    redrawMaskOpen && imageRedrawSource ? h(MaskEditorModal, {
      basePath: imageRedrawSource,
      maskPath: imageRedrawMask,
      maskGrow: imageRedrawMaskGrow,
      maskFeather: imageRedrawMaskFeather,
      maskInvert: imageRedrawMaskInvert,
      onClose: () => setRedrawMaskOpen(false),
      onSave: saveRedrawMask,
      onRemove: removeRedrawMask,
    }) : null,
    helpModal ? h(DocModal, {
      title: helpModal === 'guide' ? '说明文档' : (helpModal === 'models' ? '模型下载' : '致谢'),
      onClose: () => setHelpModal(''),
    }, helpModal === 'guide'
      ? h(GuideDoc, { onModels: () => setHelpModal('models') })
      : (helpModal === 'models' ? h(ModelDownloadDoc) : h(ThanksDoc))) : null,
    mergeList ? h(MergeDialog, {
      paths: mergeList,
      onMove: moveMerge,
      onRemove: removeMerge,
      onConfirm: confirmMerge,
      onCancel: () => setMergeList(null),
    }) : null,
    presetCloseOpen ? h(ConfirmDialog, {
      title: '还有没保存的模型配置',
      detail: '关闭之后这些修改（包括文本编码器）会丢掉。',
      confirmLabel: '不保存，关闭',
      onConfirm: () => {
        presetDrafts.current = {}
        setPresetCloseOpen(false)
        setPresetForm(null)
      },
      onCancel: () => setPresetCloseOpen(false),
    }) : null,
    modelConfigHome ? h(ModelConfigHomeModal, {
      pages: modelPages,
      workRunning: workInProgress,
      busy,
      onClose: () => setModelConfigHome(false),
      onAdd: (pageId) => openModelEditor(pageId, '', { startNew: true, returnHome: true }),
      onEdit: (pageId, versionId) => openModelEditor(pageId, versionId, { returnHome: true }),
      onActivate: activateModelVersion,
      onDuplicate: duplicateModelVersion,
      onDelete: deleteModelVersion,
      onOpenDownloads: () => {
        setModelConfigHome(false)
        setHelpModal('models')
      },
    }) : null,
    modelEditor ? h(ModelConfigModal, {
      key: [
        modelEditor.pageId, modelEditor.versionId || 'new', modelEditor.startNew ? 'new' : 'edit',
        modelEditor.newKind || '', modelEditor.stamp,
      ].join(':'),
      initialPageId: modelEditor.pageId,
      initialVersionId: modelEditor.versionId,
      startNew: Boolean(modelEditor.startNew),
      startKind: modelEditor.newKind || '',
      workRunning: workInProgress,
      fromHome: Boolean(modelEditor.returnHome),
      onClose: () => {
        const returnHome = Boolean(modelEditor.returnHome)
        setModelEditor(null)
        if (returnHome) setModelConfigHome(true)
      },
      onChanged: refresh,
      onSaved: (text, tone) => flash(text, tone || c.ok),
    }) : null,
    promptManager ? h(PromptManagerModal, {
      key: String(promptManager.stamp),
      initialGroup: promptManager.group,
      profiles: promptProfilesView,
      prefs: promptPrefs,
      onSave: savePromptProfileEdits,
      onClose: () => setPromptManager(null),
    }) : null,
    imageTemplateManager ? (() => {
      const managerSettings = imagePromptSettingsForMode(imageTemplateManager.mode)
      return h(ImagePromptTemplateModal, {
        key: String(imageTemplateManager.stamp),
        modeLabel: imageTemplateManager.modeLabel,
        templates: managerSettings.templates,
        fixedBaseId: managerSettings.fixedBaseId,
        startNew: imageTemplateManager.startNew,
        initialName: imageTemplateManager.initialName,
        initialText: imageTemplateManager.initialText,
        onClose: () => setImageTemplateManager(null),
        onChange: (templates) => updateImagePromptTemplates(imageTemplateManager.mode, templates),
        onSetFixedBase: (id) => setImagePromptFixedBase(imageTemplateManager.mode, id),
      })
    })() : null,
    preflight ? h(PreflightModal, {
      preflight,
      onClose: () => setPreflight(null),
      onOpenConfig: (pageId, versionId) => {
        setPreflight(null)
        openModelEditor(pageId, versionId)
      },
    }) : null,
    clearOpen ? h(ConfirmDialog, {
      title: '清空工作台里的草稿？',
      detail: '会清掉：\n· 首尾帧 / 参考图：镜头、图片/视频、音频、提示词\n'
        + '· 文生图 / 图生图 / 重绘：名称、提示词、参考图/底图、比例/MP、种子、张数\n'
        + (uiLang === 'en'
          ? '· Person replacement: guide video, reference images, optional base image/frame pins, prompt, completed/failed results\n'
          : '· 人物替换：引导视频、参考图、可选底图/钉帧、提示词、已完成/已失败的生成结果\n')
        + '· 场景替换：源视频、目标帧、提示词\n'
        + (uiLang === 'en'
          ? '· Long video: overall idea, AI dynamic plan, manual segmented script, segment prompts\n'
          : '· 长视频：整体想法、AI 动态计划、手动分段长文、片段提示词\n')
        + '· 超分：勾选和拖入的源文件、已完成/已失败的任务记录\n'
        + '· 视频库：勾选状态\n\n'
        + '不会动：\n· 模型配置 / 引擎设置\n'
        + '· 自动保存、显存设置\n'
        + '· 图片提示词模板库、固定底稿、AI 扩写语言\n'
        + '· 已经生成的视频、图片和上传到 input 的素材\n'
        + '· 正在运行或排队中的超分任务\n'
        + (uiLang === 'en'
          ? '· Person replacement jobs that are running or queued\n'
          : '· 正在运行或排队中的人物替换任务\n')
        + '· 已安装的 tela 和模型',
      confirmLabel: '清空草稿',
      onConfirm: clearDraftsNow,
      onCancel: () => setClearOpen(false),
    }) : null,
    reloadConfirmOpen ? h(ConfirmDialog, {
      title: '重载插件界面？',
      detail: '当前有生成或安装任务正在后台运行。重载会刷新当前 DSH 页面并重新扫描模型缓存；后台引擎进程和已提交任务不会中断。',
      confirmLabel: '确认重载',
      onConfirm: executePluginReload,
      onCancel: () => setReloadConfirmOpen(false),
    }) : null,
    pendingDelete ? h(ConfirmDialog, {
      title: '删除 ' + pendingDelete.length + ' 条成片？',
      detail: pendingDelete.slice(0, 6).map((target) => '· ' + target.split(/[\\/]/).pop()).join('\n')
        + (pendingDelete.length > 6 ? '\n…还有 ' + (pendingDelete.length - 6) + ' 条' : '')
        + '\n\n文件会从磁盘删除，不能撤销。',
      confirmLabel: '删除 ' + pendingDelete.length + ' 条',
      onConfirm: confirmDeleteNow,
      onCancel: () => setPendingDelete(null),
    }) : null,
    pendingImageDelete ? h(ConfirmDialog, {
      title: '删除 ' + pendingImageDelete.length + ' 张图片？',
      detail: pendingImageDelete.slice(0, 6).map((target) => '· ' + target.split(/[\\/]/).pop()).join('\n')
        + (pendingImageDelete.length > 6 ? '\n…还有 ' + (pendingImageDelete.length - 6) + ' 张' : '')
        + '\n\n文件会从磁盘删除，不能撤销。',
      confirmLabel: '删除 ' + pendingImageDelete.length + ' 张',
      onConfirm: confirmImageDeleteNow,
      onCancel: () => setPendingImageDelete(null),
    }) : null,
  ))
}

export default {
      inject: ['slots', 'sidebarRight', 'sidebarRightTabs'],
      apply(ctx) {
        setClientCtx(ctx)
        ensureStyles()

        // Keep one live SSE status stream running independently of whether the
        // workbench panel is mounted, powering sidebar/header/tab/toast cues.
        ctx.effect(() => startStatusStore(), 'studio-workbench: live status store')

        // The workbench also lives in the right sidebar, so it can sit beside the
        // conversation where the script is being written. A page tab needs a
        // mounted Session, which is exactly what this arrangement provides.
        const rightTabs = ctx.sidebarRightTabs || ctx.get('sidebarRightTabs')
        if (rightTabs && typeof rightTabs.register === 'function') {
          ctx.effect(() => {
            const offs = []
            try {
              offs.push(rightTabs.register({
                id: WORKBENCH_TAB_ID,
                kind: WORKBENCH_KIND,
                title: brandTitle,
                keepMounted: true,
                guide: [{
                  order: 30,
                  title: brandTitle,
                  description: brandDescription,
                }],
              }))
            } catch (error) {
              console.error('[studio-workbench] sidebar type failed:', error && error.message)
            }
            try {
              offs.push(ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
                name: 'sidebar.right.pane.tab', key: WORKBENCH_TAB_ID,
              }, PanelSafe)))
            } catch (error) {
              console.error('[studio-workbench] sidebar body failed:', error && error.message)
            }
            try {
              offs.push(ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
                name: 'sidebar.right.pane.tab.title', key: WORKBENCH_TAB_ID,
              }, TelaRightTabTitle)))
            } catch (error) {
              console.error('[studio-workbench] sidebar tab title failed:', error && error.message)
            }
            return () => {
              for (const off of offs) {
                try { off() } catch { /* already disposed */ }
              }
            }
          }, 'studio-workbench: sidebar workbench tab')
        }

        // A one-click icon entry in the conversation header, so the workbench can be
        // opened beside the script without hunting through the guide.
        ctx.effect(() => {
          const offs = []
          try {
            offs.push(ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
              name: 'conversation.session.header.utilities',
              id: 'studio-workbench-open',
              order: 60,
              label: brandTitle,
            }, OpenInSidebar)))
          } catch (error) {
            console.error('[studio-workbench] header entry failed:', error && error.message)
          }
          try {
            offs.push(ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
              name: 'plugins.bundle.config',
              key: 'dsh-creative-studio',
            }, PluginBundleConfig)))
          } catch (error) {
            console.error('[studio-workbench] plugin config section failed:', error && error.message)
          }
          return () => {
            for (const off of offs) {
              if (typeof off !== 'function') continue
              try { off() } catch { /* already disposed */ }
            }
          }
        }, 'studio-workbench: header entry + plugin config')


        // `main` and `sidebar.panellist` are declared lazily by the layout
        // owner, so a bare register() at apply time is silently dropped;
        // ctx.slots.inject(name, () => register(...)) is the supported form.
        ctx.effect(() => {
          const offs = []
          try {
            offs.push(ctx.slots.inject('main', () => ctx.slots.register({
              name: 'main', key: PANEL_ID,
            }, PanelSafe)))
          } catch (error) {
            console.error('[studio-workbench] main panel registration failed:', error && error.message)
          }
          try {
            offs.push(ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
              name: 'sidebar.panellist', id: PANEL_ID, order: 6, label: brandTitle,
            }, TelaSidebarIcon)))
          } catch (error) {
            console.error('[studio-workbench] sidebar row registration failed:', error && error.message)
          }
          try {
            offs.push(ctx.slots.inject('sidebar.panellist.trailing', () => ctx.slots.register({
              name: 'sidebar.panellist.trailing', id: PANEL_ID,
            }, TelaSidebarTrailing)))
          } catch (error) {
            console.error('[studio-workbench] sidebar trailing registration failed:', error && error.message)
          }
          try {
            offs.push(ctx.slots.inject('shell.overlay', () => ctx.slots.register({
              name: 'shell.overlay', id: 'studio-workbench-toast',
            }, TelaGlobalToast)))
          } catch (error) {
            console.error('[studio-workbench] global toast registration failed:', error && error.message)
          }
          return () => {
            for (const off of offs) {
              if (typeof off !== 'function') continue
              try { off() } catch { /* already disposed */ }
            }
          }
        }, 'studio-workbench: panel + sidebar row')

        // Show images returned by the two chat tools. The keyed view replaces
        // the generic tool card for these tool names only.
        ctx.effect(() => {
          const offs = []
          for (const key of ['studio_generate_image', 'studio_edit_image']) {
            try {
              offs.push(ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
                name: 'tool.call.toolview', key,
              }, TelaImageToolView)))
            } catch (error) {
              console.error('[studio-workbench] image tool view failed:', error && error.message)
            }
          }
          return () => {
            for (const off of offs) {
              if (typeof off !== 'function') continue
              try { off() } catch { /* already disposed */ }
            }
          }
        }, 'studio-workbench: image tool views')
      },
    }
