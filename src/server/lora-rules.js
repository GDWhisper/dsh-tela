// Pure LoRA rules aligned with Tela v0.6.1 (engine/options.cpp, lora/keys.cpp,
// lora/stack.cpp, models/h3/ref_lora.cpp, models/h3/options.cpp).

export const LORA_APPLY_MODES = ['fold', 'branch', 'ref']

export function normalizeLoraStrength(raw, fallback = 1) {
  if (raw === undefined || raw === null) return fallback
  if (typeof raw === 'string' && raw.trim() === '') return fallback
  const value = Number(raw)
  return Number.isFinite(value) ? value : fallback
}

export function loraStrengthText(raw) {
  return String(normalizeLoraStrength(raw, 1))
}

// Always serialize three segments file:strength:apply. Tela's apply_ref_lora
// rejects two-segment specs; a two-segment "file:ref" falls into normal apply_lora
// where "ref" is not a valid lora::Apply enum value and fails immediately.
export function serializeLoraSpec(file, strength, apply) {
  const mode = LORA_APPLY_MODES.includes(String(apply || '').toLowerCase())
    ? String(apply).toLowerCase()
    : 'fold'
  return `${file}:${loraStrengthText(strength)}:${mode}`
}

export function supportsRefLora(pageId, kind) {
  if (pageId === 'upscale') return false
  if (kind === 'ideogram4') return false
  // image / imgedit with non-Ideogram kind run H3-Image, which is not a
  // reference-row video model. All remaining H3 pages (fl, ref, repaint ref2va,
  // remake, scene) run audio-video H3 DiTs.
  if (pageId === 'image' || pageId === 'imgedit') return false
  return true
}

export function isCodecOpsdFile(file) {
  return /codecopsd/i.test(String(file || ''))
}

// Suffix and infix tables mirror native/src/lora/keys.cpp parse_adapter_key.
const KEY_SUFFIXES = [
  ['.lora_linear_layer.down.weight', 'down'],
  ['.lora_linear_layer.up.weight', 'up'],
  ['.lora_down.weight', 'down'],
  ['.lora_up.weight', 'up'],
  ['.lora_mid.weight', 'mid'],
  ['.lora_A.weight', 'down'],
  ['.lora_B.weight', 'up'],
  ['.lora_a.weight', 'down'],
  ['.lora_b.weight', 'up'],
  ['.lora.down.weight', 'down'],
  ['.lora.up.weight', 'up'],
  ['_lora.down.weight', 'down'],
  ['_lora.up.weight', 'up'],
  ['.lora_A', 'down'],
  ['.lora_B', 'up'],
  ['.lora_a', 'down'],
  ['.lora_b', 'up'],
  ['.lokr_w1_a', 'lokr'],
  ['.lokr_w1_b', 'lokr'],
  ['.lokr_w2_a', 'lokr'],
  ['.lokr_w2_b', 'lokr'],
  ['.lokr_t2', 'lokr'],
  ['.lokr_w1', 'lokr'],
  ['.lokr_w2', 'lokr'],
  ['.hada_w1_a', 'hada'],
  ['.hada_w1_b', 'hada'],
  ['.hada_w2_a', 'hada'],
  ['.hada_w2_b', 'hada'],
  ['.hada_t1', 'hada'],
  ['.hada_t2', 'hada'],
  ['.diff_b', 'diff_b'],
  ['.diff', 'diff'],
  ['.dora_scale', 'dora'],
  ['.alpha', 'alpha'],
]

const KEY_INFINS = [
  ['.lora_A.', 'down'],
  ['.lora_B.', 'up'],
  ['.lora_a.', 'down'],
  ['.lora_b.', 'up'],
  ['.lora_down.', 'down'],
  ['.lora_up.', 'up'],
  ['.lora_mid.', 'mid'],
]

