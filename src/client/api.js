// Shared client constants, localStorage draft helpers, theme tokens, geometry/latent math, and HTTP API helpers.
import React from 'react'
import { uiLang } from './i18n/runtime.js'
import { engineMatchState } from './engine-match.js'
import { AUTO_ASPECT } from './media-aspect.js'
import {
  PROMPT_REQUEST_TIMEOUT_MS,
  REMAKE_PROMPT_TIMEOUT_MS,
  buildPromptFeedback,
  describeRequestFailure,
  formatPromptError,
} from './prompt-feedback.js'

const PROMPT_PREF_KEY = 'studio-workbench.prompt-prefs.v1'
const PROMPT_GROUP_IDS = ['fl', 'ref', 'long']
const PROMPT_GROUP_LABELS = { fl: '首尾帧', ref: '参考图', long: '长视频' }
const PROMPT_DEFAULT_IDS = {
  fl: 'default-fl-standard',
  ref: 'default-ref-standard',
  long: 'default-long-standard',
}
const PROMPT_DEFAULT_NAME = '标准 H3 提示词扩写'
const PROMPT_FIXED_REQUIREMENTS = {
  fl: [
    'H3 字段名与顺序：integrated_multimodal_description → overall_soundscape → non_diegetic_music。',
    'FL2VA 官方指南一般偏好单镜头；用户明确要求，或故事/整体想法明确写了切镜头、镜头切换时，会使用多镜头并写 [Shot N]。若提供尾帧，尾帧必须在最后一个 [Shot N] 的结尾到达。',
    '镜头标签和时间记法固定：[Shot 1] 无时间戳；后续用 [Shot N] At MM:SS.mmm, ...；切点严格递增并留在片长内。',
    '标准 H3 的 rewrite sections 用英文；对白、歌词、画面可见文字保留原文，不翻译；对白使用 (S1) says <d>[语言] ...</d> 形式。',
    '每个镜头写清构图、主体、环境、动作、摄影机、声音和参考内容出现位置；避免情节概述、未定义参考标签和时长不匹配。',
    '总时长必须匹配请求的片长；参考标签保持一致；优先具体视觉和声音细节；使用关键帧时说明首尾帧如何连接时间线。',
  ],
  ref: [
    'H3 六段式字段名与顺序：subject_definitions → summary → retention_analysis → detailed_description → overall_soundscape → non_diegetic_music。',
    '<Subject N> / <Picture N> / <Video N> / <Audio N> 标签在所有段落中保持同一含义；subject_definitions 定义引用内容，retention_analysis 说明保留或引用方式。',
    'Ref2VA 可以使用一个或多个镜头；镜头标签和时间记法固定：[Shot 1] 无时间戳；后续用 [Shot N] At MM:SS.mmm, ...；切点严格递增并留在片长内。',
    '标准 H3 的 rewrite sections 用英文；对白、歌词、画面可见文字保留原文，不翻译；对白使用 (S1) says <d>[语言] ...</d> 形式。',
    '每个镜头写清构图、主体、环境、动作、摄影机、声音和参考内容出现位置；避免情节概述、未定义参考标签和时长不匹配。',
    '总时长必须匹配请求的片长；参考标签保持一致；优先具体视觉和声音细节。',
  ],
  long: [
    '每个片段使用 H3 三段式字段名与顺序：integrated_multimodal_description → overall_soundscape → non_diegetic_music。',
    'FL2VA 官方指南一般偏好单镜头；用户明确要求，或故事/整体想法明确写了切镜头、镜头切换时，会使用多镜头并写 [Shot N]。若提供尾帧，尾帧必须在最后一个 [Shot N] 的结尾到达。',
    '每个片段的镜头标签和时间记法固定：[Shot 1] 无时间戳；后续用 [Shot N] At MM:SS.mmm, ...；切点严格递增并留在当前片段时长内。',
    '标准 H3 的 rewrite sections 用英文；对白、歌词、画面可见文字保留原文，不翻译；对白使用 (S1) says <d>[语言] ...</d> 形式。',
    '每个镜头写清构图、主体、环境、动作、摄影机、声音和参考内容出现位置；避免情节概述、未定义参考标签和时长不匹配。',
    '每段总时长必须匹配该段时长；参考标签保持一致；优先具体视觉和声音细节；使用关键帧时说明衔接。',
  ],
}
const PROMPT_PLUGIN_REQUIREMENTS = {
  fl: [],
  ref: [],
  long: [
    '长视频片段数量与每段时长由界面字段决定；输出使用 片段1：、片段2：… 标记。',
    '后续片段自动接上一段最后一帧，保持人物、场景、光线和动作连续。',
  ],
}
function defaultPromptPrefs() {
  const out = {}
  for (const group of PROMPT_GROUP_IDS) {
    out[group] = { profileId: PROMPT_DEFAULT_IDS[group] }
  }
  return out
}
function loadPromptPrefs() {
  const out = defaultPromptPrefs()
  try {
    const raw = JSON.parse(window.localStorage.getItem(PROMPT_PREF_KEY) || 'null')
    if (raw && typeof raw === 'object') {
      for (const group of PROMPT_GROUP_IDS) {
        if (!raw[group] || typeof raw[group] !== 'object') continue
        if (typeof raw[group].profileId === 'string' && raw[group].profileId) out[group].profileId = raw[group].profileId
      }
    }
  } catch { /* first run or storage blocked */ }
  return out
}
function fallbackPromptProfiles() {
  const out = {}
  for (const group of PROMPT_GROUP_IDS) {
    out[group] = [{
      id: PROMPT_DEFAULT_IDS[group], group, name: PROMPT_DEFAULT_NAME,
      rules: [], extra: '',
    }]
  }
  return out
}
const PROMPT_TAB_GROUP = { fl: 'fl', ref: 'ref', feature: 'long' }
function promptGroupForTab(tab) {
  return PROMPT_TAB_GROUP[tab] || 'fl'
}

