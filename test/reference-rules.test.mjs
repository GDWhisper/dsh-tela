import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_IMAGE_REFS,
  MAX_VIDEO_REFS,
  MAX_AUDIO_REFS,
  classifyRefMediaExt,
  roundUpH3Frames,
  checkRemakeGuideDuration,
  normalizeRefWindowSpec,
  validateRefSizeModifier,
  validateRefItems,
  buildRefJsonItem,
  parsePinsSpec,
  validatePinsSpec,
} from '../src/server/reference-rules.js'

test('classifyRefMediaExt matches upstream whitelist and rejects unsupported video containers', () => {
  assert.equal(classifyRefMediaExt('a.png'), 'image')
  assert.equal(classifyRefMediaExt('b.JPG'), 'image')
  assert.equal(classifyRefMediaExt('c.bmp'), 'image')
  assert.equal(classifyRefMediaExt('v.mp4'), 'video')
  assert.equal(classifyRefMediaExt('v.mov'), 'video')
  assert.equal(classifyRefMediaExt('v.avi'), 'video')
  assert.equal(classifyRefMediaExt('a.aac'), 'audio')
  assert.equal(classifyRefMediaExt('a.wav'), 'audio')
  // Rejected by Tela v0.6.1 classify_media_ext
  assert.equal(classifyRefMediaExt('bad.m4v'), '')
  assert.equal(classifyRefMediaExt('bad.wmv'), '')
  assert.equal(classifyRefMediaExt('bad.flv'), '')
  assert.equal(classifyRefMediaExt('bad.ts'), '')
})

test('validateRefItems enforces 16/16/16 limits and modifier restrictions without silent truncation', () => {
  const imgs = Array.from({ length: MAX_IMAGE_REFS }, (_, i) => `img_${i}.png`)
  assert.equal(validateRefItems(imgs, []).ok, true)
  const overImgs = [...imgs, 'img_extra.png']
  assert.equal(validateRefItems(overImgs, []).ok, false)

  const vids = Array.from({ length: MAX_VIDEO_REFS + 1 }, (_, i) => `vid_${i}.mp4`)
  assert.equal(validateRefItems(vids, []).ok, false)

  const auds = Array.from({ length: MAX_AUDIO_REFS + 1 }, (_, i) => `aud_${i}.wav`)
  assert.equal(validateRefItems([], auds).ok, false)

  // Audio forbids size, window, and promptOnly
  assert.equal(validateRefItems([{ path: 'a.wav', size: '0.5mp' }]).ok, false)
  assert.equal(validateRefItems([{ path: 'a.wav', window: '0-1' }]).ok, false)
  assert.equal(validateRefItems([{ path: 'a.wav', promptOnly: true }]).ok, false)

  // Video forbids WxH, match, max
  assert.equal(validateRefSizeModifier('512x512', 'video').error !== '', true)
  assert.equal(validateRefSizeModifier('match', 'video').error !== '', true)
  assert.equal(validateRefSizeModifier('max', 'video').error !== '', true)
  assert.equal(validateRefSizeModifier('0.5mp', 'video').error, '')

  // Image allows match/max/WxH/mp
  assert.equal(validateRefSizeModifier('match', 'image').normalized, 'match')
  assert.equal(validateRefSizeModifier('max', 'image').normalized, 'max')
  assert.equal(validateRefSizeModifier('512x512', 'image').normalized, '512x512')
  assert.equal(validateRefSizeModifier('0.5mp', 'image').normalized, '0.5mp')
  assert.equal(validateRefSizeModifier('bad:val', 'image').error !== '', true)

  // Window scope normalization & 0..63 bound
  assert.equal(normalizeRefWindowSpec('w0..2').normalized, '0-2')
  assert.equal(normalizeRefWindowSpec('0,2,63').normalized, '0,2,63')
  assert.equal(normalizeRefWindowSpec('0-64').error !== '', true)
  assert.equal(normalizeRefWindowSpec('5-2').error !== '', true)

  // buildRefJsonItem returns plain URI when no modifiers, object otherwise
  assert.equal(buildRefJsonItem('data:image/png;base64,AAA', {}), 'data:image/png;base64,AAA')
  assert.deepEqual(
    buildRefJsonItem('data:image/png;base64,AAA', { size: '0.5mp', window: '0-1', promptOnly: true }),
    { data: 'data:image/png;base64,AAA', size: '0.5mp', window: '0-1', prompt_only: true },
  )
})

test('parsePinsSpec and validatePinsSpec mirror upstream options.cpp and geometry.cpp', () => {
  assert.equal(parsePinsSpec('').normalized, '')
  assert.equal(parsePinsSpec('none').normalized, '')
  assert.equal(parsePinsSpec('off').normalized, '')
  assert.equal(parsePinsSpec('0, x, -, 12').normalized, '0,none,none,12')
  assert.equal(parsePinsSpec('-1, 0').error !== '', true)

  const twoPics = [{ path: 'a.png', promptOnly: false }, { path: 'b.png', promptOnly: false }]
  assert.equal(validatePinsSpec({ rawPins: '0,none', imageRefs: twoPics, frames: 73 }).ok, true)
  assert.equal(validatePinsSpec({ rawPins: '0,10', imageRefs: twoPics, frames: 73 }).ok, true)
  // Mismatched count (including promptOnly images!)
  assert.equal(validatePinsSpec({ rawPins: '0', imageRefs: twoPics, frames: 73 }).ok, false)
  // All none rejected
  assert.equal(validatePinsSpec({ rawPins: 'none,none', imageRefs: twoPics, frames: 73 }).ok, false)
  // Duplicate pin
  assert.equal(validatePinsSpec({ rawPins: '10,10', imageRefs: twoPics, frames: 73 }).ok, false)
  // First/last collisions
  assert.equal(validatePinsSpec({ rawPins: '0,10', imageRefs: twoPics, frames: 73, hasFirst: true }).ok, false)
  assert.equal(validatePinsSpec({ rawPins: '10,72', imageRefs: twoPics, frames: 73, hasLast: true }).ok, false)
  // Facefix conflict
  assert.equal(validatePinsSpec({ rawPins: '10,none', imageRefs: twoPics, frames: 73, facefix: true }).ok, false)
  // promptOnly image cannot be pinned
  assert.equal(validatePinsSpec({
    rawPins: '10,none',
    imageRefs: [{ path: 'a.png', promptOnly: true }, { path: 'b.png', promptOnly: false }],
    frames: 73,
  }).ok, false)
  // promptOnly image with remake rejected even when unpinned
  assert.equal(validatePinsSpec({
    rawPins: 'none,10',
    imageRefs: [{ path: 'a.png', promptOnly: true }, { path: 'b.png', promptOnly: false }],
    frames: 73,
    remake: true,
  }).ok, false)
  // Out-of-range frame
  assert.equal(validatePinsSpec({ rawPins: '73,none', imageRefs: twoPics, frames: 73 }).ok, false)
})

test('roundUpH3Frames and checkRemakeGuideDuration follow 17k+5 and 24fps tolerance', () => {
  assert.equal(roundUpH3Frames(5), 5)
  assert.equal(roundUpH3Frames(6), 22)
  assert.equal(roundUpH3Frames(22), 22)
  assert.equal(roundUpH3Frames(73), 73)
  assert.equal(checkRemakeGuideDuration({ targetFrames: 73, guideDurationSec: 3.05 }).ok, true)
  assert.equal(checkRemakeGuideDuration({ targetFrames: 73, guideDurationSec: 2.0 }).ok, false)
})
