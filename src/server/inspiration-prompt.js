// Pure prompt adaptation helper shared between server routes, client bundle, and unit tests.
// Kept under src/server/ so it ships in the published npm tarball alongside inspiration.js.
export function adaptInspirationPrompt(prompt, target, refCount = 0) {
  const raw = String(prompt || '').trim()
  if (!raw) return ''
  if (target === 'imgedit' || target === 'image') return raw
  if (target === 'ref') {
    let adapted = raw
      .replace(/图\s*(\d+)/g, (_, num) => '<Picture ' + num + '>')
      .replace(/\bImage\s+(\d+)\b/gi, (_, num) => '<Picture ' + num + '>')
    if (refCount > 0 && !/<Picture\s+\d+>/i.test(adapted)) {
      const tags = Array.from({ length: refCount }, (_, i) => '<Picture ' + (i + 1) + '>').join(', ')
      adapted = tags + '\n' + adapted
    }
    return adapted
  }
  if (target === 'fl-first' || target === 'fl-last' || target === 'fl') {
    return raw
      .replace(/图\s*\d+\s*是一张?/g, '画面中的')
      .replace(/图\s*\d+/g, '参考画面')
      .replace(/\bImage\s+\d+\b/gi, 'the reference frame')
  }
  return raw
}
