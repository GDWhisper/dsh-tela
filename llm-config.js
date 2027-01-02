// Pure helpers for Creative Studio's independent LLM configuration and DSH host
// `llm-pi-ai` provider reuse. No secrets are ever persisted in
// studio-workbench.json; API keys go strictly through DSH's `credentials` service.

export const DEFAULT_PI_AI_NS = 'llm-pi-ai'

export const SUPPORTED_PI_AI_PROTOCOLS = Object.freeze([
  'openai-completions',
  'openai-responses',
  'anthropic-messages',
  'google-generative-ai',
])

export const ROUTE_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
export const CREDENTIAL_REF_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/
const LEGAL_API_KEY = /^[\x21-\x7E]+$/

export function deriveKeyRef(route) {
  return `${String(route || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`
}

export function isValidHttpUrl(value) {
  const raw = String(value || '').trim()
  if (!raw) return false
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    if (parsed.username || parsed.password) return false
    if (parsed.search || parsed.hash) return false
    return Boolean(parsed.hostname)
  } catch {
    return false
  }
}

export function normalizeApiKeyInput(raw) {
  const value = String(raw || '').trim()
  if (!value) return { ok: true, value: '' }
  if (!LEGAL_API_KEY.test(value)) {
    return {
      ok: false,
      error: 'API Key 包含非法字符（仅支持可见 ASCII 字符，不能含空格或换行）',
    }
  }
  return { ok: true, value }
}

export function suggestRouteId(source) {
  const raw = String(source || '').trim()
  if (!raw) return ''
  let candidate = raw
  if (/^https?:\/\//i.test(raw)) {
    try {
      const host = new URL(raw).hostname.toLowerCase()
      candidate = host.replace(/^api\./, '').replace(/\.(com|cn|io|ai|net|org|dev|app|co|local)$/i, '')
    } catch {
      candidate = raw
    }
  }
  let slug = candidate
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
  if (!slug) return ''
  if (!/^[a-z]/.test(slug)) slug = 'custom-' + slug
  return slug.slice(0, 48).replace(/-+$/g, '')
}

export function normalizeLlmSelection(raw) {
  if (!raw || typeof raw !== 'object') {
    return { mode: 'default', provider: '', model: '' }
  }
  const mode = raw.mode === 'dsh' ? 'dsh' : (raw.mode === 'ntr' ? 'ntr' : 'default')
  const provider = String(raw.provider || '').trim()
  const model = String(raw.model || '').trim()
  const reasoningEffort = typeof raw.reasoningEffort === 'string' ? raw.reasoningEffort.trim() : ''
  if (mode === 'ntr') {
    if (!provider) return { mode: 'default', provider: '', model: '' }
    return reasoningEffort
      ? { mode: 'ntr', provider, model, reasoningEffort }
      : { mode: 'ntr', provider, model }
  }
  if (mode !== 'dsh' || !provider || !model) {
    return { mode: 'default', provider: '', model: '' }
  }
  return reasoningEffort
    ? { mode: 'dsh', provider, model, reasoningEffort }
    : { mode: 'dsh', provider, model }
}

export function pickPiAiSettingsNs(configurableProviders, descriptors) {
  const descList = Array.isArray(descriptors) ? descriptors : []
  const byNs = new Map(descList.map((entry) => [entry && entry.ns, entry]).filter(([ns]) => Boolean(ns)))
  if (byNs.has(DEFAULT_PI_AI_NS)) return DEFAULT_PI_AI_NS
  const entries = Array.isArray(configurableProviders) ? configurableProviders : []
  for (const entry of entries) {
    if (entry && entry.settingsNs && byNs.has(entry.settingsNs)) {
      const desc = byNs.get(entry.settingsNs)
      const props = desc && desc.schema && desc.schema.dict ? desc.schema.dict : null
      if (!props || Object.prototype.hasOwnProperty.call(props, 'providers')) {
        return entry.settingsNs
      }
    }
  }
  for (const desc of descList) {
    if (desc && typeof desc.ns === 'string' && desc.ns.includes('pi-ai')) {
      return desc.ns
    }
  }
  return DEFAULT_PI_AI_NS
}

function parseOptionalPositiveInt(value, fieldLabel, index) {
  if (value === undefined || value === null) return { ok: true, value: undefined }
  if (typeof value === 'string' && value.trim() === '') return { ok: true, value: undefined }
  const num = Number(value)
  if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) {
    return { ok: false, error: `第 ${index + 1} 个模型的 ${fieldLabel} 必须是正整数` }
  }
  return { ok: true, value: num }
}

