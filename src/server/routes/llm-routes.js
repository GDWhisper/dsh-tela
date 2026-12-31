// HTTP routes for DSH LLM provider configuration and AI prompt expansion (H3, H3-Image, Viggle Remake).
import { existsSync, promises as fsp } from 'node:fs'
import path from 'node:path'
import {
  parseRemakeJson,
  readRemakeSkills,
  remakePlanSystem,
  validateRemakePlan,
  remakeWriterSystem,
  remakeWriterTaskText,
  validateRemakeSections,
  renderRemakeSections,
} from '../../../remake-harness.js'
import {
  SUPPORTED_PI_AI_PROTOCOLS,
  deriveKeyRef,
  extractPiAiProviders,
  isModelVisionCapable,
  isRefUsedByOtherProvider,
  isValidHttpUrl,
  normalizeApiKeyInput,
  normalizeLlmSelection,
  validateCustomProviderInput,
} from '../../../llm-config.js'
import {
  promptSystem,
  normalizeImagePromptLanguage,
  cleanImagePromptOutput,
  imagePromptSystem,
  imageRedrawPromptSystem,
  imageEditPromptSystem,
  expandPromptSystem,
} from '../prompt-profiles.js'
import {
  PROMPT_STREAM_TIMEOUT_MS,
  consumeModelStream,
  emptyPromptOutputMessage,
} from '../llm-bridge.js'
import {
  TELA_VIDEO_RE,
  resolveReferenceAudioMode,
  referenceMapPromptText,
  validatePromptReferenceTags,
} from '../media-ffmpeg.js'

