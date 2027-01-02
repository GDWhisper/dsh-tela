# Configuration and troubleshooting manual for AI (Creative Studio)

> English | [中文](../AGENT.md)

The reader is an **agent acting on behalf of the user**. Only verifiable facts, commands, and decision criteria are written here.
For human-oriented steps, see `INSTALL.md`; for model download links, see `MODELS.md`; for the panel API and implementation, see `DETAIL.md`.

The UI display name is **Creative Studio**; the npm package name and client module ID are `dsh-creative-studio`. The panel ID, right-side tab ID, API route, profile configuration filename, and draft localStorage key use `dsh-studio-workbench` / `studio-workbench` (renamed from `dsh-tela-workbench` / `tela-workbench`); do not change these internal identifiers casually, or profile configuration or draft data will be lost.

The UI uniformly calls model configuration pages "features"; internal code, configuration fields, and API parameters still use `page` / `pageId`.

---

## 1. What this plugin does

Brings local `tela` (the C++/CUDA inference engine for MiniMax-H3 / H3-Image) into DSH:
install/detect the engine, manage model versions per feature (explicit absolute paths + LoRA + parameters), start the engine, submit First/Last frame / Reference / Long video / Text to image / Image edit / Redraw / Person replacement / Scene replacement / Upscale jobs, save finished clips and images, and manage the Video library and Image library.

UI entry points: the "Creative Studio" icon in the left sidebar opens the main panel; the "Creative Studio" button at the top of the conversation opens the same workbench in the right sidebar through `sidebarRight.openTab('studio-workbench')`. Registering the right-side tab type depends on the client plugin injecting `sidebarRightTabs` and `sidebarRight` (see "UI entry points and the right sidebar" in `DETAIL.md`).

The UI supports switching between Chinese and English: the top bar button toggles between `English` / `中文` and affects only the plugin panel, not DSH's language setting (do not call `locale.setLocale`); the left sidebar label is supplied by `brandTitle` (evaluated at host registration, so toggling the panel language does not force-refresh the host sidebar). The language choice is stored in `localStorage['studio-workbench.lang.v1']`, and the English copy dictionary is embedded in `client.js` as `EN_DICT`; Chinese errors/status returned by the Host also go through the same translation pipeline (exact match + dynamic rules + fragment fallback), while filenames and paths are protected from rewriting.

In the English UI, new jobs' default filenames use English prefixes (`first-last-frame-`, `reference-`, `person-replacement-`, `scene-replacement-`, `long-video-`, `last-frame-`), while the Chinese UI uses `首尾帧-` / `参考图-` / `人物替换-` / `场景替换-` / `长视频-` / `尾帧-`; grouping/identifying jobs by name also recognizes the legacy prefixes `person-swap-` / `scene-change-` / `换人-` / `换场景-`. Relevant requests pass the current `lang` or default `name` to the Host, and the Host also names intermediate frames/merged files according to that language.

