// Validation and CLI serialization for Tela engine settings and native flags.
// Pure helpers kept separate from index.js so they can be unit-tested directly.

export const VRAM_CHOICES = [
  'auto', '3gb', '4gb', '6gb', '8gb', '12gb', '16gb', '24gb', '32gb', '40gb', '48gb', '64gb', '80gb',
]
export const GPU_CHOICES = [100, 80, 60, 40]
export const IMAGE_OUTPUT_FORMATS = ['png', 'jpeg', 'webp']

// Exact upstream Tela v0.6.1 --quant <part>=<type> enums
// (native/src/engine/options.cpp apply_quant + models/h3/options.cpp apply_h3_quant).
export const QUANT_PART_TYPES = Object.freeze({
  dit: Object.freeze(['bf16', 'int8', 'w4a4', 'w4a8', 'nvfp4', 'nvfp4a8']),
  attn: Object.freeze(['fp4', 'fp8', 'int8']),
  'attn-dense': Object.freeze(['f16', 'fp4', 'fp8', 'int8']),
  'attn-sparse': Object.freeze(['fp4', 'fp8', 'int8']),
  text: Object.freeze(['auto', 'int8', 'int4', 'w4a8', 'w4a16', 'nvfp4', 'nvfp4a8', 'bf16']),
  'vae-video-enc': Object.freeze(['int8', 'fp16']),
  'vae-video-dec': Object.freeze(['int8', 'int8:bf16', 'int4', 'fp16']),
})

const PRELOAD_CHOICES = ['', 'on', 'off']
const TOGGLE_CHOICES = ['', 'on', 'off']
const REFINER_CHOICES = ['', 'auto', 'host']
const CUDA_GRAPH_CHOICES = ['', 'auto', 'on', 'off']
const QUANT_TEXT_CHOICES = QUANT_PART_TYPES.text.slice()
const QUANT_DIT_CHOICES = ['', ...QUANT_PART_TYPES.dit]
const QUANT_ATTN_CHOICES = ['', ...QUANT_PART_TYPES.attn]
const QUANT_ATTN_DENSE_CHOICES = ['', ...QUANT_PART_TYPES['attn-dense']]
const QUANT_ATTN_SPARSE_CHOICES = ['', ...QUANT_PART_TYPES['attn-sparse']]
const QUANT_VAE_ENC_CHOICES = ['', ...QUANT_PART_TYPES['vae-video-enc']]
const QUANT_VAE_DEC_CHOICES = ['', ...QUANT_PART_TYPES['vae-video-dec']]
const VIDEO_CODEC_CHOICES = ['', 'libx264', 'h264_nvenc', 'auto']
const PIX_FMT_CHOICES = ['', 'yuv420p', 'yuv444p']
const METADATA_CHOICES = ['', 'embed', 'sidecar', 'none']
export const PREVIEW_MODE_CHOICES = ['', 'off', 'on', 'auto', 'linear', 'vae']

export const DEFAULT_ENGINE_OPTIONS = {
  ramBudget: '',
  qkvChunk: '',
  preloadCodecs: '',
  refinerResidency: '',
  cudaGraph: '',
  strictFastpath: '',
  swigluQuant: '',
  sparkReblockReuse: '',
  quantText: 'auto',
  quantDit: '',
  quantAttn: '',
  quantAttnDense: '',
  quantAttnSparse: '',
  quantVaeVideoEnc: '',
  quantVaeVideoDec: '',
  videoCodec: '',
  crf: '',
  pixFmt: '',
  videoPreset: '',
  metadata: '',
  imageOutputFormat: 'png',
  previewMode: '',
  extraArgs: '',
}

// Flags owned by workbench plumbing/security; never allow override via extraArgs.
const FORBIDDEN_EXTRA_FLAGS = new Set([
  '--preset', '--listen', '--port', '--models', '--checkpoint',
  '--api-key', '--api-key-file', '--request', '-i', '--input', '-o', '--output',
])

