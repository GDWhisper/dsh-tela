import test from 'node:test'
import assert from 'node:assert/strict'
import {
  pickAutoFillStack,
  buildAutoFilledDraft,
  missingRequiredLoraRole,
} from '../src/client/model-stack-autofill.js'

function stack(overrides = {}) {
  return Object.assign({
    id: 'int8',
    kind: 'pika',
    tier: 'int8',
    label: 'INT8 画质优先',
    labelEn: 'INT8 Fidelity',
    supported: true,
    recommended: false,
    ready: false,
    partial: false,
    foundCount: 0,
    requiredCount: 4,
    missingRoles: [],
    files: { checkpoint: '', textEncoder: '', videoVae: '', audioVae: '' },
    loraApply: 'fold',
    recommendedLora: null,
  }, overrides)
}

test('pickAutoFillStack prefers recommended ready, then recommended partial, then any ready', () => {
  const readyNonRec = stack({
    id: 'int4', recommended: false, ready: true, partial: false, foundCount: 4,
    files: { checkpoint: 'int4-ckpt', textEncoder: 'int4-te', videoVae: 'vv', audioVae: 'av' },
  })
  const partialRec = stack({
    id: 'int8', recommended: true, ready: false, partial: true, foundCount: 2,
    missingRoles: ['videoVae', 'audioVae'],
    files: { checkpoint: 'int8-ckpt', textEncoder: 'int8-te', videoVae: '', audioVae: '' },
  })
  const readyRec = stack({
    id: 'int8', recommended: true, ready: true, foundCount: 4,
    files: { checkpoint: 'int8-ckpt', textEncoder: 'int8-te', videoVae: 'vv', audioVae: 'av' },
  })
  assert.equal(pickAutoFillStack([readyNonRec, partialRec]).id, 'int8')
  assert.equal(pickAutoFillStack([readyNonRec, partialRec, readyRec]).id, 'int8')
  assert.equal(pickAutoFillStack([readyNonRec, partialRec, readyRec]).ready, true)
  // Recommended stack with no local files falls back to the available stack.
  const emptyRec = stack({ id: 'int8', recommended: true, ready: false, partial: false, foundCount: 0 })
  assert.equal(pickAutoFillStack([emptyRec, readyNonRec]).id, 'int4')
  assert.equal(pickAutoFillStack([emptyRec]), null)
  assert.equal(pickAutoFillStack([]), null)
  assert.equal(pickAutoFillStack(null), null)
})

test('pickAutoFillStack ignores unsupported stacks even when they contain files', () => {
  const unsupported = stack({
    id: 'nvfp4', supported: false, recommended: true, ready: true, foundCount: 4,
    files: { checkpoint: 'nvfp4-ckpt' },
  })
  const fallback = stack({
    id: 'int4', supported: true, ready: true, foundCount: 4,
    files: { checkpoint: 'int4-ckpt', textEncoder: 'int4-te', videoVae: 'vv', audioVae: 'av' },
  })
  assert.equal(pickAutoFillStack([unsupported, fallback]).id, 'int4')
  assert.equal(pickAutoFillStack([unsupported]), null)
})

test('buildAutoFilledDraft fills empty slots and adds the recommended LoRA', () => {
  const draft = {
    id: '',
    kind: 'pika',
    name: '',
    files: { checkpoint: '', textEncoder: '', videoVae: '', audioVae: '' },
    loras: [],
    params: {},
  }
  const autoStack = stack({
    recommended: true,
    ready: true,
    foundCount: 4,
    files: {
      checkpoint: 'D:/m/diffusion_models/fl2va-int8.safetensors',
      textEncoder: 'D:/m/text_encoders/qwen-int8.safetensors',
      videoVae: 'D:/m/vae/video-vae.safetensors',
      audioVae: 'D:/m/vae/audio-vae.safetensors',
    },
    recommendedLora: { path: 'D:/m/loras/pika_fl2va.safetensors', strength: 1, apply: 'fold' },
  })
  const out = buildAutoFilledDraft(draft, autoStack, 'fl')
  assert.deepEqual(out.filledRoles, ['checkpoint', 'textEncoder', 'videoVae', 'audioVae'])
  assert.equal(out.draft.files.checkpoint, 'D:/m/diffusion_models/fl2va-int8.safetensors')
  assert.deepEqual(out.draft.loras, [{ path: 'D:/m/loras/pika_fl2va.safetensors', strength: 1, apply: 'fold' }])
  assert.equal(out.missingLora, '')
  assert.equal(out.draft.kind, 'pika')
  // Original draft is not mutated.
  assert.equal(draft.files.checkpoint, '')
  assert.deepEqual(draft.loras, [])
})

