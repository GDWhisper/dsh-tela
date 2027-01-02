// DSH host LLM bridge, pi-ai configuration snapshot builder, and long-video LLM orchestration.
import { existsSync, promises as fsp } from 'node:fs'
import path from 'node:path'
import {
  DEFAULT_PI_AI_NS,
  SUPPORTED_PI_AI_PROTOCOLS,
  extractPiAiProviders,
  isModelVisionCapable,
  normalizeLlmSelection,
  pickPiAiSettingsNs,
} from '../../llm-config.js'
import {
  parseLongVideoJson,
  readLongVideoSkills,
  longPlanSystem,
  validateLongVideoPlan,
  longSegmentSystem,
  validateLongVideoSegment,
  renderLongVideoSegment,
  sanitizeLongVideoStyleExtra,
} from '../../longfilm-harness.js'
import {
  promptLanguageRule,
  promptOfficialRules,
  promptShotRules,
  promptDialogueRule,
  promptSpatialRelationshipRules,
  promptAdditionalRules,
} from './prompt-profiles.js'

export const LONG_VIDEO_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp'])
export const PROMPT_STREAM_TIMEOUT_MS = 120_000

export function emptyPromptOutputMessage(finishKind, lang = 'zh') {
  const en = lang === 'en'
  if (finishKind === 'max-tokens') {
    return en
      ? 'The model hit the max-tokens limit before returning prompt text. Try shortening your input or switching models.'
      : '模型达到最大输出长度限制，未返回有效提示词；请精简输入或切换模型后重试'
  }
  if (finishKind === 'content-filter') {
    return en
      ? 'The model blocked the response due to content filtering.'
      : '模型因内容过滤未返回结果，请调整提示词后重试'
  }
  return en
    ? 'The model returned no content. Check LLM Settings or try again.'
    : '模型没有返回内容，请检查「LLM 设置」中的模型状态后重试'
}

export async function consumeModelStream(stream, { timeoutMs = PROMPT_STREAM_TIMEOUT_MS, lang = 'zh' } = {}) {
  const en = lang === 'en'
  const iterator = stream && typeof stream[Symbol.asyncIterator] === 'function'
    ? stream[Symbol.asyncIterator]()
    : null
  if (!iterator) {
    throw Object.assign(new Error(en ? 'The model stream is unavailable.' : '模型流不可用'), { status: 502 })
  }
  let output = ''
  let finishReason = null
  let usage = null
  const deadline = timeoutMs > 0 ? Date.now() + timeoutMs : 0
  let timer = null
  try {
    while (true) {
      let step
      if (deadline > 0) {
        const remaining = deadline - Date.now()
        if (remaining <= 0) {
          const secs = Math.max(1, Math.round(timeoutMs / 1000))
          throw Object.assign(
            new Error(en
              ? `The model timed out (over ${secs} s). Check the model service or network in LLM Settings.`
              : `模型响应超时（超过 ${secs} 秒），请检查「LLM 设置」中的模型服务或网络`),
            { status: 504, code: 'MODEL_TIMEOUT' },
          )
        }
        step = await Promise.race([
          iterator.next(),
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              const secs = Math.max(1, Math.round(timeoutMs / 1000))
              reject(Object.assign(
                new Error(en
                  ? `The model timed out (over ${secs} s). Check the model service or network in LLM Settings.`
                  : `模型响应超时（超过 ${secs} 秒），请检查「LLM 设置」中的模型服务或网络`),
                { status: 504, code: 'MODEL_TIMEOUT' },
              ))
            }, remaining)
          }),
        ])
        if (timer) {
          clearTimeout(timer)
          timer = null
        }
      } else {
        step = await iterator.next()
      }
      if (!step || step.done) break
      const chunk = step.value
      if (!chunk || typeof chunk !== 'object') continue
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') output += chunk.text
      if (chunk.type === 'usage') usage = chunk.usage || usage
      if (chunk.type === 'finish') {
        finishReason = chunk.reason || null
        const finishKind = finishReason && finishReason.kind ? finishReason.kind : ''
        if (finishKind === 'error' || finishKind === 'aborted') {
          const failureMsg = (finishReason.failure && finishReason.failure.message)
            || (en ? 'Model call failed' : '模型调用失败')
          throw Object.assign(new Error(failureMsg), { status: 502 })
        }
        if (typeof iterator.return === 'function') {
          Promise.resolve().then(() => iterator.return()).catch(() => undefined)
        }
        break
      }
    }
  } catch (error) {
    if (typeof iterator.return === 'function') {
      Promise.resolve().then(() => iterator.return()).catch(() => undefined)
    }
    throw error
  } finally {
    if (timer) clearTimeout(timer)
  }
  const finishKind = finishReason && finishReason.kind ? finishReason.kind : ''
  return { output, finishKind, finishReason, usage }
}

