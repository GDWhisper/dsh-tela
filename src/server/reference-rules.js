// Pure reference media, modifier, pins, and Remake duration rules aligned with
// Tela v0.6.1 (render_spec.cpp, serve/routes.cpp, models/h3/options.cpp,
// models/h3/geometry.cpp, engine/media.cpp).
// Zero Node built-in imports so both server services and the browser bundle share one source of truth.

export const MAX_VIDEO_REFS = 16
export const MAX_IMAGE_REFS = 16
export const MAX_AUDIO_REFS = 16

export const ALLOWED_IMAGE_EXTS = Object.freeze(['.png', '.jpg', '.jpeg', '.webp', '.bmp'])
export const ALLOWED_VIDEO_EXTS = Object.freeze(['.mp4', '.mov', '.mkv', '.webm', '.avi'])
export const ALLOWED_AUDIO_EXTS = Object.freeze(['.wav', '.mp3', '.flac', '.ogg', '.m4a', '.aac'])

export const WINDOW_SCOPE_MAX_INDEX = 63
export const REMAKE_DURATION_TOLERANCE_SEC = 0

function fileExt(filePath) {
  const raw = String(filePath || '').trim()
  const base = raw.split(/[\\/]/).pop() || ''
  const dot = base.lastIndexOf('.')
  if (dot <= 0) return ''
  return base.slice(dot).toLowerCase()
}

export function classifyRefMediaExt(filePath) {
  const ext = fileExt(filePath)
  if (!ext) return ''
  if (ALLOWED_IMAGE_EXTS.includes(ext)) return 'image'
  if (ALLOWED_VIDEO_EXTS.includes(ext)) return 'video'
  if (ALLOWED_AUDIO_EXTS.includes(ext)) return 'audio'
  return ''
}

export function isSupportedRefMedia(filePath) {
  return Boolean(classifyRefMediaExt(filePath))
}

export function roundUpH3Frames(rawFrames) {
  const n = Number(rawFrames)
  if (!Number.isFinite(n) || n <= 1) return 1
  const frames = Math.floor(n)
  return frames + ((5 - (frames % 17) + 17) % 17)
}

export function checkRemakeGuideDuration({ targetFrames, guideDurationSec, toleranceSec = REMAKE_DURATION_TOLERANCE_SEC } = {}) {
  const frames = Number(targetFrames)
  const duration = Number(guideDurationSec)
  const requiredFrames = frames > 1 ? roundUpH3Frames(frames) : 5
  const requiredSec = requiredFrames / 24
  if (!Number.isFinite(duration) || duration <= 0) {
    return { ok: false, requiredFrames, requiredSec, error: `引导视频时长无效，无法覆盖目标 ${requiredFrames} 帧（约 ${requiredSec.toFixed(2)} 秒）` }
  }
  const ok = duration + toleranceSec >= requiredSec
  return {
    ok,
    requiredFrames,
    requiredSec,
    error: ok
      ? ''
      : `引导视频时长不足：目标 ${requiredFrames} 帧需要约 ${requiredSec.toFixed(2)} 秒，当前仅 ${duration.toFixed(2)} 秒`,
  }
}

function hasForbiddenModifierChar(text) {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code < 0x20 || code === 0x7f || text[i] === ':' || text[i] === '/' || text[i] === '\\') return true
  }
  return false
}

