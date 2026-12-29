import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_ENGINE_OPTIONS,
  validatePort,
  validateIdleMinutes,
  tokenizeExtraArgs,
  parseExtraArgs,
  normalizeEngineOptions,
  validateEngineOptions,
  buildEngineServeArgs,
  buildEngineRenderArgs,
  engineLaunchSignature,
  QUANT_PART_TYPES,
  QUANT_GPU_MESSAGES,
  parseComputeCapSm,
  formatComputeCapSm,
  validateQuantSpec,
  quantHardwareIssuesForMap,
  assertQuantMapForGpu,
  engineQuantWarnings,
} from '../engine-settings.js'
import { EN_DICT } from '../src/client/i18n/en-dict.js'
import { createDynamicRules } from '../src/client/i18n/dynamic-rules.js'

test('validatePort accepts valid ports and rejects out-of-range or non-integers', () => {
  assert.equal(validatePort('', 8765), 8765)
  assert.equal(validatePort(undefined, 8765), 8765)
  assert.equal(validatePort('8765'), 8765)
  assert.equal(validatePort(1024), 1024)
  assert.equal(validatePort(65535), 65535)
  assert.throws(() => validatePort('80'), /1024/)
  assert.throws(() => validatePort('70000'), /1024/)
  assert.throws(() => validatePort('8765.5'), /整数/)
  assert.throws(() => validatePort('abc'), /整数/)
})

test('validateIdleMinutes allows 0..1440 including 0 to disable', () => {
  assert.equal(validateIdleMinutes('', '闲置释放', 10), 10)
  assert.equal(validateIdleMinutes('0', '闲置释放', 10), 0)
  assert.equal(validateIdleMinutes(1440, '闲置停止', 60), 1440)
  assert.throws(() => validateIdleMinutes('-1', '闲置释放', 10))
  assert.throws(() => validateIdleMinutes('1441', '闲置释放', 10))
  assert.throws(() => validateIdleMinutes('1.5', '闲置释放', 10))
})

test('tokenizeExtraArgs splits quotes and newlines without shell evaluation', () => {
  assert.deepEqual(tokenizeExtraArgs(''), [])
  assert.deepEqual(
    tokenizeExtraArgs('--preview off\n--guidance "zero-star:zero-init" --offline'),
    ['--preview', 'off', '--guidance', 'zero-star:zero-init', '--offline'],
  )
  assert.deepEqual(
    tokenizeExtraArgs("--slg '7,8:scale=2.0'"),
    ['--slg', '7,8:scale=2.0'],
  )
  assert.throws(() => tokenizeExtraArgs('--preview "unclosed'), /引号/)
})

test('parseExtraArgs enforces allowlist, blocks managed flags, and reports conflicts', () => {
  const ok = parseExtraArgs('--preview=off --offline --step-cache liteca', DEFAULT_ENGINE_OPTIONS, { vramBudget: 'auto', gpuLimit: 100 })
  assert.deepEqual(ok.tokens, ['--preview', 'off', '--offline', '--step-cache', 'liteca'])
  assert.deepEqual(ok.warnings, [])

  for (const blocked of ['--preset x.txt', '--listen 0.0.0.0:9999', '--port 9999', '--models C:\\m', '--api-key secret', '--checkpoint a.safetensors', '-o out.mp4']) {
    assert.throws(() => parseExtraArgs(blocked), /托管/)
  }
  assert.throws(() => parseExtraArgs('--evil-flag 1'), /不支持/)
  assert.throws(() => parseExtraArgs('--offline=true'), /不接受值/)
  assert.throws(() => parseExtraArgs('--offline true'), /不接受值/)
  assert.throws(() => parseExtraArgs('--spectral'), /缺少取值/)
  assert.throws(() => parseExtraArgs('--quant badvalue'), /--quant/)
  assert.throws(() => parseExtraArgs('--preview ok\x00bad'), /控制字符/)

  const conflict = parseExtraArgs(
    '--vram-budget 12gb --gpu-limit=60% --crf 20 --quant text=int8 --quant=dit=w4a8',
    { ...DEFAULT_ENGINE_OPTIONS, crf: '16', quantDit: 'int8' },
    { vramBudget: '16gb', gpuLimit: 80 },
  )
  assert.equal(conflict.warnings.length, 5)
})

