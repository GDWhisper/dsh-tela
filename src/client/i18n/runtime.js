// i18n runtime, UI language state, header-entry visibility preference, and translating h() wrapper.
import React from 'react'
import { EN_DICT } from './en-dict.js'
import { createDynamicRules } from './dynamic-rules.js'
import { localizeEngineErrorText } from './engine-errors.js'

const rawH = React.createElement
const LANG_KEY = 'studio-workbench.lang.v1'
let uiLang = 'zh'
try {
  const savedLang = window.localStorage.getItem(LANG_KEY)
  if (savedLang === 'en' || savedLang === 'zh') uiLang = savedLang
} catch { /* storage blocked */ }
const langListeners = new Set()
function setUiLang(next) {
  if (next !== 'zh' && next !== 'en') return
  const changed = next !== uiLang
  uiLang = next
  try { window.localStorage.setItem(LANG_KEY, next) } catch { /* storage blocked */ }
  if (changed) {
    for (const listener of Array.from(langListeners)) {
      try { listener() } catch { /* ignore */ }
    }
  }
}
function useUiLang() {
  const [, setTick] = React.useState(0)
  React.useEffect(() => {
    const listener = () => setTick((value) => value + 1)
    langListeners.add(listener)
    return () => { langListeners.delete(listener) }
  }, [])
  return uiLang
}
const HEADER_ENTRY_KEY = 'studio-workbench.header-entry.v1'
let showHeaderEntry = true
try {
  const savedHeaderEntry = window.localStorage.getItem(HEADER_ENTRY_KEY)
  if (savedHeaderEntry === '0' || savedHeaderEntry === 'false') showHeaderEntry = false
} catch { /* storage blocked */ }
const headerEntryListeners = new Set()
function setShowHeaderEntry(next) {
  const value = Boolean(next)
  const changed = value !== showHeaderEntry
  showHeaderEntry = value
  try { window.localStorage.setItem(HEADER_ENTRY_KEY, value ? '1' : '0') } catch { /* storage blocked */ }
  if (changed) {
    for (const listener of Array.from(headerEntryListeners)) {
      try { listener() } catch { /* ignore */ }
    }
  }
}
function useShowHeaderEntry() {
  const [, setTick] = React.useState(0)
  React.useEffect(() => {
    const listener = () => setTick((value) => value + 1)
    headerEntryListeners.add(listener)
    return () => { headerEntryListeners.delete(listener) }
  }, [])
  return showHeaderEntry
}
const brandTitle = () => (uiLang === 'en' ? 'Creative Studio' : '创作台')
const brandDescription = () => (uiLang === 'en'
  ? 'Install and configure the engine; generate long videos / first-last frame / reference / remake / upscale and manage clips'
  : '安装、配置引擎，生成长视频 / 首尾帧 / 参考图 / 人物替换 / 超分并管理成片')

const getUiLang = () => uiLang

const translationCache = new Map()
let phraseRegex = null
let phraseKeys = []
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const DYNAMIC_RULES = createDynamicRules(translateString)
const protectText = (text) => {
  const saved = []
  const masked = text.replace(
    /(?:[A-Za-z]:[\\/]|\\\\)[^\s，。；;：:（）()"'<>|]*|(?:[\w\u4e00-\u9fff][\w\u4e00-\u9fff ._()[\]-]*)\.(?:mp4|mov|mkv|avi|webm|m4v|wmv|flv|ts|png|jpe?g|webp|wav|mp3|flac|ogg|m4a|safetensors|json|log)/gi,
    (match) => {
      saved.push(match)
      return '\u0000' + (saved.length - 1) + '\u0000'
    },
  )
  return { masked, saved }
}
const restoreText = (text, saved) => text.replace(/\u0000(\d+)\u0000/g,
  (match, index) => saved[Number(index)] ?? match)
function buildPhraseRegex() {
  if (phraseRegex) return phraseRegex
  phraseKeys = Object.keys(EN_DICT)
    .filter((key) => key.length >= 2)
    .sort((a, b) => b.length - a.length)
  phraseRegex = phraseKeys.length
    ? new RegExp(phraseKeys.map(escapeRegex).join('|'), 'g')
    : /(?!)/g
  return phraseRegex
}
function translateString(input, exactOnly) {
  if (typeof input !== 'string') return input
  // Raw tela engine errors are English in both UI languages; localize them
  // to plain language for display (<pre> engine logs stay verbatim via
  // exactOnly). In zh mode and for pure-English text in en mode the engine
  // pass runs first; in en mode with Chinese text the ZH->EN pipeline runs
  // first (so prefixes like '第 1 张失败：' translate and their tails are
  // localized by recursion), then any remaining engine phrase in the
  // result is localized. Engine results are not cached, so switching
  // language cannot poison the translation cache.
  if (uiLang !== 'en' || !/[\u4e00-\u9fff]/.test(input)) {
    if (!exactOnly) {
      const localized = localizeEngineErrorText(input, uiLang)
      if (localized !== null) return localized
    }
    return input
  }
  const cacheKey = (exactOnly ? 'e:' : 'l:') + input
  const cached = translationCache.get(cacheKey)
  if (cached !== undefined) return cached
  let result = EN_DICT[input]
  if (result === undefined && !exactOnly) {
    for (const [pattern, replace] of DYNAMIC_RULES) {
      const matched = pattern.exec(input)
      if (matched) {
        result = replace(matched)
        break
      }
    }
  }
  if (result === undefined && !exactOnly) {
    const regex = buildPhraseRegex()
    if (phraseKeys.length) {
      const { masked, saved } = protectText(input)
      result = restoreText(masked.replace(regex, (match) => (EN_DICT[match] ?? match)), saved)
    }
  }
  if (result === undefined) result = input
  translationCache.set(cacheKey, result)
  if (!exactOnly) {
    const localized = localizeEngineErrorText(result, uiLang)
    if (localized !== null) return localized
  }
  return result
}
function translateChild(child, exactOnly) {
  if (typeof child === 'string') return translateString(child, exactOnly)
  if (Array.isArray(child)) return child.map((item) => translateChild(item, exactOnly))
  return child
}
const h = (type, props, ...children) => {
  let nextProps = props
  // translateString is a no-op for ordinary zh text and for non-engine
  // English text, so running it in both languages only changes engine
  // error phrases (text children and title/aria attrs alike).
  if (props && typeof props === 'object') {
    const attrKeys = type === 'optgroup' ? ['placeholder', 'title', 'aria-label', 'label'] : ['placeholder', 'title', 'aria-label']
    for (const key of attrKeys) {
      const value = props[key]
      if (typeof value === 'string') {
        const translated = translateString(value, false)
        if (translated !== value) {
          if (nextProps === props) nextProps = Object.assign({}, props)
          nextProps[key] = translated
        }
      }
    }
  }
  const exactOnly = type === 'pre'
  return rawH(type, nextProps, ...children.map((child) => translateChild(child, exactOnly)))
}

export {
  rawH,
  h,
  LANG_KEY,
  uiLang,
  getUiLang,
  setUiLang,
  useUiLang,
  HEADER_ENTRY_KEY,
  showHeaderEntry,
  setShowHeaderEntry,
  useShowHeaderEntry,
  brandTitle,
  brandDescription,
  translateString,
  translateChild,
}