// Native flags documented by `tela --help` allowed in extraArgs.
const ALLOWED_VALUE_FLAGS = new Set([
  '--quant', '--vram-budget', '--ram-budget', '--gpu-limit', '--qkv-chunk',
  '--preload-codecs', '--refiner-residency', '--cuda-graph', '--strict-fastpath',
  '--swiglu-quant', '--spark-reblock-reuse', '--spark', '--spectral', '--step-cache',
  '--guidance', '--slg', '--ref-tokens', '--ref-mask', '--ref-vlm-drop', '--ref-cache',
  '--window-frames', '--window-overlap', '--window-rope', '--window-blend',
  '--crf', '--pix-fmt', '--video-codec', '--video-preset', '--metadata',
  '--diff-diffusion', '--preview', '--preview-scale', '--dial', '--refmod',
])

const ALLOWED_BOOL_FLAGS = new Set(['--offline'])

// Flags supported by `tela render` (used for upscaling jobs).
const RENDER_COMPAT_FLAGS = {
  ramBudget: '--ram-budget',
  qkvChunk: '--qkv-chunk',
  preloadCodecs: '--preload-codecs',
  cudaGraph: '--cuda-graph',
  strictFastpath: '--strict-fastpath',
  swigluQuant: '--swiglu-quant',
  sparkReblockReuse: '--spark-reblock-reuse',
  videoCodec: '--video-codec',
  crf: '--crf',
  pixFmt: '--pix-fmt',
  videoPreset: '--video-preset',
  metadata: '--metadata',
}

export function validatePort(raw, fallback = 8765) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback
  const text = String(raw).trim()
  if (!/^\d+$/.test(text)) {
    throw Object.assign(new Error('监听端口必须是 1024 到 65535 之间的整数'), { status: 400 })
  }
  const value = Number(text)
  if (!Number.isInteger(value) || value < 1024 || value > 65535) {
    throw Object.assign(new Error('监听端口必须在 1024 到 65535 之间'), { status: 400 })
  }
  return value
}

export function validateIdleMinutes(raw, label, fallback) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback
  const text = String(raw).trim()
  if (!/^\d+$/.test(text)) {
    throw Object.assign(new Error(`${label}必须是 0 到 1440 之间的整数（0 表示关闭）`), { status: 400 })
  }
  const value = Number(text)
  if (!Number.isInteger(value) || value < 0 || value > 1440) {
    throw Object.assign(new Error(`${label}必须在 0 到 1440 之间（0 表示关闭）`), { status: 400 })
  }
  return value
}

// Shell-free tokenizer supporting single/double quotes and whitespace/newlines.
export function tokenizeExtraArgs(raw) {
  const input = String(raw || '').trim()
  if (!input) return []
  const tokens = []
  let current = ''
  let quote = ''
  let hasToken = false
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]
    if (ch === '\r' || ch === '\n') {
      if (quote) throw Object.assign(new Error('额外启动参数中引号未闭合'), { status: 400 })
      if (hasToken) {
        tokens.push(current)
        current = ''
        hasToken = false
      }
      continue
    }
    if (quote) {
      if (ch === quote) {
        quote = ''
      } else if (ch === '\\' && quote === '"' && i + 1 < input.length) {
        const next = input[i + 1]
        if (next === '"' || next === '\\') {
          current += next
          i += 1
        } else {
          current += ch
        }
      } else {
        current += ch
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      hasToken = true
      continue
    }
    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current)
        current = ''
        hasToken = false
      }
      continue
    }
    current += ch
    hasToken = true
  }
  if (quote) throw Object.assign(new Error('额外启动参数中引号未闭合'), { status: 400 })
  if (hasToken) tokens.push(current)
  return tokens
}

// ---------------------------------------------------------------------------
// --quant enum & GPU compute-capability gate (pure, shared by server and UI)
// Upstream v0.6.1 references:
// - native/src/gpu/profile.cpp: has_fp4 = (cc == 120 || cc == 121);
//   has_fp8 = (cc >= 89); int4 + base (dit=w4a4) unsupported iff cc >= 90;
//   nvfp4 weights require has_fp4; supported(format, linear) rules.
// - native/src/models/h3/options.cpp pick_profile: vae-video-dec=int4 uses
//   Format::int4 + Path::base -> unsupported iff cc >= 90.
// Unknown GPU compute capability (null) never hard-blocks enum-valid hardware
// choices; engine startup re-checks live GPU telemetry before spawning.
// ---------------------------------------------------------------------------

