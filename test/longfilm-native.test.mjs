import test from 'node:test'
import assert from 'node:assert/strict'

import {
  MAX_STORYBOARD_SHOTS,
  normalizeWindowBlend,
  validateWindowConfig,
  splitWindowPromptBeats,
  validateShotsArray,
} from '../src/server/longfilm-native.js'

test('normalizeWindowBlend supports auto, average, pin, and warmup', () => {
  assert.equal(normalizeWindowBlend('').value, 'auto')
  assert.equal(normalizeWindowBlend('average').value, 'average')
  assert.equal(normalizeWindowBlend('pin:5').value, 'pin:5')
  assert.equal(normalizeWindowBlend('pin:full').value, 'pin:full')
  assert.equal(normalizeWindowBlend('warmup:4:5').value, 'warmup:4:5')
  assert.equal(normalizeWindowBlend('warmup:0:5').ok, false)
  assert.equal(normalizeWindowBlend('pin:3').ok, false)
  assert.equal(normalizeWindowBlend('bogus').ok, false)
})

test('validateWindowConfig enforces hard conflicts and multistep sampler warning', () => {
  const ok = validateWindowConfig({
    windowFrames: 124,
    windowOverlap: 34,
    windowBlend: 'warmup:4:5',
    windowRope: 'global',
  }, { kind: 'standard', sampler: 'euler', cfgScale: 1 })
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.options, [
    'window-frames=124',
    'window-overlap=34',
    'window-blend=warmup:4:5',
    'window-rope=global',
  ])

  const bad = validateWindowConfig({ windowFrames: 124 }, {
    kind: 'dwd',
    hasControlnet: true,
    spectralOn: true,
    latentActive: true,
    latentMode: 'split',
    cfgScale: 2,
    hasGuidance: true,
    keyframeUntil: 0.5,
    sampler: 'dpmpp_2m',
  })
  assert.equal(bad.ok, false)
  assert.ok(bad.errors.length >= 7)
  assert.equal(bad.warnings.length, 1)

  // Explicit average/warmup + multistep sampler is a hard error; overlap>=frames rejected; inactive emits no options
  const multiErr = validateWindowConfig({ windowFrames: 124, windowOverlap: 124, windowBlend: 'warmup:4:5' }, { sampler: 'dpmpp_2m' })
  assert.equal(multiErr.ok, false)
  assert.ok(multiErr.errors.some((e) => e.includes('window-overlap')))
  assert.ok(multiErr.errors.some((e) => e.includes('dpmpp_2m')))
  const inactive = validateWindowConfig({ windowFrames: 0, windowOverlap: 34, windowBlend: 'average', windowRope: 'global' })
  assert.equal(inactive.ok, true)
  assert.deepEqual(inactive.options, [])
})

test('splitWindowPromptBeats requires whitespace around ||', () => {
  assert.deepEqual(splitWindowPromptBeats('A || B || C').beats, ['A', 'B', 'C'])
  assert.ok(splitWindowPromptBeats('A||B').warning.includes('||'))
})

test('validateShotsArray checks max 64, required prompt, and mutexes', () => {
  assert.equal(validateShotsArray([]).ok, false)
  assert.equal(validateShotsArray(new Array(MAX_STORYBOARD_SHOTS + 1).fill({ prompt: 'x' })).ok, false)
  assert.equal(validateShotsArray([{ prompt: 'a' }], { hasTopLevelPrompt: true }).ok, false)
  assert.equal(validateShotsArray([{ prompt: 'a' }], { isRemix: true }).ok, false)
  assert.equal(validateShotsArray([{ prompt: 'a', frames: 73, seconds: 3 }]).ok, false)

  const ok = validateShotsArray([
    { prompt: 'shot 1', seconds: 5, chain: true },
    { prompt: 'shot 2', frames: 73, refmod: 'hero:0.8' },
  ])
  assert.equal(ok.ok, true)
  assert.equal(ok.normalized.length, 2)
  assert.equal(ok.normalized[1].refmod, 'hero:0.8')
})
