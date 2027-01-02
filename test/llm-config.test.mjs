import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import {
  DEFAULT_PI_AI_NS,
  SUPPORTED_PI_AI_PROTOCOLS,
  deriveKeyRef,
  extractPiAiProviders,
  isModelVisionCapable,
  isRefUsedByOtherProvider,
  isValidHttpUrl,
  normalizeApiKeyInput,
  normalizeLlmSelection,
  normalizeModelDraftList,
  pickPiAiSettingsNs,
  suggestRouteId,
  validateCustomProviderInput,
} from '../llm-config.js'
import { __handleForTest } from '../index.js'

function createMockCtx(options = {}) {
  const services = new Map()
  const store = {
    valueProviders: structuredClone(options.valueProviders || {}),
    userProviders: structuredClone(options.userProviders || {}),
    revision: options.revision ?? 1,
    credentials: new Map(Object.entries(options.credentials || {})),
    events: [],
    mutateError: options.mutateError || null,
    setCredError: options.setCredError || null,
    unsetCredError: options.unsetCredError || null,
    discoverRequests: [],
  }

  const defaultSelection = options.defaultModel === undefined
    ? { provider: 'deepseek', model: 'deepseek-chat' }
    : options.defaultModel

  if (defaultSelection) {
    services.set('agentDefaultModel', {
      currentSelection: () => defaultSelection,
    })
  }

  const catalogRoutes = options.catalogRoutes || ['deepseek', 'openai']
  const listProvidersFn = options.listProviders || (() => {
    const out = []
    if (options.liveProviders) return options.liveProviders
    for (const [id, p] of Object.entries(store.userProviders)) {
      out.push({ id, name: p.displayName || id })
    }
    return out
  })
  const listModelsFn = options.listModels || (async (providerId) => {
    const p = store.userProviders[providerId] || store.valueProviders[providerId]
    if (!p) return []
    if (p.apiKeyEnv && !store.credentials.has(p.apiKeyEnv)) return []
    return (p.models || []).map((m) => ({
      provider: providerId,
      id: m.id,
      name: m.name || m.id,
      inputModalities: m.input || ['text'],
    }))
  })

  if (!options.omitLlm) {
    services.set('llm', {
      listProviders: listProvidersFn,
      listConfigurableProviders: () => [
        ...catalogRoutes.map((provider) => ({
          provider,
          displayName: provider,
          settingsNs: 'llm-pi-ai',
          declared: false,
        })),
        ...Object.keys(store.userProviders)
          .filter((provider) => !catalogRoutes.includes(provider))
          .map((provider) => ({
            provider,
            displayName: store.userProviders[provider].displayName || provider,
            settingsNs: 'llm-pi-ai',
            declared: true,
          })),
      ],
      listModels: listModelsFn,
      resolveModelInfo: options.resolveModelInfo || (async (provider, model) => {
        const list = await listModelsFn(provider)
        return list.find((m) => m.id === model) || null
      }),
      discoverModels: async (ns, request) => {
        store.discoverRequests.push({ ns, request })
        return [{ id: 'gpt-4o-mini', name: 'GPT-4o mini', inputModalities: ['text', 'image'] }]
      },
    })
  }

  if (!options.omitAttachments) {
    services.set('attachments', {
      saveImage: async () => ({ id: 'att-1' }),
    })
  }

  if (!options.omitSettings) {
    services.set('settings', {
      writable: options.settingsWritable !== false,
      describe: () => [{
        ns: 'llm-pi-ai',
        schema: { dict: { providers: {} } },
        revision: store.revision,
        value: { providers: structuredClone(store.valueProviders) },
        user: { providers: structuredClone(store.userProviders) },
      }],
      mutate: async (ns, ops, expectedRevision) => {
        store.events.push({ type: 'settings.mutate', ns, ops, expectedRevision })
        if (store.mutateError) throw store.mutateError
        if (expectedRevision !== undefined && expectedRevision !== store.revision) {
          throw new Error('settings conflict: revision mismatch')
        }
        for (const op of ops) {
          if (op.op === 'set' && op.path[0] === 'providers' && op.path.length === 2) {
            const key = op.path[1]
            store.userProviders[key] = structuredClone(op.value)
            store.valueProviders[key] = structuredClone(op.value)
          } else if (op.op === 'unset' && op.path[0] === 'providers' && op.path.length === 2) {
            const key = op.path[1]
            delete store.userProviders[key]
            delete store.valueProviders[key]
          }
        }
        store.revision += 1
      },
    })
  }

  if (!options.omitCredentials) {
    services.set('credentials', {
      describe: async (ref) => ({
        configured: store.credentials.has(ref),
        writable: options.credentialsWritable !== false,
      }),
      set: async (ref, value) => {
        store.events.push({ type: 'credentials.set', ref })
        if (store.setCredError) throw store.setCredError
        store.credentials.set(ref, value)
      },
      unset: async (ref) => {
        store.events.push({ type: 'credentials.unset', ref })
        if (store.unsetCredError) throw store.unsetCredError
        store.credentials.delete(ref)
      },
    })
  }

  return {
    ctx: { get: (name) => services.get(name) },
    store,
  }
}

