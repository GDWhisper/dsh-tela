// HTTP routes for page-scoped model versions, candidate scanning, companion suggestion, prompt profiles, and legacy presets.
import {
  classifyGpuProfile,
  suggestCompanionsForCheckpoint,
  rankCandidatesForPage,
  detectPrecisionTier,
  isIdeogramKind,
  IDEOGRAM_TIER_ORDER,
} from '../../../model-recipes.js'
import { buildPresetImportDraftPatch } from '../tela-discovery.js'
import { buildModelReadiness } from '../model-readiness.js'

export function createRoutes(ctx) {
  const { runOnce, env, paths, engine, state, jobs, sseClients, engineBase, sendJson, readJsonBody, services } = ctx
  const { sampleSystem } = services.telemetry
  const { TARGET_PRESET_NAMES, listTelaShippedPresets, readTelaShippedPreset } = services.engine
  const { PAGE_DEFS, presetConfigFor, savePresetFromForm, normaliseVersion, validateVersion, scanModelCandidates, rescanModelCandidates, resolveHfCacheRoots, modelConfigPayload, saveModelVersion, setActiveModelVersion, deleteModelVersion, duplicateModelVersion, hasActiveWork } = services.modelConfig
  const { listPromptProfiles, savePromptProfiles } = services.promptProfiles

  return async function route(req, res, host, url, sub, method) {
  if (sub === '/model-config' && method === 'GET') {
      const pageId = String(url.searchParams.get('page') || 'fl')
      if (!PAGE_DEFS[pageId]) return sendJson(res, 400, { error: '未知功能：' + pageId })
    const payload = await modelConfigPayload(pageId)
    return sendJson(res, 200, payload)
  }

  if (sub === '/model-candidates' && (method === 'GET' || method === 'POST')) {
    const [candidates, sys] = await Promise.all([
      method === 'POST' ? rescanModelCandidates() : scanModelCandidates(),
      sampleSystem(),
    ])
    const gpuProfile = classifyGpuProfile(sys)
    return sendJson(res, 200, {
      candidates,
      gpuProfile,
      readiness: buildModelReadiness(PAGE_DEFS, candidates, gpuProfile),
      scanDirs: { tela: paths.models || '', comfy: paths.comfy || '', hf: resolveHfCacheRoots ? (resolveHfCacheRoots()[0] || '') : '' },
    })
  }

  if (sub === '/model-config/suggest-companions' && method === 'POST') {
    const body = await readJsonBody(req)
    const pageId = String(body.page || '')
    if (!PAGE_DEFS[pageId]) return sendJson(res, 400, { error: '未知功能：' + pageId })
    const validKinds = PAGE_DEFS[pageId].kinds.map((k) => k.id)
    const rawKind = String(body.kind || '')
    const kind = validKinds.includes(rawKind) ? rawKind : (validKinds[0] || '')
    const checkpointPath = String(body.checkpoint || '')
    const currentFiles = body.files && typeof body.files === 'object' ? body.files : {}
    const currentLoras = Array.isArray(body.loras) ? body.loras : []
    const [candidates, sys] = await Promise.all([scanModelCandidates(), sampleSystem()])
    const gpuProfile = classifyGpuProfile(sys)
    const suggestion = suggestCompanionsForCheckpoint(
      pageId, kind, checkpointPath, currentFiles, currentLoras, candidates, gpuProfile,
    )
    const detected = detectPrecisionTier(checkpointPath)
    const targetTier = isIdeogramKind(pageId, kind)
      ? (IDEOGRAM_TIER_ORDER.includes(detected) ? detected : 'int8')
      : (detected || gpuProfile.recommendedTier)
    const rankedCandidates = rankCandidatesForPage(pageId, kind, candidates, {
      targetTier,
      gpu: gpuProfile,
    })
    return sendJson(res, 200, { ok: true, suggestion, rankedCandidates, gpuProfile })
  }

  if (sub === '/model-config/save' && method === 'POST') {
      const body = await readJsonBody(req)
      const pageId = String(body.page || '')
      if (!PAGE_DEFS[pageId]) return sendJson(res, 400, { error: '未知功能：' + pageId })
      try {
        const result = await saveModelVersion(pageId, body, { dryRun: Boolean(body && body.dryRun === true) })
        return sendJson(res, 200, result)
      } catch (error) {
        return sendJson(res, (error && (error.status || error.statusCode)) || 400, {
          error: String((error && error.message) || error),
          code: (error && error.code) || undefined,
          details: (error && error.details) || undefined,
        })
      }
    }

    if (sub === '/model-config/check' && method === 'POST') {
      const body = await readJsonBody(req)
      const pageId = String(body.page || '')
      if (!PAGE_DEFS[pageId]) return sendJson(res, 400, { error: '未知功能：' + pageId })
      try {
        const result = await saveModelVersion(pageId, body, { dryRun: true })
        return sendJson(res, 200, result)
      } catch (error) {
        return sendJson(res, (error && (error.status || error.statusCode)) || 400, {
          error: String((error && error.message) || error),
          code: (error && error.code) || undefined,
          details: (error && error.details) || undefined,
        })
      }
    }

    if (sub === '/prompt-profiles' && method === 'GET') {
      return sendJson(res, 200, { promptProfiles: await listPromptProfiles() })
    }

    if (sub === '/prompt-profiles/save' && method === 'POST') {
      const body = await readJsonBody(req)
      try {
        const promptProfiles = await savePromptProfiles(body && body.profiles)
        return sendJson(res, 200, { ok: true, promptProfiles })
      } catch (error) {
        return sendJson(res, error.status || 400, { error: String((error && error.message) || error) })
      }
    }

    if (sub === '/model-config/active' && method === 'POST') {
      if (hasActiveWork()) return sendJson(res, 409, { error: '当前有任务正在运行，完成后再切换模型版本' })
      const body = await readJsonBody(req)
      const pageId = String(body.page || '')
      if (!PAGE_DEFS[pageId]) return sendJson(res, 400, { error: '未知功能：' + pageId })
      try {
        const result = await setActiveModelVersion(pageId, String(body.versionId || ''))
        return sendJson(res, 200, result)
      } catch (error) {
        return sendJson(res, error.status || 400, { error: String((error && error.message) || error) })
      }
    }

    if (sub === '/model-config/delete' && method === 'POST') {
      if (hasActiveWork()) return sendJson(res, 409, { error: '当前有任务正在运行，完成后再删除模型版本' })
      const body = await readJsonBody(req)
      const pageId = String(body.page || '')
      if (!PAGE_DEFS[pageId]) return sendJson(res, 400, { error: '未知功能：' + pageId })
      try {
        const result = await deleteModelVersion(pageId, String(body.versionId || ''))
        return sendJson(res, 200, result)
      } catch (error) {
        return sendJson(res, error.status || 400, { error: String((error && error.message) || error) })
      }
    }

    if (sub === '/model-config/duplicate' && method === 'POST') {
      const body = await readJsonBody(req)
      const pageId = String(body.page || '')
      if (!PAGE_DEFS[pageId]) return sendJson(res, 400, { error: '未知功能：' + pageId })
      try {
        const result = await duplicateModelVersion(pageId, String(body.versionId || ''))
        return sendJson(res, 200, result)
      } catch (error) {
        return sendJson(res, error.status || 400, { error: String((error && error.message) || error) })
      }
    }

    if (sub === '/models/tela-presets' && method === 'GET') {
      const result = await listTelaShippedPresets()
      return sendJson(res, 200, { ok: true, dir: result.dir, presets: result.presets })
    }

    if (sub === '/models/tela-presets/import' && method === 'POST') {
      const body = await readJsonBody(req)
      const name = String((body && body.name) || '').trim()
      const pageId = String((body && body.page) || '').trim()
      if (pageId && !PAGE_DEFS[pageId]) return sendJson(res, 400, { error: '未知功能：' + pageId })
      try {
        // Validate and read the preset before scanning model roots on disk.
        const parsed = await readTelaShippedPreset(name)
        const candidates = await scanModelCandidates()
        const targetPage = pageId || parsed.suggestedPage || ''
        const allowedRoles = targetPage && PAGE_DEFS[targetPage] ? PAGE_DEFS[targetPage].roles : undefined
        const built = buildPresetImportDraftPatch(parsed, candidates, targetPage, { allowedRoles })
        // Only advertise a suggested kind that actually exists on the target page.
        if (built.patch.kind && targetPage && PAGE_DEFS[targetPage]) {
          const validKinds = PAGE_DEFS[targetPage].kinds.map((k) => k.id)
          if (!validKinds.includes(built.patch.kind)) built.patch.kind = ''
        }
        return sendJson(res, 200, { ok: true, preset: parsed, ...built })
      } catch (error) {
        return sendJson(res, (error && (error.status || error.statusCode)) || 400, {
          error: String((error && error.message) || error),
        })
      }
    }

    if (sub === '/preset-config' && method === 'GET') {
      const target = String(url.searchParams.get('target') || 'fl')
      if (!TARGET_PRESET_NAMES[target]) return sendJson(res, 400, { error: '未知页签：' + target })
      return sendJson(res, 200, await presetConfigFor(target))
    }

    if (sub === '/preset-save' && method === 'POST') {
      const body = await readJsonBody(req)
      const target = String(body.target || '')
      try {
        const saved = await savePresetFromForm(target, body)
        return sendJson(res, 200, { ok: true, ...saved })
      } catch (error) {
        return sendJson(res, error.status || 400, { error: String((error && error.message) || error) })
      }
    }


    return false
  }
}
