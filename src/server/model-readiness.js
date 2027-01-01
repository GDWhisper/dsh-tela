// Pure readiness projection over buildRecommendedStacks() so the model-config
// overview can show what the GPU-recommended stack for each page/kind still lacks.
import { buildRecommendedStacks } from '../../model-recipes.js'
import { requiredLoraRole, loraRoleMatches } from './model-registry.js'

function supportedStacks(stacks) {
  return (Array.isArray(stacks) ? stacks : []).filter((stack) => stack && stack.supported)
}

function stackHasFiles(stack) {
  if (!stack) return false
  if (Number(stack.foundCount) > 0) return true
  return Object.values(stack.files || {}).some((value) => Boolean(String(value || '').trim()))
}

function stacksForKind(supported, kindId) {
  const byKind = supported.filter((stack) => stack.kind && kindId && stack.kind === kindId)
  return byKind.length ? byKind : supported
}

function pickReadinessStack(pool) {
  if (!pool.length) return null
  return pool.find((stack) => stack.recommended)
    || pool.find((stack) => stackHasFiles(stack))
    || pool[0]
}

/** Summarize the recommended stack of one model kind for the overview card. */
export function summarizeKindReadiness(kind, stacks, options = {}) {
  const supported = supportedStacks(stacks)
  const pool = stacksForKind(supported, kind.id)
  const chosen = pickReadinessStack(pool)
  const missingRoles = chosen && Array.isArray(chosen.missingRoles) ? chosen.missingRoles.slice() : []
  let foundCount = chosen ? Number(chosen.foundCount) || 0 : 0
  let requiredCount = chosen ? Number(chosen.requiredCount) || 0 : 0
  let status = 'unsupported'
  if (chosen) {
    // The latent stack targets the Pika two-stage recipe, which requires a Pika LoRA.
    const role = options.pageId ? requiredLoraRole(options.pageId, kind.id, kind.id === 'latent' ? 'pika' : '') : ''
    if (role) {
      requiredCount += 1
      const loras = options.candidates && Array.isArray(options.candidates.lora) ? options.candidates.lora : []
      const hasLora = loras.some((row) => row && loraRoleMatches(role, (row && (row.path || row.name)) || ''))
      if (hasLora) foundCount += 1
      else missingRoles.push(role)
    }
    status = missingRoles.length === 0 ? 'ready' : (foundCount > 0 ? 'partial' : 'missing')
  }
  return {
    kindId: kind.id,
    label: kind.label,
    status,
    stackId: chosen ? chosen.id : '',
    stackLabel: chosen ? chosen.label : '',
    stackLabelEn: chosen ? (chosen.labelEn || chosen.label) : '',
    tier: chosen ? (chosen.tier || '') : '',
    stackRecommended: Boolean(chosen && chosen.recommended),
    foundCount,
    requiredCount,
    missingRoles,
    missingCount: missingRoles.length,
    readyStackIds: pool.filter((stack) => stack.ready).map((stack) => stack.id),
  }
}

/** Build a page/kind readiness summary from scanned candidates and the GPU profile. */
export function buildModelReadiness(pageDefs, candidates, gpuProfile) {
  const pages = []
  const summary = {
    totalKinds: 0,
    readyKinds: 0,
    partialKinds: 0,
    missingKinds: 0,
    unsupportedKinds: 0,
  }
  for (const [pageId, def] of Object.entries(pageDefs || {})) {
    const kinds = []
    for (const kind of (def && Array.isArray(def.kinds) ? def.kinds : [])) {
      const stacks = buildRecommendedStacks(pageId, kind.id, candidates || {}, gpuProfile)
      const item = summarizeKindReadiness(kind, stacks, { pageId, candidates: candidates || {} })
      kinds.push(item)
      summary.totalKinds += 1
      if (item.status === 'ready') summary.readyKinds += 1
      else if (item.status === 'partial') summary.partialKinds += 1
      else if (item.status === 'missing') summary.missingKinds += 1
      else summary.unsupportedKinds += 1
    }
    pages.push({
      pageId,
      label: (def && def.label) || pageId,
      kinds,
      totalKinds: kinds.length,
      readyKinds: kinds.filter((item) => item.status === 'ready').length,
      partialKinds: kinds.filter((item) => item.status === 'partial').length,
    })
  }
  return { summary, pages }
}