export const QUANT_GPU_MESSAGES = Object.freeze({
  ditW4a4: 'dit=w4a4 在 sm_90 及以上显卡（含 Hopper 与 RTX 50 Blackwell）不支持（s4x4 MMA 已移除；Ada sm_89 支持）；请改用 dit=w4a8 或 dit=int8',
  vaeDecInt4: 'vae-video-dec=int4 在 sm_90 及以上显卡（含 Hopper 与 RTX 50 Blackwell）不支持（s4x4 MMA 已移除）；请改用 vae-video-dec=int8 或 fp16',
  vaeAutoHint: '（当前值由文件名含 int4 的 VAE 自动推断；请在引擎设置中显式指定 vae-video-dec=int8 / fp16 或更换 VAE）',
  ditNvfp4: 'dit=nvfp4 或 dit=nvfp4a8 仅支持 Blackwell sm_120 / sm_121 显卡（RTX 50 系 / PRO 6000 Blackwell / GB10）；请改用 dit=w4a8 或 dit=int8',
  textNvfp4: 'text=nvfp4 或 text=nvfp4a8 文本编码量化仅支持 Blackwell sm_120 / sm_121 显卡；请改用 text=int8 或 text=w4a8',
  attnFp4: 'attn=fp4 注意力精度仅支持 Blackwell sm_120 / sm_121 显卡；请改用 attn=fp8（需 sm_89+）或 attn=int8',
  attnDenseFp4: 'attn-dense=fp4 注意力精度仅支持 Blackwell sm_120 / sm_121 显卡；请改用 attn-dense=fp8（需 sm_89+）或 attn-dense=int8',
  attnSparseFp4: 'attn-sparse=fp4 注意力精度仅支持 Blackwell sm_120 / sm_121 显卡；请改用 attn-sparse=fp8（需 sm_89+）或 attn-sparse=int8',
  attnFp8: 'attn=fp8 注意力精度需要 sm_89 及以上显卡（Ada / Hopper / Blackwell）；请改用 attn=int8',
  attnDenseFp8: 'attn-dense=fp8 注意力精度需要 sm_89 及以上显卡（Ada / Hopper / Blackwell）；请改用 attn-dense=int8',
  attnSparseFp8: 'attn-sparse=fp8 注意力精度需要 sm_89 及以上显卡（Ada / Hopper / Blackwell）；请改用 attn-sparse=int8',
})

/** Parse compute capability ('12.0', { computeCap: '8.9' }, or integer cc 120) into sm integer (120, 89). */
export function parseComputeCapSm(gpu) {
  if (gpu === null || gpu === undefined) return null
  const raw = typeof gpu === 'object' && !Array.isArray(gpu)
    ? (gpu.computeCap !== undefined && gpu.computeCap !== null && String(gpu.computeCap).trim() !== '' ? gpu.computeCap : gpu.cc)
    : gpu
  if (typeof raw === 'string') {
    const m = /^\s*(\d+)\.(\d+)\s*$/.exec(raw)
    if (!m) return null
    return Number(m[1]) * 10 + Number(m[2])
  }
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 10 && raw < 1000) return raw
  return null
}

export function formatComputeCapSm(sm) {
  if (!Number.isInteger(sm) || sm <= 0) return ''
  return Math.floor(sm / 10) + '.' + (sm % 10)
}

export function validateQuantSpec(rawValue) {
  const value = typeof rawValue === 'string' ? rawValue : ''
  const eq = value.indexOf('=')
  if (eq <= 0 || eq + 1 >= value.length || value.indexOf('=', eq + 1) !== -1) {
    throw Object.assign(new Error(`--quant 参数格式应为 <part>=<type>：${value}`), { status: 400 })
  }
  const part = value.slice(0, eq).toLowerCase()
  const type = value.slice(eq + 1).toLowerCase()
  if (!Object.prototype.hasOwnProperty.call(QUANT_PART_TYPES, part)) {
    throw Object.assign(new Error(`quant 分区不支持：${part}（可选：dit, attn, attn-dense, attn-sparse, text, vae-video-enc, vae-video-dec）`), { status: 400 })
  }
  if (!QUANT_PART_TYPES[part].includes(type)) {
    throw Object.assign(new Error(`quant 类型不支持：${part}=${type}（可选：${QUANT_PART_TYPES[part].join(', ')}）`), { status: 400 })
  }
  return { part, type }
}

