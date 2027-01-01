import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  KNOWN_TELA_FAMILIES,
  LATENT_DEFAULT_STEPS,
  TARGET_SWAP_KNOTS,
  TARGET_EDIT_KNOTS,
  isKnownTelaFamily,
  baseNameLower,
  parentDirLower,
  isSmallQwenEncoder,
  isFastH3File,
  isAnyFlow2File,
  isLightX2VFile,
  isPiH3OverlayFile,
  isPlatoKeyFile,
  isDwdAdapterFile,
  isPikaFile,
  requiredLoraRole,
  loraRoleMatches,
  isIdeogramKind,
  isFlux2SmallVae,
  detectPrecisionTier,
  detectPrequantizedLabel,
  isUnsupportedComfyImageNvfp4,
  detectCheckpointFamilyFlags,
  detectLoraVariantFlags,
  isSeedvrParentDirPath,
} from '../src/server/model-registry.js'

test('known Tela families registry', () => {
  assert.deepEqual([...KNOWN_TELA_FAMILIES], ['h3', 'ideogram4', 'relayvsr', 'seedvr2'])
  assert.equal(isKnownTelaFamily('h3'), true)
  assert.equal(isKnownTelaFamily('IDEOGRAM4'), true)
  assert.equal(isKnownTelaFamily('relayvsr'), true)
  assert.equal(isKnownTelaFamily('seedvr2'), true)
  assert.equal(isKnownTelaFamily('ltx2'), false)
  assert.equal(isKnownTelaFamily(''), false)
  assert.equal(LATENT_DEFAULT_STEPS, 6)
  assert.ok(TARGET_SWAP_KNOTS.endsWith(',0.0'))
  assert.ok(TARGET_EDIT_KNOTS.endsWith(',0.0'))
})

test('path helpers handle Windows and POSIX paths without node:path', () => {
  assert.equal(baseNameLower('M:\\models\\loras\\Pika_FL2VA.safetensors'), 'pika_fl2va.safetensors')
  assert.equal(parentDirLower('M:\\models\\SeedVR2\\ema_vae_fp16.safetensors'), 'seedvr2')
  assert.equal(parentDirLower('/a/b/pi_h3_1_5_4step_adapter/diffusion_pytorch_model.safetensors'), 'pi_h3_1_5_4step_adapter')
  assert.equal(parentDirLower('file.safetensors'), '')
  assert.equal(isSeedvrParentDirPath('M:\\models\\seedvr2_pack\\ema_vae_fp16.safetensors'), true)
  assert.equal(isSeedvrParentDirPath('M:\\models\\vae\\ema_vae_fp16.safetensors'), false)
})

test('precision tier and prequantized labels', () => {
  assert.equal(detectPrecisionTier('qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors'), 'nvfp4')
  assert.equal(detectPrecisionTier('minimax-h3-fl2va-int4.safetensors'), 'int4')
  assert.equal(detectPrecisionTier('minimax_h3_fl2va_pruned_int8_convrot.safetensors'), 'int8')
  assert.equal(detectPrecisionTier('ideogram_4.6_bf16.safetensors'), 'bf16')
  assert.equal(detectPrecisionTier('random.safetensors'), '')

  assert.equal(detectPrequantizedLabel('minimax-h3-fl2va-int4.safetensors'), 'INT4/W4A8')
  assert.equal(detectPrequantizedLabel('minimax-h3-fl2va-nvfp4.safetensors'), 'NVFP4')
  assert.equal(detectPrequantizedLabel('qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors'), 'NVFP4')
  assert.equal(detectPrequantizedLabel('minimax-h3-nvfp4a8.safetensors'), 'NVFP4')
  assert.equal(detectPrequantizedLabel('minimax_h3_fl2va_pruned_int8_convrot.safetensors'), '')
})

