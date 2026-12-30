import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createDownloadSpeedTracker,
  formatDownloadSpeed,
  SPEED_WINDOW_MS,
} from '../src/server/download-speed.js'

const MB = 1048576

function fakeClock(startAt = 0) {
  let t = startAt
  return {
    now: () => t,
    advance: (ms) => { t += ms },
  }
}

test('measures steady download rate in bytes per second over a sliding window', () => {
  const clock = fakeClock()
  const tracker = createDownloadSpeedTracker({ now: clock.now })
  assert.equal(tracker.sample(0), 0)
  clock.advance(500)
  assert.equal(tracker.sample(5 * MB), 10 * MB)
  clock.advance(500)
  assert.equal(tracker.sample(10 * MB), 10 * MB)
  clock.advance(1000)
  assert.equal(tracker.sample(20 * MB), 10 * MB)
})

test('smooths bursty throughput instead of jumping on a single interval', () => {
  const clock = fakeClock()
  const tracker = createDownloadSpeedTracker({ now: clock.now })
  tracker.sample(0)
  clock.advance(500)
  const burst = tracker.sample(20 * MB) // 40 MB/s burst
  clock.advance(500)
  const afterSlow = tracker.sample(21 * MB) // only 2 MB/s in the latest 0.5s
  assert.equal(burst, 40 * MB)
  assert.ok(afterSlow > 10 * MB && afterSlow < burst, `windowed rate ${afterSlow} should sit between intervals`)
})

test('decays toward zero during a download stall once the window fills', () => {
  const clock = fakeClock()
  const tracker = createDownloadSpeedTracker({ windowMs: 2000, now: clock.now })
  tracker.sample(0)
  clock.advance(500)
  tracker.sample(10 * MB)
  clock.advance(500)
  const stillMoving = tracker.sample(20 * MB)
  assert.ok(stillMoving > 0)
  // Stall for 5 seconds at the same byte count.
  for (let i = 0; i < 10; i += 1) {
    clock.advance(500)
    tracker.sample(20 * MB)
  }
  assert.equal(tracker.sample(20 * MB), 0)
})

test('resets cleanly when received bytes drop on mirror switch or retry', () => {
  const clock = fakeClock()
  const tracker = createDownloadSpeedTracker({ now: clock.now })
  tracker.sample(0)
  clock.advance(1000)
  assert.ok(tracker.sample(50 * MB) > 0)

  // Counter restarts from 0 without an explicit reset() call.
  clock.advance(500)
  assert.equal(tracker.sample(0), 0)
  clock.advance(1000)
  assert.equal(tracker.sample(25 * MB), 25 * MB)

  tracker.reset()
  assert.equal(tracker.sample(100 * MB), 0, 'explicit reset drops prior baseline')
})

test('handles sub-window timestamps and non-finite inputs without throwing or NaN', () => {
  const clock = fakeClock(1000)
  const tracker = createDownloadSpeedTracker({ now: clock.now })
  tracker.sample(0)
  clock.advance(50) // below min sample gap
  tracker.sample(1 * MB)
  clock.advance(200)
  const bps = tracker.sample(2 * MB)
  assert.ok(Number.isFinite(bps) && bps >= 0)

  clock.advance(500)
  assert.ok(Number.isFinite(tracker.sample(Number.NaN)))
  assert.ok(Number.isFinite(tracker.sample(-100)))
  assert.ok(Number.isFinite(tracker.sample(Infinity)))
})

test('keeps up with dense stream-chunk callbacks every few milliseconds', () => {
  const clock = fakeClock()
  const tracker = createDownloadSpeedTracker({ now: clock.now })
  // 10,240,000 B/s streamed in 102,400-byte writes every 10 ms (below minSampleGapMs).
  let bytes = 0
  for (let step = 0; step < 400; step += 1) {
    bytes += 102400
    clock.advance(10)
    tracker.sample(bytes)
  }
  const measured = tracker.sample(bytes)
  assert.ok(Math.abs(measured - 10240000) < 0.05 * MB, `expected ~10,240,000 B/s, got ${measured} B/s`)
})

test('formatDownloadSpeed renders MB/s with one decimal and clamps invalid values', () => {
  assert.equal(formatDownloadSpeed(12.34 * MB), '12.3 MB/s')
  assert.equal(formatDownloadSpeed(512 * 1024), '0.5 MB/s')
  assert.equal(formatDownloadSpeed(0), '0.0 MB/s')
  assert.equal(formatDownloadSpeed(-100), '0.0 MB/s')
  assert.equal(formatDownloadSpeed(undefined), '0.0 MB/s')
  assert.equal(formatDownloadSpeed(Number.NaN), '0.0 MB/s')
  assert.ok(SPEED_WINDOW_MS >= 1000)
})
