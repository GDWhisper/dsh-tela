import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  isRemoteModelUrl,
  parseRemoteModelUrl,
  remoteModelDisplayLabel,
  inspectSafetensorsVariant,
  isSmallEncoderHidden,
  variantPrecisionTier,
} from '../src/server/model-assets.js'
import { createModelConfigService } from '../src/server/model-config.js'

async function writeFakeSafetensors(file, header) {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const json = Buffer.from(JSON.stringify(header), 'utf8')
  const len = Buffer.alloc(8)
  len.writeBigUInt64LE(BigInt(json.length), 0)
  await fsp.writeFile(file, Buffer.concat([len, json, Buffer.alloc(16)]))
}

test('parseRemoteModelUrl accepts valid hf://, huggingface.co, and civitai URLs', () => {
  const hf = parseRemoteModelUrl('hf://Comfy-Org/MiniMax-H3@main/diffusion_models/model.safetensors')
  assert.equal(hf.ok, true)
  assert.equal(hf.provider, 'hf')
  assert.equal(hf.label, 'model.safetensors')

  const hfHttp = parseRemoteModelUrl('https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/loras/pika.safetensors')
  assert.equal(hfHttp.ok, true)
  assert.equal(hfHttp.provider, 'hf')
  assert.equal(hfHttp.label, 'pika.safetensors')

  const civPage = parseRemoteModelUrl('https://civitai.com/models/12345?modelVersionId=67890')
  assert.equal(civPage.ok, true)
  assert.equal(civPage.provider, 'civitai')
  assert.equal(civPage.label, 'civitai:12345@67890')

  const civRed = parseRemoteModelUrl('https://civitai.red/api/download/models/67890')
  assert.equal(civRed.ok, true)
  assert.equal(civRed.provider, 'civitai')
  assert.equal(civRed.label, 'civitai:67890')

  assert.equal(isRemoteModelUrl('C:\\models\\a.safetensors'), false)
  assert.equal(remoteModelDisplayLabel('hf://org/repo/dir/foo.safetensors'), 'foo.safetensors')
})

test('parseRemoteModelUrl rejects unsafe or unsupported URLs', () => {
  assert.equal(parseRemoteModelUrl('http://huggingface.co/org/repo/resolve/main/a.safetensors').ok, false)
  assert.equal(parseRemoteModelUrl('https://example.com/models/a.safetensors').ok, false)
  assert.equal(parseRemoteModelUrl('https://user:pass@huggingface.co/org/repo/resolve/main/a.safetensors').ok, false)
  assert.equal(parseRemoteModelUrl('hf://org/repo/../secret.safetensors').ok, false)
  assert.equal(parseRemoteModelUrl('hf://org/repo/%2e%2e/secret.safetensors').ok, false)
  assert.equal(parseRemoteModelUrl('hf://org/repo/%252e%252e/secret.safetensors').ok, false)
  assert.equal(parseRemoteModelUrl('hf://org/repo/a\\..\\b.safetensors').ok, false)
  assert.equal(parseRemoteModelUrl('hf://org/repo/a.safetensors?foo=bar').ok, false)
  assert.equal(parseRemoteModelUrl('https://huggingface.co:8443/org/repo/resolve/main/a.safetensors').ok, false)
  assert.equal(parseRemoteModelUrl('https://huggingface.co/org/repo/resolve/main/%2e%2e/secret.safetensors').ok, false)
  assert.equal(parseRemoteModelUrl('hf://org/repo/bad path.safetensors').ok, false)
  assert.equal(parseRemoteModelUrl('hf://org').ok, false)
})