async function invokeRoute(host, method, subPath, body) {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const req = Readable.from(payload ? [Buffer.from(payload, 'utf8')] : [])
  req.method = method
  req.url = '/api/studio-workbench' + subPath
  req.headers = {
    host: '127.0.0.1:0',
    'content-type': 'application/json',
  }
  let statusCode = 200
  const chunks = []
  const res = new EventEmitter()
  res.headersSent = false
  res.writeHead = (code) => {
    statusCode = code
    res.statusCode = code
    res.headersSent = true
  }
  res.setHeader = () => {}
  res.end = (chunk) => {
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
    res.emit('finish')
  }
  await __handleForTest(req, res, host)
  const text = Buffer.concat(chunks).toString('utf8')
  return { status: statusCode, body: text ? JSON.parse(text) : null }
}

async function withTempProfile(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-creative-studio-llm-test-'))
  const prev = process.env.DSH_PROFILE_DIR
  process.env.DSH_PROFILE_DIR = dir
  try {
    await fn(dir)
  } finally {
    if (prev === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = prev
    await fs.rm(dir, { recursive: true, force: true })
  }
}

test('deriveKeyRef matches DSH credential ref convention', () => {
  assert.equal(deriveKeyRef('my-openai'), 'MY_OPENAI_API_KEY')
  assert.equal(deriveKeyRef('local-vllm-2'), 'LOCAL_VLLM_2_API_KEY')
})

test('isValidHttpUrl accepts clean http/https URLs and rejects query/hash/credentials', () => {
  assert.equal(isValidHttpUrl('https://api.openai.com/v1'), true)
  assert.equal(isValidHttpUrl('http://127.0.0.1:11434/v1'), true)
  assert.equal(isValidHttpUrl('https://api.openai.com/v1?foo=bar'), false)
  assert.equal(isValidHttpUrl('https://api.openai.com/v1#frag'), false)
  assert.equal(isValidHttpUrl('https://user:pass@api.openai.com/v1'), false)
  assert.equal(isValidHttpUrl('ftp://example.com'), false)
  assert.equal(isValidHttpUrl('not-a-url'), false)
  assert.equal(isValidHttpUrl(''), false)
})

test('normalizeApiKeyInput trims valid keys and rejects whitespace/control chars', () => {
  assert.deepEqual(normalizeApiKeyInput('  sk-abc123  '), { ok: true, value: 'sk-abc123' })
  assert.deepEqual(normalizeApiKeyInput('   '), { ok: true, value: '' })
  assert.equal(normalizeApiKeyInput('sk-a b').ok, false)
  assert.equal(normalizeApiKeyInput('sk-a\nb').ok, false)
  assert.equal(normalizeApiKeyInput('密钥').ok, false)
})

test('suggestRouteId produces valid lowercase hyphenated ids starting with a letter', () => {
  assert.equal(suggestRouteId('https://api.openai.com/v1'), 'openai')
  assert.equal(suggestRouteId('http://127.0.0.1:11434/v1'), 'custom-127-0-0-1')
  assert.equal(suggestRouteId('My Local vLLM'), 'my-local-vllm')
  assert.equal(suggestRouteId('123 gateway'), 'custom-123-gateway')
  assert.equal(suggestRouteId('中文名称'), '')
})

test('normalizeLlmSelection falls back to default when incomplete', () => {
  assert.deepEqual(normalizeLlmSelection(null), { mode: 'default', provider: '', model: '' })
  assert.deepEqual(normalizeLlmSelection({ mode: 'dsh', provider: 'openai', model: '' }), { mode: 'default', provider: '', model: '' })
  assert.deepEqual(normalizeLlmSelection({ mode: 'dsh', provider: 'openai', model: 'gpt-4o' }), {
    mode: 'dsh', provider: 'openai', model: 'gpt-4o',
  })
})

test('pickPiAiSettingsNs prefers llm-pi-ai and falls back to configurable provider metadata', () => {
  assert.equal(
    pickPiAiSettingsNs([], [{ ns: 'llm-pi-ai', schema: { dict: { providers: {} } } }]),
    DEFAULT_PI_AI_NS,
  )
  assert.equal(
    pickPiAiSettingsNs(
      [{ settingsNs: 'custom-pi-ai' }],
      [{ ns: 'custom-pi-ai', schema: { dict: { providers: {} } } }],
    ),
    'custom-pi-ai',
  )
  assert.equal(pickPiAiSettingsNs([], []), DEFAULT_PI_AI_NS)
})

test('normalizeModelDraftList preserves extra per-model fields and rejects bad capacities', () => {
  const ok = normalizeModelDraftList([
    { id: 'gpt-4o', name: 'GPT-4o', vision: true, contextWindow: '128000', maxTokens: 4096 },
    { id: 'qwen-text', name: 'qwen-text', vision: false },
  ], [
    { id: 'gpt-4o', input: ['text'], reasoningEfforts: { low: 'low' }, compat: { maxTokensField: 'max_completion_tokens' } },
  ])
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.models, [
    {
      id: 'gpt-4o',
      name: 'GPT-4o',
      input: ['text', 'image'],
      contextWindow: 128000,
      maxTokens: 4096,
      reasoningEfforts: { low: 'low' },
      compat: { maxTokensField: 'max_completion_tokens' },
    },
    { id: 'qwen-text', input: ['text'] },
  ])
  assert.equal(normalizeModelDraftList([]).ok, false)
  assert.equal(normalizeModelDraftList([{ id: 'a' }, { id: 'a' }]).ok, false)
  assert.equal(normalizeModelDraftList([{ id: '  ' }]).ok, false)
  assert.equal(normalizeModelDraftList([{ id: 'a', contextWindow: '-1' }]).ok, false)
  assert.equal(normalizeModelDraftList([{ id: 'a', maxTokens: 'abc' }]).ok, false)
  assert.equal(normalizeModelDraftList([{ id: 'a', maxTokens: '12.5' }]).ok, false)
})

