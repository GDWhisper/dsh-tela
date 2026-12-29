import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SPECTRAL_SAMPLERS,
  INFERENCE_MESSAGES,
  INFERENCE_ROLE_LABELS,
  parseSpectralSpec,
  parseGuidanceSpec,
  parseSlgSpec,
  extraArgsInferenceParams,
  presetLinesToParams,
  analyzeSpectralCompatibility,
  checkInferenceRules,
} from '../src/server/inference-rules.js'
import { buildRecommendedStacks, stackRolesFor } from '../model-recipes.js'
import { EN_DICT } from '../src/client/i18n/en-dict.js'
import { createDynamicRules } from '../src/client/i18n/dynamic-rules.js'
import { loadRuntimeInLang } from './helpers/i18n-harness.mjs'

test('spectral syntax matches upstream apply_spectral and validate_config', () => {
  for (const v of [undefined, null, '', '   ', 'off', 'OFF']) {
    const p = parseSpectralSpec(v)
    assert.equal(p.active, false)
    assert.equal(p.error, '')
  }
  // Upstream apply_spectral only accepts off / on / speed — "none", "1", "true" and "off:x" fail.
  for (const bad of ['none', '1', 'true', 'off:0.1', 'on:', 'speed:', 'on:0.01:0.5:extra']) {
    assert.ok(parseSpectralSpec(bad).error, 'expected format error for ' + bad)
    assert.equal(parseSpectralSpec(bad).active, false)
  }
  for (const good of ['on', 'speed', 'ON:0.05', 'speed:0.02:0.3', 'on:0.01:0']) {
    const p = parseSpectralSpec(good)
    assert.equal(p.active, true, 'expected active for ' + good)
    assert.equal(p.error, '')
  }
  for (const badDelta of ['on:0', 'on:0.26', 'on:-0.01', 'on:abc']) {
    assert.match(parseSpectralSpec(badDelta).error, /delta/)
  }
  for (const badMin of ['on:0.01:-0.1', 'on:0.01:1.2', 'on:0.01:abc']) {
    assert.match(parseSpectralSpec(badMin).error, /min_scale/)
  }
  // Fixed schedule mode: sorted by step, must start at step 0, unique steps, non-shrinking sizes.
  assert.equal(parseSpectralSpec('on:0.65@0,1.0@4').active, true)
  assert.equal(parseSpectralSpec('on:1.0@4,0.65@0').active, true)
  assert.equal(parseSpectralSpec('on:16x32@0,32x64@3').active, true)
  assert.match(parseSpectralSpec('on:0.65@1,1.0@2').error, /第 0 步/)
  assert.match(parseSpectralSpec('on:0.65@0,1.0@0').error, /重复/)
  assert.match(parseSpectralSpec('on:0.8@0,0.5@2').error, /逐级不减/)
  assert.match(parseSpectralSpec('on:15x32@0').error, /偶数/)
  assert.match(parseSpectralSpec('on:1.2@0').error, /尺度/)
  assert.match(parseSpectralSpec('on:0.65@0,foo').error, /调度表/)
  assert.match(parseSpectralSpec('on:0.65@0,,1.0@2').error, /调度表/)
})

test('guidance syntax & needs_cfg match upstream GuidanceConfig', () => {
  for (const v of [undefined, '', '  ', 'off', 'none', 'OFF']) {
    const g = parseGuidanceSpec(v)
    assert.equal(g.needsCfg, false)
    assert.equal(g.isDefault, true)
    assert.equal(g.error, '')
  }
  // linear alone is default -> compatible with spectral and windowing.
  assert.equal(parseGuidanceSpec('linear').needsCfg, false)
  assert.equal(parseGuidanceSpec('linear').isDefault, true)
  // norm=0 has cfg_norm_strength == 0 so needs_cfg() is false upstream.
  assert.equal(parseGuidanceSpec('norm=0').needsCfg, false)
  for (const active of ['zero-star', 'zero-star:zero-init', 'apg', 'apg:1:5:0.1', 'tcfg', 'norm=0.5', 'norm=0.5:post', 'zero-star,tcfg,norm=1.0', 'tcfg,linear']) {
    const g = parseGuidanceSpec(active)
    assert.equal(g.error, '', active + ' should be valid')
    assert.equal(g.needsCfg, true, active + ' should need cfg')
  }
  const badList = [
    'off,linear', 'off,tcfg', 'linear,apg', 'zero-star,apg', 'tcfg,tcfg', 'norm=1,norm=2',
    'linear:foo', 'zero-star:bad', 'zero-star:a:b', 'apg:1:2:3:4', 'apg:-bad', 'apg:1:-2',
    'norm=-1', 'norm=0.5:bad', 'norm=', 'norm=0.5:x:y', 'unknown', 'linear,,tcfg',
  ]
  for (const bad of badList) {
    assert.ok(parseGuidanceSpec(bad).error, 'expected guidance error for ' + bad)
  }
})

