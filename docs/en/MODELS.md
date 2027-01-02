# Model download links (Creative Studio)

> English | [中文](../MODELS.md)

This page lists the model files used by each Creative Studio feature. Model files are published upstream and are not distributed with this plugin; follow their respective licenses.

- **Mirror link**: `hf-mirror.com` (Hugging Face mirror)
- **Hugging Face link**: `huggingface.co`
- The two links on the same row are mirrors of the same file; download either one.
- You can also download from ModelScope yourself, but some repositories there are only the original or community-quantized ones, and third-party ComfyUI quantized packages are not guaranteed to be Tela-compatible; use the publishers and file names listed on this page as the reference.
- **Do not rename the files.** The plugin's file role checks and Tela both depend on these file names.
- The `model\...` paths below are suggested directories (the default is `<tela installation folder>\model\`); the plugin does not require a scanned directory, and compatible files from ComfyUI or any other location can also be selected directly in the feature version's "Edit model configuration".

> In this document, "Tela-supported" is defined by the [official Tela model documentation](https://github.com/sfumato-ai/tela/blob/main/docs/cli.md). Model links point to the official repositories and their `hf-mirror.com` mirrors.

## Choose a VRAM tier first

| GPU / VRAM | Recommended tier | Notes |
|---|---|---|
| RTX 30 / 40 / 50, around 24 GB | **INT8** | Best image quality and largest files; 16 GB can also run some jobs |
| RTX 30 / 40 / 50, 16 GB or lower | **INT4 (W4A8)** | Sfumato 4-bit weights with lower VRAM use |
| RTX 50-series Blackwell / RTX PRO 6000 / GB10 | **NVFP4** available | You must use the Sfumato Tela-calibrated versions listed on this page; RTX 30/40 cannot run NVFP4 |

Within a set, the main model and text encoder must match:

- INT8 main model + `qwen3vl_32b_minimax_h3_int8_convrot.safetensors`
- INT4 (W4A8) main model + `qwen3vl_32b_minimax_h3_int4.safetensors`
- NVFP4 main model + `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` (Blackwell only)
- The VAEs are shared across all three sets; LoRA is optional.

## ⚠ Special notes on "Text to image / Image edit" image models

**Ordinary ComfyUI / Comfy-Org NVFP4 H3-Image main models cannot be used with Tela.**

- For example, `diffusion_models/minimax_h3_image_pruned_nvfp4.safetensors` in `Comfy-Org/MiniMax-H3-Image`, as well as various community ComfyUI image-generation packages with NVFP4 in their names, are intended for ComfyUI and are not Tela-supported weights.
- Do not use a file just because its name also contains `nvfp4`; Tela's NVFP4 supports only the H3-Image NVFP4 models **calibrated by Sfumato for Tela** listed below, and they can run only on Blackwell GPUs.
- The Comfy-Org H3-Image **INT8 convrot** main model is on the Tela-supported list and can be used; do not confuse it with Comfy-Org's NVFP4 package.
- Text to image / Image edit must select an **H3-Image** main model; Redraw uses a **Ref2VA** main model + Image VAE.
- The image VAE must be a 2D image VAE; you cannot use a video VAE or an audio VAE.
- The plugin's file-name role check when editing a configuration can only tell that a file is not an obviously wrong type; it cannot determine whether a Tela quantization format is compatible. Rely on the files listed on this page and the official Tela list.

## Shared models: Text encoder

Put these models in `model\text_encoders\` (or select an existing path directly in the version).

| Purpose | Source → file | Directory | Mirror (HF mirror) | Hugging Face |
|---|---|---|---|---|
| Text encoder · INT8 (default) | `Comfy-Org/MiniMax-H3` → `text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors` (27.14 GB) | `model\text_encoders\` | [Mirror](https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors) | [Hugging Face](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors) |
| Text encoder · INT4 (low memory) | `sfumato-ai/MiniMax-H3-INT4` → `text_encoders/qwen3vl_32b_minimax_h3_int4.safetensors` (14.73 GB) | `model\text_encoders\` | [Mirror](https://hf-mirror.com/sfumato-ai/MiniMax-H3-INT4/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_int4.safetensors) | [Hugging Face](https://huggingface.co/sfumato-ai/MiniMax-H3-INT4/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_int4.safetensors) |
| Text encoder · NVFP4-AWQ (Blackwell only) | `Comfy-Org/MiniMax-H3` → `text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` (15.69 GB) | `model\text_encoders\` | [Mirror](https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors) | [Hugging Face](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors) |

> First/Last frame, Reference, Redraw, Person replacement, Scene replacement, and Text to image/Image edit default to the Qwen3-VL 32B text encoder; non-Ideogram H3 features also support small **Qwen3-VL 2B / 4B / 8B** encoders when paired with a **Plato Key** (Ideogram 4.6 is fixed to 8B and does not support Plato Key).

### Small text encoders (2B / 4B / 8B) and Plato Key

| Purpose | Convention / Folder | Notes |
|---|---|---|
| Small text encoder · Qwen3-VL 2B / 4B / 8B | `model\text_encoders\` | Non-Ideogram H3 features only; requires a matching Plato Key (missing Key is blocked before save and engine launch). |
| Plato Key projection file | `model\plato_keys\` | Calibrated with upstream Tela's `tools/calibrate_plato_key.py` for the target encoder + DiT (see [Tela v0.6.1 CLI docs](https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md)). `plato-key` is startup-only and unsupported on Ideogram 4.6. |

### `quantText` quantization semantics

- **`w4a16`**: reuses an INT8 / BF16 text encoder file and **repacks it online** to W4A16 at load time (lower VRAM, slightly slower load).
- **`int4` and `w4a8`**: both expect **pre-baked W4A8 INT4 encoder files** (such as `qwen3vl_32b_minimax_h3_int4.safetensors`), not INT8/BF16 files; if you only have an INT8/BF16 encoder and want lower VRAM, pick `w4a16`.
- **`nvfp4` / `nvfp4a8`**: Blackwell only (`sm_120`/`sm_121`); preflight blocks them on non-Blackwell GPUs.

## Shared models: VAE

Put these models in `model\vae\`.

| Purpose | Source → file | Directory | Mirror (HF mirror) | Hugging Face |
|---|---|---|---|---|
| Video VAE | `Comfy-Org/MiniMax-H3` → `vae/minimax_h3_video_vae_int8_convrot.safetensors` | `model\vae\` | [Mirror](https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_video_vae_int8_convrot.safetensors) | [Hugging Face](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_video_vae_int8_convrot.safetensors) |
| Audio VAE | `Comfy-Org/MiniMax-H3` → `vae/minimax_h3_audio_vae_fp32.safetensors` | `model\vae\` | [Mirror](https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_audio_vae_fp32.safetensors) | [Hugging Face](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_audio_vae_fp32.safetensors) |
| Image VAE (recommended, 2D) | `ostris/ostris_h3_image_vae` → `ostris_h3_image_vae_fp16.safetensors` | `model\vae\` | [Mirror](https://hf-mirror.com/ostris/ostris_h3_image_vae/resolve/main/ostris_h3_image_vae_fp16.safetensors) | [Hugging Face](https://huggingface.co/ostris/ostris_h3_image_vae/resolve/main/ostris_h3_image_vae_fp16.safetensors) |
| Image VAE (official fallback, 2D) | `Comfy-Org/MiniMax-H3-Image` → `vae/minimax_h3_image_vae_fp16.safetensors` | `model\vae\` | [Mirror](https://hf-mirror.com/Comfy-Org/MiniMax-H3-Image/resolve/main/vae/minimax_h3_image_vae_fp16.safetensors) | [Hugging Face](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/vae/minimax_h3_image_vae_fp16.safetensors) |

- Video and audio VAEs are used for video generation (First/Last frame, Reference, Long video, Person replacement/Scene replacement).
- Regular video features pass the selected Video VAE to Tela as both encoder and decoder; decode precision is chosen by file name (int8 / int4 / fp16). Files can stay in nested ComfyUI directories; the plugin passes absolute paths. Note: `int4` decode (including automatic inference from an `int4` filename) is unsupported by Tela on `compute_cap ≥ 9.0` (`sm_90` and newer, including RTX 50-series) and is blocked by the plugin on settings save and before engine startup with a prompt to switch to `int8` or `fp16`. Likewise `--quant` `nvfp4`/`nvfp4a8`/`fp4` requires Blackwell `sm_120`/`sm_121` and `dit=w4a4` is disabled on `sm_90+`; the engine settings dialog disables hardware-redline options for your GPU's `compute_cap`.
- Image VAEs are used for Text to image, Image edit, and Redraw. The Ostris version is Tela's recommended option, and the official version is the automatic fallback; choose either one.

## Main models: First/Last frame / Long video

Put these models in `model\diffusion_models\`. This is the FL2VA series.

| Tier / Source | File | Mirror (HF mirror) | Hugging Face |
|---|---|---|---|
| INT8 · `Comfy-Org/MiniMax-H3` | `minimax_h3_fl2va_pruned_int8_convrot.safetensors` (21 GB) | [Mirror](https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors) | [Hugging Face](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors) |
| INT4/W4A8 · `sfumato-ai/MiniMax-H3-INT4` | `minimax-h3-fl2va-int4.safetensors` (11.78 GB) | [Mirror](https://hf-mirror.com/sfumato-ai/MiniMax-H3-INT4/resolve/main/dit/minimax-h3-fl2va-int4.safetensors) | [Hugging Face](https://huggingface.co/sfumato-ai/MiniMax-H3-INT4/resolve/main/dit/minimax-h3-fl2va-int4.safetensors) |
| NVFP4 · `sfumato-ai/MiniMax-H3-NVFP4` (Blackwell only) | `minimax-h3-fl2va-nvfp4.safetensors` (12.83 GB) | [Mirror](https://hf-mirror.com/sfumato-ai/MiniMax-H3-NVFP4/resolve/main/dit/minimax-h3-fl2va-nvfp4.safetensors) | [Hugging Face](https://huggingface.co/sfumato-ai/MiniMax-H3-NVFP4/resolve/main/dit/minimax-h3-fl2va-nvfp4.safetensors) |

### FastH3 Omni (8-step embedded PDD, First/Last frame / Reference)

| Tier / Description | File | Folder |
|---|---|---|
| INT8 · 8-step PDD native audio-video checkpoint | `fasth3_omniref_8step_pruned_int8_convrot.safetensors` | `model\diffusion_models\` |

The checkpoint carries embedded 32-bin `pdd_sigmas`. When you choose **FastH3 Omni** on First/Last frame or Reference (default `scheduleMode='auto'`), the plugin omits `steps`/`knots`/`shift`/`sampler` so Tela automatically loads the embedded `pdd_sigmas` with `euler`; do not stack Pika / AnyFlow LoRAs on top. See the [Tela v0.6.1 CLI docs](https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md) for current distribution details.

Optional LoRA (in `model\loras\`): `pika_h3_flex_fl2va_v1_bf16.safetensors`. You can run without LoRA. When using a LoRA with an INT4/NVFP4 main model, use the corresponding application method described by Tela; if you are not familiar with it, run without LoRA first.

## Main models: Reference / Redraw

Put these models in `model\diffusion_models\`. This is the Ref2VA series.

| Tier / Source | File | Mirror (HF mirror) | Hugging Face |
|---|---|---|---|
| INT8 · Tela official base · `Comfy-Org/MiniMax-H3` | `minimax_h3_ref2va_pruned_int8_convrot.safetensors` (21 GB) | [Mirror](https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors) | [Hugging Face](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors) |
| INT8 · Singularity community edition · `WarmBloodAban/Minimax-h3_Singularity` | `Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors` (21 GB) | [Mirror](https://hf-mirror.com/WarmBloodAban/Minimax-h3_Singularity/resolve/main/Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors) | [Hugging Face](https://huggingface.co/WarmBloodAban/Minimax-h3_Singularity/resolve/main/Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors) |
| INT4/W4A8 · `sfumato-ai/MiniMax-H3-INT4` | `minimax-h3-ref2va-int4.safetensors` (11.77 GB) | [Mirror](https://hf-mirror.com/sfumato-ai/MiniMax-H3-INT4/resolve/main/dit/minimax-h3-ref2va-int4.safetensors) | [Hugging Face](https://huggingface.co/sfumato-ai/MiniMax-H3-INT4/resolve/main/dit/minimax-h3-ref2va-int4.safetensors) |
| NVFP4 · `sfumato-ai/MiniMax-H3-NVFP4` (Blackwell only) | `minimax-h3-ref2va-nvfp4.safetensors` (12.83 GB) | [Mirror](https://hf-mirror.com/sfumato-ai/MiniMax-H3-NVFP4/resolve/main/dit/minimax-h3-ref2va-nvfp4.safetensors) | [Hugging Face](https://huggingface.co/sfumato-ai/MiniMax-H3-NVFP4/resolve/main/dit/minimax-h3-ref2va-nvfp4.safetensors) |

- **Reference**: select one Ref2VA main model; for INT8, choose either the official base version or the Singularity version.
- **Redraw**: use a Ref2VA main model + Image VAE; it does not use an H3-Image main model.
- Optional LoRA (in `model\loras\`): `pika_h3_flex_ref2va_v1_bf16.safetensors`.

## Main models: Person replacement / Scene replacement

Put these models in `model\diffusion_models\`.

| Feature / Tier | Source → file | Mirror (HF mirror) | Hugging Face |
|---|---|---|---|
| Person replacement · INT8 (recommended) | `Viggle/Viggle-Remake` → `int8/viggle_remake_swap_pruned_int8_convrot.safetensors` | [Mirror](https://hf-mirror.com/Viggle/Viggle-Remake/resolve/main/int8/viggle_remake_swap_pruned_int8_convrot.safetensors) | [Hugging Face](https://huggingface.co/Viggle/Viggle-Remake/resolve/main/int8/viggle_remake_swap_pruned_int8_convrot.safetensors) |
| Scene replacement · INT8 (recommended) | `Viggle/Viggle-Remake` → `int8/viggle_remake_edit_pruned_int8_convrot.safetensors` | [Mirror](https://hf-mirror.com/Viggle/Viggle-Remake/resolve/main/int8/viggle_remake_edit_pruned_int8_convrot.safetensors) | [Hugging Face](https://huggingface.co/Viggle/Viggle-Remake/resolve/main/int8/viggle_remake_edit_pruned_int8_convrot.safetensors) |
| Person replacement · INT4/W4A8 | `sfumato-ai/Viggle-Remake-INT4` → `dit/viggle-remake-swap-int4.safetensors` | [Mirror](https://hf-mirror.com/sfumato-ai/Viggle-Remake-INT4/resolve/main/dit/viggle-remake-swap-int4.safetensors) | [Hugging Face](https://huggingface.co/sfumato-ai/Viggle-Remake-INT4/resolve/main/dit/viggle-remake-swap-int4.safetensors) |
| Scene replacement · INT4/W4A8 | `sfumato-ai/Viggle-Remake-INT4` → `dit/viggle-remake-edit-int4.safetensors` | [Mirror](https://hf-mirror.com/sfumato-ai/Viggle-Remake-INT4/resolve/main/dit/viggle-remake-edit-int4.safetensors) | [Hugging Face](https://huggingface.co/sfumato-ai/Viggle-Remake-INT4/resolve/main/dit/viggle-remake-edit-int4.safetensors) |
| Person replacement · NVFP4 (Blackwell only) | `sfumato-ai/Viggle-Remake-NVFP4` → `dit/viggle-remake-swap-nvfp4.safetensors` | [Mirror](https://hf-mirror.com/sfumato-ai/Viggle-Remake-NVFP4/resolve/main/dit/viggle-remake-swap-nvfp4.safetensors) | [Hugging Face](https://huggingface.co/sfumato-ai/Viggle-Remake-NVFP4/resolve/main/dit/viggle-remake-swap-nvfp4.safetensors) |
| Scene replacement · NVFP4 (Blackwell only) | `sfumato-ai/Viggle-Remake-NVFP4` → `dit/viggle-remake-edit-nvfp4.safetensors` | [Mirror](https://hf-mirror.com/sfumato-ai/Viggle-Remake-NVFP4/resolve/main/dit/viggle-remake-edit-nvfp4.safetensors) | [Hugging Face](https://huggingface.co/sfumato-ai/Viggle-Remake-NVFP4/resolve/main/dit/viggle-remake-edit-nvfp4.safetensors) |

Person replacement/Scene replacement also need a text encoder, a video VAE, and an audio VAE; for the first setup, just choose the INT8 row. If a Hugging Face page requires accepting a license, log in on the page and accept it first.

## Main models: Text to image / Image edit (H3-Image)

Put these models in `model\diffusion_models\`. The three below are the H3-Image main models supported by Tela. **The NVFP4 option applies only to Blackwell.**

| Tier / Source | File | Mirror (HF mirror) | Hugging Face |
|---|---|---|---|
| INT8 · `Comfy-Org/MiniMax-H3-Image` | `minimax_h3_image_pruned_int8_convrot.safetensors` (21 GB) | [Mirror](https://hf-mirror.com/Comfy-Org/MiniMax-H3-Image/resolve/main/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors) | [Hugging Face](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors) |
| INT4/W4A8 · `sfumato-ai/MiniMax-H3-INT4` | `minimax-h3-image-int4.safetensors` (11.78 GB) | [Mirror](https://hf-mirror.com/sfumato-ai/MiniMax-H3-INT4/resolve/main/dit/minimax-h3-image-int4.safetensors) | [Hugging Face](https://huggingface.co/sfumato-ai/MiniMax-H3-INT4/resolve/main/dit/minimax-h3-image-int4.safetensors) |
| NVFP4 · `sfumato-ai/MiniMax-H3-NVFP4` (Blackwell only) | `minimax-h3-image-nvfp4.safetensors` (12.83 GB) | [Mirror](https://hf-mirror.com/sfumato-ai/MiniMax-H3-NVFP4/resolve/main/dit/minimax-h3-image-nvfp4.safetensors) | [Hugging Face](https://huggingface.co/sfumato-ai/MiniMax-H3-NVFP4/resolve/main/dit/minimax-h3-image-nvfp4.safetensors) |

**Do not use:** `diffusion_models/minimax_h3_image_pruned_nvfp4.safetensors` from `Comfy-Org/MiniMax-H3-Image` (ordinary ComfyUI NVFP4) or any community ComfyUI NVFP4 image-generation weights. They are not on the Tela-supported list. For NVFP4 H3-Image, use only the `sfumato-ai/MiniMax-H3-NVFP4` file in the table above, and only on Blackwell GPUs.

Text to image and Image edit are two independent model configuration pages. Both need a [text encoder](#shared-models-text-encoder) and an [Image VAE](#shared-models-vae), and LoRA can be set separately. **Non-Ideogram Image edit requires an H3 Video VAE** to encode reference media; select it in the "Video VAE" field of the Image edit version (`minimax_h3_video_vae_int8_convrot.safetensors` or the fp16 version both work, and files in nested ComfyUI subfolders can also be selected). The Text to image version does not need a Video VAE. If non-Ideogram Image edit or Redraw lacks a Video VAE, the plugin blocks save and submission during preflight with a clear prompt (instead of letting Tela fail later with `video VAE encoder not found`). Ideogram 4.6 Image edit uses the Flux.2 VAE and needs no Video VAE.

## Main models: Text to image / Image edit / Redraw (Ideogram 4.6 dev)

Ideogram 4.6 dev is a standalone text-to-image, typography, multi-reference editing, and masked inpainting model (12-step CFG-free Euler). It **does not use H3's 32B encoder or H3 VAEs**; instead it uses **Qwen3-VL-8B** and **Flux.2 VAE** (no Video VAE and no Plato Key required). The official Hugging Face repository is license-gated — log in and accept the license on Hugging Face before downloading.

| Purpose | Source → file | Folder | Mirror (HF mirror) | Hugging Face |
|---|---|---|---|---|
| Main model · INT8 (recommended) | `ideogram-ai/Ideogram-4.6-dev-Comfy` → `diffusion_models/ideogram_4.6_int8_convrot.safetensors` (9.0 GB) | `model\diffusion_models\` | [Mirror](https://hf-mirror.com/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/diffusion_models/ideogram_4.6_int8_convrot.safetensors) | [Hugging Face](https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/diffusion_models/ideogram_4.6_int8_convrot.safetensors) |
| Main model · BF16 (optional) | `ideogram-ai/Ideogram-4.6-dev-Comfy` → `diffusion_models/ideogram_4.6_bf16.safetensors` (18.0 GB) | `model\diffusion_models\` | [Mirror](https://hf-mirror.com/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/diffusion_models/ideogram_4.6_bf16.safetensors) | [Hugging Face](https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/diffusion_models/ideogram_4.6_bf16.safetensors) |
| Text encoder · 8B INT8 (default) | `ideogram-ai/Ideogram-4.6-dev-Comfy` → `text_encoders/qwen3vl_8b_int8_convrot.safetensors` (8.8 GB) | `model\text_encoders\` | [Mirror](https://hf-mirror.com/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/text_encoders/qwen3vl_8b_int8_convrot.safetensors) | [Hugging Face](https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/text_encoders/qwen3vl_8b_int8_convrot.safetensors) |
| Text encoder · 8B BF16 (optional) | `ideogram-ai/Ideogram-4.6-dev-Comfy` → `text_encoders/qwen3vl_8b_bf16.safetensors` (16.4 GB) | `model\text_encoders\` | [Mirror](https://hf-mirror.com/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/text_encoders/qwen3vl_8b_bf16.safetensors) | [Hugging Face](https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/text_encoders/qwen3vl_8b_bf16.safetensors) |
| VAE · Flux.2 32-ch | `ideogram-ai/Ideogram-4.6-dev-Comfy` → `vae/flux2-vae.safetensors` (321 MB) | `model\vae\` | [Mirror](https://hf-mirror.com/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/vae/flux2-vae.safetensors) | [Hugging Face](https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/vae/flux2-vae.safetensors) |

- In the model version configuration for Text to image, Image edit, or Redraw, choose **Ideogram 4.6** as the model type to use one-click recommended stacks and companion auto-pairing.
- When an Ideogram 4.6 version is active on the Image edit page, a **Lock background (Snapback)** toggle appears: On (default) locks untouched pixels when output dimensions match the first reference image; turn Off for global relights, background swaps, or multi-ref scene fusions.

## Upscale: RelayVSR x2 / x4 and SeedVR2 (optional)

Put models in `model\upscale_models\` and the VAE in `model\vae\`. The model version in the Upscale feature needs both a model and a matching VAE.

| Purpose | Source → file | Mirror (HF mirror) | Hugging Face |
|---|---|---|---|
| RelayVSR x2 model | `Comfy-Org/RelayVSR` → `diffusion_models/relayvsr_x2_lightx2v_int8_convrot.safetensors` | [Mirror](https://hf-mirror.com/Comfy-Org/RelayVSR/resolve/main/diffusion_models/relayvsr_x2_lightx2v_int8_convrot.safetensors) | [Hugging Face](https://huggingface.co/Comfy-Org/RelayVSR/resolve/main/diffusion_models/relayvsr_x2_lightx2v_int8_convrot.safetensors) |
| RelayVSR x2 Flash VAE | `Comfy-Org/RelayVSR` → `vae/relayvsr_flash_vae_x2_fp32.safetensors` | [Mirror](https://hf-mirror.com/Comfy-Org/RelayVSR/resolve/main/vae/relayvsr_flash_vae_x2_fp32.safetensors) | [Hugging Face](https://huggingface.co/Comfy-Org/RelayVSR/resolve/main/vae/relayvsr_flash_vae_x2_fp32.safetensors) |

Other Tela-supported upscale weights (see [Tela v0.6.1 CLI docs](https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md)):

| Purpose | Expected filename | Folder | Matching and notes |
|---|---|---|---|
| RelayVSR x4 model | `relayvsr_x4_lightx2v_int8_convrot.safetensors` | `model\upscale_models\` | **`__metadata__.config.upscale_factor` must strictly match the requested scale factor** (x4 with x4; x2 weights cannot be run at x4). |
| RelayVSR x4 Flash VAE | `relayvsr_flash_vae_x4_fp32.safetensors` (or `bf16`/`fp16`) | `model\vae\` | Paired with RelayVSR x4. |
| SeedVR2 3B model | `seedvr2_3b_int8_convrot.safetensors` | `model\upscale_models\` | Pair with the SeedVR2 EMA VAE; cannot be mixed with RelayVSR. |
| SeedVR2 7B Sharp model | `seedvr2_7b_sharp_fp16.safetensors` | `model\upscale_models\` | Converted to INT8 online by default (optional BF16); pair with the SeedVR2 EMA VAE. |
| SeedVR2 EMA VAE | `seedvr2_ema_vae_fp16.safetensors` (or `_bf16`) | `model\vae\` | Used with SeedVR2 3B / 7B Sharp. |

> Note: While the main engine is running, upscaling defaults to **HTTP standalone mode** (no engine stop needed; resolves bare filenames from model roots). When stopped, it runs in CLI exclusive mode. Remote `hf://` / `https://` URLs require CLI exclusive mode or local cached files.

### H3 Latent Upscaling (5 Modes and TaoMate-RefVSR 2K)

Place weights in `model\latent_upscale_models\`. Supports official 3D-Conv (`minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors`) and **TaoMate-RefVSR 2K** (auto-detected via `spatial_residual.*` tensor keys; filename does not need `latent_upscaler`). All 5 modes are supported: `split` (`S1+S2`, incompatible with windowing), `refine` (compatible with windowing), `upscale_only` (no second pass, incompatible with DWD), `same_size` (no weight file needed, `none:denoise=...`), and `refvsr` (TaoMate 2K, steps `1` or `2` only, `S1+S2` forbidden).

## H3 Ecosystem Extensions (ControlNet-Union / RefMod / Dials)

| Extension | Folder | Notes and constraints |
|---|---|---|
| ControlNet-Union v2.0 | `model\model_patches\` (`minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors`) | Pruned INT8/BF16 H3 audio-video checkpoints only (not H3-Image / Ideogram). **Tela does not run pose/depth/canny preprocessing** — supply preprocessed control media. Incompatible with `step-cache`/`ref-cache`/`window-frames`/`pcrg`/`canvas`/`dub`/`slg`/`spectral`/`:ref`/two-stage latent upscaling. |
| RefMod (pre-encoded ref packs) | `model\refmods\` | Can be baked inside the plugin via `tela refmod` without loading the main DiT; supports `strength` (0–1) and `copies` (1–10). Visual RefMods can replace reference images in Viggle Swap. |
| Dials (steering vectors) | `model\dials\` or `model\loras\dials\` | Training-free steering vectors; stackable with `:hold` orthogonalization. H3 audio-video models only (not H3-Image or Ideogram 4.6). |

> Candidate scanning automatically covers `TELA_MODELS`, `COMFYUI_MODELS`, and the local HuggingFace Hub cache (`HF_HUB_CACHE` / `HF_HOME` / `~/.cache/huggingface/hub`; set `off` to disable). Model slots also accept `hf://`, `https://huggingface.co/...`, and `https://civitai.com/...` URLs (downloaded once at engine startup and cached; HTTP requests never download). The plugin inspects safetensors header tensor shapes/dtypes to recognize renamed checkpoints, text encoders, and Flux.2 VAEs so renaming cannot bypass hard validation.

## Optional: LoRA and DWD adapter

You can skip downloading these for your first successful run.

Usage rules (enforced by the plugin before save and engine startup):

- LoRA strengths preserve `0` (temporarily disabled) and negative values. Apply modes are `fold` (non-pre-quantized INT8/BF16 checkpoints only) and `branch` (all precisions). Pre-quantized INT4/W4A8/W4A4/NVFP4 checkpoints cannot use `fold`; LoHa / DoRA / `.diff` cannot use `branch` (LoKr can) and must use `fold` or be baked first with `tela quantize --lora`.
- `:ref` is the reference-row channel for H3 audio-video models (not Ideogram or H3-Image); at most one per version, standard LoRA only. Setting `ref-tokens=codec` requires a `:ref` LoRA with strength `>0`.
- pi-H3 1.5 DWD requires an INT8 / BF16 pruned (`adaln_t_table`) FL2VA main model with an audio branch (INT4/W4A8/W4A4/NVFP4 pre-quantized checkpoints are unsupported), uses a DWD Adapter, and **does not** use a Video VAE. Steps are limited to 2 / 4 / 8 and only set the `piflow` schedule — they **do not rename the adapter file** (fixed `piflow`, `cfg=1.0`, `shift=12/3`; no `window-frames` or `cfg>1`).

Downloads:

- First/Last frame / Long video 6-step LoRA: `Comfy-Org/MiniMax-H3` → `loras/pika_h3_flex_fl2va_v1_bf16.safetensors` ([Mirror](https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/loras/pika_h3_flex_fl2va_v1_bf16.safetensors) / [Hugging Face](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/loras/pika_h3_flex_fl2va_v1_bf16.safetensors))
- Reference 6-step LoRA: `Comfy-Org/MiniMax-H3` → `loras/pika_h3_flex_ref2va_v1_bf16.safetensors` ([Mirror](https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/loras/pika_h3_flex_ref2va_v1_bf16.safetensors) / [Hugging Face](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/loras/pika_h3_flex_ref2va_v1_bf16.safetensors))
- Pi-H3 1.5 DWD adapter (needed when the First/Last frame configuration selects the DWD type): `Lakonik/pi-H3` → `pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors` or `pi_h3_1_5_2step_dwd_adapter_int8_convrot.safetensors` ([4-step Mirror](https://hf-mirror.com/Lakonik/pi-H3/resolve/main/pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors) / [4-step Hugging Face](https://huggingface.co/Lakonik/pi-H3/resolve/main/pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors); [2-step Mirror](https://hf-mirror.com/Lakonik/pi-H3/resolve/main/pi_h3_1_5_2step_dwd_adapter_int8_convrot.safetensors) / [2-step Hugging Face](https://huggingface.co/Lakonik/pi-H3/resolve/main/pi_h3_1_5_2step_dwd_adapter_int8_convrot.safetensors))
- CodecOPSD ref-row LoRA (dedicated to `:ref`): `HikariDawn/CodecOPSD-H3-Ref2VA` → `codecopsd_minimax_h3_ref2va.safetensors` (~2.44 GiB; **choose the original V1.0 file** `codecopsd_minimax_h3_ref2va.safetensors`, not v1.5 in the same repo — v1.5 requires a loader supporting `lora_rows=all`, whereas Tela's `:ref` uses the original reference-row loader) ([Mirror](https://hf-mirror.com/HikariDawn/CodecOPSD-H3-Ref2VA/resolve/main/codecopsd_minimax_h3_ref2va.safetensors) / [Hugging Face](https://huggingface.co/HikariDawn/CodecOPSD-H3-Ref2VA/resolve/main/codecopsd_minimax_h3_ref2va.safetensors)). Place it in `model\loras\` (or ComfyUI `models\loras\`), set the version's LoRA apply mode to `:ref`, and set `ref-tokens=codec` in parameters.
- **AnyFlow 2.0 4-step basis-head LoRA** (in `model\loras\`, keep variants separated; see [Tela v0.6.1 CLI docs](https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md)):
  - T2VA / FL2VA variant: `anyflow2_h3_t2va_33b_4step_bf16.safetensors` (pair with FL2VA main model)
  - Ref2VA variant: `anyflow2_h3_ref2va_33b_4step_bf16.safetensors` (pair with Ref2VA main model)
  - Upstream `.pt` checkpoints **must be converted to `.safetensors` with Tela's `scripts/convert_anyflow2.py`** before configuring. Only one basis LoRA is allowed; it cannot be stacked with Pika / DWD / PDD heads or another basis LoRA. INT4/NVFP4 main models require `:branch`.
- **LightX2V 8-step Turbo LoRA** (in `model\loras\`, First/Last frame `lightx2v` kind): `minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors` (uses fixed official `euler`, `shift=6/3`, and 9-point knots; INT4/NVFP4 main models require `:branch`).
- **pi-H3 1.5 LoRA overlay** (in `model\loras\`, First/Last frame `pih3` kind): `pi_h3_1_5_4step_adapter/diffusion_pytorch_model.safetensors` (**keep the parent folder name** for recognition; unlike the DWD adapter, when overlay tensors are detected Tela **forces `:fold`** and **keeps the Video VAE**; still requires an INT8 / BF16 pruned FL2VA main model and 2 / 4 / 8 steps).

## Quick usage reference

1. First choose a VRAM tier and download the corresponding set of main model, text encoder, and VAE; when you need a particular feature, download its dedicated main model as well.
2. Put the files in the suggested directories above; they can also stay in their original ComfyUI directories. **Do not rename the files.**
3. Select the files one by one in the model version configuration beside the feature tab. **Do not select an H3-Image main model as Ref2VA, or a Ref2VA model as H3-Image.**
4. If downloads are slow, use the "Mirror" links in the tables; when using the `hf` command, you can also set `$env:HF_ENDPOINT = "https://hf-mirror.com"` first.
5. When using tela's native commands, see the [Tela v0.6.1 CLI documentation](https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md) for the model list source.