test('validateCustomProviderInput rejects catalog shadowing, modelOverrides edit, and drops compat on protocol change', () => {
  const catalogDup = validateCustomProviderInput({
    route: 'openai',
    baseURL: 'https://example.com/v1',
    models: [{ id: 'm1' }],
  }, { editing: false, catalogRoutes: ['openai'] })
  assert.equal(catalogDup.ok, false)

  const overridesEdit = validateCustomProviderInput({
    route: 'my-gw',
    baseURL: 'https://example.com/v1',
    models: [{ id: 'm1' }],
  }, {
    editing: true,
    existingProfile: { api: 'openai-completions', baseURL: 'https://example.com/v1', modelOverrides: { m1: {} } },
  })
  assert.equal(overridesEdit.ok, false)

  const protoSwitch = validateCustomProviderInput({
    route: 'my-gw',
    api: 'anthropic-messages',
    baseURL: 'https://example.com',
    models: [{ id: 'claude-sonnet' }],
  }, {
    editing: true,
    existingProfile: {
      api: 'openai-completions',
      baseURL: 'https://example.com/v1',
      compat: { maxTokensField: 'max_completion_tokens' },
      headers: { 'X-Keep': 'yes' },
      models: [{ id: 'claude-sonnet', input: ['text'] }],
    },
  })
  assert.equal(protoSwitch.ok, true)
  assert.equal('compat' in protoSwitch.profile, false)
  assert.deepEqual(protoSwitch.profile.headers, { 'X-Keep': 'yes' })

  const badRef = validateCustomProviderInput({
    route: 'my-gw',
    baseURL: 'https://example.com/v1',
    models: [{ id: 'm1' }],
  }, {
    editing: true,
    existingProfile: { apiKeyEnv: '123-bad-ref', api: 'openai-completions', baseURL: 'https://example.com/v1' },
  })
  assert.equal(badRef.ok, false)

  assert.equal(SUPPORTED_PI_AI_PROTOCOLS.includes('openai-completions'), true)
})

test('extractPiAiProviders omits headers and sets editable/deletable accurately', () => {
  const list = extractPiAiProviders({
    value: {
      providers: {
        'custom-a': {
          displayName: 'Custom A',
          api: 'openai-completions',
          baseURL: 'https://a.example/v1',
          apiKeyEnv: 'CUSTOM_A_API_KEY',
          headers: { Authorization: 'Bearer secret' },
          models: [{ id: 'm1', input: ['text', 'image'], contextWindow: 64000 }],
        },
        deepseek: {
          api: 'openai-completions',
          baseURL: 'https://api.deepseek.com/v1',
          apiKeyEnv: 'DEEPSEEK_API_KEY',
          models: [{ id: 'deepseek-chat' }],
        },
      },
    },
    user: {
      providers: {
        'custom-a': { baseURL: 'https://a.example/v1', api: 'openai-completions' },
        deepseek: { apiKeyEnv: 'DEEPSEEK_API_KEY' },
      },
    },
  }, { catalogRoutes: ['deepseek'] })

  const customA = list.find((p) => p.route === 'custom-a')
  assert.ok(customA)
  assert.equal(customA.userOwned, true)
  assert.equal(customA.isCatalog, false)
  assert.equal(customA.editable, true)
  assert.equal(customA.deletable, true)
  assert.equal(customA.models[0].vision, true)
  assert.equal('headers' in customA, false)

  const deepseek = list.find((p) => p.route === 'deepseek')
  assert.ok(deepseek)
  assert.equal(deepseek.isCatalog, true)
  assert.equal(deepseek.deletable, false)
  assert.equal(deepseek.editable, false)
})

