import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fsp } from 'node:fs'
import { Readable } from 'node:stream'
import { compareVersions, parseSemverParts } from '../src/server/installer.js'
import {
  defaultPromptProfile,
  normalizePromptProfile,
  cleanImagePromptOutput,
  normalizeImagePromptLanguage,
  normaliseImageAspectRatio,
  expandPromptSystem,
} from '../src/server/prompt-profiles.js'
import {
  normaliseMediaItems,
  resolveReferenceAudioMode,
  validatePromptReferenceTags,
} from '../src/server/media-ffmpeg.js'
import { createServerContext } from '../src/server/context.js'
import { createUpscaleService } from '../src/server/upscale.js'
import { createEngineService } from '../src/server/engine.js'
import { makeTestJpeg, makeTestWebpLossless } from './helpers/image-fixtures.mjs'
import { __handleForTest } from '../index.js'

async function invokeRoute(method, urlPath, body) {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const req = Readable.from(payload ? [Buffer.from(payload, 'utf8')] : [])
  req.method = method
  req.url = '/api/studio-workbench' + urlPath
  req.headers = { 'content-type': 'application/json' }
  const chunks = []
  const res = {
    statusCode: 0,
    headers: {},
    headersSent: false,
    writeHead(code, headers = {}) {
      this.statusCode = code
      this.headers = headers
      this.headersSent = true
    },
    write(chunk) { chunks.push(Buffer.from(chunk)) },
    end(chunk) {
      if (chunk !== undefined) chunks.push(Buffer.from(chunk))
      this.ended = true
    },
  }
  await __handleForTest(req, res, { ctx: null })
  const raw = Buffer.concat(chunks).toString('utf8')
  let json = null
  try { json = JSON.parse(raw) } catch { /* non-json */ }
  return { statusCode: res.statusCode, raw, json }
}

test('installer semver parser & comparator handles stable and prerelease versions', () => {
  assert.deepEqual(parseSemverParts('v0.5.20-rc.1'), { major: 0, minor: 5, patch: 20, pre: 'rc.1' })
  assert.equal(compareVersions('0.5.20', '0.5.19'), 1)
  assert.equal(compareVersions('0.5.20-rc.2', '0.5.20-rc.10'), -1)
  assert.equal(compareVersions('0.5.20', '0.5.20-rc.1'), 1)
  assert.equal(compareVersions('0.5.20', 'v0.5.20'), 0)
})

test('prompt-profiles normalizes rules and cleans image prompt output', () => {
  const def = defaultPromptProfile('fl')
  assert.equal(def.group, 'fl')
  assert.equal(def.id, 'default-fl-standard')
  const normalized = normalizePromptProfile({
    id: 'custom-style-1',
    group: 'fl',
    name: 'Cinema',
    rules: [
      { id: 'r1', label: 'Empty', text: '   ' },
      { id: 'r2', label: 'Lighting', text: 'Keep crisp lighting', enabled: true },
      { id: 'r2', label: 'Duplicate id', text: 'Keep stable camera', enabled: true },
    ],
  })
  assert.equal(normalized.rules.length, 2)
  assert.equal(normalized.rules[0].id, 'r2')
  assert.equal(normalized.rules[1].id, 'r2-2')
  assert.equal(cleanImagePromptOutput('```text\nA bright room\n```'), 'A bright room')
  assert.equal(normalizeImagePromptLanguage('ZH'), 'zh')
  assert.equal(normalizeImagePromptLanguage('other'), 'en')
  assert.equal(normaliseImageAspectRatio('16:9'), '16:9')
  assert.equal(normaliseImageAspectRatio('bad'), '1:1')
  const sys = expandPromptSystem(5, true, 'fl2va', normalized)
  assert.match(sys, /Keep crisp lighting/)
})

test('media-ffmpeg validates Ref2VA reference tags and audio modes', () => {
  const items = normaliseMediaItems(['D:/a.png', { path: 'D:/b.mp4', slot: 'ref2', slotIndex: 2 }, ''])
  assert.equal(items.length, 2)
  assert.equal(items[1].slot, 'ref2')
  const refMap = {
    autoAudioMode: 'forced',
    forcedAllowed: true,
    counts: { images: 1, videos: 1, audios: 1 },
  }
  assert.equal(resolveReferenceAudioMode('auto', refMap), 'forced')
  assert.equal(resolveReferenceAudioMode('generate', refMap), 'generate')
  const okIssues = validatePromptReferenceTags('Show <Picture 1> moving like <Video 1> with <Audio 1>', refMap, 'generate')
  assert.equal(okIssues.length, 0)
  const badIssues = validatePromptReferenceTags('Show <Picture 9> from 参考视频1 (S1)', refMap, 'forced')
  assert.equal(badIssues.length, 3)
})

test('upscaleStateFile resolves lazily after state.DIAG_FILE is populated', () => {
  const prevEnv = process.env.STUDIO_WORKBENCH_UPSCALE_STATE
  delete process.env.STUDIO_WORKBENCH_UPSCALE_STATE
  try {
    const ctx = createServerContext()
    ctx.state.DIAG_FILE = ''
    const upscale = createUpscaleService(ctx)
    assert.equal(upscale.upscaleStateFile(), '')
    ctx.state.DIAG_FILE = path.join('D:', 'TelaBase', 'studio-workbench.log')
    assert.equal(upscale.upscaleStateFile(), path.join('D:', 'TelaBase', 'studio-upscale-run.json'))
  } finally {
    if (prevEnv !== undefined) process.env.STUDIO_WORKBENCH_UPSCALE_STATE = prevEnv
  }
})

test('writeRuntimePreset falls back to os.tmpdir() when profileDir() is empty', async () => {
  const ctx = createServerContext()
  ctx.services.configStore = { profileDir: () => '' }
  ctx.services.modelConfig = {
    MODEL_PATH_KEYS: ['checkpoint', 'text-encoder'],
    normalizeKnotText: (v) => String(v || ''),
  }
  const engineSvc = createEngineService(ctx)
  const presetFile = await engineSvc.writeRuntimePreset('fl', {
    id: 'test-fallback-preset',
    name: 'Test',
    kind: 'pika',
    files: { checkpoint: 'D:/models/a.safetensors' },
    params: { sampler: 'euler' },
  })
  try {
    assert.ok(presetFile.startsWith(path.join(os.tmpdir(), 'dsh-creative-studio-runtime')))
    const body = await fsp.readFile(presetFile, 'utf8')
    assert.match(body, /checkpoint=D:\/models\/a\.safetensors/)
  } finally {
    await fsp.rm(presetFile, { force: true }).catch(() => undefined)
  }
})