const PANEL_ID = 'dsh-studio-workbench'
const API = '/api/studio-workbench'
const DRAFT_KEY = 'studio-workbench.draft.v1'
const REMAKE_KEY = 'studio-workbench.remake.v1'
const readRemakeDraft = () => {
  try {
const draft = JSON.parse(window.localStorage.getItem(REMAKE_KEY)) || {}
if (!draft.refSemantics) {
  draft.refs = []
}
return draft
  } catch { return {} }
}
const SCENE_KEY = 'studio-workbench.scene.v1'
const LONG_KEY = 'studio-workbench.long.v1'
const IMAGE_KEY = 'studio-workbench.image.v1'
const IMAGE_RESULTS_KEY = 'studio-workbench.image-results.v1'
const IMAGE_PROMPT_SETTINGS_KEY = 'studio-workbench.image-prompt-settings.v1'
const IMAGE_EDIT_MAX_REFS = 16
const readSceneDraft = () => {
  try { return JSON.parse(window.localStorage.getItem(SCENE_KEY)) || {} } catch { return {} }
}
const readImageDraft = () => {
  try { return JSON.parse(window.localStorage.getItem(IMAGE_KEY)) || {} } catch { return {} }
}
const readImagePromptDraft = (tab) => {
  const draft = readImageDraft()
  const legacy = typeof draft.prompt === 'string' ? draft.prompt : ''
  const split = draft.editPrompt !== undefined || draft.redrawPrompt !== undefined
  return {
text: split ? legacy : (tab === 'imgedit' || tab === 'redraw' ? '' : legacy),
edit: draft.editPrompt !== undefined
  ? (typeof draft.editPrompt === 'string' ? draft.editPrompt : '')
  : (!split && tab === 'imgedit' ? legacy : ''),
redraw: draft.redrawPrompt !== undefined
  ? (typeof draft.redrawPrompt === 'string' ? draft.redrawPrompt : '')
  : (!split && tab === 'redraw' ? legacy : ''),
  }
}
const normalizeImageResults = (source) => {
  if (!Array.isArray(source)) return []
  const rows = []
  const seen = new Set()
  for (const row of source) {
if (!row || typeof row.path !== 'string' || !row.path || seen.has(row.path)) continue
seen.add(row.path)
rows.push(row)
  }
  rows.sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0))
  return rows
}
const normalizeImageCount = (value) => {
  const count = Math.floor(Number(value))
  if (!Number.isFinite(count)) return 1
  return Math.min(10, Math.max(1, count))
}
const readImageResults = () => {
  try { return normalizeImageResults(JSON.parse(window.sessionStorage.getItem(IMAGE_RESULTS_KEY) || '[]')) } catch { return [] }
}
const readImageModeDraft = () => {
  // Older drafts stored one name/seed/count/aspect/MP set for all three image
  // tabs. Seed each mode from those values once, then persist them separately.
  const draft = readImageDraft()
  const pickSeed = (value, fallback) => {
if (value === undefined || value === null) return fallback
const text = String(value)
return text === '' ? '-1' : text
  }
  const pickCount = (value, fallback) => {
if (value === undefined || value === null) return fallback
return String(normalizeImageCount(value))
  }
  const text = {
name: typeof draft.name === 'string' ? draft.name : '',
aspect: typeof draft.aspect === 'string' && draft.aspect ? draft.aspect : '1:1',
mp: draft.mp !== undefined && draft.mp !== null && draft.mp !== '' ? String(draft.mp) : '4',
seed: pickSeed(draft.seed, '-1'),
count: pickCount(draft.count, '1'),
  }
  return {
text,
edit: {
  name: typeof draft.editName === 'string' ? draft.editName : text.name,
  aspect: typeof draft.editAspect === 'string' && draft.editAspect ? draft.editAspect : 'auto',
  mp: draft.editMP !== undefined && draft.editMP !== null
    ? (draft.editMP === '' ? '4' : String(draft.editMP)) : text.mp,
  seed: pickSeed(draft.editSeed, text.seed),
  count: pickCount(draft.editCount, text.count),
},
redraw: {
  name: typeof draft.redrawName === 'string' ? draft.redrawName : text.name,
  seed: pickSeed(draft.redrawSeed, text.seed),
  count: pickCount(draft.redrawCount, text.count),
},
  }
}
const newImageTemplateId = () => 'tpl-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7)
const sanitizeImageTemplates = (input) => {
  if (!Array.isArray(input)) return []
  const rows = []
  const seen = new Set()
  for (const item of input) {
if (!item || typeof item !== 'object') continue
const id = typeof item.id === 'string' && item.id ? item.id : newImageTemplateId()
if (seen.has(id)) continue
const name = typeof item.name === 'string' ? item.name : ''
const text = typeof item.text === 'string' ? item.text : ''
if (!name.trim() && !text.trim()) continue
seen.add(id)
rows.push({ id, name, text })
  }
  return rows
}
const readImagePromptSettings = () => {
  const fallbackLanguage = uiLang === 'en' ? 'en' : 'zh'
  const blank = () => ({ language: fallbackLanguage, fixedBaseId: '', templates: [] })
  const next = { text: blank(), edit: blank(), redraw: blank() }
  try {
const raw = JSON.parse(window.localStorage.getItem(IMAGE_PROMPT_SETTINGS_KEY) || 'null')
if (raw && typeof raw === 'object') {
  for (const mode of ['text', 'edit', 'redraw']) {
    const src = raw[mode]
    if (!src || typeof src !== 'object') continue
    if (src.language === 'zh' || src.language === 'en') next[mode].language = src.language
    next[mode].templates = sanitizeImageTemplates(src.templates)
    const baseId = typeof src.fixedBaseId === 'string' ? src.fixedBaseId : ''
    next[mode].fixedBaseId = next[mode].templates.some((item) => item.id === baseId) ? baseId : ''
  }
}
  } catch { /* use defaults */ }
  return next
}
const buildImageExpandInput = ({
  mode, idea, promptLanguage, aspectRatio, canvas, refs, images, mask,
}) => {
  const input = {
idea,
mode: 'expand',
pipeline: 'image',
promptLanguage: promptLanguage === 'zh' ? 'zh' : 'en',
  }
  if (mode === 'redraw') {
input.task = 'redraw'
if (canvas) input.canvas = canvas
if (mask) input.mask = mask
const redrawRefs = Array.isArray(refs) ? refs.filter(Boolean) : []
if (redrawRefs.length) input.refs = redrawRefs
  } else if (mode === 'edit') {
input.task = 'edit'
input.images = (Array.isArray(images) ? images : []).filter(Boolean)
  } else {
input.aspectRatio = aspectRatio
  }
  return input
}
const normalizeRefSlots = (refs, limit) => {
  const rows = []
  for (let index = 0; index < limit; index += 1) {
const row = Array.isArray(refs) ? refs[index] : null
const path = row && typeof row.path === 'string' ? row.path : ''
rows.push({
  path,
  pin: path && row && row.pin !== undefined && row.pin !== null ? String(row.pin) : '',
})
  }
  return rows
}
const TAB_KEY = 'studio-workbench.tab.v1'
const WORKBENCH_TAB_ID = 'dsh-studio-workbench/workbench'
const WORKBENCH_KIND = 'studio-workbench'
let clientCtx = null
const MODEL_PAGE_FOR_TAB = {
  fl: 'fl', ref: 'ref', image: 'image', imgedit: 'imgedit', redraw: 'repaint',
  remake: 'remake', scene: 'scene', upscale: 'upscale',
}
const NAV_PAGE_FOR_TAB = Object.assign({}, MODEL_PAGE_FOR_TAB, { feature: 'fl' })
const MODEL_PAGES = [
  { id: 'fl', label: '首尾帧' },
  { id: 'ref', label: '参考图' },
  { id: 'image', label: '文生图' },
  { id: 'imgedit', label: '图生图' },
  { id: 'repaint', label: '重绘' },
  { id: 'remake', label: '人物替换' },
  { id: 'scene', label: '场景替换' },
  { id: 'upscale', label: '超分' },
]
const MODEL_PAGE_LABELS = Object.fromEntries(MODEL_PAGES.map((item) => [item.id, item.label]))
const START_FUNCTIONS = [
  { id: 'fl', label: '首尾帧', pageId: 'fl', tab: 'fl' },
  { id: 'ref', label: '参考图', pageId: 'ref', tab: 'ref' },
  { id: 'image', label: '文生图', pageId: 'image', tab: 'image' },
  { id: 'imgedit', label: '图生图', pageId: 'imgedit', tab: 'imgedit' },
  { id: 'redraw', label: '重绘', pageId: 'repaint', tab: 'redraw' },
  { id: 'feature', label: '长视频', pageId: 'fl', tab: 'feature' },
  { id: 'remake', label: '人物替换', pageId: 'remake', tab: 'remake' },
  { id: 'scene', label: '场景替换', pageId: 'scene', tab: 'scene' },
  { id: 'upscale', label: '超分', pageId: 'upscale', tab: 'upscale' },
]
const FUNCTION_BY_ID = Object.fromEntries(START_FUNCTIONS.map((item) => [item.id, item]))
const FUNCTION_BY_TAB = Object.fromEntries(START_FUNCTIONS.map((item) => [item.tab, item]))
const TAB_HINTS = {
  fl: '支持仅首帧、仅尾帧、首尾都给，或纯文本生成。',
  ref: '放人物 / 场景 / 道具图或参考视频，走参考图管线。',
  image: '用 MiniMax-H3-Image 从文字生成图片；生成结果保存在输出目录的 image 文件夹。',
  imgedit: '用 MiniMax-H3-Image 按参考图改图；结果和文生图保存在同一个 image 文件夹。',
  redraw: '官方重绘：Ref2VA 单张底图 + 降噪；结果保存在同一个 image 文件夹。',
  feature: '长视频与首尾帧共用模型版本；这里切换会同时作用于两个页签。',
      remake: '用引导视频和参考图替换人物；钉帧可选，按步骤完成后提交。',
  scene: '用引导视频和目标帧替换场景或背景；按步骤完成后提交。',
  upscale: '支持 HTTP 独立超分（引擎运行时免停机）或 CLI 独占模式，支持 RelayVSR x2/x4 与 SeedVR2 3B/7B 及参数修饰符。',
  outputs: '播放、查看、删除和合并已经保存的视频。',
  images: '查看、打开文件夹和删除已经保存的图片。',
  history: '查看全部工作流的生成记录、耗时、模型参数、提示词与失败原因。',
  inspiration: '浏览 POSE & CHARACTER Atlas 角色卡、姿势/深度图、服装与人像，自由搭配或收藏并一键发送到各工作流。',
  logs: '查看引擎运行日志；启动或切换异常时先看这里。',
}
function engineSessionText(pages, engine) {
  const session = (engine && engine.session) || {}
  const sessionPage = session.pageId && pages ? pages[session.pageId] : null
  const label = (sessionPage && sessionPage.label)
    || MODEL_PAGE_LABELS[session.pageId] || session.pageId || ''
  return {
    session,
    label,
    versionName: session.versionName || '',
    text: session.versionName ? (label ? label + ' · ' : '') + session.versionName : '',
  }
}
function pageEngineMatch(pageId, pages, engine) {
  const page = pages && pages[pageId]
  if (!page) return null
  const summary = page.summary || {}
  const status = (engine && engine.status) || 'stopped'
  const sessionInfo = engineSessionText(pages, engine)
  const match = engineMatchState({
    session: sessionInfo.session,
    summary,
    status,
    pageId,
    activeVersionId: page.activeVersionId,
  })
  const pageLabel = page.label || MODEL_PAGE_LABELS[pageId] || pageId
  const versionName = summary.versionName || '未配置'
  return {
    pageId,
    page,
    summary,
    session: sessionInfo.session,
    sessionInfo,
    status,
    ready: match.ready,
    starting: status === 'starting',
    sameTarget: match.sameVersion,
    matches: match.matches,
    stale: match.stale,
    pageLabel,
    versionName,
    currentLabel: pageLabel + ' · ' + versionName,
    engineModel: sessionInfo.text,
  }
}
function pageModelNeedsConfig(page) {
  const summary = page && page.summary
  return Boolean(summary && (summary.visibleOk === false || summary.migrationPending))
}
const MODEL_VERSION_KINDS = {
  fl: [
    { id: 'pika', label: 'Pika H3' },
    { id: 'fasth3', label: 'FastH3 Omni' },
    { id: 'anyflow2', label: 'AnyFlow 2.0' },
    { id: 'lightx2v', label: 'LightX2V 8步' },
    { id: 'dwd', label: 'Pi-H3 1.5（DWD）' },
    { id: 'pih3', label: 'pi-H3 1.5（LoRA）' },
    { id: 'latent', label: '二采' },
    { id: 'standard', label: '其他 H3' },
  ],
  ref: [
    { id: 'pika', label: 'Pika H3' },
    { id: 'fasth3', label: 'FastH3 Omni' },
    { id: 'anyflow2', label: 'AnyFlow 2.0' },
    { id: 'latent', label: '二采' },
    { id: 'standard', label: '其他 H3' },
  ],
  image: [
    { id: 'image', label: 'H3-Image' },
    { id: 'ref2va', label: 'Ref2VA 静帧' },
    { id: 'ideogram4', label: 'Ideogram 4.6' },
  ],
  imgedit: [
    { id: 'image', label: 'H3-Image' },
    { id: 'ref2va', label: 'Ref2VA 静帧' },
    { id: 'ideogram4', label: 'Ideogram 4.6' },
  ],
  repaint: [
    { id: 'ref2va', label: 'Ref2VA' },
    { id: 'ideogram4', label: 'Ideogram 4.6' },
  ],
  remake: [{ id: 'standard', label: 'Viggle' }],
  scene: [{ id: 'standard', label: 'Viggle' }],
  upscale: [
    { id: 'relayvsr', label: 'RelayVSR' },
    { id: 'seedvr2', label: 'SeedVR2' },
  ],
}
const MODEL_ROLE_LABELS = {
  checkpoint: '大模型',
  textEncoder: '文本编码器',
  videoVae: '视频 VAE',
  audioVae: '音频 VAE',
  imageVae: '图片 VAE',
  dwdAdapter: 'DWD Adapter',
  latentUpscaler: '潜空间放大器',
  platoKey: 'Plato Key',
  controlnet: 'ControlNet',
  upscaler: '超分模型',
  upscalerVae: '超分 VAE',
  lora: 'LoRA',
  pikaLora: 'Pika LoRA',
  anyflowLora: 'AnyFlow 2.0 LoRA',
  lightx2vLora: 'LightX2V 8步 LoRA',
  pih3Lora: 'pi-H3 Overlay LoRA',
}
const MODEL_ROLE_LABELS_EN = {
  checkpoint: 'Main model',
  textEncoder: 'Text encoder',
  videoVae: 'Video VAE',
  audioVae: 'Audio VAE',
  imageVae: 'Image VAE',
  dwdAdapter: 'DWD Adapter',
  latentUpscaler: 'Latent upscaler',
  platoKey: 'Plato Key',
  controlnet: 'ControlNet',
  upscaler: 'Upscaling model',
  upscalerVae: 'Upscale VAE',
  lora: 'LoRA',
  pikaLora: 'Pika LoRA',
  anyflowLora: 'AnyFlow 2.0 LoRA',
  lightx2vLora: 'LightX2V 8-step LoRA',
  pih3Lora: 'pi-H3 Overlay LoRA',
}
const MODEL_SAMPLERS = [
  '', 'euler', 'lcm', 'piflow', 'res_multistep', 'res_2s', 'er_sde',
  'dpmpp_2m', 'euler_ancestral', 'dpmpp_2m_sde', 'dpmpp_3m_sde',
]
function editorFileRoles(pageId, kind) {
  if (pageId === 'upscale') {
    return [
      { role: 'upscaler', required: true },
      { role: 'upscalerVae', required: true },
    ]
  }
  if (pageId === 'fl' && kind === 'dwd') {
    return [
      { role: 'checkpoint', required: true },
      { role: 'textEncoder', required: true },
      { role: 'audioVae', required: true },
      { role: 'dwdAdapter', required: true },
      { role: 'platoKey', required: false },
      { role: 'controlnet', required: false },
    ]
  }
  if ((pageId === 'fl' || pageId === 'ref') && kind === 'latent') {
    return [
      { role: 'checkpoint', required: true },
      { role: 'textEncoder', required: true },
      { role: 'videoVae', required: true },
      { role: 'audioVae', required: true },
      { role: 'latentUpscaler', required: false },
      { role: 'platoKey', required: false },
      { role: 'controlnet', required: false },
    ]
  }
  if ((pageId === 'imgedit' || pageId === 'repaint') && kind === 'ideogram4') {
    return [
      { role: 'checkpoint', required: true },
      { role: 'textEncoder', required: true },
      { role: 'imageVae', required: true },
    ]
  }
  if (pageId === 'image' && kind === 'ideogram4') {
    return [
      { role: 'checkpoint', required: true },
      { role: 'textEncoder', required: true },
      { role: 'imageVae', required: true },
    ]
  }
  if ((pageId === 'image' || pageId === 'imgedit') && kind === 'ref2va') {
    return [
      { role: 'checkpoint', required: true },
      { role: 'textEncoder', required: true },
      { role: 'videoVae', required: true },
      { role: 'imageVae', required: false },
      { role: 'platoKey', required: false },
    ]
  }
  if (pageId === 'image') {
    return [
      { role: 'checkpoint', required: true },
      { role: 'textEncoder', required: true },
      { role: 'imageVae', required: false },
      { role: 'platoKey', required: false },
    ]
  }
  if (pageId === 'imgedit' || pageId === 'repaint') {
    return [
      { role: 'checkpoint', required: true },
      { role: 'textEncoder', required: true },
      { role: 'imageVae', required: true },
      { role: 'videoVae', required: true },
      { role: 'platoKey', required: false },
    ]
  }
  if (pageId === 'fl' || pageId === 'ref') {
    return [
      { role: 'checkpoint', required: true },
      { role: 'textEncoder', required: true },
      { role: 'videoVae', required: true },
      { role: 'audioVae', required: true },
      { role: 'platoKey', required: false },
      { role: 'controlnet', required: false },
    ]
  }
  return [
    { role: 'checkpoint', required: true },
    { role: 'textEncoder', required: true },
    { role: 'videoVae', required: true },
    { role: 'audioVae', required: true },
    { role: 'platoKey', required: false },
  ]
}

