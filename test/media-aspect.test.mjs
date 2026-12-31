import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AUTO_ASPECT,
  parseRatioPreset,
  parseDimsText,
  firstAutoAspectSource,
  resolveAspectParts,
  aspectPreviewRect,
  formatAspectRatio,
} from '../src/client/media-aspect.js'

test('parseRatioPreset accepts valid W:H presets and rejects auto/invalid values', () => {
  assert.deepEqual(parseRatioPreset('16:9'), [16, 9])
  assert.deepEqual(parseRatioPreset('9:16'), [9, 16])
  assert.equal(parseRatioPreset(AUTO_ASPECT), null)
  assert.equal(parseRatioPreset(''), null)
  assert.equal(parseRatioPreset('0:16'), null)
  assert.equal(parseRatioPreset('16:9:1'), null)
  assert.equal(parseRatioPreset('wide'), null)
})

test('parseDimsText reads slot dimension text with either multiplication sign', () => {
  assert.deepEqual(parseDimsText('1920×1080'), { w: 1920, h: 1080 })
  assert.deepEqual(parseDimsText('736x1312'), { w: 736, h: 1312 })
  assert.deepEqual(parseDimsText(' 640 X 480 '), { w: 640, h: 480 })
  assert.equal(parseDimsText(''), null)
  assert.equal(parseDimsText('0×480'), null)
  assert.equal(parseDimsText('1920'), null)
})

test('firstAutoAspectSource picks the first filled field and reports pending dims', () => {
  const fields = ['first', 'last', 'ref1']
  const shot = { first: '', last: 'D:/in/last.png', ref1: 'D:/in/ref1.png' }
  const known = firstAutoAspectSource(shot, fields, (field) => (
    field === 'last' ? { w: 1280, h: 720 } : null
  ))
  assert.deepEqual(known, { field: 'last', path: 'D:/in/last.png', w: 1280, h: 720 })

  // No dims yet: the slot still wins so the ratio does not jump to ref1.
  const pending = firstAutoAspectSource(shot, fields, () => null)
  assert.deepEqual(pending, { field: 'last', path: 'D:/in/last.png', w: 0, h: 0 })

  assert.equal(firstAutoAspectSource({ first: '', last: '' }, fields, () => null), null)
  assert.equal(firstAutoAspectSource(null, fields, () => null), null)
})

test('firstAutoAspectSource resolves reference videos through the same slot order', () => {
  const fields = ['ref1', 'ref2']
  const shot = { ref1: 'D:/in/clip.mp4', ref2: 'D:/in/pic.png' }
  const source = firstAutoAspectSource(shot, fields, (field, path) => (
    path.endsWith('.mp4') ? { w: 1080, h: 1920 } : { w: 512, h: 512 }
  ))
  assert.deepEqual(source, { field: 'ref1', path: 'D:/in/clip.mp4', w: 1080, h: 1920 })
})

test('resolveAspectParts prefers presets, then auto source dims, then fallback', () => {
  const auto = { w: 1920, h: 1080 }
  assert.deepEqual(resolveAspectParts('9:16', auto, [9, 16]), [9, 16])
  assert.deepEqual(resolveAspectParts(AUTO_ASPECT, auto, [9, 16]), [1920, 1080])
  assert.deepEqual(resolveAspectParts(AUTO_ASPECT, { w: 0, h: 0 }, [9, 16]), [9, 16])
  assert.deepEqual(resolveAspectParts(AUTO_ASPECT, null, [16, 9]), [16, 9])
  assert.deepEqual(resolveAspectParts(AUTO_ASPECT, null, undefined), [9, 16])
})

test('aspectPreviewRect fits the frame inside the box and preserves shape', () => {
  assert.deepEqual(aspectPreviewRect(1376, 768, 40), { w: 40, h: 22 })
  assert.deepEqual(aspectPreviewRect(768, 1376, 40), { w: 22, h: 40 })
  assert.deepEqual(aspectPreviewRect(1024, 1024, 40), { w: 40, h: 40 })
  assert.deepEqual(aspectPreviewRect(4000, 100, 40), { w: 40, h: 4 })
  assert.equal(aspectPreviewRect(0, 768, 40), null)
  assert.equal(aspectPreviewRect(1376, 768, 0), null)
})

test('formatAspectRatio uses familiar ratio labels instead of awkward reductions', () => {
  assert.equal(formatAspectRatio(1184, 896), '约4:3')
  assert.equal(formatAspectRatio(1184, 896, 'en'), '≈ 4:3')
  assert.equal(formatAspectRatio(1376, 768), '约16:9')
  assert.equal(formatAspectRatio(1920, 1080), '16:9')
  assert.equal(formatAspectRatio(1024, 1024), '1:1')
  assert.equal(formatAspectRatio(768, 1376), '约9:16')
  assert.equal(formatAspectRatio(1000, 400), '5:2')
  assert.equal(formatAspectRatio(0, 1080), '')
  assert.equal(formatAspectRatio(1920, ''), '')
})