function parseKeyEntry(name) {
  for (const [suffix, role] of KEY_SUFFIXES) {
    if (name.endsWith(suffix) && name.length > suffix.length) {
      return { role, stem: name.slice(0, -suffix.length) }
    }
  }
  if (name.endsWith('.weight')) {
    const stem = name.slice(0, -'.weight'.length)
    for (const [infix, role] of KEY_INFINS) {
      const pos = stem.lastIndexOf(infix)
      if (pos <= 0) continue
      const adapter = stem.slice(pos + infix.length)
      if (adapter && !adapter.includes('.')) return { role, stem: stem.slice(0, pos) }
    }
  }
  return null
}

function keyRole(name) {
  const entry = parseKeyEntry(name)
  return entry ? entry.role : ''
}

// Upstream keys.cpp strip_prefixes (repeated until stable).
const LORA_STRIP_PREFIXES = ['base_model.', 'model.', 'diffusion_model.', 'transformer.', 'unet.']

function stripLoraPrefixes(value) {
  let bare = String(value || '')
  let changed = true
  while (changed) {
    changed = false
    for (const pfx of LORA_STRIP_PREFIXES) {
      if (bare.startsWith(pfx)) {
        bare = bare.slice(pfx.length)
        changed = true
      }
    }
  }
  return bare
}

// H3 block GEMM input widths (native/src/models/h3/config.h: hidden=5376,
// k_inner = heads * head_dim = 56 * 128 = 7168, ffn=14336). Only these four
// projections are checked: adaln_proj.linear accepts special curve widths
// (8 or 2688 via skip_in_cols) and is intentionally left alone, so genuine
// H3 LoRAs with adaln variants never false-positive. Other keys that do not
// resolve to these linears are skipped by upstream too (record_skip).
const H3_GEMM_COLS = { '.attn.qkv_proj': 5376, '.attn.out_proj': 7168, '.mlp.fc1': 5376, '.mlp.fc2': 14336 }
const H3_DIFFUSERS_GEMM_TAILS = [
  ['.attn.to_qkv', '.attn.qkv_proj'],
  ['.attn.to_q', '.attn.qkv_proj'],
  ['.attn.to_k', '.attn.qkv_proj'],
  ['.attn.to_v', '.attn.qkv_proj'],
  ['.attn.to_out.0', '.attn.out_proj'],
  ['.ff.net.0.proj', '.mlp.fc1'],
  ['.ff.net.2', '.mlp.fc2'],
]
const H3_UNDER_GEMM_TAILS = {
  attn_qkv_proj: '.attn.qkv_proj',
  attn_out_proj: '.attn.out_proj',
  mlp_fc1: '.mlp.fc1',
  mlp_fc2: '.mlp.fc2',
}

// Upstream H3 block_count = 50 and refiner_block_count = 2 (config.h); by_key
// never contains out-of-range indices and upstream skips them via record_skip.
const H3_BLOCK_COUNT = 50
const H3_REFINER_BLOCK_COUNT = 2

function h3BlockIndexOk(isRefiner, rawIdx) {
  if (!/^(0|[1-9]\d*)$/.test(rawIdx)) return false
  const idx = Number(rawIdx)
  return isRefiner ? idx < H3_REFINER_BLOCK_COUNT : idx < H3_BLOCK_COUNT
}

// Direct by_key hit for canonical dot keys or lora_unet_/lycoris_/lora_transformer_
// under keys (stack.cpp: by_key keys are lin.key, bare, and prefix + dot_to_under(bare)).
function canonicalH3BlockTarget(targetKey) {
  const dot = /^(blocks|token_refiner\.blocks)\.(0|[1-9]\d*)(\.attn\.(?:qkv_proj|out_proj)|\.mlp\.(?:fc1|fc2))$/.exec(targetKey)
  if (!dot || !h3BlockIndexOk(dot[1] === 'token_refiner.blocks', dot[2])) return 0
  return H3_GEMM_COLS[dot[3]] || 0
}