test('validateEngineOptions validates structured options and merges defaults cleanly', () => {
  const { options, warnings } = validateEngineOptions({
    ramBudget: '16GB',
    qkvChunk: '1024',
    preloadCodecs: 'on',
    refinerResidency: 'host',
    cudaGraph: 'auto',
    strictFastpath: 'off',
    swigluQuant: 'on',
    sparkReblockReuse: 'on',
    quantText: 'int8',
    quantDit: 'w4a8',
    quantAttn: 'fp8',
    quantVaeVideoDec: 'fp16',
    videoCodec: 'h264_nvenc',
    crf: '18',
    pixFmt: 'yuv420p',
    videoPreset: 'p4',
    metadata: 'embed',
    imageOutputFormat: 'WEBP',
    extraArgs: '--preview off',
  })
  assert.equal(options.ramBudget, '16gb')
  assert.equal(options.imageOutputFormat, 'webp')
  assert.deepEqual(warnings, [])

  assert.throws(() => validateEngineOptions(null), /对象/)
  assert.throws(() => validateEngineOptions('bad'), /对象/)
  assert.throws(() => validateEngineOptions([]), /对象/)
  assert.throws(() => validateEngineOptions({ extraArgs: ['--preview', 'off'] }), /字符串/)
  assert.throws(() => validateEngineOptions({ ramBudget: '16' }), /内存上限/)
  assert.throws(() => validateEngineOptions({ qkvChunk: '0' }), /QKV/)
  assert.throws(() => validateEngineOptions({ crf: '60' }), /CRF/)
  assert.throws(() => validateEngineOptions({ videoPreset: 'fast;rm' }), /编码预设/)
  assert.throws(() => validateEngineOptions({ imageOutputFormat: 'bmp' }), /图片默认输出格式/)
  assert.throws(() => validateEngineOptions({ cudaGraph: 'invalid' }), /CUDA Graph/)

  const merged = validateEngineOptions({ crf: '' }, { ...DEFAULT_ENGINE_OPTIONS, crf: '18', ramBudget: '16gb' })
  assert.equal(merged.options.crf, '')
  assert.equal(merged.options.ramBudget, '16gb')
})

test('buildEngineServeArgs and buildEngineRenderArgs emit expected argv arrays', () => {
  const opts = normalizeEngineOptions({
    quantText: 'int8',
    quantDit: 'w4a8',
    quantAttn: 'fp8',
    quantVaeVideoDec: 'fp16',
    ramBudget: '16gb',
    qkvChunk: 'auto',
    preloadCodecs: 'on',
    refinerResidency: 'host',
    cudaGraph: 'on',
    strictFastpath: 'on',
    swigluQuant: 'off',
    sparkReblockReuse: 'on',
    videoCodec: 'h264_nvenc',
    crf: '18',
    pixFmt: 'yuv420p',
    videoPreset: 'p4',
    metadata: 'sidecar',
    extraArgs: '--spectral speed --offline',
  })
  // quantText and quantVaeVideoDec are emitted directly in index.js buildServeArgs
  const serveArgs = buildEngineServeArgs(opts, { vramBudget: '12gb', gpuLimit: 80 })
  assert.deepEqual(serveArgs, [
    '--quant', 'dit=w4a8',
    '--quant', 'attn=fp8',
    '--ram-budget', '16gb',
    '--qkv-chunk', 'auto',
    '--preload-codecs', 'on',
    '--refiner-residency', 'host',
    '--cuda-graph', 'on',
    '--strict-fastpath', 'on',
    '--swiglu-quant', 'off',
    '--spark-reblock-reuse', 'on',
    '--video-codec', 'h264_nvenc',
    '--crf', '18',
    '--pix-fmt', 'yuv420p',
    '--video-preset', 'p4',
    '--spectral', 'speed',
    '--offline',
  ])
  assert.ok(!serveArgs.includes('--metadata'), 'metadata must not be sent to tela serve')

  const renderArgs = buildEngineRenderArgs(opts, { vramBudget: '12gb', gpuLimit: 80 })
  assert.deepEqual(renderArgs, [
    '--vram-budget', '12gb',
    '--gpu-limit', '80%',
    '--ram-budget', '16gb',
    '--qkv-chunk', 'auto',
    '--preload-codecs', 'on',
    '--cuda-graph', 'on',
    '--strict-fastpath', 'on',
    '--swiglu-quant', 'off',
    '--spark-reblock-reuse', 'on',
    '--video-codec', 'h264_nvenc',
    '--crf', '18',
    '--pix-fmt', 'yuv420p',
    '--video-preset', 'p4',
    '--metadata', 'sidecar',
  ])

  assert.deepEqual(buildEngineRenderArgs(DEFAULT_ENGINE_OPTIONS, { vramBudget: 'auto', gpuLimit: 100 }), [])
  assert.deepEqual(
    buildEngineServeArgs({ ...DEFAULT_ENGINE_OPTIONS, extraArgs: '--evil-flag 1' }, {}),
    [],
  )
})