const c = {
  base: 'var(--dsw-alias-bg-base)',
  layer1: 'var(--dsw-alias-bg-layer-1)',
  layer2: 'var(--dsw-alias-bg-layer-2)',
  border: 'var(--tw-border, var(--dsw-alias-border-l1))',
  borderStrong: 'var(--tw-border-strong, var(--dsw-alias-border-l2))',
  brand: 'var(--dsw-alias-brand-primary)',
  text: 'var(--dsw-alias-label-primary)',
  text2: 'var(--dsw-alias-label-secondary)',
  error: 'var(--dsw-alias-state-error-primary)',
  ok: 'var(--dsw-alias-state-success-primary)',
  warn: 'var(--dsw-alias-state-warn-primary)',
  idle: 'var(--dsw-alias-state-idle-primary)',
}
// The theme's layer-2 is nearly white and border-l1 is barely visible on a
// light background. Empty slots need a real surface and outline to read as
// drop targets instead of empty page space.
const EMPTY_SLOT_BG = 'color-mix(in srgb, ' + c.text2 + ' 7%, ' + c.layer2 + ')'
const EMPTY_SLOT_BORDER = 'color-mix(in srgb, ' + c.text2 + ' 48%, transparent)'
const SLOT_BUTTON_BORDER = 'color-mix(in srgb, ' + c.text2 + ' 38%, transparent)'
// Prompt toolbar actions share one neutral button surface; disabled states
// stay readable instead of becoming faint text.
const PROMPT_BUTTON_STYLE = {
  display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap',
  padding: '4px 12px', borderRadius: 10,
  border: '1px solid ' + SLOT_BUTTON_BORDER,
  background: c.layer2, color: c.text, fontSize: 12, fontWeight: 600,
  boxShadow: '0 1px 2px rgba(0,0,0,.14)',
  cursor: 'pointer',
}

