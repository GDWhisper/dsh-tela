import test from 'node:test'
import assert from 'node:assert/strict'
import { buildModelReadiness, summarizeKindReadiness } from '../src/server/model-readiness.js'
import { buildRecommendedStacks, classifyGpuProfile } from '../model-recipes.js'

const RTX4090 = classifyGpuProfile({
  gpuName: 'NVIDIA GeForce RTX 4090',
  vramTotalMB: 24564,
  computeCap: '8.9',
})

function fullCandidates() {
  return {
    checkpoint: [
      { name: 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', path: 'D:/m/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors', bytes: 21e9 },
      { name: 'minimax-h3-fl2va-int4.safetensors', path: 'D:/m/diffusion_models/minimax-h3-fl2va-int4.safetensors', bytes: 11.8e9 },
      { name: 'minimax_h3_ref2va_pruned_int8_convrot.safetensors', path: 'D:/m/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors', bytes: 21e9 },
      { name: 'minimax-h3-ref2va-int4.safetensors', path: 'D:/m/diffusion_models/minimax-h3-ref2va-int4.safetensors', bytes: 11.8e9 },
    ],
    textEncoder: [
      { name: 'qwen3vl_32b_minimax_h3_int8_convrot.safetensors', path: 'D:/m/text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors', bytes: 27.1e9 },
      { name: 'qwen3vl_32b_minimax_h3_int4.safetensors', path: 'D:/m/text_encoders/qwen3vl_32b_minimax_h3_int4.safetensors', bytes: 14.7e9 },
    ],
    videoVae: [
      { name: 'minimax_h3_video_vae_int8_convrot.safetensors', path: 'D:/m/vae/minimax_h3_video_vae_int8_convrot.safetensors', bytes: 2.8e9 },
    ],
    audioVae: [
      { name: 'minimax_h3_audio_vae_fp32.safetensors', path: 'D:/m/vae/minimax_h3_audio_vae_fp32.safetensors', bytes: 605e6 },
    ],
    latentUpscaler: [
      { name: 'minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors', path: 'D:/m/latent_upscale_models/minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors', bytes: 1e9 },
    ],
    upscaler: [
      { name: 'relayvsr_x2_lightx2v_int8_convrot.safetensors', path: 'D:/m/upscale_models/relayvsr_x2_lightx2v_int8_convrot.safetensors', bytes: 1e9 },
    ],
    upscalerVae: [
      { name: 'relayvsr_flash_vae_x2_fp32.safetensors', path: 'D:/m/vae/relayvsr_flash_vae_x2_fp32.safetensors', bytes: 500e6 },
    ],
    lora: [
      { name: 'pika_h3_flex_fl2va_v1_bf16.safetensors', path: 'D:/m/loras/pika_h3_flex_fl2va_v1_bf16.safetensors', bytes: 1.8e9 },
      { name: 'pika_h3_flex_ref2va_v1_bf16.safetensors', path: 'D:/m/loras/pika_h3_flex_ref2va_v1_bf16.safetensors', bytes: 1.8e9 },
    ],
  }
}

const PAGE_DEFS = {
  fl: {
    label: '首尾帧',
    kinds: [
      { id: 'pika', label: 'Pika H3' },
      { id: 'standard', label: '其他 H3' },
      { id: 'dwd', label: 'Pi-H3 1.5（DWD）' },
      { id: 'latent', label: '二采' },
    ],
  },
  upscale: {
    label: '超分',
    kinds: [{ id: 'relayvsr', label: 'RelayVSR' }],
  },
}

test('summarizeKindReadiness picks the recommended stack and reports missing roles', () => {
  const kind = { id: 'pika', label: 'Pika H3' }
  const stacks = [
    {
      id: 'int8', label: 'INT8 画质优先', labelEn: 'INT8 Fidelity', tier: 'int8',
      supported: true, recommended: true, ready: false, partial: true,
      foundCount: 2, requiredCount: 4, missingRoles: ['videoVae', 'audioVae'],
    },
    {
      id: 'int4', label: 'INT4 / W4A8 低显存', labelEn: 'INT4 / W4A8 Low-VRAM', tier: 'int4',
      supported: true, recommended: false, ready: true, partial: false,
      foundCount: 4, requiredCount: 4, missingRoles: [],
    },
  ]
  const out = summarizeKindReadiness(kind, stacks)
  assert.equal(out.status, 'partial')
  assert.equal(out.stackId, 'int8')
  assert.equal(out.stackRecommended, true)
  assert.deepEqual(out.missingRoles, ['videoVae', 'audioVae'])
  assert.equal(out.missingCount, 2)
  assert.deepEqual(out.readyStackIds, ['int4'])

  const unsupported = summarizeKindReadiness(kind, [{ id: 'nvfp4', supported: false, label: 'NVFP4' }])
  assert.equal(unsupported.status, 'unsupported')
  assert.equal(unsupported.missingCount, 0)
})

test('buildModelReadiness reports ready/partial/missing kinds per page', () => {
  const out = buildModelReadiness(PAGE_DEFS, fullCandidates(), RTX4090)
  assert.equal(out.pages.length, 2)
  assert.equal(out.summary.totalKinds, 5)
  assert.equal(out.summary.readyKinds, 4)
  assert.equal(out.summary.partialKinds, 1)
  assert.equal(out.summary.missingKinds, 0)

  const fl = out.pages[0]
  assert.equal(fl.pageId, 'fl')
  assert.equal(fl.readyKinds, 3)
  assert.equal(fl.partialKinds, 1)
  const pika = fl.kinds.find((item) => item.kindId === 'pika')
  assert.equal(pika.status, 'ready')
  assert.equal(pika.stackId, 'int8')
  assert.equal(pika.stackRecommended, true)
  assert.equal(pika.foundCount, 5)
  assert.equal(pika.requiredCount, 5)

  const dwd = fl.kinds.find((item) => item.kindId === 'dwd')
  assert.equal(dwd.status, 'partial')
  assert.deepEqual(dwd.missingRoles, ['dwdAdapter'])

  const upscale = out.pages[1].kinds[0]
  assert.equal(upscale.kindId, 'relayvsr')
  assert.equal(upscale.status, 'ready')
  assert.equal(upscale.stackId, 'relayvsr')
  assert.equal(upscale.foundCount, 2)
  assert.equal(upscale.requiredCount, 2)
})

test('summarizeKindReadiness keeps upscale families separate', () => {
  const stacks = buildRecommendedStacks('upscale', 'seedvr2', fullCandidates(), RTX4090)
  const relay = summarizeKindReadiness({ id: 'relayvsr', label: 'RelayVSR' }, stacks)
  assert.equal(relay.stackId, 'relayvsr')
  assert.equal(relay.status, 'ready')
  assert.equal(relay.foundCount, 2)
  assert.equal(relay.requiredCount, 2)
  assert.deepEqual(relay.readyStackIds, ['relayvsr'])

  const seed = summarizeKindReadiness({ id: 'seedvr2', label: 'SeedVR2' }, stacks)
  assert.equal(seed.stackId, 'seedvr2')
  assert.equal(seed.stackLabel, 'SeedVR2')
  assert.equal(seed.status, 'missing')
  assert.deepEqual(seed.missingRoles, ['upscaler', 'upscalerVae'])
  assert.equal(seed.foundCount, 0)
  assert.equal(seed.requiredCount, 2)
  assert.deepEqual(seed.readyStackIds, [])
})

test('buildModelReadiness surfaces partial and missing state when files are absent', () => {
  const partialCandidates = fullCandidates()
  delete partialCandidates.audioVae
  const partialOut = buildModelReadiness(PAGE_DEFS, partialCandidates, RTX4090)
  const pikaPartial = partialOut.pages[0].kinds.find((item) => item.kindId === 'pika')
  assert.equal(pikaPartial.status, 'partial')
  assert.deepEqual(pikaPartial.missingRoles, ['audioVae'])
  assert.ok(partialOut.summary.partialKinds >= 2)

  const emptyOut = buildModelReadiness(PAGE_DEFS, {}, RTX4090)
  assert.equal(emptyOut.summary.readyKinds, 0)
  assert.equal(emptyOut.summary.missingKinds, 5)
  const pikaMissing = emptyOut.pages[0].kinds.find((item) => item.kindId === 'pika')
  assert.equal(pikaMissing.status, 'missing')
  assert.deepEqual(pikaMissing.missingRoles, ['checkpoint', 'textEncoder', 'videoVae', 'audioVae', 'pikaLora'])
  assert.equal(pikaMissing.foundCount, 0)
  assert.equal(pikaMissing.requiredCount, 5)
})

test('buildModelReadiness counts required kind LoRAs and reports them when absent', () => {
  const noLora = fullCandidates()
  noLora.lora = []
  const out = buildModelReadiness(PAGE_DEFS, noLora, RTX4090)
  const pika = out.pages[0].kinds.find((item) => item.kindId === 'pika')
  assert.equal(pika.status, 'partial')
  assert.deepEqual(pika.missingRoles, ['pikaLora'])
  assert.equal(pika.foundCount, 4)
  assert.equal(pika.requiredCount, 5)

  const standard = out.pages[0].kinds.find((item) => item.kindId === 'standard')
  assert.equal(standard.status, 'ready')
  assert.equal(standard.missingCount, 0)

  const latent = out.pages[0].kinds.find((item) => item.kindId === 'latent')
  assert.equal(latent.status, 'partial')
  assert.deepEqual(latent.missingRoles, ['pikaLora'])
  assert.equal(latent.foundCount, 5)
  assert.equal(latent.requiredCount, 6)
})

test('buildModelReadiness enforces anyflow2, lightx2v, pih3 and latent LoRA rules', () => {
  const defs = {
    fl: {
      label: '首尾帧',
      kinds: [
        { id: 'anyflow2', label: 'AnyFlow 2.0' },
        { id: 'lightx2v', label: 'LightX2V 8步' },
        { id: 'pih3', label: 'pi-H3 1.5（LoRA）' },
        { id: 'latent', label: '二采' },
      ],
    },
  }
  const noLora = fullCandidates()
  noLora.lora = []
  const missing = buildModelReadiness(defs, noLora, RTX4090).pages[0].kinds
  const byId = (list, id) => list.find((item) => item.kindId === id)
  assert.deepEqual(byId(missing, 'anyflow2').missingRoles, ['anyflowLora'])
  assert.equal(byId(missing, 'anyflow2').status, 'partial')
  assert.deepEqual(byId(missing, 'lightx2v').missingRoles, ['lightx2vLora'])
  assert.equal(byId(missing, 'lightx2v').status, 'partial')
  assert.deepEqual(byId(missing, 'pih3').missingRoles, ['pih3Lora'])
  assert.equal(byId(missing, 'pih3').status, 'partial')
  assert.deepEqual(byId(missing, 'latent').missingRoles, ['pikaLora'])

  const wrongLora = fullCandidates()
  wrongLora.lora = [
    { name: 'pika_h3_flex_fl2va_v1_bf16.safetensors', path: 'D:/m/loras/pika_h3_flex_fl2va_v1_bf16.safetensors', bytes: 1.8e9 },
  ]
  const pih3Wrong = byId(buildModelReadiness(defs, wrongLora, RTX4090).pages[0].kinds, 'pih3')
  assert.equal(pih3Wrong.status, 'partial')
  assert.deepEqual(pih3Wrong.missingRoles, ['pih3Lora'])

  const allLoras = fullCandidates()
  allLoras.lora = allLoras.lora.concat([
    { name: 'anyflow2_h3_t2va_33b_4step_bf16.safetensors', path: 'D:/m/loras/anyflow2_h3_t2va_33b_4step_bf16.safetensors', bytes: 1.8e9 },
    { name: 'minimax_h3_lightx2v_8step_bf16.safetensors', path: 'D:/m/loras/minimax_h3_lightx2v_8step_bf16.safetensors', bytes: 1.8e9 },
    { name: 'diffusion_pytorch_model.safetensors', path: 'D:/m/loras/pi_h3_1_5_4step_adapter/diffusion_pytorch_model.safetensors', bytes: 1.8e9 },
  ])
  const ready = buildModelReadiness(defs, allLoras, RTX4090).pages[0].kinds
  for (const id of ['anyflow2', 'lightx2v', 'pih3', 'latent']) {
    assert.equal(byId(ready, id).status, 'ready', id)
    assert.equal(byId(ready, id).missingCount, 0, id)
    assert.equal(byId(ready, id).foundCount, byId(ready, id).requiredCount, id)
  }
})
