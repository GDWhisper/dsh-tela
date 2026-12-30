// Pure model asset helpers shared by server and browser bundle (zero Node built-ins):
// - Remote model URL parsing & validation (hf://, huggingface.co, civitai.com / civitai.red)
// - Generalized safetensors header variant recognition aligned with Tela v0.6.1
//   (models/h3/pipeline.cpp, dit_weights.cpp, step_head.cpp, qwen3vl/weights.cpp,
//    ideogram4/options.cpp, lora_policy.cpp, common/plato_key.cpp).

import { hasH3BasisTensorKeys, hasH3DitOverlayTensorKeys, hasPlatoKeyTensorKeys } from './lora-rules.js'
import { hasControlNetTensorKeys } from './ecology-rules.js'
import { hasSpatialResidualTensorKeys } from './upscale-rules.js'

const REMOTE_HOSTS_HF = new Set(['huggingface.co', 'www.huggingface.co'])
const REMOTE_HOSTS_CIVITAI = new Set(['civitai.com', 'www.civitai.com', 'civitai.red', 'www.civitai.red'])

export const REMOTE_MODEL_MESSAGES = Object.freeze({
  badUrl: '远程模型地址格式不合法（支持 hf://owner/repo[@rev]/path、https://huggingface.co/... 或 https://civitai.com/...）',
  badScheme: '远程模型地址仅支持 hf:// 或 https:// 协议（不接受 http:// 或本地 file://）',
  badHost: '远程模型地址仅支持 HuggingFace（huggingface.co）与 Civitai（civitai.com / civitai.red）',
  badAuth: '远程模型地址不允许内嵌用户名或密码（请改用 HF_TOKEN / CIVITAI_TOKEN 环境变量）',
  badTraversal: '远程模型地址不能包含相对路径遍历（..）',
  badControl: '远程模型地址不能包含空白或控制字符',
  offlineConflict: '当前额外启动参数包含 --offline，引擎不会在启动时下载未缓存的远程 URL；请移除 --offline 或改用本地文件',
  serveHint: '远程 URL 仅在引擎启动时由 Tela 下载一次并缓存（HTTP 请求永不触发下载）；首次启动可能需要较长时间',
  upscaleHttpWarn: 'HTTP 超分模式不能按 URL 传递权重；使用远程 URL 的超分版本仅支持 CLI 独占模式或缓存到本地模型目录',
})

export function isRemoteModelUrl(raw) {
  const text = String(raw === undefined || raw === null ? '' : raw).trim()
  return /^(?:hf:\/\/|https?:\/\/)/i.test(text)
}

