// Shared, zero-Node-dependency model registry and filename/family matchers.
// Used by both backend modules (model-recipes.js, model-config.js, engine.js,
// lora-rules.js, upscale-rules.js) and the browser bundle (model-config-modal.js)
// so family identifiers, precision rules, and preset constants live in one place.

export const KNOWN_TELA_FAMILIES = Object.freeze(['h3', 'ideogram4', 'relayvsr', 'seedvr2'])

export const MODEL_PATH_KEYS = Object.freeze([
  'checkpoint', 'lora', 'text-encoder', 'video-vae', 'video-vae-decode',
  'audio-vae', 'image-vae', 'vae', 'upscaler', 'dwd-adapter', 'plato-key', 'controlnet', 'refmod',
])

export const LATENT_DEFAULT_STEPS = 6
export const TARGET_SWAP_KNOTS = '1.0,0.990476,0.965243,0.923077,0.8,0.631579,0.0'
export const TARGET_EDIT_KNOTS = '1.0,0.983607,0.96,0.923077,0.857143,0.705882,0.0'

export function isKnownTelaFamily(family) {
  const name = String(family || '').trim().toLowerCase()
  return Boolean(name) && KNOWN_TELA_FAMILIES.includes(name)
}

export function baseNameLower(file) {
  const text = String(file || '').replace(/\\/g, '/')
  const idx = text.lastIndexOf('/')
  return (idx >= 0 ? text.slice(idx + 1) : text).toLowerCase()
}

export function parentDirLower(file) {
  const text = String(file || '').replace(/\\/g, '/').replace(/\/+$/, '')
  const idx = text.lastIndexOf('/')
  if (idx < 0) return ''
  const parent = text.slice(0, idx)
  const pIdx = parent.lastIndexOf('/')
  return (pIdx >= 0 ? parent.slice(pIdx + 1) : parent).toLowerCase()
}

export function isSmallQwenEncoder(file) {
  return /(?:^|[_-])(?:2|4|8)b(?:[_.-]|$)/.test(baseNameLower(file))
}

export function isFastH3File(file) {
  return /fasth3|fast[_-]?h3|omniref/.test(baseNameLower(file))
}

export function isAnyFlow2File(file) {
  return /anyflow|any[_-]?flow/.test(String(file || '').toLowerCase())
}

export function isLightX2VFile(file) {
  return /lightx2v|light[_-]?x2v/.test(String(file || '').toLowerCase())
}

export function isPiH3OverlayFile(file) {
  const base = baseNameLower(file)
  const parent = parentDirLower(file)
  if (/pi[_-]?h3/.test(base) && !/dwd/.test(base)) return true
  if (/pi[_-]?h3/.test(parent) && !/dwd/.test(base)) return true
  return false
}

export function isPlatoKeyFile(file) {
  const base = baseNameLower(file)
  const parent = parentDirLower(file)
  return /plato/.test(base) || parent === 'plato_keys'
}

export function isDwdAdapterFile(file) {
  return /dwd/i.test(String(file || ''))
}

export function isPikaFile(file) {
  return /pika/i.test(baseNameLower(file))
}

/** Required companion LoRA role for a page/kind (empty when none is required). */
export function requiredLoraRole(pageId, kind, latentRecipe) {
  if (pageId !== 'fl' && pageId !== 'ref') return ''
  if (kind === 'pika' || (kind === 'latent' && String(latentRecipe || '') === 'pika')) return 'pikaLora'
  if (kind === 'anyflow2') return 'anyflowLora'
  if (pageId === 'fl' && kind === 'lightx2v') return 'lightx2vLora'
  if (pageId === 'fl' && kind === 'pih3') return 'pih3Lora'
  return ''
}

/** Whether a LoRA file path satisfies the given required LoRA role. */
export function loraRoleMatches(role, file) {
  if (role === 'pikaLora') return isPikaFile(file)
  if (role === 'anyflowLora') return isAnyFlow2File(file)
  if (role === 'lightx2vLora') return isLightX2VFile(file)
  if (role === 'pih3Lora') return isPiH3OverlayFile(file)
  return false
}

