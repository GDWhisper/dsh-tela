import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { findOnPath, isMediaToolAvailable, resolveMediaTool } from '../src/server/ffmpeg-path.js'
import { createConfigStore } from '../src/server/config-store.js'
import { createMediaFfmpeg } from '../src/server/media-ffmpeg.js'

function makeSandbox(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'tela-ffmpeg-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

function touch(file) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, 'MZ')
  return file
}

async function withProcessEnv(patch, fn) {
  const saved = new Map()
  for (const [key, value] of Object.entries(patch)) {
    const lower = key.toLowerCase()
    if (saved.has(lower)) continue
    const existingKey = Object.keys(process.env).find((k) => k.toLowerCase() === lower) || key
    saved.set(lower, { key: existingKey, value: process.env[existingKey] })
    if (value === undefined) delete process.env[existingKey]
    else process.env[existingKey] = value
  }
  try {
    return await fn()
  } finally {
    for (const { key, value } of saved.values()) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

test('findOnPath resolves bare commands through PATH / Path case-insensitively', (t) => {
  const root = makeSandbox(t)
  const exe = touch(path.join(root, 'bin', 'ffmpeg.exe'))
  const env = { Path: [path.join(root, 'empty'), path.join(root, 'bin')].join(path.delimiter) }
  assert.equal(findOnPath('ffmpeg', { env, platform: 'win32' }), exe)
  assert.equal(findOnPath('ffmpeg.exe', { env, platform: 'win32' }), exe)
  assert.equal(findOnPath('sub/ffmpeg.exe', { env, platform: 'win32' }), '')
  assert.equal(findOnPath('missing.exe', { env, platform: 'win32' }), '')
})

test('resolveMediaTool prefers explicit override, then local dirs, then PATH', (t) => {
  const root = makeSandbox(t)
  const overrideExe = touch(path.join(root, 'custom', 'ffmpeg.exe'))
  const localExe = touch(path.join(root, 'tela', 'bin', 'ffmpeg.exe'))
  const pathExe = touch(path.join(root, 'winget', 'ffmpeg.exe'))
  const env = { PATH: path.join(root, 'winget') }

  assert.equal(resolveMediaTool('ffmpeg', { explicit: overrideExe, localDirs: [path.dirname(localExe)], env, platform: 'win32' }), overrideExe)
  assert.equal(resolveMediaTool('ffmpeg', { explicit: path.dirname(overrideExe), env, platform: 'win32' }), overrideExe)
  assert.equal(resolveMediaTool('ffmpeg', { localDirs: [path.dirname(localExe)], env, platform: 'win32' }), localExe)
  assert.equal(resolveMediaTool('ffmpeg', { localDirs: [path.join(root, 'empty')], env, platform: 'win32' }), pathExe)
  assert.equal(resolveMediaTool('ffmpeg', { localDirs: [], env: { PATH: root }, platform: 'win32' }), 'ffmpeg.exe')
  assert.equal(resolveMediaTool('ffmpeg', { explicit: 'ffmpeg.exe', localDirs: [path.dirname(localExe)], env, platform: 'win32' }), pathExe)
})

test('isMediaToolAvailable accepts PATH-resolved bare ffmpeg.exe that existsSync misses', (t) => {
  const root = makeSandbox(t)
  const exe = touch(path.join(root, 'bin', 'ffmpeg.exe'))
  const binDir = path.dirname(exe)
  assert.equal(isMediaToolAvailable('ffmpeg.exe', { env: { Path: '' }, platform: 'win32' }), false)
  assert.equal(isMediaToolAvailable('ffmpeg.exe', { env: { Path: binDir }, platform: 'win32' }), true)
  assert.equal(isMediaToolAvailable(exe, { env: { Path: '' }, platform: 'win32' }), true)
  assert.equal(isMediaToolAvailable('', { env: { Path: binDir }, platform: 'win32' }), false)
})

test('syncToolPaths resolves system PATH ffmpeg when tela bundle only ships tela.exe', async (t) => {
  const root = makeSandbox(t)
  const telaExe = touch(path.join(root, 'tela', 'bin', 'tela.exe'))
  const ffmpegPath = touch(path.join(root, 'WinGet', 'Links', 'ffmpeg.exe'))
  const ffprobePath = touch(path.join(root, 'WinGet', 'Links', 'ffprobe.exe'))
  const state = {
    FFMPEG: 'ffmpeg.exe',
    FFPROBE: 'ffprobe.exe',
    detection: { exe: telaExe },
  }
  const store = createConfigStore({
    env: { TELA_EXE: '', MODEL_ROOT: '', TEXT_ENCODER: '' },
    paths: {},
    state,
    services: {},
  })

  await withProcessEnv({
    STUDIO_FFMPEG: undefined,
    STUDIO_FFPROBE: undefined,
    PATH: path.join(root, 'WinGet', 'Links'),
  }, () => {
    store.syncToolPaths()
    assert.equal(state.FFMPEG, ffmpegPath)
    assert.equal(state.FFPROBE, ffprobePath)

    const bundled = touch(path.join(root, 'tela', 'bin', 'ffmpeg.exe'))
    store.syncToolPaths()
    assert.equal(state.FFMPEG, bundled)
  })
})

test('syncToolPaths falls back to PATH even before tela.exe is detected', async (t) => {
  const root = makeSandbox(t)
  const ffmpegPath = touch(path.join(root, 'bin', 'ffmpeg.exe'))
  const state = { FFMPEG: 'ffmpeg.exe', detection: { exe: '' } }
  const store = createConfigStore({ env: {}, paths: {}, state, services: {} })
  await withProcessEnv({
    STUDIO_FFMPEG: undefined,
    PATH: path.dirname(ffmpegPath),
  }, () => {
    store.syncToolPaths()
    assert.equal(state.FFMPEG, ffmpegPath)
  })
})

test('extractLastFrameFile runs with a bare PATH ffmpeg command and rejects only when truly absent', async (t) => {
  const root = makeSandbox(t)
  const source = path.join(root, 'clip.mp4')
  writeFileSync(source, 'fake-video')
  const inputDir = path.join(root, 'input')
  const ffmpegDir = path.join(root, 'path-bin')
  touch(path.join(ffmpegDir, 'ffmpeg.exe'))

  let ffmpegBin = 'ffmpeg.exe'
  const calls = []
  const media = createMediaFfmpeg({
    runOnce: async (bin, args) => {
      calls.push({ bin, args })
      writeFileSync(args[args.length - 1], 'png')
      return { stdout: '', stderr: '' }
    },
    getFfmpeg: () => ffmpegBin,
    getFfprobe: () => 'ffprobe.exe',
    getInputDir: () => inputDir,
    diag: () => {},
    cleanStem: (file) => path.basename(file, '.mp4'),
    uniqueFile: async (dir, stem, ext) => path.join(dir, stem + ext),
    uniqueOutput: async (stem) => path.join(root, stem + '.mp4'),
    writeIndexEntry: async () => {},
  })

  await withProcessEnv({ PATH: ffmpegDir }, async () => {
    const out = await media.extractLastFrameFile(source, 'zh')
    assert.equal(existsSync(out.path), true)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].bin, 'ffmpeg.exe')

    ffmpegBin = 'missing-ffmpeg.exe'
    await assert.rejects(() => media.extractLastFrameFile(source, 'zh'), /没有找到 ffmpeg/)
  })
})
