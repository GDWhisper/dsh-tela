// Inspiration tab: integrates POSE & CHARACTER Atlas (ai-pose-gallery.anhao.app)
// via the plugin's backend MCP bridge, allowlisted image proxy, composition basket,
// recipe/sheet prompt builder, local favorites, and one-click send to all workflows.
import React from 'react'
import { h, uiLang } from '../i18n/runtime.js'
import { API, c, mono, call } from '../api.js'
import { adaptInspirationPrompt } from '../../server/inspiration-prompt.js'
import { ZoomInIcon } from '../components/primitives.js'

export { adaptInspirationPrompt }

const BASKET_KEY = 'tela-workbench.inspiration-basket.v1'
const SFW_KEY = 'tela-workbench.inspiration-sfw.v1'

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

function readInitialSfw() {
  try {
    const saved = window.localStorage.getItem(SFW_KEY)
    // Default strictly ON (safe mode) unless explicitly turned off.
    if (saved === '0') return false
    return true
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

function displaySub(item, en) {
  if (item.type === 'character') {
    const parts = [en ? (item.category_en || item.category) : item.category, item.style].filter(Boolean)
    return parts.join(' · ')
  }
  if (item.type === 'pose') {
    const parts = [en ? (item.angle_en || item.angle) : item.angle, en ? (item.category_en || item.category) : item.category].filter(Boolean)
    return parts.join(' · ')
  }
  if (item.type === 'costume') {
    const parts = [item.tier, en ? (item.category_en || item.category) : item.category].filter(Boolean)
    return parts.join(' · ')
  }
  if (item.type === 'portrait') {
    const parts = [item.hair_length, en ? (item.hairstyle_en || item.hairstyle) : item.hairstyle].filter(Boolean)
    return parts.join(' · ')
  }
  return ''
}

const SEND_TARGET_LABELS = Object.fromEntries(SEND_TARGETS.map((t) => [t.id, t]))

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
  const [sfwOnly, setSfwOnly] = React.useState(() => readInitialSfw())
  const [sfwMenuOpen, setSfwMenuOpen] = React.useState(false)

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
  const searchSeqRef = React.useRef(0)
  const detailSeqRef = React.useRef(0)
  const recipeSeqRef = React.useRef(0)
  const favSeqRef = React.useRef(0)
  const usedSeqRef = React.useRef(0)
  const cacheSeqRef = React.useRef(0)
  const sfwWrapRef = React.useRef(null)

  React.useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  React.useEffect(() => {
    if (!detailModal && !sfwMenuOpen) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (detailModal) setDetailModal(null)
        else if (sfwMenuOpen) setSfwMenuOpen(false)
      }
    }
    const onPointerDown = (e) => {
      if (sfwMenuOpen && sfwWrapRef.current && !sfwWrapRef.current.contains(e.target)) {
        setSfwMenuOpen(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [detailModal, sfwMenuOpen])

  // Persist basket & SFW preference
  React.useEffect(() => {
    try { window.localStorage.setItem(BASKET_KEY, JSON.stringify(basket)) } catch { /* ignore */ }
  }, [basket])
  React.useEffect(() => {
    try { window.localStorage.setItem(SFW_KEY, sfwOnly ? '1' : '0') } catch { /* ignore */ }
  }, [sfwOnly])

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

  const refreshCacheInfo = React.useCallback(async () => {
    const seq = ++cacheSeqRef.current
    try {
      const activePaths = typeof getActivePathsRef.current === 'function' ? getActivePathsRef.current() : []
      const data = await call('POST', '/inspiration/cache/cleanup', { dryRun: true, activePaths })
      if (mountedRef.current && seq === cacheSeqRef.current) setCacheInfo(data)
    } catch { /* ignore */ }
  }, [])

  // Load stats, favorites, and used index once
  React.useEffect(() => {
    let alive = true
    const initFavSeq = ++favSeqRef.current
    const initUsedSeq = ++usedSeqRef.current
    call('GET', '/inspiration/stats')
      .then((data) => { if (alive) { setStats(data); setStatsError('') } })
      .catch((err) => { if (alive) setStatsError(String((err && err.message) || err)) })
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
        setItems([])
        setTotalMatched(0)
        setErrorMsg(String((err && err.message) || err))
      })
      .finally(() => {
        if (mountedRef.current && seq === searchSeqRef.current) setLoading(false)
      })
  }, [searchTerm, offset, sfwOnly, filters])

  React.useEffect(() => {
    if (subTab === 'favorites' || subTab === 'used') return
    fetchSearch(subTab, { random: randomTick > 0 })
  }, [subTab, searchTerm, offset, sfwOnly, filters, randomTick, fetchSearch])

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

  const favIdSet = React.useMemo(() => new Set(favorites.map((f) => f.id)), [favorites])
  const orderedRefs = React.useMemo(
    () => orderedRefsFromSlots(basket.slots, basket.useDepth),
    [basket.slots, basket.useDepth],
  )
  const basketCount = Object.values(basket.slots).filter(Boolean).length

  const isItemInBasket = (item) => {
    const key = slotKeyForType(item.type)
    const cur = basket.slots[key]
    return Boolean(cur && cur.id === (item.itemId || item.id))
  }

  const toggleBasketItem = (item, explicitDepth) => {
    const key = slotKeyForType(item.type)
    const forceDepth = key === 'pose'
      ? (explicitDepth !== undefined ? Boolean(explicitDepth) : (item.variant ? item.variant === 'depth' : Boolean(filters.poseDepth)))
      : false
    const normalized = normalizeBasketItem(item, key === 'pose' ? forceDepth : undefined)
    if (!normalized) return
    recipeSeqRef.current += 1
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
        const payload = Object.assign({
          id: fid,
          kind: 'item',
          itemId: normalized.id,
          name: displayTitle(item, false),
          name_en: item.name_en || item.title_en || '',
          category: item.category || '',
          angle: item.angle || '',
          tier: item.tier || '',
          style: item.style || '',
          image_url: normalized.image_url,
          thumbnail_url: normalized.thumbnail_url,
          mannequin_url: normalized.mannequin_url,
          depth_url: normalized.depth_url,
          depth_thumbnail_url: normalized.depth_thumbnail_url,
          variant: normalized.variant,
          source: normalized.source,
          license: normalized.license,
          is_nsfw: normalized.is_nsfw,
        })
        const res = await call('POST', '/inspiration/favorites', payload)
        if (mountedRef.current && seq === favSeqRef.current) {
          setFavorites(Array.isArray(res && res.items) ? res.items : [])
        }
        if (flashRef.current) flashRef.current(tr('已保存到灵感收藏夹', 'Saved to inspiration favorites'), c.ok)
      }
    } catch (err) {
      if (flashRef.current) flashRef.current(String((err && err.message) || err), c.error)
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
      if (flashRef.current) flashRef.current(String((err && err.message) || err), c.error)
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
        flashRef.current(String((err && err.message) || err), c.error)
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
      if (flashRef.current) flashRef.current(String((err && err.message) || err), c.error)
    } finally {
      if (mountedRef.current) setSendBusy('')
    }
  }

  const restoreFavoriteToBasket = (fav) => {
    if (fav.kind === 'recipe') {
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
    toggleBasketItem(first)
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

  const pillStyle = (active) => ({
    padding: '5px 11px', borderRadius: 999, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap',
    border: '1px solid ' + (active ? c.brand : c.border),
    background: active ? 'color-mix(in srgb, ' + c.brand + ' 14%, transparent)' : 'transparent',
    color: active ? c.brand : c.text2,
    fontWeight: active ? 600 : 500,
  })

  const selectStyle = {
    padding: '5px 8px', borderRadius: 8, fontSize: 12, color: c.text,
    background: c.layer1, border: '1px solid ' + c.border, maxWidth: '100%', boxSizing: 'border-box',
  }

  const miniBtn = (active, tone) => ({
    padding: '4px 8px', borderRadius: 7, fontSize: 11.5, cursor: 'pointer', whiteSpace: 'nowrap',
    border: '1px solid ' + (active ? (tone || c.brand) : c.border),
    background: active ? 'color-mix(in srgb, ' + (tone || c.brand) + ' 14%, transparent)' : c.layer1,
    color: active ? (tone || c.brand) : c.text2,
    fontWeight: active ? 600 : 400,
  })

  const totals = stats && stats.totals ? stats.totals : null

  // --- Sub-tab bar + right controls ---
  const topBar = h('div', { className: 'tw-insp-topbar' },
    h('div', { className: 'tw-insp-subtabs' },
      [
        ['character', tr('角色卡', 'Characters'), totals ? totals.characters : null],
        ['pose', tr('姿势', 'Poses'), totals ? (sfwOnly ? totals.poses_sfw : totals.poses_total) : null],
        ['costume', tr('服装', 'Costumes'), totals ? (sfwOnly ? totals.costumes_sfw : totals.costumes_total) : null],
        ['portrait', tr('人像', 'Portraits'), totals ? totals.portraits : null],
        ['used', tr('使用过', 'Used'), filteredUsed.length || null],
        ['favorites', tr('收藏夹', 'Favorites'), filteredFavorites.length || null],
      ].map(([id, label, count]) => h('button', {
        key: id,
        type: 'button',
        style: pillStyle(subTab === id),
        onClick: () => switchSubTab(id),
      }, label + (count ? ' (' + count + ')' : ''))),
    ),
    h('div', { className: 'tw-insp-actions' },
      h('div', { ref: sfwWrapRef, style: { position: 'relative' } },
        h('button', {
          type: 'button',
          style: miniBtn(!sfwOnly, c.warn),
          title: tr('默认开启 SFW 安全模式', 'SFW safe mode is ON by default'),
          onClick: () => setSfwMenuOpen((v) => !v),
        }, sfwOnly ? tr('SFW 安全模式：开', 'SFW: ON') : tr('SFW 已关闭（18+）', 'SFW: OFF (18+)')),
        sfwMenuOpen ? h('div', { className: 'tw-insp-popover' },
          h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } },
            tr('内容安全筛选', 'Content Safety Filter')),
          h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.55 } },
            tr('严格遵循源站默认设置：默认隐藏 18+ 性感/双人姿势与内衣分类。仅供合法艺术与人体动态学习参考。',
              'Mirrors the source default: hides 18+ poses and lingerie categories. For lawful art study and reference only.')),
          h('label', { style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer', color: c.text } },
            h('input', {
              type: 'checkbox',
              checked: sfwOnly,
              onChange: (e) => {
                const nextSfw = Boolean(e.target.checked)
                setSfwOnly(nextSfw)
                setOffset(0)
                if (nextSfw) {
                  setFilters((prev) => Object.assign({}, prev, { category: '', system: '' }))
                }
              },
            }),
            tr('开启 SFW 安全模式（推荐）', 'Enable SFW safe mode (recommended)')),
          h('div', { style: { display: 'flex', justifyContent: 'flex-end' } },
            h('button', { type: 'button', style: miniBtn(false), onClick: () => setSfwMenuOpen(false) },
              tr('完成', 'Done'))),
        ) : null,
      ),
      h('button', {
        type: 'button',
        style: miniBtn(basketOpen || basketCount > 0, c.brand),
        onClick: () => setBasketOpen((v) => !v),
      }, tr('组合篮', 'Basket') + (basketCount ? ' (' + basketCount + ')' : '')),
    ),
  )

  // --- Filter bar ---
  const filterBar = (subTab !== 'favorites' && subTab !== 'used') ? h('div', { className: 'tw-insp-filters' },
    h('input', {
      type: 'search',
      value: queryInput,
      placeholder: subTab === 'character'
        ? tr('搜角色/风格/服装，如 旗袍、JK、cyberpunk…', 'Search character, outfit, style...')
        : (subTab === 'pose'
          ? tr('搜动作/编号，如 坐姿、回头、P001…', 'Search pose or ID, e.g. sitting, P001...')
          : (subTab === 'costume'
            ? tr('搜服装/关键词，如 汉服、水手服、denim…', 'Search outfit, e.g. hanfu, sailor, denim...')
            : tr('搜发型/发长，如 波波头、短发、wolf cut…', 'Search hairstyle, e.g. bob, wolf cut...'))),
      onChange: (e) => setQueryInput(e.target.value),
      onKeyDown: (e) => { if (e.key === 'Enter') triggerSearch() },
      style: Object.assign({}, selectStyle, { flex: '1 1 200px', minWidth: 160 }),
    }),
    subTab === 'character' ? [
      h('select', { key: 'cat', value: filters.category, onChange: (e) => applyFilter({ category: e.target.value }), style: selectStyle },
        h('option', { value: '' }, tr('全部分类', 'All categories')),
        charCategories.map((cat) => h('option', { key: cat.name, value: cat.name }, cat.name + ' (' + cat.count + ')'))),
      h('select', { key: 'sty', value: filters.style, onChange: (e) => applyFilter({ style: e.target.value }), style: selectStyle },
        h('option', { value: '' }, tr('全部画风', 'All styles')),
        h('option', { value: '写实' }, tr('写实', 'Realistic')),
        h('option', { value: '二次元' }, tr('二次元', 'Anime'))),
      h('select', { key: 'gen', value: filters.gender, onChange: (e) => applyFilter({ gender: e.target.value }), style: selectStyle },
        h('option', { value: '' }, tr('不限性别', 'Any gender')),
        h('option', { value: '女' }, tr('女', 'Female')),
        h('option', { value: '男' }, tr('男', 'Male'))),
    ] : null,
    subTab === 'pose' ? [
      h('select', { key: 'sys', value: filters.system, onChange: (e) => applyFilter({ system: e.target.value }), style: selectStyle },
        h('option', { value: '' }, tr('全部体系', 'All systems')),
        poseSystems.filter((s) => !sfwOnly || !s.is_nsfw).map((s) => h('option', { key: s.name, value: s.name }, s.name + (s.count ? ' (' + s.count + ')' : '')))),
      h('select', { key: 'pcat', value: filters.category, onChange: (e) => applyFilter({ category: e.target.value }), style: selectStyle },
        h('option', { value: '' }, tr('全部动作', 'All actions')),
        poseCategories.map((cat) => {
          const val = typeof cat === 'string' ? cat : (cat.name || '')
          const cnt = typeof cat === 'object' && cat && cat.count ? ' (' + cat.count + ')' : ''
          return h('option', { key: val, value: val }, val + cnt)
        })),
      h('select', { key: 'ang', value: filters.angle, onChange: (e) => applyFilter({ angle: e.target.value }), style: selectStyle },
        h('option', { value: '' }, tr('全部视角', 'All angles')),
        [['正面', 'Front'], ['斜侧', '3/4'], ['侧面', 'Side'], ['俯视', 'High'], ['仰视', 'Low']].map(([zh, eng]) =>
          h('option', { key: zh, value: zh }, tr(zh, eng)))),
      h('button', {
        key: 'dep',
        type: 'button',
        style: miniBtn(filters.poseDepth, c.brand),
        onClick: () => applyFilter({ poseDepth: !filters.poseDepth }),
      }, filters.poseDepth ? tr('当前：深度图', 'Mode: Depth') : tr('当前：素体图', 'Mode: Mannequin')),
    ] : null,
    subTab === 'costume' ? [
      h('select', { key: 'tier', value: filters.tier, onChange: (e) => applyFilter({ tier: e.target.value }), style: selectStyle },
        h('option', { value: '' }, tr('全部类型', 'All tiers')),
        h('option', { value: '现实' }, tr('现实', 'Realistic')),
        h('option', { value: '二次元' }, tr('二次元', 'Anime'))),
      h('select', { key: 'src', value: filters.source, onChange: (e) => applyFilter({ source: e.target.value }), style: selectStyle },
        h('option', { value: '' }, tr('全部来源', 'All sources')),
        h('option', { value: 'gia-real' }, tr('ギア · 现实', 'Gia · Realistic')),
        h('option', { value: 'shisei' }, tr('中国历代 (Shisei)', 'Chinese dynasties (Shisei)')),
        h('option', { value: 'gia-anime' }, tr('ギア · 二次元', 'Gia · Anime')),
        h('option', { value: 'charadb' }, tr('CharaDB · 二次元', 'CharaDB · Anime'))),
      costumeCategories.length ? h('select', { key: 'ccat', value: filters.category, onChange: (e) => applyFilter({ category: e.target.value }), style: selectStyle },
        h('option', { value: '' }, tr('全部分类', 'All categories')),
        costumeCategories.filter((cat) => !sfwOnly || !(typeof cat === 'object' && cat && cat.is_nsfw)).slice(0, 60).map((cat) => {
          const val = typeof cat === 'string' ? cat : (cat.name || '')
          const cnt = typeof cat === 'object' && cat && cat.count ? ' (' + cat.count + ')' : ''
          return h('option', { key: val, value: val }, val + cnt)
        })) : null,
    ] : null,
    subTab === 'portrait' ? [
      h('select', { key: 'hl', value: filters.hairLength, onChange: (e) => applyFilter({ hairLength: e.target.value }), style: selectStyle },
        h('option', { value: '' }, tr('全部发长', 'All lengths')),
        (portraitLengths.length ? portraitLengths : [
          { name: '短发', name_en: 'Short' },
          { name: '中长发', name_en: 'Medium' },
          { name: '长发', name_en: 'Long' },
        ]).map((x) => {
          const val = typeof x === 'string' ? x : (x.name || '')
          const label = typeof x === 'string' ? x : (en && x.name_en ? x.name_en : val)
          const cnt = typeof x === 'object' && x && x.count ? ' (' + x.count + ')' : ''
          return h('option', { key: val, value: val }, label + cnt)
        })),
      portraitHairstyles.length ? h('select', { key: 'hs', value: filters.hairstyle, onChange: (e) => applyFilter({ hairstyle: e.target.value }), style: selectStyle },
        h('option', { value: '' }, tr('全部发型', 'All hairstyles')),
        portraitHairstyles.map((x) => {
          const val = typeof x === 'string' ? x : (x.name || '')
          const cnt = typeof x === 'object' && x && x.count ? ' (' + x.count + ')' : ''
          return h('option', { key: val, value: val }, val + cnt)
        })) : null,
      h('button', {
        key: 'pop',
        type: 'button',
        style: miniBtn(filters.popularOnly, c.brand),
        onClick: () => applyFilter({ popularOnly: !filters.popularOnly }),
      }, tr('热门', 'Popular')),
    ] : null,
    h('button', { type: 'button', style: miniBtn(true, c.brand), onClick: triggerSearch }, tr('搜索', 'Search')),
    h('button', { type: 'button', style: miniBtn(false), onClick: triggerRandom }, tr('随机一组', 'Random')),
  ) : (subTab === 'used' ? h('div', { className: 'tw-insp-filters' },
    h('button', { type: 'button', style: pillStyle(usedFilter === 'all'), onClick: () => setUsedFilter('all') }, tr('全部', 'All')),
    h('button', { type: 'button', style: pillStyle(usedFilter === 'item'), onClick: () => setUsedFilter('item') }, tr('单图素材', 'Single items')),
    h('button', { type: 'button', style: pillStyle(usedFilter === 'recipe'), onClick: () => setUsedFilter('recipe') }, tr('搭配配方', 'Recipes')),
    h('div', { className: 'tw-insp-used-tools' },
      cacheInfo ? h('span', { style: { fontSize: 11.5, color: c.text2 } },
        tr('已下载 ' + cacheInfo.totalFiles + ' 张 (' + formatBytes(cacheInfo.totalBytes) + ') · 可清理 ' + cacheInfo.removableFiles + ' 张',
          cacheInfo.totalFiles + ' cached (' + formatBytes(cacheInfo.totalBytes) + ') · ' + cacheInfo.removableFiles + ' removable')) : null,
      h('button', {
        type: 'button',
        disabled: cacheBusy || !(cacheInfo && cacheInfo.removableFiles > 0),
        title: tr('仅清理未出现在当前草稿里的灵感下载图；使用记录和收藏夹不会丢，下次发送会自动重下',
          'Removes only downloaded inspiration images not used in current drafts; index entries are preserved and auto-redownloaded if needed.'),
        style: miniBtn(Boolean(cacheInfo && cacheInfo.removableFiles > 0), c.brand),
        onClick: runCacheCleanup,
      }, cacheBusy ? tr('清理中…', 'Cleaning…') : tr('清理未使用的下载图', 'Clean unused images')),
      usedItems.length > 0 ? (clearUsedConfirm
        ? h(React.Fragment, null,
          h('button', { type: 'button', style: miniBtn(true, c.error), onClick: clearAllUsed }, tr('确认清空', 'Confirm')),
          h('button', { type: 'button', style: miniBtn(false), onClick: () => setClearUsedConfirm(false) }, tr('取消', 'Cancel')))
        : h('button', { type: 'button', style: miniBtn(false, c.error), onClick: () => setClearUsedConfirm(true) }, tr('清空记录', 'Clear index'))) : null,
    ),
  ) : h('div', { className: 'tw-insp-filters' },
    h('button', { type: 'button', style: pillStyle(favFilter === 'all'), onClick: () => setFavFilter('all') }, tr('全部', 'All')),
    h('button', { type: 'button', style: pillStyle(favFilter === 'item'), onClick: () => setFavFilter('item') }, tr('单图素材', 'Single items')),
    h('button', { type: 'button', style: pillStyle(favFilter === 'recipe'), onClick: () => setFavFilter('recipe') }, tr('搭配配方', 'Saved recipes')),
    h('span', { style: { fontSize: 11.5, color: c.text2, marginLeft: 'auto' } },
      tr('共 ' + filteredFavorites.length + ' 条收藏（仅保存在本机）', filteredFavorites.length + ' saved locally')),
  ))

  // --- Basket drawer ---
  const slotLabels = [
    ['character', tr('角色卡', 'Character')],
    ['portrait', tr('人像', 'Portrait')],
    ['costume', tr('服装', 'Costume')],
    ['pose', tr('姿势', 'Pose')],
  ]
  const basketPanel = basketOpen ? h('div', { className: 'tw-insp-basket' },
    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
        h('span', { style: { fontWeight: 600, fontSize: 13, color: c.text } },
          tr('组合篮与配方工作台', 'Composition Basket & Recipe')),
        h('span', { style: { fontSize: 11.5, color: c.text2 } },
          basket.slots.character
            ? tr('当前：角色卡模式（角色卡优先于人像）', 'Mode: Character Sheet (overrides Portrait)')
            : tr('当前：混搭模式（人像 + 服装 + 姿势）', 'Mode: Mix (Portrait + Costume + Pose)')),
      ),
      h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
        h('button', { type: 'button', style: miniBtn(false), disabled: recipeBusy, onClick: () => generateRecipe(true) },
          tr('随机补齐/搭配', 'Random fill')),
        basketCount > 0 ? h('button', { type: 'button', style: miniBtn(false, c.error), onClick: clearBasket },
          tr('清空', 'Clear')) : null,
        h('button', { type: 'button', style: miniBtn(false), onClick: () => setBasketOpen(false) },
          tr('收起', 'Hide')),
      ),
    ),
    h('div', { className: 'tw-insp-basket-slots' },
      slotLabels.map(([key, label]) => {
        const slotItem = basket.slots[key]
        const thumb = slotItem
          ? (key === 'pose' ? ((basket.useDepth ? slotItem.depth_thumbnail_url : slotItem.thumbnail_url) || slotItem.thumbnail_url || slotItem.image_url) : (slotItem.thumbnail_url || slotItem.image_url))
          : ''
        return h('div', { key, className: 'tw-insp-slot' + (slotItem ? ' is-filled' : '') },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: c.text2 } },
            h('span', null, label),
            slotItem ? h('button', {
              type: 'button',
              onClick: () => removeBasketSlot(key),
              style: { border: 'none', background: 'transparent', color: c.text2, cursor: 'pointer', padding: 0, fontSize: 12 },
            }, '×') : null,
          ),
          slotItem ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 } },
            h('button', {
              type: 'button',
              className: 'tw-insp-slot-thumb-btn',
              title: tr('查看大图', 'View full image'),
              'aria-label': tr('查看大图', 'View full image'),
              onClick: () => openZoom(resolveFullImageUrl(slotItem, key === 'pose' ? basket.useDepth : undefined, thumb), slotItem.label, slotItem.label),
            }, h('img', { src: proxySrc(thumb), alt: slotItem.label, style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' } })),
            h('div', { style: { minWidth: 0, flex: 1 } },
              h('div', { style: { fontSize: 11.5, color: c.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, slotItem.label),
              key === 'pose' ? h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: c.text2, marginTop: 2, cursor: 'pointer' } },
                h('input', {
                  type: 'checkbox',
                  checked: Boolean(basket.useDepth),
                  onChange: (e) => setBasket((prev) => Object.assign({}, prev, { useDepth: Boolean(e.target.checked) })),
                }),
                tr('使用深度图', 'Depth map')) : null,
            ),
          ) : h('div', { style: { fontSize: 11, color: c.text3 || c.text2, padding: '10px 0' } },
            tr('在下方点「＋组合」加入', 'Click "+ Add" below')),
        )
      }),
    ),
    h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
      h('select', {
        value: basket.stylePreset,
        onChange: (e) => setBasket((prev) => Object.assign({}, prev, { stylePreset: e.target.value })),
        style: selectStyle,
      }, STYLE_PRESETS.map(([id, zh, eng]) => h('option', { key: id, value: id }, tr(zh, eng)))),
      h('select', {
        value: basket.lang,
        onChange: (e) => setBasket((prev) => Object.assign({}, prev, { lang: e.target.value })),
        style: selectStyle,
      },
      h('option', { value: 'zh' }, tr('中文提示词', 'Chinese prompt')),
      h('option', { value: 'en' }, tr('英文提示词', 'English prompt'))),
      h('button', {
        type: 'button',
        disabled: recipeBusy,
        style: miniBtn(true, c.brand),
        onClick: () => generateRecipe(false),
      }, recipeBusy ? tr('生成中…', 'Generating…') : tr('生成配方提示词', 'Generate recipe prompt')),
      h('select', {
        value: basket.sheetTemplate,
        onChange: (e) => setBasket((prev) => Object.assign({}, prev, { sheetTemplate: e.target.value })),
        style: selectStyle,
      }, SHEET_TEMPLATES.map(([id, zh, eng]) => h('option', { key: id, value: id }, tr(zh, eng)))),
      h('button', {
        type: 'button',
        disabled: sheetBusy,
        style: miniBtn(false),
        onClick: generateSheetPrompt,
      }, sheetBusy ? tr('生成中…', 'Generating…') : tr('角色设定卡提示词', 'Sheet prompt')),
      basketCount > 0 ? h('button', {
        type: 'button',
        style: miniBtn(false),
        onClick: () => setSaveDialogOpen((v) => !v),
      }, tr('保存配方到收藏夹', 'Save recipe')) : null,
    ),
    saveDialogOpen ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
      h('input', {
        type: 'text',
        value: favSaveName,
        placeholder: tr('给这套搭配起个名字（可选）', 'Name this recipe (optional)'),
        onChange: (e) => setFavSaveName(e.target.value),
        onKeyDown: (e) => { if (e.key === 'Enter') saveBasketRecipeFavorite() },
        style: Object.assign({}, selectStyle, { flex: '1 1 220px' }),
      }),
      h('button', { type: 'button', style: miniBtn(true, c.ok), onClick: saveBasketRecipeFavorite }, tr('确认保存', 'Save')),
      h('button', { type: 'button', style: miniBtn(false), onClick: () => setSaveDialogOpen(false) }, tr('取消', 'Cancel')),
    ) : null,
    orderedRefs.length > 0 ? h('div', { style: { fontSize: 11.5, color: c.text2, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
      h('span', null, tr('参考顺序：', 'Order:')),
      orderedRefs.map((r, i) => h('span', {
        key: r.type + '-' + r.id,
        style: { padding: '2px 7px', borderRadius: 6, background: c.layer2, border: '1px solid ' + c.border, color: c.text, fontFamily: mono, fontSize: 11 },
      }, tr('图' + (i + 1) + ' ', 'Img ' + (i + 1) + ' ') + ((en && r.name_en ? r.name_en : r.label) || '').slice(0, 18))),
    ) : null,
    h('textarea', {
      value: basket.prompt,
      rows: 4,
      placeholder: tr('点击「生成配方提示词」或「角色设定卡提示词」，也可以直接在这里修改…', 'Click "Generate recipe prompt" or edit directly here...'),
      onChange: (e) => setBasket((prev) => Object.assign({}, prev, { prompt: e.target.value })),
      style: {
        width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 8, fontSize: 12,
        lineHeight: 1.55, color: c.text, background: c.layer1, border: '1px solid ' + c.border, resize: 'vertical',
      },
    }),
    h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
      h('span', { style: { fontSize: 11.5, color: c.text2, marginRight: 2 } }, tr('发送到：', 'Send to:')),
      SEND_TARGETS.map((target) => h('button', {
        key: target.id,
        type: 'button',
        disabled: Boolean(sendBusy) || (target.needImages && !orderedRefs.length) || (!target.needImages && !basket.prompt.trim()),
        style: miniBtn(target.id === 'imgedit' && orderedRefs.length > 0, c.brand),
        onClick: () => handleSend(
          target.id,
          orderedRefs,
          basket.prompt,
          orderedRefs[0] ? orderedRefs[0].label : '',
          { slots: basket.slots, stylePreset: basket.stylePreset, lang: basket.lang, useDepth: basket.useDepth, mode: basket.slots.character ? 'character' : 'mix' },
        ),
      }, sendBusy === target.id ? tr('下载中…', 'Sending…') : tr(target.zh, target.en))),
    ),
  ) : null

  // --- Card renderer ---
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
    return h('div', { key, className: 'tw-insp-card' },
      h('div', { className: 'tw-insp-thumb-wrap' },
        h('button', {
          type: 'button',
          className: 'tw-insp-thumb-btn' + (item.type === 'character' ? ' is-landscape' : ''),
          onClick: () => openDetail(item),
        },
        h('img', {
          src: proxySrc(thumb),
          loading: 'lazy',
          alt: title,
          className: 'tw-insp-thumb',
        }),
        item.is_nsfw ? h('span', { className: 'tw-insp-badge is-nsfw' }, '18+') : null,
        showDepth ? h('span', { className: 'tw-insp-badge is-depth' }, 'DEPTH') : null,
        ),
        renderZoomBtn(fullUrl, zoomCaption, title),
      ),
      h('div', { className: 'tw-insp-meta' },
        h('div', { className: 'tw-insp-title', title }, title),
        h('div', { className: 'tw-insp-sub' }, sub),
        h('div', { className: 'tw-insp-card-actions' },
          h('button', {
            type: 'button',
            style: miniBtn(inBasket, c.brand),
            onClick: () => toggleBasketItem(item),
          }, inBasket ? tr('✓ 已在篮', '✓ Added') : tr('＋ 组合', '+ Add')),
          h('button', {
            type: 'button',
            style: miniBtn(isFav, c.warn),
            title: isFav ? tr('取消收藏', 'Unfavorite') : tr('收藏', 'Favorite'),
            onClick: () => toggleFavoriteItem(item),
          }, isFav ? '★' : '☆'),
          h('button', {
            type: 'button',
            style: miniBtn(false),
            onClick: () => openDetail(item),
          }, tr('详情', 'Details')),
        ),
      ),
    )
  }

  const renderFavoriteCard = (fav) => {
    const isRecipe = fav.kind === 'recipe'
    const thumb = fav.thumbnail_url || fav.image_url || ''
    const sendList = isRecipe ? (fav.refs || []) : [normalizeBasketItem(fav, fav.variant === 'depth')].filter(Boolean)
    const firstRef = isRecipe ? firstRefOfEntry(fav) : fav
    const fullUrl = thumb ? resolveFullImageUrl(firstRef, firstRef && firstRef.type === 'pose' ? Boolean(fav.useDepth || firstRef.variant === 'depth') : undefined, fav.image_url || thumb) : ''
    return h('div', { key: fav.id, className: 'tw-insp-card' },
      h('div', { className: 'tw-insp-thumb-wrap' },
        h('button', {
          type: 'button',
          className: 'tw-insp-thumb-btn' + (!isRecipe && fav.type === 'character' ? ' is-landscape' : ''),
          onClick: () => {
            if (isRecipe) restoreFavoriteToBasket(fav)
            else openDetail(fav)
          },
        },
        thumb ? h('img', { src: proxySrc(thumb), loading: 'lazy', alt: fav.name, className: 'tw-insp-thumb' }) : null,
        h('span', { className: 'tw-insp-badge' + (isRecipe ? ' is-recipe' : '') },
          isRecipe
            ? tr('配方 · ' + sendList.length + ' 图', 'Recipe · ' + sendList.length)
            : assetTypeLabel(fav.type, tr)),
        ),
        renderZoomBtn(fullUrl, fav.name, fav.name),
      ),
      h('div', { className: 'tw-insp-meta' },
        h('div', { className: 'tw-insp-title', title: fav.name }, fav.name),
        h('div', { className: 'tw-insp-sub' },
          isRecipe
            ? (fav.mode === 'character' ? tr('角色卡搭配', 'Character recipe') : tr('混搭配方', 'Mix recipe'))
            : displaySub(fav, en)),
        h('div', { className: 'tw-insp-card-actions' },
          h('button', {
            type: 'button',
            style: miniBtn(true, c.brand),
            onClick: () => restoreFavoriteToBasket(fav),
          }, isRecipe ? tr('载入组合篮', 'Load') : tr('加入组合篮', '+ Basket')),
          h('button', {
            type: 'button',
            disabled: Boolean(sendBusy),
            style: miniBtn(false),
            onClick: () => handleSend('imgedit', sendList, fav.prompt || '', fav.name),
          }, tr('发图生图', 'To Edit')),
          h('button', {
            type: 'button',
            style: miniBtn(false, c.error),
            onClick: () => deleteFavoriteById(fav.id),
          }, tr('删除', 'Delete')),
        ),
      ),
    )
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
    return h('div', { key: entry.id, className: 'tw-insp-card' },
      h('div', { className: 'tw-insp-thumb-wrap' },
        h('button', {
          type: 'button',
          className: 'tw-insp-thumb-btn' + (single && single.type === 'character' ? ' is-landscape' : ''),
          onClick: () => restoreFavoriteToBasket(entry),
        },
        thumb
          ? h('img', { src: proxySrc(thumb), loading: 'lazy', alt: displayName, className: 'tw-insp-thumb' })
          : h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', padding: 12, fontSize: 11.5, color: c.text2, textAlign: 'center' } },
            (entry.prompt || displayName).slice(0, 48)),
        h('span', { className: 'tw-insp-badge' + (isRecipe ? ' is-recipe' : '') }, typeLabel),
        entry.is_nsfw ? h('span', { className: 'tw-insp-badge is-nsfw', style: { left: 'auto', right: 6 } }, '18+') : null,
        ),
        renderZoomBtn(fullUrl, displayName, displayName),
      ),
      h('div', { className: 'tw-insp-meta' },
        h('div', { className: 'tw-insp-title', title: displayName }, displayName),
        h('div', { className: 'tw-insp-sub', title: subParts }, subParts),
        h('div', { className: 'tw-insp-card-actions' },
          h('button', {
            type: 'button',
            style: miniBtn(true, c.brand),
            onClick: () => restoreFavoriteToBasket(entry),
          }, isRecipe ? tr('载入组合篮', 'Load') : tr('加入组合篮', '+ Basket')),
          h('button', {
            type: 'button',
            disabled: Boolean(sendBusy),
            style: miniBtn(false),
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
            type: 'button',
            style: miniBtn(false, c.error),
            onClick: () => deleteUsedById(entry.id),
          }, tr('删除', 'Delete')),
        ),
      ),
    )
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
    return h('div', { className: 'tw-insp-modal' },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 } },
        h('div', { style: { minWidth: 0 } },
          h('div', { style: { fontSize: 14, fontWeight: 600, color: c.text } }, displayTitle(base, en)),
          h('div', { style: { fontSize: 11.5, color: c.text2 } }, [base.id || base.itemId, displaySub(base, en)].filter(Boolean).join(' · ')),
        ),
        h('button', { type: 'button', style: miniBtn(false), onClick: () => setDetailModal(null) }, tr('关闭', 'Close')),
      ),
      h('div', { className: 'tw-insp-modal-body' },
        h('div', { className: 'tw-insp-modal-media' },
          (() => {
            const modalTitle = displayTitle(base, en)
            const modalCaption = [modalTitle, base.id || base.itemId, displaySub(base, en)].filter(Boolean).join(' · ')
            return h('div', { className: 'tw-insp-modal-img-wrap' },
              h('button', {
                type: 'button',
                className: 'tw-insp-modal-img-btn',
                title: tr('查看大图', 'View full image'),
                'aria-label': tr('查看大图', 'View full image'),
                onClick: () => openZoom(previewUrl, modalCaption, modalTitle),
              }, h('img', { src: proxySrc(previewUrl), alt: modalTitle, style: { display: 'block', width: '100%', maxHeight: '58vh', objectFit: 'contain' } })),
              renderZoomBtn(previewUrl, modalCaption, modalTitle, 16, true),
            )
          })(),
          isPose ? h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 } },
            h('button', {
              type: 'button',
              style: miniBtn(!useDepth, c.brand),
              onClick: () => setDetailModal((prev) => Object.assign({}, prev, { useDepth: false })),
            }, tr('3D 素体图', 'Mannequin')),
            h('button', {
              type: 'button',
              style: miniBtn(useDepth, c.brand),
              onClick: () => setDetailModal((prev) => Object.assign({}, prev, { useDepth: true })),
            }, tr('深度图 (Depth)', 'Depth map')),
          ) : null,
        ),
        h('div', { className: 'tw-insp-modal-info' },
          detailModal.loading ? h('div', { style: { fontSize: 12, color: c.text2 } }, tr('正在加载详情…', 'Loading details…')) : null,
          detailModal.error ? h('div', { style: { fontSize: 12, color: c.error } }, detailModal.error) : null,
          base.outfit_summary ? h('div', { style: { fontSize: 12, lineHeight: 1.55, color: c.text } },
            en ? (base.outfit_summary_en || base.outfit_summary) : base.outfit_summary) : null,
          base.english_keywords ? h('div', { style: { fontSize: 11.5, fontFamily: mono, color: c.text2, background: c.layer2, padding: '6px 8px', borderRadius: 8 } },
            base.english_keywords) : null,
          Array.isArray(base.palette) && base.palette.length ? h('div', { style: { fontSize: 11.5, color: c.text2 } },
            tr('配色：', 'Palette: ') + base.palette.join(en ? ', ' : '、')) : null,
          angles.length > 1 ? h('div', { style: { display: 'grid', gap: 6 } },
            h('div', { style: { fontSize: 11.5, fontWeight: 600, color: c.text2 } }, tr('切换角度：', 'Angles:')),
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
              angles.map((ang) => h('button', {
                key: ang.id,
                type: 'button',
                style: miniBtn((base.id === ang.id), c.brand),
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
              }, en && ang.angle_en ? ang.angle_en : ang.angle))),
          ) : null,
          base.source || base.license ? h('div', { style: { fontSize: 11, color: c.text2, lineHeight: 1.5, borderTop: '1px solid ' + c.border, paddingTop: 8 } },
            [base.source, base.license].filter(Boolean).join(' · ')) : null,
          h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', paddingTop: 4 } },
            (() => {
              const slotKey = slotKeyForType(base.type)
              const existingSlot = basket.slots[slotKey]
              const sameId = Boolean(existingSlot && existingSlot.id === (base.itemId || base.id))
              const nextVariant = useDepth ? 'depth' : 'default'
              const sameVariant = sameId && (base.type !== 'pose' || existingSlot.variant === nextVariant)
              const label = sameVariant
                ? tr('从组合篮移除', 'Remove from basket')
                : (sameId && base.type === 'pose'
                  ? (useDepth ? tr('更新为深度图', 'Switch to depth') : tr('更新为素体图', 'Switch to mannequin'))
                  : tr('加入组合篮', 'Add to basket'))
              return h('button', {
                type: 'button',
                style: miniBtn(true, c.brand),
                onClick: () => {
                  toggleBasketItem(base, useDepth)
                  setBasketOpen(true)
                },
              }, label)
            })(),
            h('button', {
              type: 'button',
              style: miniBtn(isFav, c.warn),
              onClick: () => toggleFavoriteItem(base, useDepth),
            }, isFav ? tr('★ 已收藏', '★ Favorited') : tr('☆ 收藏', '☆ Favorite')),
          ),
          h('div', { style: { display: 'grid', gap: 6, borderTop: '1px solid ' + c.border, paddingTop: 8 } },
            h('div', { style: { fontSize: 11.5, fontWeight: 600, color: c.text2 } }, tr('直接发送到工作台：', 'Send directly to:')),
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
              SEND_TARGETS.filter((t) => t.id !== 'image').map((target) => h('button', {
                key: target.id,
                type: 'button',
                disabled: Boolean(sendBusy) || !sendItem,
                style: miniBtn(false),
                onClick: () => handleSend(target.id, [sendItem], base.english_keywords || displayTitle(base, en), displayTitle(base, en)),
              }, sendBusy === target.id ? tr('下载中…', 'Sending…') : tr(target.zh, target.en)))),
          ),
        ),
      ),
    )
  })()) : null

  const pageNum = Math.floor(offset / 12) + 1
  const totalPages = Math.max(1, Math.ceil(totalMatched / 12))

  return h('div', { className: 'tw-insp-root' },
    topBar,
    statsError ? h('div', { style: { fontSize: 12, color: c.warn, padding: '6px 10px', borderRadius: 8, background: c.layer2 } },
      tr('参考库统计加载失败：', 'Failed to load gallery stats: ') + statsError) : null,
    filterBar,
    basketPanel,
    subTab === 'used'
      ? h(React.Fragment, null,
        h('div', { style: { fontSize: 11.5, color: c.text2, padding: '0 2px' } },
          tr('这里仅保存发送记录索引，不强留图片文件；清理本地下载图后，再次发送会自动按原址重新下载。',
            'Stores index entries only (not image files). After cleaning local downloads, re-sending automatically fetches the image again.')),
        usedLoading
          ? h('div', { style: { fontSize: 12, color: c.text2, padding: 16 } }, tr('正在读取使用记录…', 'Loading used history…'))
          : (filteredUsed.length
            ? h('div', { className: 'tw-insp-grid' }, filteredUsed.map(renderUsedCard))
            : h('div', { className: 'tw-insp-empty' },
              tr('还没有使用记录。把角色卡、姿势、服装、人像或搭配配方发送到任意工作流后，会自动记在这里。',
                'No used entries yet. Anything you send to a workflow is indexed here automatically.'))))
      : (subTab === 'favorites'
      ? (favLoading
        ? h('div', { style: { fontSize: 12, color: c.text2, padding: 16 } }, tr('正在读取收藏夹…', 'Loading favorites…'))
        : (filteredFavorites.length
          ? h('div', { className: 'tw-insp-grid' }, filteredFavorites.map(renderFavoriteCard))
          : h('div', { className: 'tw-insp-empty' },
            tr('还没有收藏。浏览角色卡、姿势、服装或人像时点 ☆ 收藏，或在组合篮里保存搭配配方。',
              'No favorites yet. Click ☆ on any asset or save a recipe from the basket.'))))
      : (loading && !items
        ? h('div', { className: 'tw-skel-grid' },
          Array.from({ length: 8 }, (_, i) => h('div', { key: i, className: 'tw-skel-card' },
            h('div', { className: 'tw-skel', style: { height: 180 } }),
            h('div', { className: 'tw-skel', style: { height: 16, width: '75%' } }),
            h('div', { className: 'tw-skel', style: { height: 14, width: '50%' } }))))
        : (errorMsg
          ? h('div', { className: 'tw-insp-empty', style: { color: c.error } },
            tr('加载失败：', 'Load failed: ') + errorMsg,
            h('div', { style: { marginTop: 8 } },
              h('button', { type: 'button', style: miniBtn(true, c.brand), onClick: () => fetchSearch(subTab, { random: randomTick > 0 }) }, tr('重试', 'Retry'))))
          : (items && items.length
            ? h(React.Fragment, null,
              h('div', { className: 'tw-insp-grid', style: { opacity: loading ? 0.65 : 1, transition: 'opacity 140ms ease' } },
                items.map(renderAssetCard)),
              randomTick === 0 ? h('div', { className: 'tw-insp-pager' },
                h('button', {
                  type: 'button', disabled: offset <= 0,
                  style: miniBtn(false),
                  onClick: () => setOffset(Math.max(0, offset - 12)),
                }, tr('‹ 上一页', '‹ Prev')),
                h('span', { style: { fontSize: 12, color: c.text2 } },
                  tr('第 ' + pageNum + ' / ' + totalPages + ' 页 · 共 ' + totalMatched + ' 条',
                    'Page ' + pageNum + ' / ' + totalPages + ' · ' + totalMatched + ' total')),
                h('button', {
                  type: 'button', disabled: offset + 12 >= totalMatched,
                  style: miniBtn(false),
                  onClick: () => setOffset(offset + 12),
                }, tr('下一页 ›', 'Next ›')),
              ) : null)
            : h('div', { className: 'tw-insp-empty' }, tr('没有匹配的参考素材，试试换个关键词或筛选条件。', 'No matching assets found. Try different keywords or filters.')))))),
    h('div', { className: 'tw-insp-footer' },
      tr('数据源：POSE & CHARACTER Atlas (ai-pose-gallery.anhao.app) · 在线按需拉取，不打包原站图库；二次元服装来自 CharaDB，仅供个人学习与创作参考。',
        'Source: POSE & CHARACTER Atlas (ai-pose-gallery.anhao.app) · Loaded on demand, not bundled; CharaDB anime outfits are for personal AI reference only.')),
    detailOverlay,
  )
}

export function renderInspirationTab(ctx) {
  return h(InspirationTabView, ctx)
}