const mono = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
const BOX = 180
const isVideoPath = (value) => /\.(mp4|mov|webm|mkv|avi|m4v|wmv|flv|ts)$/i.test(String(value || ''))
const REFERENCE_SLOT_KEYS = Array.from({ length: 16 }, (_, i) => 'ref' + (i + 1))
const AUDIO_SLOT_KEYS = Array.from({ length: 16 }, (_, i) => 'audio' + (i + 1))

// Keep the same numbering as Tela's reference presentation: pictures and
// videos are counted independently, video soundtracks take the first Audio
// labels, and standalone audio refs continue after them. `videoAudioMeta`
// comes from the Host's /clip-meta probe; null means it is still unknown.
function buildTelaReferenceLabels(shot, videoAudioMeta) {
  const audioInfo = videoAudioMeta || {}
  let pictures = 0
  let videos = 0
  let audios = 0
  const labels = {}
  const items = []
  for (let index = 0; index < REFERENCE_SLOT_KEYS.length; index += 1) {
    const key = REFERENCE_SLOT_KEYS[index]
    const file = shot[key]
    if (!file) continue
    const kind = isVideoPath(file) ? 'video' : 'image'
    let hasAudio = false
    if (kind === 'video') {
      videos += 1
      hasAudio = Object.prototype.hasOwnProperty.call(audioInfo, file) ? audioInfo[file] : null
    } else {
      pictures += 1
    }
    const tag = kind === 'video' ? '<Video ' + videos + '>' : '<Picture ' + pictures + '>'
    let audioTag = ''
    if (kind === 'video' && hasAudio === true) {
      audios += 1
      audioTag = '<Audio ' + audios + '>'
    }
    labels[key] = { kind, tag, audioTag, hasAudio, slotIndex: index + 1 }
    items.push({
      slot: key, slotIndex: index + 1, kind, path: file, tag, audioTag, hasAudio,
    })
  }
  const standaloneAudioCount = AUDIO_SLOT_KEYS.filter((key) => shot[key]).length
  for (let index = 0; index < AUDIO_SLOT_KEYS.length; index += 1) {
    const key = AUDIO_SLOT_KEYS[index]
    const file = shot[key]
    if (!file) continue
    audios += 1
    const tag = '<Audio ' + audios + '>'
    labels[key] = { kind: 'audio', tag, audioTag: tag, hasAudio: true, slotIndex: index + 1 }
    items.push({
      slot: key, slotIndex: index + 1, kind: 'audio', path: file, tag, audioTag: tag, hasAudio: true,
    })
  }
  const videoItems = items.filter((item) => item.kind === 'video')
  const guideVideo = videoItems[0] || null
  let forcedAllowed = false
  let forcedReason = ''
  if (!videoItems.length) {
    forcedReason = '没有参考视频'
  } else if (videoItems.length > 1) {
    forcedReason = '有多个参考视频；Tela 会改用生成音频'
  } else if (guideVideo.hasAudio === null) {
    forcedReason = '正在检测参考视频有没有声音'
  } else if (guideVideo.hasAudio !== true) {
    forcedReason = '参考视频没有声音'
  } else if (standaloneAudioCount > 0) {
    forcedReason = '同时添加了额外音频'
  } else {
    forcedAllowed = true
  }
  return {
    labels, items,
    counts: {
      pictures, videos, videoHasAudio: videoItems.filter((item) => item.hasAudio === true).length,
      standaloneAudios: standaloneAudioCount, audios,
    },
    forcedAllowed, forcedReason,
    autoAudioMode: forcedAllowed ? 'forced' : 'generate',
  }
}
const pathName = (value) => String(value || '').split(/[\\/]/).pop()
const replaceDwdStepPath = (value, step) => {
  const raw = String(value || '')
  const slash = Math.max(raw.lastIndexOf('\\'), raw.lastIndexOf('/'))
  const dir = raw.slice(0, slash + 1)
  const base = raw.slice(slash + 1)
  if (!/(\d+)[\s_-]*step/i.test(base)) return ''
  const nextBase = base.replace(/(\d+)([\s_-]*step)/i,
    (_, _number, suffix) => String(step) + suffix)
  return nextBase === base ? '' : dir + nextBase
}
const formatElapsed = (seconds, lang = 'zh') => {
  const value = Number(seconds)
  if (!Number.isFinite(value) || value < 0) return ''
  const en = lang === 'en'
  if (value < 60) {
    const rounded = value >= 10 || Number.isInteger(value) ? Math.round(value) : Number(value.toFixed(1))
    return en ? rounded + 's' : rounded + '秒'
  }
  const total = Math.round(value)
  const hours = Math.floor(total / 3600)
  const mins = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hours > 0) {
    return en
      ? hours + 'h ' + String(mins).padStart(2, '0') + 'm'
      : hours + '时' + String(mins).padStart(2, '0') + '分'
  }
  return en
    ? mins + 'm ' + String(secs).padStart(2, '0') + 's'
    : mins + '分' + String(secs).padStart(2, '0') + '秒'
}

