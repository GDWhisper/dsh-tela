import test from 'node:test'
import assert from 'node:assert/strict'
import { checkExtraArgsAgainstVersion } from '../src/server/extra-args-rules.js'

test('Ideogram 4.6 rejects H3-only extraArgs flags and video quant parts', () => {
  const res = checkExtraArgsAgainstVersion({
    pageId: 'image',
    version: { kind: 'ideogram4', files: {}, loras: [] },
    extraArgs: '--window-frames 124 --spark on --ref-tokens pcrg --quant vae-video-dec=int8 --quant dit=w4a8',
  })
  assert.ok(res.errors.some((e) => e.message.includes('--window-frames') && e.message.includes('--spark')))
  assert.ok(res.errors.some((e) => e.message.includes('vae-video-enc / vae-video-dec')))
  assert.ok(res.errors.some((e) => e.message.includes('dit=w4a8')))
})

test('DWD and pi-H3 overlay reject low-bit global quantDit', () => {
  for (const kind of ['dwd', 'pih3']) {
    const res = checkExtraArgsAgainstVersion({
      pageId: 'fl',
      version: { kind, files: {}, loras: [] },
      engineOptions: { quantDit: 'w4a8' },
    })
    assert.ok(res.errors.some((e) => e.message.includes('dit=w4a8')))
  }
})

test('ControlNet conflicts with global step-cache, ref-cache, pcrg, and low-bit quantDit', () => {
  const res = checkExtraArgsAgainstVersion({
    pageId: 'fl',
    version: { kind: 'standard', files: { controlnet: 'M:\\models\\cn.safetensors' }, loras: [] },
    extraArgs: '--step-cache tea --ref-cache auto --ref-tokens pcrg --quant dit=nvfp4',
  })
  assert.ok(res.errors.some((e) => e.message.includes('--step-cache')))
  assert.ok(res.errors.some((e) => e.message.includes('--ref-cache')))
  assert.ok(res.errors.some((e) => e.message.includes('--ref-tokens=pcrg')))
  assert.ok(res.errors.some((e) => e.message.includes('dit=nvfp4')))
})

test('Windowing cross-checks keyframe-until, multistep blend, caches, and spark-reblock-reuse', () => {
  const res = checkExtraArgsAgainstVersion({
    pageId: 'remake',
    version: { kind: 'standard', files: {}, loras: [] },
    extraArgs: '--window-frames 124 --window-blend average --step-cache tea --ref-cache auto',
    effectiveParams: { 'keyframe-until': '0.9', sampler: 'dpmpp_2m', steps: '4' },
  })
  assert.ok(res.errors.some((e) => e.message.includes('keyframe-until=0.9')))
  assert.ok(res.errors.some((e) => e.message.includes('dpmpp_2m')))
  assert.ok(res.warnings.some((w) => w.message.includes('--step-cache')))
  assert.ok(res.warnings.some((w) => w.message.includes('--ref-cache')))
  assert.ok(res.warnings.some((w) => w.message.includes('--spark-reblock-reuse')))
})

test('Remote URL + --offline is blocked (including upscale page)', () => {
  const res = checkExtraArgsAgainstVersion({
    pageId: 'fl',
    version: {
      kind: 'standard',
      files: { checkpoint: 'hf://Comfy-Org/MiniMax-H3/diffusion_models/model.safetensors' },
      loras: [],
    },
    extraArgs: '--offline',
  })
  assert.ok(res.errors.some((e) => e.message.includes('--offline')))

  const up = checkExtraArgsAgainstVersion({
    pageId: 'upscale',
    version: {
      kind: 'relayvsr',
      files: { upscaler: 'https://huggingface.co/Comfy-Org/RelayVSR/resolve/main/diffusion_models/x2.safetensors' },
      loras: [],
    },
    extraArgs: '--offline',
  })
  assert.ok(up.errors.some((e) => e.message.includes('--offline')))
})

test('Global --ref-tokens=codec requires :ref LoRA with strength > 0', () => {
  const missing = checkExtraArgsAgainstVersion({
    pageId: 'ref',
    version: { kind: 'standard', files: {}, loras: [] },
    extraArgs: '--ref-tokens codec',
  })
  assert.ok(missing.errors.some((e) => e.message.includes('codec')))

  const zeroStrength = checkExtraArgsAgainstVersion({
    pageId: 'ref',
    version: { kind: 'standard', files: {}, loras: [{ path: 'M:\\loras\\codec.safetensors', strength: 0, apply: 'ref' }] },
    extraArgs: '--ref-tokens codec',
  })
  assert.ok(zeroStrength.errors.some((e) => e.message.includes('大于 0')))

  const ok = checkExtraArgsAgainstVersion({
    pageId: 'ref',
    version: { kind: 'standard', files: {}, loras: [{ path: 'M:\\loras\\codec.safetensors', strength: 1, apply: 'ref' }] },
    extraArgs: '--ref-tokens codec',
  })
  assert.equal(ok.errors.length, 0)
})

test('H3-Image blocks global --window-frames, --dial, and --ref-tokens=codec without contradictory advice', () => {
  const res = checkExtraArgsAgainstVersion({
    pageId: 'image',
    version: { kind: 'image', files: {}, loras: [] },
    extraArgs: '--window-frames 124 --dial mood:0.5 --ref-tokens codec',
  })
  assert.ok(res.errors.some((e) => e.message.includes('--window-frames')))
  assert.ok(res.errors.some((e) => e.message.includes('--dial')))
  assert.ok(res.errors.some((e) => e.message.includes('H3-Image 不支持 :ref LoRA')))
  assert.equal(res.errors.some((e) => e.message.includes('需要当前版本挂载 1 个')), false)
})

test('Latent split blocks global --window-frames while refine allows it', () => {
  const split = checkExtraArgsAgainstVersion({
    pageId: 'fl',
    version: { kind: 'latent', latentMode: 'split', files: {}, loras: [] },
    extraArgs: '--window-frames 124',
  })
  assert.ok(split.errors.some((e) => e.message.includes('S1+S2')))

  const refine = checkExtraArgsAgainstVersion({
    pageId: 'fl',
    version: { kind: 'latent', latentMode: 'refine', files: {}, loras: [] },
    extraArgs: '--window-frames 124',
  })
  assert.equal(refine.errors.length, 0)
})
