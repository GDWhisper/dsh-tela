import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isBareAssetSpec,
  parseRelayVsrMetaFactor,
  hasSpatialResidualTensorKeys,
  validateUpscaleModifiers,
  buildUpscalerSpec,
  validateLatentConfig,
  buildLatentUpscalerSpec,
} from '../src/server/upscale-rules.js'

test('isBareAssetSpec allows colon modifiers but rejects paths and drive letters', () => {
  assert.equal(isBareAssetSpec('seedvr2_3b_int8_convrot.safetensors:x2:vae=seedvr2_ema_vae_fp16.safetensors:color-fix=lab', true), true)
  assert.equal(isBareAssetSpec('relayvsr_x2.safetensors:x2:quant=bf16:detail=0.8:interval=10', true), true)
  assert.equal(isBareAssetSpec('none:denoise=0.3:steps=2', true), true)
  assert.equal(isBareAssetSpec('C:\\models\\seedvr2.safetensors:x2', true), false)
  assert.equal(isBareAssetSpec('sub/seedvr2.safetensors:x2', true), false)
  assert.equal(isBareAssetSpec('seedvr2.safetensors:x2:vae=C:evil.safetensors', true), false)
  assert.equal(isBareAssetSpec('../seedvr2.safetensors', true), false)
  assert.equal(isBareAssetSpec('seedvr2.safetensors:x2', false), false)
})

test('parseRelayVsrMetaFactor reads JSON string and object metadata', () => {
  assert.equal(parseRelayVsrMetaFactor({ config: '{"upscale_factor": 2}' }), 2)
  assert.equal(parseRelayVsrMetaFactor({ config: { upscale_factor: 4 } }), 4)
  assert.equal(parseRelayVsrMetaFactor({ config: '{"upscale_factor": 2.5}' }), 0)
  assert.equal(parseRelayVsrMetaFactor({ config: 'not-json' }), 0)
  assert.equal(parseRelayVsrMetaFactor(null), 0)
})

test('validateUpscaleModifiers enforces RelayVSR factor match and quant rules', () => {
  const mismatch = validateUpscaleModifiers('relayvsr', { scale: 4 }, { ditFactor: 2, vaeFactor: 2 })
  assert.equal(mismatch.ok, false)
  assert.match(mismatch.errors[0], /不一致/)

  const crossMeta = validateUpscaleModifiers('relayvsr', { scale: 2 }, { ditFactor: 2, vaeFactor: 4 })
  assert.equal(crossMeta.ok, false)
  assert.match(crossMeta.errors[0], /不一致/)

  const badInt8 = validateUpscaleModifiers('relayvsr', { scale: 2, quant: 'bf16' }, { ditFactor: 2, isPreQuantInt8: true })
  assert.equal(badInt8.ok, false)
  assert.match(badInt8.errors[0], /INT8/)

  const ok = validateUpscaleModifiers('relayvsr', { scale: 2, quant: 'auto', detail: 0.75, interval: 12 }, { ditFactor: 2, vaeFactor: 2 })
  assert.equal(ok.ok, true)
  assert.equal(ok.scale, 2)
  assert.deepEqual(ok.normalized, { detail: 0.75, interval: 12 })

  const badRange = validateUpscaleModifiers('relayvsr', { scale: 3, detail: 1.5, interval: 0 }, {})
  assert.equal(badRange.ok, false)
  assert.equal(badRange.errors.length, 3)
})

test('validateUpscaleModifiers enforces SeedVR2 modifier constraints', () => {
  const ok = validateUpscaleModifiers('seedvr2', {
    scale: 1.5,
    quant: 'bf16',
    colorFix: 'wavelet',
    batch: 9,
    overlap: 2,
    tile: 512,
    tileOverlap: 64,
    noise: 1.2,
    seed: 42,
  })
  assert.equal(ok.ok, true)
  assert.equal(ok.scale, 1.5)

  const bad = validateUpscaleModifiers('seedvr2', {
    scale: 10,
    colorFix: 'sepia',
    batch: 4,
    overlap: -1,
    tile: 48,
    tileOverlap: 12,
    noise: 3,
    seed: -5,
  })
  assert.equal(bad.ok, false)
  assert.equal(bad.errors.length, 8)

  const noneAlias = validateUpscaleModifiers('seedvr2', { colorFix: 'none' })
  assert.equal(noneAlias.ok, true)
  assert.equal(noneAlias.normalized.colorFix, 'off')
})

test('buildUpscalerSpec serializes bare HTTP and CLI specs properly', () => {
  const bareSpec = buildUpscalerSpec({
    file: 'M:\\models\\upscale_models\\seedvr2_7b_sharp_fp16.safetensors',
    vaeFile: 'M:\\models\\vae\\seedvr2_ema_vae_fp16.safetensors',
    family: 'seedvr2',
    scale: 2,
    modifiers: { quant: 'bf16', colorFix: 'wavelet', batch: 5, tile: 512, tileOverlap: 64, noise: 0.8, seed: 7 },
    bare: true,
  })
  assert.equal(
    bareSpec,
    'seedvr2_7b_sharp_fp16.safetensors:x2:vae=seedvr2_ema_vae_fp16.safetensors:quant=bf16:color-fix=wavelet:batch=5:tile=512:tile-overlap=64:noise=0.8:seed=7',
  )

  const relaySpec = buildUpscalerSpec({
    file: 'relayvsr_x4_lightx2v_int8_convrot.safetensors',
    vaeFile: 'relayvsr_flash_vae_x4_fp16.safetensors',
    family: 'relayvsr',
    scale: 4,
    modifiers: { detail: 0.9, interval: 15 },
    bare: true,
  })
  assert.equal(
    relaySpec,
    'relayvsr_x4_lightx2v_int8_convrot.safetensors:x4:vae=relayvsr_flash_vae_x4_fp16.safetensors:detail=0.9:interval=15',
  )
})