const formatShortTime = (ms, lang = 'zh') => {
  const num = Number(ms)
  if (!Number.isFinite(num) || num <= 0) return ''
  try {
    return new Date(num).toLocaleString(lang === 'en' ? 'en-US' : 'zh-CN', {
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    })
  } catch {
    return ''
  }
}

const formatFullTime = (ms, lang = 'zh') => {
  const num = Number(ms)
  if (!Number.isFinite(num) || num <= 0) return ''
  try {
    return new Date(num).toLocaleString(lang === 'en' ? 'en-US' : 'zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    })
  } catch {
    return ''
  }
}

const shortStamp = () => {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes())
}
const defaultNamePrefix = (kind) => {
  const en = uiLang === 'en'
  if (kind === 'fl') return en ? 'first-last-frame-' : '首尾帧-'
  if (kind === 'ref') return en ? 'reference-' : '参考图-'
  if (kind === 'image') return en ? 'text-to-image-' : '文生图-'
  if (kind === 'imgedit') return en ? 'image-to-image-' : '图生图-'
  if (kind === 'redraw') return en ? 'redraw-' : '重绘-'
  if (kind === 'remake') return en ? 'person-replacement-' : '人物替换-'
  if (kind === 'scene') return en ? 'scene-replacement-' : '场景替换-'
  if (kind === 'long') return en ? 'long-video-' : '长视频-'
  if (kind === 'lastFrame') return en ? 'last-frame-' : '尾帧-'
  return ''
}

