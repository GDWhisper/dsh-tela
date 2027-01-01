// Pure helpers for auto-filling a brand-new model version draft from the
// GPU-recommended stack. Never overwrites non-empty slots in the draft.
import { requiredLoraRole, loraRoleMatches } from '../server/model-registry.js'

/** Return the required LoRA role still missing for this draft, or '' when satisfied. */
export function missingRequiredLoraRole(pageId, draft, loras) {
  if (!draft) return ''
  const role = requiredLoraRole(pageId, draft.kind, draft.latentRecipe)
  if (!role) return ''
  const present = (Array.isArray(loras) ? loras : []).some((row) => (
    row && loraRoleMatches(role, row.path || row.name || '')
  ))
  return present ? '' : role
}

function stackHasFiles(stack) {
  if (!stack) return false
  if (Number(stack.foundCount) > 0) return true
  return Object.values(stack.files || {}).some((value) => Boolean(String(value || '').trim()))
}

function stackFillRank(stack) {
  return stack.ready ? 2 : (stack.partial ? 1 : 0)
}

/**
 * Pick the stack to auto-fill a new draft with:
 * recommended+ready > recommended+partial > any ready > any partial.
 * Unsupported or empty stacks are ignored; returns null when nothing usable exists.
 */
export function pickAutoFillStack(stacks) {
  const usable = (Array.isArray(stacks) ? stacks : []).filter((stack) => (
    stack && stack.supported && stackHasFiles(stack)
  ))
  if (!usable.length) return null
  const pickBest = (list) => list.slice().sort((a, b) => stackFillRank(b) - stackFillRank(a))[0] || null
  return pickBest(usable.filter((stack) => stack.recommended)) || pickBest(usable)
}

/**
 * Merge stack files / recommended LoRA into a new draft, filling only empty slots.
 * Returns the next draft, the added LoRA (if any), the roles filled, and any
 * still-missing required LoRA role.
 */
export function buildAutoFilledDraft(draft, stack, pageId) {
  if (!draft || !stack) return { draft, addedLora: null, filledRoles: [], missingLora: '' }
  const kind = pageId === 'upscale' && stack.kind ? stack.kind : draft.kind
  const files = Object.assign({}, draft.files || {})
  const filledRoles = []
  for (const [role, rawPath] of Object.entries(stack.files || {})) {
    const nextPath = String(rawPath || '').trim()
    if (!nextPath) continue
    if (String(files[role] || '').trim()) continue
    files[role] = nextPath
    filledRoles.push(role)
  }
  const needsRecommendedLora = kind === 'pika'
    || kind === 'anyflow2'
    || kind === 'lightx2v'
    || kind === 'pih3'
    || (kind === 'latent' && String(draft.latentRecipe || '') === 'pika')
  let loras = Array.isArray(draft.loras) ? draft.loras.map((row) => Object.assign({}, row)) : []
  let addedLora = null
  if (stack.recommendedLora && (needsRecommendedLora || pageId === 'repaint')
    && !loras.some((row) => row && row.path)) {
    addedLora = {
      path: stack.recommendedLora.path,
      strength: stack.recommendedLora.strength ?? 1,
      apply: stack.recommendedLora.apply || stack.loraApply || 'fold',
    }
    loras = [addedLora]
  }
  const nextDraft = Object.assign({}, draft, { kind, files, loras })
  const missingLora = missingRequiredLoraRole(pageId, nextDraft, loras)
  const changed = filledRoles.length > 0 || addedLora !== null || kind !== draft.kind
  if (!changed) return { draft, addedLora: null, filledRoles, missingLora }
  return {
    draft: nextDraft,
    addedLora: addedLora ? Object.assign({}, addedLora) : null,
    filledRoles,
    missingLora,
  }
}