function directH3GemmCols(key) {
  const direct = canonicalH3BlockTarget(key)
  if (direct) return direct
  const under = /^(?:lora_unet_|lycoris_|lora_transformer_)(blocks|token_refiner_blocks)_(0|[1-9]\d*)_(attn_qkv_proj|attn_out_proj|mlp_fc1|mlp_fc2)$/.exec(key)
  if (!under || !h3BlockIndexOk(under[1] === 'token_refiner_blocks', under[2])) return 0
  return H3_GEMM_COLS[H3_UNDER_GEMM_TAILS[under[3]]] || 0
}

function h3AliasBlockTarget(rawKey) {
  let bare = stripLoraPrefixes(rawKey)
  let under = false
  for (const pfx of ['lora_unet_', 'lycoris_', 'lora_transformer_']) {
    if (bare.startsWith(pfx)) {
      bare = bare.slice(pfx.length)
      under = true
      break
    }
  }
  const sep = under ? '_' : '.'
  const blkPfx = under ? 'transformer_blocks_' : 'transformer_blocks.'
  const refPfx = under ? 'token_refiner_refiner_blocks_' : 'token_refiner.refiner_blocks.'
  let outPrefix = ''
  let rest = ''
  if (bare.startsWith(blkPfx)) {
    outPrefix = 'blocks.'
    rest = bare.slice(blkPfx.length)
  } else if (bare.startsWith(refPfx)) {
    outPrefix = 'token_refiner.blocks.'
    rest = bare.slice(refPfx.length)
  } else {
    return ''
  }
  const sepIdx = rest.indexOf(sep)
  if (sepIdx <= 0) return ''
  const idx = rest.slice(0, sepIdx)
  const tail = rest.slice(sepIdx)
  if (!h3BlockIndexOk(outPrefix === 'token_refiner.blocks.', idx)) return ''
  for (const [diffusersTail, canonicalTail] of H3_DIFFUSERS_GEMM_TAILS) {
    const expectedTail = under ? diffusersTail.replace(/\./g, '_') : diffusersTail
    if (tail === expectedTail) return outPrefix + idx + canonicalTail
  }
  return ''
}

export function resolveH3BlockInputCols(rawStem) {
  const canonical = stripLoraPrefixes(rawStem)
  for (const key of [canonical, String(rawStem || '')]) {
    const cols = directH3GemmCols(key)
    if (cols) return cols
  }
  for (const key of [canonical, String(rawStem || '')]) {
    const target = h3AliasBlockTarget(key)
    const cols = target ? canonicalH3BlockTarget(target) : 0
    if (cols) return cols
  }
  return 0
}

export function collectLoraDownFactors(header) {
  const factors = []
  if (!header || typeof header !== 'object' || Array.isArray(header)) return factors
  for (const [name, value] of Object.entries(header)) {
    if (name === '__metadata__') continue
    const entry = parseKeyEntry(name)
    if (!entry || entry.role !== 'down') continue
    const shape = value && Array.isArray(value.shape) ? value.shape : []
    if (shape.length === 2 && Number.isInteger(shape[1]) && shape[1] > 0) {
      factors.push({ stem: entry.stem, inCols: shape[1] })
    }
  }
  return factors
}

export function classifyLoraTensorKeys(keys) {
  const flags = { down: false, up: false, mid: false, lokr: false, hada: false, dora: false, diff: false, diff_b: false }
  for (const key of Array.isArray(keys) ? keys : []) {
    const role = keyRole(String(key || ''))
    if (role && role !== 'alpha') flags[role] = true
  }
  const hasLora = flags.down || flags.up
  let kind = 'unknown'
  if (flags.hada) kind = 'loha'
  else if (flags.dora) kind = 'dora'
  else if (flags.diff) kind = 'diff'
  else if (flags.lokr && !hasLora) kind = 'lokr'
  else if (hasLora) kind = 'lora'
  return {
    kind,
    hasLora,
    hasLokr: flags.lokr,
    hasLoha: flags.hada,
    hasDora: flags.dora,
    hasDiff: flags.diff,
    hasDiffBias: flags.diff_b,
  }
}