function setClientCtx(next) {
  clientCtx = next
}
function getClientCtx() {
  return clientCtx
}

// Floating dropdown menus render in .tw-shell's overlay layer (direct
// sibling of the scrolled .tw-panel-root), escaping .tw-nav-scroll's mask
// stacking context, overflow clipping, and any DSH host transform trap.
const ShellMenuContext = React.createContext(null)
function computeShellMenuPos(triggerEl, shellEl, opts) {
  const rect = triggerEl.getBoundingClientRect()
  const shell = shellEl ? shellEl.getBoundingClientRect() : {
    top: 0, left: 0, right: window.innerWidth, bottom: window.innerHeight,
    width: window.innerWidth, height: window.innerHeight,
  }
  const margin = 8
  const gap = 6
  const maxWidth = opts && opts.maxWidth ? opts.maxWidth : 300
  const minWidth = opts && opts.minWidth ? opts.minWidth : 170
  const align = opts && opts.align === 'right' ? 'right' : 'left'
  const minFlip = opts && opts.minFlip ? opts.minFlip : 180
  const width = Math.min(
    Math.max(120, shell.width - margin * 2),
    Math.max(minWidth, Math.min(maxWidth, shell.width - margin * 2)),
  )
  const relLeft = rect.left - shell.left
  const relRight = rect.right - shell.left
  const relTop = rect.top - shell.top
  const relBottom = rect.bottom - shell.top
  const desiredLeft = align === 'right' ? relRight - width : relLeft
  const left = Math.min(Math.max(desiredLeft, margin), Math.max(margin, shell.width - width - margin))
  const below = Math.max(0, shell.height - relBottom - gap - margin)
  const above = Math.max(0, relTop - gap - margin)
  const openUp = below < minFlip && above > below
  const maxHeight = Math.max(100, Math.min(opts && opts.maxHeight ? opts.maxHeight : 520, (openUp ? above : below) - 8))
  return {
    width, left, openUp, maxHeight, paneHeight: maxHeight,
    top: openUp ? 'auto' : Math.min(Math.max(margin, relBottom + gap), Math.max(margin, shell.height - margin - 40)),
    bottom: openUp ? Math.min(Math.max(margin, shell.height - relTop + gap), Math.max(margin, shell.height - margin - 40)) : 'auto',
  }
}
let shotCounter = 0
// Stable across reloads: the id is persisted with the draft and sent to the
// Host, so a clip keeps its task list after a refresh.
const freshShotId = () => 's' + (++shotCounter) + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
  const emptySlotMap = (keys) => Object.fromEntries(keys.map((k) => [k, '']))
  const newShot = (audio = 'auto') => ({
  id: freshShotId(), name: '', first: '', last: '', prompt: '', seconds: 15, seed: '-1',
  ratio: AUTO_ASPECT, mp: 1, audio, manual: false, sizeText: '', framesText: '',
  latentSplit: '4+2', latentScale: '2', pins: '', refMods: {},
  control: '', controlnetStrength: '', controlnetStart: '', controlnetEnd: '', refmodItems: [], dialItems: [],
  audioWindowStart: '', audioWindowEnd: '', canvas: '', mask: '', maskInvert: false, maskGrow: '', maskFeather: '',
  denoise: '', diffDiffusion: '', facefix: false, dub: '', extendItems: [],
  ...emptySlotMap(REFERENCE_SLOT_KEYS),
  ...emptySlotMap(AUDIO_SLOT_KEYS),
  })
