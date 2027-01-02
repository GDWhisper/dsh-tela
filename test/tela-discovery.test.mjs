import { test } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fsp } from 'node:fs'
import { createServerContext } from '../src/server/context.js'
import { createEngineService } from '../src/server/engine.js'
import { createModelConfigService } from '../src/server/model-config.js'
import {
  normalizeServedModels,
  summarizeUnknownFamilies,
  parsePresetLoraSpec,
  isSafePresetFileName,
  parseTelaPresetText,
  buildPresetImportDraftPatch,
  listPassThroughParamKeys,
} from '../src/server/tela-discovery.js'

test('normalizeServedModels parses /v1/models payloads and flags unknown families', () => {
  const normalized = normalizeServedModels({
    data: [
      {
        id: 'minimax_h3_ref2va_pruned_int8_convrot.safetensors',
        family: 'h3',
        format: 'int8',
        bytes: 21000000000,
        default_fps: 24,
        capabilities: { image: true, video: true, audio: true, controlnet: true, dials: true, spectral: true },
      },
      {
        id: 'MINIMAX_H3_REF2VA_PRUNED_INT8_CONVROT.SAFETENSORS',
        family: 'h3',
      },
      {
        id: 'future_model_v1.safetensors',
        family: 'ltx2',
        format: 'fp8',
        bytes: 8000000000,
        capabilities: { video: true, audio: false, extra_ignored: 'x' },
      },
      { family: 'empty' },
    ],
  })
  assert.equal(normalized.length, 2)
  assert.equal(normalized[0].knownFamily, true)
  assert.equal(normalized[0].defaultFps, 24)
  assert.equal(normalized[0].capabilities.spectral, true)
  assert.equal(normalized[1].knownFamily, false)
  assert.deepEqual(normalized[1].capabilities, { video: true, audio: false })

  const unknown = summarizeUnknownFamilies(normalized)
  assert.deepEqual(unknown, [
    {
      family: 'ltx2',
      models: ['future_model_v1.safetensors'],
      capabilities: { video: true },
    },
  ])
})

test('parsePresetLoraSpec preserves Windows drive letters, zero, negative strengths, and apply mode', () => {
  assert.equal(parsePresetLoraSpec('none'), null)
  assert.deepEqual(
    parsePresetLoraSpec('M:\\loras\\anyflow2.safetensors:0:branch'),
    { file: 'M:\\loras\\anyflow2.safetensors', strength: 0, apply: 'branch' },
  )
  assert.deepEqual(
    parsePresetLoraSpec('codecopsd.safetensors:-0.5:ref'),
    { file: 'codecopsd.safetensors', strength: -0.5, apply: 'ref' },
  )
  assert.deepEqual(
    parsePresetLoraSpec('simple.safetensors'),
    { file: 'simple.safetensors', strength: 1, apply: '' },
  )
})

test('isSafePresetFileName blocks path traversal, whitespace, device names, and non-txt files', () => {
  assert.equal(isSafePresetFileName('anyflow2-t2va.txt'), true)
  assert.equal(isSafePresetFileName('../secret.txt'), false)
  assert.equal(isSafePresetFileName('sub/anyflow2.txt'), false)
  assert.equal(isSafePresetFileName('C:\\presets\\a.txt'), false)
  assert.equal(isSafePresetFileName(' dsh-fl2va.txt'), false)
  assert.equal(isSafePresetFileName('anyflow2.txt '), false)
  assert.equal(isSafePresetFileName('CON.txt'), false)
  assert.equal(isSafePresetFileName('nul.txt'), false)
  assert.equal(isSafePresetFileName('COM1.txt'), false)
  assert.equal(isSafePresetFileName('model.safetensors'), false)
})

test('parseTelaPresetText handles case-insensitive keys, lora=none, knots, and avoids cross-path masking', () => {
  const flWithRefLora = parseTelaPresetText([
    'CHECKPOINT=minimax_h3_fl2va_pruned_int8_convrot.safetensors',
    'LORA=some_ref2va_helper.safetensors:0.5:fold',
    'knots=1.0, 0.8, 0.4, 0.0',
  ].join('\n'), { name: 'fl-test.txt' })
  assert.equal(flWithRefLora.suggestedPage, 'fl')
  assert.equal(flWithRefLora.scheduleMode, 'sigma')
  assert.ok(flWithRefLora.summary.includes('3 steps'))

  const fastWithSlashLora = parseTelaPresetText([
    'checkpoint=fasth3_omniref_8step_pruned_int8_convrot.safetensors',
    'lora=sub\\custom_style.safetensors:0.5:fold',
    'steps=8',
  ].join('\n'), { name: 'fast.txt' })
  assert.equal(fastWithSlashLora.suggestedKind, 'fasth3')

  const cleared = parseTelaPresetText('lora=none\nsteps=6\n', { name: 'clear.txt' })
  assert.equal(cleared.clearLoras, true)
  assert.equal(cleared.loras.length, 0)
})