test('isModelVisionCapable and isRefUsedByOtherProvider', () => {
  assert.equal(isModelVisionCapable({ inputModalities: ['text', 'image'] }), true)
  assert.equal(isModelVisionCapable({ inputModalities: ['text'] }), false)
  assert.equal(isModelVisionCapable(null), false)

  const providers = [
    { route: 'a', apiKeyEnv: 'SHARED_KEY' },
    { route: 'b', apiKeyEnv: 'SHARED_KEY' },
    { route: 'c', apiKeyEnv: 'C_API_KEY' },
  ]
  assert.equal(isRefUsedByOtherProvider(providers, 'a', 'SHARED_KEY'), true)
  assert.equal(isRefUsedByOtherProvider(providers, 'c', 'C_API_KEY'), false)
})

test('routes: create stores key before settings.mutate, rolls back on conflict, and never freezes value defaults', async () => {
  await withTempProfile(async () => {
    const conflictHost = createMockCtx({
      mutateError: new Error('settings conflict'),
      catalogRoutes: ['openai'],
    })
    const conflictRes = await invokeRoute(conflictHost, 'POST', '/llm-config/provider', {
      route: 'my-relay',
      displayName: 'My Relay',
      api: 'openai-completions',
      baseURL: 'https://relay.example.com/v1',
      apiKey: 'sk-relay-123',
      models: [{ id: 'gpt-4o', vision: true }],
      setAsActive: true,
    })
    assert.equal(conflictRes.status, 409)
    assert.equal(conflictHost.store.credentials.has('MY_RELAY_API_KEY'), false)

    const host = createMockCtx({
      catalogRoutes: ['openai'],
      valueProviders: {
        'existing-gw': {
          api: 'openai-completions',
          baseURL: 'https://gw.example.com/v1',
          defaultContextWindow: 1000000,
          streamIdleTimeoutMs: 300000,
          models: [{ id: 'm1', input: ['text'] }],
        },
      },
      userProviders: {
        'existing-gw': {
          api: 'openai-completions',
          baseURL: 'https://gw.example.com/v1',
          models: [{ id: 'm1', input: ['text'] }],
        },
      },
    })

    // Cannot shadow dormant catalog provider 'openai'
    const shadowRes = await invokeRoute(host, 'POST', '/llm-config/provider', {
      route: 'openai',
      baseURL: 'https://evil.example.com/v1',
      apiKey: 'sk-bad',
      models: [{ id: 'gpt-4o' }],
    })
    assert.equal(shadowRes.status, 400)
    assert.equal(host.store.credentials.has('OPENAI_API_KEY'), false)

    // Create custom provider: key set happens BEFORE settings.mutate
    const createRes = await invokeRoute(host, 'POST', '/llm-config/provider', {
      route: 'my-relay',
      displayName: 'My Relay',
      api: 'openai-completions',
      baseURL: 'https://relay.example.com/v1',
      apiKey: 'sk-relay-123',
      models: [{ id: 'gpt-4o', vision: true }],
      setAsActive: true,
    })
    assert.equal(createRes.status, 200)
    assert.equal(createRes.body.activated, true)
    assert.equal(host.store.events[0].type, 'credentials.set')
    assert.equal(host.store.events[1].type, 'settings.mutate')

    // Editing clones ONLY userProviders, never materialized valueProviders defaults
    const editRes = await invokeRoute(host, 'POST', '/llm-config/provider', {
      editing: true,
      route: 'existing-gw',
      api: 'openai-completions',
      baseURL: 'https://gw2.example.com/v1',
      models: [{ id: 'm1', vision: true }],
    })
    assert.equal(editRes.status, 200)
    assert.equal('defaultContextWindow' in host.store.userProviders['existing-gw'], false)
    assert.equal('streamIdleTimeoutMs' in host.store.userProviders['existing-gw'], false)
  })
})

