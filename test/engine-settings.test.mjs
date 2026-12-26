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
} from '../engine-settings.js'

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
    '--vram-budget 12gb --gpu-limit=60% --crf 20 --quant text=int8 --quant=dit=int4',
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
    '--metadata', 'sidecar',
    '--spectral', 'speed',
    '--offline',
  ])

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

test('engineLaunchSignature ignores imageOutputFormat and tracks launch-affecting fields', () => {
  const s1 = engineLaunchSignature({ vramBudget: 'auto', gpuLimit: 100 }, { ...DEFAULT_ENGINE_OPTIONS, imageOutputFormat: 'png' })
  const s2 = engineLaunchSignature({ vramBudget: 'auto', gpuLimit: 100 }, { ...DEFAULT_ENGINE_OPTIONS, imageOutputFormat: 'webp' })
  const s3 = engineLaunchSignature({ vramBudget: '16gb', gpuLimit: 100 }, { ...DEFAULT_ENGINE_OPTIONS, imageOutputFormat: 'png' })
  const s4 = engineLaunchSignature({ vramBudget: 'auto', gpuLimit: 100 }, { ...DEFAULT_ENGINE_OPTIONS, crf: '20' })
  assert.equal(s1, s2)
  assert.notEqual(s1, s3)
  assert.notEqual(s1, s4)
})