export function quantHardwareIssuesForMap(quantMap, gpu = null) {
  const sm = parseComputeCapSm(gpu)
  if (sm === null || !quantMap || typeof quantMap !== 'object') return []
  const issues = []
  const M = QUANT_GPU_MESSAGES
  const push = (part, type, message) => issues.push({ part, type, message })
  const typeOf = (part) => {
    const v = quantMap[part]
    return v === undefined || v === null ? '' : String(v).trim().toLowerCase()
  }
  const hasFp4 = sm === 120 || sm === 121
  const hasFp8 = sm >= 89

  const dit = typeOf('dit')
  if (dit === 'w4a4' && sm >= 90) push('dit', dit, M.ditW4a4)
  if ((dit === 'nvfp4' || dit === 'nvfp4a8') && !hasFp4) push('dit', dit, M.ditNvfp4)

  const text = typeOf('text')
  if ((text === 'nvfp4' || text === 'nvfp4a8') && !hasFp4) push('text', text, M.textNvfp4)

  for (const [part, msgFp4, msgFp8] of [
    ['attn', M.attnFp4, M.attnFp8],
    ['attn-dense', M.attnDenseFp4, M.attnDenseFp8],
    ['attn-sparse', M.attnSparseFp4, M.attnSparseFp8],
  ]) {
    const t = typeOf(part)
    if (t === 'fp4' && !hasFp4) push(part, t, msgFp4)
    else if (t === 'fp8' && !hasFp8) push(part, t, msgFp8)
  }

  const vaeDec = typeOf('vae-video-dec')
  if (vaeDec === 'int4' && sm >= 90) push('vae-video-dec', vaeDec, M.vaeDecInt4)

  return issues
}

export function assertQuantMapForGpu(quantMap, gpu = null) {
  const issues = quantHardwareIssuesForMap(quantMap, gpu)
  if (issues.length) {
    throw Object.assign(new Error(issues.map((i) => i.message).join(' ; ')), {
      status: 400,
      code: 'QUANT_GPU_UNSUPPORTED',
    })
  }
  return true
}

/** Non-throwing summary of current engine options vs local GPU quant capabilities. */
export function engineQuantWarnings(engineOptions, gpu = null) {
  const opts = normalizeEngineOptions(engineOptions || {})
  const warnings = []
  const map = {
    dit: opts.quantDit,
    text: opts.quantText,
    attn: opts.quantAttn,
    'attn-dense': opts.quantAttnDense,
    'attn-sparse': opts.quantAttnSparse,
    'vae-video-enc': opts.quantVaeVideoEnc,
    'vae-video-dec': opts.quantVaeVideoDec,
  }
  for (const issue of quantHardwareIssuesForMap(map, gpu)) {
    if (!warnings.includes(issue.message)) warnings.push(issue.message)
  }
  if (opts.extraArgs) {
    try {
      parseExtraArgs(opts.extraArgs, opts, {}, gpu)
    } catch (error) {
      const msg = String((error && error.message) || error)
      const isQuant = Boolean(error && error.code === 'QUANT_GPU_UNSUPPORTED') || /quant/i.test(msg)
      if (isQuant && !warnings.includes(msg)) warnings.push(msg)
    }
  }
  return warnings
}

