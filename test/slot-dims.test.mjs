import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getSlotDims,
  setSlotDims,
  clearSlotDims,
  clearShotDims,
} from '../src/client/slot-dims.js'

test('getSlotDims hides dimensions when slot is empty or file path changed', () => {
  const map = { 's1:ref1': { path: 'D:/in/a.png', text: '320×180' } }
  assert.equal(getSlotDims(map, 's1:ref1', 'D:/in/a.png'), '320×180')
  assert.equal(getSlotDims(map, 's1:ref1', ''), '')
  assert.equal(getSlotDims(map, 's1:ref1', 'D:/in/b.png'), '')
  assert.equal(getSlotDims(map, 's1:ref1', 'D:/in/clip.mp4'), '')
  assert.equal(getSlotDims(map, 's1:missing', 'D:/in/a.png'), '')
})

test('setSlotDims records matching dimensions and avoids redundant clones', () => {
  const first = setSlotDims({}, 's1:first', 'D:/in/a.png', 1280, 720)
  assert.deepEqual(first, { 's1:first': { path: 'D:/in/a.png', text: '1280×720' } })
  const same = setSlotDims(first, 's1:first', 'D:/in/a.png', 1280, 720)
  assert.equal(same, first)
  const replaced = setSlotDims(first, 's1:first', 'D:/in/b.png', 640, 480)
  assert.deepEqual(replaced, { 's1:first': { path: 'D:/in/b.png', text: '640×480' } })
})

test('setSlotDims clears only the matching path on invalid/error dimensions', () => {
  const map = { 's1:ref1': { path: 'D:/in/new.png', text: '800×600' } }
  // Late error from an older image must not wipe the newer image's dims.
  assert.equal(setSlotDims(map, 's1:ref1', 'D:/in/old.png', 0, 0), map)
  // Error for the active image clears the entry.
  assert.deepEqual(setSlotDims(map, 's1:ref1', 'D:/in/new.png', 0, 0), {})
  // Empty file path does not wipe an unrelated active entry.
  assert.equal(setSlotDims(map, 's1:ref1', '', 320, 180), map)
})

test('clearSlotDims supports unconditional clear and path-guarded clear', () => {
  const map = {
    's1:ref1': { path: 'D:/in/a.png', text: '320×180' },
    's1:ref2': { path: 'D:/in/b.png', text: '640×360' },
  }
  assert.equal(clearSlotDims(map, 's1:ref1', 'D:/in/other.png'), map)
  const clearedOne = clearSlotDims(map, 's1:ref1')
  assert.deepEqual(clearedOne, { 's1:ref2': { path: 'D:/in/b.png', text: '640×360' } })
  assert.equal(clearSlotDims(clearedOne, 's1:ref1'), clearedOne)
})

test('clearShotDims removes only keys belonging to the deleted shot', () => {
  const map = {
    's1:first': { path: 'D:/in/a.png', text: '320×180' },
    's1:ref1': { path: 'D:/in/b.png', text: '640×360' },
    's10:ref1': { path: 'D:/in/c.png', text: '512×512' },
    's2:first': { path: 'D:/in/d.png', text: '1024×1024' },
  }
  const pruned = clearShotDims(map, 's1')
  assert.deepEqual(pruned, {
    's10:ref1': { path: 'D:/in/c.png', text: '512×512' },
    's2:first': { path: 'D:/in/d.png', text: '1024×1024' },
  })
  assert.equal(clearShotDims(pruned, 's99'), pruned)
})