// A restored draft keeps its contents but never its ids: those must stay unique
// against the shots added after the reload.
const reviveShot = (shot) => Object.assign(
  {
    pins: '',
    refMods: {},
    control: '', controlnetStrength: '', controlnetStart: '', controlnetEnd: '', refmodItems: [], dialItems: [],
    audioWindowStart: '', audioWindowEnd: '', canvas: '', mask: '', maskInvert: false, maskGrow: '', maskFeather: '',
    denoise: '', diffDiffusion: '', facefix: false, dub: '', extendItems: [],
    ...emptySlotMap(REFERENCE_SLOT_KEYS),
    ...emptySlotMap(AUDIO_SLOT_KEYS),
  },
  shot,
  { id: shot && shot.id ? shot.id : freshShotId() },
)
// Long video has its own segment list; it no longer borrows the 首尾帧 queue.
const newLongSegment = (seconds) => ({
  id: freshShotId(), prompt: '', seconds: seconds === undefined ? 5 : seconds,
})
const freshLongForm = () => ({
  name: '', idea: '', master: '', first: '', ratio: AUTO_ASPECT, mp: 1, audio: 'generate',
  execMode: 'concat', nativePage: 'fl', windowFrames: 124, windowOverlap: 0,
  windowBlend: 'auto', windowRope: 'local', windowSeconds: 30, shotsChain: true,
  segments: [newLongSegment(5), newLongSegment(5)],
  mode: 'auto', plan: null, planMode: '',
})
// Split "片段1：... 片段2：..." (also tolerates 片段 1 / 第1段 / markdown
// headings and bold labels) into individual H3 prompts.
const parseLongSegments = (input) => {
  const text = String(input || '').replace(/\r\n/g, '\n').replace(/^```[^\n]*$/gm, '')
  const marker = /(?:^|\n)[ \t]*(?:#{1,6}[ \t]*)?(?:\*\*)?[ \t]*(?:片段|第)[ \t]*([0-9]+|[一二三四五六七八九十]+)?[ \t]*(?:段)?[ \t]*(?:\*\*)?[ \t]*(?:[：:]|、|\.|—|-)?[ \t]*(?:\*\*)?[ \t]*/g
  const found = []
  let match
  while ((match = marker.exec(text)) !== null) {
    const label = String(match[1] || '')
    // Only numeric or short Chinese ordinal labels; a story line starting
    // with 第... would be too long to look like a label.
    if (!/^([0-9]+|[一二三四五六七八九十]+)$/.test(label)) continue
    found.push({ start: match.index, end: marker.lastIndex, index: match.index })
  }
  const parts = []
  for (let i = 0; i < found.length; i += 1) {
    const bodyStart = found[i].end
    const bodyEnd = i + 1 < found.length ? found[i + 1].index : text.length
    const body = text.slice(bodyStart, bodyEnd)
      .replace(/^\s*(?:```[^\n]*)?\s*/, '')
      .replace(/\s*```\s*$/, '')
      .trim()
    if (body) parts.push(body)
  }
  return parts
}
const FPS = 24
const RATIOS = [['9:16', [9, 16]], ['16:9', [16, 9]], ['1:1', [1, 1]], ['4:3', [4, 3]], ['3:4', [3, 4]], ['21:9', [21, 9]], ['3:2', [3, 2]], ['2:3', [2, 3]]]
const RATIO_MAP = Object.fromEntries(RATIOS)

// Verbatim port of ComfyUI's own ResolutionSelector
// (comfy_extras/nodes_resolution.py). Two details that matter:
//   - the area unit is 1024*1024, not 1e6
//   - each axis is snapped to its own multiple; tela needs 32, ComfyUI's
//     default is 8, which is why the same "0.92 MP" gives 736x1312 here.
function solveSize(parts, megapixels) {
  const wr = parts[0]
  const hr = parts[1]
  const mp = Math.max(0.1, Math.min(16, Number(megapixels) || 1))
  const scale = Math.sqrt((mp * 1024 * 1024) / (wr * hr))
  const w = Math.max(32, Math.round((wr * scale) / 32) * 32)
  const h = Math.max(32, Math.round((hr * scale) / 32) * 32)
  return { w, h }
}

// Frame count must satisfy 17n+5; seconds is what a human actually thinks in.
function snapFrameCount(value) {
  const target = Math.max(5, Math.round(Number(value) || 0))
  const n = Math.max(0, Math.round((target - 5) / 17))
  return 17 * n + 5
}
function framesForSeconds(seconds) {
  const target = Math.max(5, Math.round((Number(seconds) || 15) * FPS))
  return snapFrameCount(target)
}

  function normalizeSize(text) {
    const raw = String(text || '').replace(/[×✕✖＊*]/g, 'x').replace(/\s+/g, '')
    return /^\d+x\d+$/i.test(raw) ? raw.toLowerCase() : ''
  }
  function latentScaleNumber(value) {
    const n = Number(value)
    if (!Number.isFinite(n)) return 2
    return Math.min(4, Math.max(1, n))
  }
  function parseLatentSplitValue(value) {
    const match = /^(\d+)\+(\d+)$/.exec(String(value || '').trim())
    if (!match) return null
    const s1 = Number(match[1])
    const s2 = Number(match[2])
    if (!Number.isInteger(s1) || !Number.isInteger(s2) || s1 < 1 || s2 < 1) return null
    return { s1, s2 }
  }
  function latentDefaultSplitValue(total) {
    if (!Number.isInteger(total) || total < 2) return ''
    const s2 = Math.max(1, Math.floor(total / 3))
    return (total - s2) + '+' + s2
  }
  function latentSplitOptionsFor(total) {
    if (!Number.isInteger(total) || total < 2) return []
    const out = []
    for (let s1 = 1; s1 < total; s1 += 1) out.push(s1 + '+' + (total - s1))
    return out
  }
  function resolveLatentSplit(total, value) {
    if (!Number.isInteger(total) || total < 2) return ''
    const pair = parseLatentSplitValue(value)
    if (pair && pair.s1 + pair.s2 === total) return pair.s1 + '+' + pair.s2
    return latentDefaultSplitValue(total)
  }
  function latentSplitLabel(value) {
    const pair = parseLatentSplitValue(value)
    return pair ? value + '（一采 ' + pair.s1 + ' 步 + 二采 ' + pair.s2 + ' 步）' : value
  }
  function latentHighSizeFor(lowSize, scale) {
    const match = /^(\d+)x(\d+)$/i.exec(String(lowSize || '').trim())
    if (!match) return ''
    const snap = (value) => Math.max(32, Math.round(value / 32) * 32)
    const factor = latentScaleNumber(scale)
    return snap(Number(match[1]) * factor) + 'x' + snap(Number(match[2]) * factor)
  }

async function call(method, url, body, options) {
  const timeoutMs = options && Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 0
  const controller = timeoutMs > 0 && typeof AbortController === 'function' ? new AbortController() : null
  let timer = null
  if (controller) {
    timer = setTimeout(() => controller.abort(), timeoutMs)
  }
  let res
  let payload
  try {
    res = await fetch(API + url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller ? controller.signal : undefined,
    })
    payload = await res.json().catch(() => ({}))
  } catch (rawError) {
    const error = new Error(describeRequestFailure(rawError, { lang: uiLang, timeoutMs }))
    if (rawError && rawError.name === 'AbortError') {
      error.code = 'REQUEST_TIMEOUT'
      if (timeoutMs > 0) error.timeoutMs = timeoutMs
    }
    throw error
  } finally {
    if (timer) clearTimeout(timer)
  }
  if (!res.ok) {
    const error = new Error(payload.error || ('HTTP ' + res.status))
    error.payload = payload
    error.status = res.status
    if (Array.isArray(payload.details) && payload.details.length) error.details = payload.details
    throw error
  }
  return payload
}

async function copyImageToClipboard(imagePath) {
  if (!imagePath) throw new Error('没有图片路径')
  if (!window.navigator || !window.navigator.clipboard
    || typeof window.navigator.clipboard.write !== 'function'
    || typeof window.ClipboardItem !== 'function') {
    throw new Error('当前环境不支持复制图片')
  }
  const response = await fetch(API + '/image?path=' + encodeURIComponent(imagePath))
  if (!response.ok) throw new Error('读取图片失败：HTTP ' + response.status)
  const blob = await response.blob()
  if (blob.type !== 'image/png') throw new Error('只能复制 PNG 图片')
  await window.navigator.clipboard.write([
    new window.ClipboardItem({ 'image/png': blob }),
  ])
}

// Upload with progress: `fetch` cannot report upload bytes, so videos (which
// can be hundreds of MB) use XHR and drive a progress bar.
function uploadWithProgress(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', API + '/upload?name=' + encodeURIComponent(file.name))
    if (xhr.upload) {
      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable || !onProgress) return
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)))
      }
    }
    xhr.onload = () => {
      let payload = {}
      try { payload = JSON.parse(xhr.responseText || '{}') } catch { payload = {} }
      if (xhr.status >= 200 && xhr.status < 300) resolve(payload)
      else reject(new Error(payload.error || ('上传失败 HTTP ' + xhr.status)))
    }
    xhr.onerror = () => reject(new Error('上传失败：网络错误'))
    xhr.ontimeout = () => reject(new Error('上传超时'))
    xhr.send(file)
  })
}

export {
  PROMPT_PREF_KEY,
  PROMPT_GROUP_IDS,
  PROMPT_GROUP_LABELS,
  PROMPT_DEFAULT_IDS,
  PROMPT_DEFAULT_NAME,
  PROMPT_FIXED_REQUIREMENTS,
  PROMPT_PLUGIN_REQUIREMENTS,
  defaultPromptPrefs,
  loadPromptPrefs,
  fallbackPromptProfiles,
  PROMPT_TAB_GROUP,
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
  newImageTemplateId,
  sanitizeImageTemplates,
  readImagePromptSettings,
  buildImageExpandInput,
  normalizeRefSlots,
  TAB_KEY,
  WORKBENCH_TAB_ID,
  WORKBENCH_KIND,
  setClientCtx,
  getClientCtx,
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
  MODEL_ROLE_LABELS_EN,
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
  formatElapsed,
  formatShortTime,
  formatFullTime,
  defaultNamePrefix,
  ShellMenuContext,
  computeShellMenuPos,
  freshShotId,
  newShot,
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
  PROMPT_REQUEST_TIMEOUT_MS,
  REMAKE_PROMPT_TIMEOUT_MS,
  buildPromptFeedback,
  describeRequestFailure,
  formatPromptError,
}