export function parseExtraArgs(raw, currentOptions = {}, resources = {}, gpu = null) {
  const tokens = tokenizeExtraArgs(raw)
  const parsed = []
  const warnings = []
  const seenManagedFlags = new Set()

  const managedMap = {
    '--vram-budget': resources.vramBudget && resources.vramBudget !== 'auto' ? '显存上限' : '',
    '--gpu-limit': Number(resources.gpuLimit) < 100 ? 'GPU 上限' : '',
    '--ram-budget': currentOptions.ramBudget ? '内存上限' : '',
    '--qkv-chunk': currentOptions.qkvChunk ? 'QKV 分块' : '',
    '--preload-codecs': currentOptions.preloadCodecs ? '编解码器预加载' : '',
    '--refiner-residency': currentOptions.refinerResidency ? 'Refiner 驻留' : '',
    '--cuda-graph': currentOptions.cudaGraph ? 'CUDA Graph' : '',
    '--strict-fastpath': currentOptions.strictFastpath ? '严格快路径' : '',
    '--swiglu-quant': currentOptions.swigluQuant ? 'SwiGLU 量化' : '',
    '--spark-reblock-reuse': currentOptions.sparkReblockReuse ? 'Spark 块复用' : '',
    '--video-codec': currentOptions.videoCodec ? '视频编码器' : '',
    '--crf': currentOptions.crf !== '' && currentOptions.crf !== undefined ? 'CRF 画质' : '',
    '--pix-fmt': currentOptions.pixFmt ? '像素格式' : '',
    '--video-preset': currentOptions.videoPreset ? '编码预设' : '',
  }
  const quantManaged = {
    text: 'text 量化',
    dit: currentOptions.quantDit ? 'dit 量化' : '',
    attn: currentOptions.quantAttn ? 'attn 量化' : '',
    'attn-dense': currentOptions.quantAttnDense ? 'attn-dense 量化' : '',
    'attn-sparse': currentOptions.quantAttnSparse ? 'attn-sparse 量化' : '',
    'vae-video-enc': currentOptions.quantVaeVideoEnc ? 'vae-video-enc 量化' : '',
    'vae-video-dec': currentOptions.quantVaeVideoDec ? 'vae-video-dec 量化' : '',
  }

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    if (/[\x00-\x1f\x7f]/.test(token)) {
      throw Object.assign(new Error('额外启动参数包含非法控制字符'), { status: 400 })
    }
    if (!token.startsWith('-')) {
      throw Object.assign(new Error(`额外启动参数必须以 --flag 开头：${token}`), { status: 400 })
    }
    const eqIndex = token.indexOf('=')
    const flag = eqIndex > 0 ? token.slice(0, eqIndex) : token
    const inlineValue = eqIndex > 0 ? token.slice(eqIndex + 1) : null

    if (FORBIDDEN_EXTRA_FLAGS.has(flag)) {
      throw Object.assign(new Error(`参数 ${flag} 由工作台托管，请直接在对应设置项中修改`), { status: 400 })
    }
    if (ALLOWED_BOOL_FLAGS.has(flag)) {
      if (inlineValue !== null) {
        throw Object.assign(new Error(`开关参数 ${flag} 不接受值`), { status: 400 })
      }
      if (i + 1 < tokens.length && !tokens[i + 1].startsWith('-')) {
        throw Object.assign(new Error(`开关参数 ${flag} 不接受值：${tokens[i + 1]}`), { status: 400 })
      }
      parsed.push(flag)
      continue
    }
    if (!ALLOWED_VALUE_FLAGS.has(flag)) {
      throw Object.assign(new Error(`不支持的额外启动参数：${flag}（仅允许白名单内的 Tela 原生参数）`), { status: 400 })
    }
    let value = inlineValue
    if (value === null) {
      if (i + 1 >= tokens.length) {
        throw Object.assign(new Error(`参数 ${flag} 缺少取值`), { status: 400 })
      }
      value = tokens[i + 1]
      i += 1
    }
    if (value === '' || value === undefined) {
      throw Object.assign(new Error(`参数 ${flag} 的取值不能为空`), { status: 400 })
    }
    if (/[\x00-\x1f\x7f]/.test(value)) {
      throw Object.assign(new Error(`参数 ${flag} 的取值包含非法控制字符`), { status: 400 })
    }
    if (flag === '--quant') {
      const { part, type } = validateQuantSpec(value)
      const hwIssues = quantHardwareIssuesForMap({ [part]: type }, gpu)
      if (hwIssues.length) {
        throw Object.assign(new Error(hwIssues[0].message), { status: 400, code: 'QUANT_GPU_UNSUPPORTED' })
      }
      if (quantManaged[part] && !seenManagedFlags.has(`--quant:${part}`)) {
        seenManagedFlags.add(`--quant:${part}`)
        warnings.push(`${flag} ${part}=... 与上方「${quantManaged[part]}」设置重复，额外参数会排在后面并可能覆盖前者`)
      }
    } else if (managedMap[flag] && !seenManagedFlags.has(flag)) {
      seenManagedFlags.add(flag)
      warnings.push(`${flag} 与上方「${managedMap[flag]}」设置重复，额外参数会排在后面并可能覆盖前者`)
    }
    parsed.push(flag, value)
  }

  return { tokens: parsed, warnings }
}