export function normalizeRefWindowSpec(raw) {
  let text = String(raw === undefined || raw === null ? '' : raw).trim()
  if (!text) return { normalized: '', error: '' }
  if (hasForbiddenModifierChar(text)) {
    return { normalized: '', error: '参考窗口范围包含非法字符（不能包含 : / \\）' }
  }
  if (text.startsWith('w') || text.startsWith('W')) text = text.slice(1)
  text = text.replace(/\.\./g, '-')
  if (!text || !/^[0-9,-]+$/.test(text)) {
    return { normalized: '', error: '参考窗口范围格式不正确：示例 0-2 或 0,2,4' }
  }
  let hasAny = false
  for (const part of text.split(',')) {
    const seg = part.trim()
    if (!seg) return { normalized: '', error: '参考窗口范围格式不正确：不能有空项' }
    if (seg.includes('-')) {
      const bounds = seg.split('-')
      if (bounds.length !== 2 || !/^\d+$/.test(bounds[0]) || !/^\d+$/.test(bounds[1])) {
        return { normalized: '', error: '参考窗口范围格式不正确：区间应写为 起-止（如 0-2）' }
      }
      const start = Number(bounds[0])
      const end = Number(bounds[1])
      if (start > end || start < 0 || end > WINDOW_SCOPE_MAX_INDEX) {
        return { normalized: '', error: `参考窗口索引必须满足 0 <= 起 <= 止 <= ${WINDOW_SCOPE_MAX_INDEX}` }
      }
      hasAny = true
    } else {
      const idx = Number(seg)
      if (!/^\d+$/.test(seg) || idx < 0 || idx > WINDOW_SCOPE_MAX_INDEX) {
        return { normalized: '', error: `参考窗口索引必须在 0 到 ${WINDOW_SCOPE_MAX_INDEX} 之间` }
      }
      hasAny = true
    }
  }
  if (!hasAny) return { normalized: '', error: '参考窗口范围不能为空' }
  return { normalized: text, error: '' }
}

export function validateRefSizeModifier(raw, mediaKind) {
  const text = String(raw === undefined || raw === null ? '' : raw).trim()
  if (!text) return { normalized: '', error: '' }
  if (mediaKind === 'audio') {
    return { normalized: '', error: '音频参考不支持尺寸修饰符（size）' }
  }
  if (hasForbiddenModifierChar(text)) {
    return { normalized: '', error: '参考尺寸修饰符包含非法字符（不能包含 : / \\）' }
  }
  const low = text.toLowerCase()
  if (low === 'match' || low === 'max') {
    if (mediaKind !== 'image') {
      return { normalized: '', error: 'match 和 max 仅适用于图片参考（视频请使用如 0.5mp）' }
    }
    return { normalized: low, error: '' }
  }
  const mpMatch = /^((?:\d+(?:\.\d*)?|\.\d+))mp$/i.exec(text)
  if (mpMatch) {
    const mp = Number(mpMatch[1])
    if (!Number.isFinite(mp) || !(mp > 0)) {
      return { normalized: '', error: '参考尺寸 mp 值必须为正数（如 0.5mp）' }
    }
    return { normalized: text.toLowerCase(), error: '' }
  }
  const whMatch = /^(\d{1,6})x(\d{1,6})$/i.exec(text)
  if (whMatch) {
    if (mediaKind === 'video') {
      return { normalized: '', error: '视频参考仅支持 <小数>mp 尺寸修饰符，不支持 WxH' }
    }
    const w = Number(whMatch[1])
    const h = Number(whMatch[2])
    if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w <= 0 || h <= 0) {
      return { normalized: '', error: '参考尺寸 WxH 必须为正整数' }
    }
    return { normalized: `${w}x${h}`, error: '' }
  }
  return {
    normalized: '',
    error: mediaKind === 'video'
      ? '视频参考尺寸格式不正确：示例 0.5mp'
      : '图片参考尺寸格式不正确：支持 0.5mp、512x512、match 或 max',
  }
}

export function normalizeRefItem(entry) {
  if (typeof entry === 'string') {
    const path = entry.trim()
    if (!path) return null
    return { path, size: '', window: '', promptOnly: false, hasModifiers: false }
  }
  if (!entry || typeof entry !== 'object') return null
  const path = String(entry.path || entry.file || '').trim()
  if (!path) return null
  const size = String(entry.size === undefined || entry.size === null ? '' : entry.size).trim()
  const window = String(entry.window === undefined || entry.window === null ? '' : entry.window).trim()
  const promptOnly = entry.promptOnly === true || entry.prompt_only === true
  return {
    path,
    size,
    window,
    promptOnly,
    hasModifiers: Boolean(size || window || promptOnly),
  }
}