test('inspectSafetensorsVariant identifies H3 AV, H3-Image, quant tiers, PDD, and Comfy layout', () => {
  const h3Av = inspectSafetensorsVariant({
    'model.diffusion_model.blocks.0.attn.qkv_proj.weight': { dtype: 'I8', shape: [100, 100] },
    'model.diffusion_model.audio_patch_proj.weight': { dtype: 'BF16', shape: [10, 10] },
    'model.diffusion_model.adaln_t_table': { dtype: 'BF16', shape: [10, 10] },
    'model.diffusion_model.final_layer.video_out.weight': { dtype: 'BF16', shape: [96 * 8, 10] },
  })
  assert.equal(h3Av.family, 'h3')
  assert.equal(h3Av.hasAudio, true)
  assert.equal(h3Av.isPruned, true)
  assert.equal(h3Av.ditQuant, 'int8')
  assert.equal(h3Av.hasPdd, true)

  const h3ImageComfyNvfp4 = inspectSafetensorsVariant({
    'transformer_blocks.0.attn.to_qkv.weight': { dtype: 'U8', shape: [100, 50] },
    'transformer_blocks.0.attn.to_qkv.weight_scale_2': { dtype: 'F32', shape: [1] },
    'transformer_blocks.0.attn.to_qkv.comfy_quant': { dtype: 'U8', shape: [1] },
  })
  assert.equal(h3ImageComfyNvfp4.family, 'h3')
  assert.equal(h3ImageComfyNvfp4.hasAudio, false)
  assert.equal(h3ImageComfyNvfp4.ditQuant, 'nvfp4')
  assert.equal(h3ImageComfyNvfp4.isComfyLayoutNvfp4, true)
  assert.equal(variantPrecisionTier(h3ImageComfyNvfp4), 'nvfp4')
})

test('inspectSafetensorsVariant identifies Qwen3-VL size/quant, Ideogram 4.6, and Flux.2 VAE channels', () => {
  const qwen4b = inspectSafetensorsVariant({
    'model.language_model.embed_tokens.weight': { dtype: 'BF16', shape: [151936, 2560] },
    'model.language_model.layers.0.input_layernorm.weight': { dtype: 'BF16', shape: [2560] },
    'model.language_model.layers.0.self_attn.qkv_proj.q_weight': { dtype: 'U8', shape: [10, 10] },
    'model.language_model.layers.0.self_attn.qkv_proj.w_scale': { dtype: 'F32', shape: [10] },
  })
  assert.equal(qwen4b.family, 'qwen3vl')
  assert.equal(qwen4b.encoderSize, '4b')
  assert.equal(qwen4b.encoderHidden, 2560)
  assert.equal(qwen4b.encoderQuant, 'w4a8')
  assert.equal(isSmallEncoderHidden(qwen4b), true)

  const qwen32bNvfp4 = inspectSafetensorsVariant({
    'model.language_model.embed_tokens.weight': { dtype: 'BF16', shape: [151936, 5120] },
    'model.language_model.layers.0.input_layernorm.weight': { dtype: 'BF16', shape: [5120] },
    'model.language_model.layers.0.self_attn.q_proj.weight': { dtype: 'U8', shape: [10, 10] },
    'model.language_model.layers.0.self_attn.q_proj.weight_scale_2': { dtype: 'F32', shape: [1] },
  })
  assert.equal(qwen32bNvfp4.encoderSize, '32b')
  assert.equal(qwen32bNvfp4.encoderQuant, 'comfy_nvfp4')
  assert.equal(isSmallEncoderHidden(qwen32bNvfp4), false)

  const qwen8bNonFusedW4a8 = inspectSafetensorsVariant({
    'model.language_model.embed_tokens.weight': { dtype: 'BF16', shape: [151936, 4096] },
    'model.language_model.layers.0.input_layernorm.weight': { dtype: 'BF16', shape: [4096] },
    'model.language_model.layers.0.self_attn.q_proj.q_weight': { dtype: 'U8', shape: [10, 10] },
    'model.language_model.layers.0.self_attn.q_proj.w_scale': { dtype: 'F32', shape: [10] },
  })
  assert.equal(qwen8bNonFusedW4a8.encoderSize, '8b')
  assert.equal(qwen8bNonFusedW4a8.encoderQuant, 'w4a8')

  const qwen2bF16 = inspectSafetensorsVariant({
    'model.language_model.embed_tokens.weight': { dtype: 'F16', shape: [151936, 2048] },
    'model.language_model.layers.0.input_layernorm.weight': { dtype: 'F16', shape: [2048] },
    'model.language_model.layers.0.self_attn.q_proj.weight': { dtype: 'F16', shape: [2048, 2048] },
  })
  assert.equal(qwen2bF16.encoderSize, '2b')
  assert.equal(qwen2bF16.encoderQuant, 'bf16')

  const ideo = inspectSafetensorsVariant({
    'embed_image_indicator.weight': { dtype: 'BF16', shape: [2, 3072] },
    'llm_cond_proj.weight': { dtype: 'BF16', shape: [3072, 4096] },
    'layers.0.attention.qkv.weight': { dtype: 'I8', shape: [10, 10] },
  })
  assert.equal(ideo.family, 'ideogram4')
  assert.equal(ideo.ditQuant, 'int8')

  const smallFlux = inspectSafetensorsVariant({
    'encoder.conv_in.weight': { dtype: 'BF16', shape: [128, 3, 3, 3] },
    'decoder.conv_in.bias': { dtype: 'BF16', shape: [384] },
    'bn.running_mean': { dtype: 'F32', shape: [32] },
  })
  assert.equal(smallFlux.family, 'flux2_vae')
  assert.equal(smallFlux.isFlux2SmallVae, true)

  const fullFlux = inspectSafetensorsVariant({
    'encoder.conv_in.weight': { dtype: 'BF16', shape: [128, 3, 3, 3] },
    'decoder.conv_in.bias': { dtype: 'BF16', shape: [512] },
    'bn.running_mean': { dtype: 'F32', shape: [32] },
  })
  assert.equal(fullFlux.family, 'flux2_vae')
  assert.equal(fullFlux.isFlux2SmallVae, false)
  assert.equal(fullFlux.flux2DecoderChannels, 512)
})

