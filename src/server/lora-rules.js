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

function keyRole(name) {
  for (const [suffix, role] of KEY_SUFFIXES) {
    if (name.endsWith(suffix) && name.length > suffix.length) return role
  }
  if (name.endsWith('.weight')) {
    const stem = name.slice(0, -'.weight'.length)
    for (const [infix, role] of KEY_INFINS) {
      const pos = stem.lastIndexOf(infix)
      if (pos <= 0) continue
      const adapter = stem.slice(pos + infix.length)
      if (adapter && !adapter.includes('.')) return role
    }
  }
  return ''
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

export function checkLoraItemRules({ pageId, kind, apply, prequantized, tensorKeys, refLoraCount = 0 }) {
  const errors = []
  const mode = String(apply || 'fold').toLowerCase()
  const cls = Array.isArray(tensorKeys) ? classifyLoraTensorKeys(tensorKeys) : null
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
