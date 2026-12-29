// Inspiration tab: integrates POSE & CHARACTER Atlas (ai-pose-gallery.anhao.app)
// via the plugin's backend MCP bridge, allowlisted image proxy, composition basket,
// recipe/sheet prompt builder, local favorites, and one-click send to all workflows.
import React from 'react'
import { h, uiLang } from '../i18n/runtime.js'
import { API, c, call } from '../api.js'
import { adaptInspirationPrompt } from '../../server/inspiration-prompt.js'
import { buildInspirationFavoriteItemPayload } from '../inspiration-favorite.js'
import { ZoomInIcon } from '../components/primitives.js'

export { adaptInspirationPrompt }

const BASKET_KEY = 'tela-workbench.inspiration-basket.v1'
const SFW_KEY = 'tela-workbench.inspiration-sfw.v1'
const DEVELOPER_REPO_URL = 'https://github.com/GDWhisper/dsh-tela'

const STYLE_PRESETS = [
  ['realistic', '写实摄影', 'Photorealistic'],
  ['fashion', '时尚大片', 'Fashion'],
  ['film', '胶片电影', 'Film'],
  ['semi_real', '半厚涂', 'Semi-real'],
  ['anime', '二次元', 'Anime'],
  ['cel_anime', '赛璐璐', 'Cel anime'],
  ['render3d', '3D 渲染', '3D render'],
  ['cyberpunk', '赛博朋克', 'Cyberpunk'],
  ['concept_sheet', '设定稿', 'Concept sheet'],
  ['none', '不限风格', 'None'],
]

const SHEET_TEMPLATES = [
  ['outfit', '三视图 + 拆解 (3:2)', '3-view + breakdown (3:2)'],
  ['lineup', '六格无字 (16:9)', '6-panel no text (16:9)'],
  ['studio', '四格灰棚 (3:2)', '4-panel studio (3:2)'],
  ['classic', '经典档案卡 (4:3)', 'Classic card (4:3)'],
]

const SEND_TARGETS = [
  { id: 'imgedit', zh: '图生图', en: 'Image Edit', needImages: true, maxImages: 16 },
  { id: 'ref', zh: '参考图', en: 'Reference', needImages: true, maxImages: 9 },
  { id: 'image', zh: '文生图（提示词）', en: 'Text-to-Image (prompt)', needImages: false, maxImages: 0 },
  { id: 'remake', zh: '人物替换', en: 'Person Replace', needImages: true, maxImages: 4 },
  { id: 'fl-first', zh: '首尾帧（首帧）', en: 'FL (first frame)', needImages: true, maxImages: 1 },
  { id: 'fl-last', zh: '首尾帧（尾帧）', en: 'FL (last frame)', needImages: true, maxImages: 1 },
]

function proxySrc(rawUrl) {
  if (!rawUrl) return ''
  return API + '/inspiration/proxy?url=' + encodeURIComponent(rawUrl)
}

function resolveFullImageUrl(item, useDepth, fallback) {
  if (!item || typeof item !== 'object') return fallback || ''
  if (item.type === 'pose') {
    const preferDepth = useDepth !== undefined ? Boolean(useDepth) : item.variant === 'depth'
    return (preferDepth ? item.depth_url : item.mannequin_url) || item.image_url || fallback || ''
  }
  return item.image_url || fallback || ''
}

function firstRefOfEntry(entry) {
  if (!entry || typeof entry !== 'object') return null
  if (Array.isArray(entry.refs) && entry.refs[0]) return entry.refs[0]
  const slots = entry.slots && typeof entry.slots === 'object' ? entry.slots : null
  if (slots) return slots.character || slots.portrait || slots.costume || slots.pose || null
  return null
}

function readLocalJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

function readSavedSfw() {
  try {
    return window.localStorage.getItem(SFW_KEY) !== '0'
  } catch {
    return true
  }
}

function readInitialBasket() {
  const saved = readLocalJson(BASKET_KEY, null)
  if (!saved || typeof saved !== 'object') {
    return { slots: {}, useDepth: false, stylePreset: 'realistic', lang: uiLang === 'en' ? 'en' : 'zh', prompt: '', sheetTemplate: 'outfit' }
  }
  return {
    slots: saved.slots && typeof saved.slots === 'object' ? saved.slots : {},
    useDepth: Boolean(saved.useDepth),
    stylePreset: typeof saved.stylePreset === 'string' ? saved.stylePreset : 'realistic',
    lang: saved.lang === 'en' ? 'en' : 'zh',
    prompt: typeof saved.prompt === 'string' ? saved.prompt : '',
    sheetTemplate: typeof saved.sheetTemplate === 'string' ? saved.sheetTemplate : 'outfit',
  }
}

function normalizeBasketItem(item, forceDepth) {
  if (!item || typeof item !== 'object') return null
  const type = item.type || (item.role === 'character_sheet' ? 'character' : item.role) || 'character'
  const id = String(item.itemId || item.id || '')
  if (!id) return null
  const useDepth = type === 'pose' && (forceDepth !== undefined ? Boolean(forceDepth) : item.variant === 'depth')
  const imageUrl = type === 'pose'
    ? ((useDepth ? item.depth_url : item.mannequin_url) || item.image_url || '')
    : (item.image_url || item.preview_url || '')
  const thumbUrl = type === 'pose'
    ? ((useDepth ? item.depth_thumbnail_url : item.thumbnail_url) || item.thumbnail_url || imageUrl)
    : (item.thumbnail_url || imageUrl)
  const label = item.title || item.name || item.label || id
  return {
    type,
    role: type === 'character' ? 'character_sheet' : type,
    id,
    label,
    name_en: item.name_en || item.title_en || '',
    category: item.category || '',
    angle: item.angle || '',
    tier: item.tier || '',
    style: item.style || '',
    variant: useDepth ? 'depth' : 'default',
    image_url: imageUrl,
    thumbnail_url: thumbUrl,
    mannequin_url: item.mannequin_url || (type === 'pose' && !useDepth ? (item.image_url || '') : ''),
    depth_url: item.depth_url || (type === 'pose' && useDepth ? (item.image_url || '') : ''),
    depth_thumbnail_url: item.depth_thumbnail_url || '',
    source: item.source || '',
    license: item.license || '',
    is_nsfw: Boolean(item.is_nsfw),
  }
}

function slotKeyForType(type) {
  if (type === 'character') return 'character'
  if (type === 'portrait') return 'portrait'
  if (type === 'costume') return 'costume'
  if (type === 'pose') return 'pose'
  return 'character'
}

function orderedRefsFromSlots(slots, useDepth) {
  const out = []
  // Match upstream compose_character_recipe order: character (takes precedence over portrait),
  // otherwise portrait -> costume -> pose.
  if (slots.character) {
    out.push(normalizeBasketItem(slots.character, false))
  } else if (slots.portrait) {
    out.push(normalizeBasketItem(slots.portrait, false))
  }
  if (slots.costume) out.push(normalizeBasketItem(slots.costume, false))
  if (slots.pose) out.push(normalizeBasketItem(slots.pose, useDepth))
  return out.filter(Boolean)
}

function itemFavId(item) {
  const id = item.itemId || item.id
  return 'item:' + (item.type || 'character') + ':' + id
}

function displayTitle(item, en) {
  if (en) {
    return item.title_en || item.name_en || item.title || item.name || item.id || ''
  }
  return item.name || item.title || item.name_en || item.id || ''
}

const ENGLISH_STYLE_TERMS = { '写实': 'Realistic', '二次元': 'Anime' }
const ENGLISH_HAIR_LENGTH_TERMS = {
  '短发': 'Short', '中短发': 'Medium', '中长发': 'Medium', '长发': 'Long', '超短发': 'Very short', '超长发': 'Very long',
}
function englishTerm(value, en, table, alt) {
  if (!en || !value) return value
  return alt || table[value] || value
}
function entryName(entry, en) {
  if (typeof entry === 'string') return entry
  if (!entry || typeof entry !== 'object') return ''
  return (en && entry.name_en) ? entry.name_en : (entry.name || '')
}

function displaySub(item, en) {
  if (item.type === 'character') {
    const parts = [en ? (item.category_en || item.category) : item.category, englishTerm(item.style, en, ENGLISH_STYLE_TERMS, item.style_en)].filter(Boolean)
    return parts.join(' · ')
  }
  if (item.type === 'pose') {
    const parts = [en ? (item.angle_en || item.angle) : item.angle, en ? (item.category_en || item.category) : item.category].filter(Boolean)
    return parts.join(' · ')
  }
  if (item.type === 'costume') {
    const parts = [englishTerm(item.tier, en, ENGLISH_STYLE_TERMS, item.tier_en), en ? (item.category_en || item.category) : item.category].filter(Boolean)
    return parts.join(' · ')
  }
  if (item.type === 'portrait') {
    const parts = [englishTerm(item.hair_length, en, ENGLISH_HAIR_LENGTH_TERMS, item.hair_length_en), en ? (item.hairstyle_en || item.hairstyle) : item.hairstyle].filter(Boolean)
    return parts.join(' · ')
  }
  return ''
}

const SEND_TARGET_LABELS = Object.fromEntries(SEND_TARGETS.map((t) => [t.id, t]))

// Local outline glyphs for the inspiration surfaces. They inherit currentColor
// and share one 24px viewBox so icon-only controls keep a stable optical size.
function iconSvg(size, style, children, filled) {
  return h('svg', {
    viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': true, focusable: 'false',
    fill: filled ? 'currentColor' : 'none',
    stroke: filled ? 'none' : 'currentColor',
    strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
    style: Object.assign({ display: 'block', flex: '0 0 auto' }, style || null),
  }, ...children)
}
function SearchIcon({ size = 16, style } = {}) {
  return iconSvg(size, style, [
    h('circle', { cx: 11, cy: 11, r: 7 }),
    h('path', { d: 'M20 20l-3.6-3.6' }),
  ])
}
function CloseIcon({ size = 16, style } = {}) {
  return iconSvg(size, style, [h('path', { d: 'M6 6l12 12M18 6L6 18' })])
}
function PlusIcon({ size = 16, style } = {}) {
  return iconSvg(size, style, [h('path', { d: 'M12 5v14M5 12h14' })])
}
function CheckIcon({ size = 16, style } = {}) {
  return iconSvg(size, style, [h('path', { d: 'M5 12.5l4.5 4.5L19 7.5' })])
}
function StarIcon({ size = 16, style, filled = false } = {}) {
  return iconSvg(size, style, [h('path', { d: 'M12 3.6l2.62 5.31 5.86.85-4.24 4.13 1 5.84L12 16.95l-5.24 2.78 1-5.84L3.52 9.76l5.86-.85L12 3.6z' })], filled)
}
function InfoIcon({ size = 16, style } = {}) {
  return iconSvg(size, style, [
    h('circle', { cx: 12, cy: 12, r: 8.5 }),
    h('path', { d: 'M12 11v5' }),
    h('path', { d: 'M12 7.6h.01' }),
  ])
}
function LockIcon({ size = 16, style } = {}) {
  return iconSvg(size, style, [
    h('rect', { x: 5, y: 10.5, width: 14, height: 9.5, rx: 2.2 }),
    h('path', { d: 'M8.5 10.5V7.7a3.5 3.5 0 0 1 7 0v2.8' }),
    h('path', { d: 'M12 14.4v2.1' }),
  ])
}
function TrashIcon({ size = 16, style } = {}) {
  return iconSvg(size, style, [
    h('path', { d: 'M4 7h16' }),
    h('path', { d: 'M9 7V4h6v3' }),
    h('path', { d: 'M6 7l1 13h10l1-13' }),
    h('path', { d: 'M10 11v5M14 11v5' }),
  ])
}
function ShuffleIcon({ size = 16, style } = {}) {
  return iconSvg(size, style, [
    h('path', { d: 'M3.5 7h3.1c4.7 0 6.3 10 11 10h3' }),
    h('path', { d: 'M17.4 14l3.2 3-3.2 3' }),
    h('path', { d: 'M3.5 17h3.1c1.3 0 2.3-.5 3.2-1.4' }),
    h('path', { d: 'M14.2 8.4c.8-.9 1.9-1.4 3.4-1.4h3' }),
    h('path', { d: 'M17.4 4l3.2 3-3.2 3' }),
  ])
}
function SparkIcon({ size = 16, style } = {}) {
  return iconSvg(size, style, [
    h('path', { d: 'M12 3.5c.7 4 2.8 6.1 6.8 6.8-4 .7-6.1 2.8-6.8 6.8-.7-4-2.8-6.1-6.8-6.8 4-.7 6.1-2.8 6.8-6.8z' }),
    h('path', { d: 'M18.5 15.5v3M17 17h3' }),
  ])
}
function ChevronDownIcon({ size = 16, style } = {}) {
  return iconSvg(size, style, [h('path', { d: 'M6 9l6 6 6-6' })])
}
function LayersIcon({ size = 16, style } = {}) {
  return iconSvg(size, style, [
    h('path', { d: 'M12 3.5L21 8l-9 4.5L3 8l9-4.5z' }),
    h('path', { d: 'M3 12.5L12 17l9-4.5' }),
    h('path', { d: 'M3 16.5L12 21l9-4.5' }),
  ])
}
function ImageIcon({ size = 16, style } = {}) {
  return iconSvg(size, style, [
    h('rect', { x: 3.5, y: 5, width: 17, height: 14, rx: 2.5 }),
    h('circle', { cx: 9, cy: 10, r: 1.5 }),
    h('path', { d: 'M5.5 16.5l4.2-4.2 3.2 3 2.8-2.6 4.3 4.3' }),
  ])
}
function HistoryIcon({ size = 16, style } = {}) {
  return iconSvg(size, style, [
    h('circle', { cx: 12, cy: 12, r: 8.5 }),
    h('path', { d: 'M12 7.5V12l3 1.8' }),
  ])
}

function assetTypeLabel(type, tr) {
  return ({
    character: tr('角色卡', 'Character'),
    pose: tr('姿势', 'Pose'),
    costume: tr('服装', 'Costume'),
    portrait: tr('人像', 'Portrait'),
  }[type] || type)
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'
  return (n / (1024 * 1024)).toFixed(1) + ' MB'
}