const REF_TOKENS_MESSAGES = {
  badMode: 'ref-tokens 仅支持 full、off、codec[:drop|threshold] 或 pcrg[:drop[:sigma]]',
  fullParam: 'ref-tokens 的 full / off 模式不能带参数',
  codecParam: 'ref-tokens 的 codec 模式格式应为 codec 或 codec:<0 到 1 之间的小数> 或 codec:threshold',
  codecDrop: 'ref-tokens 的 codec drop 必须在 (0, 1) 之间（或写 threshold）',
  pcrgParam: 'ref-tokens 的 pcrg 模式格式应为 pcrg[:drop[:sigma]]',
  pcrgDrop: 'ref-tokens 的 pcrg drop 必须在 (0, 1) 之间',
  pcrgSigma: 'ref-tokens 的 pcrg sigma 必须在 [0, 1] 之间',
}

function isOpenUnitInterval(text) {
  const value = Number(text)
  return text !== '' && Number.isFinite(value) && value > 0 && value < 1
}

export function parseRefTokensSpec(raw) {
  const text = String(raw === undefined || raw === null ? '' : raw).trim()
  if (!text) return { mode: '', error: '' }
  const parts = text.split(':').map((part) => part.trim())
  const head = parts[0].toLowerCase()
  if (head === 'full' || head === 'off') {
    return parts.length > 1 ? { mode: head, error: REF_TOKENS_MESSAGES.fullParam } : { mode: head, error: '' }
  }
  if (head === 'codec') {
    if (parts.length > 2) return { mode: head, error: REF_TOKENS_MESSAGES.codecParam }
    const arg = parts.length === 2 ? parts[1] : ''
    if (arg === '' || arg.toLowerCase() === 'threshold') return { mode: 'codec', error: '' }
    return isOpenUnitInterval(arg) ? { mode: 'codec', error: '' } : { mode: 'codec', error: REF_TOKENS_MESSAGES.codecDrop }
  }
  if (head === 'pcrg') {
    if (parts.length > 3) return { mode: head, error: REF_TOKENS_MESSAGES.pcrgParam }
    const drop = parts.length >= 2 ? parts[1] : ''
    const sigma = parts.length === 3 ? parts[2] : ''
    if (drop !== '' && !isOpenUnitInterval(drop)) return { mode: 'pcrg', error: REF_TOKENS_MESSAGES.pcrgDrop }
    if (sigma !== '' && !(Number.isFinite(Number(sigma)) && Number(sigma) >= 0 && Number(sigma) <= 1)) {
      return { mode: 'pcrg', error: REF_TOKENS_MESSAGES.pcrgSigma }
    }
    return { mode: 'pcrg', error: '' }
  }
  return { mode: '', error: REF_TOKENS_MESSAGES.badMode }
}

const FIX_FOLD_OR_BAKE = '请改用 fold（需 INT8/BF16 主模型）或先用 tela quantize --lora 烘焙'
const FIX_BAKE_ONLY = '预量化主模型也不能用 fold，请先用 tela quantize --lora 烘焙后再用 branch'