function checkChoice(raw, choices, label) {
  const value = raw === undefined || raw === null ? '' : String(raw).trim()
  if (!choices.includes(value)) {
    throw Object.assign(new Error(`${label} 取值无效：${value}`), { status: 400 })
  }
  return value
}

export function normalizeEngineOptions(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const safe = (fn, fallback) => {
    try { return fn() } catch { return fallback }
  }
  return {
    ramBudget: safe(() => validateRamBudget(src.ramBudget), ''),
    qkvChunk: safe(() => validateQkvChunk(src.qkvChunk), ''),
    preloadCodecs: safe(() => checkChoice(src.preloadCodecs, PRELOAD_CHOICES, '编解码器预加载'), ''),
    refinerResidency: safe(() => checkChoice(src.refinerResidency, REFINER_CHOICES, 'Refiner 驻留'), ''),
    cudaGraph: safe(() => checkChoice(src.cudaGraph, CUDA_GRAPH_CHOICES, 'CUDA Graph'), ''),
    strictFastpath: safe(() => checkChoice(src.strictFastpath, TOGGLE_CHOICES, '严格快路径'), ''),
    swigluQuant: safe(() => checkChoice(src.swigluQuant, TOGGLE_CHOICES, 'SwiGLU 量化'), ''),
    sparkReblockReuse: safe(() => checkChoice(src.sparkReblockReuse, TOGGLE_CHOICES, 'Spark 块复用'), ''),
    quantText: safe(() => checkChoice(src.quantText || 'auto', QUANT_TEXT_CHOICES, 'text 量化'), 'auto'),
    quantDit: safe(() => checkChoice(src.quantDit, QUANT_DIT_CHOICES, 'dit 量化'), ''),
    quantAttn: safe(() => checkChoice(src.quantAttn, QUANT_ATTN_CHOICES, 'attn 量化'), ''),
    quantAttnDense: safe(() => checkChoice(src.quantAttnDense, QUANT_ATTN_DENSE_CHOICES, 'attn-dense 量化'), ''),
    quantAttnSparse: safe(() => checkChoice(src.quantAttnSparse, QUANT_ATTN_SPARSE_CHOICES, 'attn-sparse 量化'), ''),
    quantVaeVideoEnc: safe(() => checkChoice(src.quantVaeVideoEnc, QUANT_VAE_ENC_CHOICES, 'vae-video-enc 量化'), ''),
    quantVaeVideoDec: safe(() => checkChoice(src.quantVaeVideoDec, QUANT_VAE_DEC_CHOICES, 'vae-video-dec 量化'), ''),
    videoCodec: safe(() => checkChoice(src.videoCodec, VIDEO_CODEC_CHOICES, '视频编码器'), ''),
    crf: safe(() => validateCrf(src.crf), ''),
    pixFmt: safe(() => checkChoice(src.pixFmt, PIX_FMT_CHOICES, '像素格式'), ''),
    videoPreset: safe(() => validateVideoPreset(src.videoPreset), ''),
    metadata: safe(() => checkChoice(src.metadata, METADATA_CHOICES, '元数据'), ''),
    imageOutputFormat: safe(() => checkChoice(src.imageOutputFormat || 'png', IMAGE_OUTPUT_FORMATS, '图片默认输出格式'), 'png'),
    previewMode: safe(() => checkChoice(src.previewMode, PREVIEW_MODE_CHOICES, '实时预览模式'), ''),
    extraArgs: typeof src.extraArgs === 'string' ? src.extraArgs.trim() : '',
  }
}

function validateRamBudget(raw) {
  const value = raw === undefined || raw === null ? '' : String(raw).trim().toLowerCase()
  if (!value || value === 'auto') return value
  if (!/^\d+(?:gb|mb)$/.test(value)) {
    throw Object.assign(new Error('内存上限格式应为 auto 或例如 16gb / 8192mb'), { status: 400 })
  }
  return value
}

function validateQkvChunk(raw) {
  const value = raw === undefined || raw === null ? '' : String(raw).trim().toLowerCase()
  if (!value || value === 'auto' || value === 'off') return value
  if (!/^\d+$/.test(value) || Number(value) < 1) {
    throw Object.assign(new Error('QKV 分块应为 auto、off 或正整数'), { status: 400 })
  }
  return value
}