test('engineLaunchSignature ignores imageOutputFormat and metadata (standalone-only) and tracks launch-affecting fields', () => {
  const s1 = engineLaunchSignature({ vramBudget: 'auto', gpuLimit: 100 }, { ...DEFAULT_ENGINE_OPTIONS, imageOutputFormat: 'png' })
  const s2 = engineLaunchSignature({ vramBudget: 'auto', gpuLimit: 100 }, { ...DEFAULT_ENGINE_OPTIONS, imageOutputFormat: 'webp' })
  const s3 = engineLaunchSignature({ vramBudget: '16gb', gpuLimit: 100 }, { ...DEFAULT_ENGINE_OPTIONS, imageOutputFormat: 'png' })
  const s4 = engineLaunchSignature({ vramBudget: 'auto', gpuLimit: 100 }, { ...DEFAULT_ENGINE_OPTIONS, crf: '20' })
  const sMeta = engineLaunchSignature({ vramBudget: 'auto', gpuLimit: 100 }, { ...DEFAULT_ENGINE_OPTIONS, metadata: 'embed' })
  assert.equal(s1, s2)
  assert.equal(s1, sMeta, 'metadata only affects standalone render, not serve launch signature')
  assert.notEqual(s1, s3)
  assert.notEqual(s1, s4)
})

test('--quant part/type enum validation matches upstream apply_quant and apply_h3_quant', () => {
  for (const [part, types] of Object.entries(QUANT_PART_TYPES)) {
    for (const type of types) {
      assert.deepEqual(validateQuantSpec(part + '=' + type.toUpperCase()), { part, type })
    }
  }
  for (const bad of [
    'dit=int4', 'dit=int8:bf16', 'dit=fp8', 'attn=w4a8', 'attn-dense=auto', 'attn-sparse=f16',
    'text=fp8', 'text=w4a4', 'vae-video-enc=int4', 'vae-video-dec=bf16', 'foo=bar',
    'dit=int8=extra', '=int8', 'dit=', 'd i t=int8',
  ]) {
    assert.throws(() => validateQuantSpec(bad), /quant/i, 'expected enum rejection for ' + bad)
  }
  assert.throws(() => parseExtraArgs('--quant dit=int4'), /quant 类型不支持/)
  assert.throws(() => parseExtraArgs('--quant bogus=1'), /quant 分区不支持/)
  assert.throws(() => parseExtraArgs('--quant dit=int8=foo'), /--quant 参数格式/)
})

