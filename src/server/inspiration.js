// Remote MCP client, SSRF-safe image proxy/downloader, and local favorites store
// for POSE & CHARACTER Atlas (ai-pose-gallery.anhao.app).
import crypto from 'node:crypto'
import { existsSync, promises as fsp } from 'node:fs'
import path from 'node:path'
import { adaptInspirationPrompt } from './inspiration-prompt.js'

export { adaptInspirationPrompt as adaptRecipePromptForTarget }

export const INSPIRATION_MCP_URL = 'https://ai-pose-gallery.anhao.app/mcp'
export const ALLOWED_INSPIRATION_HOSTS = new Set([
  'ai-pose-gallery.anhao.app',
  'charadb-2fi.pages.dev',
])
export const INSPIRATION_KINDS = ['character', 'pose', 'costume', 'portrait']
export const INSPIRATION_STYLE_PRESETS = [
  'none', 'realistic', 'fashion', 'film', 'semi_real',
  'anime', 'cel_anime', 'render3d', 'cyberpunk', 'concept_sheet',
]
export const INSPIRATION_SHEET_TEMPLATES = ['outfit', 'lineup', 'studio', 'classic']

const STATS_TTL_MS = 30 * 60 * 1000
const SEARCH_TTL_MS = 5 * 60 * 1000
const DETAIL_TTL_MS = 10 * 60 * 1000
const MAX_SEARCH_CACHE = 60
const MAX_DETAIL_CACHE = 100
const MAX_PROXY_CACHE_ENTRIES = 120
const MAX_PROXY_CACHE_BYTES = 48 * 1024 * 1024
const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const MAX_FAVORITES = 500
const MAX_USED = 200
const MAX_REDIRECTS = 3
const RECENT_DOWNLOAD_GUARD_MS = 60 * 1000
const INSP_FILE_RE = /^insp-(?:character|pose|costume|portrait|asset)-[A-Za-z0-9_-]+-[0-9a-f]{8}\.(?:png|jpg|webp|gif|avif)$/i
const VALID_SEND_TARGETS = new Set(['imgedit', 'image', 'ref', 'remake', 'fl-first', 'fl-last'])

const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/avif',
])

const EXT_FROM_TYPE = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
}
const TYPE_FROM_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
}

function httpError(status, message, code) {
  const err = new Error(message)
  err.status = status
  if (code) err.code = code
  return err
}

function tmpPath(target) {
  return `${target}.${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString('hex')}.tmp`
}

export function isAllowedInspirationUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false
  let parsed
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:') return false
  if (parsed.username || parsed.password) return false
  if (parsed.port && parsed.port !== '443') return false
  return ALLOWED_INSPIRATION_HOSTS.has(parsed.hostname.toLowerCase())
}

export function parseMcpJsonResult(payload) {
  if (!payload || typeof payload !== 'object') {
    throw httpError(502, '灵感图库返回了无效数据')
  }
  if (payload.error) {
    const msg = payload.error.message || payload.error.code || 'MCP error'
    throw httpError(502, `灵感图库接口错误：${msg}`)
  }
  const result = payload.result
  if (!result || typeof result !== 'object') {
    throw httpError(502, '灵感图库返回了空结果')
  }
  const blocks = Array.isArray(result.content) ? result.content : []
  const textBlock = blocks.find((b) => b && b.type === 'text' && typeof b.text === 'string')
  if (!textBlock) {
    throw httpError(502, '灵感图库未返回文本结果')
  }
  if (result.isError) {
    throw httpError(502, textBlock.text.trim() || '灵感图库工具调用失败')
  }
  try {
    return JSON.parse(textBlock.text)
  } catch {
    throw httpError(502, textBlock.text.trim().slice(0, 240) || '灵感图库返回了无法解析的内容')
  }
}

function cleanStr(value, maxLen = 200) {
  return String(value ?? '').trim().slice(0, maxLen)
}

function cleanInt(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.round(n)))
}

export function validateSearchParams(body) {
  const raw = body && typeof body === 'object' ? body : {}
  const kind = INSPIRATION_KINDS.includes(raw.kind) ? raw.kind : 'character'
  const limit = cleanInt(raw.limit, 12, 1, 20)
  const offset = cleanInt(raw.offset, 0, 0, 10000)
  const includeNsfw = Boolean(raw.includeNsfw)
  const random = Boolean(raw.random)
  const query = cleanStr(raw.query, 120)

  if (kind === 'character') {
    const args = { limit, offset }
    if (query) args.query = query
    const category = cleanStr(raw.category, 80)
    if (category) args.category = category
    const style = cleanStr(raw.style, 20)
    if (['写实', '二次元', 'realistic', 'anime'].includes(style)) args.style = style
    const gender = cleanStr(raw.gender, 20)
    if (['女', '男', 'female', 'male'].includes(gender)) args.gender = gender
    if (random) args.random = true
    return { kind, toolName: 'search_characters', args }
  }

  if (kind === 'pose') {
    const args = { limit, offset, include_nsfw: includeNsfw, use_depth: Boolean(raw.useDepth) }
    if (query) args.query = query
    const system = cleanStr(raw.system, 80)
    if (system) args.system = system
    const category = cleanStr(raw.category, 80)
    if (category) args.category = category
    const angle = cleanStr(raw.angle, 30)
    if (['正面', '斜侧', '侧面', '俯视', '仰视', 'front', 'three-quarter', 'side', 'high', 'low'].includes(angle)) {
      args.angle = angle
    }
    if (random) args.random = true
    return { kind, toolName: 'search_poses', args }
  }

  if (kind === 'costume') {
    const args = { limit, offset, include_nsfw: includeNsfw }
    if (query) args.query = query
    const tier = cleanStr(raw.tier, 20)
    if (['现实', '二次元', 'realistic', 'anime'].includes(tier)) args.tier = tier
    const source = cleanStr(raw.source, 30)
    if (['gia-real', 'gia-anime', 'shisei', 'charadb'].includes(source)) args.source = source
    const category = cleanStr(raw.category, 80)
    if (category) args.category = category
    if (random) args.random = true
    return { kind, toolName: 'search_costumes', args }
  }

  const args = { limit, offset }
  if (query) args.query = query
  const hairstyle = cleanStr(raw.hairstyle, 80)
  if (hairstyle) args.hairstyle = hairstyle
  const hairLength = cleanStr(raw.hairLength, 40)
  if (hairLength) args.hair_length = hairLength
  if (raw.popularOnly) args.popular_only = true
  if (raw.featuredOnly) args.featured_only = true
  if (random) args.random = true
  return { kind: 'portrait', toolName: 'search_portraits', args }
}

