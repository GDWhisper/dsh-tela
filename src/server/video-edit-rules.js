// Pure video-edit (canvas/mask/denoise/diff-diffusion/facefix), dub,
// partial audio window lock (forced:START-END), and extend rules aligned with
// Tela v0.6.1 (h3/options.cpp, h3/pipeline/inpaint.cpp, h3/pipeline/encode.cpp,
// h3/pipeline/upscale.cpp, h3/pack.cpp, serve/routes.cpp, render_spec.cpp).
//
// Zero Node built-in imports so both backend and browser bundle can share it.

export const VIDEO_EDIT_IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.bmp']
export const VIDEO_EDIT_VIDEO_EXTS = ['.mp4', '.mov', '.mkv', '.webm', '.avi']
export const VIDEO_EDIT_DIFF_DIFFUSION_VALUES = ['', 'auto', 'on', 'off']
export const MAX_MASK_PX = 256

function extOf(value) {
  const text = String(value || '').trim().toLowerCase()
  const slash = Math.max(text.lastIndexOf('/'), text.lastIndexOf('\\'))
  const base = slash >= 0 ? text.slice(slash + 1) : text
  const dot = base.lastIndexOf('.')
  return dot >= 0 ? base.slice(dot) : ''
}

export function isLatentFile(value) {
  return extOf(value) === '.safetensors'
}

export function isImageMediaFile(value) {
  return VIDEO_EDIT_IMAGE_EXTS.includes(extOf(value))
}

export function isVideoMediaFile(value) {
  return VIDEO_EDIT_VIDEO_EXTS.includes(extOf(value))
}

export function isCanvasMediaFile(value) {
  return isImageMediaFile(value) || isVideoMediaFile(value) || isLatentFile(value)
}

export function isExtendMediaFile(value) {
  return isVideoMediaFile(value) || isLatentFile(value)
}

export function parseTimeTokenMs(raw) {
  const text = String(raw || '').trim().toLowerCase()
  if (!text) return NaN
  let match = /^(\d+(?:\.\d+)?)ms$/.exec(text)
  if (match) {
    const val = Number(match[1])
    return Number.isFinite(val) && val >= 0 ? Math.round(val) : NaN
  }
  match = /^(\d+(?:\.\d+)?)s?$/.exec(text)
  if (match) {
    const val = Number(match[1])
    return Number.isFinite(val) && val >= 0 ? Math.round(val * 1000) : NaN
  }
  return NaN
}

function formatSecFromMs(ms) {
  const s = ms / 1000
  return Number.isInteger(s) ? String(s) : String(Number(s.toFixed(3)))
}

/**
 * Parse HTTP audio mode string: auto | generate | none | forced | forced:START-END.
 * Over HTTP, Tela forbids file paths inside audio=.
 */
export function parseAudioWindowSpec(raw) {
  const text = String(raw === undefined || raw === null ? 'generate' : raw).trim().toLowerCase()
  if (!text || text === 'auto') {
    return { ok: true, mode: 'auto', hasWindow: false, startMs: 0, endMs: 0, normalized: 'auto', error: '' }
  }
  if (text === 'generate' || text === 'none' || text === 'forced') {
    return { ok: true, mode: text, hasWindow: false, startMs: 0, endMs: 0, normalized: text, error: '' }
  }
  const colon = text.indexOf(':')
  if (colon < 0) {
    return { ok: false, mode: '', hasWindow: false, startMs: 0, endMs: 0, normalized: '', error: 'audio 仅支持 auto、generate、none、forced 或 forced:START-END' }
  }
  const head = text.slice(0, colon)
  const rest = text.slice(colon + 1)
  if (head === 'generate' || head === 'none') {
    return { ok: false, mode: '', hasWindow: false, startMs: 0, endMs: 0, normalized: '', error: '音频窗口锁定仅支持 forced:START-END 模式（不能用于 generate 或 none）' }
  }
  if (head !== 'forced') {
    return { ok: false, mode: '', hasWindow: false, startMs: 0, endMs: 0, normalized: '', error: 'HTTP audio 参数不接受文件路径，请上传音轨到音频参考槽并使用 forced:START-END' }
  }
  const dash = rest.indexOf('-')
  if (dash <= 0 || dash >= rest.length - 1 || rest.indexOf('-', dash + 1) >= 0) {
    return { ok: false, mode: '', hasWindow: false, startMs: 0, endMs: 0, normalized: '', error: '音频锁定窗口格式应为 forced:START-END（例如 forced:0-3.5）' }
  }
  const startMs = parseTimeTokenMs(rest.slice(0, dash))
  const endMs = parseTimeTokenMs(rest.slice(dash + 1))
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs >= endMs) {
    return { ok: false, mode: '', hasWindow: false, startMs: 0, endMs: 0, normalized: '', error: '音频锁定窗口必须满足 0 <= START < END' }
  }
  return {
    ok: true,
    mode: 'forced',
    hasWindow: true,
    startMs,
    endMs,
    normalized: `forced:${formatSecFromMs(startMs)}-${formatSecFromMs(endMs)}`,
    error: '',
  }
}

