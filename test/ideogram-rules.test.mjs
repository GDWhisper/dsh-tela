import test from 'node:test'
import assert from 'node:assert/strict'
import {
  IDEOGRAM_REF_MAX_TOKENS,
  snapIdeogramRefDims,
  ideogramRefTokens,
  validateIdeogramGeometry,
  validateH3ImageSize,
  analyzeSnapback,
} from '../src/server/ideogram-rules.js'

test('Ideogram geometry checks enforce 16-multiple, 256..8192, 4096^2 area, 6:1 aspect, and 20480 ref tokens', () => {
  assert.equal(validateIdeogramGeometry({ width: 1024, height: 1024 }).ok, true)
  assert.equal(validateIdeogramGeometry({ width: 1000, height: 1024 }).ok, false) // not /16
  assert.equal(validateIdeogramGeometry({ width: 128, height: 1024 }).ok, false) // < 256
  assert.equal(validateIdeogramGeometry({ width: 8208, height: 512 }).ok, false) // > 8192
  assert.equal(validateIdeogramGeometry({ width: 4112, height: 4112 }).ok, false) // > 4096^2
  assert.equal(validateIdeogramGeometry({ width: 2048, height: 256 }).ok, false) // 8:1 > 6:1

  const bad = validateIdeogramGeometry({ width: 1000, height: 1000 })
  assert.ok(bad.suggestedSize && bad.suggestedSize.width % 16 === 0 && bad.suggestedSize.height % 16 === 0)

  // Ref token budget: 16MP image = 4096x4096 -> (4096/32)^2 = 16384 tokens
  const oneBig = ideogramRefTokens([{ width: 4096, height: 4096 }])
  assert.equal(oneBig.total, 16384)
  assert.equal(validateIdeogramGeometry({ width: 1024, height: 1024, refDims: [{ width: 4096, height: 4096 }] }).ok, true)
  // Two 4096x4096 refs exceed 20480
  const twoBig = validateIdeogramGeometry({
    width: 1024,
    height: 1024,
    refDims: [{ width: 4096, height: 4096 }, { width: 4096, height: 4096 }],
  })
  assert.equal(twoBig.ok, false)
  assert.ok(twoBig.tokenCount > IDEOGRAM_REF_MAX_TOKENS)

  // Oversized ref dims snap down to <= 16MP aligned to 32
  const snapped = snapIdeogramRefDims(8000, 6000)
  assert.ok(snapped.width % 32 === 0 && snapped.height % 32 === 0)
  assert.ok(snapped.width * snapped.height <= 4096 * 4096)
})

test('validateH3ImageSize enforces positive multiples of 32', () => {
  assert.equal(validateH3ImageSize('').ok, true)
  assert.equal(validateH3ImageSize('1024x1024').ok, true)
  assert.equal(validateH3ImageSize('320x192').ok, true)
  const bad = validateH3ImageSize('320x180')
  assert.equal(bad.ok, false)
  assert.equal(bad.suggestedSize.text, '320x192')
})

test('analyzeSnapback flags silent no-ops for size mismatch, canvas, and unaligned auto ref', () => {
  assert.equal(analyzeSnapback({
    enabled: true, hasCanvas: false, firstRefDims: { width: 1024, height: 1024 }, targetWidth: 1024, targetHeight: 1024,
  }).active, true)

  const mismatch = analyzeSnapback({
    enabled: true, hasCanvas: false, firstRefDims: { width: 1024, height: 1024 }, targetWidth: 1280, targetHeight: 1280,
  })
  assert.equal(mismatch.active, false)
  assert.equal(mismatch.silentNoop, true)
  assert.equal(mismatch.targetSize, '1024x1024')

  const canvasNoop = analyzeSnapback({
    enabled: true, hasCanvas: true, firstRefDims: { width: 1024, height: 1024 }, targetWidth: 1024, targetHeight: 1024,
  })
  assert.equal(canvasNoop.silentNoop, true)

  // Omitting target size makes Ideogram resize back to exact refs[0] dims before snapback
  const unalignedAuto = analyzeSnapback({
    enabled: true, hasCanvas: false, firstRefDims: { width: 1000, height: 1000 }, targetWidth: 0, targetHeight: 0,
  })
  assert.equal(unalignedAuto.active, true)
  assert.equal(unalignedAuto.silentNoop, false)

  assert.equal(analyzeSnapback({
    enabled: false, hasCanvas: false, firstRefDims: { width: 1024, height: 1024 }, targetWidth: 1280, targetHeight: 1280,
  }).silentNoop, false)
})
