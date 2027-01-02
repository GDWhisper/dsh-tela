# Install and Quick Start (Creative Studio)

> English | [中文](../INSTALL.md)

Creative Studio integrates the local [tela](https://github.com/sfumato-ai/tela) (the local video and image generation engine for MiniMax-H3 / H3-Image) into DSH.
Once installed, you can install the engine, configure models, generate videos and images, upscale, and save and manage finished clips and images with a few mouse clicks in the panel, without typing commands.

The complete model download links are listed separately in [MODELS.md](MODELS.md); the panel top bar also has a **Model downloads** button next to "Documentation".

> About the name: the display name in the interface is **Creative Studio**, and the npm package is `dsh-studio`. The panel ID, API routes, configuration file names, and draft keys use `dsh-studio-workbench` / `studio-workbench` (renamed from `dsh-tela-workbench` / `tela-workbench`); do not modify these internal identifiers casually, or you may lose configurations or drafts.
>
> To install the plugin: run `dsh plugin add dsh-studio` once published to npm; the GitHub repository is currently `GDWhisper/dsh-tela`, so you can also install via `dsh plugin add github:GDWhisper/dsh-tela` or a GitHub Release package; for version changes, see [CHANGELOG.md](../../CHANGELOG.md).

**Open the panel**:

- Click the "Creative Studio" icon in the left sidebar → opens the full panel in the main area
- Click the "Creative Studio" button at the top of the chat → opens the same workbench in the right sidebar (you can watch the conversation and generate at the same time)
- The guide page in the right sidebar also has a "Creative Studio" card; after you close the tab, you can reopen it
- The `English / 中文` button in the top bar switches the plugin interface language (it only affects the plugin panel and does not change DSH language settings); your choice is remembered automatically

---

## Step 1: Install tela and ffmpeg

Open Creative Studio, click **"Download and install in one click"** in the engine area, and choose an installation folder (**required**; drive D is recommended, for example `D:\Tela`).

The plugin will:

1. Download the latest tela zip (mirrors first, GitHub as fallback; 24 parallel chunks with automatic retries for stalled chunks, plus resumable downloads), staging chunks in the `tela-install` folder next to the installation folder and verifying against the GitHub API SHA-256 digest before extraction. On interruption, failure, or cancellation, unfinished chunks are kept for resume (valid for **24 hours** from first download of the same release asset; retries and mirror fallbacks continue from already-downloaded bytes). **Downloaded archives are never cached long-term**: both the tela zip and ffmpeg archives are deleted automatically as soon as installation exits (success, failure, or cancel), and a background sweep every 10 minutes removes expired chunks, leftover archives, and crashed extraction directories.
2. Extract it into the selected folder (`<installation folder>\bin\tela.exe`)
3. Automatically download `ffmpeg.exe` and `ffprobe.exe` to `<installation folder>\bin`

> tela release packages do not include ffmpeg/ffprobe, so the plugin installs them automatically. You can also manually select an existing `tela.exe` in "Engine settings".
>
> The installer tries the third-party mirrors `gh-proxy.com` and `ghproxy.net` first and falls back to the official GitHub asset; every archive must still pass the SHA-256 verification returned by the GitHub API before extraction. You can cancel during both the tela download and the automatic ffmpeg install.
>
> Currently tested with tela 0.6.1.
>
> GPU requirement: NVIDIA RTX 30 / 40 / 50 series (20 series and older are not supported).
>
> After installation, models, inputs, outputs, caches, and logs are all stored under the installation folder you chose; no large caches are created in the C: drive user directory.

---

## Step 2: Download models

See **[MODELS.md](MODELS.md)** for the complete file list: grouped by feature, with two direct links for each file:

- **Mirror link**: `hf-mirror.com` (Hugging Face mirror)
- **Hugging Face link**: `huggingface.co`

The **Model downloads** button next to "Documentation" in the panel top bar opens the same list. Model files are not distributed with the plugin or the repository.

### Choose a set first

| GPU / VRAM | Recommended tier | Notes |
|---|---|---|
| RTX 30 / 40 / 50, around 24 GB | INT8 | Best image quality; main model about 21 GB, text encoder 27.14 GB |
| RTX 30 / 40 / 50, 16 GB or lower | INT4 (W4A8) | Lower VRAM use; main model about 11.8 GB, text encoder 14.73 GB |
| RTX 50-series Blackwell / RTX PRO 6000 / GB10 | NVFP4 | Only the NVFP4 main models calibrated by Sfumato for Tela can be used; RTX 30/40 cannot run them |

Within a set, the main model and text encoder must match:

- INT8 main model + `qwen3vl_32b_minimax_h3_int8_convrot.safetensors`
- INT4 main model + `qwen3vl_32b_minimax_h3_int4.safetensors`
- NVFP4 main model + `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` (Blackwell only)
- The Video/Audio VAE and Image VAE are shared across all three sets; LoRA is optional.
- Small text encoders (Qwen3-VL 2B / 4B / 8B) can be used on non-Ideogram H3 features when paired with a matching **Plato Key** (`model\plato_keys\`). In `quantText`, `w4a16` repacks an INT8/BF16 encoder online at load time, while both `int4` and `w4a8` expect pre-baked W4A8 INT4 encoder files.

### Models needed for each feature

| Feature | Main model | Other required files |
|---|---|---|
| First/Last frame / Long video | FL2VA (or FastH3 Omni / AnyFlow 2.0 / LightX2V 8-step / pi-H3 1.5 LoRA overlay) | Qwen3-VL 32B text encoder (or 2B/4B/8B + Plato Key), Video VAE, Audio VAE; optional FL2VA / acceleration LoRA |
| Reference | Ref2VA (or FastH3 Omni / AnyFlow 2.0) | Text encoder (32B, or 2B/4B/8B + Plato Key), Video VAE, Audio VAE; optional Ref2VA / acceleration LoRA |
| Redraw | Ref2VA | Text encoder, Image VAE (2D), Video VAE (to encode the base image) |
| Text to image | H3-Image (or Ideogram 4.6 / Ref2VA still) | H3-Image: text encoder, Image VAE (optional / `auto`, falls back to Video VAE); Ref2VA still: text encoder, Video VAE (Image VAE optional); Ideogram 4.6: 8B text encoder, Flux.2 VAE |
| Image edit | H3-Image (or Ideogram 4.6 / Ref2VA still) | Non-Ideogram: text encoder, Image VAE (2D), Video VAE (required, encodes reference media); Ideogram 4.6: 8B text encoder, Flux.2 VAE (no Video VAE needed) |
| Person replacement | Viggle Remake Swap | Text encoder, Video VAE, Audio VAE |
| Scene replacement | Viggle Remake Edit | Text encoder, Video VAE, Audio VAE |
| Upscale | RelayVSR 2x/4x or SeedVR2 3B/7B Sharp | VAE matching the selected upscaler (RelayVSR scale must match the weight metadata; SeedVR2 uses the EMA VAE) |

### ⚠ Special notes on image generation (H3-Image)

**Ordinary ComfyUI / Comfy-Org NVFP4 H3-Image main models cannot be used with Tela.** For example, `diffusion_models/minimax_h3_image_pruned_nvfp4.safetensors` in `Comfy-Org/MiniMax-H3-Image`, as well as the various community ComfyUI NVFP4 image-generation weights, cannot be entered in Tela's H3-Image main model slot.

Use the Tela-supported versions listed in [MODELS.md](MODELS.md):

- the INT8 convrot main model from `Comfy-Org/MiniMax-H3-Image`;
- `minimax-h3-image-int4.safetensors` from `sfumato-ai/MiniMax-H3-INT4`;
- `minimax-h3-image-nvfp4.safetensors` from `sfumato-ai/MiniMax-H3-NVFP4` (Blackwell only).

Text to image and Image edit are two independent model configuration pages, and both need a Qwen3-VL 32B text encoder and a 2D image VAE (recommended: `ostris_h3_image_vae_fp16.safetensors`; official fallback: `minimax_h3_image_vae_fp16.safetensors`); LoRA can be set separately on each page. **Image edit / image editing also needs an H3 video VAE encoder** (the Image VAE cannot replace it). The Image edit version has an optional "Video VAE" field; select `minimax_h3_video_vae_int8_convrot.safetensors` or the fp16 version. Text-only Text to image does not need it. Redraw uses a Ref2VA main model + Image VAE; do not select H3-Image for it.

If an older version used a combined image configuration, upgrading splits it automatically once: the original image version is kept for "Text to image", while "Image edit" receives a copy of the base model files, parameters, and the video VAE selected in the old version (if any); LoRAs are not copied, and there is no "Copy configuration from Text to image" button.

### Where to put files

The default model directory is **`<tela installation folder>\model`** (for example, `D:\Tela\model`), and the plugin automatically creates subfolders such as `vae`, `text_encoders`, and `upscale_models`. The table below lists suggested locations. When you open "Edit model configuration", the top of the page automatically scans the Tela model directory; you can also click "Add ComfyUI directory" to choose ComfyUI's `models` folder, then click "Rescan". Scan results are candidates only; every feature version can still use an absolute path in any location, and compatible files already in ComfyUI can be reused directly.

| Type | Suggested location |
|---|---|
| Main model (FL2VA / Ref2VA / FastH3 Omni / H3-Image / Viggle) | `model\diffusion_models\` |
| Text encoder | `model\text_encoders\` |
| Plato Key (for H3 2B/4B/8B small encoders) | `model\plato_keys\` |
| Video / Audio / Image / Upscale VAE | `model\vae\` |
| Optional LoRA, AnyFlow 2.0, LightX2V 8-step, pi-H3 overlay, DWD adapter | `model\loras\` |
| Upscale model (RelayVSR / SeedVR2) | `model\upscale_models\` |

**Do not rename the files.** Both the plugin and Tela determine the model role and quantization type from the file names.

### Repository entry points (direct file links in MODELS.md)

| Model repository | Mirror (HF mirror) | Hugging Face |
|---|---|---|
| Comfy-Org/MiniMax-H3 (INT8 video, text encoder, VAE, LoRA) | [Mirror](https://hf-mirror.com/Comfy-Org/MiniMax-H3) | [Hugging Face](https://huggingface.co/Comfy-Org/MiniMax-H3) |
| Comfy-Org/MiniMax-H3-Image (H3-Image INT8, fallback image VAE) | [Mirror](https://hf-mirror.com/Comfy-Org/MiniMax-H3-Image) | [Hugging Face](https://huggingface.co/Comfy-Org/MiniMax-H3-Image) |
| sfumato-ai/MiniMax-H3-INT4 (INT4 video/image generation, INT4 text encoder) | [Mirror](https://hf-mirror.com/sfumato-ai/MiniMax-H3-INT4) | [Hugging Face](https://huggingface.co/sfumato-ai/MiniMax-H3-INT4) |
| sfumato-ai/MiniMax-H3-NVFP4 (NVFP4 video/image generation, Blackwell only) | [Mirror](https://hf-mirror.com/sfumato-ai/MiniMax-H3-NVFP4) | [Hugging Face](https://huggingface.co/sfumato-ai/MiniMax-H3-NVFP4) |
| ostris/ostris_h3_image_vae (recommended image VAE) | [Mirror](https://hf-mirror.com/ostris/ostris_h3_image_vae) | [Hugging Face](https://huggingface.co/ostris/ostris_h3_image_vae) |
| Viggle/Viggle-Remake (Person replacement / Scene replacement) | [Mirror](https://hf-mirror.com/Viggle/Viggle-Remake) | [Hugging Face](https://huggingface.co/Viggle/Viggle-Remake) |
| Comfy-Org/RelayVSR (Upscale) | [Mirror](https://hf-mirror.com/Comfy-Org/RelayVSR) | [Hugging Face](https://huggingface.co/Comfy-Org/RelayVSR) |

When downloading from the command line, you can set the mirror first:

```powershell
$env:HF_ENDPOINT = "https://hf-mirror.com"
```

---

## Step 3: Configure a model version for each feature

The main interface includes tabs such as "First/Last frame / Reference / Text to image / Image edit / Redraw / Long video / Person replacement / Scene replacement / Upscale / Image library / Video library / Engine logs". In any of the features "First/Last frame / Reference / Text to image / Image edit / Redraw / Person replacement / Scene replacement / Upscale":

1. Click the model version to the right of the current tab (for example, **First/Last frame | Pika H3**) to open the version dropdown, or click **"Modify configuration"** on the right side of the tab bar. A fresh installation has no model versions yet; click "＋ Add version" first to create the first version
2. The configuration window is organized into three levels:
   - **Level 1: Feature** — First/Last frame / Reference / Text to image / Image edit / Redraw / Person replacement / Scene replacement / Upscale; Long video shares the First/Last frame versions
   - **Level 2: Model version** — for example, `Pika H3`, `Pi H3`, and `＋ Add model version`. You enter the new version name yourself; technical names are no longer generated automatically
   - **Level 3: Files and parameters** — version name, model type, model files, LoRA, and sampling parameters
3. Each model file has a path input, a "Choose file" button, and a candidate dropdown; you can paste an absolute path directly, click the button to choose a file, or select from the scanned candidates. The plugin scans the Tela / ComfyUI model directories listed at the top, but scanning only provides candidates and does not save automatically.
4. The version type for the First/Last frame feature is "Standard" or "Pi H3 (DWD)". DWD versions do not use a Video VAE but need a DWD Adapter; Standard versions use the Video / Audio VAE. Text to image and Image edit each use an H3-Image main model + text encoder + Image VAE; the Image edit version adds a "Video VAE" encoder, and LoRA is set separately for each page. Redraw uses a Ref2VA main model + text encoder + Image VAE + "Video VAE"; **do not mix them up**
5. Click "Save and check". Before saving, checks are run first: if they pass, the configuration is saved and the window closes automatically; a new version that passes the checks is automatically set as the current version. If problems are found, a dialog appears and you can choose "Back to edit" or "Save as draft and close"; if you are modifying the version currently in use, there is an extra warning before saving. For an existing version, to make it current after saving, switch to it in the version dropdown beside the tab, or reopen its configuration and click "Set as active"

The engine uses the version currently selected for each feature. **You do not need to start the engine manually first**: generation jobs, Long video, and the manual "Start current feature engine" action all use the current feature's version and start or restart the engine automatically when needed.

"Engine settings" now keeps only **tela.exe**. Model directory scanning runs at the top of the "Edit model configuration" page: the Tela model directory and local HuggingFace Hub cache (`HF_HUB_CACHE`/`HF_HOME`, set `off` to disable) are included automatically, and a ComfyUI model directory can be added manually; model slots also accept remote `hf://`, `https://huggingface.co/...`, or `https://civitai.com/...` URLs (downloaded once at engine startup and cached; HTTP requests never download). Global `extraArgs` are cross-checked against version presets.

---

## Step 4: Generate

Just submit from the feature. If the engine is not running, the feature version differs from the engine's current version, or model content has changed, the plugin automatically starts / switches and restarts the engine (about 30 seconds). Switching is blocked while a job is running.

The **"Prompt style" button** beside AI expand selects the prompt style used by the current feature; "Manage prompt styles…" at the bottom of the menu lists styles by feature, where you can create, copy, and delete styles and open a style for detailed editing. Standard H3 follows the official video skill `h3-prompt-writing`; the standard style does not preload extra optional requirements. For every video mode, expanded prompt prose is fixed to English (quoted narration, dialogue, signage, and on-screen text stay verbatim in their original language); custom styles can add their own requirements and adjust content, style, and shot preferences, but cannot change the prose language. H3 fields, structure, labels, and original-text preservation rules are fixed; skill requirements in custom styles can be pasted into "Extra requirements". "Format prompt" does not apply these styles.

- **First/Last frame**: Enter a prompt; provide a first/last frame or text only (with optional extra refs); supports ControlNet-Union v2 (requires preprocessed control media), RefMod, Dials, video inpainting (`canvas` + `mask` + `denoise` + `facefix`), `dub` audio replacement, and `extend` continuation; active jobs support immediate Cancel and live preview frames (enable `previewMode` in Engine Settings), and finished clips offer one-click `remix`
- **Reference**: Add up to 16 reference images, 16 videos, and 16 standalone audio tracks (with `size`/`window`/`prompt_only` modifiers and `pins` precheck), `forced:START-END` audio window lock, ControlNet-Union v2, RefMod (with in-app baking), and Dials
- **Text to image / Image edit**: Two independent model configuration pages, supporting H3-Image, Ref2VA still, and Ideogram 4.6; **you must use a Tela-supported H3-Image model; ordinary ComfyUI NVFP4 image-generation weights cannot be used**
- **Redraw**: Use a Ref2VA main model + Image VAE to redraw a base image; image editing needs a "Video VAE" to encode the base image; it uses a different main model from Text to image / Image edit
- **Long video**: Supports three execution modes — concat (default AI dynamic planning for 2–12 clips of 5–362 `17n+5` frames or manual storyboard, FL2VA only), native `windowed` streaming (FL2VA/Ref2VA, constant VRAM with `window-frames`/`overlap`/`blend`/`rope`), and native `shots` storyboards (up to 64 shots with `chain` carry-over on one warm engine)
- **Person replacement / Scene replacement**: Person replacement uses a guide video + 1–4 reference images (or visual RefMod; no fixed pairing) + a prompt, with pinned frames optional; Scene replacement uses a source video + target frames + a prompt, and target frames should be pinned to the source frame number they were taken from when there are cuts or when composition must be locked; when frames are not pinned, reference images are appearance references only. Reference slots support dragging, pasting, uploading/replacing, zooming, and clearing; results appear as a job list
- **Upscale**: Select a video/image from the library or local disk → pick version, scale, quantization, and modifiers → start (defaults to **HTTP standalone upscale** without stopping the main engine while running, or **CLI exclusive mode** when stopped; mode can also be chosen manually)
- **Video library**: Play, open folder, delete, and merge selected clips; each row offers "Continue from last frame" and "Continue reference" to connect the last frame to a new shot

For audio: First/Last frame and Long video offer "Generate audio / No audio" (generate by default); Reference defaults to "Auto (by source)" and supports keeping guide audio, `forced:START-END` partial audio window lock, generate, or none; video jobs also support `dub` video-to-audio replacement; Person replacement / Scene replacement always keep the guide video's original audio.

The top hardware status row also has a "DSH local image generation/editing" switch. When it is on, DSH conversations provide `studio_generate_image` (using the current version of Text to image) and/or `studio_edit_image` (using the current version of Image edit) based on availability; Text to image and Image edit are checked independently—passing at least one enables that tool with a dismissible soft notice in the workbench for the other page, and the switch stays off only when neither passes.

By default, completed jobs are saved automatically to `<installation folder>\output`; videos appear in the video library and images appear in the image library (files are in `output\image`).

---

## How the three types of users get started

### 1. New users

```
Creative Studio → Download and install in one click (choose a folder such as D:\Tela)
→ Follow Step 2 to download models and put them in D:\Tela\model
→ Beside the First/Last frame tab, click the version or click "Modify configuration", select the model files, and save
→ Submit your first video directly (the engine starts automatically)
```

### 2. ComfyUI users

1. Open the version dropdown beside the tab or "Modify configuration", and directly enter / select the model file paths in ComfyUI
2. The main model, LoRA, text encoder, and VAE can all stay in their original ComfyUI directories without copying; VAEs can be selected directly from nested subdirectories
3. The file picker starts near the directory of the current path, making it convenient to select files from the same model folder one after another
4. Save and check (closes automatically after the checks pass); the engine starts or switches automatically when generating
5. **Reuse only weights supported by Tela**: ordinary Comfy-Org / ComfyUI NVFP4 H3-Image main models cannot be used with Tela; see the image-generation notes in [MODELS.md](MODELS.md)

### 3. Existing tela users

1. In the `tela.exe` field of "Engine settings", select your existing `tela.exe`
2. After upgrading and reloading the plugin, the first use of the new version automatically migrates old presets into model versions for each feature and backs up the old configuration as `studio-workbench.v1-backup-*.json`
3. Migrated versions carry a "Needs confirmation" mark; open "Modify configuration" for each feature, verify the files, and check the migration confirmation before using them
4. The same feature can store multiple versions (for example, `Pika H3` and `Pi H3`), switched in the dropdown beside the tab; old fixed preset files are not overwritten
5. Old combined image configurations are additionally split automatically into two version pages, "Text to image" and "Image edit"; the original image version is kept for Text to image, while Image edit receives a copy of the base files and the old Video VAE (if any); LoRAs are not copied

---

## Directory check

Using `D:\Tela` as an example (use the folder you actually chose):

```
D:\Tela\
├── bin\
│   ├── tela.exe
│   ├── ffmpeg.exe
│   └── ffprobe.exe
├── model\
│   ├── diffusion_models\
│   ├── text_encoders\
│   ├── vae\
│   ├── loras\
│   └── upscale_models\
├── presets\
│   ├── dsh-fl2va.txt
│   ├── dsh-ref2va.txt
│   ├── dsh-viggle-swap.txt
│   └── dsh-viggle-edit.txt
├── output\          ← finished clips
├── input\           ← uploaded assets, extracted frames, last frames
├── cache\           ← tela cache (text_encoders/prompts/spill)
├── spill\
├── library.json
└── studio-workbench.log
```

VAEs can be placed in any directory (including ComfyUI's nested `vae` subdirectories); simply select or enter the file path in the feature version configuration.

---

## Command-line batch download (optional)

```powershell
$root = "D:\Tela\model"
mkdir "$root\diffusion_models", "$root\text_encoders", "$root\vae", "$root\loras" -Force

# Video INT8 (First/Last frame + Reference share the text encoder and VAEs)
hf download Comfy-Org/MiniMax-H3 `
  diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors `
  diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors `
  text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors `
  vae/minimax_h3_video_vae_int8_convrot.safetensors `
  vae/minimax_h3_audio_vae_fp32.safetensors `
  loras/pika_h3_flex_fl2va_v1_bf16.safetensors `
  loras/pika_h3_flex_ref2va_v1_bf16.safetensors `
  --local-dir "$root"

# H3-Image generation INT8 main model + recommended 2D Image VAE
hf download Comfy-Org/MiniMax-H3-Image `
  diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors `
  --local-dir "$root"
hf download ostris/ostris_h3_image_vae `
  ostris_h3_image_vae_fp16.safetensors `
  --local-dir "$root\vae"
```

If the `hf` command is not installed: `pip install -U "huggingface_hub[cli]"`. This only demonstrates INT8 video and H3-Image; for INT4, NVFP4, Reference, Person replacement/Scene replacement, Upscale, and direct file links, see [MODELS.md](MODELS.md).

---

## Frequently asked questions

| Issue | Solution |
|---|---|
| Cannot find tela / buttons are grayed out | Run the one-click install first, or select `tela.exe` in "Engine settings" |
| Missing ffmpeg / playback shows no duration | Click the automatic ffmpeg install in the engine area, or download it manually from https://www.gyan.dev/ffmpeg/builds/ and place it in `<installation folder>\bin` |
| Missing text encoder | In the corresponding feature version, click "Modify configuration" and select the text encoder file (default Qwen3-VL 32B; non-Ideogram H3 features using 2B/4B/8B encoders require a matching Plato Key) |
| Missing VAE | In the corresponding feature version, click "Modify configuration" and select the VAE file directly; no flat copying is needed |
| Image generation error / model fails to load | If you are using an ordinary ComfyUI NVFP4 H3-Image main model, Tela does not support it; switch to a Tela-supported version listed in [MODELS.md](MODELS.md) (INT8 / INT4 / NVFP4) |
| NVFP4 fails to start | NVFP4 is supported only on Blackwell (RTX 50 series / RTX PRO 6000 / GB10); on RTX 30/40, use INT8 or INT4 and make sure the main model and text encoder match |
| Engine starts slowly | Loading weights for the first time takes 30–120 seconds; check "Engine logs" to confirm progress |
| Long video reports that the engine is not running | Long video reuses the version currently selected for the First/Last frame feature; just click start and the plugin starts / switches the engine automatically |
| Cannot start after legacy configuration migration | Open "Modify configuration" for the feature, verify the files, check the migration confirmation, save, and try again |
| Image edit reports `video VAE encoder not found` | Non-Ideogram Image edit and Redraw now strictly require a Video VAE, and the plugin's preflight flags a missing Video VAE before save or submission. Open "Modify configuration" for the feature, pick an H3 Video VAE in the version, and save (the Image VAE cannot substitute; Ideogram 4.6 does not need one) |
| Video reports `video VAE decoder not found` | Update the plugin; make sure the version for the corresponding video feature has a valid Video VAE selected. The plugin now passes the same file to Tela as both encoder and decoder |
| `local file paths are not allowed over HTTP for 'audio'` | This is a change in how Tela 0.5.22+ handles the multipart `audio` field; after updating the plugin, video jobs pass the audio mode through `options` |
| The DSH local image generation/editing switch cannot be turned on | At least one of Text to image or Image edit must have a current version that passes validation; open "Modify configuration" on the corresponding page to view the specific error |
| Changes to the engine/model do not take effect | Select or save the version in the feature; it switches automatically before generation, or you can click "Switch and restart" in the summary |
| You want to clear what you entered | "Clear draft…" in the top bar clears the feature forms, Person replacement results, and completed/failed upscale task records; running or queued Person replacement jobs stay, while configurations and generated files are untouched |
| You want to free space on the C: drive | Models, caches, and outputs are already under the installation folder; if `C:\Users\<you>\.cache\tela` was left over from earlier, you can delete it yourself |

See [MODELS.md](MODELS.md) for the complete model links; see `DETAIL.md` for more implementation details and `AGENT.md` for the troubleshooting manual. The panel top bar also provides "Documentation", "Model downloads", and "Credits" for documentation, download addresses, and project links.