export function buildAssetFilename(type, id, variant, rawUrl, contentType) {
  const safeType = INSPIRATION_KINDS.includes(type) ? type : 'asset'
  const safeId = String(id || 'item').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'item'
  const safeVariant = variant === 'depth' ? '-depth' : ''
  let ext = ''
  const ct = String(contentType || '').split(';')[0].trim().toLowerCase()
  if (EXT_FROM_TYPE[ct]) {
    ext = EXT_FROM_TYPE[ct]
  } else {
    try {
      const urlExt = path.extname(new URL(rawUrl).pathname).toLowerCase()
      if (TYPE_FROM_EXT[urlExt]) ext = urlExt === '.jpeg' ? '.jpg' : urlExt
    } catch { /* ignore */ }
  }
  if (!ext) ext = '.png'
  const urlHash = crypto.createHash('sha1').update(String(rawUrl || '')).digest('hex').slice(0, 8)
  return `insp-${safeType}-${safeId}${safeVariant}-${urlHash}${ext}`
}

function sanitizeImageRef(raw) {
  if (!raw || typeof raw !== 'object') return null
  const imageUrl = cleanStr(raw.image_url || raw.imageUrl || raw.url, 500)
  if (!isAllowedInspirationUrl(imageUrl)) return null
  const thumbRaw = cleanStr(raw.thumbnail_url || raw.thumbnailUrl || '', 500)
  const thumbnailUrl = isAllowedInspirationUrl(thumbRaw) ? thumbRaw : imageUrl
  const mannequinRaw = cleanStr(raw.mannequin_url || raw.mannequinUrl || '', 500)
  const depthRaw = cleanStr(raw.depth_url || raw.depthUrl || '', 500)
  const depthThumbRaw = cleanStr(raw.depth_thumbnail_url || raw.depthThumbnailUrl || '', 500)
  const type = INSPIRATION_KINDS.includes(raw.type)
    ? raw.type
    : (raw.role === 'character_sheet' ? 'character' : (INSPIRATION_KINDS.includes(raw.role) ? raw.role : 'character'))
  return {
    type,
    role: cleanStr(raw.role || type, 40),
    id: cleanStr(raw.id, 100),
    label: cleanStr(raw.label || raw.title || raw.name, 200),
    name_en: cleanStr(raw.name_en || raw.title_en, 200),
    image_url: imageUrl,
    thumbnail_url: thumbnailUrl,
    mannequin_url: isAllowedInspirationUrl(mannequinRaw) ? mannequinRaw : '',
    depth_url: isAllowedInspirationUrl(depthRaw) ? depthRaw : '',
    depth_thumbnail_url: isAllowedInspirationUrl(depthThumbRaw) ? depthThumbRaw : '',
    variant: raw.variant === 'depth' ? 'depth' : 'default',
    is_nsfw: Boolean(raw.is_nsfw || raw.isNsfw),
    source: cleanStr(raw.source, 120),
    license: cleanStr(raw.license, 240),
    category: cleanStr(raw.category, 80),
    angle: cleanStr(raw.angle, 40),
    tier: cleanStr(raw.tier, 40),
    style: cleanStr(raw.style, 40),
  }
}

export function sanitizeFavoriteEntry(raw) {
  if (!raw || typeof raw !== 'object') return null
  const kind = raw.kind === 'recipe' ? 'recipe' : 'item'
  const id = cleanStr(raw.id, 120)
  if (!id || !/^[A-Za-z0-9:_-]{1,120}$/.test(id)) return null
  const now = Date.now()
  const savedAt = Number.isFinite(Number(raw.savedAt)) && Number(raw.savedAt) > 0
    ? Number(raw.savedAt) : now

  if (kind === 'recipe') {
    const refs = (Array.isArray(raw.refs) ? raw.refs : [])
      .map(sanitizeImageRef)
      .filter(Boolean)
      .slice(0, 8)
    const slots = raw.slots && typeof raw.slots === 'object' ? raw.slots : {}
    const cleanSlots = {}
    for (const slotKey of ['character', 'portrait', 'costume', 'pose']) {
      const slotItem = slots[slotKey] ? sanitizeImageRef(slots[slotKey]) : null
      if (slotItem) cleanSlots[slotKey] = slotItem
    }
    if (!refs.length && !Object.keys(cleanSlots).length) return null
    const isNsfw = Boolean(raw.is_nsfw)
      || refs.some((r) => r.is_nsfw)
      || Object.values(cleanSlots).some((r) => r.is_nsfw)
    return {
      id,
      kind: 'recipe',
      name: cleanStr(raw.name || '未命名配方', 120),
      mode: raw.mode === 'mix' ? 'mix' : 'character',
      stylePreset: INSPIRATION_STYLE_PRESETS.includes(raw.stylePreset) ? raw.stylePreset : 'realistic',
      lang: raw.lang === 'en' ? 'en' : 'zh',
      useDepth: Boolean(raw.useDepth),
      prompt: cleanStr(raw.prompt, 8000),
      refs,
      slots: cleanSlots,
      thumbnail_url: (refs[0] && refs[0].thumbnail_url)
        || (cleanSlots.character && cleanSlots.character.thumbnail_url)
        || (cleanSlots.portrait && cleanSlots.portrait.thumbnail_url)
        || (cleanSlots.costume && cleanSlots.costume.thumbnail_url)
        || (cleanSlots.pose && cleanSlots.pose.thumbnail_url)
        || '',
      is_nsfw: isNsfw,
      savedAt,
    }
  }

  const itemType = INSPIRATION_KINDS.includes(raw.type) ? raw.type : ''
  if (!itemType) return null
  const imageUrl = cleanStr(raw.image_url || raw.imageUrl, 500)
  if (!isAllowedInspirationUrl(imageUrl)) return null
  const thumbRaw = cleanStr(raw.thumbnail_url || raw.thumbnailUrl, 500)
  const thumbnailUrl = isAllowedInspirationUrl(thumbRaw) ? thumbRaw : imageUrl
  const depthRaw = cleanStr(raw.depth_url || raw.depthUrl, 500)
  const depthThumbRaw = cleanStr(raw.depth_thumbnail_url || raw.depthThumbnailUrl, 500)
  const mannequinRaw = cleanStr(raw.mannequin_url || raw.mannequinUrl, 500)

  return {
    id,
    kind: 'item',
    type: itemType,
    itemId: cleanStr(raw.itemId || raw.assetId, 100),
    name: cleanStr(raw.name || raw.title || raw.itemId, 160),
    name_en: cleanStr(raw.name_en, 160),
    category: cleanStr(raw.category, 80),
    angle: cleanStr(raw.angle, 40),
    tier: cleanStr(raw.tier, 40),
    style: cleanStr(raw.style, 40),
    variant: raw.variant === 'depth' ? 'depth' : 'default',
    image_url: imageUrl,
    thumbnail_url: thumbnailUrl,
    mannequin_url: isAllowedInspirationUrl(mannequinRaw) ? mannequinRaw : '',
    depth_url: isAllowedInspirationUrl(depthRaw) ? depthRaw : '',
    depth_thumbnail_url: isAllowedInspirationUrl(depthThumbRaw) ? depthThumbRaw : '',
    source: cleanStr(raw.source, 120),
    license: cleanStr(raw.license, 240),
    is_nsfw: Boolean(raw.is_nsfw || raw.isNsfw),
    savedAt,
  }
}