test('GPU quant hardware gate matches exact compute capability rules (cc<90 int4, cc120/121 fp4/nvfp4)', () => {
  assert.equal(parseComputeCapSm('12.0'), 120)
  assert.equal(parseComputeCapSm({ computeCap: '8.9' }), 89)
  assert.equal(parseComputeCapSm({ computeCap: '9.0' }), 90)
  assert.equal(parseComputeCapSm({ cc: 121 }), 121)
  assert.equal(parseComputeCapSm('unknown'), null)
  assert.equal(parseComputeCapSm(null), null)
  assert.equal(formatComputeCapSm(120), '12.0')

  // dit=w4a4 and vae-video-dec=int4: allowed below sm_90 (Ada sm_89 included), blocked at >=90.
  for (const cap of ['7.5', '8.6', '8.9']) {
    assert.doesNotThrow(() => validateEngineOptions({ quantDit: 'w4a4', quantVaeVideoDec: 'int4' }, DEFAULT_ENGINE_OPTIONS, {}, { computeCap: cap }))
  }
  for (const cap of ['9.0', '12.0', '12.1']) {
    assert.throws(() => validateEngineOptions({ quantDit: 'w4a4' }, DEFAULT_ENGINE_OPTIONS, {}, { computeCap: cap }), /dit=w4a4/)
    assert.throws(() => validateEngineOptions({ quantVaeVideoDec: 'int4' }, DEFAULT_ENGINE_OPTIONS, {}, { computeCap: cap }), /vae-video-dec=int4/)
  }

  // nvfp4 / nvfp4a8 / fp4 require sm_120 or sm_121 strictly (not sm_100/110, not Ada sm_89, not Hopper sm_90).
  for (const cap of ['8.9', '9.0', '10.0', '11.0', '12.2']) {
    for (const patch of [{ quantDit: 'nvfp4' }, { quantDit: 'nvfp4a8' }, { quantText: 'nvfp4' }, { quantText: 'nvfp4a8' }, { quantAttn: 'fp4' }, { quantAttnDense: 'fp4' }, { quantAttnSparse: 'fp4' }]) {
      assert.throws(() => validateEngineOptions(patch, DEFAULT_ENGINE_OPTIONS, {}, { computeCap: cap }), /Blackwell/, JSON.stringify({ cap, patch }))
    }
  }
  for (const cap of ['12.0', '12.1']) {
    assert.doesNotThrow(() => validateEngineOptions({ quantDit: 'nvfp4', quantText: 'nvfp4a8', quantAttn: 'fp4', quantAttnDense: 'fp4', quantAttnSparse: 'fp4' }, DEFAULT_ENGINE_OPTIONS, {}, { computeCap: cap }))
  }

  // fp8 requires sm_89+ (allowed on Ada 8.9, blocked on Ampere 8.6).
  assert.doesNotThrow(() => validateEngineOptions({ quantAttn: 'fp8' }, DEFAULT_ENGINE_OPTIONS, {}, { computeCap: '8.9' }))
  assert.throws(() => validateEngineOptions({ quantAttn: 'fp8' }, DEFAULT_ENGINE_OPTIONS, {}, { computeCap: '8.6' }), /attn=fp8/)

  // Unknown GPU compute capability never blocks enum-valid hardware choices, but still enforces enum syntax.
  assert.doesNotThrow(() => validateEngineOptions({ quantDit: 'w4a4', quantVaeVideoDec: 'int4', quantAttn: 'fp4' }, DEFAULT_ENGINE_OPTIONS, {}))
  assert.doesNotThrow(() => validateEngineOptions({ quantDit: 'nvfp4' }, DEFAULT_ENGINE_OPTIONS, {}, { computeCap: '' }))
  assert.throws(() => validateEngineOptions({ extraArgs: '--quant dit=bogus' }, DEFAULT_ENGINE_OPTIONS, {}, null), /quant 类型/)

  // extraArgs --quant hardware bypass is blocked when GPU is known.
  assert.throws(() => parseExtraArgs('--quant dit=w4a4', {}, {}, { computeCap: '12.0' }), /dit=w4a4/)
  assert.throws(() => parseExtraArgs('--quant vae-video-dec=int4', {}, {}, { computeCap: '9.0' }), /vae-video-dec=int4/)
  assert.throws(() => parseExtraArgs('--quant text=nvfp4', {}, {}, { computeCap: '8.9' }), /text=nvfp4/)
  assert.doesNotThrow(() => parseExtraArgs('--quant vae-video-dec=int4', {}, {}, { computeCap: '8.9' }))

  assert.deepEqual(engineQuantWarnings({ quantDit: 'nvfp4' }, { computeCap: '12.0' }), [])
  assert.ok(engineQuantWarnings({ quantDit: 'nvfp4' }, { computeCap: '8.9' }).length === 1)
  assert.ok(engineQuantWarnings({ extraArgs: '--quant dit=w4a4' }, { computeCap: '12.0' }).length === 1)
  assert.deepEqual(quantHardwareIssuesForMap({ dit: 'w4a4' }, { computeCap: '8.9' }), [])
  assert.throws(() => assertQuantMapForGpu({ 'vae-video-dec': 'int4' }, { computeCap: '12.0' }), /vae-video-dec=int4/)
})

test('GPU quant enum and hardware messages translate cleanly to English', () => {
  for (const [key, zh] of Object.entries(QUANT_GPU_MESSAGES)) {
    const en = EN_DICT[zh]
    assert.ok(en, 'missing EN_DICT for QUANT_GPU_MESSAGES.' + key)
    assert.ok(!/[\u4e00-\u9fff]/.test(en), 'Chinese leaked in translation of ' + key + ': ' + en)
  }
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const phraseRe = new RegExp(
    Object.keys(EN_DICT).filter((k) => k.length >= 2).sort((a, b) => b.length - a.length).map(escapeRe).join('|'),
    'g',
  )
  const translateFull = (input) => {
    if (EN_DICT[input]) return EN_DICT[input]
    for (const [pat, rep] of rules) { const m = pat.exec(input); if (m) return rep(m) }
    return input.replace(phraseRe, (m) => EN_DICT[m])
  }
  const rules = createDynamicRules((text) => translateFull(text))
  const sampleErrors = []
  for (const raw of ['badformat', 'nope=1', 'dit=int4']) {
    try { validateQuantSpec(raw) } catch (e) { sampleErrors.push(e.message) }
  }
  sampleErrors.push(QUANT_GPU_MESSAGES.ditW4a4 + ' ' + QUANT_GPU_MESSAGES.vaeAutoHint)
  for (const msg of sampleErrors) {
    const en = translateFull(msg)
    assert.ok(!/[\u4e00-\u9fff]/.test(en), 'untranslated quant message: ' + en)
  }
})
