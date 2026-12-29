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
} from '../src/server/lora-rules.js'
import { EN_DICT } from '../src/client/i18n/en-dict.js'
import { createDynamicRules } from '../src/client/i18n/dynamic-rules.js'

function translateEn(input) {
  if (Object.prototype.hasOwnProperty.call(EN_DICT, input)) return EN_DICT[input]
  for (const [pattern, replace] of createDynamicRules(translateEn)) {
    const match = pattern.exec(input)
    if (match) return replace(match)
  }
  // Approximate runtime phrase fallback for the space-separated suffix key.
  let result = input
  for (const [zh, en] of Object.entries(EN_DICT).sort((a, b) => b[0].length - a[0].length)) {
    if (zh.length >= 2 && result.includes(zh)) result = result.split(zh).join(en)
  }
  return result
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