export function sanitizeUsedEntry(raw) {
  if (!raw || typeof raw !== 'object') return null
  const target = VALID_SEND_TARGETS.has(raw.target) ? raw.target : 'imgedit'
  const prompt = cleanStr(raw.prompt, 8000)
  const refs = (Array.isArray(raw.refs) ? raw.refs : [])
    .map(sanitizeImageRef)
    .filter(Boolean)
    .slice(0, 16)
  const slots = raw.slots && typeof raw.slots === 'object' ? raw.slots : {}
  const cleanSlots = {}
  for (const slotKey of ['character', 'portrait', 'costume', 'pose']) {
    const slotItem = slots[slotKey] ? sanitizeImageRef(slots[slotKey]) : null
    if (slotItem) cleanSlots[slotKey] = slotItem
  }
  if (!refs.length && !Object.keys(cleanSlots).length && !(target === 'image' && prompt)) {
    return null
  }
  const kind = raw.kind === 'item' && refs.length === 1
    ? 'item'
    : 'recipe'
  const now = Date.now()
  const usedAt = Number.isFinite(Number(raw.usedAt)) && Number(raw.usedAt) > 0
    ? Number(raw.usedAt) : now
  const useCount = Number.isFinite(Number(raw.useCount)) && Number(raw.useCount) >= 1
    ? Math.round(Number(raw.useCount)) : 1

  let id = cleanStr(raw.id, 140)
  if (!id || !/^[A-Za-z0-9:_-]{1,140}$/.test(id)) {
    if (kind === 'item') {
      const r0 = refs[0]
      const safeRefId = r0.id
        ? r0.id.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64)
        : crypto.createHash('sha1').update(r0.image_url).digest('hex').slice(0, 12)
      id = `used:item:${r0.type}:${safeRefId}${r0.variant === 'depth' ? ':depth' : ''}`
    } else if (refs.length) {
      const sig = refs.map((r) => `${r.type}:${r.id}:${r.variant}`).join('|')
      id = `used:recipe:${crypto.createHash('sha1').update(sig).digest('hex').slice(0, 16)}`
    } else {
      id = `used:prompt:${crypto.createHash('sha1').update(prompt).digest('hex').slice(0, 16)}`
    }
  }
  const isNsfw = Boolean(raw.is_nsfw)
    || refs.some((r) => r.is_nsfw)
    || Object.values(cleanSlots).some((r) => r.is_nsfw)
  const firstRef = refs[0] || cleanSlots.character || cleanSlots.portrait || cleanSlots.costume || cleanSlots.pose || null
  const defaultName = firstRef
    ? (refs.length > 1
      ? refs.map((r) => (r.label || r.id).split(' · ')[0]).slice(0, 3).join(' + ')
      : (firstRef.label || firstRef.id))
    : (prompt.replace(/\s+/g, ' ').slice(0, 36) || '文生图提示词')
  return {
    id,
    kind,
    target,
    name: cleanStr(raw.name || defaultName, 160),
    name_en: cleanStr(raw.name_en || (refs.length === 1 && firstRef ? firstRef.name_en : ''), 160),
    mode: raw.mode === 'mix' ? 'mix' : (cleanSlots.character ? 'character' : (cleanSlots.portrait ? 'mix' : 'character')),
    useDepth: Boolean(raw.useDepth || (refs.length === 1 && firstRef && firstRef.variant === 'depth')),
    stylePreset: INSPIRATION_STYLE_PRESETS.includes(raw.stylePreset) ? raw.stylePreset : 'realistic',
    lang: raw.lang === 'en' ? 'en' : 'zh',
    prompt,
    refs,
    slots: cleanSlots,
    thumbnail_url: firstRef ? (firstRef.thumbnail_url || firstRef.image_url) : '',
    is_nsfw: isNsfw,
    usedAt,
    useCount,
  }
}

export function normalizeComparePath(rawPath) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) return ''
  return path.resolve(rawPath.trim()).toLowerCase()
}

