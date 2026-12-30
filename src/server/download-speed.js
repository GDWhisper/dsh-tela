// Pure download-speed window tracking and MB/s formatting shared by the server
// installer and the browser bundle. Zero Node built-in imports so one module
// serves both sides of the SSE state stream.

export const SPEED_WINDOW_MS = 3000
const MIN_SAMPLE_GAP_MS = 200
const BYTES_PER_MB = 1048576

// Sliding-window average over cumulative `received` byte counters. A drop in
// `received` (mirror failover or retry restarting from byte 0) resets the window
// so the new attempt never reports a negative or spiked rate.
export function createDownloadSpeedTracker({ windowMs = SPEED_WINDOW_MS, minSampleGapMs = MIN_SAMPLE_GAP_MS, now = () => Date.now() } = {}) {
  const spanLimitMs = Math.max(500, Number(windowMs) || SPEED_WINDOW_MS)
  const minGapMs = Math.max(10, Number(minSampleGapMs) || MIN_SAMPLE_GAP_MS)
  let samples = []
  let lastBps = 0

  function reset() {
    samples = []
    lastBps = 0
  }

  function sample(receivedBytes) {
    const last = samples.length ? samples[samples.length - 1] : null
    const rawNow = Number(now())
    const at = Number.isFinite(rawNow) ? Math.max(rawNow, last ? last.at : 0) : (last ? last.at : 0)
    const parsedBytes = Number(receivedBytes)
    const bytes = Number.isFinite(parsedBytes) && parsedBytes > 0 ? parsedBytes : 0

    // A smaller counter means a fresh attempt (mirror switch or stream retry).
    if (last && bytes < last.bytes) reset()
    const prev = samples.length ? samples[samples.length - 1] : null

    // Immutable window samples recorded at most once per minGapMs; `bytes` and
    // `at` below always use the latest observation so dense stream chunks never
    // stall the baseline timestamp in place.
    if (!prev || at - prev.at >= minGapMs) samples.push({ at, bytes })

    while (samples.length > 1 && at - samples[0].at > spanLimitMs) samples.shift()

    const first = samples[0]
    const spanMs = at - first.at
    if (spanMs < 50) return lastBps

    const deltaBytes = bytes - first.bytes
    lastBps = deltaBytes > 0 ? Math.round((deltaBytes * 1000) / spanMs) : 0
    return lastBps
  }

  return { reset, sample }
}

export function formatDownloadSpeed(speedBps) {
  const value = Number(speedBps)
  const mbPerSec = Number.isFinite(value) && value > 0 ? value / BYTES_PER_MB : 0
  return mbPerSec.toFixed(1) + ' MB/s'
}
