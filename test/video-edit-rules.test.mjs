import test from 'node:test'
import assert from 'node:assert/strict'

import {
  parseTimeTokenMs,
  parseAudioWindowSpec,
  parseExtendSpec,
  buildExtendModifierSuffix,
  validateVideoEditInput,
} from '../src/server/video-edit-rules.js'

test('parseTimeTokenMs and parseAudioWindowSpec validate forced:START-END', () => {
  assert.equal(parseTimeTokenMs('1.5'), 1500)
  assert.equal(parseTimeTokenMs('2.25s'), 2250)
  assert.equal(parseTimeTokenMs('500ms'), 500)
  assert.ok(Number.isNaN(parseTimeTokenMs('-1')))

  assert.equal(parseAudioWindowSpec('auto').normalized, 'auto')
  assert.equal(parseAudioWindowSpec('forced').normalized, 'forced')
  const win = parseAudioWindowSpec('forced:0.5s-3500ms')
  assert.equal(win.ok, true)
  assert.equal(win.hasWindow, true)
  assert.equal(win.startMs, 500)
  assert.equal(win.endMs, 3500)
  assert.equal(win.normalized, 'forced:0.5-3.5')

  assert.equal(parseAudioWindowSpec('generate:0-2').ok, false)
  assert.equal(parseAudioWindowSpec('none:0-2').ok, false)
  assert.equal(parseAudioWindowSpec('C:\\a.wav:0-2').ok, false)
  assert.equal(parseAudioWindowSpec('forced:3-2').ok, false)
})

test('parseExtendSpec parses order-independent modifiers and rejects duplicates/unknowns', () => {
  const ok = parseExtendSpec('C:\\clips\\seg1.mp4:39:at=51:tail:no-audio:soft')
  assert.equal(ok.ok, true)
  assert.equal(ok.normalized.path, 'C:\\clips\\seg1.mp4')
  assert.equal(ok.normalized.frames, 39)
  assert.equal(ok.normalized.at, 51)
  assert.equal(ok.normalized.anchor, 'tail')
  assert.equal(ok.normalized.noAudio, true)
  assert.equal(ok.normalized.soft, true)
  assert.equal(buildExtendModifierSuffix(ok.normalized), ':39:at=51:tail:no-audio:soft')

  const lat = parseExtendSpec({ path: '/tmp/a.safetensors', frames: 22, soft: true })
  assert.equal(lat.ok, true)
  assert.equal(lat.normalized.isLatent, true)
  assert.equal(lat.normalized.suffix, ':22:soft')

  assert.equal(parseExtendSpec('a.mp4:head:tail').ok, false)
  assert.equal(parseExtendSpec('a.mp4:bogus').ok, false)
  assert.equal(parseExtendSpec('a.png').ok, false)
})

test('validateVideoEditInput enforces v0.6.1 inpaint, dub, audio-window, and extend matrices', () => {
  // Valid media inpaint + mask + facefix + diff-diffusion
  assert.equal(validateVideoEditInput({
    canvas: 'bg.mp4',
    mask: 'm.png',
    maskGrow: 8,
    maskFeather: 4,
    maskInvert: true,
    denoise: 0.75,
    diffDiffusion: 'on',
    facefix: true,
    frames: 73,
  }).ok, true)

  // Missing canvas rejects mask/facefix/denoise<1
  const noCanvas = validateVideoEditInput({ mask: 'm.png', facefix: true, denoise: 0.6 })
  assert.equal(noCanvas.ok, false)
  assert.ok(noCanvas.errors.length >= 2)

  // Latent canvas rejects mask/facefix
  assert.equal(validateVideoEditInput({ canvas: 'a.safetensors', mask: 'm.png' }).ok, false)

  // Dub conflicts
  const badDub = validateVideoEditInput({
    dub: 'src.mp4',
    canvas: 'bg.mp4',
    extendItems: [parseExtendSpec('e.mp4').normalized],
    audioSpec: parseAudioWindowSpec('forced'),
    isDwd: true,
    frames: 73,
  })
  assert.equal(badDub.ok, false)
  assert.ok(badDub.errors.length >= 4)

  // Dub valid with forced:START-END and a single audio ref
  assert.equal(validateVideoEditInput({
    dub: 'src.mp4',
    audioSpec: parseAudioWindowSpec('forced:0-2'),
    audioRefCount: 1,
    frames: 73,
    hasAudioCheckpoint: true,
  }).ok, true)

  // Audio window past output duration or >=2 audio refs
  assert.equal(validateVideoEditInput({
    audioSpec: parseAudioWindowSpec('forced:5-6'),
    frames: 73, // 3.04s
  }).ok, false)
  assert.equal(validateVideoEditInput({
    audioSpec: parseAudioWindowSpec('forced:0-1'),
    audioRefCount: 2,
    frames: 73,
  }).ok, false)

  // Hard-lock extend AV alignment vs :soft
  assert.equal(validateVideoEditInput({
    extendItems: [parseExtendSpec('e.mp4:22:at=17').normalized],
    frames: 124,
  }).ok, false)
  assert.equal(validateVideoEditInput({
    extendItems: [parseExtendSpec('e.mp4:39:at=51').normalized],
    audioSpec: parseAudioWindowSpec('generate'),
    frames: 124,
  }).ok, true)
  assert.equal(validateVideoEditInput({
    extendItems: [parseExtendSpec('e.mp4:22:at=17:soft').normalized],
    canvas: 'bg.mp4',
    audioSpec: parseAudioWindowSpec('forced'),
    frames: 124,
  }).ok, true)

  // Latent canvas + two-stage latent, and canvas/mask mode mismatches
  assert.equal(validateVideoEditInput({
    canvas: 'bg.safetensors',
    latentActive: true,
    latentMode: 'split',
    frames: 73,
  }).ok, false)
  assert.equal(validateVideoEditInput({
    canvas: 'bg.mp4',
    latentActive: true,
    latentMode: 'upscale_only',
    frames: 73,
  }).ok, false)
  assert.equal(validateVideoEditInput({
    canvas: 'bg.mp4',
    latentActive: true,
    latentMode: 'split',
    frames: 73,
  }).ok, false)
  assert.equal(validateVideoEditInput({
    canvas: 'bg.mp4',
    mask: 'm.png',
    latentActive: true,
    latentMode: 'refvsr',
    frames: 73,
  }).ok, false)

  // Hard-lock extend negative offset alignment, overlap, and 100% coverage
  assert.equal(validateVideoEditInput({
    extendItems: [parseExtendSpec('e.mp4:39:at=-10').normalized],
    frames: 124,
  }).ok, false)
  assert.equal(validateVideoEditInput({
    extendItems: [
      parseExtendSpec('a.mp4:39:at=0').normalized,
      parseExtendSpec('b.mp4:39:at=0').normalized,
    ],
    frames: 124,
  }).ok, false)
  assert.equal(validateVideoEditInput({
    extendItems: [parseExtendSpec('a.mp4:39:at=0').normalized],
    frames: 39,
  }).ok, false)

  // dub + forced:START-END requires an audio source; boolean maskGrow rejected
  assert.equal(validateVideoEditInput({
    dub: 'src.mp4',
    audioSpec: parseAudioWindowSpec('forced:0-2'),
    audioRefCount: 0,
    hasVoicedGuide: false,
    frames: 73,
  }).ok, false)
  assert.equal(validateVideoEditInput({
    canvas: 'bg.mp4',
    mask: 'm.png',
    maskGrow: true,
    frames: 73,
  }).ok, false)
})