function hasPathTraversal(rawText) {
  const candidates = [String(rawText || '')]
  try {
    const once = decodeURIComponent(candidates[0])
    if (once !== candidates[0]) candidates.push(once)
    const twice = decodeURIComponent(once)
    if (twice !== once) candidates.push(twice)
  } catch { /* keep raw */ }
  return candidates.some((text) => /(?:^|[\/\\])\.\.(?:[\/\\]|$|\?|#)/.test(text))
}

export function parseRemoteModelUrl(raw) {
  const text = String(raw === undefined || raw === null ? '' : raw).trim()
  if (!text) return { isRemote: false, ok: false, provider: '', url: '', label: '', error: '' }
  if (!isRemoteModelUrl(text)) {
    return { isRemote: false, ok: false, provider: '', url: text, label: '', error: '' }
  }
  if (/[\s\x00-\x1f\x7f]/.test(text)) {
    return { isRemote: true, ok: false, provider: '', url: text, label: '', error: REMOTE_MODEL_MESSAGES.badControl }
  }
  if (/^http:\/\//i.test(text)) {
    return { isRemote: true, ok: false, provider: '', url: text, label: '', error: REMOTE_MODEL_MESSAGES.badScheme }
  }
  if (hasPathTraversal(text)) {
    return { isRemote: true, ok: false, provider: '', url: text, label: '', error: REMOTE_MODEL_MESSAGES.badTraversal }
  }
  if (/^hf:\/\//i.test(text)) {
    const rest = text.slice('hf://'.length)
    if (rest.includes('\\') || rest.includes('?') || rest.includes('#')) {
      return { isRemote: true, ok: false, provider: 'hf', url: text, label: '', error: REMOTE_MODEL_MESSAGES.badUrl }
    }
    // Must match <owner>/<repo>[@<rev>]/<path>
    const parts = rest.split('/')
    if (parts.length < 3 || !parts[0] || !parts[1] || parts.some((p) => !p || p === '.' || p === '..')) {
      return {
        isRemote: true,
        ok: false,
        provider: 'hf',
        url: text,
        label: '',
        error: REMOTE_MODEL_MESSAGES.badUrl,
      }
    }
    const label = parts[parts.length - 1]
    if (!/^[A-Za-z0-9._-]+$/.test(parts[0]) || !/^[A-Za-z0-9._@-]+$/.test(parts[1])) {
      return { isRemote: true, ok: false, provider: 'hf', url: text, label: '', error: REMOTE_MODEL_MESSAGES.badUrl }
    }
    return { isRemote: true, ok: true, provider: 'hf', url: text, label, error: '' }
  }

  let parsed
  try {
    parsed = new URL(text)
  } catch {
    return { isRemote: true, ok: false, provider: '', url: text, label: '', error: REMOTE_MODEL_MESSAGES.badUrl }
  }
  if (parsed.protocol !== 'https:') {
    return { isRemote: true, ok: false, provider: '', url: text, label: '', error: REMOTE_MODEL_MESSAGES.badScheme }
  }
  if (parsed.port) {
    return { isRemote: true, ok: false, provider: '', url: text, label: '', error: REMOTE_MODEL_MESSAGES.badUrl }
  }
  if (parsed.username || parsed.password) {
    return { isRemote: true, ok: false, provider: '', url: text, label: '', error: REMOTE_MODEL_MESSAGES.badAuth }
  }
  const host = parsed.hostname.toLowerCase()
  if (REMOTE_HOSTS_HF.has(host)) {
    const segs = parsed.pathname.split('/').filter(Boolean)
    if (segs.length < 3) {
      return { isRemote: true, ok: false, provider: 'hf', url: text, label: '', error: REMOTE_MODEL_MESSAGES.badUrl }
    }
    const rawLabel = segs[segs.length - 1]
    let label = rawLabel
    try { label = decodeURIComponent(rawLabel) } catch { /* keep raw */ }
    return { isRemote: true, ok: true, provider: 'hf', url: text, label, error: '' }
  }
  if (REMOTE_HOSTS_CIVITAI.has(host)) {
    const segs = parsed.pathname.split('/').filter(Boolean)
    const isModelPage = segs[0] === 'models' && /^\d+$/.test(segs[1] || '')
    const isDownloadApi = segs[0] === 'api' && segs[1] === 'download' && segs[2] === 'models' && /^\d+$/.test(segs[3] || '')
    if (!isModelPage && !isDownloadApi) {
      return { isRemote: true, ok: false, provider: 'civitai', url: text, label: '', error: REMOTE_MODEL_MESSAGES.badUrl }
    }
    const vid = parsed.searchParams.get('modelVersionId') || (isDownloadApi ? segs[3] : '')
    const label = isDownloadApi
      ? `civitai:${segs[3]}`
      : (vid ? `civitai:${segs[1]}@${vid}` : `civitai:${segs[1]}`)
    return { isRemote: true, ok: true, provider: 'civitai', url: text, label, error: '' }
  }
  return { isRemote: true, ok: false, provider: '', url: text, label: '', error: REMOTE_MODEL_MESSAGES.badHost }
}

export function remoteModelDisplayLabel(raw) {
  const parsed = parseRemoteModelUrl(raw)
  if (!parsed.isRemote || !parsed.ok) return String(raw || '')
  return parsed.label || parsed.url
}

// ---------------------------------------------------------------------------
// Generalized safetensors header variant recognition
// ---------------------------------------------------------------------------

// Official Qwen3-VL hidden sizes (embed_tokens.weight.shape[1]).
export const QWEN3VL_HIDDEN_TO_SIZE = Object.freeze({
  2048: '2b',
  2560: '4b',
  4096: '8b',
  5120: '32b',
})

const H3_PROBE_KEYS = [
  'model.diffusion_model.blocks.0.attn.qkv_proj.weight',
  'model.diffusion_model.blocks.0.attn.qkv_proj.q_weight',
  'diffusion_model.blocks.0.attn.qkv_proj.weight',
  'diffusion_model.blocks.0.attn.qkv_proj.q_weight',
  'blocks.0.attn.qkv_proj.weight',
  'blocks.0.attn.qkv_proj.q_weight',
  'transformer_blocks.0.attn.to_qkv.weight',
  'transformer.transformer_blocks.0.attn.to_qkv.weight',
]

const H3_AUDIO_KEYS = [
  'model.diffusion_model.audio_patch_proj.weight',
  'diffusion_model.audio_patch_proj.weight',
  'audio_patch_proj.weight',
  'transformer.audio_proj_in.weight',
  'audio_proj_in.weight',
  'model.diffusion_model.audio_proj_in.weight',
]

function detectPrefix(keySet, suffix) {
  for (const prefix of ['', 'model.diffusion_model.', 'diffusion_model.', 'transformer.', 'model.']) {
    if (keySet.has(prefix + suffix)) return prefix
  }
  return null
}

function tensorDtype(header, key) {
  const entry = header[key]
  if (!entry || typeof entry !== 'object') return ''
  return String(entry.dtype || '').trim().toUpperCase()
}

function tensorShape(header, key) {
  const entry = header[key]
  if (!entry || !Array.isArray(entry.shape)) return []
  return entry.shape
}

function parseMetaConfig(metadata) {
  if (!metadata || typeof metadata !== 'object') return null
  if (typeof metadata.config !== 'string') return null
  try {
    const parsed = JSON.parse(metadata.config)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function detectLinearQuantFromStem(header, keySet, stem) {
  if (keySet.has(stem + '.q_weight') && (keySet.has(stem + '.w_scale') || keySet.has(stem + '.weight_scale'))) {
    return 'int4'
  }
  const wKey = stem + '.weight'
  if (!keySet.has(wKey)) return ''
  const dt = tensorDtype(header, wKey)
  if (dt === 'U8') {
    if (keySet.has(stem + '.weight_scale_2')) return 'nvfp4'
    if (keySet.has(stem + '.w_scale') || keySet.has(stem + '.weight_scale')) return 'int4'
    return ''
  }
  if (dt === 'I8') return 'int8'
  if (dt === 'BF16' || dt === 'F16' || dt === 'F32') return 'bf16'
  return ''
}

function detectH3DitQuant(header, keySet) {
  // Check primary block 0 qkv_proj / to_qkv stems first.
  const stems = [
    'model.diffusion_model.blocks.0.attn.qkv_proj',
    'diffusion_model.blocks.0.attn.qkv_proj',
    'blocks.0.attn.qkv_proj',
    'transformer.transformer_blocks.0.attn.to_qkv',
    'transformer_blocks.0.attn.to_qkv',
  ]
  for (const stem of stems) {
    const q = detectLinearQuantFromStem(header, keySet, stem)
    if (q) return q
  }
  // Fallback: inspect block 0 attn/mlp keys for NVFP4 or W4A4/W4A8 sidecar/packed signatures.
  for (const key of keySet) {
    if (key.includes('blocks.0.') && key.endsWith('.weight_scale_2')) return 'nvfp4'
    if (key.includes('blocks.0.') && key.endsWith('.q_weight')) return 'int4'
  }
  return ''
}

export function inspectSafetensorsVariant(header) {
  const out = {
    family: 'unknown', // 'h3' | 'ideogram4' | 'qwen3vl' | 'flux2_vae' | 'plato_key' | 'controlnet' | 'refvsr' | 'video_vae' | 'audio_vae' | 'image_vae' | 'unknown'
    hasAudio: null,
    isPruned: null,
    hasPdd: false,
    hasBasis: false,
    ditQuant: '',
    encoderSize: '', // '2b' | '4b' | '8b' | '32b' | ''
    encoderHidden: 0,
    encoderQuant: '', // 'native_nvfp4' | 'comfy_nvfp4' | 'w4a8' | 'int8' | 'bf16' | ''
    flux2DecoderChannels: 0,
    isFlux2SmallVae: false,
    isComfyLayoutNvfp4: false,
    isPlatoKey: false,
    isControlNet: false,
    isRefVsr: false,
    isOverlay: false,
  }
  if (!header || typeof header !== 'object' || Array.isArray(header)) return out

  const metadata = header.__metadata__ && typeof header.__metadata__ === 'object' ? header.__metadata__ : null
  const tensorKeys = Object.keys(header).filter((k) => k !== '__metadata__')
  const keySet = new Set(tensorKeys)

  // Specialized ecological / adapter / key modules first.
  if (hasPlatoKeyTensorKeys(tensorKeys)) {
    out.family = 'plato_key'
    out.isPlatoKey = true
    return out
  }
  if (hasControlNetTensorKeys(tensorKeys)) {
    out.family = 'controlnet'
    out.isControlNet = true
    return out
  }
  if (hasSpatialResidualTensorKeys(tensorKeys)) {
    out.family = 'refvsr'
    out.isRefVsr = true
    return out
  }

  // Qwen3-VL text encoder (auto-sized 2B / 4B / 8B / 32B via embed_tokens.weight.shape[1]).
  const lmPrefix = keySet.has('model.language_model.layers.0.input_layernorm.weight')
    ? 'model.language_model.'
    : (keySet.has('model.layers.0.input_layernorm.weight') ? 'model.' : '')
  if (lmPrefix && keySet.has(lmPrefix + 'embed_tokens.weight')) {
    const looksQwenVl = keySet.has('visual.patch_embed.proj.weight')
      || keySet.has('model.visual.patch_embed.proj.weight')
      || keySet.has(lmPrefix + 'layers.0.self_attn.q_proj.weight')
      || keySet.has(lmPrefix + 'layers.0.self_attn.q_proj.q_weight')
      || keySet.has(lmPrefix + 'layers.0.self_attn.qkv_proj.q_weight')
      || keySet.has(lmPrefix + 'layers.0.self_attn.qkv_proj.weight')
    if (looksQwenVl) {
      out.family = 'qwen3vl'
      const embShape = tensorShape(header, lmPrefix + 'embed_tokens.weight')
      if (embShape.length === 2 && Number.isInteger(embShape[1]) && embShape[1] > 0) {
        out.encoderHidden = embShape[1]
        out.encoderSize = QWEN3VL_HIDDEN_TO_SIZE[embShape[1]] || ''
      }
      const qkvStem = lmPrefix + 'layers.0.self_attn.qkv_proj'
      const qStem = lmPrefix + 'layers.0.self_attn.q_proj'
      if (keySet.has(qkvStem + '.weight') && keySet.has(qkvStem + '.weight_scale_2') && tensorDtype(header, qkvStem + '.weight') === 'U8') {
        out.encoderQuant = 'native_nvfp4'
      } else if (keySet.has(qStem + '.weight') && keySet.has(qStem + '.weight_scale_2') && tensorDtype(header, qStem + '.weight') === 'U8') {
        out.encoderQuant = 'comfy_nvfp4'
      } else if (
        (keySet.has(qkvStem + '.q_weight') && (keySet.has(qkvStem + '.w_scale') || keySet.has(qkvStem + '.weight_scale')))
        || (keySet.has(qStem + '.q_weight') && (keySet.has(qStem + '.w_scale') || keySet.has(qStem + '.weight_scale')))
        || (tensorDtype(header, qkvStem + '.weight') === 'U8' && (keySet.has(qkvStem + '.w_scale') || keySet.has(qkvStem + '.weight_scale')))
        || (tensorDtype(header, qStem + '.weight') === 'U8' && (keySet.has(qStem + '.w_scale') || keySet.has(qStem + '.weight_scale')))
      ) {
        out.encoderQuant = 'w4a8'
      } else if (keySet.has(qkvStem + '.weight') && tensorDtype(header, qkvStem + '.weight') === 'I8') {
        out.encoderQuant = 'int8'
      } else if (keySet.has(qStem + '.weight') && tensorDtype(header, qStem + '.weight') === 'I8') {
        out.encoderQuant = 'int8'
      } else if (['BF16', 'F16', 'F32'].includes(tensorDtype(header, qStem + '.weight'))) {
        out.encoderQuant = 'bf16'
      } else if (['BF16', 'F16', 'F32'].includes(tensorDtype(header, qkvStem + '.weight'))) {
        out.encoderQuant = 'bf16'
      }
      return out
    }
  }

  // Ideogram 4.6 DiT (native/src/models/ideogram4/options.cpp).
  const ideoPrefix = detectPrefix(keySet, 'embed_image_indicator.weight')
  if (ideoPrefix !== null && keySet.has(ideoPrefix + 'llm_cond_proj.weight')) {
    out.family = 'ideogram4'
    const qkvStem = ideoPrefix + 'layers.0.attention.qkv'
    const toQStem = ideoPrefix + 'layers.0.attention.to_q'
    out.ditQuant = detectLinearQuantFromStem(header, keySet, qkvStem)
      || detectLinearQuantFromStem(header, keySet, toQStem)
    return out
  }

  // H3 DiT family (MiniMax-H3 FL2VA / Ref2VA / FastH3 / Viggle / H3-Image).
  if (H3_PROBE_KEYS.some((k) => keySet.has(k))) {
    out.family = 'h3'
    out.hasAudio = H3_AUDIO_KEYS.some((k) => keySet.has(k))
    out.isPruned = tensorKeys.some((k) => k === 'adaln_t_table' || k.endsWith('.adaln_t_table'))
    out.hasBasis = hasH3BasisTensorKeys(tensorKeys)
    out.ditQuant = detectH3DitQuant(header, keySet)

    const metaCfg = parseMetaConfig(metadata)
    const cfgNode = metaCfg && typeof metaCfg.transformer === 'object' && metaCfg.transformer
      ? metaCfg.transformer
      : metaCfg
    if (cfgNode && (Number(cfgNode.pdd_steps) > 1 || (Array.isArray(cfgNode.pdd_sigmas) && cfgNode.pdd_sigmas.length >= 3))) {
      out.hasPdd = true
    } else {
      for (const voKey of ['model.diffusion_model.final_layer.video_out.weight', 'diffusion_model.final_layer.video_out.weight', 'final_layer.video_out.weight']) {
        const s = tensorShape(header, voKey)
        if (s.length >= 1 && s[0] > 96 && s[0] % 96 === 0) {
          out.hasPdd = true
          break
        }
      }
    }

    // Detect Comfy-Org/community unpruned or diffusers-layout NVFP4 H3-Image.
    if (!out.hasAudio && out.ditQuant === 'nvfp4') {
      const hasComfyQuantMarker = tensorKeys.some((k) => k.endsWith('.comfy_quant'))
      const hasDiffusersLayout = keySet.has('transformer_blocks.0.attn.to_qkv.weight')
        || keySet.has('transformer.transformer_blocks.0.attn.to_qkv.weight')
      if (hasComfyQuantMarker || hasDiffusersLayout) {
        out.isComfyLayoutNvfp4 = true
      }
    }
    return out
  }

  // Flux.2 VAE decoder channel check (full = 512ch, small = 384ch).
  const fluxPrefix = detectPrefix(keySet, 'decoder.conv_in.bias')
  if (fluxPrefix !== null && keySet.has(fluxPrefix + 'encoder.conv_in.weight')) {
    const convInBiasShape = tensorShape(header, fluxPrefix + 'decoder.conv_in.bias')
    const encShape = tensorShape(header, fluxPrefix + 'encoder.conv_in.weight')
    const isFlux2Channels = encShape.length === 4 && encShape[1] === 3
      && (keySet.has(fluxPrefix + 'bn.running_mean') || keySet.has(fluxPrefix + 'post_quant_conv.weight'))
    if (convInBiasShape.length === 1 && (isFlux2Channels || convInBiasShape[0] === 512 || convInBiasShape[0] === 384)) {
      if (keySet.has(fluxPrefix + 'bn.running_mean')) {
        out.family = 'flux2_vae'
        out.flux2DecoderChannels = convInBiasShape[0]
        if (convInBiasShape[0] === 384) out.isFlux2SmallVae = true
        return out
      }
    }
  }

  // Lightweight overlay detection fallback for adapter files without full block 0 qkv.
  if (hasH3DitOverlayTensorKeys(tensorKeys)) {
    out.isOverlay = true
  }

  return out
}

/** Map generalized variant.ditQuant to coarse precision tier used by recipes/UI. */
export function variantPrecisionTier(variant) {
  if (!variant || typeof variant !== 'object') return ''
  if (variant.ditQuant) return variant.ditQuant
  if (variant.encoderQuant === 'native_nvfp4' || variant.encoderQuant === 'comfy_nvfp4') return 'nvfp4'
  if (variant.encoderQuant === 'w4a8') return 'int4'
  if (variant.encoderQuant === 'int8' || variant.encoderQuant === 'bf16') return variant.encoderQuant
  return ''
}

export function isSmallEncoderHidden(variant) {
  return Boolean(variant && variant.family === 'qwen3vl' && variant.encoderHidden > 0 && variant.encoderHidden !== 5120)
}