export function normalizeRefItems(rawList) {
  const out = []
  for (const entry of Array.isArray(rawList) ? rawList : []) {
    const item = normalizeRefItem(entry)
    if (item) out.push(item)
  }
  return out
}

export function validateRefItems(rawRefs, rawAudios = []) {
  const refs = normalizeRefItems(rawRefs)
  const audios = normalizeRefItems(rawAudios)
  const images = []
  const videos = []
  const standaloneAudios = []
  const errors = []

  for (const item of refs) {
    const kind = classifyRefMediaExt(item.path)
    if (!kind) {
      const ext = fileExt(item.path) || '(无扩展名)'
      errors.push(`不支持的参考文件格式 ${ext}（图片支持 png/jpg/jpeg/webp/bmp，视频支持 mp4/mov/mkv/webm/avi，音频支持 wav/mp3/flac/ogg/m4a/aac）`)
      continue
    }
    const sz = validateRefSizeModifier(item.size, kind)
    if (sz.error) errors.push(sz.error)
    const win = normalizeRefWindowSpec(item.window)
    if (kind === 'audio' && item.window) {
      errors.push('音频参考不支持窗口范围（window）')
    } else if (win.error) {
      errors.push(win.error)
    }
    if (kind === 'audio' && item.promptOnly) {
      errors.push('音频参考不支持仅文本提示模式（prompt_only）')
    }
    const clean = {
      path: item.path,
      kind,
      size: sz.normalized,
      window: kind === 'audio' ? '' : win.normalized,
      promptOnly: kind === 'audio' ? false : item.promptOnly,
      hasModifiers: Boolean(sz.normalized || (kind !== 'audio' && win.normalized) || (kind !== 'audio' && item.promptOnly)),
    }
    if (kind === 'image') images.push(clean)
    else if (kind === 'video') videos.push(clean)
    else standaloneAudios.push(clean)
  }

  for (const item of audios) {
    const kind = classifyRefMediaExt(item.path)
    if (kind !== 'audio') {
      const ext = fileExt(item.path) || '(无扩展名)'
      errors.push(`不支持的音频参考格式 ${ext}（支持 wav/mp3/flac/ogg/m4a/aac）`)
      continue
    }
    if (item.size) errors.push('音频参考不支持尺寸修饰符（size）')
    if (item.window) errors.push('音频参考不支持窗口范围（window）')
    if (item.promptOnly) errors.push('音频参考不支持仅文本提示模式（prompt_only）')
    standaloneAudios.push({
      path: item.path,
      kind: 'audio',
      size: '',
      window: '',
      promptOnly: false,
      hasModifiers: false,
    })
  }

  if (images.length > MAX_IMAGE_REFS) {
    errors.push(`参考图数量超过上限 ${MAX_IMAGE_REFS}（当前 ${images.length} 张）`)
  }
  if (videos.length > MAX_VIDEO_REFS) {
    errors.push(`参考视频数量超过上限 ${MAX_VIDEO_REFS}（当前 ${videos.length} 段）`)
  }
  if (standaloneAudios.length > MAX_AUDIO_REFS) {
    errors.push(`参考音频数量超过上限 ${MAX_AUDIO_REFS}（当前 ${standaloneAudios.length} 条）`)
  }

  const hasModifiers = images.some((i) => i.hasModifiers) || videos.some((v) => v.hasModifiers)
  return {
    ok: errors.length === 0,
    errors,
    images,
    videos,
    audios: standaloneAudios,
    hasModifiers,
  }
}

export function buildRefJsonItem(dataUri, item = {}) {
  const size = String(item.size || '').trim()
  const window = String(item.window || '').trim()
  const promptOnly = Boolean(item.promptOnly)
  if (!size && !window && !promptOnly) return dataUri
  const obj = { data: dataUri }
  if (size) obj.size = size
  if (window) obj.window = window
  if (promptOnly) obj.prompt_only = true
  return obj
}