export function buildExtendModifierSuffix(item) {
  if (!item || typeof item !== 'object') return ''
  const parts = []
  if (item.frames !== null && item.frames !== undefined && String(item.frames).trim() !== '') {
    parts.push(String(Math.trunc(Number(item.frames))))
  }
  if (item.at !== null && item.at !== undefined && String(item.at).trim() !== '') {
    parts.push('at=' + String(Math.trunc(Number(item.at))))
  }
  if (item.anchor === 'head' || item.anchor === 'tail') parts.push(item.anchor)
  if (item.noAudio) parts.push('no-audio')
  if (item.soft) parts.push('soft')
  return parts.length ? ':' + parts.join(':') : ''
}

function splitPathAndModifiers(spec) {
  const text = String(spec || '').trim()
  if (!text) return { path: '', mods: [] }
  // Preserve Windows drive colon (e.g. C:\...) when scanning trailing modifiers.
  const startIdx = /^[a-zA-Z]:[\\/]/.test(text) ? 2 : 0
  const idx = text.indexOf(':', startIdx)
  if (idx < 0) return { path: text, mods: [] }
  return {
    path: text.slice(0, idx).trim(),
    mods: text.slice(idx + 1).split(':').map((s) => s.trim()).filter(Boolean),
  }
}

export function parseExtendSpec(raw) {
  let filePath = ''
  let frames = null
  let at = null
  let anchor = ''
  let noAudio = false
  let hasAudioFlag = false
  let soft = false

  if (typeof raw === 'string') {
    const split = splitPathAndModifiers(raw)
    filePath = split.path
    if (!filePath) return { ok: false, normalized: null, error: 'extend 缺少视频或 latent 文件路径' }
    for (const tok of split.mods) {
      const low = tok.toLowerCase()
      if (/^\d+$/.test(low)) {
        if (frames !== null) return { ok: false, normalized: null, error: 'extend 修饰符重复：frames' }
        const n = Number(low)
        if (!Number.isInteger(n) || n <= 0) return { ok: false, normalized: null, error: 'extend frames 必须是正整数' }
        frames = n
      } else if (low.startsWith('at=')) {
        if (at !== null) return { ok: false, normalized: null, error: 'extend 修饰符重复：at=' }
        const rest = low.slice(3)
        if (!/^-?\d+$/.test(rest)) return { ok: false, normalized: null, error: 'extend at=<idx> 必须是整数' }
        at = Number(rest)
      } else if (low === 'head' || low === 'tail') {
        if (anchor) return { ok: false, normalized: null, error: 'extend 修饰符重复：head/tail' }
        anchor = low
      } else if (low === 'no-audio' || low === 'no_audio') {
        if (noAudio || hasAudioFlag) return { ok: false, normalized: null, error: 'extend 修饰符重复：audio/no-audio' }
        noAudio = true
      } else if (low === 'audio') {
        if (noAudio || hasAudioFlag) return { ok: false, normalized: null, error: 'extend 修饰符重复：audio/no-audio' }
        hasAudioFlag = true
      } else if (low === 'soft') {
        if (soft) return { ok: false, normalized: null, error: 'extend 修饰符重复：soft' }
        soft = true
      } else {
        return { ok: false, normalized: null, error: `extend 未知修饰符：${tok}` }
      }
    }
  } else if (raw && typeof raw === 'object') {
    filePath = String(raw.path || '').trim()
    if (!filePath) return { ok: false, normalized: null, error: 'extend 缺少视频或 latent 文件路径' }
    if (raw.frames !== undefined && raw.frames !== null && String(raw.frames).trim() !== '') {
      const n = Number(raw.frames)
      if (!Number.isInteger(n) || n <= 0) return { ok: false, normalized: null, error: 'extend frames 必须是正整数' }
      frames = n
    }
    if (raw.at !== undefined && raw.at !== null && String(raw.at).trim() !== '') {
      const s = String(raw.at).trim()
      if (!/^-?\d+$/.test(s)) return { ok: false, normalized: null, error: 'extend at=<idx> 必须是整数' }
      at = Number(s)
    }
    const anc = String(raw.anchor || '').trim().toLowerCase()
    if (anc && anc !== 'head' && anc !== 'tail') {
      return { ok: false, normalized: null, error: 'extend anchor 仅支持 head 或 tail' }
    }
    anchor = anc
    noAudio = Boolean(raw.noAudio)
    soft = Boolean(raw.soft)
  } else {
    return { ok: false, normalized: null, error: 'extend 条目格式不正确' }
  }

  if (!isExtendMediaFile(filePath)) {
    return { ok: false, normalized: null, error: 'extend 仅支持视频文件（mp4/mov/mkv/webm/avi）或 latent .safetensors' }
  }
  const normalized = { path: filePath, frames, at, anchor, noAudio, soft, isLatent: isLatentFile(filePath) }
  normalized.suffix = buildExtendModifierSuffix(normalized)
  return { ok: true, normalized, error: '' }
}