function validateCrf(raw) {
  const value = raw === undefined || raw === null ? '' : String(raw).trim()
  if (!value) return ''
  if (!/^\d+$/.test(value) || Number(value) < 0 || Number(value) > 51) {
    throw Object.assign(new Error('CRF 画质必须是 0 到 51 之间的整数'), { status: 400 })
  }
  return String(Number(value))
}

function validateVideoPreset(raw) {
  const value = raw === undefined || raw === null ? '' : String(raw).trim()
  if (!value) return ''
  if (!/^[A-Za-z0-9_-]{1,24}$/.test(value)) {
    throw Object.assign(new Error('编码预设只允许字母、数字、下划线和短横线（1–24 位）'), { status: 400 })
  }
  return value
}

export function validateEngineOptions(raw, current = DEFAULT_ENGINE_OPTIONS, resources = {}, gpu = null) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw Object.assign(new Error('engineOptions 必须是对象'), { status: 400 })
  }
  const src = raw
  const base = normalizeEngineOptions(current)
  const pick = (key, fn) => (Object.prototype.hasOwnProperty.call(src, key) ? fn(src[key]) : base[key])
  let extraArgs = base.extraArgs
  if (Object.prototype.hasOwnProperty.call(src, 'extraArgs')) {
    if (src.extraArgs !== undefined && src.extraArgs !== null && typeof src.extraArgs !== 'string') {
      throw Object.assign(new Error('extraArgs 必须是字符串'), { status: 400 })
    }
    extraArgs = String(src.extraArgs || '').trim()
  }

  const options = {
    ramBudget: pick('ramBudget', validateRamBudget),
    qkvChunk: pick('qkvChunk', validateQkvChunk),
    preloadCodecs: pick('preloadCodecs', (v) => checkChoice(v, PRELOAD_CHOICES, '编解码器预加载')),
    refinerResidency: pick('refinerResidency', (v) => checkChoice(v, REFINER_CHOICES, 'Refiner 驻留')),
    cudaGraph: pick('cudaGraph', (v) => checkChoice(v, CUDA_GRAPH_CHOICES, 'CUDA Graph')),
    strictFastpath: pick('strictFastpath', (v) => checkChoice(v, TOGGLE_CHOICES, '严格快路径')),
    swigluQuant: pick('swigluQuant', (v) => checkChoice(v, TOGGLE_CHOICES, 'SwiGLU 量化')),
    sparkReblockReuse: pick('sparkReblockReuse', (v) => checkChoice(v, TOGGLE_CHOICES, 'Spark 块复用')),
    quantText: pick('quantText', (v) => checkChoice(String(v || 'auto'), QUANT_TEXT_CHOICES, 'text 量化')),
    quantDit: pick('quantDit', (v) => checkChoice(v, QUANT_DIT_CHOICES, 'dit 量化')),
    quantAttn: pick('quantAttn', (v) => checkChoice(v, QUANT_ATTN_CHOICES, 'attn 量化')),
    quantAttnDense: pick('quantAttnDense', (v) => checkChoice(v, QUANT_ATTN_DENSE_CHOICES, 'attn-dense 量化')),
    quantAttnSparse: pick('quantAttnSparse', (v) => checkChoice(v, QUANT_ATTN_SPARSE_CHOICES, 'attn-sparse 量化')),
    quantVaeVideoEnc: pick('quantVaeVideoEnc', (v) => checkChoice(v, QUANT_VAE_ENC_CHOICES, 'vae-video-enc 量化')),
    quantVaeVideoDec: pick('quantVaeVideoDec', (v) => checkChoice(v, QUANT_VAE_DEC_CHOICES, 'vae-video-dec 量化')),
    videoCodec: pick('videoCodec', (v) => checkChoice(v, VIDEO_CODEC_CHOICES, '视频编码器')),
    crf: pick('crf', validateCrf),
    pixFmt: pick('pixFmt', (v) => checkChoice(v, PIX_FMT_CHOICES, '像素格式')),
    videoPreset: pick('videoPreset', validateVideoPreset),
    metadata: pick('metadata', (v) => checkChoice(v, METADATA_CHOICES, '元数据')),
    imageOutputFormat: pick('imageOutputFormat', (v) => checkChoice(String(v || 'png').toLowerCase(), IMAGE_OUTPUT_FORMATS, '图片默认输出格式')),
    previewMode: pick('previewMode', (v) => checkChoice(String(v || '').toLowerCase(), PREVIEW_MODE_CHOICES, '实时预览模式')),
    extraArgs,
  }
  const structuredQuantMap = {
    dit: options.quantDit,
    text: options.quantText,
    attn: options.quantAttn,
    'attn-dense': options.quantAttnDense,
    'attn-sparse': options.quantAttnSparse,
    'vae-video-enc': options.quantVaeVideoEnc,
    'vae-video-dec': options.quantVaeVideoDec,
  }
  assertQuantMapForGpu(structuredQuantMap, gpu)
  const { warnings } = parseExtraArgs(options.extraArgs, options, resources, gpu)
  return { options, warnings }
}

