// Full cross-conflict matrix between global `extraArgs` (and structured global
// engine options like quantDit) and a target model version preset.
// Zero Node built-in imports so both server and browser bundle can share one source.
// Mirrors Tela v0.6.1:
// - native/src/engine/options.cpp (shared flags & ModelSpec guards)
// - native/src/models/h3/options.cpp (H3-only flags & spectral/guidance/slg)
// - native/src/models/ideogram4/options.cpp (Ideogram 4.6 hard limits)
// - native/src/models/h3/pipeline.cpp & pipeline/inpaint.cpp & pipeline/upscale.cpp
// - docs/cli.md (windowing, multistep samplers, offline fetch)

import { parseExtraArgs, tokenizeExtraArgs, validateQuantSpec } from '../../engine-settings.js'
import { parseSpectralSpec, parseGuidanceSpec, parseSlgSpec } from './inference-rules.js'
import { isRemoteModelUrl } from './model-assets.js'

export const H3_ONLY_EXTRA_FLAGS = Object.freeze([
  '--qkv-chunk',
  '--refiner-residency',
  '--swiglu-quant',
  '--spark',
  '--spark-reblock-reuse',
  '--step-cache',
  '--guidance',
  '--slg',
  '--ref-tokens',
  '--ref-mask',
  '--ref-vlm-drop',
  '--ref-cache',
  '--window-frames',
  '--window-overlap',
  '--window-rope',
  '--window-blend',
  '--refmod',
  '--dial',
  '--spectral',
])

const MULTISTEP_SAMPLERS = new Set([
  'res_multistep',
  'er_sde',
  'dpmpp_2m',
  'dpmpp_2m_sde',
  'dpmpp_3m_sde',
])

const LOW_BIT_DIT_QUANTS = new Set(['w4a4', 'w4a8', 'nvfp4', 'nvfp4a8'])
const IDEOGRAM_DIT_QUANTS = new Set(['bf16', 'int8'])

function parseExtraFlagMap(extraArgsRaw) {
  const text = String(extraArgsRaw || '').trim()
  if (!text) return { map: {}, flags: new Set(), hasOffline: false, quantMap: {}, parseError: '' }
  let tokens = []
  try {
    tokens = parseExtraArgs(text).tokens
  } catch (error) {
    // Fallback token scan so we still detect --offline or basic flags even if another flag is invalid.
    try {
      const rawTokens = tokenizeExtraArgs(text)
      const flags = new Set()
      let hasOffline = false
      for (const tok of rawTokens) {
        if (tok === '--offline') { hasOffline = true; flags.add(tok) }
        else if (tok.startsWith('--')) flags.add(tok.split('=')[0])
      }
      return { map: {}, flags, hasOffline, quantMap: {}, parseError: String((error && error.message) || error) }
    } catch {
      return { map: {}, flags: new Set(), hasOffline: false, quantMap: {}, parseError: String((error && error.message) || error) }
    }
  }
  const map = {}
  const flags = new Set()
  const quantMap = {}
  let hasOffline = false
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    if (token === '--offline') {
      hasOffline = true
      flags.add('--offline')
      continue
    }
    if (!token.startsWith('--')) continue
    const value = tokens[i + 1] !== undefined ? String(tokens[i + 1]) : ''
    i += 1
    flags.add(token)
    if (token === '--quant') {
      try {
        const spec = validateQuantSpec(value)
        quantMap[spec.part] = spec.type
      } catch { /* ignored; validated by parseExtraArgs */ }
    } else {
      map[token] = value
    }
  }
  return { map, flags, hasOffline, quantMap, parseError: '' }
}

function isNonOff(val) {
  const t = String(val === undefined || val === null ? '' : val).trim().toLowerCase()
  return Boolean(t && t !== 'off' && t !== 'none' && t !== '0' && t !== 'false')
}

