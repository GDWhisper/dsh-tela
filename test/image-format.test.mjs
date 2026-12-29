import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parseImageBatchCount,
  resolveImageSeed,
  parseImageOutputCompression,
  encodedImageDimensions,
} from '../src/server/image-format.js'

import { makeTestJpeg, makeTestWebpLossless } from './helpers/image-fixtures.mjs'

test('parseImageBatchCount defaults to 1 and enforces integer range 1..10', () => {
  assert.equal(parseImageBatchCount(undefined), 1)
  assert.equal(parseImageBatchCount(''), 1)
  assert.equal(parseImageBatchCount(null), 1)
  assert.equal(parseImageBatchCount(1), 1)
  assert.equal(parseImageBatchCount('10'), 10)
  for (const bad of [0, 11, -1, 2.5, '2.5', 'abc', NaN, Infinity]) {
    assert.throws(() => parseImageBatchCount(bad), (error) => error.status === 400 && error.statusCode === 400)
  }
})

test('resolveImageSeed treats blank, -1 and 0 as random and keeps reproducible non-zero base seeds', () => {
  for (const raw of ['', '-1', '0', 0, undefined, null]) {
    const info = resolveImageSeed(raw, () => 424242)
    assert.deepEqual(info, { seed: '424242', seedNumber: 424242, randomSeed: true })
  }
  // A fixed positive seed is kept verbatim and not flagged random.
  assert.deepEqual(resolveImageSeed('1000'), { seed: '1000', seedNumber: 1000, randomSeed: false })
  // Random draws in batch must derive distinct seeds base + i.
  const randomInfo = resolveImageSeed('0')
  const seeds = Array.from({ length: 10 }, (_, i) => randomInfo.seedNumber + i)
  assert.equal(new Set(seeds).size, 10)
  assert.ok(seeds.every((s) => s > 0 && Number.isSafeInteger(s)))
  for (const bad of ['-2', '1.5', 'abc', 'Infinity']) {
    assert.throws(() => resolveImageSeed(bad), (error) => error.status === 400)
  }
  // Fallback when injected generator misbehaves still yields a valid base seed.
  const fallback = resolveImageSeed('0', () => 0)
  assert.ok(fallback.seedNumber >= 1)
})

test('parseImageOutputCompression accepts 0..100 including 0 and omits empty values', () => {
  assert.equal(parseImageOutputCompression(undefined), null)
  assert.equal(parseImageOutputCompression(''), null)
  assert.equal(parseImageOutputCompression(0), 0)
  assert.equal(parseImageOutputCompression('0'), 0)
  assert.equal(parseImageOutputCompression(100), 100)
  for (const bad of [-1, 101, 1.5, 'abc']) {
    assert.throws(() => parseImageOutputCompression(bad), (error) => error.status === 400)
  }
})

test('encodedImageDimensions reads PNG, JPEG (with APP segments) and WebP VP8L headers', () => {
  const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  assert.deepEqual(encodedImageDimensions(tinyPng), { width: 1, height: 1 })
  assert.deepEqual(encodedImageDimensions(makeTestJpeg(640, 360)), { width: 640, height: 360 })
  assert.deepEqual(encodedImageDimensions(makeTestWebpLossless(1024, 512)), { width: 1024, height: 512 })
  assert.equal(encodedImageDimensions(Buffer.from('not an image')), null)
  assert.equal(encodedImageDimensions(makeTestJpeg(10, 10).subarray(0, 25)), null)
})
