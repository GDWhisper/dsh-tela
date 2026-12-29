// Pure validation and header helpers for Tela image batch / format options.

export const IMAGE_BATCH_MIN = 1
export const IMAGE_BATCH_MAX = 10

const MAX_BASE_SEED = 2147483636

function invalid(message) {
  return Object.assign(new Error(message), { status: 400, statusCode: 400 })
}

export function parseImageBatchCount(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return IMAGE_BATCH_MIN
  const text = String(raw).trim()
  if (!/^\d+$/.test(text)) throw invalid('生成张数 n 必须是 1 到 10 的整数')
  const count = Number(text)
  if (!Number.isInteger(count) || count < IMAGE_BATCH_MIN || count > IMAGE_BATCH_MAX) {
    throw invalid('生成张数 n 必须是 1 到 10 的整数')
  }
  return count
}

function defaultRandomBaseSeed() {
  return Math.floor(Math.random() * MAX_BASE_SEED) + 1
}

/**
 * Tela's HTTP image endpoint treats seed=0 as "randomize every image internally"
 * and only returns image bytes, not the seeds it drew. To keep every generated
 * image reproducible while still giving distinct outputs per batch, draw one
 * concrete non-zero base seed here and let Tela derive base + i for item i.
 */
export function resolveImageSeed(raw, randomBaseSeed = defaultRandomBaseSeed) {
  const text = raw === undefined || raw === null ? '' : String(raw).trim()
  const wantsRandom = text === '' || text === '-1' || text === '0'
  if (wantsRandom) {
    let base = Math.floor(Number(randomBaseSeed()))
    if (!Number.isFinite(base) || base < 1 || base > MAX_BASE_SEED) base = defaultRandomBaseSeed()
    return { seed: String(base), seedNumber: base, randomSeed: true }
  }
  if (!/^\d+$/.test(text)) throw invalid('种子必须是非负整数；留空、0 或 -1 表示随机')
  const seedNumber = Number(text)
  if (!Number.isSafeInteger(seedNumber) || seedNumber <= 0) {
    throw invalid('种子必须是非负整数；留空、0 或 -1 表示随机')
  }
  return { seed: String(seedNumber), seedNumber, randomSeed: false }
}

// Tela's output_compression (0..100) maps to JPEG quality and WebP -quality:
// larger means higher fidelity and larger files. Omit when unset so the engine
// uses its own defaults (JPEG q:v=2, WebP quality=95).
export function parseImageOutputCompression(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null
  const text = String(raw).trim()
  if (!/^\d+$/.test(text)) throw invalid('画质参数（output_compression）必须是 0 到 100 的整数')
  const value = Number(text)
  if (!Number.isInteger(value) || value < 0 || value > 100) {
    throw invalid('画质参数（output_compression）必须是 0 到 100 的整数')
  }
  return value
}

export function pngDimensions(buffer) {
  if (!buffer || buffer.length < 24) return null
  if (buffer.readUInt32BE(0) !== 0x89504e47 || buffer.readUInt32BE(4) !== 0x0d0a1a0a) return null
  if (buffer.toString('ascii', 12, 16) !== 'IHDR') return null
  const width = buffer.readUInt32BE(16)
  const height = buffer.readUInt32BE(20)
  return width > 0 && height > 0 ? { width, height } : null
}

function jpegDimensions(buffer) {
  if (!buffer || buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null
  let offset = 2
  while (offset < buffer.length) {
    while (offset < buffer.length && buffer[offset] !== 0xff) offset += 1
    while (offset < buffer.length && buffer[offset] === 0xff) offset += 1
    if (offset >= buffer.length) break
    const marker = buffer[offset]
    offset += 1
    if (marker === 0xd8) continue
    if (marker === 0xd9 || marker === 0xda) return null
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    if (offset + 2 > buffer.length) return null
    const segmentLength = buffer.readUInt16BE(offset)
    if (segmentLength < 2 || offset + segmentLength > buffer.length) return null
    const isSof = marker >= 0xc0 && marker <= 0xcf
      && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isSof) {
      if (segmentLength < 7) return null
      const height = buffer.readUInt16BE(offset + 3)
      const width = buffer.readUInt16BE(offset + 5)
      return width > 0 && height > 0 ? { width, height } : null
    }
    offset += segmentLength
  }
  return null
}

function webpDimensions(buffer) {
  if (!buffer || buffer.length < 20) return null
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') return null
  const chunk = buffer.toString('ascii', 12, 16)
  if (chunk === 'VP8X') {
    if (buffer.length < 30) return null
    const width = buffer.readUIntLE(24, 3) + 1
    const height = buffer.readUIntLE(27, 3) + 1
    return width > 0 && height > 0 ? { width, height } : null
  }
  if (chunk === 'VP8 ') {
    if (buffer.length < 30) return null
    if (buffer[23] !== 0x9d || buffer[24] !== 0x01 || buffer[25] !== 0x2a) return null
    const width = buffer.readUInt16LE(26) & 0x3fff
    const height = buffer.readUInt16LE(28) & 0x3fff
    return width > 0 && height > 0 ? { width, height } : null
  }
  if (chunk === 'VP8L') {
    if (buffer.length < 25 || buffer[20] !== 0x2f) return null
    const bits = buffer.readUInt32LE(21)
    const width = (bits & 0x3fff) + 1
    const height = ((bits >>> 14) & 0x3fff) + 1
    return width > 0 && height > 0 ? { width, height } : null
  }
  return null
}

export function encodedImageDimensions(buffer) {
  return pngDimensions(buffer) || jpegDimensions(buffer) || webpDimensions(buffer)
}
