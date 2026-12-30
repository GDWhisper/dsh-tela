// Pure runtime discovery helpers for Tela's GET /v1/models response and shipped presets/*.txt.
// Zero Node built-in imports so both backend services and tests/client bundles can share it.

import {
  MODEL_PATH_KEYS,
  isKnownTelaFamily,
  baseNameLower,
  detectPrecisionTier,
  isAnyFlow2File,
  isFastH3File,
  isLightX2VFile,
  isPiH3OverlayFile,
  isDwdAdapterFile,
  detectCheckpointFamilyFlags,
} from './model-registry.js'
import { LORA_APPLY_MODES, normalizeLoraStrength } from './lora-rules.js'

export const PRESET_MODEL_FILE_KEYS = Object.freeze({
  checkpoint: 'checkpoint',
  'text-encoder': 'textEncoder',
  'video-vae': 'videoVae',
  'video-vae-decode': 'videoVae',
  'audio-vae': 'audioVae',
  'image-vae': 'imageVae',
  vae: 'imageVae',
  'dwd-adapter': 'dwdAdapter',
  'plato-key': 'platoKey',
  controlnet: 'controlnet',
  upscaler: 'upscaler',
})

const CAPABILITY_KEYS = Object.freeze(['image', 'video', 'audio', 'controlnet', 'dials', 'spectral'])
const MODEL_PATH_KEYS_SET = new Set(MODEL_PATH_KEYS)
const WINDOWS_RESERVED_NAME_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i

export const KNOWN_STANDARD_PARAM_KEYS = new Set([
  'steps', 'knots', 'sampler', 'cfg', 'shift', 'spark',
  'remake', 'audio', 'megapixels', 'keyframe-until', 'ref-tokens',
  'spectral', 'guidance', 'slg', 'prompt-neg', 'snapback',
])

/** Normalize GET /v1/models payload (array or { data: [...] }) into deduplicated records. */
export function normalizeServedModels(payload) {
  const list = Array.isArray(payload)
    ? payload
    : (payload && Array.isArray(payload.data) ? payload.data : [])
  const seen = new Set()
  const out = []
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue
    const id = String(raw.id || raw.name || '').trim()
    if (!id) continue
    const dedupeKey = id.toLowerCase()
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    const family = String(raw.family || '').trim().toLowerCase()
    const rawCaps = raw.capabilities && typeof raw.capabilities === 'object' ? raw.capabilities : {}
    const capabilities = {}
    for (const key of CAPABILITY_KEYS) {
      if (typeof rawCaps[key] === 'boolean') capabilities[key] = rawCaps[key]
    }
    const bytes = Number(raw.bytes)
    const defaultFps = Number(raw.default_fps ?? raw.defaultFps)
    out.push({
      id,
      family,
      format: String(raw.format || '').trim().toLowerCase(),
      bytes: Number.isFinite(bytes) && bytes > 0 ? bytes : 0,
      upscaler: Boolean(raw.upscaler),
      defaultFps: Number.isFinite(defaultFps) && defaultFps > 0 ? defaultFps : 0,
      capabilities,
      knownFamily: family ? isKnownTelaFamily(family) : true,
    })
  }
  return out
}

/** Collect families reported by /v1/models that this plugin build does not recognize yet. */
export function summarizeUnknownFamilies(servedModels) {
  const byFamily = new Map()
  for (const row of Array.isArray(servedModels) ? servedModels : []) {
    if (!row || !row.family || row.knownFamily) continue
    let entry = byFamily.get(row.family)
    if (!entry) {
      entry = { family: row.family, models: [], capabilities: {} }
      byFamily.set(row.family, entry)
    }
    if (row.id && !entry.models.includes(row.id) && entry.models.length < 8) {
      entry.models.push(row.id)
    }
    for (const [key, val] of Object.entries(row.capabilities || {})) {
      if (val === true) entry.capabilities[key] = true
    }
  }
  return [...byFamily.values()]
}

/** Parse a `lora=file[:strength[:apply]]` spec safely on Windows paths (split from right). */
export function parsePresetLoraSpec(raw) {
  const text = String(raw || '').trim()
  if (!text || /^(?:none|off)$/i.test(text)) return null
  const match = /^(.+):([+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+))(?::([A-Za-z]+))?$/.exec(text)
  if (!match) return { file: text, strength: 1, apply: '' }
  const rawApply = String(match[3] || '').toLowerCase()
  const apply = LORA_APPLY_MODES.includes(rawApply) ? rawApply : ''
  return {
    file: match[1].trim(),
    strength: normalizeLoraStrength(match[2], 1),
    apply,
  }
}