test('model-config scans HF Hub cache snapshots and blocks renamed incompatible variants', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-creative-studio-assets-'))
  const oldHub = process.env.HF_HUB_CACHE
  const oldHome = process.env.HF_HOME
  try {
    const modelsDir = path.join(tmp, 'models')
    const hfHub = path.join(tmp, 'hf-hub')
    const snapDir = path.join(hfHub, 'models--Comfy-Org--MiniMax-H3', 'snapshots', 'abc123')
    await fsp.mkdir(modelsDir, { recursive: true })
    const blobFile = path.join(hfHub, 'models--Comfy-Org--MiniMax-H3', 'blobs', 'deadbeef')
    await writeFakeSafetensors(blobFile, {
      'blocks.0.attn.qkv_proj.weight': { dtype: 'I8', shape: [10, 10] },
      'audio_patch_proj.weight': { dtype: 'BF16', shape: [10, 10] },
      'adaln_t_table': { dtype: 'BF16', shape: [10, 10] },
    })
    const linkedSnap = path.join(snapDir, 'minimax_h3_fl2va_pruned_int8_convrot.safetensors')
    const brokenSnap = path.join(snapDir, 'minimax_h3_ref2va_broken.safetensors')
    let symlinkCreated = false
    try {
      await fsp.mkdir(snapDir, { recursive: true })
      await fsp.symlink(blobFile, linkedSnap, 'file')
      await fsp.symlink(path.join(hfHub, 'missing-blob'), brokenSnap, 'file')
      symlinkCreated = true
    } catch {
      // Unprivileged Windows runners may reject file symlinks with EPERM.
      await writeFakeSafetensors(linkedSnap, {
        'blocks.0.attn.qkv_proj.weight': { dtype: 'I8', shape: [10, 10] },
        'audio_patch_proj.weight': { dtype: 'BF16', shape: [10, 10] },
        'adaln_t_table': { dtype: 'BF16', shape: [10, 10] },
      })
    }
    // Renamed H3-Image (no audio branch) masquerading as generic checkpoint
    const renamedImg = path.join(tmp, 'mystery_ckpt.safetensors')
    await writeFakeSafetensors(renamedImg, {
      'blocks.0.attn.qkv_proj.weight': { dtype: 'I8', shape: [10, 10] },
      'adaln_t_table': { dtype: 'BF16', shape: [10, 10] },
    })
    // Renamed Qwen3-VL 4B masquerading as generic encoder
    const renamed4b = path.join(tmp, 'mystery_enc.safetensors')
    await writeFakeSafetensors(renamed4b, {
      'model.language_model.embed_tokens.weight': { dtype: 'BF16', shape: [100, 2560] },
      'model.language_model.layers.0.input_layernorm.weight': { dtype: 'BF16', shape: [2560] },
      'model.language_model.layers.0.self_attn.q_proj.weight': { dtype: 'BF16', shape: [2560, 2560] },
    })
    // Renamed Flux.2 small VAE (384ch)
    const renamedSmallVae = path.join(tmp, 'mystery_vae.safetensors')
    await writeFakeSafetensors(renamedSmallVae, {
      'encoder.conv_in.weight': { dtype: 'BF16', shape: [128, 3, 3, 3] },
      'decoder.conv_in.bias': { dtype: 'BF16', shape: [384] },
      'bn.running_mean': { dtype: 'F32', shape: [32] },
    })

    process.env.HF_HUB_CACHE = hfHub
    delete process.env.HF_HOME

    const ctx = {
      env: { TELA_EXE: '', MODEL_ROOT: modelsDir },
      paths: { models: modelsDir, comfy: '', text: '' },
      engine: { session: {} },
      jobs: new Map(),
      state: { detection: {} },
      services: {
        configStore: { readConfig: async () => ({ engineOptions: {} }) },
        telemetry: { sampleSystem: async () => ({ gpuName: 'NVIDIA RTX 4090', computeCap: '8.9', vramTotalMB: 24576 }), diag: () => {} },
        engine: {
          versionPresetLines: () => [],
          prequantizedCheckpointLabel: () => '',
          normaliseScheduleMode: (v) => v,
          normaliseLatentRecipe: (v) => v,
          normaliseLatentPlan: (v) => v,
          latentPlanTotal: () => 0,
          latentKnotsText: () => '',
          dwdAdapterStepCount: () => 0,
          versionHasPikaLora: () => false,
        },
        upscale: { isSeedvrParentDir: () => false, upscaleFamilyOf: () => '', upscaleScaleDetected: () => 0 },
        longfilm: { longFilm: { running: false } },
      },
    }
    const mc = createModelConfigService(ctx)
    const roots = mc.resolveHfCacheRoots()
    assert.equal(roots.includes(path.resolve(hfHub)), true)

    const cand = await mc.scanModelCandidates()
    const hfHit = cand.checkpoint.find((r) => r.name === 'minimax_h3_fl2va_pruned_int8_convrot.safetensors')
    assert.ok(hfHit, 'HF cache snapshot should appear in candidates')
    assert.equal(hfHit.source, 'hf')
    if (symlinkCreated) {
      assert.equal(cand.checkpoint.some((r) => r.name === 'minimax_h3_ref2va_broken.safetensors'), false, 'broken symlink must be skipped')
    }

    // Renamed H3-Image in fl must be hard-invalid (not confirmRequired)
    const flCheck = await mc.validateVersion('fl', mc.normaliseVersion('fl', {
      name: 'test',
      kind: 'fasth3',
      files: { checkpoint: renamedImg, textEncoder: renamed4b },
    }))
    assert.equal(flCheck.results.checkpoint.state, 'invalid')
    assert.equal(flCheck.confirmRequired.some((c) => c.role === 'checkpoint'), false)
    assert.ok(flCheck.errors.some((e) => e.role === 'platoKey'), 'Renamed 4B encoder must require Plato Key')

    // Renamed Flux.2 small VAE in Ideogram must be hard-invalid
    const ideoCheck = await mc.validateVersion('image', mc.normaliseVersion('image', {
      name: 'ideo',
      kind: 'ideogram4',
      files: { checkpoint: 'hf://ideogram-ai/Ideogram-4.6-dev-Comfy/diffusion_models/ideogram_4.6_int8_convrot.safetensors', imageVae: renamedSmallVae },
    }))
    assert.equal(ideoCheck.results.checkpoint.state, 'ok')
    assert.equal(ideoCheck.results.checkpoint.remote, true)
    assert.equal(ideoCheck.results.imageVae.state, 'invalid')

    // HF_HUB_CACHE=off disables HF root scanning
    process.env.HF_HUB_CACHE = 'off'
    assert.deepEqual(mc.resolveHfCacheRoots(), [])
  } finally {
    if (oldHub === undefined) delete process.env.HF_HUB_CACHE
    else process.env.HF_HUB_CACHE = oldHub
    if (oldHome === undefined) delete process.env.HF_HOME
    else process.env.HF_HOME = oldHome
    await fsp.rm(tmp, { recursive: true, force: true })
  }
})
