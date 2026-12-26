// Validation and CLI serialization for Tela engine settings and native flags.
// Pure helpers kept separate from index.js so they can be unit-tested directly.

export const VRAM_CHOICES = [
  'auto', '3gb', '4gb', '6gb', '8gb', '12gb', '16gb', '24gb', '32gb', '40gb', '48gb', '64gb', '80gb',
]
export const GPU_CHOICES = [100, 80, 60, 40]
export const IMAGE_OUTPUT_FORMATS = ['png', 'jpeg', 'webp']

const PRELOAD_CHOICES = ['', 'on', 'off']
const TOGGLE_CHOICES = ['', 'on', 'off']
const REFINER_CHOICES = ['', 'auto', 'host']
const CUDA_GRAPH_CHOICES = ['', 'auto', 'on', 'off']
const QUANT_TEXT_CHOICES = ['auto', 'int8', 'int4', 'w4a8', 'w4a16', 'nvfp4', 'nvfp4a8', 'bf16']
const QUANT_DIT_CHOICES = ['', 'bf16', 'int8', 'w4a4', 'w4a8', 'nvfp4', 'nvfp4a8']
const QUANT_ATTN_CHOICES = ['', 'fp4', 'fp8', 'int8']
const QUANT_ATTN_DENSE_CHOICES = ['', 'f16', 'fp4', 'fp8', 'int8']
const QUANT_ATTN_SPARSE_CHOICES = ['', 'fp4', 'fp8', 'int8']
const QUANT_VAE_ENC_CHOICES = ['', 'int8', 'fp16']
const QUANT_VAE_DEC_CHOICES = ['', 'int8', 'int8:bf16', 'int4', 'fp16']
const VIDEO_CODEC_CHOICES = ['', 'libx264', 'h264_nvenc', 'auto']
const PIX_FMT_CHOICES = ['', 'yuv420p', 'yuv444p']
const METADATA_CHOICES = ['', 'embed', 'sidecar', 'none']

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

function quantPartOf(value) {
  const eq = String(value || '').indexOf('=')
  return eq > 0 ? String(value).slice(0, eq).trim().toLowerCase() : ''
}

export function parseExtraArgs(raw, currentOptions = {}, resources = {}) {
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
    '--metadata': currentOptions.metadata ? '元数据' : '',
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
      const part = quantPartOf(value)
      if (!part) {
        throw Object.assign(new Error(`--quant 参数格式应为 <part>=<type>：${value}`), { status: 400 })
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

export function validateEngineOptions(raw, current = DEFAULT_ENGINE_OPTIONS, resources = {}) {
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
    extraArgs,
  }
  const { warnings } = parseExtraArgs(options.extraArgs, options, resources)
  return { options, warnings }
}

// Launch-affecting signature (excludes imageOutputFormat which is per-request).
export function engineLaunchSignature(resources = {}, options = DEFAULT_ENGINE_OPTIONS) {
  const opts = normalizeEngineOptions(options)
  const { imageOutputFormat: _ignored, ...launchOpts } = opts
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
  if (opts.metadata) args.push('--metadata', opts.metadata)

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