test('slg syntax & has_slg match upstream GuidanceConfig', () => {
  for (const v of [undefined, '', 'off', 'none']) {
    assert.equal(parseSlgSpec(v).hasSlg, false)
    assert.equal(parseSlgSpec(v).error, '')
  }
  assert.equal(parseSlgSpec('7,8').hasSlg, true)
  assert.equal(parseSlgSpec('0..49').hasSlg, true)
  assert.equal(parseSlgSpec('7,8:scale=2.5:range=0.1..0.5:rescale=0.2').hasSlg, true)
  // scale=0 means slg_scale == 0 -> has_slg() false upstream even with valid blocks.
  assert.equal(parseSlgSpec('7,8:scale=0').hasSlg, false)
  assert.equal(parseSlgSpec('7,8:scale=0').error, '')

  for (const bad of [
    '50', '0..50', '9..7', '-1', 'a', 'off:scale=2', 'none:scale=2', '7,', ':scale=2',
    '7:scale=-1', '7:range=0.5..0.2', '7:range=-0.1..0.5', '7:range=0..1.2', '7:rescale=1.5',
    '7:foo=1', '7:scale=1:scale=2', '7:scale=', '7:scale',
  ]) {
    assert.ok(parseSlgSpec(bad).error, 'expected slg error for ' + bad)
  }
})

