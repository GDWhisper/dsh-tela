// Tela Workbench client entry point (built into ./client.js via scripts/build-client.mjs).
import React from 'react'
import { rawH, h, uiLang, setUiLang, useUiLang, brandTitle, brandDescription } from './i18n/runtime.js'
import { ensureStyles } from './styles/workbench-styles.js'
import {
  PROMPT_PREF_KEY,
  PROMPT_GROUP_IDS,
  PROMPT_GROUP_LABELS,
  PROMPT_DEFAULT_IDS,
  PROMPT_DEFAULT_NAME,
  defaultPromptPrefs,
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
  normalizeImageResults,
  normalizeImageCount,
  readImageResults,
  readImageModeDraft,
  sanitizeImageTemplates,
  readImagePromptSettings,
  buildImageExpandInput,
  normalizeRefSlots,
  TAB_KEY,
  WORKBENCH_TAB_ID,
  WORKBENCH_KIND,
  setClientCtx,
  MODEL_PAGE_FOR_TAB,
  NAV_PAGE_FOR_TAB,
  MODEL_PAGES,
  MODEL_PAGE_LABELS,
  START_FUNCTIONS,
  FUNCTION_BY_ID,
  FUNCTION_BY_TAB,
  TAB_HINTS,
  engineSessionText,
  pageEngineMatch,
  pageModelNeedsConfig,
  MODEL_VERSION_KINDS,
  MODEL_ROLE_LABELS,
  MODEL_SAMPLERS,
  editorFileRoles,
  c,
  EMPTY_SLOT_BG,
  EMPTY_SLOT_BORDER,
  SLOT_BUTTON_BORDER,
  PROMPT_BUTTON_STYLE,
  mono,
  BOX,
  isVideoPath,
  REFERENCE_SLOT_KEYS,
  AUDIO_SLOT_KEYS,
  buildTelaReferenceLabels,
  pathName,
  replaceDwdStepPath,
  shortStamp,
  defaultNamePrefix,
  ShellMenuContext,
  computeShellMenuPos,
  freshShotId,
  reviveShot,
  newLongSegment,
  freshLongForm,
  parseLongSegments,
  FPS,
  RATIOS,
  RATIO_MAP,
  solveSize,
  snapFrameCount,
  framesForSeconds,
  normalizeSize,
  latentScaleNumber,
  parseLatentSplitValue,
  latentDefaultSplitValue,
  latentSplitOptionsFor,
  resolveLatentSplit,
  latentSplitLabel,
  latentHighSizeFor,
  call,
  copyImageToClipboard,
  uploadWithProgress,
} from './api.js'
import { Icon, chip, button, field, input, NumberBox, bar, ConfirmDialog, MergeDialog, Lightbox, JobRow } from './components/primitives.js'
import { ImageBox, VideoSlot, VideoModal, ImageSlot, ImageAddTile } from './components/media-slots.js'
import { maskPxValue, MaskSlot, MaskEditorModal } from './components/mask-editor.js'
import { DocModal, GuideDoc, ModelDownloadDoc, ThanksDoc } from './components/docs.js'
import { EngineCard, PreflightModal, ModelNavTab, EngineModelBar, SubmitEngineHint, EngineStartControl } from './components/engine-controls.js'
import { OpenInSidebar, PluginBundleConfig, PanelBoundary } from './components/dsh-slots.js'
import { PromptProfileMenuButton, PromptManagerModal, ImagePromptTemplateModal } from './modals/prompt-modals.js'
import { ModelConfigHomeModal } from './modals/model-config-home-modal.js'
import { ModelConfigModal } from './modals/model-config-modal.js'
import { TelaImageToolView } from './tool-views/image-tool-view.js'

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
  panelEngagedRef.current = Boolean(
    root && target && target.nodeType && root.contains(target))
}
document.addEventListener('pointerdown', mark, true)
document.addEventListener('focusin', mark, true)
return () => {
  document.removeEventListener('pointerdown', mark, true)
  document.removeEventListener('focusin', mark, true)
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
  const navScrollRef = React.useRef(null)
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
    h('button', { type: 'button', role: 'menuitem', className: 'tw-head-menu-item is-danger', onClick: () => { close(); mobileMenuActionsRef.current.setClearOpen(true) } }, uiLang === 'en' ? 'Clear drafts…' : '清空草稿…'))
    shellMenuApi.show(mobileMenuIdRef.current, node, close)
    return undefined
  }, [mobileMenuOpen, mobileMenuPos, uiLang, shellMenuApi])
  React.useEffect(() => () => {
    shellMenuApi.hide(mobileMenuIdRef.current)
  }, [shellMenuApi])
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
  const [remakePrompt, setRemakePrompt] = React.useState(() => readRemakeDraft().prompt || '')
  const [remakeIdea, setRemakeIdea] = React.useState(() => readRemakeDraft().idea || '')
  const [remakeSkillNotes, setRemakeSkillNotes] = React.useState(() => readRemakeDraft().skillNotes || '')
  const [remakePinsOpen, setRemakePinsOpen] = React.useState(false)
  const [remakeActiveRef, setRemakeActiveRef] = React.useState(null)
  const [remakePromptBusy, setRemakePromptBusy] = React.useState(false)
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
  const [imagePromptBusy, setImagePromptBusy] = React.useState(false)
  const [imagePromptUndo, setImagePromptUndo] = React.useState('')
  const [imageEditPromptBusy, setImageEditPromptBusy] = React.useState(false)
  const [imageEditPromptUndo, setImageEditPromptUndo] = React.useState('')
  const [imageRedrawPromptBusy, setImageRedrawPromptBusy] = React.useState(false)
  const [imageRedrawPromptUndo, setImageRedrawPromptUndo] = React.useState('')
  const [imageTextPromptSettings, setImageTextPromptSettings] = React.useState(() => readImagePromptSettings().text)
  const [imageEditPromptSettings, setImageEditPromptSettings] = React.useState(() => readImagePromptSettings().edit)
  const [imageRedrawPromptSettings, setImageRedrawPromptSettings] = React.useState(() => readImagePromptSettings().redraw)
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
        first: String(saved.first || ''), ratio: saved.ratio || fallback.ratio,
        mp: saved.mp === undefined || saved.mp === '' ? fallback.mp : saved.mp,
        audio: ['generate', 'none'].includes(saved.audio) ? saved.audio : fallback.audio,
        segments,
        mode: saved.mode === 'manual' ? 'manual' : 'auto',
        plan: saved.plan && Array.isArray(saved.plan.segments) ? saved.plan : null,
        planMode: saved.plan && Array.isArray(saved.plan.segments)
          ? (saved.planMode === 'firstframe' ? 'firstframe' : 'text')
          : '',
      }
    } catch { return fallback }
  })
  const [longPromptBusy, setLongPromptBusy] = React.useState(false)
  React.useEffect(() => {
    try {
      window.localStorage.setItem(LONG_KEY, JSON.stringify({
        name: longForm.name, idea: longForm.idea, master: longForm.master, first: longForm.first,
        ratio: longForm.ratio, mp: longForm.mp, audio: longForm.audio,
        segments: longForm.segments,
        mode: longForm.mode, plan: longForm.plan, planMode: longForm.planMode,
      }))
    } catch { /* storage blocked */ }
  }, [longForm])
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

  // One transient surface for every message, so nothing shifts the page.
  const flash = (text, tone) => {
    setToast({ text, tone: tone || c.ok })
    // Errors also go to the Host log: the toast is transient and a screenshot
    // is a poor debugging channel.
    if (tone === c.error) {
      fetch(API + '/diag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'client error: ' + String(text).slice(0, 600) }),
      }).catch(() => undefined)
    }
  }

  React.useEffect(() => {
    if (!toast) return undefined
    const timer = setTimeout(() => setToast(null), toast.tone === c.error ? 6000 : 2600)
    return () => clearTimeout(timer)
  }, [toast])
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
      // Drafts written before every clip carried its own settings keep those
      // values on the first clip only.
      const carried = {
        ratio: saved.ratio || '9:16',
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
      if (saved.version === 3 && saved.tabs) {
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
        return [file, info && typeof info.hasAudio === 'boolean' ? info.hasAudio : null]
      } catch {
        return [file, null]
      }
    })).then((pairs) => {
      if (!alive) return
      setVideoAudioMeta((prev) => {
        const next = Object.assign({}, prev)
        for (const [file, hasAudio] of pairs) next[file] = hasAudio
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
      const map = buildTelaReferenceLabels(shot, videoAudioMeta)
      return !map.forcedAllowed
    })
    if (!needsFix) return
    setForm((prev) => {
      let changed = false
      const shots = prev.shots.map((shot) => {
        if (shot.audio !== 'forced') return shot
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
        for (let n = 1; n <= 9; n += 1) add(shot['ref' + n])
        for (let n = 1; n <= 4; n += 1) add(shot['audio' + n])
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
            for (let n = 1; n <= 9; n += 1) {
              const key = 'ref' + n
              if (copy[key] && !ok(copy[key])) { copy[key] = ''; bucketChanged = true }
            }
            for (let n = 1; n <= 4; n += 1) {
              const key = 'audio' + n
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
        ratio: last ? last.ratio : '9:16',
        mp: last ? last.mp : 1,
        audio: last
          ? (bucket === 'fl' && last.audio === 'auto' ? 'generate' : last.audio)
          : defaultAudio,
      })]),
    })
  })
  const removeShot = (id) => {
    if (slot && slot.shotId === id) setSlot(null)
    setForm((prev) => (prev.shots.length <= 1
      ? prev
      : Object.assign({}, prev, { shots: prev.shots.filter((shot) => shot.id !== id) })))
  }

  const framesFor = (shot) => (shot.manual
    ? snapFrameCount(Number(shot.framesText) || framesForSeconds(shot.seconds))
    : framesForSeconds(shot.seconds))
  const sizeFor = (shot) => {
    if (shot.manual) {
      const manual = normalizeSize(shot.sizeText)
      if (manual) return manual
    }
    const solved = solveSize(RATIO_MAP[shot.ratio] || RATIOS[0][1], shot.mp)
    return solved.w + 'x' + solved.h
  }
  const mpFor = (shot) => {
    const [w, hh] = sizeFor(shot).split('x').map(Number)
    return ((w * hh) / 1048576).toFixed(2)
  }
  // One measured point: 362 frames at 736x1312 took 606 s on this machine.
  // Scaled by frame count and pixel area, with a floor for fixed overheads.
  const estimate = (shot) => {
    const [w, hh] = sizeFor(shot).split('x').map(Number)
    const mp = (w * hh) / 1048576
    const seconds = Math.max(20, Math.round(framesFor(shot) * 1.674 * (mp / 0.9216)))
    return seconds < 120 ? seconds + ' 秒' : (Math.round(seconds / 30) / 2).toFixed(1) + ' 分钟'
  }

  // Selecting another sidebar entry unmounts this panel, so the draft has to
  // live outside React or the image paths vanish on every round trip.
  React.useEffect(() => {
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ version: 3, tab, tabs: drafts }))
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
    // One fetch for the full picture, then a single event stream. Nothing here
    // polls: the Host pushes when engine status or job progress changes.
    refresh()
    let stream = null
    let fallback = null
    if (typeof window.EventSource !== 'function') {
      fallback = setInterval(refresh, 10000)
      return () => clearInterval(fallback)
    }
    stream = new window.EventSource(API + '/events')
    stream.onmessage = (event) => {
      let frame = null
      try { frame = JSON.parse(event.data) } catch { return }
      if (!frame) return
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
    }
    // EventSource reconnects on its own; a long outage falls back to polling.
    stream.onerror = () => {
      if (!fallback) fallback = setInterval(refresh, 15000)
    }
    stream.onopen = () => {
      if (fallback) { clearInterval(fallback); fallback = null }
    }
    return () => {
      if (stream) stream.close()
      if (fallback) clearInterval(fallback)
    }
  }, [refresh])

  const run = async (fn) => {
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
        flash(at + ' · ' + String(error.message || error), c.error)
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
    imageOutputFormat: 'png', extraArgs: '',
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
    flash('已刷新当前数据', c.ok)
  })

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
    setTab(target)
    window.setTimeout(() => {
      let node = columnRef.current
      while (node) {
        if (node.scrollHeight > node.clientHeight + 4) { node.scrollTop = 0; break }
        node = node.parentElement
      }
    }, 60)
    flash(target === 'ref'
      ? '已新建参考图镜头（在最上面）：参考图 1 = 上段尾帧，填好提示词再生成'
      : '已新建首尾帧镜头（在最上面）：首帧 = 上段尾帧，填好提示词再生成', c.ok)
  })

  // The same task rows are used by every page: keyframe shots, Viggle
  // remake and scene replacements all get the same preview/save/discard/continue
  // actions instead of page-specific result cards.
  const renderTaskPanel = (rows, title, saveName, showEngineNote = true) => {
    if (!rows || !rows.length) return null
    const ordered = rows.slice().sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
    return h('div', {
      style: {
        border: '1px solid ' + c.borderStrong, borderRadius: 10, background: c.layer1,
        boxShadow: '0 1px 3px rgba(0,0,0,0.07)', padding: '2px 12px 8px',
      },
    },
    h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text2, padding: '8px 0 2px' } },
      title,
      showEngineNote
        ? h('span', { style: { fontWeight: 400, marginLeft: 6 } }, '（引擎不支持中断渲染）')
        : null),
    ordered.map((job) => h(JobRow, {
      key: job.id, job,
      onContinue: (source, target) => continueFromFrame(source, target),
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
      onDiscard: (id) => run(async () => {
        await call('POST', '/discard', { id })
        flash('已放弃这条，临时文件已删除')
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
          size: sizeFor(settingShot),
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
        size: sizeFor(shot), frames: framesFor(shot), seed: '-1', audio: longForm.audio || 'generate',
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
    await call('POST', '/long-film/cancel', {})
    flash('已请求停止：当前这段跑完后会停', c.warn)
  })

  const uploadLongFirst = (file) => run(async () => {
    if (!file) throw new Error('没有读到文件')
    const payload = await uploadWithProgress(file, () => undefined)
    setLongForm((prev) => Object.assign({}, prev, { first: payload.path || payload.name || '' }))
    flash('已上传第 1 段首帧', c.ok)
  })

  const longWriteSegments = (withFirst) => run(async () => {
    const idea = String(longForm.idea || '').trim()
    if (!withFirst && !idea) {
      flash(uiLang === 'en'
        ? 'Write the overall story idea first.'
        : '先在「整体想法」里写一句或一段故事', c.warn)
      return
    }
    if (withFirst && !String(longForm.first || '').trim()) {
      flash(uiLang === 'en'
        ? 'Upload the first frame for clip 1 first, or use the text-only plan.'
        : '先上传「第 1 段首帧」，或者改用纯文字规划', c.warn)
      return
    }
    setLongPromptBusy(true)
    try {
      const out = await call('POST', '/long-video/plan', {
        mode: withFirst ? 'firstframe' : 'text',
        idea,
        first: withFirst ? longForm.first : '',
        language: uiLang === 'en' ? 'en' : 'zh',
      })
      const plan = out.plan
      const planSegments = plan && Array.isArray(plan.segments) ? plan.segments : []
      const totalFrames = planSegments.reduce((sum, segment) => sum + (Number(segment.frames) || 0), 0)
      setLongForm((prev) => Object.assign({}, prev, {
        plan,
        planMode: out.mode === 'firstframe' ? 'firstframe' : 'text',
      }))
      flash(uiLang === 'en'
        ? 'AI plan ready: ' + planSegments.length + ' clips · ' + (totalFrames / 24).toFixed(2) + ' s total; review it, then start generation.'
        : 'AI 计划已生成：' + planSegments.length + ' 段 · 总时长约 ' + (totalFrames / 24).toFixed(2) + ' 秒；检查后开始生成',
      c.ok)
    } finally {
      setLongPromptBusy(false)
    }
  })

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
    const raw = Math.max(2, Math.min(12, Math.round(Number(value) || longForm.segments.length)))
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
    for (let index = 1; index <= 9; index += 1) {
      if (!shot['ref' + index]) return 'ref' + index
    }
    return 'ref9'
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
    const allowVideo = field.startsWith('ref')
    const fill = Boolean(opts && opts.fill)
    if (allowVideo && isVideoPath(shot[field])) {
      return h(VideoSlot, {
      label,
      file: shot[field],
      fill,
      onPlay: () => setPlaying({
          name: String(shot[field]).split(/[\\/]/).pop(),
          url: API + '/clip?path=' + encodeURIComponent(shot[field]),
          saved: false,
          path: shot[field],
        }),
        onClear: () => patchShot(shot.id, { [field]: '' }),
      })
    }
    return h(ImageSlot, {
      label,
      file: shot[field],
      dims: dims[key],
      active: Boolean(slot && slot.shotId === shot.id && slot.field === field),
      fill,
      onSelect: () => setSlot({ shotId: shot.id, field }),
      onFile: (file) => acceptImage(file, { shotId: shot.id, field }, allowVideo),
      onOpen: () => setZoom({ path: shot[field] }),
      onMeta: (w, hh) => setDims((prev) => Object.assign({}, prev, { [key]: w + '×' + hh })),
      onClear: () => patchShot(shot.id, { [field]: '' }),
      accept: allowVideo ? 'image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm' : undefined,
    })
  }

  // Two different jobs on the same box: `format` only restructures and
  // translates what is already written; `expand` invents the missing detail.
  const runPrompt = (shot, mode, pipeline) => run(async () => {
    const idea = shot.prompt.trim()
    if (!idea) {
      throw new Error(mode === 'format'
        ? '先把要转换的文字写进提示词框'
        : '先在提示词框里写一句话，比如「两个人在夕阳下接吻」')
    }
    setPromptBusy({ shotId: shot.id, mode })
    try {
      const request = {
        idea, seconds: framesFor(shot) / FPS, mode,
        first: shot.first || '', last: shot.last || '',
        // The tab id is 'ref'; the Host wants the pipeline name.
        pipeline: (pipeline === 'ref' || pipeline === 'ref2va') ? 'ref2va' : 'fl2va',
        refs: (pipeline === 'ref' || pipeline === 'ref2va')
          ? ['ref1', 'ref2', 'ref3', 'ref4', 'ref5', 'ref6', 'ref7', 'ref8', 'ref9'].map((key) => shot[key]).filter(Boolean)
          : [],
        audios: (pipeline === 'ref' || pipeline === 'ref2va')
          ? ['audio1', 'audio2', 'audio3', 'audio4'].map((key) => shot[key]).filter(Boolean)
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
      const out = await call('POST', '/prompt', request)
      setUndoMap((prev) => Object.assign({}, prev, { [shot.id]: shot.prompt }))
      patchShot(shot.id, { prompt: out.text })
      flash(
        (mode === 'format' ? '已转成 H3 格式 · ' : '已扩写 · ') + (out.model || '模型')
          + (out.profileName ? ' · ' + out.profileName : '')
          + (out.images ? ' · 读取 ' + out.images + ' 张图/帧' : ' · 未读取任何图片')
          + (out.note ? ' · ' + out.note : ''),
        (out.note || !out.images) ? c.warn : c.ok,
      )
    } finally {
      setPromptBusy(null)
    }
  })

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
      const target = active.closest('.tw-nav-pair') || active
      const view = container.getBoundingClientRect()
      const item = target.getBoundingClientRect()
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
  const longMode = longForm.mode === 'manual' ? 'manual' : 'auto'
  const longPlan = longForm.plan && Array.isArray(longForm.plan.segments) ? longForm.plan : null
  const longPlanSummaryText = () => {
    if (!longPlan) return ''
    const en = uiLang === 'en'
    const plan = longPlan
    const lines = []
    lines.push((en ? 'Plan mode: ' : '规划模式：')
      + (longForm.planMode === 'firstframe'
        ? (en ? 'first frame' : '首帧')
        : (en ? 'text only' : '纯文字')))
    const totalFrames = plan.segments.reduce((sum, segment) => sum + (Number(segment.frames) || 0), 0)
    lines.push((en ? 'Clips: ' : '片段数：') + plan.segments.length
      + (en ? ' · ' : ' · 总时长约 ') + (totalFrames / 24).toFixed(2) + (en ? ' s' : ' 秒'))
    if (Array.isArray(plan.characters) && plan.characters.length) {
      lines.push('', en ? 'Characters:' : '角色：')
      plan.characters.forEach((item) => lines.push('- ' + item))
    }
    if (plan.setting) lines.push('', (en ? 'Setting: ' : '场景：') + plan.setting)
    if (plan.lighting) lines.push((en ? 'Lighting: ' : '光线：') + plan.lighting)
    if (plan.camera) lines.push((en ? 'Camera: ' : '镜头：') + plan.camera)
    if (plan.audio) lines.push((en ? 'Audio: ' : '声音：') + plan.audio)
    if (Array.isArray(plan.anchors) && plan.anchors.length) {
      lines.push((en ? 'Anchors: ' : '锚点：') + plan.anchors.join(', '))
    }
    plan.segments.forEach((segment, index) => {
      lines.push('', (en ? 'Clip ' : '片段 ') + (index + 1)
        + ' · ' + segment.frames + (en ? ' frames' : ' 帧')
        + ' / ' + (Number(segment.frames) / 24).toFixed(2) + (en ? ' s' : ' 秒'))
      lines.push((en ? 'Start: ' : '起始：') + segment.start)
      lines.push((en ? 'Beat: ' : '动作：') + segment.beat)
      lines.push((en ? 'End: ' : '结束：') + segment.end)
    })
    return lines.join('\n')
  }
  const longPromptMissing = longForm.segments.findIndex((seg) => !String(seg.prompt || '').trim())
  const imageBusyNow = Boolean(state && state.imageBusy)
  const upscalesActiveNow = Boolean(state && Array.isArray(state.upscales)
    && state.upscales.some((row) => row.status === 'running' || row.status === 'queued' || row.status === 'orphan'))
  const longProblems = []
  if (longMode === 'auto') {
    if (!longPlan) {
      longProblems.push(uiLang === 'en' ? 'Generate the AI plan first' : '先生成 AI 动态计划')
    } else {
      if (longPlan.segments.length < 2) {
        longProblems.push(uiLang === 'en' ? 'The plan needs at least 2 clips' : '计划至少需要 2 个片段')
      }
      if (longPlan.segments.length > 12) {
        longProblems.push(uiLang === 'en' ? 'The plan has too many clips (max 12)' : '计划片段太多（最多 12 段）')
      }
      if (longForm.planMode === 'firstframe' && !String(longForm.first || '').trim()) {
        longProblems.push(uiLang === 'en'
          ? 'Upload the first frame for clip 1, or regenerate the plan with text-only mode'
          : '先上传「第 1 段首帧」，或改用纯文字规划重新生成计划')
      }
    }
  } else {
    if (longForm.segments.length < 2) longProblems.push('至少需要 2 个片段')
    if (longPromptMissing >= 0) longProblems.push('第 ' + (longPromptMissing + 1) + ' 段还没有提示词')
  }
  if ((((modelPages.fl || {}).summary || {}).kind) === 'latent') {
  longProblems.push('长视频暂不支持二采，请先在首尾帧页切回 Pika H3 或其他 H3')
  }
  if (imageBusyNow) longProblems.push('图片生成还在占用引擎，等它完成后再开始长视频')
  if (upscalesActiveNow) longProblems.push('超分还在使用显卡，等它完成后再开始长视频')
  const longStartBlocked = Boolean(longFilmInfo.running) || Boolean(longPromptBusy) || longProblems.length > 0
  const workInProgress = Boolean(longFilmInfo.running
    || jobs.some((job) => job.status !== 'completed' && job.status !== 'failed')
    || imageBusyNow
    || upscalesActiveNow)
  const smallAction = {
    padding: '5px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
    border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
  }
  const longTextArea = {
    width: '100%', minHeight: 130, padding: '8px 10px', borderRadius: 8, fontSize: 13,
    fontFamily: mono, color: c.text, background: c.layer1,
    border: '1px solid ' + c.borderStrong, resize: 'vertical', boxSizing: 'border-box',
  }
  const segmentAction = {
    padding: '4px 10px', borderRadius: 7, fontSize: 11.5, cursor: 'pointer',
    border: '1px solid ' + c.borderStrong, background: c.layer1, color: c.text,
  }
  const longSectionStyle = {
    border: '1px solid ' + c.borderStrong, borderRadius: 12, background: c.layer1,
    boxShadow: '0 1px 3px rgba(0,0,0,0.07)', padding: 14, display: 'grid', gap: 10,
  }
  const longPrimary = {
    padding: '8px 18px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
    border: '1px solid transparent', background: c.brand, color: 'var(--dsw-alias-bg-base)',
    fontWeight: 600,
  }
  const longSectionTitle = (number, title, hint) => h('div', {
    style: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' },
  },
  h('span', { style: { fontSize: 13, fontWeight: 600, color: c.text } }, number + '. ' + title),
  hint ? h('span', { style: { fontSize: 11.5, color: c.text2 } }, hint) : null)
  const longSecondValues = longForm.segments.map((seg) => String(seg.seconds))
  const longUniformSeconds = longSecondValues.every((value) => value === longSecondValues[0])
    ? longSecondValues[0] : ''
  const longTotalSeconds = longForm.segments
    .reduce((sum, seg) => sum + framesFor(longShotOf(seg)) / 24, 0)
  const finishedLongVideos = (outputs || [])
    .filter((file) => (file.meta && file.meta.source === 'long-video')
      || /^(?:长视频|long-video)-\d{4}-\d{4}(?:_\d+)?\.mp4$/i.test(String(file.name || '')))
    .slice(0, 1)
  const longVideoView = () => h('div', { style: { display: 'grid', gap: 14 } },
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' } },
      h('div', { style: { fontSize: 14, fontWeight: 600, color: c.text } }, '长视频'),
      h('div', { style: { fontSize: 11.5, color: c.text2 } }, '多段自动串行生成，最后拼成一条；使用首尾帧功能当前选中的 FL2VA 模型版本')),
    h('section', { style: longSectionStyle },
      longSectionTitle(1, '首帧图与整体想法', '第 1 段可以只用文字，也可以用一张图当开头；后面的片段自动接上一段的最后一帧'),
      h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
        h('span', { style: { fontSize: 12, fontWeight: 600, color: c.text } },
          uiLang === 'en' ? 'Generation mode' : '生成方式'),
        h('select', {
          value: longMode,
          disabled: longPromptBusy || longFilmInfo.running,
          onChange: (event) => setLongForm((prev) => Object.assign({}, prev, {
            mode: event.target.value === 'manual' ? 'manual' : 'auto',
          })),
          style: {
            padding: '6px 10px', borderRadius: 8, fontSize: 12.5, color: c.text,
            background: c.layer1, border: '1px solid ' + c.borderStrong, boxSizing: 'border-box',
          },
        },
        h('option', { value: 'auto' }, uiLang === 'en' ? 'AI dynamic (default)' : 'AI 动态（默认）'),
        h('option', { value: 'manual' }, uiLang === 'en' ? 'Manual storyboard' : '手动分镜')),
        longMode === 'auto'
          ? h('span', { style: { fontSize: 11.5, color: c.text2 } },
            uiLang === 'en'
              ? 'The AI chooses clip count and clip frames; prompts are written one by one from the real tail frame during generation.'
              : 'AI 自行决定段数和每段帧数；生成时按实际尾帧逐段写提示词')
          : null),
      h('div', { style: { display: 'flex', gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' } },
        h('div', { style: { flex: '0 0 auto', display: 'grid', gap: 6 } },
          h(ImageSlot, {
          label: '第 1 段首帧（可选）',
          file: longForm.first,
          active: longSlot,
          onSelect: () => setLongSlot(true),
            onFile: uploadLongFirst,
            onOpen: () => { if (longForm.first) setZoom({ path: longForm.first }) },
            onMeta: () => undefined,
            onClear: () => setLongForm((prev) => Object.assign({}, prev, { first: '' })),
          }),
          h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.7, maxWidth: 190 } },
            uiLang === 'en'
              ? "Used by the first-frame plan and manual storyboard for clip 1; the text-only plan ignores it. Drag in, click, or press Ctrl+V to paste; later clips continue from the previous clip's last frame."
              : '用于「AI 根据首帧规划」和手动分镜的第 1 段；纯文字规划不使用这张图。拖入、点击上传、Ctrl+V 粘贴都可以；后面的片段自动接上一段最后一帧。')),
        h('div', { style: { flex: '1 1 300px', minWidth: 0, display: 'grid', gap: 8 } },
          field('名称（可选）', input({
            value: longForm.name,
            placeholder: '比如：雨夜街头；留空自动用时间命名',
            onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { name: event.target.value })),
          })),
          h('div', { style: { display: 'grid', gap: 6 } },
            h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '整体想法（你写一句或一段故事）'),
            h('textarea', {
              value: longForm.idea,
              placeholder: '比如：一个女生在雨夜街头等人，看到男生走来，两人一起转身离开。',
              onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { idea: event.target.value })),
              style: Object.assign({}, longTextArea, { minHeight: 76 }),
            })),
          longMode === 'manual'
            ? h('div', { className: 'tw-grid-2', style: { gap: 10 } },
              field('片段数量（2–12）', h(NumberBox, {
                min: 2, max: 12, step: 1, value: longForm.segments.length, onCommit: setLongSegmentCount,
              })),
              field('每段时长（秒）', h(NumberBox, {
                min: 0.2, max: 15, step: 0.1, value: longUniformSeconds,
                placeholder: longUniformSeconds === '' ? '各段不同' : '',
                onCommit: setAllLongSeconds,
              })))
            : null,
          longMode === 'manual'
            ? h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.7 } },
              uiLang === 'en'
                ? 'Clips: ' + longForm.segments.length + ' · total about ' + longTotalSeconds.toFixed(2)
                  + ' s; each clip 0.2–15 s (5–15 s recommended); edit the prompts directly in manual mode.'
                : '共 ' + longForm.segments.length + ' 段 · 总时长约 ' + longTotalSeconds.toFixed(2)
                  + ' 秒；每段 0.2–15 秒（建议 5–15 秒）；手动模式请直接编辑下方提示词')
            : null,
          longMode === 'auto'
            ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' } },
              h('button', {
                type: 'button',
                disabled: longPromptBusy || longFilmInfo.running,
                onClick: () => longWriteSegments(false),
                title: uiLang === 'en'
                  ? 'Plan without using the first frame; clip 1 is generated from the plan only'
                  : '纯文字规划不使用首帧，第 1 段只按计划生成',
                style: Object.assign({}, longPrimary, {
                  opacity: longPromptBusy || longFilmInfo.running ? 0.55 : 1,
                  cursor: longPromptBusy || longFilmInfo.running ? 'default' : 'pointer',
                }),
              }, longPromptBusy
                ? (uiLang === 'en' ? 'AI is planning…' : 'AI 正在规划…')
                : (longPlan
                  ? (uiLang === 'en' ? 'Re-plan (text)' : '重新规划（纯文字）')
                  : (uiLang === 'en' ? 'Text-only AI plan' : '纯文字 AI 规划'))),
              h('button', {
                type: 'button',
                disabled: longPromptBusy || longFilmInfo.running,
                onClick: () => longWriteSegments(true),
                title: longForm.first
                  ? (uiLang === 'en'
                    ? 'Send the first frame to the AI so the plan starts from it'
                    : '把第 1 段首帧发给 AI，让计划从这张图开始')
                  : (uiLang === 'en'
                    ? 'No first frame yet; click to get a reminder'
                    : '还没有上传首帧，点击后会提示先上传'),
                style: Object.assign({}, longPrimary, {
                  opacity: longPromptBusy || longFilmInfo.running ? 0.55 : 1,
                  cursor: longPromptBusy || longFilmInfo.running ? 'default' : 'pointer',
                }),
              }, longPromptBusy
                ? (uiLang === 'en' ? 'AI is planning…' : 'AI 正在规划…')
                : (longPlan
                  ? (uiLang === 'en' ? 'Re-plan (first frame)' : '重新规划（根据首帧）')
                  : (uiLang === 'en' ? 'AI plan from first frame' : 'AI 根据首帧规划'))),
              h(PromptProfileMenuButton, {
                group: 'long',
                profile: activePromptProfile('long'),
                profiles: promptProfilesForGroup('long'),
                unified: true,
                onSelectProfile: (id) => changePromptProfile('long', id),
                onManage: () => openPromptManager('long'),
                panelRef: shellRef,
              }),
              h('span', { style: { fontSize: 11.5, color: c.text2 } },
                '台词保留原文语言，不翻译'))
            : null),
        )),
    h('section', { style: longSectionStyle },
      longMode === 'auto'
        ? longSectionTitle(2,
          uiLang === 'en' ? 'AI dynamic plan and picture settings' : 'AI 动态计划与画面设置',
          longPlan
            ? (uiLang === 'en'
              ? 'Review the AI-chosen clip count and lengths; each prompt is written from the real tail frame during generation.'
              : '先检查 AI 决定的段数和时长；生成时每段提示词会按实际尾帧写出。')
            : (uiLang === 'en'
              ? 'Generate an AI plan with the buttons above.'
              : '先用上面的 AI 规划按钮生成计划。'))
        : longSectionTitle(2, '分段长文与画面设置', '先检查或手动修改长文，再设置全片共用的画面参数'),
      longMode === 'manual'
        ? h('div', { style: { display: 'grid', gap: 6 } },
          h('span', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '分段长文（每段以「片段1：」「片段2：」开头）'),
          h('textarea', {
            value: longForm.master,
            placeholder: uiLang === 'en'
              ? 'You can write or edit it yourself:\nClip 1:\nintegrated_multimodal_description: ...\n\nClip 2:\n...'
              : '也可以自己写 / 修改：\n片段1：\nintegrated_multimodal_description: ...\n\n片段2：\n...',
            onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { master: event.target.value })),
            style: Object.assign({}, longTextArea, { minHeight: 190 }),
          }))
        : longPlan
          ? h('div', { style: { display: 'grid', gap: 6 } },
            h('span', { style: { fontSize: 12, fontWeight: 600, color: c.text } },
              uiLang === 'en' ? 'AI dynamic plan (read-only)' : 'AI 动态计划（只读）'),
            h('textarea', {
              value: longPlanSummaryText(),
              readOnly: true,
              style: Object.assign({}, longTextArea, { minHeight: 190 }),
            }))
          : null,
      h('div', { className: 'tw-grid-3' },
        field('画面比例', h('select', {
          value: longForm.ratio,
          onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { ratio: event.target.value })),
          style: {
            width: '100%', padding: '7px 10px', borderRadius: 8, fontSize: 13, color: c.text,
            background: c.layer1, border: '1px solid ' + c.borderStrong, boxSizing: 'border-box',
          },
        }, RATIOS.map(([label]) => h('option', { key: label, value: label }, label)))),
        field('清晰度（MP）', input({
          type: 'number', step: '0.1', min: '0.1', value: longForm.mp,
          onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { mp: event.target.value })),
        })),
        field('音频', h('select', {
          value: longForm.audio,
          onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { audio: event.target.value })),
          style: {
            width: '100%', padding: '7px 10px', borderRadius: 8, fontSize: 13, color: c.text,
            background: c.layer1, border: '1px solid ' + c.borderStrong, boxSizing: 'border-box',
          },
        }, [['generate', '生成音频'], ['none', '无音频']].map(([value, label]) => h('option', { key: value, value }, label))))),
      h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.7 } },
        longMode === 'auto'
          ? (uiLang === 'en'
            ? "Picture ratio / resolution / audio are shared by the whole video; the AI plan sets each clip's length."
            : '画面比例 / 清晰度 / 音频是全片共用的；每段时长由 AI 计划决定。')
          : '画面比例 / 清晰度 / 音频 是全片共用的；每一段的时长在下面的片段卡片里单独设置。')),
    longMode === 'manual' ? h('section', { style: longSectionStyle },
      longSectionTitle(3, '拆分并编辑片段', '把长文拆成片段，检查后一次性生成整条长视频'),
      h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' } },
        h('button', {
          type: 'button', disabled: !String(longForm.master || '').trim(), onClick: splitLongMaster,
          style: Object.assign({}, longPrimary, {
            padding: '9px 22px', fontSize: 14,
            opacity: !String(longForm.master || '').trim() ? 0.55 : 1,
            cursor: !String(longForm.master || '').trim() ? 'default' : 'pointer',
          }),
        }, '拆分长文到片段'),
        h('span', { style: { fontSize: 11.5, color: c.text2 } },
          '点一下，自动拆成片段并填到下面的提示词框')),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
        h('div', { style: { fontSize: 12.5, fontWeight: 600, color: c.text } }, '片段列表'),
        h('div', { style: { fontSize: 11.5, color: c.text2, flex: 1 } }, '共 ' + longForm.segments.length + ' 段的 H3 三段式提示词'),
        h('button', { type: 'button', onClick: addLongSegment, style: smallAction }, '添加片段')),
      h('div', { style: { display: 'grid', gap: 10 } },
        longForm.segments.map((segment, index) => {
          const shot = longShotOf(segment)
          const frames = framesFor(shot)
          return h('div', {
            key: segment.id,
            style: {
              border: '1px solid ' + c.border, borderRadius: 10, background: c.layer1,
              padding: 10, display: 'grid', gap: 8,
            },
          },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('span', { style: { fontSize: 12.5, fontWeight: 600, color: c.text } }, '片段 ' + (index + 1)),
            index === 0
              ? h('span', { style: { fontSize: 11, color: c.text2 } },
                longForm.first ? '首帧：已上传' : '首帧：不用（纯文字开头）')
              : h('span', { style: { fontSize: 11, color: c.text2 } }, '首帧：自动接上一段尾帧'),
            h('div', { style: { flex: 1 } }),
            h('button', {
              type: 'button', disabled: index === 0, onClick: () => moveLongSegment(segment.id, -1),
              style: Object.assign({}, segmentAction, {
                opacity: index === 0 ? 0.55 : 1, cursor: index === 0 ? 'default' : 'pointer',
              }),
            }, '上移'),
            h('button', {
              type: 'button', disabled: index === longForm.segments.length - 1,
              onClick: () => moveLongSegment(segment.id, 1),
              style: Object.assign({}, segmentAction, {
                opacity: index === longForm.segments.length - 1 ? 0.55 : 1,
                cursor: index === longForm.segments.length - 1 ? 'default' : 'pointer',
              }),
            }, '下移'),
            h('button', { type: 'button', onClick: () => removeLongSegment(segment.id), style: segmentAction }, '删除')),
          h('div', { style: { display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' } },
            field('时长（秒）', h(NumberBox, {
              min: 0.2, max: 15, step: 0.1, value: segment.seconds,
              onCommit: (number) => patchLongSegment(segment.id, { seconds: number }),
            })),
            h('span', { style: { fontSize: 11.5, color: c.text2, paddingBottom: 8 } },
              '实际 ' + frames + ' 帧 / ' + (frames / 24).toFixed(2) + ' 秒；提示词时间范围要写到 '
                + (frames / 24).toFixed(2) + ' s')),
          h('textarea', {
            value: segment.prompt,
            placeholder: uiLang === 'en'
              ? 'Standard H3 three-part prompt; paste it directly, or write above and split'
              : '标准 H3 三段式提示词；可以直接粘贴，或在上面手动编写后拆分',
            onChange: (event) => patchLongSegment(segment.id, { prompt: event.target.value }),
            style: Object.assign({}, longTextArea, { minHeight: 140 }),
          }))
        })),
      h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.7 } },
        '顺序就是拼接顺序；每段时长可单独改。尺寸、比例、音频全体共用，尺寸或编码不一致时会自动重新编码合并。')) : null,
    h('section', { style: longSectionStyle },
      longSectionTitle(4, '正在生成 / 已完成的视频', '下面的列表会随生成进度自动更新'),
      !longFilmInfo.running ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
        h('button', {
          type: 'button', disabled: longStartBlocked, onClick: startLongFilm,
          style: Object.assign({}, longPrimary, {
            opacity: longStartBlocked ? 0.55 : 1,
            cursor: longStartBlocked ? 'default' : 'pointer',
          }),
        }, '开始生成长视频'),
        longProblems.length ? h('span', { style: { fontSize: 11.5, color: c.text2 } }, longProblems.join('；')) : null) : null,
      !longFilmInfo.running
        ? h(SubmitEngineHint, {
            pageId: 'fl', taskLabel: '长视频', pages: modelPages,
            engine, workRunning: workInProgress,
          })
        : null,
      longFilmInfo.running ? h('div', {
        style: {
          padding: '10px 12px', borderRadius: 10, border: '1px solid ' + c.borderStrong,
          background: c.layer2, display: 'grid', gap: 8,
        },
      },
      h('div', { style: { fontSize: 12.5, fontWeight: 600, color: c.text } },
        '正在跑：' + (longFilmInfo.stage || '准备') + '（'
          + Math.min(longFilmInfo.index + 1, longFilmInfo.total || 1) + ' / ' + (longFilmInfo.total || 0) + '）'),
      longFilmJob ? h('div', { style: { fontSize: 11.5, color: c.text2, fontFamily: mono } },
        '当前任务 ' + (longFilmJob.status || '') + ' · ' + Math.round(longFilmJob.progress || 0) + '%'
          + (longFilmJob.error ? ' · ' + longFilmJob.error : '')) : null,
      h('div', { style: { fontSize: 11.5, color: c.text2 } },
        '已完成 ' + (longFilmInfo.clips || []).length + ' 段'
          + (longFilmInfo.cancelRequested ? ' · 已请求停止（当前段跑完后停）' : '')),
      h('div', { style: { display: 'flex', gap: 8 } },
        h('button', {
          type: 'button', disabled: Boolean(longFilmInfo.cancelRequested), onClick: cancelLongFilm,
          style: Object.assign({}, smallAction, {
            opacity: longFilmInfo.cancelRequested ? 0.55 : 1,
            cursor: longFilmInfo.cancelRequested ? 'default' : 'pointer',
          }),
        }, '停止长视频'))) : null,
      !longFilmInfo.running && (longFilmInfo.stage || longFilmInfo.error || longFilmInfo.output)
        ? h('div', {
          style: {
            padding: '10px 12px', borderRadius: 10, border: '1px solid ' + c.borderStrong,
            background: c.layer2, display: 'grid', gap: 8,
          },
        },
        longFilmInfo.error ? h('div', { style: { fontSize: 12, color: c.error } }, '失败：' + longFilmInfo.error) : null,
        longFilmInfo.cancelled ? h('div', { style: { fontSize: 12, color: c.warn } },
          '已停止；已经完成的段落保留在视频库。') : null,
        longFilmInfo.output ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
          h('span', { style: { fontSize: 12, color: c.text } },
            '已合并：' + (longFilmInfo.outputName || String(longFilmInfo.output).split(/[\\/]/).pop())
              + (longFilmInfo.mode === 'reencode' ? '（参数不一致，已重新编码）' : (longFilmInfo.mode === 'copy' ? '（无损拼接）' : ''))),
          h('button', {
            type: 'button',
            onClick: () => setPlaying({
              name: longFilmInfo.outputName || '长视频',
              url: API + '/clip?path=' + encodeURIComponent(longFilmInfo.output),
              saved: true, path: longFilmInfo.output,
            }),
            style: longPrimary,
          }, '播放长视频'),
          h('button', {
            type: 'button',
            onClick: () => run(async () => { await call('POST', '/reveal', { path: longFilmInfo.output }) }),
            style: smallAction,
          }, '在文件夹中查看')) : null) : null,
      longFilmInfo.dynamic && Array.isArray(longFilmInfo.prompts)
        && longFilmInfo.prompts.some((text) => String(text || '').trim())
        ? h('details', {
          style: {
            border: '1px solid ' + c.border, borderRadius: 10, padding: '8px 10px', background: c.layer2,
          },
        },
        h('summary', { style: { cursor: 'pointer', fontSize: 12, fontWeight: 600, color: c.text } },
          uiLang === 'en' ? 'Actual prompts for this run' : '本轮实际提示词'),
        h('div', { style: { display: 'grid', gap: 8, marginTop: 8 } },
          longFilmInfo.prompts.map((text, index) => String(text || '').trim()
            ? h('div', { key: 'long-actual-prompt-' + index, style: { display: 'grid', gap: 4 } },
              h('div', { style: { fontSize: 11.5, color: c.text2 } },
                (uiLang === 'en' ? 'Clip ' : '片段 ') + (index + 1)),
              h('pre', {
                style: {
                  margin: 0, padding: '8px 10px', borderRadius: 8, background: c.layer1,
                  border: '1px solid ' + c.border, fontSize: 11.5, lineHeight: 1.6,
                  whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 240, overflow: 'auto',
                  fontFamily: mono, color: c.text,
                },
              }, text))
            : null)))
        : null,
      h('div', { style: { display: 'grid', gap: 6 } },
        h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '已完成的长视频'),
        finishedLongVideos.length
          ? finishedLongVideos.map((file) => h('div', {
            key: file.path,
            style: {
              display: 'flex', alignItems: 'center', gap: 8, padding: '5px 8px', borderRadius: 8,
              border: '1px solid ' + c.border, background: c.layer2, fontSize: 12,
            },
          },
          h('span', {
            title: file.path,
            style: {
              flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis',
              whiteSpace: 'nowrap', fontFamily: mono, color: c.text,
            },
          }, file.name),
          h('span', { style: { fontSize: 11, color: c.text2, whiteSpace: 'nowrap' } },
            file.at ? new Date(file.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''),
          h('button', {
            type: 'button',
            onClick: () => setPlaying({
              name: file.name, url: API + '/clip?path=' + encodeURIComponent(file.path),
              saved: true, path: file.path,
            }),
            style: segmentAction,
          }, '播放'),
          h('button', {
            type: 'button',
            onClick: () => run(async () => { await call('POST', '/reveal', { path: file.path }) }),
            style: segmentAction,
          }, '文件夹')))
          : h('div', { style: { fontSize: 11.5, color: c.text2 } }, '还没有完成的长视频'))
    )
  )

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
    const refs = ['ref1', 'ref2', 'ref3', 'ref4', 'ref5', 'ref6', 'ref7', 'ref8', 'ref9'].map((key) => shot[key]).filter(Boolean)
    const audios = ['audio1', 'audio2', 'audio3', 'audio4'].map((key) => shot[key]).filter(Boolean)
    await ensureEngineForPage(pageId)
  await call('POST', '/jobs', {
name: shot.name || (defaultNamePrefix(tab === 'ref' ? 'ref' : 'fl') + shortStamp()),
source: shot.id,
page: pageId,
first: shot.first, last: shot.last, prompt: shot.prompt,
      size: sizeFor(shot), frames: framesFor(shot), seed: shot.seed, audio: shot.audio,
      latentSplit, latentScale: shot.latentScale || '2',
      refs, audios,
    })
    flash(new Date().toLocaleTimeString() + ' · 已提交「' + (shot.name || ('片段 ' + (form.shots.indexOf(shot) + 1))) + '」')
  })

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

  // One card per clip: its own keyframes, prompt, duration and seed. Ratio and
  // pixel budget stay global because a batch is normally delivered in one format.
  const shotCard = (shot, index, mode) => {
    const frames = framesFor(shot)
    const manualTypedText = shot.manual ? String(shot.framesText || '').trim() : ''
    const manualTypedFrames = Number(manualTypedText)
    const manualFrameAdjusted = Boolean(manualTypedText
      && (!Number.isFinite(manualTypedFrames) || manualTypedFrames !== frames))
    const busyMode = promptBusy && promptBusy.shotId === shot.id ? promptBusy.mode : null
    const stored = undoMap[shot.id]
    const canUndo = typeof stored === 'string'
    const refKeys = ['ref1', 'ref2', 'ref3', 'ref4', 'ref5', 'ref6', 'ref7', 'ref8', 'ref9']
    const audioKeys = ['audio1', 'audio2', 'audio3', 'audio4']
    const refUsed = refKeys.filter((key) => shot[key]).length
    const audioUsed = audioKeys.filter((key) => shot[key]).length
    const promptGroup = mode === 'ref' ? 'ref' : 'fl'
    const promptProfile = activePromptProfile(promptGroup)
    const promptProfiles = promptProfilesForGroup(promptGroup)
    // Tela numbers pictures/videos independently; a video's reference audio
    // takes an Audio label before extra audio. Show both the input slot and
    // the canonical label so users can write prompts unambiguously.
    const referenceMap = buildTelaReferenceLabels(shot, videoAudioMeta)
    const refLabels = {}
    for (let index = 0; index < refKeys.length; index += 1) {
      const key = refKeys[index]
      const file = shot[key]
      const map = referenceMap.labels[key]
      if (!file) {
        refLabels[key] = '参考图 / 视频（可选）'
      } else if (isVideoPath(file)) {
        refLabels[key] = '槽 ' + (index + 1) + ' · 参考视频 ' + map.tag
          + (map.hasAudio === true ? ' · 参考原声 ' + map.audioTag
            : (map.hasAudio === false ? ' · 没有声音' : ''))
      } else {
        refLabels[key] = '槽 ' + (index + 1) + ' · 参考图 ' + map.tag
      }
    }
    const audioLabels = {}
    for (const key of audioKeys) {
      const map = referenceMap.labels[key]
      audioLabels[key] = shot[key]
        ? { label: '额外添加的音频', tag: map.tag }
        : { label: '额外音频（可选）', tag: '' }
    }
    const videoItems = referenceMap.items.filter((item) => item.kind === 'video')
    const videoAudioTags = videoItems.filter((item) => item.audioTag).map((item) => item.audioTag)
    let audioNumberingNote = ''
    if (mode === 'ref') {
      if (videoItems.some((item) => item.hasAudio === null)) {
        audioNumberingNote = '正在检测参考视频有没有声音；检测完成后再确定下面额外音频的编号。'
      } else if (videoAudioTags.length) {
        audioNumberingNote = '参考视频的声音 ' + videoAudioTags.join('、')
          + ' 已占用；下面第一个额外音频是 <Audio ' + (videoAudioTags.length + 1) + '>，不是 <Audio 1>。'
      } else {
        audioNumberingNote = '参考视频没有声音；下面第一个额外音频是 <Audio 1>。'
      }
    }
    const showAudioPanel = mode === 'ref' && (audioUsed > 0 || Boolean(audioPanelsOpen[shot.id]))
    let audioChoice = ['auto', 'forced', 'generate', 'none'].includes(shot.audio)
      ? shot.audio
      : 'generate'
    if (mode !== 'ref' && audioChoice === 'auto') audioChoice = 'generate'
    const autoWouldForce = mode === 'ref' && referenceMap.forcedAllowed
    let audioModeHint = ''
    let audioModeWarn = false
    if (mode === 'ref') {
      if (audioChoice === 'auto') {
        audioModeHint = autoWouldForce
          ? '自动：将沿用参考视频原声（Tela forced）；提示词不要写 (S1) 或 <d> 新对白标签，改为保留原声并让嘴型同步。'
          : '自动：将生成音频（Tela generate）。'
      } else if (audioChoice === 'forced') {
        audioModeHint = referenceMap.forcedAllowed
          ? '沿用参考视频原声（Tela forced）；提示词不要写 (S1) 或 <d> 新对白标签，改为保留原声并让嘴型同步。'
          : '不可用：' + referenceMap.forcedReason
        audioModeWarn = !referenceMap.forcedAllowed
      } else if (audioChoice === 'none') {
        audioModeHint = '输出无音频（Tela none）。'
      } else {
        audioModeHint = '生成音频（Tela generate）；新对白用 (S1) 和 <d> 标签，音色参考用 <Audio N>。'
        if (autoWouldForce) {
          audioModeHint += ' 检测到带原声的参考视频；想保留原声请改成「自动」或「沿用参考视频原声」。'
          audioModeWarn = true
        }
      }
    }
    const audioModeOptions = mode === 'ref' ? [
      ['auto', '自动（按素材）'],
      ['forced', '沿用参考视频原声'],
      ['generate', '生成音频'],
      ['none', '无音频'],
    ] : [
      ['generate', '生成音频'],
      ['none', '无音频'],
    ]
    const audioModeSelect = h('select', {
      className: 'tw-select',
      value: audioChoice,
      onChange: (e) => patchShot(shot.id, { audio: e.target.value }),
      title: mode === 'ref' ? '参考视频原声、生成音频或无音频' : '生成音频或无音频',
    }, audioModeOptions.map(([value, label]) => h('option', {
      key: value, value,
      disabled: value === 'forced' && !referenceMap.forcedAllowed,
    }, label)))
    const audioModeNote = mode === 'ref' ? h('div', {
      style: {
        fontSize: 11, lineHeight: 1.55, color: audioModeWarn ? c.warn : c.text2,
        display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
        overflowWrap: 'anywhere',
      },
    },
      h('span', null, audioModeHint),
      audioChoice === 'generate' && autoWouldForce ? h('button', {
        type: 'button',
        onClick: () => patchShot(shot.id, { audio: 'auto' }),
        style: {
          padding: '2px 8px', borderRadius: 6, border: '1px solid ' + SLOT_BUTTON_BORDER,
          background: c.layer2, color: c.text, fontSize: 10.5, cursor: 'pointer',
        },
      }, '改用自动') : null) : null
    // All eight slots are always on screen: what you can see is what the
    // panel can do, and nothing appears or disappears while filling them.
    const refFields = refKeys.map((key) => h('div', { key, style: { minWidth: 0 } },
      imageField(shot, key, refLabels[key], { fill: true })))
    const accent = mode === 'fl' ? '#4f8cff' : '#a855f7'
    const generationSummary = (modelPages[mode] || {}).summary || {}
    const latentActive = generationSummary.kind === 'latent'
    const latentStepTotal = Number(generationSummary.latentSteps)
    const latentSplitChoices = latentActive ? latentSplitOptionsFor(latentStepTotal) : []
    const latentSplitValue = latentActive ? resolveLatentSplit(latentStepTotal, shot.latentSplit) : ''
    const lowSize = sizeFor(shot)
    const latentHigh = latentActive ? latentHighSizeFor(lowSize, shot.latentScale) : ''
    const highMp = latentHigh
      ? (latentHigh.split('x').map(Number).reduce((a, b) => a * b, 1) / 1048576).toFixed(2)
      : ''
    return h('div', {
      key: shot.id,
      className: 'tw-card',
      style: {
        padding: '14px 16px 14px 18px', display: 'grid', gap: 12,
        '--tw-accent': accent,
      },
    },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
      // Sequence badge stays, but quietly: it is only a position hint and it
      // shifts when a clip is deleted, so the name is what identifies a clip.
      h('span', {
        className: 'tw-badge',
        style: {
          display: 'inline-flex', alignItems: 'center', flex: '0 0 auto',
          padding: '2px 10px', borderRadius: 999, fontSize: 11,
        },
      }, '片段 ' + (index + 1)),
      h('input', {
        value: shot.name,
        placeholder: '请输入名称（默认用提示词开头）',
        onChange: (e) => patchShot(shot.id, { name: e.target.value }),
        style: {
          flex: '1 1 220px', maxWidth: 340, minWidth: 0, padding: '7px 12px', borderRadius: 8,
          fontSize: 13, color: c.text, background: c.layer1, boxSizing: 'border-box',
          border: '1px solid ' + c.borderStrong, outline: 'none',
          boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
        },
      }),
      h('div', { style: { flex: 1 } }),
      form.shots.length > 1 ? h('button', {
        type: 'button', onClick: () => removeShot(shot.id),
        className: 'tw-prompt-manage is-danger', title: '删除这个片段',
      },
      h('svg', {
        viewBox: '0 0 24 24', width: 14, height: 14, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
      h('path', { d: 'M4 7h16' }),
      h('path', { d: 'M9 7V4h6v3' }),
      h('path', { d: 'M6 7l1 13h10l1-13' }),
      h('path', { d: 'M10 11v5M14 11v5' })),
      h('span', null, '删除')) : null),
    h('div', { className: 'tw-shot-grid' },
      // Two separate material columns: keyframes belong to FL2VA, references
      // to Ref2VA. Keeping them apart stops the two pipelines from looking
      // like one pool of ten pictures.
      h('div', {
        className: mode === 'ref' ? 'tw-ref-col' : 'tw-fl-col',
      },
        h('div', {
          className: 'tw-inset',
          style: { display: 'grid', gap: 8, padding: 10, minWidth: 0 },
        },
        mode === 'fl'
          ? h('div', { style: { fontSize: 12, color: accent, fontWeight: 600 } }, '首尾帧（FL2VA）')
          : h('div', { style: { fontSize: 12, color: accent, fontWeight: 600 } },
              '参考图（Ref2VA） · 已放 ' + refUsed + ' 张'),
        // Nine references read as a 3×3 block; one long row looked wrong.
        h('div', {
          className: mode === 'ref' ? 'tw-ref-grid' : 'tw-fl-slots',
        },
          mode === 'fl'
            ? [imageField(shot, 'first', '首帧（可选）', { fill: true }), imageField(shot, 'last', '尾帧（可选）', { fill: true })]
            : refFields),
        mode === 'ref' && !showAudioPanel ? h('div', {
          style: { display: 'grid', gap: 5 },
        },
        h('button', {
          type: 'button',
          onClick: () => setAudioPanelsOpen((prev) => Object.assign({}, prev, { [shot.id]: true })),
          title: '参考视频自带的声音会自动编号；这里只放你另外上传的音频',
          style: {
            width: '100%', padding: '6px 10px', borderRadius: 8,
            border: '1px solid ' + c.borderStrong, background: c.layer2,
            color: c.text, fontSize: 11.5, cursor: 'pointer', textAlign: 'center',
          },
        }, '＋ 添加额外音频'),
        h('div', { style: { fontSize: 10.5, color: c.text2, lineHeight: 1.55 } },
          '参考视频自带的声音会自动编号；需要另外上传声音时再添加。')) : null),
        mode === 'ref' && showAudioPanel ? h('div', {
          className: 'tw-inset',
          style: { display: 'grid', gap: 8, padding: 10, minWidth: 0 },
        },
        h('div', {
          style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
        },
        h('div', { style: { fontSize: 12, color: accent, fontWeight: 600 } },
          '额外添加的音频 · 已放 ' + audioUsed + ' 个'),
        audioUsed === 0 ? h('button', {
          type: 'button',
          onClick: () => setAudioPanelsOpen((prev) => Object.assign({}, prev, { [shot.id]: false })),
          style: {
            padding: '2px 8px', borderRadius: 6, border: '1px solid ' + c.borderStrong,
            background: c.layer2, color: c.text2, fontSize: 10.5, cursor: 'pointer',
          },
        }, '收起') : null),
        audioNumberingNote ? h('div', {
          style: {
            fontSize: 10.5, lineHeight: 1.55, color: c.text,
            background: c.layer1, border: '1px solid ' + c.borderStrong,
            borderRadius: 8, padding: '6px 8px',
          },
        }, audioNumberingNote) : null,
        h('div', { className: 'tw-audio-grid' },
          audioKeys.map((key) => h(AudioSlot, {
            key,
            file: shot[key],
            label: audioLabels[key].label,
            tag: audioLabels[key].tag,
            onFile: (picked) => acceptAudio(picked, { shotId: shot.id, field: key }),
            onClear: () => patchShot(shot.id, { [key]: '' }),
            onPlay: () => setPlaying({
              name: pathName(shot[key]),
              url: API + '/clip?path=' + encodeURIComponent(shot[key]),
              audio: true,
              saved: true,
              path: shot[key],
            }),
          }))),
        h('div', { style: { fontSize: 10.5, color: c.text2, lineHeight: 1.65 } },
          '每个已填参考槽会显示引用标签；AI 扩写会收到同一份清单。'
          + '最终提示词不要使用“参考视频5 / 槽5”这类界面编号，直接使用引用标签。')) : null),
      h('div', { className: 'tw-prompt-col' },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h('span', { style: { color: c.text, fontWeight: 600 } }, '提示词'),
          h('div', {
            className: 'tw-prompt-tools',
          },
          canUndo ? h('button', {
            type: 'button',
            className: 'tw-btn',
            onClick: () => {
              patchShot(shot.id, { prompt: stored })
              setUndoMap((prev) => {
                const next = Object.assign({}, prev)
                delete next[shot.id]
                return next
              })
            },
            title: '撤销上一次提示词生成',
            style: PROMPT_BUTTON_STYLE,
          },
          h('svg', {
            viewBox: '0 0 24 24', width: 14, height: 14, fill: 'none',
            stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
            'aria-hidden': 'true',
          },
          h('path', { d: 'M9 14 4 9l5-5' }),
          h('path', { d: 'M4 9h10a6 6 0 0 1 0 12h-2' })),
          h('span', null, '撤销')) : null,
          h('button', {
            type: 'button', className: 'tw-btn',
            onClick: () => runPrompt(shot, 'format', mode),
            disabled: promptBusy !== null,
            title: '把提示词整理成 H3 格式，并把口语化的素材引用改成正确标签（不新增内容）',
            style: Object.assign({}, PROMPT_BUTTON_STYLE, {
              cursor: promptBusy !== null ? 'default' : 'pointer',
              opacity: promptBusy !== null ? 0.55 : 1,
            }),
          }, busyMode === 'format' ? '整理中…' : '规范提示词'),
          h('button', {
            type: 'button', className: 'tw-btn',
            onClick: () => runPrompt(shot, 'expand', mode),
            disabled: promptBusy !== null,
            title: '使用当前提示词风格做 AI 扩写。使用顶部「LLM 设置」中选用的对话模型（不是 Tela 视频引擎模型）。',
            style: Object.assign({}, PROMPT_BUTTON_STYLE, {
              cursor: promptBusy !== null ? 'default' : 'pointer',
              opacity: promptBusy !== null ? 0.55 : 1,
            }),
          }, busyMode === 'expand' ? '扩写中…' : 'AI 扩写'),
          h(PromptProfileMenuButton, {
            group: promptGroup,
            profile: promptProfile,
            profiles: promptProfiles,
            unified: true,
            onSelectProfile: (id) => changePromptProfile(promptGroup, id),
            onManage: () => openPromptManager(promptGroup),
            panelRef: shellRef,
          }),
        )),
        h('textarea', {
          value: shot.prompt,
          onChange: (e) => patchShot(shot.id, { prompt: e.target.value }),
          style: {
            flex: 1, minHeight: 224, padding: '10px 12px', fontSize: 13,
            fontFamily: mono, resize: 'vertical', boxSizing: 'border-box',
          },
        })),
    ),
    h('div', {
      className: 'tw-param-grid',
    },
      field('画面比例', h('select', {
        className: 'tw-select',
        value: shot.ratio,
        onChange: (e) => patchShot(shot.id, { ratio: e.target.value }),
      }, RATIOS.map(([label]) => h('option', { key: label, value: label }, label)))),
      field(latentActive ? '一采像素量（MP）' : '像素量（MP）', input({
        type: 'number', step: '0.1', min: '0.1', value: shot.mp,
        onChange: (e) => patchShot(shot.id, { mp: e.target.value }),
      })),
      field('时长（秒）', input({
        type: 'number', step: '0.1', min: '0.2', value: shot.seconds,
        onChange: (e) => patchShot(shot.id, { seconds: e.target.value }),
      })),
      field('种子', input({
        value: shot.seed,
        placeholder: '-1 随机',
        title: '留空或 -1 = 每次随机；填数字 = 固定可复现',
        onChange: (e) => patchShot(shot.id, { seed: e.target.value }),
      }), { title: '留空或 -1 = 每次随机；填数字 = 固定可复现' }),
      field('音频', audioModeSelect),
    ),
    mode === 'ref' ? h('div', {
      style: {
        fontSize: 11, lineHeight: 1.55, color: audioModeWarn ? c.warn : c.text2,
        marginTop: -4, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
      },
    },
    h('span', null, audioModeHint),
    audioChoice === 'generate' && autoWouldForce ? h('button', {
      type: 'button',
      onClick: () => patchShot(shot.id, { audio: 'auto' }),
      style: {
        padding: '2px 8px', borderRadius: 6, border: '1px solid ' + SLOT_BUTTON_BORDER,
        background: c.layer2, color: c.text, fontSize: 10.5, cursor: 'pointer',
      },
    }, '改用自动') : null) : null,
    latentActive ? h('div', {
      className: 'tw-grid-2',
    },
    field('二采拆分（总步数 ' + (Number.isInteger(latentStepTotal) && latentStepTotal >= 2 ? latentStepTotal : '?') + '）', h('select', {
        className: 'tw-select',
        value: latentSplitValue,
        disabled: latentSplitChoices.length === 0,
        onChange: (e) => patchShot(shot.id, { latentSplit: e.target.value }),
        style: { opacity: latentSplitChoices.length === 0 ? 0.55 : 1 },
      }, latentSplitChoices.length
        ? latentSplitChoices.map((value) => h('option', { key: value, value }, latentSplitLabel(value)))
        : [h('option', { key: 'invalid', value: '' }, '当前模型总步数无效')])),
      field('二采倍率（相对一采）', input({
        type: 'number', step: '0.25', min: '1', max: '4', value: shot.latentScale || '2',
        onChange: (e) => patchShot(shot.id, { latentScale: e.target.value }),
      })),
      h('div', {
        style: { gridColumn: '1 / -1', fontSize: 11, color: c.text2, lineHeight: 1.6 },
      },
      '一采 + 二采 = 总步数；每步 sigma 由 Tela 按当前模型调度自动生成。' +
      '总步数在「修改模型配置 → 二采总步数方案」里改。')) : null,
    h('div', {
      className: 'tw-shot-actual',
    },
      h('span', null, '实际：'),
      h('b', { style: { color: c.text, fontFamily: mono } },
        latentActive && latentHigh
          ? lowSize.replace('x', '×') + ' → ' + latentHigh.replace('x', '×')
            + ' · 一采 ' + mpFor(shot) + ' MP → 二采 ' + highMp + ' MP · '
            + frames + ' 帧 · ' + (frames / FPS).toFixed(1) + ' 秒'
          : sizeFor(shot).replace('x', '×') + ' · ' + mpFor(shot) + ' MP · '
            + frames + ' 帧 · ' + (frames / FPS).toFixed(1) + ' 秒'),
      h('span', { style: { color: c.brand, fontFamily: mono } }, '≈ ' + estimate(shot)),
      h('span', null, '（宽高取最近 32 倍数，同 ComfyUI；帧数取 17n+5，H3 模型要求）'),
      h('div', { style: { flex: 1 } }),
      h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' } },
        h('input', {
          type: 'checkbox', checked: shot.manual,
          onChange: (e) => patchShot(shot.id, { manual: e.target.checked }),
        }),
        '手动指定'),
    ),
    shot.manual ? h('div', { className: 'tw-grid-2' },
      field('尺寸（写成 宽x高，只能是字母 x）', input({
        value: shot.sizeText, placeholder: sizeFor(shot),
        onChange: (e) => patchShot(shot.id, { sizeText: e.target.value }),
      })),
      field('帧数（17n+5）', input({
        value: shot.framesText, placeholder: String(frames),
        onChange: (e) => patchShot(shot.id, { framesText: e.target.value }),
      })),
    ) : null,
    shot.manual && manualFrameAdjusted ? h('div', {
      style: { fontSize: 11, color: c.warn, lineHeight: 1.6 },
    }, !Number.isFinite(manualTypedFrames)
      ? '帧数输入无法识别，会按 ' + frames + ' 帧提交。'
      : '手动帧数会按 17n+5 对齐为 ' + frames + ' 帧提交。') : null,
    h('div', { className: 'tw-shot-submit' },
      button('提交任务', () => submitShot(shot), { primary: true, disabled: busy }),
      h('span', { style: { fontSize: 12.5, color: c.text2 } }, '只提交本片段任务')),
    h(SubmitEngineHint, {
      pageId: mode === 'ref' ? 'ref' : 'fl',
      pages: modelPages,
      engine,
      workRunning: workInProgress,
    }))
  }

  // Tasks belong to the clip that produced them, so each card carries its own
  // list instead of one global table.
  const shotTasks = (shot) => renderTaskPanel(
    (state ? state.jobs || [] : []).filter((job) => job.source === shot.id),
    '本片段的任务',
    shot.name,
  )

  const addBlock = () => h('section', {
    key: 'add',
    className: 'tw-add',
    style: {
      border: '1px dashed ' + c.borderStrong, borderRadius: 12,
      background: c.layer1, padding: 10,
    },
  },
  h('button', {
    type: 'button', onClick: addShot,
    style: {
      width: '100%', padding: '20px 24px', borderRadius: 10, fontSize: 16, fontWeight: 600,
      letterSpacing: 0.3, cursor: 'pointer', border: '1px dashed ' + c.borderStrong,
      background: c.layer2, color: c.text, whiteSpace: 'nowrap',
    },
  }, '+ 添加下一个片段'))

  // 首尾帧 and 参考图 are separate queues: different checkpoint, different
  // material, and a preset that only applies after a restart.
  const tabs = [['fl', '首尾帧'], ['ref', '参考图'], ['image', '文生图'], ['imgedit', '图生图'], ['redraw', '重绘'], ['feature', '长视频'], ['remake', '人物替换'], ['scene', '场景替换'], ['upscale', '超分']]
  const utilityTabs = [['outputs', '视频库'], ['images', '图片库'], ['logs', '引擎日志']]

  // --- super-resolution tab -------------------------------------------------
  // Upscaling is a separate model, so it can only run with the engine stopped.
  const upscaleRuns = () => (state && Array.isArray(state.upscales) ? state.upscales : [])
  const upscaleMediaName = /\.(?:mp4|mov|webm|mkv|avi|m4v|wmv|flv|ts|png|jpe?g|webp)$/i
  const isUpscaleImageName = (value) => /\.(?:png|jpe?g|webp)$/i.test(String(value || ''))
  const isUpscaleVideoName = (value) => /\.(?:mp4|mov|webm|mkv|avi|m4v|wmv|flv|ts)$/i.test(String(value || ''))
  const upscaleVideoFiles = () => {
    const base = state && Array.isArray(state.outputs) ? state.outputs : []
    const rows = base.map((row) => ({ path: row.path, name: row.name, probe: row.probe, kind: 'video' }))
    for (const extra of upscaleExtra) {
      if (!isUpscaleVideoName(extra.path)) continue
      if (!rows.some((row) => row.path === extra.path)) rows.unshift(Object.assign({}, extra, { kind: 'video' }))
    }
    return rows
  }
  const upscaleImageFiles = () => {
    const base = Array.isArray(upscaleLibraryImages) ? upscaleLibraryImages : []
    const rows = base.map((row) => ({
      path: row.path, name: row.name, bytes: row.bytes, at: row.at,
      meta: row.meta || null, probe: null, kind: 'image',
    }))
    for (const extra of upscaleExtra) {
      if (!isUpscaleImageName(extra.path)) continue
      if (!rows.some((row) => row.path === extra.path)) rows.unshift(Object.assign({}, extra, { kind: 'image' }))
    }
    return rows
  }
  const upscaleFiles = () => (upscaleSourceKind === 'image' ? upscaleImageFiles() : upscaleVideoFiles())
  const pickedSources = () => upscaleVideoFiles().concat(upscaleImageFiles())
    .filter((row) => upscaleSel[row.path])
    .map((row) => row.path)

  const submitUpscale = (sources) => run(async () => {
    if (!sources.length) throw new Error('先选择要超分的文件')
    const out = await call('POST', '/upscale', { sources })
    flash('已加入超分队列：' + (out.queued || sources.length) + ' 个', c.ok)
    setUpscaleSel({})
    setUpscaleExtra([])
  })

  const addUpscaleFiles = (rawFiles) => {
    const files = Array.from(rawFiles || [])
      .filter((file) => upscaleMediaName.test(file.name || ''))
    if (!files.length) { flash('只能添加视频或图片文件', c.warn); return }
    run(async () => {
      const added = []
      for (const file of files) {
        const fallbackType = isUpscaleImageName(file.name)
          ? (/\.png$/i.test(file.name) ? 'image/png'
            : (/\.webp$/i.test(file.name) ? 'image/webp' : 'image/jpeg'))
          : 'video/mp4'
        const res = await fetch(API + '/upload?name=' + encodeURIComponent(file.name), {
          method: 'POST',
          headers: { 'Content-Type': file.type || fallbackType },
          body: file,
        })
        const payload = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(payload.error || ('上传失败 HTTP ' + res.status))
        const uploadedPath = payload.path
        added.push({
          path: uploadedPath,
          name: pathName(uploadedPath),
          bytes: payload.bytes,
          probe: payload.probe || null,
          at: Date.now(),
          kind: isUpscaleImageName(uploadedPath) ? 'image' : 'video',
        })
      }
      setUpscaleExtra((prev) => prev.concat(added))
      if (added[0] && added[0].kind) setUpscaleSourceKind(added[0].kind)
      setUpscaleSel((prev) => {
        const next = Object.assign({}, prev)
        for (const row of added) next[row.path] = true
        return next
      })
      flash('已加入 ' + added.length + ' 个文件')
    })
  }

  const dropUpscale = (event) => {
    event.preventDefault()
    event.stopPropagation()
    addUpscaleFiles(event.dataTransfer && event.dataTransfer.files)
  }

  const upscaleView = () => {
    const upscaleModelPage = modelPages && modelPages.upscale
    const upscaleSummary = upscaleModelPage && upscaleModelPage.summary
    const upscaleVersionName = upscaleSummary ? upscaleSummary.versionName : ''
    const upscaleModelField = upscaleSummary && Array.isArray(upscaleSummary.fields)
      ? upscaleSummary.fields.find((field) => field && field.role === 'upscaler')
      : null
    const upscaleModelFile = String(
      (upscaleModelField && (upscaleModelField.title || upscaleModelField.value)) || '',
    )
    const upscaleIsSeedvr = Boolean(
      (upscaleSummary && upscaleSummary.kind === 'seedvr2') || /seedvr/i.test(upscaleModelFile),
    )
    // RelayVSR is a one-step keyframe pass plus a flash decoder, so 0.12s/frame
    // is only a rough guide for that family. SeedVR2 speed varies too much to
    // pretend we can estimate it here.
    const SECONDS_PER_FRAME = 0.12
    const estimate = (file) => {
      if (upscaleIsSeedvr) return 0
      const probe = file.probe || {}
      const frames = probe.frames || (probe.duration && probe.fps ? Math.round(probe.duration * probe.fps) : 0)
      if (!frames) return 0
      return Math.round(frames * SECONDS_PER_FRAME)
    }
    const pace = (seconds) => seconds >= 90
      ? '约 ' + Math.round(seconds / 60) + ' 分钟'
      : '约 ' + Math.max(1, Math.round(seconds)) + ' 秒'
    const busy = engine.status === 'ready' || engine.status === 'starting'
    const videos = upscaleVideoFiles()
    const images = upscaleImageFiles()
    const sourceIsImage = upscaleSourceKind === 'image'
    const files = sourceIsImage ? images : videos
    const picked = pickedSources()
    const runs = upscaleRuns().slice().sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
    const videoSelected = videos.filter((file) => upscaleSel[file.path]).length
    const imageSelected = images.filter((file) => upscaleSel[file.path]).length
    const chosenVideos = videos.filter((file) => upscaleSel[file.path])
    const chosenImages = images.filter((file) => upscaleSel[file.path])
    const chosenCount = chosenVideos.length + chosenImages.length
    const totalSeconds = chosenVideos.reduce((sum, file) => sum + estimate(file), 0)
    const chosenParts = []
    if (chosenVideos.length) chosenParts.push('视频 ' + chosenVideos.length + ' 个')
    if (chosenImages.length) chosenParts.push('图片 ' + chosenImages.length + ' 张')
    const refreshImages = () => run(async () => {
      setUpscaleLibraryImages(await loadAllImagesForUpscale())
      flash('已刷新图片库', c.ok)
    })
    const startNow = () => submitUpscale(picked)
    // Stop only. Starting the upscale is the user's next, separate action.
    const stopOnly = () => run(async () => {
      await call('POST', '/engine/stop')
      flash('引擎已停止，现在可以开始超分', c.ok)
    })
    const toggle = (file) => setUpscaleSel((prev) => {
      const next = Object.assign({}, prev)
      if (next[file]) delete next[file]
      else next[file] = true
      return next
    })
    const sourceKindButton = (kind, label, count) => {
      const active = upscaleSourceKind === kind
      return h('button', {
        type: 'button',
        onClick: () => setUpscaleSourceKind(kind),
        style: {
          padding: '4px 10px', borderRadius: 6, fontSize: 11.5, cursor: 'pointer',
          border: '1px solid ' + (active ? c.brand : 'transparent'),
          background: active ? 'color-mix(in srgb, ' + c.brand + ' 15%, transparent)' : 'transparent',
          color: active ? c.brand : c.text2,
          whiteSpace: 'nowrap',
        },
      }, label + (count ? ' (' + count + ')' : ''))
    }
    const imageSourceModeLabel = (meta) => meta.mode === 'edit' ? '图生图'
      : (meta.mode === 'redraw' ? '重绘'
        : (meta.mode === 'text' ? '文生图'
          : (meta.mode === 'upscale' ? '超分' + (meta.scale ? ' ×' + meta.scale : '') : '')))
    const imageSourceTile = (file) => {
      const meta = file.meta || {}
      const isSelected = Boolean(upscaleSel[file.path])
      const facts = [
        meta.width && meta.height ? meta.width + '×' + meta.height : '分辨率未知',
        imageSourceModeLabel(meta),
        typeof file.bytes === 'number' && file.bytes
          ? (file.bytes / 1048576).toFixed(1) + ' MB'
          : null,
        file.at
          ? new Date(file.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
          : null,
      ].filter(Boolean).join(' · ')
      return h('div', {
        key: file.path,
        className: 'tw-row',
        style: {
          position: 'relative', display: 'grid', gap: 5, padding: 6, borderRadius: 10,
          border: '1px solid ' + (isSelected ? c.brand : c.border), background: c.layer2,
          minWidth: 0,
        },
      },
      h('label', {
        title: '选择这张图片',
        onClick: (event) => event.stopPropagation(),
        style: {
          position: 'absolute', top: 8, left: 8, zIndex: 2,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          padding: 3, borderRadius: 6, border: '1px solid rgba(255,255,255,0.32)',
          background: 'rgba(0,0,0,0.58)', cursor: 'pointer',
        },
      }, h('input', {
        type: 'checkbox',
        checked: isSelected,
        'aria-label': '选择图片',
        onChange: () => toggle(file.path),
        style: { width: 14, height: 14, margin: 0, cursor: 'pointer' },
      })),
      h('button', {
        type: 'button', title: file.path,
        onClick: () => setZoom({ path: file.path }),
        style: {
          display: 'block', width: '100%', aspectRatio: '1', padding: 0, border: 'none',
          background: 'transparent', cursor: 'zoom-in', borderRadius: 8, overflow: 'hidden',
        },
      }, h('img', {
        src: API + '/image?path=' + encodeURIComponent(file.path),
        alt: file.name || '图片',
        loading: 'lazy', decoding: 'async',
        style: {
          display: 'block', width: '100%', height: '100%', objectFit: 'cover',
          background: 'var(--dsw-alias-bg-layer-1)',
        },
      })),
      h('div', {
        title: file.path,
        style: {
          minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          fontSize: 11, color: c.text,
        },
      }, file.name),
      h('div', {
        title: facts,
        style: {
          minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          fontSize: 10.5, color: c.text2, fontFamily: mono,
        },
      }, facts))
    }
    const videoSourceRow = (file) => {
      const probe = file.probe || {}
      const meta = file.meta || {}
      const facts = [
        probe.width ? probe.width + '×' + probe.height : '分辨率未知',
        probe.duration ? probe.duration.toFixed(1) + ' 秒' : null,
        estimate(file) ? '预计 ' + pace(estimate(file)) : null,
        typeof file.bytes === 'number' && file.bytes
          ? (file.bytes / 1048576).toFixed(1) + ' MB'
          : null,
        file.at
          ? new Date(file.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
          : null,
      ].filter(Boolean).join(' · ')
      return h('label', {
        key: file.path,
        className: 'tw-row',
        style: {
          display: 'flex', gap: 10, alignItems: 'center', padding: '7px 8px',
          borderRadius: 8, cursor: 'pointer', fontSize: 12,
        },
      },
      h('input', {
        type: 'checkbox', checked: Boolean(upscaleSel[file.path]),
        onChange: () => toggle(file.path),
      }),
      h('div', { style: { flex: '1 1 auto', minWidth: 0, display: 'grid', gap: 2 } },
        h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 } },
          h('span', {
            style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            title: file.path,
          }, file.name),
          meta.scale
            ? h('span', {
                style: {
                  flex: '0 0 auto', fontSize: 10, padding: '0 6px', borderRadius: 999,
                  color: c.ok, background: 'color-mix(in srgb, ' + c.ok + ' 15%, transparent)',
                  border: '1px solid color-mix(in srgb, ' + c.ok + ' 35%, transparent)',
                },
              }, '已超分 ×' + meta.scale)
            : null),
        h('div', {
          style: { color: c.text2, fontFamily: mono, fontSize: 10.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
        }, facts)),
      h('button', {
        type: 'button', className: 'tw-btn tw-soft',
        onClick: (event) => {
          event.preventDefault()
          event.stopPropagation()
          setPlaying({
            name: file.name,
            url: API + '/clip?path=' + encodeURIComponent(file.path),
            saved: true,
            path: file.path,
          })
        },
        style: {
          flex: '0 0 auto', padding: '4px 10px', borderRadius: 8, fontSize: 11.5,
          cursor: 'pointer', color: c.text,
        },
      }, '▶ 播放'))
    }
    return h('div', { style: { display: 'grid', gap: 12 } },
      h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 10 } },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' } },
          h('div', { style: { fontSize: 13, fontWeight: 600 } }, '超分（把已有视频或图片放大）'),
          h('div', { style: { fontSize: 11.5, color: c.text2 } },
            '模型、VAE 和倍率由当前超分版本'
            + (upscaleVersionName ? '「' + upscaleVersionName + '」' : '')
            + '配置决定')),
        busy
          ? h('div', {
              style: {
                display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap',
                padding: '8px 10px', borderRadius: 9,
                background: 'color-mix(in srgb, ' + c.warn + ' 12%, transparent)',
                border: '1px solid color-mix(in srgb, ' + c.warn + ' 35%, transparent)',
              },
            },
            h('span', { style: { fontSize: 12, color: c.warn } },
              '超分需要先关闭生成模型（引擎正在运行，占着显存）'),
            h('div', { style: { flex: 1 } }),
            button('停止引擎', stopOnly, { primary: true }))
          : null,
        h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' } },
          button(busy ? '开始超分（先停引擎）' : '开始超分', startNow, { primary: true, disabled: busy || !chosenCount }),
          h('span', { style: { fontSize: 11.5, color: c.text2 } },
            chosenCount
              ? '已选 ' + chosenParts.join('、') + '，按顺序处理'
                + (totalSeconds ? ' · 视频预计 ' + pace(totalSeconds) : '')
              : '先在下面选择或拖入视频或图片'))),
      h('section', {
        className: 'tw-card',
        style: { padding: 12, display: 'grid', gap: 8 },
        onDragOver: (event) => event.preventDefault(),
        onDrop: dropUpscale,
      },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h('div', { style: { fontSize: 12.5, fontWeight: 600 } }, '源文件'),
          h('div', {
            style: {
              display: 'inline-flex', gap: 2, padding: 2, borderRadius: 8,
              border: '1px solid ' + c.border, background: c.layer2,
            },
          },
          sourceKindButton('video', '视频', videoSelected),
          sourceKindButton('image', '图片', imageSelected))),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
          sourceIsImage
            ? h('button', {
                type: 'button', className: 'tw-btn tw-ghost', onClick: refreshImages,
                style: { padding: '4px 10px', borderRadius: 8, fontSize: 11.5, cursor: 'pointer', color: c.text },
              }, '刷新图片')
            : null,
          h('label', {
            title: '选择视频或图片文件',
            style: {
              padding: '4px 10px', borderRadius: 8, fontSize: 11.5, cursor: 'pointer',
              border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
              whiteSpace: 'nowrap',
            },
          }, '添加文件',
          h('input', {
            type: 'file', multiple: true,
            accept: 'image/png,image/jpeg,image/webp,video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v,.png,.jpg,.jpeg,.webp',
            style: { display: 'none' },
            onChange: (event) => {
              const list = Array.from(event.target.files || [])
              event.target.value = ''
              addUpscaleFiles(list)
            },
          })),
          h('div', { style: { fontSize: 11, color: c.text2 } }, '或拖入'))),
      h('div', {
        style: {
          display: 'grid', gap: 4,
          maxHeight: sourceIsImage ? 380 : 260,
          overflowY: 'auto',
        },
      },
      files.length
        ? sourceIsImage
          ? h('div', {
              style: {
                display: 'grid', gap: 10,
                gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))',
                alignContent: 'start',
              },
            }, files.map(imageSourceTile))
          : files.map(videoSourceRow)
        : h('div', { style: { fontSize: 12, color: c.text2 } },
          sourceIsImage && upscaleLibraryImages === null
            ? '读取中…'
            : (sourceIsImage ? '图片库是空的，先出图或拖入图片' : '视频库是空的，先出片或拖入文件'))),
      h('div', {
        onDragOver: (event) => event.preventDefault(),
        onDrop: dropUpscale,
        style: {
          padding: '14px 10px', borderRadius: 10, textAlign: 'center',
          border: '1px dashed ' + c.borderStrong, fontSize: 12, color: c.text2,
        },
      }, '把视频或图片拖到这里加入列表')),
      runs.length
        ? h('section', { className: 'tw-card', style: { padding: 12, display: 'grid', gap: 6 } },
            h('div', { style: { fontSize: 12.5, fontWeight: 600, marginBottom: 2 } }, '超分任务'),
            runs.map((runRow) => {
              const rowIsImage = runRow.kind === 'image'
                || (runRow.kind !== 'video' && isUpscaleImageName(runRow.output || runRow.source))
              const rowDir = rowIsImage ? (state && state.imageDir) : (state && state.videoDir)
              const outputPath = runRow.path || ((rowDir || '') + '\\' + (runRow.output || ''))
              return h('div', {
                key: runRow.id,
                className: 'tw-row',
                style: { display: 'grid', gap: 4, padding: '7px 8px', borderRadius: 8 },
              },
            h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', fontSize: 12 } },
              h('span', { style: { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                runRow.source + (runRow.output ? ' → ' + runRow.output : '')),
              h('span', {
                style: {
                  color: runRow.status === 'failed' ? c.error : (runRow.status === 'done' ? c.ok : c.brand),
                  fontSize: 11.5, whiteSpace: 'nowrap',
                },
              }, runRow.status === 'done'
                ? '完成'
                : (runRow.status === 'failed'
                  ? '失败'
                  : (runRow.status === 'queued'
                    ? '排队中'
                    : (runRow.status === 'orphan' ? '遗留进程' : '超分中'))))),
            h('div', { style: { display: 'flex', gap: 10, alignItems: 'center' } },
              // tela prints no percentage under a pipe, so a running job shows a
              // moving stripe plus elapsed time instead of a frozen 0% bar.
              h('div', { style: { flex: '1 1 auto', minWidth: 60 } },
                (runRow.status === 'running' || runRow.status === 'orphan') && !runRow.progress
                  ? h('div', { className: 'tw-indet', style: { height: 5 } })
                  : bar(runRow.progress, runRow.status === 'failed' ? c.error : (runRow.status === 'done' ? c.ok : c.brand))),
              h('span', { style: { fontSize: 10.5, color: c.text2, fontFamily: mono, whiteSpace: 'nowrap' } },
                runRow.status === 'queued'
                  ? '等待'
                  : (runRow.progress ? Math.round(runRow.progress) + '% · ' : '') + runRow.elapsed + '秒')),
            runRow.stage ? h('div', {
              style: { fontSize: 10.5, color: c.text2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: 0.85 },
              title: runRow.stage,
            }, runRow.stage) : null,
            runRow.error ? h('div', {
              style: { fontSize: 10.5, color: c.error, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
              title: runRow.error,
            }, runRow.error) : null,
            runRow.status === 'done' ? h('div', { style: { display: 'flex', gap: 6, marginTop: 2 } },
              rowIsImage
                ? h('button', {
                    type: 'button', className: 'tw-btn tw-soft',
                    onClick: () => setZoom({ path: outputPath }),
                    style: { padding: '3px 10px', borderRadius: 8, fontSize: 11, cursor: 'pointer', color: c.text },
                  }, '查看')
                : h('button', {
                    type: 'button', className: 'tw-btn tw-soft',
                    onClick: () => setPlaying({
                      name: runRow.output,
                      url: API + '/clip?path=' + encodeURIComponent(outputPath),
                      saved: true,
                      path: outputPath,
                    }),
                    style: { padding: '3px 10px', borderRadius: 8, fontSize: 11, cursor: 'pointer', color: c.text },
                  }, '播放'),
              h('button', {
                type: 'button', className: 'tw-btn tw-soft',
                onClick: () => run(async () => {
                  await call('POST', '/reveal', { path: outputPath })
                }),
                style: { padding: '3px 10px', borderRadius: 8, fontSize: 11, cursor: 'pointer', color: c.text },
              }, '在文件夹中显示')) : null,
            runRow.status === 'running' ? h('button', {
              type: 'button',
              className: 'tw-btn tw-soft',
              onClick: () => run(async () => {
                await call('POST', '/upscale/cancel', { id: runRow.id })
                flash('已取消', c.warn)
              }),
              style: { justifySelf: 'start', padding: '3px 10px', borderRadius: 8, fontSize: 11, color: c.error, cursor: 'pointer' },
            }, '取消') : null)}))
        : null)
  }
  // --- H3-Image tab ---------------------------------------------------------
  const imageView = (mode = 'text') => {
    const imageInput = {
      padding: '5px 10px', borderRadius: 8, fontSize: 12, color: c.text,
      background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border,
      outline: 'none', boxSizing: 'border-box',
    }
    const isEdit = mode === 'edit'
    const isRedraw = mode === 'redraw'
    const isText = !isEdit && !isRedraw
    const modePrompt = isRedraw
      ? imageRedrawPrompt
      : (isEdit ? imageEditPrompt : imagePrompt)
    const setModePrompt = isRedraw
      ? setImageRedrawPrompt
      : (isEdit ? setImageEditPrompt : setImagePrompt)
    const promptBusy = isRedraw
      ? imageRedrawPromptBusy
      : (isEdit ? imageEditPromptBusy : imagePromptBusy)
    const setPromptBusy = isRedraw
      ? setImageRedrawPromptBusy
      : (isEdit ? setImageEditPromptBusy : setImagePromptBusy)
    const promptUndo = isRedraw
      ? imageRedrawPromptUndo
      : (isEdit ? imageEditPromptUndo : imagePromptUndo)
    const setPromptUndo = isRedraw
      ? setImageRedrawPromptUndo
      : (isEdit ? setImageEditPromptUndo : setImagePromptUndo)
    const modePromptSettings = isRedraw
      ? imageRedrawPromptSettings
      : (isEdit ? imageEditPromptSettings : imageTextPromptSettings)
    const setModePromptSettings = isRedraw
      ? setImageRedrawPromptSettings
      : (isEdit ? setImageEditPromptSettings : setImageTextPromptSettings)
    const modeTemplates = Array.isArray(modePromptSettings.templates)
      ? modePromptSettings.templates : []
    const selectedBaseTemplate = modeTemplates.find(
      (item) => item.id === modePromptSettings.fixedBaseId,
    ) || null
    const fixedBaseText = selectedBaseTemplate && selectedBaseTemplate.text.trim()
      ? selectedBaseTemplate.text.trim() : ''
    const promptReady = Boolean(modePrompt.trim() || fixedBaseText)
    const updateModePromptSettings = (patch) => {
      setModePromptSettings((prev) => Object.assign({}, prev, patch))
    }
    const applyImageTemplate = (templateId) => {
      const template = modeTemplates.find((item) => item.id === templateId)
      if (!template || !template.text.trim()) return
      if (modePrompt === template.text) return
      setPromptUndo(modePrompt.trim() ? modePrompt : '')
      setModePrompt(template.text)
    }
    const modeName = isRedraw ? imageRedrawName : (isEdit ? imageEditName : imageName)
    const setModeName = isRedraw ? setImageRedrawName : (isEdit ? setImageEditName : setImageName)
    const modeAspect = isEdit ? imageEditAspect : imageAspect
    const setModeAspect = isEdit ? setImageEditAspect : setImageAspect
    const modeMP = isEdit ? imageEditMP : imageMP
    const setModeMP = isEdit ? setImageEditMP : setImageMP
    const modeSeed = isRedraw ? imageRedrawSeed : (isEdit ? imageEditSeed : imageSeed)
    const setModeSeed = isRedraw ? setImageRedrawSeed : (isEdit ? setImageEditSeed : setImageSeed)
    const modeCount = isRedraw ? imageRedrawCount : (isEdit ? imageEditCount : imageCount)
    const setModeCount = isRedraw ? setImageRedrawCount : (isEdit ? setImageEditCount : setImageCount)
    const modelPageId = isRedraw ? 'repaint' : (isEdit ? 'imgedit' : 'image')
    const modeLabel = isText ? '文生图' : (isEdit ? '图生图' : '重绘')
    const editSlots = isEdit ? imageEditSources : []
    const editFilled = isEdit ? imageEditSources.filter((path) => path) : []
    const editSlotLabels = []
    if (isEdit) {
      let order = 0
      for (const path of imageEditSources) {
        if (path) {
          order += 1
          editSlotLabels.push('参考图 ' + order)
        } else {
          editSlotLabels.push('参考图')
        }
      }
    }
    const editSlotLabelNodes = editSlotLabels.map((label, index) => {
      if (index < 2) return label
      return h(React.Fragment, null, label,
        h('button', {
          type: 'button',
          title: '移除这个参考图框',
          'aria-label': '移除参考图框',
          onClick: (event) => { event.stopPropagation(); removeImageEditSlot(index) },
          style: {
            width: 18, height: 18, marginLeft: 2, padding: 0, borderRadius: 999,
            border: '1px solid ' + c.borderStrong, background: c.layer1,
            color: c.text2, fontSize: 14, lineHeight: '16px', cursor: 'pointer',
            flex: '0 0 auto',
          },
        }, '−'))
    })
    const redrawRefLabels = []
    let redrawRefOrder = 0
    for (const path of imageRedrawRefs) {
      if (path) {
        redrawRefOrder += 1
        redrawRefLabels.push('参考图 ' + redrawRefOrder)
      } else {
        redrawRefLabels.push('参考图')
      }
    }
    const redrawRefLabelNodes = redrawRefLabels.map((label, index) => {
      if (index < 2) return label
      return h(React.Fragment, null, label,
        h('button', {
          type: 'button',
          title: '移除这个参考图框',
          'aria-label': '移除参考图框',
          onClick: (event) => { event.stopPropagation(); removeImageRedrawRefSlot(index) },
          style: {
            width: 18, height: 18, marginLeft: 2, padding: 0, borderRadius: 999,
            border: '1px solid ' + c.borderStrong, background: c.layer1,
            color: c.text2, fontSize: 14, lineHeight: '16px', cursor: 'pointer',
            flex: '0 0 auto',
          },
        }, '−'))
    })
    const imageSource = isRedraw ? imageRedrawSource : ''
    const imageSourceDims = isRedraw ? imageRedrawDims : null
    const firstEditDims = isEdit && editFilled.length
      ? (imageEditDims[editFilled[0]] || null)
      : null
    const imageInfo = pageEngineMatch(modelPageId, modelPages, engine)
    const imageConfigured = Boolean(imageInfo && !pageModelNeedsConfig(imageInfo.page))
    const editRatio = isEdit
      ? (modeAspect === 'auto'
          ? (firstEditDims ? [firstEditDims.w, firstEditDims.h] : null)
          : (RATIO_MAP[modeAspect] || RATIO_MAP['1:1']))
      : null
    const solved = isRedraw
      ? null
      : solveSize(isEdit ? (editRatio || RATIO_MAP['1:1']) : (RATIO_MAP[modeAspect] || RATIOS[2][1]), modeMP)
    const sizeValue = solved ? (solved.w + 'x' + solved.h) : ''
    const imageSizePending = isEdit && modeAspect === 'auto'
      && editFilled.length > 0 && !firstEditDims
    const sourceReady = isText
      ? true
      : (isEdit ? editFilled.length > 0 && !imageSizePending : Boolean(imageSource))
    const actionLabel = isText ? '生成图片' : (isEdit ? '开始改图' : '开始重绘')
    const outputEndpoint = isText ? '/image/generate' : (isEdit ? '/image/edit' : '/image/redraw')
    const defaultNameKind = isText ? 'image' : (isEdit ? 'imgedit' : 'redraw')
    const submitImage = () => run(async () => {
      const currentPrompt = modePrompt.trim()
      const prompt = fixedBaseText && currentPrompt
        ? fixedBaseText + '\n\n' + currentPrompt
        : (fixedBaseText || currentPrompt)
      if (!prompt) throw new Error('请先写提示词，或选择固定底稿')
      if (isEdit) {
        if (!editFilled.length) throw new Error('请先上传参考图')
        if (modeAspect === 'auto' && !firstEditDims) throw new Error('参考图尺寸还没读出来，稍等一下')
      }
      if (isRedraw) {
        if (!imageRedrawSource) throw new Error('请先上传底图')
        const denoise = Number(imageRedrawDenoise)
        if (!Number.isFinite(denoise) || denoise <= 0 || denoise > 1) {
          throw new Error('降噪必须在 0 到 1 之间（不能为 0）')
        }
        if (String(denoise) !== String(imageRedrawDenoise)) setImageRedrawDenoise(String(denoise))
        if (imageRedrawFacefix && !imageRedrawMask) throw new Error('facefix 需要先绘制遮罩')
        if (imageRedrawMask && imageRedrawDims && imageRedrawMaskDims
          && (imageRedrawDims.w !== imageRedrawMaskDims.w || imageRedrawDims.h !== imageRedrawMaskDims.h)) {
          throw new Error('遮罩尺寸必须与底图一致')
        }
      }
      const count = normalizeImageCount(modeCount)
      setModeCount(String(count))
      const outputName = String(modeName || '').trim()
        || (defaultNamePrefix(defaultNameKind) + shortStamp())
      let sessionResults = normalizeImageResults([
        ...(Array.isArray(imageResults) ? imageResults : []),
        ...readImageResults(),
      ])
      await ensureEngineForPage(modelPageId)
      let completed = 0
      let lastName = ''
      setImageProgress({ done: 0, total: count })
      try {
        for (let index = 0; index < count; index += 1) {
          const payload = {
            prompt,
            seed: modeSeed,
            n: 1,
            name: outputName,
          }
          if (isText) payload.size = sizeValue
          if (isEdit) {
            payload.size = sizeValue
            payload.images = editFilled
          }
          if (isRedraw) {
            payload.image = imageRedrawSource
            payload.denoise = String(Number(imageRedrawDenoise))
            if (imageRedrawMask) {
              payload.mask = imageRedrawMask
              payload.maskGrow = Number(imageRedrawMaskGrow) || 0
              payload.maskFeather = Number(imageRedrawMaskFeather) || 0
              payload.maskInvert = Boolean(imageRedrawMaskInvert)
            }
            if (imageRedrawFacefix) payload.facefix = true
            const redrawRefs = imageRedrawRefs.filter((path) => path)
            if (redrawRefs.length) payload.refs = redrawRefs
          }
          const out = await call('POST', outputEndpoint, payload)
          const generated = Array.isArray(out && out.images) ? out.images : []
          if (generated.length) {
            const last = generated[generated.length - 1]
            lastName = (last && last.name) || lastName
          }
          completed += generated.length
          sessionResults = normalizeImageResults([
            ...generated,
            ...sessionResults,
          ])
          try {
            window.sessionStorage.setItem(IMAGE_RESULTS_KEY, JSON.stringify(sessionResults))
          } catch { /* storage blocked */ }
          setImageResults(sessionResults)
          setImageProgress({ done: completed, total: count })
        }
      } catch (error) {
        if (count > 1) {
          const reason = String((error && error.message) || error)
          throw new Error(completed > 0
            ? '已生成 ' + completed + ' 张；第 ' + (completed + 1) + ' 张失败：' + reason
            : '第 1 张失败：' + reason)
        }
        throw error
      } finally {
        setImageProgress(null)
      }
      flash(new Date().toLocaleTimeString() + ' · ' + (
        count > 1
          ? '已生成 ' + completed + ' 张图片'
          : '已生成：' + (lastName || outputName)
      ))
    })
    const expandImagePrompt = () => run(async () => {
      const idea = modePrompt.trim()
      if (!idea) throw new Error('先在提示词框里写一句话')
      if (isEdit && !editFilled.length) throw new Error('请先上传参考图')
      setPromptBusy(true)
      try {
        const promptInput = buildImageExpandInput({
          mode,
          idea,
          promptLanguage: modePromptSettings.language === 'zh' ? 'zh' : 'en',
          aspectRatio: modeAspect,
          canvas: imageRedrawSource,
          refs: imageRedrawRefs,
          images: editFilled,
          mask: imageRedrawMask,
        })
        const out = await call('POST', '/prompt', promptInput)
        if (!out || typeof out.text !== 'string' || !out.text.trim()) {
          throw new Error('模型没有返回扩写结果')
        }
        setPromptUndo(modePrompt)
        setModePrompt(out.text)
        const note = typeof out.note === 'string' && out.note ? '（' + out.note + '）' : ''
        flash(new Date().toLocaleTimeString() + ' · 已扩写 · ' + (out.model || '模型') + note,
          out.note ? c.warn : c.ok)
      } finally {
        setPromptBusy(false)
      }
    })
    const redrawFieldLabel = { fontSize: 11.5, fontWeight: 600, color: c.text2, lineHeight: 1.2 }
    const redrawFieldHint = { fontSize: 11, color: c.text2, lineHeight: 1.5 }
    const aiExpandTitle = isRedraw
      ? '按官方 H3-Image 重绘提示词要求做 AI 扩写（使用「LLM 设置」中的对话模型）'
      : (isEdit
        ? '按官方 H3-Image 参考图编辑提示词要求做 AI 扩写（使用「LLM 设置」中的对话模型）'
        : '按官方 H3-Image 提示词要求做 AI 扩写（使用「LLM 设置」中的对话模型）')
    const imageExpandDisabled = promptBusy || busy || !modePrompt.trim() || (isEdit && !editFilled.length)
    const imagePromptButton = (disabled) => Object.assign({}, PROMPT_BUTTON_STYLE, {
      cursor: disabled ? 'default' : 'pointer',
      opacity: disabled ? 0.55 : 1,
    })
    const promptLanguageButton = (active) => Object.assign({}, PROMPT_BUTTON_STYLE, {
      border: '1px solid ' + (active ? c.brand : SLOT_BUTTON_BORDER),
      background: active ? c.layer1 : c.layer2, color: active ? c.text : c.text2,
    })
    // Results persist in one sessionStorage list, but each tab renders only
    // rows belonging to its own image mode.
    const latest = (Array.isArray(imageResults) ? imageResults : [])
      .filter((row) => (row && row.mode ? row.mode : 'text') === mode)
    return h('div', { style: { display: 'grid', gap: 16 } },
      h('section', {
        className: 'tw-card',
        style: { padding: 16, display: 'grid', gap: 12 },
      },
      h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' } },
        h('div', { style: { fontSize: 15, fontWeight: 600, color: c.text } }, modeLabel),
        h('div', { style: { fontSize: 11.5, color: c.text2 } },
          isText
            ? 'MiniMax-H3-Image · 结果自动保存到输出目录的 image 文件夹'
            : (isEdit
              ? 'MiniMax-H3-Image · 参考图改图 · 结果自动保存到输出目录的 image 文件夹'
              : 'Ref2VA · 底图重绘 · 结果自动保存到输出目录的 image 文件夹')),
        h('div', { style: { flex: 1 } }),
        h('button', {
          type: 'button',
          onClick: () => setTab('images'),
          style: {
            padding: '5px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
            border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
          },
        }, '图片库')),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
        h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '名称'),
        h('input', {
          value: modeName,
          onChange: (event) => setModeName(event.target.value),
          placeholder: isText
            ? '留空自动用「文生图-月日-时分」命名'
            : (isEdit ? '留空自动用「图生图-月日-时分」命名' : '留空自动用「重绘-月日-时分」命名'),
          style: Object.assign({}, imageInput, {
            width: 280, maxWidth: '100%', flex: '0 1 280px', minWidth: 180,
          }),
        })),
      !isText ? h('div', {
        style: {
          display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap',
          padding: '10px 12px', borderRadius: 10, border: '1px solid ' + c.border,
          background: c.layer2,
        },
      },
      isEdit
        ? [
            ...editSlots.map((path, index) => h(ImageSlot, {
              key: 'edit-ref-' + index,
              label: editSlotLabelNodes[index] || '参考图',
              file: path || '',
              dims: path && imageEditDims[path] ? imageEditDims[path].w + '×' + imageEditDims[path].h : '',
              active: imageEditActive === index,
              onSelect: () => setImageEditActive(index),
              onFile: (file) => replaceImageEditRef(index, file),
              onOpen: () => { if (path) setZoom({ path }) },
              onMeta: (width, height) => {
                if (!path || !(width > 0 && height > 0)) return
                setImageEditDims((prev) => Object.assign({}, prev, { [path]: { w: width, h: height } }))
              },
              onClear: () => clearImageEditRef(index),
              accept: 'image/png,image/jpeg,image/webp',
            })),
            imageEditSources.length < IMAGE_EDIT_MAX_REFS ? h(ImageAddTile, {
              key: 'edit-ref-add',
              label: '添加参考图',
              onAdd: appendImageEditSlot,
            }) : null,
          ]
        : [
            h(ImageSlot, {
              key: 'redraw-base',
              label: '底图',
              file: imageSource,
              dims: imageSourceDims ? imageSourceDims.w + '×' + imageSourceDims.h : '',
                active: imageRedrawFocus === 'base',
                onSelect: () => setImageRedrawFocus('base'),
                onFile: (file) => {
                  setImageRedrawFocus('base')
                  acceptRedrawBase(file)
                },
              onOpen: () => { if (imageSource) setZoom({ path: imageSource }) },
              onMeta: (width, height) => {
                if (width > 0 && height > 0) setImageRedrawDims({ w: width, h: height })
              },
                onClear: () => {
                  setImageRedrawSource('')
                  setImageRedrawDims(null)
                  setImageRedrawMask('')
                  setImageRedrawMaskDims(null)
                  setImageRedrawFacefix(false)
                  setImageRedrawMaskGrow('0')
                  setImageRedrawMaskFeather('0')
                  setImageRedrawMaskInvert(false)
                },
                accept: 'image/png,image/jpeg,image/webp',
              }),
              h(MaskSlot, {
                key: 'redraw-mask',
                label: '遮罩',
                file: imageRedrawMask,
                dims: imageRedrawMaskDims ? imageRedrawMaskDims.w + '×' + imageRedrawMaskDims.h : '',
                disabled: !imageSource,
                onEdit: openRedrawMaskEditor,
              }),
            ...imageRedrawRefs.map((path, index) => h(ImageSlot, {
              key: 'redraw-ref-' + index,
              label: redrawRefLabelNodes[index] || '参考图',
              file: path || '',
              active: imageRedrawFocus === 'ref:' + index,
              onSelect: () => setImageRedrawFocus('ref:' + index),
              onFile: (file) => replaceImageRedrawRef(index, file),
              onOpen: () => { if (path) setZoom({ path }) },
              onClear: () => clearImageRedrawRef(index),
              accept: 'image/png,image/jpeg,image/webp',
            })),
            imageRedrawRefs.length < IMAGE_EDIT_MAX_REFS ? h(ImageAddTile, {
              key: 'redraw-ref-add',
              label: '添加参考图',
              onAdd: appendImageRedrawRefSlot,
            }) : null,
          ])
      : null,
      h('div', { style: { display: 'grid', gap: 8 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '提示词'),
          h('select', {
            value: '',
            disabled: !modeTemplates.length,
            'aria-label': '套用模板',
            title: modeTemplates.length ? '把当前模式的模板填入提示词框' : '当前模式还没有模板',
            onChange: (event) => {
              const templateId = event.target.value
              event.target.value = ''
              if (templateId) applyImageTemplate(templateId)
            },
            style: Object.assign({}, imageInput, { width: 152 }),
          }, [
            h('option', { value: '' }, modeTemplates.length ? '套用模板…' : '还没有模板'),
            ...modeTemplates.map((item) => h('option', { key: item.id, value: item.id },
              item.name || '未命名模板')),
          ]),
          h('button', {
            type: 'button', className: 'tw-btn',
            onClick: () => openImageTemplateManager(mode, modeLabel, {
              startNew: true, initialText: modePrompt,
            }),
            disabled: !modePrompt.trim(),
            title: modePrompt.trim() ? '把当前提示词保存为模板' : '先在提示词框里写内容',
            style: imagePromptButton(!modePrompt.trim()),
          }, '存为模板'),
          h('button', {
            type: 'button', className: 'tw-btn',
            onClick: () => openImageTemplateManager(mode, modeLabel, {}),
            title: '管理当前模式的模板库',
            style: imagePromptButton(false),
          }, '管理模板')),
        h('textarea', {
          value: modePrompt,
          onChange: (event) => setModePrompt(event.target.value),
          spellCheck: false,
          placeholder: isText
            ? '描述你想要的画面，例如：阳光下的咖啡馆人像，35mm 镜头，纪实光感'
            : (isEdit
              ? '描述要改什么，例如：把参考图里的外套换成红色，背景保持不变；可用 <Picture 1> 指代参考图'
              : '描述目标画面，例如：把这张照片重绘成更清晰的 35mm 纪实摄影风格'),
          style: {
            width: '100%', minHeight: 170, padding: '10px 12px', borderRadius: 10, outline: 'none',
            fontSize: 12.5, lineHeight: 1.7, color: c.text,
            background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border,
            fontFamily: mono, boxSizing: 'border-box', resize: 'vertical',
          },
        }),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h('button', {
            type: 'button', className: 'tw-btn',
            onClick: expandImagePrompt,
            disabled: imageExpandDisabled,
            title: aiExpandTitle
              + (!modePrompt.trim() ? '；先在提示词框里写一句话' : '')
              + (isEdit && !editFilled.length ? '；先上传参考图' : ''),
            style: imagePromptButton(imageExpandDisabled),
          }, promptBusy ? '扩写中…' : 'AI 扩写'),
          h('span', { style: { fontSize: 11, color: c.text2 } }, '扩写语言'),
          h('button', {
            type: 'button',
            'aria-pressed': modePromptSettings.language === 'zh',
            title: 'AI 扩写结果使用中文',
            onClick: () => updateModePromptSettings({ language: 'zh' }),
            style: promptLanguageButton(modePromptSettings.language === 'zh'),
          }, '中文'),
          h('button', {
            type: 'button',
            'aria-pressed': modePromptSettings.language !== 'zh',
            title: 'AI 扩写结果使用英文',
            onClick: () => updateModePromptSettings({ language: 'en' }),
            style: promptLanguageButton(modePromptSettings.language !== 'zh'),
          }, 'English'),
          promptUndo ? h('button', {
            type: 'button', className: 'tw-btn',
            onClick: () => {
              setModePrompt(promptUndo)
              setPromptUndo('')
            },
            title: '撤销上一次提示词修改',
            style: PROMPT_BUTTON_STYLE,
          }, '撤销') : null),
        h('div', { style: { display: 'grid', gap: 6 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '固定底稿'),
            h('select', {
              value: selectedBaseTemplate ? selectedBaseTemplate.id : '',
              disabled: !modeTemplates.length,
              'aria-label': '固定底稿',
              title: '固定底稿会在生成时自动加在本次提示词前面；默认无',
              onChange: (event) => updateModePromptSettings({ fixedBaseId: event.target.value }),
              style: Object.assign({}, imageInput, { width: 210, maxWidth: '100%' }),
            }, [
              h('option', { value: '' }, '无（不拼接）'),
              ...modeTemplates.map((item) => h('option', { key: item.id, value: item.id },
                item.name || '未命名模板')),
            ]),
            h('span', { style: { fontSize: 11, color: c.text2 } },
              selectedBaseTemplate ? '生成时自动加在本次提示词前' : '当前不使用固定底稿')),
          selectedBaseTemplate ? h('div', {
            title: selectedBaseTemplate.text,
            style: {
              fontSize: 11, color: c.text2, lineHeight: 1.6,
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            },
          }, selectedBaseTemplate.text) : null)),
      isRedraw
        ? h('div', {
            className: 'tw-inset',
            style: { display: 'grid', gap: 12, padding: '12px 14px', border: '1px solid ' + c.border },
          },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '重绘参数'),
            h('span', {
              style: {
                padding: '2px 8px', borderRadius: 999, border: '1px solid ' + c.border,
                background: 'var(--dsw-alias-bg-layer-1)', fontSize: 11, color: c.text2,
              },
            }, '底图 ' + (imageSourceDims
              ? imageSourceDims.w + '×' + imageSourceDims.h
              : (imageSource ? '读取中…' : '未上传')))),
          h('div', {
            style: {
              display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
              gap: '12px 18px', alignItems: 'start',
            },
          },
            h('div', { style: { display: 'grid', gap: 6, minWidth: 0 } },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                h('span', { style: redrawFieldLabel }, '降噪'),
                h('span', { style: { flex: 1 } }),
                h('span', { style: { fontFamily: mono, fontSize: 12, color: c.text } }, imageRedrawDenoise)),
              h('input', {
                type: 'range', min: '0.05', max: '1', step: '0.05',
                value: imageRedrawDenoise,
                'aria-label': '降噪',
                onChange: (event) => setImageRedrawDenoise(event.target.value),
                style: { width: '100%', margin: 0, accentColor: c.brand },
              }),
              h('span', { style: redrawFieldHint }, '越低越接近底图，越高改动越大')),
            h('label', { style: { display: 'grid', gap: 6, minWidth: 0 } },
              h('span', { style: redrawFieldLabel }, '种子'),
            h('input', {
              value: modeSeed, inputMode: 'numeric', placeholder: '-1',
              'aria-label': '种子',
              onChange: (event) => setModeSeed(event.target.value),
                style: Object.assign({}, imageInput, { width: '100%', boxSizing: 'border-box' }),
              }),
              h('span', { style: redrawFieldHint }, '留空或 -1 每次随机；填数字固定可复现')),
            h('div', { style: { display: 'grid', gap: 6, minWidth: 0 } },
              h('span', { style: redrawFieldLabel }, 'facefix'),
              h('label', {
                title: '只重画遮罩圈出的人脸区域，再把结果贴回底图（需要先绘制遮罩）',
                style: {
                  display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 34,
                  color: imageRedrawMask ? c.text : c.text2,
                  cursor: imageRedrawMask ? 'pointer' : 'not-allowed',
                },
              },
                h('input', {
                  type: 'checkbox',
                  checked: imageRedrawFacefix,
                  disabled: !imageRedrawMask,
                  onChange: (event) => setImageRedrawFacefix(event.target.checked),
                }),
                h('span', null, imageRedrawMask ? '只精修遮罩内的人脸区域' : '需要先绘制遮罩')),
              h('span', { style: redrawFieldHint },
                imageRedrawMask ? '关闭时重绘整个遮罩区域' : '绘制遮罩后可用'))))
        : h('div', {
            style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 12 },
          },
          h('span', { style: { color: c.text2 } }, '比例'),
          h('select', {
            value: modeAspect,
            onChange: (event) => {
              setModeAspect(event.target.value)
            },
            style: Object.assign({}, imageInput, { width: isEdit ? 128 : 78 }),
          }, [
            ...(isEdit ? [h('option', { key: 'auto', value: 'auto' }, '自动（参考图）')] : []),
            ...RATIOS.map(([label]) => h('option', { key: label, value: label }, label)),
          ]),
          h('span', { style: { color: c.text2 } }, '像素'),
          h('input', {
            value: modeMP, inputMode: 'decimal', placeholder: '4',
            onChange: (event) => setModeMP(event.target.value),
            style: Object.assign({}, imageInput, { width: 66 }),
          }),
          h('span', { style: { color: c.text2 } }, 'MP'),
          h('span', { style: { color: c.text2, fontFamily: mono } },
            imageSizePending ? '读取参考图尺寸…' : sizeValue),
          h('span', { style: { color: c.text2 } },
            '种子（留空或 -1 = 每次随机；填数字 = 固定可复现）'),
          h('input', {
            value: modeSeed, inputMode: 'numeric', placeholder: '-1',
            onChange: (event) => setModeSeed(event.target.value),
            style: Object.assign({}, imageInput, { width: 130 }),
          })),
      h('div', {
        style: {
          display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
          paddingTop: 12, borderTop: '1px solid ' + c.border,
        },
      },
        button(actionLabel, submitImage, {
          primary: true,
          disabled: busy || !imageConfigured || !promptReady || !sourceReady,
        }),
        h('div', {
          title: '连续出图可用于抽卡，建议种子随机',
          style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: c.text2 },
        },
        h('span', null, '张数'),
        h('input', {
          type: 'number', min: 1, max: 8, step: 1,
          value: modeCount, disabled: busy,
          'aria-label': '生成张数',
          onChange: (event) => setModeCount(event.target.value),
          onBlur: () => setModeCount(String(normalizeImageCount(modeCount))),
          style: Object.assign({}, imageInput, { width: 62, textAlign: 'center' }),
        }),
        h('span', null, '张')),
        h('span', { style: { fontSize: 11.5, color: c.text2 } },
          !imageConfigured
            ? (isRedraw
              ? '请先在右侧「修改模型配置」里配置重绘模型（Ref2VA 主模型、文本编码器和图片 VAE）'
              : '请先在右侧「修改模型配置」里配置图片模型（H3-Image 主模型、文本编码器和图片 VAE）')
            : (busy
              ? (imageProgress && imageProgress.total > 1
                ? '正在生成 ' + Math.min(imageProgress.total, imageProgress.done + 1)
                  + ' / ' + imageProgress.total + '…'
                : '正在生成图片，请稍候…')
              : (!sourceReady
                ? (isEdit
                  ? (imageSizePending ? '正在读取参考图尺寸…' : '请先上传参考图')
                  : '请先上传底图')
                : (!promptReady ? '请先写提示词，或选择固定底稿' : '')))),
        h('div', { style: { flex: 1 } }),
        h('span', { style: { fontSize: 11, color: c.text2 } }, 'PNG')),
      h(SubmitEngineHint, {
        pageId: modelPageId, taskLabel: modeLabel, pages: modelPages,
        engine, workRunning: workInProgress,
      })),
      latest.length ? h('section', {
        className: 'tw-card',
        style: { padding: 16, display: 'grid', gap: 12 },
      },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
        h('div', { style: { fontSize: 13, fontWeight: 600, color: c.text } },
          '生成结果（' + latest.length + '）')),
      h('div', {
        style: {
          display: 'grid', gap: 12,
          gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
        },
      }, latest.map((row) => h('div', {
          key: row.path,
          style: {
            position: 'relative',
            display: 'grid', gap: 6, padding: 8, borderRadius: 10,
            border: '1px solid ' + c.border, background: c.layer2,
          },
        },
        h('button', {
          type: 'button',
          title: '复制图片',
          onClick: (event) => {
            event.stopPropagation()
            run(async () => {
              await copyImageToClipboard(row.path)
              flash('已复制图片', c.ok)
            })
          },
          style: {
            position: 'absolute', top: 12, right: 12, zIndex: 2,
            padding: '4px 8px', borderRadius: 7, fontSize: 11, lineHeight: 1.2,
            border: '1px solid rgba(255,255,255,0.28)', background: 'rgba(0,0,0,0.58)',
            color: '#fff', cursor: 'pointer', backdropFilter: 'blur(4px)',
          },
        }, '复制'),
        h('button', {
          type: 'button', title: row.path,
          onClick: () => setZoom({ path: row.path }),
          style: {
            display: 'block', width: '100%', padding: 0, border: 'none',
            background: 'transparent', cursor: 'zoom-in', borderRadius: 8, overflow: 'hidden',
          },
        }, h('img', {
          src: API + '/image?path=' + encodeURIComponent(row.path),
          alt: row.name || '生成的图片',
          loading: 'lazy', decoding: 'async',
          style: {
            display: 'block', width: '100%', height: 200, objectFit: 'contain',
            background: 'var(--dsw-alias-bg-layer-1)',
          },
        })),
        h('div', {
          style: {
            display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: c.text2,
          },
        },
        h('span', {
          title: row.name || '',
          style: {
            flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis',
            whiteSpace: 'nowrap', fontFamily: mono, color: c.text,
          },
        }, row.name || 'image'),
        ),
        h('div', {
          style: {
            fontSize: 10.5, color: c.text2, whiteSpace: 'nowrap',
            overflow: 'hidden', textOverflow: 'ellipsis',
          },
        }, [
          (row.mode || 'text') === 'edit'
            ? '图生图'
            : ((row.mode || 'text') === 'redraw' ? '重绘' : '文生图'),
          row.width && row.height ? row.width + '×' + row.height : row.size,
          row.seed !== undefined && row.seed !== null && row.seed !== '' ? '种子 ' + row.seed : '',
          row.bytes ? (Math.round(row.bytes / 1024) + ' KB') : '',
        ].filter(Boolean).join(' · ')))))
      ) : null
    )
  }
  const imageLibraryView = () => {
    const images = imageClips || []
    const imageDir = state && state.imageDir ? state.imageDir : ''
    const imagePageSelected = images.filter((row) => imageSelected[row.path]).length
    const actionStyle = {
      padding: '4px 8px', borderRadius: 7, fontSize: 11, cursor: 'pointer',
      border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
    }
    const imagePager = h('div', {
      style: {
        display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'center',
        marginTop: 12, fontSize: 12, color: c.text2, flexWrap: 'wrap',
      },
    },
    h('button', {
      type: 'button', disabled: imagePageInfo.page <= 1,
      onClick: () => setImagePage(Math.max(1, imagePageInfo.page - 1)),
      style: {
        padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap',
        cursor: imagePageInfo.page <= 1 ? 'default' : 'pointer',
        opacity: imagePageInfo.page <= 1 ? 0.55 : 1,
        border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
      },
    }, '‹ 上一页'),
    h('span', null, '第 ' + imagePageInfo.page + ' / ' + imagePageInfo.pages + ' 页 · 共 ' + imagePageInfo.total + ' 条'),
    h('button', {
      type: 'button', disabled: imagePageInfo.page >= imagePageInfo.pages,
      onClick: () => setImagePage(Math.min(imagePageInfo.pages, imagePageInfo.page + 1)),
      style: {
        padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap',
        cursor: imagePageInfo.page >= imagePageInfo.pages ? 'default' : 'pointer',
        opacity: imagePageInfo.page >= imagePageInfo.pages ? 0.55 : 1,
        border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
      },
    }, '下一页 ›'))
    const imageCard = (file) => {
      const meta = file.meta || {}
      const isSelected = Boolean(imageSelected[file.path])
      const facts = [
        meta.mode === 'edit' ? '图生图'
          : (meta.mode === 'redraw' ? '重绘'
            : (meta.mode === 'text' ? '文生图'
              : (meta.mode === 'upscale' ? '超分' + (meta.scale ? ' ×' + meta.scale : '') : ''))),
        meta.width && meta.height ? meta.width + '×' + meta.height : (meta.size || ''),
        meta.seed !== undefined && meta.seed !== null ? '种子 ' + meta.seed : '',
        file.bytes ? (Math.round(file.bytes / 1024) + ' KB') : '',
      ].filter(Boolean).join(' · ')
      const cardAction = (label, onClick, danger) => h('button', {
        type: 'button', onClick,
        style: Object.assign({}, actionStyle, danger
          ? { border: '1px solid ' + c.error, color: c.error }
          : {}),
      }, label)
      return h('div', {
        key: file.path,
        style: {
          position: 'relative',
          display: 'grid', gap: 6, padding: 8, borderRadius: 10,
          border: '1px solid ' + (isSelected ? c.brand : c.border), background: c.layer2,
        },
      },
      h('label', {
        key: 'select',
        title: '选择图片',
        onClick: (event) => event.stopPropagation(),
        style: {
          position: 'absolute', top: 12, left: 12, zIndex: 3,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          padding: 4, borderRadius: 7, border: '1px solid rgba(255,255,255,0.32)',
          background: 'rgba(0,0,0,0.58)', cursor: 'pointer', backdropFilter: 'blur(4px)',
        },
      }, h('input', {
        type: 'checkbox',
        checked: isSelected,
        'aria-label': '选择图片',
        onChange: () => toggleImageSelected(file.path),
        style: { width: 14, height: 14, margin: 0, cursor: 'pointer' },
      })),
      h('button', {
        key: 'copy',
        type: 'button', title: '复制图片',
        onClick: (event) => {
          event.stopPropagation()
          run(async () => {
            await copyImageToClipboard(file.path)
            flash('已复制图片', c.ok)
          })
        },
        style: {
          position: 'absolute', top: 12, right: 12, zIndex: 3,
          padding: '4px 8px', borderRadius: 7, fontSize: 11, lineHeight: 1.2,
          border: '1px solid rgba(255,255,255,0.28)', background: 'rgba(0,0,0,0.58)',
          color: '#fff', cursor: 'pointer', backdropFilter: 'blur(4px)',
        },
      }, '复制'),
      h('button', {
        type: 'button', title: file.path,
        onClick: () => setZoom({ path: file.path }),
        style: {
          display: 'block', width: '100%', padding: 0, border: 'none',
          background: 'transparent', cursor: 'zoom-in', borderRadius: 8, overflow: 'hidden',
        },
      }, h('img', {
        src: API + '/image?path=' + encodeURIComponent(file.path),
        alt: file.name || '图片',
        loading: 'lazy', decoding: 'async',
        style: {
          display: 'block', width: '100%', height: 200, objectFit: 'contain',
          background: 'var(--dsw-alias-bg-layer-1)',
        },
      })),
      h('div', {
        title: meta.promptHead || file.path,
        style: {
          minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          fontFamily: mono, fontSize: 11.5, color: c.text,
        },
      }, file.name || 'image'),
      h('div', {
        style: {
          fontSize: 10.5, color: c.text2, whiteSpace: 'nowrap',
          overflow: 'hidden', textOverflow: 'ellipsis',
        },
      }, facts),
      h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
        cardAction('查看', () => setZoom({ path: file.path })),
        cardAction('文件夹', () => run(async () => {
          await call('POST', '/reveal', { path: file.path })
        })),
        cardAction('删除', () => setPendingImageDelete([file.path]), true)))
    }
    return h('section', {
      style: {
        border: '1px solid ' + c.borderStrong, borderRadius: 12, background: c.layer1,
        boxShadow: '0 1px 3px rgba(0,0,0,0.07)', padding: 16,
      },
    },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 4 } },
      h('div', { style: { fontSize: 13, fontWeight: 600, color: c.text } },
        '图片库（' + imagePageInfo.total + '）'),
      h('div', { style: { flex: 1 } }),
      h('button', {
        type: 'button', disabled: !imageDir,
        onClick: () => run(async () => {
          if (!imageDir) throw new Error('图片文件夹还没有创建')
          await call('POST', '/reveal', { path: imageDir })
        }),
        style: {
          padding: '5px 12px', borderRadius: 8, fontSize: 12,
          cursor: imageDir ? 'pointer' : 'default', opacity: imageDir ? 1 : 0.55,
          border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
        },
      }, '打开文件夹')),
    h('div', { style: { fontSize: 11.5, color: c.text2, marginBottom: 10, fontFamily: mono, wordBreak: 'break-all' } },
      imageDir ? '输出到 tela 安装文件夹下的 output\\image' : ''),
    h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 } },
      h('label', {
        title: '全选本页',
        style: {
          display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12,
          color: c.text2, whiteSpace: 'nowrap', cursor: images.length ? 'pointer' : 'default',
        },
      }, h('input', {
        type: 'checkbox',
        checked: images.length > 0 && imagePageSelected === images.length,
        disabled: !images.length,
        onChange: (event) => {
          if (!event.target.checked) { setImageSelected({}); return }
          const next = {}
          for (const row of images) next[row.path] = true
          setImageSelected(next)
        },
        style: { margin: 0, cursor: images.length ? 'pointer' : 'default' },
      }), '全选本页'),
      h('button', {
        type: 'button', disabled: imagePageSelected === 0,
        onClick: () => setPendingImageDelete(
          images.filter((row) => imageSelected[row.path]).map((row) => row.path),
        ),
        style: {
          padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap',
          cursor: imagePageSelected === 0 ? 'default' : 'pointer',
          opacity: imagePageSelected === 0 ? 0.55 : 1,
          border: '1px solid ' + c.error, background: 'transparent', color: c.error,
        },
      }, '删除本页选中'),
      h('button', {
        type: 'button', disabled: imagePageSelected === 0,
        onClick: () => setImageSelected({}),
        style: {
          padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap',
          cursor: imagePageSelected === 0 ? 'default' : 'pointer',
          opacity: imagePageSelected === 0 ? 0.55 : 1,
          border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
        },
      }, '取消选中'),
      h('div', { style: { marginLeft: 6, fontSize: 11.5, color: c.text2, whiteSpace: 'nowrap' } },
        '本页选中 ' + imagePageSelected + ' 条')),
    imageClips === null
      ? h('div', { style: { fontSize: 12, color: c.text2 } }, '读取中…')
      : images.length
        ? h('div', null,
          h('div', {
            style: {
              display: 'grid', gap: 12,
              gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
            },
          }, images.map(imageCard)),
          imagePager)
        : h('div', { style: { fontSize: 12, color: c.text2 } }, '图片库是空的。'))
  }
  // --- Viggle Remake tab ----------------------------------------------------
  // Recasting an existing clip: 1 guide video + up to 4 painted reference frames.
  // The frame count MUST equal the guide's, so it is read from the file.
  const remakeView = () => {
    const smallBtn = (text, onClick, opts) => button(text, onClick, opts)
    const inputStyle = {
      width: 78, padding: '5px 10px', borderRadius: 8, fontSize: 12,
      color: c.text, background: 'var(--dsw-alias-bg-layer-1)',
      border: '1px solid ' + c.border, outline: 'none', boxSizing: 'border-box',
    }
    const clips = (state && Array.isArray(state.outputs)) ? state.outputs : []
    const guideRow = clips.find((row) => row.path === remakeGuide)
    const guideFrames = remakeGuideFrames || (guideRow && guideRow.probe ? guideRow.probe.frames : 0) || 0
    // Uploaded files live in the input folder, so the tracked values are the only
    // source for fps/duration; the library lookup is just a fallback.
    const guideFps = remakeGuideFps || (guideRow && guideRow.probe && guideRow.probe.fps ? guideRow.probe.fps : 0)
    const guideSeconds = remakeGuideSeconds || (guideRow && guideRow.probe && guideRow.probe.duration ? guideRow.probe.duration : 0)
    // Duration comes from the probe; dividing frames by 24 only matches clips
    // that are already 24 fps (a 30 fps clip would look 25% longer).
    const seconds = (guideSeconds > 0
      ? guideSeconds
      : (guideFrames && guideFps > 0 ? guideFrames / guideFps : (guideFrames ? guideFrames / FPS : 0))
    ).toFixed(2)
    // Output size = aspect ratio x megapixels, aligned to multiples of 32.
    // uto takes the guide's own ratio; the MP default (0.38) matches the
    // viggle-remake preset, but the user can pick any value.
    const aspectRatio = (() => {
      if (remakeAspect !== 'auto') {
        const parts = String(remakeAspect).split(':').map(Number)
        if (parts.length === 2 && parts[0] > 0 && parts[1] > 0) return parts[0] / parts[1]
      }
      if (remakeGuideW > 0 && remakeGuideH > 0) return remakeGuideW / remakeGuideH
      return 9 / 16
    })()
    const aspectLabel = remakeAspect === 'auto'
      ? '跟随引导视频' + (remakeGuideW > 0 && remakeGuideH > 0
          ? '（' + remakeGuideW + ':' + remakeGuideH + '）'
          : '（未选视频，按 9:16）')
      : remakeAspect
    const mpValue = Math.min(4, Math.max(0.05, Number(remakeMP) || 0.38))
    const sizeValue = (() => {
      const area = mpValue * 1e6
      const align = (value) => Math.max(32, Math.round(value / 32) * 32)
      const width = align(Math.sqrt(area * aspectRatio))
      const height = align(Math.sqrt(area / aspectRatio))
      return width + 'x' + height
    })()
    const fpsOk = guideFps > 0 && Math.abs(guideFps - 24) < 0.02
    const durationOk = guideSeconds > 0 && guideSeconds >= 3 && guideSeconds <= 12
    const remakeJobs = (state && Array.isArray(state.jobs) ? state.jobs : [])
      .filter((job) => /^(?:人物替换|换人|person-replacement-|person-swap-)/i.test(job.name || ''))
    const remakeRunningJobs = remakeJobs.filter((job) => job.status !== 'completed' && job.status !== 'failed')
    const remakeResultJobs = remakeJobs.filter((job) => job.status === 'completed' || job.status === 'failed')
    const remakeRows = normalizeRefSlots(remakeRefs, 4)
    const remakeFilled = remakeRows
      .map((row, index) => ({ row, index }))
      .filter((item) => item.row.path)
    const refsDone = remakeFilled.length > 0
    const pinnedRefs = remakeFilled.filter((item) => String(item.row.pin || '').trim()).length
    const promptDone = Boolean(remakePrompt.trim())
    // Viggle only accepts 17n+5 frame counts and wants the guide to match exactly.
    const legalFrames = (value) => (value >= 5 ? 5 + 17 * Math.floor((value - 5) / 17) : 0)
    const framesLegal = Boolean(guideFrames && legalFrames(guideFrames) === guideFrames)
    const ready = Boolean(remakeGuide && fpsOk && framesLegal && refsDone && promptDone)
    const blockReason = ready
      ? (uiLang === 'en' ? 'Ready to submit' : '可以提交了')
      : (!remakeGuide
        ? (uiLang === 'en' ? 'Start with step ①' : '先做第 ① 步')
        : (!fpsOk
          ? (uiLang === 'en' ? 'The guide video must be 24 fps; convert it in step ②' : '引导视频必须是 24 fps，去第 ② 步转成 24fps')
          : (!framesLegal
            ? (uiLang === 'en' ? 'The frame count must be 17n+5; crop it in step ②' : '帧数必须是 17n+5，去第 ② 步裁一下')
            : (!refsDone
              ? (uiLang === 'en'
                ? 'Add at least one reference image'
                : '至少放 1 张参考图')
              : (uiLang === 'en' ? 'Write or generate the prompt in step ④' : '先做第 ④ 步的提示词')))))
    const submitHint = remakePromptBusy
      ? (uiLang === 'en' ? 'AI is reading and writing the prompt; wait for it to finish' : 'AI 正在读图写提示词，请等它完成')
      : blockReason
    const upload = (file, done) => run(async () => {
      if (!file) throw new Error('没有读到文件')
      setRemakeUpload({ name: file.name, pct: 0 })
      try {
        const payload = await uploadWithProgress(file, (pct) => {
          setRemakeUpload({ name: file.name, pct })
        })
        await done(payload)
      } finally {
        setRemakeUpload(null)
      }
    })
    const applyClip = (payload) => {
      setRemakeGuide(payload.path)
      setRemakeGuideFrames(payload.probe && payload.probe.frames ? payload.probe.frames : 0)
      setRemakeGuideFps(payload.probe && payload.probe.fps ? payload.probe.fps : 0)
      setRemakeGuideSeconds(payload.probe && payload.probe.duration ? payload.probe.duration : 0)
      setRemakeGuideW(payload.probe && payload.probe.width ? payload.probe.width : 0)
      setRemakeGuideH(payload.probe && payload.probe.height ? payload.probe.height : 0)
      // Container metadata can be off; ask the Host for the decoded count.
      call('GET', '/frame-count?path=' + encodeURIComponent(payload.path))
        .then((info) => { if (info && info.frames) setRemakeGuideFrames(info.frames) })
        .catch(() => undefined)
    }
    // Any container is accepted: non-mp4 files are re-encoded once so the
    // engine and the browser player always see a plain mp4.
    const ingestGuide = (file) => {
      if (!file) return
      upload(file, async (payload) => {
        if (/\.mp4$/i.test(payload.path)) { applyClip(payload); return }
        const out = await call('POST', '/video-tool', { path: payload.path, action: 'normalize' })
        applyClip({ path: out.path, probe: out.probe })
        flash('已转成 mp4：' + out.name)
      })
    }
    const pickGuide = (event) => {
      const file = event.target.files && event.target.files[0]
      event.target.value = ''
      ingestGuide(file)
    }
    const putRemakeRef = (file, index) => run(async () => {
      if (!file) return
      if (!/^image\//.test(file.type || '') && !/\.(jpe?g|png|webp)$/i.test(file.name || '')) {
        throw new Error('参考图只支持图片')
      }
      const payload = await uploadWithProgress(file, () => undefined)
      setRemakeRefs((prev) => {
        const next = normalizeRefSlots(prev, 4)
        next[index] = { path: payload.path, pin: next[index] ? next[index].pin : '' }
        return next
      })
      setRemakeActiveRef(index)
    })
    const clearRemakeRef = (index) => setRemakeRefs((prev) => {
      const next = normalizeRefSlots(prev, 4)
      next[index] = { path: '', pin: '' }
      return next
    })
    const remakePasteTarget = () => {
      if (remakeActiveRef !== null && remakeActiveRef >= 0 && remakeActiveRef < 4) return remakeActiveRef
      const empty = normalizeRefSlots(remakeRefs, 4).findIndex((row) => !row.path)
      return empty >= 0 ? empty : 3
    }
    const onRemakePaste = (event) => {
      const items = event.clipboardData && event.clipboardData.items
        ? Array.from(event.clipboardData.items)
        : []
      for (const item of items) {
        if (item.kind !== 'file') continue
        const file = item.getAsFile()
        if (!file) continue
        const isImage = /^image\//.test(file.type || '') || /\.(jpe?g|png|webp)$/i.test(file.name || '')
        if (!isImage) continue
        event.preventDefault()
        putRemakeRef(file, remakePasteTarget())
        return
      }
    }
    const onRemakeRefDrop = (event) => {
      event.preventDefault()
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
      if (file) putRemakeRef(file, remakePasteTarget())
    }
    const runTool = (payload) => run(async () => {
      if (!remakeGuide) throw new Error('先选引导视频')
      const out = await call('POST', '/video-tool', Object.assign({ path: remakeGuide }, payload))
      applyClip(out)
      setRemakeTool(null)
      setRemakeToolResult({ name: out.name, path: out.path, action: payload.action })
      flash((payload.action === 'fps' ? '已转成 24fps：' : (payload.action === 'trim' ? '已截取：' : '已压缩：')) + out.name)
    })
    const extractBase = () => run(async () => {
      if (!remakeGuide) throw new Error('先选引导视频')
      const out = await call('POST', '/extract-frame', {
        path: remakeGuide, frame: Number(remakeBaseAt) || 0,
      })
      setRemakeBase(out.path)
      setRemakeBaseFrame(out.frame || 0)
      flash('底图已生成（第 ' + (out.frame || 0) + ' 帧）：' + out.name)
    })
    const aiRemakePrompt = () => {
      const en = uiLang === 'en'
      if (!remakeGuide) {
        flash(en ? 'Select a guide video first.' : '先选引导视频', c.warn)
        return
      }
      if (!refsDone) {
        flash(en
          ? 'Add at least one reference image.'
          : '至少放 1 张参考图。', c.warn)
        return
      }
      const idea = remakeIdea.trim()
      if (!idea) {
        flash(en
          ? 'Write the target/reference mapping first (e.g. "picture 1 -> the person on the right"), then click AI image prompt.'
          : '先在「目标与参考图映射」里写清哪张参考图换谁（如：图1 → 右边的人），再点「AI 读图生成」。', c.warn)
        return
      }
      return run(async () => {
        setRemakePromptBusy(true)
        try {
          const out = await call('POST', '/remake/prompt', {
            idea,
            guide: remakeGuide,
            refs: remakeFilled.map((item) => item.row.path),
            language: en ? 'en' : 'zh',
            seconds: Number(seconds) || 0,
            skillNotes: remakeSkillNotes.trim(),
          })
          if (!out || !out.text) throw new Error(en ? 'The model returned no prompt.' : '模型没有返回提示词')
          setRemakePrompt(out.text)
          const parts = [en ? 'Generated official six-section person-replacement prompt' : '已生成官方六段式人物替换提示词']
          if (Number(out.targets) > 0) {
            parts.push((en ? 'targets: ' : '替换目标：') + Number(out.targets) + (en ? '' : ' 人'))
          }
          if (Number(out.preservedMain) > 0) {
            parts.push((en ? 'main people preserved: ' : '保留主人物：') + Number(out.preservedMain) + (en ? '' : ' 人'))
          }
          if (Number(out.retries) > 0) {
            parts.push(en ? 'auto-repaired once' : '自动修复 1 次')
          }
          if (Number(out.images) > 0) {
            parts.push((en ? 'read ' : '读取 ') + out.images + (en ? ' images/frames' : ' 张图/帧'))
          }
          if (out.note) parts.push(out.note)
          flash(parts.join(' · '), out.note || Number(out.retries) > 0 ? c.warn : c.ok)
        } finally {
          setRemakePromptBusy(false)
        }
      })
    }
    const submit = () => run(async () => {
      if (remakePromptBusy) throw new Error('AI 正在生成提示词，请等它完成后再提交')
      if (!remakeGuide) throw new Error('先选引导视频')
      if (!fpsOk) throw new Error('引导视频必须是 24 fps，请先在第 ② 步点「转成 24fps」')
      if (!refsDone) throw new Error('至少放 1 张参考图')
      if (!remakePrompt.trim()) throw new Error('提示词是空的')
      if (!guideFrames) throw new Error('读不到引导视频的帧数')
      // Re-read the decoded frame count right before submitting: the engine
      // rejects the job when this number does not match the clip exactly.
      let exact = guideFrames
      try {
        const info = await call('GET', '/frame-count?path=' + encodeURIComponent(remakeGuide))
        if (info && info.frames) exact = info.frames
      } catch { /* fall back to the probed count */ }
      // All-blank means "no pins at all": tela rejects `--pins none,none...`,
      // the option has to be omitted instead.
      const rawPins = remakeFilled.map((item) => String(item.row.pin || '').trim())
      const pinned = rawPins.filter(Boolean).length > 0
      const pins = pinned
        ? rawPins.map((raw) => {
            if (!raw) return 'none'
            const frame = Number(raw)
            if (!Number.isInteger(frame) || frame < 0) throw new Error('钉帧必须是整数帧号：' + raw)
            if (frame >= exact) throw new Error('钉帧 ' + frame + ' 超出范围（总帧数 ' + exact + '）')
            return String(frame)
          }).join(',')
        : ''
      const post = (frames) => call('POST', '/jobs', {
        name: defaultNamePrefix('remake') + shortStamp(),
        prompt: remakePrompt,
        size: sizeValue,
        frames,
        seed: '-1',
        audio: 'forced',
        pins: pins || undefined,
        refs: remakeFilled.map((item) => item.row.path).concat([remakeGuide]),
      })
      if (legalFrames(exact) !== exact) {
        throw new Error('引导视频 ' + exact + ' 帧，Viggle 只接受 17n+5（如 '
          + legalFrames(exact) + ' 帧），请在第 ② 步点「裁到 ' + legalFrames(exact) + ' 帧」')
      }
      await ensureEngineForPage('remake')
      await post(exact)
      setRemakeGuideFrames(exact)
      flash('已提交人物替换任务：' + exact + ' 帧')
    })
    // Numbered step header: the flow is linear, so say where you are.
    const stepHead = (number, title, done, hint) => h('div', {
      className: 'tw-step-head',
    },
    h('span', {
      style: {
        width: 22, height: 22, borderRadius: 999, display: 'grid', placeItems: 'center',
        fontSize: 11.5, fontWeight: 600, flex: '0 0 auto',
        color: done ? 'var(--dsw-alias-bg-base)' : c.text2,
        background: done ? c.ok : 'var(--dsw-alias-bg-layer-2)',
        border: '1px solid ' + (done ? 'transparent' : c.border),
      },
    }, done ? '✓' : String(number)),
    h('span', { style: { fontSize: 12.5, fontWeight: 600 } }, title),
    h('div', { style: { flex: 1 } }),
    hint ? h('span', { style: { fontSize: 11, color: c.text2, minWidth: 0, overflowWrap: 'anywhere' } }, hint) : null)
    const remakeRefSlot = (index) => {
      const row = remakeRows[index]
      const filledBefore = remakeRows.slice(0, index).filter((item) => item.path).length
      const pictureNumber = filledBefore + 1
      const label = row.path
        ? h(React.Fragment, null,
            uiLang === 'en' ? 'Reference' : '参考图',
            h('span', { style: { fontFamily: mono, fontSize: 11, opacity: 0.75 } },
              ' <Picture ' + pictureNumber + '>'))
        : (uiLang === 'en'
          ? 'Add reference'
          : '添加参考图')
      const pin = row.path && remakePinsOpen
        ? h('div', {
            style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: c.text2, marginTop: 2 },
          },
          h('span', null, '钉帧'),
          h('input', {
            value: row.pin, inputMode: 'numeric', placeholder: '留空',
            onChange: (event) => {
              const value = event.target.value
              setRemakeRefs((prev) => {
                const next = normalizeRefSlots(prev, 4)
                next[index] = Object.assign({}, next[index], { pin: value })
                return next
              })
            },
            style: {
              width: 52, padding: '2px 6px', borderRadius: 6, fontSize: 10.5, color: c.text,
              background: c.layer1, border: '1px solid ' + c.border, outline: 'none',
            },
          })) : null
      return h('div', { key: 'remake-ref-' + index, style: { display: 'grid', gap: 6, width: '100%' } },
        h(ImageSlot, {
          label,
          file: row.path,
          active: remakeActiveRef === index,
          onSelect: () => setRemakeActiveRef(index),
          onFile: (file) => putRemakeRef(file, index),
          onOpen: () => { if (row.path) setZoom({ path: row.path }) },
          onClear: () => clearRemakeRef(index),
          accept: 'image/png,image/jpeg,image/webp',
          fill: true,
        }),
        pin)
    }
    const stepOne = h('section', { className: 'tw-card', style: { padding: 14, display: 'flex', flexDirection: 'column', gap: 10 } },
      stepHead(1, '上传引导视频', Boolean(remakeGuide), remakeGuide ? pathName(remakeGuide) : '要替换人物的那段，3–12 秒'),
      // Large clips take a while: show real byte progress instead of a silent wait.
      remakeUpload
        ? h('div', { style: { display: 'grid', gap: 6 } },
            h('div', {
              style: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 11.5, color: c.text2 },
            },
            h('span', {
              style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            }, '正在上传 ' + remakeUpload.name),
            h('div', { style: { flex: 1 } }),
            h('span', { style: { fontFamily: mono, color: c.text } }, remakeUpload.pct + '%')),
            h('div', {
              style: {
                height: 4, borderRadius: 999, overflow: 'hidden',
                background: 'var(--dsw-alias-bg-layer-2)',
              },
            },
            h('div', {
              style: {
                width: remakeUpload.pct + '%', height: '100%', background: c.brand,
                transition: 'width .2s ease',
              },
            })))
        : null,
      h('div', {
        onDragOver: (event) => event.preventDefault(),
        onDrop: (event) => {
          event.preventDefault()
          event.stopPropagation()
          const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
          ingestGuide(file)
        },
        style: {
          flex: '1 1 auto', minHeight: remakeGuide ? 150 : 190, display: 'grid', placeItems: 'center', borderRadius: 12,
          background: 'var(--dsw-alias-bg-layer-2)',
          border: '1px ' + (remakeGuide ? 'solid' : 'dashed') + ' ' + (remakeGuide ? c.borderStrong : c.border),
        },
      },
      remakeGuide
        ? h('div', { style: { display: 'grid', gap: 8, justifyItems: 'center', padding: 12 } },
            h('div', { style: { fontSize: 12.5, fontFamily: mono } }, pathName(remakeGuide)),
            h('div', { style: { fontSize: 11.5, color: c.text2, fontFamily: mono } },
              guideFrames + ' 帧 · ' + seconds + ' 秒' + (guideFps ? ' · ' + guideFps.toFixed(2) + ' fps' : '')),
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' } },
              smallBtn('播放', () => setPlaying({
                name: pathName(remakeGuide),
                url: API + '/clip?path=' + encodeURIComponent(remakeGuide),
                saved: true,
                path: remakeGuide,
              })),
              h('label', {
                className: 'tw-btn tw-ghost',
                style: { padding: '6px 14px', borderRadius: 8, fontSize: 13, cursor: 'pointer', color: c.text },
              },
              h('input', { type: 'file', accept: 'video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v', style: { display: 'none' }, onChange: pickGuide }),
              '更换'),
              smallBtn('清除', () => {
                setRemakeGuide('')
                setRemakeGuideFrames(0)
              })))
        : h('label', { style: { display: 'grid', gap: 8, justifyItems: 'center', cursor: 'pointer', padding: 30 } },
            h('input', { type: 'file', accept: 'video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v', style: { display: 'none' }, onChange: pickGuide }),
            h('span', { style: { fontSize: 26, color: c.text2, lineHeight: 1 } }, '＋'),
            h('span', { style: { fontSize: 13, color: c.text2 } }, '点击上传，或把 mp4 拖到这里'))))
    const stepTwo = h('section', { className: 'tw-card', style: { padding: 14, display: 'flex', flexDirection: 'column', gap: 10 } },
      stepHead(2, '检查规格', Boolean(remakeGuide && fpsOk && framesLegal), '硬性要求：24 fps、17n+5 帧；3–12 秒只是建议'),
      h('div', { style: { display: 'grid', gap: 6, fontSize: 12 } },
        h('div', { className: 'tw-spec-row' },
          h('span', { style: { minWidth: 52, flex: '0 0 auto', color: c.text2 } }, '帧率'),
          h('span', { style: { fontFamily: mono, color: guideFps ? (fpsOk ? c.ok : c.warn) : c.text2 } },
            guideFps ? guideFps.toFixed(2) + ' fps' : '未选择视频'),
          fpsOk ? h('span', { style: { color: c.ok } }, '✔') : null,
          fpsOk || !remakeGuide ? null : h('span', { style: { color: c.warn } }, '需要转成 24 fps'),
          h('div', { style: { flex: 1 } }),
          remakeGuide && !fpsOk ? smallBtn('转成 24fps', () => runTool({ action: 'fps', fps: 24 }), { primary: true }) : null),
        h('div', { className: 'tw-spec-row' },
          h('span', { style: { minWidth: 52, flex: '0 0 auto', color: c.text2 } }, '时长'),
          h('span', { style: { fontFamily: mono, color: guideSeconds ? (durationOk ? c.ok : c.warn) : c.text2 } },
            guideSeconds ? guideSeconds.toFixed(2) + ' 秒' : '未选择视频'),
          durationOk ? h('span', { style: { color: c.ok } }, '✔') : null,
          guideSeconds && !durationOk ? h('span', { style: { color: c.warn } }, '建议 3–12 秒，当前偏短或偏长（不影响提交）') : null,
          h('div', { style: { flex: 1 } }),
          remakeGuide ? smallBtn('截取片段', () => setRemakeTool({ type: 'trim', start: '0', end: seconds })) : null),
        h('div', { className: 'tw-spec-row' },
          h('span', { style: { minWidth: 52, flex: '0 0 auto', color: c.text2 } }, '体积'),
          h('span', { style: { color: c.text2 } }, '太大可以重新压缩'),
          h('div', { style: { flex: 1 } }),
          remakeGuide ? smallBtn('压缩 / 转码', () => setRemakeTool({ type: 'transcode', crf: '20', height: '' })) : null)),
        h('div', { className: 'tw-spec-row' },
          h('span', { style: { minWidth: 52, flex: '0 0 auto', color: c.text2 } }, '帧数'),
          h('span', {
            style: { fontFamily: mono, color: guideFrames ? (framesLegal ? c.ok : c.warn) : c.text2 },
          }, guideFrames ? guideFrames + ' 帧' : '未选择视频'),
          framesLegal ? h('span', { style: { color: c.ok } }, '✔ 17n+5') : null,
          guideFrames && !framesLegal
            ? h('span', { style: { color: c.warn } },
                '必须是 17n+5（最接近 ' + legalFrames(guideFrames) + '）')
            : null,
          h('div', { style: { flex: 1 } }),
          remakeGuide && !framesLegal
            ? smallBtn('裁到 ' + legalFrames(guideFrames) + ' 帧',
                () => runTool({ action: 'frames', frames: legalFrames(guideFrames) }), { primary: true })
            : null),
      // Tool output stays visible: where it is, and a way to open the folder.
      remakeToolResult
        ? h('div', {
            style: {
              display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 11.5,
              padding: '6px 10px', borderRadius: 9, color: c.text2,
              background: 'color-mix(in srgb, ' + c.ok + ' 10%, transparent)',
              border: '1px solid color-mix(in srgb, ' + c.ok + ' 32%, transparent)',
            },
          },
          h('span', { style: { color: c.ok } },
            remakeToolResult.action === 'fps' ? '已转成 24fps' : (remakeToolResult.action === 'trim' ? '已截取片段' : '已压缩')),
          h('span', { style: { fontFamily: mono, color: c.text, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
            remakeToolResult.name),
          h('div', { style: { flex: 1 } }),
          smallBtn('打开文件夹', () => run(async () => {
            await call('POST', '/reveal', { path: remakeToolResult.path })
          })))
        : null,
      h('div', {
        style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 11.5, color: c.text2, borderTop: '1px solid ' + c.border, paddingTop: 8 },
      },
      h('span', { style: { flex: '0 0 auto', color: c.text2 } }, '抽帧当底图（可选）'),
      h('input', {
        value: remakeBaseAt, inputMode: 'numeric', placeholder: '0',
        onChange: (event) => setRemakeBaseAt(event.target.value),
        style: Object.assign({}, inputStyle, { width: 62 }),
      }),
      h('span', null, '帧号'),
      smallBtn('抽帧', extractBase, { disabled: !remakeGuide })),
      // Result lives on its own row: a changing filename must not resize the
      // row above it.
      remakeBase
        ? h('div', {
            className: 'tw-spec-row',
            style: { fontSize: 11.5, color: c.text2 },
          },
          h('span', { style: { minWidth: 44, flex: '0 0 auto', color: c.text2 } }, '底图'),
          h('span', {
            title: remakeBase,
            style: {
              flex: '1 1 auto', minWidth: 0, fontFamily: mono, color: c.text,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            },
          }, pathName(remakeBase) + '（第 ' + remakeBaseFrame + ' 帧）'),
          smallBtn('打开文件夹', () => run(async () => {
            await call('POST', '/reveal', { path: remakeBase })
          })))
        : null,
      remakeBase
        ? h('div', { style: { fontSize: 10.5, color: c.warn } },
            uiLang === 'en'
              ? 'The base image is only a helper; upload it in step ③ after drawing.'
              : '底图只是辅助：画好后上传到第 ③ 步。')
        : null)
    const stepThree = h('section', { className: 'tw-card', style: { padding: 14, display: 'flex', flexDirection: 'column', gap: 14 } },
      stepHead(3,
        uiLang === 'en' ? 'Reference images (1–4)' : '放参考图（1–4 张）',
        refsDone,
        refsDone
          ? (uiLang === 'en' ? remakeFilled.length + ' images uploaded' : '已放 ' + remakeFilled.length + ' 张')
          : (uiLang === 'en'
            ? 'Add 1–4 images; the filled order defines <Picture N>'
            : '可放 1–4 张，按填写顺序编号')),
      h('div', { className: 'tw-step-refs' },
        [0, 1, 2, 3].map(remakeRefSlot)),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 10.5, color: c.text2 } },
        h('button', {
          type: 'button', className: 'tw-prompt-quiet',
          'aria-expanded': remakePinsOpen,
          onClick: () => setRemakePinsOpen((open) => !open),
        }, uiLang === 'en'
          ? (remakePinsOpen ? 'Hide frame lock' : 'Frame lock') + (pinnedRefs ? ' · ' + pinnedRefs + ' set' : '')
          : (remakePinsOpen ? '收起帧锁定' : '帧锁定') + (pinnedRefs ? ' · 已设置 ' + pinnedRefs + ' 个' : ''))),
      )
    const stepFour = h('section', { className: 'tw-card', style: { padding: 14, display: 'flex', flexDirection: 'column', gap: 10 } },
      stepHead(4, '提示词与提交', Boolean(promptDone && ready)),
      h('div', { style: { display: 'grid', gap: 6 } },
        h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } },
          uiLang === 'en' ? 'Target and reference mapping (required for AI; 1 image for close-ups, 2 for medium/long shots)' : '目标与参考图映射（AI 读图必填，近景建议用一张，中远景建议用两张）'),
        h('textarea', {
          value: remakeIdea,
          onChange: (event) => setRemakeIdea(event.target.value),
          spellCheck: false,
          'aria-required': 'true',
          disabled: remakePromptBusy,
          placeholder: uiLang === 'en'
            ? 'e.g. "picture 1 -> the person on the right; picture 2 -> the person on the left."'
            : '例如：图1 → 换视频右边的人；图2 → 换视频左边的人。',
          style: {
            width: '100%', minHeight: 88, padding: '10px 12px', borderRadius: 10, outline: 'none',
            fontSize: 12.5, lineHeight: 1.7, color: c.text,
            background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border,
            boxSizing: 'border-box', resize: 'vertical',
          },
        })),
      h('details', {
        key: 'remake-skill-details',
        style: {
          border: '1px solid ' + c.border, borderRadius: 10, padding: '8px 10px',
          background: 'var(--dsw-alias-bg-base)',
        },
      },
      h('summary', { style: { cursor: 'pointer', fontSize: 11.5, color: c.text2 } },
        uiLang === 'en' ? 'Editable experience (optional)' : '可编辑经验（可选）'),
      h('div', { style: { display: 'grid', gap: 6, marginTop: 8 } },
        h('textarea', {
          value: remakeSkillNotes,
          onChange: (event) => setRemakeSkillNotes(event.target.value),
          spellCheck: false,
          maxLength: 4000,
          disabled: remakePromptBusy,
          placeholder: uiLang === 'en'
            ? 'Extra preferences or domain notes for this replacement, e.g. "keep the author-like wording", "mention the outfit texture in detail".'
            : '补充你的偏好或场景经验，例如“保留作者的措辞风格”“多写服装纹理”。',
          style: {
            width: '100%', minHeight: 80, padding: '10px 12px', borderRadius: 10, outline: 'none',
            fontSize: 12.5, lineHeight: 1.7, color: c.text,
            background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border,
            boxSizing: 'border-box', resize: 'vertical',
          },
        }),
        h('div', { style: { display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', fontSize: 10.5, color: c.text2 } },
          h('span', { style: { flex: '1 1 auto' } }, uiLang === 'en'
            ? 'Loaded after the fixed skills. It cannot override the MiniMax format, reference assignments, or target mapping.'
            : '会在固定 skill 之后加载，不能覆盖 MiniMax 格式、参考图分配和目标映射。'),
          h('span', { style: { flex: '0 0 auto', fontFamily: mono } }, remakeSkillNotes.length + '/4000')))),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 12 } },
        h('span', { style: { color: c.text2 } }, '比例'),
        h('select', {
          value: remakeAspect,
          onChange: (event) => setRemakeAspect(event.target.value),
          style: {
            padding: '5px 10px', borderRadius: 8, fontSize: 12, color: c.text,
            background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border, outline: 'none',
          },
        }, [
          ['auto', '跟随引导视频'],
          ['9:16', '9:16'],
          ['16:9', '16:9'],
          ['1:1', '1:1'],
          ['3:4', '3:4'],
          ['4:3', '4:3'],
          ['3:2', '3:2'],
          ['2:3', '2:3'],
        ].map(([value, text]) => h('option', { key: value, value }, text))),
        h('span', { style: { color: c.text2 } }, '像素'),
        h('input', {
          value: remakeMP, inputMode: 'decimal', placeholder: '0.38',
          onChange: (event) => setRemakeMP(event.target.value),
          style: Object.assign({}, inputStyle, { width: 66 }),
        }),
        h('span', { style: { color: c.text2 } }, 'MP'),
        h('span', { style: { color: c.text2, fontFamily: mono } }, sizeValue),
        h('span', { style: { color: c.text2, fontFamily: mono } },
          guideFrames ? guideFrames + ' 帧 · ' + seconds + ' 秒（跟随引导视频）' : '帧数跟随引导视频'),
        h('div', { style: { flex: 1 } }),
        smallBtn(uiLang === 'en'
          ? (remakePromptBusy ? 'Analyzing and writing…' : 'AI image prompt')
          : (remakePromptBusy ? '分析生成中…' : 'AI 读图生成'),
          aiRemakePrompt,
          {
            disabled: remakePromptBusy,
            title: uiLang === 'en'
              ? 'The harness validates your reference assignments and explicit mapping, has the current DSH chat model load the selected person-replacement skill and write the six MiniMax-H3 sections, validates them, and repairs at most once. This replaces the prompt below. No tools are used; a vision-capable DSH model is required.'
              : 'harness 先检查参考图分配和你的明确对应关系，再让当前 DSH 对话模型读取对应人物替换 skill 写官方 MiniMax-H3 六段式，然后校验，必要时最多自动修复一次。会覆盖下方提示词，不调用工具；需要支持读图的 DSH 对话模型。',
          })),
      h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } },
        uiLang === 'en' ? 'Person-replacement prompt (editable)' : '人物替换提示词（生成后可编辑）'),
      h('textarea', {
        value: remakePrompt,
        onChange: (event) => setRemakePrompt(event.target.value),
        spellCheck: false,
        disabled: remakePromptBusy,
        placeholder: uiLang === 'en'
          ? 'The model-written six-section prompt appears here and can be edited. For manual use, write the complete prompt yourself.'
          : 'AI 按 skill 写好的六段式会出现在这里，可继续修改；也可以直接手写完整提示词。',
        style: {
          width: '100%', flex: '1 1 auto', minHeight: 200, padding: '10px 12px', borderRadius: 10, outline: 'none',
          fontSize: 12.5, lineHeight: 1.7, color: c.text,
          background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border,
          fontFamily: mono, boxSizing: 'border-box', resize: 'vertical',
        },
      }),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
        smallBtn('提交人物替换任务', submit, { primary: true, disabled: !ready || remakePromptBusy }),
        h('span', {
          style: { fontSize: 11.5, color: ready && !remakePromptBusy ? c.ok : c.text2 },
        }, submitHint)),
      h(SubmitEngineHint, {
        pageId: 'remake', pages: modelPages, engine, workRunning: workInProgress,
      }))
    remakeToolRunnerRef.current = runTool
    const main = h('div', {
      key: 'remake-main', onPaste: onRemakePaste, onDrop: onRemakeRefDrop,
      onDragOver: (event) => event.preventDefault(), style: { display: 'grid', gap: 12 },
    },
      // 2×2 steps: ① ② on the first row, ③ ④ on the second, result below.
      h('div', {
        className: 'tw-steps-grid',
      }, stepOne, stepTwo, stepThree, stepFour),
      renderTaskPanel(remakeRunningJobs, uiLang === 'en' ? 'Running' : '正在执行'),
      renderTaskPanel(remakeResultJobs, '生成结果', undefined, false))
    return main
  }
  // --- Viggle Edit tab (场景/背景替换) ------------------------------------
  // Same engine family as 人物替换, but the edit LoRA: the prompt plus painted
  // frames describe what changes, while motion, camera and audio stay.
  const sceneView = () => {
    const tiny = (text, onClick, opts) => button(text, onClick, opts)
    const inputStyle = {
      width: 78, padding: '5px 10px', borderRadius: 8, fontSize: 12,
      color: c.text, background: 'var(--dsw-alias-bg-layer-1)',
      border: '1px solid ' + c.border, outline: 'none', boxSizing: 'border-box',
    }
    const legalFrames = (value) => (value >= 5 ? 5 + 17 * Math.floor((value - 5) / 17) : 0)
    const fpsOk = sceneFps > 0 && Math.abs(sceneFps - 24) < 0.02
    const framesLegal = Boolean(sceneFrames && legalFrames(sceneFrames) === sceneFrames)
    const secondsText = (sceneSeconds > 0
      ? sceneSeconds
      : (sceneFrames && sceneFps > 0 ? sceneFrames / sceneFps : 0)).toFixed(2)
    const aspectRatio = (() => {
      if (sceneAspect !== 'auto') {
        const parts = String(sceneAspect).split(':').map(Number)
        if (parts.length === 2 && parts[0] > 0 && parts[1] > 0) return parts[0] / parts[1]
      }
      if (scenePxW > 0 && scenePxH > 0) return scenePxW / scenePxH
      return 9 / 16
    })()
    const mpValue = Math.min(4, Math.max(0.05, Number(sceneMP) || 0.38))
    const sizeValue = (() => {
      const area = mpValue * 1e6
      const align = (value) => Math.max(32, Math.round(value / 32) * 32)
      return align(Math.sqrt(area * aspectRatio)) + 'x' + align(Math.sqrt(area / aspectRatio))
    })()
    const sceneRows = normalizeRefSlots(sceneRefs, 2)
    const sceneFilled = sceneRows
      .map((row, index) => ({ row, index }))
      .filter((item) => item.row.path)
    const sceneOrder = new Map(sceneFilled.map((item, order) => [item.index, order + 1]))
    const refsDone = sceneFilled.length > 0
    const promptDone = Boolean(scenePrompt.trim())
    const ready = Boolean(sceneGuide && fpsOk && framesLegal && refsDone && promptDone)
    const blockReason = ready
      ? '可以提交了'
      : (!sceneGuide
        ? '先做第 ① 步'
        : (!fpsOk
          ? '引导视频必须是 24 fps，去第 ② 步转成 24fps'
          : (!framesLegal
            ? '帧数必须是 17n+5（当前 ' + sceneFrames + '，最接近 ' + legalFrames(sceneFrames) + '）'
            : (!refsDone ? '先做第 ③ 步（放一张目标帧）' : '先写第 ④ 步的提示词'))))
    const applyClip = (payload) => {
      setSceneGuide(payload.path)
      setSceneFrames(payload.probe && payload.probe.frames ? payload.probe.frames : 0)
      setSceneFps(payload.probe && payload.probe.fps ? payload.probe.fps : 0)
      setSceneSeconds(payload.probe && payload.probe.duration ? payload.probe.duration : 0)
      setScenePxW(payload.probe && payload.probe.width ? payload.probe.width : 0)
      setScenePxH(payload.probe && payload.probe.height ? payload.probe.height : 0)
      call('GET', '/frame-count?path=' + encodeURIComponent(payload.path))
        .then((info) => { if (info && info.frames) setSceneFrames(info.frames) })
        .catch(() => undefined)
    }
    const ingest = (file) => {
      if (!file) return
      run(async () => {
        setSceneUpload({ name: file.name, pct: 0 })
        try {
          const payload = await uploadWithProgress(file, (pct) => setSceneUpload({ name: file.name, pct }))
          if (/\.mp4$/i.test(payload.path)) {
            applyClip(payload)
          } else {
            const out = await call('POST', '/video-tool', { path: payload.path, action: 'normalize' })
            applyClip({ path: out.path, probe: out.probe })
            flash('已转成 mp4：' + out.name)
          }
        } finally {
          setSceneUpload(null)
        }
      })
    }
    const pickScene = (event) => {
      const file = event.target.files && event.target.files[0]
      event.target.value = ''
      ingest(file)
    }
    const dropScene = (event) => {
      event.preventDefault()
      event.stopPropagation()
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
      ingest(file)
    }
    const runTool = (payload) => run(async () => {
      if (!sceneGuide) throw new Error('先选视频')
      const out = await call('POST', '/video-tool', Object.assign({ path: sceneGuide }, payload))
      applyClip({ path: out.path, probe: out.probe })
      flash('已生成：' + out.name)
    })
    const putSceneRef = (file, index) => run(async () => {
      if (!file) return
      if (!/^image\//.test(file.type || '') && !/\.(jpe?g|png|webp)$/i.test(file.name || '')) {
        throw new Error('目标帧只支持图片')
      }
      const payload = await uploadWithProgress(file, () => undefined)
      setSceneRefs((prev) => {
        const next = normalizeRefSlots(prev, 2)
        next[index] = { path: payload.path, pin: next[index] ? next[index].pin : '' }
        return next
      })
      setSceneActiveRef(index)
    })
    const clearSceneRef = (index) => setSceneRefs((prev) => {
      const next = normalizeRefSlots(prev, 2)
      next[index] = { path: '', pin: '' }
      return next
    })
    const scenePasteTarget = () => {
      if (sceneActiveRef !== null && sceneActiveRef >= 0 && sceneActiveRef < 2) return sceneActiveRef
      const empty = normalizeRefSlots(sceneRefs, 2).findIndex((row) => !row.path)
      return empty >= 0 ? empty : 1
    }
    const onScenePaste = (event) => {
      const items = event.clipboardData && event.clipboardData.items
        ? Array.from(event.clipboardData.items)
        : []
      for (const item of items) {
        if (item.kind !== 'file') continue
        const file = item.getAsFile()
        if (!file) continue
        const isImage = /^image\//.test(file.type || '') || /\.(jpe?g|png|webp)$/i.test(file.name || '')
        if (!isImage) continue
        event.preventDefault()
        putSceneRef(file, scenePasteTarget())
        return
      }
    }
    const onSceneRefDrop = (event) => {
      event.preventDefault()
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
      if (file) putSceneRef(file, scenePasteTarget())
    }
    const sceneRefSlot = (index) => {
      const row = sceneRows[index]
      const order = sceneOrder.get(index)
      const label = row.path
        ? h(React.Fragment, null,
            '目标帧 ' + order,
            h('span', { style: { fontFamily: mono, fontSize: 11, opacity: 0.75 } },
              ' <Picture ' + order + '>'))
        : '添加目标帧'
      const pin = row.path
        ? h('div', {
            style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: c.text2, marginTop: 2 },
          },
          h('span', null, '钉帧'),
          h('input', {
            value: row.pin, inputMode: 'numeric', placeholder: '留空',
            onChange: (event) => {
              const value = event.target.value
              setSceneRefs((prev) => {
                const next = normalizeRefSlots(prev, 2)
                next[index] = Object.assign({}, next[index], { pin: value })
                return next
              })
            },
            style: {
              width: 56, padding: '2px 6px', borderRadius: 6, fontSize: 10.5, color: c.text,
              background: c.layer1, border: '1px solid ' + c.border, outline: 'none',
            },
          })) : null
      return h('div', { key: 'scene-ref-' + index, style: { display: 'grid', gap: 6, width: '100%' } },
        h(ImageSlot, {
          label,
          file: row.path,
          active: sceneActiveRef === index,
          onSelect: () => setSceneActiveRef(index),
          onFile: (file) => putSceneRef(file, index),
          onOpen: () => { if (row.path) setZoom({ path: row.path }) },
          onClear: () => clearSceneRef(index),
          accept: 'image/png,image/jpeg,image/webp',
          fill: true,
        }),
        pin)
    }
    const template = () => setScenePrompt([
      'subject_definitions:',
      '<Subject 1>: 你在 <Picture 1> 里画的人物（保持长相、发型、服装不变）。',
      '',
      'summary:',
      '[reference generation] 把 <Video 1> 的背景和场景替换成 <Picture 1> 里的样子，人物、动作、镜头和原声保持不变。',
      '',
      'retention_analysis:',
      '<Video 1> (throughout [Shot 1]): 表演、运镜、剪辑与音轨逐帧保留。',
      '<Picture 1> (throughout [Shot 1]): 背景结构、家具、光线方向和色调来自这张目标帧。',
      '',
      'detailed_description:',
      '[Shot 1] One continuous shot, 0.00–' + secondsText + ' s: 背景换成 <Picture 1> 的场景，人物与动作照 <Video 1> 保持不变。',
      '',
      'overall_soundscape:',
      '沿用 <Video 1> 的原声。',
      '',
      'non_diegetic_music: N/A',
    ].join('\n'))
    const submit = () => run(async () => {
      if (!sceneGuide) throw new Error('先上传视频')
      if (!fpsOk) throw new Error('引导视频必须是 24 fps，请先在第 ② 步点「转成 24fps」')
      if (!framesLegal) throw new Error('帧数必须是 17n+5，先点「裁到 ' + legalFrames(sceneFrames) + ' 帧」')
      if (!sceneFilled.length) throw new Error('至少放一张目标帧')
      if (!scenePrompt.trim()) throw new Error('提示词是空的')
      const rawPins = sceneFilled.map((item) => String(item.row.pin || '').trim())
      const pinned = rawPins.filter(Boolean).length > 0
      const pins = pinned
        ? rawPins.map((raw) => {
            if (!raw) return 'none'
            const frame = Number(raw)
            if (!Number.isInteger(frame) || frame < 0) throw new Error('钉帧必须是整数帧号：' + raw)
            if (frame >= sceneFrames) throw new Error('钉帧 ' + frame + ' 超出范围（总帧数 ' + sceneFrames + '）')
            return String(frame)
          }).join(',')
        : ''
      await ensureEngineForPage('scene')
      await call('POST', '/jobs', {
        name: defaultNamePrefix('scene') + shortStamp(),
        prompt: scenePrompt,
        size: sizeValue,
        frames: sceneFrames,
        seed: '-1',
        audio: 'forced',
        pins: pins || undefined,
        refs: sceneFilled.map((item) => item.row.path).concat([sceneGuide]),
      })
      flash('已提交场景替换任务：' + sceneFrames + ' 帧')
    })
    const sceneJobs = (state && Array.isArray(state.jobs) ? state.jobs : []).filter((job) => /^(?:场景替换|换场景|scene-replacement-|scene-change-)/i.test(job.name || ''))
    const stepHead = (number, title, done, hint) => h('div', { className: 'tw-step-head' },
      h('span', {
        style: {
          width: 22, height: 22, borderRadius: 999, display: 'grid', placeItems: 'center',
          fontSize: 11.5, fontWeight: 600, flex: '0 0 auto',
          color: done ? 'var(--dsw-alias-bg-base)' : c.text2,
          background: done ? c.ok : 'var(--dsw-alias-bg-layer-2)',
          border: '1px solid ' + (done ? 'transparent' : c.border),
        },
      }, done ? '✓' : String(number)),
      h('span', { style: { fontSize: 12.5, fontWeight: 600 } }, title),
      h('div', { style: { flex: 1 } }),
      hint ? h('span', { style: { fontSize: 11, color: c.text2, minWidth: 0, overflowWrap: 'anywhere' } }, hint) : null)
    const stepOne = h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 12 } },
      stepHead(1, '上传要改的视频', Boolean(sceneGuide), sceneGuide ? pathName(sceneGuide) : '换好人的成片，或原始视频'),
      sceneUpload
        ? h('div', { style: { display: 'grid', gap: 6 } },
            h('div', { style: { display: 'flex', gap: 10, fontSize: 11.5, color: c.text2 } },
              h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, '正在上传 ' + sceneUpload.name),
              h('div', { style: { flex: 1 } }),
              h('span', { style: { fontFamily: mono, color: c.text } }, sceneUpload.pct + '%')),
            h('div', { style: { height: 4, borderRadius: 999, overflow: 'hidden', background: 'var(--dsw-alias-bg-layer-2)' } },
              h('div', { style: { width: sceneUpload.pct + '%', height: '100%', background: c.brand, transition: 'width .2s ease' } })))
        : null,
      h('div', {
        onDragOver: (event) => event.preventDefault(),
        onDrop: dropScene,
        style: {
          display: 'grid', placeItems: 'center', gap: 8, minHeight: 120, padding: 16,
          borderRadius: 12, border: '1px dashed ' + c.border, background: 'var(--dsw-alias-bg-layer-1)',
        },
      },
      h('input', { type: 'file', accept: 'video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v', style: { display: 'none' }, onChange: pickScene }),
      h('label', {
        style: {
          display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 14px', borderRadius: 9,
          fontSize: 12, cursor: 'pointer', color: c.text, border: '1px solid ' + c.borderStrong,
          background: 'var(--dsw-alias-bg-layer-2)',
        },
      }, '选择视频', h('input', { type: 'file', accept: 'video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v', style: { display: 'none' }, onChange: pickScene })),
      h('span', { style: { fontSize: 12, color: c.text2 } }, sceneGuide ? pathName(sceneGuide) : '或把视频拖到这里'),
      sceneGuide
        ? h('div', { style: { display: 'flex', gap: 8 } },
            tiny('播放', () => setPlaying({
              name: pathName(sceneGuide),
              url: API + '/clip?path=' + encodeURIComponent(sceneGuide),
              saved: true,
              path: sceneGuide,
            })),
            tiny('清除', () => { setSceneGuide(''); setSceneFrames(0); setSceneFps(0); setSceneSeconds(0); setScenePxW(0); setScenePxH(0) }))
        : null))
    const stepTwo = h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 8 } },
      stepHead(2, '检查规格', Boolean(sceneGuide && fpsOk && framesLegal), '硬性要求：24 fps、17n+5 帧'),
      h('div', { style: { display: 'grid', gap: 6, fontSize: 12 } },
        h('div', { className: 'tw-spec-row' },
          h('span', { style: { minWidth: 48, flex: '0 0 auto', color: c.text2 } }, '帧率'),
          h('span', { style: { fontFamily: mono, color: sceneFps ? (fpsOk ? c.ok : c.warn) : c.text2 } },
            sceneFps ? sceneFps.toFixed(2) + ' fps' : '未选择视频'),
          fpsOk ? h('span', { style: { color: c.ok } }, '✓') : null,
          h('div', { style: { flex: 1 } }),
          sceneGuide && !fpsOk ? tiny('转成 24fps', () => runTool({ action: 'fps', fps: 24 }), { primary: true }) : null),
        h('div', { className: 'tw-spec-row' },
          h('span', { style: { minWidth: 48, flex: '0 0 auto', color: c.text2 } }, '时长'),
          h('span', { style: { fontFamily: mono, color: c.text } }, sceneGuide ? secondsText + ' 秒' : '未选择视频')),
        h('div', { className: 'tw-spec-row' },
          h('span', { style: { minWidth: 48, flex: '0 0 auto', color: c.text2 } }, '帧数'),
          h('span', { style: { fontFamily: mono, color: sceneFrames ? (framesLegal ? c.ok : c.warn) : c.text2 } },
            sceneFrames ? sceneFrames + ' 帧' : '未选择视频'),
          framesLegal ? h('span', { style: { color: c.ok } }, '✓ 17n+5') : null,
          h('div', { style: { flex: 1 } }),
          sceneGuide && !framesLegal
            ? tiny('裁到 ' + legalFrames(sceneFrames) + ' 帧', () => runTool({ action: 'frames', frames: legalFrames(sceneFrames) }), { primary: true })
            : null)))
    const stepThree = h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 12 } },
      stepHead(3, '放目标帧（1–2 张）', refsDone, '源视频某帧，背景已换成你要的样子'),
      h('div', { className: 'tw-step-refs' },
        [0, 1].map(sceneRefSlot)),
      h('div', { style: { fontSize: 10.5, color: c.text2 } },
        '做法：从视频里抽一帧 → 把背景 PS 成目标场景（人保持原样）→ 上传；「钉帧」填这张图取自第几帧，留空也行。'))
    const stepFour = h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 10 } },
      stepHead(4, '提示词与提交', Boolean(promptDone && ready), '六段式，用 <Picture 1> / <Video 1>'),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 12 } },
        h('span', { style: { color: c.text2 } }, '比例'),
        h('select', {
          value: sceneAspect,
          onChange: (event) => setSceneAspect(event.target.value),
          style: {
            padding: '5px 10px', borderRadius: 8, fontSize: 12, color: c.text,
            background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border, outline: 'none',
          },
        }, [
          ['auto', '跟随视频'],
          ['9:16', '9:16'],
          ['16:9', '16:9'],
          ['1:1', '1:1'],
          ['3:4', '3:4'],
          ['4:3', '4:3'],
        ].map(([value, text]) => h('option', { key: value, value }, text))),
        h('span', { style: { color: c.text2 } }, '像素'),
        h('input', {
          value: sceneMP, inputMode: 'decimal', placeholder: '0.38',
          onChange: (event) => setSceneMP(event.target.value),
          style: Object.assign({}, inputStyle, { width: 66 }),
        }),
        h('span', { style: { color: c.text2 } }, 'MP'),
        h('span', { style: { fontFamily: mono } }, sizeValue),
        h('div', { style: { flex: 1 } }),
        tiny('生成模板', template)),
      h('textarea', {
        value: scenePrompt,
        placeholder: '六段式提示词：说明人物保留、背景按 <Picture 1> 替换',
        onChange: (event) => setScenePrompt(event.target.value),
        style: {
          width: '100%', minHeight: 150, padding: 10, borderRadius: 10, fontSize: 12, lineHeight: 1.5,
          color: c.text, background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border,
          fontFamily: mono, boxSizing: 'border-box', resize: 'vertical',
        },
      }),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
        tiny('提交场景替换任务', submit, { primary: true, disabled: !ready }),
        h('span', { style: { fontSize: 11.5, color: ready ? c.ok : c.text2 } }, blockReason)),
      h(SubmitEngineHint, {
        pageId: 'scene', pages: modelPages, engine, workRunning: workInProgress,
      }))
    return h('div', {
      key: 'scene-main', onPaste: onScenePaste, onDrop: onSceneRefDrop,
      onDragOver: (event) => event.preventDefault(), style: { display: 'grid', gap: 12 },
    },
      h('div', { className: 'tw-steps-grid' },
        stepOne, stepTwo, stepThree, stepFour),
      renderTaskPanel(sceneJobs, '生成结果'))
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
  const navHint = currentPageNeedsConfig
    ? (currentPageInfo.summary.migrationPending
      ? '旧配置待确认：请在右侧「修改模型配置」里核对并勾选确认。'
      : '先完成模型配置：点右侧「修改模型配置」填写模型文件。')
    : (TAB_HINTS[tab] || '')
  const startEngineAtPage = (targetPage, displayLabel) => run(async () => {
    await ensureEngineForPage(targetPage)
    const targetInfo = modelPages[targetPage]
    const targetLabel = displayLabel
      || (targetInfo && targetInfo.label) || MODEL_PAGE_LABELS[targetPage] || targetPage
    const targetVersion = targetInfo && targetInfo.summary && targetInfo.summary.versionName
    flash('引擎启动成功：' + targetLabel + (targetVersion ? ' · ' + targetVersion : ''), c.ok)
  })
  const startEngineFromControl = (targetPage, switchTab) => {
    if (switchTab) setTab(targetPage)
    const targetFunction = currentFunction && currentFunction.pageId === targetPage
      ? currentFunction : null
    startEngineAtPage(targetPage, targetFunction && targetFunction.label)
  }
  const chooseStartFunctionVersion = (functionId, versionId) => run(async () => {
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
    setTab(targetFunction.tab)
    if (targetFunction.id === 'upscale') {
      flash('已选择超分模型版本：' + targetVersion.name + '；超分不需要启动生成引擎', c.ok)
      return
    }
    flash('已选择 ' + targetFunction.label + ' · ' + targetVersion.name
      + '；请点击「启动当前功能引擎」', c.ok)
  })
  const configureEnginePage = (targetPage, switchTab) => {
    if (switchTab) setTab(targetPage)
    const info = modelPages[targetPage]
    openModelEditor(targetPage, (info && info.activeVersionId) || '')
  }
  const hasOpenModal = Boolean(
    playing || (tab === 'remake' && remakeTool) || presetForm || settingsForm || llmModal || llmDeleteConfirm
    || comfyDirHint || zoom || (redrawMaskOpen && imageRedrawSource) || helpModal
    || mergeList || presetCloseOpen || modelConfigHome || modelEditor
    || promptManager || imageTemplateManager || preflight || clearOpen
    || pendingDelete || pendingImageDelete,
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
          h('h1', { style: { margin: 0, fontSize: 19, fontWeight: 600, letterSpacing: '-0.01em' } }, 'Tela 工作台'),
          h('span', { style: { fontSize: 13, color: c.text2 } }, 'MiniMax-H3 本地引擎')),
        h('div', { className: 'tw-head-tools' },
          h('button', {
            type: 'button',
            className: 'tw-head-link',
            title: '查看 Tela 工作台的说明',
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
          h('button', {
            type: 'button',
            className: 'tw-head-btn',
            title: '重新读取引擎状态、视频库、图片库和超分列表（不会离开当前页签）',
            onClick: softRefresh,
          }, '刷新'),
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
          h('span', { style: { color: tone || c.text, fontFamily: mono, fontWeight: 500 } }, value))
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
    ? '超分不需要启动生成引擎；直接选择超分模型版本和源视频或图片即可开始超分'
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
          setTab(id)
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
            tabs.map(([id, label]) => h(ModelNavTab, {
            key: id, id, label,
            active: tab === id,
            pageId: NAV_PAGE_FOR_TAB[id] || null,
            pageInfo: NAV_PAGE_FOR_TAB[id] ? (modelPages[NAV_PAGE_FOR_TAB[id]] || null) : null,
            busy, workRunning: workInProgress,
            onSetTab: (id) => {
              if (id === tab) return
              setTab(id)
            },
            onActivate: activateModelVersion,
            onOpenConfig: () => openModelHome(),
            onNewVersion: (pageId) => openModelEditor(pageId, '', { startNew: true }),
            panelRef: shellRef,
            }))),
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
      h('div', { className: 'tw-nav-subbar' },
        h('div', { className: 'tw-nav-util-links' },
          utilityTabs.map(([id, label]) => h('button', {
            key: 'm-' + id,
            type: 'button',
            className: 'tw-nav-util-btn' + (tab === id ? ' is-active' : ''),
            'aria-current': tab === id ? 'page' : undefined,
            onClick: () => { if (id !== tab) setTab(id) },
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
        h('span', null, uiLang === 'en' ? 'Models' : '模型配置'))),
      h('div', { className: 'tw-nav-hint', title: navHint }, navHint)),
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
      tab === 'outputs' ? h('section', {
        style: {
          border: '1px solid ' + c.borderStrong, borderRadius: 12, background: c.layer1,
          boxShadow: '0 1px 3px rgba(0,0,0,0.07)', padding: 16,
        },
      },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 4 } },
        h('div', { style: { fontSize: 13, fontWeight: 600, color: c.text } },
          '视频库（' + pageInfo.total + '）'),
        h('div', { style: { flex: 1 } }),
        h('button', {
          type: 'button',
          onClick: () => run(async () => {
            await call('POST', '/reveal', { path: (state && state.videoDir) || engine.output })
          }),
          style: {
            padding: '5px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
            border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
          },
        }, '打开文件夹')),
      h('div', { style: { fontSize: 11.5, color: c.text2, marginBottom: 10, fontFamily: mono, wordBreak: 'break-all' } },
        state && state.videoDir ? '输出到 tela 安装文件夹下的 output\\video' : ''),
      h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 } },
        h('button', {
          type: 'button', disabled: pageSelected < 2,
          onClick: () => setMergeList(clips.filter((row) => selected[row.path]).map((row) => row.path)),
          style: {
            padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap', flex: '0 0 auto',
            cursor: pageSelected < 2 ? 'default' : 'pointer',
            opacity: pageSelected < 2 ? 0.55 : 1,
            border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
          },
        }, '合并所选'),
        h('button', {
          type: 'button', disabled: pageSelected === 0,
          onClick: () => askDelete(Object.keys(selected)),
          style: {
            padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap', flex: '0 0 auto',
            cursor: pageSelected === 0 ? 'default' : 'pointer',
            opacity: pageSelected === 0 ? 0.55 : 1,
            border: '1px solid ' + c.error, background: 'transparent', color: c.error,
          },
        }, '删除本页选中'),
        h('button', {
          type: 'button', disabled: pageSelected === 0,
          onClick: () => setSelected({}),
          style: {
            padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap', flex: '0 0 auto',
            cursor: pageSelected ? 'pointer' : 'default',
            opacity: pageSelected ? 1 : 0.55,
            border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
          },
        }, '取消选中'),
        h('div', {
          style: { marginLeft: 4, fontSize: 11.5, color: c.text2, whiteSpace: 'nowrap', flex: '0 0 auto' },
        }, '本页选中 ' + pageSelected + ' 条')),
      clips === null
        ? h('div', { style: { fontSize: 12, color: c.text2 } }, '读取中…')
        : clips.length
          ? h('div', null,
            h('div', { className: 'tw-lib-table' },
              h('div', { className: 'tw-lib-head' },
              h('span', { className: 'tw-lib-check' },
                h('input', {
                  type: 'checkbox',
                  checked: clips.length > 0 && clips.every((row) => selected[row.path]),
                  onChange: (event) => {
                    if (!event.target.checked) { setSelected({}); return }
                    const next = {}
                    for (const row of clips) next[row.path] = true
                    setSelected(next)
                  },
                })),
              h('span', null, '文件名'),
              h('span', { className: 'tw-lib-stat' }, '时长'),
              h('span', { className: 'tw-lib-stat' }, '分辨率'),
              h('span', { className: 'tw-lib-stat' }, '种子'),
              h('span', { className: 'tw-lib-stat' }, '大小'),
              h('span', { className: 'tw-lib-stat' }, '保存时间'),
              h('span', { className: 'tw-lib-stat' }, '操作')),
              clips.map((file) => h('div', {
                key: file.path,
                className: 'tw-lib-row',
              },
              h('span', { className: 'tw-lib-check' },
                h('input', {
                  type: 'checkbox',
                  checked: Boolean(selected[file.path]),
                  onChange: () => toggleSelected(file.path),
                })),
              h('span', {
                title: file.path,
                className: 'tw-lib-name',
                style: { fontFamily: mono },
              }, file.name),
              h('div', { className: 'tw-lib-stats' },
                h('span', { className: 'tw-lib-stat', style: { fontFamily: mono } },
                  file.probe && file.probe.duration ? file.probe.duration.toFixed(1) + 's' : '—'),
                h('span', { className: 'tw-lib-stat', style: { fontFamily: mono } },
                  file.probe && file.probe.width ? file.probe.width + '×' + file.probe.height : '—'),
                // Seed comes from the library index: it is what makes a clip
                // reproducible, so it belongs in the table.
                h('span', {
                  title: file.meta && file.meta.seed ? '种子 ' + file.meta.seed : '没有种子记录',
                  className: 'tw-lib-stat', style: { fontFamily: mono },
                }, file.meta && file.meta.seed ? file.meta.seed : '—'),
                h('span', { className: 'tw-lib-stat' },
                  (Math.round(file.bytes / 1024 / 102.4) / 10) + ' MB'),
                h('span', { className: 'tw-lib-stat', style: { fontSize: 11 } },
                  new Date(file.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }))),
              h('div', { className: 'tw-lib-actions' },
                h('button', {
                  type: 'button',
                  onClick: () => setPlaying({
                    name: file.name,
                    url: API + '/clip?path=' + encodeURIComponent(file.path),
                    saved: true,
                    path: file.path,
                  }),
                  style: {
                    padding: '6px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                    border: '1px solid ' + c.borderStrong, background: c.layer1, color: c.text,
                  },
                }, '播放'),
                h('button', {
                  type: 'button',
                  onClick: () => run(async () => { await call('POST', '/reveal', { path: file.path }) }),
                  style: {
                    padding: '6px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                    border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
                    whiteSpace: 'nowrap',
                  },
                }, '在文件夹中打开'),
                h('button', {
                  type: 'button',
                  onClick: () => continueFromFrame(file.path, 'fl'),
                  title: '提取这条视频的最后一帧，在首尾帧功能新建一个镜头并填成首帧',
                  style: {
                    padding: '5px 8px', borderRadius: 8, fontSize: 11.5, cursor: 'pointer',
                    border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
                    whiteSpace: 'nowrap',
                  },
                }, '续首尾帧'),
                h('button', {
                  type: 'button',
                  onClick: () => continueFromFrame(file.path, 'ref'),
                  title: '提取这条视频的最后一帧，在参考图页新建一个镜头并填成参考图 1',
                  style: {
                    padding: '5px 8px', borderRadius: 8, fontSize: 11.5, cursor: 'pointer',
                    border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
                    whiteSpace: 'nowrap',
                  },
                }, '续参考图'),
                h('button', {
                  type: 'button',
                  className: 'tw-lib-del',
                  onClick: () => askDelete([file.path]),
                  style: {
                    padding: '6px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                    border: '1px solid ' + c.error, background: 'transparent', color: c.error,
                    whiteSpace: 'nowrap',
                  },
                }, '删除'))))),
            pager)
          : h('div', { style: { fontSize: 12, color: c.text2 } },
            '视频库是空的。任务跑完后在「素材队列」里点「保存」，文件会出现在这里。')) : null,
  tab === 'images' ? imageLibraryView() : null,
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
    // Floating dropdown menu layer: direct child of .tw-shell, outside the
    // scrolled .tw-panel-root and outside .tw-nav-scroll's mask context.
    shellMenu ? h('div', { className: 'tw-shell-menu-layer' }, shellMenu.node) : null,
    // Toast / engine-starting stack anchored cleanly to .tw-shell.
    toast || engine.status === 'starting' ? h('div', {
      style: {
        position: 'absolute', top: 16, left: '50%',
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
    }, toast.text)) : null,
    ) : null,
    playing ? h(VideoModal, {
      key: playing.url,
      playing,
      onClose: () => setPlaying(null),
      onReveal: (target) => run(async () => { await call('POST', '/reveal', { path: target }) }),
    }) : null,
    remakeToolOverlay,
    presetForm ? h('div', {
      key: 'preset-modal',
      className: 'tw-panel-overlay',
      style: { background: 'rgba(0,0,0,0.55)', zIndex: 10000, display: 'grid', placeItems: 'center', padding: 18 },
      onClick: (event) => { if (event.target === event.currentTarget) closePresetForm() },
    },
    h('section', {
      className: 'tw-card tw-form',
      style: { padding: 18, display: 'grid', gap: 12, width: 'min(720px, 100%)', maxWidth: '100%', maxHeight: '100%', overflowY: 'auto', overflowX: 'hidden', boxSizing: 'border-box', alignContent: 'start', wordBreak: 'break-word' },
    },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
      h('div', { style: { fontSize: 14, fontWeight: 600 } }, '配置模型'),
      h('span', { style: { fontSize: 11.5, color: c.text2, fontFamily: mono, minWidth: 0, overflowWrap: 'anywhere' } },
        String(presetForm.file || '').split(/[\\/]/).pop()),
      h('div', { style: { flex: 1 } }),
      h('button', {
        type: 'button', onClick: closePresetForm, title: '关闭',
        style: { border: 'none', background: 'transparent', color: c.text2, fontSize: 15, cursor: 'pointer', padding: 4, lineHeight: 1 },
      }, '✕')),
    h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
      [['fl', '首尾帧'], ['ref', '参考图'], ['remake', '人物替换'], ['scene', '场景替换']].map(([id, label]) =>
        h('button', {
          key: id, type: 'button', onClick: () => openPresetForm(id),
          style: {
            padding: '6px 14px', borderRadius: 8, fontSize: 12.5, cursor: 'pointer',
            border: '1px solid ' + (presetForm.target === id ? c.brand : c.border),
            background: presetForm.target === id ? c.layer2 : 'transparent',
            fontWeight: presetForm.target === id ? 600 : 400,
            color: c.text,
          },
        }, label))),
    (() => {
      const det = state && state.engine && state.engine.detected
      const eff = det && det.effective
      if (!det || !det.exe || !eff || eff.mainModels !== 0) return null
      return h('div', {
        style: {
          padding: '8px 10px', borderRadius: 8, fontSize: 11.5, lineHeight: 1.7, color: c.text2,
          border: '1px solid color-mix(in srgb, ' + c.warn + ' 40%, transparent)',
          background: 'color-mix(in srgb, ' + c.warn + ' 8%, transparent)',
        },
      },
      h('div', { style: { color: c.warn, fontWeight: 600 } }, '还没有模型'),
      h('div', null, 'tela 本身不带模型。至少需要：'),
      h('div', null, '· 主模型（首尾帧或参考图）'),
      h('div', null, '· 文本编码器'),
      h('div', null, '· 视频 / 音频 VAE'),
      h('div', null, '下载后放到 tela 安装文件夹下的 model 里；或填好 ComfyUI 模型目录后自动使用那边的模型。'),
      h('div', null, '放好以后关闭这个窗口，点「重新扫描」。'))
    })(),
    (() => {
      const det = state && state.engine && state.engine.detected
      const missing2 = det && det.effective && Array.isArray(det.effective.missing) ? det.effective.missing : []
      if (!missing2.includes('vae')) return null
      return h('div', {
        style: {
          padding: '8px 10px', borderRadius: 8, fontSize: 11.5, lineHeight: 1.7, color: c.text2,
          border: '1px solid color-mix(in srgb, ' + c.warn + ' 40%, transparent)',
          background: 'color-mix(in srgb, ' + c.warn + ' 8%, transparent)',
        },
      },
      h('div', null,
        '需要 MiniMax H3 的视频 VAE 和音频 VAE：',
        h('br', null),
        '· 视频 VAE：如 minimax_h3_video_vae_int8_convrot.safetensors（或 minimax_h3_video_vae_fp16.safetensors）',
        h('br', null),
        '· 音频 VAE：如 minimax_h3_audio_vae_fp32.safetensors',
        h('br', null),
        '放到当前模型目录下的 vae 里（默认是 tela 安装文件夹下的 model\\vae；直接放进去，不要放子文件夹）。',
        h('br', null),
        'ComfyUI 用户：打开 ComfyUI 的 vae 文件夹，把里面的 minimax_h3_video_vae_*.safetensors 和 minimax_h3_audio_vae_fp32.safetensors 复制到当前模型目录下的 vae 里（默认是 tela 安装文件夹下的 model\\vae）。',
        h('br', null),
        '注意：不要设置错了路径——ComfyUI 的 models 文件夹请填到「ComfyUI 模型目录」，「模型目录」留空（只有模型放在别处才填）；VAE 要平铺放在当前模型目录的 vae 里。',
        h('br', null),
        '放完以后关闭这个窗口，点「重新扫描」。'))
    })(),
    (() => {
      const det = state && state.engine && state.engine.detected
      const enc = det && det.textEncoder
      const miss = det && det.effective && Array.isArray(det.effective.missing)
        && det.effective.missing.includes('text_encoders')
      if (!miss || (enc && enc.exists)) return null
      return h('div', {
        style: {
          padding: '8px 10px', borderRadius: 8, fontSize: 11.5, lineHeight: 1.7, color: c.text2,
          border: '1px solid color-mix(in srgb, ' + c.warn + ' 40%, transparent)',
          background: 'color-mix(in srgb, ' + c.warn + ' 8%, transparent)',
        },
      },
      h('div', { style: { color: c.warn, fontWeight: 600 } }, '还缺少文本编码器'),
      h('div', null, '需要 MiniMax H3 的文本编码器：'),
      h('div', null, '· INT8 主模型：qwen3vl_32b_minimax_h3_int8_convrot.safetensors（约 27 GB）'),
      h('div', null, '· INT4 主模型：qwen3vl_32b_minimax_h3_int4.safetensors（约 14.7 GB）'),
      h('div', null, '放到 tela 安装文件夹下的 model\\text_encoders 里。'),
      h('div', null, 'ComfyUI 用户填好 ComfyUI 模型目录后会自动使用那边的，不用下载；找不到的话，也可以把文本编码器文件复制到 tela 安装文件夹下的 model\\text_encoders 里。'),
      h('div', null, '放好以后关闭这个窗口，点「重新扫描」。'))
    })(),
    field('模型文件',
      h('select', {
        className: 'tw-select',
        value: presetForm.checkpoint,
        onChange: (event) => setPresetForm(Object.assign({}, presetForm, { checkpoint: event.target.value, dirty: true })),
      },
      (() => {
        const rows = presetForm.models.slice()
        if (presetForm.checkpoint && !rows.some((row) => row.path.toLowerCase() === String(presetForm.checkpoint).toLowerCase() || row.name.toLowerCase() === String(presetForm.checkpoint).toLowerCase())) {
          rows.unshift({ name: String(presetForm.checkpoint), path: presetForm.checkpoint, root: 'x', missing: true })
        }
        return rows.map((row) => h('option', { key: row.path, value: row.path },
          row.name + (row.looksLike === false ? '（可能不是这个功能的模型）' : '') + (row.missing ? '（当前正在用）' : '')))
      })())),
    h('div', { style: { fontSize: 11, color: c.text2 } },
      '模型来自 tela 的模型目录和（设置了的话）ComfyUI 的模型目录；找不到就手动填路径。'),
    field('手动选择模型文件',
      h('div', { style: { display: 'flex', gap: 8 } },
        h('input', {
          value: presetForm.manualPath || '', readOnly: true, placeholder: '还没选择（列表里能找到就不用选）',
          title: presetForm.manualPath || '',
          style: { flex: 1, minWidth: 0, padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text, fontFamily: mono,
            background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none' },
        }),
        h('button', {
          type: 'button', className: 'tw-btn tw-ghost',
          onClick: () => run(async () => {
            const out = await call('POST', '/pick-file', { kind: 'safetensors' })
            if (out && out.path) {
              setPresetForm((prev) => prev && Object.assign({}, prev, { manualPath: out.path, dirty: true }))
            } else if (out && out.error) {
              flash(out.error, c.error)
            }
          }),
          style: { padding: '7px 14px', borderRadius: 8, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', color: c.text },
        }, '选择文件…'))),
    presetForm.fixed
      ? h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.7, padding: '8px 10px', borderRadius: 8, background: c.layer2 } },
          '人物替换 / 场景替换只需要选模型，其他参数（采样、步数、音频等）都是官方固定值，不需要改。')
      : h('div', { style: { display: 'grid', gap: 10 } },
          h('div', { className: 'tw-preset-grid' },
            field('LoRA',
              h('select', {
                className: 'tw-select',
                value: presetForm.lora,
                onChange: (event) => setPresetForm(Object.assign({}, presetForm, { lora: event.target.value, dirty: true })),
              }, [h('option', { key: 'none', value: 'none' }, '暂不配置（速度会很慢）')].concat(
                presetForm.loras.map((row) => h('option', { key: row.path, value: row.path }, row.name))))),
            field('强度', h('input', {
              value: presetForm.loraStrength, inputMode: 'decimal',
              onChange: (event) => setPresetForm(Object.assign({}, presetForm, { loraStrength: event.target.value, dirty: true })),
              style: { width: '100%', boxSizing: 'border-box', padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text,
                background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none' },
            }))),
          h('div', { className: 'tw-preset-grid' },
            field('采样方式',
              h('select', {
                className: 'tw-select',
                value: presetForm.sampler,
                onChange: (event) => setPresetForm(Object.assign({}, presetForm, { sampler: event.target.value, dirty: true })),
              }, ['', 'euler', 'lcm', 'piflow', 'res_multistep', 'res_2s', 'er_sde', 'dpmpp_2m'].map((name) =>
                h('option', { key: name, value: name }, name || '默认')))),
            field('cfg（一般不用改）', h('input', {
              value: presetForm.cfg, inputMode: 'decimal', placeholder: '默认',
              onChange: (event) => setPresetForm(Object.assign({}, presetForm, { cfg: event.target.value, dirty: true })),
              style: { width: '100%', boxSizing: 'border-box', padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text,
                background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none' },
            }))),
          field('采样步数表（默认用 pika 版 H3 的 6 步采样，留空用默认；要改必须递减并以 0 结尾）', h('input', {
            value: presetForm.knots, placeholder: '1.0,0.972...,0.0',
            onChange: (event) => setPresetForm(Object.assign({}, presetForm, { knots: event.target.value, dirty: true })),
            style: { padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text,
              background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none' },
          })),
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, color: c.text2, cursor: 'pointer' } },
            h('input', {
              type: 'checkbox', checked: Boolean(presetForm.spark),
              onChange: (event) => setPresetForm(Object.assign({}, presetForm, { spark: event.target.checked, dirty: true })),
            }),
            '加速开关（spark）')),
    h('div', { style: { display: 'grid', gap: 5, fontSize: 12, color: c.text2 } },
      h('span', { style: { color: c.text, fontWeight: 600 } }, '文本编码器'),
      h('div', { style: { display: 'flex', gap: 8 } },
        h('input', {
          value: presetTextEncoder,
          placeholder: '留空 = 自动在模型目录和 ComfyUI 的 text_encoders 里查找',
          onChange: (event) => setPresetTextEncoder(event.target.value),
          style: {
            flex: 1, minWidth: 0, padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text,
            fontFamily: mono, background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none',
          },
        }),
        h('button', {
          type: 'button', className: 'tw-btn tw-ghost',
          onClick: () => run(async () => {
            const out = await call('POST', '/pick-file', { kind: 'safetensors' })
            if (out && out.path) setPresetTextEncoder(out.path)
            else if (out && out.error) flash(out.error, c.error)
          }),
          style: { padding: '7px 14px', borderRadius: 8, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', color: c.text },
        }, '选择文件…')),
      h('span', { style: { fontSize: 11, color: c.text2 } },
        '整个工作台共用。保存后会自动重新扫描；启动或重启引擎后生效。')),
    presetForm.error ? h('div', { style: { fontSize: 11.5, color: c.error } }, presetForm.error) : null,
    h('div', { style: { display: 'flex', gap: 10, justifyContent: 'flex-end', borderTop: '1px solid ' + c.border, paddingTop: 12, paddingBottom: 2, position: 'sticky', bottom: 0, background: c.layer1, zIndex: 2, marginTop: 2 } },
      button('取消', closePresetForm, { disabled: presetForm.saving }),
      button('保存', savePresetForm, { primary: true, disabled: presetForm.saving || !(Boolean(presetForm.checkpoint || String(presetForm.manualPath || '').trim()) || Object.values(presetDrafts.current).some((d) => d && d.dirty && d.target !== presetForm.target && (d.checkpoint || String(d.manualPath || '').trim()))) })))) : null,
    settingsForm ? (() => {
      const st = (zh, en) => (uiLang === 'en' ? en : zh)
      const opts = settingsForm.engineOptions || DEFAULT_ENGINE_OPTS
      const setField = (key, value) => setSettingsForm((prev) => prev && Object.assign({}, prev, { [key]: value, extraArgsWarnings: [], error: '' }))
      const setOpt = (key, value) => setSettingsForm((prev) => prev && Object.assign({}, prev, {
        engineOptions: Object.assign({}, prev.engineOptions || DEFAULT_ENGINE_OPTS, { [key]: value }),
        extraArgsWarnings: [],
        error: '',
      }))
      const pickDir = (key) => run(async () => {
        const out = await call('POST', '/pick-file', { kind: 'folder' })
        if (out && out.path) setField(key, out.path)
      })
      const vramTotal = state && state.sys && state.sys.vramTotalMB ? state.sys.vramTotalMB / 1024 : 0
      const vramSteps = [3, 4, 6, 8, 12, 16, 24, 32, 40, 48, 64, 80]
      const savedVramMatch = /^(\d+)gb$/i.exec(settingsForm.vramBudget || '')
      const savedVramNum = savedVramMatch ? Number(savedVramMatch[1]) : 0
      const usableVram = (() => {
        const base = vramTotal ? vramSteps.filter((size) => size < vramTotal + 0.5) : vramSteps.slice()
        if (savedVramNum && !base.includes(savedVramNum)) base.push(savedVramNum)
        return base.sort((a, b) => a - b)
      })()
      const liveExtraWarnings = (() => {
        const raw = String(opts.extraArgs || '').trim()
        if (!raw) return []
        // Strip quoted strings before matching flag tokens to avoid false positives inside values.
        const unquoted = raw.replace(/"(?:\\.|[^"\\])*"|'(?:[^']*)'/g, '""')
        const list = []
        const forbidden = ['--preset', '--listen', '--port', '--models', '--checkpoint', '--api-key', '--api-key-file', '--request', '-i', '--input', '-o', '--output']
        for (const f of forbidden) {
          if (new RegExp('(?:^|\\s)' + f.replace(/-/g, '\\-') + '(?:=|\\s|$)').test(unquoted)) {
            list.push(st(`参数 ${f} 由工作台托管，保存时会被拒绝`, `Flag ${f} is managed by the workbench and will be rejected on save`))
          }
        }
        const conflictPairs = [
          ['--vram-budget', settingsForm.vramBudget && settingsForm.vramBudget !== 'auto', st('显存上限', 'VRAM budget')],
          ['--gpu-limit', Number(settingsForm.gpuLimit) < 100, st('GPU 上限', 'GPU limit')],
          ['--ram-budget', Boolean(opts.ramBudget), st('内存上限', 'RAM budget')],
          ['--qkv-chunk', Boolean(opts.qkvChunk), st('QKV 分块', 'QKV chunk')],
          ['--preload-codecs', Boolean(opts.preloadCodecs), st('编解码器预加载', 'Preload codecs')],
          ['--refiner-residency', Boolean(opts.refinerResidency), st('Refiner 驻留', 'Refiner residency')],
          ['--cuda-graph', Boolean(opts.cudaGraph), 'CUDA Graph'],
          ['--strict-fastpath', Boolean(opts.strictFastpath), st('严格快路径', 'Strict fastpath')],
          ['--swiglu-quant', Boolean(opts.swigluQuant), st('SwiGLU 量化', 'SwiGLU quant')],
          ['--spark-reblock-reuse', Boolean(opts.sparkReblockReuse), st('Spark 块复用', 'Spark reblock reuse')],
          ['--video-codec', Boolean(opts.videoCodec), st('视频编码器', 'Video codec')],
          ['--crf', opts.crf !== '' && opts.crf !== undefined, 'CRF'],
          ['--pix-fmt', Boolean(opts.pixFmt), st('像素格式', 'Pixel format')],
          ['--video-preset', Boolean(opts.videoPreset), st('编码预设', 'Video preset')],
          ['--metadata', Boolean(opts.metadata), st('元数据', 'Metadata')],
        ]
        for (const [flag, active, label] of conflictPairs) {
          if (active && new RegExp('(?:^|\\s)' + flag.replace(/-/g, '\\-') + '(?:=|\\s|$)').test(unquoted)) {
            list.push(st(`${flag} 与上方「${label}」重复，额外参数排在后面可能覆盖前者`,
              `${flag} duplicates "${label}" above; extraArgs are appended later and may override it`))
          }
        }
        const quantMatches = unquoted.match(/(?:^|\s)--quant(?:=|\s+)([a-z0-9-]+)=/gi) || []
        const quantActive = {
          text: true,
          dit: Boolean(opts.quantDit),
          attn: Boolean(opts.quantAttn),
          'attn-dense': Boolean(opts.quantAttnDense),
          'attn-sparse': Boolean(opts.quantAttnSparse),
          'vae-video-enc': Boolean(opts.quantVaeVideoEnc),
          'vae-video-dec': Boolean(opts.quantVaeVideoDec),
        }
        for (const m of quantMatches) {
          const partMatch = /([a-z0-9-]+)=$/i.exec(m)
          const part = partMatch ? partMatch[1].toLowerCase() : ''
          if (quantActive[part]) {
            list.push(st(`--quant ${part}=... 与上方量化设置重复，额外参数排在后面可能覆盖前者`,
              `--quant ${part}=... duplicates the quantization override above and may override it`))
          }
        }
        return list
      })()
      const sField = (label, control, hint) => rawH('label', { className: 'tw-settings-field' },
        rawH('span', { className: 'tw-settings-field-label' }, label),
        control,
        hint ? rawH('span', { style: { fontSize: 11, color: c.text2, lineHeight: 1.5 } }, hint) : null)
      const optSelect = (key, options, fallbackLabel) => rawH('select', {
        className: 'tw-cfg-select',
        value: opts[key] || '',
        disabled: settingsForm.saving,
        onChange: (event) => setOpt(key, event.target.value),
      }, options.map(([val, lbl]) => rawH('option', { key: val || '__default', value: val }, lbl || fallbackLabel)))

      return rawH('div', {
        key: 'settings-modal',
        className: 'tw-panel-overlay',
        style: { background: 'rgba(0,0,0,0.55)', zIndex: 10000, display: 'grid', placeItems: 'center', padding: 18 },
        onClick: (event) => { if (event.target === event.currentTarget) setSettingsForm(null) },
      },
      rawH('section', {
        className: 'tw-card tw-form tw-settings-modal',
        role: 'dialog',
        'aria-modal': true,
        'aria-label': st('引擎设置', 'Engine Settings'),
      },
      rawH('div', { className: 'tw-settings-modal-head' },
        rawH('div', { style: { fontSize: 15, fontWeight: 500, color: c.text } }, st('引擎设置', 'Engine Settings')),
        rawH('div', { style: { flex: 1 } }),
        rawH('button', {
          type: 'button', onClick: () => setSettingsForm(null), title: st('关闭', 'Close'), 'aria-label': st('关闭', 'Close'),
          style: { border: 'none', background: 'transparent', color: c.text2, fontSize: 15, cursor: 'pointer', padding: 4, lineHeight: 1 },
        }, '✕')),
      rawH('div', { className: 'tw-settings-modal-body' },
      rawH('div', { className: 'tw-settings-note' },
        st('所有改动统一在点击「保存」后写入配置；「取消」会丢弃本次修改。标记「重启生效」的项目将在下次启动引擎时生效。界面显示偏好请点击顶栏的「工作台设置」。',
          'All changes are persisted only when you click Save; Cancel discards edits. Items marked "restart required" apply on the next engine start. For UI preferences, open Workbench Settings in the header.')),

      // Section 1: Paths, port, idle policy
      rawH('div', { className: 'tw-settings-section', style: { borderTop: 'none', paddingTop: 0 } },
        rawH('div', { className: 'tw-settings-section-head' },
          rawH('div', { className: 'tw-settings-section-title' }, st('路径、端口与闲置策略', 'Paths, port & idle policy')),
          rawH('div', { className: 'tw-settings-section-hint' }, st('路径与端口重启生效', 'Paths & port apply on restart'))),
        rawH('div', { className: 'tw-settings-field' },
          rawH('span', { className: 'tw-settings-field-label' }, 'tela.exe'),
          rawH('div', { style: { display: 'flex', gap: 8 } },
            rawH('input', {
              className: 'tw-settings-input',
              style: { fontFamily: mono, flex: 1 },
              value: settingsForm.exe || '',
              placeholder: st('留空 = 自动查找 tela.exe', 'Leave blank to auto-detect tela.exe'),
              onChange: (event) => setField('exe', event.target.value),
            }),
            rawH('button', {
              type: 'button', className: 'tw-btn tw-ghost',
              onClick: () => run(async () => {
                const out = await call('POST', '/pick-file', { kind: 'all' })
                if (out && out.path) setField('exe', out.path)
              }),
              style: { padding: '7px 14px', borderRadius: 8, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', color: c.text },
            }, st('选择文件…', 'Browse…')))),
        rawH('div', { className: 'tw-settings-row' },
          rawH('div', { className: 'tw-settings-field' },
            rawH('span', { className: 'tw-settings-field-label' }, st('Tela 模型目录（TELA_MODELS）', 'Tela models dir (TELA_MODELS)')),
            rawH('div', { style: { display: 'flex', gap: 6 } },
              rawH('input', {
                className: 'tw-settings-input',
                style: { fontFamily: mono, flex: 1 },
                value: settingsForm.modelsDir || '',
                placeholder: st('留空 = 自动探测', 'Leave blank to auto-detect'),
                onChange: (event) => setField('modelsDir', event.target.value),
              }),
              rawH('button', {
                type: 'button', className: 'tw-btn tw-ghost', onClick: () => pickDir('modelsDir'),
                style: { padding: '6px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', color: c.text },
              }, st('选择…', 'Pick…')))),
          rawH('div', { className: 'tw-settings-field' },
            rawH('span', { className: 'tw-settings-field-label' }, st('ComfyUI 模型目录（COMFYUI_MODELS）', 'ComfyUI models dir (COMFYUI_MODELS)')),
            rawH('div', { style: { display: 'flex', gap: 6 } },
              rawH('input', {
                className: 'tw-settings-input',
                style: { fontFamily: mono, flex: 1 },
                value: settingsForm.comfyDir || '',
                placeholder: st('可选；与「模型配置」扫描栏同步', 'Optional; synced with Model Config scan bar'),
                onChange: (event) => setField('comfyDir', event.target.value),
              }),
              rawH('button', {
                type: 'button', className: 'tw-btn tw-ghost', onClick: () => pickDir('comfyDir'),
                style: { padding: '6px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', color: c.text },
              }, st('选择…', 'Pick…'))))),
        rawH('div', { className: 'tw-settings-row' },
          sField(
            st('监听端口（--listen）', 'Listen port (--listen)'),
            rawH('input', {
              className: 'tw-settings-input', inputMode: 'numeric', style: { fontFamily: mono },
              value: settingsForm.port,
              placeholder: '8765',
              onChange: (event) => setField('port', event.target.value),
            }),
            settingsForm.engineRunning && Number(settingsForm.port) !== Number(settingsForm.activePort)
              ? st(`当前运行在 ${settingsForm.activePort}；新端口将在重启引擎后生效`, `Currently running on ${settingsForm.activePort}; new port applies after restart`)
              : st('范围 1024–65535，默认 8765', 'Range 1024–65535, default 8765')),
          rawH('div', { className: 'tw-settings-row', style: { gap: 8 } },
            sField(st('闲置释放显存（分）', 'Idle free VRAM (min)'), rawH('input', {
              className: 'tw-settings-input', inputMode: 'numeric',
              value: settingsForm.idleFreeMin,
              placeholder: '10',
              onChange: (event) => setField('idleFreeMin', event.target.value),
            }), st('0 = 关闭', '0 = off')),
            sField(st('闲置停止引擎（分）', 'Idle stop engine (min)'), rawH('input', {
              className: 'tw-settings-input', inputMode: 'numeric',
              value: settingsForm.idleStopMin,
              placeholder: '60',
              onChange: (event) => setField('idleStopMin', event.target.value),
            }), st('0 = 关闭', '0 = off'))))),

      // Section 2: Resources & acceleration
      rawH('div', { className: 'tw-settings-section' },
        rawH('div', { className: 'tw-settings-section-head' },
          rawH('div', { className: 'tw-settings-section-title' }, st('显存、算力与加速（重启生效）', 'VRAM, compute & acceleration (restart required)')),
          rawH('div', { className: 'tw-settings-section-hint' }, st('超分同样应用显存与 GPU 上限', 'VRAM & GPU caps also apply to upscaling'))),
        rawH('div', { className: 'tw-settings-row' },
          sField(st('显存上限（--vram-budget）', 'VRAM budget (--vram-budget)'), rawH('select', {
            className: 'tw-cfg-select',
            value: settingsForm.vramBudget || 'auto',
            disabled: settingsForm.saving,
            onChange: (event) => setField('vramBudget', event.target.value),
          }, [rawH('option', { key: 'auto', value: 'auto' }, st('自动', 'Auto'))].concat(
            usableVram.map((size) => rawH('option', { key: size, value: size + 'gb' }, size + ' GB'))))),
          sField(st('GPU 上限（--gpu-limit）', 'GPU limit (--gpu-limit)'), rawH('select', {
            className: 'tw-cfg-select',
            value: String(settingsForm.gpuLimit ?? 100),
            disabled: settingsForm.saving,
            onChange: (event) => setField('gpuLimit', event.target.value),
          }, [[100, '100%'], [80, '80%'], [60, '60%'], [40, '40%']].map(([v, l]) => rawH('option', { key: v, value: String(v) }, l)))),
          sField(st('内存上限（--ram-budget）', 'RAM budget (--ram-budget)'), rawH('input', {
            className: 'tw-settings-input', value: opts.ramBudget || '',
            placeholder: st('默认（如 auto / 16gb / 8192mb）', 'Default (e.g. auto / 16gb / 8192mb)'),
            onChange: (event) => setOpt('ramBudget', event.target.value),
          })),
          sField(st('QKV 分块（--qkv-chunk）', 'QKV chunk (--qkv-chunk)'), rawH('input', {
            className: 'tw-settings-input', value: opts.qkvChunk || '',
            placeholder: st('默认（auto / off / 正整数）', 'Default (auto / off / positive int)'),
            onChange: (event) => setOpt('qkvChunk', event.target.value),
          })),
          sField(st('编解码器预加载（--preload-codecs）', 'Preload codecs (--preload-codecs)'),
            optSelect('preloadCodecs', [['', st('默认（不传）', 'Default (omit)')], ['on', 'on'], ['off', 'off']])),
          sField(st('Refiner 驻留（--refiner-residency）', 'Refiner residency (--refiner-residency)'),
            optSelect('refinerResidency', [['', st('默认（不传）', 'Default (omit)')], ['auto', 'auto'], ['host', st('host（约 1.5 GB 内存）', 'host (~1.5 GB RAM)')]])),
          sField('CUDA Graph (--cuda-graph)',
            optSelect('cudaGraph', [['', st('默认（不传）', 'Default (omit)')], ['auto', 'auto'], ['on', 'on'], ['off', 'off']])),
          sField(st('严格快路径（--strict-fastpath）', 'Strict fastpath (--strict-fastpath)'),
            optSelect('strictFastpath', [['', st('默认（不传）', 'Default (omit)')], ['on', 'on'], ['off', 'off']])),
          sField(st('SwiGLU 量化（--swiglu-quant）', 'SwiGLU quant (--swiglu-quant)'),
            optSelect('swigluQuant', [['', st('默认（不传）', 'Default (omit)')], ['on', 'on'], ['off', 'off']])),
          sField(st('Spark 块复用（--spark-reblock-reuse）', 'Spark reblock reuse (--spark-reblock-reuse)'),
            optSelect('sparkReblockReuse', [['', st('默认（不传）', 'Default (omit)')], ['on', 'on'], ['off', 'off']])))),

      // Section 3: Encoding & output
      rawH('div', { className: 'tw-settings-section' },
        rawH('div', { className: 'tw-settings-section-head' },
          rawH('div', { className: 'tw-settings-section-title' }, st('编码与输出', 'Encoding & output')),
          rawH('div', { className: 'tw-settings-section-hint' }, st('视频参数重启生效；图片默认格式立即生效', 'Video options apply on restart; image format applies immediately'))),
        rawH('div', { className: 'tw-settings-row' },
          sField(st('视频编码器（--video-codec）', 'Video codec (--video-codec)'),
            optSelect('videoCodec', [['', st('默认（libx264）', 'Default (libx264)')], ['libx264', 'libx264'], ['h264_nvenc', 'h264_nvenc'], ['auto', 'auto']])),
          sField(st('CRF 画质（--crf）', 'CRF quality (--crf)'), rawH('input', {
            className: 'tw-settings-input', inputMode: 'numeric', value: opts.crf || '',
            placeholder: st('默认 16（0–51，越小越清晰）', 'Default 16 (0–51, lower is sharper)'),
            onChange: (event) => setOpt('crf', event.target.value),
          })),
          sField(st('像素格式（--pix-fmt）', 'Pixel format (--pix-fmt)'),
            optSelect('pixFmt', [['', st('默认（yuv420p）', 'Default (yuv420p)')], ['yuv420p', 'yuv420p'], ['yuv444p', 'yuv444p']])),
          sField(st('编码预设（--video-preset）', 'Video preset (--video-preset)'), rawH('input', {
            className: 'tw-settings-input', value: opts.videoPreset || '',
            placeholder: st('例如 fast / medium / slow / p4', 'e.g. fast / medium / slow / p4'),
            onChange: (event) => setOpt('videoPreset', event.target.value),
          })),
          sField(st('元数据写入（--metadata）', 'Metadata (--metadata)'),
            optSelect('metadata', [['', st('默认（不传）', 'Default (omit)')], ['embed', 'embed'], ['sidecar', 'sidecar'], ['none', 'none']])),
          sField(st('图片默认输出格式（output_format）', 'Default image format (output_format)'),
            optSelect('imageOutputFormat', [['png', 'PNG'], ['jpeg', 'JPEG'], ['webp', 'WebP']])))),

      // Section 4: Quant overrides (collapsible)
      rawH('details', { className: 'tw-cfg-disclosure' },
        rawH('summary', null, st('量化覆盖（--quant，重启生效）', 'Quantization overrides (--quant, restart required)')),
        rawH('div', { className: 'tw-cfg-disclosure-body' },
          rawH('div', { className: 'tw-settings-row' },
            sField('text', optSelect('quantText', ['auto', 'int8', 'int4', 'w4a8', 'w4a16', 'nvfp4', 'nvfp4a8', 'bf16'].map((v) => [v, v]))),
            sField('dit', optSelect('quantDit', [['', st('自动（推荐）', 'Auto (recommended)')]].concat(['bf16', 'int8', 'w4a4', 'w4a8', 'nvfp4', 'nvfp4a8'].map((v) => [v, v])))),
            sField('attn', optSelect('quantAttn', [['', st('默认', 'Default')]].concat(['fp4', 'fp8', 'int8'].map((v) => [v, v])))),
            sField('attn-dense', optSelect('quantAttnDense', [['', st('默认', 'Default')]].concat(['f16', 'fp4', 'fp8', 'int8'].map((v) => [v, v])))),
            sField('attn-sparse', optSelect('quantAttnSparse', [['', st('默认', 'Default')]].concat(['fp4', 'fp8', 'int8'].map((v) => [v, v])))),
            sField('vae-video-enc', optSelect('quantVaeVideoEnc', [['', st('默认', 'Default')]].concat(['int8', 'fp16'].map((v) => [v, v])))),
            sField('vae-video-dec', optSelect('quantVaeVideoDec', [['', st('自动按文件名推断', 'Auto-infer from filename')]].concat(['int8', 'int8:bf16', 'int4', 'fp16'].map((v) => [v, v]))))))),

      // Section 5: Extra native CLI flags passthrough (collapsible)
      rawH('details', { className: 'tw-cfg-disclosure', open: Boolean(opts.extraArgs || (settingsForm.extraArgsWarnings && settingsForm.extraArgsWarnings.length)) },
        rawH('summary', null, st('高级：额外原生启动参数透传（重启生效）', 'Advanced: extra native CLI flags (restart required)')),
        rawH('div', { className: 'tw-cfg-disclosure-body' },
          rawH('textarea', {
            className: 'tw-settings-textarea',
            style: { fontFamily: mono },
            value: opts.extraArgs || '',
            disabled: settingsForm.saving,
            placeholder: st('例如：--preview off --ref-cache auto', 'e.g. --preview off --ref-cache auto'),
            onChange: (event) => setOpt('extraArgs', event.target.value),
          }),
          rawH('div', { style: { fontSize: 11, color: c.text2, lineHeight: 1.55 } },
            st('仅允许白名单内的 Tela 原生参数（支持 --quant、--spectral、--step-cache、--guidance、--slg、--window-*、--ref-*、--preview、--offline 等）；--preset、--listen、--port、--models、--checkpoint、--api-key 等受管参数会被拦截。直接以参数数组传给进程，不经过 shell。',
              'Only allowlisted Tela native flags are accepted (--quant, --spectral, --step-cache, --guidance, --slg, --window-*, --ref-*, --preview, --offline, etc.). Managed flags like --preset, --listen, --port, --models, --checkpoint, --api-key are blocked. Passed as an argv array without a shell.')),
          (liveExtraWarnings.length || (settingsForm.extraArgsWarnings && settingsForm.extraArgsWarnings.length))
            ? rawH('div', { className: 'tw-settings-warn' },
                Array.from(new Set(liveExtraWarnings.concat(settingsForm.extraArgsWarnings || []))).map((w, i) => rawH('div', { key: i }, '· ' + w)))
            : null)),

      settingsForm.error ? rawH('div', { style: { fontSize: 12, color: c.error, lineHeight: 1.5 } }, settingsForm.error) : null),
      rawH('div', { className: 'tw-settings-modal-foot' },
        button(st('取消', 'Cancel'), () => setSettingsForm(null), { disabled: settingsForm.saving }),
        button(settingsForm.saving ? st('保存中…', 'Saving…') : st('保存', 'Save'), saveSettings, { primary: true, disabled: settingsForm.saving }))))
    })() : null,
    workbenchSettingsOpen ? (() => {
      const wt = (zh, en) => (uiLang === 'en' ? en : zh)
      const autoSaveOn = Boolean(state && state.autoSave)
      const imgToolsInfo = state && state.imageTools ? state.imageTools : null
      const imgToolsEnabled = Boolean(imgToolsInfo && imgToolsInfo.enabled)
      const imgToolsBusy = Boolean(imgToolsInfo && imgToolsInfo.busy)
      const switchRow = (title, desc, checked, ariaLabel, onToggle, disabled) => rawH('div', { className: 'tw-entry-setting' },
        rawH('div', { className: 'tw-entry-setting-text' },
          rawH('div', { className: 'tw-entry-setting-title' }, title),
          rawH('div', { className: 'tw-entry-setting-desc' }, desc)),
        rawH('button', {
          type: 'button',
          role: 'switch',
          'aria-checked': checked,
          'aria-label': ariaLabel,
          disabled: Boolean(disabled),
          className: 'tw-switch' + (checked ? ' is-on' : ''),
          style: disabled ? { opacity: 0.55, cursor: 'default' } : undefined,
          onClick: onToggle,
        }, rawH('span', { className: 'tw-switch-thumb', 'aria-hidden': true })))
      return rawH('div', {
        key: 'workbench-settings-modal',
        className: 'tw-panel-overlay',
        style: { background: 'rgba(0,0,0,0.55)', zIndex: 10000, display: 'grid', placeItems: 'center', padding: 18 },
        onClick: (event) => { if (event.target === event.currentTarget) setWorkbenchSettingsOpen(false) },
      },
      rawH('section', {
        className: 'tw-card tw-form',
        role: 'dialog',
        'aria-modal': true,
        'aria-label': wt('工作台设置', 'Workbench Settings'),
        style: { padding: 18, display: 'grid', gap: 12, width: 'min(580px, 100%)', maxWidth: '100%', maxHeight: '100%', overflowY: 'auto', overflowX: 'hidden', boxSizing: 'border-box', alignContent: 'start', wordBreak: 'break-word' },
      },
      rawH('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
        rawH('div', { style: { fontSize: 15, fontWeight: 500, color: c.text } }, wt('工作台设置', 'Workbench Settings')),
        rawH('div', { style: { flex: 1 } }),
        rawH('button', {
          type: 'button', onClick: () => setWorkbenchSettingsOpen(false), title: wt('关闭', 'Close'), 'aria-label': wt('关闭', 'Close'),
          style: { border: 'none', background: 'transparent', color: c.text2, fontSize: 15, cursor: 'pointer', padding: 4, lineHeight: 1 },
        }, '✕')),
      rawH('div', { className: 'tw-settings-note' },
        wt('以下均为工作台界面与插件偏好，修改后立即生效；引擎路径、端口、显存/GPU、量化、编码及 Tela 原生参数请在引擎栏右侧的「引擎设置」中修改。',
          'These workbench UI and plugin preferences take effect immediately. For engine paths, port, VRAM/GPU limits, quantization, encoding, and native Tela flags, open Engine Settings in the engine bar.')),
      rawH(HeaderEntrySetting),
      rawH('div', { className: 'tw-entry-setting' },
        rawH('div', { className: 'tw-entry-setting-text' },
          rawH('div', { className: 'tw-entry-setting-title' }, wt('界面语言 / Language', 'Interface language / 界面语言')),
          rawH('div', { className: 'tw-entry-setting-desc' }, wt('仅切换 Tela 工作台语言，不影响 DSH 宿主界面。', 'Only switches Tela Workbench language without changing DSH itself.'))),
        rawH('div', { style: { display: 'inline-flex', gap: 6, flex: '0 0 auto' } },
          button('中文', () => setUiLang('zh'), {
            primary: uiLang === 'zh',
            style: { padding: '5px 12px', fontSize: 12 },
          }),
          button('English', () => setUiLang('en'), {
            primary: uiLang === 'en',
            style: { padding: '5px 12px', fontSize: 12 },
          }))),
      switchRow(
        wt('默认自动保存生成结果', 'Auto-save generated outputs'),
        wt('视频任务完成后自动下载保存到本地输出目录。', 'Automatically download finished video jobs to the local output folder.'),
        autoSaveOn,
        wt('切换默认自动保存', 'Toggle auto-save'),
        () => run(async () => {
          await call('POST', '/autosave', { enabled: !autoSaveOn })
          await refresh()
        })),
      (() => {
        const ready = Boolean(imgToolsInfo && imgToolsInfo.ready)
        const readyPages = Array.isArray(imgToolsInfo && imgToolsInfo.readyPages) ? imgToolsInfo.readyPages : []
        const partial = Boolean(imgToolsEnabled && ready && (imgToolsInfo.partial || readyPages.length === 1))
        const checking = Boolean(imgToolsInfo && imgToolsInfo.checking)
        const unready = imgToolsEnabled && !ready && !checking
        const errMsg = imgToolsInfo && imgToolsInfo.error ? String(imgToolsInfo.errorDetail || imgToolsInfo.error) : ''
        const desc = partial
          ? wt('允许 DSH 调用本机 Tela；当前仅部分功能就绪' + (errMsg ? '：' + errMsg : ''),
              'Allow DSH to invoke local Tela; only partially ready' + (errMsg ? ': ' + errMsg : ''))
          : (errMsg
              ? wt('当前不可用：' + errMsg, 'Currently unavailable: ' + errMsg)
              : (unready
                  ? wt('工具尚未就绪，可尝试关闭后重新开启。', 'Tools are not ready yet; try toggling off and back on.')
                  : wt('允许 DSH 对话代理调用本机 Tela 生成或编辑图片。', 'Allow DSH agents to invoke local Tela image generation and editing tools.')))
        return switchRow(
          wt('DSH 本地生图 / 改图能力', 'DSH local image generation / editing'),
          desc,
          imgToolsEnabled,
          wt('切换 DSH 本地生图 / 改图能力', 'Toggle DSH local image tools'),
          () => toggleImageTools(),
          busy || checking || !imgToolsInfo || imgToolsBusy)
      })(),
      rawH('div', { style: { display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid ' + c.border, paddingTop: 12 } },
        button(wt('完成', 'Done'), () => setWorkbenchSettingsOpen(false), { primary: true }))))
    })() : null,
    llmModal ? (() => {
      const lt = (zh, en) => (uiLang === 'en' ? en : zh)
      const snap = llmModal.snapshot
      const caps = snap && snap.capabilities ? snap.capabilities : {}
      const providers = snap && Array.isArray(snap.providers) ? snap.providers : []
      const ntrAgents = snap && Array.isArray(snap.ntrAgents) ? snap.ntrAgents : []
      const selectedNtrAgentObj = ntrAgents.find((a) => a.id === llmModal.ntrAgent) || null
      const selectedNtrModels = selectedNtrAgentObj && Array.isArray(selectedNtrAgentObj.models) ? selectedNtrAgentObj.models : []
      const selectedNtrModelObj = llmModal.ntrModel ? (selectedNtrModels.find((m) => m.id === llmModal.ntrModel) || null) : null
      const selectedNtrReasoning = llmModal.ntrModel
        ? (selectedNtrModelObj && selectedNtrModelObj.reasoning ? selectedNtrModelObj.reasoning : null)
        : (selectedNtrAgentObj && selectedNtrAgentObj.reasoning ? selectedNtrAgentObj.reasoning : null)
      const selectedNtrEfforts = selectedNtrReasoning && Array.isArray(selectedNtrReasoning.efforts) ? selectedNtrReasoning.efforts : []
      const selectedNtrDefaultEffortObj = selectedNtrReasoning && selectedNtrReasoning.defaultEffort
        ? selectedNtrEfforts.find((e) => e.id === selectedNtrReasoning.defaultEffort) || null
        : null
      const showNtrOption = Boolean(caps.hasNtrLlm || llmModal.mode === 'ntr' || (snap && snap.active && snap.active.source === 'ntr'))
      const customProviders = snap && Array.isArray(snap.customProviders) ? snap.customProviders : []
      const selectedProviderObj = providers.find((p) => p.id === llmModal.provider) || null
      const selectedProviderModels = selectedProviderObj && Array.isArray(selectedProviderObj.models) ? selectedProviderObj.models : []
      const selectedModelObj = selectedProviderModels.find((m) => m.id === llmModal.model) || null
      const selectedDshReasoningKey = llmModal.provider && llmModal.model ? (llmModal.provider + '\0' + llmModal.model) : ''
      const selectedDshReasoning = llmModal.dshModelReasoningKey === selectedDshReasoningKey
        ? llmModal.dshModelReasoning
        : (selectedModelObj && selectedModelObj.reasoning ? selectedModelObj.reasoning : null)
      const selectedDshEfforts = selectedDshReasoning && Array.isArray(selectedDshReasoning.efforts) ? selectedDshReasoning.efforts : []
      const selectedDshDefaultEffortObj = selectedDshReasoning && selectedDshReasoning.defaultEffort
        ? selectedDshEfforts.find((e) => e.id === selectedDshReasoning.defaultEffort) || null
        : null
      const dshEffortLoading = Boolean(llmModal.dshModelReasoningLoading && llmModal.dshModelReasoningKey === selectedDshReasoningKey)
      const protocols = snap && Array.isArray(snap.protocols) && snap.protocols.length
        ? snap.protocols
        : ['openai-completions', 'openai-responses', 'anthropic-messages', 'google-generative-ai']
      const protocolLabelMap = {
        'openai-completions': lt('OpenAI Chat Completions (兼容)', 'OpenAI Chat Completions (compatible)'),
        'openai-responses': 'OpenAI Responses',
        'anthropic-messages': 'Anthropic Messages',
        'google-generative-ai': 'Google Gemini',
      }
      const draft = llmModal.providerDraft || emptyProviderDraft()
      const llmBusy = Boolean(llmModal.saving || draft.saving || draft.discovering)
      const inputStyle = {
        width: '100%', minWidth: 0, padding: '7px 10px', borderRadius: 8, fontSize: 12,
        color: c.text, background: c.layer1, border: '1px solid ' + c.borderStrong,
        outline: 'none', boxSizing: 'border-box',
      }
      const monoInputStyle = Object.assign({}, inputStyle, { fontFamily: mono })
      const addedModelIds = new Set((draft.models || []).map((m) => String(m.id || '').trim()))
      const filterText = String(draft.discoverFilter || '').trim().toLowerCase()
      const filteredDiscovered = (draft.discovered || []).filter((m) => {
        if (!filterText) return true
        return String(m.id || '').toLowerCase().includes(filterText)
          || String(m.name || '').toLowerCase().includes(filterText)
      })
      const active = snap ? snap.active : null
      const defaultModel = snap ? snap.defaultModel : null
      const canSaveSelection = !llmModal.loading && !llmBusy
        && (llmModal.mode === 'default'
          || (llmModal.mode === 'dsh' && Boolean(llmModal.provider && llmModal.model))
          || (llmModal.mode === 'ntr' && Boolean(caps.hasNtrLlm && llmModal.ntrAgent && ntrAgents.some((a) => a.id === llmModal.ntrAgent))))
      const startEditCustom = (entry) => {
        updateProviderDraft({
          editing: true,
          isCatalog: Boolean(entry.isCatalog),
          baseURLDirty: false,
          route: entry.route,
          routeTouched: true,
          displayName: entry.displayName === entry.route ? '' : entry.displayName,
          api: entry.api || 'openai-completions',
          baseURL: entry.baseURL || '',
          apiKey: '',
          clearKey: false,
          apiKeyEnv: entry.apiKeyEnv || '',
          apiKeyConfigured: Boolean(entry.apiKeyConfigured),
          models: (entry.models || []).map((m) => ({
            _key: nextLlmRowKey(),
            id: m.id,
            name: m.name && m.name !== m.id ? m.name : '',
            vision: Boolean(m.vision),
            contextWindow: m.contextWindow || '',
            maxTokens: m.maxTokens || '',
          })),
          discovered: [],
          discoverFilter: '',
          setAsActive: false,
          error: '',
        })
      }
      const toggleDiscoveredModel = (m) => {
        const exists = addedModelIds.has(m.id)
        const nextModels = exists
          ? (draft.models || []).filter((item) => String(item.id || '').trim() !== m.id)
          : (draft.models || []).concat([{
            _key: nextLlmRowKey(),
            id: m.id,
            name: m.name && m.name !== m.id ? m.name : '',
            vision: Boolean(m.vision),
            contextWindow: m.contextWindow || '',
            maxTokens: m.maxTokens || '',
          }])
        updateProviderDraft({ models: nextModels })
      }
      return h('div', {
        key: 'llm-modal',
        className: 'tw-panel-overlay',
        style: { background: 'rgba(0,0,0,0.55)', zIndex: 10000, display: 'grid', placeItems: 'center', padding: 18 },
        onClick: (event) => { if (event.target === event.currentTarget && !llmBusy) closeLlmModal() },
      },
      h('section', {
        className: 'tw-card tw-form',
        style: { padding: 18, display: 'grid', gap: 12, width: 'min(760px, 100%)', maxWidth: '100%', maxHeight: '100%', overflowY: 'auto', overflowX: 'hidden', boxSizing: 'border-box', alignContent: 'start', wordBreak: 'break-word' },
      },
      h('div', { className: 'tw-llm-head' },
        h('div', { className: 'tw-llm-head-title' }, lt('LLM 设置', 'LLM Settings')),
        h('span', { className: 'tw-llm-head-sub' },
          lt('用于 AI 扩写、长视频规划、人物替换', 'For AI prompt expansion, long-video planning, and person replacement')),
        h('div', { className: 'tw-llm-head-spacer' }),
        h('div', { className: 'tw-llm-head-refresh' },
          button(lt('刷新列表', 'Refresh list'), () => loadLlmModalData(llmModal.sessionId, { keepDraft: true }), { disabled: llmModal.loading || llmBusy })),
        h('button', {
          type: 'button', className: 'tw-llm-head-close', onClick: closeLlmModal, disabled: llmBusy, title: lt('关闭', 'Close'),
          style: { border: 'none', background: 'transparent', color: c.text2, fontSize: 15, cursor: llmBusy ? 'default' : 'pointer', opacity: llmBusy ? 0.4 : 1, padding: 4, lineHeight: 1 },
        }, '✕')),
      h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', borderBottom: '1px solid ' + c.border, paddingBottom: 8 } },
        button(lt('选择模型', 'Select model'), () => setLlmModal((prev) => prev && Object.assign({}, prev, { tab: 'select', error: '' })), { primary: llmModal.tab === 'select', disabled: llmBusy }),
        button(
          lt('自定义接口', 'Custom providers') + (customProviders.length ? ' (' + customProviders.length + ')' : ''),
          () => setLlmModal((prev) => prev && Object.assign({}, prev, { tab: 'custom', error: '' })),
          { primary: llmModal.tab === 'custom', disabled: llmBusy },
        )),
      llmModal.notice ? h('div', {
        style: { padding: '7px 10px', borderRadius: 8, background: c.layer2, border: '1px solid ' + c.ok, fontSize: 12, color: c.ok },
      }, llmModal.notice) : null,
      llmModal.error ? h('div', {
        style: { padding: '7px 10px', borderRadius: 8, background: c.layer2, border: '1px solid ' + c.error, fontSize: 12, color: c.error },
      }, llmModal.error) : null,
      llmModal.loading && !snap ? h('div', { style: { padding: '16px 0', fontSize: 12.5, color: c.text2 } }, lt('正在读取 DSH 模型列表…', 'Loading DSH model list…')) : null,
      snap && llmModal.tab === 'select' ? h('div', { style: { display: 'grid', gap: 12 } },
        h('div', {
          style: { padding: '10px 12px', borderRadius: 8, background: c.layer2, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12 },
        },
        h('span', { style: { color: c.text2 } }, lt('当前生效', 'Active now')),
        h('span', { style: { fontFamily: mono, fontWeight: 600, color: c.text } },
          active
            ? (active.provider + (active.model ? ' / ' + active.model : (active.source === 'ntr' ? lt('（默认模型）', ' (agent default)') : '')))
            : lt('暂无可用模型', 'None available')),
        active && active.reasoningEffort ? chip(lt('思考：', 'Effort: ') + active.reasoningEffort, 'idle') : null,
        active ? chip(
          active.source === 'ntr'
            ? 'NTR ACP'
            : (active.source === 'dsh' ? lt('Tela 单独指定', 'Tela override') : lt('跟随 DSH 默认', 'DSH default')),
          active.source === 'default' ? 'idle' : 'ok',
        ) : null,
        active && active.source !== 'ntr' && snap.activeVision === true ? chip(lt('支持读图', 'Vision'), 'ok') : null,
        active && active.source !== 'ntr' && snap.activeVision === false ? chip(lt('仅文本', 'Text only'), 'warn') : null),
        snap.activeAvailable === false && active ? h('div', {
          style: { padding: '8px 10px', borderRadius: 8, background: c.layer2, border: '1px solid ' + c.warn, fontSize: 12, color: c.warn },
        }, active.source === 'ntr'
          ? lt(
            '当前选中的 NTR ACP 智能体不可用，请确认 dsh-ntr 已启用且该智能体仍已配置。',
            'The selected NTR ACP agent is unavailable. Ensure dsh-ntr is enabled and the agent is still configured.',
          )
          : lt(
            '当前选中的模型已不在 DSH 模型列表中，请重新选择或检查对应提供方的 API Key。',
            'The currently selected model is missing from the host model list. Pick another model or check the provider API key.',
          )) : null,
        h('label', {
          style: {
            display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px', borderRadius: 8, cursor: 'pointer',
            border: '1px solid ' + (llmModal.mode === 'default' ? c.accent : c.border),
            background: llmModal.mode === 'default' ? c.layer2 : 'transparent',
          },
        },
        h('input', {
          type: 'radio', name: 'tw-llm-mode', checked: llmModal.mode === 'default',
          onChange: () => setLlmModal((prev) => prev && Object.assign({}, prev, { mode: 'default', error: '' })),
          style: { marginTop: 3 },
        }),
        h('div', { style: { display: 'grid', gap: 2, fontSize: 12 } },
          h('span', { style: { fontWeight: 600, color: c.text } }, lt('跟随 DSH 默认模型', 'Follow DSH default model')),
          h('span', { style: { color: c.text2, fontFamily: defaultModel ? mono : 'inherit' } },
            defaultModel ? (defaultModel.provider + ' / ' + defaultModel.model) : lt('DSH 暂未配置默认对话模型', 'No default model configured in DSH')))),
        h('div', {
          style: {
            display: 'grid', gap: 10, padding: '10px 12px', borderRadius: 8,
            border: '1px solid ' + (llmModal.mode === 'dsh' ? c.accent : c.border),
            background: llmModal.mode === 'dsh' ? c.layer2 : 'transparent',
          },
        },
        h('label', { style: { display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontSize: 12 } },
          h('input', {
            type: 'radio', name: 'tw-llm-mode', checked: llmModal.mode === 'dsh',
            onChange: () => setLlmModal((prev) => prev && Object.assign({}, prev, { mode: 'dsh', error: '' })),
          }),
          h('span', { style: { fontWeight: 600, color: c.text } }, lt('指定 DSH 已有模型', 'Use a specific DSH model')),
          h('span', { style: { color: c.text2, fontSize: 11.5 } },
            lt('（不会修改 DSH 的默认对话模型）', '(does not change DSH default chat model)'))),
        providers.length ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 } },
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('提供方', 'Provider')),
            h('select', {
              value: llmModal.provider || '',
              disabled: llmModal.mode !== 'dsh',
              onChange: (event) => {
                const nextProvider = event.target.value
                const obj = providers.find((p) => p.id === nextProvider)
                const nextModel = obj && obj.models && obj.models[0] ? obj.models[0].id : ''
                setLlmModal((prev) => prev && Object.assign({}, prev, {
                  mode: 'dsh', provider: nextProvider, model: nextModel, dshEffort: '',
                  dshModelReasoning: null, dshModelReasoningKey: '', dshModelReasoningLoading: false, error: '',
                }))
              },
              style: inputStyle,
            }, providers.map((p) => h('option', { key: p.id, value: p.id },
              p.name + ' (' + p.id + ', ' + (p.models ? p.models.length : 0) + ')')))),
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('模型', 'Model')),
            h('select', {
              value: llmModal.model || '',
              disabled: llmModal.mode !== 'dsh' || !selectedProviderModels.length,
              onChange: (event) => setLlmModal((prev) => prev && Object.assign({}, prev, {
                mode: 'dsh', model: event.target.value, dshEffort: '',
                dshModelReasoning: null, dshModelReasoningKey: '', dshModelReasoningLoading: false, error: '',
              })),
              style: monoInputStyle,
            }, selectedProviderModels.length
              ? selectedProviderModels.map((m) => h('option', { key: m.id, value: m.id },
                (m.vision ? '[Vision] ' : '') + (m.name && m.name !== m.id ? (m.name + ' (' + m.id + ')') : m.id)))
              : [h('option', { key: '_empty', value: '' }, lt('该提供方暂无可用模型（请检查 API Key）', 'No available models (check API key)'))])),
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('思考等级（可选）', 'Thinking level (optional)')),
            h('select', {
              value: llmModal.dshEffort || '',
              disabled: llmModal.mode !== 'dsh' || !selectedProviderModels.length || (!selectedDshEfforts.length && !llmModal.dshEffort),
              onChange: (event) => setLlmModal((prev) => prev && Object.assign({}, prev, {
                mode: 'dsh', dshEffort: event.target.value, error: '',
              })),
              style: inputStyle,
            }, selectedDshEfforts.length
              ? [h('option', { key: '_default', value: '' },
                selectedDshDefaultEffortObj
                  ? lt('跟随模型默认（' + selectedDshDefaultEffortObj.name + '）', 'Follow model default (' + selectedDshDefaultEffortObj.name + ')')
                  : lt('跟随模型默认', 'Follow model default'))].concat(
                selectedDshEfforts.map((e) => h('option', { key: e.id, value: e.id },
                  e.name && e.name !== e.id ? (e.name + ' (' + e.id + ')') : e.id)),
                llmModal.dshEffort && !selectedDshEfforts.some((e) => e.id === llmModal.dshEffort)
                  ? [h('option', { key: '_stale:' + llmModal.dshEffort, value: llmModal.dshEffort },
                    llmModal.dshEffort + lt('（当前不可用）', ' (unavailable)'))]
                  : [])
              : (llmModal.dshEffort
                ? (dshEffortLoading
                  ? [
                    h('option', { key: '_default', value: '' }, lt('跟随模型默认', 'Follow model default')),
                    h('option', { key: '_loading:' + llmModal.dshEffort, value: llmModal.dshEffort },
                      llmModal.dshEffort + lt('（正在校验…）', ' (loading…)')),
                  ]
                  : [
                    h('option', { key: '_default', value: '' }, lt('跟随模型默认', 'Follow model default')),
                    h('option', { key: '_stale:' + llmModal.dshEffort, value: llmModal.dshEffort },
                      llmModal.dshEffort + lt('（当前不可用）', ' (unavailable)')),
                  ])
                : [h('option', { key: '_none', value: '' },
                  dshEffortLoading
                    ? lt('正在读取思考等级…', 'Loading thinking levels…')
                    : lt('该模型不支持调整思考等级', 'Not configurable for this model'))]))))
          : h('div', { style: { fontSize: 12, color: c.text2 } },
            lt(
              'DSH 暂未返回可用模型提供方，可切换到「自定义接口」添加一个 OpenAI 兼容接口。',
              'No providers returned by DSH yet. Add a custom OpenAI-compatible provider in the next tab.',
            )),
        llmModal.mode === 'dsh' && selectedModelObj && !selectedModelObj.vision ? h('div', {
          style: { fontSize: 11.5, color: c.warn },
        }, lt(
          '该模型未声明支持读图；人物替换和基于参考图/首尾帧的 AI 扩写需要支持图片输入的模型。',
          'This model is marked text-only. Person replacement and image-based prompt expansion need a vision-capable model.',
        )) : null,
        h('div', { style: { display: 'flex', justifyContent: 'flex-start' } },
          h('button', {
            type: 'button', className: 'tw-head-link',
            onClick: () => setLlmModal((prev) => prev && Object.assign({}, prev, { tab: 'custom', error: '' })),
          }, lt('没有想要的接口？去添加自定义 OpenAI 兼容接口 →', 'Add a custom OpenAI-compatible provider →')))),
        showNtrOption ? h('div', {
          style: {
            display: 'grid', gap: 10, padding: '10px 12px', borderRadius: 8,
            border: '1px solid ' + (llmModal.mode === 'ntr' ? c.accent : c.border),
            background: llmModal.mode === 'ntr' ? c.layer2 : 'transparent',
          },
        },
        h('label', { style: { display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontSize: 12 } },
          h('input', {
            type: 'radio', name: 'tw-llm-mode', checked: llmModal.mode === 'ntr',
            onChange: () => setLlmModal((prev) => prev && Object.assign({}, prev, {
              mode: 'ntr',
              ntrAgent: prev.ntrAgent || (ntrAgents[0] ? ntrAgents[0].id : ''),
              error: '',
            })),
          }),
          h('span', { style: { fontWeight: 600, color: c.text } }, lt('使用 NTR ACP 智能体', 'Use NTR ACP agent')),
          h('span', { style: { color: c.text2, fontSize: 11.5 } },
            lt('（复用 dsh-ntr 已配置智能体，隐藏临时会话，仅放行只读工具）', '(reuses dsh-ntr agents, hidden session, read-only tools allowed)'))),
        ntrAgents.length ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 } },
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('ACP 智能体', 'ACP agent')),
            h('select', {
              value: llmModal.ntrAgent || '',
              disabled: llmModal.mode !== 'ntr',
              onChange: (event) => {
                const nextAgent = event.target.value
                setLlmModal((prev) => prev && Object.assign({}, prev, {
                  mode: 'ntr', ntrAgent: nextAgent, ntrModel: '', ntrEffort: '', error: '',
                }))
              },
              style: inputStyle,
            }, ntrAgents.map((a) => h('option', { key: a.id, value: a.id },
              a.title + ' (' + a.id + ')')))),
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('模型（可选）', 'Model (optional)')),
            h('select', {
              value: llmModal.ntrModel || '',
              disabled: llmModal.mode !== 'ntr',
              onChange: (event) => setLlmModal((prev) => prev && Object.assign({}, prev, {
                mode: 'ntr', ntrModel: event.target.value, ntrEffort: '', error: '',
              })),
              style: monoInputStyle,
            }, [h('option', { key: '_default', value: '' }, lt('跟随智能体默认模型', 'Follow agent default'))].concat(
              selectedNtrModels.map((m) => h('option', { key: m.id, value: m.id },
                m.name && m.name !== m.id ? (m.name + ' (' + m.id + ')') : m.id)),
              llmModal.ntrModel && !selectedNtrModels.some((m) => m.id === llmModal.ntrModel)
                ? [h('option', { key: '_stale:' + llmModal.ntrModel, value: llmModal.ntrModel },
                  llmModal.ntrModel + lt('（当前不可用）', ' (unavailable)'))]
                : []))),
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('思考等级（可选）', 'Thinking level (optional)')),
            h('select', {
              value: llmModal.ntrEffort || '',
              disabled: llmModal.mode !== 'ntr' || (!selectedNtrEfforts.length && !llmModal.ntrEffort),
              onChange: (event) => setLlmModal((prev) => prev && Object.assign({}, prev, {
                mode: 'ntr', ntrEffort: event.target.value, error: '',
              })),
              style: inputStyle,
            }, selectedNtrEfforts.length
              ? [h('option', { key: '_default', value: '' },
                selectedNtrDefaultEffortObj
                  ? lt('跟随智能体默认（' + selectedNtrDefaultEffortObj.name + '）', 'Follow agent default (' + selectedNtrDefaultEffortObj.name + ')')
                  : lt('跟随智能体默认', 'Follow agent default'))].concat(
                selectedNtrEfforts.map((e) => h('option', { key: e.id, value: e.id },
                  e.name && e.name !== e.id ? (e.name + ' (' + e.id + ')') : e.id)),
                llmModal.ntrEffort && !selectedNtrEfforts.some((e) => e.id === llmModal.ntrEffort)
                  ? [h('option', { key: '_stale:' + llmModal.ntrEffort, value: llmModal.ntrEffort },
                    llmModal.ntrEffort + lt('（当前不可用）', ' (unavailable)'))]
                  : [])
              : (llmModal.ntrEffort
                ? [
                  h('option', { key: '_default', value: '' }, lt('跟随智能体默认', 'Follow agent default')),
                  h('option', { key: '_stale:' + llmModal.ntrEffort, value: llmModal.ntrEffort },
                    llmModal.ntrEffort + lt('（当前不可用）', ' (unavailable)')),
                ]
                : [h('option', { key: '_none', value: '' },
                  selectedNtrReasoning
                    ? lt('该模型不支持调整思考等级', 'Not configurable for this model')
                    : lt('暂未获取到思考等级', 'No thinking levels reported'))]))))
          : h('div', { style: { fontSize: 12, color: c.text2 } },
            !caps.hasNtrLlm
              ? lt(
                '当前 DSH 未检测到 dsh-ntr 的 ntrLlm 服务，请确认 dsh-ntr 已启用。',
                'The dsh-ntr ntrLlm service is unavailable. Ensure dsh-ntr is enabled.',
              )
              : lt(
                'dsh-ntr 暂未返回已配置的 ACP 智能体，请先在「设置 → NTR」中添加。',
                'No configured ACP agents returned by dsh-ntr yet. Add one under Settings → NTR.',
              )),
        h('div', { style: { fontSize: 11.5, color: c.text2 } },
          lt(
            '图片会直接透传给 ACP 智能体；若所选模型不支持识图，将由 ACP 侧直接报错。',
            'Images are forwarded directly to the ACP agent; unsupported models report errors from the ACP side.',
          ))) : null,
        Array.isArray(snap.providerErrors) && snap.providerErrors.length ? h('div', {
          style: { fontSize: 11.5, color: c.warn, lineHeight: 1.6 },
        }, lt(
          '部分提供方拉取模型列表失败：' + snap.providerErrors.map((e) => e.provider + '（' + e.error + '）').join('；'),
          'Some providers failed to list models: ' + snap.providerErrors.map((e) => e.provider + ' (' + e.error + ')').join('; '),
        )) : null,
        h('div', { style: { display: 'flex', gap: 10, justifyContent: 'flex-end', borderTop: '1px solid ' + c.border, paddingTop: 12, position: 'sticky', bottom: 0, background: c.layer1 } },
          button(lt('取消', 'Cancel'), closeLlmModal, { disabled: llmBusy }),
          button(lt('保存', 'Save'), saveLlmSelection, { primary: true, disabled: !canSaveSelection }))) : null,
      snap && llmModal.tab === 'custom' ? h('div', { style: { display: 'grid', gap: 12 } },
        h('div', {
          style: { padding: '8px 10px', borderRadius: 8, background: c.layer2, fontSize: 12, color: c.text2, lineHeight: 1.65 },
        }, lt(
          '自定义提供方直接保存到 DSH 宿主模型配置（' + (caps.settingsNs || 'llm-pi-ai') + ' + 凭据存储），同时可在 DSH 与本插件中选用；不会修改 DSH 默认对话模型，API Key 不会明文写入插件配置。',
          'Custom providers are written directly to DSH host settings (' + (caps.settingsNs || 'llm-pi-ai') + ' + credential store), so they work in both DSH and this plugin. DSH default chat model is unchanged, and API keys are never stored in plaintext inside plugin JSON.',
        )),
        !caps.canManageProviders ? h('div', {
          style: { padding: '8px 10px', borderRadius: 8, background: c.layer2, border: '1px solid ' + c.warn, fontSize: 12, color: c.warn },
        }, lt(
          '当前 DSH 宿主未开放可写的 llm-pi-ai 模型配置；请前往 DSH 官方「设置 → 模型」添加自定义提供方后，回到「选择模型」刷新列表。',
          'This DSH host does not expose writable llm-pi-ai settings. Add custom providers in DSH Settings → Models, then refresh the Select Model tab.',
        )) : null,
        customProviders.length ? h('div', { style: { display: 'grid', gap: 6 } },
          h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } },
            lt('已配置的自定义提供方', 'Configured custom providers')),
          customProviders.map((entry) => h('div', {
            key: entry.route,
            style: {
              display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
              padding: '8px 10px', borderRadius: 8, background: c.layer2, border: '1px solid ' + c.border, fontSize: 12,
            },
          },
          h('div', { style: { flex: '1 1 240px', minWidth: 0, display: 'grid', gap: 2 } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
              h('span', { style: { fontWeight: 600, color: c.text } }, entry.displayName),
              h('span', { style: { fontFamily: mono, fontSize: 11, color: c.text2 } }, entry.route),
              entry.isCatalog ? chip(lt('内置目录', 'Catalog'), 'idle') : null,
              chip(
                entry.apiKeyEnv ? (entry.apiKeyConfigured ? lt('已配置 Key', 'Key set') : lt('未配置 Key', 'Key missing')) : lt('无需 Key', 'No key'),
                entry.apiKeyEnv ? (entry.apiKeyConfigured ? 'ok' : 'warn') : 'idle',
              )),
            h('div', { style: { fontFamily: mono, fontSize: 11, color: c.text2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
              entry.api + ' · ' + (entry.baseURL || '-') + ' · ' + (entry.models ? entry.models.length : 0) + ' models')),
          h('div', { style: { display: 'flex', gap: 6 } },
            entry.models && entry.models.length ? button(lt('使用', 'Use'), () => {
              const first = entry.models[0].id
              setLlmModal((prev) => prev && Object.assign({}, prev, {
                tab: 'select', mode: 'dsh', provider: entry.route, model: first, error: '',
              }))
            }, { disabled: !caps.hasLlm || llmBusy }) : null,
            entry.editable ? button(lt('编辑', 'Edit'), () => startEditCustom(entry), { disabled: !caps.canManageProviders || llmBusy }) : null,
            entry.deletable ? button(lt('删除', 'Delete'), () => setLlmDeleteConfirm(entry.route), { disabled: !caps.canManageProviders || llmBusy }) : null)))) : null,
        h('div', {
          style: { display: 'grid', gap: 10, padding: 12, borderRadius: 8, border: '1px solid ' + c.border, background: c.layer2 },
        },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
          h('div', { style: { fontSize: 12.5, fontWeight: 600, color: c.text } },
            draft.editing
              ? lt('编辑提供方：' + draft.route, 'Edit provider: ' + draft.route)
              : lt('新增自定义 OpenAI 兼容接口', 'Add custom OpenAI-compatible provider')),
          h('div', { style: { flex: 1 } }),
          draft.editing ? button(lt('取消编辑', 'Cancel edit'), () => updateProviderDraft(emptyProviderDraft()), { disabled: llmBusy }) : null),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 } },
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('显示名称', 'Display name')),
            h('input', {
              type: 'text', value: draft.displayName || '', disabled: !caps.canManageProviders || draft.saving,
              placeholder: lt('例如：我的中转 / 本地 Ollama', 'e.g. My Gateway / Local Ollama'),
              onChange: (event) => {
                const val = event.target.value
                const patch = { displayName: val }
                if (!draft.editing && !draft.routeTouched) {
                  patch.route = suggestLlmRoute(val) || suggestLlmRoute(draft.baseURL)
                }
                updateProviderDraft(patch)
              },
              style: inputStyle,
            })),
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('提供方 ID', 'Provider ID')),
            h('input', {
              type: 'text', value: draft.route || '', disabled: !caps.canManageProviders || draft.saving || draft.editing,
              placeholder: 'my-openai',
              onChange: (event) => updateProviderDraft({ route: event.target.value, routeTouched: true }),
              style: monoInputStyle,
            }))),
        h('div', { className: 'tw-llm-proto-grid' },
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('协议', 'Protocol')),
            h('select', {
              value: draft.api || 'openai-completions', disabled: !caps.canManageProviders || draft.saving,
              onChange: (event) => updateProviderDraft({ api: event.target.value }),
              style: inputStyle,
            }, protocols.map((proto) => h('option', { key: proto, value: proto }, protocolLabelMap[proto] || proto)))),
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('接口地址 Base URL', 'Base URL')),
            h('input', {
              type: 'text', value: draft.baseURL || '', disabled: !caps.canManageProviders || draft.saving,
              placeholder: 'https://api.openai.com/v1',
              onChange: (event) => {
                const val = event.target.value
                const patch = { baseURL: val, baseURLDirty: true }
                if (!draft.editing && !draft.routeTouched && !suggestLlmRoute(draft.displayName)) {
                  patch.route = suggestLlmRoute(val)
                }
                updateProviderDraft(patch)
              },
              style: monoInputStyle,
            }))),
        h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
          h('span', null, 'API Key'),
          h('input', {
            type: 'password', value: draft.apiKey || '', autoComplete: 'new-password',
            disabled: !caps.canManageProviders || draft.saving || draft.clearKey,
            placeholder: draft.editing && draft.apiKeyConfigured
              ? lt('留空保持现有密钥不变（' + draft.apiKeyEnv + '）', 'Leave blank to keep stored key (' + draft.apiKeyEnv + ')')
              : lt('可选；留空表示无需认证', 'Optional; leave blank if endpoint requires no auth'),
            onChange: (event) => updateProviderDraft({ apiKey: event.target.value }),
            style: monoInputStyle,
          }),
          draft.editing && draft.apiKeyEnv ? h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: c.text2, cursor: 'pointer' } },
            h('input', {
              type: 'checkbox', checked: Boolean(draft.clearKey),
              disabled: !caps.canManageProviders || draft.saving,
              onChange: (event) => updateProviderDraft({ clearKey: event.target.checked, apiKey: event.target.checked ? '' : draft.apiKey }),
            }),
            lt('清除已存密钥', 'Clear stored key')) : null,
          !caps.credentialsWritable ? h('span', { style: { fontSize: 11.5, color: c.warn } },
            lt(
              '注意：当前宿主凭据服务不可写；请留空 API Key 并通过环境变量配置。',
              'Note: DSH credentials service is not writable in this host; leave API Key blank and set the env var manually.',
            )) : null),
        h('div', { style: { display: 'grid', gap: 8 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('span', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, lt('模型列表', 'Models')),
            h('div', { style: { flex: 1 } }),
            button(draft.discovering ? lt('获取中…', 'Fetching…') : lt('获取模型列表', 'Fetch models'), discoverCustomModels, {
              disabled: !caps.canDiscover || draft.discovering || draft.saving || (!draft.baseURL && !draft.editing),
            }),
            button(lt('手动添加模型', 'Add model manually'), () => updateProviderDraft({
              models: (draft.models || []).concat([{ _key: nextLlmRowKey(), id: '', name: '', vision: false, contextWindow: '', maxTokens: '' }]),
            }), { disabled: !caps.canManageProviders || draft.saving })),
          draft.discovered && draft.discovered.length ? h('div', {
            style: { display: 'grid', gap: 6, padding: 8, borderRadius: 8, background: c.layer1, border: '1px solid ' + c.border },
          },
          draft.discovered.length > 10 ? h('input', {
            type: 'text', value: draft.discoverFilter || '',
            placeholder: lt('筛选拉取到的模型…', 'Filter discovered models…'),
            onChange: (event) => updateProviderDraft({ discoverFilter: event.target.value }),
            style: monoInputStyle,
          }) : null,
          h('div', { style: { maxHeight: 150, overflowY: 'auto', display: 'flex', flexWrap: 'wrap', gap: 6 } },
            filteredDiscovered.map((m) => {
              const picked = addedModelIds.has(m.id)
              return h('button', {
                key: m.id, type: 'button',
                className: 'tw-btn' + (picked ? '' : ' tw-ghost'),
                onClick: () => toggleDiscoveredModel(m),
                style: {
                  padding: '4px 8px', fontSize: 11.5, borderRadius: 6, fontFamily: mono, cursor: 'pointer',
                  border: '1px solid ' + (picked ? c.accent : c.borderStrong),
                  color: picked ? c.accent : c.text,
                },
              }, (picked ? '✓ ' : '+ ') + m.id + (m.vision ? ' [Vision]' : ''))
            }))) : null,
          (draft.models || []).length ? h('div', { style: { display: 'grid', gap: 6 } },
            (draft.models || []).map((m, idx) => h('div', {
              key: m._key || m.id || idx,
              className: 'tw-llm-model-row',
            },
            h('input', {
              type: 'text', value: m.id || '', disabled: !caps.canManageProviders || draft.saving,
              placeholder: 'gpt-4o / qwen-vl',
              onChange: (event) => {
                const nextModels = draft.models.slice()
                nextModels[idx] = Object.assign({}, m, { id: event.target.value })
                updateProviderDraft({ models: nextModels })
              },
              style: monoInputStyle,
            }),
            h('input', {
              type: 'text', value: m.name || '', disabled: !caps.canManageProviders || draft.saving,
              placeholder: lt('显示名（可选）', 'Display name (opt)'),
              onChange: (event) => {
                const nextModels = draft.models.slice()
                nextModels[idx] = Object.assign({}, m, { name: event.target.value })
                updateProviderDraft({ models: nextModels })
              },
              style: inputStyle,
            }),
            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: c.text2, whiteSpace: 'nowrap', cursor: 'pointer' } },
              h('input', {
                type: 'checkbox', checked: Boolean(m.vision),
                disabled: !caps.canManageProviders || draft.saving,
                onChange: (event) => {
                  const nextModels = draft.models.slice()
                  nextModels[idx] = Object.assign({}, m, { vision: event.target.checked })
                  updateProviderDraft({ models: nextModels })
                },
              }),
              lt('支持读图', 'Vision')),
            h('button', {
              type: 'button', className: 'tw-btn tw-ghost',
              disabled: !caps.canManageProviders || draft.saving,
              onClick: () => updateProviderDraft({ models: draft.models.filter((_, i) => i !== idx) }),
              style: { padding: '5px 8px', fontSize: 11.5, cursor: 'pointer', color: c.text2 },
            }, '✕'))))
            : h('div', { style: { fontSize: 11.5, color: c.text2 } },
              lt(
                '点击上方「获取模型列表」或「手动添加模型」，至少添加 1 个模型 ID。',
                'Click "Fetch models" above or "Add model manually" to add at least one model ID.',
              ))),
        h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: c.text, cursor: 'pointer' } },
          h('input', {
            type: 'checkbox', checked: Boolean(draft.setAsActive),
            disabled: !caps.canManageProviders || draft.saving,
            onChange: (event) => updateProviderDraft({ setAsActive: event.target.checked }),
          }),
          lt('保存后立即设为 Tela 当前 LLM', 'Use as Tela active LLM after saving')),
        draft.error ? h('div', { style: { fontSize: 11.5, color: c.error } }, draft.error) : null,
        h('div', { style: { display: 'flex', gap: 10, justifyContent: 'flex-end', paddingTop: 6 } },
          button(lt('关闭', 'Close'), closeLlmModal, { disabled: llmBusy }),
          button(lt('保存到 DSH', 'Save to DSH'), saveCustomProvider, {
            primary: true,
            disabled: !caps.canManageProviders || llmBusy || !(draft.models && draft.models.length),
          })))) : null))
    })() : null,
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
    zoom ? h(Lightbox, { file: zoom.path, onClose: () => setZoom(null) }) : null,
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
              console.error('[tela-workbench] sidebar type failed:', error && error.message)
            }
            try {
              offs.push(ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
                name: 'sidebar.right.pane.tab', key: WORKBENCH_TAB_ID,
              }, PanelSafe)))
            } catch (error) {
              console.error('[tela-workbench] sidebar body failed:', error && error.message)
            }
            return () => {
              for (const off of offs) {
                try { off() } catch { /* already disposed */ }
              }
            }
          }, 'tela-workbench: sidebar workbench tab')
        }

        // A one-click icon entry in the conversation header, so the workbench can be
        // opened beside the script without hunting through the guide.
        ctx.effect(() => {
          const offs = []
          try {
            offs.push(ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
              name: 'conversation.session.header.utilities',
              id: 'tela-workbench-open',
              order: 60,
              label: brandTitle,
            }, OpenInSidebar)))
          } catch (error) {
            console.error('[tela-workbench] header entry failed:', error && error.message)
          }
          try {
            offs.push(ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
              name: 'plugins.bundle.config',
              key: 'dsh-tela',
            }, PluginBundleConfig)))
          } catch (error) {
            console.error('[tela-workbench] plugin config section failed:', error && error.message)
          }
          return () => {
            for (const off of offs) {
              if (typeof off !== 'function') continue
              try { off() } catch { /* already disposed */ }
            }
          }
        }, 'tela-workbench: header entry + plugin config')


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
            console.error('[tela-workbench] main panel registration failed:', error && error.message)
          }
          try {
            offs.push(ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
              name: 'sidebar.panellist', id: PANEL_ID, order: 6, label: 'Tela',
            }, Icon)))
          } catch (error) {
            console.error('[tela-workbench] sidebar row registration failed:', error && error.message)
          }
          return () => {
            for (const off of offs) {
              if (typeof off !== 'function') continue
              try { off() } catch { /* already disposed */ }
            }
          }
        }, 'tela-workbench: panel + sidebar row')

        // Show images returned by the two chat tools. The keyed view replaces
        // the generic tool card for these tool names only.
        ctx.effect(() => {
          const offs = []
          for (const key of ['tela_generate_image', 'tela_edit_image']) {
            try {
              offs.push(ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
                name: 'tool.call.toolview', key,
              }, TelaImageToolView)))
            } catch (error) {
              console.error('[tela-workbench] image tool view failed:', error && error.message)
            }
          }
          return () => {
            for (const off of offs) {
              if (typeof off !== 'function') continue
              try { off() } catch { /* already disposed */ }
            }
          }
        }, 'tela-workbench: image tool views')
      },
    }