function parsePositiveInt(val) {
  const t = String(val === undefined || val === null ? '' : val).trim()
  if (!t || t.toLowerCase() === 'auto' || t.toLowerCase() === 'off') return 0
  const n = Number(t)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

function versionUsesRemoteUrl(version) {
  if (!version || typeof version !== 'object') return false
  const files = version.files && typeof version.files === 'object' ? version.files : {}
  for (const val of Object.values(files)) {
    if (isRemoteModelUrl(val)) return true
  }
  for (const lora of Array.isArray(version.loras) ? version.loras : []) {
    if (lora && isRemoteModelUrl(lora.path)) return true
  }
  return false
}

/**
 * Evaluate all global `extraArgs` (plus structured `engineOptions.quantDit`)
 * conflicts against one model version.
 *
 * Returns `{ errors: Array<{ role, roleLabel, message, path }>, warnings: Array<{ role, roleLabel, message, path }> }`.
 */
export function checkExtraArgsAgainstVersion({
  pageId = '',
  version = null,
  extraArgs = '',
  engineOptions = null,
  effectiveParams = {},
  latentMode = '',
  hasControlnet = false,
  hasRefLora = false,
  hasOffline = false,
} = {}) {
  const errors = []
  const warnings = []
  if (!version) return { errors, warnings }

  const parsed = parseExtraFlagMap(extraArgs)
  const offlineActive = Boolean(hasOffline || parsed.hasOffline)

  const addErr = (role, roleLabel, message) => {
    if (!errors.some((e) => e.role === role && e.message === message)) {
      errors.push({ role, roleLabel, message, path: '' })
    }
  }
  const addWarn = (role, roleLabel, message) => {
    if (!warnings.some((w) => w.role === role && w.message === message)) {
      warnings.push({ role, roleLabel, message, path: '' })
    }
  }

  // 1. Offline + remote model URL conflict (applies to every page including upscale).
  if (offlineActive && versionUsesRemoteUrl(version)) {
    addErr(
      'extraArgs',
      '额外启动参数 (extraArgs)',
      '全局 extraArgs 开启了 --offline，但当前版本包含远程 URL；引擎不会在启动时下载未缓存的模型，请移除 --offline 或改用本地文件',
    )
  }

  if (pageId === 'upscale') return { errors, warnings }

  const kind = String(version.kind || '')
  const ideogram = (pageId === 'image' || pageId === 'imgedit' || pageId === 'repaint') && kind === 'ideogram4'
  const h3Image = (pageId === 'image' || pageId === 'imgedit') && kind !== 'ideogram4' && kind !== 'ref2va'
  const isDwd = pageId === 'fl' && kind === 'dwd'
  const isPih3 = pageId === 'fl' && kind === 'pih3'
  const isLatent = kind === 'latent'
  const effLatentMode = isLatent ? (String(latentMode || version.latentMode || 'split').trim().toLowerCase() || 'split') : ''
  const cnActive = Boolean(hasControlnet || (version.files && String(version.files.controlnet || '').trim()))
  const refLoraEntry = Array.isArray(version.loras)
    ? version.loras.find((l) => l && l.path && String(l.apply || '').toLowerCase() === 'ref')
    : null
  const refLoraActive = Boolean(hasRefLora || refLoraEntry)

  const effQuantDit = String(
    parsed.quantMap.dit
    || (engineOptions && engineOptions.quantDit)
    || '',
  ).trim().toLowerCase()

  // 2. Ideogram 4.6 family restrictions (rejects all H3-only flags & video quant parts).
  if (ideogram) {
    const offendingH3 = H3_ONLY_EXTRA_FLAGS.filter((flag) => {
      if (!parsed.flags.has(flag)) return false
      if (['--spectral', '--guidance', '--slg', '--ref-tokens'].includes(flag)) {
        const val = String(parsed.map[flag] || '').trim().toLowerCase()
        return Boolean(val && val !== 'off' && val !== 'none')
      }
      return true
    })
    // Spectral / guidance / slg are already surfaced with specific messages by checkInferenceRules;
    // avoid duplicate errors for those three.
    const extraOnlyIdeogramFlags = offendingH3.filter((f) => !['--spectral', '--guidance', '--slg'].includes(f))
    if (extraOnlyIdeogramFlags.length) {
      addErr(
        'extraArgs',
        '额外启动参数 (extraArgs)',
        `Ideogram 4.6 不支持以下 H3 专属全局参数：${extraOnlyIdeogramFlags.join('、')}（请从引擎设置 extraArgs 中移除）`,
      )
    }
    if (parsed.quantMap['vae-video-enc'] || parsed.quantMap['vae-video-dec']) {
      addErr(
        'extraArgs',
        '额外启动参数 (extraArgs)',
        'Ideogram 4.6 使用 Flux.2 VAE，不支持全局 --quant vae-video-enc / vae-video-dec',
      )
    }
    if (effQuantDit && !IDEOGRAM_DIT_QUANTS.has(effQuantDit)) {
      addErr(
        'extraArgs',
        '额外启动参数 (extraArgs)',
        `Ideogram 4.6 仅支持 dit=int8 或 dit=bf16，与当前全局量化 dit=${effQuantDit} 冲突`,
      )
    }
    if (parsed.flags.has('--diff-diffusion') && isNonOff(parsed.map['--diff-diffusion']) && pageId !== 'repaint') {
      addWarn(
        'extraArgs',
        '额外启动参数 (extraArgs)',
        '全局 --diff-diffusion=on 仅在携带遮罩（mask）时生效，文生图/无遮罩编辑可能被引擎拒绝',
      )
    }
    return { errors, warnings }
  }

  // 3. H3-Image (non-Ref2VA still image) restrictions.
  const windowFrames = parsePositiveInt(
    parsed.map['--window-frames'] !== undefined
      ? parsed.map['--window-frames']
      : (effectiveParams && effectiveParams['window-frames']),
  )
  if (h3Image && windowFrames > 0) {
    addErr(
      'extraArgs',
      '额外启动参数 (extraArgs)',
      'H3-Image 为单帧静图模型，不能与全局 --window-frames 窗口化参数同时使用',
    )
  }
  if (h3Image && parsed.flags.has('--ref-tokens') && isNonOff(parsed.map['--ref-tokens'])) {
    const rt = String(parsed.map['--ref-tokens']).trim().toLowerCase()
    if (rt.startsWith('codec')) {
      addErr(
        'extraArgs',
        '额外启动参数 (extraArgs)',
        'H3-Image 不支持 :ref LoRA，无法搭配全局 --ref-tokens=codec',
      )
    }
  }
  if (h3Image && parsed.flags.has('--dial') && isNonOff(parsed.map['--dial'])) {
    addErr(
      'extraArgs',
      '额外启动参数 (extraArgs)',
      'H3-Image 不支持转向向量（--dial，仅 H3 音视频模型支持）',
    )
  }

  // 4. DWD / pi-H3 overlay global quantDit restriction (must stay INT8 / BF16).
  if ((isDwd || isPih3) && effQuantDit && LOW_BIT_DIT_QUANTS.has(effQuantDit)) {
    const label = isDwd ? 'DWD（pi-H3 1.5）' : 'pi-H3 1.5（LoRA overlay）'
    addErr(
      'extraArgs',
      '额外启动参数 (extraArgs)',
      `${label} 仅支持 INT8 或 BF16 主模型，与当前全局量化 dit=${effQuantDit} 冲突`,
    )
  }

  // 5. ControlNet × global extraArgs / quantDit cross-conflict matrix.
  if (cnActive) {
    if (effQuantDit && LOW_BIT_DIT_QUANTS.has(effQuantDit)) {
      addErr(
        'controlnet',
        'ControlNet',
        `ControlNet-Union 仅支持 INT8 或 BF16 主模型，与当前全局量化 dit=${effQuantDit} 冲突`,
      )
    }
    if (parsed.flags.has('--step-cache') && isNonOff(parsed.map['--step-cache'])) {
      addErr(
        'controlnet',
        'ControlNet',
        'ControlNet-Union 不能与全局 --step-cache 同时开启（请将 --step-cache 设为 off 或移除 ControlNet）',
      )
    }
    if (parsed.flags.has('--ref-cache') && isNonOff(parsed.map['--ref-cache'])) {
      addErr(
        'controlnet',
        'ControlNet',
        'ControlNet-Union 不能与全局 --ref-cache 同时开启（请将 --ref-cache 设为 off 或移除 ControlNet）',
      )
    }
    if (parsed.flags.has('--ref-tokens') && String(parsed.map['--ref-tokens'] || '').trim().toLowerCase().startsWith('pcrg')) {
      addErr(
        'controlnet',
        'ControlNet',
        'ControlNet-Union 不能与全局 --ref-tokens=pcrg 同时使用',
      )
    }
  }

  // 6. Windowing × global extraArgs / version preset cross-conflicts.
  if (windowFrames > 0) {
    const effKeyframeUntil = Number(
      (effectiveParams && effectiveParams['keyframe-until'] !== undefined)
        ? effectiveParams['keyframe-until']
        : 0,
    )
    if (Number.isFinite(effKeyframeUntil) && effKeyframeUntil > 0) {
      addErr(
        'window-frames',
        '窗口化 (window-frames)',
        `窗口化（--window-frames ${windowFrames}）不能与 keyframe-until=${effKeyframeUntil} 同时使用（人物/场景替换默认 0.9，请移除全局 --window-frames）`,
      )
    }
    const rawBlend = String(
      parsed.map['--window-blend'] !== undefined
        ? parsed.map['--window-blend']
        : ((effectiveParams && effectiveParams['window-blend']) || 'auto'),
    ).trim().toLowerCase()
    const blendMode = rawBlend.split(':')[0]
    const effSampler = String((effectiveParams && effectiveParams.sampler) || 'lcm').trim().toLowerCase()
    if ((blendMode === 'average' || blendMode === 'warmup') && MULTISTEP_SAMPLERS.has(effSampler)) {
      addErr(
        'window-frames',
        '窗口化 (window-frames)',
        `窗口混合模式 ${blendMode} 不支持多步采样器 ${effSampler}（请改用 lcm / euler / piflow 或将 --window-blend 改为 pin）`,
      )
    }
    if (parsed.flags.has('--step-cache') && isNonOff(parsed.map['--step-cache'])) {
      addWarn(
        'window-frames',
        '窗口化 (window-frames)',
        '窗口化运行会自动禁用全局 --step-cache（上游行为 windowed_cache_disable）',
      )
    }
    if (parsed.flags.has('--ref-cache') && isNonOff(parsed.map['--ref-cache'])) {
      addWarn(
        'window-frames',
        '窗口化 (window-frames)',
        '窗口化运行会自动禁用全局 --ref-cache（上游行为 windowed_cache_disable）',
      )
    }
    const effSteps = Number((effectiveParams && effectiveParams.steps) || 0)
    const sparkReuse = String(parsed.map['--spark-reblock-reuse'] || (engineOptions && engineOptions.sparkReblockReuse) || '').trim().toLowerCase()
    if (effSteps > 0 && effSteps <= 4 && sparkReuse !== 'off') {
      addWarn(
        'window-frames',
        '窗口化 (window-frames)',
        '窗口化搭配 4 步及以下低步数时，建议将 --spark-reblock-reuse 设为 off 以避免画面伪影',
      )
    }
  }

  // 7. Latent upscaler × global extraArgs (--spectral already handled by checkInferenceRules;
  //    --window-frames split already handled by validateLatentConfig).
  if (isLatent && effLatentMode === 'split' && windowFrames > 0) {
    addErr(
      'window-frames',
      '窗口化 (window-frames)',
      '二采拆步模式（S1+S2）不能与全局 --window-frames 同时使用（请改用精修模式 refine 或移除 --window-frames）',
    )
  }

  // 8. Global --ref-tokens=codec requires :ref LoRA in version (checkLoraGroupRules checks
  //    version.params['ref-tokens'], here we also catch global extraArgs --ref-tokens=codec).
  if (!h3Image && parsed.flags.has('--ref-tokens')) {
    const rt = String(parsed.map['--ref-tokens'] || '').trim().toLowerCase()
    if (rt.startsWith('codec')) {
      if (!refLoraActive) {
        addErr(
          'extraArgs',
          '额外启动参数 (extraArgs)',
          '全局 --ref-tokens=codec 需要当前版本挂载 1 个强度 > 0 的 :ref 模式 LoRA',
        )
      } else if (refLoraEntry && !(Number(refLoraEntry.strength) > 0)) {
        addErr(
          'extraArgs',
          '额外启动参数 (extraArgs)',
          '全局 --ref-tokens=codec 要求 :ref LoRA 的强度大于 0（当前为 0 或负数）',
        )
      }
    }
  }

  // 9. Spectral format / guidance / slg syntax if provided strictly via extraArgs.
  if (parsed.flags.has('--spectral')) {
    const sp = parseSpectralSpec(parsed.map['--spectral'])
    if (sp.error) addErr('spectral', '频谱加速 (spectral)', sp.error)
  }
  if (parsed.flags.has('--guidance')) {
    const g = parseGuidanceSpec(parsed.map['--guidance'])
    if (g.error) addErr('guidance', '引导策略 (guidance)', g.error)
  }
  if (parsed.flags.has('--slg')) {
    const s = parseSlgSpec(parsed.map['--slg'])
    if (s.error) addErr('slg', '跳层引导 (slg)', s.error)
  }

  return { errors, warnings }
}