test('modularized HTTP routes dispatch cleanly across route groups', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-route-test-'))
  const prevProfile = process.env.DSH_PROFILE_DIR
  process.env.DSH_PROFILE_DIR = tmpDir
  try {
    const stateRes = await invokeRoute('GET', '/state')
    assert.equal(stateRes.statusCode, 200)
    assert.ok(stateRes.json && stateRes.json.engine)

    const cfgRes = await invokeRoute('GET', '/model-config?page=fl')
    assert.equal(cfgRes.statusCode, 200)
    assert.equal(cfgRes.json.pageId, 'fl')

    const settingsRes = await invokeRoute('GET', '/settings')
    assert.equal(settingsRes.statusCode, 200)

    const ppRes = await invokeRoute('GET', '/prompt-profiles')
    assert.equal(ppRes.statusCode, 200)

    const upRes = await invokeRoute('GET', '/upscalers')
    assert.equal(upRes.statusCode, 200)

    const reloadRes = await invokeRoute('POST', '/reload', {})
    assert.equal(reloadRes.statusCode, 200)
    assert.equal(reloadRes.json.ok, true)
    assert.ok(reloadRes.json.detected && typeof reloadRes.json.detected === 'object')
    assert.ok(reloadRes.json.imageTools && typeof reloadRes.json.imageTools === 'object')

    // Concurrent POST /reload requests share single-flight execution cleanly
    const [r1, r2] = await Promise.all([
      invokeRoute('POST', '/reload', {}),
      invokeRoute('POST', '/reload', {}),
    ])
    assert.equal(r1.statusCode, 200)
    assert.equal(r2.statusCode, 200)
    assert.equal(r1.json.ok, true)
    assert.equal(r2.json.ok, true)

    // Verify /preview reaches validation (400 missing id) without throwing ReferenceError on os
    const prevMissing = await invokeRoute('GET', '/preview')
    assert.equal(prevMissing.statusCode, 400)

    // Verify unknown route falls through all 6 route modules to 404
    const notFound = await invokeRoute('GET', '/does-not-exist-route')
    assert.equal(notFound.statusCode, 404)
    assert.equal(notFound.json.error, 'unknown route')
  } finally {
    if (prevProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = prevProfile
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('Ideogram 4.6 runtime preset & serve args use --vae and fixed CFG-free Euler', async () => {
  const ctx = createServerContext()
  ctx.services.configStore = { profileDir: () => '' }
  ctx.services.modelConfig = {
    MODEL_PATH_KEYS: ['checkpoint', 'text-encoder', 'vae', 'image-vae', 'video-vae'],
    PAGE_DEFS: { image: { pipeline: 'image' }, imgedit: { pipeline: 'image' }, repaint: { pipeline: 'image' }, fl: { pipeline: 'fl2va' } },
    normalizeKnotText: (v) => String(v || ''),
  }
  const engineSvc = createEngineService(ctx)
  const version = {
    id: 'test-ideo-preset',
    name: 'Ideogram 4.6',
    kind: 'ideogram4',
    files: {
      checkpoint: 'D:/m/diffusion_models/ideogram_4.6_int8_convrot.safetensors',
      textEncoder: 'D:/m/text_encoders/qwen3vl_8b_int8_convrot.safetensors',
      imageVae: 'D:/m/vae/flux2-vae.safetensors',
      videoVae: 'D:/m/vae/minimax_h3_video_vae_int8_convrot.safetensors',
    },
    params: { steps: '16', sampler: 'lcm', cfg: '4.0', spark: 'on', 'prompt-neg': 'bad' },
    loras: [],
  }
  const presetFile = await engineSvc.writeRuntimePreset('imgedit', version)
  try {
    const body = await fsp.readFile(presetFile, 'utf8')
    assert.match(body, /checkpoint=D:\/m\/diffusion_models\/ideogram_4\.6_int8_convrot\.safetensors/)
    assert.match(body, /steps=16/)
    assert.match(body, /sampler=euler/)
    assert.doesNotMatch(body, /cfg=|spark=|prompt-neg=|sampler=lcm/)
    for (const page of ['image', 'imgedit', 'repaint']) {
      const args = engineSvc.buildServeArgs(page, version, presetFile, { vramBudget: 'auto', gpuLimit: 100 })
      assert.ok(args.includes('--vae'))
      assert.equal(args[args.indexOf('--vae') + 1], 'D:/m/vae/flux2-vae.safetensors')
      assert.ok(!args.includes('--image-vae'))
      assert.ok(!args.includes('--video-vae'))
      assert.equal(args[args.indexOf('--text-encoder') + 1], 'D:/m/text_encoders/qwen3vl_8b_int8_convrot.safetensors')
    }
  } finally {
    await fsp.rm(presetFile, { force: true }).catch(() => undefined)
  }
})

test('versionFingerprint compares the effective recipe, not the page that opened the engine', () => {
  const ctx = createServerContext()
  ctx.services.modelConfig = {
    MODEL_PATH_KEYS: ['checkpoint', 'text-encoder', 'vae', 'image-vae', 'video-vae'],
    PAGE_DEFS: { image: { pipeline: 'image' }, imgedit: { pipeline: 'image' }, repaint: { pipeline: 'image' }, fl: { pipeline: 'fl2va' } },
    normalizeKnotText: (v) => String(v || ''),
  }
  const engineSvc = createEngineService(ctx)
  const files = {
    checkpoint: 'D:/m/ideogram_4.6_int8.safetensors',
    textEncoder: 'D:/m/qwen3vl_8b_int8.safetensors',
    imageVae: 'D:/m/flux2-vae.safetensors',
  }
  const textVersion = {
    id: 'v-text', name: 'Ideogram 4.6 (INT8)', kind: 'ideogram4',
    files, params: { steps: '16' }, loras: [],
  }
  const editVersion = {
    id: 'v-edit', name: 'Ideogram 4.6 (INT8)', kind: 'ideogram4',
    files: { ...files, videoVae: 'D:/m/minimax_h3_video_vae_int8.safetensors' },
    params: { steps: '16' }, loras: [],
  }
  const fingerprint = engineSvc.versionFingerprint('image', textVersion)
  assert.equal(engineSvc.versionFingerprint('imgedit', editVersion), fingerprint)
  assert.equal(engineSvc.versionFingerprint('repaint', editVersion), fingerprint)
  assert.equal(engineSvc.versionFingerprint('image', { ...textVersion, files: { ...files, checkpoint: files.checkpoint.toUpperCase() } }), fingerprint)
  assert.notEqual(engineSvc.versionFingerprint('imgedit', { ...editVersion, params: { steps: '12' } }), fingerprint)
  const h3 = {
    id: 'v-h3', name: 'H3-Image', kind: 'image',
    files: { checkpoint: 'D:/m/h3.safetensors', textEncoder: 'D:/m/qwen.safetensors', imageVae: 'D:/m/image-vae.safetensors' },
    params: {}, loras: [],
  }
  assert.notEqual(
    engineSvc.versionFingerprint('image', h3),
    engineSvc.versionFingerprint('imgedit', { ...h3, files: { ...h3.files, videoVae: 'D:/m/video-vae.safetensors' } }),
  )
  // Preset line order and Ideogram's default steps are not engine differences.
  assert.equal(
    engineSvc.versionFingerprint('image', { ...textVersion, params: { steps: '12' } }),
    engineSvc.versionFingerprint('imgedit', { ...editVersion, params: {} }),
  )
  // Pika H3 and Pika 二采 strip the same sampling keys, but are different
  // engines; the latent upscaler path also changes the engine's model root.
  const pikaVersion = {
    id: 'v-pika', name: 'Pika H3', kind: 'pika',
    files: {
      ...files,
      videoVae: 'D:/m/minimax_h3_video_vae_int8.safetensors',
      audioVae: 'D:/m/minimax_h3_audio_vae_fp32.safetensors',
    },
    params: {}, loras: [],
  }
  const latentVersion = {
    ...pikaVersion, id: 'v-latent', kind: 'latent', latentRecipe: 'pika', latentPlan: '6',
    files: { ...pikaVersion.files, latentUpscaler: 'D:/ComfyA/models/latent_upscale_models/up1.safetensors' },
  }
  assert.notEqual(engineSvc.versionFingerprint('fl', pikaVersion), engineSvc.versionFingerprint('fl', latentVersion))
  assert.notEqual(
    engineSvc.versionFingerprint('fl', latentVersion),
    engineSvc.versionFingerprint('fl', { ...latentVersion, files: { ...latentVersion.files, latentUpscaler: 'E:/ComfyB/models/latent_upscale_models/up2.safetensors' } }),
  )
})

test('generateImage forwards snapback option on ideogram4 edits and omits it on H3-Image', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-snapback-test-'))
  const srcImg = path.join(tmpDir, 'ref.png')
  // Minimal valid 1x1 PNG
  const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  await fsp.writeFile(srcImg, tinyPng)
  const ctx = createServerContext()
  ctx.state.OUTPUT_DIR = tmpDir
  ctx.state.INDEX_FILE = path.join(tmpDir, 'library.json')
  ctx.services.configStore = { readConfig: async () => ({}) }
  ctx.services.telemetry = { diag: () => undefined, pushState: () => undefined }
  const engineSvc = createEngineService(ctx)
  const origFetch = globalThis.fetch
  const captured = []
  globalThis.fetch = async (url, init) => {
    captured.push({ url: String(url), body: init && init.body })
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: [{ b64_json: tinyPng.toString('base64') }] }),
    }
  }
  try {
    ctx.engine.session = { pageId: 'imgedit', kind: 'ideogram4', versionName: 'Ideogram 4.6' }
    await engineSvc.generateImage({ mode: 'edit', prompt: 'relight', images: [srcImg], snapback: false })
    await engineSvc.generateImage({ mode: 'edit', prompt: 'swap mug', images: [srcImg], snapback: true })
    ctx.engine.session = { pageId: 'imgedit', kind: 'image', versionName: 'H3-Image' }
    await engineSvc.generateImage({ mode: 'edit', prompt: 'h3 edit', images: [srcImg], snapback: false })
    assert.equal(captured.length, 3)
    assert.equal(captured[0].body.get('options'), JSON.stringify(['snapback=off']))
    assert.equal(captured[1].body.get('options'), JSON.stringify(['snapback=on']))
    assert.equal(captured[2].body.get('options'), null)
  } finally {
    globalThis.fetch = origFetch
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('generateImage sends one n=count request, derives distinct per-image seeds, and handles jpeg/webp/compression', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-batch-img-test-'))
  const srcImg = path.join(tmpDir, 'ref.png')
  const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  await fsp.writeFile(srcImg, tinyPng)
  const ctx = createServerContext()
  ctx.state.OUTPUT_DIR = tmpDir
  ctx.state.INDEX_FILE = path.join(tmpDir, 'library.json')
  ctx.services.configStore = { readConfig: async () => ({ engineOptions: { imageOutputFormat: 'jpeg' } }) }
  ctx.services.telemetry = { diag: () => undefined, pushState: () => undefined }
  const historyRows = []
  ctx.services.history = {
    newHistoryId: () => 'img_batch_test',
    recordHistory: async (row) => { historyRows.push(row) },
  }
  const engineSvc = createEngineService(ctx)
  const origFetch = globalThis.fetch
  const calls = []
  const responses = [
    { data: [makeTestJpeg(320, 180), makeTestJpeg(321, 181), makeTestJpeg(322, 182)].map((b) => ({ b64_json: b.toString('base64') })) },
    { data: [makeTestWebpLossless(640, 360), makeTestWebpLossless(640, 360), makeTestWebpLossless(640, 360), makeTestWebpLossless(640, 360)].map((b) => ({ b64_json: b.toString('base64') })) },
    { data: [tinyPng, tinyPng].map((b) => ({ b64_json: b.toString('base64') })) },
  ]
  globalThis.fetch = async (url, init) => {
    const index = calls.length
    calls.push({ url: String(url), body: init && init.body })
    const payload = responses[index]
    return { ok: true, status: 200, json: async () => payload }
  }
  try {
    ctx.engine.session = { pageId: 'image', kind: 'image', versionName: 'H3-Image' }
    const first = await engineSvc.generateImage({
      mode: 'text', prompt: 'a cat', n: 3, seed: '100', outputFormat: 'jpeg', outputCompression: 80, size: '320x192',
    })
    assert.equal(calls.length, 1, 'one HTTP call for the whole batch')
    const jsonBody = JSON.parse(calls[0].body)
    assert.equal(jsonBody.n, 3)
    assert.equal(jsonBody.seed, 100)
    assert.equal(jsonBody.output_format, 'jpeg')
    assert.equal(jsonBody.output_compression, 80)
    assert.equal(first.images.length, 3)
    assert.deepEqual(first.seeds, [100, 101, 102])
    assert.deepEqual(first.images.map((r) => r.seed), [100, 101, 102])
    assert.deepEqual(first.images.map((r) => [r.width, r.height]), [[320, 180], [321, 181], [322, 182]])
    assert.equal(new Set(first.images.map((r) => r.name)).size, 3)
    assert.ok(first.images.every((r) => r.name.endsWith('.jpg') && r.format === 'jpeg'))
    for (const row of first.images) assert.ok((await fsp.stat(row.path)).size > 0)

    // Explicit seed 0 means random: backend draws a concrete non-zero base so
    // derived seeds are distinct AND reproducible from history metadata.
    const second = await engineSvc.generateImage({ mode: 'text', prompt: 'a dog', n: 4, seed: '0', outputFormat: 'webp' })
    const secondJson = JSON.parse(calls[1].body)
    assert.equal(secondJson.n, 4)
    assert.ok(Number.isInteger(secondJson.seed) && secondJson.seed > 0)
    assert.equal(second.seedRandom, true)
    assert.equal(new Set(second.seeds).size, 4)
    assert.deepEqual(second.seeds, [second.seed, second.seed + 1, second.seed + 2, second.seed + 3])
    assert.ok(second.images.every((r) => r.name.endsWith('.webp') && r.width === 640 && r.height === 360))

    // Multipart edit path also sends n through FormData fields.
    ctx.engine.session = { pageId: 'imgedit', kind: 'image', versionName: 'H3-Image' }
    const third = await engineSvc.generateImage({ mode: 'edit', prompt: 'edit', images: [srcImg], n: 2, seed: '55', outputFormat: 'png' })
    assert.ok(calls[2].body instanceof FormData)
    assert.equal(calls[2].body.get('n'), '2')
    assert.equal(calls[2].body.get('seed'), '55')
    assert.equal(calls[2].body.get('output_format'), 'png')
    assert.equal(calls[2].body.get('output_compression'), null)
    assert.equal(third.images.length, 2)

    for (const badInput of [
      { mode: 'text', prompt: 'x', n: 0 },
      { mode: 'text', prompt: 'x', n: 11 },
      { mode: 'text', prompt: 'x', outputCompression: 101 },
      { mode: 'text', prompt: 'x', seed: '-2' },
    ]) {
      await assert.rejects(() => engineSvc.generateImage(badInput), (error) => error.status === 400)
    }
    assert.equal(calls.length, 3, 'invalid batch requests never reach the engine')
    assert.equal(historyRows.filter((r) => r.status === 'completed').length, 9)
  } finally {
    globalThis.fetch = origFetch
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('model-config validates Ideogram 4.6 params, strips stale H3 fields, and exposes summary.kind', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-ideo-val-'))
  const prevProfile = process.env.DSH_PROFILE_DIR
  process.env.DSH_PROFILE_DIR = tmpDir
  const writeDummySafetensors = async (file) => {
    const header = Buffer.from(JSON.stringify({ w: { dtype: 'F16', shape: [1], data_offsets: [0, 2] } }), 'utf8')
    const len = Buffer.alloc(8)
    len.writeBigUInt64LE(BigInt(header.length), 0)
    await fsp.writeFile(file, Buffer.concat([len, header, Buffer.alloc(2)]))
  }
  try {
    // Write an empty schema v2 config for this isolated tmpDir (configMigrationPromise is process-scoped).
    await fsp.writeFile(path.join(tmpDir, 'studio-workbench.json'), JSON.stringify({
      schemaVersion: 2,
      imageEditSplitDone: true,
      pageConfigs: {
        fl: { activeVersionId: '', versions: [] },
        ref: { activeVersionId: '', versions: [] },
        image: { activeVersionId: '', versions: [] },
        imgedit: { activeVersionId: '', versions: [] },
        repaint: { activeVersionId: '', versions: [] },
        remake: { activeVersionId: '', versions: [] },
        scene: { activeVersionId: '', versions: [] },
        upscale: { activeVersionId: '', versions: [] },
      },
    }), 'utf8')
    const ckpt = path.join(tmpDir, 'ideogram_4.6_int8_convrot.safetensors')
    const enc = path.join(tmpDir, 'qwen3vl_8b_int8_convrot.safetensors')
    const vae = path.join(tmpDir, 'flux2-vae.safetensors')
    const loraLike = path.join(tmpDir, 'ideogram_4.6_style_lora.safetensors')
    await Promise.all([writeDummySafetensors(ckpt), writeDummySafetensors(enc), writeDummySafetensors(vae), writeDummySafetensors(loraLike)])

    const badParams = await invokeRoute('POST', '/model-config/check', {
      page: 'imgedit',
      version: {
        name: 'Ideogram Bad',
        kind: 'ideogram4',
        files: { checkpoint: loraLike, textEncoder: enc, imageVae: vae, videoVae: vae },
        params: { steps: '0', sampler: 'lcm', cfg: '4.0', knots: '1,0', spark: 'on' },
      },
    })
    assert.equal(badParams.statusCode, 200)
    const errs = badParams.json.version.validation.errors
    assert.ok(errs.some((e) => e.role === 'checkpoint'))
    assert.ok(errs.some((e) => e.role === 'steps'))
    assert.ok(errs.some((e) => e.role === 'sampler'))
    assert.ok(errs.some((e) => e.role === 'cfg'))
    assert.equal(badParams.json.version.files.videoVae, '')
    assert.equal(badParams.json.version.params.knots, undefined)
    assert.equal(badParams.json.version.params.spark, undefined)

    const saved = await invokeRoute('POST', '/model-config/save', {
      page: 'imgedit',
      activate: true,
      version: {
        name: 'Ideogram Ready',
        kind: 'ideogram4',
        files: { checkpoint: ckpt, textEncoder: enc, imageVae: vae },
        params: { steps: '12', sampler: 'euler' },
      },
    })
    assert.equal(saved.statusCode, 200)
    assert.equal(saved.json.version.validation.ok, true)

    const stateRes = await invokeRoute('GET', '/state')
    assert.equal(stateRes.statusCode, 200)
    assert.equal(stateRes.json.modelPages.imgedit.summary.kind, 'ideogram4')
    assert.ok(stateRes.json.modelPages.imgedit.summary.fields.some((f) => f.label === 'VAE（Flux.2）'))

    // POST /model-config/save must honor body.dryRun=true (never write disk) even for valid versions.
    const drySaved = await invokeRoute('POST', '/model-config/save', {
      page: 'imgedit',
      dryRun: true,
      version: {
        name: 'Ideogram DryRun Must Not Write',
        kind: 'ideogram4',
        files: { checkpoint: ckpt, textEncoder: enc, imageVae: vae },
        params: { steps: '12', sampler: 'euler' },
      },
    })
    assert.equal(drySaved.statusCode, 200)
    assert.equal(drySaved.json.saved, false)
    const afterDryRunState = await invokeRoute('GET', '/state')
    assert.ok(!afterDryRunState.json.modelPages.imgedit.versions.some((v) => v.name === 'Ideogram DryRun Must Not Write'))

    // Invalid non-dryRun save returns HTTP 400 with code MODEL_CONFIG_INVALID and details, without writing.
    const rejectedSave = await invokeRoute('POST', '/model-config/save', {
      page: 'imgedit',
      version: {
        name: 'Ideogram Rejected Must Not Write',
        kind: 'ideogram4',
        files: { checkpoint: ckpt, textEncoder: enc, imageVae: vae },
        params: { steps: '0', sampler: 'lcm' },
      },
    })
    assert.equal(rejectedSave.statusCode, 400)
    assert.equal(rejectedSave.json.code, 'MODEL_CONFIG_INVALID')
    assert.ok(rejectedSave.json.details && Array.isArray(rejectedSave.json.details.errors))
    const afterRejectedState = await invokeRoute('GET', '/state')
    assert.ok(!afterRejectedState.json.modelPages.imgedit.versions.some((v) => v.name === 'Ideogram Rejected Must Not Write'))
  } finally {
    if (prevProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = prevProfile
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('model-config API exposes ideogram4 kind on image, imgedit, and repaint pages', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-ideo-test-'))
  const prevProfile = process.env.DSH_PROFILE_DIR
  process.env.DSH_PROFILE_DIR = tmpDir
  try {
    for (const page of ['image', 'imgedit', 'repaint']) {
      const res = await invokeRoute('GET', '/model-config?page=' + page)
      assert.equal(res.statusCode, 200)
      assert.ok(res.json.kinds.some((k) => k.id === 'ideogram4' && k.label === 'Ideogram 4.6'))
      assert.ok(Array.isArray(res.json.recommendedStacksByKind.ideogram4))
      assert.deepEqual(res.json.recommendedStacksByKind.ideogram4.map((s) => s.id), ['int8', 'int8-w4a16', 'int8-w4a8', 'int8-nvfp4', 'bf16'])
    }
  } finally {
    if (prevProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = prevProfile
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('model-config check enforces :ref page/slot/format rules and preserves 0 / negative strengths from real headers', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-lora-val-'))
  const prevProfile = process.env.DSH_PROFILE_DIR
  process.env.DSH_PROFILE_DIR = tmpDir
  const writeTensors = async (name, keys) => {
    const headerObj = {}
    for (const k of keys) headerObj[k] = { dtype: 'F16', shape: [1], data_offsets: [0, 2] }
    const header = Buffer.from(JSON.stringify(headerObj), 'utf8')
    const len = Buffer.alloc(8)
    len.writeBigUInt64LE(BigInt(header.length), 0)
    const file = path.join(tmpDir, name)
    await fsp.writeFile(file, Buffer.concat([len, header, Buffer.alloc(2)]))
    return file
  }
  try {
    const emptyPages = {}
    for (const p of ['fl', 'ref', 'image', 'imgedit', 'repaint', 'remake', 'scene', 'upscale']) {
      emptyPages[p] = { activeVersionId: '', versions: [] }
    }
    await fsp.writeFile(path.join(tmpDir, 'studio-workbench.json'), JSON.stringify({
      schemaVersion: 2,
      imageEditSplitDone: true,
      pageConfigs: emptyPages,
    }), 'utf8')
    const [ckpt, enc, vvae, avae] = await Promise.all([
      writeTensors('minimax_h3_ref2va_pruned_int8_convrot.safetensors', ['adaln_t_table', 'audio_patch_proj.weight']),
      writeTensors('qwen3vl_32b_minimax_h3_int8_convrot.safetensors', ['model.embed_tokens.weight']),
      writeTensors('minimax_h3_video_vae_int8_convrot.safetensors', ['encoder.conv.weight']),
      writeTensors('minimax_h3_audio_vae_fp32.safetensors', ['audio_enc.weight']),
    ])
    const stdKeys = ['transformer_blocks.0.attn.to_q.lora_down.weight', 'transformer_blocks.0.attn.to_q.lora_up.weight']
    const stdLora = await writeTensors('codecopsd_minimax_h3_ref2va.safetensors', stdKeys)
    const plainLora = await writeTensors('style_lora.safetensors', stdKeys)
    const lohaLora = await writeTensors('loha_adapter.safetensors', ['blocks.0.hada_w1_a', 'blocks.0.hada_w2_b'])
    const lokrLora = await writeTensors('lokr_adapter.safetensors', ['blocks.0.lokr_w1', 'blocks.0.lokr_w2'])

    const baseFiles = { checkpoint: ckpt, textEncoder: enc, videoVae: vvae, audioVae: avae }
    const check = async (page, version) => {
      const input = version.kind === 'standard'
        ? { scheduleMode: 'steps', ...version, params: { steps: '25', ...(version.params || {}) } }
        : version
      const res = await invokeRoute('POST', '/model-config/check', { page, version: input })
      assert.equal(res.statusCode, 200, res.raw)
      return res.json.version
    }

    const auto = await check('ref', {
      name: 'ref codecopsd', kind: 'standard', files: baseFiles,
      loras: [{ path: stdLora, strength: 0, apply: 'ref' }, { path: plainLora, strength: -0.5, apply: 'fold' }],
      params: {},
    })
    assert.equal(auto.loras[0].apply, 'ref')
    assert.equal(auto.loras[0].strength, 0)
    assert.equal(auto.loras[1].strength, -0.5)
    assert.equal(auto.validation.loraOk, true)
    assert.equal(auto.validation.supportsRefLora, true)

    const autoRef = await check('ref', {
      name: 'auto ref', kind: 'standard', files: baseFiles, loras: [stdLora], params: {},
    })
    assert.equal(autoRef.loras[0].apply, 'ref')

    const lohaBranch = await check('fl', {
      name: 'loha', kind: 'standard', files: baseFiles, loras: [{ path: lohaLora, strength: 1, apply: 'branch' }], params: {},
    })
    assert.equal(lohaBranch.validation.ok, false)
    assert.equal(lohaBranch.validation.loras[0].state, 'invalid')
    assert.ok(lohaBranch.validation.loras[0].message.includes('LoHa'))
    const lohaFold = await check('fl', {
      name: 'loha fold', kind: 'standard', files: baseFiles, loras: [{ path: lohaLora, strength: 1, apply: 'fold' }], params: {},
    })
    assert.equal(lohaFold.validation.loraOk, true)
    const lokrBranch = await check('fl', {
      name: 'lokr', kind: 'standard', files: baseFiles, loras: [{ path: lokrLora, strength: 1, apply: 'branch' }], params: {},
    })
    assert.equal(lokrBranch.validation.loraOk, true)

    const twoRef = await check('ref', {
      name: 'two ref', kind: 'standard', files: baseFiles,
      loras: [{ path: stdLora, strength: 1, apply: 'ref' }, { path: plainLora, strength: 1, apply: 'ref' }], params: {},
    })
    assert.equal(twoRef.validation.loraOk, false)
    const codecZero = await check('ref', {
      name: 'codec zero', kind: 'standard', files: baseFiles,
      loras: [{ path: stdLora, strength: 0, apply: 'ref' }], params: { 'ref-tokens': 'codec' },
    })
    assert.equal(codecZero.validation.ok, false)
    assert.ok(codecZero.validation.errors.some((e) => e.role === 'ref-tokens'))
    const codecGood = await check('ref', {
      name: 'codec good', kind: 'standard', files: baseFiles,
      loras: [{ path: stdLora, strength: 1, apply: 'ref' }], params: { 'ref-tokens': 'codec' },
    })
    assert.equal(codecGood.validation.errors.some((e) => e.role === 'ref-tokens'), false)

    const ideoCkpt = await writeTensors('ideogram_4.6_int8_convrot.safetensors', ['w'])
    const ideoEnc = await writeTensors('qwen3vl_8b_int8_convrot.safetensors', ['w'])
    const fluxVae = await writeTensors('flux2-vae.safetensors', ['w'])
    const ideoRef = await check('imgedit', {
      name: 'ideo ref', kind: 'ideogram4',
      files: { checkpoint: ideoCkpt, textEncoder: ideoEnc, imageVae: fluxVae },
      loras: [{ path: plainLora, strength: 1, apply: 'ref' }], params: { steps: '12', sampler: 'euler' },
    })
    assert.equal(ideoRef.validation.supportsRefLora, false)
    assert.equal(ideoRef.validation.loraOk, false)
    assert.equal(ideoRef.validation.ok, false)

    const ctx = createServerContext()
    const engineSvc = createEngineService(ctx)
    assert.equal(engineSvc.loraSpecValue({ path: 'C:/m/a.safetensors', strength: 0, apply: 'ref' }), 'C:/m/a.safetensors:0:ref')
    assert.equal(engineSvc.loraSpecValue({ path: 'C:/m/a.safetensors', strength: -0.5, apply: 'branch' }), 'C:/m/a.safetensors:-0.5:branch')
  } finally {
    if (prevProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = prevProfile
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('DWD validation enforces tensor pruned/audio, 2/4/8 steps, window conflicts, and shows dwdAdapter in summary', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-dwd-val-'))
  const prevProfile = process.env.DSH_PROFILE_DIR
  process.env.DSH_PROFILE_DIR = tmpDir
  const writeTensors = async (name, keys) => {
    const headerObj = {}
    for (const k of keys) headerObj[k] = { dtype: 'F16', shape: [1], data_offsets: [0, 2] }
    const header = Buffer.from(JSON.stringify(headerObj), 'utf8')
    const len = Buffer.alloc(8)
    len.writeBigUInt64LE(BigInt(header.length), 0)
    const file = path.join(tmpDir, name)
    await fsp.writeFile(file, Buffer.concat([len, header, Buffer.alloc(2)]))
    return file
  }
  try {
    const emptyPages = {}
    for (const p of ['fl', 'ref', 'image', 'imgedit', 'repaint', 'remake', 'scene', 'upscale']) {
      emptyPages[p] = { activeVersionId: '', versions: [] }
    }
    await fsp.writeFile(path.join(tmpDir, 'studio-workbench.json'), JSON.stringify({
      schemaVersion: 2, imageEditSplitDone: true, pageConfigs: emptyPages,
    }), 'utf8')

    const ckptOk = await writeTensors('minimax_h3_fl2va_pruned_int8_convrot.safetensors', ['adaln_t_table', 'audio_patch_proj.weight'])
    const ckptUnpruned = await writeTensors('minimax_h3_fl2va_unpruned_int8_convrot.safetensors', ['time_embedder.weight', 'audio_patch_proj.weight'])
    const ckptNoAudio = await writeTensors('custom_fl2va_pruned_imageonly.safetensors', ['adaln_t_table'])
    const int4Unknown = await writeTensors('custom_w4a8_mystery.safetensors', ['adaln_t_table', 'audio_patch_proj.weight'])
    const enc = await writeTensors('qwen3vl_32b_minimax_h3_int8_convrot.safetensors', ['model.embed_tokens.weight'])
    const avae = await writeTensors('minimax_h3_audio_vae_fp32.safetensors', ['audio_enc.weight'])
    const adapter = await writeTensors('pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors', ['dwd_norm_out.linear.weight', 'dwd_pixel_refiner.register_tokens'])
    const customAdapter = await writeTensors('dwd_custom_adapter.safetensors', ['dwd_norm_out.linear.weight', 'dwd_pixel_refiner.register_tokens'])

    const files = { checkpoint: ckptOk, textEncoder: enc, audioVae: avae, dwdAdapter: adapter }
    const check = async (version) => {
      const res = await invokeRoute('POST', '/model-config/check', { page: 'fl', version: { kind: 'dwd', name: 'DWD Test', files, loras: [], ...version, files: version.files || files } })
      assert.equal(res.statusCode, 200, res.raw)
      return res.json.version
    }

    // Default infers 4 steps from adapter filename; pruned INT8 + audio branch passes.
    const base = await check({})
    assert.equal(base.validation.ok, true, JSON.stringify(base.validation.errors))
    assert.equal(base.dwdSteps, '')
    assert.equal(base.params.steps, undefined)
    assert.equal(base.validation.visibleRoles.includes('dwdAdapter'), true)
    assert.equal(base.validation.visibleRoles.includes('videoVae'), false)

    // Explicit 8 and 2 steps are written into runtime preset without touching adapter path.
    const localCtx = createServerContext()
    localCtx.services.configStore = { profileDir: () => tmpDir }
    localCtx.services.modelConfig = { MODEL_PATH_KEYS: [] }
    const localEngine = createEngineService(localCtx)
    for (const step of ['2', '8']) {
      const v = await check({ dwdSteps: step })
      assert.equal(v.validation.ok, true, JSON.stringify(v.validation.errors))
      assert.equal(v.files.dwdAdapter, adapter)
      const presetFile = await localEngine.writeRuntimePreset('fl', v)
      const text = await fsp.readFile(presetFile, 'utf8')
      assert.ok(text.includes('steps=' + step + '\n') || text.includes('steps=' + step + '\r\n'))
      assert.ok(text.includes('sampler=piflow') && text.includes('cfg=1.0') && text.includes('shift=12/3'))
    }

    // Invalid explicit steps rejected.
    assert.equal((await check({ dwdSteps: '6' })).validation.ok, false)
    assert.equal((await check({ dwdSteps: 'abc' })).validation.ok, false)

    // Filename without step count: hard error unless user explicitly picks dwdSteps.
    const noNameStep = await check({ files: Object.assign({}, files, { dwdAdapter: customAdapter }) })
    assert.equal(noNameStep.validation.ok, false)
    assert.ok(noNameStep.validation.errors.some((e) => e.role === 'steps'))
    const fixedNameStep = await check({ files: Object.assign({}, files, { dwdAdapter: customAdapter }), dwdSteps: '4' })
    assert.equal(fixedNameStep.validation.ok, true)

    // Unpruned checkpoint (even with pruned-like filename? filename has unpruned & fl2va) rejected by missing adaln_t_table.
    const unpruned = await check({ files: Object.assign({}, files, { checkpoint: ckptUnpruned }) })
    assert.equal(unpruned.validation.ok, false)
    assert.ok(unpruned.validation.results.checkpoint.state === 'invalid')
    assert.ok(!unpruned.validation.confirmRequired.some((c) => c.role === 'checkpoint'))

    // Missing audio branch caught by header keys.
    const noAudio = await check({ files: Object.assign({}, files, { checkpoint: ckptNoAudio }) })
    assert.equal(noAudio.validation.ok, false)
    assert.ok(noAudio.validation.results.checkpoint.message.includes('音频分支'))

    // Filename has w4a8 but no fl2va -> starts as confirm (unknown family); DWD low-bit guard flips to invalid and clears confirmRequired.
    const lowBitConfirm = await check({ files: Object.assign({}, files, { checkpoint: int4Unknown }) })
    assert.equal(lowBitConfirm.validation.ok, false)
    assert.equal(lowBitConfirm.validation.results.checkpoint.state, 'invalid')
    assert.ok(!lowBitConfirm.validation.confirmRequired.some((c) => c.role === 'checkpoint'))

    // Global extraArgs --window-frames blocks DWD saves.
    const settingsRes = await invokeRoute('POST', '/settings', { engineOptions: { extraArgs: '--window-frames 240' } })
    assert.equal(settingsRes.statusCode, 200, settingsRes.raw)
    const withGlobalWindow = await check({})
    assert.equal(withGlobalWindow.validation.ok, false)
    assert.ok(withGlobalWindow.validation.errors.some((e) => e.role === 'window-frames'))
    await invokeRoute('POST', '/settings', { engineOptions: { extraArgs: '' } })

    // Save a valid DWD version and verify the 6-cell summary card swaps videoVae for dwdAdapter.
    const saved = await invokeRoute('POST', '/model-config/save', {
      page: 'fl', activate: true,
      version: { name: 'DWD Summary', kind: 'dwd', files, loras: [], dwdSteps: '4' },
    })
    assert.equal(saved.statusCode, 200, saved.raw)
    const stateRes = await invokeRoute('GET', '/state')
    const summary = stateRes.json.modelPages.fl.summary
    assert.equal(summary.kind, 'dwd')
    const roleIds = summary.fields.map((f) => f.role)
    assert.ok(roleIds.includes('dwdAdapter') && !roleIds.includes('videoVae'))
    const dwdField = summary.fields.find((f) => f.role === 'dwdAdapter')
    assert.equal(dwdField.label, 'DWD Adapter')
    assert.equal(dwdField.state, 'ok')
  } finally {
    if (prevProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = prevProfile
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('model-config check enforces spectral/guidance/slg/cfg/knots cross rules and required videoVae on imgedit/repaint', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-inf-val-'))
  const prevProfile = process.env.DSH_PROFILE_DIR
  process.env.DSH_PROFILE_DIR = tmpDir
  const writeTensors = async (name, keys) => {
    const headerObj = {}
    for (const k of keys) headerObj[k] = { dtype: 'F16', shape: [1], data_offsets: [0, 2] }
    const header = Buffer.from(JSON.stringify(headerObj), 'utf8')
    const len = Buffer.alloc(8)
    len.writeBigUInt64LE(BigInt(header.length), 0)
    const file = path.join(tmpDir, name)
    await fsp.writeFile(file, Buffer.concat([len, header, Buffer.alloc(2)]))
    return file
  }
  try {
    const emptyPages = {}
    for (const p of ['fl', 'ref', 'image', 'imgedit', 'repaint', 'remake', 'scene', 'upscale']) {
      emptyPages[p] = { activeVersionId: '', versions: [] }
    }
    await fsp.writeFile(path.join(tmpDir, 'studio-workbench.json'), JSON.stringify({
      schemaVersion: 2, imageEditSplitDone: true, pageConfigs: emptyPages,
    }), 'utf8')
    const ckpt = await writeTensors('minimax_h3_fl2va_pruned_int8_convrot.safetensors', ['adaln_t_table', 'audio_patch_proj.weight'])
    const h3ImgCkpt = await writeTensors('minimax_h3_image_pruned_int8_convrot.safetensors', ['adaln_t_table'])
    const enc = await writeTensors('qwen3vl_32b_minimax_h3_int8_convrot.safetensors', ['model.embed_tokens.weight'])
    const vvae = await writeTensors('minimax_h3_video_vae_int8_convrot.safetensors', ['encoder.conv.weight'])
    const avae = await writeTensors('minimax_h3_audio_vae_fp32.safetensors', ['audio_enc.weight'])
    const ivae = await writeTensors('ostris_h3_image_vae_fp16.safetensors', ['dec.weight'])

    const check = async (page, version) => {
      const input = (page === 'fl' || page === 'ref') && version.kind === 'standard'
        ? { scheduleMode: 'steps', ...version, params: { steps: '25', ...(version.params || {}) } }
        : version
      const res = await invokeRoute('POST', '/model-config/check', { page, version: input })
      assert.equal(res.statusCode, 200, res.raw)
      return res.json.version
    }

    const flFiles = { checkpoint: ckpt, textEncoder: enc, videoVae: vvae, audioVae: avae }

    // Clean spectral preset on H3 FL2VA (default sampler lcm / euler) is accepted.
    const cleanSpectral = await check('fl', { name: 'Spectral OK', kind: 'standard', files: flFiles, loras: [], params: { steps: '28', sampler: 'euler', spectral: 'on' } })
    assert.equal(cleanSpectral.validation.ok, true, JSON.stringify(cleanSpectral.validation.errors))

    // Spectral conflicts with latent-upscaler (kind latent) and guidance without cfg>1.
    const latentSpectral = await check('fl', {
      name: 'Latent Spectral', kind: 'latent', files: Object.assign({}, flFiles),
      loras: [], latentPlan: '6', latentRecipe: 'h3', params: { spectral: 'on' },
    })
    assert.equal(latentSpectral.validation.ok, false)
    assert.ok(latentSpectral.validation.errors.some((e) => /spectral/.test(e.message) && /latent-upscaler|潜空间放大/.test(e.message)))

    const guidLowCfg = await check('fl', {
      name: 'Guidance low cfg', kind: 'standard', files: flFiles, loras: [],
      params: { steps: '25', guidance: 'zero-star', cfg: '1.0' },
    })
    assert.equal(guidLowCfg.validation.ok, false)
    assert.ok(guidLowCfg.validation.errors.some((e) => e.role === 'guidance'))

    const guidNeedNeg = await check('fl', {
      name: 'Guidance no neg', kind: 'standard', files: flFiles, loras: [],
      params: { steps: '25', guidance: 'zero-star', cfg: '4.0', 'prompt-neg': '' },
    })
    assert.equal(guidNeedNeg.validation.ok, false)
    assert.ok(guidNeedNeg.validation.errors.some((e) => e.role === 'prompt-neg'))

    const guidOk = await check('fl', {
      name: 'Guidance ok', kind: 'standard', files: flFiles, loras: [],
      params: { steps: '25', guidance: 'zero-star', cfg: '4.0', 'prompt-neg': 'blurry, low quality' },
    })
    assert.equal(guidOk.validation.ok, true, JSON.stringify(guidOk.validation.errors))

    // remake/scene/repaint knots now require knotsValid (strictly decreasing, [0,1], ending in 0).
    for (const page of ['remake', 'scene']) {
      const badKnots = await check(page, {
        name: page + ' bad knots', kind: 'standard',
        files: flFiles, loras: [],
        params: { remake: 'on', sampler: 'euler', cfg: '1.0', knots: '1.0,0.8,0.5', 'keyframe-until': '0.9' },
      })
      assert.equal(badKnots.validation.ok, false)
      assert.ok(badKnots.validation.errors.some((e) => e.role === 'knots'), page)
    }
    const repaintBadKnots = await check('repaint', {
      name: 'Repaint bad knots', kind: 'ref2va',
      files: { checkpoint: ckpt, textEncoder: enc, imageVae: ivae, videoVae: vvae },
      loras: [], params: { sampler: 'lcm', knots: '1.2,0.8,0', cfg: '1.0' },
    })
    assert.ok(repaintBadKnots.validation.errors.some((e) => e.role === 'knots'))

    // remake with default remake=on + keyframe-until=0.9 rejects spectral.
    const remakeSpectral = await check('remake', {
      name: 'Remake spectral', kind: 'standard', files: flFiles, loras: [],
      params: { remake: 'on', sampler: 'euler', cfg: '1.0', knots: '1.0,0.8,0', 'keyframe-until': '0.9', spectral: 'on' },
    })
    assert.equal(remakeSpectral.validation.ok, false)
    assert.ok(remakeSpectral.validation.errors.some((e) => /spectral/.test(e.message)))

    // Global extraArgs --window-frames conflicts with spectral=on on H3 FL2VA.
    const s1 = await invokeRoute('POST', '/settings', { engineOptions: { extraArgs: '--window-frames 120' } })
    assert.equal(s1.statusCode, 200, s1.raw)
    try {
      const extraWin = await check('fl', { name: 'Spectral plus extra window', kind: 'standard', files: flFiles, loras: [], params: { steps: '25', spectral: 'on' } })
      assert.equal(extraWin.validation.ok, false)
      assert.ok(extraWin.validation.errors.some((e) => /window-frames/.test(e.message)))
    } finally {
      await invokeRoute('POST', '/settings', { engineOptions: { extraArgs: '' } })
    }

    // Ideogram rejects spectral, guidance, and slg even via direct API payloads.
    const ideoCkpt = await writeTensors('ideogram_4.6_int8_convrot.safetensors', ['embed_image_indicator.weight'])
    const ideoEnc = await writeTensors('qwen3vl_8b_int8_convrot.safetensors', ['model.embed_tokens.weight'])
    const fluxVae = await writeTensors('flux2-vae.safetensors', ['decoder.conv_in.bias'])
    const ideoSpec = await check('imgedit', {
      name: 'Ideo spectral', kind: 'ideogram4',
      files: { checkpoint: ideoCkpt, textEncoder: ideoEnc, imageVae: fluxVae },
      loras: [], params: { spectral: 'on', guidance: 'linear' },
    })
    assert.equal(ideoSpec.validation.ok, false)
    assert.ok(ideoSpec.validation.errors.some((e) => e.role === 'spectral'))
    assert.ok(ideoSpec.validation.errors.some((e) => e.role === 'guidance'))

    // DWD ignores leftover sampler/knots from prior kind in version.params: spectral=on uses effective piflow and no knots.
    const adapter = await writeTensors('pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors', ['dwd_norm_out.linear.weight'])
    const dwdSpec = await check('fl', {
      name: 'DWD with spectral', kind: 'dwd',
      files: { checkpoint: ckpt, textEncoder: enc, audioVae: avae, dwdAdapter: adapter },
      loras: [], params: { sampler: 'er_sde', knots: '0.3,0.1', spectral: 'on' },
    })
    assert.equal(dwdSpec.validation.ok, true, JSON.stringify(dwdSpec.validation.errors))

    // videoVae required for non-Ideogram imgedit and repaint, not for Ideogram or image.
    for (const [page, kind, files] of [
      ['imgedit', 'image', { checkpoint: h3ImgCkpt, textEncoder: enc, imageVae: ivae, videoVae: '' }],
      ['repaint', 'ref2va', { checkpoint: ckpt, textEncoder: enc, imageVae: ivae, videoVae: '' }],
    ]) {
      const missingVvae = await check(page, { name: page + ' no vvae', kind, files, loras: [], params: {} })
      assert.equal(missingVvae.validation.ok, false, page)
      assert.ok(missingVvae.validation.requiredRoles.includes('videoVae'))
      assert.equal(missingVvae.validation.results.videoVae.state, 'missing')
      assert.ok(missingVvae.validation.errors.some((e) => e.role === 'videoVae'))
      assert.ok(!missingVvae.validation.warnings.some((w) => w.role === 'videoVae'))
      assert.ok(!missingVvae.validation.confirmRequired.some((c) => c.role === 'videoVae'))
    }

    // Valid imgedit with videoVae passes and shows videoVae in 6-cell summary card.
    const savedImgedit = await invokeRoute('POST', '/model-config/save', {
      page: 'imgedit', activate: true,
      version: {
        name: 'ImgEdit ready', kind: 'image',
        files: { checkpoint: h3ImgCkpt, textEncoder: enc, imageVae: ivae, videoVae: vvae },
        loras: [], params: {},
      },
    })
    assert.equal(savedImgedit.statusCode, 200, savedImgedit.raw)
    assert.equal(savedImgedit.json.version.validation.ok, true, JSON.stringify(savedImgedit.json.version.validation.errors))
    const stateRes = await invokeRoute('GET', '/state')
    const summaryFields = stateRes.json.modelPages.imgedit.summary.fields
    const vvaeCard = summaryFields.find((f) => f.role === 'videoVae')
    assert.ok(vvaeCard && vvaeCard.state === 'ok')

    // versionPresetLines normalizes knots spaces on remake/repaint so Tela from_chars parses them.
    const localCtx = createServerContext()
    const localEngine = createEngineService(localCtx)
    const lines = localEngine.versionPresetLines('remake', {
      kind: 'standard', files: flFiles, params: { knots: '1.0, 0.8, 0' },
    })
    assert.ok(lines.includes('knots=1,0.8,0'), JSON.stringify(lines))
  } finally {
    if (prevProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = prevProfile
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('submitJob and generateImage preflight reject invalid spectral combinations before calling upstream engine', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-inf-job-'))
  const prevProfile = process.env.DSH_PROFILE_DIR
  process.env.DSH_PROFILE_DIR = tmpDir
  const prevFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts })
    if (String(url).endsWith('/v1/videos')) {
      return {
        ok: true,
        json: async () => ({ id: 'vid-preflight-1', size: '736x1312', frames: 22, seconds: 1 }),
      }
    }
    if (String(url).includes('/v1/images/')) {
      const png = Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex'), Buffer.alloc(16)])
      return { ok: true, json: async () => ({ data: [{ b64_json: png.toString('base64') }] }) }
    }
    return { ok: false, status: 404, json: async () => ({}) }
  }
  try {
    const ctx = createServerContext()
    ctx.state.OUTPUT_DIR = path.join(tmpDir, 'out')
    ctx.state.INDEX_FILE = path.join(tmpDir, 'library.json')
    ctx.state.SPILL_DIR = path.join(tmpDir, 'spill')
    ctx.services.telemetry = { diag: () => undefined, pushLog: () => undefined, pushState: () => undefined }
    ctx.services.history = {
      newHistoryId: () => 'img_preflight_1',
      recordHistory: async () => undefined,
      readIndex: async () => ({}),
      writeIndexEntry: async () => undefined,
    }
    const versionConflict = {
      id: 'vConflict', name: 'Bad spectral', kind: 'standard', scheduleMode: 'steps',
      files: { checkpoint: path.join(tmpDir, 'ckpt.safetensors'), textEncoder: path.join(tmpDir, 'enc.safetensors'), videoVae: path.join(tmpDir, 'vvae.safetensors'), audioVae: path.join(tmpDir, 'avae.safetensors') },
      loras: [], params: { steps: '25', spectral: 'on', guidance: 'zero-star', cfg: '4.0', 'prompt-neg': 'neg' },
    }
    const versionClean = Object.assign({}, versionConflict, { id: 'vClean', name: 'Clean', params: { steps: '25' } })
    const versionRepaintSpec = Object.assign({}, versionConflict, { id: 'vRepSpec', name: 'Repaint spectral', kind: 'ref2va', params: { sampler: 'lcm', spectral: 'on' } })
    const versionImgSpec = {
      id: 'vImgSpec', name: 'H3 image spectral', kind: 'image',
      files: { checkpoint: path.join(tmpDir, 'h3img.safetensors'), textEncoder: path.join(tmpDir, 'enc.safetensors'), imageVae: path.join(tmpDir, 'ivae.safetensors') },
      loras: [], params: { spectral: 'on', sampler: 'euler', steps: '28' },
    }
    const config = {
      engineOptions: {},
      pageConfigs: {
        fl: { activeVersionId: 'vConflict', versions: [versionConflict, versionClean] },
        repaint: { activeVersionId: 'vRepSpec', versions: [versionRepaintSpec] },
        image: { activeVersionId: 'vImgSpec', versions: [versionImgSpec] },
      },
    }
    ctx.services.configStore = { readConfig: async () => config }
    ctx.services.modelConfig = {
      MODEL_PATH_KEYS: ['checkpoint'],
      pageVersionFor: (cfg, pageId, versionId) => {
        const pg = cfg && cfg.pageConfigs ? cfg.pageConfigs[pageId] : null
        if (!pg || !Array.isArray(pg.versions)) return null
        return versionId ? (pg.versions.find((v) => v.id === versionId) || null) : pg.versions[0]
      },
    }
    const service = createEngineService(ctx)
    ctx.engine.session = { pageId: 'fl', versionId: 'vConflict', kind: 'standard' }
    await assert.rejects(
      service.submitJob({ page: 'fl', prompt: 'a cat', size: '736x1312', frames: 22 }),
      (err) => {
        assert.equal(err.statusCode, 400)
        assert.equal(err.code, 'INFERENCE_PARAMS_INVALID')
        assert.ok(err.message.includes('spectral'))
        return true
      },
    )
    assert.equal(calls.length, 0, 'conflicting job must not reach engine fetch')

    // Clean preset goes through to mocked /v1/videos.
    ctx.engine.session = { pageId: 'fl', versionId: 'vClean', kind: 'standard', versionName: 'Clean' }
    const okRecord = await service.submitJob({ page: 'fl', prompt: 'a cat', size: '736x1312', frames: 22, seed: '123' })
    assert.equal(okRecord.id, 'vid-preflight-1')
    assert.equal(calls.length, 1)

    // Repaint redraw with session spectral=on is blocked before /v1/images/edits fetch even at denoise=1 (canvas conflict).
    const pngFile = path.join(tmpDir, 'base.png')
    await fsp.writeFile(pngFile, Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6360000000020001e221bc330000000049454e44ae426082', 'hex'))
    ctx.engine.session = { pageId: 'repaint', versionId: 'vRepSpec', kind: 'ref2va', versionName: 'Repaint spectral' }
    const beforeImgCalls = calls.length
    await assert.rejects(
      service.generateImage({ mode: 'redraw', prompt: 'repaint test', image: pngFile, denoise: '1' }),
      (err) => err.statusCode === 400 && err.code === 'INFERENCE_PARAMS_INVALID',
    )
    assert.equal(calls.length, beforeImgCalls, 'conflicting redraw must not call engine image API')

    // H3-Image text generation with valid spectral preset succeeds and reaches engine.
    ctx.engine.session = { pageId: 'image', versionId: 'vImgSpec', kind: 'image', versionName: 'H3 image spectral', paramsSummary: {} }
    const imgRes = await service.generateImage({ mode: 'text', prompt: 'portrait', size: '512x512', seed: '42' })
    assert.ok(imgRes && (Array.isArray(imgRes.images) || imgRes.files || typeof imgRes === 'object'))
    assert.ok(calls.some((c) => c.url.endsWith('/v1/images/generations')))
  } finally {
    globalThis.fetch = prevFetch
    if (prevProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = prevProfile
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('engine serve startup guard blocks incompatible quant and auto-inferred int4 VAE decode before spawn', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-quant-start-'))
  try {
    const ctx = createServerContext()
    ctx.state.OUTPUT_DIR = path.join(tmpDir, 'out')
    ctx.state.SPILL_DIR = path.join(tmpDir, 'spill')
    ctx.state.detection.exe = 'D:/fake/tela.exe'
    ctx.services.modelConfig = {
      PAGE_DEFS: { fl: { pipeline: 'fl2va' }, image: { pipeline: 'image' }, dwdPage: { pipeline: 'fl2va' } },
      normalizeKnotText: (v) => String(v || ''),
    }
    const service = createEngineService(ctx)
    const int4VaeVersion = {
      kind: 'standard',
      files: {
        checkpoint: path.join(tmpDir, 'm.safetensors'),
        videoVae: path.join(tmpDir, 'minimax_h3_video_vae_int4.safetensors'),
        audioVae: path.join(tmpDir, 'a.safetensors'),
        textEncoder: path.join(tmpDir, 't.safetensors'),
      },
    }

    // Effective quant map includes inferred int4 on video pages, omits vae-video-dec on image/dwd pages.
    assert.equal(service.effectiveServeQuantMap('fl', int4VaeVersion, {})['vae-video-dec'], 'int4')
    assert.equal(service.effectiveServeQuantMap('image', int4VaeVersion, {})['vae-video-dec'], undefined)
    assert.equal(service.effectiveServeQuantMap('fl', { ...int4VaeVersion, kind: 'dwd' }, {})['vae-video-dec'], undefined)

    // Ada sm_89 allows inferred int4; Blackwell sm_120 blocks it unless user sets int8 explicitly.
    assert.doesNotThrow(() => service.assertServeQuantSupported('fl', int4VaeVersion, {}, {}, { computeCap: '8.9' }))
    assert.throws(
      () => service.assertServeQuantSupported('fl', int4VaeVersion, {}, {}, { computeCap: '12.0' }),
      (err) => err.status === 400 && /vae-video-dec=int4/.test(err.message) && /自动推断/.test(err.message),
    )
    assert.doesNotThrow(() => service.assertServeQuantSupported('fl', int4VaeVersion, { quantVaeVideoDec: 'int8' }, {}, { computeCap: '12.0' }))
    // extraArgs cannot bypass quant hardware gate at startup.
    assert.throws(
      () => service.assertServeQuantSupported('fl', int4VaeVersion, { quantVaeVideoDec: 'int8', extraArgs: '--quant vae-video-dec=int4' }, {}, { computeCap: '12.0' }),
      /vae-video-dec=int4/,
    )

    // Real spawnEngineForTarget must reject before spawning a child process when GPU forbids inferred int4 VAE decode.
    ctx.services.configStore = { readConfig: async () => ({ engineOptions: {} }) }
    ctx.services.telemetry = {
      sampleSystem: async () => ({ computeCap: '12.0', gpuName: 'NVIDIA GeForce RTX 5070 Ti' }),
      pushLog: () => undefined, pushState: () => undefined, diag: () => undefined,
    }
    await assert.rejects(
      service.spawnEngineForTarget({ pageId: 'fl', versionId: 'v1', version: int4VaeVersion, runtimePreset: '', latentRoot: '' }),
      (err) => err.status === 400 && /vae-video-dec=int4/.test(err.message),
    )
    assert.equal(ctx.engine.child, null, 'no engine child should be spawned when quant preflight fails')
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('/settings exposes gpu computeCap and enforces quant enum and GPU red lines on save', async () => {
  const { parseComputeCapSm } = await import('../engine-settings.js')
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-settings-route-'))
  const prevProfile = process.env.DSH_PROFILE_DIR
  process.env.DSH_PROFILE_DIR = tmpDir
  const emptyPages = {}
  for (const p of ['fl', 'ref', 'image', 'imgedit', 'repaint', 'remake', 'scene', 'upscale']) {
    emptyPages[p] = { activeVersionId: '', versions: [] }
  }
  await fsp.writeFile(path.join(tmpDir, 'studio-workbench.json'), JSON.stringify({
    schemaVersion: 2, imageEditSplitDone: true, pageConfigs: emptyPages,
  }), 'utf8')
  const get0 = await invokeRoute('GET', '/settings')
  assert.equal(get0.statusCode, 200, get0.raw)
  assert.ok(get0.json.gpu && typeof get0.json.gpu === 'object')
  assert.ok(Array.isArray(get0.json.quantWarnings))
  const sm = parseComputeCapSm(get0.json.gpu.computeCap)

  try {
    // Enum errors are always rejected regardless of GPU.
    const badEnum = await invokeRoute('POST', '/settings', { engineOptions: { extraArgs: '--quant dit=int4' } })
    assert.equal(badEnum.statusCode, 400)
    assert.ok(/quant/.test(badEnum.json.error))
    const badPart = await invokeRoute('POST', '/settings', { engineOptions: { extraArgs: '--quant unknownpart=int8' } })
    assert.equal(badPart.statusCode, 400)

    // Hardware red lines: only asserted strictly when compute capability is known.
    if (sm !== null && sm >= 90) {
      const w4a4 = await invokeRoute('POST', '/settings', { engineOptions: { quantDit: 'w4a4' } })
      assert.equal(w4a4.statusCode, 400)
      assert.ok(/dit=w4a4/.test(w4a4.json.error))
      const vaeInt4 = await invokeRoute('POST', '/settings', { engineOptions: { quantVaeVideoDec: 'int4' } })
      assert.equal(vaeInt4.statusCode, 400)
      const extraBypass = await invokeRoute('POST', '/settings', { engineOptions: { extraArgs: '--quant dit=w4a4' } })
      assert.equal(extraBypass.statusCode, 400)
    } else if (sm !== null && sm < 90 && sm !== 80) {
      // sm_75/86/89 allow w4a4 and vae-video-dec=int4.
      const okLow = await invokeRoute('POST', '/settings', { engineOptions: { quantDit: 'w4a4', quantVaeVideoDec: 'int4' } })
      assert.equal(okLow.statusCode, 200, okLow.raw)
    }

    // w4a8 is allowed on all GPUs; persisted quantWarnings recompute on GET.
    const okW4a8 = await invokeRoute('POST', '/settings', { engineOptions: { quantDit: 'w4a8', quantVaeVideoDec: '', extraArgs: '' } })
    assert.equal(okW4a8.statusCode, 200, okW4a8.raw)
    const onDisk = JSON.parse(await fsp.readFile(path.join(tmpDir, 'studio-workbench.json'), 'utf8'))
    assert.equal(onDisk.engineOptions.quantDit, 'w4a8', 'settings must be written inside isolated temp profile')
    const getAfter = await invokeRoute('GET', '/settings')
    assert.equal(getAfter.json.settings.engineOptions.quantDit, 'w4a8')
  } finally {
    if (prevProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = prevProfile
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('POST /jobs verifies session fingerprint and switches safely or returns 409 without misrouting', async () => {
  const { createRoutes: createWorkflowRoutes } = await import('../src/server/routes/workflow-routes.js')
  const { engineLaunchSignature, DEFAULT_ENGINE_OPTIONS } = await import('../engine-settings.js')

  const flV1 = {
    id: 'fl-v1', name: 'FL V1', kind: 'standard', scheduleMode: 'steps',
    files: { checkpoint: 'D:/m/fl_int8.safetensors', textEncoder: 'D:/m/te.safetensors', videoVae: 'D:/m/vv.safetensors', audioVae: 'D:/m/av.safetensors' },
    params: { steps: '25' }, loras: [],
  }
  const flV2 = Object.assign({}, flV1, { id: 'fl-v2', name: 'FL V2', params: { steps: '8' } })
  const refV1 = Object.assign({}, flV1, { id: 'ref-v1', name: 'Ref V1', files: Object.assign({}, flV1.files, { checkpoint: 'D:/m/ref_int8.safetensors' }) })
  const remakeV1 = Object.assign({}, flV1, { id: 'remake-v1', name: 'Remake', kind: 'standard', params: { remake: 'on' } })
  const imageV1 = {
    id: 'img-v1', name: 'Ideo', kind: 'ideogram4',
    files: { checkpoint: 'D:/m/ideogram_4.6_int8_convrot.safetensors', textEncoder: 'D:/m/enc8.safetensors', imageVae: 'D:/m/flux2-vae.safetensors' },
    params: { steps: '12' }, loras: [],
  }
  const pageConfigs = {
    fl: { activeVersionId: 'fl-v1', versions: [flV1, flV2] },
    ref: { activeVersionId: 'ref-v1', versions: [refV1] },
    remake: { activeVersionId: 'remake-v1', versions: [remakeV1] },
    scene: { activeVersionId: '', versions: [] },
    image: { activeVersionId: 'img-v1', versions: [imageV1] },
  }
  const PAGE_DEFS = {
    fl: { pipeline: 'fl2va' }, ref: { pipeline: 'ref2va' }, remake: { pipeline: 'remake' }, scene: { pipeline: 'scene' },
    image: { pipeline: 'image' }, upscale: { pipeline: 'upscale' },
  }
  const pageVersionFor = (cfg, pageId, versionId) => {
    const pg = cfg && cfg.pageConfigs ? cfg.pageConfigs[pageId] : null
    if (!pg || !Array.isArray(pg.versions) || !pg.versions.length) return null
    if (versionId) return pg.versions.find((v) => v.id === versionId) || null
    return pg.versions.find((v) => v.id === pg.activeVersionId) || pg.versions[0]
  }

  const fpCtx = createServerContext()
  fpCtx.services.modelConfig = { PAGE_DEFS }
  const computeFp = (pageId, v) => createEngineService(fpCtx).versionFingerprint(pageId, v)

  function harness(initialSession, options = {}) {
    const ctx = createServerContext()
    ctx.engine.session = Object.assign({}, initialSession)
    ctx.engine.adopted = Boolean(options.live !== false)
    ctx.engine.child = null
    const events = []
    const versionFingerprint = (pageId, v) => computeFp(pageId, v)
    ctx.services.configStore = { readConfig: async () => ({ pageConfigs, engineOptions: DEFAULT_ENGINE_OPTIONS }) }
    ctx.services.telemetry = { pushState: () => undefined, diag: () => undefined }
    ctx.services.installer = { telaInstall: { running: Boolean(options.installing) } }
    ctx.services.upscale = {}
    ctx.services.longfilm = { longFilm: { running: false } }
    ctx.services.promptProfiles = {}
    ctx.services.llmBridge = {}
    ctx.services.modelConfig = {
      PAGE_DEFS,
      pageConfigFor: (cfg, pageId) => cfg.pageConfigs[pageId] || null,
      pageVersionFor,
      validateVersion: async () => ({ ok: true }),
    }
    ctx.services.engine = {
      health: async () => ({ ready: options.healthReady !== false, version: '0.6.1', abi_version: 5 }),
      startEngine: options.startEngine || (async (pageId, versionId) => {
        events.push('start:' + pageId + ':' + versionId)
        const targetV = pageVersionFor({ pageConfigs }, pageId, versionId)
        ctx.engine.session = {
          pageId, versionId: targetV.id, kind: targetV.kind,
          fingerprint: versionFingerprint(pageId, targetV),
          launchSignature: engineLaunchSignature({ vramBudget: 'auto', gpuLimit: 100 }, DEFAULT_ENGINE_OPTIONS),
        }
        return { status: 'ready', session: ctx.engine.session }
      }),
      submitJob: async (b) => {
        events.push('submit:' + (b.page || ctx.engine.session.pageId))
        return { id: 'job-ok', pageId: b.page || ctx.engine.session.pageId }
      },
      cancelVideoJob: async () => ({}),
      executeImageWork: async () => ({}),
      versionFingerprint,
      resolveResources: async () => ({ vramBudget: 'auto', gpuLimit: 100 }),
      resolveEngineOptions: async () => DEFAULT_ENGINE_OPTIONS,
    }
    ctx.readJsonBody = async (req) => req.body
    ctx.sendJson = (res, code, obj) => { res.statusCode = code; res.json = obj }
    const route = createWorkflowRoutes(ctx)
    return {
      ctx,
      events,
      call: async (body) => {
        const res = {}
        await route({ body }, res, null, new URL('http://localhost/api/studio-workbench/jobs'), '/jobs', 'POST')
        return res
      },
    }
  }

  const matchSig = engineLaunchSignature({ vramBudget: 'auto', gpuLimit: 100 }, DEFAULT_ENGINE_OPTIONS)
  const flSession = { pageId: 'fl', versionId: 'fl-v1', kind: 'standard', fingerprint: computeFp('fl', flV1), launchSignature: matchSig }

  // 1. Matching session fingerprint & launch signature -> direct submit, no restart.
  const h1 = harness(flSession)
  const r1 = await h1.call({ page: 'fl', prompt: 'hello', size: '736x1312', frames: 22 })
  assert.equal(r1.statusCode, 200, JSON.stringify(r1.json))
  assert.deepEqual(h1.events, ['submit:fl'])

  // 2. Requesting an explicit non-active version (flV2) whose fingerprint differs -> switches via startEngine once before submit.
  const h2 = harness(flSession)
  const r2 = await h2.call({ page: 'fl', versionId: 'fl-v2', prompt: 'hello', size: '736x1312', frames: 22 })
  assert.equal(r2.statusCode, 200, JSON.stringify(r2.json))
  assert.deepEqual(h2.events, ['start:fl:fl-v2', 'submit:fl'])

  // 3. Ref engine running while caller posts fl job: switch happens before submit (never misrouted).
  const refFingerprint = computeFp('ref', refV1)
  const h3 = harness({ pageId: 'ref', versionId: 'ref-v1', kind: 'standard', fingerprint: refFingerprint, launchSignature: matchSig })
  const r3 = await h3.call({ page: 'fl', prompt: 'fl prompt', size: '736x1312', frames: 22 })
  assert.equal(r3.statusCode, 200)
  assert.deepEqual(h3.events, ['start:fl:fl-v1', 'submit:fl'])

  // 4. Mismatched session when switch blocked by busy work (startEngine 409) -> 409 and NO submit.
  const h4 = harness({ pageId: 'ref', versionId: 'ref-v1', fingerprint: refFingerprint, launchSignature: matchSig }, {
    startEngine: async () => { throw Object.assign(new Error('当前有生成任务正在运行，完成后再切换引擎模型'), { status: 409 }) },
  })
  const r4 = await h4.call({ page: 'fl', prompt: 'should not run' })
  assert.equal(r4.statusCode, 409)
  assert.ok(!h4.events.some((e) => e.startsWith('submit')))

  // 5. Nonexistent explicit versionId -> 400 without touching engine.
  const h5 = harness(flSession)
  const r5 = await h5.call({ page: 'fl', versionId: 'does-not-exist', prompt: 'x' })
  assert.equal(r5.statusCode, 400)
  assert.equal(r5.json.code, 'TARGET_VERSION_NOT_FOUND')
  assert.deepEqual(h5.events, [])

  // 6. Remake omits page -> uses current session page when matching (no restart).
  const remakeFp = computeFp('remake', remakeV1)
  const h6 = harness({ pageId: 'remake', versionId: 'remake-v1', fingerprint: remakeFp, launchSignature: matchSig })
  const r6 = await h6.call({ prompt: 'remake body without page', frames: 39 })
  assert.equal(r6.statusCode, 200)
  assert.deepEqual(h6.events, ['submit:remake'])

  // 7. Video /jobs cannot target an image/upscale session page or unknown page.
  const imgFp = computeFp('image', imageV1)
  const h7 = harness({ pageId: 'image', versionId: 'img-v1', fingerprint: imgFp, launchSignature: matchSig })
  const r7 = await h7.call({ prompt: 'no page specified on image engine' })
  assert.equal(r7.statusCode, 400)
  const r7b = await h7.call({ page: 'image', prompt: 'explicit image page' })
  assert.equal(r7b.statusCode, 400)
  const r7c = await h7.call({ page: 'bogus-page', prompt: 'bad page' })
  assert.equal(r7c.statusCode, 400)

  // 8. Stopped engine keeps existing 409 contract (no surprise auto-start from stopped).
  const h8 = harness(flSession, { live: false })
  const r8 = await h8.call({ page: 'fl', prompt: 'x' })
  assert.equal(r8.statusCode, 409)

  // 9. Matching version recipe but different launch signature -> safe switch via startEngine.
  const h9 = harness(Object.assign({}, flSession, { launchSignature: 'stale-launch-sig' }))
  const r9 = await h9.call({ page: 'fl', prompt: 'x' })
  assert.equal(r9.statusCode, 200)
  assert.deepEqual(h9.events, ['start:fl:fl-v1', 'submit:fl'])
})

test('DWD window-frames error is emitted once and global extraArgs --window-frames 0 overrides preset', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-dwd-win-dedupe-'))
  const prevProfile = process.env.DSH_PROFILE_DIR
  process.env.DSH_PROFILE_DIR = tmpDir
  const writeTensors = async (name, keys) => {
    const headerObj = {}
    for (const k of keys) headerObj[k] = { dtype: 'F16', shape: [1], data_offsets: [0, 2] }
    const header = Buffer.from(JSON.stringify(headerObj), 'utf8')
    const len = Buffer.alloc(8)
    len.writeBigUInt64LE(BigInt(header.length), 0)
    const file = path.join(tmpDir, name)
    await fsp.writeFile(file, Buffer.concat([len, header, Buffer.alloc(2)]))
    return file
  }
  try {
    const emptyPages = {}
    for (const p of ['fl', 'ref', 'image', 'imgedit', 'repaint', 'remake', 'scene', 'upscale']) emptyPages[p] = { activeVersionId: '', versions: [] }
    await fsp.writeFile(path.join(tmpDir, 'studio-workbench.json'), JSON.stringify({ schemaVersion: 2, imageEditSplitDone: true, pageConfigs: emptyPages }), 'utf8')
    const ckpt = await writeTensors('minimax_h3_fl2va_pruned_int8_convrot.safetensors', ['adaln_t_table', 'audio_patch_proj.weight'])
    const enc = await writeTensors('qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors', ['model.embed_tokens.weight'])
    const avae = await writeTensors('minimax_h3_audio_vae_fp32.safetensors', ['audio_enc.weight'])
    const adapter = await writeTensors('pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors', ['dwd_norm_out.linear.weight'])
    const baseVersion = {
      name: 'DWD win', kind: 'dwd', dwdSteps: 4,
      files: { checkpoint: ckpt, textEncoder: enc, audioVae: avae, dwdAdapter: adapter },
      loras: [], params: { 'window-frames': '120' },
    }

    const r1 = await invokeRoute('POST', '/model-config/check', { page: 'fl', version: baseVersion })
    const w1 = r1.json.version.validation.errors.filter((e) => e.role === 'window-frames' && /DWD/.test(e.message))
    assert.equal(w1.length, 1, 'duplicate window-frames DWD errors not allowed: ' + JSON.stringify(r1.json.version.validation.errors))

    // extraArgs --window-frames 0 overrides preset 120 in argv -> windowing off -> not blocked.
    await invokeRoute('POST', '/settings', { engineOptions: { extraArgs: '--window-frames 0' } })
    try {
      const r2 = await invokeRoute('POST', '/model-config/check', { page: 'fl', version: baseVersion })
      const errs2 = r2.json.version.validation.errors
      assert.ok(!errs2.some((e) => e.role === 'window-frames'), 'extraArgs override to 0 should not be falsely blocked: ' + JSON.stringify(errs2))
      assert.equal(r2.json.version.validation.ok, true)
    } finally {
      await invokeRoute('POST', '/settings', { engineOptions: { extraArgs: '' } })
    }
  } finally {
    if (prevProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = prevProfile
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('model-config check and save reject non-H3 LoRA input dimensions from real 2D headers before engine launch', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-lora-dim-'))
  const prevProfile = process.env.DSH_PROFILE_DIR
  process.env.DSH_PROFILE_DIR = tmpDir
  const writeShaped = async (name, entries) => {
    const headerObj = {}
    let offset = 0
    for (const [key, shape] of Object.entries(entries)) {
      headerObj[key] = { dtype: 'F16', shape, data_offsets: [offset, offset + 2] }
      offset += 2
    }
    const header = Buffer.from(JSON.stringify(headerObj), 'utf8')
    const len = Buffer.alloc(8)
    len.writeBigUInt64LE(BigInt(header.length), 0)
    const file = path.join(tmpDir, name)
    await fsp.writeFile(file, Buffer.concat([len, header, Buffer.alloc(offset)]))
    return file
  }
  try {
    const emptyPages = {}
    for (const p of ['fl', 'ref', 'image', 'imgedit', 'repaint', 'remake', 'scene', 'upscale']) {
      emptyPages[p] = { activeVersionId: '', versions: [] }
    }
    await fsp.writeFile(path.join(tmpDir, 'studio-workbench.json'), JSON.stringify({
      schemaVersion: 2,
      imageEditSplitDone: true,
      pageConfigs: emptyPages,
    }), 'utf8')
    const [ckpt, enc, vvae, avae] = await Promise.all([
      writeShaped('minimax_h3_fl2va_int8.safetensors', { 'blocks.0.attn.qkv_proj.weight': [1, 1] }),
      writeShaped('qwen3vl_32b_minimax_h3_int8.safetensors', { 'model.embed_tokens.weight': [1, 1] }),
      writeShaped('minimax_h3_video_vae.safetensors', { 'encoder.conv.weight': [1, 1] }),
      writeShaped('minimax_h3_audio_vae.safetensors', { 'audio_enc.weight': [1, 1] }),
    ])
    const badLora = await writeShaped('next_scene_step2500.safetensors', {
      'diffusion_model.transformer_blocks.0.attn.to_q.lora_A.weight': [64, 4096],
      'diffusion_model.transformer_blocks.0.attn.to_q.lora_B.weight': [64, 5376],
    })
    const goodLora = await writeShaped('h3_style_lora.safetensors', {
      'diffusion_model.blocks.0.attn.qkv_proj.lora_A.weight': [32, 5376],
      'diffusion_model.blocks.0.attn.out_proj.lora_A.weight': [32, 7168],
      'diffusion_model.blocks.0.mlp.fc1.lora_A.weight': [32, 5376],
      'diffusion_model.blocks.0.mlp.fc2.lora_A.weight': [32, 14336],
      'diffusion_model.blocks.0.adaln_proj.linear.lora_A.weight': [32, 8],
    })
    const baseFiles = { checkpoint: ckpt, textEncoder: enc, videoVae: vvae, audioVae: avae }
    const draft = (loras) => ({
      name: 'dim check', kind: 'standard', files: baseFiles, loras,
      scheduleMode: 'steps', params: { steps: '25' },
    })

    const badCheck = await invokeRoute('POST', '/model-config/check', { page: 'fl', version: draft([{ path: badLora, strength: 1, apply: 'branch' }]) })
    assert.equal(badCheck.statusCode, 200, badCheck.raw)
    const badVersion = badCheck.json.version
    assert.equal(badVersion.validation.ok, false)
    assert.equal(badVersion.validation.loraOk, false)
    assert.equal(badVersion.validation.loras[0].state, 'invalid')
    assert.ok(badVersion.validation.loras[0].message.includes('4096') && badVersion.validation.loras[0].message.includes('5376'))

    const badSave = await invokeRoute('POST', '/model-config/save', { page: 'fl', version: draft([{ path: badLora, strength: 1, apply: 'branch' }]) })
    assert.equal(badSave.statusCode, 400, 'save must reject incompatible LoRA dimensions: ' + badSave.raw)
    assert.equal(badSave.json.code, 'MODEL_CONFIG_INVALID')
    assert.ok(badSave.json.error.includes('LoRA 输入维度'))

    // A single LoRA failing both dimension and fold rules yields separate
    // structured error entries and per-item messages so each translates cleanly.
    const w4a8Ckpt = await writeShaped('minimax_h3_fl2va_w4a8.safetensors', { 'blocks.0.attn.qkv_proj.weight': [1, 1] })
    const multiDraft = { ...draft([{ path: badLora, strength: 1, apply: 'fold' }]), files: { ...baseFiles, checkpoint: w4a8Ckpt } }
    const multiCheck = await invokeRoute('POST', '/model-config/check', { page: 'fl', version: multiDraft })
    assert.equal(multiCheck.statusCode, 200, multiCheck.raw)
    const multiValidation = multiCheck.json.version.validation
    assert.equal(multiValidation.loraOk, false)
    assert.equal(multiValidation.loras[0].messages.length, 2)
    const loraErrors = multiValidation.errors.filter((item) => item.role === 'lora')
    assert.equal(loraErrors.length, 2)
    assert.ok(loraErrors.some((item) => item.message.includes('LoRA 输入维度与 H3 主模型不匹配：')))
    assert.ok(loraErrors.some((item) => item.message.startsWith('主模型是 INT4/W4A8 量化模型；')))
    const multiSave = await invokeRoute('POST', '/model-config/save', { page: 'fl', version: multiDraft })
    assert.equal(multiSave.statusCode, 400, multiSave.raw)
    assert.equal(multiSave.json.code, 'MODEL_CONFIG_INVALID')
    assert.equal(multiSave.json.details.errors.filter((item) => item.role === 'lora').length, 2)

    const goodCheck = await invokeRoute('POST', '/model-config/check', { page: 'fl', version: draft([{ path: goodLora, strength: 1, apply: 'branch' }]) })
    assert.equal(goodCheck.statusCode, 200, goodCheck.raw)
    assert.equal(goodCheck.json.version.validation.loraOk, true)
    assert.equal(goodCheck.json.version.validation.loras[0].state, 'ok')
  } finally {
    if (prevProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = prevProfile
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('Batch 2 engine preset lines, serve args (--plato-key, optional --image-vae), and submitJob JSON modifiers/limits', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-b2-engine-'))
  const imgA = path.join(tmpDir, 'a.png')
  const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  await fsp.writeFile(imgA, tinyPng)
  const ctx = createServerContext()
  ctx.state.OUTPUT_DIR = tmpDir
  ctx.state.INDEX_FILE = path.join(tmpDir, 'library.json')
  ctx.state.PORT = 19888
  ctx.services.configStore = { readConfig: async () => ({ engineOptions: {} }) }
  ctx.services.telemetry = { diag: () => undefined, pushState: () => undefined }
  ctx.services.history = { newHistoryId: () => 'vid_b2', recordHistory: async () => undefined }
  ctx.services.modelConfig = {
    MODEL_PATH_KEYS: ['checkpoint', 'lora', 'text-encoder', 'video-vae', 'video-vae-decode', 'audio-vae', 'image-vae', 'vae', 'upscaler', 'dwd-adapter', 'plato-key'],
    pageVersionFor: () => null,
    PAGE_DEFS: {
      fl: { pipeline: 'fl2va' },
      ref: { pipeline: 'ref2va' },
      image: { pipeline: 'image' },
      imgedit: { pipeline: 'image' },
    },
  }
  const engineSvc = createEngineService(ctx)

  // FastH3 auto mode omits steps/knots/shift/sampler so embedded pdd_sigmas run
  const fastLines = engineSvc.versionPresetLines('fl', {
    kind: 'fasth3',
    scheduleMode: 'auto',
    files: { checkpoint: 'D:/m/fasth3_omniref_8step_pruned_int8_convrot.safetensors' },
    params: { steps: '99', knots: '1,0.5,0', sampler: 'lcm', shift: '6/3', cfg: '4.0', spark: 'on' },
  })
  assert.ok(fastLines.includes('cfg=1.0'))
  assert.ok(!fastLines.some((l) => l.startsWith('steps=') || l.startsWith('knots=') || l.startsWith('sampler=') || l.startsWith('shift=')))

  // AnyFlow2 writes steps=4 without knots (matches official anyflow2-*.txt)
  const afLines = engineSvc.versionPresetLines('fl', {
    kind: 'anyflow2',
    files: { checkpoint: 'D:/m/minimax_h3_fl2va_pruned_int8_convrot.safetensors' },
    params: { steps: '4', knots: '1,0.5,0' },
  })
  assert.ok(afLines.includes('steps=4') && afLines.includes('sampler=euler') && afLines.includes('shift=12/3'))
  assert.ok(!afLines.some((l) => l.startsWith('knots=')))

  // LightX2V writes official 8-step knots without steps
  const lxLines = engineSvc.versionPresetLines('fl', {
    kind: 'lightx2v',
    files: { checkpoint: 'D:/m/minimax_h3_fl2va_pruned_int8_convrot.safetensors' },
    params: { steps: '25' },
  })
  assert.ok(lxLines.includes('sampler=euler') && lxLines.includes('shift=6/3') && lxLines.some((l) => l.startsWith('knots=')))
  assert.ok(!lxLines.some((l) => l.startsWith('steps=')))

  // Ref2VA still defaults to 25-step Euler shift 3/3 (or Pika curve when Pika LoRA attached)
  const refStillBase = engineSvc.versionPresetLines('image', {
    kind: 'ref2va',
    files: { checkpoint: 'D:/m/minimax_h3_ref2va_pruned_int8_convrot.safetensors' },
    loras: [],
    params: {},
  })
  assert.ok(refStillBase.includes('steps=25') && refStillBase.includes('shift=3/3'))
  const refStillPika = engineSvc.versionPresetLines('image', {
    kind: 'ref2va',
    files: { checkpoint: 'D:/m/minimax_h3_ref2va_pruned_int8_convrot.safetensors' },
    loras: [{ path: 'D:/m/pika_ref2va.safetensors', strength: 1, apply: 'fold' }],
    params: {},
  })
  assert.ok(refStillPika.includes('sampler=lcm') && refStillPika.some((l) => l.startsWith('knots=')))

  // buildServeArgs: --plato-key passed on H3 (never Ideogram), empty imageVae omitted on image
  const h3Args = engineSvc.buildServeArgs('fl', {
    kind: 'standard',
    quantText: 'w4a16',
    files: { checkpoint: 'D:/m/fl.safetensors', textEncoder: 'D:/m/qwen4b.safetensors', videoVae: 'D:/m/v.safetensors', audioVae: 'D:/m/a.safetensors', platoKey: 'D:/m/plato_keys/k.safetensors' },
    loras: [],
  }, 'D:/tmp/p.txt', { vramBudget: 'auto', gpuLimit: 100 }, {})
  assert.ok(h3Args.includes('text=w4a16'))
  assert.ok(h3Args.includes('--plato-key') && h3Args.includes('D:/m/plato_keys/k.safetensors'))

  const imgArgs = engineSvc.buildServeArgs('image', {
    kind: 'image',
    files: { checkpoint: 'D:/m/h3img.safetensors', textEncoder: 'D:/m/32b.safetensors', imageVae: '' },
    loras: [],
  }, 'D:/tmp/p.txt', { vramBudget: 'auto', gpuLimit: 100 }, {})
  assert.ok(!imgArgs.includes('--image-vae'))

  const ideoArgs = engineSvc.buildServeArgs('image', {
    kind: 'ideogram4',
    files: { checkpoint: 'D:/m/ideo.safetensors', textEncoder: 'D:/m/8b.safetensors', imageVae: 'D:/m/flux2-vae.safetensors', platoKey: 'D:/m/should_ignore.safetensors' },
    loras: [],
  }, 'D:/tmp/p.txt', { vramBudget: 'auto', gpuLimit: 100 }, {})
  assert.ok(!ideoArgs.includes('--plato-key'))

  // submitJob: rejects >16 refs, bad ext, bad pins; sends JSON object entries for modifiers
  const origFetch = globalThis.fetch
  const captured = []
  globalThis.fetch = async (url, init) => {
    captured.push({ url: String(url), headers: init && init.headers, body: init && init.body })
    return { ok: true, status: 200, json: async () => ({ id: 'j_b2', size: '736x1312', frames: 73, seconds: 3.04 }) }
  }
  try {
    ctx.engine.child = {}
    ctx.engine.session = { pageId: 'fl', kind: 'standard', versionName: 'test' }
    await assert.rejects(() => engineSvc.submitJob({
      page: 'fl', prompt: 'x', size: '736x1312', frames: 73,
      refs: Array.from({ length: 17 }, () => imgA),
    }), /上限 16/)
    await assert.rejects(() => engineSvc.submitJob({
      page: 'fl', prompt: 'x', size: '736x1312', frames: 73,
      refs: [path.join(tmpDir, 'bad.wmv')],
    }), /不支持的参考文件格式/)
    await assert.rejects(() => engineSvc.submitJob({
      page: 'fl', prompt: 'x', size: '736x1312', frames: 73,
      refs: [imgA], pins: '0,10',
    }), /一致/)

    await engineSvc.submitJob({
      page: 'fl', prompt: 'with mod', size: '736x1312', frames: 73,
      refs: [{ path: imgA, size: '0.5mp', window: '0-2', promptOnly: true }],
    })
    assert.equal(captured.length, 1)
    assert.equal(captured[0].headers['Content-Type'], 'application/json')
    const json = JSON.parse(captured[0].body)
    assert.equal(json.images.length, 1)
    assert.equal(json.images[0].size, '0.5mp')
    assert.equal(json.images[0].window, '0-2')
    assert.equal(json.images[0].prompt_only, true)
    assert.ok(json.images[0].data.startsWith('data:image/png;base64,'))

    // Ref2VA still defaults to 2048x2048 (4MP) and Ideogram enforces 16-multiple geometry
    captured.length = 0
    ctx.engine.session = { pageId: 'image', kind: 'ref2va', versionName: 'Ref2VA still' }
    globalThis.fetch = async (url, init) => {
      captured.push({ url: String(url), body: JSON.parse(init.body) })
      return { ok: true, status: 200, json: async () => ({ data: [{ b64_json: tinyPng.toString('base64') }] }) }
    }
    await engineSvc.generateImage({ mode: 'text', prompt: 'portrait' })
    assert.equal(captured[0].body.size, '2048x2048')

    ctx.engine.session = { pageId: 'image', kind: 'ideogram4', versionName: 'Ideogram 4.6' }
    await assert.rejects(() => engineSvc.generateImage({ mode: 'text', prompt: 'x', size: '1000x1000' }), /16 的倍数/)
  } finally {
    globalThis.fetch = origFetch
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('GAP-P1-1 & GAP-P1-2: RelayVSR metadata factor, HTTP standalone/chained upscale, and all 5 latent modes', async () => {
  const { createModelConfigService } = await import('../src/server/model-config.js')
  const { createEngineService } = await import('../src/server/engine.js')
  const { createUpscaleService } = await import('../src/server/upscale.js')
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-b3-up-'))
  const modelRoot = path.join(tmpDir, 'models')
  const upDir = path.join(modelRoot, 'upscale_models')
  const vaeDir = path.join(modelRoot, 'vae')
  const luDir = path.join(modelRoot, 'latent_upscale_models')
  const dmDir = path.join(modelRoot, 'diffusion_models')
  const teDir = path.join(modelRoot, 'text_encoders')
  await Promise.all([
    fsp.mkdir(upDir, { recursive: true }),
    fsp.mkdir(vaeDir, { recursive: true }),
    fsp.mkdir(luDir, { recursive: true }),
    fsp.mkdir(dmDir, { recursive: true }),
    fsp.mkdir(teDir, { recursive: true }),
  ])

  const writeSt = async (file, headerObj) => {
    const json = Buffer.from(JSON.stringify(headerObj), 'utf8')
    const len = Buffer.alloc(8)
    len.writeBigUInt64LE(BigInt(json.length), 0)
    await fsp.writeFile(file, Buffer.concat([len, json, Buffer.alloc(16)]))
  }
  const relayX2 = path.join(upDir, 'relayvsr_x2_lightx2v_int8_convrot.safetensors')
  const relayVaeX2 = path.join(vaeDir, 'relayvsr_flash_vae_x2_fp16.safetensors')
  const relayVaeX4 = path.join(vaeDir, 'relayvsr_flash_vae_x4_fp16.safetensors')
  const taomate = path.join(luDir, 'upsampler.safetensors')
  const ckpt = path.join(dmDir, 'minimax_h3_fl2va_pruned_int8_convrot.safetensors')
  const te = path.join(teDir, 'qwen3vl_32b_minimax_h3_int8_convrot.safetensors')
  const vv = path.join(vaeDir, 'minimax_h3_video_vae_fp16.safetensors')
  const av = path.join(vaeDir, 'minimax_h3_audio_vae_fp16.safetensors')
  const srcVid = path.join(tmpDir, 'src.mp4')
  const srcImg = path.join(tmpDir, 'src.png')
  const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  await Promise.all([
    writeSt(relayX2, { __metadata__: { config: '{"upscale_factor": 2}' }, 'w': { dtype: 'F16', shape: [1], data_offsets: [0, 2] } }),
    writeSt(relayVaeX2, { __metadata__: { config: '{"upscale_factor": 2}' }, 'w': { dtype: 'F16', shape: [1], data_offsets: [0, 2] } }),
    writeSt(relayVaeX4, { __metadata__: { config: '{"upscale_factor": 4}' }, 'w': { dtype: 'F16', shape: [1], data_offsets: [0, 2] } }),
    writeSt(taomate, { 'spatial_residual.depthwise.weight': { dtype: 'F16', shape: [1], data_offsets: [0, 2] } }),
    writeSt(ckpt, { adaln_t_table: { dtype: 'F16', shape: [1], data_offsets: [0, 2] } }),
    writeSt(te, { w: { dtype: 'F16', shape: [1], data_offsets: [0, 2] } }),
    writeSt(vv, { w: { dtype: 'F16', shape: [1], data_offsets: [0, 2] } }),
    writeSt(av, { w: { dtype: 'F16', shape: [1], data_offsets: [0, 2] } }),
    fsp.writeFile(srcVid, Buffer.alloc(64)),
    fsp.writeFile(srcImg, tinyPng),
  ])

  const upVBad = { id: 'up-bad', name: 'Relay Bad', kind: 'relayvsr', files: { upscaler: relayX2, upscalerVae: relayVaeX4 } }
  const upVOk = { id: 'up-ok', name: 'Relay OK', kind: 'relayvsr', files: { upscaler: relayX2, upscalerVae: relayVaeX2 } }
  const latentBase = {
    id: 'lat-1', name: 'Latent Test', kind: 'latent', latentRecipe: 'h3', latentPlan: '6',
    files: { checkpoint: ckpt, textEncoder: te, videoVae: vv, audioVae: av, latentUpscaler: taomate },
    params: {}, loras: [],
  }
  const configState = {
    schemaVersion: 2,
    pageConfigs: {
      upscale: { activeVersionId: 'up-ok', versions: [upVOk, upVBad] },
      fl: { activeVersionId: 'lat-1', versions: [latentBase] },
    },
  }
  const ctx = {
    runOnce: async () => ({ stdout: '' }),
    env: { TELA_EXE: '', MODEL_ROOT: modelRoot, PRESET_FILE: path.join(tmpDir, 'p.txt'), DEFAULT_PORT: 8188 },
    paths: { models: modelRoot, comfy: '' },
    engine: { child: null, adopted: false, status: 'stopped', session: null },
    jobs: new Map(),
    engineBase: () => 'http://127.0.0.1:8188',
    state: {
      detection: { exe: '' },
      OUTPUT_DIR: tmpDir,
      VIDEO_DIR: path.join(tmpDir, 'videos'),
      IMAGE_DIR: path.join(tmpDir, 'images'),
      DIAG_FILE: '',
      engineStartPending: 0,
      upscaleLaunchPending: 0,
    },
    services: {
      configStore: { readConfig: async () => configState, writeConfig: async () => undefined },
      installer: { telaInstall: { running: false } },
      telemetry: { pushLog: () => undefined, pushState: () => undefined, diag: () => undefined, sampleSystem: async () => ({}) },
      mediaFfmpeg: { buildReferenceMap: async () => ({}) },
    },
  }
  ctx.services.upscale = createUpscaleService(ctx)
  ctx.services.modelConfig = createModelConfigService(ctx)
  ctx.services.engine = createEngineService(ctx)

  const origFetch = globalThis.fetch
  try {
    // 1. RelayVSR metadata factor mismatch blocked
    const badUp = await ctx.services.modelConfig.validateVersion('upscale', upVBad)
    assert.equal(badUp.ok, false)
    assert.ok(badUp.errors.some((e) => /不一致/.test(e.message)))
    const okUp = await ctx.services.modelConfig.validateVersion('upscale', upVOk)
    assert.equal(okUp.ok, true)

    // 2. TaoMate-RefVSR recognized without "latent_upscaler" filename, blocked in split mode
    const scanned = await ctx.services.modelConfig.scanModelCandidates()
    assert.ok(scanned.latentUpscaler.some((r) => r.path === taomate && r.isRefVsr === true))
    const splitFail = await ctx.services.modelConfig.validateVersion('fl', Object.assign({}, latentBase, { latentMode: 'split' }))
    assert.equal(splitFail.ok, false)
    assert.ok(splitFail.errors.some((e) => /S1\+S2/.test(e.message)))
    const refvsrOk = await ctx.services.modelConfig.validateVersion('fl', Object.assign({}, latentBase, { latentMode: 'refvsr', latentDenoise: '0.5', latentStepsOverride: '2' }))
    assert.equal(refvsrOk.ok, true)
    const refvsrBadSteps = await ctx.services.modelConfig.validateVersion('fl', Object.assign({}, latentBase, { latentMode: 'refvsr', latentDenoise: '0.5', latentStepsOverride: '4' }))
    assert.equal(refvsrBadSteps.ok, false)

    // 3. same_size mode works without latentUpscaler file
    const sameSizeV = Object.assign({}, latentBase, {
      latentMode: 'same_size', latentDenoise: '0.35', latentStepsOverride: '2',
      files: Object.assign({}, latentBase.files, { latentUpscaler: '' }),
    })
    const sameSizeOk = await ctx.services.modelConfig.validateVersion('fl', sameSizeV)
    assert.equal(sameSizeOk.ok, true)
    configState.pageConfigs.fl.versions = [sameSizeV]
    const specSame = await ctx.services.engine.buildLatentJobSpec({ pageId: 'fl', versionId: 'lat-1' }, '736x1312', {})
    assert.equal(specSame, 'none:denoise=0.35:steps=2')

    // 4. Chained upscaler attached on /v1/videos and /v1/images/generations, rejected when combined with latent
    const calls = []
    globalThis.fetch = async (url, init) => {
      const u = String(url)
      calls.push({ url: u, init })
      if (u.endsWith('/v1/videos')) return { ok: true, status: 200, json: async () => ({ id: 'job_up_1' }) }
      if (u.endsWith('/v1/videos/job_up_1')) return { ok: true, status: 200, json: async () => ({ status: 'completed', progress: 100 }) }
      if (u.endsWith('/v1/videos/job_up_1/content')) return { ok: true, status: 200, arrayBuffer: async () => Buffer.from('mp4bytes') }
      if (u.endsWith('/v1/images/edits') || u.endsWith('/v1/images/generations')) {
        return { ok: true, status: 200, json: async () => ({ data: [{ b64_json: tinyPng.toString('base64') }] }) }
      }
      return { ok: true, status: 200, json: async () => ({}) }
    }
    ctx.engine.child = {}
    ctx.engine.session = { pageId: 'fl', kind: 'latent', versionId: 'lat-1' }
    await assert.rejects(
      () => ctx.services.engine.submitJob({ page: 'fl', prompt: 'x', size: '736x1312', frames: 73, upscalerVersionId: 'up-ok' }),
      /潜空间/,
    )
    ctx.engine.session = { pageId: 'fl', kind: 'standard', versionId: 'std-1' }
    await ctx.services.engine.submitJob({ page: 'fl', prompt: 'hi', size: '736x1312', frames: 73, upscalerVersionId: 'up-ok' })
    assert.ok(calls[0].init.body instanceof FormData)
    assert.match(calls[0].init.body.get('upscaler'), /^relayvsr_x2_lightx2v_int8_convrot\.safetensors:x2:vae=relayvsr_flash_vae_x2_fp16\.safetensors$/)

    // 5. Standalone HTTP upscale omits model & prompt; CLI mode still blocked while engine running
    await assert.rejects(
      () => ctx.services.upscale.enqueueUpscales({ sources: [srcVid], modelId: 'up-ok', mode: 'cli' }),
      /CLI 独占模式/,
    )
    calls.length = 0
    const queued = await ctx.services.upscale.enqueueUpscales({ sources: [srcImg], modelId: 'up-ok', mode: 'auto', modifiers: { detail: 0.8 } })
    assert.equal(queued.mode, 'http')
    await new Promise((r) => setTimeout(r, 80))
    assert.equal(calls.length, 1)
    assert.ok(calls[0].url.endsWith('/v1/images/edits'))
    const form = calls[0].init.body
    assert.ok(form instanceof FormData)
    assert.equal(form.get('model'), null)
    assert.equal(form.get('prompt'), null)
    assert.equal(form.get('upscaler'), 'relayvsr_x2_lightx2v_int8_convrot.safetensors:x2:vae=relayvsr_flash_vae_x2_fp16.safetensors:detail=0.8')

    // 6. window-frames > 0 blocks split latent mode and marks latentUpscaler invalid
    const winSplit = await ctx.services.modelConfig.validateVersion('fl', Object.assign({}, latentBase, {
      latentMode: 'split',
      params: { 'window-frames': '124' },
    }))
    assert.equal(winSplit.ok, false)
    assert.equal(winSplit.results.latentUpscaler.state, 'invalid')
    assert.ok(winSplit.errors.some((e) => /窗口化/.test(e.message)))
    assert.ok(!winSplit.confirmRequired.some((c) => c.role === 'latentUpscaler'))

    // 7. clearFinishedUpscales keeps HTTP record while abortController is still active
    const mockRec = {
      id: 'up_http_inflight',
      source: srcVid,
      output: path.join(tmpDir, 'out.mp4'),
      status: 'failed',
      cancelled: true,
      child: null,
      abortController: new AbortController(),
      executionMode: 'http',
      startedAt: Date.now(),
    }
    ctx.services.upscale.upscales.set(mockRec.id, mockRec)
    ctx.services.upscale.clearFinishedUpscales()
    assert.equal(ctx.services.upscale.upscales.has(mockRec.id), true)
    mockRec.abortController = null
    assert.equal(ctx.services.upscale.clearFinishedUpscales(), 1)
    assert.equal(ctx.services.upscale.upscales.has(mockRec.id), false)

    // 8. cancelUpscale aborts synchronously before best-effort DELETE (no status clobber)
    const historyCalls = []
    ctx.services.history = { recordHistory: async (rec) => { historyCalls.push(rec) } }
    let abortFired = false
    const raceCtrl = new AbortController()
    raceCtrl.signal.addEventListener('abort', () => { abortFired = true })
    let sawAbortBeforeDelete = false
    globalThis.fetch = async (url, init) => {
      if (init && init.method === 'DELETE') sawAbortBeforeDelete = abortFired
      return { ok: true, status: 200, json: async () => ({}) }
    }
    const raceRec = {
      id: 'up_http_race',
      source: srcVid,
      output: path.join(tmpDir, 'race.mp4'),
      status: 'running',
      cancelled: false,
      child: null,
      abortController: raceCtrl,
      remoteJobId: 'remote_1',
      executionMode: 'http',
      startedAt: Date.now(),
    }
    ctx.services.upscale.upscales.set(raceRec.id, raceRec)
    const cancelRes = await ctx.services.upscale.cancelUpscale(raceRec.id)
    assert.equal(cancelRes.status, 'cancelled')
    assert.equal(sawAbortBeforeDelete, true)
    assert.equal(historyCalls.length, 0, 'runHttpUpscale catch/finally owns history when abortController was active')
  } finally {
    globalThis.fetch = origFetch
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('GAP-P1-5: ControlNet-Union, RefMod, and Dials ecology service, validation, and HTTP dispatch', async () => {
  const { createEcologyService } = await import('../src/server/ecology.js')
  const { createRoutes: createEcologyRoutes } = await import('../src/server/routes/ecology-routes.js')
  const { CONTROLNET_REQUIRED_KEYS } = await import('../src/server/ecology-rules.js')
  const { createModelConfigService } = await import('../src/server/model-config.js')
  const { createEngineService } = await import('../src/server/engine.js')

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-p15-'))
  const origFetch = globalThis.fetch
  const writeHeaderFile = async (filePath, tensorKeys, metadata = {}) => {
    await fsp.mkdir(path.dirname(filePath), { recursive: true })
    const header = {}
    if (Object.keys(metadata).length) header.__metadata__ = metadata
    for (const key of tensorKeys) header[key] = { dtype: 'BF16', shape: [1], data_offsets: [0, 2] }
    const headerBuf = Buffer.from(JSON.stringify(header), 'utf8')
    const lenBuf = Buffer.alloc(8)
    lenBuf.writeBigUInt64LE(BigInt(headerBuf.length), 0)
    await fsp.writeFile(filePath, Buffer.concat([lenBuf, headerBuf, Buffer.alloc(16)]))
  }

  try {
    const modelsDir = path.join(tmpDir, 'models')
    const ckptPruned = path.join(modelsDir, 'diffusion_models', 'minimax_h3_fl2va_pruned_int8_convrot.safetensors')
    const ckptUnpruned = path.join(modelsDir, 'diffusion_models', 'minimax_h3_fl2va_int8.safetensors')
    const textEnc = path.join(modelsDir, 'text_encoders', 'qwen3vl_32b_minimax_h3_int8_convrot.safetensors')
    const vVae = path.join(modelsDir, 'vae', 'minimax_h3_video_vae_fp16.safetensors')
    const aVae = path.join(modelsDir, 'vae', 'minimax_h3_audio_vae_fp16.safetensors')
    const cnFile = path.join(modelsDir, 'model_patches', 'custom_pose_patch.safetensors')
    const refmodFile = path.join(modelsDir, 'refmods', 'hero_v1.safetensors')
    const dialFileA = path.join(modelsDir, 'dials', 'warm_tone.safetensors')
    const dialFileB = path.join(modelsDir, 'loras', 'dials', 'sharp_motion.safetensors')
    const controlPng = path.join(tmpDir, 'pose.png')

    await writeHeaderFile(ckptPruned, ['adaln_t_table', 'audio_patch_proj.weight'])
    await writeHeaderFile(ckptUnpruned, ['audio_patch_proj.weight'])
    await writeHeaderFile(textEnc, ['model.embed_tokens.weight'])
    await writeHeaderFile(vVae, ['decoder.weight'])
    await writeHeaderFile(aVae, ['decoder.weight'])
    await writeHeaderFile(cnFile, CONTROLNET_REQUIRED_KEYS)
    await writeHeaderFile(refmodFile, ['refmod.latent'])
    await writeHeaderFile(dialFileA, ['token_refiner.dials_shift'])
    await writeHeaderFile(dialFileB, ['condition_proj.diff_b'])
    await fsp.writeFile(controlPng, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))

    const ctx = {
      env: { TELA_EXE: '', MODEL_ROOT: modelsDir },
      paths: { models: modelsDir, comfy: '' },
      state: { PORT: 18999, detection: { exe: '' }, DIAG_FILE: '', engineStartPending: 0, OUTPUT_DIR: tmpDir, IMAGE_DIR: tmpDir },
      jobs: new Map(),
      engine: { child: { pid: 1 }, adopted: false, session: { modelRoots: [modelsDir], pageId: 'fl', kind: 'standard', checkpoint: ckptPruned } },
      engineBase: () => 'http://127.0.0.1:18999',
      services: {},
      sendJson: (res, code, body) => { res.statusCode = code; res.body = body; return res },
      readJsonBody: async () => ({}),
    }
    ctx.services.configStore = {
      readConfig: async () => ({ modelsDir, comfyDir: '', engineOptions: { extraArgs: '' } }),
      writeConfig: async () => {},
      readIndex: async () => [],
      writeIndex: async () => {},
      withConfigMutationLock: (fn) => fn(),
      readConfigForWrite: () => ctx.services.configStore.readConfig(),
    }
    ctx.services.telemetry = { pushLog: () => {}, pushState: () => {}, diag: () => {}, sampleSystem: async () => ({ gpuName: 'RTX 5070 Ti', computeCap: '12.0', vramTotal: 16384 }) }
    ctx.services.history = { recordHistory: async () => {}, newHistoryId: () => 'h_1' }
    ctx.services.longfilm = { longFilm: { running: false } }
    ctx.services.imageTools = { recheckImageToolsForPage: async () => {} }
    ctx.services.upscale = { isSeedvrParentDir: () => false, upscaleModelInfo: () => ({}), readUpscaleMeta: async () => ({}), upscales: new Map(), upscaleQueue: [] }
    ctx.services.engine = createEngineService(ctx)
    ctx.services.modelConfig = createModelConfigService(ctx)
    ctx.services.ecology = createEcologyService(ctx)
    const ecoRoute = createEcologyRoutes(ctx)

    // 1. GET /refmods proxies engine list and merges disk scan; GET /dials scans both dials/ and loras/dials/
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/v1/refmods')) {
        return { ok: true, status: 200, json: async () => ({ object: 'list', data: [{ id: 'engine_only', bytes: 1234 }] }) }
      }
      return { ok: true, status: 200, json: async () => ({ id: 'job_p15', size: '512x512', frames: 22, seconds: 0.9 }) }
    }
    const rmRes = {}
    await ecoRoute({}, rmRes, '', new URL('http://127.0.0.1/refmods'), '/refmods', 'GET')
    assert.equal(rmRes.statusCode, 200)
    assert.deepEqual(rmRes.body.items.map((x) => x.id), ['engine_only', 'hero_v1'])

    const dlRes = {}
    await ecoRoute({}, dlRes, '', new URL('http://127.0.0.1/dials'), '/dials', 'GET')
    assert.equal(dlRes.statusCode, 200)
    assert.deepEqual(dlRes.body.items.map((x) => x.name), ['sharp_motion', 'warm_tone'])

    // 2. model-config validates renamed ControlNet via tensor keys on pruned INT8, rejects unpruned & spectral
    const baseVersion = {
      id: 'cn_v1',
      name: 'CN Test',
      kind: 'standard',
      files: {
        checkpoint: ckptPruned,
        textEncoder: textEnc,
        videoVae: vVae,
        audioVae: aVae,
        controlnet: cnFile,
      },
      controlnetConfig: { strength: 0.8, start: 0.1, end: 0.9 },
      refmods: [{ id: 'hero_v1', strength: 0.9, copies: 2 }],
      dials: [{ name: 'warm_tone', strength: 0.5, hold: true }],
      params: { steps: '8', sampler: 'euler', cfg: '1.0' },
      scheduleMode: 'steps',
      loras: [],
    }
    const cnOk = await ctx.services.modelConfig.validateVersion('fl', baseVersion)
    assert.equal(cnOk.results.controlnet.state, 'ok')
    assert.equal(cnOk.ok, true, cnOk.errors.map((e) => e.message).join(' | '))

    const cnUnpruned = await ctx.services.modelConfig.validateVersion('fl', Object.assign({}, baseVersion, {
      files: Object.assign({}, baseVersion.files, { checkpoint: ckptUnpruned }),
    }))
    assert.equal(cnUnpruned.ok, false)
    assert.equal(cnUnpruned.results.controlnet.state, 'invalid')

    const cnSpectral = await ctx.services.modelConfig.validateVersion('fl', Object.assign({}, baseVersion, {
      params: Object.assign({}, baseVersion.params, { spectral: 'on' }),
    }))
    assert.equal(cnSpectral.ok, false)
    assert.ok(cnSpectral.errors.some((e) => /spectral/i.test(e.message)))

    // 3. submitJob sends controlnet/refmod/dial options + control multipart field
    let capturedForm = null
    globalThis.fetch = async (url, init) => {
      capturedForm = init.body
      return { ok: true, status: 200, json: async () => ({ id: 'job_cn_1', size: '512x512', frames: 22, seconds: 0.9 }) }
    }
    ctx.services.configStore.readConfig = async () => ({
      modelsDir,
      comfyDir: '',
      engineOptions: { extraArgs: '' },
      schemaVersion: 2,
      pageConfigs: { fl: { activeVersionId: 'cn_v1', versions: [baseVersion] } },
    })
    ctx.engine.session = {
      modelRoots: [modelsDir],
      pageId: 'fl',
      versionId: 'cn_v1',
      versionName: 'CN Test',
      kind: 'standard',
      checkpoint: ckptPruned,
      controlnet: cnFile,
      controlnetConfig: baseVersion.controlnetConfig,
      refmods: baseVersion.refmods,
      dials: baseVersion.dials,
    }
    await ctx.services.engine.submitJob({
      page: 'fl',
      prompt: 'test controlnet',
      size: '512x512',
      frames: 22,
      control: controlPng,
    })
    assert.ok(capturedForm instanceof FormData)
    assert.ok(capturedForm.get('control'))
    const sentOpts = JSON.parse(capturedForm.get('options'))
    assert.ok(sentOpts.includes('controlnet=custom_pose_patch.safetensors:0.8:0.1:0.9'))
    assert.ok(sentOpts.includes('refmod=hero_v1:0.9:2'))
    assert.ok(sentOpts.includes('dial=warm_tone:0.5:hold'))

    // 4. Control media without controlnet weight is rejected with 400
    await assert.rejects(
      () => ctx.services.engine.submitJob({
        page: 'fl',
        prompt: 'missing cn',
        size: '512x512',
        frames: 22,
        control: controlPng,
        controlnet: '',
      }),
      /未配置 ControlNet 权重/,
    )

    // 5. Untrusted relative/traversal controlnet override is rejected with 400
    await assert.rejects(
      () => ctx.services.engine.submitJob({
        page: 'fl',
        prompt: 'traversal cn',
        size: '512x512',
        frames: 22,
        control: controlPng,
        controlnet: '../../evil.safetensors',
      }),
      /裸文件名/,
    )

    // 6. Explicit empty arrays clear version default refmods/dials on submitJob
    capturedForm = null
    await ctx.services.engine.submitJob({
      page: 'fl',
      prompt: 'clear defaults',
      size: '512x512',
      frames: 22,
      refmods: [],
      dials: [],
    })
    const clearedOpts = JSON.parse(capturedForm.get('options'))
    assert.ok(!clearedOpts.some((o) => o.startsWith('refmod=') || o.startsWith('dial=')))

    // 7. JSON-with-modifiers path sends control as data URI
    let capturedJson = null
    globalThis.fetch = async (url, init) => {
      capturedJson = JSON.parse(init.body)
      return { ok: true, status: 200, json: async () => ({ id: 'job_cn_json', size: '512x512', frames: 22, seconds: 0.9 }) }
    }
    await ctx.services.engine.submitJob({
      page: 'fl',
      prompt: 'json modifier controlnet',
      size: '512x512',
      frames: 22,
      control: controlPng,
      refs: [{ path: controlPng, size: '0.5mp' }],
    })
    assert.ok(capturedJson && typeof capturedJson.control === 'string' && capturedJson.control.startsWith('data:image/png;base64,'))
    assert.ok(capturedJson.options.includes('controlnet=custom_pose_patch.safetensors:0.8:0.1:0.9'))

    // 8. Global quantDit=int8 overridden by extraArgs --quant dit=w4a8 --quant text=int8 rejects ControlNet
    const { extraArgsInferenceParams } = await import('../src/server/inference-rules.js')
    assert.equal(extraArgsInferenceParams('--quant dit=w4a8 --quant text=int8').quant, 'dit=w4a8,text=int8')
    ctx.services.configStore.readConfig = async () => ({
      modelsDir,
      comfyDir: '',
      engineOptions: { quantDit: 'int8', extraArgs: '--quant dit=w4a8 --quant text=int8' },
      schemaVersion: 2,
      pageConfigs: { fl: { activeVersionId: 'cn_v1', versions: [baseVersion] } },
    })
    const cnExtraQuant = await ctx.services.modelConfig.validateVersion('fl', baseVersion)
    assert.equal(cnExtraQuant.ok, false)
    assert.ok(cnExtraQuant.errors.some((e) => /int8|bf16/i.test(e.message)))
    await assert.rejects(
      () => ctx.services.engine.submitJob({
        page: 'fl',
        prompt: 'blocked by extraArgs dit=int4',
        size: '512x512',
        frames: 22,
        control: controlPng,
      }),
      /int8|bf16/i,
    )

    // 9. saveModelVersion preserves raw invalid controlnetConfig and Ideogram refmods/dials for rejection
    ctx.services.configStore.readConfig = async () => ({
      modelsDir,
      comfyDir: '',
      engineOptions: { extraArgs: '' },
      schemaVersion: 2,
      pageConfigs: { fl: { activeVersionId: '', versions: [] }, image: { activeVersionId: '', versions: [] } },
    })
    await assert.rejects(
      () => ctx.services.modelConfig.saveModelVersion('fl', {
        version: Object.assign({}, baseVersion, { controlnetConfig: { strength: -0.5, start: 0, end: 1 } }),
      }),
      /大于等于 0/,
    )
    await assert.rejects(
      () => ctx.services.modelConfig.saveModelVersion('image', {
        version: {
          name: 'Ideo bad eco',
          kind: 'ideogram4',
          files: {},
          refmods: [{ id: 'hero_v1', strength: 1, copies: 1 }],
        },
      }),
      /Ideogram 4\.6 不支持 RefMod/,
    )
    await assert.rejects(
      () => ctx.services.modelConfig.saveModelVersion('image', {
        version: {
          name: 'Ideo bad dial',
          kind: 'ideogram4',
          files: {},
          dials: [{ name: 'warm_tone', strength: 1, hold: false }],
        },
      }),
      /Ideogram 4\.6 不支持 Dials/,
    )

    // 10. generateImage uses live version.refmods/dials without restart and rejects on Ideogram
    let capturedImgBody = null
    globalThis.fetch = async (url, init) => {
      capturedImgBody = JSON.parse(init.body)
      return { ok: true, status: 200, json: async () => ({ data: [{ b64_json: Buffer.from([137, 80, 78, 71]).toString('base64') }] }) }
    }
    const imgVersion = {
      id: 'img_eco_1',
      name: 'H3 Image Eco',
      kind: 'image',
      files: { checkpoint: ckptPruned, textEncoder: textEnc },
      refmods: [{ id: 'hero_v1', strength: 0.6, copies: 1 }],
      dials: [{ name: 'warm_tone', strength: -0.4, hold: true }],
      params: {},
      loras: [],
    }
    ctx.services.configStore.readConfig = async () => ({
      modelsDir,
      comfyDir: '',
      engineOptions: { extraArgs: '' },
      schemaVersion: 2,
      pageConfigs: { image: { activeVersionId: 'img_eco_1', versions: [imgVersion] } },
    })
    ctx.engine.session = {
      modelRoots: [modelsDir],
      pageId: 'image',
      versionId: 'img_eco_1',
      versionName: 'H3 Image Eco',
      kind: 'image',
      checkpoint: ckptPruned,
      refmods: [],
      dials: [],
    }
    ctx.services.engine.ensureEngineForPage = async () => {}
    ctx.services.history.recordImage = async () => {}
    await ctx.services.engine.generateImage({ mode: 'text', prompt: 'hello eco', size: '512x512', n: 1 })
    assert.deepEqual(capturedImgBody.options, ['refmod=hero_v1:0.6', 'dial=warm_tone:-0.4:hold'])

    ctx.engine.session = Object.assign({}, ctx.engine.session, { kind: 'ideogram4', versionId: 'ideo_1' })
    await assert.rejects(
      () => ctx.services.engine.generateImage({ mode: 'text', prompt: 'nope', size: '512x512', dials: [{ name: 'warm_tone' }] }),
      /Ideogram 4\.6 不支持 Dials/,
    )

    // 11. startRefModBake rejects directory refs and missing executable
    await assert.rejects(
      () => ctx.services.ecology.startRefModBake({ refs: [tmpDir], output: 'bad_dir' }),
      /参考文件不存在|tela/,
    )

    // 12. Dynamic EN rules translate parameterized RefMod/Dial/bake messages
    const { createDynamicRules } = await import('../src/client/i18n/dynamic-rules.js')
    const { EN_DICT } = await import('../src/client/i18n/en-dict.js')
    const tr = (s) => EN_DICT[s] || s
    const rules = createDynamicRules(tr)
    const translateDyn = (s) => {
      for (const [re, fn] of rules) {
        const m = re.exec(s)
        if (m) return fn(m)
      }
      return s
    }
    assert.equal(translateDyn('RefMod「hero」强度必须在 0 到 1 之间'), 'RefMod "hero" strength must be between 0 and 1')
    assert.equal(translateDyn('RefMod「hero」copies 必须是 1 到 10 的整数'), 'RefMod "hero" copies must be an integer between 1 and 10')
    assert.equal(translateDyn('Dial「warm」强度必须是有限数字'), 'Dial "warm" strength must be a finite number')
    assert.equal(translateDyn('参考文件不存在：C:\\in\\a.png'), 'Reference file does not exist: C:\\in\\a.png')
    assert.equal(translateDyn('蒙版文件不存在：C:\\in\\m.png'), 'Mask file does not exist: C:\\in\\m.png')
    assert.match(translateDyn('tela refmod 退出码 2（提示：主引擎正在占用显存，请先停止引擎后再烘焙 RefMod）'), /exited with code 2.*VRAM/)
  } finally {
    globalThis.fetch = origFetch
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('GAP-P1-6: video inpaint (canvas/mask/facefix), dub, audio=forced:START-END, and extend dispatch', async () => {
  const { createEngineService } = await import('../src/server/engine.js')
  const { createModelConfigService } = await import('../src/server/model-config.js')
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-p16-'))
  const origFetch = globalThis.fetch

  try {
    const canvasMp4 = path.join(tmpDir, 'canvas.mp4')
    const maskPng = path.join(tmpDir, 'mask.png')
    const dubMp4 = path.join(tmpDir, 'dub.mp4')
    const extMp4 = path.join(tmpDir, 'ext.mp4')
    await fsp.writeFile(canvasMp4, Buffer.alloc(64))
    await fsp.writeFile(maskPng, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    await fsp.writeFile(dubMp4, Buffer.alloc(64))
    await fsp.writeFile(extMp4, Buffer.alloc(64))

    const ctx = {
      env: { TELA_EXE: '', MODEL_ROOT: tmpDir },
      paths: { models: tmpDir, comfy: '' },
      state: { PORT: 18998, detection: { exe: '' }, DIAG_FILE: '', engineStartPending: 0 },
      jobs: new Map(),
      engine: { child: { pid: 1 }, adopted: false, session: { modelRoots: [tmpDir], pageId: 'fl', kind: 'standard', checkpoint: '' } },
      engineBase: () => 'http://127.0.0.1:18998',
      services: {},
    }
    ctx.services.configStore = {
      readConfig: async () => ({ schemaVersion: 2, pageConfigs: { fl: { activeVersionId: '', versions: [] } }, engineOptions: { extraArgs: '' } }),
      writeConfig: async () => {},
    }
    ctx.services.telemetry = { pushLog: () => {}, pushState: () => {}, diag: () => {}, sampleSystem: async () => ({}) }
    ctx.services.history = { recordHistory: async () => {}, newHistoryId: () => 'h_p16' }
    ctx.services.upscale = { isSeedvrParentDir: () => false, upscaleModelInfo: () => ({}), readUpscaleMeta: async () => ({}), upscales: new Map(), upscaleQueue: [] }
    ctx.services.mediaFfmpeg = { buildReferenceMap: async () => ({ forcedAllowed: true, autoAudioMode: 'forced', items: [], audioTracks: [], counts: { images: 0, videos: 1, audios: 0 } }) }
    ctx.services.modelConfig = createModelConfigService(ctx)
    ctx.services.engine = createEngineService(ctx)

    // 1. Multipart inpaint + mask + denoise + diff-diffusion + facefix + forced:START-END
    let lastBody = null
    globalThis.fetch = async (url, init) => {
      lastBody = init.body
      return { ok: true, status: 200, json: async () => ({ id: 'job_p16_1', size: '512x512', frames: 73, seconds: 3.0 }) }
    }
    await ctx.services.engine.submitJob({
      page: 'ref',
      prompt: 'inpaint video',
      size: '512x512',
      frames: 73,
      canvas: canvasMp4,
      mask: maskPng,
      maskInvert: true,
      maskGrow: 12,
      maskFeather: 6,
      denoise: 0.7,
      diffDiffusion: 'on',
      facefix: true,
      audio: 'forced:0.5-2.0',
    })
    assert.ok(lastBody instanceof FormData)
    assert.ok(lastBody.get('canvas'))
    assert.ok(lastBody.get('mask'))
    assert.equal(lastBody.get('mask_invert'), 'true')
    assert.equal(lastBody.get('mask_grow'), '12')
    assert.equal(lastBody.get('mask_feather'), '6')
    assert.equal(lastBody.get('denoise'), '0.7')
    assert.equal(lastBody.get('facefix'), 'true')
    assert.equal(lastBody.get('audio'), null, 'multipart audio field must not be set directly')
    const opts1 = JSON.parse(lastBody.get('options'))
    assert.ok(opts1.includes('audio=forced:0.5-2'))
    assert.ok(opts1.includes('diff-diffusion=on'))

    // 2. JSON extend-with-modifiers sends data URI + :39:at=51:tail:soft
    lastBody = null
    await ctx.services.engine.submitJob({
      page: 'fl',
      prompt: 'extend clip',
      size: '512x512',
      frames: 124,
      extend: [{ path: extMp4, frames: 39, at: 51, anchor: 'tail', soft: true }],
    })
    const parsed = JSON.parse(lastBody)
    assert.ok(Array.isArray(parsed.extend) && parsed.extend.length === 1)
    assert.match(parsed.extend[0], /^data:video\/mp4;base64,.*:39:at=51:tail:soft$/)

    // 3. dub conflicts rejected upfront
    await assert.rejects(
      () => ctx.services.engine.submitJob({
        page: 'fl',
        prompt: 'bad dub',
        size: '512x512',
        frames: 73,
        dub: dubMp4,
        canvas: canvasMp4,
      }),
      /dub 不能与 canvas 同用/,
    )
    await assert.rejects(
      () => ctx.services.engine.submitJob({
        page: 'fl',
        prompt: 'bad dub forced',
        size: '512x512',
        frames: 73,
        dub: dubMp4,
        audio: 'forced',
      }),
      /全片 audio=forced/,
    )

    // 4. Valid dub with audio=generate dispatches dub multipart field
    lastBody = null
    await ctx.services.engine.submitJob({
      page: 'fl',
      prompt: 'good dub',
      size: '512x512',
      frames: 73,
      dub: dubMp4,
      audio: 'generate',
    })
    assert.ok(lastBody instanceof FormData)
    assert.ok(lastBody.get('dub'))

    // 5. .safetensors extend-with-modifiers emits application/x-safetensors MIME
    const extLatent = path.join(tmpDir, 'seg.safetensors')
    await fsp.writeFile(extLatent, Buffer.alloc(64))
    lastBody = null
    await ctx.services.engine.submitJob({
      page: 'fl',
      prompt: 'extend latent',
      size: '512x512',
      frames: 124,
      extend: [{ path: extLatent, frames: 39, at: 51, soft: true }],
    })
    const latentJson = JSON.parse(lastBody)
    assert.match(latentJson.extend[0], /^data:application\/x-safetensors;base64,.*:39:at=51:soft$/)

    // 6. ref page: forced:START-END allowed with standalone audio ref; dub + auto resolves to generate
    const wavPath = path.join(tmpDir, 'voice.wav')
    await fsp.writeFile(wavPath, Buffer.alloc(64))
    ctx.services.mediaFfmpeg = {
      buildReferenceMap: async () => ({
        forcedAllowed: false,
        forcedReason: '没有参考视频',
        autoAudioMode: 'forced',
        items: [],
        audioTracks: [],
        counts: { images: 0, videos: 0, audios: 1 },
      }),
    }
    lastBody = null
    await ctx.services.engine.submitJob({
      page: 'ref',
      prompt: 'audio window on standalone wav',
      size: '512x512',
      frames: 73,
      audios: [wavPath],
      audio: 'forced:0.5-2',
    })
    assert.ok(JSON.parse(lastBody.get('options')).includes('audio=forced:0.5-2'))

    lastBody = null
    await ctx.services.engine.submitJob({
      page: 'ref',
      prompt: 'dub auto defaults to generate',
      size: '512x512',
      frames: 73,
      dub: dubMp4,
      audio: 'auto',
    })
    assert.ok(JSON.parse(lastBody.get('options')).includes('audio=generate'))
  } finally {
    globalThis.fetch = origFetch
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('GAP-P1-7: submitJob dispatches window_* options and shots JSON (no top-level prompt)', async () => {
  const { createEngineService } = await import('../src/server/engine.js')
  const { createModelConfigService } = await import('../src/server/model-config.js')
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-p17-'))
  const origFetch = globalThis.fetch

  try {
    const ctx = {
      env: { TELA_EXE: '', MODEL_ROOT: tmpDir },
      paths: { models: tmpDir, comfy: '' },
      state: { PORT: 18997, detection: { exe: '' }, DIAG_FILE: '', engineStartPending: 0 },
      jobs: new Map(),
      engine: { child: { pid: 1 }, adopted: false, session: { modelRoots: [tmpDir], pageId: 'fl', kind: 'standard', checkpoint: '' } },
      engineBase: () => 'http://127.0.0.1:18997',
      services: {},
    }
    ctx.services.configStore = {
      readConfig: async () => ({ schemaVersion: 2, pageConfigs: { fl: { activeVersionId: '', versions: [] } }, engineOptions: { extraArgs: '' } }),
      writeConfig: async () => {},
    }
    ctx.services.telemetry = { pushLog: () => {}, pushState: () => {}, diag: () => {}, sampleSystem: async () => ({}) }
    ctx.services.history = { recordHistory: async () => {}, newHistoryId: () => 'h_p17' }
    ctx.services.upscale = { isSeedvrParentDir: () => false, upscaleModelInfo: () => ({}), readUpscaleMeta: async () => ({}), upscales: new Map(), upscaleQueue: [] }
    ctx.services.longfilm = { longFilm: { running: false }, startLongFilm: async () => ({}), cancelLongFilm: async () => ({}) }
    ctx.services.installer = { telaInstall: { running: false } }
    ctx.services.mediaFfmpeg = { buildReferenceMap: async () => ({}) }
    ctx.services.promptProfiles = { resolvePromptProfile: async () => ({}) }
    ctx.services.llmBridge = { resolveActiveLlm: async () => null, isSelectionBackendAvailable: () => false, noModelMessage: () => '' }
    ctx.services.modelConfig = createModelConfigService(ctx)
    ctx.services.engine = createEngineService(ctx)

    // 1. Windowed options sent in options[]
    let lastBody = null
    globalThis.fetch = async (url, init) => {
      lastBody = init.body
      return { ok: true, status: 200, json: async () => ({ id: 'job_win_1', size: '512x512', frames: 362, seconds: 15.1 }) }
    }
    await ctx.services.engine.submitJob({
      page: 'fl',
      prompt: 'beat one || beat two',
      size: '512x512',
      frames: 362,
      windowFrames: 124,
      windowOverlap: 34,
      windowBlend: 'warmup:4:5',
      windowRope: 'global',
    })
    assert.ok(lastBody instanceof FormData)
    const opts = JSON.parse(lastBody.get('options'))
    assert.ok(opts.includes('window-frames=124'))
    assert.ok(opts.includes('window-overlap=34'))
    assert.ok(opts.includes('window-blend=warmup:4:5'))
    assert.ok(opts.includes('window-rope=global'))

    // 2. Shots JSON omits top-level prompt
    lastBody = null
    await ctx.services.engine.submitJob({
      page: 'fl',
      prompt: '',
      size: '512x512',
      frames: 146,
      shots: [
        { prompt: 'opening shot', frames: 73 },
        { prompt: 'closing shot', frames: 73, chain: true },
      ],
    })
    const parsed = JSON.parse(lastBody)
    assert.equal(Object.prototype.hasOwnProperty.call(parsed, 'prompt'), false)
    assert.equal(parsed.shots.length, 2)
    assert.equal(parsed.shots[1].chain, true)

    // 3. Reject shots + top-level prompt and empty shots array
    await assert.rejects(
      () => ctx.services.engine.submitJob({
        page: 'fl',
        prompt: 'conflict',
        size: '512x512',
        frames: 73,
        shots: [{ prompt: 's1', frames: 73 }],
      }),
      /顶层 prompt/,
    )
    await assert.rejects(
      () => ctx.services.engine.submitJob({
        page: 'fl',
        prompt: '',
        size: '512x512',
        frames: 73,
        shots: [],
      }),
      /非空镜头数组/,
    )

    // 4. shots[0].first_frame local path is encoded as data URI (no top-level first_frame)
    const firstPng = path.join(tmpDir, 'first.png')
    await fsp.writeFile(firstPng, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    lastBody = null
    await ctx.services.engine.submitJob({
      page: 'fl',
      prompt: '',
      first: firstPng,
      size: '512x512',
      frames: 73,
      shots: [{ prompt: 'opening with img', frames: 73, first_frame: firstPng }],
    })
    const encShotJson = JSON.parse(lastBody)
    assert.equal(Object.prototype.hasOwnProperty.call(encShotJson, 'first_frame'), false)
    assert.match(encShotJson.shots[0].first_frame, /^data:image\/png;base64,/)
  } finally {
    globalThis.fetch = origFetch
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('GAP-P1-8: top-level preview, live preview-frame proxy, job-events SSE proxy, and remix', async () => {
  const { createEngineService } = await import('../src/server/engine.js')
  const { createModelConfigService } = await import('../src/server/model-config.js')
  const { createRoutes: createMediaRoutes } = await import('../src/server/routes/media-routes.js')
  const { createRoutes: createWorkflowRoutes } = await import('../src/server/routes/workflow-routes.js')
  const { engineLaunchSignature, validateEngineOptions } = await import('../engine-settings.js')

  const sigOff = engineLaunchSignature({ vramBudget: 'auto', gpuLimit: 100 }, { previewMode: '' })
  const sigOn = engineLaunchSignature({ vramBudget: 'auto', gpuLimit: 100 }, { previewMode: 'on' })
  assert.equal(sigOff, sigOn, 'previewMode is per-request and must not trigger engine restart')
  assert.equal(validateEngineOptions({ previewMode: 'vae' }).options.previewMode, 'vae')
  assert.throws(() => validateEngineOptions({ previewMode: 'bogus' }), /实时预览模式/)

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-p18-'))
  const origFetch = globalThis.fetch
  try {
    const ctx = {
      env: { TELA_EXE: '', MODEL_ROOT: tmpDir },
      paths: { models: tmpDir, comfy: '' },
      state: { PORT: 18996, detection: { exe: '' }, DIAG_FILE: '', engineStartPending: 0 },
      jobs: new Map(),
      engine: { child: { pid: 1 }, adopted: false, session: { modelRoots: [tmpDir], pageId: 'fl', kind: 'standard', checkpoint: '' } },
      engineBase: () => 'http://127.0.0.1:18996',
      services: {},
      sendJson: (res, code, body) => { res.statusCode = code; res.body = body; return res },
      readJsonBody: async (req) => req.body || {},
    }
    ctx.services.configStore = {
      readConfig: async () => ({ schemaVersion: 2, pageConfigs: { fl: { activeVersionId: '', versions: [] } }, engineOptions: { previewMode: 'on', extraArgs: '' } }),
      writeConfig: async () => {},
    }
    ctx.services.telemetry = { pushLog: () => {}, pushState: () => {}, diag: () => {}, sampleSystem: async () => ({}) }
    ctx.services.history = { recordHistory: async () => {}, newHistoryId: () => 'h_p18' }
    ctx.services.upscale = { isSeedvrParentDir: () => false, upscaleModelInfo: () => ({}), readUpscaleMeta: async () => ({}), upscales: new Map(), upscaleQueue: [] }
    ctx.services.longfilm = { longFilm: { running: false }, startLongFilm: async () => ({}), cancelLongFilm: async () => ({}) }
    ctx.services.installer = { telaInstall: { running: false } }
    ctx.services.mediaFfmpeg = { buildReferenceMap: async () => ({}) }
    ctx.services.promptProfiles = { resolvePromptProfile: async () => ({}) }
    ctx.services.llmBridge = { resolveActiveLlm: async () => null, isSelectionBackendAvailable: () => false, noModelMessage: () => '' }
    ctx.services.modelConfig = createModelConfigService(ctx)
    ctx.services.engine = createEngineService(ctx)
    ctx.services.engine.health = async () => ({ ready: true })
    ctx.pollJob = ctx.services.engine.pollJob
    ctx.saveJob = async () => ({})
    ctx.pushState = () => {}
    ctx.diag = () => {}
    ctx.telaInstall = { running: false }
    ctx.readConfig = ctx.services.configStore.readConfig
    ctx.pageConfigFor = () => null
    ctx.pageVersionFor = () => null
    ctx.health = async () => ({ ready: true })
    ctx.longFilm = { running: false }

    // 1. submitJob forwards top-level preview (NOT inside options[])
    let sentForm = null
    globalThis.fetch = async (url, init) => {
      sentForm = init.body
      return { ok: true, status: 200, json: async () => ({ id: 'job_src_1', status: 'completed', size: '512x512', frames: 73, seconds: 3.0 }) }
    }
    await ctx.services.engine.submitJob({ page: 'fl', prompt: 'preview test', size: '512x512', frames: 73 })
    assert.equal(sentForm.get('preview'), 'on')
    assert.ok(!JSON.parse(sentForm.get('options')).some((o) => o.startsWith('preview=')))

    // 2. remix rejects non-completed source, missing snapshot.status, and shots conflict, accepts completed source
    ctx.jobs.set('job_running', { id: 'job_running', snapshot: { status: 'in_progress' } })
    ctx.jobs.set('job_nostatus', { id: 'job_nostatus' })
    await assert.rejects(() => ctx.services.engine.remixVideoJob('job_running'), /已完成/)
    await assert.rejects(() => ctx.services.engine.remixVideoJob('job_nostatus'), /已完成/)
    await assert.rejects(() => ctx.services.engine.remixVideoJob('job_src_1', { shots: [{ prompt: 'x' }] }), /shots/)

    globalThis.fetch = async (url) => {
      assert.match(String(url), /\/v1\/videos\/job_src_1\/remix$/)
      return { ok: true, status: 202, json: async () => ({ id: 'job_remix_1', status: 'queued', remixed_from_video_id: 'job_src_1', size: '512x512', frames: 73, seconds: 3.0 }) }
    }
    const wfRoute = createWorkflowRoutes(ctx)
    const remixRes = {}
    await wfRoute({ body: { id: 'job_src_1' } }, remixRes, '', new URL('http://127.0.0.1/jobs/remix'), '/jobs/remix', 'POST')
    assert.equal(remixRes.statusCode, 202)
    assert.equal(remixRes.body.remixedFromVideoId, 'job_src_1')
    assert.ok(ctx.jobs.has('job_remix_1'))

    // 3. GET /preview-frame forwards PNG + step headers
    const pngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    globalThis.fetch = async (url) => {
      assert.match(String(url), /\/v1\/videos\/job_running\/preview$/)
      return {
        ok: true,
        status: 200,
        headers: new Map([
          ['content-type', 'image/png'],
          ['x-tela-preview-step', '3'],
          ['x-tela-preview-steps', '8'],
          ['x-tela-preview-seq', '12'],
        ]),
        arrayBuffer: async () => pngBytes,
      }
    }
    const mediaRoute = createMediaRoutes(ctx)
    const pfRes = {
      headers: null,
      body: null,
      writeHead(code, headers) { this.statusCode = code; this.headers = headers },
      end(buf) { this.body = buf },
    }
    await mediaRoute({}, pfRes, '', new URL('http://127.0.0.1/preview-frame?id=job_running'), '/preview-frame', 'GET')
    assert.equal(pfRes.statusCode, 200)
    assert.equal(pfRes.headers['x-tela-preview-step'], '3')
    assert.equal(pfRes.headers['x-tela-preview-steps'], '8')
    assert.equal(pfRes.headers['x-tela-preview-seq'], '12')
    assert.equal(pfRes.headers['Cache-Control'], 'no-store')
    assert.deepEqual(pfRes.body, pngBytes)

    // 4. GET /job-events proxies upstream SSE chunks
    const chunk = Buffer.from('event: progress\ndata: {"id":"job_running","progress":50}\n\n')
    globalThis.fetch = async (url) => {
      assert.match(String(url), /\/v1\/videos\/job_running\/events$/)
      let sent = false
      return {
        ok: true,
        status: 200,
        body: {
          getReader: () => ({
            read: async () => {
              if (!sent) { sent = true; return { done: false, value: chunk } }
              return { done: true, value: undefined }
            },
          }),
        },
      }
    }
    const sseChunks = []
    const sseRes = {
      headersSent: false,
      writeHead(code, headers) { this.statusCode = code; this.headers = headers; this.headersSent = true },
      write(data) { sseChunks.push(data) },
      end() {},
    }
    const mockReq = { on() {}, off() {} }
    await mediaRoute(mockReq, sseRes, '', new URL('http://127.0.0.1/job-events?id=job_running'), '/job-events', 'GET')
    assert.equal(sseRes.statusCode, 200)
    assert.match(sseRes.headers['Content-Type'], /^text\/event-stream/)
    assert.deepEqual(Buffer.concat(sseChunks), chunk)

    // 5. GET /job-events cancels upstream reader on client disconnect
    let readerCancelled = false
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: async () => ({ done: false, value: chunk }),
          cancel: async () => { readerCancelled = true },
        }),
      },
    })
    const listeners = {}
    const dcReq = { on(ev, fn) { listeners[ev] = fn }, off() {} }
    const dcRes = {
      headersSent: false,
      destroyed: false,
      writableEnded: false,
      on() {},
      off() {},
      writeHead() { this.headersSent = true },
      write() { this.destroyed = true; return false },
      end() { this.writableEnded = true },
    }
    await mediaRoute(dcReq, dcRes, '', new URL('http://127.0.0.1/job-events?id=job_running'), '/job-events', 'GET')
    assert.equal(readerCancelled, true)
  } finally {
    globalThis.fetch = origFetch
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
  }
})