function formatUsedTime(ts) {
  const n = Number(ts)
  if (!Number.isFinite(n) || n <= 0) return ''
  const d = new Date(n)
  const pad = (v) => String(v).padStart(2, '0')
  return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

export function InspirationTabView(ctx) {
  const { flash, onSendToWorkflow, onZoom, getActiveDraftPaths, usedTick } = ctx
  const en = uiLang === 'en'
  const tr = (zh, eng) => (en ? eng : zh)
  const flashRef = React.useRef(flash)
  flashRef.current = flash
  const getActivePathsRef = React.useRef(getActiveDraftPaths)
  getActivePathsRef.current = getActiveDraftPaths
  const openZoom = (rawUrl, caption, altText) => {
    if (!rawUrl || !onZoom) return
    onZoom({ src: proxySrc(rawUrl), caption: caption || '', alt: altText || '', fixed: true, zIndex: 10050 })
  }
  const renderZoomBtn = (rawUrl, caption, altText, iconSize = 15, decorative = false) => {
    if (!rawUrl || !onZoom) return null
    const label = tr('查看大图', 'View full image')
    return h('button', {
      type: 'button',
      className: 'tw-insp-zoom-btn',
      title: decorative ? undefined : label,
      'aria-label': decorative ? undefined : label,
      'aria-hidden': decorative ? true : undefined,
      tabIndex: decorative ? -1 : undefined,
      onClick: (e) => {
        e.stopPropagation()
        openZoom(rawUrl, caption, altText)
      },
    }, h(ZoomInIcon, { size: iconSize, strokeWidth: 2 }))
  }

  const [subTab, setSubTab] = React.useState('character') // character | pose | costume | portrait | used | favorites
  const [stats, setStats] = React.useState(null)
  const [statsError, setStatsError] = React.useState('')
  const [sfwOnly, setSfwOnly] = React.useState(true)
  const [sfwMenuOpen, setSfwMenuOpen] = React.useState(false)
  const [developer, setDeveloper] = React.useState({ loaded: false, verified: false, login: '', repoUrl: DEVELOPER_REPO_URL })
  const [devDialogOpen, setDevDialogOpen] = React.useState(false)
  const [devBusy, setDevBusy] = React.useState(false)
  const [devError, setDevError] = React.useState(null)
  const [devNotStarred, setDevNotStarred] = React.useState('')
  const [devRecheckBusy, setDevRecheckBusy] = React.useState(false)
  const [devRecheckWarning, setDevRecheckWarning] = React.useState('')

  // Search & filter state
  const [queryInput, setQueryInput] = React.useState('')
  const [filters, setFilters] = React.useState({
    category: '', style: '', gender: '',
    system: '', angle: '', poseDepth: false,
    tier: '', source: '',
    hairstyle: '', hairLength: '', popularOnly: false,
  })
  const [searchTerm, setSearchTerm] = React.useState('')
  const [offset, setOffset] = React.useState(0)
  const [randomTick, setRandomTick] = React.useState(0)
  const [searchEpoch, setSearchEpoch] = React.useState(0)
  const [items, setItems] = React.useState(null)
  const [totalMatched, setTotalMatched] = React.useState(0)
  const [loading, setLoading] = React.useState(false)
  const [errorMsg, setErrorMsg] = React.useState('')

  // Basket & recipe composer state
  const [basket, setBasket] = React.useState(() => readInitialBasket())
  const [basketOpen, setBasketOpen] = React.useState(false)
  const [recipeBusy, setRecipeBusy] = React.useState(false)
  const [sheetBusy, setSheetBusy] = React.useState(false)
  const [sendBusy, setSendBusy] = React.useState('')
  const [favSaveName, setFavSaveName] = React.useState('')
  const [saveDialogOpen, setSaveDialogOpen] = React.useState(false)

  // Favorites & Used state
  const [favorites, setFavorites] = React.useState([])
  const [favFilter, setFavFilter] = React.useState('all') // all | item | recipe
  const [favLoading, setFavLoading] = React.useState(false)
  const [usedItems, setUsedItems] = React.useState([])
  const [usedFilter, setUsedFilter] = React.useState('all') // all | item | recipe
  const [usedLoading, setUsedLoading] = React.useState(false)
  const [clearUsedConfirm, setClearUsedConfirm] = React.useState(false)
  const [cacheInfo, setCacheInfo] = React.useState(null)
  const [cacheBusy, setCacheBusy] = React.useState(false)

  // Detail modal state
  const [detailModal, setDetailModal] = React.useState(null) // { loading, item, detail, useDepth, error }

  const mountedRef = React.useRef(true)
  const studioRef = React.useRef(null)
  const revealStudioRef = React.useRef(false)
  const searchSeqRef = React.useRef(0)
  const detailSeqRef = React.useRef(0)
  const recipeSeqRef = React.useRef(0)
  const favSeqRef = React.useRef(0)
  const usedSeqRef = React.useRef(0)
  const cacheSeqRef = React.useRef(0)
  const devStatusSeqRef = React.useRef(0)
  const devVerifiedRef = React.useRef(false)
  const devRevokeRef = React.useRef(null)
  const devRecheckSeqRef = React.useRef(0)
  const sfwWrapRef = React.useRef(null)

  React.useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  // Adding an asset opens the recipe studio. When the studio sits above the
  // scroll viewport (the user added from a deeper card), bring its header into
  // view so the added slot and the next step are actually seen.
  const revealStudioIfNeeded = React.useCallback(() => {
    const el = studioRef.current
    if (!el || typeof el.scrollIntoView !== 'function') return
    const rect = el.getBoundingClientRect()
    const scroller = typeof el.closest === 'function' ? el.closest('.tw-panel-root') : null
    const view = scroller ? scroller.getBoundingClientRect() : null
    const top = view ? view.top : 0
    const bottom = view ? view.bottom : (window.innerHeight || 0)
    if (rect.top < top || rect.top >= bottom - 80) {
      const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      el.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
    }
  }, [])

  const isStudioHeaderVisible = React.useCallback(() => {
    const el = studioRef.current
    if (!el || typeof el.getBoundingClientRect !== 'function') return true
    const rect = el.getBoundingClientRect()
    const scroller = typeof el.closest === 'function' ? el.closest('.tw-panel-root') : null
    const view = scroller ? scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight || 0 }
    return rect.top >= view.top && rect.top < view.bottom - 80
  }, [])

  React.useEffect(() => {
    if (!basketOpen || !revealStudioRef.current) return undefined
    revealStudioRef.current = false
    if (typeof window.requestAnimationFrame !== 'function') {
      revealStudioIfNeeded()
      return undefined
    }
    const id = window.requestAnimationFrame(revealStudioIfNeeded)
    return () => window.cancelAnimationFrame(id)
  }, [basketOpen, revealStudioIfNeeded])

  React.useEffect(() => {
    if (!detailModal && !sfwMenuOpen && !devDialogOpen) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (detailModal) setDetailModal(null)
        else if (devDialogOpen && !devBusy) setDevDialogOpen(false)
        else if (sfwMenuOpen) {
          setSfwMenuOpen(false)
          setDevRecheckWarning('')
        }
      }
    }
    const onPointerDown = (e) => {
      if (sfwMenuOpen && sfwWrapRef.current && !sfwWrapRef.current.contains(e.target)) {
        setSfwMenuOpen(false)
        setDevRecheckWarning('')
      }
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [detailModal, sfwMenuOpen, devDialogOpen, devBusy])

  // Persist basket & SFW preference. The preference is only honored while the
  // server has an active developer verification; locking removes it.
  React.useEffect(() => {
    try { window.localStorage.setItem(BASKET_KEY, JSON.stringify(basket)) } catch { /* ignore */ }
  }, [basket])
  React.useEffect(() => {
    if (!developer.loaded || !developer.verified) return
    try { window.localStorage.setItem(SFW_KEY, sfwOnly ? '1' : '0') } catch { /* ignore */ }
  }, [sfwOnly, developer.loaded, developer.verified])

  const refreshFavorites = React.useCallback(async () => {
    const seq = ++favSeqRef.current
    setFavLoading(true)
    try {
      const data = await call('GET', '/inspiration/favorites')
      if (mountedRef.current && seq === favSeqRef.current) {
        setFavorites(Array.isArray(data && data.items) ? data.items : [])
      }
    } catch { /* ignore */ } finally {
      if (mountedRef.current && seq === favSeqRef.current) setFavLoading(false)
    }
  }, [])

  const refreshUsed = React.useCallback(async () => {
    const seq = ++usedSeqRef.current
    setUsedLoading(true)
    try {
      const data = await call('GET', '/inspiration/used')
      if (mountedRef.current && seq === usedSeqRef.current) {
        setUsedItems(Array.isArray(data && data.items) ? data.items : [])
      }
    } catch { /* ignore */ } finally {
      if (mountedRef.current && seq === usedSeqRef.current) setUsedLoading(false)
    }
  }, [])

  // --- Developer mode: explicit consent -> local gh star check -> reveal SFW ---
  const purgeNsfwBasket = React.useCallback(() => {
    setBasket((prev) => {
      const nextSlots = {}
      let changed = false
      for (const key of ['character', 'portrait', 'costume', 'pose']) {
        const item = prev.slots[key]
        if (!item) continue
        if (item.is_nsfw) changed = true
        else nextSlots[key] = item
      }
      if (!changed) return prev
      return Object.assign({}, prev, { slots: nextSlots })
    })
  }, [])

  const clearNsfwClientState = React.useCallback(() => {
    setItems((prev) => (Array.isArray(prev) ? prev.filter((item) => !item.is_nsfw && !item.isNsfw) : prev))
    setFavorites((prev) => prev.filter((item) => !item.is_nsfw && !item.isNsfw))
    setUsedItems((prev) => prev.filter((item) => !item.is_nsfw && !item.isNsfw))
    purgeNsfwBasket()
  }, [purgeNsfwBasket])

  const lockDeveloperLocal = React.useCallback((message, opts = {}) => {
    // Invalidate requests that may have started while developer mode was still
    // active, then restart the safe search and reload the visible lists.
    devVerifiedRef.current = false
    devStatusSeqRef.current += 1
    devRecheckSeqRef.current += 1
    searchSeqRef.current += 1
    detailSeqRef.current += 1
    recipeSeqRef.current += 1
    favSeqRef.current += 1
    usedSeqRef.current += 1
    setLoading(false)
    setFavLoading(false)
    setUsedLoading(false)
    setRecipeBusy(false)
    setSheetBusy(false)
    setSendBusy('')
    setDeveloper((prev) => ({
      loaded: true,
      verified: false,
      login: '',
      repoUrl: (prev && prev.repoUrl) || DEVELOPER_REPO_URL,
    }))
    setSfwOnly(true)
    setSfwMenuOpen(false)
    setDetailModal(null)
    setDevDialogOpen(false)
    setDevBusy(false)
    setDevError(null)
    setDevNotStarred('')
    setDevRecheckBusy(false)
    setDevRecheckWarning('')
    clearNsfwClientState()
    setSearchEpoch((value) => value + 1)
    try { window.localStorage.removeItem(SFW_KEY) } catch { /* ignore */ }
    if (opts.refresh !== false) {
      refreshFavorites()
      refreshUsed()
    }
    if (message && flashRef.current) flashRef.current(message, c.warn)
  }, [clearNsfwClientState, refreshFavorites, refreshUsed])

  const refreshDeveloperStatus = React.useCallback(async () => {
    const seq = ++devStatusSeqRef.current
    try {
      const data = await call('GET', '/inspiration/developer')
      if (!mountedRef.current || seq !== devStatusSeqRef.current) return
      const verified = Boolean(data && data.verified === true)
      if (verified) {
        devVerifiedRef.current = true
        setDeveloper({
          loaded: true,
          verified: true,
          login: String(data.login || ''),
          repoUrl: String(data.repoUrl || DEVELOPER_REPO_URL),
        })
        setDevDialogOpen(false)
        setDevBusy(false)
        setDevError(null)
        setDevNotStarred('')
        setSfwOnly(readSavedSfw())
        refreshFavorites()
        refreshUsed()
      } else {
        // If this tab was previously unlocked, a re-check that reports locked
        // must invalidate in-flight 18+ requests and restart a safe search.
        // Initial mount already starts in SFW mode, so it needs no extra fetch.
        if (devVerifiedRef.current) {
          lockDeveloperLocal()
          return
        }
        setDeveloper((prev) => ({
          loaded: true,
          verified: false,
          login: '',
          repoUrl: String((data && data.repoUrl) || (prev && prev.repoUrl) || DEVELOPER_REPO_URL),
        }))
        setSfwOnly(true)
        setSfwMenuOpen(false)
        setDetailModal(null)
        clearNsfwClientState()
        try { window.localStorage.removeItem(SFW_KEY) } catch { /* ignore */ }
      }
    } catch {
      if (!mountedRef.current || seq !== devStatusSeqRef.current) return
      // Fail closed: if status cannot be read, keep safe mode enforced.
      if (devVerifiedRef.current) {
        lockDeveloperLocal()
        return
      }
      setDeveloper((prev) => ({ loaded: true, verified: false, login: '', repoUrl: (prev && prev.repoUrl) || DEVELOPER_REPO_URL }))
      setSfwOnly(true)
      setSfwMenuOpen(false)
      setDetailModal(null)
      clearNsfwClientState()
      try { window.localStorage.removeItem(SFW_KEY) } catch { /* ignore */ }
    }
  }, [refreshFavorites, refreshUsed, clearNsfwClientState, lockDeveloperLocal])

  const describeDevError = (err) => {
    const code = String((err && err.payload && err.payload.code) || '')
    if (code === 'gh_missing') {
      return tr('未找到本机 GitHub CLI（gh）。请先安装 GitHub CLI 并执行 gh auth login，再重试。',
        'GitHub CLI (gh) was not found. Install GitHub CLI and run gh auth login, then retry.')
    }
    if (code === 'gh_unauthenticated') {
      return tr('本机 gh 尚未登录 GitHub。请在终端运行 gh auth login 后重试。',
        'The local gh CLI is not signed in. Run gh auth login in a terminal, then retry.')
    }
    if (code === 'gh_timeout') {
      return tr('验证超时，请检查网络后重试。', 'Verification timed out. Check your network and retry.')
    }
    if (code === 'invalid_response') {
      return tr('GitHub CLI 返回了无法识别的验证结果，请更新 gh 后重试。',
        'GitHub CLI returned an unexpected verification result. Update gh and retry.')
    }
    if (code === 'gh_failed') {
      return tr('GitHub CLI 验证失败，请检查网络或 gh 登录状态后重试。',
        'Verification failed. Check your network or gh sign-in, then retry.')
    }
    if (code === 'gh_aborted') {
      return tr('验证已取消。', 'Verification was cancelled.')
    }
    return tr('验证失败：', 'Verification failed: ') + String((err && err.message) || err)
  }

  const openDeveloperDialog = () => {
    setDevError(null)
    setDevNotStarred('')
    setDevDialogOpen(true)
  }

  const verifyDeveloper = async () => {
    if (devBusy) return
    const seq = ++devStatusSeqRef.current
    setDevBusy(true)
    setDevError(null)
    setDevNotStarred('')
    try {
      // A previous exit may still be revoking on the server. Wait for it so a
      // slow revoke cannot land after (and undo) this fresh verification.
      if (devRevokeRef.current) {
        try { await devRevokeRef.current } catch { /* ignore */ }
        if (!mountedRef.current || seq !== devStatusSeqRef.current) return
      }
      const res = await call('POST', '/inspiration/developer/authorize', { consent: true })
      if (!mountedRef.current || seq !== devStatusSeqRef.current) return
      setDevBusy(false)
      if (res && res.verified) {
        devVerifiedRef.current = true
        setDeveloper({
          loaded: true,
          verified: true,
          login: String(res.login || ''),
          repoUrl: String(res.repoUrl || DEVELOPER_REPO_URL),
        })
        setSfwOnly(true)
        setDevDialogOpen(false)
        setSfwMenuOpen(true)
        setDevRecheckBusy(false)
        setDevRecheckWarning('')
        refreshFavorites()
        refreshUsed()
        if (flashRef.current) {
          flashRef.current(tr('开发者模式已开启，内容安全设置已显示', 'Developer mode enabled — content safety settings revealed'), c.ok)
        }
      } else {
        setDevNotStarred(String((res && res.login) || ''))
      }
    } catch (err) {
      if (!mountedRef.current || seq !== devStatusSeqRef.current) return
      setDevBusy(false)
      setDevError(describeDevError(err))
    }
  }

  const exitDeveloperMode = async () => {
    // Lock the UI immediately; a slow/hung revoke request must not leave the
    // SFW setting usable in the meantime.
    lockDeveloperLocal(tr('已退出开发者模式，SFW 安全模式已重新锁定', 'Developer mode exited — SFW safe mode is locked on again'), { refresh: false })
    const revokePromise = call('POST', '/inspiration/developer/revoke', {}).catch(() => {})
    devRevokeRef.current = revokePromise
    try { await revokePromise } finally {
      if (devRevokeRef.current === revokePromise) devRevokeRef.current = null
    }
    if (!mountedRef.current) return
    refreshFavorites()
    refreshUsed()
  }

  const handleDeveloperLocked = React.useCallback((err) => {
    if (!(err && err.payload && err.payload.code === 'developer_mode_required')) return false
    lockDeveloperLocal(tr('开发者模式已失效，已切回 SFW 安全模式', 'Developer mode expired — switched back to SFW safe mode'))
    return true
  }, [lockDeveloperLocal])

  const recheckDeveloper = React.useCallback(async () => {
    if (!devVerifiedRef.current || !mountedRef.current) return { verified: devVerifiedRef.current }
    const seq = ++devRecheckSeqRef.current
    setDevRecheckBusy(true)
    setDevRecheckWarning('')
    const failureMessage = (code) => {
      const info = describeDevError(code ? { payload: { code }, message: code } : {})
      return tr('Star 复查未完成：', 'Star recheck was inconclusive: ') + info
        + (en ? ' This session stays verified.' : '已保留当前会话的验证状态。')
    }
    try {
      const res = await call('POST', '/inspiration/developer/recheck', {})
      if (!mountedRef.current || seq !== devRecheckSeqRef.current) return { stale: true, verified: devVerifiedRef.current }
      setDevRecheckBusy(false)
      if (!res || res.verified !== true) {
        const msg = res && res.recheck === 'unstarred'
          ? tr('GitHub Star 已取消，开发者模式已重新锁定', 'GitHub star removed — developer mode locked again')
          : tr('开发者模式已失效，已切回 SFW 安全模式', 'Developer mode expired — switched back to SFW safe mode')
        lockDeveloperLocal(msg)
        return { verified: false }
      }
      if (res.recheck === 'error' || res.recheck === 'unavailable') {
        setDevRecheckWarning(failureMessage(String(res.recheckError || '')))
      }
      if (res.login) {
        setDeveloper((prev) => (prev.verified && prev.login !== res.login ? Object.assign({}, prev, { login: res.login }) : prev))
      }
      return { verified: true, recheck: String(res.recheck || '') }
    } catch (err) {
      if (!mountedRef.current || seq !== devRecheckSeqRef.current) return { stale: true, verified: devVerifiedRef.current }
      setDevRecheckBusy(false)
      if (handleDeveloperLocked(err)) return { verified: false }
      // A failed recheck request is inconclusive; never lock the session for it.
      setDevRecheckWarning(tr('无法复查 GitHub Star（无法连接工作台服务），已保留当前会话的验证状态。',
        'Could not recheck the GitHub star (workbench service unreachable); this session stays verified.'))
      return { verified: true, recheck: 'error' }
    }
  }, [en, handleDeveloperLocked, lockDeveloperLocal])

  const toggleSfwMenu = () => {
    if (sfwMenuOpen) {
      setSfwMenuOpen(false)
      return
    }
    setSfwMenuOpen(true)
    if (devVerifiedRef.current) recheckDeveloper()
  }

  const closeSfwMenu = () => {
    setSfwMenuOpen(false)
    setDevRecheckWarning('')
  }

  React.useEffect(() => {
    refreshDeveloperStatus()
  }, [refreshDeveloperStatus])

  const refreshCacheInfo = React.useCallback(async () => {
    const seq = ++cacheSeqRef.current
    try {
      const activePaths = typeof getActivePathsRef.current === 'function' ? getActivePathsRef.current() : []
      const data = await call('POST', '/inspiration/cache/cleanup', { dryRun: true, activePaths })
      if (mountedRef.current && seq === cacheSeqRef.current) setCacheInfo(data)
    } catch { /* ignore */ }
  }, [])

  const refreshStats = React.useCallback(() => {
    call('GET', '/inspiration/stats')
      .then((data) => { if (mountedRef.current) { setStats(data); setStatsError('') } })
      .catch((err) => { if (mountedRef.current) setStatsError(String((err && err.message) || err)) })
  }, [])

  // Load stats, favorites, and used index once
  React.useEffect(() => {
    let alive = true
    const initFavSeq = ++favSeqRef.current
    const initUsedSeq = ++usedSeqRef.current
    refreshStats()
    setFavLoading(true)
    call('GET', '/inspiration/favorites')
      .then((data) => {
        if (alive && initFavSeq === favSeqRef.current) {
          setFavorites(Array.isArray(data && data.items) ? data.items : [])
        }
      })
      .catch(() => {})
      .finally(() => { if (alive && initFavSeq === favSeqRef.current) setFavLoading(false) })
    setUsedLoading(true)
    call('GET', '/inspiration/used')
      .then((data) => {
        if (alive && initUsedSeq === usedSeqRef.current) {
          setUsedItems(Array.isArray(data && data.items) ? data.items : [])
        }
      })
      .catch(() => {})
      .finally(() => { if (alive && initUsedSeq === usedSeqRef.current) setUsedLoading(false) })
    return () => { alive = false }
  }, [])

  React.useEffect(() => {
    if (!usedTick) return
    refreshUsed()
    if (subTab === 'used') refreshCacheInfo()
  }, [usedTick, subTab, refreshUsed, refreshCacheInfo])

  // Search effect with monotonic sequence guard
  const fetchSearch = React.useCallback((kind, opts = {}) => {
    if (kind === 'favorites' || kind === 'used') return
    const seq = ++searchSeqRef.current
    setLoading(true)
    setErrorMsg('')
    const isRandom = Boolean(opts.random)
    const body = {
      kind,
      query: opts.query !== undefined ? opts.query : searchTerm,
      limit: 12,
      offset: isRandom ? 0 : (opts.offset !== undefined ? opts.offset : offset),
      random: isRandom,
      includeNsfw: !sfwOnly,
    }
    if (kind === 'character') {
      if (filters.category) body.category = filters.category
      if (filters.style) body.style = filters.style
      if (filters.gender) body.gender = filters.gender
    } else if (kind === 'pose') {
      if (filters.system) body.system = filters.system
      if (filters.category) body.category = filters.category
      if (filters.angle) body.angle = filters.angle
      body.useDepth = Boolean(filters.poseDepth)
    } else if (kind === 'costume') {
      if (filters.tier) body.tier = filters.tier
      if (filters.source) body.source = filters.source
      if (filters.category) body.category = filters.category
    } else if (kind === 'portrait') {
      if (filters.hairstyle) body.hairstyle = filters.hairstyle
      if (filters.hairLength) body.hairLength = filters.hairLength
      if (filters.popularOnly) body.popularOnly = true
    }
    call('POST', '/inspiration/search', body)
      .then((res) => {
        if (!mountedRef.current || seq !== searchSeqRef.current) return
        setItems(Array.isArray(res && res.items) ? res.items : [])
        setTotalMatched(Number(res && res.total_matched) || 0)
      })
      .catch((err) => {
        if (!mountedRef.current || seq !== searchSeqRef.current) return
        if (handleDeveloperLocked(err)) return
        setItems([])
        setTotalMatched(0)
        setErrorMsg(String((err && err.message) || err))
      })
      .finally(() => {
        if (mountedRef.current && seq === searchSeqRef.current) setLoading(false)
      })
  }, [searchTerm, offset, sfwOnly, filters, handleDeveloperLocked])

  React.useEffect(() => {
    if (subTab === 'favorites' || subTab === 'used') return
    fetchSearch(subTab, { random: randomTick > 0 })
  }, [subTab, searchTerm, offset, sfwOnly, filters, randomTick, searchEpoch, fetchSearch])

  const switchSubTab = (next) => {
    if (next === subTab) return
    searchSeqRef.current += 1
    setSubTab(next)
    setQueryInput('')
    setSearchTerm('')
    setOffset(0)
    setRandomTick(0)
    setClearUsedConfirm(false)
    setItems(next === 'favorites' || next === 'used' ? [] : null)
    setErrorMsg('')
    setFilters((prev) => ({
      category: '', style: '', gender: '',
      system: '', angle: '', poseDepth: prev.poseDepth,
      tier: '', source: '',
      hairstyle: '', hairLength: '', popularOnly: false,
    }))
    if (next === 'favorites') refreshFavorites()
    if (next === 'used') {
      refreshUsed()
      refreshCacheInfo()
    }
  }

  const applyFilter = (patch) => {
    setOffset(0)
    setRandomTick(0)
    setFilters((prev) => Object.assign({}, prev, patch))
  }

  const triggerSearch = () => {
    setOffset(0)
    setRandomTick(0)
    setSearchTerm(queryInput.trim())
  }

  const triggerRandom = () => {
    setOffset(0)
    setRandomTick((v) => v + 1)
  }

  const clearSearch = () => {
    setQueryInput('')
    if (searchTerm) {
      setSearchTerm('')
      setOffset(0)
      setRandomTick(0)
    }
  }

  const resetFilters = () => {
    setQueryInput('')
    setSearchTerm('')
    setOffset(0)
    setRandomTick(0)
    setFilters((prev) => ({
      category: '', style: '', gender: '',
      system: '', angle: '', poseDepth: prev.poseDepth,
      tier: '', source: '',
      hairstyle: '', hairLength: '', popularOnly: false,
    }))
  }

  const favIdSet = React.useMemo(() => new Set(favorites.map((f) => f.id)), [favorites])
  const orderedRefs = React.useMemo(
    () => orderedRefsFromSlots(basket.slots, basket.useDepth),
    [basket.slots, basket.useDepth],
  )
  const basketCount = Object.values(basket.slots).filter(Boolean).length
  const basketSig = orderedRefs.map((ref) => ref.type + ':' + ref.id + ':' + (ref.variant || '')).join('|')
    + '|' + basket.stylePreset + '|' + basket.lang + (basket.useDepth ? '|depth' : '')
  const [promptStale, setPromptStale] = React.useState(false)
  const promptTrackRef = React.useRef({ prompt: basket.prompt, sig: basketSig })
  const promptFreshRef = React.useRef(false)
  React.useEffect(() => {
    const prev = promptTrackRef.current
    const promptChanged = basket.prompt !== prev.prompt
    const sigChanged = basketSig !== prev.sig
    promptTrackRef.current = { prompt: basket.prompt, sig: basketSig }
    if (promptFreshRef.current) {
      // A generated or restored prompt belongs to the inputs it was built for,
      // even when its text happens to equal the previous prompt.
      promptFreshRef.current = false
      if (promptStale) setPromptStale(false)
    } else if (promptChanged) {
      // Hand edits belong to the current inputs; changing references or
      // options later marks the prompt stale.
      if (promptStale) setPromptStale(false)
    } else if (sigChanged) {
      const stale = Boolean(String(basket.prompt || '').trim())
      if (stale !== promptStale) setPromptStale(stale)
    }
  }, [basket.prompt, basketSig, promptStale])
  const favTabCount = React.useMemo(
    () => favorites.filter((fav) => !(sfwOnly && fav.is_nsfw)).length,
    [favorites, sfwOnly],
  )
  const usedTabCount = React.useMemo(
    () => usedItems.filter((entry) => !(sfwOnly && entry.is_nsfw)).length,
    [usedItems, sfwOnly],
  )
  const hasActiveFilters = Boolean(
    queryInput.trim() || searchTerm
    || filters.category || filters.style || filters.gender || filters.system || filters.angle
    || filters.tier || filters.source || filters.hairstyle || filters.hairLength || filters.popularOnly,
  )

  const isItemInBasket = (item) => {
    const key = slotKeyForType(item.type)
    const cur = basket.slots[key]
    if (!cur || cur.id !== (item.itemId || item.id)) return false
    if (key !== 'pose') return true
    const wantDepth = item.variant ? item.variant === 'depth' : Boolean(filters.poseDepth)
    return (cur.variant === 'depth') === wantDepth
  }

  const setBasketPoseDepth = (next) => {
    const depth = Boolean(next)
    setBasket((prev) => {
      const pose = prev.slots.pose
      const nextSlots = pose
        ? Object.assign({}, prev.slots, { pose: Object.assign({}, pose, { variant: depth ? 'depth' : 'default' }) })
        : prev.slots
      return Object.assign({}, prev, { useDepth: depth, slots: nextSlots })
    })
  }

  const toggleBasketItem = (item, explicitDepth) => {
    const key = slotKeyForType(item.type)
    const forceDepth = key === 'pose'
      ? (explicitDepth !== undefined ? Boolean(explicitDepth) : (item.variant ? item.variant === 'depth' : Boolean(filters.poseDepth)))
      : false
    const normalized = normalizeBasketItem(item, key === 'pose' ? forceDepth : undefined)
    if (!normalized) return
    recipeSeqRef.current += 1
    const existing = basket.slots[key]
    const removing = Boolean(existing && existing.id === normalized.id && (key !== 'pose' || existing.variant === normalized.variant))
    setBasket((prev) => {
      const nextSlots = Object.assign({}, prev.slots)
      const cur = nextSlots[key]
      if (cur && cur.id === normalized.id && (key !== 'pose' || cur.variant === normalized.variant)) {
        delete nextSlots[key]
        return Object.assign({}, prev, { slots: nextSlots })
      }
      nextSlots[key] = normalized
      const nextUseDepth = key === 'pose' ? (normalized.variant === 'depth') : prev.useDepth
      return Object.assign({}, prev, { slots: nextSlots, useDepth: nextUseDepth })
    })
    if (!removing) {
      if (basketOpen) {
        if (!isStudioHeaderVisible() && flashRef.current) {
          const addedName = (en && normalized.name_en) ? normalized.name_en : (normalized.label || '')
          flashRef.current(tr('已加入组合篮：', 'Added to basket: ') + addedName, c.ok)
        }
      } else {
        revealStudioRef.current = true
        setBasketOpen(true)
      }
    }
  }

  const removeBasketSlot = (key) => {
    recipeSeqRef.current += 1
    setBasket((prev) => {
      const nextSlots = Object.assign({}, prev.slots)
      delete nextSlots[key]
      return Object.assign({}, prev, { slots: nextSlots })
    })
  }

  const clearBasket = () => {
    recipeSeqRef.current += 1
    setBasket((prev) => Object.assign({}, prev, { slots: {}, prompt: '' }))
  }

  const toggleFavoriteItem = async (item, explicitDepth) => {
    const fid = itemFavId(item)
    const exists = favIdSet.has(fid)
    try {
      if (exists) {
        const seq = ++favSeqRef.current
        const res = await call('POST', '/inspiration/favorites/delete', { id: fid })
        if (mountedRef.current && seq === favSeqRef.current) {
          setFavorites(Array.isArray(res && res.items) ? res.items : [])
        }
        if (flashRef.current) flashRef.current(tr('已取消收藏', 'Removed from favorites'))
      } else {
        const seq = ++favSeqRef.current
        const forceDepth = item.type === 'pose'
          ? (explicitDepth !== undefined ? Boolean(explicitDepth) : (item.variant ? item.variant === 'depth' : Boolean(filters.poseDepth)))
          : undefined
        const normalized = normalizeBasketItem(item, forceDepth)
        if (!normalized) return
        const payload = buildInspirationFavoriteItemPayload(item, normalized, fid)
        const res = await call('POST', '/inspiration/favorites', payload)
        if (mountedRef.current && seq === favSeqRef.current) {
          setFavorites(Array.isArray(res && res.items) ? res.items : [])
        }
        if (flashRef.current) flashRef.current(tr('已保存到灵感收藏夹', 'Saved to inspiration favorites'), c.ok)
      }
    } catch (err) {
      if (!handleDeveloperLocked(err) && flashRef.current) flashRef.current(String((err && err.message) || err), c.error)
    }
  }

  const saveBasketRecipeFavorite = async () => {
    if (!orderedRefs.length) return
    const name = favSaveName.trim()
      || orderedRefs.map((r) => r.label.split(' · ')[0]).slice(0, 3).join(' + ')
      || tr('灵感配方', 'Inspiration recipe')
    const id = 'recipe:' + Date.now() + '-' + Math.random().toString(36).slice(2, 8)
    const payload = {
      id,
      kind: 'recipe',
      name,
      mode: basket.slots.character ? 'character' : 'mix',
      stylePreset: basket.stylePreset,
      lang: basket.lang,
      useDepth: basket.useDepth,
      prompt: basket.prompt,
      refs: orderedRefs,
      slots: basket.slots,
    }
    try {
      const seq = ++favSeqRef.current
      const res = await call('POST', '/inspiration/favorites', payload)
      if (mountedRef.current && seq === favSeqRef.current) {
        setFavorites(Array.isArray(res && res.items) ? res.items : [])
      }
      setSaveDialogOpen(false)
      setFavSaveName('')
      if (flashRef.current) flashRef.current(tr('已保存当前配方到收藏夹', 'Saved recipe to favorites'), c.ok)
    } catch (err) {
      if (!handleDeveloperLocked(err) && flashRef.current) flashRef.current(String((err && err.message) || err), c.error)
    }
  }

  const deleteFavoriteById = async (id) => {
    try {
      const seq = ++favSeqRef.current
      const res = await call('POST', '/inspiration/favorites/delete', { id })
      if (mountedRef.current && seq === favSeqRef.current) {
        setFavorites(Array.isArray(res && res.items) ? res.items : [])
      }
      if (flashRef.current) flashRef.current(tr('已删除收藏', 'Deleted favorite'))
    } catch (err) {
      if (flashRef.current) flashRef.current(String((err && err.message) || err), c.error)
    }
  }

  const deleteUsedById = async (id) => {
    const seq = ++usedSeqRef.current
    try {
      const res = await call('POST', '/inspiration/used/delete', { id })
      if (mountedRef.current && seq === usedSeqRef.current) {
        setUsedItems(Array.isArray(res && res.items) ? res.items : [])
      }
      if (flashRef.current) flashRef.current(tr('已删除该条使用记录', 'Removed used entry'))
    } catch (err) {
      if (flashRef.current) flashRef.current(String((err && err.message) || err), c.error)
    }
  }

  const clearAllUsed = async () => {
    setClearUsedConfirm(false)
    const seq = ++usedSeqRef.current
    try {
      await call('POST', '/inspiration/used/clear', {})
      if (mountedRef.current && seq === usedSeqRef.current) setUsedItems([])
      if (flashRef.current) flashRef.current(tr('已清空使用记录（不影响收藏夹和草稿）', 'Cleared used index (favorites and drafts untouched)'), c.ok)
    } catch (err) {
      if (flashRef.current) flashRef.current(String((err && err.message) || err), c.error)
    }
  }

  const runCacheCleanup = async () => {
    const seq = ++cacheSeqRef.current
    setCacheBusy(true)
    try {
      const activePaths = typeof getActivePathsRef.current === 'function' ? getActivePathsRef.current() : []
      const res = await call('POST', '/inspiration/cache/cleanup', { dryRun: false, activePaths })
      if (mountedRef.current && seq === cacheSeqRef.current) setCacheInfo(res)
      if (flashRef.current) {
        if (res && res.removedFiles > 0) {
          flashRef.current(
            tr('已清理 ' + res.removedFiles + ' 张未使用的下载图，释放 ' + formatBytes(res.freedBytes) + '；使用记录已保留',
              'Cleaned ' + res.removedFiles + ' unused image(s), freed ' + formatBytes(res.freedBytes) + '; history kept'),
            c.ok,
          )
        } else {
          flashRef.current(tr('没有可清理的下载图（正在草稿里使用或刚下载）', 'No removable images (in active drafts or recently downloaded)'))
        }
      }
    } catch (err) {
      if (flashRef.current) flashRef.current(String((err && err.message) || err), c.error)
    } finally {
      if (mountedRef.current) setCacheBusy(false)
    }
  }

  const generateRecipe = async (useRandom = false) => {
    const seq = ++recipeSeqRef.current
    setRecipeBusy(true)
    try {
      const body = {
        useDepth: basket.useDepth,
        stylePreset: basket.stylePreset,
        lang: basket.lang,
        includeNsfw: !sfwOnly,
        random: Boolean(useRandom),
      }
      if (basket.slots.character) body.characterId = basket.slots.character.id
      if (basket.slots.portrait) body.portraitId = basket.slots.portrait.id
      if (basket.slots.costume) body.costumeId = basket.slots.costume.id
      if (basket.slots.pose) body.poseId = basket.slots.pose.id
      if (!useRandom && !body.characterId && !body.portraitId && !body.costumeId && !body.poseId) {
        body.random = true
      }
      const res = await call('POST', '/inspiration/recipe', body)
      if (!mountedRef.current || seq !== recipeSeqRef.current) return
      promptFreshRef.current = true
      const refImages = Array.isArray(res && res.reference_images) ? res.reference_images : []
      setBasket((prev) => {
        const nextSlots = Object.assign({}, prev.slots)
        for (const ref of refImages) {
          const key = ref.role === 'character_sheet' ? 'character' : ref.role
          if (['character', 'portrait', 'costume', 'pose'].includes(key)) {
            const existing = nextSlots[key]
            const merged = Object.assign({}, existing && existing.id === ref.id ? existing : null, { type: key }, ref)
            nextSlots[key] = normalizeBasketItem(merged, key === 'pose' ? prev.useDepth : undefined)
          }
        }
        return Object.assign({}, prev, {
          slots: nextSlots,
          prompt: String((res && res.prompt) || ''),
        })
      })
      setBasketOpen(true)
      if (flashRef.current) flashRef.current(tr('已生成搭配配方与提示词', 'Recipe and prompt generated'), c.ok)
    } catch (err) {
      if (mountedRef.current && seq === recipeSeqRef.current && flashRef.current) {
        if (!handleDeveloperLocked(err)) flashRef.current(String((err && err.message) || err), c.error)
      }
    } finally {
      if (mountedRef.current && seq === recipeSeqRef.current) setRecipeBusy(false)
    }
  }

  const generateSheetPrompt = async () => {
    const seq = ++recipeSeqRef.current
    setSheetBusy(true)
    try {
      const charItem = basket.slots.character
      const body = {
        template: basket.sheetTemplate || 'outfit',
        lang: basket.lang,
        style: (charItem && charItem.style === '二次元') ? '二次元' : '写实',
        baseCharacterId: charItem ? charItem.id : '',
        referenceCount: orderedRefs.length > 0 ? Math.min(4, orderedRefs.length) : 0,
      }
      const res = await call('POST', '/inspiration/sheet-prompt', body)
      if (!mountedRef.current || seq !== recipeSeqRef.current) return
      const promptText = String((res && (res.prompt || res.text)) || '')
      if (promptText) {
        promptFreshRef.current = true
        setBasket((prev) => Object.assign({}, prev, { prompt: promptText }))
        setBasketOpen(true)
        if (flashRef.current) flashRef.current(tr('已生成角色设定卡提示词', 'Character sheet prompt generated'), c.ok)
      }
    } catch (err) {
      if (mountedRef.current && seq === recipeSeqRef.current && flashRef.current) {
        flashRef.current(String((err && err.message) || err), c.error)
      }
    } finally {
      if (mountedRef.current && seq === recipeSeqRef.current) setSheetBusy(false)
    }
  }

  const openDetail = (item) => {
    const seq = ++detailSeqRef.current
    const initialDepth = item.type === 'pose' && (Boolean(filters.poseDepth) || item.variant === 'depth')
    const itemId = item.itemId || item.id
    setDetailModal({ loading: true, item, detail: null, useDepth: initialDepth, error: '' })
    call('GET', '/inspiration/item?type=' + encodeURIComponent(item.type) + '&id=' + encodeURIComponent(itemId) + '&useDepth=' + (initialDepth ? '1' : '0'))
      .then((detail) => {
        if (!mountedRef.current || seq !== detailSeqRef.current) return
        setDetailModal((prev) => (prev ? Object.assign({}, prev, { loading: false, detail }) : null))
      })
      .catch((err) => {
        if (!mountedRef.current || seq !== detailSeqRef.current) return
        if (handleDeveloperLocked(err)) return
        setDetailModal((prev) => (prev ? Object.assign({}, prev, { loading: false, error: String((err && err.message) || err) }) : null))
      })
  }

  const handleSend = async (targetId, sourceItems, rawPrompt, label, meta, busyKey) => {
    const spec = SEND_TARGETS.find((t) => t.id === targetId)
    if (!spec || !onSendToWorkflow) return
    const refs = Array.isArray(sourceItems) ? sourceItems.filter(Boolean) : []
    const limited = spec.needImages ? refs.slice(0, spec.maxImages) : []
    const adaptedPrompt = adaptInspirationPrompt(rawPrompt, targetId, limited.length)
    if (spec.needImages && !limited.length) {
      if (flashRef.current) flashRef.current(tr('请先选择至少一张参考图', 'Select at least one reference image first'), c.warn)
      return
    }
    if (!spec.needImages && !adaptedPrompt) {
      if (flashRef.current) flashRef.current(tr('请先生成或填写提示词', 'Generate or enter a prompt first'), c.warn)
      return
    }
    const cleanMeta = targetId === 'image'
      ? Object.assign({}, meta || null, { slots: {} })
      : (meta || null)
    const cleanLabel = targetId === 'image' ? '' : (label || '')
    setSendBusy(busyKey || targetId)
    try {
      await onSendToWorkflow({
        target: targetId,
        items: limited,
        prompt: adaptedPrompt,
        rawPrompt: String(rawPrompt || ''),
        label: cleanLabel,
        meta: cleanMeta,
      })
      setDetailModal(null)
    } catch (err) {
      if (handleDeveloperLocked(err)) return
      if (flashRef.current) flashRef.current(String((err && err.message) || err), c.error)
    } finally {
      if (mountedRef.current) setSendBusy('')
    }
  }

  const restoreFavoriteToBasket = (fav) => {
    if (fav.kind === 'recipe') {
      promptFreshRef.current = true
      setBasket((prev) => Object.assign({}, prev, {
        slots: fav.slots && typeof fav.slots === 'object' ? Object.assign({}, fav.slots) : {},
        useDepth: Boolean(fav.useDepth),
        stylePreset: fav.stylePreset || prev.stylePreset,
        lang: fav.lang || prev.lang,
        prompt: fav.prompt || '',
      }))
      setBasketOpen(true)
      if (flashRef.current) flashRef.current(tr('已载入配方到组合篮', 'Loaded recipe into basket'), c.ok)
      return
    }
    const first = Array.isArray(fav.refs) && fav.refs[0] ? fav.refs[0] : fav
    if (!first) return
    // "Add" from Favorites/Used must keep an already-added item in the
    // basket; toggleBasketItem would otherwise remove it on the second click.
    const key = slotKeyForType(first.type)
    const cur = basket.slots[key]
    const firstId = first.itemId || first.id
    const wantDepth = key === 'pose' && (first.variant ? first.variant === 'depth' : Boolean(filters.poseDepth))
    const variantMatches = key !== 'pose' || Boolean(cur && ((cur.variant === 'depth') === Boolean(wantDepth)))
    if (!(cur && cur.id === firstId && variantMatches)) toggleBasketItem(first)
    setBasketOpen(true)
  }

  // Sub-filter options derived from live stats
  const charCategories = (stats && Array.isArray(stats.character_categories)) ? stats.character_categories : []
  const poseSystems = (stats && Array.isArray(stats.pose_systems)) ? stats.pose_systems : []
  const poseCategories = (stats && Array.isArray(stats.pose_categories_sfw))
    ? stats.pose_categories_sfw
    : ((stats && Array.isArray(stats.pose_categories)) ? stats.pose_categories : [])
  const costumeCategories = (stats && Array.isArray(stats.costume_categories_sfw))
    ? stats.costume_categories_sfw
    : ((stats && Array.isArray(stats.costume_categories)) ? stats.costume_categories : [])
  const portraitHairstyles = (stats && Array.isArray(stats.portrait_hairstyles)) ? stats.portrait_hairstyles : []
  const portraitLengths = (stats && Array.isArray(stats.portrait_lengths))
    ? stats.portrait_lengths
    : ((stats && Array.isArray(stats.portrait_hair_lengths)) ? stats.portrait_hair_lengths : [])

  const filteredFavorites = React.useMemo(() => {
    return favorites.filter((fav) => {
      if (sfwOnly && fav.is_nsfw) return false
      if (favFilter === 'item' && fav.kind !== 'item') return false
      if (favFilter === 'recipe' && fav.kind !== 'recipe') return false
      return true
    })
  }, [favorites, sfwOnly, favFilter])

  const filteredUsed = React.useMemo(() => {
    return usedItems.filter((entry) => {
      if (sfwOnly && entry.is_nsfw) return false
      if (usedFilter === 'item' && entry.kind !== 'item') return false
      if (usedFilter === 'recipe' && entry.kind !== 'recipe') return false
      return true
    })
  }, [usedItems, sfwOnly, usedFilter])

  // --- Top bar: category tabs + content-safety control ---
  const totals = stats && stats.totals ? stats.totals : null
  const tabs = [
    ['character', tr('角色卡', 'Characters'), totals ? totals.characters : null],
    ['pose', tr('姿势', 'Poses'), totals ? (sfwOnly ? totals.poses_sfw : totals.poses_total) : null],
    ['costume', tr('服装', 'Costumes'), totals ? (sfwOnly ? totals.costumes_sfw : totals.costumes_total) : null],
    ['portrait', tr('人像', 'Portraits'), totals ? totals.portraits : null],
    ['used', tr('使用过', 'Used'), usedTabCount || null],
    ['favorites', tr('收藏夹', 'Favorites'), favTabCount || null],
  ]

  const sfwMenu = (sfwMenuOpen && developer.verified) ? h('div', { className: 'tw-insp-popover', role: 'dialog', 'aria-label': tr('内容安全筛选', 'Content safety filter') },
    h('div', { className: 'tw-insp-pop-title' }, tr('内容安全筛选', 'Content Safety Filter')),
    h('div', { className: 'tw-insp-pop-desc' },
      tr('严格遵循源站默认设置：默认隐藏 18+ 性感/双人姿势与内衣分类。仅供合法艺术与人体动态学习参考。',
        'Mirrors the source default: hides 18+ poses and lingerie categories. For lawful art study and reference only.')),
    h('label', { className: 'tw-insp-pop-check' },
      h('input', {
        type: 'checkbox',
        checked: sfwOnly,
        disabled: devRecheckBusy && sfwOnly,
        onChange: async (e) => {
          const nextSfw = Boolean(e.target.checked)
          if (nextSfw) {
            setSfwOnly(true)
            setOffset(0)
            setFilters((prev) => Object.assign({}, prev, { category: '', system: '' }))
            recipeSeqRef.current += 1
            setRecipeBusy(false)
            setSheetBusy(false)
            purgeNsfwBasket()
            return
          }
          // Confirm the star before revealing 18+ content. An inconclusive
          // network check keeps the session verified; a removed star locks it.
          const result = await recheckDeveloper()
          if (!mountedRef.current || !result || result.verified !== true) return
          setSfwOnly(false)
          setOffset(0)
        },
      }),
      tr('开启 SFW 安全模式（推荐）', 'Enable SFW safe mode (recommended)')),
    devRecheckBusy ? h('div', { className: 'tw-insp-pop-dev-note', role: 'status', 'aria-live': 'polite' },
      tr('正在复查 GitHub Star…', 'Rechecking GitHub star…')) : null,
    devRecheckWarning ? h('div', { className: 'tw-insp-pop-dev-note is-warn', role: 'status', 'aria-live': 'polite' },
      devRecheckWarning) : null,
    h('div', { className: 'tw-insp-pop-foot' },
      h('button', { type: 'button', className: 'tw-insp-btn', onClick: closeSfwMenu }, tr('完成', 'Done'))),
    h('div', { className: 'tw-insp-pop-dev' },
      h('span', { className: 'tw-insp-pop-dev-id' },
        h(LockIcon, { size: 12 }),
        tr('开发者模式', 'Developer mode') + (developer.login ? ' · @' + developer.login : '')),
      h('button', {
        type: 'button', className: 'tw-insp-btn is-quiet is-danger is-small',
        onClick: exitDeveloperMode,
      }, tr('退出并重新锁定', 'Exit & lock'))),
  ) : null

  const topBar = h('div', { className: 'tw-insp-topbar' },
    h('div', { className: 'tw-insp-tabs', role: 'tablist', 'aria-label': tr('素材分类', 'Asset categories') },
      tabs.map(([id, label, count]) => h('button', {
        key: id, type: 'button', role: 'tab', 'aria-selected': subTab === id ? 'true' : 'false',
        className: 'tw-insp-tab' + (subTab === id ? ' is-active' : ''),
        onClick: () => switchSubTab(id),
      },
      h('span', { className: 'tw-insp-tab-label' }, label),
      count ? h('span', { className: 'tw-insp-tab-count' }, String(count)) : null))),
    h('div', { className: 'tw-insp-actions' },
      h('div', { ref: sfwWrapRef, style: { position: 'relative' } },
        developer.verified
          ? h(React.Fragment, null,
            h('button', {
              type: 'button',
              className: 'tw-insp-sfw' + (sfwOnly ? ' is-on' : ' is-off'),
              title: tr('默认开启 SFW 安全模式', 'SFW safe mode is ON by default'),
              'aria-haspopup': 'dialog', 'aria-expanded': sfwMenuOpen ? 'true' : 'false',
              onClick: toggleSfwMenu,
            },
            h('span', { className: 'tw-insp-sfw-dot', 'aria-hidden': true }),
            sfwOnly ? tr('SFW 安全模式：开', 'SFW safe mode: on') : tr('SFW 已关闭（18+）', 'SFW: OFF (18+)')),
            sfwMenu)
          : h('button', {
            type: 'button',
            className: 'tw-insp-sfw tw-insp-dev-entry',
            title: tr('需要验证 GitHub Star 后开启', 'Verify a GitHub star to unlock'),
            'aria-haspopup': 'dialog', 'aria-expanded': devDialogOpen ? 'true' : 'false',
            'aria-label': tr('开发者模式：验证 GitHub Star 后显示内容安全设置', 'Developer mode: verify your GitHub star to show content safety settings'),
            onClick: openDeveloperDialog,
          },
          h(LockIcon, { size: 13 }),
          tr('开发者模式', 'Developer mode')))),
  )

  // --- Filter bar ---
  const searchPlaceholder = subTab === 'character'
    ? tr('搜角色/风格/服装，如 旗袍、JK、cyberpunk…', 'Search character, outfit, style...')
    : (subTab === 'pose'
      ? tr('搜动作/编号，如 坐姿、回头、P001…', 'Search pose or ID, e.g. sitting, P001...')
      : (subTab === 'costume'
        ? tr('搜服装/关键词，如 汉服、水手服、denim…', 'Search outfit, e.g. hanfu, sailor, denim...')
        : tr('搜发型/发长，如 波波头、短发、wolf cut…', 'Search hairstyle, e.g. bob, wolf cut...')))

  const selectField = (key, zh, en, value, onChange, options) => h('label', { className: 'tw-insp-field', key },
    h('span', { className: 'tw-insp-field-label' }, tr(zh, en)),
    h('select', { className: 'tw-insp-select', value, 'aria-label': tr(zh, en), onChange }, options))

  let browseFields = []
  if (subTab === 'character') {
    browseFields = [
      selectField('cat', '分类', 'Category', filters.category, (e) => applyFilter({ category: e.target.value }), [
        h('option', { key: '', value: '' }, tr('全部分类', 'All categories')),
        charCategories.map((cat) => h('option', { key: cat.name, value: cat.name }, entryName(cat, en) + ' (' + cat.count + ')')),
      ]),
      selectField('style', '画风', 'Style', filters.style, (e) => applyFilter({ style: e.target.value }), [
        h('option', { key: '', value: '' }, tr('全部画风', 'All styles')),
        h('option', { key: '写实', value: '写实' }, tr('写实', 'Realistic')),
        h('option', { key: '二次元', value: '二次元' }, tr('二次元', 'Anime')),
      ]),
      selectField('gender', '性别', 'Gender', filters.gender, (e) => applyFilter({ gender: e.target.value }), [
        h('option', { key: '', value: '' }, tr('不限性别', 'Any gender')),
        h('option', { key: '女', value: '女' }, tr('女', 'Female')),
        h('option', { key: '男', value: '男' }, tr('男', 'Male')),
      ]),
    ]
  } else if (subTab === 'pose') {
    browseFields = [
      selectField('system', '体系', 'System', filters.system, (e) => applyFilter({ system: e.target.value }), [
        h('option', { key: '', value: '' }, tr('全部体系', 'All systems')),
        poseSystems.filter((s) => !sfwOnly || !s.is_nsfw).map((s) => h('option', { key: s.name, value: s.name }, entryName(s, en) + (s.count ? ' (' + s.count + ')' : ''))),
      ]),
      selectField('pcat', '动作', 'Action', filters.category, (e) => applyFilter({ category: e.target.value }), [
        h('option', { key: '', value: '' }, tr('全部动作', 'All actions')),
        poseCategories.map((cat) => {
          const val = typeof cat === 'string' ? cat : (cat.name || '')
          const cnt = typeof cat === 'object' && cat && cat.count ? ' (' + cat.count + ')' : ''
          return h('option', { key: val, value: val }, (entryName(cat, en) || val) + cnt)
        }),
      ]),
      selectField('angle', '视角', 'Angle', filters.angle, (e) => applyFilter({ angle: e.target.value }), [
        h('option', { key: '', value: '' }, tr('全部视角', 'All angles')),
        [['正面', 'Front'], ['斜侧', '3/4'], ['侧面', 'Side'], ['俯视', 'High'], ['仰视', 'Low']].map(([zh, eng]) =>
          h('option', { key: zh, value: zh }, tr(zh, eng))),
      ]),
      h('button', {
        key: 'depth', type: 'button',
        className: 'tw-insp-toggle' + (filters.poseDepth ? ' is-on' : ''),
        'aria-pressed': filters.poseDepth ? 'true' : 'false',
        onClick: () => applyFilter({ poseDepth: !filters.poseDepth }),
      }, filters.poseDepth ? tr('当前：深度图', 'Mode: Depth') : tr('当前：素体图', 'Mode: Mannequin')),
    ]
  } else if (subTab === 'costume') {
    browseFields = [
      selectField('tier', '类型', 'Type', filters.tier, (e) => applyFilter({ tier: e.target.value }), [
        h('option', { key: '', value: '' }, tr('全部类型', 'All tiers')),
        h('option', { key: '现实', value: '现实' }, tr('现实', 'Realistic')),
        h('option', { key: '二次元', value: '二次元' }, tr('二次元', 'Anime')),
      ]),
      selectField('source', '来源', 'Source', filters.source, (e) => applyFilter({ source: e.target.value }), [
        h('option', { key: '', value: '' }, tr('全部来源', 'All sources')),
        h('option', { key: 'gia-real', value: 'gia-real' }, tr('ギア · 现实', 'Gia · Realistic')),
        h('option', { key: 'shisei', value: 'shisei' }, tr('中国历代 (Shisei)', 'Chinese dynasties (Shisei)')),
        h('option', { key: 'gia-anime', value: 'gia-anime' }, tr('ギア · 二次元', 'Gia · Anime')),
        h('option', { key: 'charadb', value: 'charadb' }, tr('CharaDB · 二次元', 'CharaDB · Anime')),
      ]),
      costumeCategories.length ? selectField('ccat', '分类', 'Category', filters.category, (e) => applyFilter({ category: e.target.value }), [
        h('option', { key: '', value: '' }, tr('全部分类', 'All categories')),
        costumeCategories.filter((cat) => !sfwOnly || !(typeof cat === 'object' && cat && cat.is_nsfw)).slice(0, 60).map((cat) => {
          const val = typeof cat === 'string' ? cat : (cat.name || '')
          const cnt = typeof cat === 'object' && cat && cat.count ? ' (' + cat.count + ')' : ''
          return h('option', { key: val, value: val }, (entryName(cat, en) || val) + cnt)
        }),
      ]) : null,
    ].filter(Boolean)
  } else if (subTab === 'portrait') {
    browseFields = [
      selectField('length', '发长', 'Length', filters.hairLength, (e) => applyFilter({ hairLength: e.target.value }), [
        h('option', { key: '', value: '' }, tr('全部发长', 'All lengths')),
        (portraitLengths.length ? portraitLengths : [
          { name: '短发', name_en: 'Short' },
          { name: '中长发', name_en: 'Medium' },
          { name: '长发', name_en: 'Long' },
        ]).map((x) => {
          const val = typeof x === 'string' ? x : (x.name || '')
          const label = typeof x === 'string'
            ? englishTerm(x, en, ENGLISH_HAIR_LENGTH_TERMS)
            : ((en && x.name_en) ? x.name_en : englishTerm(val, en, ENGLISH_HAIR_LENGTH_TERMS))
          const cnt = typeof x === 'object' && x && x.count ? ' (' + x.count + ')' : ''
          return h('option', { key: val, value: val }, label + cnt)
        }),
      ]),
      portraitHairstyles.length ? selectField('style', '发型', 'Hairstyle', filters.hairstyle, (e) => applyFilter({ hairstyle: e.target.value }), [
        h('option', { key: '', value: '' }, tr('全部发型', 'All hairstyles')),
        portraitHairstyles.map((x) => {
          const val = typeof x === 'string' ? x : (x.name || '')
          const cnt = typeof x === 'object' && x && x.count ? ' (' + x.count + ')' : ''
          return h('option', { key: val, value: val }, (entryName(x, en) || val) + cnt)
        }),
      ]) : null,
      h('button', {
        key: 'popular', type: 'button',
        className: 'tw-insp-toggle' + (filters.popularOnly ? ' is-on' : ''),
        'aria-pressed': filters.popularOnly ? 'true' : 'false',
        onClick: () => applyFilter({ popularOnly: !filters.popularOnly }),
      }, tr('热门', 'Popular')),
    ].filter(Boolean)
  }

  let filterBar
  if (subTab === 'favorites' || subTab === 'used') {
    const isUsed = subTab === 'used'
    const active = isUsed ? usedFilter : favFilter
    const setActive = isUsed ? setUsedFilter : setFavFilter
    filterBar = h('div', { className: 'tw-insp-filters' },
      h('div', { className: 'tw-insp-seg', role: 'tablist', 'aria-label': tr('筛选', 'Filter') },
        [['all', tr('全部', 'All')], ['item', tr('单图素材', 'Single items')], ['recipe', isUsed ? tr('搭配配方', 'Recipes') : tr('保存的配方', 'Saved recipes')]].map(([id, label]) =>
          h('button', {
            key: id, type: 'button', role: 'tab', 'aria-selected': active === id ? 'true' : 'false',
            className: 'tw-insp-seg-btn' + (active === id ? ' is-active' : ''),
            onClick: () => setActive(id),
          }, label))),
      h('span', { className: 'tw-insp-filter-note' + (isUsed ? ' tw-insp-filter-note-grow' : '') },
        isUsed
          ? (cacheInfo ? tr('已下载 ' + cacheInfo.totalFiles + ' 张 (' + formatBytes(cacheInfo.totalBytes) + ') · 可清理 ' + cacheInfo.removableFiles + ' 张',
            cacheInfo.totalFiles + ' cached (' + formatBytes(cacheInfo.totalBytes) + ') · ' + cacheInfo.removableFiles + ' removable') : '')
          : tr('共 ' + filteredFavorites.length + ' 条收藏（仅保存在本机）', filteredFavorites.length + ' saved locally')),
      isUsed ? h('div', { className: 'tw-insp-used-tools' },
        h('button', {
          type: 'button',
          disabled: cacheBusy || !(cacheInfo && cacheInfo.removableFiles > 0),
          title: tr('仅清理未出现在当前草稿里的灵感下载图；使用记录和收藏夹不会丢，下次发送会自动重下',
            'Removes only downloaded inspiration images not used in current drafts; index entries are preserved and auto-redownloaded if needed.'),
          className: 'tw-insp-btn is-small',
          onClick: runCacheCleanup,
        }, cacheBusy ? tr('清理中…', 'Cleaning…') : tr('清理未使用的下载图', 'Clean unused images')),
        usedItems.length > 0 ? (clearUsedConfirm
          ? h(React.Fragment, null,
            h('button', { type: 'button', className: 'tw-insp-btn is-small is-danger-solid', onClick: clearAllUsed }, tr('确认清空', 'Confirm')),
            h('button', { type: 'button', className: 'tw-insp-btn is-small', onClick: () => setClearUsedConfirm(false) }, tr('取消', 'Cancel')))
          : h('button', { type: 'button', className: 'tw-insp-btn is-small is-danger', onClick: () => setClearUsedConfirm(true) }, tr('清空记录', 'Clear index'))) : null)
        : null,
    )
  } else {
    filterBar = h('div', { className: 'tw-insp-filters' },
      h('div', { className: 'tw-insp-search' },
        h('span', { className: 'tw-insp-search-ico' }, h(SearchIcon, { size: 15 })),
        h('input', {
          type: 'search',
          className: 'tw-insp-search-input tw-insp-input',
          value: queryInput,
          placeholder: searchPlaceholder,
          'aria-label': tr('搜索素材', 'Search assets'),
          onChange: (e) => setQueryInput(e.target.value),
          onKeyDown: (e) => { if (e.key === 'Enter') triggerSearch() },
        }),
        queryInput ? h('button', {
          type: 'button', className: 'tw-insp-search-clear',
          title: tr('清空搜索', 'Clear search'), 'aria-label': tr('清空搜索', 'Clear search'),
          onClick: clearSearch,
        }, h(CloseIcon, { size: 14 })) : null),
      browseFields.length ? h('div', { className: 'tw-insp-filter-fields' }, browseFields) : null,
      h('div', { className: 'tw-insp-filter-actions' },
        hasActiveFilters ? h('button', { type: 'button', className: 'tw-insp-btn is-quiet', onClick: resetFilters }, tr('重置', 'Reset')) : null,
        h('button', { type: 'button', className: 'tw-insp-btn is-primary', onClick: triggerSearch }, tr('搜索', 'Search')),
        h('button', {
          type: 'button', className: 'tw-insp-btn',
          title: tr('在当前筛选范围内随机换一组', 'Shuffle within the current filters'),
          onClick: triggerRandom,
        }, h(ShuffleIcon, { size: 14 }), tr('随机一组', 'Random'))),
    )
  }

  // --- Recipe studio (composition basket) ---
  const slotLabels = [
    ['character', '角色卡', 'Character'],
    ['portrait', '人像', 'Portrait'],
    ['costume', '服装', 'Costume'],
    ['pose', '姿势', 'Pose'],
  ]

  const renderRefTile = (key, labelZh, labelEn) => {
    const label = tr(labelZh, labelEn)
    const slotItem = basket.slots[key]
    if (!slotItem) {
      return h('div', { key, className: 'tw-insp-ref is-empty' },
        h('span', { className: 'tw-insp-ref-empty-plus', 'aria-hidden': true }, h(PlusIcon, { size: 15 })),
        h('span', { className: 'tw-insp-ref-empty-title' }, label),
        h('span', { className: 'tw-insp-ref-empty-sub' }, tr('从图库添加', 'Add from gallery')))
    }
    const useDepth = key === 'pose' && Boolean(basket.useDepth)
    const thumb = key === 'pose'
      ? ((useDepth ? slotItem.depth_thumbnail_url : slotItem.thumbnail_url) || slotItem.thumbnail_url || slotItem.image_url)
      : (slotItem.thumbnail_url || slotItem.image_url)
    const full = resolveFullImageUrl(slotItem, key === 'pose' ? useDepth : undefined, thumb)
    const orderIdx = orderedRefs.findIndex((ref) => ref.type === key)
    const overridden = key === 'portrait' && Boolean(basket.slots.character)
    const tileLabel = (en && slotItem.name_en) ? slotItem.name_en : (slotItem.label || label)
    const tileKey = key + ':' + slotItem.id + (key === 'pose' ? (useDepth ? ':depth' : ':body') : '')
    return h('div', { key: tileKey, className: 'tw-insp-ref is-filled' + (overridden ? ' is-muted' : '') },
      h('button', {
        type: 'button', className: 'tw-insp-ref-media',
        title: tr('查看大图', 'View full image'),
        'aria-label': tr('查看大图：', 'View full image: ') + tileLabel,
        onClick: () => openZoom(full, tileLabel, tileLabel),
      }, thumb ? h('img', { src: proxySrc(thumb), alt: tileLabel }) : null),
      h('div', { className: 'tw-insp-ref-top' },
        orderIdx >= 0 ? h('span', { className: 'tw-insp-ref-no', title: tr('参考顺序 图', 'Reference order: image ') + (orderIdx + 1) }, tr('图', 'Img ') + (orderIdx + 1)) : null,
        h('span', { className: 'tw-insp-ref-kind' }, label),
        overridden ? h('span', {
          className: 'tw-insp-ref-warn',
          title: tr('角色卡优先于人像，此人像不会作为参考发送', 'Character sheet overrides the portrait; it will not be sent'),
        }, tr('未参与', 'Not sent')) : null),
      h('button', {
        type: 'button', className: 'tw-insp-ref-remove',
        title: tr('移除', 'Remove'), 'aria-label': tr('移除', 'Remove') + ' ' + tileLabel,
        onClick: () => removeBasketSlot(key),
      }, h(CloseIcon, { size: 13 })),
      h('div', { className: 'tw-insp-ref-foot' },
        h('span', { className: 'tw-insp-ref-name', title: tileLabel }, tileLabel),
        key === 'pose' ? h('div', { className: 'tw-insp-depth', role: 'group', 'aria-label': tr('姿势参考类型', 'Pose reference type') },
          h('button', {
            type: 'button', className: !basket.useDepth ? 'is-on' : '',
            'aria-pressed': !basket.useDepth ? 'true' : 'false',
            onClick: () => setBasketPoseDepth(false),
          }, tr('素体', 'Body')),
          h('button', {
            type: 'button', className: basket.useDepth ? 'is-on' : '',
            'aria-pressed': basket.useDepth ? 'true' : 'false',
            onClick: () => setBasketPoseDepth(true),
          }, tr('深度', 'Depth'))) : null))
  }

  const refsRow = h('div', { className: 'tw-insp-refs' },
    slotLabels.map(([key, zh, eng]) => renderRefTile(key, zh, eng)))

  const toolsRow = h('div', { className: 'tw-insp-tools' },
    h('label', { className: 'tw-insp-field' },
      h('span', { className: 'tw-insp-field-label' }, tr('风格', 'Style')),
      h('select', {
        className: 'tw-insp-select', value: basket.stylePreset, 'aria-label': tr('画面风格', 'Visual style'),
        onChange: (e) => setBasket((prev) => Object.assign({}, prev, { stylePreset: e.target.value })),
      }, STYLE_PRESETS.map(([id, zh, eng]) => h('option', { key: id, value: id }, tr(zh, eng))))),
    h('label', { className: 'tw-insp-field' },
      h('span', { className: 'tw-insp-field-label' }, tr('语言', 'Language')),
      h('select', {
        className: 'tw-insp-select', value: basket.lang, 'aria-label': tr('提示词语言', 'Prompt language'),
        onChange: (e) => setBasket((prev) => Object.assign({}, prev, { lang: e.target.value })),
      },
      h('option', { value: 'zh' }, tr('中文提示词', 'Chinese prompt')),
      h('option', { value: 'en' }, tr('英文提示词', 'English prompt')))),
    h('button', {
      type: 'button', className: 'tw-insp-btn is-primary', disabled: recipeBusy, onClick: () => generateRecipe(false),
    }, h(SparkIcon, { size: 14 }), recipeBusy ? tr('生成中…', 'Generating…') : tr('生成配方提示词', 'Generate recipe prompt')),
    h('span', { className: 'tw-insp-tools-sep', 'aria-hidden': true }),
    h('label', { className: 'tw-insp-field' },
      h('span', { className: 'tw-insp-field-label' }, tr('版式', 'Layout')),
      h('select', {
        className: 'tw-insp-select', value: basket.sheetTemplate, 'aria-label': tr('设定卡版式', 'Sheet layout'),
        onChange: (e) => setBasket((prev) => Object.assign({}, prev, { sheetTemplate: e.target.value })),
      }, SHEET_TEMPLATES.map(([id, zh, eng]) => h('option', { key: id, value: id }, tr(zh, eng))))),
    h('button', {
      type: 'button', className: 'tw-insp-btn', disabled: sheetBusy, onClick: generateSheetPrompt,
    }, sheetBusy ? tr('生成中…', 'Generating…') : tr('角色设定卡提示词', 'Sheet prompt')),
    basketCount > 0 ? h('button', {
      type: 'button', className: 'tw-insp-btn is-quiet tw-insp-save-btn',
      'aria-expanded': saveDialogOpen ? 'true' : 'false',
      onClick: () => setSaveDialogOpen((v) => !v),
    }, h(StarIcon, { size: 14 }), tr('保存配方', 'Save recipe')) : null,
  )

  const saveRow = (basketCount > 0 && saveDialogOpen) ? h('div', { className: 'tw-insp-savebar' },
    h('input', {
      type: 'text', className: 'tw-insp-input', value: favSaveName, autoFocus: true,
      placeholder: tr('给这套搭配起个名字（可选）', 'Name this recipe (optional)'),
      'aria-label': tr('配方名称', 'Recipe name'),
      onChange: (e) => setFavSaveName(e.target.value),
      onKeyDown: (e) => { if (e.key === 'Enter') saveBasketRecipeFavorite() },
    }),
    h('button', { type: 'button', className: 'tw-insp-btn is-primary is-small', onClick: saveBasketRecipeFavorite }, tr('确认保存', 'Save')),
    h('button', { type: 'button', className: 'tw-insp-btn is-small', onClick: () => setSaveDialogOpen(false) }, tr('取消', 'Cancel')),
  ) : null

  const promptText = String(basket.prompt || '')
  const promptBlock = h('div', { className: 'tw-insp-prompt' },
    h('div', { className: 'tw-insp-prompt-head' },
      h('span', { className: 'tw-insp-prompt-label' }, tr('提示词', 'Prompt')),
      h('span', { className: 'tw-insp-prompt-meta' + (promptStale ? ' is-stale' : '') }, promptStale
        ? tr('素材或选项已变更，建议重新生成提示词', 'Inputs changed — regenerate the prompt')
        : (promptText.trim()
          ? tr(promptText.length + ' 字符 · 可直接编辑', promptText.length + ' chars · editable')
          : tr('生成后可在这里微调', 'Generate, then fine-tune here')))),
    h('textarea', {
      className: 'tw-insp-textarea', value: basket.prompt, rows: 4,
      placeholder: tr('点击「生成配方提示词」或「角色设定卡提示词」，也可以直接在这里修改…', 'Click "Generate recipe prompt" or "Sheet prompt", or type here...'),
      'aria-label': tr('配方提示词', 'Recipe prompt'),
      onChange: (e) => setBasket((prev) => Object.assign({}, prev, { prompt: e.target.value })),
    }),
  )

  const orderStrip = orderedRefs.length
    ? orderedRefs.map((ref, i) => {
      const rthumb = ref.thumbnail_url || ref.image_url || ''
      const rlabel = (en && ref.name_en ? ref.name_en : ref.label) || ''
      return h('span', { key: ref.type + '-' + ref.id + '-' + i, className: 'tw-insp-order-chip', title: rlabel },
        h('span', { className: 'tw-insp-order-thumb' }, rthumb ? h('img', { src: proxySrc(rthumb), alt: rlabel }) : null),
        h('span', { className: 'tw-insp-order-no' }, String(i + 1)),
        h('span', { className: 'tw-insp-order-name' }, rlabel))
    })
    : h('span', { className: 'tw-insp-order-empty' }, tr('添加素材后按发送顺序显示在这里', 'Added assets appear here in send order'))

  const targetButtons = h('div', { className: 'tw-insp-targets' },
    SEND_TARGETS.map((target) => {
      const blocked = target.needImages ? !orderedRefs.length : !basket.prompt.trim()
      const busy = sendBusy === target.id
      const blockedHint = target.needImages
        ? tr('先添加至少一张参考图', 'Add at least one reference image first')
        : tr('先填写或生成提示词', 'Enter or generate a prompt first')
      return h('button', {
        key: target.id, type: 'button',
        className: 'tw-insp-target' + (target.id === 'imgedit' ? ' is-primary' : ''),
        disabled: Boolean(sendBusy) || blocked,
        title: blocked ? blockedHint : undefined,
        onClick: () => handleSend(
          target.id,
          orderedRefs,
          basket.prompt,
          orderedRefs[0] ? orderedRefs[0].label : '',
          { slots: basket.slots, stylePreset: basket.stylePreset, lang: basket.lang, useDepth: basket.useDepth, mode: basket.slots.character ? 'character' : 'mix' },
        ),
      }, busy ? tr('下载中…', 'Sending…') : tr(target.zh, target.en))
    }))

  const exportBlock = h('div', { className: 'tw-insp-export' },
    h('div', { className: 'tw-insp-export-row' },
      h('span', { className: 'tw-insp-export-label' }, tr('参考顺序', 'Reference order')),
      h('div', { className: 'tw-insp-order' }, orderStrip),
      orderedRefs.length ? h('span', { className: 'tw-insp-export-hint' }, tr('按此顺序作为参考图发送', 'Sent as references in this order')) : null),
    h('div', { className: 'tw-insp-export-row' },
      h('span', { className: 'tw-insp-export-label' }, tr('发送到', 'Send to')),
      targetButtons),
  )

  const studioHeader = h('div', { className: 'tw-insp-studio-head' },
    h('div', { className: 'tw-insp-studio-titlewrap' },
      h('div', { className: 'tw-insp-studio-title' },
        h('span', { className: 'tw-insp-studio-ico', 'aria-hidden': true }, h(LayersIcon, { size: 15 })),
        h('span', { className: 'tw-insp-studio-name' }, tr('组合篮', 'Basket')),
        h('span', { className: 'tw-insp-mode' }, basket.slots.character ? tr('角色卡模式', 'Character mode') : tr('混搭模式', 'Mix mode')),
        h('span', { className: 'tw-insp-studio-count' }, basketCount + ' / 4')),
      !basketOpen
        ? (orderedRefs.length
          ? h('div', { className: 'tw-insp-studio-minis' }, orderedRefs.map((ref, i) => {
            const turl = ref.thumbnail_url || ref.image_url || ''
            const refLabel = (en && ref.name_en) ? ref.name_en : (ref.label || '')
            return h('span', {
              key: ref.type + '-' + ref.id + '-' + i, className: 'tw-insp-studio-mini',
              title: tr('参考图 ' + (i + 1) + ' · ', 'Reference ' + (i + 1) + ' · ') + refLabel,
            }, turl ? h('img', { src: proxySrc(turl), alt: refLabel }) : null,
              h('span', null, String(i + 1)))
          }))
          : h('span', { className: 'tw-insp-studio-hint' }, tr('挑几件素材，一键生成搭配配方', 'Pick a few assets, then generate a recipe')))
        : null),
    h('div', { className: 'tw-insp-studio-actions' },
      h('button', {
        type: 'button', className: 'tw-insp-btn is-quiet', disabled: recipeBusy,
        title: tr('随机补齐缺失素材并生成提示词', 'Fill missing slots randomly and generate a prompt'),
        onClick: () => generateRecipe(true),
      }, h(ShuffleIcon, { size: 14 }), recipeBusy ? tr('搭配中…', 'Mixing…') : tr('随机搭配', 'Surprise me')),
      (basketOpen && basketCount > 0) ? h('button', {
        type: 'button', className: 'tw-insp-btn is-quiet is-danger', onClick: clearBasket,
      }, tr('清空', 'Clear')) : null,
      h('button', {
        type: 'button', className: 'tw-insp-btn' + (basketOpen ? '' : ' is-primary'),
        'aria-expanded': basketOpen ? 'true' : 'false',
        onClick: () => setBasketOpen((v) => !v),
      }, basketOpen ? tr('收起', 'Collapse') : tr('展开配方', 'Open recipe'),
        h(ChevronDownIcon, { size: 13, style: { transform: basketOpen ? 'rotate(180deg)' : 'none', transition: 'transform .16s ease' } }))),
  )

  const studioPanel = h('section', {
    ref: studioRef, className: 'tw-insp-studio' + (basketOpen ? ' is-open' : ''),
    'aria-label': tr('组合篮与配方工作台', 'Composition basket and recipe studio'),
  },
  studioHeader,
  basketOpen ? h('div', { className: 'tw-insp-studio-body' }, refsRow, toolsRow, saveRow, promptBlock, exportBlock) : null)

  // --- Card renderers ---
  const renderAssetCard = (item) => {
    const key = (item.type || subTab) + ':' + (item.itemId || item.id)
    const inBasket = isItemInBasket(item)
    const isFav = favIdSet.has(itemFavId(item))
    const showDepth = item.type === 'pose' && Boolean(filters.poseDepth)
    const thumb = item.type === 'pose'
      ? ((showDepth ? item.depth_thumbnail_url : item.thumbnail_url) || item.thumbnail_url || item.image_url)
      : (item.thumbnail_url || item.image_url)
    const title = displayTitle(item, en)
    const sub = displaySub(item, en)
    const fullUrl = resolveFullImageUrl(item, showDepth, thumb)
    const zoomCaption = [title, sub].filter(Boolean).join(' · ')
    return h('article', { key, className: 'tw-insp-card' + (inBasket ? ' is-in-basket' : '') },
      h('div', { className: 'tw-insp-thumb-wrap' },
        h('button', {
          type: 'button',
          className: 'tw-insp-thumb-btn' + (item.type === 'character' ? ' is-landscape' : ''),
          title: tr('查看详情', 'Open details'), 'aria-label': tr('查看详情：', 'Open details: ') + title,
          onClick: () => openDetail(item),
        },
        h('img', {
          src: proxySrc(thumb),
          loading: 'lazy',
          alt: title,
          className: 'tw-insp-thumb',
        }),
        item.is_nsfw ? h('span', { className: 'tw-insp-badge is-nsfw' }, '18+') : null,
        showDepth ? h('span', { className: 'tw-insp-badge is-depth' }, 'DEPTH') : null),
        renderZoomBtn(fullUrl, zoomCaption, title)),
      h('div', { className: 'tw-insp-meta' },
        h('div', { className: 'tw-insp-title', title }, title),
        h('div', { className: 'tw-insp-sub', title: sub || undefined }, sub || ' '),
        h('div', { className: 'tw-insp-card-actions' },
          h('button', {
            type: 'button',
            className: 'tw-insp-addbtn' + (inBasket ? ' is-on' : ''),
            'aria-pressed': inBasket ? 'true' : 'false',
            onClick: () => toggleBasketItem(item),
          }, inBasket ? h(CheckIcon, { size: 13 }) : h(PlusIcon, { size: 13 }),
          inBasket ? tr('已加入', 'Added') : tr('加入组合', 'Add')),
          h('button', {
            type: 'button',
            className: 'tw-insp-iconbtn' + (isFav ? ' is-on' : ''),
            title: isFav ? tr('取消收藏', 'Remove favorite') : tr('收藏', 'Add to favorites'),
            'aria-label': isFav ? tr('取消收藏', 'Remove favorite') : tr('收藏', 'Add to favorites'),
            'aria-pressed': isFav ? 'true' : 'false',
            onClick: () => toggleFavoriteItem(item),
          }, h(StarIcon, { size: 15, filled: isFav })),
          h('button', {
            type: 'button', className: 'tw-insp-iconbtn',
            title: tr('查看详情', 'Details'), 'aria-label': tr('查看详情：', 'Details: ') + title,
            onClick: () => openDetail(item),
          }, h(InfoIcon, { size: 15 })))))
  }

  const renderFavoriteCard = (fav) => {
    const isRecipe = fav.kind === 'recipe'
    const thumb = fav.thumbnail_url || fav.image_url || ''
    const sendList = isRecipe ? (fav.refs || []) : [normalizeBasketItem(fav, fav.variant === 'depth')].filter(Boolean)
    const firstRef = isRecipe ? firstRefOfEntry(fav) : fav
    const fullUrl = thumb ? resolveFullImageUrl(firstRef, firstRef && firstRef.type === 'pose' ? Boolean(fav.useDepth || firstRef.variant === 'depth') : undefined, fav.image_url || thumb) : ''
    const favLabel = (en && fav.name_en) ? fav.name_en : fav.name
    return h('article', { key: fav.id, className: 'tw-insp-card' },
      h('div', { className: 'tw-insp-thumb-wrap' },
        h('button', {
          type: 'button',
          className: 'tw-insp-thumb-btn' + (!isRecipe && fav.type === 'character' ? ' is-landscape' : ''),
          title: favLabel, 'aria-label': tr('打开：', 'Open: ') + favLabel,
          onClick: () => {
            if (isRecipe) restoreFavoriteToBasket(fav)
            else openDetail(fav)
          },
        },
        thumb ? h('img', { src: proxySrc(thumb), loading: 'lazy', alt: favLabel, className: 'tw-insp-thumb' }) : null,
        h('span', { className: 'tw-insp-badge' + (isRecipe ? ' is-recipe' : '') },
          isRecipe
            ? tr('配方 · ' + sendList.length + ' 图', 'Recipe · ' + sendList.length)
            : assetTypeLabel(fav.type, tr))),
        renderZoomBtn(fullUrl, favLabel, favLabel)),
      h('div', { className: 'tw-insp-meta' },
        h('div', { className: 'tw-insp-title', title: favLabel }, favLabel),
        h('div', { className: 'tw-insp-sub' },
          isRecipe
            ? (fav.mode === 'character' ? tr('角色卡搭配', 'Character recipe') : tr('混搭配方', 'Mix recipe'))
            : displaySub(fav, en)),
        h('div', { className: 'tw-insp-card-actions' },
          h('button', {
            type: 'button',
            className: 'tw-insp-addbtn' + (isRecipe ? ' is-on' : ''),
            onClick: () => restoreFavoriteToBasket(fav),
          }, isRecipe ? tr('载入组合篮', 'Load') : tr('加入组合篮', 'Add')),
          h('button', {
            type: 'button',
            disabled: Boolean(sendBusy),
            className: 'tw-insp-minibtn',
            onClick: () => handleSend('imgedit', sendList, fav.prompt || '', favLabel),
          }, tr('发图生图', 'To Edit')),
          h('button', {
            type: 'button', className: 'tw-insp-iconbtn is-danger',
            title: tr('删除收藏', 'Delete favorite'), 'aria-label': tr('删除收藏', 'Delete favorite'),
            onClick: () => deleteFavoriteById(fav.id),
          }, h(TrashIcon, { size: 15 })))))
  }

  const renderUsedCard = (entry) => {
    const isRecipe = entry.kind === 'recipe'
    const refs = Array.isArray(entry.refs) ? entry.refs : []
    const single = !isRecipe && refs[0] ? refs[0] : null
    const thumb = entry.thumbnail_url || (single && (single.thumbnail_url || single.image_url)) || ''
    const targetSpec = SEND_TARGET_LABELS[entry.target] || SEND_TARGET_LABELS.imgedit
    const targetLabel = tr(targetSpec.zh, targetSpec.en)
    const displayName = (en && entry.name_en) ? entry.name_en : entry.name
    const typeLabel = single
      ? assetTypeLabel(single.type, tr)
      : (refs.length ? tr('配方 · ' + refs.length + ' 图', 'Recipe · ' + refs.length) : tr('提示词', 'Prompt'))
    const busyKey = 'used:' + entry.id
    const subParts = [
      tr('发往 ' + targetLabel, 'To ' + targetLabel),
      entry.useCount > 1 ? tr('用过 ' + entry.useCount + ' 次', entry.useCount + '×') : '',
      formatUsedTime(entry.usedAt),
    ].filter(Boolean).join(' · ')
    const firstRef = single || firstRefOfEntry(entry)
    const fullUrl = thumb ? resolveFullImageUrl(firstRef, firstRef && firstRef.type === 'pose' ? Boolean(entry.useDepth || firstRef.variant === 'depth') : undefined, entry.image_url || thumb) : ''
    return h('article', { key: entry.id, className: 'tw-insp-card' },
      h('div', { className: 'tw-insp-thumb-wrap' },
        h('button', {
          type: 'button',
          className: 'tw-insp-thumb-btn' + (single && single.type === 'character' ? ' is-landscape' : ''),
          title: displayName, 'aria-label': tr('载入到组合篮：', 'Load into basket: ') + displayName,
          onClick: () => restoreFavoriteToBasket(entry),
        },
        thumb
          ? h('img', { src: proxySrc(thumb), loading: 'lazy', alt: displayName, className: 'tw-insp-thumb' })
          : h('div', { className: 'tw-insp-thumb-fallback' }, (entry.prompt || displayName).slice(0, 48)),
        h('span', { className: 'tw-insp-badge' + (isRecipe ? ' is-recipe' : '') }, typeLabel),
        entry.is_nsfw ? h('span', { className: 'tw-insp-badge is-nsfw', style: { left: 'auto', right: 8 } }, '18+') : null),
        renderZoomBtn(fullUrl, displayName, displayName)),
      h('div', { className: 'tw-insp-meta' },
        h('div', { className: 'tw-insp-title', title: displayName }, displayName),
        h('div', { className: 'tw-insp-sub', title: subParts }, subParts),
        h('div', { className: 'tw-insp-card-actions' },
          h('button', {
            type: 'button',
            disabled: Boolean(sendBusy),
            className: 'tw-insp-addbtn is-on',
            onClick: () => handleSend(
              entry.target || 'imgedit',
              refs,
              entry.prompt || '',
              displayName,
              { slots: entry.slots, stylePreset: entry.stylePreset, lang: entry.lang, useDepth: entry.useDepth, mode: entry.mode },
              busyKey,
            ),
          }, sendBusy === busyKey
            ? (entry.target === 'image' ? tr('发送中…', 'Sending…') : tr('下载中…', 'Sending…'))
            : tr('再次发送', 'Send again')),
          h('button', {
            type: 'button', className: 'tw-insp-minibtn',
            onClick: () => restoreFavoriteToBasket(entry),
          }, isRecipe ? tr('载入组合篮', 'Load') : tr('加入组合篮', 'Add')),
          h('button', {
            type: 'button', className: 'tw-insp-iconbtn is-danger',
            title: tr('删除记录', 'Delete entry'), 'aria-label': tr('删除记录', 'Delete entry'),
            onClick: () => deleteUsedById(entry.id),
          }, h(TrashIcon, { size: 15 })))))
  }

  // --- Detail modal ---
  const detailOverlay = detailModal ? h('div', {
    className: 'tw-insp-modal-backdrop',
    onClick: (e) => { if (e.target === e.currentTarget) setDetailModal(null) },
  }, (() => {
    const base = detailModal.detail || detailModal.item
    const isPose = base.type === 'pose'
    const useDepth = isPose && Boolean(detailModal.useDepth)
    const previewUrl = isPose
      ? ((useDepth ? base.depth_url : base.mannequin_url) || base.image_url)
      : (base.image_url || base.thumbnail_url)
    const angles = detailModal.detail && Array.isArray(detailModal.detail.all_angles) ? detailModal.detail.all_angles : []
    const sendItem = normalizeBasketItem(base, useDepth)
    const isFav = favIdSet.has(itemFavId(base))
    const modalTitle = displayTitle(base, en)
    const modalSub = [base.id || base.itemId, displaySub(base, en)].filter(Boolean).join(' · ')
    const modalCaption = [modalTitle, base.id || base.itemId, displaySub(base, en)].filter(Boolean).join(' · ')
    const slotKey = slotKeyForType(base.type)
    const existingSlot = basket.slots[slotKey]
    const sameId = Boolean(existingSlot && existingSlot.id === (base.itemId || base.id))
    const nextVariant = useDepth ? 'depth' : 'default'
    const sameVariant = sameId && (base.type !== 'pose' || existingSlot.variant === nextVariant)
    const basketActionLabel = sameVariant
      ? tr('从组合篮移除', 'Remove from basket')
      : (sameId && base.type === 'pose'
        ? (useDepth ? tr('更新为深度图', 'Switch to depth') : tr('更新为素体图', 'Switch to mannequin'))
        : tr('加入组合篮', 'Add to basket'))
    return h('div', { className: 'tw-insp-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': modalTitle },
      h('div', { className: 'tw-insp-modal-head' },
        h('div', { className: 'tw-insp-modal-heading' },
          h('div', { className: 'tw-insp-modal-titleline' },
            h('span', { className: 'tw-insp-modal-type' }, assetTypeLabel(base.type, tr)),
            h('div', { className: 'tw-insp-modal-title' }, modalTitle)),
          modalSub ? h('div', { className: 'tw-insp-modal-sub' }, modalSub) : null),
        h('button', {
          type: 'button', className: 'tw-insp-iconbtn is-lg',
          title: tr('关闭', 'Close'), 'aria-label': tr('关闭', 'Close'),
          onClick: () => setDetailModal(null),
        }, h(CloseIcon, { size: 16 }))),
      h('div', { className: 'tw-insp-modal-body' },
        h('div', { className: 'tw-insp-modal-media' },
          h('div', { className: 'tw-insp-modal-img-wrap' },
            h('button', {
              type: 'button', className: 'tw-insp-modal-img-btn',
              title: tr('查看大图', 'View full image'), 'aria-label': tr('查看大图', 'View full image'),
              onClick: () => openZoom(previewUrl, modalCaption, modalTitle),
            }, h('img', { src: proxySrc(previewUrl), alt: modalTitle })),
            renderZoomBtn(previewUrl, modalCaption, modalTitle, 16, true)),
          isPose ? h('div', { className: 'tw-insp-chip-row' },
            h('button', {
              type: 'button', className: 'tw-insp-chip' + (!useDepth ? ' is-on' : ''),
              onClick: () => setDetailModal((prev) => Object.assign({}, prev, { useDepth: false })),
            }, tr('3D 素体图', 'Mannequin')),
            h('button', {
              type: 'button', className: 'tw-insp-chip' + (useDepth ? ' is-on' : ''),
              onClick: () => setDetailModal((prev) => Object.assign({}, prev, { useDepth: true })),
            }, tr('深度图 (Depth)', 'Depth map'))) : null,
          angles.length > 1 ? h('div', { className: 'tw-insp-angles' },
            h('div', { className: 'tw-insp-sect-label' }, tr('切换角度', 'Switch angle')),
            h('div', { className: 'tw-insp-chip-row' },
              angles.map((ang) => h('button', {
                key: ang.id, type: 'button',
                className: 'tw-insp-chip' + (base.id === ang.id ? ' is-on' : ''),
                onClick: () => setDetailModal((prev) => Object.assign({}, prev, {
                  detail: Object.assign({}, prev.detail, {
                    id: ang.id,
                    angle: ang.angle,
                    angle_en: ang.angle_en || ang.angle,
                    mannequin_url: ang.mannequin_url,
                    depth_url: ang.depth_url,
                    thumbnail_url: ang.thumbnail_url || ang.mannequin_url,
                    depth_thumbnail_url: ang.depth_thumbnail_url || ang.depth_url,
                    image_url: useDepth ? ang.depth_url : ang.mannequin_url,
                  }),
                })),
              }, en && ang.angle_en ? ang.angle_en : ang.angle)))) : null),
        h('div', { className: 'tw-insp-modal-info' },
          detailModal.loading ? h('div', { className: 'tw-insp-inline-note' }, tr('正在加载详情…', 'Loading details…')) : null,
          detailModal.error ? h('div', { className: 'tw-insp-inline-note is-error' }, detailModal.error) : null,
          base.outfit_summary ? h('div', { className: 'tw-insp-detail-block' },
            h('div', { className: 'tw-insp-sect-label' }, tr('造型摘要', 'Summary')),
            h('div', { className: 'tw-insp-summary' }, en ? (base.outfit_summary_en || base.outfit_summary) : base.outfit_summary)) : null,
          base.english_keywords ? h('div', { className: 'tw-insp-detail-block' },
            h('div', { className: 'tw-insp-sect-label' }, tr('英文关键词', 'English keywords')),
            h('div', { className: 'tw-insp-keywords' }, base.english_keywords)) : null,
          Array.isArray(base.palette) && base.palette.length ? h('div', { className: 'tw-insp-palette' },
            h('span', { className: 'tw-insp-sect-label' }, tr('配色', 'Palette')),
            base.palette.map((tone) => h('span', { key: String(tone), className: 'tw-insp-tag' }, String(tone)))) : null,
          h('div', { className: 'tw-insp-modal-actions' },
            h('button', {
              type: 'button', className: 'tw-insp-btn is-primary',
              onClick: () => toggleBasketItem(base, useDepth),
            }, sameVariant ? h(CheckIcon, { size: 14 }) : h(PlusIcon, { size: 14 }), basketActionLabel),
            h('button', {
              type: 'button', className: 'tw-insp-btn' + (isFav ? ' is-fav' : ''),
              onClick: () => toggleFavoriteItem(base, useDepth),
            }, h(StarIcon, { size: 14, filled: isFav }), isFav ? tr('已收藏', 'Favorited') : tr('收藏', 'Favorite'))),
          h('div', { className: 'tw-insp-modal-divider', 'aria-hidden': true }),
          h('div', { className: 'tw-insp-modal-send' },
            h('div', { className: 'tw-insp-sect-label' }, tr('直接发送到', 'Send directly to')),
            h('div', { className: 'tw-insp-targets' },
              SEND_TARGETS.filter((t) => t.id !== 'image').map((target) => h('button', {
                key: target.id, type: 'button',
                disabled: Boolean(sendBusy) || !sendItem,
                className: 'tw-insp-target' + (target.id === 'imgedit' ? ' is-primary' : ''),
                onClick: () => handleSend(target.id, [sendItem], base.english_keywords || displayTitle(base, en), displayTitle(base, en)),
              }, sendBusy === target.id ? tr('下载中…', 'Sending…') : tr(target.zh, target.en))))),
          (base.source || base.license) ? h('div', { className: 'tw-insp-meta-line' },
            [base.source, base.license].filter(Boolean).join(' · ')) : null)))
  })()) : null

  const developerOverlay = devDialogOpen ? h('div', {
    className: 'tw-insp-modal-backdrop',
    onClick: (e) => { if (e.target === e.currentTarget && !devBusy) setDevDialogOpen(false) },
  }, h('div', {
    className: 'tw-insp-modal tw-insp-dev-modal',
    role: 'dialog', 'aria-modal': 'true',
    'aria-label': tr('开发者模式', 'Developer mode'),
    'aria-describedby': 'tw-insp-dev-desc',
  },
  h('div', { className: 'tw-insp-modal-head' },
    h('div', { className: 'tw-insp-modal-heading' },
      h('div', { className: 'tw-insp-modal-titleline' },
        h('span', { className: 'tw-insp-modal-type' }, h(LockIcon, { size: 11 }), tr('Star 验证', 'Star check')),
        h('div', { className: 'tw-insp-modal-title' }, tr('开发者模式', 'Developer mode'))),
      h('div', { className: 'tw-insp-modal-sub' },
        tr('保护内容安全设置，普通浏览不受影响', 'Protects the content safety setting; normal browsing is unaffected'))),
    h('button', {
      type: 'button', className: 'tw-insp-iconbtn is-lg',
      title: tr('关闭', 'Close'), 'aria-label': tr('关闭', 'Close'),
      disabled: devBusy,
      onClick: () => setDevDialogOpen(false),
    }, h(CloseIcon, { size: 16 }))),
  h('div', { className: 'tw-insp-dev-lead', id: 'tw-insp-dev-desc' },
    tr('内容安全设置默认锁定为 SFW 安全模式；只有通过 GitHub Star 验证后才会显示。',
      'Content safety settings are locked to SFW safe mode by default and appear only after GitHub star verification.')),
  h('div', { className: 'tw-insp-dev-box' },
    h('div', null,
      tr('点击「允许并验证」后，Tela 会在本机调用 GitHub CLI（gh），读取当前登录的 GitHub 账号，并查询该账号是否已给 ',
        'When you choose "Allow & verify", Tela runs your local GitHub CLI (gh) to read the signed-in GitHub account and check whether it has starred '),
      h('strong', null, 'GDWhisper/dsh-tela'),
      tr(' 点了 Star。Tela 不会读取或上传你的 GitHub Token；验证结果仅在本次 DSH 运行期间保留，重启后自动重新锁定。',
        '. Tela never reads or uploads your GitHub token. The result is kept only for this DSH run; restarting re-locks it.')),
    h('a', {
      className: 'tw-insp-dev-repo',
      href: developer.repoUrl || DEVELOPER_REPO_URL,
      target: '_blank', rel: 'noreferrer noopener',
    }, tr('在 GitHub 打开项目 ↗', 'Open the repository on GitHub ↗'))),
  h('div', { className: 'tw-insp-dev-note' },
    tr('开发者模式只校验 Star，不是年龄或身份验证；请确认你已成年并遵守当地法律法规。',
      'Developer mode only checks a star; it is not age or identity verification. Make sure you are an adult and follow local laws.')),
  devNotStarred
    ? h('div', { className: 'tw-insp-dev-error is-warn', role: 'status' },
      h(InfoIcon, { size: 15 }),
      h('span', null, tr('当前 GitHub 账号 @' + devNotStarred + ' 尚未给本项目点 Star。点 Star 后再重新验证。',
        'The GitHub account @' + devNotStarred + ' has not starred this project yet. Star it, then verify again.')))
    : null,
  devError
    ? h('div', { className: 'tw-insp-dev-error', role: 'alert' },
      h(InfoIcon, { size: 15 }),
      h('span', null, devError))
    : null,
  h('div', { className: 'tw-insp-dev-foot' },
    h('button', {
      type: 'button', className: 'tw-insp-btn',
      disabled: devBusy,
      onClick: () => setDevDialogOpen(false),
    }, devNotStarred || devError ? tr('关闭', 'Close') : tr('取消', 'Cancel')),
    h('button', {
      type: 'button', className: 'tw-insp-btn is-primary',
      disabled: devBusy,
      onClick: verifyDeveloper,
    }, devBusy
      ? tr('正在验证…', 'Verifying…')
      : ((devNotStarred || devError) ? tr('重新验证', 'Verify again') : tr('允许并验证', 'Allow & verify')))))) : null

  // --- Empty / loading / error states ---
  const renderEmpty = (icon, title, text, action, isError) => h('div', { className: 'tw-insp-empty' + (isError ? ' is-error' : '') },
    h('div', { className: 'tw-insp-empty-ico', 'aria-hidden': true }, icon),
    h('div', { className: 'tw-insp-empty-title' }, title),
    h('div', { className: 'tw-insp-empty-text' }, text),
    action || null)

  const pageNum = Math.floor(offset / 12) + 1
  const totalPages = Math.max(1, Math.ceil(totalMatched / 12))

  let content
  if (subTab === 'used') {
    content = usedLoading
      ? h('div', { className: 'tw-insp-loading' }, tr('正在读取使用记录…', 'Loading used history…'))
      : (filteredUsed.length
        ? h('div', { className: 'tw-insp-grid' }, filteredUsed.map(renderUsedCard))
        : renderEmpty(h(HistoryIcon, { size: 20 }), tr('还没有使用记录', 'No used entries yet'),
          tr('把角色卡、姿势、服装、人像或搭配配方发送到任意工作流后，会自动记在这里。',
            'Anything you send to a workflow is indexed here automatically.'),
          h('button', { type: 'button', className: 'tw-insp-btn', onClick: () => switchSubTab('character') }, tr('去挑素材', 'Browse assets'))))
  } else if (subTab === 'favorites') {
    content = favLoading
      ? h('div', { className: 'tw-insp-loading' }, tr('正在读取收藏夹…', 'Loading favorites…'))
      : (filteredFavorites.length
        ? h('div', { className: 'tw-insp-grid' }, filteredFavorites.map(renderFavoriteCard))
        : renderEmpty(h(StarIcon, { size: 20 }), tr('收藏夹还是空的', 'No favorites yet'),
          tr('浏览角色卡、姿势、服装或人像时点星形按钮收藏，或在组合篮里保存搭配配方。',
            'Star any asset while browsing, or save a recipe from the basket.'),
          h('button', { type: 'button', className: 'tw-insp-btn', onClick: () => switchSubTab('character') }, tr('去挑素材', 'Browse assets'))))
  } else if (loading && !items) {
    content = h('div', { className: 'tw-skel-grid' },
      Array.from({ length: 8 }, (_, i) => h('div', { key: i, className: 'tw-skel-card' },
        h('div', { className: 'tw-skel', style: { height: 180 } }),
        h('div', { className: 'tw-skel', style: { height: 16, width: '75%' } }),
        h('div', { className: 'tw-skel', style: { height: 14, width: '50%' } }))))
  } else if (errorMsg) {
    content = renderEmpty(h(ImageIcon, { size: 20 }), tr('加载失败', 'Load failed'), errorMsg,
      h('button', { type: 'button', className: 'tw-insp-btn is-primary', onClick: () => fetchSearch(subTab, { random: randomTick > 0 }) }, tr('重试', 'Retry')), true)
  } else if (items && items.length) {
    content = h(React.Fragment, null,
      h('div', { className: 'tw-insp-grid', style: { opacity: loading ? 0.6 : 1, transition: 'opacity 140ms ease' } }, items.map(renderAssetCard)),
      randomTick === 0 ? h('div', { className: 'tw-insp-pager' },
        h('button', {
          type: 'button', className: 'tw-insp-btn', disabled: offset <= 0,
          onClick: () => setOffset(Math.max(0, offset - 12)),
        }, tr('‹ 上一页', '‹ Prev')),
        h('span', { className: 'tw-insp-pager-info' },
          tr('第 ' + pageNum + ' / ' + totalPages + ' 页 · 共 ' + totalMatched + ' 条',
            'Page ' + pageNum + ' / ' + totalPages + ' · ' + totalMatched + ' total')),
        h('button', {
          type: 'button', className: 'tw-insp-btn', disabled: offset + 12 >= totalMatched,
          onClick: () => setOffset(offset + 12),
        }, tr('下一页 ›', 'Next ›'))) : null)
  } else {
    content = renderEmpty(h(SearchIcon, { size: 20 }), tr('没有匹配的素材', 'No matching assets'),
      tr('试试换个关键词，或清除当前的搜索与筛选条件。', 'Try different keywords, or clear the current search and filters.'),
      hasActiveFilters ? h('button', { type: 'button', className: 'tw-insp-btn', onClick: resetFilters }, tr('清除搜索与筛选', 'Clear search & filters')) : null)
  }

  return h(React.Fragment, null,
    h('div', { className: 'tw-insp-root' },
      topBar,
      statsError ? h('div', { className: 'tw-insp-notice' },
        h('span', null, tr('参考库统计加载失败：', 'Failed to load gallery stats: ') + statsError),
        h('button', { type: 'button', className: 'tw-insp-btn is-small', onClick: refreshStats }, tr('重试', 'Retry'))) : null,
      filterBar,
      studioPanel,
      subTab === 'used' ? h('div', { className: 'tw-insp-note' },
        tr('这里仅保存发送记录索引，不强留图片文件；清理本地下载图后，再次发送会自动按原址重新下载。',
          'Stores index entries only (not image files). After cleaning local downloads, re-sending automatically fetches the image again.')) : null,
      content,
      h('div', { className: 'tw-insp-footer' },
        tr('数据源：POSE & CHARACTER Atlas (ai-pose-gallery.anhao.app) · 在线按需拉取，不打包原站图库；二次元服装来自 CharaDB，仅供个人学习与创作参考。',
          'Source: POSE & CHARACTER Atlas (ai-pose-gallery.anhao.app) · Loaded on demand, not bundled; CharaDB anime outfits are for personal AI reference only.')),
    ),
    detailOverlay,
    developerOverlay,
  )
}

export function renderInspirationTab(ctx) {
  return h(InspirationTabView, ctx)
}