/** Return true when a preset filename is a plain single-segment .txt file (no traversal or device names). */
export function isSafePresetFileName(name) {
  if (typeof name !== 'string') return false
  // Reject leading/trailing whitespace so Win32 APIs cannot strip it to match a different name.
  if (!name || name !== name.trim()) return false
  if (!name.toLowerCase().endsWith('.txt')) return false
  if (name.includes('/') || name.includes('\\') || name.includes('..') || name.includes(':')) return false
  if (/[\x00-\x1f\x7f]/.test(name)) return false
  if (WINDOWS_RESERVED_NAME_RE.test(name)) return false
  return true
}

function inferVideoKindFromPaths(filePaths, presetName) {
  const candidates = [...filePaths, presetName].filter(Boolean)
  if (candidates.some((p) => isAnyFlow2File(p))) return 'anyflow2'
  if (candidates.some((p) => isFastH3File(p))) return 'fasth3'
  if (candidates.some((p) => isLightX2VFile(p))) return 'lightx2v'
  if (candidates.some((p) => isDwdAdapterFile(baseNameLower(p)))) return 'dwd'
  if (candidates.some((p) => isPiH3OverlayFile(p))) return 'pih3'
  return ''
}

/** Parse a Tela shipped preset (.txt) into file slots, LoRAs, pass-through params, and hints. */
export function parseTelaPresetText(text, meta = {}) {
  const rawText = String(text || '').replace(/^\uFEFF/, '')
  const lines = rawText.split(/\r?\n/)
  const rawMap = {}
  const loras = []
  let clearLoras = false
  let title = ''
  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue
    if (trimmed.startsWith('#')) {
      if (!title && /^#\s*(?:名称|名字|title|name)\s*[:：=]/i.test(trimmed)) {
        title = trimmed.replace(/^#\s*(?:名称|名字|title|name)\s*[:：=]\s*/i, '').trim()
      }
      continue
    }
    const eq = trimmed.indexOf('=')
    if (eq < 1) continue
    const key = trimmed.slice(0, eq).trim().toLowerCase()
    const value = trimmed.slice(eq + 1).trim()
    if (!key) continue
    if (key === 'lora') {
      const parsed = parsePresetLoraSpec(value)
      if (parsed) {
        loras.push(parsed)
        clearLoras = false
      } else if (/^(?:none|off)$/i.test(value)) {
        loras.length = 0
        clearLoras = true
      }
      continue
    }
    rawMap[key] = value
  }

  const files = {}
  const params = {}
  for (const [key, value] of Object.entries(rawMap)) {
    if (!value) continue
    if (Object.prototype.hasOwnProperty.call(PRESET_MODEL_FILE_KEYS, key)) {
      if (!/^(?:none|off|auto)$/i.test(value)) {
        files[PRESET_MODEL_FILE_KEYS[key]] = value
      }
      continue
    }
    if (MODEL_PATH_KEYS_SET.has(key)) continue
    params[key] = value
  }

  const name = String(meta.name || '').trim()
  const ckptFlags = detectCheckpointFamilyFlags(files.checkpoint || '')
  const loraFiles = loras.map((l) => l.file)
  const assetPaths = [files.checkpoint || '', files.dwdAdapter || '', ...loraFiles].filter(Boolean)
  const nameLower = name.toLowerCase()

  let suggestedPage = ''
  let suggestedKind = ''
  // Checkpoint identity takes precedence over LoRA names or preset filename.
  if (ckptFlags.isIdeogram) {
    suggestedPage = 'image'
    suggestedKind = 'ideogram4'
  } else if (ckptFlags.isSwap) {
    suggestedPage = 'remake'
    suggestedKind = 'standard'
  } else if (ckptFlags.isEdit) {
    suggestedPage = 'scene'
    suggestedKind = 'standard'
  } else if (ckptFlags.isImg) {
    suggestedPage = 'image'
    suggestedKind = 'image'
  } else if (ckptFlags.isFl) {
    suggestedPage = 'fl'
    suggestedKind = inferVideoKindFromPaths(assetPaths, name) || 'standard'
  } else if (ckptFlags.isRef) {
    suggestedPage = 'ref'
    suggestedKind = inferVideoKindFromPaths(assetPaths, name) || 'standard'
  } else {
    // No explicit checkpoint identity: infer from preset filename and LoRA/adapter paths individually.
    const hintText = [nameLower, ...loraFiles.map((f) => baseNameLower(f))].join(' ')
    if (/ideogram/.test(hintText)) {
      suggestedPage = 'image'
      suggestedKind = 'ideogram4'
    } else if (/viggle/.test(hintText) && /swap/.test(hintText)) {
      suggestedPage = 'remake'
      suggestedKind = 'standard'
    } else if (/viggle/.test(hintText) && /edit/.test(hintText)) {
      suggestedPage = 'scene'
      suggestedKind = 'standard'
    } else if (/h3[_-]?image|image[_-]?h3/.test(hintText)) {
      suggestedPage = 'image'
      suggestedKind = 'image'
    } else if (/ref2va|ref_2va/.test(hintText)) {
      suggestedPage = 'ref'
      suggestedKind = inferVideoKindFromPaths(assetPaths, name) || 'standard'
    } else if (/fl2va|fl_2va|t2va|t2v/.test(hintText)) {
      suggestedPage = 'fl'
      suggestedKind = inferVideoKindFromPaths(assetPaths, name) || 'standard'
    } else {
      suggestedKind = inferVideoKindFromPaths(assetPaths, name)
    }
  }

  let scheduleMode = ''
  if (params.knots) scheduleMode = 'sigma'
  else if (params.steps) scheduleMode = 'steps'

  const summaryParts = []
  if (params.steps) summaryParts.push(`${params.steps} steps`)
  else if (params.knots) {
    const count = params.knots.split(',').map((s) => s.trim()).filter(Boolean).length
    if (count > 1) summaryParts.push(`${count - 1} steps`)
  }
  if (params.sampler) summaryParts.push(params.sampler)
  if (params.shift) summaryParts.push(`shift=${params.shift}`)
  if (params.cfg) summaryParts.push(`cfg=${params.cfg}`)

  const extraKeys = Object.keys(params).filter((k) => !KNOWN_STANDARD_PARAM_KEYS.has(k))

  return {
    name,
    title: title || name.replace(/\.txt$/i, ''),
    files,
    loras,
    clearLoras,
    params,
    extraKeys,
    scheduleMode,
    suggestedPage,
    suggestedKind,
    summary: summaryParts.join(' · '),
  }
}