export function checkLoraItemRules({ pageId, kind, apply, prequantized, tensorKeys, loraDownFactors, refLoraCount = 0 }) {
  const errors = []
  const mode = String(apply || 'fold').toLowerCase()
  const cls = Array.isArray(tensorKeys) ? classifyLoraTensorKeys(tensorKeys) : null
  if (Array.isArray(loraDownFactors) && pageId !== 'upscale' && kind !== 'ideogram4') {
    const seenFactors = new Set()
    const mismatchedStems = new Set()
    const mismatches = []
    for (const factor of loraDownFactors) {
      if (!factor) continue
      const dedupeKey = factor.stem + '\0' + factor.inCols
      if (seenFactors.has(dedupeKey)) continue
      seenFactors.add(dedupeKey)
      const expected = resolveH3BlockInputCols(factor.stem)
      if (!expected || factor.inCols === expected || mismatchedStems.has(factor.stem)) continue
      mismatchedStems.add(factor.stem)
      mismatches.push({ ...factor, expected })
    }
    if (mismatches.length) {
      const first = mismatches[0]
      const extra = mismatches.length > 1 ? `，共 ${mismatches.length} 个模块不匹配` : ''
      errors.push(`LoRA 输入维度与 H3 主模型不匹配：${first.stem} 输入为 ${first.inCols}（应为 ${first.expected}）${extra}，请换用 MiniMax H3 专用 LoRA`)
    }
  }
  if (mode === 'fold' && prequantized) {
    errors.push('主模型是 ' + prequantized + ' 量化模型；这类主模型上的 LoRA 不能使用 fold，请把应用方式改成 branch')
  }
  if (mode === 'branch' && cls) {
    const formatLabel = cls.hasLoha ? 'LoHa' : (cls.hasDora ? 'DoRA' : (cls.hasDiff || cls.hasDiffBias ? 'full-rank .diff' : ''))
    if (formatLabel) {
      errors.push(formatLabel + ' 权重不支持 branch（kernel 分支限制）；' + (prequantized ? FIX_BAKE_ONLY : FIX_FOLD_OR_BAKE))
    }
  }
  if (mode === 'ref') {
    if (!supportsRefLora(pageId, kind)) {
      errors.push('当前页面不支持 :ref LoRA（仅 H3 音视频模型支持；Ideogram 与 H3-Image 不支持）')
    } else {
      if (refLoraCount > 1) {
        errors.push('同一版本最多只能配置 1 个 :ref LoRA（上游单槽会覆盖前一项）')
      }
      if (cls && (cls.hasLoha || cls.hasDora || cls.hasLokr || cls.hasDiff || cls.hasDiffBias || !cls.hasLora)) {
        errors.push(':ref 仅支持标准 LoRA 权重（不支持 LoKr / LoHa / DoRA / .diff）')
      }
    }
  }
  return { errors }
}

// H3 basis-head, DiT overlay, and Plato Key key classification aligned with
// v0.6.1 lora_policy.cpp, step_head.cpp, config.h, and common/plato_key.cpp.
const H3_OVERLAY_EXACT_NAMES = new Set(['adaln_t_table', 'rope.inv_freq', 'time_embedder.table'])
const H3_OVERLAY_PREFIXES = [
  'blocks.',
  'token_refiner.',
  'final_layer.',
  'video_patch_proj.',
  'audio_patch_proj.',
  'condition_proj.',
  'transformer_blocks.',
  'norm_out.',
  'proj_out.',
  'audio_proj_out.',
  'proj_in.',
  'audio_proj_in.',
  'context_embedder.',
]
const H3_BASIS_STEMS = new Set(['proj_out.basis_proj', 'audio_proj_out.basis_proj'])

function isDialTensorName(name) {
  return name.includes('dials_shift')
    || name === 'diffusion_model.condition_proj.diff_b'
    || name === 'condition_proj.diff_b'
    || name.endsWith('.condition_proj.diff_b')
}

export function isH3DitOverlayTensorName(rawName) {
  const name = String(rawName || '')
  if (!name || name === '__metadata__') return false
  if (name.startsWith('dwd_') || isDialTensorName(name)) return false
  if (parseKeyEntry(name)) return false
  const bare = stripLoraPrefixes(name)
  if (H3_OVERLAY_EXACT_NAMES.has(bare)) return true
  return H3_OVERLAY_PREFIXES.some((prefix) => bare.startsWith(prefix))
}

