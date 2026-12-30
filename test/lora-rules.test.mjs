import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeLoraStrength,
  loraStrengthText,
  serializeLoraSpec,
  supportsRefLora,
  isCodecOpsdFile,
  classifyLoraTensorKeys,
  parseRefTokensSpec,
  checkLoraItemRules,
  checkLoraGroupRules,
  collectLoraDownFactors,
  resolveH3BlockInputCols,
  hasH3BasisTensorKeys,
  hasH3DitOverlayTensorKeys,
  hasPlatoKeyTensorKeys,
  checkHeadCompatibilityRules,
} from '../src/server/lora-rules.js'
import { EN_DICT } from '../src/client/i18n/en-dict.js'
import { createDynamicRules } from '../src/client/i18n/dynamic-rules.js'
import { localizeEngineErrorText } from '../src/client/i18n/engine-errors.js'

// Mirrors src/client/i18n/runtime.js translateString for uiLang = 'en'
// (exact -> dynamic rules -> protectText-masked phrase fallback -> engine pass).
const DYNAMIC_RULES = createDynamicRules(translateEn)
const PHRASE_KEYS = Object.keys(EN_DICT).filter((key) => key.length >= 2).sort((a, b) => b.length - a.length)
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const PHRASE_REGEX = new RegExp(PHRASE_KEYS.map(escapeRegex).join('|'), 'g')
function protectText(text) {
  const saved = []
  const masked = text.replace(
    /(?:[A-Za-z]:[\\/]|\\\\)[^\s，。；;：:（）()"'<>|]*|(?:[\w\u4e00-\u9fff][\w\u4e00-\u9fff ._()[\]-]*)\.(?:mp4|mov|mkv|avi|webm|m4v|wmv|flv|ts|png|jpe?g|webp|wav|mp3|flac|ogg|m4a|safetensors|json|log)/gi,
    (match) => {
      saved.push(match)
      return '\u0000' + (saved.length - 1) + '\u0000'
    },
  )
  return { masked, saved }
}
function translateEn(input) {
  if (typeof input !== 'string') return input
  if (!/[\u4e00-\u9fff]/.test(input)) {
    const localized = localizeEngineErrorText(input, 'en')
    return localized !== null ? localized : input
  }
  let result = EN_DICT[input]
  if (result === undefined) {
    for (const [pattern, replace] of DYNAMIC_RULES) {
      const matched = pattern.exec(input)
      if (matched) {
        result = replace(matched)
        break
      }
    }
  }
  if (result === undefined && PHRASE_KEYS.length) {
    const { masked, saved } = protectText(input)
    const replaced = masked.replace(PHRASE_REGEX, (match) => (EN_DICT[match] ?? match))
    result = replaced.replace(/\u0000(\d+)\u0000/g, (match, index) => saved[Number(index)] ?? match)
  }
  if (result === undefined) result = input
  const localized = localizeEngineErrorText(result, 'en')
  return localized !== null ? localized : result
}

const stdLoraKeys = [
  'transformer_blocks.0.attn.to_q.lora_down.weight',
  'transformer_blocks.0.attn.to_q.lora_up.weight',
  'transformer_blocks.0.attn.to_q.alpha',
]

test('normalizeLoraStrength and serializeLoraSpec preserve 0, negatives and blank fallback', () => {
  assert.equal(normalizeLoraStrength(0), 0)
  assert.equal(normalizeLoraStrength('0'), 0)
  assert.equal(normalizeLoraStrength(-0.75), -0.75)
  assert.equal(normalizeLoraStrength('-1.5'), -1.5)
  assert.equal(normalizeLoraStrength(''), 1)
  assert.equal(normalizeLoraStrength(undefined), 1)
  assert.equal(normalizeLoraStrength('abc'), 1)
  assert.equal(loraStrengthText('0'), '0')
  assert.equal(serializeLoraSpec('C:/m/ref.safetensors', '0', 'ref'), 'C:/m/ref.safetensors:0:ref')
  assert.equal(serializeLoraSpec('C:/m/neg.safetensors', '-0.5', 'fold'), 'C:/m/neg.safetensors:-0.5:fold')
  // Always three segments so :ref never falls back to ordinary apply_lora parsing.
  assert.match(serializeLoraSpec('a.safetensors', 1, 'ref'), /^a\.safetensors:1:ref$/)
})

test('supportsRefLora allows only H3 audio-video pages and blocks Ideogram / H3-Image / upscale', () => {
  assert.equal(supportsRefLora('fl', 'pika'), true)
  assert.equal(supportsRefLora('fl', 'dwd'), true)
  assert.equal(supportsRefLora('ref', 'standard'), true)
  assert.equal(supportsRefLora('repaint', 'ref2va'), true)
  assert.equal(supportsRefLora('remake', 'standard'), true)
  assert.equal(supportsRefLora('scene', 'standard'), true)
  assert.equal(supportsRefLora('fl', 'ideogram4'), false)
  assert.equal(supportsRefLora('repaint', 'ideogram4'), false)
  assert.equal(supportsRefLora('imgedit', 'ideogram4'), false)
  assert.equal(supportsRefLora('image', 'image'), false)
  assert.equal(supportsRefLora('imgedit', 'image'), false)
  assert.equal(supportsRefLora('upscale', 'relayvsr'), false)
})

test('classifyLoraTensorKeys mirrors upstream key roles including PEFT adapter infixes', () => {
  assert.equal(classifyLoraTensorKeys(stdLoraKeys).kind, 'lora')
  assert.equal(classifyLoraTensorKeys([
    'base_model.model.layers.0.self_attn.q_proj.lora_A.default.weight',
    'base_model.model.layers.0.self_attn.q_proj.lora_B.default.weight',
  ]).kind, 'lora')
  assert.equal(classifyLoraTensorKeys(['blocks.0.lokr_w1', 'blocks.0.lokr_w2']).kind, 'lokr')
  assert.equal(classifyLoraTensorKeys(['blocks.0.hada_w1_a', 'blocks.0.hada_w2_b']).kind, 'loha')
  assert.equal(classifyLoraTensorKeys(stdLoraKeys.concat(['blocks.0.attn.to_q.dora_scale'])).kind, 'dora')
  assert.equal(classifyLoraTensorKeys(['blocks.0.attn.to_q.diff', 'blocks.0.attn.to_q.diff_b']).kind, 'diff')
})

test('checkLoraItemRules blocks branch on LoHa/DoRA/.diff but allows LoKr branch, and enforces :ref rules', () => {
  const lohaKeys = ['blocks.0.hada_w1_a', 'blocks.0.hada_w2_b']
  assert.ok(checkLoraItemRules({ pageId: 'fl', kind: 'standard', apply: 'branch', tensorKeys: lohaKeys }).errors.length === 1)
  assert.ok(checkLoraItemRules({ pageId: 'fl', kind: 'standard', apply: 'branch', prequantized: 'INT4/W4A8', tensorKeys: ['a.dora_scale', 'a.lora_down.weight', 'a.lora_up.weight'] }).errors[0].includes('tela quantize'))
  // LoHa is allowed with fold on INT8/BF16.
  assert.deepEqual(checkLoraItemRules({ pageId: 'fl', kind: 'standard', apply: 'fold', tensorKeys: lohaKeys }).errors, [])
  // LoKr is allowed on :branch.
  assert.deepEqual(checkLoraItemRules({ pageId: 'fl', kind: 'standard', apply: 'branch', tensorKeys: ['a.lokr_w1', 'a.lokr_w2'] }).errors, [])
  // :ref rejects non-standard formats and non-H3-AV pages and duplicate :ref rows.
  assert.ok(checkLoraItemRules({ pageId: 'ref', kind: 'standard', apply: 'ref', tensorKeys: ['a.lokr_w1', 'a.lokr_w2'] }).errors.some((m) => m.includes(':ref 仅支持')))
  assert.ok(checkLoraItemRules({ pageId: 'imgedit', kind: 'image', apply: 'ref', tensorKeys: stdLoraKeys }).errors.some((m) => m.includes('当前页面不支持')))
  assert.ok(checkLoraItemRules({ pageId: 'ref', kind: 'ideogram4', apply: 'ref', tensorKeys: stdLoraKeys }).errors.length > 0)
  assert.ok(checkLoraItemRules({ pageId: 'ref', kind: 'standard', apply: 'ref', tensorKeys: stdLoraKeys, refLoraCount: 2 }).errors.some((m) => m.includes('最多只能配置 1 个')))
  // Zero strength is accepted for ordinary fold/branch LoRA.
  assert.deepEqual(checkLoraItemRules({ pageId: 'fl', kind: 'standard', apply: 'fold', strength: 0, tensorKeys: stdLoraKeys }).errors, [])
  // Legacy fold-on-prequantized rule preserved.
  assert.ok(checkLoraItemRules({ pageId: 'fl', kind: 'standard', apply: 'fold', prequantized: 'NVFP4', tensorKeys: stdLoraKeys }).errors[0].includes('不能使用 fold'))
})

test('parseRefTokensSpec and checkLoraGroupRules enforce ref-tokens=codec pairing and strength > 0', () => {
  assert.equal(parseRefTokensSpec('codec').mode, 'codec')
  assert.equal(parseRefTokensSpec('codec:0.5').error, '')
  assert.equal(parseRefTokensSpec('codec:threshold').error, '')
  assert.notEqual(parseRefTokensSpec('codec:1.2').error, '')
  assert.notEqual(parseRefTokensSpec('codec:0').error, '')
  assert.equal(parseRefTokensSpec('full').error, '')
  assert.notEqual(parseRefTokensSpec('full:0.5').error, '')
  assert.equal(parseRefTokensSpec('pcrg:0.6:0.4').error, '')
  assert.notEqual(parseRefTokensSpec('pcrg:0.6:1.5').error, '')

  const refLora = { path: '/m/codecopsd.safetensors', strength: 1, apply: 'ref' }
  assert.equal(isCodecOpsdFile(refLora.path), true)
  assert.equal(checkLoraGroupRules({ pageId: 'ref', kind: 'standard', loras: [refLora], params: { 'ref-tokens': 'codec' } }).errors.length, 0)
  assert.equal(checkLoraGroupRules({ pageId: 'ref', kind: 'standard', loras: [], params: { 'ref-tokens': 'codec:0.7' } }).errors.length, 1)
  assert.equal(checkLoraGroupRules({ pageId: 'ref', kind: 'standard', loras: [{ ...refLora, strength: 0 }], params: { 'ref-tokens': 'codec' } }).errors.length, 1)
  assert.equal(checkLoraGroupRules({ pageId: 'ref', kind: 'standard', loras: [{ ...refLora, strength: -1 }], params: { 'ref-tokens': 'codec' } }).errors.length, 1)
  assert.equal(checkLoraGroupRules({ pageId: 'image', kind: 'ideogram4', loras: [], params: { 'ref-tokens': 'codec' } }).errors.length, 1)
})

test('new LoRA bilingual rules render clean English with and without filename suffix', () => {
  const samples = [
    '当前页面不支持 :ref LoRA（仅 H3 音视频模型支持；Ideogram 与 H3-Image 不支持）',
    ':ref 仅支持标准 LoRA 权重（不支持 LoKr / LoHa / DoRA / .diff）',
    '同一版本最多只能配置 1 个 :ref LoRA（上游单槽会覆盖前一项）',
    'ref-tokens=codec 必须搭配 1 个 :ref 模式的 LoRA（如 codecopsd_minimax_h3_ref2va.safetensors）',
    'ref-tokens=codec 要求 :ref LoRA 的强度大于 0（当前为 0 或负数）',
    'LoHa 权重不支持 branch（kernel 分支限制）；请改用 fold（需 INT8/BF16 主模型）或先用 tela quantize --lora 烘焙',
    'DoRA 权重不支持 branch（kernel 分支限制）；预量化主模型也不能用 fold，请先用 tela quantize --lora 烘焙后再用 branch',
  ]
  for (const zh of samples) {
    for (const text of [zh, zh + '：codecopsd.safetensors']) {
      const en = translateEn(text)
      assert.notEqual(en, text, 'must translate: ' + text)
      assert.ok(!/[\u4e00-\u9fff]/.test(en), 'EN must not contain Chinese: ' + en)
      assert.ok(!text.includes('：') || !en.includes('：'), 'EN must use ASCII colon: ' + en)
    }
  }
  // Hint suffix is rendered as its own child string so exact rule translation applies.
  const suffixEn = translateEn(' （强度支持 0 或负数；:ref 仅标准 LoRA、最多 1 个）')
  assert.equal(suffixEn, ' (Strength supports 0 or negative values; :ref takes standard LoRA only, max 1)')
})

test('collectLoraDownFactors extracts 2D down projections and resolveH3BlockInputCols mirrors H3 block GEMMs', () => {
  const header = {
    'blocks.0.attn.qkv_proj.lora_A.weight': { shape: [32, 5376] },
    'base_model.model.blocks.1.attn.out_proj.lora_down.weight': { shape: [16, 7168] },
    'transformer_blocks.2.attn.to_out.0.lora_A.default.weight': { shape: [16, 7168] },
    'blocks.0.attn.qkv_proj.lora_B.weight': { shape: [32, 21456] },
    'blocks.0.attn.qkv_proj.alpha': { shape: [] },
    'blocks.0.lokr_w1': { shape: [4, 16] },
    'broken.down.lora_A.weight': { shape: [16] },
    __metadata__: { lora_alpha: '32' },
  }
  const factors = collectLoraDownFactors(header)
  assert.deepEqual(factors, [
    { stem: 'blocks.0.attn.qkv_proj', inCols: 5376 },
    { stem: 'base_model.model.blocks.1.attn.out_proj', inCols: 7168 },
    { stem: 'transformer_blocks.2.attn.to_out.0', inCols: 7168 },
  ])

  assert.equal(resolveH3BlockInputCols('blocks.0.attn.qkv_proj'), 5376)
  assert.equal(resolveH3BlockInputCols('diffusion_model.blocks.7.mlp.fc1'), 5376)
  assert.equal(resolveH3BlockInputCols('blocks.7.mlp.fc2'), 14336)
  assert.equal(resolveH3BlockInputCols('blocks.7.attn.out_proj'), 7168)
  assert.equal(resolveH3BlockInputCols('transformer_blocks.0.attn.to_q'), 5376)
  assert.equal(resolveH3BlockInputCols('diffusion_model.transformer_blocks.0.attn.to_k'), 5376)
  assert.equal(resolveH3BlockInputCols('transformer_blocks.0.attn.to_qkv'), 5376)
  assert.equal(resolveH3BlockInputCols('transformer_blocks.0.ff.net.0.proj'), 5376)
  assert.equal(resolveH3BlockInputCols('transformer_blocks.0.ff.net.2'), 14336)
  assert.equal(resolveH3BlockInputCols('token_refiner.refiner_blocks.1.attn.to_v'), 5376)
  assert.equal(resolveH3BlockInputCols('token_refiner.blocks.1.mlp.fc2'), 14336)
  assert.equal(resolveH3BlockInputCols('lora_unet_blocks_24_attn_out_proj'), 7168)
  assert.equal(resolveH3BlockInputCols('lora_unet_transformer_blocks_0_attn_to_q'), 5376)
  assert.equal(resolveH3BlockInputCols('lycoris_transformer_blocks_0_ff_net_2'), 14336)
  // Non-GEMM or special skip_in_cols layers must not be checked.
  assert.equal(resolveH3BlockInputCols('blocks.0.adaln_proj.linear'), 0)
  assert.equal(resolveH3BlockInputCols('transformer_blocks.0.adaln_proj.linear'), 0)
  assert.equal(resolveH3BlockInputCols('transformer_blocks.0.norm1.linear'), 0)
  assert.equal(resolveH3BlockInputCols('transformer_blocks.0.attn.add_k_proj'), 0)
  assert.equal(resolveH3BlockInputCols('transformer_blocks.0.ff.net.2.weight'), 0)
  assert.equal(resolveH3BlockInputCols('layers.0.proj.ffn_down'), 0)
})

test('checkLoraItemRules flags non-H3 LoRA input dims on H3 pages and skips adaln special widths and Ideogram', () => {
  const nonH3Factors = [
    { stem: 'transformer_blocks.0.attn.to_q', inCols: 4096 },
    { stem: 'blocks.0.adaln_proj.linear', inCols: 8 },
  ]
  const bad = checkLoraItemRules({
    pageId: 'fl', kind: 'standard', apply: 'fold',
    loraDownFactors: nonH3Factors,
  })
  assert.equal(bad.errors.length, 1)
  assert.ok(bad.errors[0].includes('4096') && bad.errors[0].includes('5376'))

  const goodWithAdaln = checkLoraItemRules({
    pageId: 'image', kind: 'image', apply: 'fold',
    loraDownFactors: [
      { stem: 'blocks.0.adaln_proj.linear', inCols: 2688 },
      { stem: 'transformer_blocks.0.attn.to_q', inCols: 5376 },
      { stem: 'transformer_blocks.0.attn.to_out.0', inCols: 7168 },
      { stem: 'transformer_blocks.0.ff.net.2', inCols: 14336 },
    ],
  })
  assert.deepEqual(goodWithAdaln.errors, [])

  for (const scope of [{ pageId: 'image', kind: 'ideogram4' }, { pageId: 'upscale', kind: 'relayvsr' }]) {
    assert.deepEqual(checkLoraItemRules({ ...scope, apply: 'fold', loraDownFactors: nonH3Factors }).errors, [])
  }
})

test('LoRA dimension error and VRAM soft warnings render clean English in all UI placements', () => {
  const dimZh = 'LoRA 输入维度与 H3 主模型不匹配：transformer_blocks.0.attn.to_q 输入为 4096（应为 5376），请换用 MiniMax H3 专用 LoRA'
  const dimMultiZh = 'LoRA 输入维度与 H3 主模型不匹配：transformer_blocks.0.attn.to_q 输入为 4096（应为 5376），共 12 个模块不匹配，请换用 MiniMax H3 专用 LoRA'
  const vramInt8Zh = '当前显卡显存为 15.9 GB，全套 INT8 需要频繁卸载到内存；如果速度偏慢，建议改用 INT4 / W4A8 组合。'
  const vramBf16Zh = '当前显卡显存为 24 GB，Ideogram 4.6 BF16（18 GB DiT）需要较频繁卸载；日常推荐改用官方 INT8-ConvRot（9 GB）。'
  const foldZh = '主模型是 INT4/W4A8 量化模型；这类主模型上的 LoRA 不能使用 fold，请把应用方式改成 branch'
  for (const zh of [dimZh, dimMultiZh, vramInt8Zh, vramBf16Zh, foldZh]) {
    const placements = [
      zh,
      zh + '：next_scene_step2500.safetensors',
      '✕ LoRA：' + zh + '：next_scene_step2500.safetensors',
      '! 大模型：' + zh,
      '· 大模型：' + zh,
    ]
    for (const text of placements) {
      const en = translateEn(text)
      assert.notEqual(en, text, 'must translate: ' + text)
      assert.ok(!/[\u4e00-\u9fff]/.test(en), 'EN must not contain Chinese: ' + en)
      assert.ok(!en.includes('：'), 'EN must use ASCII colon: ' + en)
      if (text.endsWith('next_scene_step2500.safetensors')) assert.ok(en.includes('next_scene_step2500.safetensors'))
    }
  }
  assert.equal(translateEn('LoRA（可选）'), 'LoRA (optional)')
  assert.ok(translateEn('· 大模型：' + vramInt8Zh).startsWith('· Main model: Current GPU VRAM is 15.9 GB'))
  assert.ok(translateEn(vramInt8Zh).startsWith('Current GPU VRAM is 15.9 GB'))
  assert.ok(translateEn(dimZh + '：next_scene_step2500.safetensors').includes('module transformer_blocks.0.attn.to_q has 4096 input columns (expected 5376)'))
})

test('resolveH3BlockInputCols respects upstream block_count=50 and refiner_block_count=2 bounds', () => {
  assert.equal(resolveH3BlockInputCols('blocks.49.attn.qkv_proj'), 5376)
  assert.equal(resolveH3BlockInputCols('blocks.50.attn.qkv_proj'), 0)
  assert.equal(resolveH3BlockInputCols('blocks.01.attn.qkv_proj'), 0)
  assert.equal(resolveH3BlockInputCols('token_refiner.blocks.1.mlp.fc1'), 5376)
  assert.equal(resolveH3BlockInputCols('token_refiner.blocks.2.mlp.fc1'), 0)
  assert.equal(resolveH3BlockInputCols('lora_unet_transformer_blocks_50_attn_to_q'), 0)
  assert.equal(resolveH3BlockInputCols('lora_unet_transformer_blocks_49_attn_to_q'), 5376)
  assert.equal(resolveH3BlockInputCols('token_refiner.refiner_blocks.2.attn.to_q'), 0)
  assert.equal(resolveH3BlockInputCols('token_refiner.refiner_blocks.0.attn.to_q'), 5376)
  assert.equal(resolveH3BlockInputCols('lora_unet_token_refiner_refiner_blocks_2_attn_to_q'), 0)
  assert.equal(resolveH3BlockInputCols('lora_unet_token_refiner_refiner_blocks_1_attn_to_q'), 5376)
})

test('checkLoraItemRules checks every distinct factor shape and counts mismatched modules once', () => {
  const res = checkLoraItemRules({
    pageId: 'fl', kind: 'standard', apply: 'branch',
    loraDownFactors: [
      { stem: 'transformer_blocks.0.attn.to_q', inCols: 5376 },
      { stem: 'transformer_blocks.0.attn.to_q', inCols: 4096 },
      { stem: 'transformer_blocks.1.attn.to_q', inCols: 2048 },
      { stem: 'transformer_blocks.1.attn.to_q', inCols: 1024 },
    ],
  })
  assert.equal(res.errors.length, 1)
  assert.ok(res.errors[0].includes('transformer_blocks.0.attn.to_q 输入为 4096'))
  assert.ok(res.errors[0].includes('共 2 个模块不匹配'))
})

test('hasH3BasisTensorKeys, hasH3DitOverlayTensorKeys, hasPlatoKeyTensorKeys, and checkHeadCompatibilityRules', () => {
  assert.equal(hasH3BasisTensorKeys(['diffusion_model.proj_out.basis_proj.lora_down.weight']), true)
  assert.equal(hasH3BasisTensorKeys(['audio_proj_out.basis_proj.alpha']), true)
  assert.equal(hasH3BasisTensorKeys(['blocks.0.attn.qkv_proj.lora_A.weight']), false)

  assert.equal(hasH3DitOverlayTensorKeys(['diffusion_model.blocks.0.attn.qkv_proj.weight']), true)
  assert.equal(hasH3DitOverlayTensorKeys(['adaln_t_table']), true)
  // Ordinary LoRA and dial/dwd keys are NOT overlay tensors
  assert.equal(hasH3DitOverlayTensorKeys(['blocks.0.attn.qkv_proj.lora_A.weight']), false)
  assert.equal(hasH3DitOverlayTensorKeys(['dwd_blocks.0.weight']), false)
  assert.equal(hasH3DitOverlayTensorKeys(['diffusion_model.condition_proj.diff_b']), false)

  assert.equal(hasPlatoKeyTensorKeys(['weight', 'mu_x', 'mu_y']), true)
  assert.equal(hasPlatoKeyTensorKeys(['R', 'donor_mean', 'target_mean']), true)
  assert.equal(hasPlatoKeyTensorKeys(['blocks.0.weight']), false)

  // Duplicate basis rejected unless strength === 0
  const basisA = { path: '/m/anyflow2_a.safetensors', strength: 1, apply: 'fold' }
  const basisB = { path: '/m/anyflow2_b.safetensors', strength: 1, apply: 'fold' }
  assert.ok(checkHeadCompatibilityRules({ loras: [basisA, basisB], basisFlags: [true, true], overlayFlags: [false, false] }).errors.length >= 1)
  assert.equal(checkHeadCompatibilityRules({ loras: [basisA, { ...basisB, strength: 0 }], basisFlags: [true, true], overlayFlags: [false, false] }).errors.length, 0)

  // Basis cannot stack with Pika, DWD, or PDD checkpoint
  assert.ok(checkHeadCompatibilityRules({ loras: [basisA, { path: '/m/pika_h3.safetensors', strength: 1, apply: 'fold' }], basisFlags: [true, false], overlayFlags: [false, false] }).errors.length >= 1)
  assert.ok(checkHeadCompatibilityRules({ loras: [basisA], basisFlags: [true], overlayFlags: [false], checkpointHasPdd: true }).errors.length >= 1)
  assert.ok(checkHeadCompatibilityRules({ loras: [basisA], basisFlags: [true], overlayFlags: [false], hasDwdAdapter: true }).errors.length >= 1)

  // Overlay requires fold and max 1 distinct file
  const ovA = { path: '/m/pi_a/diffusion_pytorch_model.safetensors', strength: 1, apply: 'branch' }
  const ovB = { path: '/m/pi_b/diffusion_pytorch_model.safetensors', strength: 1, apply: 'fold' }
  const ovErrs = checkHeadCompatibilityRules({ loras: [ovA, ovB], basisFlags: [false, false], overlayFlags: [true, true] }).errors
  assert.ok(ovErrs.some((e) => /fold/.test(e.message)))
  assert.ok(ovErrs.some((e) => /只能挂载 1 个 DiT adapter overlay/.test(e.message)))
})