test('checkInferenceRules allows clean spectral presets and rejects the full conflict table', () => {
  assert.deepEqual(checkInferenceRules({ pageId: 'fl', kind: 'standard', params: { sampler: 'euler', steps: '25' } }).errors, [])
  assert.deepEqual(checkInferenceRules({ pageId: 'fl', kind: 'standard', params: { spectral: 'on' } }).errors, [])
  // H3-Image pure stills officially support spectral (lcm/euler defaults).
  assert.deepEqual(checkInferenceRules({ pageId: 'image', kind: 'image', params: { spectral: 'speed' } }).errors, [])
  assert.deepEqual(checkInferenceRules({ pageId: 'upscale', kind: 'seedvr2', params: { spectral: 'bad' } }).errors, [])

  for (const sampler of SPECTRAL_SAMPLERS) {
    const r = checkInferenceRules({ pageId: 'fl', kind: 'standard', params: { spectral: 'on', sampler } })
    assert.deepEqual(r.errors, [], 'sampler ' + sampler + ' should work with spectral')
  }

  const conflictCases = [
    ['window-frames', { params: { spectral: 'on', 'window-frames': '64' } }],
    ['dub', { params: { spectral: 'on', dub: 'D:/v/a.mp4' } }],
    ['extend', { params: { spectral: 'on', extend: 'D:/v/b.mp4' } }],
    ['guidance', { params: { spectral: 'on', guidance: 'zero-star', cfg: '4', 'prompt-neg': 'neg' } }],
    ['slg', { params: { spectral: 'on', slg: '7,8' } }],
    ['remake', { params: { spectral: 'on', remake: 'on' } }],
    ['diff-diffusion', { params: { spectral: 'on', 'diff-diffusion': 'on' } }],
    ['canvas', { pageId: 'fl', params: { spectral: 'on', canvas: 'D:/v/c.mp4' } }],
    ['canvas-job', { hasCanvas: true, params: { spectral: 'on' } }],
    ['mask', { params: { spectral: 'on', mask: 'D:/v/m.png' } }],
    ['facefix', { params: { spectral: 'on', facefix: 'on' } }],
    ['stop-after-step', { params: { spectral: 'on', 'stop-after-step': '3' } }],
    ['resume-step', { params: { spectral: 'on', 'resume-step': '2' } }],
    ['controlnet', { params: { spectral: 'on', controlnet: 'D:/m/cn.safetensors' } }],
    ['latent-kind', { pageId: 'fl', kind: 'latent', params: { spectral: 'on', sampler: 'lcm' } }],
    ['latent-upscaler-param', { params: { spectral: 'on', 'latent-upscaler': 'up.safetensors:x2' } }],
    ['keyframe-until', { params: { spectral: 'on', 'keyframe-until': '0.5' } }],
    ['denoise', { params: { spectral: 'on', denoise: '0.65' } }],
    ['sampler-res_2s', { params: { spectral: 'on', sampler: 'res_2s' } }],
    ['sampler-er_sde', { params: { spectral: 'on', sampler: 'er_sde' } }],
    ['sampler-dpmpp_3m_sde', { params: { spectral: 'on', sampler: 'dpmpp_3m_sde' } }],
    ['knots-partial-start', { params: { spectral: 'on', knots: '0.9,0.5,0' } }],
  ]
  for (const [label, extra] of conflictCases) {
    const input = Object.assign({ pageId: 'fl', kind: 'standard' }, extra)
    const r = checkInferenceRules(input)
    assert.ok(r.errors.length > 0, 'expected conflict for ' + label)
  }

  // Negative cases where similar-looking settings do NOT conflict upstream:
  // diff-diffusion=auto (not on), guidance=linear, slg with scale=0, keyframe-until=0, window-frames=off.
  const okCases = [
    { params: { spectral: 'on', 'diff-diffusion': 'auto' } },
    { params: { spectral: 'on', guidance: 'linear' } },
    { params: { spectral: 'on', slg: '7:scale=0' } },
    { params: { spectral: 'on', 'keyframe-until': '0' } },
    { params: { spectral: 'on', 'window-frames': 'off' } },
    { params: { spectral: 'on', 'window-frames': '0' } },
    { params: { spectral: 'on', knots: '1.0,0.8,0.5,0' } },
    { params: { spectral: 'on', denoise: '1' } },
  ]
  for (const c of okCases) {
    const r = checkInferenceRules(Object.assign({ pageId: 'fl', kind: 'standard' }, c))
    assert.deepEqual(r.errors, [], JSON.stringify(c))
  }
})

test('repaint page and Ideogram reject spectral / H3-only native params', () => {
  // Repaint always uploads canvas on redraw, so spectral can never run there.
  const repaint = checkInferenceRules({
    pageId: 'repaint', kind: 'ref2va', params: { spectral: 'on', sampler: 'lcm', denoise: '1' },
  })
  assert.ok(repaint.errors.some((e) => /重绘/.test(e.message) && /canvas/.test(e.message)))
  assert.ok(!analyzeSpectralCompatibility({ pageId: 'repaint', kind: 'ref2va', params: { spectral: 'on' } }).compatible)

  const ideoSpectral = checkInferenceRules({ pageId: 'image', kind: 'ideogram4', params: { spectral: 'on' } })
  assert.equal(ideoSpectral.errors.length, 1)
  assert.equal(ideoSpectral.errors[0].role, 'spectral')

  const ideoGuidance = checkInferenceRules({
    pageId: 'imgedit', kind: 'ideogram4', params: { guidance: 'linear', slg: '7,8' },
  })
  assert.equal(ideoGuidance.errors.length, 2)
  assert.ok(ideoGuidance.errors.some((e) => e.role === 'guidance'))
  assert.ok(ideoGuidance.errors.some((e) => e.role === 'slg'))

  const ideoClean = checkInferenceRules({
    pageId: 'imgedit', kind: 'ideogram4', params: { guidance: 'off', slg: 'off', spectral: 'off' },
  })
  assert.deepEqual(ideoClean.errors, [])
})