export function hasH3DitOverlayTensorKeys(keys) {
  for (const key of Array.isArray(keys) ? keys : []) {
    if (isH3DitOverlayTensorName(key)) return true
  }
  return false
}

export function isH3BasisTensorName(rawName) {
  const name = String(rawName || '')
  if (!name || name === '__metadata__') return false
  const entry = parseKeyEntry(name)
  if (!entry) return false
  const bare = stripLoraPrefixes(entry.stem)
  if (H3_BASIS_STEMS.has(bare)) return true
  if (entry.role === 'alpha') {
    const dot = bare.lastIndexOf('.')
    if (dot > 0 && H3_BASIS_STEMS.has(bare.slice(0, dot))) return true
  }
  return false
}

export function hasH3BasisTensorKeys(keys) {
  for (const key of Array.isArray(keys) ? keys : []) {
    if (isH3BasisTensorName(key)) return true
  }
  return false
}

export function hasPlatoKeyTensorKeys(keys) {
  const set = new Set(Array.isArray(keys) ? keys.map((k) => String(k || '')) : [])
  const hasStd = set.has('weight') && set.has('mu_x') && set.has('mu_y')
  const hasH3 = set.has('R') && set.has('donor_mean') && set.has('target_mean')
  return hasStd || hasH3
}

export function isPikaHeadLoraFile(file) {
  return /(?:^|[_./-])pika(?:[_./-]|$)/i.test(String(file || ''))
}

export function isPddHeadLoraFile(file) {
  return /(?:^|[_./-])pdd(?:[_./-]|$)|fasth3|fast[_-]?h3|omniref/i.test(String(file || ''))
}

export function isDwdAdapterFile(file) {
  return /dwd/i.test(String(file || ''))
}