function setBoundedCache(map, key, value, maxEntries) {
  if (map.has(key)) map.delete(key)
  map.set(key, value)
  while (map.size > maxEntries) {
    const oldest = map.keys().next().value
    map.delete(oldest)
  }
}

function parseSseOrJson(rawText) {
  const trimmed = String(rawText || '').trim()
  if (!trimmed) throw httpError(502, '灵感图库返回了空响应')
  if (trimmed.startsWith('{')) {
    try {
      return JSON.parse(trimmed)
    } catch {
      throw httpError(502, '灵感图库返回了无法解析的 JSON')
    }
  }
  const blocks = trimmed.split(/\r?\n\r?\n/)
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const dataLines = blocks[i]
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter(Boolean)
    if (!dataLines.length) continue
    try {
      return JSON.parse(dataLines.join('\n'))
    } catch { /* try previous event */ }
  }
  throw httpError(502, '灵感图库返回了无法识别的响应格式')
}

async function readStreamWithLimit(resp, maxBytes) {
  const cl = Number(resp.headers.get('content-length') || 0)
  if (cl > maxBytes) {
    await resp.body?.cancel?.().catch(() => {})
    throw httpError(400, '图片超过 20 MB 大小限制')
  }
  if (!resp.body || typeof resp.body.getReader !== 'function') {
    const buf = Buffer.from(await resp.arrayBuffer())
    if (buf.length > maxBytes) throw httpError(400, '图片超过 20 MB 大小限制')
    return buf
  }
  const reader = resp.body.getReader()
  const chunks = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      throw httpError(400, '图片超过 20 MB 大小限制')
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks, total)
}