export function isIdeogramKind(pageId, kind) {
  return (pageId === 'image' || pageId === 'imgedit' || pageId === 'repaint') && kind === 'ideogram4'
}

export function isFlux2SmallVae(file) {
  const name = baseNameLower(file)
  return /flux2[_-]?vae.*[_.-](?:small|tiny|mini)(?:[_.-]|$)|flux2[_-]?(?:small|tiny|mini)[_-]?vae/.test(name)
}

/** Detect precision tier of a checkpoint or text encoder filename. */
export function detectPrecisionTier(file) {
  const name = baseNameLower(file)
  if (!name) return ''
  if (/(?:^|[^a-z0-9])nvfp4(?:[_-]?awq|a8)?(?:[^a-z0-9]|$)/.test(name)) return 'nvfp4'
  if (/(?:^|[^a-z0-9])(?:int4|w4a8|w4a4)(?:[^a-z0-9]|$)/.test(name)) return 'int4'
  if (/(?:^|[^a-z0-9])int8(?:[_-]?convrot)?(?:[^a-z0-9]|$)/.test(name)) return 'int8'
  if (/(?:^|[^a-z0-9])(?:bf16|fp16|f16)(?:[^a-z0-9]|$)/.test(name)) return 'bf16'
  return ''
}

/** Label for pre-quantized checkpoint weights that require :branch LoRA mode. */
export function detectPrequantizedLabel(file) {
  const tier = detectPrecisionTier(file)
  if (tier === 'int4') return 'INT4/W4A8'
  if (tier === 'nvfp4') return 'NVFP4'
  return ''
}

/**
 * Detect known Comfy-Org / community H3-Image NVFP4 weights that Tela does NOT support.
 * Tela only supports Sfumato's calibrated `minimax-h3-image-nvfp4.safetensors` (hyphenated, no `pruned`).
 * `Comfy-Org/MiniMax-H3-Image` ships `minimax_h3_image_pruned_nvfp4.safetensors` (ComfyUI format).
 */
export function isUnsupportedComfyImageNvfp4(file) {
  const name = baseNameLower(file)
  if (!name) return false
  const isImage = /h3[_-]?image|image[_-]?h3/.test(name)
  const isNvfp4 = detectPrecisionTier(name) === 'nvfp4'
  if (!isImage || !isNvfp4) return false
  // Exact Sfumato Tela-calibrated NVFP4 H3-Image filename is `minimax-h3-image-nvfp4.safetensors`
  // (or an explicit sfumato/tela-calibrated variant without `_pruned_`).
  if (name === 'minimax-h3-image-nvfp4.safetensors') return false
  if (/sfumato|tela/.test(name) && !/comfy|pruned/.test(name)) return false
  return /pruned|comfy/.test(name)
}

/** Extract checkpoint family/pipeline flags from a filename. */
export function detectCheckpointFamilyFlags(file) {
  const name = baseNameLower(file)
  const isFl = /fl2va|fl_2va/.test(name)
  const isRef = /ref2va|ref_2va/.test(name)
  const isFast = isFastH3File(name)
  const isImg = /h3[_-]?image|image[_-]?h3/.test(name)
  const isIdeogram = /ideogram/.test(name)
  const isViggle = /viggle/.test(name)
  return {
    name,
    isFl,
    isRef,
    isFast,
    isImg,
    isIdeogram,
    isViggle,
    isSwap: isViggle && /swap/.test(name),
    isEdit: isViggle && /edit/.test(name),
  }
}

/** Extract LoRA variant flags (FL2VA / Ref2VA) from a filename. */
export function detectLoraVariantFlags(file) {
  const name = baseNameLower(file)
  const isFl = /(?:^|[^a-z0-9])(?:fl[_-]?2va?|t2va?)(?:[^a-z0-9]|$)/.test(name)
  const isRef = /(?:^|[^a-z0-9])ref[_-]?2va?(?:[^a-z0-9]|$)/.test(name)
  return { isFl, isRef }
}

export function isSeedvrParentDirPath(file) {
  return /seedvr/.test(parentDirLower(file))
}