// Launch-affecting signature for `tela serve`. Excludes imageOutputFormat and
// previewMode (both per-request), and metadata (only applies to standalone
// `tela render` upscale jobs; serve never writes RenderSpec metadata).
export function engineLaunchSignature(resources = {}, options = DEFAULT_ENGINE_OPTIONS) {
  const opts = normalizeEngineOptions(options)
  const { imageOutputFormat: _ignored, metadata: _metadataOnly, previewMode: _previewOnly, ...launchOpts } = opts
  return JSON.stringify({
    vramBudget: resources.vramBudget || 'auto',
    gpuLimit: Number(resources.gpuLimit) || 100,
    ...launchOpts,
  })
}

export function buildEngineServeArgs(options, resources = {}) {
  const opts = normalizeEngineOptions(options)
  const args = []
  if (opts.quantDit) args.push('--quant', 'dit=' + opts.quantDit)
  if (opts.quantAttn) args.push('--quant', 'attn=' + opts.quantAttn)
  if (opts.quantAttnDense) args.push('--quant', 'attn-dense=' + opts.quantAttnDense)
  if (opts.quantAttnSparse) args.push('--quant', 'attn-sparse=' + opts.quantAttnSparse)
  if (opts.quantVaeVideoEnc) args.push('--quant', 'vae-video-enc=' + opts.quantVaeVideoEnc)

  if (opts.ramBudget) args.push('--ram-budget', opts.ramBudget)
  if (opts.qkvChunk) args.push('--qkv-chunk', opts.qkvChunk)
  if (opts.preloadCodecs) args.push('--preload-codecs', opts.preloadCodecs)
  if (opts.refinerResidency) args.push('--refiner-residency', opts.refinerResidency)
  if (opts.cudaGraph) args.push('--cuda-graph', opts.cudaGraph)
  if (opts.strictFastpath) args.push('--strict-fastpath', opts.strictFastpath)
  if (opts.swigluQuant) args.push('--swiglu-quant', opts.swigluQuant)
  if (opts.sparkReblockReuse) args.push('--spark-reblock-reuse', opts.sparkReblockReuse)

  if (opts.videoCodec) args.push('--video-codec', opts.videoCodec)
  if (opts.crf !== '') args.push('--crf', String(opts.crf))
  if (opts.pixFmt) args.push('--pix-fmt', opts.pixFmt)
  if (opts.videoPreset) args.push('--video-preset', opts.videoPreset)
  // Note: --metadata is intentionally NOT passed to `serve` (HTTP serve does not
  // write RenderSpec metadata; it is only forwarded in buildEngineRenderArgs).

  if (opts.extraArgs) {
    try {
      const { tokens } = parseExtraArgs(opts.extraArgs, opts, resources)
      args.push(...tokens)
    } catch {
      // Invalid persisted extraArgs are surfaced in settings diagnostics rather
      // than throwing an unhandled error during arg serialization.
    }
  }
  return args
}

export function buildEngineRenderArgs(options, resources = {}) {
  const opts = normalizeEngineOptions(options)
  const args = []
  if (resources.vramBudget && resources.vramBudget !== 'auto') args.push('--vram-budget', resources.vramBudget)
  if (Number(resources.gpuLimit) > 0 && Number(resources.gpuLimit) < 100) {
    args.push('--gpu-limit', String(Number(resources.gpuLimit)) + '%')
  }
  for (const [key, flag] of Object.entries(RENDER_COMPAT_FLAGS)) {
    const value = opts[key]
    if (value !== '' && value !== undefined && value !== null) {
      args.push(flag, String(value))
    }
  }
  return args
}
