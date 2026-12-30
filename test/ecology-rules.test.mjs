import test from 'node:test'
import assert from 'node:assert/strict'

import {
  CONTROLNET_REQUIRED_KEYS,
  hasControlNetTensorKeys,
  isControlMediaFile,
  validateControlNetSchedule,
  buildControlNetSpec,
  checkControlNetCompatibility,
  validateRefModEntry,
  validateRefModList,
  buildRefModSpec,
  isValidRefModOutputName,
  validateRefModBuildRequest,
  isDialTensorName,
  hasDialTensorKeys,
  validateDialEntry,
  validateDialList,
  buildDialSpec,
} from '../src/server/ecology-rules.js'

test('ControlNet tensor key probe requires all 7 official keys', () => {
  assert.equal(hasControlNetTensorKeys(CONTROLNET_REQUIRED_KEYS), true)
  assert.equal(hasControlNetTensorKeys(CONTROLNET_REQUIRED_KEYS.slice(0, 6)), false)
  assert.equal(hasControlNetTensorKeys([]), false)
})

test('ControlNet schedule & spec builder mirror validate_control_schedule', () => {
  assert.equal(isControlMediaFile('pose.mp4'), true)
  assert.equal(isControlMediaFile('depth.png'), true)
  assert.equal(isControlMediaFile('bad.exe'), false)

  assert.deepEqual(validateControlNetSchedule({ strength: 0, start: 0, end: 1 }), {
    ok: true,
    error: '',
    normalized: { strength: 0, start: 0, end: 1 },
  })
  assert.equal(validateControlNetSchedule({ strength: -0.1, start: 0, end: 1 }).ok, false)
  assert.equal(validateControlNetSchedule({ strength: 1, start: 0.8, end: 0.4 }).ok, false)
  assert.equal(validateControlNetSchedule({ strength: 1, start: 0, end: 1.2 }).ok, false)

  assert.equal(buildControlNetSpec('M:\\models\\model_patches\\cn_v2.safetensors', { strength: 1, start: 0, end: 1 }), 'cn_v2.safetensors')
  assert.equal(buildControlNetSpec('cn_v2.safetensors', { strength: 0.75, start: 0, end: 1 }), 'cn_v2.safetensors:0.75')
  assert.equal(buildControlNetSpec('cn_v2.safetensors', { strength: 0.8, start: 0.1, end: 0.9 }), 'cn_v2.safetensors:0.8:0.1:0.9')
  assert.equal(buildControlNetSpec('C:evil.safetensors', { strength: 1, start: 0, end: 1 }), '')
  assert.equal(buildControlNetSpec('../../evil.safetensors', { strength: 1, start: 0, end: 1 }), '')
  assert.equal(buildControlNetSpec('sub/cn_v2.safetensors', { strength: 1, start: 0, end: 1 }), '')
})

test('ControlNet compatibility enforces full v0.6.1 mutex matrix', () => {
  // Missing media without active controlnet is fine; media without controlnet errors.
  assert.equal(checkControlNetCompatibility({ active: false, hasControlMedia: false }).ok, true)
  assert.equal(checkControlNetCompatibility({ active: false, hasControlMedia: true }).ok, false)

  // Clean H3 INT8 pruned audio-video setup passes (with spark note).
  const okRes = checkControlNetCompatibility({
    active: true,
    pageId: 'fl',
    hasAudio: true,
    ditQuant: 'int8',
    checkpointPath: 'minimax_h3_fl2va_pruned_int8_convrot.safetensors',
    isUnprunedCheckpoint: false,
    hasControlMedia: true,
    requireMedia: true,
    latentActive: true,
    latentMode: 'upscale_only',
    params: { spark: 'on' },
  })
  assert.equal(okRes.ok, true)
  assert.equal(okRes.warnings.length, 1)

  // Reject Ideogram, H3-Image, INT4/NVFP4, unpruned, missing media.
  assert.equal(checkControlNetCompatibility({ active: true, kind: 'ideogram4' }).ok, false)
  assert.equal(checkControlNetCompatibility({ active: true, pageId: 'image', hasAudio: false }).ok, false)
  assert.equal(checkControlNetCompatibility({ active: true, hasAudio: true, ditQuant: 'int4' }).ok, false)
  assert.equal(checkControlNetCompatibility({ active: true, hasAudio: true, checkpointPath: 'h3_nvfp4.safetensors' }).ok, false)
  assert.equal(checkControlNetCompatibility({ active: true, hasAudio: true, isUnprunedCheckpoint: true }).ok, false)
  assert.equal(checkControlNetCompatibility({ active: true, hasAudio: true, requireMedia: true, hasControlMedia: false }).ok, false)

  // Reject all runtime conflicts.
  const bad = checkControlNetCompatibility({
    active: true,
    hasAudio: true,
    ditQuant: 'bf16',
    hasControlMedia: true,
    hasRefLora: true,
    hasDub: true,
    hasCanvas: true,
    latentActive: true,
    latentMode: 'split',
    windowFrames: 85,
    params: {
      'step-cache': 'on',
      reuse: '2',
      'ref-cache': 'auto',
      'ref-tokens': 'pcrg',
      slg: '12:0.5',
      spectral: 'on',
      'capture-hessians': 'dir',
    },
  })
  assert.equal(bad.ok, false)
  assert.ok(bad.errors.length >= 10, `expected >= 10 errors, got ${bad.errors.length}: ${bad.errors.join(' | ')}`)
})