test('guidance/slg/cfg/windowed preconditions do not false-positive or cascade on bad cfg', () => {
  // guidance needs cfg > 1; slg does NOT require cfg > 1 upstream.
  const gLow = checkInferenceRules({ pageId: 'fl', kind: 'standard', params: { guidance: 'zero-star', cfg: '1' } })
  assert.ok(gLow.errors.some((e) => e.role === 'guidance' && /cfg > 1\.0/.test(e.message)))

  const gTcfgLow = checkInferenceRules({ pageId: 'fl', kind: 'standard', params: { guidance: 'tcfg', cfg: '1' } })
  assert.equal(gTcfgLow.errors.length, 1)

  const slgLow = checkInferenceRules({ pageId: 'fl', kind: 'standard', params: { slg: '7,8', cfg: '1' } })
  assert.deepEqual(slgLow.errors, [])

  const slgCn = checkInferenceRules({ pageId: 'fl', kind: 'standard', params: { slg: '7,8', controlnet: 'cn.safetensors' } })
  assert.equal(slgCn.errors.length, 1)
  assert.equal(slgCn.errors[0].role, 'slg')

  // cfg > 1 requires prompt-neg; with prompt-neg present and linear guidance no errors.
  const cfgNoNeg = checkInferenceRules({ pageId: 'fl', kind: 'standard', params: { cfg: '3.5' } })
  assert.equal(cfgNoNeg.errors.length, 1)
  assert.equal(cfgNoNeg.errors[0].role, 'prompt-neg')

  const cfgWithNeg = checkInferenceRules({
    pageId: 'fl', kind: 'standard',
    params: { cfg: '3.5', 'prompt-neg': 'blurry', guidance: 'zero-star' },
  })
  assert.deepEqual(cfgWithNeg.errors, [])

  // Invalid cfg emits only the cfg numeric error, never cascades into guidance/denoise rules.
  for (const badCfg of ['abc', '-1']) {
    const r = checkInferenceRules({ pageId: 'fl', kind: 'standard', params: { cfg: badCfg, guidance: 'apg' } })
    assert.equal(r.errors.length, 1, JSON.stringify(r.errors))
    assert.equal(r.errors[0].role, 'cfg')
  }

  // Windowed rejects cfg > 1 and non-linear guidance / active slg.
  const winCfg = checkInferenceRules({ pageId: 'fl', kind: 'standard', params: { 'window-frames': '80', cfg: '2', 'prompt-neg': 'n' } })
  assert.ok(winCfg.errors.some((e) => e.role === 'window-frames' && /cfg > 1\.0/.test(e.message)))

  const winSlg = checkInferenceRules({ pageId: 'fl', kind: 'standard', params: { 'window-frames': '80', slg: '7' } })
  assert.equal(winSlg.errors.length, 1)
  assert.ok(/window-frames/.test(winSlg.errors[0].message))

  // Invalid guidance/slg syntax emits one format error without dependent noise.
  const badGuid = checkInferenceRules({ pageId: 'fl', kind: 'standard', params: { guidance: 'zero-star,off', spectral: 'on' } })
  assert.equal(badGuid.errors.length, 1)
  assert.equal(badGuid.errors[0].role, 'guidance')

  const badSlg = checkInferenceRules({ pageId: 'fl', kind: 'standard', params: { slg: '99', spectral: 'on' } })
  assert.equal(badSlg.errors.length, 1)
  assert.equal(badSlg.errors[0].role, 'slg')
})

test('extraArgs and preset line helpers feed effective cross-check params', () => {
  const extra = extraArgsInferenceParams('--spectral "speed" --window-frames=96 --guidance apg --offline')
  assert.equal(extra.spectral, 'speed')
  assert.equal(extra['window-frames'], '96')
  assert.equal(extra.guidance, 'apg')
  assert.deepEqual(extraArgsInferenceParams('--not-allowed-flag 1'), {})
  assert.deepEqual(extraArgsInferenceParams(''), {})

  const presetParams = presetLinesToParams([
    '# comment', 'checkpoint=D:/m/ckpt.safetensors', 'sampler=euler', 'spectral=on', 'bad-line',
  ])
  assert.equal(presetParams.sampler, 'euler')
  assert.equal(presetParams.spectral, 'on')
  assert.equal(presetParams['bad-line'], undefined)

  // Simulated submitJob/generateImage effective merge: preset spectral=on + extraArgs --window-frames -> blocked.
  const merged = Object.assign({}, presetParams, extraArgsInferenceParams('--window-frames 120'))
  const check = checkInferenceRules({ pageId: 'fl', kind: 'standard', params: merged })
  assert.ok(check.errors.some((e) => /window-frames/.test(e.message)))
})