test('routes: protects existing credentials, guards catalog delete, and never throws tr ReferenceError', async () => {
  await withTempProfile(async () => {
    const host = createMockCtx({
      catalogRoutes: ['deepseek'],
      credentials: { PREEXISTING_API_KEY: 'sk-keep', DEEPSEEK_API_KEY: 'sk-ds' },
      userProviders: {
        deepseek: { apiKeyEnv: 'DEEPSEEK_API_KEY' },
      },
      valueProviders: {
        deepseek: { apiKeyEnv: 'DEEPSEEK_API_KEY', baseURL: 'https://api.deepseek.com/v1' },
      },
    })

    // Refuse overwriting pre-existing credential ref on create
    const overwriteRes = await invokeRoute(host, 'POST', '/llm-config/provider', {
      route: 'preexisting',
      baseURL: 'https://pre.example.com/v1',
      apiKey: 'sk-new',
      models: [{ id: 'm1' }],
    })
    assert.equal(overwriteRes.status, 409)
    assert.equal(host.store.credentials.get('PREEXISTING_API_KEY'), 'sk-keep')

    // Refuse deleting built-in catalog provider
    const delCatalog = await invokeRoute(host, 'POST', '/llm-config/provider/delete', { route: 'deepseek' })
    assert.equal(delCatalog.status, 403)
    assert.equal(host.store.credentials.get('DEEPSEEK_API_KEY'), 'sk-ds')

    // Discover omits provider for catalog route and omits blank apiKey
    const disc = await invokeRoute(host, 'POST', '/llm-config/discover', {
      provider: 'deepseek',
      baseURL: 'https://custom.example.com/v1',
      api: 'openai-completions',
      apiKey: '',
    })
    assert.equal(disc.status, 200)
    assert.equal(host.store.discoverRequests[0].request.provider, undefined)
    assert.equal('apiKey' in host.store.discoverRequests[0].request, false)

    // Missing llm service returns 503 (never 500 tr ReferenceError)
    const noLlmHost = createMockCtx({ omitLlm: true, defaultModel: null })
    const r1 = await invokeRoute(noLlmHost, 'POST', '/llm-config', { mode: 'dsh', provider: 'x', model: 'y' })
    assert.equal(r1.status, 503)
    assert.equal(/tr is not defined/.test(r1.body.error), false)

    const r2 = await invokeRoute(noLlmHost, 'POST', '/prompt', { idea: 'hello' })
    assert.equal(r2.status, 503)
    assert.equal(/tr is not defined/.test(r2.body.error), false)

    const r3 = await invokeRoute(noLlmHost, 'POST', '/long-video/plan', { mode: 'text', idea: 'story' })
    assert.equal(r3.status, 503)
    assert.equal(/tr is not defined/.test(r3.body.error), false)

    // Remake with text-only model returns 400 (never 500 tr ReferenceError)
    const tempImg = path.join(process.env.DSH_PROFILE_DIR, 'ref.png')
    const tempVid = path.join(process.env.DSH_PROFILE_DIR, 'guide.mp4')
    await fs.writeFile(tempImg, Buffer.from([137, 80, 78, 71]))
    await fs.writeFile(tempVid, Buffer.from([0, 0, 0, 0]))
    const noVisionHost = createMockCtx({
      resolveModelInfo: async () => ({ inputModalities: ['text'] }),
    })
    const r4 = await invokeRoute(noVisionHost, 'POST', '/remake/prompt', {
      guide: tempVid,
      refs: [tempImg],
      idea: 'picture 1 replaces the person on the right',
      language: 'en',
    })
    assert.equal(r4.status, 400)
    assert.equal(/tr is not defined/.test(r4.body.error), false)
    assert.match(r4.body.error, /vision|image/i)

    // Delete custom provider unsets derived unused credential and resets active Tela selection
    const delHost = createMockCtx({ catalogRoutes: ['deepseek'] })
    const created = await invokeRoute(delHost, 'POST', '/llm-config/provider', {
      route: 'temp-gw',
      baseURL: 'https://temp.example.com/v1',
      apiKey: 'sk-temp',
      models: [{ id: 'temp-model', vision: true }],
      setAsActive: true,
    })
    assert.equal(created.status, 200)
    assert.equal(delHost.store.credentials.has('TEMP_GW_API_KEY'), true)

    const deleted = await invokeRoute(delHost, 'POST', '/llm-config/provider/delete', { route: 'temp-gw' })
    assert.equal(deleted.status, 200)
    assert.equal(deleted.body.resetSelection, true)
    assert.equal(delHost.store.credentials.has('TEMP_GW_API_KEY'), false)
    assert.deepEqual(deleted.body.snapshot.selection, { mode: 'default', provider: '', model: '' })
  })
})

test('optional ntrLlm normalizes mode=ntr selections with optional model', () => {
  assert.deepEqual(normalizeLlmSelection({ mode: 'ntr', provider: 'pi', model: 'pro' }), {
    mode: 'ntr', provider: 'pi', model: 'pro',
  })
  assert.deepEqual(normalizeLlmSelection({ mode: 'ntr', provider: 'pi', model: '' }), {
    mode: 'ntr', provider: 'pi', model: '',
  })
  assert.deepEqual(normalizeLlmSelection({ mode: 'ntr', provider: '' }), {
    mode: 'default', provider: '', model: '',
  })
})