export function normalizeModelDraftList(rawModels, existingModels = []) {
  const list = Array.isArray(rawModels) ? rawModels : []
  const existingById = new Map()
  for (const item of Array.isArray(existingModels) ? existingModels : []) {
    if (item && typeof item.id === 'string' && item.id.trim()) {
      existingById.set(item.id.trim(), item)
    }
  }
  const seen = new Set()
  const normalized = []
  for (let index = 0; index < list.length; index += 1) {
    const item = list[index]
    const id = String(item && item.id || '').trim()
    if (!id) {
      return { ok: false, error: `第 ${index + 1} 个模型缺少模型 ID` }
    }
    if (seen.has(id)) {
      return { ok: false, error: `模型 ID 重复：${id}` }
    }
    seen.add(id)
    const prev = existingById.get(id)
    const entry = prev && typeof prev === 'object' ? structuredClone(prev) : {}
    entry.id = id
    const name = String(item && item.name || '').trim()
    if (name && name !== id) entry.name = name
    else delete entry.name
    const vision = Boolean(
      item && (item.vision === true || (Array.isArray(item.input) && item.input.includes('image'))),
    )
    entry.input = vision ? ['text', 'image'] : ['text']

    const ctxCheck = parseOptionalPositiveInt(item && item.contextWindow, 'contextWindow', index)
    if (!ctxCheck.ok) return ctxCheck
    if (ctxCheck.value !== undefined) entry.contextWindow = ctxCheck.value
    else delete entry.contextWindow

    const maxCheck = parseOptionalPositiveInt(item && item.maxTokens, 'maxTokens', index)
    if (!maxCheck.ok) return maxCheck
    if (maxCheck.value !== undefined) entry.maxTokens = maxCheck.value
    else delete entry.maxTokens

    normalized.push(entry)
  }
  if (!normalized.length) {
    return { ok: false, error: '至少需要填写 1 个模型 ID' }
  }
  return { ok: true, models: normalized }
}

export function validateCustomProviderInput(raw, options = {}) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const editing = Boolean(options.editing)
  const existingProfile = options.existingProfile && typeof options.existingProfile === 'object'
    ? options.existingProfile
    : null
  const takenRoutes = new Set(Array.isArray(options.takenRoutes) ? options.takenRoutes : [])
  const catalogRoutes = new Set(Array.isArray(options.catalogRoutes) ? options.catalogRoutes : [])

  const route = String(input.route || '').trim()
  if (!route) {
    return { ok: false, error: '请填写提供方 ID（仅小写字母、数字和连字符，以字母开头）' }
  }
  if (!ROUTE_PATTERN.test(route)) {
    return {
      ok: false,
      error: `提供方 ID「${route}」格式无效：须以小写字母开头，仅含小写字母、数字和单个连字符`,
    }
  }
  if (!editing && (takenRoutes.has(route) || catalogRoutes.has(route))) {
    return {
      ok: false,
      error: catalogRoutes.has(route)
        ? `提供方 ID「${route}」与 DSH 内置目录提供方重名，请换一个自定义 ID`
        : `提供方 ID「${route}」已存在，请换一个 ID 或改为编辑已有提供方`,
    }
  }
  if (editing && existingProfile && existingProfile.modelOverrides && typeof existingProfile.modelOverrides === 'object') {
    return {
      ok: false,
      error: `提供方「${route}」使用了 DSH 高级字段 modelOverrides，请前往 DSH 官方「设置 → 模型」编辑`,
    }
  }

  const displayName = String(input.displayName || '').trim()
  const api = String(input.api || 'openai-completions').trim() || 'openai-completions'
  if (!SUPPORTED_PI_AI_PROTOCOLS.includes(api)) {
    return { ok: false, error: `不支持的协议：${api}` }
  }

  const baseURL = String(input.baseURL || '').trim().replace(/\/+$/, '')
  if (!baseURL || !isValidHttpUrl(baseURL)) {
    return { ok: false, error: '请填写有效的接口地址（http:// 或 https://，不含查询参数或用户名密码）' }
  }

  const keyCheck = normalizeApiKeyInput(input.apiKey)
  if (!keyCheck.ok) {
    return { ok: false, error: keyCheck.error }
  }
  const clearKey = Boolean(input.clearKey) && !keyCheck.value

  const existingModels = editing && existingProfile && Array.isArray(existingProfile.models)
    ? existingProfile.models
    : []
  const modelsCheck = normalizeModelDraftList(input.models, existingModels)
  if (!modelsCheck.ok) {
    return { ok: false, error: modelsCheck.error }
  }

  let existingKeyEnv = ''
  if (existingProfile && existingProfile.apiKeyEnv !== undefined && existingProfile.apiKeyEnv !== '') {
    if (typeof existingProfile.apiKeyEnv !== 'string' || !CREDENTIAL_REF_PATTERN.test(existingProfile.apiKeyEnv)) {
      return { ok: false, error: `已有凭据引用名「${String(existingProfile.apiKeyEnv)}」无效，请在 DSH 官方配置中修正` }
    }
    existingKeyEnv = existingProfile.apiKeyEnv
  }

  let apiKeyEnv = ''
  if (keyCheck.value) {
    apiKeyEnv = existingKeyEnv || deriveKeyRef(route)
  } else if (editing && existingKeyEnv && !clearKey) {
    apiKeyEnv = existingKeyEnv
  }
  if (apiKeyEnv && !CREDENTIAL_REF_PATTERN.test(apiKeyEnv)) {
    return { ok: false, error: `凭据引用名「${apiKeyEnv}」无效` }
  }

  // Clone only from the user override profile (never `descriptor.value`) so
  // schema defaults and evaluated expressions are never frozen into YAML.
  const profile = editing && existingProfile ? structuredClone(existingProfile) : {}
  const prevApi = typeof existingProfile?.api === 'string' ? existingProfile.api : ''
  if (editing && prevApi && prevApi !== api && profile.compat) {
    // Route-level compat switches are protocol-specific; drop them on protocol change.
    delete profile.compat
  }
  if (displayName) profile.displayName = displayName
  else delete profile.displayName
  profile.api = api
  profile.baseURL = baseURL
  profile.models = modelsCheck.models
  if (apiKeyEnv) profile.apiKeyEnv = apiKeyEnv
  else delete profile.apiKeyEnv

  return {
    ok: true,
    route,
    profile,
    apiKey: keyCheck.value,
    apiKeyEnv,
    clearKey,
    previousKeyEnv: existingKeyEnv,
  }
}