test('RefMod entry/list/spec and build request validation', () => {
  assert.equal(isValidRefModOutputName('hero_char'), true)
  assert.equal(isValidRefModOutputName('hero_char.safetensors'), true)
  assert.equal(isValidRefModOutputName('../escape'), false)
  assert.equal(isValidRefModOutputName('C:drive'), false)

  assert.equal(validateRefModEntry({ id: 'hero', strength: 0, copies: 1 }).ok, true)
  assert.equal(validateRefModEntry({ id: 'hero', strength: 1.1, copies: 1 }).ok, false)
  assert.equal(validateRefModEntry({ id: 'hero', strength: 0.5, copies: 0 }).ok, false)
  assert.equal(validateRefModEntry({ id: 'hero', strength: 0.5, copies: 11 }).ok, false)
  assert.equal(validateRefModEntry({ id: 'a/b', strength: 1, copies: 1 }).ok, false)

  assert.equal(buildRefModSpec({ id: 'hero.safetensors', strength: 1, copies: 1 }), 'hero')
  assert.equal(buildRefModSpec({ id: 'hero', strength: 0.7, copies: 1 }), 'hero:0.7')
  assert.equal(buildRefModSpec({ id: 'hero', strength: 0.7, copies: 3 }), 'hero:0.7:3')
  assert.equal(buildRefModSpec('hero:1:2'), 'hero:1:2')

  assert.equal(validateRefModList([{ id: 'hero' }], { isIdeogram: true }).ok, false)
  assert.equal(validateRefModList([{ id: 'hero', strength: 0.8, copies: 2 }], { isIdeogram: false }).ok, true)

  const buildOk = validateRefModBuildRequest({
    refs: ['M:\\in\\a.png'],
    output: 'hero_v1',
    retention: 'partially_preserved',
    maxSeconds: '12',
    frames: '22',
    size: '0.5mp',
    dtype: 'bf16',
  })
  assert.equal(buildOk.ok, true)
  assert.equal(buildOk.normalized.output, 'hero_v1')
  assert.equal(validateRefModBuildRequest({ refs: [], output: 'x' }).ok, false)
  assert.equal(validateRefModBuildRequest({ refs: ['a.png'], output: 'x', dtype: 'fp8' }).ok, false)
  assert.equal(validateRefModBuildRequest({ refs: ['a.png'], output: 'x', retention: '1.5' }).ok, false)
})

test('Dials tensor probe, spec builder, and Ideogram rejection', () => {
  assert.equal(isDialTensorName('diffusion_model.token_refiner.dials_shift'), true)
  assert.equal(isDialTensorName('token_refiner.dials_shift'), true)
  assert.equal(isDialTensorName('diffusion_model.condition_proj.diff_b'), true)
  assert.equal(isDialTensorName('blocks.0.condition_proj.diff_b'), true)
  assert.equal(isDialTensorName('blocks.0.attn.qkv_proj.lora_A.weight'), false)
  assert.equal(hasDialTensorKeys(['token_refiner.dials_shift']), true)

  assert.equal(validateDialEntry({ name: 'warm', strength: 0, hold: false }).ok, true)
  assert.equal(validateDialEntry({ name: 'warm', strength: -1.5, hold: true }).ok, true)
  assert.equal(validateDialEntry({ name: 'warm', strength: 'abc', hold: false }).ok, false)
  assert.equal(validateDialEntry({ name: 'sub/warm', strength: 1, hold: false }).ok, false)

  assert.equal(buildDialSpec({ name: 'warm.safetensors', strength: 1, hold: false }), 'warm')
  assert.equal(buildDialSpec({ name: 'warm', strength: 0.6, hold: false }), 'warm:0.6')
  assert.equal(buildDialSpec({ name: 'warm', strength: -0.5, hold: true }), 'warm:-0.5:hold')
  assert.equal(buildDialSpec('warm:0.8:hold'), 'warm:0.8:hold')

  assert.equal(validateDialList([{ name: 'warm' }], { isIdeogram: true }).ok, false)
  assert.equal(validateDialList([{ name: 'warm', strength: 1.2, hold: true }], { isIdeogram: false }).ok, true)
})
