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
import { __handleForTest } from '../index.js'

async function invokeRoute(method, urlPath, body) {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const req = Readable.from(payload ? [Buffer.from(payload, 'utf8')] : [])
  req.method = method
  req.url = '/api/tela-workbench' + urlPath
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
  const prevEnv = process.env.TELA_WORKBENCH_UPSCALE_STATE
  delete process.env.TELA_WORKBENCH_UPSCALE_STATE
  try {
    const ctx = createServerContext()
    ctx.state.DIAG_FILE = ''
    const upscale = createUpscaleService(ctx)
    assert.equal(upscale.upscaleStateFile(), '')
    ctx.state.DIAG_FILE = path.join('D:', 'TelaBase', 'tela-workbench.log')
    assert.equal(upscale.upscaleStateFile(), path.join('D:', 'TelaBase', 'tela-upscale-run.json'))
  } finally {
    if (prevEnv !== undefined) process.env.TELA_WORKBENCH_UPSCALE_STATE = prevEnv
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
    assert.ok(presetFile.startsWith(path.join(os.tmpdir(), 'dsh-tela-runtime')))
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