test('buildAutoFilledDraft only fills empty slots and respects existing LoRAs', () => {
  const draft = {
    id: '',
    kind: 'pika',
    name: 'Existing',
    files: { checkpoint: 'D:/keep/checkpoint.safetensors', textEncoder: '', videoVae: '', audioVae: '' },
    loras: [{ path: 'D:/keep/pika_h3_fl2va.safetensors', strength: 1, apply: 'fold' }],
    params: {},
  }
  const autoStack = stack({
    recommended: true,
    ready: true,
    foundCount: 4,
    files: {
      checkpoint: 'D:/m/new-checkpoint.safetensors',
      textEncoder: 'D:/m/text-encoder.safetensors',
      videoVae: 'D:/m/video-vae.safetensors',
      audioVae: 'D:/m/audio-vae.safetensors',
    },
    recommendedLora: { path: 'D:/m/pika.safetensors', strength: 1, apply: 'fold' },
  })
  const out = buildAutoFilledDraft(draft, autoStack, 'fl')
  assert.equal(out.draft.files.checkpoint, 'D:/keep/checkpoint.safetensors')
  assert.equal(out.draft.files.textEncoder, 'D:/m/text-encoder.safetensors')
  assert.deepEqual(out.filledRoles, ['textEncoder', 'videoVae', 'audioVae'])
  assert.equal(out.addedLora, null)
  assert.equal(out.missingLora, '')
  assert.deepEqual(out.draft.loras, draft.loras)
  assert.equal(out.draft.name, 'Existing')
})

test('buildAutoFilledDraft switches upscale family kind and uses branch fallback for INT4 LoRAs', () => {
  const upscaleDraft = {
    id: '',
    kind: 'relayvsr',
    name: '',
    files: { upscaler: '', upscalerVae: '' },
    loras: [],
    params: {},
  }
  const seedvr = stack({
    id: 'seedvr2',
    kind: 'seedvr2',
    tier: 'seedvr2',
    recommended: false,
    ready: true,
    foundCount: 2,
    requiredCount: 2,
    files: { upscaler: 'D:/m/upscale_models/seedvr2.safetensors', upscalerVae: 'D:/m/vae/ema_vae_fp16.safetensors' },
  })
  const upOut = buildAutoFilledDraft(upscaleDraft, seedvr, 'upscale')
  assert.equal(upOut.draft.kind, 'seedvr2')
  assert.equal(upOut.draft.files.upscaler, 'D:/m/upscale_models/seedvr2.safetensors')
  assert.equal(upOut.draft.files.upscalerVae, 'D:/m/vae/ema_vae_fp16.safetensors')

  const flDraft = {
    id: '',
    kind: 'pika',
    name: '',
    files: { checkpoint: '', textEncoder: '', videoVae: '', audioVae: '' },
    loras: [],
    params: {},
  }
  const int4Stack = stack({
    id: 'int4',
    tier: 'int4',
    loraApply: 'branch',
    ready: true,
    foundCount: 4,
    files: { checkpoint: 'D:/m/ckpt.safetensors', textEncoder: 'D:/m/te.safetensors', videoVae: 'D:/m/vv.safetensors', audioVae: 'D:/m/av.safetensors' },
    recommendedLora: { path: 'D:/m/loras/pika_fl2va.safetensors' },
  })
  const flOut = buildAutoFilledDraft(flDraft, int4Stack, 'fl')
  assert.deepEqual(flOut.draft.loras, [{ path: 'D:/m/loras/pika_fl2va.safetensors', strength: 1, apply: 'branch' }])
  assert.deepEqual(flOut.addedLora, { path: 'D:/m/loras/pika_fl2va.safetensors', strength: 1, apply: 'branch' })
})