**Can already be done automatically**: downloading and installing tela (mirror-first, automatic retries for stalled chunks, resumable chunk parts within 24h, archives deleted right after use and expired chunks/leftovers cleaned by a background sweep), automatically installing ffmpeg/ffprobe, downloading cache directories, extracting the last frame, and merging videos.
**Still requires manual user action**: downloading model weights (the top bar's "Model downloads" and `MODELS.md` provide domestic/international links), and selecting model files for a new version in the feature's "Modify configuration".

Side effects for the user (consent must be obtained first):
- Starting the engine uses VRAM and 10–20 GB of RAM and keeps the GPU fully loaded for several minutes
- One-click installation downloads and writes to the chosen installation folder (an archive of about 500 MB, about 1.5 GB after extraction; ffmpeg is an archive of about 35 MB); both the tela download and the automatic ffmpeg install can be cancelled
- Writes the profile configuration `%DSH_PROFILE_DIR%\studio-workbench.json`
- Deleting finished clips really deletes files from disk
- Long video submits multiple generation jobs serially and may run for a long time

---

## 2. Environment facts

Based on the user-selected **`<tela installation folder>`** (default example `D:\Tela`):

| Item | Value |
|---|---|
| Plugin configuration | `%DSH_PROFILE_DIR%\studio-workbench.json` |
| Engine binary | `<installation folder>\bin\tela.exe` (`STUDIO_WORKBENCH_EXE` overrides) |
| Model directory | `<installation folder>\model` (displays "Not set" when tela is not detected; does not automatically create a C: drive directory) |
| Output / input | `<installation folder>\output` / `<installation folder>\input` |
| Cache | `<installation folder>\cache`; spill is `<installation folder>\cache\spill` |
| Log / index | `<installation folder>\studio-workbench.log` / `library.json` |
| Model version configuration | `%DSH_PROFILE_DIR%\studio-workbench.json` → `schemaVersion: 2`, `pageConfigs` |
| Prompt styles | `%DSH_PROFILE_DIR%\studio-prompt-profiles.json` (the full style array after saving) |
| Legacy fixed presets | `<installation folder>\presets\dsh-{fl2va,ref2va,viggle-swap,viggle-edit}.txt` (migration source only) |
| ffmpeg / ffprobe | `<installation folder>\bin\ffmpeg.exe` / `ffprobe.exe` |
| Service port | `127.0.0.1:8765` (`STUDIO_WORKBENCH_PORT` overrides) |
| Panel API prefix | `/api/studio-workbench` |

The plugin injects the child process environment: `TELA_MODELS=<model directory>`, `COMFYUI_MODELS=<comfyDir>` when a ComfyUI directory is set, `TELA_CACHE=<cache directory>`, and `TELA_SPILL_DIR=<spill directory>`, and prepends `<installation folder>\bin` to `PATH` (tela on Windows finds ffmpeg/ffprobe through PATH; currently tested against 0.6.1).

Without tela, the working directory falls back to `studio-workbench` under the profile; once tela is detected, it automatically switches to the installation folder.

---

## 3. Detection flow

### 3.1 Find tela

Order: `exe` in the profile configuration → the `STUDIO_WORKBENCH_EXE` environment variable → `where tela` (PATH) → common directories (`<installation folder>\bin`, `D:\tela\bin`, `%LOCALAPPDATA%\tela\bin`, `~\tela\bin`, etc.).
Run `tela --version` on the candidates; the first successful one is selected and written back to the configuration; `POST /scan` can trigger this manually.

### 3.2 Model version checks (replacing the old doctor model determination)

Environment detection is only responsible for finding tela / ffmpeg and reading their versions. Model availability is determined by explicit file validation for each feature version (`GET /model-config?page=<id>` or `modelPages` in `/state`):

- Each version must have the required roles (checkpoint, text encoder, video VAE, audio VAE; DWD versions use DWD Adapter instead of video VAE; the Upscale feature uses upscaler + upscalerVae)
- Files must use absolute paths, exist, and have readable safetensors headers
- Clearly wrong roles cannot be bypassed through confirmation; files with unrecognizable roles can be confirmed with a checkbox
- Migrated versions also carry `migrationPending` and require the user to check a confirmation
- Currently tested against tela 0.6.1; below 0.5.20 → parameters may not match, so upgrade first

### 3.3 Verify the service

- `GET /api/studio-workbench/model-config?page=fl` to see the current version, default parameters, and per-version validation
- `GET /api/studio-workbench/state` to see `engine.status`, `engine.session`, `modelPages`, `longFilm`
- `POST /api/studio-workbench/engine/ensure { page: "fl" }`, then wait for `engine.status === "ready"`; failed configuration returns `code: "MODEL_CONFIG_INVALID"`

---

## 4. Model list (exact filenames)

Models can remain in their original directories (including nested ComfyUI directories), but their absolute paths must be explicitly selected in the feature's version configuration. Filenames affect role detection, so renaming them arbitrarily is not recommended; files that cannot be recognized can be confirmed by the user.

For complete domestic (`hf-mirror.com`) / international (`huggingface.co`) direct file links, see `docs/MODELS.md`.

### Main models

| Purpose | File | Size | Source |
|---|---|---|---|
| First/Last frame INT8 | `minimax_h3_fl2va_pruned_int8_convrot.safetensors` | 21 GB | `Comfy-Org/MiniMax-H3` → `diffusion_models/` |
| Reference INT8 (official base version) | `minimax_h3_ref2va_pruned_int8_convrot.safetensors` | 21 GB | `Comfy-Org/MiniMax-H3` → `diffusion_models/` |
| Reference INT8 (Singularity community version, choose either) | `Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors` | 21 GB | `WarmBloodAban/Minimax-h3_Singularity` |
| First/Last frame INT4 | `minimax-h3-fl2va-int4.safetensors` | 11.78 GB | `sfumato-ai/MiniMax-H3-INT4` → `dit/` |
| Reference INT4 | `minimax-h3-ref2va-int4.safetensors` | 11.77 GB | `sfumato-ai/MiniMax-H3-INT4` → `dit/` |
| First/Last frame NVFP4 (Blackwell only) | `minimax-h3-fl2va-nvfp4.safetensors` | 12.83 GB | `sfumato-ai/MiniMax-H3-NVFP4` → `dit/` |
| Reference NVFP4 (Blackwell only) | `minimax-h3-ref2va-nvfp4.safetensors` | 12.83 GB | `sfumato-ai/MiniMax-H3-NVFP4` → `dit/` |
| Text to image/Image edit INT8 (H3-Image) | `minimax_h3_image_pruned_int8_convrot.safetensors` | 21 GB | `Comfy-Org/MiniMax-H3-Image` → `diffusion_models/` |
| Text to image/Image edit INT4 (H3-Image) | `minimax-h3-image-int4.safetensors` | 11.78 GB | `sfumato-ai/MiniMax-H3-INT4` → `dit/` |
| Text to image/Image edit NVFP4 (H3-Image, Blackwell only) | `minimax-h3-image-nvfp4.safetensors` | 12.83 GB | `sfumato-ai/MiniMax-H3-NVFP4` → `dit/` |

### H3-Image compatibility

- H3-Image main models supported by Tela are defined by `docs/MODELS.md` and Tela's official list: INT8 convrot from `Comfy-Org/MiniMax-H3-Image`, INT4/W4A8 from `sfumato-ai/MiniMax-H3-INT4`, and NVFP4 from `sfumato-ai/MiniMax-H3-NVFP4` (Blackwell only).
- **Ordinary ComfyUI / Comfy-Org NVFP4 H3-Image main models (such as `Comfy-Org/MiniMax-H3-Image` → `diffusion_models/minimax_h3_image_pruned_nvfp4.safetensors`, or community ComfyUI NVFP4 image-generation packs) cannot be used with Tela.**
- Tela quantization compatibility cannot be judged by filename role checks alone: the plugin may only confirm the "main model" role, while actual Tela loading still requires matching Tela weights.
- "Redraw" uses the Ref2VA main model + 2D Image VAE; "Text to image" and "Image edit" are now two independent `image` / `imgedit` model configuration pages, both using the H3-Image main model + 2D Image VAE, with LoRA configured separately; an Image edit version can additionally set a Video VAE to encode reference images. The two cannot be mixed with Redraw.

### Viggle Remake main models

| Purpose | File | Source |
|---|---|---|
| Person replacement INT8 (recommended) | `viggle_remake_swap_pruned_int8_convrot.safetensors` | `Viggle/Viggle-Remake` → `int8/` |
| Scene replacement INT8 (recommended) | `viggle_remake_edit_pruned_int8_convrot.safetensors` | `Viggle/Viggle-Remake` → `int8/` |
| Person replacement / Scene replacement INT4 (optional) | `viggle-remake-swap-int4.safetensors` / `viggle-remake-edit-int4.safetensors` | `sfumato-ai/Viggle-Remake-INT4` → `dit/` |
| Person replacement / Scene replacement NVFP4 (optional, Blackwell only) | `viggle-remake-swap-nvfp4.safetensors` / `viggle-remake-edit-nvfp4.safetensors` | `sfumato-ai/Viggle-Remake-NVFP4` → `dit/` |

### Text encoders

| Paired with | File | Size | Source |
|---|---|---|---|
| INT8 main model | `qwen3vl_32b_minimax_h3_int8_convrot.safetensors` | 27.14 GB | `Comfy-Org/MiniMax-H3` → `text_encoders/` |
| INT4 main model | `qwen3vl_32b_minimax_h3_int4.safetensors` | 14.73 GB | `sfumato-ai/MiniMax-H3-INT4` → `text_encoders/` |
| NVFP4 main model (Blackwell only) | `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` | 15.69 GB | `Comfy-Org/MiniMax-H3` → `text_encoders/` |

Each feature version stores its text encoder path separately. H3 features default to Qwen3-VL 32B; non-Ideogram H3 pages also support **Qwen3-VL 2B / 4B / 8B** when paired with a matching `platoKey` (`plato_keys/`, passed at startup via `--plato-key`; Ideogram 4.6 is fixed to 8B and excludes `platoKey`). `quantText` semantics: `w4a16` repacks INT8/BF16 files online, while both `int4` and `w4a8` expect pre-baked W4A8 INT4 encoder files.

### VAE

| Purpose | File | Source |
|---|---|---|
| Video | `minimax_h3_video_vae_int8_convrot.safetensors` | `Comfy-Org/MiniMax-H3` → `vae/` |
| Audio | `minimax_h3_audio_vae_fp32.safetensors` | Same as above |
| Image (needed only for still frames, recommended) | `ostris_h3_image_vae_fp16.safetensors` | `ostris/ostris_h3_image_vae` |
| Image (official fallback, 2D) | `minimax_h3_image_vae_fp16.safetensors` | `Comfy-Org/MiniMax-H3-Image` → `vae/` |

### Upscale weights

- Model weights can be placed in any directory; upscale files can be entered directly as paths or selected from scanned model-directory candidates
- An Upscale version stores the absolute paths of `upscaler` and `upscalerVae` separately; submission validates that their scales match
- RelayVSR's scale is stored in the checkpoint: 2x weights can only be paired with a 2x VAE; RelayVSR or SeedVR2 can be configured for Upscale

### Acceleration LoRA (optional)

| Pipeline | File | Source |
|---|---|---|
| First/Last frame 6-step | `pika_h3_flex_fl2va_v1_bf16.safetensors` | `Comfy-Org/MiniMax-H3` → `loras/` |
| Reference 6-step | `pika_h3_flex_ref2va_v1_bf16.safetensors` | Same as above |
| First/Last frame comfy version | `pika_h3_flex_fl2va_comfy_bf16.safetensors` | `comfy/loras/` in `Pika-Labs/Pika-H3-Flex` |
| Reference comfy version | `pika_h3_flex_ref2va_comfy_bf16.safetensors` | Same as above |

LoRA paths in versions must be absolute. Without LoRA it is the original 25-step version, with the best quality but 3–4× slower.

Pi-H3 1.5 (DWD) also requires a DWD Adapter: `Lakonik/pi-H3` → `pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors` (or the 2-step version); only `kind=dwd` versions need it.

---

## 5. File placement and validation rules

- **Runtime no longer relies on flat directories**: tela's flat VAE auto-discovery limitation does not affect this plugin, because the plugin passes each version's selected `--video-vae`, `--video-vae-decode`, `--audio-vae`, `--text-encoder`, etc. as explicit parameters to `tela serve` (or to `tela render` for Upscale)
- VAEs can be placed in any nested ComfyUI directory; the user only needs to select the corresponding file from the options in the version configuration
- The top of the model configuration page can scan the Tela model directory and, after adding a ComfyUI model directory, "Rescan"; every model file has a candidate dropdown, a "path input + Choose file" button, and also supports pasting an absolute path directly. Scanning does not exclude ordinary NVFP4 H3-Image main models, and the image-generation main model field displays a compatibility warning
- When migrating legacy presets, the finder recursively scans the tela and ComfyUI model roots and selects common files for each feature; files that cannot be found remain in the corresponding version and trigger errors until the user corrects them
- Legacy preset files themselves are not modified; they are migration sources, not runtime configuration
- In Tela 0.5.22+, multipart requests to `/v1/videos` prioritize the form fields `audio` / `audios` as audio reference assets. All of the plugin's video entry points share `submitJob`; the audio mode is sent through the `options` field (such as `audio=generate`) and audio assets are uploaded through `ref`; do not change the audio mode back to the `audio` field

---

## 6. Model version configuration (schema 2)

The configuration lives in `%DSH_PROFILE_DIR%\studio-workbench.json`; each feature has an `activeVersionId` and `versions[]`. Version fields:

```json
{
  "id": "v...",
  "name": "Pika H3",
  "kind": "standard",
  "files": { "checkpoint": "", "textEncoder": "", "videoVae": "", "audioVae": "", "imageVae": "", "dwdAdapter": "", "upscaler": "", "upscalerVae": "" },
  "loras": [{ "path": "", "strength": 1, "apply": "fold" }],
  "params": { "sampler": "euler", "steps": "", "cfg": "", "knots": "", "shift": "", "spark": "on" },
  "confirmations": {},
  "migrationPending": false
}
```

Related APIs:

- `GET /model-config?page=<fl|ref|image|imgedit|repaint|remake|scene|upscale>`: returns versions, default parameters, per-version validation, scan candidates (`candidates`), and scan directories (`scanDirs`)
- `GET /model-candidates` / `POST /model-candidates`: return / force a rescan of model candidates; the ComfyUI model directory is saved through `POST /settings { comfyDir }`
- `POST /model-config/check`: same request body as save, only checks and does not write to disk; returns `version.validation`
- `POST /model-config/save`: saves the version; non-`dryRun` saves only write to disk when `validation.ok` is true, otherwise return 400 `MODEL_CONFIG_INVALID` (`dryRun: true` returns validation results without writing). `confirmMigration`, `confirmRoles`, and `activate` are optional controls
- Unified pre-save and pre-submit checks (enforced by both `validateVersion` and `submitJob`/`generateImage`):
  - LoRA: strengths preserve `0` and negative values and always serialize as `file:strength:apply`; `:ref` is limited to H3 audio-video pages, one slot, standard LoRA only (not Ideogram or H3-Image), and `ref-tokens=codec` requires a `:ref` LoRA with strength `>0`; LoHa/DoRA/`.diff` cannot use `branch` (LoKr allowed), and pre-quantized INT4/W4A8/W4A4/NVFP4 checkpoints forbid `fold`
  - Roles & stacks: non-Ideogram `imgedit`/`repaint` require `videoVae` (Ideogram uses Flux.2 VAE and does not need it); `image` `imageVae` is optional/`auto` (empty omits `--image-vae`; `auto` passes `--image-vae auto`); non-Ideogram H3 supports `platoKey` + 2B/4B/8B small encoders (excluded on Ideogram); new kinds cover `fasth3` (auto PDD, omitting `steps`/`knots`/`shift`/`sampler`), `anyflow2` (basis-head conflict checks), `lightx2v` (fixed 8-step knots), `pih3` (LoRA overlay: forces `:fold`, keeps Video VAE, INT8/BF16 pruned FL2VA, 2/4/8 steps), and `ref2va` stills on `image`/`imgedit` (defaulting to 4 MP `2048x2048`)
  - Geometry & reference rules: Ideogram 4.6 precheck (multiple of 16, 256..8192, <=16.77 MP, <=6:1, ref tokens <=20480, snapback silent-noop detection) and H3 32-multiple size precheck (`src/server/ideogram-rules.js`); ref limits raised to 16/16/16 (image/video/audio, 400 instead of truncating), JSON modifiers (`images`/`videos`/`audios` objects: `size`/`window`/`prompt_only`, 240 MB encoded cap) and `pins` precheck (`src/server/reference-rules.js`)
  - DWD only supports INT8/BF16 pruned FL2VA checkpoints with `adaln_t_table` and audio branch, steps limited to 2/4/8 (top-level `dwdSteps` wins and only controls the `piflow` schedule, never renames the adapter file), forbids `window-frames` and `cfg>1`
  - Inference cross-rules (`src/server/inference-rules.js`): `spectral` conflict matrix, `guidance`/`slg` format and preconditions, `cfg>1` requiring non-empty `prompt-neg`, `window-frames>0` forbidding `cfg>1`/non-default guidance or slg, and `knotsValid` (`[0,1]`, strictly decreasing, ending in `0`) for `remake`/`scene`/`repaint`
- `POST /model-config/active`, `/model-config/delete`, `/model-config/duplicate`: version management; active/delete return 409 while jobs are running
- `/engine/start` or `/engine/ensure`: `{ page, versionId? }`; uses the feature's active version; model configuration errors return `MODEL_CONFIG_INVALID` and structured details
- `GET /image-tools` / `POST /image-tools { enabled }` / `POST /image-tools { dismiss: true }`: read or set the DSH local image generation and editing switch, or dismiss the current workbench notice; enabling checks `image` and `imgedit` independently—if at least one passes, it proceeds and registers only the ready tool(s) while showing a dismissible soft notice for the other page (`dismiss` and `enabled` are mutually exclusive; dismissing an `enabled && !ready` state also disables it and persists `imageToolsEnabled: false`, whereas dismissing a partial-ready notice keeps the ready tool enabled)

Legacy `presets\*.txt` can still be read by the legacy `/preset-config` / `/preset-save` compatibility endpoints, but the new UI does not call them; the legacy global `textEncoder` field is used only for migration. The current UI is: a version dropdown next to the tab + a three-level "Modify configuration" dialog (feature → version → files/parameters); the DWD Adapter is shown in configuration and checked during engine preflight. Model version names are required and must be unique on the same page.

Version renaming rules: `Pika FL2VA` / `Pika Ref2VA` automatically become `Pika H3`, `pi-H3 DWD` becomes `Pi H3`, and user-defined version names are kept.

A fresh installation writes an empty configuration directly (`schemaVersion: 2`, each feature's `versions` is empty) without pre-creating placeholder model versions; only legacy configurations need migration.

### Text to image / Image edit split and local image tools

- Legacy configurations have only one combined `image` page; on first load it is split automatically once. The original `image` page remains for Text to image; `imgedit` (Image edit) gets a copy of the current version, preserving the name and type and copying `checkpoint`, `textEncoder`, `imageVae`, the `videoVae` selected by the old version, parameters, `migrationPending`, and the corresponding confirmations, while clearing `loras` and generating a new version id. It is marked at the top level as `imageEditSplitDone: true`; if `imgedit` already has versions or the old image page is empty, nothing is copied, but the marker is still written. There is no "Copy from Text to image" button
- `image` (Text to image) `imageVae` is now optional/`auto` (`ref2va` still versions require `videoVae` and default to 4 MP `2048x2048`); non-Ideogram `imgedit` (Image edit) and `repaint` (Redraw) require `videoVae` (Ideogram 4.6 uses the Flux.2 VAE and needs neither `videoVae` nor `platoKey`)
- The DSH local image generation / editing switch corresponds to the top-level configuration `imageToolsEnabled` and the `GET/POST /image-tools` endpoints. When enabling, `checkImageToolsConfig` checks the current versions of `image` and `imgedit` independently: when both pass, both `studio_generate_image` (Text to image) and `studio_edit_image` (Image edit) are registered; when only one passes, it proceeds and registers only that tool while showing a dismissible soft notice in the workbench (`pageId` points to the unready page); enabling is blocked only when neither passes. Changing configuration on either page triggers a recheck

### Prompt styles (AI expand)

- `promptProfiles` are feature-level "prompt styles" and are no longer called "presets". They are split into three groups: `fl` / `ref` / `long`; users can create, modify, copy, and delete styles; they are saved to `studio-prompt-profiles.json` in the profile directory. When the file does not exist, an editable initial "Standard H3 prompt expansion" (IDs `default-{fl,ref,long}-standard`) is provided and written on the first save. Each group keeps at least one style.
- Standard H3 aligns with the official video skill [h3-prompt-writing](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/SKILL.md): field names/order, `[Shot N]`/time notation, reference tags, original-text retention, official English body rules, and so on. FL2VA usually prefers a single shot; switch to multiple shots and write `[Shot N]` when the user explicitly requests it or the story/overall idea explicitly describes shot cuts or shot changes. The standard style does not preset plugin-defined optional requirements; old plugin default requirements (such as `fl-time-beats`) are cleaned up when the default style is read, while custom styles are preserved.
- For every video mode, expanded prompt prose is fixed to English (quoted narration, dialogue, signage, and on-screen text stay verbatim); requirement items/extra requirements in custom styles can adjust content, style, and shot preference, but cannot override the prose language, H3 field names, structure, tags, time notation, or original-text retention. When reading, old default optional requirements inside the default style are cleaned up and written back on the next save.
- The long video's `片段1：` markers and automatic frame continuation are fixed plugin workflow conventions and do not masquerade as official H3 requirements; they are shown separately in the prompt management details.
- `GET /state` returns `promptProfiles`; `GET /prompt-profiles` can also read them; `POST /prompt-profiles/save { profiles[] }` saves the full style list. Both the main prompt area and the long video area open "Manage prompt styles…" from the bottom of the Prompt style menu; the manager structure is "feature tabs → style list → style details".
- The current selection is still switched with the prompt style button next to AI expand, and only each group's `profileId` is stored in `localStorage['studio-workbench.prompt-prefs.v1']`. Video-mode expansion prose is fixed to official English and no longer follows the UI language or language requirements in the selected style; quoted narration, dialogue, signage, and on-screen text remain verbatim in their original language; `mode=format` does not apply a style.

---

## 7. Submission parameters

`POST /api/studio-workbench/jobs`

| Field | Description |
|---|---|
| `prompt` | Prompt. H3 uses the three-part / six-part format; the Person replacement AI image prompt has the harness and model read a skill and write the official H3 six-section format, while manual writing is also allowed |
| `first` / `last` | Local absolute paths to first-frame / last-frame images (uploaded by the plugin as multipart) |
| `refs` | Array of reference assets, up to 16 images and 16 videos (400 if exceeded, never truncated); uploaded as multipart `ref` without modifiers, or JSON `images`/`videos`/`audios` objects when `size`/`window`/`prompt_only` modifiers are used (240 MB encoded cap). `fl` also supports optional refs, though Tela 0.6.1 `serve` hits an upstream ledger-gate defect with image `job.refs` (fixed in 0.6.2+) |
| `pins` | Optional, comma-separated frame numbers aligned with all image refs including `prompt_only` (`none` skips an image; `-1` rejected); omitted when blank; validated by `reference-rules.js` |
| `audios` | Array of reference audio files (wav/mp3/flac/ogg/m4a/aac), up to 16 (400 if exceeded, never truncated); resolved by the Reference page audio rules below |
| `size` | Width x height, or `WxH` / `0.92mp` calculated by the panel |
| `frames` | Must be `17n+5`: 5, 22, 39, …, 124≈5s, 362≈15s (24 fps) |
| `audio` | `auto` / `generate` / `forced` / `none`; `auto` is resolved by the Host before being submitted to the engine |
| `page` | Target video page (`fl` / `ref` / `remake` / `scene`; when omitted, uses the current engine session page; unknown or non-video pages return 400). Before submitting, the server checks the target version `fingerprint` and `launchSignature` and switches safely via serialized `startEngine` on mismatch (409 when busy); concurrent `/jobs` requests are serialized. `versionId` can select a version; unknown IDs return 400 `TARGET_VERSION_NOT_FOUND` |
| `seed` | Empty or `-1` → the plugin picks a concrete seed and records it; other values are submitted as-is |
| `name` | Saved filename; invalid characters are replaced, and a name collision automatically adds `_2` |
| `source` | ID used by the panel to attribute a job to a specific shot/clip |

Audio rules for the Reference page (`page=ref`): when there is exactly one reference video, that video has sound, and there is no extra audio, `auto` submits `forced`; otherwise it submits `generate`. If an explicit `forced` does not meet these conditions, the request returns 400 with an explanation. `none` and `generate` are submitted as-is.

Current UI audio defaults: First/Last frame and Long video offer only `generate` / `none`, with `generate` as the default (an `auto` in old First/Last frame drafts loads as `generate`); Reference defaults to `auto`; Person replacement / Scene replacement always submit `forced`. The Host still accepts `auto` from legacy callers: the Reference page resolves it by the rules above, while non-Reference pages treat it as `generate` (including when extra audio is present). All Host submissions for video entry points send the audio mode through `options` and never send a multipart `audio` field.

Reference numbering and the prompt manifest: Tela numbers images, videos, and extra audio separately starting from 1; audio built into reference videos occupies `<Audio N>` first, and extra audio follows. UI input slot numbers are not Tela tags; each filled slot displays "Slot N → reference tag". The extra audio section is collapsed by default and is not shown when there is no extra audio; it expands only after clicking "Add extra audio". Once expanded, it states which numbers the reference videos already occupy and the tag of the first extra audio below. Audio built into reference videos and extra audio use different tags, and the transcription rules explicitly require not defaulting the first extra audio below to `<Audio 1>`. `/prompt` accepts `refItems` / `audioItems` (including `slot`, `slotIndex`) and `audioMode`, passes the manifest to the model, and before returning validates nonexistent tags, leftover UI wording, and new dialogue tags misused in `forced` mode; these checks occur only in "Format prompt" / AI expand actions, and prompt syntax is not checked when submitting a job. `/clip-meta` returns the video's `hasAudio`.

`POST /long-film/start` additionally accepts `shots[]` (each with `prompt`, `first`, `last`, `size`, `frames`, `seed`, `audio`, `source`) and an optional `name` (filename prefix for the long video and clips). Starting again while already running returns 409.

- **Immediate cancel and discard**:
  - `POST /jobs/cancel { id }`: cancels a queued or running video job (calls upstream `DELETE /v1/videos/{id}`; on upstream 200 or already-404 the local state and history are recorded as `cancelled` without a failure toast; concurrent duplicate clicks coalesce into one cancel). If already completed, returns `{ cancelled: false, alreadyCompleted: true }` and keeps the video; on upstream 409/502 or network error it never fakes cancellation — it clears the local cancel flag, refreshes real state, and returns an error.
  - `POST /discard { id }`: removes terminal jobs only (including `cancelled`); non-terminal jobs return 409 `JOB_STILL_ACTIVE` without sending upstream `DELETE` or deleting the local record. Terminal jobs are removed locally even if the engine is unreachable, returning `{ discarded: true, engineCleaned, engine }` (`engineCleaned: false` means engine temp files were not cleaned).
  - `POST /long-film/cancel`: immediately cancels the current clip and stops remaining clips; returns `{ alreadyStopped: true }` when nothing is running and no clip is unconfirmed. If a clip has not confirmed stopping (snapshot `cancelledWithActiveSegment: true` with `cancelUnconfirmedJobId` holding its job ID), the long video tab shows a "Retry clip cancel" button, and calling this endpoint again retries cancelling that specific clip and returns `segmentCancelRetried: true`.

### 7.1 Person replacement / Scene replacement (Viggle Remake)

- Reference slots reuse First/Last frame's `ImageSlot` / `ImageBox`: click to select and paste, drag in, upload/replace, enlarge, and clear; Person replacement has a fixed set of 4 slots and Scene replacement a fixed set of 2 slots, filled out when old drafts are loaded; empty slots are neither numbered nor submitted; filled slots are displayed in filled order and submitted as `<Picture N>`. Person replacement accepts 1–4 reference images with no fixed pairing or fixed roles; both AI image prompt and submission require at least one image.
- The root node's `onPaste` / `onDrop` prefers the currently selected slot, then the next empty slot, and the last slot when full; both the guide video drop zone and `ImageBox` drops stop event bubbling to avoid duplicate handling.
- Person replacement uses “AI image prompt”: state which person each reference image replaces under Target and reference mapping (left/right or upload order is never used as a default), then call `POST /remake/prompt` (`idea`, `guide`, `refs[]`, `language`, `seconds`, `skillNotes`; `skillNotes` is capped at 4000 characters). The harness first asks the current DSH vision model to plan, identify the video principal people, map each reference image to a target, and label each reference role (face / body / outfit / general); it then loads the fixed base / scenario skills under `skills/person-swap` plus the user's editable notes, and the model writes the official MiniMax-H3 six-section bodies itself. The harness validates sections, tags, reference roles, target / preserved subjects, and prohibited instructions, with at most one automatic repair. The model is not given tools. The generated prose is always English (`language` only affects user-facing messages). The original target's `targetTraits` are no longer extracted or injected. A vision-capable model is required. Reference images keep their `<Picture N>` upload order, and Scene replacement still uses the six-part template.
- Pin frames are passed per reference image through the API's `pins`, which is optional. The official [Viggle Remake PROMPTING.md](https://huggingface.co/Viggle/Viggle-Remake/blob/main/PROMPTING.md) explains that without a pin the reference image is only an appearance reference and the model decides placement; pin frames when there is a shot cut or composition matters. Person replacement therefore usually doesn't need pin frames, while Scene replacement target frames are recommended to be pinned to their source frame; Tela's [`--pins`](https://github.com/sfumato-ai/tela/blob/main/docs/cli.md) is likewise optional, and current submission validation does not yet require at least one pin for Scene replacement. In the UI, Person replacement pin frames are inside the "Frame lock" collapsible section, while Scene replacement pin frames are shown directly below the target frame.
- The results area reuses `renderTaskPanel` / `JobRow` and offers the same job actions as First/Last frame; Person replacement jobs are filtered by the `人物替换|换人|person-replacement-|person-swap-` name prefix and Scene replacement jobs by `场景替换|换场景|scene-replacement-|scene-change-`, while First/Last frame still attributes results to clips by `source`.
- The Person replacement page shows running or queued jobs separately from completed/failed results. Clear draft calls `POST /jobs/clear` (`kind: 'remake'`) to hide only terminal Person replacement results; running or queued jobs stay. Running or queued jobs can be stopped immediately with Cancel (marked Canceled), then removed with Discard; already generated files are not deleted.

---

## 8. Long video (current implementation)

- Independent feature, not dependent on the First/Last frame queue; the form is stored in `localStorage['studio-workbench.long.v1']` with fields including `mode` (`auto` by default / `manual`), `plan`, `planMode` (`text` / `firstframe`), and manual `segments`. Switching modes does not delete the other mode's content.
- Fixed harness: `longfilm-harness.js`; fixed skills: `skills/long-video/{plan.md,text-plan.md,first-frame-plan.md,base.md,segment.md}`. The planning and segment-writing stages expose no tools.
- Planning stage (AI dynamic mode):
  - `POST /long-video/plan { mode: 'text'|'firstframe', idea, first?, language? }`. `text` sends no first frame; `firstframe` must send an existing image first frame. Uses the current DSH chat model; it does not check whether the model supports image input.
  - The planner chooses 2–12 clips and each clip's frame count. `frames` must be `5 + 17n` in the 5–362 range (24 fps; 362 frames ≈ 15.08 s). Output JSON `{ characters, setting, lighting, camera, audio, anchors, segments[] }`; each segment has `frames/start/beat/end`, and `anchors` has at least 3 items. Validation failures get at most one automatic repair; if it still fails, the endpoint returns an error.
  - The planning stage does not use the `long` prompt style; the prompt style applies only when writing segment prompts.
- Segment writing (runs before each clip is submitted):
  - Before submitting each clip, `runLongFilm` calls `writeLongVideoSegmentPrompt` with `base.md`, `segment.md`, the global plan and current segment, the original user idea, fixed H3 rules (`promptOfficialRules` / `promptShotRules` / `promptDialogueRule` / `promptSpatialRelationshipRules`), and the current `long` prompt style. Before writing, Markdown sections of the style extra whose headings name output modes, output formats, bilingual delivery, and similar delivery instructions are removed from the long-video writing context only; the user's style file is not modified.
  - If the current segment has an actual first-frame image (clip 1 in first-frame mode, or the real last frame for later clips), it is sent as authoritative starting-state context. Text-only mode clip 1 sends no image and follows the plan. The plan's clip count and frame counts cannot be changed.
  - Output JSON: `start_observation` + `integrated_multimodal_description` + `overall_soundscape` + `non_diegetic_music`. The harness validates the fields, `[Shot 1]` and later `[Shot N] At MM:SS.mmm` timestamps, timestamps remaining within the clip duration, absence of `片段N：` markers, absence of `<Picture N>/<Video N>/<Audio N>` references, and continuity anchors. Anchors are checked across the three H3 fields: visual anchors belong in `integrated_multimodal_description`, and audible anchors may be in `overall_soundscape` or `non_diegetic_music`. With an actual image, only anchors that appear in `start_observation` are required; the text-only first segment must keep all anchors. At most one automatic repair; if it still fails, the long video stops and completed clips are kept.
  - There is no single long-script 6000-token cap: planning calls use `maxTokens: 6000` and segment calls use `maxTokens: 6000`; one call writes only the plan or one segment. `finish` reasons and usage are logged; a repair after invalid JSON does not echo the malformed output and runs at a lower temperature.
- Modes and the first clip:
  - `firstframe`: both planning and segment writing send the user's first frame; clip 1 uses it. If it is missing, the front-end button remains clickable and reminds the user; `/long-video/plan` returns 400; starting is also blocked.
  - `text`: text-only planning does not read the first frame; a dynamic start forcibly clears the clip-1 first frame sent to the server, so clip 1 is written from the plan with no image. Manual mode can still use an uploaded first frame.
  - The dynamic long-video flow does not check model vision capability; if the model cannot read images, the call fails and no silent downgrade to text-only happens.
- Dynamic start and background execution:
  - `POST /long-film/start { shots[], name, lang, dynamic? }`. When `dynamic: { plan, mode, idea, promptProfileId }` is present, the server re-validates the plan and sets each `shot.frames` to the plan's frame count; `shots` length must match the plan. Each shot's `size` is still supplied by the front end.
  - `longFilm` state adds `prompts`, `currentPrompt`, and boolean `dynamic`; the front end shows the current stage and lets the user expand "Actual prompts for this run".
  - Execution: first clip uses the user's first frame only in `firstframe` mode; after each clip is saved, `extractLastFrameFile` extracts the true last frame, which is both the next clip's first frame and the image supplied to the next prompt writer. As before, everything is merged with `concatVideos` at the end; frame extraction and merge commands are unchanged. Cancellation now takes effect immediately (`POST /long-film/cancel` cancels the current clip's upstream job, wakes sleep timers, and stops remaining clips, keeping completed clips; if the engine does not confirm the current clip stopped, the UI shows a "Retry clip cancel" button that calls `/long-film/cancel` again to retry cancelling that segment).
- Manual storyboard keeps the old script-splitting / segment-editing / optional first-frame flow; the UI clamps per-clip seconds to 0.2–15 (actual frames are rounded to `17n+5`).
- The legacy single-pass `POST /long-video/prompt` endpoint has been removed; auto mode now plans via `/long-video/plan` and writes each prompt during `/long-film/start`. Manual storyboard keeps only manual editing, splitting, and per-clip prompt generation.
- Section 4 of the Long video feature shows only the current/most recent long video

---

## 9. Continuation, merging, and playback

- `POST /extract-last-frame { path }`: extracts the real last frame to `input\尾帧-<time>-<original name>.png`
- "Continue from last frame" / "Continue reference" in the Video library/saved jobs: creates a new shot at the **top** of the corresponding queue (with the first frame or reference image 1), switches pages, and scrolls to the top
- `POST /concat { paths[] }`: only allows files in the output directory; merges in the given order; the result is `长视频-MMDD-HHmm.mp4`, with copy first and re-encode on failure; returns `{ path, name, mode }`
- Unified player: all playback goes through `/clip?path=...` (unsaved temporary results use `/preview?id=...`); `/file` and `/open-presets` have been removed. The player first fetches the complete video/audio into a Blob and hands playback to native `<video controls>` / `<audio controls>`, so click/drag seeking no longer depends on streamed Range/cache state. Loading, media errors, and retry are handled in `VideoModal`, and switching items remounts the player
- The Video library pagination endpoint `/outputs` includes `probe` and `meta` (the index record)

---

## 10. Upscale

- Supports `auto` / `http` / `cli` modes: while the main engine is running, `auto` routes directly to HTTP `/v1/videos` standalone upscaling (omitting `model`/`prompt`, no engine stop needed); when stopped, it runs a separate `tela render` process. Chained upscaling (`upscalerVersionId`/`upscalerSpec`, incompatible with latent two-stage) is also available on generation endpoints.

```
tela render -i <source video> --upscaler <absolute weight path>:x<scale>:vae=<version VAE path> -o <output> [--vram-budget ...]
```

- `POST /upscale` accepts `{ sources, modelId?, scale?, modifiers?, mode?: 'auto'|'http'|'cli' }`; only `cli` exclusive mode returns 409 while the main engine is running (leftover `render` processes also return 409). `POST /upscale/clear` cleans finished records
- The model and VAE come from the current version of the "Upscale" feature and are selected in the Upscale feature's "Modify configuration". Scales must match (RelayVSR x2 with Flash VAE x2, etc.)
- The version is validated before submission; unconfirmed migration/missing files return a preflight error instead of being queued first
- Output is `<source name>_upscale<N>x.mp4`; the UI truncates overly long source names to 28 characters; name collisions get `_2`
- Failure/cancellation deletes the partial output; state is stored in `<installation folder>\studio-upscale-run.json`, so leftover processes are recognized after the plugin reloads
- The task list is ordered newest first by creation time; running, queued, completed, failed, and recovered tasks share this order

---

## 11. Error reference table

| Symptom | Cause | Fix |
|---|---|---|
| `spawn ENOENT` | tela.exe not found | One-click install or select the exe in "Engine settings"; if needed, call `POST /scan` |
| `MODEL_CONFIG_INVALID` | The feature version is missing files, a file role is wrong, or migration is unconfirmed | Open the feature's "Modify configuration" and fix/confirm according to the returned `details` |
| Cannot see the model file you want to choose | The directory to scan has not been added, or the file is not in the subdirectory for its role | Add the ComfyUI directory at the top of Model configuration and click "Rescan", or paste the path directly in the version configuration and click "Choose file" |
| Stays in `starting` for a long time after launch | First-time weight loading | Wait 30–120 seconds; check Engine logs |
| Rendering is extremely slow | Insufficient VRAM / model too large | Switch to INT4, or set the VRAM/GPU limits (restart to apply) |
| Submission returns 409 | The engine is not started/loading, or switching is not allowed while a job is running | The client calls ensure automatically; wait for the current job to finish before switching; do not change the active version while jobs are running |
| Missing text encoder warning | The current version has no text encoder configured or has a disallowed one | Select a Qwen3-VL 32B file in the version configuration; smaller encoders require a Plato Key |
| Long video says "The engine hasn't started yet" | The First/Last frame version configuration is invalid/unconfirmed | Open the First/Last frame feature's "Modify configuration"; Long video reuses the current FL2VA version |
| Long video stutters at the seam | The wrong last frame was extracted | Make sure `-sseof -0.5 -vf reverse` is used (new code); previously finished clips must be regenerated |
| No visible change after Continue from last frame / Continue reference | The new shot is at the top of the list, and the view was scrolled down | The new version scrolls to the top automatically; look for the notice at the top |
| Prompt AI did not read images | The current DSH model does not support image input, or there were no images yet | Check the `note`/`images` returned by the endpoint; if unsupported, describe manually or switch to a model that supports images |
| Editing the text encoder has no effect | You edited a version other than the current feature version, or the engine is running a job | Save the correct version; when idle, the next generation/start restarts automatically; switching is not possible during jobs |
| `local file paths are not allowed over HTTP for 'audio'` | Tela 0.5.22+ treats the multipart `audio` field as audio material | Use the fixed plugin version; video jobs should pass the audio mode via `options`, not the `audio` form field |
| `video VAE decoder not found: ...\minimax_h3_video_vae_int8_convrot.safetensors` | The engine did not receive an explicit `--video-vae-decode` and fell back to Tela's own flat model directory | Update the plugin; a video version needs a valid `videoVae`, which the plugin passes to both the encoder and decoder |
| Image edit reports `video VAE encoder not found` | The `imgedit` version has no Video VAE (legacy config migration leftover) | Non-Ideogram Image edit and Redraw now make `videoVae` required, so preflight blocks save and submission with a direct prompt; pick an H3 Video VAE in the version (Image VAE cannot replace it); Ideogram 4.6 does not need a Video VAE |
| Video with refs or image edit with reference images fails with `cannot upgrade shared ledger gate` | Upstream Tela 0.6.1 `serve` defect: `POST /v1/videos` with `job.refs` or `POST /v1/images/edits` with reference images (multipart `image` and JSON `image`/`images`/`refs` also populate `refs`) reads reference media inside `ref_grant.back`'s shared gate and calls `require_host_memory` (`Ledger::refresh`, exclusive gate) | Confirmed in v0.6.1 source and reproduced on real hardware; independent of LoRA, strength, or plugin parameters, and freeing VRAM or restarting will not fix it. The plugin shows an accurate explanation and marks the job `failed` (never mislabels it canceled). **Fixed upstream by PR #595 in v0.6.2 / v0.6.3 — upgrade Tela to 0.6.2+.** Only on 0.6.1: video can bypass via `first` (`first_frame`) keyframe input or the official `tela render` CLI (neither enters `job.refs`); image-edit reference images have no equivalent bypass over 0.6.1 `serve` HTTP (`first_frame` does not apply), so upgrade the engine or temporarily use text-to-image without refs / canvas-only redraw |

---

## 12. Known limitations (0.6.1 baseline)

- The full `v0.6.1` adaptation checklist is implemented (see `docs/MODEL_ADAPTATION_GAPS.md`): HTTP chained/standalone upscaling and modifiers, 5 H3 latent modes (incl. TaoMate-RefVSR 2K), ControlNet-Union / RefMod (with baking) / Dials, video inpainting / `dub` / `forced:START-END` / `extend`, native `windowed` / `shots` long video, `remix` / live preview frames / SSE, HF cache scanning, remote URL model slots, generalized safetensors header variant detection, and the full global `extraArgs` × version preset conflict matrix
- `/v1/videos` does not accept local paths; assets must be uploaded (multipart or JSON `data:` URI objects with modifiers); **0.6.1 upstream defect (fixed in 0.6.2+, see PR #595)**: `POST /v1/videos` with image `job.refs` or `POST /v1/images/edits` with reference images (including multipart `image`) triggers `cannot upgrade shared ledger gate` (affects Ref2VA, optional FL2VA image refs, and image-edit reference images; `first_frame` and canvas-only redraw are unaffected)
- Video cancellation (0.6.1 rules): `DELETE /v1/videos/{id}` supports `queued` and `in_progress` (after 200, upstream `GET` returns 404 and the plugin records `cancelled`); upstream 409 rejection is never faked as canceled; synchronous `/v1/images/*` has no `DELETE` cancel endpoint so image generation cannot be canceled mid-request
- In serve mode, finished clips are in the engine temporary directory with an `expires_at` (about 70 minutes) and are not automatically written to disk
- The Reference and First/Last frame features each use their own current version; the old notice that determined the pipeline by preset name has been removed, and the feature summary shows whether the engine is currently using the same configuration
- Long video `concat` (last-frame stitching) supports only FL2VA; native `windowed` and `shots` modes support both FL2VA and Ref2VA
- Audio locking: `POST /v1/videos` supports `forced:START-END` partial audio window lock and `dub` video-to-audio replacement (external audio tracks are uploaded via `audios`/`ref`, never passed as file paths inside `audio=`)
- Upscale can be configured with RelayVSR or SeedVR2; model and VAE scales must match

---

## 13. Verification checklist (do in order after changing configuration)

1. `GET /api/studio-workbench/model-config?page=fl` → the current version has `validation.ok === true` (after migration, save with `confirmMigration` first)
2. `GET /api/studio-workbench/state` → `modelPages.fl` has the version list and current version; `engine.session` records the current version and fingerprint
3. While idle, submit a minimal job directly (`size=320x576`, `frames=5`, no images) → the client calls `/engine/ensure` first, and after the job finishes, wait for `engine.status === 'ready'`
4. `POST /save` → the file appears in `output` and is visible in the Video library `/outputs`
5. Click "Continue from last frame" in the Video library → a new shot with a first frame appears at the top of the First/Last frame feature
6. Run the default AI dynamic long-video flow once: write the overall idea → plan from text or the first frame → review the plan → start generation → expand the actual prompts and confirm the merged movie; then switch to Manual storyboard, write or paste a 2-clip long script → split → generate → merge into `长视频-*`
7. Try switching the feature version/deleting while a job is running → returns 409 and the job is unaffected
8. `POST /engine/stop` → VRAM is released

## 14. Local testing and release

- Automated tests: `npm test` runs all `node:test` unit and integration suites listed in `package.json` `scripts.test` (covering long-video planning/native windowing, model recipes, engine settings & `extraArgs` conflict matrix, HF/URL/header variant detection, LoRA/inference/reference/Ideogram/upscale/ecology/video-edit rules, job cancel, and client bundle sync).
- After any code change run at least `node --check index.js client.js longfilm-harness.js` and `npm test`; before a release use `npm pack --dry-run` to confirm `files` includes `longfilm-harness.js`, `skills/long-video`, and `docs`.
- Release flow: update the version in `package.json`, `CHANGELOG.md`, and the README Latest release / Release package URLs; commit and tag (for example `Release v1.5.0` / `v1.5.0`); push to GitHub; run `npm publish`; run `npm pack` and create the GitHub Release with `gh release create <tag> dsh-creative-studio-<version>.tgz --title "vX.Y.Z — dsh-creative-studio" --notes-file <notes> --verify-tag --latest`. Release notes must list breaking changes and removed APIs.