export function createRoutes(ctx) {
  const { runOnce, env, paths, engine, state, jobs, sseClients, engineBase, sendJson, readJsonBody, services } = ctx
  const { readConfig, writeConfig } = services.configStore
  const { diag } = services.telemetry
  const recordLlm = (entry) => {
    try {
      if (services.runtimeLog && typeof services.runtimeLog.llm === 'function') services.runtimeLog.llm(entry)
    } catch { /* logging never breaks a model call */ }
  }
  const contentPartsOf = (parts) => {
    if (typeof parts === 'string') return { text: parts, images: 0 }
    if (!Array.isArray(parts)) return { text: '', images: 0 }
    const texts = []
    let images = 0
    for (const part of parts) {
      if (!part || typeof part !== 'object') continue
      if (part.type === 'text' && typeof part.text === 'string') texts.push(part.text)
      else if (part.type === 'image') images += 1
    }
    return { text: texts.join('\n\n'), images }
  }
  const { resolvePromptProfile } = services.promptProfiles
  const { readLlmSelection, readNtrLlm, normalizeReasoningInfo, resolveNtrModelReasoning, listNtrLlmAgents, isSelectionBackendAvailable, streamActiveModel, resolveActiveLlmState, resolveActiveLlm, trFor, noModelMessage, noVisionMessage, inspectPiAiHost, buildLlmConfigSnapshot } = services.llmBridge
  const { buildReferenceMap, extractFrames } = services.mediaFfmpeg

  return async function route(req, res, host, url, sub, method) {
    if (sub === '/llm-config' && method === 'GET') {
      return sendJson(res, 200, await buildLlmConfigSnapshot(host))
    }

    if (sub === '/llm-model-info' && method === 'GET') {
      const provider = String(url.searchParams.get('provider') || '').trim()
      const model = String(url.searchParams.get('model') || '').trim()
      if (!provider || !model) {
        return sendJson(res, 400, { error: 'provider and model are required' })
      }
      const llm = host && host.ctx ? host.ctx.get('llm') : undefined
      if (!llm || typeof llm.resolveModelInfo !== 'function') {
        return sendJson(res, 200, { provider, model, reasoning: null, vision: null })
      }
      const resolved = await llm.resolveModelInfo(provider, model).catch(() => null)
      return sendJson(res, 200, {
        provider,
        model,
        reasoning: normalizeReasoningInfo(resolved && resolved.reasoning),
        vision: resolved ? isModelVisionCapable(resolved) : null,
      })
    }

    if (sub === '/llm-config' && method === 'POST') {
      const body = await readJsonBody(req)
      const lang = body && body.language === 'en' ? 'en' : 'zh'
      const tr = (zh, en) => trFor(lang, zh, en)
      if (body && body.reasoningEffort !== undefined && body.reasoningEffort !== null && typeof body.reasoningEffort !== 'string') {
        return sendJson(res, 400, { error: tr('思考等级参数必须是字符串', 'Thinking level must be a string.') })
      }
      const next = normalizeLlmSelection(body)
      if (next.reasoningEffort && next.reasoningEffort.length > 128) {
        return sendJson(res, 400, { error: tr('思考等级参数过长', 'Thinking level value is too long.') })
      }
      if (body && body.mode === 'dsh' && next.mode !== 'dsh') {
        return sendJson(res, 400, { error: tr('请选择具体的提供方和模型', 'Select both a provider and a model.') })
      }
      if (body && body.mode === 'ntr' && next.mode !== 'ntr') {
        return sendJson(res, 400, { error: tr('请选择具体的 NTR ACP 智能体', 'Select an NTR ACP agent.') })
      }
      if (next.mode === 'ntr') {
        const ntrLlm = readNtrLlm(host)
        if (!ntrLlm) {
          return sendJson(res, 503, { error: tr('当前 DSH 未检测到 dsh-ntr 的 ntrLlm 服务', 'The dsh-ntr ntrLlm service is unavailable.') })
        }
        const agents = listNtrLlmAgents(host)
        const matchedAgent = agents.find((a) => a.id === next.provider)
        if (!matchedAgent) {
          return sendJson(res, 400, { error: tr(`未找到 NTR ACP 智能体「${next.provider}」`, `NTR ACP agent "${next.provider}" was not found.`) })
        }
        if (next.model && matchedAgent.models.length > 0 && !matchedAgent.models.some((m) => m.id === next.model)) {
          return sendJson(res, 400, {
            error: tr(
              `NTR ACP 智能体「${next.provider}」下未找到模型「${next.model}」`,
              `Model "${next.model}" was not found under NTR ACP agent "${next.provider}".`,
            ),
          })
        }
        if (next.reasoningEffort) {
          const reasoning = resolveNtrModelReasoning(matchedAgent, next.model)
          if (reasoning && !reasoning.efforts.some((e) => e.id === next.reasoningEffort)) {
            return sendJson(res, 400, {
              error: tr(
                `NTR ACP 智能体「${next.provider}」${next.model ? `（${next.model}）` : ''}不支持思考等级「${next.reasoningEffort}」`,
                `NTR ACP agent "${next.provider}"${next.model ? ` (${next.model})` : ''} does not support thinking level "${next.reasoningEffort}".`,
              ),
            })
          }
        }
      } else if (next.mode === 'dsh') {
        const llm = host && host.ctx ? host.ctx.get('llm') : undefined
        if (!llm) {
          return sendJson(res, 503, { error: tr('当前 DSH 没有可用的 LLM 服务', 'The host LLM service is unavailable.') })
        }
        if (typeof llm.listProviders === 'function' && typeof llm.listModels === 'function') {
          let providerList = []
          try {
            providerList = await llm.listProviders()
          } catch { providerList = [] }
          const hasProvider = Array.isArray(providerList) && providerList.some((p) => p && p.id === next.provider)
          if (!hasProvider) {
            return sendJson(res, 400, { error: tr(`未找到提供方「${next.provider}」`, `Provider "${next.provider}" was not found.`) })
          }
          const modelList = await llm.listModels(next.provider).catch(() => null)
          if (Array.isArray(modelList) && !modelList.some((m) => m && m.id === next.model)) {
            return sendJson(res, 400, {
              error: tr(
                `提供方「${next.provider}」下未找到模型「${next.model}」（若刚添加自定义提供方，请确认 API Key 已配置）`,
                `Model "${next.model}" was not found under provider "${next.provider}" (check the API key if it was just added).`,
              ),
            })
          }
        }
        if (next.reasoningEffort && typeof llm.resolveModelInfo === 'function') {
          const resolved = await llm.resolveModelInfo(next.provider, next.model).catch(() => null)
          const reasoning = normalizeReasoningInfo(resolved && resolved.reasoning)
          if (reasoning && !reasoning.efforts.some((e) => e.id === next.reasoningEffort)) {
            return sendJson(res, 400, {
              error: tr(
                `模型「${next.provider}/${next.model}」不支持思考等级「${next.reasoningEffort}」`,
                `Model "${next.provider}/${next.model}" does not support thinking level "${next.reasoningEffort}".`,
              ),
            })
          }
        }
      }
      await writeConfig({ llm: next })
      const llmConfigMessage = `llm-config updated mode=${next.mode}${next.mode !== 'default' ? ` ${next.provider}/${next.model || '(default)'}${next.reasoningEffort ? ` effort=${next.reasoningEffort}` : ''}` : ''}`
      diag(llmConfigMessage)
      recordLlm({ task: 'llm-config', level: 'info', summary: llmConfigMessage })
      return sendJson(res, 200, await buildLlmConfigSnapshot(host))
    }

    if (sub === '/llm-config/discover' && method === 'POST') {
      const body = await readJsonBody(req)
      const lang = body && body.language === 'en' ? 'en' : 'zh'
      const tr = (zh, en) => trFor(lang, zh, en)
      const info = await inspectPiAiHost(host)
      if (!info.canDiscover) {
        return sendJson(res, 501, {
          error: tr('当前 DSH 宿主不支持自动拉取模型列表，请手动填写模型 ID', 'This DSH host does not support model discovery. Enter model IDs manually.'),
        })
      }
      const api = String(body.api || 'openai-completions').trim() || 'openai-completions'
      if (!SUPPORTED_PI_AI_PROTOCOLS.includes(api)) {
        return sendJson(res, 400, { error: tr(`不支持的协议：${api}`, `Unsupported protocol: ${api}`) })
      }
      const provider = String(body.provider || '').trim()
      const baseURL = String(body.baseURL || '').trim().replace(/\/+$/, '')
      if (!provider && (!baseURL || !isValidHttpUrl(baseURL))) {
        return sendJson(res, 400, { error: tr('请先填写有效的接口地址（http:// 或 https://，不含查询参数或用户名密码）', 'Enter a valid base URL (http:// or https:// without query or credentials) first.') })
      }
      const keyCheck = normalizeApiKeyInput(body.apiKey)
      if (!keyCheck.ok) return sendJson(res, 400, { error: keyCheck.error })
      const request = { api }
      // Omit provider when it matches a built-in catalog route so discoverModels queries baseURL instead of the offline catalog.
      if (provider && !info.catalogRoutes.includes(provider)) request.provider = provider
      if (baseURL) request.baseURL = baseURL
      // Omit apiKey when blank so DSH reuses the stored credential for an existing provider.
      if (keyCheck.value) request.apiKey = keyCheck.value
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 25000)
      try {
        const discovered = await info.llm.discoverModels(info.settingsNs, request, controller.signal)
        const models = (Array.isArray(discovered) ? discovered : []).map((m) => {
          const modalities = Array.isArray(m && m.inputModalities) ? m.inputModalities : []
          const entry = {
            id: String(m && m.id || '').trim(),
            name: typeof m.name === 'string' && m.name.trim() ? m.name.trim() : String(m && m.id || '').trim(),
            vision: modalities.includes('image'),
          }
          if (Number.isInteger(m.contextWindow) && m.contextWindow > 0) entry.contextWindow = m.contextWindow
          if (Number.isInteger(m.maxTokens) && m.maxTokens > 0) entry.maxTokens = m.maxTokens
          return entry
        }).filter((m) => m.id)
        return sendJson(res, 200, { models })
      } catch (error) {
        return sendJson(res, 502, { error: String(error && error.message || error) })
      } finally {
        clearTimeout(timer)
      }
    }

    if (sub === '/llm-config/provider' && method === 'POST') {
      const body = await readJsonBody(req)
      const lang = body && body.language === 'en' ? 'en' : 'zh'
      const tr = (zh, en) => trFor(lang, zh, en)
      const info = await inspectPiAiHost(host)
      if (!info.canManageProviders) {
        return sendJson(res, 501, {
          error: tr(
            '当前 DSH 宿主未开放可写的 llm-pi-ai 模型配置，请在 DSH 官方「设置 → 模型」中添加自定义提供方',
            'This DSH host does not expose writable llm-pi-ai settings. Add the custom provider in DSH Settings -> Models.',
          ),
        })
      }
      const editing = Boolean(body.editing)
      const valueProviders = info.descriptor && info.descriptor.value && info.descriptor.value.providers
        && typeof info.descriptor.value.providers === 'object'
        ? info.descriptor.value.providers
        : {}
      const userProviders = info.descriptor && info.descriptor.user && info.descriptor.user.providers
        && typeof info.descriptor.user.providers === 'object'
        ? info.descriptor.user.providers
        : {}
      const rawRoute = String(body.route || '').trim()
      // Clone strictly from user-layer overrides so schema defaults and evaluated expressions never leak into cordis.patch.yml.
      const existingProfile = Object.prototype.hasOwnProperty.call(userProviders, rawRoute)
        ? userProviders[rawRoute]
        : null
      if (editing && !existingProfile) {
        return sendJson(res, 404, {
          error: tr(
            `未找到用户自定义的提供方「${rawRoute}」，无法在此编辑`,
            `User-configured provider "${rawRoute}" was not found for editing.`,
          ),
        })
      }
      let liveProviderIds = []
      if (info.llm && typeof info.llm.listProviders === 'function') {
        try {
          const rawLive = await info.llm.listProviders()
          liveProviderIds = (Array.isArray(rawLive) ? rawLive : []).map((p) => p && p.id).filter(Boolean)
        } catch { liveProviderIds = [] }
      }
      const takenRoutes = Array.from(new Set([
        ...Object.keys(valueProviders),
        ...Object.keys(userProviders),
        ...liveProviderIds,
        ...info.catalogRoutes,
      ]))
      const validated = validateCustomProviderInput(body, {
        editing,
        existingProfile,
        takenRoutes,
        catalogRoutes: info.catalogRoutes,
      })
      if (!validated.ok) return sendJson(res, 400, { error: validated.error })

      if (validated.apiKey && !info.credentialsWritable) {
        return sendJson(res, 503, {
          error: tr(
            '当前 DSH 宿主没有可写的凭据服务，无法安全保存 API Key；请在 DSH 官方配置或环境变量中设置 ' + validated.apiKeyEnv,
            'This DSH host has no writable credential store to save the API key securely. Set ' + validated.apiKeyEnv + ' in DSH settings or environment.',
          ),
        })
      }

      // Protect pre-existing credentials on create so a new route never silently overwrites an unrelated env/file secret.
      let keyAlreadyConfigured = false
      if (!editing && validated.apiKey && info.credentials && typeof info.credentials.describe === 'function') {
        try {
          const described = await info.credentials.describe(validated.apiKeyEnv)
          keyAlreadyConfigured = Boolean(described && described.configured)
        } catch {
          keyAlreadyConfigured = false
        }
        if (keyAlreadyConfigured && !body.overwriteExistingKey) {
          return sendJson(res, 409, {
            error: tr(
              `凭据 ${validated.apiKeyEnv} 已存在；为避免覆盖现有密钥，请换一个提供方 ID，或在 DSH 官方「设置 → 模型」中配置`,
              `Credential ${validated.apiKeyEnv} already exists. Pick a different provider ID to avoid overwriting it, or configure it in DSH Settings -> Models.`,
            ),
          })
        }
      }

      // On create, store the fresh key before mutating settings so llm-pi-ai never sees a transient MISSING_CREDENTIAL window.
      let preStoredKey = false
      if (!editing && validated.apiKey) {
        try {
          await info.credentials.set(validated.apiKeyEnv, validated.apiKey)
          preStoredKey = true
        } catch (error) {
          const msg = String(error && error.message || error)
          return sendJson(res, 502, {
            error: tr(
              `保存 API Key（${validated.apiKeyEnv}）失败：${msg}`,
              `Failed to store API key (${validated.apiKeyEnv}): ${msg}`,
            ),
          })
        }
      }

      try {
        await info.settings.mutate(
          info.settingsNs,
          [{ op: 'set', path: ['providers', validated.route], value: validated.profile }],
          info.revision,
        )
      } catch (error) {
        if (preStoredKey && !keyAlreadyConfigured && info.credentials && typeof info.credentials.unset === 'function') {
          await info.credentials.unset(validated.apiKeyEnv).catch(() => undefined)
        }
        const msg = String(error && error.message || error)
        const status = /conflict|revision/i.test(msg) ? 409 : 500
        return sendJson(res, status, {
          error: status === 409
            ? tr('DSH 模型配置刚刚被其他地方修改，请刷新后重试', 'DSH model settings changed elsewhere. Refresh and try again.')
            : tr('写入 DSH 模型配置失败：' + msg, 'Failed to write DSH model settings: ' + msg),
        })
      }

      let keySaved = true
      let keyCleared = true
      let keyError = ''
      if (editing && validated.apiKey) {
        try {
          await info.credentials.set(validated.apiKeyEnv, validated.apiKey)
        } catch (error) {
          keySaved = false
          keyError = String(error && error.message || error)
        }
      } else if (
        validated.clearKey
        && validated.previousKeyEnv
        && !info.catalogRoutes.includes(validated.route)
        && validated.previousKeyEnv === deriveKeyRef(validated.route)
        && info.credentials
        && typeof info.credentials.unset === 'function'
      ) {
        const allProviders = extractPiAiProviders(info.descriptor, { catalogRoutes: info.catalogRoutes })
        if (!isRefUsedByOtherProvider(allProviders, validated.route, validated.previousKeyEnv)) {
          try {
            await info.credentials.unset(validated.previousKeyEnv)
          } catch (error) {
            keyCleared = false
            keyError = String(error && error.message || error)
          }
        }
      }

      if (!keySaved) {
        return sendJson(res, 502, {
          error: tr(
            `提供方已写入 DSH，但保存 API Key（${validated.apiKeyEnv}）失败：${keyError}`,
            `Provider profile was saved in DSH, but storing API key (${validated.apiKeyEnv}) failed: ${keyError}`,
          ),
          savedProfile: true,
          keySaved: false,
          route: validated.route,
          apiKeyEnv: validated.apiKeyEnv,
          snapshot: await buildLlmConfigSnapshot(host),
        })
      }

      let activated = false
      let activationError = ''
      if (body.setAsActive) {
        const preferred = String(body.activeModel || '').trim()
        const chosenModel = validated.profile.models.some((m) => m.id === preferred)
          ? preferred
          : validated.profile.models[0].id
        let modelUsable = true
        if (info.llm && typeof info.llm.listModels === 'function') {
          const listed = await info.llm.listModels(validated.route).catch(() => null)
          if (Array.isArray(listed) && !listed.some((m) => m && m.id === chosenModel)) {
            modelUsable = false
            activationError = tr(
              `提供方已保存，但模型「${chosenModel}」暂未出现在 DSH 可用列表中（请检查 API Key 或提供方配置）`,
              `Provider saved, but model "${chosenModel}" is not listed as available yet (check the API key or provider settings).`,
            )
          }
        }
        if (modelUsable) {
          await writeConfig({ llm: { mode: 'dsh', provider: validated.route, model: chosenModel } })
          activated = true
        }
      }
      const llmProviderMessage = `llm-config provider ${editing ? 'updated' : 'created'} route=${validated.route} api=${validated.profile.api} models=${validated.profile.models.length} activated=${activated}`
      diag(llmProviderMessage)
      recordLlm({ task: 'llm-config', level: 'info', summary: llmProviderMessage })
      return sendJson(res, 200, {
        route: validated.route,
        apiKeyEnv: validated.apiKeyEnv,
        savedProfile: true,
        keySaved: true,
        keyCleared,
        ...(keyError ? { keyError } : {}),
        activated,
        ...(activationError ? { activationError } : {}),
        snapshot: await buildLlmConfigSnapshot(host),
      })
    }

    if (sub === '/llm-config/provider/delete' && method === 'POST') {
      const body = await readJsonBody(req)
      const lang = body && body.language === 'en' ? 'en' : 'zh'
      const tr = (zh, en) => trFor(lang, zh, en)
      const route = String(body.route || '').trim()
      if (!route) return sendJson(res, 400, { error: tr('缺少提供方 ID', 'Missing provider route id.') })
      const info = await inspectPiAiHost(host)
      if (!info.canManageProviders) {
        return sendJson(res, 501, {
          error: tr('当前 DSH 宿主未开放可写的 llm-pi-ai 模型配置', 'This DSH host does not expose writable llm-pi-ai settings.'),
        })
      }
      if (info.catalogRoutes.includes(route)) {
        return sendJson(res, 403, {
          error: tr(
            `「${route}」是 DSH 内置目录提供方，请前往 DSH 官方「设置 → 模型」管理`,
            `"${route}" is a built-in DSH catalog provider. Manage it in DSH Settings -> Models.`,
          ),
        })
      }
      const userProviders = info.descriptor && info.descriptor.user && info.descriptor.user.providers
        && typeof info.descriptor.user.providers === 'object'
        ? info.descriptor.user.providers
        : {}
      if (!Object.prototype.hasOwnProperty.call(userProviders, route)) {
        return sendJson(res, 404, {
          error: tr(`「${route}」不是用户自定义的提供方，不能在此删除`, `"${route}" is not a user-configured provider and cannot be deleted here.`),
        })
      }
      const previousProviders = extractPiAiProviders(info.descriptor, { catalogRoutes: info.catalogRoutes })
      const targetEntry = previousProviders.find((entry) => entry.route === route)
      try {
        await info.settings.mutate(
          info.settingsNs,
          [{ op: 'unset', path: ['providers', route] }],
          info.revision,
        )
      } catch (error) {
        const msg = String(error && error.message || error)
        const status = /conflict|revision/i.test(msg) ? 409 : 500
        return sendJson(res, status, { error: tr('删除提供方失败：' + msg, 'Failed to delete provider: ' + msg) })
      }
      if (
        targetEntry
        && targetEntry.deletable
        && targetEntry.apiKeyEnv
        && targetEntry.apiKeyEnv === deriveKeyRef(route)
        && info.credentials
        && typeof info.credentials.unset === 'function'
        && !isRefUsedByOtherProvider(previousProviders, route, targetEntry.apiKeyEnv)
      ) {
        await info.credentials.unset(targetEntry.apiKeyEnv).catch(() => undefined)
      }
      const currentSelection = await readLlmSelection()
      let resetSelection = false
      if (currentSelection.mode === 'dsh' && currentSelection.provider === route) {
        await writeConfig({ llm: { mode: 'default', provider: '', model: '' } })
        resetSelection = true
      }
      const llmDeleteMessage = `llm-config provider deleted route=${route} resetSelection=${resetSelection}`
      diag(llmDeleteMessage)
      recordLlm({ task: 'llm-config', level: 'info', summary: llmDeleteMessage })
      return sendJson(res, 200, {
        deleted: route,
        resetSelection,
        snapshot: await buildLlmConfigSnapshot(host),
      })
    }

    if (sub === '/prompt' && method === 'POST') {
      const body = await readJsonBody(req)
      const lang = body && body.language === 'en' ? 'en' : 'zh'
      const tr = (zh, en) => trFor(lang, zh, en)
      const idea = String(body.idea || '').trim()
      if (!idea) return sendJson(res, 400, { error: tr('先在提示词框里写一句话', 'Write a short prompt idea first.') })
      const seconds = Math.max(0.2, Math.min(60, Number(body.seconds) || 15))
      const kind = body.mode === 'format' ? 'format' : 'expand'
      const llm = host && host.ctx ? host.ctx.get('llm') : undefined
      const selection = await resolveActiveLlm(host)
      if (!selection || !isSelectionBackendAvailable(host, selection)) {
        return sendJson(res, 503, { error: noModelMessage(selection, lang) })
      }
      // Images go to the model as image parts when it can see them, labelled so the
      // prompt describes the actual people instead of guessing. Ref2VA sends the
      // reference pictures as <Picture N>; FL2VA sends the keyframes.
      const pipeline = body.pipeline === 'image'
        ? 'image'
        : (body.pipeline === 'ref2va' ? 'ref2va' : 'fl2va')
      const redrawPrompt = pipeline === 'image' && body.task === 'redraw'
      const imageEditTask = pipeline === 'image' && body.task === 'edit'
      const promptLanguage = normalizeImagePromptLanguage(body.promptLanguage)
      if (pipeline === 'image' && kind === 'format') {
        return sendJson(res, 400, { error: tr('图片模式只支持 AI 扩写', 'Image mode only supports AI expand.') })
      }
      const content = [{ type: 'text', text: idea }]
      const refList = Array.isArray(body.refs) ? body.refs.filter(Boolean) : []
      let referenceMap = null
      let referenceAudioMode = ''
      if (pipeline === 'ref2va') {
        const promptRefs = Array.isArray(body.refItems) && body.refItems.length ? body.refItems : refList
        const promptAudios = Array.isArray(body.audioItems) && body.audioItems.length
          ? body.audioItems
          : (Array.isArray(body.audios) ? body.audios.filter(Boolean) : [])
        referenceMap = await buildReferenceMap(promptRefs, promptAudios)
        try {
          referenceAudioMode = resolveReferenceAudioMode(body.audioMode || 'auto', referenceMap)
        } catch (error) {
          return sendJson(res, 400, { error: String((error && error.message) || error) })
        }
        if (referenceMap.items.length) {
          content.push({
            type: 'text',
            text: '参考素材清单（输入槽号只用于理解用户说法，最终提示词必须使用规范标签）：\n'
              + referenceMapPromptText(referenceMap, referenceAudioMode),
          })
        }
      }
      // The model cannot hear the clips, but it must know they exist so it labels
      // the speakers as <Audio N> in the prompt it writes. Ref2VA uses the full
      // reference map above, so the old loose-only numbering is only a fallback
      // for non-reference pipelines.
      const audioRefs = pipeline === 'ref2va' || pipeline === 'image' || !Array.isArray(body.audios)
        ? []
        : body.audios.filter(Boolean)
      if (audioRefs.length) {
        const labels = audioRefs.map((_, index) => '<Audio ' + (index + 1) + '>').join('、')
        content.push({
          type: 'text',
          text: '附加信息：本次提交还带有 ' + audioRefs.length + ' 个参考音频（'
            + labels + '），用于指定说话人的音色。请在有对白的段落里用 <Audio N> 标注是谁在说话；'
            + '你听不到音频内容，不要描述声音本身。',
        })
      }
      let imagesSent = 0
      let imageNote = null
      let labelIssues = []
      // A video reference cannot be attached as an image: stills are sent as-is and
      // clips contribute two sampled frames so the model can describe their content.
      const isClip = (file) => TELA_VIDEO_RE.test(String(file || ''))
      const temporary = []
      let images = []
      let imageModelInfo = null
      if (pipeline === 'image' && selection.source !== 'ntr' && llm && typeof llm.resolveModelInfo === 'function') {
        imageModelInfo = await llm.resolveModelInfo(selection.provider, selection.model).catch(() => null)
      }
      if (pipeline === 'ref2va') {
        const stills = refList.filter((file) => !isClip(file)).slice(0, 6)
        const clips = refList.filter(isClip).slice(0, 2)
        images = stills.map((file, index) => ['<Picture ' + (index + 1) + '>', file])
        for (let index = 0; index < clips.length; index += 1) {
          const frames = await extractFrames(clips[index])
          for (const frame of frames) temporary.push(frame)
          frames.forEach((frame, order) => {
            images.push(['<Video ' + (index + 1) + '> 第 ' + (order + 1) + ' 帧', frame])
          })
        }
      } else if (pipeline !== 'image') {
        images = [['首帧', body.first], ['尾帧', body.last]].filter(([, file]) => file)
      } else if (redrawPrompt) {
        const canvas = String(body.canvas || '').trim()
        if (canvas) images.push(['底图（canvas，没有 Picture 编号）', canvas])
        const mask = String(body.mask || '').trim()
        if (mask && existsSync(mask)) {
          images.push(['遮罩图（白色=需要重绘的区域，黑色=保持不动的区域；这是辅助定位图，不是目标画面）', mask])
        }
        const stills = refList.filter((file) => !isClip(file)).slice(0, 6)
        stills.forEach((file, index) => images.push(['<Picture ' + (index + 1) + '>', file]))
      } else if (imageEditTask) {
        const editFiles = (Array.isArray(body.images) ? body.images : [])
          .filter((file) => typeof file === 'string' && file && !isClip(file))
          .slice(0, 16)
        if (!editFiles.length) return sendJson(res, 400, { error: tr('请先上传参考图', 'Upload reference images first.') })
        editFiles.forEach((file, index) => images.push(['<Picture ' + (index + 1) + '>', file]))
      }
      if (images.length) {
        if (selection.source === 'ntr') {
          try {
            for (const [label, file] of images) {
              const bytes = await fsp.readFile(file)
              const ext = path.extname(file).toLowerCase()
              const mediaType = ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg')
              content.push({ type: 'text', text: label + '：' })
              content.push({ type: 'image', data: bytes.toString('base64'), mimeType: mediaType })
              imagesSent += 1
            }
          } catch (error) {
            imageNote = tr('图片没能发给模型：', 'Failed to send images to the model: ') + String((error && error.message) || error)
          }
        } else {
          const attachments = host.ctx.get('attachments')
          try {
            const info = pipeline === 'image'
              ? imageModelInfo
              : (llm && typeof llm.resolveModelInfo === 'function'
                ? await llm.resolveModelInfo(selection.provider, selection.model).catch(() => null)
                : null)
            const vision = Boolean(info && Array.isArray(info.inputModalities) && info.inputModalities.includes('image'))
            if (!attachments) {
              imageNote = tr('没有附件服务，只用了文字', 'Attachment service unavailable; used text only.')
            } else if (!vision) {
              imageNote = tr('当前模型不支持读图，只用了文字', 'The selected model does not support image input; used text only.')
            } else {
              for (const [label, file] of images) {
                const bytes = await fsp.readFile(file)
                const ext = path.extname(file).toLowerCase()
                const mediaType = ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg')
                const ref = await attachments.saveImage({ data: bytes, mediaType, name: path.basename(file) })
                content.push({ type: 'text', text: label + '：' })
                content.push({ type: 'image', attachment: ref })
                imagesSent += 1
              }
            }
          } catch (error) {
            imageNote = tr('图片没能发给模型：', 'Failed to send images to the model: ') + String((error && error.message) || error)
          }
        }
      }
      const promptProfile = kind === 'format' || pipeline === 'image'
        ? null
        : await resolvePromptProfile(pipeline === 'ref2va' ? 'ref' : 'fl', body.promptProfileId)
      const explicitEffort = selection && selection.reasoningEffort ? String(selection.reasoningEffort).trim() : ''
      const reasoningEfforts = pipeline === 'image' && imageModelInfo && imageModelInfo.reasoning
        && Array.isArray(imageModelInfo.reasoning.efforts)
        ? imageModelInfo.reasoning.efforts : []
      const pickEffort = (ids) => ids.find((id) => reasoningEfforts.some((item) => item && item.id === id)) || ''
      // Prompt writing is a utility task, not agent reasoning.  When the user
      // leaves thinking level at model default, keep a small reasoning budget so
      // the model reliably returns the prompt body instead of spending the whole
      // call on thinking.  Explicit user selections always win.
      const imagePromptEffort = explicitEffort ? '' : pickEffort(['low', 'off'])
      const imageFallbackEffort = !explicitEffort && imagePromptEffort === 'low' && pickEffort(['off']) ? 'off' : ''
      const options = {
        host,
        llm,
        selection,
        system: pipeline === 'image'
          ? (redrawPrompt
              ? imageRedrawPromptSystem(promptLanguage)
              : (imageEditTask
                  ? imageEditPromptSystem(promptLanguage)
                  : imagePromptSystem(body.aspectRatio, promptLanguage)))
          : (kind === 'format'
            ? promptSystem('format', seconds, imagesSent > 0, pipeline)
            : expandPromptSystem(seconds, imagesSent > 0, pipeline, promptProfile)),
        content,
        temperature: 0.7,
        maxTokens: pipeline === 'image' ? 4096 : 1500,
      }
      if (pipeline === 'image' && imagePromptEffort) options.reasoningEffort = imagePromptEffort
      const promptTask = pipeline === 'image'
        ? (redrawPrompt ? 'image:redraw' : (imageEditTask ? 'image:edit' : 'image:generate'))
        : ('prompt:' + pipeline + ':' + kind)
      const streamPrompt = async (streamOptions) => {
        const startedAt = Date.now()
        const parts = contentPartsOf(streamOptions.content)
        const base = {
          task: promptTask,
          provider: selection.provider,
          model: selection.model,
          source: selection.source,
          effort: streamOptions.reasoningEffort || '',
          maxTokens: streamOptions.maxTokens,
          inputChars: idea.length,
          images: imagesSent,
          system: streamOptions.system,
          prompt: parts.text,
        }
        try {
          const stream = streamActiveModel(streamOptions)
          const result = await consumeModelStream(stream, { timeoutMs: PROMPT_STREAM_TIMEOUT_MS, lang })
          recordLlm(Object.assign({}, base, {
            level: result.output.trim() ? 'info' : 'warn',
            durationMs: Date.now() - startedAt,
            finish: result.finishKind || '',
            usage: result.usage || null,
            outputChars: result.output.length,
            ok: true,
            output: result.output,
          }))
          return result
        } catch (error) {
          recordLlm(Object.assign({}, base, {
            level: 'error',
            durationMs: Date.now() - startedAt,
            ok: false,
            error: String((error && error.message) || error),
          }))
          throw error
        }
      }
      let text = ''
      let finishKind = ''
      let usedEffort = imagePromptEffort || explicitEffort
      let rawLength = 0
      try {
        let result = await streamPrompt(options)
        let rawText = result.output
        let cleaned = pipeline === 'image' ? cleanImagePromptOutput(rawText) : rawText
        if (pipeline === 'image' && !cleaned.trim() && imageFallbackEffort) {
          diag(`prompt empty retry provider=${selection.provider}/${selection.model} effort=${usedEffort || 'default'}→${imageFallbackEffort} finish=${result.finishKind || 'none'}`)
          usedEffort = imageFallbackEffort
          result = await streamPrompt(Object.assign({}, options, { reasoningEffort: imageFallbackEffort }))
          rawText = result.output
          cleaned = cleanImagePromptOutput(rawText)
        }
        rawLength = rawText.length
        finishKind = result.finishKind
        text = cleaned
      } catch (error) {
        const message = String((error && error.message) || error)
        diag(`prompt expansion failed: ${message}`, 'error')
        return sendJson(res, Number(error && error.status) || 502, { error: message })
      } finally {
        // Sampled frames were only needed for this call.
        for (const file of temporary) {
          await fsp.rm(file, { force: true }).catch(() => undefined)
        }
      }
      if (referenceMap) {
        labelIssues = validatePromptReferenceTags(text, referenceMap, referenceAudioMode)
      }
      if (!text.trim()) {
        diag(`prompt empty provider=${selection.provider}/${selection.model} images=${imagesSent} raw=${rawLength} finish=${finishKind || 'none'} effort=${usedEffort || 'default'}${imageNote ? ' note=' + imageNote : ''}`, 'warn')
        return sendJson(res, 502, { error: emptyPromptOutputMessage(finishKind, lang) })
      }
      diag(`prompt ${kind} ${selection.provider}/${selection.model} in=${idea.length} out=${text.length} raw=${rawLength} images=${imagesSent} finish=${finishKind || 'none'}${usedEffort ? ' effort=' + usedEffort : ''}${imageNote ? ' note=' + imageNote : ''}`)
      const responseNote = [imageNote].concat(labelIssues).filter(Boolean).join('；') || null
      return sendJson(res, 200, {
        text: text.trim(),
        provider: selection.provider,
        model: selection.model,
        mode: kind,
        images: imagesSent,
        note: responseNote,
        labelIssues,
        profileId: promptProfile ? promptProfile.id : null,
        profileName: promptProfile ? promptProfile.name : null,
      })
    }

    // Person-replacement prompt harness. The harness first validates the explicit
    // reference-to-target mapping with the current DSH vision model, loads the
    // matching fixed skills, lets the model write the six MiniMax-H3 section
    // bodies itself, then validates the result and allows at most one repair.
    // No tools are exposed to the model; photo/video contents are sent to the
    // configured DSH provider only when its model supports image input.
    if (sub === '/remake/prompt' && method === 'POST') {
      const body = await readJsonBody(req)
      const language = body.language === 'en' ? 'en' : 'zh'
      const seconds = Number(body.seconds) > 0 ? Number(body.seconds) : 0
      const idea = String(body.idea || '').trim()
      const customSkill = String(body.skillNotes || '').trim()
      const guide = String(body.guide || '').trim()
      const refs = (Array.isArray(body.refs) ? body.refs : [])
        .map((file) => String(file || '').trim())
        .filter(Boolean)
      const tr = (zh, en) => (language === 'en' ? en : zh)
      if (!idea) {
        return sendJson(res, 400, { error: tr(
          '先在「目标与参考图映射」里写清哪张参考图替换视频中的哪个人',
          'Write the target/reference mapping first, for example "picture 1 replaces the person on the right".',
        ) })
      }
      if (customSkill.length > 4000) {
        return sendJson(res, 400, { error: tr(
          '可编辑经验最多 4000 字',
          'Editable experience is limited to 4000 characters.',
        ) })
      }
      if (!guide || !existsSync(guide)) {
        return sendJson(res, 400, { error: tr('先上传引导视频', 'Upload the guide video first.') })
      }
      if (refs.length < 1 || refs.length > 4) {
        return sendJson(res, 400, { error: tr(
          '人物替换需要 1–4 张参考图',
          'Person replacement needs 1–4 reference images.',
        ) })
      }
      const imageExt = new Set(['.png', '.jpg', '.jpeg', '.webp'])
      for (const file of refs) {
        if (!existsSync(file) || !imageExt.has(path.extname(file).toLowerCase())) {
          return sendJson(res, 400, { error: tr(
            '参考图不存在或格式不支持',
            'A reference image is missing or not a supported format.',
          ) })
        }
      }
      const llm = host && host.ctx ? host.ctx.get('llm') : undefined
      const selection = await resolveActiveLlm(host)
      const attachments = host && host.ctx ? host.ctx.get('attachments') : undefined
      if (!selection || !isSelectionBackendAvailable(host, selection)) {
        return sendJson(res, 503, { error: noModelMessage(selection, language) })
      }
      if (selection.source !== 'ntr') {
        if (!attachments) {
          return sendJson(res, 503, { error: tr('这个 DSH 里没有可用的附件服务', 'No DSH attachment service is available.') })
        }
        const info = typeof llm.resolveModelInfo === 'function'
          ? await llm.resolveModelInfo(selection.provider, selection.model).catch(() => null)
          : null
        const vision = Boolean(info && Array.isArray(info.inputModalities) && info.inputModalities.includes('image'))
        if (!vision) {
          return sendJson(res, 400, { error: noVisionMessage(selection, language) })
        }
      }
      const refLabels = refs.map((_, index) => '<Picture ' + (index + 1) + '>')
      const guideFrames = await extractFrames(guide)
      const temporary = guideFrames.slice()
      let imagesSent = 0
      try {
        if (!guideFrames.length) {
          return sendJson(res, 400, { error: tr(
            '引导视频没有抽到可用帧，无法判断视频人物',
            'No usable guide-video frames could be sampled, so the video people cannot be identified.',
          ) })
        }
        const mediaParts = []
        for (let index = 0; index < refs.length; index += 1) {
          const file = refs[index]
          const bytes = await fsp.readFile(file)
          const ext = path.extname(file).toLowerCase()
          const mediaType = ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg')
          mediaParts.push({
            type: 'text',
            text: '参考图 ' + refLabels[index] + '：',
          })
          if (selection.source === 'ntr') {
            mediaParts.push({ type: 'image', data: bytes.toString('base64'), mimeType: mediaType })
          } else {
            const ref = await attachments.saveImage({ data: bytes, mediaType, name: path.basename(file) })
            mediaParts.push({ type: 'image', attachment: ref })
          }
          imagesSent += 1
        }
        for (let index = 0; index < guideFrames.length; index += 1) {
          const file = guideFrames[index]
          const bytes = await fsp.readFile(file)
          mediaParts.push({
            type: 'text',
            text: '<Video 1> 引导帧 ' + (index + 1) + '/' + guideFrames.length + '：',
          })
          if (selection.source === 'ntr') {
            mediaParts.push({ type: 'image', data: bytes.toString('base64'), mimeType: 'image/png' })
          } else {
            const ref = await attachments.saveImage({ data: bytes, mediaType: 'image/png', name: path.basename(file) })
            mediaParts.push({ type: 'image', attachment: ref })
          }
          imagesSent += 1
        }
        const withTask = (text) => [{ type: 'text', text }, ...mediaParts]
        const runModel = async (system, content, maxTokens, task = 'remake') => {
          const startedAt = Date.now()
          const parts = contentPartsOf(content)
          const base = {
            task,
            provider: selection.provider,
            model: selection.model,
            source: selection.source,
            maxTokens,
            inputChars: parts.text.length,
            images: imagesSent,
            system,
            prompt: parts.text,
          }
          try {
            const stream = streamActiveModel({
              host,
              llm,
              selection,
              system,
              content,
              temperature: 0.2,
              maxTokens,
            })
            const result = await consumeModelStream(stream, { timeoutMs: PROMPT_STREAM_TIMEOUT_MS, lang: language })
            recordLlm(Object.assign({}, base, {
              level: result.output.trim() ? 'info' : 'warn',
              durationMs: Date.now() - startedAt,
              finish: result.finishKind || '',
              usage: result.usage || null,
              outputChars: result.output.length,
              ok: true,
              output: result.output,
            }))
            return result
          } catch (error) {
            recordLlm(Object.assign({}, base, {
              level: 'error',
              durationMs: Date.now() - startedAt,
              ok: false,
              error: String((error && error.message) || error),
            }))
            const failure = new Error(String((error && error.message) || error))
            failure.status = Number(error && error.status) || 502
            throw failure
          }
        }
        const referenceList = refLabels.join('、')
        const planPrompt = [
          '用户的目标与参考图映射说明（最高优先级）：',
          idea,
          '',
          '根据引导帧、参考图和上面的说明，识别视频主人物，把每张参考图映射到目标，并只按用户明确写出的映射生成规划 JSON。',
          '可用参考图：' + referenceList + '（按上传顺序；每张图独立，没有预设配对或固定角色）。',
          '只返回规划 JSON，不要写最终提示词。',
        ].join('\n')
        const planRes = await runModel(remakePlanSystem(refs.length), withTask(planPrompt), 2200, 'remake:plan')
        const planOutput = planRes.output
        if (!planOutput.trim()) {
          diag('remake plan empty provider=' + selection.provider + '/' + selection.model + ' finish=' + (planRes.finishKind || 'none'), 'warn')
          return sendJson(res, 502, { error: emptyPromptOutputMessage(planRes.finishKind, language) })
        }
        const planObject = parseRemakeJson(planOutput)
        if (!planObject) {
          diag('remake plan invalid JSON provider=' + selection.provider + '/' + selection.model + ' out=' + planOutput.length, 'warn')
          return sendJson(res, 502, { error: tr(
            '模型返回的规划不是有效 JSON，请重试',
            'The model returned invalid planning JSON; please try again.',
          ) })
        }
        const planResult = validateRemakePlan(planObject, refs.length)
        if (!planResult.ok) {
          diag('remake plan rejected: ' + planResult.issues.join(' | '), 'warn')
          const mappingIssue = planResult.reason === 'mapping'
          return sendJson(res, 400, {
            error: mappingIssue ? tr(
              '替换关系还不明确。请写清每张参考图替换视频中的哪个人；例如“图1 → 右边的人，图2 → 左边的人”。没有明确对应时不会自动猜。',
              'The replacement mapping is not explicit. State which person each reference picture replaces, e.g. "picture 1 -> the person on the right; picture 2 -> the person on the left". The harness will not guess.',
            ) : tr(
              '无法确认视频中的主人物或参考图对应关系。请检查素材；当前只支持一个或两个主人物，且每位目标至少一张参考图。',
              'The video principal people or reference mapping could not be confirmed. Check the inputs; this version supports one or two principal people and at least one reference picture per target.',
            ),
            details: planResult.issues,
          })
        }
        const plan = planResult.plan
        const skillText = await readRemakeSkills(plan.scenario)
        const writerSystem = remakeWriterSystem({ plan, refCount: refs.length, skillText, customSkill })
        const writerTask = remakeWriterTaskText(idea, seconds)
        const parseWriter = (raw) => {
          const value = parseRemakeJson(raw)
          return value
            ? validateRemakeSections(value, plan, refs.length)
            : { ok: false, issues: ['Output is not valid JSON'], sections: null }
        }
        let writerRes = await runModel(writerSystem, withTask(writerTask), 6000, 'remake:writer')
        let writerOutput = writerRes.output
        if (!writerOutput.trim()) {
          diag('remake writer empty provider=' + selection.provider + '/' + selection.model + ' finish=' + (writerRes.finishKind || 'none'), 'warn')
          return sendJson(res, 502, { error: emptyPromptOutputMessage(writerRes.finishKind, language) })
        }
        let checked = parseWriter(writerOutput)
        let retries = 0
        if (!checked.ok) {
          retries = 1
          const repairPrompt = [
            writerTask,
            '',
            '上一次输出没有通过 harness 校验，错误：',
            ...checked.issues.map((issue) => '- ' + issue),
            '',
            '上一次输出：',
            String(writerOutput).trim().slice(0, 8000),
            '',
            '请修正后重新输出六段正文 JSON；只返回 JSON。',
          ].join('\n')
          writerRes = await runModel(writerSystem, withTask(repairPrompt), 6000, 'remake:writer-repair')
          writerOutput = writerRes.output
          if (!writerOutput.trim()) {
            diag('remake writer empty after repair provider=' + selection.provider + '/' + selection.model + ' finish=' + (writerRes.finishKind || 'none'), 'warn')
            return sendJson(res, 502, { error: emptyPromptOutputMessage(writerRes.finishKind, language) })
          }
          checked = parseWriter(writerOutput)
          if (!checked.ok) {
            diag('remake prompt rejected after repair: ' + checked.issues.join(' | '), 'warn')
            return sendJson(res, 502, {
              error: tr(
                'AI 生成的提示词没有通过校验，请重试或检查目标对应关系',
                'The generated prompt failed validation; retry or check the target mapping.',
              ),
              details: checked.issues,
            })
          }
        }
        const text = renderRemakeSections(checked.sections)
        diag('remake prompt provider=' + selection.provider + '/' + selection.model
          + ' images=' + imagesSent + ' targets=' + plan.targets.length
          + ' preservedMain=' + plan.preservedMain.length + ' retries=' + retries
          + ' scenario=' + plan.scenario)
        return sendJson(res, 200, {
          text,
          targets: plan.targets.length,
          preservedMain: plan.preservedMain.length,
          retries,
          provider: selection.provider,
          model: selection.model,
          images: imagesSent,
          note: null,
        })
      } catch (error) {
        const message = String((error && error.message) || error)
        diag('remake prompt failed: ' + message, 'error')
        return sendJson(res, error && error.status ? error.status : 500, { error: tr(
          '生成提示词失败：' + message,
          'Failed to generate the prompt: ' + message,
        ) })
      } finally {
        for (const file of temporary) {
          await fsp.rm(file, { force: true }).catch(() => undefined)
        }
      }
    }

    return false
  }
}