test('buildAutoFilledDraft skips standalone LoRAs for non-accelerated kinds', () => {
  const draft = {
    id: '',
    kind: 'standard',
    name: '',
    files: { checkpoint: '', textEncoder: '', videoVae: '', audioVae: '' },
    loras: [],
    params: {},
  }
  const autoStack = stack({
    ready: true,
    foundCount: 4,
    files: { checkpoint: 'D:/m/ckpt.safetensors', textEncoder: 'D:/m/te.safetensors', videoVae: 'D:/m/vv.safetensors', audioVae: 'D:/m/av.safetensors' },
    recommendedLora: { path: 'D:/m/loras/pika_fl2va.safetensors', strength: 1, apply: 'fold' },
  })
  const out = buildAutoFilledDraft(draft, autoStack, 'fl')
  assert.equal(out.addedLora, null)
  assert.deepEqual(out.draft.loras, [])
  assert.equal(out.missingLora, '')
  assert.equal(out.filledRoles.length, 4)
})

test('buildAutoFilledDraft reports missing required LoRAs for accelerated kinds', () => {
  const baseDraft = {
    id: '',
    kind: 'pika',
    name: '',
    files: { checkpoint: '', textEncoder: '', videoVae: '', audioVae: '' },
    loras: [],
    params: {},
  }
  const readyStack = stack({
    recommended: true,
    ready: true,
    foundCount: 4,
    files: {
      checkpoint: 'D:/m/ckpt.safetensors',
      textEncoder: 'D:/m/te.safetensors',
      videoVae: 'D:/m/vv.safetensors',
      audioVae: 'D:/m/av.safetensors',
    },
  })
  const pikaOut = buildAutoFilledDraft(baseDraft, readyStack, 'fl')
  assert.equal(pikaOut.missingLora, 'pikaLora')
  assert.deepEqual(pikaOut.draft.loras, [])

  const anyflowOut = buildAutoFilledDraft(Object.assign({}, baseDraft, { kind: 'anyflow2' }), readyStack, 'fl')
  assert.equal(anyflowOut.missingLora, 'anyflowLora')
  const anyflowOk = buildAutoFilledDraft(
    Object.assign({}, baseDraft, { kind: 'anyflow2' }),
    Object.assign({}, readyStack, { recommendedLora: { path: 'D:/m/loras/anyflow2_h3_fl2va.safetensors' } }),
    'fl',
  )
  assert.equal(anyflowOk.missingLora, '')

  const lxOut = buildAutoFilledDraft(Object.assign({}, baseDraft, { kind: 'lightx2v' }), readyStack, 'fl')
  assert.equal(lxOut.missingLora, 'lightx2vLora')
  const pih3Out = buildAutoFilledDraft(Object.assign({}, baseDraft, { kind: 'pih3' }), readyStack, 'fl')
  assert.equal(pih3Out.missingLora, 'pih3Lora')
  assert.equal(missingRequiredLoraRole('fl', Object.assign({}, baseDraft, { kind: 'pih3' }), [{ path: 'D:/m/loras/pika_h3_fl2va.safetensors' }]), 'pih3Lora')
  assert.equal(missingRequiredLoraRole('fl', Object.assign({}, baseDraft, { kind: 'pih3' }), [{ path: 'D:/m/loras/pi_h3_1_5_4step_adapter/diffusion_pytorch_model.safetensors' }]), '')
  const pih3Ok = buildAutoFilledDraft(
    Object.assign({}, baseDraft, { kind: 'pih3', loras: [{ path: 'D:/m/loras/pi_h3_1_5_4step_adapter/diffusion_pytorch_model.safetensors', strength: 1, apply: 'fold' }] }),
    readyStack,
    'fl',
  )
  assert.equal(pih3Ok.missingLora, '')
  assert.equal(missingRequiredLoraRole('fl', baseDraft, [{ path: 'D:/m/loras/pika_h3_fl2va.safetensors' }]), '')
  assert.equal(missingRequiredLoraRole('fl', Object.assign({}, baseDraft, { kind: 'latent', latentRecipe: 'pika' }), []), 'pikaLora')
  assert.equal(missingRequiredLoraRole('fl', Object.assign({}, baseDraft, { kind: 'standard' }), []), '')
})