function isIntInRange(val, min, max) {
  return Number.isInteger(val) && val >= min && val <= max
}

/**
 * Full Tela v0.6.1 validation for video inpaint (canvas/mask/denoise/diff-diffusion/facefix),
 * dub, partial audio window lock, and extend.
 */
export function validateVideoEditInput(input = {}) {
  const errors = []
  const add = (msg) => { if (!errors.includes(msg)) errors.push(msg) }

  const canvas = String(input.canvas || '').trim()
  const mask = String(input.mask || '').trim()
  const dub = String(input.dub || '').trim()
  const hasCanvas = Boolean(canvas)
  const hasMask = Boolean(mask)
  const hasDub = Boolean(dub)
  const canvasIsLatent = hasCanvas && isLatentFile(canvas)

  const parseOptionalMaskPx = (raw) => {
    if (raw === undefined || raw === null || raw === '') return { present: false, val: 0 }
    if (typeof raw === 'boolean') return { present: true, val: NaN }
    const text = String(raw).trim()
    if (!text) return { present: false, val: 0 }
    if (!/^-?\d+$/.test(text)) return { present: true, val: NaN }
    return { present: true, val: Number(text) }
  }
  const maskInvert = input.maskInvert === true
  const growParsed = parseOptionalMaskPx(input.maskGrow)
  const featherParsed = parseOptionalMaskPx(input.maskFeather)
  const maskGrow = growParsed.val
  const maskFeather = featherParsed.val
  const hasMaskOpt = maskInvert || (growParsed.present && maskGrow !== 0) || (featherParsed.present && maskFeather !== 0)

  let denoise = null
  if (input.denoise !== undefined && input.denoise !== null && String(input.denoise).trim() !== '') {
    const d = Number(input.denoise)
    if (!Number.isFinite(d) || d <= 0 || d > 1) {
      add('denoise 必须在 (0, 1] 范围内')
    } else {
      denoise = d
    }
  }
  const diffDiffusion = String(input.diffDiffusion || '').trim().toLowerCase()
  if (!VIDEO_EDIT_DIFF_DIFFUSION_VALUES.includes(diffDiffusion)) {
    add('diff-diffusion 仅支持 auto、on 或 off')
  }
  const facefix = input.facefix === true || ['on', '1', 'true'].includes(String(input.facefix || '').trim().toLowerCase())
  const frames = Number(input.frames || 0)
  const audioRefCount = Number(input.audioRefCount || 0)
  const audioSpec = input.audioSpec || { ok: true, mode: 'generate', hasWindow: false, startMs: 0, endMs: 0 }
  const extendItems = Array.isArray(input.extendItems) ? input.extendItems : []
  const hasExtend = extendItems.length > 0

  if (hasCanvas && !isCanvasMediaFile(canvas)) {
    add('canvas 仅支持图片、视频或 latent .safetensors 文件')
  }
  if (hasMask && !isImageMediaFile(mask) && !isVideoMediaFile(mask)) {
    add('mask 仅支持图片或视频文件')
  }
  if (hasMaskOpt && !hasMask) {
    add('mask_invert / mask_grow / mask_feather 需要先上传 mask 蒙版')
  }
  if (hasMask && (!isIntInRange(maskGrow, 0, MAX_MASK_PX) || !isIntInRange(maskFeather, 0, MAX_MASK_PX))) {
    add('mask_grow 和 mask_feather 必须是 0 到 256 的整数')
  }

  // Canvas / mask / facefix / denoise rules
  if (!hasCanvas) {
    if (hasMask || facefix) add('使用 mask 或 facefix 时必须同时提供 canvas 底片')
    if (denoise !== null && denoise < 1) add('denoise < 1.0 必须配合 canvas 底片使用（两阶段精修请在潜空间放大器上设置 :denoise）')
  } else if (canvasIsLatent && (hasMask || facefix)) {
    add('latent .safetensors canvas 不能与 mask 或 facefix 同用')
  }
  // Latent-upscaler + canvas/mask mode matrix (h3/pipeline/upscale.cpp)
  if (input.latentActive && (hasCanvas || hasMask)) {
    const lMode = String(input.latentMode || '').trim().toLowerCase()
    if (canvasIsLatent && lMode && lMode !== 'upscale_only') {
      add('latent .safetensors canvas 不能与两阶段潜空间放大同用')
    } else if (lMode === 'upscale_only') {
      add('潜空间纯放大（upscale_only）不能与 canvas 或 mask 同用')
    } else if ((lMode === 'split' || lMode === 'refine') && hasCanvas && !hasMask) {
      add('两阶段潜空间放大（split/refine）使用 canvas 时必须同时提供 mask')
    } else if (lMode === 'refvsr' && hasMask) {
      add('TaoMate-RefVSR 潜空间放大使用 canvas 时不能同时提供 mask')
    }
  }
  if (facefix) {
    if (!hasMask) add('facefix 必须搭配 mask 蒙版使用')
    if (input.remake) add('facefix 不能与 remake 模式同用')
    if (input.hasFirst || input.hasLast || input.hasPins) add('facefix 不能与首帧、尾帧或 pins 钉帧同用')
    if (input.latentActive) add('facefix 不能与潜空间放大同用')
  }

  // Dub rules
  if (hasDub) {
    if (!isVideoMediaFile(dub)) add('dub 必须提供视频文件（不支持静态图片或 latent .safetensors）')
    if (hasCanvas) add('dub 不能与 canvas 同用')
    if (hasMask) add('dub 不能与 mask 同用')
    if (facefix) add('dub 不能与 facefix 同用')
    if (denoise !== null && denoise < 1) add('dub 不能与 denoise < 1.0 同用')
    if (hasExtend) add('dub 不能与 extend 续写同用')
    if (input.isDwd) add('dub 不能与 DWD 适配器同用')
    if (input.latentActive) add('dub 不能与潜空间放大同用')
    if (input.hasUpscaler) add('dub 不能与像素超分同用')
    if (input.spectralOn) add('dub 不能与 spectral 同用')
    if (input.hasAudioCheckpoint === false) add('dub 不支持无音频分支的纯图模型')
    if (frames > 0 && frames < 5) add('dub 需要多帧视频（frames >= 5）')
    if (audioSpec.ok && audioSpec.mode === 'none') add('dub 不能与 audio=none 同用')
    if (audioSpec.ok && audioSpec.mode === 'forced' && !audioSpec.hasWindow) {
      add('dub 不能与全片 audio=forced 同用，请改用 generate 或 forced:START-END 局部锁音')
    }
    if (audioSpec.ok && audioSpec.mode === 'forced' && audioSpec.hasWindow && audioRefCount === 0 && !input.hasVoicedGuide) {
      add('dub 使用 forced:START-END 局部锁音时必须提供单条音频参考或带原声的参考视频')
    }
  }

  // Audio window lock rules
  const gFrames = frames > 1 ? frames + ((5 - (frames % 17) + 17) % 17) : frames
  if (audioSpec.ok && audioSpec.hasWindow) {
    if (audioRefCount >= 2) add('forced 锁音模式（含 forced:START-END）只支持 1 条音轨，多音轨请改用 generate')
    if (frames === 1) add('音频窗口锁定需要视频帧数 >= 5（不能用于单帧）')
    if (gFrames >= 5) {
      const outputDurMs = Math.floor((gFrames * 1000) / 24)
      if (audioSpec.startMs >= outputDurMs) {
        add(`音频锁定起点（${formatSecFromMs(audioSpec.startMs)}s）超出输出视频时长（${formatSecFromMs(outputDurMs)}s）`)
      }
    }
  } else if (audioSpec.ok && audioSpec.mode === 'forced' && audioRefCount >= 2) {
    add('forced 锁音模式只支持 1 条音轨，多音轨请改用 generate')
  }

  // Extend rules
  if (hasExtend) {
    if (frames === 1) add('extend 续写需要视频帧数 >= 5（不能用于单帧）')
    if (input.spectralOn) add('extend 不能与 spectral 同用')
    const hardSpans = []
    for (const item of extendItems) {
      if (!item.soft) {
        if (hasCanvas) add('硬锁定 extend 不能与 canvas 同用（请添加 :soft）')
        if (input.latentActive) add('硬锁定 extend 不能与潜空间放大同用（请添加 :soft）')
        if (item.frames !== null) {
          if (item.noAudio) {
            if (item.frames < 5 || (item.frames - 5) % 17 !== 0) {
              add('硬锁定 extend 帧长须满足 5+17k（如 5、22、39），或添加 :soft')
            }
          } else {
            if (item.frames < 39 || (item.frames - 39) % 51 !== 0) {
              add('含音频的硬锁定 extend 帧长须满足 39+51k（如 39、90、141），或添加 :no-audio / :soft')
            }
          }
        }
        const resolvedAt = item.at !== null
          ? (item.at < 0 && gFrames >= 5 ? gFrames + item.at : item.at)
          : (item.anchor === 'tail' && item.frames !== null && gFrames >= 5 ? gFrames - item.frames : 0)
        if (item.at !== null) {
          if (resolvedAt < 0 && gFrames >= 5) {
            add('硬锁定 extend 起始偏移超出目标帧数范围')
          } else if (resolvedAt >= 0) {
            if (item.noAudio && resolvedAt % 17 !== 0) {
              add('硬锁定 extend 起始偏移 at 须能被 17 整除，或添加 :soft')
            }
            if (!item.noAudio && resolvedAt % 51 !== 0) {
              add('含音频的硬锁定 extend 起始偏移 at 须能被 51 整除，或添加 :no-audio / :soft')
            }
          }
        }
        if (item.frames !== null && gFrames >= 5) {
          if (resolvedAt < 0 || resolvedAt + item.frames > gFrames) {
            add('硬锁定 extend 区间超出目标视频总帧数范围')
          } else {
            hardSpans.push([resolvedAt, resolvedAt + item.frames])
          }
        }
        if (!item.noAudio && audioSpec.ok && audioSpec.mode === 'forced') {
          add('含音频的硬锁定 extend 不能与 audio=forced 同用，请改用 generate、:no-audio 或 :soft')
        }
      }
      if (item.soft && item.isLatent && input.latentActive && input.latentMode && input.latentMode !== 'upscale_only') {
        add('latent .safetensors 的 :soft extend 不能与两阶段潜空间放大同用')
      }
    }
    if (hardSpans.length > 0 && gFrames >= 5) {
      hardSpans.sort((a, b) => a[0] - b[0])
      let covered = 0
      for (let i = 0; i < hardSpans.length; i += 1) {
        const [s, e] = hardSpans[i]
        if (i > 0 && s < hardSpans[i - 1][1]) {
          add('多段硬锁定 extend 区间存在重叠')
          break
        }
        covered += (e - s)
      }
      if (covered >= gFrames) {
        add('硬锁定 extend 覆盖了 100% 的目标视频帧数，没有留出待生成帧')
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    normalized: {
      canvas,
      mask,
      maskInvert: hasMask ? maskInvert : false,
      maskGrow: hasMask && isIntInRange(maskGrow, 0, MAX_MASK_PX) ? maskGrow : 0,
      maskFeather: hasMask && isIntInRange(maskFeather, 0, MAX_MASK_PX) ? maskFeather : 0,
      denoise,
      diffDiffusion,
      facefix,
      dub,
      extendItems,
      hasCanvas,
      hasMask,
      hasDub,
      hasExtend,
      hasExtendModifiers: extendItems.some((item) => Boolean(item.suffix)),
    },
  }
}