test('variant and family flag matchers', () => {
  assert.equal(isSmallQwenEncoder('qwen3vl_8b_int8_convrot.safetensors'), true)
  assert.equal(isSmallQwenEncoder('qwen3vl_32b_minimax_h3_int8_convrot.safetensors'), false)
  assert.equal(isFastH3File('fasth3_omniref_8step_pruned_int8_convrot.safetensors'), true)
  assert.equal(isAnyFlow2File('anyflow2_h3_t2va_33b_4step_bf16.safetensors'), true)
  assert.equal(isLightX2VFile('minimax_h3_lightx2v_8step_bf16.safetensors'), true)
  assert.equal(isLightX2VFile('minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors'), false)
  assert.equal(isPiH3OverlayFile('M:\\loras\\pi_h3_1_5_4step_adapter\\diffusion_pytorch_model.safetensors'), true)
  assert.equal(isPiH3OverlayFile('M:\\loras\\pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors'), false)
  assert.equal(isPlatoKeyFile('M:\\model\\plato_keys\\proj.safetensors'), true)
  assert.equal(isDwdAdapterFile('pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors'), true)
  assert.equal(isPikaFile('pika_h3_flex_fl2va_v1_bf16.safetensors'), true)
  assert.equal(requiredLoraRole('fl', 'pika'), 'pikaLora')
  assert.equal(requiredLoraRole('ref', 'pika'), 'pikaLora')
  assert.equal(requiredLoraRole('fl', 'anyflow2'), 'anyflowLora')
  assert.equal(requiredLoraRole('fl', 'lightx2v'), 'lightx2vLora')
  assert.equal(requiredLoraRole('ref', 'lightx2v'), '')
  assert.equal(requiredLoraRole('fl', 'pih3'), 'pih3Lora')
  assert.equal(requiredLoraRole('fl', 'latent', 'pika'), 'pikaLora')
  assert.equal(requiredLoraRole('fl', 'latent', 'h3'), '')
  assert.equal(requiredLoraRole('image', 'pika'), '')
  assert.equal(loraRoleMatches('pikaLora', 'M:\\loras\\pika_h3_flex_fl2va_v1_bf16.safetensors'), true)
  assert.equal(loraRoleMatches('anyflowLora', 'anyflow2_h3_t2va_33b_4step_bf16.safetensors'), true)
  assert.equal(loraRoleMatches('lightx2vLora', 'minimax_h3_lightx2v_8step_bf16.safetensors'), true)
  assert.equal(loraRoleMatches('pih3Lora', 'M:\\loras\\pi_h3_1_5_4step_adapter\\diffusion_pytorch_model.safetensors'), true)
  assert.equal(loraRoleMatches('pih3Lora', 'M:\\loras\\pika_h3_flex_fl2va_v1_bf16.safetensors'), false)
  assert.equal(loraRoleMatches('pih3Lora', 'anyflow2_h3_t2va_33b_4step_bf16.safetensors'), false)
  assert.equal(loraRoleMatches('lora', 'anything.safetensors'), false)
  assert.equal(isIdeogramKind('image', 'ideogram4'), true)
  assert.equal(isIdeogramKind('fl', 'ideogram4'), false)
  assert.equal(isFlux2SmallVae('flux2-vae_small.safetensors'), true)
  assert.equal(isFlux2SmallVae('flux2-vae.safetensors'), false)
  assert.equal(isUnsupportedComfyImageNvfp4('minimax_h3_image_pruned_nvfp4.safetensors'), true)
  assert.equal(isUnsupportedComfyImageNvfp4('minimax-h3-image-nvfp4.safetensors'), false)

  const swap = detectCheckpointFamilyFlags('viggle_remake_swap_pruned_int8_convrot.safetensors')
  assert.equal(swap.isViggle, true)
  assert.equal(swap.isSwap, true)
  assert.equal(swap.isEdit, false)
  assert.deepEqual(detectLoraVariantFlags('anyflow2_h3_t2va_33b_4step_bf16.safetensors'), { isFl: true, isRef: false })
  assert.deepEqual(detectLoraVariantFlags('pika_h3_flex_ref2va_v1_bf16.safetensors'), { isFl: false, isRef: true })
})