export function extractPiAiProviders(descriptor, options = {}) {
  const catalogRoutes = new Set(Array.isArray(options.catalogRoutes) ? options.catalogRoutes : [])
  const valueProviders = descriptor && descriptor.value && descriptor.value.providers
    && typeof descriptor.value.providers === 'object'
    ? descriptor.value.providers
    : {}
  const userProviders = descriptor && descriptor.user && descriptor.user.providers
    && typeof descriptor.user.providers === 'object'
    ? descriptor.user.providers
    : {}
  const keys = new Set([...Object.keys(valueProviders), ...Object.keys(userProviders)])
  const out = []
  for (const route of keys) {
    const raw = Object.prototype.hasOwnProperty.call(valueProviders, route)
      ? valueProviders[route]
      : userProviders[route]
    if (!raw || typeof raw !== 'object') continue
    const userOwned = Object.prototype.hasOwnProperty.call(userProviders, route)
    const userRaw = userOwned ? userProviders[route] : null
    const isCatalog = catalogRoutes.has(route)
    const hasModelOverrides = Boolean(
      (userRaw && typeof userRaw === 'object' && userRaw.modelOverrides)
      || raw.modelOverrides,
    )
    const isCustom = Boolean((userRaw && (userRaw.baseURL || userRaw.api)) || (!isCatalog && (raw.baseURL || raw.api)))
    const models = Array.isArray(raw.models)
      ? raw.models
        .filter((m) => m && typeof m.id === 'string' && m.id.trim())
        .map((m) => {
          const input = Array.isArray(m.input) ? m.input.filter((x) => x === 'text' || x === 'image') : []
          const entry = {
            id: m.id.trim(),
            name: typeof m.name === 'string' && m.name.trim() ? m.name.trim() : m.id.trim(),
            vision: input.includes('image'),
            input: input.length ? input : ['text'],
          }
          if (Number.isInteger(m.contextWindow) && m.contextWindow > 0) entry.contextWindow = m.contextWindow
          if (Number.isInteger(m.maxTokens) && m.maxTokens > 0) entry.maxTokens = m.maxTokens
          return entry
        })
      : []
    out.push({
      route,
      displayName: typeof raw.displayName === 'string' && raw.displayName.trim() ? raw.displayName.trim() : route,
      api: typeof raw.api === 'string' ? raw.api : '',
      baseURL: typeof raw.baseURL === 'string' ? raw.baseURL : '',
      apiKeyEnv: typeof raw.apiKeyEnv === 'string' ? raw.apiKeyEnv : '',
      models,
      userOwned,
      isCatalog,
      hasModelOverrides,
      isCustom,
      editable: userOwned && isCustom && !hasModelOverrides,
      deletable: userOwned && !isCatalog,
    })
  }
  return out
}

export function isModelVisionCapable(info) {
  return Boolean(info && Array.isArray(info.inputModalities) && info.inputModalities.includes('image'))
}

export function isRefUsedByOtherProvider(providers, targetRoute, refName) {
  if (!refName) return false
  for (const entry of Array.isArray(providers) ? providers : []) {
    if (!entry || entry.route === targetRoute) continue
    if (entry.apiKeyEnv === refName) return true
  }
  return false
}