test('buildPresetImportDraftPatch aligns fold->branch on INT4 checkpoints and filters allowedRoles', () => {
  const parsed = parseTelaPresetText([
    'checkpoint=minimax-h3-fl2va-int4.safetensors',
    'image-vae=minimax_h3_image_vae_fp16.safetensors',
    'lora=anyflow2_h3_t2va_33b_4step_bf16.safetensors:1.0:fold',
    'steps=4',
  ].join('\n'), { name: 'anyflow2-int4.txt' })
  const candidates = {
    checkpoint: [{ path: 'M:\\models\\diffusion_models\\minimax-h3-fl2va-int4.safetensors' }],
    imageVae: [{ path: 'M:\\models\\vae\\minimax_h3_image_vae_fp16.safetensors' }],
    lora: [{ path: 'M:\\models\\loras\\anyflow2_h3_t2va_33b_4step_bf16.safetensors' }],
  }
  const built = buildPresetImportDraftPatch(parsed, candidates, 'fl', {
    allowedRoles: ['checkpoint', 'textEncoder', 'videoVae', 'audioVae'],
  })
  assert.equal(built.matchedFiles.imageVae, undefined)
  assert.equal(built.missingFiles.length, 0)
  assert.equal(built.matchedLoras[0].apply, 'branch')
})

test('listTelaShippedPresets blocks symlinks outside presets/ and aliases to dsh-* files; normaliseVersion drops bad param keys', async () => {
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-creative-studio-disc-sym-'))
  try {
    const binDir = path.join(tmpRoot, 'bin')
    const presetsDir = path.join(tmpRoot, 'presets')
    await fsp.mkdir(binDir, { recursive: true })
    await fsp.mkdir(presetsDir, { recursive: true })
    const outsideFile = path.join(tmpRoot, 'secret.txt')
    await fsp.writeFile(outsideFile, 'steps=9\n', 'utf8')
    const dshFile = path.join(presetsDir, 'dsh-fl2va.txt')
    await fsp.writeFile(dshFile, 'steps=6\n', 'utf8')
    await fsp.writeFile(path.join(presetsDir, 'ok.txt'), 'steps=4\n', 'utf8')

    let symlinksSupported = true
    try {
      await fsp.symlink(outsideFile, path.join(presetsDir, 'escape.txt'))
      await fsp.symlink(dshFile, path.join(presetsDir, 'alias-dsh.txt'))
    } catch {
      symlinksSupported = false
    }

    const ctx = createServerContext()
    ctx.state.detection.exe = path.join(binDir, 'tela.exe')
    const engineSvc = createEngineService(ctx)
    const modelSvc = createModelConfigService(ctx)
    ctx.services.engine = engineSvc
    ctx.services.modelConfig = modelSvc

    const listed = await engineSvc.listTelaShippedPresets()
    assert.deepEqual(listed.presets.map((p) => p.name), ['ok.txt'])
    if (symlinksSupported) {
      await assert.rejects(() => engineSvc.readTelaShippedPreset('escape.txt'), /非法/)
      await assert.rejects(() => engineSvc.readTelaShippedPreset('alias-dsh.txt'), /非法/)
    }

    const ver = modelSvc.normaliseVersion('fl', {
      name: 'Sanitize test',
      kind: 'standard',
      files: { checkpoint: 'M:\\models\\fl2va.safetensors' },
      params: { 'good-key': 'ok', 'bad\nkey': 'evil', 'bad=key': 'evil' },
    })
    assert.equal(ver.params['good-key'], 'ok')
    assert.equal(ver.params['bad\nkey'], undefined)
    assert.equal(ver.params['bad=key'], undefined)
  } finally {
    await fsp.rm(tmpRoot, { recursive: true, force: true })
  }
})

