// Tela model stack recommendation, GPU-aware precision profiling, candidate ranking,
// companion auto-pairing, and cross-file compatibility analysis.
// Pure helpers kept separate from index.js so they can be unit-tested directly.
import path from 'node:path'

export const TIER_ORDER = ['int8', 'int4', 'nvfp4']

export const TIER_META = {
  int8: {
    id: 'int8',
    label: 'INT8 画质优先',
    labelEn: 'INT8 Fidelity',
    shortLabel: 'INT8',
    summary: '全套 INT8 权重，画质最好；推荐 24GB 及以上显存，LoRA 支持零开销 fold。',
    summaryEn: 'Full INT8 stack with highest fidelity; recommended for 24 GB+ VRAM, supports zero-cost :fold LoRAs.',
  },
  int4: {
    id: 'int4',
    label: 'INT4 / W4A8 低显存',
    labelEn: 'INT4 / W4A8 Low-VRAM',
    shortLabel: 'INT4 / W4A8',
    summary: 'Sfumato 4-bit 权重，通用 RTX 30/40/50（16GB 或更低）；LoRA 需使用 branch。',
    summaryEn: 'Sfumato 4-bit weights for RTX 30/40/50 (<= 16 GB VRAM); LoRAs must use :branch.',
  },
  nvfp4: {
    id: 'nvfp4',
    label: 'NVFP4（仅 Blackwell）',
    labelEn: 'NVFP4 (Blackwell only)',
    shortLabel: 'NVFP4',
    summary: 'RTX 50 系 / PRO 6000 / GB10 专用 Sfumato Tela 校准权重；LoRA 需使用 branch。',
    summaryEn: 'Sfumato Tela-calibrated NVFP4 for RTX 50 / PRO 6000 / GB10 only; LoRAs must use :branch.',
  },
  bf16: {
    id: 'bf16',
    label: 'BF16 未量化主模型',
    labelEn: 'BF16 Unquantized',
    shortLabel: 'BF16',
    summary: 'BF16 非预量化主模型，可用于 DWD / 需要 fold 的配方；显存占用高于 INT8。',
    summaryEn: 'BF16 non-pre-quantized checkpoint, usable with DWD and fold recipes; higher VRAM usage than INT8.',
  },
}
export const IDEOGRAM_TIER_ORDER = ['int8', 'bf16']
export const DWD_TIER_ORDER = ['int8', 'bf16']
export const DWD_ALLOWED_STEPS = [2, 4, 8]
export const IDEOGRAM_TIER_META = {
  int8: {
    id: 'int8',
    label: 'INT8 推荐（ConvRot）',
    labelEn: 'INT8 Recommended (ConvRot)',
    shortLabel: 'INT8',
    summary: '官方 INT8-ConvRot（9 GB DiT + 8.8 GB 8B 编码器 + Flux.2 VAE），默认 12 步 Euler、CFG-free。',
    summaryEn: 'Official INT8-ConvRot (9 GB DiT + 8.8 GB 8B encoder + Flux.2 VAE), 12-step CFG-free Euler.',
  },
  bf16: {
    id: 'bf16',
    label: 'BF16 参考画质',
    labelEn: 'BF16 Reference Quality',
    shortLabel: 'BF16',
    summary: '官方 BF16 权重（18 GB DiT + 16.4 GB 8B 编码器 + Flux.2 VAE），显存与磁盘占用更大。',
    summaryEn: 'Official BF16 weights (18 GB DiT + 16.4 GB 8B encoder + Flux.2 VAE), higher VRAM/disk usage.',
  },
}

export function isIdeogramKind(pageId, kind) {
  return (pageId === 'image' || pageId === 'imgedit' || pageId === 'repaint') && kind === 'ideogram4'
}

export function isFlux2SmallVae(file) {
  const name = baseNameLower(file)
  return /flux2[_-]?vae.*[_.-](?:small|tiny|mini)(?:[_.-]|$)|flux2[_-]?(?:small|tiny|mini)[_-]?vae/.test(name)
}

function baseNameLower(file) {
  return path.basename(String(file || '')).toLowerCase()
}

/** Parse NVIDIA compute capability string like '8.9' or '12.0' into { major, minor, sm }. */
export function parseComputeCap(raw) {
  const text = String(raw || '').trim()
  const m = /^(\d+)\.(\d+)$/.exec(text)
  if (!m) return null
  const major = Number(m[1])
  const minor = Number(m[2])
  if (!Number.isInteger(major) || !Number.isInteger(minor)) return null
  return { major, minor, sm: major * 10 + minor, text: `${major}.${minor}` }
}

/**
 * Classify local GPU into Tela architecture class + recommended precision tier.
 * Follows upstream Tela `recipes.json` / `docs/cli.md`:
 * - Blackwell (`sm_120`/`sm_121`, RTX 50 / PRO 6000 Blackwell / GB10): supports NVFP4
 * - >= 22 GB VRAM: recommends INT8 (fidelity), NVFP4 also available on Blackwell
 * - <= 20 GB VRAM (e.g. 16 GB / 12 GB / 8 GB): recommends INT4 / W4A8
 */