test('videoVae stack requirement aligns stackRolesFor, buildRecommendedStacks, and Ideogram exception', () => {
  for (const page of ['imgedit', 'repaint']) {
    assert.ok(stackRolesFor(page, page === 'repaint' ? 'ref2va' : 'image').includes('videoVae'))
    const stacks = buildRecommendedStacks(page, page === 'repaint' ? 'ref2va' : 'image', {}, null)
    for (const stack of stacks) {
      assert.equal(stack.ready, false)
      assert.ok(stack.missingRoles.includes('videoVae'))
      assert.equal(stack.requiredCount, 4)
    }
  }
  assert.ok(!stackRolesFor('imgedit', 'ideogram4').includes('videoVae'))
  assert.ok(!stackRolesFor('image', 'image').includes('videoVae'))
})

test('every inference rule message and roleLabel has exact English translation (EN_DICT + dynamic rules)', async () => {
  for (const [key, zh] of Object.entries(INFERENCE_MESSAGES)) {
    const en = EN_DICT[zh]
    assert.ok(en && typeof en === 'string', 'missing EN_DICT entry for INFERENCE_MESSAGES.' + key + ': ' + zh)
    assert.ok(!/[\u4e00-\u9fff]/.test(en), 'English text still contains Chinese for ' + key + ': ' + en)
  }
  for (const [key, zh] of Object.entries(INFERENCE_ROLE_LABELS)) {
    const en = EN_DICT[zh]
    assert.ok(en && typeof en === 'string', 'missing roleLabel translation for ' + key + ': ' + zh)
  }

  // No message or label may contain the ' ‖ ' composite separator.
  for (const v of [...Object.values(INFERENCE_MESSAGES), ...Object.values(INFERENCE_ROLE_LABELS)]) {
    assert.ok(!v.includes('‖'), 'message/label contains composite separator: ' + v)
  }

  // End-to-end translation through the REAL production runtime translateString (EN mode).
  const runtime = await loadRuntimeInLang('en')
  const check = checkInferenceRules({
    pageId: 'fl', kind: 'standard',
    params: { spectral: 'on', sampler: 'res_2s', guidance: 'zero-star', slg: '7', cfg: '4' },
  })
  assert.ok(check.errors.length >= 2)
  // Include spectralSampler specifically (its own text contains '；' internally).
  const samplerMsg = INFERENCE_MESSAGES.spectralSampler
  const composed = '推理参数组合不被引擎支持：' + check.errors.map((e) => e.roleLabel + '：' + e.message).concat(['采样方式：' + samplerMsg]).join(' ‖ ')
  const translated = runtime.translateString(composed, false)
  assert.ok(!/[\u4e00-\u9fff]/.test(translated), 'composed job error leaked Chinese: ' + translated)
  assert.ok(!/[；]/.test(translated), 'composed job error kept Chinese semicolon: ' + translated)
  assert.ok(!translated.includes(' ‖ '))

  // Toast with timestamp prefix: entry.js run() translates error.message before prefixing timestamp.
  const quantMsg = 'quant 类型不支持：dit=foo（可选：bf16, int8）'
  const toastBody = '14:22:33 · ' + runtime.translateString(quantMsg, false)
  assert.ok(!/[\u4e00-\u9fff]/.test(toastBody), 'quant toast leaked Chinese or partial replacement: ' + toastBody)
  assert.ok(toastBody.includes('Unsupported --quant type'), 'quant message not translated via rule: ' + toastBody)

  // Modal issueRows line for branch-incompatible LoRA: '✕ LoRA：<body>' must translate whole line cleanly.
  const issueRow = '✕ LoRA：LoHa 权重不支持 branch（kernel 分支限制）；请改用 fold（需 INT8/BF16 主模型）或先用 tela quantize --lora 烘焙'
  const issueEn = runtime.translateString(issueRow, false)
  assert.ok(!/[\u4e00-\u9fff]/.test(issueEn), 'issueRow leaked Chinese: ' + issueEn)
  assert.ok(!issueEn.includes('：'), 'issueRow kept Chinese colon: ' + issueEn)
  assert.ok(issueEn.startsWith('✕ '), issueEn)
  assert.ok(issueEn.includes('cannot use branch'), issueEn)
})