test('hasSpatialResidualTensorKeys detects TaoMate-RefVSR keys', () => {
  assert.equal(hasSpatialResidualTensorKeys(['foo.weight', 'spatial_residual.depthwise.weight']), true)
  assert.equal(hasSpatialResidualTensorKeys(['blocks.0.attn.weight']), false)
})

test('validateLatentConfig enforces all 5 mode rules and conflict matrix', () => {
  const taomateSplit = validateLatentConfig({
    mode: 'split',
    hasSpatialResidual: true,
    file: 'upsampler.safetensors',
    split: { s1: 4, s2: 2 },
    totalSteps: 6,
  })
  assert.equal(taomateSplit.ok, false)
  assert.equal(taomateSplit.errors.filter((e) => /S1\+S2/.test(e)).length, 1, 'should not emit duplicate S1+S2 errors')

  const taomateUpscaleOnly = validateLatentConfig({
    mode: 'upscale_only',
    hasSpatialResidual: true,
    file: 'upsampler.safetensors',
  })
  assert.equal(taomateUpscaleOnly.ok, false)
  assert.match(taomateUpscaleOnly.errors[0], /refvsr/)

  const refvsrBadSteps = validateLatentConfig({
    mode: 'refvsr',
    hasSpatialResidual: true,
    file: 'upsampler.safetensors',
    steps: 4,
    denoise: 0.5,
  })
  assert.equal(refvsrBadSteps.ok, false)
  assert.match(refvsrBadSteps.errors[0], /1 或 2/)

  const upscaleOnlyDwd = validateLatentConfig({
    mode: 'upscale_only',
    file: 'latent_upscaler.safetensors',
    hasDwd: true,
  })
  assert.equal(upscaleOnlyDwd.ok, false)
  assert.match(upscaleOnlyDwd.errors[0], /DWD/)

  const upscaleOnlyCn = validateLatentConfig({
    mode: 'upscale_only',
    file: 'latent_upscaler.safetensors',
    hasControlnet: true,
  })
  assert.equal(upscaleOnlyCn.ok, true)

  const refineCn = validateLatentConfig({
    mode: 'refine',
    file: 'latent_upscaler.safetensors',
    denoise: 0.4,
    hasControlnet: true,
  })
  assert.equal(refineCn.ok, false)
  assert.match(refineCn.errors[0], /ControlNet/)

  const refineWindowOk = validateLatentConfig({
    mode: 'refine',
    file: 'latent_upscaler.safetensors',
    denoise: 0.4,
    steps: 2,
    hasWindowFrames: true,
  })
  assert.equal(refineWindowOk.ok, true)

  const splitWindowBad = validateLatentConfig({
    mode: 'split',
    file: 'latent_upscaler.safetensors',
    split: { s1: 4, s2: 2 },
    totalSteps: 6,
    hasWindowFrames: true,
  })
  assert.equal(splitWindowBad.ok, false)
  assert.match(splitWindowBad.errors[0], /窗口化/)

  const sameSizeOk = validateLatentConfig({
    mode: 'same_size',
    denoise: 0.35,
    steps: 2,
    hasWindowFrames: true,
  })
  assert.equal(sameSizeOk.ok, true)

  const sameSizeWithSize = validateLatentConfig({
    mode: 'same_size',
    denoise: 0.35,
    size: '1472x2624',
  })
  assert.equal(sameSizeWithSize.ok, false)
})

test('buildLatentUpscalerSpec emits exact upstream syntax for all modes', () => {
  assert.equal(
    buildLatentUpscalerSpec({ mode: 'split', fileId: 'u.safetensors', split: { s1: 4, s2: 2 }, size: '1472x2624' }),
    'u.safetensors:4+2:size=1472x2624',
  )
  assert.equal(
    buildLatentUpscalerSpec({ mode: 'upscale_only', fileId: 'u.safetensors', scale: 2 }),
    'u.safetensors:x2',
  )
  assert.equal(
    buildLatentUpscalerSpec({ mode: 'refine', fileId: 'u.safetensors', denoise: 0.45, steps: 2, sampler: 'euler', size: '1472x2624', sparkWarmup: 0.2 }),
    'u.safetensors:denoise=0.45:steps=2:sampler=euler:size=1472x2624:spark-warmup=0.2',
  )
  assert.equal(
    buildLatentUpscalerSpec({ mode: 'same_size', denoise: 0.3, steps: 2 }),
    'none:denoise=0.3:steps=2',
  )
  assert.equal(
    buildLatentUpscalerSpec({ mode: 'refvsr', fileId: 'upsampler.safetensors', scale: 2, denoise: 0.5, steps: 1 }),
    'upsampler.safetensors:x2:denoise=0.5:steps=1',
  )
})