function findCandidatePath(rows, targetRef) {
  const wantedBase = baseNameLower(targetRef)
  if (!wantedBase || !Array.isArray(rows)) return ''
  const exact = rows.find((row) => row && row.path && String(row.path).toLowerCase() === String(targetRef).toLowerCase())
  if (exact) return exact.path
  const byName = rows.find((row) => row && row.path && baseNameLower(row.path) === wantedBase)
  return byName ? byName.path : ''
}

/**
 * Convert a parsed Tela preset into a non-destructive draft patch matched against
 * locally discovered candidates. Missing files are reported instead of written as
 * dangling bare filenames.
 */
export function buildPresetImportDraftPatch(parsed, candidates, targetPageId = '', options = {}) {
  const cand = candidates && typeof candidates === 'object' ? candidates : {}
  const allowedRoles = Array.isArray(options.allowedRoles) ? new Set(options.allowedRoles) : null
  const matchedFiles = {}
  const missingFiles = []
  for (const [role, ref] of Object.entries(parsed.files || {})) {
    if (allowedRoles && !allowedRoles.has(role)) continue
    const found = findCandidatePath(cand[role], ref)
    if (found) matchedFiles[role] = found
    else missingFiles.push({ role, file: ref })
  }
  const ckptTier = detectPrecisionTier(matchedFiles.checkpoint || (parsed.files && parsed.files.checkpoint) || '')
  const requiresBranch = ckptTier === 'int4' || ckptTier === 'nvfp4'
  const matchedLoras = []
  for (const lora of parsed.loras || []) {
    const found = findCandidatePath(cand.lora, lora.file)
    if (found) {
      const requestedApply = lora.apply || 'fold'
      const alignedApply = requiresBranch && requestedApply === 'fold' ? 'branch' : requestedApply
      matchedLoras.push({
        path: found,
        strength: lora.strength,
        apply: alignedApply,
      })
    } else {
      missingFiles.push({ role: 'lora', file: lora.file })
    }
  }
  // Keep suggested kind only when it is compatible with the target page.
  let kind = ''
  if (parsed.suggestedKind && (!targetPageId || parsed.suggestedPage === targetPageId || !parsed.suggestedPage)) {
    kind = parsed.suggestedKind
  }
  return {
    patch: {
      kind,
      files: matchedFiles,
      loras: matchedLoras,
      clearLoras: Boolean(parsed.clearLoras),
      params: { ...(parsed.params || {}) },
      scheduleMode: parsed.scheduleMode || '',
    },
    matchedFiles,
    matchedLoras,
    missingFiles,
    extraKeys: parsed.extraKeys || [],
  }
}

/** Return extra pass-through param keys that have no dedicated UI field in the editor. */
export function listPassThroughParamKeys(params) {
  if (!params || typeof params !== 'object') return []
  return Object.keys(params)
    .filter((key) => key && !MODEL_PATH_KEYS_SET.has(key.toLowerCase()) && !KNOWN_STANDARD_PARAM_KEYS.has(key.toLowerCase()))
    .sort((a, b) => a.localeCompare(b))
}