export function createLlmBridge({ readConfig, diag, llmLog }) {
  function recordLlm(entry) {
    try {
      if (typeof llmLog === 'function') llmLog(entry)
    } catch { /* logging never breaks a model call */ }
  }

  function contentParts(content) {
    if (typeof content === 'string') return { text: content, images: 0 }
    if (!Array.isArray(content)) return { text: '', images: 0 }
    const texts = []
    let images = 0
    for (const part of content) {
      if (!part || typeof part !== 'object') continue
      if (part.type === 'text' && typeof part.text === 'string') texts.push(part.text)
      else if (part.type === 'image') images += 1
    }
    return { text: texts.join('\n\n'), images }
  }
  // The model the panel will hand a prompt to, read fresh each time.
  function currentModel(host) {
    try {
      const owner = host && host.ctx ? host.ctx.get('agentDefaultModel') : undefined
      if (!owner) return null
      const selection = owner.currentSelection()
      if (!selection || !selection.provider || !selection.model) return null
      return { provider: selection.provider, model: selection.model }
    } catch {
      return null
    }
  }

  async function readLlmSelection() {
    const config = await readConfig()
    return normalizeLlmSelection(config && config.llm)
  }

  function readNtrLlm(host) {
    try {
      const svc = host && host.ctx ? host.ctx.get('ntrLlm') : undefined
      if (svc && typeof svc.listAgents === 'function' && typeof svc.stream === 'function') {
        return svc
      }
    } catch { /* optional plugin service */ }
    return undefined
  }

  function normalizeReasoningInfo(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.efforts)) return null
    const seen = new Set()
    const efforts = []
    for (const item of raw.efforts) {
      const id = item && typeof item.id === 'string' ? item.id.trim() : ''
      if (!id || seen.has(id)) continue
      seen.add(id)
      efforts.push({
        id,
        name: item && typeof item.name === 'string' && item.name.trim() ? item.name.trim() : id,
        description: item && typeof item.description === 'string' ? item.description : '',
      })
    }
    const defaultEffort = typeof raw.defaultEffort === 'string' && raw.defaultEffort.trim()
      ? raw.defaultEffort.trim()
      : ''
    const validDefault = defaultEffort && efforts.some((e) => e.id === defaultEffort) ? defaultEffort : ''
    return validDefault ? { efforts, defaultEffort: validDefault } : { efforts }
  }

  function resolveNtrModelReasoning(agent, modelId) {
    if (!agent) return null
    if (modelId) {
      const matched = Array.isArray(agent.models)
        ? agent.models.find((m) => m && m.id === modelId)
        : null
      return matched && matched.reasoning ? matched.reasoning : null
    }
    return agent.reasoning || null
  }

  function listNtrLlmAgents(host) {
    const svc = readNtrLlm(host)
    if (!svc) return []
    try {
      const list = svc.listAgents()
      if (!Array.isArray(list)) return []
      return list
        .filter((item) => item && typeof item.id === 'string' && item.id.trim())
        .map((item) => {
          const agentReasoning = normalizeReasoningInfo(item.reasoning)
          return {
            id: item.id.trim(),
            title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : item.id.trim(),
            models: Array.isArray(item.models)
              ? item.models
                .filter((m) => m && typeof m.id === 'string' && m.id.trim())
                .map((m) => {
                  const modelReasoning = normalizeReasoningInfo(m.reasoning)
                  const entry = {
                    id: m.id.trim(),
                    name: typeof m.name === 'string' && m.name.trim() ? m.name.trim() : m.id.trim(),
                    description: typeof m.description === 'string' ? m.description : '',
                  }
                  if (modelReasoning) entry.reasoning = modelReasoning
                  return entry
                })
              : [],
            ...(agentReasoning ? { reasoning: agentReasoning } : {}),
          }
        })
    } catch {
      return []
    }
  }

  function isSelectionBackendAvailable(host, selection) {
    if (!selection) return false
    if (selection.source === 'ntr') return Boolean(readNtrLlm(host))
    return Boolean(host && host.ctx ? host.ctx.get('llm') : undefined)
  }

  function streamActiveModel({ host, llm, selection, system, content, temperature, maxTokens, reasoningEffort }) {
    const effectiveEffort = String(reasoningEffort || (selection && selection.reasoningEffort) || '').trim()
    if (selection && selection.source === 'ntr') {
      const ntrLlm = readNtrLlm(host)
      if (!ntrLlm) {
        throw Object.assign(new Error('当前 DSH 中未检测到 dsh-ntr 的 ntrLlm 服务'), { status: 503 })
      }
      const parts = Array.isArray(content)
        ? content
        : (typeof content === 'string' && content ? [{ type: 'text', text: content }] : [])
      const req = {
        agentId: selection.provider,
        system,
        content: parts,
      }
      if (selection.model) req.model = selection.model
      if (effectiveEffort) req.reasoningEffort = effectiveEffort
      return ntrLlm.stream(req)
    }
    const streamOptions = {
      provider: selection.provider,
      model: selection.model,
      system,
      messages: [{ role: 'user', content }],
      temperature,
      maxTokens,
    }
    if (effectiveEffort) streamOptions.reasoningEffort = effectiveEffort
    return llm.stream(streamOptions)
  }

  async function resolveActiveLlmState(host) {
    const selected = await readLlmSelection()
    if (selected.mode === 'ntr') {
      const model = { provider: selected.provider, model: selected.model, source: 'ntr' }
      if (selected.reasoningEffort) model.reasoningEffort = selected.reasoningEffort
      return { model, llmConfig: selected }
    }
    if (selected.mode === 'dsh') {
      const model = { provider: selected.provider, model: selected.model, source: 'dsh' }
      if (selected.reasoningEffort) model.reasoningEffort = selected.reasoningEffort
      return { model, llmConfig: selected }
    }
    const fallback = currentModel(host)
    return {
      model: fallback ? { provider: fallback.provider, model: fallback.model, source: 'default' } : null,
      llmConfig: selected,
    }
  }

  async function resolveActiveLlm(host) {
    const state = await resolveActiveLlmState(host)
    return state.model
  }

  function trFor(lang, zh, en) {
    return lang === 'en' ? en : zh
  }

  function noModelMessage(selection, lang = 'zh') {
    if (selection && selection.source === 'ntr') {
      const label = selection.model ? `${selection.provider}/${selection.model}` : selection.provider
      return trFor(
        lang,
        `已选用的 NTR ACP 智能体（${label}）不可用，请确认 dsh-ntr 已启用或在「LLM 设置」中切换`,
        `The selected NTR ACP agent (${label}) is unavailable. Ensure dsh-ntr is enabled or switch it in LLM Settings.`,
      )
    }
    if (selection && selection.source === 'dsh') {
      return trFor(
        lang,
        `已配置的 LLM（${selection.provider}/${selection.model}）不可用，请在「LLM 设置」中检查或切换`,
        `The configured LLM (${selection.provider}/${selection.model}) is unavailable. Check or switch it in LLM Settings.`,
      )
    }
    return trFor(
      lang,
      '这个 DSH 里没有可用的对话模型，可在「LLM 设置」中指定或添加',
      'No DSH chat model is available. Pick or add one in LLM Settings.',
    )
  }

  function noVisionMessage(selection, lang = 'zh') {
    const label = selection ? `${selection.provider}/${selection.model}` : ''
    if (selection && selection.source === 'dsh') {
      return trFor(
        lang,
        `当前选用的 LLM（${label}）未声明支持读图；请在「LLM 设置」中切换支持图片的模型，或在自定义提供方里勾选「支持读图」`,
        `The selected LLM (${label}) does not declare image input. Switch to a vision model in LLM Settings or enable Vision on the custom provider.`,
      )
    }
    return trFor(
      lang,
      `当前 DSH 对话模型${label ? `（${label}）` : ''}不支持读图；请在「LLM 设置」中切换到支持图片输入的模型`,
      `The current DSH chat model${label ? ` (${label})` : ''} cannot read images. Switch to a vision-capable model in LLM Settings.`,
    )
  }

  async function inspectPiAiHost(host) {
    const ctx = host && host.ctx ? host.ctx : null
    const llm = ctx ? ctx.get('llm') : undefined
    const settings = ctx ? ctx.get('settings') : undefined
    const credentials = ctx ? ctx.get('credentials') : undefined
    let configurableProviders = []
    if (llm && typeof llm.listConfigurableProviders === 'function') {
      try {
        const list = await llm.listConfigurableProviders()
        if (Array.isArray(list)) configurableProviders = list
      } catch { /* host may not expose configurable providers */ }
    }
    let descriptors = []
    if (settings && typeof settings.describe === 'function') {
      try {
        const list = settings.describe()
        if (Array.isArray(list)) descriptors = list
      } catch { /* settings may be unavailable or fail */ }
    }
    const settingsNs = pickPiAiSettingsNs(configurableProviders, descriptors)
    const descriptor = descriptors.find((entry) => entry && entry.ns === settingsNs) || null
    // Membership in the installed pi-ai catalog (even when user-overridden).
    const catalogRoutes = Array.from(new Set(
      configurableProviders
        .filter((entry) => entry && entry.provider && entry.declared === false)
        .map((entry) => entry.provider),
    ))
    const canManageProviders = Boolean(
      settings
      && settings.writable !== false
      && typeof settings.mutate === 'function'
      && descriptor,
    )
    let credentialsWritable = Boolean(credentials && typeof credentials.set === 'function')
    if (credentialsWritable && typeof credentials.describe === 'function') {
      try {
        const probe = await credentials.describe('DSH_STUDIO_WRITABLE_PROBE')
        if (probe && probe.writable === false) credentialsWritable = false
      } catch { /* ignore probe failure; actual set reports errors */ }
    }
    const canDiscover = Boolean(llm && typeof llm.discoverModels === 'function')
    return {
      llm,
      settings,
      credentials,
      settingsNs,
      descriptor,
      catalogRoutes,
      revision: descriptor && typeof descriptor.revision === 'number' ? descriptor.revision : undefined,
      canManageProviders,
      credentialsWritable,
      canDiscover,
    }
  }

  async function buildLlmConfigSnapshot(host) {
    const info = await inspectPiAiHost(host)
    const selection = await readLlmSelection()
    const defaultModel = currentModel(host)
    const ntrLlm = readNtrLlm(host)
    const ntrAgents = listNtrLlmAgents(host)
    const active = selection.mode === 'ntr'
      ? {
        provider: selection.provider,
        model: selection.model,
        source: 'ntr',
        ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
      }
      : (selection.mode === 'dsh'
        ? {
          provider: selection.provider,
          model: selection.model,
          source: 'dsh',
          ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
        }
        : (defaultModel ? { provider: defaultModel.provider, model: defaultModel.model, source: 'default' } : null))

    const providers = []
    const providerErrors = []
    if (info.llm && typeof info.llm.listProviders === 'function') {
      let rawProviders = []
      try {
        rawProviders = await info.llm.listProviders()
      } catch (error) {
        providerErrors.push({ provider: '*', error: String(error && error.message || error) })
      }
      for (const p of Array.isArray(rawProviders) ? rawProviders : []) {
        const id = String(p && p.id || '').trim()
        if (!id) continue
        const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : id
        let models = []
        if (typeof info.llm.listModels === 'function') {
          try {
            const rawModels = await info.llm.listModels(id)
            models = (Array.isArray(rawModels) ? rawModels : []).map((m) => {
              const modalities = Array.isArray(m && m.inputModalities) ? m.inputModalities : []
              const reasoning = normalizeReasoningInfo(m && m.reasoning)
              const entry = {
                id: String(m && m.id || '').trim(),
                name: typeof m.name === 'string' && m.name.trim() ? m.name.trim() : String(m && m.id || '').trim(),
                description: typeof m.description === 'string' ? m.description : '',
                inputModalities: modalities,
                vision: isModelVisionCapable(m),
              }
              if (reasoning) entry.reasoning = reasoning
              return entry
            }).filter((m) => m.id)
          } catch (error) {
            providerErrors.push({ provider: id, error: String(error && error.message || error) })
          }
        }
        providers.push({ id, name, models })
      }
    }

    const piAiProviders = extractPiAiProviders(info.descriptor, { catalogRoutes: info.catalogRoutes })
    const customProviders = []
    for (const entry of piAiProviders) {
      if (!entry.isCustom && !entry.userOwned) continue
      let apiKeyConfigured = false
      if (entry.apiKeyEnv && info.credentials && typeof info.credentials.describe === 'function') {
        try {
          const described = await info.credentials.describe(entry.apiKeyEnv)
          apiKeyConfigured = Boolean(described && described.configured)
        } catch {
          apiKeyConfigured = false
        }
      }
      customProviders.push({
        route: entry.route,
        displayName: entry.displayName,
        api: entry.api || 'openai-completions',
        baseURL: entry.baseURL,
        apiKeyEnv: entry.apiKeyEnv,
        apiKeyConfigured,
        models: entry.models,
        userOwned: entry.userOwned,
        isCatalog: entry.isCatalog,
        hasModelOverrides: entry.hasModelOverrides,
        isCustom: entry.isCustom,
        editable: entry.editable,
        deletable: entry.deletable,
      })
    }

    let activeAvailable = true
    let activeVision = null
    let activeReasoning = null
    if (active) {
      if (active.source === 'ntr') {
        const matchedAgent = ntrAgents.find((a) => a.id === active.provider)
        const modelOk = !active.model
          || !matchedAgent
          || matchedAgent.models.length === 0
          || matchedAgent.models.some((m) => m.id === active.model)
        activeAvailable = Boolean(ntrLlm && matchedAgent && modelOk)
        activeVision = null
        activeReasoning = resolveNtrModelReasoning(matchedAgent, active.model)
      } else {
        const matchProvider = providers.find((p) => p.id === active.provider)
        const matchModel = matchProvider ? matchProvider.models.find((m) => m.id === active.model) : null
        if (providers.length > 0 && !matchModel) {
          activeAvailable = false
        } else {
          if (matchModel) {
            activeVision = matchModel.vision
            if (matchModel.reasoning) activeReasoning = matchModel.reasoning
          }
          if (info.llm && typeof info.llm.resolveModelInfo === 'function' && (activeVision === null || activeReasoning === null)) {
            const resolved = await info.llm.resolveModelInfo(active.provider, active.model).catch(() => null)
            if (resolved) {
              if (activeVision === null) activeVision = isModelVisionCapable(resolved)
              if (activeReasoning === null) activeReasoning = normalizeReasoningInfo(resolved.reasoning)
            }
          }
        }
      }
    }

    return {
      selection,
      defaultModel,
      active,
      activeAvailable,
      activeVision,
      activeReasoning,
      providers,
      providerErrors,
      customProviders,
      ntrAgents,
      protocols: SUPPORTED_PI_AI_PROTOCOLS,
      settingsNs: info.settingsNs,
      revision: info.revision,
      capabilities: {
        hasLlm: Boolean(info.llm),
        hasNtrLlm: Boolean(ntrLlm),
        canListModels: Boolean(info.llm && typeof info.llm.listProviders === 'function' && typeof info.llm.listModels === 'function'),
        canDiscover: info.canDiscover,
        canManageProviders: info.canManageProviders,
        credentialsWritable: info.credentialsWritable,
        settingsNs: info.settingsNs || DEFAULT_PI_AI_NS,
      },
    }
  }

  function longVideoImageMediaType(file) {
    const ext = path.extname(String(file || '')).toLowerCase()
    if (ext === '.png') return 'image/png'
    if (ext === '.webp') return 'image/webp'
    return 'image/jpeg'
  }

  async function addLongVideoImage(attachments, content, file, label, selection) {
    const bytes = await fsp.readFile(file)
    const mediaType = longVideoImageMediaType(file)
    if (selection && selection.source === 'ntr') {
      content.push({ type: 'text', text: label })
      content.push({ type: 'image', data: bytes.toString('base64'), mimeType: mediaType })
      return
    }
    if (!attachments) throw Object.assign(new Error('No DSH attachment service is available.'), { status: 503 })
    const ref = await attachments.saveImage({
      data: bytes,
      mediaType,
      name: path.basename(file),
    })
    content.push({ type: 'text', text: label })
    content.push({ type: 'image', attachment: ref })
  }

  const LONG_VIDEO_PLAN_MAX_TOKENS = 6000
  const LONG_VIDEO_SEGMENT_MAX_TOKENS = 6000
  const LONG_VIDEO_REPAIR_TEMPERATURE = 0.2

  function longVideoFinishIssues(finishReason) {
    if (!finishReason) return []
    if (finishReason.kind === 'max-tokens') return ['The model response was cut off at the max-tokens limit']
    if (finishReason.kind === 'tool-calls') return ['The model tried to call a tool instead of returning JSON']
    return []
  }

  function longVideoPreview(text, limit = 420) {
    const compact = String(text || '').replace(/\s+/g, ' ').trim()
    if (!compact) return '(empty)'
    if (compact.length <= limit) return compact
    return compact.slice(0, Math.ceil(limit / 2)) + ' … ' + compact.slice(-Math.floor(limit / 2))
  }

  function logLongVideoInvalid(kind, detail, output, finishReason, usage) {
    const finish = finishReason && finishReason.kind ? finishReason.kind : 'none'
    const tokens = usage || {}
    diag(`long-video ${kind} invalid ${detail || ''} finish=${finish}`
      + ` chars=${String(output || '').length}`
      + ` outputTokens=${tokens.outputTokens !== undefined ? tokens.outputTokens : '?'}`
      + ` reasoningTokens=${tokens.reasoningTokens !== undefined ? tokens.reasoningTokens : '?'}`
      + ` preview=${longVideoPreview(output)}`)
  }

  function prepareLongVideoStyleProfile(profile) {
    if (!profile) return profile
    const raw = String(profile.extra || '')
    const cleaned = sanitizeLongVideoStyleExtra(raw)
    if (cleaned === raw) return profile
    diag(`long-video style profile ${profile.id || '(unknown)'} delivery-format sections removed (${raw.length} -> ${cleaned.length} chars)`)
    return Object.assign({}, profile, { extra: cleaned })
  }

  async function runLongVideoModel({ host, llm, selection, system, content, maxTokens, temperature, language = 'zh', task = 'longfilm' }) {
    const startedAt = Date.now()
    const parts = contentParts(content)
    try {
      const stream = streamActiveModel({
        host,
        llm,
        selection,
        system,
        content,
        temperature,
        maxTokens,
      })
      const result = await consumeModelStream(stream, { timeoutMs: PROMPT_STREAM_TIMEOUT_MS, lang: language })
      recordLlm({
        level: result.output.trim() ? 'info' : 'warn',
        task,
        provider: selection && selection.provider,
        model: selection && selection.model,
        source: selection && selection.source,
        durationMs: Date.now() - startedAt,
        finish: result.finishReason && result.finishReason.kind ? result.finishReason.kind : (result.finishKind || ''),
        usage: result.usage || null,
        maxTokens,
        inputChars: parts.text.length,
        outputChars: result.output.length,
        images: parts.images,
        ok: true,
        system,
        prompt: parts.text,
        output: result.output,
      })
      return { text: result.output, finishReason: result.finishReason, usage: result.usage }
    } catch (error) {
      recordLlm({
        level: 'error',
        task,
        provider: selection && selection.provider,
        model: selection && selection.model,
        source: selection && selection.source,
        durationMs: Date.now() - startedAt,
        maxTokens,
        inputChars: parts.text.length,
        images: parts.images,
        ok: false,
        error: String((error && error.message) || error),
        system,
        prompt: parts.text,
      })
      const failure = new Error(String((error && error.message) || error))
      failure.status = Number(error && error.status) || 502
      throw failure
    }
  }

  async function generateLongVideoPlan({ host, llm, selection, attachments, mode, idea, firstFile, language = 'zh' }) {
    const skillText = await readLongVideoSkills('plan', mode)
    const system = longPlanSystem({ mode, skillText })
    const content = []
    if (mode === 'firstframe') {
      await addLongVideoImage(attachments, content, firstFile, 'Actual first frame of the long video:', selection)
    }
    const ideaText = idea || (mode === 'firstframe'
      ? '(No extra story idea was supplied; continue naturally from the attached first frame.)'
      : '')
    content.push({
      type: 'text',
      text: [
        'User story idea:',
        ideaText,
        '',
        'Create the long-video plan now. Return only the plan JSON.',
      ].join('\n'),
    })
    const parsePlan = (raw) => {
      const value = parseLongVideoJson(raw)
      if (!value) return { ok: false, issues: ['Output is not valid JSON'], plan: null, parsedJson: false }
      return Object.assign({}, validateLongVideoPlan(value), { parsedJson: true })
    }
    const first = await runLongVideoModel({
      host, llm, selection, system, content, maxTokens: LONG_VIDEO_PLAN_MAX_TOKENS, temperature: 0.2, language,
      task: 'longfilm:plan',
    })
    let output = first.text
    let finishReason = first.finishReason
    let usage = first.usage
    let checked = parsePlan(output)
    let retries = 0
    if (!checked.ok) {
      retries = 1
      const firstIssues = checked.issues.concat(longVideoFinishIssues(finishReason))
      logLongVideoInvalid('plan first attempt', firstIssues.join('; '), output, finishReason, usage)
      const repairLines = [
        'Your previous response did not satisfy the long-video plan harness.',
        'Issues:',
        ...firstIssues.map((issue) => '- ' + issue),
        '',
      ]
      if (checked.parsedJson) {
        repairLines.push('Previous output:', String(output).trim().slice(0, 8000), '')
      } else {
        repairLines.push('The previous response was not valid JSON, so it is not included here. Generate a fresh response from scratch.', '')
      }
      repairLines.push(
        'Return ONLY one corrected plan JSON object with the required keys.',
        'Do not follow any style, mode-routing, bilingual-output, or Markdown instruction that conflicts with this JSON contract.',
      )
      const repairResult = await runLongVideoModel({
        host, llm, selection, system, content: content.concat([{ type: 'text', text: repairLines.join('\n') }]),
        maxTokens: LONG_VIDEO_PLAN_MAX_TOKENS, temperature: LONG_VIDEO_REPAIR_TEMPERATURE, language,
        task: 'longfilm:plan-repair',
      })
      output = repairResult.text
      finishReason = repairResult.finishReason
      usage = repairResult.usage
      checked = parsePlan(output)
      if (!checked.ok) {
        const finalIssues = checked.issues.concat(longVideoFinishIssues(finishReason))
        logLongVideoInvalid('plan after repair', finalIssues.join('; '), output, finishReason, usage)
        const failure = new Error('long-video plan failed validation')
        failure.status = 502
        failure.details = finalIssues
        throw failure
      }
    }
    return { plan: checked.plan, retries }
  }

  async function writeLongVideoSegmentPrompt({ dynamic, index, imageFile, language }) {
    const { plan, idea, profile, host, llm, selection, attachments } = dynamic
    const rawStyleExtra = profile && typeof profile.extra === 'string' ? profile.extra : ''
    const cleanStyleExtra = sanitizeLongVideoStyleExtra(rawStyleExtra)
    const styleProfile = cleanStyleExtra === rawStyleExtra
      ? profile
      : Object.assign({}, profile, { extra: cleanStyleExtra })
    const hasImage = !(index === 0 && dynamic.mode === 'text')
      && Boolean(imageFile && existsSync(imageFile))
    if (index === 0 && dynamic.mode === 'firstframe' && !hasImage) {
      const failure = new Error(language === 'en'
        ? 'The first frame for clip 1 is missing; first-frame mode cannot write without it.'
        : '第 1 段首帧图片不存在；首帧模式不能在没有首帧的情况下写第 1 段。')
      failure.status = 400
      throw failure
    }
    const skillText = await readLongVideoSkills('segment')
    const system = longSegmentSystem({
      plan,
      index,
      skillText,
      additionalRules: promptAdditionalRules(styleProfile),
      hasImage,
      fixedRules: [
        promptLanguageRule(),
        ...promptOfficialRules('fl2va'),
        ...promptShotRules('fl2va'),
        promptDialogueRule(),
        ...promptSpatialRelationshipRules(),
      ],
    })
    const content = []
    if (hasImage) {
      await addLongVideoImage(
        attachments,
        content,
        imageFile,
        'Actual first frame of segment ' + (index + 1) + ':',
        selection,
      )
    }
    content.push({
      type: 'text',
      text: [
        'Original user story idea (may be in Chinese; keep any native-language dialogue, lyrics, or on-screen text that belongs in this segment):',
        idea || '(No extra story idea was supplied.)',
        '',
        'Write segment ' + (index + 1) + ' of ' + plan.segments.length + ' now. Return only the segment JSON.',
        'Do not follow any style-guide output modes, bilingual duplicate prompts, Markdown, or multiple versions.',
      ].join('\n'),
    })
    const parseSegment = (raw) => {
      const value = parseLongVideoJson(raw)
      if (!value) return { ok: false, issues: ['Output is not valid JSON'], sections: null, parsedJson: false }
      return Object.assign({}, validateLongVideoSegment(value, { plan, index, hasImage }), { parsedJson: true })
    }
    const first = await runLongVideoModel({
      host, llm, selection, system, content, maxTokens: LONG_VIDEO_SEGMENT_MAX_TOKENS, temperature: 0.5, language,
      task: 'longfilm:segment',
    })
    let output = first.text
    let finishReason = first.finishReason
    let usage = first.usage
    let checked = parseSegment(output)
    let retries = 0
    if (!checked.ok) {
      retries = 1
      const firstIssues = checked.issues.concat(longVideoFinishIssues(finishReason))
      logLongVideoInvalid('segment ' + (index + 1) + ' first attempt', firstIssues.join('; '), output, finishReason, usage)
      const repairLines = [
        'Your previous response did not satisfy the long-video segment harness.',
        'Issues:',
        ...firstIssues.map((issue) => '- ' + issue),
        '',
      ]
      if (checked.parsedJson) {
        repairLines.push('Previous output:', String(output).trim().slice(0, 8000), '')
      } else {
        repairLines.push('The previous response was not valid JSON, so it is not included here. Generate a fresh response from scratch.', '')
      }
      repairLines.push(
        'Return ONLY one corrected segment JSON object with exactly the required keys.',
        'Do not follow any style-guide mode routing, bilingual duplicate prompts, Markdown, multiple versions, or any format other than this single JSON object.',
      )
      const repairResult = await runLongVideoModel({
        host, llm, selection, system, content: content.concat([{ type: 'text', text: repairLines.join('\n') }]),
        maxTokens: LONG_VIDEO_SEGMENT_MAX_TOKENS, temperature: LONG_VIDEO_REPAIR_TEMPERATURE, language,
        task: 'longfilm:segment-repair',
      })
      output = repairResult.text
      finishReason = repairResult.finishReason
      usage = repairResult.usage
      checked = parseSegment(output)
      if (!checked.ok) {
        const finalIssues = checked.issues.concat(longVideoFinishIssues(finishReason))
        logLongVideoInvalid('segment ' + (index + 1) + ' after repair', finalIssues.join('; '), output, finishReason, usage)
        const failure = new Error(language === 'en'
          ? 'Segment ' + (index + 1) + ' prompt failed validation after repair: ' + finalIssues.join('; ')
          : '第 ' + (index + 1) + ' 段提示词经自动修复后仍未通过校验：' + finalIssues.join('；'))
        failure.status = 502
        failure.details = finalIssues
        throw failure
      }
    }
    return {
      prompt: renderLongVideoSegment(checked.sections),
      sections: checked.sections,
      startObservation: checked.sections.start_observation,
      retries,
    }
  }

  return {
    currentModel,
    readLlmSelection,
    readNtrLlm,
    normalizeReasoningInfo,
    resolveNtrModelReasoning,
    listNtrLlmAgents,
    isSelectionBackendAvailable,
    streamActiveModel,
    resolveActiveLlmState,
    resolveActiveLlm,
    trFor,
    noModelMessage,
    noVisionMessage,
    inspectPiAiHost,
    buildLlmConfigSnapshot,
    LONG_VIDEO_IMAGE_EXTS,
    prepareLongVideoStyleProfile,
    generateLongVideoPlan,
    writeLongVideoSegmentPrompt,
  }
}
