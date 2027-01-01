import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parseComputeCap,
  classifyGpuProfile,
  detectPrecisionTier,
  isUnsupportedComfyImageNvfp4,
  checkpointMatchesPage,
  scoreCandidateForContext,
  buildRecommendedStacks,
  isFlux2SmallVae,
  suggestCompanionsForCheckpoint,
  analyzeVersionCompatibility,
  rankCandidatesForPage,
} from '../model-recipes.js'

const SAMPLE_CANDIDATES = {
  checkpoint: [
    { name: 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', path: 'D:/m/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors', bytes: 21e9 },
    { name: 'minimax-h3-fl2va-int4.safetensors', path: 'D:/m/diffusion_models/minimax-h3-fl2va-int4.safetensors', bytes: 11.8e9 },
    { name: 'minimax-h3-fl2va-nvfp4.safetensors', path: 'D:/m/diffusion_models/minimax-h3-fl2va-nvfp4.safetensors', bytes: 12.8e9 },
    { name: 'minimax_h3_ref2va_pruned_int8_convrot.safetensors', path: 'D:/m/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors', bytes: 21e9 },
    { name: 'minimax_h3_image_pruned_int8_convrot.safetensors', path: 'D:/m/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors', bytes: 21e9 },
    { name: 'minimax_h3_image_pruned_nvfp4.safetensors', path: 'D:/m/diffusion_models/minimax_h3_image_pruned_nvfp4.safetensors', bytes: 12e9 },
    { name: 'minimax-h3-image-nvfp4.safetensors', path: 'D:/m/diffusion_models/minimax-h3-image-nvfp4.safetensors', bytes: 12.8e9 },
  ],
  textEncoder: [
    { name: 'qwen3vl_32b_minimax_h3_int8_convrot.safetensors', path: 'D:/m/text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors', bytes: 27.1e9 },
    { name: 'qwen3vl_32b_minimax_h3_int4.safetensors', path: 'D:/m/text_encoders/qwen3vl_32b_minimax_h3_int4.safetensors', bytes: 14.7e9 },
    { name: 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors', path: 'D:/m/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors', bytes: 15.7e9 },
    { name: 'qwen3vl_8b_int8_convrot.safetensors', path: 'D:/m/text_encoders/qwen3vl_8b_int8_convrot.safetensors', bytes: 8.8e9 },
  ],
  videoVae: [
    { name: 'minimax_h3_video_vae_fp16.safetensors', path: 'D:/m/vae/minimax_h3_video_vae_fp16.safetensors', bytes: 5.2e9 },
    { name: 'minimax_h3_video_vae_int8_convrot.safetensors', path: 'D:/m/vae/minimax_h3_video_vae_int8_convrot.safetensors', bytes: 2.8e9 },
  ],
  audioVae: [
    { name: 'minimax_h3_audio_vae_fp32.safetensors', path: 'D:/m/vae/minimax_h3_audio_vae_fp32.safetensors', bytes: 605e6 },
  ],
  imageVae: [
    { name: 'minimax_h3_image_vae_fp16.safetensors', path: 'D:/m/vae/minimax_h3_image_vae_fp16.safetensors', bytes: 1.1e9 },
    { name: 'ostris_h3_image_vae_fp16.safetensors', path: 'D:/m/vae/ostris_h3_image_vae_fp16.safetensors', bytes: 1.1e9 },
  ],
  lora: [
    { name: 'pika_h3_flex_fl2va_v1_bf16.safetensors', path: 'D:/m/loras/pika_h3_flex_fl2va_v1_bf16.safetensors', bytes: 500e6 },
    { name: 'pika_h3_flex_ref2va_v1_bf16.safetensors', path: 'D:/m/loras/pika_h3_flex_ref2va_v1_bf16.safetensors', bytes: 500e6 },
  ],
  upscaler: [
    { name: 'relayvsr_x2_lightx2v_int8_convrot.safetensors', path: 'D:/m/upscale_models/relayvsr_x2_lightx2v_int8_convrot.safetensors', bytes: 1e9 },
    { name: 'seedvr2_3b_int8_convrot.safetensors', path: 'D:/m/upscale_models/seedvr2_3b_int8_convrot.safetensors', bytes: 3e9 },
  ],
  upscalerVae: [
    { name: 'relayvsr_flash_vae_x2_fp32.safetensors', path: 'D:/m/vae/relayvsr_flash_vae_x2_fp32.safetensors', bytes: 500e6 },
    { name: 'seedvr2_ema_vae_fp16.safetensors', path: 'D:/m/vae/seedvr2_ema_vae_fp16.safetensors', bytes: 500e6 },
  ],
}

test('classifyGpuProfile distinguishes Ada/Ampere/Blackwell and VRAM tiers', () => {
  assert.deepEqual(parseComputeCap('12.0'), { major: 12, minor: 0, sm: 120, text: '12.0' })
  assert.equal(parseComputeCap('bad'), null)

  const rtx4090 = classifyGpuProfile({ gpuName: 'NVIDIA GeForce RTX 4090', vramTotalMB: 24564, computeCap: '8.9' })
  assert.equal(rtx4090.arch, 'ada')
  assert.equal(rtx4090.supportsNvfp4, false)
  assert.equal(rtx4090.recommendedTier, 'int8')

  const rtx4060ti = classifyGpuProfile({ gpuName: 'NVIDIA GeForce RTX 4060 Ti', vramTotalMB: 16380, computeCap: '8.9' })
  assert.equal(rtx4060ti.supportsNvfp4, false)
  assert.equal(rtx4060ti.recommendedTier, 'int4')

  const rtx5070ti = classifyGpuProfile({ gpuName: 'NVIDIA GeForce RTX 5070 Ti', vramTotalMB: 16303, computeCap: '12.0' })
  assert.equal(rtx5070ti.arch, 'blackwell')
  assert.equal(rtx5070ti.supportsNvfp4, true)
  assert.equal(rtx5070ti.recommendedTier, 'nvfp4')

  const rtx5090 = classifyGpuProfile({ gpuName: 'NVIDIA GeForce RTX 5090', vramTotalMB: 32607, computeCap: '12.0' })
  assert.equal(rtx5090.supportsNvfp4, true)
  assert.equal(rtx5090.recommendedTier, 'int8')

  // Fallback name inference when computeCap is unavailable
  const fallback3090 = classifyGpuProfile({ gpuName: 'NVIDIA GeForce RTX 3090', vramTotalMB: 24576 })
  assert.equal(fallback3090.arch, 'ampere')
  assert.equal(fallback3090.supportsNvfp4, false)

  // RTX 5000 Ada Generation must NEVER be misclassified as Blackwell
  const rtx5000Ada = classifyGpuProfile({ gpuName: 'NVIDIA RTX 5000 Ada Generation', vramTotalMB: 32768 })
  assert.equal(rtx5000Ada.arch, 'ada')
  assert.equal(rtx5000Ada.supportsNvfp4, false)
  assert.equal(rtx5000Ada.recommendedTier, 'int8')

  // Datacenter Blackwell (sm_100) and GB10 / RTX PRO 6000
  const b200 = classifyGpuProfile({ gpuName: 'NVIDIA B200', vramTotalMB: 180000, computeCap: '10.0' })
  assert.equal(b200.supportsNvfp4, true)
  const gb10 = classifyGpuProfile({ gpuName: 'NVIDIA GB10', vramTotalMB: 128000, computeCap: '[N/A]' })
  assert.equal(gb10.supportsNvfp4, true)
  const unknownGpu = classifyGpuProfile(null)
  assert.equal(unknownGpu.supportsNvfp4, null)
  assert.equal(unknownGpu.recommendedTier, 'int8')
})

test('detectPrecisionTier and isUnsupportedComfyImageNvfp4 catch Comfy-Org H3-Image NVFP4', () => {
  assert.equal(detectPrecisionTier('minimax_h3_fl2va_pruned_int8_convrot.safetensors'), 'int8')
  assert.equal(detectPrecisionTier('minimax-h3-fl2va-int4.safetensors'), 'int4')
  assert.equal(detectPrecisionTier('minimax-h3-fl2va-w4a4.safetensors'), 'int4')
  assert.equal(detectPrecisionTier('qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors'), 'nvfp4')
  assert.equal(isUnsupportedComfyImageNvfp4('minimax_h3_image_pruned_nvfp4.safetensors'), true)
  assert.equal(isUnsupportedComfyImageNvfp4('minimax-h3-image-pruned-nvfp4.safetensors'), true)
  assert.equal(isUnsupportedComfyImageNvfp4('comfy_h3_image_nvfp4.safetensors'), true)
  assert.equal(isUnsupportedComfyImageNvfp4('minimax-h3-image-nvfp4.safetensors'), false)
  assert.equal(isUnsupportedComfyImageNvfp4('minimax_h3_image_nvfp4.safetensors'), false)
  assert.equal(isUnsupportedComfyImageNvfp4('sfumato_h3_image_nvfp4.safetensors'), false)
  assert.equal(isUnsupportedComfyImageNvfp4('minimax_h3_image_pruned_int8_convrot.safetensors'), false)
  assert.equal(checkpointMatchesPage('fl', 'minimax_h3_ref2va_pruned_int8_convrot.safetensors'), 'wrong')
  assert.equal(checkpointMatchesPage('repaint', 'minimax_h3_ref2va_pruned_int8_convrot.safetensors'), 'match')
})

test('buildRecommendedStacks matches GPU support and picks Ostris image VAE and int8 convrot video VAE', () => {
  const rtx4090 = classifyGpuProfile({ gpuName: 'RTX 4090', vramTotalMB: 24564, computeCap: '8.9' })
  const flStacks = buildRecommendedStacks('fl', 'pika', SAMPLE_CANDIDATES, rtx4090)
  assert.equal(flStacks.length, 3)
  const int8 = flStacks.find((s) => s.id === 'int8')
  const int4 = flStacks.find((s) => s.id === 'int4')
  const nvfp4 = flStacks.find((s) => s.id === 'nvfp4')
  assert.equal(int8.recommended, true)
  assert.equal(int8.ready, true)
  assert.match(int8.files.checkpoint, /fl2va_pruned_int8_convrot/)
  assert.match(int8.files.textEncoder, /int8_convrot/)
  assert.match(int8.files.videoVae, /video_vae_int8_convrot/)
  assert.equal(int8.loraApply, 'fold')
  assert.match(int8.recommendedLora.name, /pika_h3_flex_fl2va/)
  assert.equal(int4.ready, true)
  assert.equal(int4.loraApply, 'branch')
  assert.equal(nvfp4.supported, false)
  assert.equal(nvfp4.ready, false)

  const rtx5070ti = classifyGpuProfile({ gpuName: 'RTX 5070 Ti', vramTotalMB: 16303, computeCap: '12.0' })
  const imgStacks = buildRecommendedStacks('image', 'image', SAMPLE_CANDIDATES, rtx5070ti)
  const imgNvfp4 = imgStacks.find((s) => s.id === 'nvfp4')
  assert.equal(imgNvfp4.recommended, true)
  assert.equal(imgNvfp4.ready, true)
  // Must pick Sfumato calibrated file, never Comfy-Org pruned nvfp4
  assert.match(imgNvfp4.files.checkpoint, /minimax-h3-image-nvfp4\.safetensors$/)
  assert.match(imgNvfp4.files.imageVae, /ostris_h3_image_vae_fp16/)

  // imgedit requires videoVae for readiness
  const imgeditNoVideoVae = buildRecommendedStacks('imgedit', 'image', {
    ...SAMPLE_CANDIDATES,
    videoVae: [],
  }, rtx4090)
  const imgeditInt8 = imgeditNoVideoVae.find((s) => s.id === 'int8')
  assert.equal(imgeditInt8.ready, false)
  assert.equal(imgeditInt8.partial, true)
  assert.deepEqual(imgeditInt8.missingRoles, ['videoVae'])

  // repaint also requires videoVae for canvas/base-image encoding
  const repaintNoVideoVae = buildRecommendedStacks('repaint', 'ref2va', {
    ...SAMPLE_CANDIDATES,
    videoVae: [],
  }, rtx4090)
  const repaintInt8 = repaintNoVideoVae.find((s) => s.id === 'int8')
  assert.equal(repaintInt8.ready, false)
  assert.equal(repaintInt8.partial, true)
  assert.deepEqual(repaintInt8.missingRoles, ['videoVae'])
  assert.equal(repaintInt8.requiredCount, 4)

  // upscale stacks
  const upStacks = buildRecommendedStacks('upscale', 'relayvsr', SAMPLE_CANDIDATES, rtx4090)
  assert.equal(upStacks.length, 2)
  assert.equal(upStacks[0].id, 'relayvsr')
  assert.equal(upStacks[0].ready, true)
  assert.equal(upStacks[0].foundCount, 2)
  assert.equal(upStacks[0].requiredCount, 2)
  assert.equal(upStacks[1].id, 'seedvr2')
  assert.equal(upStacks[1].ready, true)
  assert.equal(upStacks[1].foundCount, 2)
  assert.equal(upStacks[1].requiredCount, 2)

  const partialUp = buildRecommendedStacks('upscale', 'relayvsr', {
    upscaler: SAMPLE_CANDIDATES.upscaler,
    upscalerVae: [],
  }, rtx4090)
  const partialRelay = partialUp.find((s) => s.id === 'relayvsr')
  assert.equal(partialRelay.ready, false)
  assert.equal(partialRelay.partial, true)
  assert.equal(partialRelay.foundCount, 1)
  assert.equal(partialRelay.requiredCount, 2)
  assert.deepEqual(partialRelay.missingRoles, ['upscalerVae'])

  const missingUp = buildRecommendedStacks('upscale', 'relayvsr', {}, rtx4090)
  const missingRelay = missingUp.find((s) => s.id === 'relayvsr')
  assert.equal(missingRelay.ready, false)
  assert.equal(missingRelay.partial, false)
  assert.equal(missingRelay.foundCount, 0)
  assert.equal(missingRelay.requiredCount, 2)
  assert.deepEqual(missingRelay.missingRoles, ['upscaler', 'upscalerVae'])
})

test('suggestCompanionsForCheckpoint fills empty companion slots and flips fold LoRAs to branch for INT4', () => {
  const rtx4090 = classifyGpuProfile({ gpuName: 'RTX 4090', vramTotalMB: 24564, computeCap: '8.9' })
  const res = suggestCompanionsForCheckpoint(
    'fl', 'pika',
    'D:/m/diffusion_models/minimax-h3-fl2va-int4.safetensors',
    { checkpoint: 'D:/m/diffusion_models/minimax-h3-fl2va-int4.safetensors', textEncoder: '', videoVae: '', audioVae: '' },
    [{ path: 'D:/m/loras/pika_h3_flex_fl2va_v1_bf16.safetensors', strength: 1, apply: 'fold' }],
    SAMPLE_CANDIDATES, rtx4090,
  )
  assert.match(res.files.textEncoder, /qwen3vl_32b_minimax_h3_int4/)
  assert.match(res.files.videoVae, /video_vae_int8_convrot/)
  assert.match(res.files.audioVae, /audio_vae_fp32/)
  assert.equal(res.loraAdjusted, 1)
  assert.equal(res.loras[0].apply, 'branch')

  // Existing non-empty textEncoder is preserved, not overwritten
  const preserved = suggestCompanionsForCheckpoint(
    'fl', 'pika',
    'D:/m/diffusion_models/minimax-h3-fl2va-int4.safetensors',
    { checkpoint: 'D:/m/diffusion_models/minimax-h3-fl2va-int4.safetensors', textEncoder: 'D:/custom/qwen3vl_32b_minimax_h3_int8_convrot.safetensors', videoVae: '', audioVae: '' },
    [], SAMPLE_CANDIDATES, rtx4090,
  )
  assert.equal(preserved.files.textEncoder, 'D:/custom/qwen3vl_32b_minimax_h3_int8_convrot.safetensors')

  // Upscale companion respects chosen upscaler family even if kind has not been switched yet
  const upMismatchKind = suggestCompanionsForCheckpoint(
    'upscale', 'relayvsr',
    'D:/m/upscale_models/seedvr2_3b_int8_convrot.safetensors',
    { upscaler: 'D:/m/upscale_models/seedvr2_3b_int8_convrot.safetensors', upscalerVae: '' },
    [], SAMPLE_CANDIDATES, rtx4090,
  )
  assert.match(upMismatchKind.files.upscalerVae, /seedvr2_ema_vae_fp16/)
})

test('analyzeVersionCompatibility blocks Comfy-Org NVFP4 H3-Image, non-Blackwell NVFP4, and upscale family mismatch', () => {
  const rtx4090 = classifyGpuProfile({ gpuName: 'RTX 4090', vramTotalMB: 24564, computeCap: '8.9' })
  const rtx5070ti = classifyGpuProfile({ gpuName: 'RTX 5070 Ti', vramTotalMB: 16303, computeCap: '12.0' })

  const badComfy = analyzeVersionCompatibility('image', {
    kind: 'image',
    files: {
      checkpoint: 'D:/m/diffusion_models/minimax_h3_image_pruned_nvfp4.safetensors',
      textEncoder: 'D:/m/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',
      imageVae: 'D:/m/vae/ostris_h3_image_vae_fp16.safetensors',
    },
  }, rtx5070ti)
  assert.equal(badComfy.errors.length, 1)
  assert.match(badComfy.errors[0].message, /ComfyUI|Comfy-Org/)

  const badGpu = analyzeVersionCompatibility('fl', {
    kind: 'pika',
    files: {
      checkpoint: 'D:/m/diffusion_models/minimax-h3-fl2va-nvfp4.safetensors',
      textEncoder: 'D:/m/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',
    },
  }, rtx4090)
  assert.equal(badGpu.errors.length, 2)
  assert.equal(badGpu.combo.status, 'incompatible')

  const badUpscale = analyzeVersionCompatibility('upscale', {
    kind: 'relayvsr',
    files: {
      upscaler: 'D:/m/upscale_models/relayvsr_x2_lightx2v_int8_convrot.safetensors',
      upscalerVae: 'D:/m/vae/seedvr2_ema_vae_fp16.safetensors',
    },
  }, rtx4090)
  assert.equal(badUpscale.errors.length, 1)
  assert.match(badUpscale.errors[0].message, /RelayVSR.*SeedVR2/)

  // Soft warnings: mixed precision + wrong LoRA variant; missing videoVae is a required-role error, not a soft warning
  const mixed = analyzeVersionCompatibility('fl', {
    kind: 'pika',
    files: {
      checkpoint: 'D:/m/diffusion_models/minimax-h3-fl2va-int4.safetensors',
      textEncoder: 'D:/m/text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors',
    },
    loras: [{ path: 'D:/m/loras/pika_h3_flex_ref2va_v1_bf16.safetensors', strength: 1, apply: 'branch' }],
  }, rtx4090)
  assert.equal(mixed.errors.length, 0)
  assert.equal(mixed.combo.status, 'mixed')
  assert.ok(mixed.warnings.some((w) => /档位不一致/.test(w.message)))
  assert.ok(mixed.warnings.some((w) => /Ref2VA/.test(w.message)))

  const imgEditNoVideoVae = analyzeVersionCompatibility('imgedit', {
    kind: 'image',
    files: {
      checkpoint: 'D:/m/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors',
      textEncoder: 'D:/m/text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors',
      imageVae: 'D:/m/vae/minimax_h3_image_vae_fp16.safetensors',
      videoVae: '',
    },
  }, rtx4090)
  assert.equal(imgEditNoVideoVae.errors.length, 0)
  assert.ok(!imgEditNoVideoVae.warnings.some((w) => w.role === 'videoVae'))
  assert.ok(imgEditNoVideoVae.warnings.some((w) => /ostris/.test(w.message)))
})

test('rankCandidatesForPage puts recommended page matches first and incompatible files last', () => {
  const rtx4090 = classifyGpuProfile({ gpuName: 'RTX 4090', vramTotalMB: 24564, computeCap: '8.9' })
  const ranked = rankCandidatesForPage('fl', 'pika', SAMPLE_CANDIDATES, { targetTier: 'int8', gpu: rtx4090 })
  assert.equal(ranked.checkpoint[0].name, 'minimax_h3_fl2va_pruned_int8_convrot.safetensors')
  assert.equal(ranked.checkpoint[0].compatible, 'recommended')
  // Unrelated ComfyUI checkpoints (e.g. Flux/Wan) must be demoted to caution, never mixed into matching candidates
  assert.equal(scoreCandidateForContext('fl', 'pika', 'checkpoint', 'wan2.2_t2v_high_noise_bf16.safetensors').compatible, 'caution')
  assert.equal(scoreCandidateForContext('fl', 'pika', 'textEncoder', 't5xxl_fp16.safetensors').compatible, 'caution')
  const wrongOnes = ranked.checkpoint.filter((r) => r.compatible === 'wrong').map((r) => r.name)
  assert.ok(wrongOnes.includes('minimax_h3_ref2va_pruned_int8_convrot.safetensors'))
  assert.ok(wrongOnes.includes('minimax-h3-fl2va-nvfp4.safetensors'))
  assert.equal(ranked.textEncoder[0].name, 'qwen3vl_32b_minimax_h3_int8_convrot.safetensors')
  assert.equal(ranked.textEncoder[ranked.textEncoder.length - 1].compatible, 'wrong')
  assert.equal(ranked.videoVae[0].name, 'minimax_h3_video_vae_int8_convrot.safetensors')
  assert.equal(ranked.imageVae[0].name, 'ostris_h3_image_vae_fp16.safetensors')
  assert.equal(ranked.lora[0].name, 'pika_h3_flex_fl2va_v1_bf16.safetensors')
  assert.equal(scoreCandidateForContext('fl', 'pika', 'lora', 'pika_h3_flex_ref2va_v1_bf16.safetensors').compatible, 'caution')
  assert.equal(scoreCandidateForContext('fl', 'pika', 'lora', 'custom_ref-2v_lora.safetensors').compatible, 'caution')
  assert.equal(scoreCandidateForContext('repaint', 'ref2va', 'lora', 'custom_fl_2v_lora.safetensors').compatible, 'caution')

  // SeedVR2 ema_vae only matches when immediate parent dir contains seedvr
  assert.equal(scoreCandidateForContext('upscale', 'seedvr2', 'upscalerVae', 'D:/m/SEEDVR2/ema_vae_fp16.safetensors').compatible, 'recommended')
  assert.equal(scoreCandidateForContext('upscale', 'relayvsr', 'upscalerVae', 'D:/seedvr_backup/other/ema_vae_fp16.safetensors').compatible, 'ok')
  assert.equal(scoreCandidateForContext('upscale', 'relayvsr', 'upscalerVae', 'D:/m/SEEDVR2/ema_vae_fp16.safetensors').compatible, 'wrong')
})

test('analyzeVersionCompatibility warns on full INT8 with <= 16GB VRAM and repaint FL2VA LoRA', () => {
  const rtx4060ti = classifyGpuProfile({ gpuName: 'RTX 4060 Ti', vramTotalMB: 16380, computeCap: '8.9' })
  const res = analyzeVersionCompatibility('repaint', {
    kind: 'ref2va',
    files: {
      checkpoint: 'D:/m/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors',
      textEncoder: 'D:/m/text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors',
      imageVae: 'D:/m/vae/ostris_h3_image_vae_fp16.safetensors',
    },
    loras: [{ path: 'D:/m/loras/pika_h3_flex_fl2va_v1_bf16.safetensors', strength: 1, apply: 'fold' }],
  }, rtx4060ti)
  assert.equal(res.errors.length, 0)
  assert.ok(res.warnings.some((w) => /频繁卸载/.test(w.message)))
  assert.ok(res.warnings.some((w) => /重绘/.test(w.message)))
})

test('Ideogram 4.6 stacks, ranking, companion pairing, and compatibility rules', () => {
  const rtx4090 = classifyGpuProfile({ gpuName: 'RTX 4090', vramTotalMB: 24564, computeCap: '8.9' })
  const ideoCandidates = {
    checkpoint: [
      ...SAMPLE_CANDIDATES.checkpoint,
      { name: 'ideogram_4.6_int8_convrot.safetensors', path: 'D:/m/diffusion_models/ideogram_4.6_int8_convrot.safetensors', bytes: 9e9 },
      { name: 'ideogram_4.6_bf16.safetensors', path: 'D:/m/diffusion_models/ideogram_4.6_bf16.safetensors', bytes: 18e9 },
    ],
    textEncoder: [
      ...SAMPLE_CANDIDATES.textEncoder,
      { name: 'qwen3vl_8b_int8_convrot.safetensors', path: 'D:/m/text_encoders/qwen3vl_8b_int8_convrot.safetensors', bytes: 8.8e9 },
      { name: 'qwen3vl_8b_bf16.safetensors', path: 'D:/m/text_encoders/qwen3vl_8b_bf16.safetensors', bytes: 16.4e9 },
    ],
    imageVae: [
      ...SAMPLE_CANDIDATES.imageVae,
      { name: 'flux2-vae.safetensors', path: 'D:/m/vae/flux2-vae.safetensors', bytes: 321e6 },
    ],
    videoVae: SAMPLE_CANDIDATES.videoVae,
    lora: SAMPLE_CANDIDATES.lora,
  }

  // Recommended stacks on image/imgedit/repaint ideogram4 include INT8, low-VRAM text encoder tiers, and BF16, with no videoVae
  const stacks = buildRecommendedStacks('imgedit', 'ideogram4', ideoCandidates, rtx4090)
  assert.deepEqual(stacks.map((s) => s.id), ['int8', 'int8-w4a16', 'int8-w4a8', 'int8-nvfp4', 'bf16'])
  assert.equal(stacks[0].tier, 'int8')
  assert.equal(stacks[0].ready, true)
  assert.equal(stacks[0].recommended, true)
  assert.match(stacks[0].files.checkpoint, /ideogram_4\.6_int8_convrot/)
  assert.match(stacks[0].files.textEncoder, /qwen3vl_8b_int8_convrot/)
  assert.match(stacks[0].files.imageVae, /flux2-vae/)
  assert.equal(stacks[0].files.videoVae, undefined)
  // w4a16 stack reuses INT8 8B encoder file and sets quantText='w4a16'
  assert.equal(stacks[1].ready, true)
  assert.equal(stacks[1].quantText, 'w4a16')
  // nvfp4 stack disabled on RTX 4090 (non-Blackwell)
  assert.equal(stacks[3].supported, false)
  // bf16 stack
  assert.equal(stacks[4].tier, 'bf16')
  assert.equal(stacks[4].ready, true)
  assert.match(stacks[4].files.checkpoint, /ideogram_4\.6_bf16/)
  assert.match(stacks[4].files.textEncoder, /qwen3vl_8b_bf16/)

  // Mutual isolation: H3 files are wrong under ideogram4, Ideogram/Flux.2 files are wrong under H3
  assert.equal(scoreCandidateForContext('image', 'ideogram4', 'checkpoint', 'minimax_h3_image_pruned_int8_convrot.safetensors').compatible, 'wrong')
  assert.equal(scoreCandidateForContext('image', 'ideogram4', 'textEncoder', 'qwen3vl_32b_minimax_h3_int8_convrot.safetensors').compatible, 'wrong')
  assert.equal(scoreCandidateForContext('image', 'ideogram4', 'imageVae', 'ostris_h3_image_vae_fp16.safetensors').compatible, 'wrong')
  assert.equal(scoreCandidateForContext('image', 'image', 'checkpoint', 'ideogram_4.6_int8_convrot.safetensors').compatible, 'wrong')
  assert.equal(scoreCandidateForContext('image', 'image', 'imageVae', 'flux2-vae.safetensors').compatible, 'wrong')

  // Companion auto-pairing picks 8B encoder + flux2-vae
  const paired = suggestCompanionsForCheckpoint(
    'repaint', 'ideogram4',
    'D:/m/diffusion_models/ideogram_4.6_bf16.safetensors',
    { checkpoint: 'D:/m/diffusion_models/ideogram_4.6_bf16.safetensors', textEncoder: '', imageVae: '' },
    [], ideoCandidates, rtx4090,
  )
  assert.match(paired.files.textEncoder, /qwen3vl_8b_bf16/)
  assert.match(paired.files.imageVae, /flux2-vae/)

  // Compatibility analysis: no missing videoVae warning on imgedit ideogram4, rejects INT4/NVFP4 DiT
  const okIdeo = analyzeVersionCompatibility('imgedit', {
    kind: 'ideogram4',
    files: {
      checkpoint: 'D:/m/diffusion_models/ideogram_4.6_int8_convrot.safetensors',
      textEncoder: 'D:/m/text_encoders/qwen3vl_8b_int8_convrot.safetensors',
      imageVae: 'D:/m/vae/flux2-vae.safetensors',
    },
  }, rtx4090)
  assert.equal(okIdeo.errors.length, 0)
  assert.equal(okIdeo.warnings.length, 0)

  const badIdeo = analyzeVersionCompatibility('image', {
    kind: 'ideogram4',
    files: {
      checkpoint: 'D:/m/diffusion_models/ideogram_4.6_int4.safetensors',
      textEncoder: 'D:/m/text_encoders/qwen3vl_8b_int8_convrot.safetensors',
      imageVae: 'D:/m/vae/flux2-vae.safetensors',
    },
  }, rtx4090)
  assert.equal(badIdeo.errors.length, 1)
  assert.match(badIdeo.errors[0].message, /INT8.*BF16/)

  // Non-Qwen3 8B files must not score as ok/recommended under ideogram4
  assert.equal(scoreCandidateForContext('image', 'ideogram4', 'textEncoder', 'llama3_8b_int8.safetensors').compatible, 'caution')

  // NVFP4 Ideogram checkpoint + NVFP4 encoder on non-Blackwell: single checkpoint error (no duplicate), encoder advises INT8/BF16
  const nvfp4Ideo = analyzeVersionCompatibility('image', {
    kind: 'ideogram4',
    files: {
      checkpoint: 'D:/m/diffusion_models/ideogram_4.6_nvfp4.safetensors',
      textEncoder: 'D:/m/text_encoders/qwen3vl_8b_nvfp4.safetensors',
      imageVae: 'D:/m/vae/flux2-vae.safetensors',
    },
  }, rtx4090)
  assert.equal(nvfp4Ideo.errors.filter((e) => e.role === 'checkpoint').length, 1)
  assert.equal(nvfp4Ideo.errors.filter((e) => e.role === 'textEncoder').length, 1)
  assert.match(nvfp4Ideo.errors.find((e) => e.role === 'textEncoder').message, /INT8.*BF16/)

  // Small Flux.2 VAE (384-ch decoder) must be blocked and never auto-paired over full flux2-vae.safetensors
  assert.equal(isFlux2SmallVae('flux2-vae_small.safetensors'), true)
  assert.equal(isFlux2SmallVae('flux2-vae.small.safetensors'), true)
  assert.equal(isFlux2SmallVae('flux2_vae-tiny.safetensors'), true)
  assert.equal(isFlux2SmallVae('flux2_small_vae.safetensors'), true)
  assert.equal(isFlux2SmallVae('flux2-vae.safetensors'), false)
  assert.equal(isFlux2SmallVae('flux2-vae-smallish.safetensors'), false)
  assert.equal(isFlux2SmallVae('D:/m/small/flux2-vae.safetensors'), false)
  const ideoWithSmallVae = {
    ...ideoCandidates,
    imageVae: [
      { name: 'flux2-vae_small.safetensors', path: 'D:/m/vae/flux2-vae_small.safetensors', bytes: 238e6 },
      ...ideoCandidates.imageVae,
    ],
  }
  assert.equal(scoreCandidateForContext('image', 'ideogram4', 'imageVae', 'flux2-vae_small.safetensors').compatible, 'wrong')
  const stacksWithSmall = buildRecommendedStacks('image', 'ideogram4', ideoWithSmallVae, rtx4090)
  assert.match(stacksWithSmall[0].files.imageVae, /flux2-vae\.safetensors$/)
  const pairedWithSmall = suggestCompanionsForCheckpoint(
    'image', 'ideogram4',
    'D:/m/diffusion_models/ideogram_4.6_int8_convrot.safetensors',
    { checkpoint: 'D:/m/diffusion_models/ideogram_4.6_int8_convrot.safetensors', textEncoder: '', imageVae: '' },
    [], ideoWithSmallVae, rtx4090,
  )
  assert.match(pairedWithSmall.files.imageVae, /flux2-vae\.safetensors$/)
  const smallVaeCompat = analyzeVersionCompatibility('image', {
    kind: 'ideogram4',
    files: {
      checkpoint: 'D:/m/diffusion_models/ideogram_4.6_int8_convrot.safetensors',
      textEncoder: 'D:/m/text_encoders/qwen3vl_8b_int8_convrot.safetensors',
      imageVae: 'D:/m/vae/flux2-vae_small.safetensors',
    },
  }, rtx4090)
  assert.equal(smallVaeCompat.errors.filter((e) => e.role === 'imageVae').length, 1)
  assert.match(smallVaeCompat.errors[0].message, /flux2-vae\.safetensors/)

  // Mixed INT8 + BF16 warning and BF16 low-VRAM warning
  const bf16Warn = analyzeVersionCompatibility('image', {
    kind: 'ideogram4',
    files: {
      checkpoint: 'D:/m/diffusion_models/ideogram_4.6_bf16.safetensors',
      textEncoder: 'D:/m/text_encoders/qwen3vl_8b_int8_convrot.safetensors',
      imageVae: 'D:/m/vae/flux2-vae.safetensors',
    },
  }, rtx4090)
  assert.equal(bf16Warn.errors.length, 0)
  assert.ok(bf16Warn.warnings.some((w) => /档位不一致/.test(w.message)))
  assert.ok(bf16Warn.warnings.some((w) => /BF16/.test(w.message)))
})

test('DWD stacks only offer INT8/BF16 tiers, never attach Pika LoRA, and hard-block low-bit DWD checkpoints', () => {
  const rtx5070 = classifyGpuProfile({ gpuName: 'NVIDIA GeForce RTX 5070 Ti', computeCap: '12.0', vramTotalMB: 16303 })
  const textEnc = { name: 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors', path: 'D:/m/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors' }
  const audioVae = { name: 'minimax_h3_audio_vae_fp32.safetensors', path: 'D:/m/vae/minimax_h3_audio_vae_fp32.safetensors' }
  const adapter = { name: 'pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors', path: 'D:/m/loras/pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors' }
  const candidates = {
    checkpoint: [
      { name: 'minimax-h3-fl2va-int4.safetensors', path: 'D:/m/diffusion_models/minimax-h3-fl2va-int4.safetensors' },
      { name: 'minimax-h3-fl2va-nvfp4.safetensors', path: 'D:/m/diffusion_models/minimax-h3-fl2va-nvfp4.safetensors' },
      { name: 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', path: 'D:/m/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors' },
      { name: 'minimax_h3_fl2va_bf16.safetensors', path: 'D:/m/diffusion_models/minimax_h3_fl2va_bf16.safetensors' },
    ],
    textEncoder: [textEnc],
    audioVae: [audioVae],
    dwdAdapter: [adapter],
    lora: [{ name: 'pika_h3_flex_fl2va_v1_bf16.safetensors', path: 'D:/m/loras/pika_h3_flex_fl2va_v1_bf16.safetensors' }],
  }
  const stacks = buildRecommendedStacks('fl', 'dwd', candidates, rtx5070)
  assert.deepEqual(stacks.map((s) => s.tier), ['int8', 'bf16'])
  assert.ok(stacks.every((s) => s.supported === true && s.recommendedLora === null))
  assert.deepEqual(stacks.map((s) => s.recommended), [true, false])
  assert.ok(stacks[0].files.checkpoint.includes('int8_convrot'))
  assert.equal(stacks[0].files.textEncoder, textEnc.path, 'DWD pairs best available 32B encoder without forcing same quant tier')
  assert.equal(stacks[0].files.dwdAdapter, adapter.path)
  assert.ok(stacks[0].ready)
  assert.ok(stacks[1].files.checkpoint.endsWith('_bf16.safetensors'))
  assert.ok(stacks[1].ready)

  // With only INT4/NVFP4 checkpoints locally, DWD must NOT fill checkpoint as a fallback.
  const lowBitOnly = buildRecommendedStacks('fl', 'dwd', Object.assign({}, candidates, {
    checkpoint: candidates.checkpoint.slice(0, 2),
  }), rtx5070)
  assert.ok(lowBitOnly.every((s) => s.files.checkpoint === '' && s.missingRoles.includes('checkpoint') && !s.ready))

  // Candidate scoring marks INT4/NVFP4 DWD checkpoints wrong and prefers pruned INT8.
  const int4Score = scoreCandidateForContext('fl', 'dwd', 'checkpoint', 'minimax-h3-fl2va-int4.safetensors', { targetTier: 'int4', gpu: rtx5070 })
  assert.equal(int4Score.compatible, 'wrong')
  const prunedScore = scoreCandidateForContext('fl', 'dwd', 'checkpoint', 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', { targetTier: 'int8', gpu: rtx5070 })
  const unprunedScore = scoreCandidateForContext('fl', 'dwd', 'checkpoint', 'minimax_h3_fl2va_int8_convrot.safetensors', { targetTier: 'int8', gpu: rtx5070 })
  assert.ok(prunedScore.score > unprunedScore.score)

  const lowBitCompat = analyzeVersionCompatibility('fl', {
    kind: 'dwd',
    files: { checkpoint: 'D:/m/minimax-h3-fl2va-int4.safetensors', textEncoder: textEnc.path },
    params: {},
  }, rtx5070)
  assert.ok(lowBitCompat.errors.some((e) => e.role === 'checkpoint' && /DWD/.test(e.message)))

  const windowCompat = analyzeVersionCompatibility('fl', {
    kind: 'dwd',
    files: { checkpoint: 'D:/m/minimax_h3_fl2va_pruned_int8_convrot.safetensors', textEncoder: textEnc.path },
    params: { 'window-frames': '240' },
  }, rtx5070)
  // window-frames on DWD is validated once in validateVersion (with extraArgs overlay),
  // not duplicated here in analyzeVersionCompatibility.
  assert.ok(!windowCompat.errors.some((e) => e.role === 'window-frames'))

  const cleanCompat = analyzeVersionCompatibility('fl', {
    kind: 'dwd',
    files: { checkpoint: 'D:/m/minimax_h3_fl2va_pruned_int8_convrot.safetensors', textEncoder: textEnc.path },
    params: {},
  }, rtx5070)
  assert.equal(cleanCompat.errors.length, 0)
})

test('Batch 2 recipes: FastH3, AnyFlow2, LightX2V, pi-H3 overlay, Ref2VA still, Plato Key, and quantText', () => {
  const rtx4090 = classifyGpuProfile({ gpuName: 'RTX 4090', vramTotalMB: 24564, computeCap: '8.9' })
  const rtx5070 = classifyGpuProfile({ gpuName: 'RTX 5070 Ti', vramTotalMB: 16384, computeCap: '12.0' })

  assert.equal(checkpointMatchesPage('fl', 'fasth3_omniref_8step_pruned_int8_convrot.safetensors', 'fasth3'), 'match')
  assert.equal(checkpointMatchesPage('ref', 'fasth3_omniref_8step_pruned_int8_convrot.safetensors', 'fasth3'), 'match')
  assert.equal(checkpointMatchesPage('fl', 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', 'fasth3'), 'wrong')
  assert.equal(checkpointMatchesPage('ref', 'minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'fasth3'), 'wrong')
  assert.equal(checkpointMatchesPage('image', 'minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'ref2va'), 'match')
  assert.equal(checkpointMatchesPage('image', 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', 'ref2va'), 'wrong')

  // Small 2B/4B/8B encoders are now accepted on H3 with Plato Key badge (never Ideogram 2B/4B)
  const smallEnc = scoreCandidateForContext('fl', 'standard', 'textEncoder', 'qwen3vl_4b_int8.safetensors', { gpu: rtx4090 })
  assert.equal(smallEnc.compatible, 'ok')
  assert.equal(smallEnc.badge, '需 Plato Key')
  assert.equal(scoreCandidateForContext('image', 'ideogram4', 'textEncoder', 'qwen3vl_4b_int8.safetensors', { gpu: rtx4090 }).compatible, 'wrong')

  // Plato Key rejected on Ideogram
  const ideoPlato = analyzeVersionCompatibility('image', {
    kind: 'ideogram4',
    files: { checkpoint: 'D:/m/ideogram_4.6_int8_convrot.safetensors', platoKey: 'D:/m/plato_keys/h3_4b.safetensors' },
    params: {},
  }, rtx4090)
  assert.ok(ideoPlato.errors.some((e) => e.role === 'platoKey'))

  // pi-H3 overlay stacks only offer INT8 / BF16 and force :fold
  const piCands = {
    checkpoint: [
      { name: 'minimax-h3-fl2va-int4.safetensors', path: 'D:/m/diffusion_models/minimax-h3-fl2va-int4.safetensors' },
      { name: 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', path: 'D:/m/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors' },
      { name: 'minimax_h3_fl2va_bf16.safetensors', path: 'D:/m/diffusion_models/minimax_h3_fl2va_bf16.safetensors' },
    ],
    textEncoder: SAMPLE_CANDIDATES.textEncoder,
    videoVae: SAMPLE_CANDIDATES.videoVae,
    audioVae: SAMPLE_CANDIDATES.audioVae,
    lora: [{ name: 'diffusion_pytorch_model.safetensors', path: 'D:/m/loras/pi_h3_1_5_4step_adapter/diffusion_pytorch_model.safetensors' }],
  }
  const piStacks = buildRecommendedStacks('fl', 'pih3', piCands, rtx5070)
  assert.deepEqual(piStacks.map((s) => s.tier), ['int8', 'bf16'])
  assert.equal(piStacks[0].loraApply, 'fold')
  assert.ok(piStacks[0].recommendedLora && piStacks[0].recommendedLora.apply === 'fold')
  const piInt4Err = analyzeVersionCompatibility('fl', {
    kind: 'pih3',
    files: { checkpoint: 'D:/m/minimax-h3-fl2va-int4.safetensors', textEncoder: SAMPLE_CANDIDATES.textEncoder[0].path },
    params: {},
  }, rtx5070)
  assert.ok(piInt4Err.errors.some((e) => e.role === 'checkpoint' && /pi-H3/.test(e.message)))

  // AnyFlow2 stack uses branch on INT4/NVFP4 and fold on INT8
  const afCands = {
    ...piCands,
    lora: [{ name: 'anyflow2_h3_t2va_33b_4step_bf16.safetensors', path: 'D:/m/loras/anyflow2_h3_t2va_33b_4step_bf16.safetensors' }],
  }
  const afStacks = buildRecommendedStacks('fl', 'anyflow2', afCands, rtx5070)
  const afInt8 = afStacks.find((s) => s.tier === 'int8')
  const afInt4 = afStacks.find((s) => s.tier === 'int4')
  assert.equal(afInt8.recommendedLora.apply, 'fold')
  assert.equal(afInt4.recommendedLora.apply, 'branch')

  // FastH3 never attaches Pika/AnyFlow LoRA
  const fastStacks = buildRecommendedStacks('fl', 'fasth3', afCands, rtx5070)
  assert.ok(fastStacks.every((s) => s.recommendedLora === null))

  // Companion pairing auto-fills Plato Key for small encoder
  const pairedPlato = suggestCompanionsForCheckpoint(
    'fl', 'standard',
    'D:/m/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors',
    { checkpoint: 'D:/m/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors', textEncoder: 'D:/m/text_encoders/qwen3vl_4b_int8.safetensors', platoKey: '' },
    [],
    { ...piCands, platoKey: [{ name: 'plato_qwen4b_h3.safetensors', path: 'D:/m/plato_keys/plato_qwen4b_h3.safetensors' }] },
    rtx4090,
  )
  assert.equal(pairedPlato.files.platoKey, 'D:/m/plato_keys/plato_qwen4b_h3.safetensors')
  assert.ok(pairedPlato.changes.some((c) => c.role === 'platoKey'))

  // quantText compatibility checks
  const w4a8OnInt8 = analyzeVersionCompatibility('fl', {
    kind: 'standard',
    quantText: 'w4a8',
    files: { checkpoint: 'D:/m/minimax_h3_fl2va_pruned_int8_convrot.safetensors', textEncoder: 'D:/m/qwen3vl_32b_minimax_h3_int8_convrot.safetensors' },
  }, rtx4090)
  assert.ok(w4a8OnInt8.errors.some((e) => e.role === 'textEncoder' && /w4a16/.test(e.message)))
  const nvfp4TextOnAda = analyzeVersionCompatibility('fl', {
    kind: 'standard',
    quantText: 'nvfp4',
    files: { checkpoint: 'D:/m/minimax_h3_fl2va_pruned_int8_convrot.safetensors', textEncoder: 'D:/m/qwen3vl_32b_minimax_h3_int8_convrot.safetensors' },
  }, rtx4090)
  assert.ok(nvfp4TextOnAda.errors.some((e) => e.role === 'textEncoder' && /nvfp4/.test(e.message)))
})
