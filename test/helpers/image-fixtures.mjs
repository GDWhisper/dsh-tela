// Synthetic PNG/JPEG/WebP byte headers for pure Node tests (no rendering needed).

export function makeTestJpeg(width, height) {
  const header = Buffer.alloc(4 + 18 + 19)
  header[0] = 0xff
  header[1] = 0xd8
  // APP0 segment (length 16 -> 18 bytes including marker)
  header[2] = 0xff
  header[3] = 0xe0
  header.writeUInt16BE(16, 4)
  // SOF0 segment at offset 22: length 17, precision 8, height, width
  header[22] = 0xff
  header[23] = 0xc0
  header.writeUInt16BE(17, 24)
  header[26] = 8
  header.writeUInt16BE(height, 27)
  header.writeUInt16BE(width, 29)
  header[header.length - 2] = 0xff
  header[header.length - 1] = 0xd9
  return header
}

export function makeTestWebpLossless(width, height) {
  const buffer = Buffer.alloc(30)
  buffer.write('RIFF', 0, 'ascii')
  buffer.writeUInt32LE(22, 4)
  buffer.write('WEBP', 8, 'ascii')
  buffer.write('VP8L', 12, 'ascii')
  buffer.writeUInt32LE(5, 16)
  buffer[20] = 0x2f
  buffer.writeUInt32LE(((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14), 21)
  return buffer
}