export function createInspirationService(ctx, options = {}) {
  const { state, services } = ctx
  const fetchFn = ctx.fetchFn || globalThis.fetch
  const getFavoritesFile = ctx.getFavoritesFile || (() => state.INSPIRATION_FILE || '')
  const getInputDir = ctx.getInputDir || (() => state.INPUT_DIR || '')
  const isDeveloperUnlocked = typeof options.isDeveloperUnlocked === 'function'
    ? options.isDeveloperUnlocked
    : () => false
  const ensureDeveloperFresh = typeof options.ensureDeveloperFresh === 'function'
    ? options.ensureDeveloperFresh
    : async () => {}
  const diag = (msg) => {
    try { services?.telemetry?.diag?.(msg) } catch { /* ignore */ }
  }

  let statsCache = null
  let statsInFlight = null
  const searchCache = new Map()
  const detailCache = new Map()
  const proxyCache = new Map()
  const proxyInFlight = new Map()
  const downloadInFlight = new Map()
  let proxyCacheBytes = 0
  let favChain = Promise.resolve()
  let rpcId = 1

  // Safe mode is enforced server-side, not only by hiding the UI control.
  // The developer gate covers 18+ search/recipe requests, details, downloads,
  // proxies, and 18+ favorites/history entries; cleanup operations stay open.
  // Session-local indexes let us deny content already identified as 18+ even
  // when a later request omits its is_nsfw flag. Resources never observed by
  // this service cannot be classified from an allowlisted URL alone.
  const nsfwUrls = new Set()
  const nsfwKeys = new Set()
  const NSFW_URL_FIELDS = ['image_url', 'thumbnail_url', 'mannequin_url', 'depth_url', 'depth_thumbnail_url']

  function assetKey(type, id) {
    const t = cleanStr(type, 20)
    const i = cleanStr(id, 100)
    return t && i ? t + ':' + i : ''
  }

  function rememberNsfwItem(item, force = false) {
    if (!item || typeof item !== 'object') return
    if (!(force || item.is_nsfw || item.isNsfw)) return
    for (const field of NSFW_URL_FIELDS) {
      const url = cleanStr(item[field], 500)
      if (url) nsfwUrls.add(url)
    }
    const key = assetKey(item.type, item.itemId || item.id)
    if (key) nsfwKeys.add(key)
    if (Array.isArray(item.all_angles)) {
      for (const angle of item.all_angles) {
        if (!angle || typeof angle !== 'object') continue
        rememberNsfwItem(Object.assign({}, angle, {
          type: item.type,
          id: angle.id || angle.itemId,
          is_nsfw: true,
        }), true)
      }
    }
  }

  function rememberNsfwEntry(entry) {
    if (!entry || typeof entry !== 'object') return
    const flagged = Boolean(entry.is_nsfw || entry.isNsfw)
    if (flagged) rememberNsfwItem(entry, true)
    const refs = []
    if (Array.isArray(entry.refs)) refs.push(...entry.refs)
    if (entry.slots && typeof entry.slots === 'object') refs.push(...Object.values(entry.slots))
    for (const ref of refs) {
      if (ref && (flagged || ref.is_nsfw || ref.isNsfw)) rememberNsfwItem(ref, true)
    }
  }

  function rememberNsfwList(list) {
    if (!Array.isArray(list)) return
    for (const item of list) rememberNsfwItem(item)
  }

  function rememberNsfwFromDetail(data) {
    if (!data || typeof data !== 'object') return
    rememberNsfwItem(data)
    if (data.item && typeof data.item === 'object') rememberNsfwItem(data.item)
  }

  function rememberNsfwFromRecipe(data) {
    if (!data || typeof data !== 'object') return
    rememberNsfwList(data.reference_images)
    rememberNsfwList(data.refs)
  }

  function rememberNsfwStore(store) {
    for (const item of store.items || []) rememberNsfwEntry(item)
    for (const entry of store.used || []) rememberNsfwEntry(entry)
  }

  function itemLooksNsfw(item) {
    if (!item || typeof item !== 'object') return false
    if (item.is_nsfw || item.isNsfw) return true
    const key = assetKey(item.type, item.itemId || item.id)
    if (key && nsfwKeys.has(key)) return true
    if (NSFW_URL_FIELDS.some((field) => nsfwUrls.has(cleanStr(item[field], 500)))) return true
    return nsfwUrls.has(cleanStr(item.url, 500))
  }

  function entryLooksNsfw(entry) {
    if (!entry || typeof entry !== 'object') return false
    if (entry.is_nsfw || entry.isNsfw) return true
    if (itemLooksNsfw(entry)) return true
    const refs = []
    if (Array.isArray(entry.refs)) refs.push(...entry.refs)
    if (entry.slots && typeof entry.slots === 'object') refs.push(...Object.values(entry.slots))
    return refs.some((ref) => itemLooksNsfw(ref))
  }

  function sanitizeSearchResult(data) {
    if (!data || typeof data !== 'object' || !Array.isArray(data.items)) return data
    if (isDeveloperUnlocked()) return data
    const items = data.items.filter((item) => !itemLooksNsfw(item))
    if (items.length === data.items.length) return data
    const out = Object.assign({}, data, { items })
    if (Number.isFinite(Number(data.total_matched))) {
      out.total_matched = Math.max(0, Number(data.total_matched) - (data.items.length - items.length))
    }
    return out
  }

  function sanitizeRecipeResult(data) {
    if (!data || typeof data !== 'object' || isDeveloperUnlocked()) return data
    let changed = false
    const out = Object.assign({}, data)
    for (const field of ['reference_images', 'refs']) {
      if (!Array.isArray(data[field])) continue
      const kept = data[field].filter((item) => !itemLooksNsfw(item))
      if (kept.length !== data[field].length) {
        out[field] = kept
        changed = true
      }
    }
    return changed ? out : data
  }

  function requireDeveloperForNsfw(enabled) {
    if (!enabled || isDeveloperUnlocked()) return
    throw httpError(403, '开发者模式未验证，无法关闭 SFW 安全模式', 'developer_mode_required')
  }

  // On-demand star recheck before an 18+ operation. The developer-mode service
  // decides whether a query is due and never locks an existing session when
  // the query is inconclusive (timeout/network failure); it only flips
  // isDeveloperUnlocked() to false after a successful "not starred" answer.
  async function refreshDeveloperIfNeeded() {
    if (!isDeveloperUnlocked()) return
    try {
      await ensureDeveloperFresh()
    } catch (error) {
      diag('developer recheck skipped (session kept): ' + String((error && error.message) || error))
    }
  }

  async function requireDeveloperForNsfwFresh(enabled) {
    if (!enabled) return
    requireDeveloperForNsfw(true)
    await refreshDeveloperIfNeeded()
    requireDeveloperForNsfw(true)
  }

  async function refreshDeveloperBeforeVisible(items) {
    if (!isDeveloperUnlocked()) return
    if (!Array.isArray(items) || !items.some((item) => entryLooksNsfw(item))) return
    await refreshDeveloperIfNeeded()
  }

  function visibleFavorites(items) {
    return isDeveloperUnlocked() ? items : items.filter((item) => !entryLooksNsfw(item))
  }

  function visibleUsed(items) {
    return isDeveloperUnlocked() ? items : items.filter((item) => !entryLooksNsfw(item))
  }

  async function callMcpTool(toolName, args, timeoutMs = 20000) {
    const id = rpcId++
    let resp
    try {
      resp = await fetchFn(INSPIRATION_MCP_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id,
          method: 'tools/call',
          params: { name: toolName, arguments: args || {} },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      const msg = error?.name === 'TimeoutError'
        ? '连接灵感图库超时，请稍后重试'
        : `无法连接灵感图库：${String((error && error.message) || error)}`
      throw httpError(502, msg)
    }
    if (!resp.ok) {
      throw httpError(502, `灵感图库返回 HTTP ${resp.status}`)
    }
    const rawText = await resp.text()
    const payload = parseSseOrJson(rawText)
    return parseMcpJsonResult(payload)
  }

  async function getStats(force = false) {
    const now = Date.now()
    if (!force && statsCache && (now - statsCache.at) < STATS_TTL_MS) {
      return statsCache.data
    }
    if (statsInFlight) return statsInFlight
    statsInFlight = callMcpTool('get_gallery_stats', {})
      .then((data) => {
        statsCache = { at: Date.now(), data }
        return data
      })
      .finally(() => { statsInFlight = null })
    return statsInFlight
  }

  async function search(body) {
    const wantsNsfw = Boolean(body && body.includeNsfw)
    await requireDeveloperForNsfwFresh(wantsNsfw)
    const { kind, toolName, args } = validateSearchParams(body)
    const cacheKey = `${toolName}:${JSON.stringify(args)}`
    const now = Date.now()
    if (!args.random) {
      const cached = searchCache.get(cacheKey)
      if (cached && (now - cached.at) < SEARCH_TTL_MS) {
        rememberNsfwList(cached.data && cached.data.items)
        return Object.assign({ kind }, sanitizeSearchResult(cached.data))
      }
    }
    const data = await callMcpTool(toolName, args)
    rememberNsfwList(data && data.items)
    requireDeveloperForNsfw(wantsNsfw)
    const safeData = sanitizeSearchResult(data)
    if (!args.random) {
      setBoundedCache(searchCache, cacheKey, { at: now, data: safeData }, MAX_SEARCH_CACHE)
    }
    return Object.assign({ kind }, safeData)
  }

  async function getItemDetail(type, id, useDepth = false) {
    if (!INSPIRATION_KINDS.includes(type)) throw httpError(400, '无效的素材类型')
    const cleanId = cleanStr(id, 100)
    if (!cleanId) throw httpError(400, '缺少素材 ID')
    const cacheKey = `${type}:${cleanId}:${useDepth ? 1 : 0}`
    const now = Date.now()
    const cached = detailCache.get(cacheKey)
    if (cached && (now - cached.at) < DETAIL_TTL_MS) {
      rememberNsfwFromDetail(cached.data)
      if (itemLooksNsfw(cached.data) || itemLooksNsfw(cached.data && cached.data.item)) {
        await requireDeveloperForNsfwFresh(true)
      }
      return cached.data
    }
    const data = await callMcpTool('get_item_detail', {
      type,
      id: cleanId,
      use_depth: Boolean(useDepth),
      include_image: false,
    })
    rememberNsfwFromDetail(data)
    if (itemLooksNsfw(data) || itemLooksNsfw(data && data.item)) {
      await requireDeveloperForNsfwFresh(true)
    }
    setBoundedCache(detailCache, cacheKey, { at: now, data }, MAX_DETAIL_CACHE)
    return data
  }

  async function composeRecipe(body) {
    const raw = body && typeof body === 'object' ? body : {}
    await requireDeveloperForNsfwFresh(Boolean(raw.includeNsfw))
    const args = {
      use_depth: Boolean(raw.useDepth),
      style_preset: INSPIRATION_STYLE_PRESETS.includes(raw.stylePreset) ? raw.stylePreset : 'realistic',
      lang: raw.lang === 'en' ? 'en' : 'zh',
      include_nsfw: Boolean(raw.includeNsfw),
      include_preview: false,
    }
    if (raw.characterId) args.character_id = cleanStr(raw.characterId, 100)
    if (raw.portraitId) args.portrait_id = cleanStr(raw.portraitId, 100)
    if (raw.costumeId) args.costume_id = cleanStr(raw.costumeId, 100)
    if (raw.poseId) args.pose_id = cleanStr(raw.poseId, 100)
    if (raw.mode === 'character' || raw.mode === 'mix') args.mode = raw.mode
    if (raw.random) args.random = true
    const data = await callMcpTool('compose_character_recipe', args)
    rememberNsfwFromRecipe(data)
    requireDeveloperForNsfw(Boolean(raw.includeNsfw))
    return sanitizeRecipeResult(data)
  }

  async function buildSheetPrompt(body) {
    const raw = body && typeof body === 'object' ? body : {}
    const args = {
      template: INSPIRATION_SHEET_TEMPLATES.includes(raw.template) ? raw.template : 'outfit',
      lang: raw.lang === 'en' ? 'en' : 'zh',
      style: ['写实', '二次元', 'realistic', 'anime'].includes(raw.style) ? raw.style : '写实',
      reference_count: cleanInt(raw.referenceCount, 0, 0, 4),
    }
    if (raw.baseCharacterId) args.base_character_id = cleanStr(raw.baseCharacterId, 100)
    for (const [src, dst] of [
      ['name', 'name'], ['gender', 'gender'], ['age', 'age'], ['height', 'height'],
      ['bodyType', 'body_type'], ['appearance', 'appearance'], ['outfit', 'outfit'],
      ['region', 'region'], ['occupation', 'occupation'], ['hobbies', 'hobbies'],
      ['personality', 'personality'], ['notes', 'notes'],
    ]) {
      const val = cleanStr(raw[src], 400)
      if (val) args[dst] = val
    }
    return callMcpTool('build_character_sheet_prompt', args)
  }

  async function fetchAllowedImage(rawUrl, timeoutMs = 20000) {
    let currentUrl = String(rawUrl || '').trim()
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      if (!isAllowedInspirationUrl(currentUrl)) {
        throw httpError(400, '不支持的图片来源域名')
      }
      const resp = await fetchFn(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'image/webp,image/png,image/jpeg,image/avif,image/gif',
          'User-Agent': 'dsh-studio-workbench/1.0',
        },
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (resp.status >= 300 && resp.status < 400) {
        await resp.body?.cancel?.().catch(() => {})
        const loc = resp.headers.get('location')
        if (!loc) throw httpError(502, '图片重定向缺少目标地址')
        currentUrl = new URL(loc, currentUrl).toString()
        continue
      }
      if (!resp.ok) {
        await resp.body?.cancel?.().catch(() => {})
        throw httpError(502, `拉取图片失败（HTTP ${resp.status}）`)
      }
      const ct = String(resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
      if (!ALLOWED_IMAGE_TYPES.has(ct)) {
        await resp.body?.cancel?.().catch(() => {})
        throw httpError(400, `返回内容不是支持的位图图片（${ct || 'unknown'}）`)
      }
      const buf = await readStreamWithLimit(resp, MAX_IMAGE_BYTES)
      if (!buf.length) throw httpError(502, '收到空图片')
      return { buffer: buf, contentType: ct === 'image/jpg' ? 'image/jpeg' : ct, finalUrl: currentUrl }
    }
    throw httpError(502, '图片重定向次数过多')
  }

  async function proxyImage(rawUrl) {
    if (!isAllowedInspirationUrl(rawUrl)) {
      throw httpError(400, '不支持的图片来源域名')
    }
    const key = String(rawUrl).trim()
    await requireDeveloperForNsfwFresh(nsfwUrls.has(key))
    const cached = proxyCache.get(key)
    if (cached) {
      proxyCache.delete(key)
      proxyCache.set(key, cached)
      return cached
    }
    const pending = proxyInFlight.get(key)
    if (pending) return pending
    const work = fetchAllowedImage(key, 15000)
      .then((result) => {
        requireDeveloperForNsfw(nsfwUrls.has(key))
        if (result.buffer.length <= 2 * 1024 * 1024) {
          while ((proxyCacheBytes + result.buffer.length > MAX_PROXY_CACHE_BYTES || proxyCache.size >= MAX_PROXY_CACHE_ENTRIES) && proxyCache.size > 0) {
            const oldestKey = proxyCache.keys().next().value
            const oldestVal = proxyCache.get(oldestKey)
            proxyCache.delete(oldestKey)
            proxyCacheBytes -= oldestVal ? oldestVal.buffer.length : 0
          }
          proxyCache.set(key, result)
          proxyCacheBytes += result.buffer.length
        }
        return result
      })
      .finally(() => { proxyInFlight.delete(key) })
    proxyInFlight.set(key, work)
    return work
  }

  async function downloadOneAsset(inputDir, item) {
    const rawUrl = cleanStr(item && (item.url || item.image_url), 500)
    if (!isAllowedInspirationUrl(rawUrl)) {
      throw httpError(400, `不支持的图片来源：${rawUrl || '(empty)'}`)
    }
    const type = INSPIRATION_KINDS.includes(item.type) ? item.type : 'character'
    const id = cleanStr(item.id, 100) || 'item'
    const variant = item.variant === 'depth' ? 'depth' : 'default'
    const dedupKey = `${inputDir}|${type}|${id}|${variant}|${rawUrl}`
    const pending = downloadInFlight.get(dedupKey)
    if (pending) {
      const result = await pending
      return Object.assign({}, result, { label: cleanStr(item.label, 200), cached: true })
    }

    const work = (async () => {
      for (const ext of ['.png', '.webp', '.jpg', '.gif', '.avif']) {
        const probeName = buildAssetFilename(type, id, variant, rawUrl, TYPE_FROM_EXT[ext])
        const probePath = path.join(inputDir, probeName)
        if (existsSync(probePath)) {
          try {
            const st = await fsp.stat(probePath)
            if (st.isFile() && st.size > 0) {
              // Refresh mtime so a concurrent cache cleanup respects this just-reused asset.
              const nowDate = new Date()
              await fsp.utimes(probePath, nowDate, nowDate).catch(() => {})
              return { type, id, variant, url: rawUrl, path: probePath, cached: true }
            }
          } catch { /* ignore */ }
        }
      }
      const { buffer, contentType } = await fetchAllowedImage(rawUrl, 25000)
      const fileName = buildAssetFilename(type, id, variant, rawUrl, contentType)
      const target = path.join(inputDir, fileName)
      const tmp = tmpPath(target)
      try {
        await fsp.writeFile(tmp, buffer)
        await fsp.rename(tmp, target)
      } catch (error) {
        await fsp.unlink(tmp).catch(() => {})
        throw error
      }
      diag(`inspiration download ${type}/${id} -> ${target} ${buffer.length}B`)
      return { type, id, variant, url: rawUrl, path: target, bytes: buffer.length, cached: false }
    })().finally(() => { downloadInFlight.delete(dedupKey) })

    downloadInFlight.set(dedupKey, work)
    const result = await work
    return Object.assign({}, result, { label: cleanStr(item.label, 200) })
  }

  async function downloadAssets(items) {
    const list = Array.isArray(items) ? items.slice(0, 16) : []
    if (!list.length) throw httpError(400, '没有需要下载的参考图')
    await requireDeveloperForNsfwFresh(list.some((item) => itemLooksNsfw(item)))
    const inputDir = getInputDir()
    if (!inputDir) throw httpError(400, '工作台输入目录尚未就绪')
    await fsp.mkdir(inputDir, { recursive: true })
    const files = []
    for (const item of list) {
      requireDeveloperForNsfw(itemLooksNsfw(item))
      files.push(await downloadOneAsset(inputDir, item))
    }
    requireDeveloperForNsfw(list.some((item) => itemLooksNsfw(item)))
    return { files }
  }

  async function readStoreRaw() {
    const file = getFavoritesFile()
    if (!file) return { items: [], used: [] }
    let text
    try {
      text = await fsp.readFile(file, 'utf8')
    } catch (error) {
      if (error && error.code === 'ENOENT') return { items: [], used: [] }
      diag(`inspiration store read failed: ${String((error && error.message) || error)}`)
      throw httpError(500, '读取灵感数据文件失败，请检查文件权限')
    }
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch (error) {
      diag(`inspiration store parse failed: ${String((error && error.message) || error)}`)
      throw httpError(500, '灵感收藏夹文件格式已损坏，已阻止覆盖以保护原有数据')
    }
    if (!Array.isArray(parsed) && (!parsed || typeof parsed !== 'object')) {
      diag('inspiration store root is neither object nor array')
      throw httpError(500, '灵感收藏夹文件格式已损坏，已阻止覆盖以保护原有数据')
    }
    const favList = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.items) ? parsed.items : [])
    const usedList = Array.isArray(parsed?.used) ? parsed.used : []
    const store = {
      items: favList.map(sanitizeFavoriteEntry).filter(Boolean).slice(0, MAX_FAVORITES),
      used: usedList.map(sanitizeUsedEntry).filter(Boolean).slice(0, MAX_USED),
    }
    rememberNsfwStore(store)
    return store
  }

  async function writeStoreRaw(store) {
    const file = getFavoritesFile()
    if (!file) throw httpError(400, '收藏夹文件路径尚未就绪')
    await fsp.mkdir(path.dirname(file), { recursive: true })
    const tmp = tmpPath(file)
    try {
      await fsp.writeFile(tmp, JSON.stringify({
        version: 1,
        items: store.items,
        used: store.used,
      }, null, 2), 'utf8')
      await fsp.rename(tmp, file)
    } catch (error) {
      await fsp.unlink(tmp).catch(() => {})
      throw error
    }
  }

  function withFavLock(fn) {
    const run = favChain.then(fn, fn)
    favChain = run.catch(() => {})
    return run
  }

  async function listFavorites() {
    const store = await readStoreRaw()
    await refreshDeveloperBeforeVisible(store.items)
    return visibleFavorites(store.items)
  }

  async function saveFavorite(raw) {
    const entry = sanitizeFavoriteEntry(raw)
    if (!entry) throw httpError(400, '收藏条目无效或图片来源不受支持')
    const saved = await withFavLock(async () => {
      const store = await readStoreRaw()
      await requireDeveloperForNsfwFresh(entryLooksNsfw(entry))
      const items = store.items
      const idx = items.findIndex((it) => it.id === entry.id)
      if (idx >= 0) {
        items[idx] = entry
      } else {
        items.unshift(entry)
      }
      const trimmed = items.slice(0, MAX_FAVORITES)
      rememberNsfwEntry(entry)
      await writeStoreRaw({ items: trimmed, used: store.used })
      return { entry, trimmed }
    })
    // Recheck outside the favorites mutex so a slow gh call never stalls
    // unrelated safe writes or deletes.
    await refreshDeveloperBeforeVisible(saved.trimmed)
    // A revoke can land while the write is awaiting disk. Never hand back an
    // 18+ item as saved once the session is locked again.
    const item = (isDeveloperUnlocked() || !entryLooksNsfw(saved.entry)) ? saved.entry : null
    return { item, items: visibleFavorites(saved.trimmed) }
  }

  async function deleteFavorite(id) {
    const cleanId = cleanStr(id, 120)
    if (!cleanId) throw httpError(400, '缺少收藏 ID')
    const outcome = await withFavLock(async () => {
      const store = await readStoreRaw()
      const next = store.items.filter((it) => it.id !== cleanId)
      await writeStoreRaw({ items: next, used: store.used })
      return { removed: store.items.length - next.length, next }
    })
    await refreshDeveloperBeforeVisible(outcome.next)
    return { removed: outcome.removed, items: visibleFavorites(outcome.next) }
  }

  async function listUsed() {
    const store = await readStoreRaw()
    await refreshDeveloperBeforeVisible(store.used)
    return visibleUsed(store.used)
  }

  async function recordUsed(raw) {
    const entry = sanitizeUsedEntry(raw)
    if (!entry) throw httpError(400, '使用记录无效或图片来源不受支持')
    const saved = await withFavLock(async () => {
      const store = await readStoreRaw()
      await requireDeveloperForNsfwFresh(entryLooksNsfw(entry))
      const used = store.used
      const idx = used.findIndex((it) => it.id === entry.id)
      let merged = entry
      if (idx >= 0) {
        const prev = used[idx]
        merged = Object.assign({}, entry, {
          useCount: (prev.useCount || 1) + 1,
          usedAt: Date.now(),
        })
        used.splice(idx, 1)
      } else {
        merged = Object.assign({}, entry, { usedAt: Date.now(), useCount: 1 })
      }
      used.unshift(merged)
      const trimmed = used.slice(0, MAX_USED)
      rememberNsfwEntry(merged)
      await writeStoreRaw({ items: store.items, used: trimmed })
      return { merged, trimmed }
    })
    await refreshDeveloperBeforeVisible(saved.trimmed)
    const item = (isDeveloperUnlocked() || !entryLooksNsfw(saved.merged)) ? saved.merged : null
    return { item, used: visibleUsed(saved.trimmed) }
  }

  async function deleteUsed(id) {
    const cleanId = cleanStr(id, 140)
    if (!cleanId) throw httpError(400, '缺少使用记录 ID')
    const outcome = await withFavLock(async () => {
      const store = await readStoreRaw()
      const next = store.used.filter((it) => it.id !== cleanId)
      await writeStoreRaw({ items: store.items, used: next })
      return { removed: store.used.length - next.length, next }
    })
    await refreshDeveloperBeforeVisible(outcome.next)
    return { removed: outcome.removed, used: visibleUsed(outcome.next) }
  }

  async function clearUsed() {
    return withFavLock(async () => {
      const store = await readStoreRaw()
      const removed = store.used.length
      await writeStoreRaw({ items: store.items, used: [] })
      return { removed, used: [] }
    })
  }

  async function cleanupDownloads(opts = {}) {
    const inputDir = getInputDir()
    if (!inputDir) {
      return { totalFiles: 0, totalBytes: 0, inUseFiles: 0, removableFiles: 0, removableBytes: 0, removedFiles: 0, freedBytes: 0 }
    }
    const resolvedDir = path.resolve(inputDir)
    const dryRun = opts.dryRun !== false
    const now = Date.now()
    const activeSet = new Set(
      (Array.isArray(opts.activePaths) ? opts.activePaths : [])
        .map(normalizeComparePath)
        .filter(Boolean),
    )
    let entries
    try {
      entries = await fsp.readdir(resolvedDir, { withFileTypes: true })
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        return { totalFiles: 0, totalBytes: 0, inUseFiles: 0, removableFiles: 0, removableBytes: 0, removedFiles: 0, freedBytes: 0 }
      }
      throw httpError(500, '无法扫描输入目录')
    }
    let totalFiles = 0
    let totalBytes = 0
    let inUseFiles = 0
    let removableFiles = 0
    let removableBytes = 0
    let removedFiles = 0
    let freedBytes = 0

    for (const ent of entries) {
      if (!ent.isFile() || !INSP_FILE_RE.test(ent.name)) continue
      const fullPath = path.join(resolvedDir, ent.name)
      const resolvedFile = path.resolve(fullPath)
      if (path.dirname(resolvedFile) !== resolvedDir) continue
      let st
      try {
        st = await fsp.lstat(resolvedFile)
        if (!st.isFile() || st.isSymbolicLink()) continue
      } catch { continue }

      totalFiles += 1
      totalBytes += st.size
      const inDraft = activeSet.has(resolvedFile.toLowerCase())
      const isRecent = (now - st.mtimeMs) < RECENT_DOWNLOAD_GUARD_MS
      if (inDraft || isRecent) {
        inUseFiles += 1
        continue
      }
      removableFiles += 1
      removableBytes += st.size
      if (!dryRun) {
        try {
          await fsp.unlink(resolvedFile)
          removedFiles += 1
          freedBytes += st.size
        } catch (error) {
          diag(`inspiration cleanup unlink failed ${resolvedFile}: ${String((error && error.message) || error)}`)
        }
      }
    }
    if (!dryRun && removedFiles > 0) {
      diag(`inspiration cleanup removed=${removedFiles} freed=${freedBytes}B`)
    }
    return {
      totalFiles,
      totalBytes,
      inUseFiles,
      removableFiles: dryRun ? removableFiles : Math.max(0, removableFiles - removedFiles),
      removableBytes: dryRun ? removableBytes : Math.max(0, removableBytes - freedBytes),
      removedFiles,
      freedBytes,
    }
  }

  return {
    getStats,
    search,
    getItemDetail,
    composeRecipe,
    buildSheetPrompt,
    proxyImage,
    downloadAssets,
    listFavorites,
    saveFavorite,
    deleteFavorite,
    listUsed,
    recordUsed,
    deleteUsed,
    clearUsed,
    cleanupDownloads,
  }
}