test('parseTelaPresetText parses official AnyFlow preset and preserves unknown pass-through keys', () => {
  const parsed = parseTelaPresetText('\uFEFF# title: AnyFlow 2 T2VA\r\ncheckpoint=minimax_h3_fl2va_pruned_int8_convrot.safetensors\r\nlora=anyflow2_h3_t2va_33b_4step_bf16.safetensors:1.0:fold\r\nsampler=euler\r\ncfg=1.0\r\nshift=12/3\r\nsteps=4\r\nspark=on\r\nfuture-flag=turbo\r\n', {
    name: 'anyflow2-t2va.txt',
  })
  assert.equal(parsed.title, 'AnyFlow 2 T2VA')
  assert.equal(parsed.suggestedPage, 'fl')
  assert.equal(parsed.suggestedKind, 'anyflow2')
  assert.equal(parsed.scheduleMode, 'steps')
  assert.equal(parsed.files.checkpoint, 'minimax_h3_fl2va_pruned_int8_convrot.safetensors')
  assert.equal(parsed.loras.length, 1)
  assert.equal(parsed.params['future-flag'], 'turbo')
  assert.deepEqual(parsed.extraKeys, ['future-flag'])
  assert.ok(parsed.summary.includes('4 steps'))
  assert.ok(parsed.summary.includes('euler'))
})

test('buildPresetImportDraftPatch matches local files and reports missing ones safely', () => {
  const parsed = parseTelaPresetText([
    'checkpoint=Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors',
    'lora=missing_lora.safetensors:0.8:branch',
    'sampler=euler',
    'steps=6',
    'custom-knob=on',
  ].join('\n'), { name: 'custom-ref.txt' })
  const candidates = {
    checkpoint: [
      { path: 'M:\\models\\diffusion_models\\Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors' },
    ],
    lora: [],
  }
  const result = buildPresetImportDraftPatch(parsed, candidates, 'ref')
  assert.equal(result.matchedFiles.checkpoint, 'M:\\models\\diffusion_models\\Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors')
  assert.equal(result.matchedLoras.length, 0)
  assert.deepEqual(result.missingFiles, [{ role: 'lora', file: 'missing_lora.safetensors' }])
  assert.equal(result.patch.params['custom-knob'], 'on')
  assert.equal(result.patch.scheduleMode, 'steps')
  assert.deepEqual(listPassThroughParamKeys(result.patch.params), ['custom-knob'])
})

test('listTelaShippedPresets skips dsh- files, blocks traversal, and standard mode preserves pass-through params', async () => {
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-creative-studio-disc-'))
  try {
    const binDir = path.join(tmpRoot, 'bin')
    const presetsDir = path.join(tmpRoot, 'presets')
    await fsp.mkdir(binDir, { recursive: true })
    await fsp.mkdir(presetsDir, { recursive: true })
    await fsp.writeFile(path.join(presetsDir, 'dsh-fl2va.txt'), 'steps=6\n', 'utf8')
    await fsp.writeFile(path.join(presetsDir, 'new-upstream-4step.txt'), [
      '# name: Upstream 4-Step',
      'checkpoint=minimax_h3_fl2va_pruned_int8_convrot.safetensors',
      'sampler=euler',
      'steps=4',
      'future-flag=enabled',
    ].join('\n'), 'utf8')

    const ctx = createServerContext()
    ctx.state.detection.exe = path.join(binDir, 'tela.exe')
    const engineSvc = createEngineService(ctx)
    const modelSvc = createModelConfigService(ctx)
    ctx.services.engine = engineSvc
    ctx.services.modelConfig = modelSvc

    const listed = await engineSvc.listTelaShippedPresets()
    assert.equal(listed.presets.length, 1)
    assert.equal(listed.presets[0].name, 'new-upstream-4step.txt')
    assert.equal(listed.presets[0].params['future-flag'], 'enabled')

    await assert.rejects(() => engineSvc.readTelaShippedPreset('dsh-fl2va.txt'), /非法/)
    await assert.rejects(() => engineSvc.readTelaShippedPreset('../outside.txt'), /非法/)

    const parsed = await engineSvc.readTelaShippedPreset('new-upstream-4step.txt')
    const version = modelSvc.normaliseVersion('fl', {
      name: parsed.title,
      kind: 'standard',
      files: { checkpoint: 'M:\\models\\minimax_h3_fl2va_pruned_int8_convrot.safetensors' },
      params: parsed.params,
      scheduleMode: parsed.scheduleMode,
    })
    assert.equal(version.params['future-flag'], 'enabled')
    const lines = engineSvc.versionPresetLines('fl', version)
    assert.ok(lines.includes('future-flag=enabled'))
    assert.ok(lines.includes('steps=4'))
  } finally {
    await fsp.rm(tmpRoot, { recursive: true, force: true })
  }
})