// Mirrors upstream h3/options.cpp:529-545 pins parser.
// Returns { values: number[], normalized: string, error: string } where -1 represents "none".
export function parsePinsSpec(raw) {
  const text = String(raw === undefined || raw === null ? '' : raw).trim()
  if (!text) return { values: [], normalized: '', error: '' }
  const low = text.toLowerCase()
  if (low === 'none' || low === 'off') return { values: [], normalized: '', error: '' }
  const tokens = low.replace(/,/g, ' ').split(/\s+/).filter(Boolean)
  const values = []
  for (const tok of tokens) {
    if (tok === 'none' || tok === 'off' || tok === '-' || tok === 'x') {
      values.push(-1)
      continue
    }
    if (!/^[+-]?\d+$/.test(tok)) {
      return { values: [], normalized: '', error: `pins 格式不正确：无法识别「${tok}」（请输入 >= 0 的帧号或 none）` }
    }
    const idx = Number(tok)
    if (!Number.isSafeInteger(idx) || idx < 0) {
      return { values: [], normalized: '', error: 'pins 帧号必须大于等于 0，跳过某张参考图请填写 none（不能写 -1）' }
    }
    values.push(idx)
  }
  const normalized = values.map((v) => (v < 0 ? 'none' : String(v))).join(',')
  return { values, normalized, error: '' }
}

// Mirrors upstream h3/geometry.cpp:254-256, 293-317.
export function validatePinsSpec({
  rawPins,
  imageRefs = [],
  frames = 362,
  hasFirst = false,
  hasLast = false,
  facefix = false,
  remake = false,
} = {}) {
  const parsed = parsePinsSpec(rawPins)
  if (parsed.error) return { ok: false, normalized: '', values: [], error: parsed.error }
  if (!parsed.values.length) return { ok: true, normalized: '', values: [], error: '' }
  if (facefix) {
    return { ok: false, normalized: '', values: [], error: 'facefix 不能与 pins 同时使用' }
  }
  const numFrames = Number(frames)
  const gFrames = numFrames === 1 ? 1 : (numFrames > 1 ? roundUpH3Frames(numFrames) : 73)
  if (gFrames < 5) {
    return { ok: false, normalized: '', values: [], error: 'pins 仅支持视频生成（帧数至少为 5）' }
  }
  const pics = Array.isArray(imageRefs) ? imageRefs : []
  if (parsed.values.length !== pics.length) {
    return {
      ok: false,
      normalized: '',
      values: [],
      error: `pins 数量（${parsed.values.length}）必须与参考图数量（${pics.length}，含仅文本参考）一致`,
    }
  }
  const seen = new Set()
  let pinnedCount = 0
  for (let i = 0; i < parsed.values.length; i += 1) {
    const pin = parsed.values[i]
    const pic = pics[i]
    if (pin >= gFrames) {
      return { ok: false, normalized: '', values: [], error: `pins 帧号 ${pin} 超出输出帧数范围 [0, ${gFrames})` }
    }
    if (pic && pic.promptOnly && pin >= 0) {
      return { ok: false, normalized: '', values: [], error: `第 ${i + 1} 张参考图已设为仅文本提示（prompt_only），对应的 pins 必须填写 none` }
    }
    if (pic && pic.promptOnly && remake) {
      return { ok: false, normalized: '', values: [], error: 'Remake 模式不支持仅文本提示参考图（prompt_only）' }
    }
    if (pin < 0) continue
    if (hasFirst && pin === 0) {
      return { ok: false, normalized: '', values: [], error: 'pins 帧号 0 与首帧（first_frame）冲突' }
    }
    if (hasLast && pin === gFrames - 1) {
      return { ok: false, normalized: '', values: [], error: `pins 帧号 ${pin} 与尾帧（last_frame）冲突` }
    }
    if (seen.has(pin)) {
      return { ok: false, normalized: '', values: [], error: `pins 存在重复帧号 ${pin}` }
    }
    seen.add(pin)
    pinnedCount += 1
  }
  if (pinnedCount === 0) {
    return { ok: false, normalized: '', values: [], error: 'pins 不能全部为 none（如需不钉帧请直接留空）' }
  }
  return { ok: true, normalized: parsed.normalized, values: parsed.values, error: '' }
}