export function classifyGpuProfile(sys) {
  const gpuName = String((sys && sys.gpuName) || '').trim()
  const rawVram = sys && sys.vramTotalMB !== null && sys.vramTotalMB !== undefined ? Number(sys.vramTotalMB) : NaN
  const vramTotalMB = Number.isFinite(rawVram) && rawVram > 0 ? rawVram : null
  const vramGB = vramTotalMB ? Math.round((vramTotalMB / 1024) * 10) / 10 : null
  const cap = parseComputeCap(sys && sys.computeCap)

  let arch = 'unknown'
  let supportsNvfp4 = null // null = unknown (no GPU telemetry), true/false = proven
  if (cap) {
    if (cap.sm >= 120) {
      arch = 'blackwell'
      supportsNvfp4 = true
    } else if (cap.sm >= 100 && cap.sm < 120) {
      arch = 'blackwell-dc'
      supportsNvfp4 = true
    } else if (cap.sm === 89) {
      arch = 'ada'
      supportsNvfp4 = false
    } else if (cap.sm === 86) {
      arch = 'ampere'
      supportsNvfp4 = false
    } else if (cap.sm === 75) {
      arch = 'turing'
      supportsNvfp4 = false
    } else if (cap.sm === 90) {
      arch = 'hopper'
      supportsNvfp4 = false
    } else if (cap.sm === 80) {
      arch = 'ampere-a100'
      supportsNvfp4 = false
    } else {
      arch = `sm_${cap.sm}`
      supportsNvfp4 = false
    }
  } else if (gpuName) {
    const lower = gpuName.toLowerCase()
    // Check explicit Ada / Ampere / Turing markers before Blackwell so
    // 'NVIDIA RTX 5000 Ada Generation' (sm_89) is never misclassified as RTX 50xx.
    if (/\bada\b|rtx\s*40\d\d|\bl40s?\b|\bl4\b/i.test(lower)) {
      arch = 'ada'
      supportsNvfp4 = false
    } else if (/blackwell|\bgb10\b|rtx\s*pro\s*(?:6000|5000|4500|4000|2000)|rtx\s*50[5-9]\d|\bb[12]00\b/i.test(lower)) {
      arch = 'blackwell'
      supportsNvfp4 = true
    } else if (/rtx\s*30\d\d|\ba(?:2000|4000|4500|5000|6000|100)\b/i.test(lower)) {
      arch = 'ampere'
      supportsNvfp4 = false
    } else if (/rtx\s*20\d\d|gtx\s*16\d\d|\bt4\b/i.test(lower)) {
      arch = 'turing'
      supportsNvfp4 = false
    }
  }

  let recommendedTier = 'int8'
  let reason = '未检测到显存信息，默认推荐 INT8（24GB+）或 INT4/W4A8（16GB 及以下）。'
  let reasonEn = 'No GPU VRAM detected; defaulting to INT8 (24 GB+) or INT4/W4A8 (<= 16 GB).'
  if (vramTotalMB !== null) {
    if (vramTotalMB >= 22000) {
      recommendedTier = 'int8'
      if (supportsNvfp4 === true) {
        reason = `${gpuName || 'Blackwell GPU'}（${vramGB} GB）：显存充足，画质优先推荐 INT8；也支持原生 NVFP4 加速。`
        reasonEn = `${gpuName || 'Blackwell GPU'} (${vramGB} GB): ample VRAM — INT8 recommended for fidelity; native NVFP4 is also supported.`
      } else {
        reason = `${gpuName || 'NVIDIA GPU'}（${vramGB} GB）：显存充足，推荐 INT8 全画质组合。`
        reasonEn = `${gpuName || 'NVIDIA GPU'} (${vramGB} GB): ample VRAM — INT8 full-fidelity stack recommended.`
      }
    } else if (supportsNvfp4 === true) {
      recommendedTier = 'nvfp4'
      reason = `${gpuName || 'Blackwell GPU'}（${vramGB} GB）：Blackwell 架构且显存 <= 20 GB，推荐 NVFP4（或 INT4/W4A8）。`
      reasonEn = `${gpuName || 'Blackwell GPU'} (${vramGB} GB): Blackwell with <= 20 GB VRAM — NVFP4 (or INT4/W4A8) recommended.`
    } else {
      recommendedTier = 'int4'
      reason = `${gpuName || 'NVIDIA GPU'}（${vramGB} GB）：显存偏紧，推荐 INT4 / W4A8 低显存套组以减少卸载。`
      reasonEn = `${gpuName || 'NVIDIA GPU'} (${vramGB} GB): tighter VRAM — INT4 / W4A8 low-VRAM stack recommended.`
    }
  } else if (supportsNvfp4 === true) {
    recommendedTier = 'nvfp4'
    reason = `${gpuName} 支持 Blackwell NVFP4，也兼容 INT8 / INT4。`
    reasonEn = `${gpuName} supports Blackwell NVFP4 as well as INT8 / INT4.`
  }

  return {
    gpuName,
    vramTotalMB,
    vramGB,
    computeCap: cap ? cap.text : '',
    arch,
    supportsNvfp4,
    recommendedTier,
    reason,
    reasonEn,
  }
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

function isSeedvrParentDirPath(file) {
  const parent = path.basename(path.dirname(String(file || ''))).toLowerCase()
  return /seedvr/.test(parent)
}

function detectLoraVariant(name) {
  const isFl = /(?:^|[^a-z0-9])fl[_-]?2va?(?:[^a-z0-9]|$)/.test(name)
  const isRef = /(?:^|[^a-z0-9])ref[_-]?2va?(?:[^a-z0-9]|$)/.test(name)
  return { isFl, isRef }
}

/** True if a checkpoint file belongs to the expected family for `pageId`. */
export function checkpointMatchesPage(pageId, file, kind = '') {
  const name = baseNameLower(file)
  if (!name) return 'unknown'
  const isFl = /fl2va|fl_2va/.test(name)
  const isRef = /ref2va|ref_2va/.test(name)
  const isImg = /h3[_-]?image|image[_-]?h3/.test(name)
  const isIdeogram = /ideogram/.test(name)
  const isViggle = /viggle/.test(name)
  const isSwap = isViggle && /swap/.test(name)
  const isEdit = isViggle && /edit/.test(name)

  if (isIdeogramKind(pageId, kind)) return isIdeogram ? 'match' : ((isFl || isRef || isImg || isViggle) ? 'wrong' : 'unknown')
  if (pageId === 'fl') return isFl ? 'match' : ((isRef || isImg || isIdeogram || isViggle) ? 'wrong' : 'unknown')
  if (pageId === 'ref' || pageId === 'repaint') return isRef ? 'match' : ((isFl || isImg || isIdeogram || isViggle) ? 'wrong' : 'unknown')
  if (pageId === 'image' || pageId === 'imgedit') return isImg ? 'match' : ((isFl || isRef || isIdeogram || isViggle) ? 'wrong' : 'unknown')
  if (pageId === 'remake') return isSwap ? 'match' : ((isEdit || isFl || isRef || isImg || isIdeogram) ? 'wrong' : 'unknown')
  if (pageId === 'scene') return isEdit ? 'match' : ((isSwap || isFl || isRef || isImg || isIdeogram) ? 'wrong' : 'unknown')
  return 'unknown'
}

/** Score a candidate file for a given page/kind/role/targetTier so the best match sorts first. */
export function scoreCandidateForContext(pageId, kind, role, file, options = {}) {
  const name = baseNameLower(file)
  const targetTier = options.targetTier || ''
  const gpu = options.gpu || null
  const tier = detectPrecisionTier(name)
  let compatible = 'ok' // 'recommended' | 'ok' | 'caution' | 'wrong'
  let score = 0
  let badge = ''
  let note = ''
  const ideogram = isIdeogramKind(pageId, kind)

  if (role === 'checkpoint') {
    const family = checkpointMatchesPage(pageId, name, kind)
    if (family === 'wrong') return { compatible: 'wrong', score: -1000, tier, badge: '不匹配', note: '非当前功能主模型系列' }
    if (family === 'unknown') {
      return {
        compatible: 'caution',
        score: -300,
        tier,
        badge: '未知系列',
        note: '文件名未包含当前功能系列标识（可能为其他 ComfyUI 模型）',
      }
    }
    score += 100
    if (ideogram && (tier === 'int4' || tier === 'nvfp4')) {
      return { compatible: 'wrong', score: -900, tier, badge: '不支持', note: 'Ideogram 4.6 仅支持 INT8 / BF16 主模型，不支持 INT4 或 NVFP4。' }
    }
    if (pageId === 'fl' && kind === 'dwd' && (tier === 'int4' || tier === 'nvfp4')) {
      return {
        compatible: 'wrong',
        score: -950,
        tier,
        badge: tier === 'int4' ? 'INT4' : 'NVFP4',
        note: 'DWD（pi-H3 1.5）仅支持 INT8 或 BF16 主模型，不能搭配 INT4 / W4A8 / NVFP4 预量化权重。',
      }
    }
    if (!ideogram && (pageId === 'image' || pageId === 'imgedit') && isUnsupportedComfyImageNvfp4(name)) {
      return {
        compatible: 'wrong',
        score: -900,
        tier,
        badge: 'ComfyUI 格式',
        note: '普通 ComfyUI / Comfy-Org NVFP4 H3-Image 不能用于 Tela；请使用 Sfumato 校准版或 INT8/INT4。',
      }
    }
    if (tier === 'nvfp4' && gpu && gpu.supportsNvfp4 === false) {
      return {
        compatible: 'wrong',
        score: -800,
        tier,
        badge: '仅 Blackwell',
        note: `当前显卡（${gpu.gpuName || gpu.arch}）不支持 NVFP4。`,
      }
    }
    const metaMap = ideogram ? IDEOGRAM_TIER_META : TIER_META
    if (targetTier && tier === targetTier) {
      score += 60
      compatible = 'recommended'
      badge = '推荐 · ' + (metaMap[tier]?.shortLabel || tier.toUpperCase())
    } else if (tier) {
      score += tier === 'int8' ? 30 : (tier === 'int4' ? 25 : (tier === 'nvfp4' ? 20 : 15))
      badge = metaMap[tier]?.shortLabel || tier.toUpperCase()
    }
    // Prefer official pruned convrot checkpoints over unpruned when equal tier.
    if (/pruned/.test(name)) score += (pageId === 'fl' && kind === 'dwd' ? 25 : 6)
    if (/convrot/.test(name)) score += 4
    if (pageId === 'ref' && /singularity/.test(name)) score += 2
    return { compatible, score, tier, badge, note }
  }

  if (role === 'textEncoder') {
    if (ideogram) {
      if (/(?:^|[_-])32b(?:[_.-]|$)/.test(name)) {
        return { compatible: 'wrong', score: -1000, tier, badge: '32B', note: 'Ideogram 4.6 使用 Qwen3-VL-8B 文本编码器，不使用 H3 的 32B 编码器。' }
      }
      if (/(?:^|[_-])(?:2|4)b(?:[_.-]|$)/.test(name)) {
        return { compatible: 'wrong', score: -1000, tier, badge: '非 8B', note: 'Ideogram 4.6 需要 Qwen3-VL-8B 文本编码器。' }
      }
      if (/qwen3[_-]?vl/.test(name) && /(?:^|[_-])8b(?:[_.-]|$)/.test(name)) score += 100
      else {
        return { compatible: 'caution', score: -300, tier, badge: '非 8B', note: '文件名未标明 Qwen3-VL-8B' }
      }
      if (tier === 'nvfp4' && gpu && gpu.supportsNvfp4 === false) {
        return { compatible: 'wrong', score: -800, tier, badge: '仅 Blackwell', note: `当前显卡（${gpu.gpuName || gpu.arch}）不支持 NVFP4 文本编码器。` }
      }
      if (targetTier && tier === targetTier) {
        score += 60
        compatible = 'recommended'
        badge = '配套 · ' + (IDEOGRAM_TIER_META[tier]?.shortLabel || tier.toUpperCase())
      } else if (tier) {
        score += tier === 'int8' ? 30 : (tier === 'bf16' ? 20 : 15)
        badge = IDEOGRAM_TIER_META[tier]?.shortLabel || tier.toUpperCase()
      }
      return { compatible, score, tier, badge, note }
    }
    if (/(?:^|[_-])(?:2|4|8)b(?:[_.-]|$)/.test(name)) {
      return {
        compatible: 'wrong',
        score: -1000,
        tier,
        badge: '需 Plato Key',
        note: '小型 Qwen3-VL 编码器需要 Plato Key，当前插件仅支持 32B。',
      }
    }
    if (/32b/.test(name)) score += 100
    else {
      return {
        compatible: 'caution',
        score: -300,
        tier,
        badge: '非 32B',
        note: '文件名未标明 Qwen3-VL 32B',
      }
    }
    if (tier === 'nvfp4' && gpu && gpu.supportsNvfp4 === false) {
      return {
        compatible: 'wrong',
        score: -800,
        tier,
        badge: '仅 Blackwell',
        note: `当前显卡（${gpu.gpuName || gpu.arch}）不支持 NVFP4 文本编码器。`,
      }
    }
    if (targetTier && tier === targetTier) {
      score += 60
      compatible = 'recommended'
      badge = '配套 · ' + (TIER_META[tier]?.shortLabel || tier.toUpperCase())
    } else if (tier) {
      score += tier === 'int8' ? 30 : (tier === 'int4' ? 25 : 20)
      badge = TIER_META[tier]?.shortLabel || tier.toUpperCase()
    }
    return { compatible, score, tier, badge, note }
  }

  if (role === 'videoVae') {
    if (/int8.*convrot|convrot.*int8/.test(name)) {
      return { compatible: 'recommended', score: 150, tier: 'int8', badge: '官方默认', note: '含完整编码器 + INT8 解码器' }
    }
    if (/fp16|f16/.test(name)) {
      return { compatible: 'ok', score: 110, tier: 'fp16', badge: 'FP16 可选', note: '体积更大，启用 FP16 解码' }
    }
    return { compatible: 'ok', score: 80, tier, badge: tier ? tier.toUpperCase() : '', note: '' }
  }

  if (role === 'audioVae') {
    if (/minimax_h3_audio_vae_fp32/.test(name)) {
      return { compatible: 'recommended', score: 150, tier: 'fp32', badge: '官方默认', note: '' }
    }
    return { compatible: 'ok', score: 90, tier, badge: '', note: '' }
  }

  if (role === 'imageVae') {
    if (ideogram) {
      if (isFlux2SmallVae(name)) {
        return { compatible: 'wrong', score: -900, tier, badge: '精简版不兼容', note: 'Ideogram 4.6 需要完整版 flux2-vae.safetensors（约 321 MB，512 通道）；精简版（如 flux2-vae_small，384 通道）会导致解码器维度不匹配报错。' }
      }
      if (/flux2[_-]?vae/.test(name)) {
        return { compatible: 'recommended', score: 160, tier: 'bf16', badge: '官方配套', note: 'Ideogram 4.6 配套 Flux.2 32-ch VAE' }
      }
      if (/minimax|h3[_-]?image[_-]?vae|ostris/.test(name)) {
        return { compatible: 'wrong', score: -900, tier, badge: 'H3 VAE', note: '这是 MiniMax-H3 图片 VAE；Ideogram 4.6 需要 flux2-vae.safetensors。' }
      }
      return { compatible: 'caution', score: -200, tier, badge: '未知 VAE', note: '请确认是否为 Flux.2 32-ch VAE（flux2-vae.safetensors）' }
    }
    if (/flux2[_-]?vae/.test(name)) {
      return { compatible: 'wrong', score: -900, tier, badge: 'Flux.2 VAE', note: '这是 Ideogram 4.6 用的 Flux.2 VAE，不能用于 H3-Image / Ref2VA。' }
    }
    if (/ostris/.test(name)) {
      return { compatible: 'recommended', score: 160, tier: 'fp16', badge: 'Tela 推荐', note: 'Ostris 2D 图片 VAE，Tela 默认优先' }
    }
    if (/minimax_h3_image_vae/.test(name)) {
      return { compatible: 'ok', score: 120, tier: 'fp16', badge: '官方备用', note: '' }
    }
    return { compatible: 'ok', score: 80, tier, badge: '', note: '' }
  }

  if (role === 'dwdAdapter') {
    if (/4[_-]?step/.test(name)) return { compatible: 'recommended', score: 140, tier, badge: '4 步', note: '' }
    if (/2[_-]?step/.test(name)) return { compatible: 'ok', score: 120, tier, badge: '2 步', note: '' }
    return { compatible: 'ok', score: 80, tier, badge: '', note: '' }
  }

  if (role === 'upscaler' || role === 'upscalerVae') {
    const wantsSeedvr = kind === 'seedvr2'
    const wantsRelay = kind === 'relayvsr'
    const isSeedvr = /seedvr/.test(name) || (/^ema[_-]?vae/.test(name) && isSeedvrParentDirPath(file))
    const isRelay = /relay|flash[_-]?vae/.test(name)
    if (wantsSeedvr && isRelay) return { compatible: 'wrong', score: -900, tier, badge: 'RelayVSR', note: '当前类型为 SeedVR2，不要选 RelayVSR 文件' }
    if (wantsRelay && isSeedvr) return { compatible: 'wrong', score: -900, tier, badge: 'SeedVR2', note: '当前类型为 RelayVSR，不要选 SeedVR2 文件' }
    if ((wantsSeedvr && isSeedvr) || (wantsRelay && isRelay)) {
      return { compatible: 'recommended', score: 150, tier, badge: '配套', note: '' }
    }
    return { compatible: 'ok', score: 80, tier, badge: '', note: '' }
  }

  if (role === 'lora') {
    const { isFl, isRef } = detectLoraVariant(name)
    if (pageId === 'fl' && isRef && !isFl) {
      return { compatible: 'caution', score: -200, tier, badge: 'Ref2VA', note: '这是 Ref2VA 变体 LoRA，首尾帧应选 FL2VA 变体' }
    }
    if ((pageId === 'ref' || pageId === 'repaint') && isFl && !isRef) {
      return { compatible: 'caution', score: -200, tier, badge: 'FL2VA', note: '这是 FL2VA 变体 LoRA，参考图/重绘应选 Ref2VA 变体' }
    }
    const isPika = /pika/.test(name)
    if (isPika && ((pageId === 'fl' && isFl) || ((pageId === 'ref' || pageId === 'repaint') && isRef))) {
      return { compatible: 'recommended', score: 160, tier, badge: 'Pika 推荐', note: '' }
    }
    if ((pageId === 'fl' && isFl) || ((pageId === 'ref' || pageId === 'repaint') && isRef)) {
      return { compatible: 'ok', score: 120, tier, badge: pageId === 'fl' ? 'FL2VA' : 'Ref2VA', note: '' }
    }
    return { compatible: 'ok', score: 60, tier, badge: '', note: '' }
  }

  return { compatible: 'ok', score: 50, tier, badge: '', note: '' }
}

function pickBestCandidate(rows, pageId, kind, role, options) {
  if (!Array.isArray(rows) || !rows.length) return null
  let best = null
  for (const row of rows) {
    if (!row || !row.path) continue
    const scored = scoreCandidateForContext(pageId, kind, role, row.path, options)
    if (scored.compatible === 'wrong') continue
    if (options.requireTier && scored.tier !== options.requireTier) continue
    if (!best || scored.score > best.scored.score
      || (scored.score === best.scored.score && String(row.name).localeCompare(String(best.row.name)) < 0)) {
      best = { row, scored }
    }
  }
  return best ? best.row : null
}

/** Return the required + useful roles for a page/kind stack. */
export function stackRolesFor(pageId, kind) {
  if (pageId === 'upscale') return ['upscaler', 'upscalerVae']
  if (isIdeogramKind(pageId, kind)) return ['checkpoint', 'textEncoder', 'imageVae']
  if (pageId === 'image') return ['checkpoint', 'textEncoder', 'imageVae']
  if (pageId === 'imgedit' || pageId === 'repaint') return ['checkpoint', 'textEncoder', 'imageVae', 'videoVae']
  if (pageId === 'fl' && kind === 'dwd') return ['checkpoint', 'textEncoder', 'audioVae', 'dwdAdapter']
  if ((pageId === 'fl' || pageId === 'ref') && kind === 'latent') {
    return ['checkpoint', 'textEncoder', 'videoVae', 'audioVae', 'latentUpscaler']
  }
  return ['checkpoint', 'textEncoder', 'videoVae', 'audioVae']
}

/**
 * Build recommended model stacks (INT8 / INT4 / NVFP4, or RelayVSR / SeedVR2 for upscale)
 * populated with locally discovered candidate files.
 */
export function buildRecommendedStacks(pageId, kind, candidates, gpu) {
  const cand = candidates && typeof candidates === 'object' ? candidates : {}
  const gpuProfile = gpu || classifyGpuProfile(null)

  if (pageId === 'upscale') {
    const families = [
      { id: 'relayvsr', label: 'RelayVSR 2x（推荐）', labelEn: 'RelayVSR 2x (Recommended)', summary: 'RelayVSR 2x 主模型 + 配套 2x Flash VAE。', summaryEn: 'RelayVSR 2x model + matching 2x Flash VAE.' },
      { id: 'seedvr2', label: 'SeedVR2', labelEn: 'SeedVR2', summary: 'SeedVR2 3B/7B 超分模型 + 配套 EMA VAE。', summaryEn: 'SeedVR2 3B/7B upscaler + matching EMA VAE.' },
    ]
    return families.map((fam) => {
      const up = pickBestCandidate(cand.upscaler, 'upscale', fam.id, 'upscaler', { gpu: gpuProfile })
      const vae = pickBestCandidate(cand.upscalerVae, 'upscale', fam.id, 'upscalerVae', { gpu: gpuProfile })
      const files = { upscaler: up ? up.path : '', upscalerVae: vae ? vae.path : '' }
      const missing = []
      if (!files.upscaler) missing.push('upscaler')
      if (!files.upscalerVae) missing.push('upscalerVae')
      return {
        id: fam.id,
        tier: fam.id,
        kind: fam.id,
        label: fam.label,
        labelEn: fam.labelEn,
        summary: fam.summary,
        summaryEn: fam.summaryEn,
        recommended: fam.id === 'relayvsr',
        supported: true,
        ready: missing.length === 0,
        partial: missing.length > 0 && missing.length < 2,
        missingRoles: missing,
        files,
        loraApply: 'fold',
        recommendedLora: null,
      }
    })
  }

  if (isIdeogramKind(pageId, kind)) {
    const roles = stackRolesFor(pageId, kind)
    return IDEOGRAM_TIER_ORDER.map((tier) => {
      const meta = IDEOGRAM_TIER_META[tier]
      const files = {}
      const missingRoles = []
      let foundCount = 0
      for (const role of roles) {
        const requireTier = (role === 'checkpoint' || role === 'textEncoder') ? tier : ''
        const picked = pickBestCandidate(cand[role], pageId, kind, role, { targetTier: tier, requireTier, gpu: gpuProfile })
        files[role] = picked ? picked.path : ''
        if (picked) foundCount += 1
        else missingRoles.push(role)
      }
      return {
        id: tier,
        tier,
        label: meta.label,
        labelEn: meta.labelEn,
        summary: meta.summary,
        summaryEn: meta.summaryEn,
        recommended: tier === 'int8',
        supported: true,
        ready: missingRoles.length === 0,
        partial: foundCount > 0 && missingRoles.length > 0,
        missingRoles,
        requiredCount: roles.length,
        foundCount,
        files,
        loraApply: 'fold',
        recommendedLora: null,
      }
    })
  }

  if (pageId === 'fl' && kind === 'dwd') {
    // DWD adapter overlays cannot load on pre-quantized INT4/NVFP4 DiTs and skip
    // Video VAE decoding. Only offer INT8 and BF16 stacks, never Pika LoRA add-ons.
    const roles = stackRolesFor(pageId, kind)
    const dwdMeta = {
      int8: {
        label: 'INT8 DWD 推荐', labelEn: 'INT8 DWD (Recommended)',
        summary: 'pruned INT8 FL2VA 主模型 + DWD Adapter + 音频 VAE（不走视频 VAE 解码），piflow 2/4/8 步。',
        summaryEn: 'pruned INT8 FL2VA checkpoint + DWD adapter + audio VAE (no Video VAE decode), piflow at 2/4/8 steps.',
      },
      bf16: {
        label: 'BF16 DWD 画质', labelEn: 'BF16 DWD Quality',
        summary: 'pruned BF16 FL2VA 主模型 + DWD Adapter + 音频 VAE，适合显存充足时追求更高主模型精度。',
        summaryEn: 'pruned BF16 FL2VA checkpoint + DWD adapter + audio VAE, for higher DiT precision when VRAM allows.',
      },
    }
    return DWD_TIER_ORDER.map((tier) => {
      const files = {}
      const missingRoles = []
      let foundCount = 0
      for (const role of roles) {
        // DWD only constrains DiT precision; the 32B text encoder may stay INT8/INT4/NVFP4.
        const options = role === 'checkpoint'
          ? { targetTier: tier, requireTier: tier, gpu: gpuProfile }
          : { gpu: gpuProfile }
        const picked = pickBestCandidate(cand[role], pageId, kind, role, options)
        files[role] = picked ? picked.path : ''
        if (picked) foundCount += 1
        else missingRoles.push(role)
      }
      const meta = dwdMeta[tier]
      return {
        id: tier,
        tier,
        kind,
        label: meta.label,
        labelEn: meta.labelEn,
        summary: meta.summary,
        summaryEn: meta.summaryEn,
        recommended: tier === 'int8',
        supported: true,
        ready: missingRoles.length === 0,
        partial: foundCount > 0 && missingRoles.length > 0,
        missingRoles,
        requiredCount: roles.length,
        foundCount,
        files,
        loraApply: 'fold',
        recommendedLora: null,
      }
    })
  }

  const roles = stackRolesFor(pageId, kind)
  // For imgedit, videoVae is required by Tela for latent reference-image encoding;
  // keep it part of readiness so a stack missing videoVae does not claim to be fully ready.
  const optionalRoles = new Set(pageId === 'repaint' ? ['videoVae'] : [])
  const stacks = []

  for (const tier of TIER_ORDER) {
    const meta = TIER_META[tier]
    const supported = !(tier === 'nvfp4' && gpuProfile.supportsNvfp4 === false)
    const files = {}
    const missingRoles = []
    let foundCount = 0

    for (const role of roles) {
      const requireTier = (role === 'checkpoint' || role === 'textEncoder') ? tier : ''
      const picked = supported
        ? pickBestCandidate(cand[role], pageId, kind, role, { targetTier: tier, requireTier, gpu: gpuProfile })
        : null
      files[role] = picked ? picked.path : ''
      if (picked) {
        foundCount += 1
      } else if (!optionalRoles.has(role)) {
        missingRoles.push(role)
      }
    }

    const loraApply = (tier === 'int4' || tier === 'nvfp4') ? 'branch' : 'fold'
    let recommendedLora = null
    if (supported && (pageId === 'fl' || pageId === 'ref' || pageId === 'repaint')) {
      const pikaBest = pickBestCandidate(
        (cand.lora || []).filter((r) => /pika/i.test(String(r && r.name || ''))),
        pageId, kind, 'lora', { targetTier: tier, gpu: gpuProfile },
      )
      if (pikaBest) {
        recommendedLora = { path: pikaBest.path, name: pikaBest.name, strength: 1, apply: loraApply }
      }
    }

    const requiredCount = roles.filter((r) => !optionalRoles.has(r)).length
    stacks.push({
      id: tier,
      tier,
      label: meta.label,
      labelEn: meta.labelEn,
      summary: meta.summary,
      summaryEn: meta.summaryEn,
      recommended: supported && gpuProfile.recommendedTier === tier,
      supported,
      ready: supported && missingRoles.length === 0,
      partial: supported && foundCount > 0 && missingRoles.length > 0,
      missingRoles,
      requiredCount,
      foundCount,
      files,
      loraApply,
      recommendedLora,
    })
  }

  return stacks
}

/**
 * Given a newly chosen checkpoint (or upscaler) and current draft files/loras,
 * suggest companion files to fill or align (text encoder of the same tier, default VAEs,
 * and LoRA apply mode fold/branch).
 * Never overwrites non-empty fields unless `forceAlignTier` is true for textEncoder.
 */
export function suggestCompanionsForCheckpoint(pageId, kind, checkpointPath, currentFiles, currentLoras, candidates, gpu) {
  const cand = candidates && typeof candidates === 'object' ? candidates : {}
  const gpuProfile = gpu || classifyGpuProfile(null)
  const files = Object.assign({}, currentFiles || {})
  let effectiveKind = kind
  if (pageId === 'upscale' && checkpointPath) {
    const upName = baseNameLower(checkpointPath)
    if (/seedvr/.test(upName)) effectiveKind = 'seedvr2'
    else if (/relay/.test(upName)) effectiveKind = 'relayvsr'
  }
  const roles = stackRolesFor(pageId, effectiveKind)
  const tier = detectPrecisionTier(checkpointPath)
  const changes = []

  for (const role of roles) {
    if (role === 'checkpoint' || role === 'upscaler') continue
    const existing = String(files[role] || '').trim()
    if (existing) continue
    // Prefer matching tier for textEncoder, fall back to best valid 32B encoder if exact tier missing.
    const ideogram = isIdeogramKind(pageId, effectiveKind)
    const allowedTiers = ideogram ? IDEOGRAM_TIER_ORDER : TIER_ORDER
    let picked = null
    if (role === 'textEncoder' && tier && allowedTiers.includes(tier)) {
      picked = pickBestCandidate(cand[role], pageId, effectiveKind, role, { targetTier: tier, requireTier: tier, gpu: gpuProfile })
    }
    if (!picked) {
      const fallbackTier = ideogram ? (tier === 'bf16' ? 'bf16' : 'int8') : (tier || gpuProfile.recommendedTier)
      picked = pickBestCandidate(cand[role], pageId, effectiveKind, role, { targetTier: fallbackTier, gpu: gpuProfile })
    }
    if (picked) {
      files[role] = picked.path
      changes.push({ role, path: picked.path, name: picked.name, reason: role === 'textEncoder' && tier ? 'matched-tier' : 'default' })
    }
  }

  // Auto-switch LoRA apply mode from fold -> branch when picking an INT4 / NVFP4 checkpoint.
  let loras = Array.isArray(currentLoras) ? currentLoras.map((item) => Object.assign({}, item)) : []
  let loraAdjusted = 0
  if (tier === 'int4' || tier === 'nvfp4') {
    for (const item of loras) {
      if (item && String(item.apply || 'fold').toLowerCase() === 'fold') {
        item.apply = 'branch'
        loraAdjusted += 1
      }
    }
  }

  return { files, loras, tier, changes, loraAdjusted }
}

/**
 * Cross-file & hardware compatibility analysis for a version.
 * Returns { errors, warnings, summary }:
 * - `errors`: hard incompatibilities that will fail in Tela (block save/launch)
 * - `warnings`: soft mismatches / suboptimal combinations (allow save, explain clearly)
 */
export function analyzeVersionCompatibility(pageId, version, gpu) {
  const errors = []
  const warnings = []
  const files = (version && version.files) || {}
  const kind = (version && version.kind) || ''
  const gpuProfile = gpu || null
  const ideogram = isIdeogramKind(pageId, kind)

  const ckpt = String(files.checkpoint || '').trim()
  const textEnc = String(files.textEncoder || '').trim()
  const videoVae = String(files.videoVae || '').trim()
  const imageVae = String(files.imageVae || '').trim()
  const ckptTier = detectPrecisionTier(ckpt)
  const textTier = detectPrecisionTier(textEnc)

  // 0. Hard guard: Ideogram 4.6 only supports INT8 or BF16 DiT checkpoints.
  if (ideogram && ckpt && (ckptTier === 'int4' || ckptTier === 'nvfp4')) {
    errors.push({
      role: 'checkpoint',
      roleLabel: '大模型',
      path: ckpt,
      message: 'Ideogram 4.6 仅支持 INT8（ideogram_4.6_int8_convrot）或 BF16（ideogram_4.6_bf16）主模型，不支持 INT4 或 NVFP4。',
    })
  }

  // 0b. Hard guard: Ideogram 4.6 requires full Flux.2 VAE (512-ch decoder), not flux2-vae_small (384-ch).
  if (ideogram && imageVae && isFlux2SmallVae(imageVae)) {
    errors.push({
      role: 'imageVae',
      roleLabel: 'VAE（Flux.2）',
      path: imageVae,
      message: 'Ideogram 4.6 需要完整版 flux2-vae.safetensors（512 通道，decoder.conv_in.bias 为 2048 字节）；当前选择的是精简版 Flux.2 VAE（384 通道），生图时会报维度不匹配错误。请改选 flux2-vae.safetensors。',
    })
  }

  // 1. Hard guard: Comfy-Org / community H3-Image NVFP4 cannot run in Tela.
  if (!ideogram && (pageId === 'image' || pageId === 'imgedit') && ckpt && isUnsupportedComfyImageNvfp4(ckpt)) {
    errors.push({
      role: 'checkpoint',
      roleLabel: '大模型',
      path: ckpt,
      message: '普通 ComfyUI / Comfy-Org 的 NVFP4 H3-Image 主模型不兼容 Tela；请改用 Sfumato Tela 校准版（minimax-h3-image-nvfp4.safetensors，仅 Blackwell）或 INT8 / INT4 版本。',
    })
  }

  // 1c. Hard guard: DWD (pi-H3 1.5) only runs on unquantized INT8/BF16 pruned FL2VA.
  if (pageId === 'fl' && kind === 'dwd') {
    if (ckpt && (ckptTier === 'int4' || ckptTier === 'nvfp4')) {
      errors.push({
        role: 'checkpoint',
        roleLabel: '大模型',
        path: ckpt,
        message: 'DWD（pi-H3 1.5）仅支持 INT8 或 BF16 主模型，不能搭配 INT4 / W4A8 / NVFP4 预量化权重。',
      })
    }
    const wf = (version && version.params) ? String(version.params['window-frames'] || '').trim() : ''
    if (wf && Number.isFinite(Number(wf)) && Number(wf) > 0) {
      errors.push({
        role: 'window-frames',
        roleLabel: '窗口化 (window-frames)',
        path: '',
        message: 'DWD（pi-H3 1.5）只支持单段渲染，不能与窗口化参数 window-frames 同时使用（请关闭 window-frames 或改用非 DWD 版本）',
      })
    }
  }

  // 2. Hard guard: NVFP4 requires Blackwell (sm_120/sm_121).
  if (gpuProfile && gpuProfile.supportsNvfp4 === false) {
    const gpuDesc = gpuProfile.gpuName || gpuProfile.arch || '当前显卡'
    if (!ideogram && ckpt && ckptTier === 'nvfp4') {
      errors.push({
        role: 'checkpoint',
        roleLabel: '大模型',
        path: ckpt,
        message: `${gpuDesc} 不支持 NVFP4 主模型（仅 RTX 50 系 Blackwell / PRO 6000 / GB10 可运行）；请改选 INT8 或 INT4/W4A8 主模型。`,
      })
    }
    if (textEnc && textTier === 'nvfp4') {
      errors.push({
        role: 'textEncoder',
        roleLabel: '文本编码器',
        path: textEnc,
        message: ideogram
          ? `${gpuDesc} 不支持 NVFP4 文本编码器（仅 Blackwell 可运行）；请改选 INT8 或 BF16 的 Qwen3-VL-8B 文本编码器。`
          : `${gpuDesc} 不支持 NVFP4-AWQ 文本编码器（仅 Blackwell 可运行）；请改选 INT8 或 INT4 文本编码器。`,
      })
    }
  }

  // 3. Hard guard for upscale family mismatch (RelayVSR model + SeedVR2 VAE or vice versa).
  if (pageId === 'upscale') {
    const up = baseNameLower(files.upscaler)
    const upVae = baseNameLower(files.upscalerVae)
    const upIsSeedvr = /seedvr/.test(up)
    const upIsRelay = /relay/.test(up)
    const vaeIsSeedvr = /seedvr/.test(upVae) || (/^ema[_-]?vae/.test(upVae) && isSeedvrParentDirPath(files.upscalerVae))
    const vaeIsRelay = /relay|flash[_-]?vae/.test(upVae)
    if ((upIsSeedvr && vaeIsRelay) || (upIsRelay && vaeIsSeedvr)) {
      errors.push({
        role: 'upscalerVae',
        roleLabel: '超分 VAE',
        path: String(files.upscalerVae || ''),
        message: '超分模型和超分 VAE 不属于同一系列（RelayVSR 与 SeedVR2 不能混配）。',
      })
    }
  }

  // 4. Soft warning: imgedit / repaint without videoVae (needed for reference image encoding).
  if (!ideogram && pageId === 'imgedit' && !videoVae) {
    warnings.push({
      role: 'videoVae',
      roleLabel: '视频 VAE',
      path: '',
      message: '图生图带参考图编辑时，Tela 需要 H3 视频 VAE 来编码参考图；留空会在提交参考图时报错（video VAE encoder not found）。',
    })
  }

  // 5. Soft warning: checkpoint vs text encoder precision mismatch (allowed by Tela, worth flagging).
  const compareTiers = ideogram ? IDEOGRAM_TIER_ORDER : TIER_ORDER
  const compareMeta = ideogram ? IDEOGRAM_TIER_META : TIER_META
  if (ckptTier && textTier && compareTiers.includes(ckptTier) && compareTiers.includes(textTier) && ckptTier !== textTier) {
    const ckptLabel = compareMeta[ckptTier].shortLabel
    const textLabel = compareMeta[textTier].shortLabel
    warnings.push({
      role: 'textEncoder',
      roleLabel: '文本编码器',
      path: textEnc,
      message: `主模型（${ckptLabel}）与文本编码器（${textLabel}）档位不一致。Tela 允许混配，但同档位配套（如 ${ckptLabel} 配 ${ckptLabel}）显存/速度表现更均衡。`,
    })
  }

  // 6. Soft warning: LoRA FL2VA/Ref2VA variant mismatch on fl/ref/repaint.
  if (!ideogram && (pageId === 'fl' || pageId === 'ref' || pageId === 'repaint')) {
    for (const item of (version && version.loras) || []) {
      if (!item || !item.path) continue
      const lname = baseNameLower(item.path)
      const { isFl, isRef } = detectLoraVariant(lname)
      if (pageId === 'fl' && isRef && !isFl) {
        warnings.push({
          role: 'lora',
          roleLabel: 'LoRA',
          path: item.path,
          message: `LoRA 文件名包含 Ref2VA（${path.basename(item.path)}），但当前是首尾帧（FL2VA）功能，请确认是否选错变体。`,
        })
      } else if ((pageId === 'ref' || pageId === 'repaint') && isFl && !isRef) {
        warnings.push({
          role: 'lora',
          roleLabel: 'LoRA',
          path: item.path,
          message: `LoRA 文件名包含 FL2VA（${path.basename(item.path)}），但当前是${pageId === 'repaint' ? '重绘' : '参考图'}（Ref2VA）功能，请确认是否选错变体。`,
        })
      }
    }
  }

  // 7. Soft warning: INT8 on <= 16 GB GPU (works with offloading, slower).
  if (!ideogram && gpuProfile && gpuProfile.vramTotalMB && gpuProfile.vramTotalMB <= 17000 && ckptTier === 'int8' && textTier === 'int8') {
    warnings.push({
      role: 'checkpoint',
      roleLabel: '大模型',
      path: ckpt,
      message: `当前显卡显存为 ${gpuProfile.vramGB} GB，全套 INT8 需要频繁卸载到内存；如果速度偏慢，建议改用 INT4 / W4A8 组合。`,
    })
  }
  if (ideogram && gpuProfile && gpuProfile.vramTotalMB && gpuProfile.vramTotalMB <= 25000 && ckptTier === 'bf16') {
    warnings.push({
      role: 'checkpoint',
      roleLabel: '大模型',
      path: ckpt,
      message: `当前显卡显存为 ${gpuProfile.vramGB} GB，Ideogram 4.6 BF16（18 GB DiT）需要较频繁卸载；日常推荐改用官方 INT8-ConvRot（9 GB）。`,
    })
  }

  // 8. Soft tip: imageVae fallback vs Ostris recommended.
  if (!ideogram && (pageId === 'image' || pageId === 'imgedit' || pageId === 'repaint') && imageVae && /minimax_h3_image_vae/i.test(imageVae)) {
    warnings.push({
      role: 'imageVae',
      roleLabel: '图片 VAE',
      path: imageVae,
      message: '当前使用的是官方备用 2D 图片 VAE；如有条件可换成 Tela 推荐的 ostris_h3_image_vae_fp16.safetensors。',
    })
  }

  let comboStatus = 'incomplete'
  if (errors.length > 0) comboStatus = 'incompatible'
  else if (ckpt && textEnc) {
    comboStatus = (ckptTier && textTier && ckptTier === textTier) ? 'matched' : 'mixed'
  } else if (pageId === 'upscale' && files.upscaler && files.upscalerVae) {
    comboStatus = 'matched'
  }

  return {
    errors,
    warnings,
    combo: {
      status: comboStatus,
      checkpointTier: ckptTier,
      textEncoderTier: textTier,
    },
  }
}

/**
 * Rank & annotate candidates for a specific (pageId, kind, targetTier, gpu).
 * Returns `{ [role]: Array<{ name, path, bytes, tier, compatible, badge, note, score }> }`.
 */
export function rankCandidatesForPage(pageId, kind, candidates, options = {}) {
  const cand = candidates && typeof candidates === 'object' ? candidates : {}
  const out = {}
  for (const [role, rows] of Object.entries(cand)) {
    const ranked = (Array.isArray(rows) ? rows : []).map((row) => {
      const scored = scoreCandidateForContext(pageId, kind, role, row.path, options)
      return Object.assign({}, row, {
        tier: scored.tier,
        compatible: scored.compatible,
        badge: scored.badge,
        note: scored.note,
        score: scored.score,
      })
    })
    ranked.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return String(a.name || '').localeCompare(String(b.name || ''))
    })
    out[role] = ranked
  }
  return out
}