// Mirrors upstream step_head.cpp check_head_conflicts / pipeline.cpp resolve_adapter_overlay
// plus the plugin-level guard preventing AnyFlow 2.0 basis LoRAs from stacking with Pika/DWD/PDD LoRAs.
export function checkHeadCompatibilityRules({
  loras = [],
  basisFlags = [],
  overlayFlags = [],
  hasDwdAdapter = false,
  checkpointHasPdd = false,
  checkpointHasBasis = false,
  dwdAdapterPath = '',
} = {}) {
  const errors = []
  const items = Array.isArray(loras) ? loras : []
  const activeBasis = []
  const overlays = []
  const normalizePath = (value) => String(value || '').replace(/\\/g, '/').toLowerCase()
  const baseName = (value) => String(value || '').split(/[\\/]/).pop() || String(value || '')
  const dwdNorm = normalizePath(dwdAdapterPath)

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]
    if (!item || !item.path) continue
    const strength = normalizeLoraStrength(item.strength, 1)
    const apply = String(item.apply || 'fold').toLowerCase()
    const isBasis = Boolean(basisFlags[i])
    const isOverlay = Boolean(overlayFlags[i])
    const norm = normalizePath(item.path)
    const fileLabel = baseName(item.path)

    if (isOverlay) {
      if (apply !== 'fold') {
        errors.push({
          role: 'lora',
          roleLabel: 'LoRA',
          path: item.path,
          message: `pi-H3 DiT overlay LoRA 必须使用 fold 应用模式（需搭配 INT8/BF16 主模型）：${fileLabel}`,
        })
      }
      if (!overlays.some((entry) => entry.norm === norm) && !(dwdNorm && norm === dwdNorm)) {
        overlays.push({ norm, path: item.path, label: fileLabel })
      }
    }

    if (isBasis && strength !== 0) {
      if (!activeBasis.some((entry) => entry.norm === norm)) {
        activeBasis.push({ norm, path: item.path, label: fileLabel })
      }
    }
  }

  if ((hasDwdAdapter ? 1 : 0) + overlays.length > 1) {
    const labels = (hasDwdAdapter ? [baseName(dwdAdapterPath) || 'DWD Adapter'] : [])
      .concat(overlays.map((e) => e.label))
    errors.push({
      role: 'lora',
      roleLabel: 'LoRA',
      path: overlays[hasDwdAdapter ? 0 : 1].path,
      message: `同一版本只能挂载 1 个 DiT adapter overlay（当前冲突：${labels.join('、')}）`,
    })
  }

  if (activeBasis.length > 1) {
    errors.push({
      role: 'lora',
      roleLabel: 'LoRA',
      path: activeBasis[1].path,
      message: `同一版本只能挂载 1 个 AnyFlow 2.0 basis 头 LoRA（当前冲突：${activeBasis.map((e) => e.label).join('、')}）`,
    })
  }

  if (activeBasis.length > 0) {
    const first = activeBasis[0]
    if (checkpointHasPdd) {
      errors.push({
        role: 'lora',
        roleLabel: 'LoRA',
        path: first.path,
        message: `AnyFlow 2.0 basis LoRA 不能与自带 PDD 头的主模型（如 FastH3 Omni）叠用：${first.label}`,
      })
    }
    if (checkpointHasBasis) {
      errors.push({
        role: 'lora',
        roleLabel: 'LoRA',
        path: first.path,
        message: `AnyFlow 2.0 basis LoRA 不能与已内嵌 basis 头的主模型叠用：${first.label}`,
      })
    }
    if (hasDwdAdapter || overlays.length > 0) {
      errors.push({
        role: 'lora',
        roleLabel: 'LoRA',
        path: first.path,
        message: `AnyFlow 2.0 basis LoRA 不能与 DWD / pi-H3 overlay 叠用：${first.label}`,
      })
    }
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]
      if (!item || !item.path) continue
      if (normalizeLoraStrength(item.strength, 1) === 0) continue
      if (basisFlags[i]) continue
      const label = baseName(item.path)
      if (isPikaHeadLoraFile(label) || isPddHeadLoraFile(label) || isDwdAdapterFile(label)) {
        errors.push({
          role: 'lora',
          roleLabel: 'LoRA',
          path: item.path,
          message: `AnyFlow 2.0 basis LoRA 不能与 Pika / DWD / PDD 头 LoRA 混叠：${label}`,
        })
      }
    }
  }

  return { errors }
}

export function checkLoraGroupRules({ pageId, kind, loras, params }) {
  const errors = []
  const items = (Array.isArray(loras) ? loras : []).filter((item) => item && item.path)
  const refTokensRaw = params && params['ref-tokens'] !== undefined && params['ref-tokens'] !== null
    ? String(params['ref-tokens']).trim()
    : ''
  if (refTokensRaw) {
    if (kind === 'ideogram4') {
      errors.push({ role: 'ref-tokens', roleLabel: '参考行模式 (ref-tokens)', message: 'ref-tokens 是 H3 专属参数，Ideogram 4.6 不支持', path: '' })
    } else {
      const parsed = parseRefTokensSpec(refTokensRaw)
      if (parsed.error) {
        errors.push({ role: 'ref-tokens', roleLabel: '参考行模式 (ref-tokens)', message: parsed.error, path: '' })
      } else if (parsed.mode === 'codec') {
        const refLora = items.find((item) => String(item.apply || '').toLowerCase() === 'ref')
        if (!refLora) {
          errors.push({ role: 'ref-tokens', roleLabel: '参考行模式 (ref-tokens)', message: 'ref-tokens=codec 必须搭配 1 个 :ref 模式的 LoRA（如 codecopsd_minimax_h3_ref2va.safetensors）', path: '' })
        } else if (!(Number(refLora.strength) > 0)) {
          errors.push({ role: 'ref-tokens', roleLabel: '参考行模式 (ref-tokens)', message: 'ref-tokens=codec 要求 :ref LoRA 的强度大于 0（当前为 0 或负数）', path: '' })
        }
      }
    }
  }
  return { errors }
}