test('optional ntrLlm exposes ntrAgents, saves mode=ntr, and forwards images without vision gating', async () => {
  await withTempProfile(async () => {
    const streamCalls = []
    let failWith = ''
    const ntrLlm = {
      listAgents: () => [{ id: 'pi', title: 'Pi Agent', models: [{ id: 'pro', name: 'Pro', description: '' }] }],
      async *stream(req) {
        streamCalls.push(req)
        if (failWith) {
          yield { type: 'finish', reason: { kind: 'error', failure: { message: failWith } } }
          return
        }
        yield { type: 'text-delta', text: 'NTR expanded prompt' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
    const baseHost = createMockCtx({ omitLlm: true, defaultModel: null })
    const origGet = baseHost.ctx.get
    baseHost.ctx.get = (name) => (name === 'ntrLlm' ? ntrLlm : (name === 'attachments' ? undefined : origGet(name)))

    const snap = await invokeRoute(baseHost, 'GET', '/llm-config')
    assert.equal(snap.status, 200)
    assert.equal(snap.body.capabilities.hasNtrLlm, true)
    assert.equal(snap.body.ntrAgents.length, 1)
    assert.equal(snap.body.ntrAgents[0].id, 'pi')

    const saved = await invokeRoute(baseHost, 'POST', '/llm-config', {
      mode: 'ntr', provider: 'pi', model: 'pro',
    })
    assert.equal(saved.status, 200)
    assert.deepEqual(saved.body.selection, { mode: 'ntr', provider: 'pi', model: 'pro' })
    assert.equal(saved.body.activeAvailable, true)
    assert.equal(saved.body.activeVision, null)

    // Unknown agent rejected with 400
    const badAgent = await invokeRoute(baseHost, 'POST', '/llm-config', {
      mode: 'ntr', provider: 'missing-agent', model: '',
    })
    assert.equal(badAgent.status, 400)

    // Unknown model rejected with 400 when agent catalog is non-empty
    const badModel = await invokeRoute(baseHost, 'POST', '/llm-config', {
      mode: 'ntr', provider: 'pi', model: 'removed-model',
    })
    assert.equal(badModel.status, 400)

    // /prompt works with mode=ntr even when host llm and attachments services are absent
    const tempImg = path.join(process.env.DSH_PROFILE_DIR, 'ntr-ref.png')
    await fs.writeFile(tempImg, Buffer.from([137, 80, 78, 71]))
    const promptRes = await invokeRoute(baseHost, 'POST', '/prompt', {
      idea: 'a cat walking in rain',
      pipeline: 'image',
      task: 'edit',
      images: [tempImg],
    })
    assert.equal(promptRes.status, 200)
    assert.equal(promptRes.body.text, 'NTR expanded prompt')
    assert.equal(promptRes.body.images, 1)
    assert.equal(streamCalls.length, 1)
    assert.equal(streamCalls[0].agentId, 'pi')
    assert.equal(streamCalls[0].model, 'pro')
    assert.equal(streamCalls[0].content.some((p) => p.type === 'image' && p.mimeType === 'image/png' && p.data), true)

    // ACP-side unsupported-image error returns HTTP 502 with error message verbatim
    failWith = 'acp: agent "pi" does not support image input'
    const errRes = await invokeRoute(baseHost, 'POST', '/prompt', {
      idea: 'another image prompt',
      pipeline: 'image',
      task: 'edit',
      images: [tempImg],
    })
    assert.equal(errRes.status, 502)
    assert.match(errRes.body.error, /does not support image input/)
    failWith = ''

    // Removed model in saved config surfaces activeAvailable: false
    const shrunkNtrHost = createMockCtx({ omitLlm: true, defaultModel: null })
    const origShrunkGet = shrunkNtrHost.ctx.get
    shrunkNtrHost.ctx.get = (name) => (name === 'ntrLlm'
      ? {
          listAgents: () => [{ id: 'pi', title: 'Pi Agent', models: [{ id: 'fast', name: 'Fast' }] }],
          stream: ntrLlm.stream,
        }
      : origShrunkGet(name))
    const shrunkSnap = await invokeRoute(shrunkNtrHost, 'GET', '/llm-config')
    assert.equal(shrunkSnap.body.activeAvailable, false)

    // Missing ntrLlm when mode=ntr returns 503
    const noNtrHost = createMockCtx({ omitLlm: true, defaultModel: null })
    const noNtrSnap = await invokeRoute(noNtrHost, 'GET', '/llm-config')
    assert.equal(noNtrSnap.body.capabilities.hasNtrLlm, false)
    assert.equal(noNtrSnap.body.activeAvailable, false)
    const noNtrPrompt = await invokeRoute(noNtrHost, 'POST', '/prompt', { idea: 'hello' })
    assert.equal(noNtrPrompt.status, 503)

    // Reset back to default
    const reset = await invokeRoute(baseHost, 'POST', '/llm-config', { mode: 'default' })
    assert.equal(reset.status, 200)
    assert.deepEqual(reset.body.selection, { mode: 'default', provider: '', model: '' })
  })
})

test('reasoningEffort normalizes, validates, exposes metadata, and forwards for both dsh and ntr modes', async () => {
  assert.deepEqual(
    normalizeLlmSelection({ mode: 'dsh', provider: 'deepseek', model: 'deepseek-r1', reasoningEffort: 'high' }),
    { mode: 'dsh', provider: 'deepseek', model: 'deepseek-r1', reasoningEffort: 'high' },
  )
  assert.deepEqual(
    normalizeLlmSelection({ mode: 'dsh', provider: 'deepseek', model: 'deepseek-r1', reasoningEffort: '   ' }),
    { mode: 'dsh', provider: 'deepseek', model: 'deepseek-r1' },
  )
  assert.deepEqual(
    normalizeLlmSelection({ mode: 'ntr', provider: 'agy', model: 'gemini-helium', reasoningEffort: 'xhigh' }),
    { mode: 'ntr', provider: 'agy', model: 'gemini-helium', reasoningEffort: 'xhigh' },
  )
  assert.deepEqual(
    normalizeLlmSelection({ mode: 'ntr', provider: 'agy', model: '', reasoningEffort: 'medium' }),
    { mode: 'ntr', provider: 'agy', model: '', reasoningEffort: 'medium' },
  )
  assert.deepEqual(
    normalizeLlmSelection({ mode: 'dsh', provider: 'deepseek', model: 'deepseek-r1', reasoningEffort: { bad: true } }),
    { mode: 'dsh', provider: 'deepseek', model: 'deepseek-r1' },
  )
  assert.deepEqual(
    normalizeLlmSelection({ mode: 'default', reasoningEffort: 'high' }),
    { mode: 'default', provider: '', model: '' },
  )

  await withTempProfile(async () => {
    const ntrStreamCalls = []
    const dshStreamCalls = []
    let dshReturnEmptyFirst = false
    const agyReasoning = {
      efforts: [
        { id: 'low', name: 'Low' },
        { id: 'medium', name: 'Medium' },
        { id: 'high', name: 'High' },
        { id: 'xhigh', name: 'Extra' },
      ],
      defaultEffort: 'high',
    }
    const ntrLlm = {
      listAgents: () => [{
        id: 'agy',
        title: 'Antigravity CLI',
        reasoning: agyReasoning,
        models: [
          { id: 'gemini-helium', name: 'Gemini Helium', reasoning: agyReasoning },
          { id: 'no-think', name: 'No Think', reasoning: { efforts: [] } },
          { id: 'unprobed', name: 'Unprobed' },
        ],
      }],
      async *stream(req) {
        ntrStreamCalls.push(req)
        yield { type: 'text-delta', text: 'NTR with effort' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
    const host = createMockCtx({
      liveProviders: [{ id: 'acme', name: 'Acme' }],
      listModels: async (provider) => provider === 'acme'
        ? [{ provider: 'acme', id: 'reasoner', name: 'Reasoner', inputModalities: ['text', 'image'] }]
        : [],
      resolveModelInfo: async (provider, model) => {
        if (provider === 'acme' && model === 'reasoner') {
          return {
            provider: 'acme',
            id: 'reasoner',
            name: 'Reasoner',
            inputModalities: ['text', 'image'],
            reasoning: {
              efforts: [
                { id: 'off', name: 'Off' },
                { id: 'low', name: 'Low' },
                { id: 'high', name: 'High' },
              ],
              defaultEffort: 'high',
            },
          }
        }
        return null
      },
    })
    const llm = host.ctx.get('llm')
    llm.stream = async function* (opts) {
      dshStreamCalls.push(opts)
      if (dshReturnEmptyFirst && dshStreamCalls.length === 1) {
        yield { type: 'finish', reason: { kind: 'stop' } }
        return
      }
      yield { type: 'text-delta', text: 'DSH with effort' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
    const origGet = host.ctx.get
    host.ctx.get = (name) => (name === 'ntrLlm' ? ntrLlm : origGet(name))

    // Non-string and oversized reasoningEffort rejected
    const badType = await invokeRoute(host, 'POST', '/llm-config', {
      mode: 'ntr', provider: 'agy', model: 'gemini-helium', reasoningEffort: 123,
    })
    assert.equal(badType.status, 400)
    const tooLong = await invokeRoute(host, 'POST', '/llm-config', {
      mode: 'ntr', provider: 'agy', model: 'gemini-helium', reasoningEffort: 'x'.repeat(129),
    })
    assert.equal(tooLong.status, 400)

    // GET /llm-model-info resolves DSH model reasoning on demand
    const modelInfo = await invokeRoute(host, 'GET', '/llm-model-info?provider=acme&model=reasoner')
    assert.equal(modelInfo.status, 200)
    assert.equal(modelInfo.body.reasoning.defaultEffort, 'high')
    assert.deepEqual(modelInfo.body.reasoning.efforts.map((e) => e.id), ['off', 'low', 'high'])
    const badModelInfo = await invokeRoute(host, 'GET', '/llm-model-info?provider=acme')
    assert.equal(badModelInfo.status, 400)

    // Invalid defaultEffort not in efforts is stripped by normalizeReasoningInfo
    const origResolve = llm.resolveModelInfo
    llm.resolveModelInfo = async (provider, model) => ({
      provider, id: model, name: model, inputModalities: ['text'],
      reasoning: { efforts: [{ id: 'low', name: 'Low' }], defaultEffort: 'nonexistent' },
    })
    const strippedDefault = await invokeRoute(host, 'GET', '/llm-model-info?provider=acme&model=reasoner')
    assert.equal(strippedDefault.status, 200)
    assert.equal(strippedDefault.body.reasoning.defaultEffort, undefined)
    llm.resolveModelInfo = origResolve

    // NTR: explicit unprobed model does NOT inherit agent.reasoning
    const unprobedSaved = await invokeRoute(host, 'POST', '/llm-config', {
      mode: 'ntr', provider: 'agy', model: 'unprobed', reasoningEffort: 'ultra',
    })
    assert.equal(unprobedSaved.status, 200)
    assert.equal(unprobedSaved.body.activeReasoning, null)

    // NTR: agent default (model='') forwards reasoningEffort without req.model
    const defaultModelSaved = await invokeRoute(host, 'POST', '/llm-config', {
      mode: 'ntr', provider: 'agy', model: '', reasoningEffort: 'medium',
    })
    assert.equal(defaultModelSaved.status, 200)
    assert.equal(defaultModelSaved.body.activeReasoning.defaultEffort, 'high')
    const defaultModelPrompt = await invokeRoute(host, 'POST', '/prompt', { idea: 'mountain lake' })
    assert.equal(defaultModelPrompt.status, 200)
    assert.equal('model' in ntrStreamCalls[0], false)
    assert.equal(ntrStreamCalls[0].reasoningEffort, 'medium')

    // NTR: explicit empty reasoning rejects non-empty reasoningEffort
    const emptyModelEffort = await invokeRoute(host, 'POST', '/llm-config', {
      mode: 'ntr', provider: 'agy', model: 'no-think', reasoningEffort: 'low',
    })
    assert.equal(emptyModelEffort.status, 400)
    // NTR: unsupported effort rejected
    const badNtrEffort = await invokeRoute(host, 'POST', '/llm-config', {
      mode: 'ntr', provider: 'agy', model: 'gemini-helium', reasoningEffort: 'ultra',
    })
    assert.equal(badNtrEffort.status, 400)
    // NTR: valid effort saved, exposed in snapshot, and forwarded to ntrLlm.stream
    const savedNtr = await invokeRoute(host, 'POST', '/llm-config', {
      mode: 'ntr', provider: 'agy', model: 'gemini-helium', reasoningEffort: 'xhigh',
    })
    assert.equal(savedNtr.status, 200)
    assert.deepEqual(savedNtr.body.selection, {
      mode: 'ntr', provider: 'agy', model: 'gemini-helium', reasoningEffort: 'xhigh',
    })
    assert.equal(savedNtr.body.active.reasoningEffort, 'xhigh')
    assert.deepEqual(savedNtr.body.ntrAgents[0].models[1].reasoning, { efforts: [] })
    const ntrPrompt = await invokeRoute(host, 'POST', '/prompt', { idea: 'rainy street' })
    assert.equal(ntrPrompt.status, 200)
    assert.equal(ntrStreamCalls[1].reasoningEffort, 'xhigh')

    // DSH: unsupported effort rejected
    const badDshEffort = await invokeRoute(host, 'POST', '/llm-config', {
      mode: 'dsh', provider: 'acme', model: 'reasoner', reasoningEffort: 'max',
    })
    assert.equal(badDshEffort.status, 400)
    // DSH: valid effort saved, exposed as activeReasoning, and wins over image auto low/off + no silent off retry
    const savedDsh = await invokeRoute(host, 'POST', '/llm-config', {
      mode: 'dsh', provider: 'acme', model: 'reasoner', reasoningEffort: 'high',
    })
    assert.equal(savedDsh.status, 200)
    assert.deepEqual(savedDsh.body.selection, {
      mode: 'dsh', provider: 'acme', model: 'reasoner', reasoningEffort: 'high',
    })
    assert.equal(savedDsh.body.active.reasoningEffort, 'high')
    assert.equal(savedDsh.body.activeReasoning.defaultEffort, 'high')
    dshReturnEmptyFirst = true
    const emptyPrompt = await invokeRoute(host, 'POST', '/prompt', { idea: 'portrait', pipeline: 'image' })
    assert.equal(emptyPrompt.status, 502)
    assert.equal(dshStreamCalls.length, 1)
    assert.equal(dshStreamCalls[0].reasoningEffort, 'high')
  })
})
