# Creative Studio

> English | [中文](../DETAIL.md)

Brings local [tela](https://github.com/sfumato-ai/tela) (the C++/CUDA inference engine for MiniMax-H3) into DSH as a panel: install and configure the engine, generate First/Last frame / Reference / Long video / Person replacement / Scene replacement / Upscale, and manage finished clips and prompts.

For human-oriented installation steps, see `INSTALL.md`; for AI-oriented configuration and troubleshooting, see `AGENT.md`. This document describes the **implementation and current behavior**.

The UI uniformly calls model configuration pages "features"; internal code, configuration fields, and API parameters still use `page` / `pageId`.

## UI entry points and the right sidebar

- **Left sidebar icon**: registered in `sidebar.panellist` with `label` supplied by `brandTitle` ("创作台" in ZH / "Creative Studio" in EN, evaluated by the host at registration); clicking it shows the full panel in the main area
- **Conversation header shortcut icon**: registered in `conversation.session.header.utilities` as a borderless single icon button (tooltip: "Open Creative Studio in the right sidebar"); clicking it calls `ctx.sidebarRight.openTab('studio-workbench')` to open the same workbench in the right sidebar. Visibility can be toggled in the workbench "Engine settings" modal or on the DSH plugin detail page (`plugins.bundle.config`); enabled by default, takes effect immediately, and is stored in `localStorage['studio-workbench.header-entry.v1']`
- **Right sidebar tab**: the type is registered through `ctx.sidebarRightTabs.register({ id: 'dsh-studio-workbench/workbench', kind: 'studio-workbench', title, guide, keepMounted: true })`; the body is registered in `sidebar.right.pane.tab` (the key must equal the definition's `id`)
- The client plugin must declare injection of `['slots', 'sidebarRight', 'sidebarRightTabs']`; without `sidebarRightTabs`, neither the tab type nor the body is registered, and without `sidebarRight`, the header button cannot open
- The right-side guide card uses the current API's `guide` structure: `{ order, title(), description() }`
- The npm package name and client module ID are `dsh-creative-studio`; panel ID, right-side tab ID, API route, configuration file, and draft keys use `dsh-studio-workbench` / `studio-workbench` (renamed from `dsh-tela-workbench` / `tela-workbench`), and the UI display name is uniformly "Creative Studio"
- **English/Chinese switching**: the top bar button switches between `English` / `中文`; it only switches the plugin panel's own UI language and does not modify DSH's language setting. The choice is saved in `localStorage['studio-workbench.lang.v1']`. All UI copy is translated through the embedded `EN_DICT` (836 source translations + manual corrections) and dynamic message rules; in English mode, documentation/dialogs switch accordingly. The left sidebar label reads `brandTitle` at host registration and does not force-refresh when toggling the panel language
- **Default filenames follow the UI language**: in the English UI, new jobs use the `first-last-frame-` / `reference-` / `person-replacement-` / `scene-replacement-` / `long-video-` / `last-frame-` prefixes; the Chinese UI uses `首尾帧-` / `参考图-` / `人物替换-` / `场景替换-` / `长视频-` / `尾帧-`. The job list and long video detection also recognize the legacy prefixes `person-swap-` / `scene-change-` / `换人-` / `换场景-`

## What it does

- **Installation and discovery**: after the user chooses an installation folder, the plugin downloads the latest tela zip, preferring the `gh-proxy.com` / `ghproxy.net` mirrors when the GitHub API supplies a SHA-256 digest and falling back to GitHub. Tela is fetched in 24 parallel chunks with breakpoint resume (partial chunks append only the remaining byte range from disk size, complete chunks are skipped, and unfinished `.parts` folders stay valid for 24 hours from first download—expired or mismatched asset/chunk layouts are wiped and restarted; `.parts` is removed once concatenated and size-verified). **Archives are never cached long-term**: `installTela` deletes the tela zip in `finally` on success, failure, or cancel; `installFfmpeg` deletes its archive after each source attempt; `cleanupInstallCache` runs at plugin startup and on the existing per-minute `idleTimer` (throttled internally to 10 minutes) to remove expired `.parts`, leftover zip/7z archives idle over 10 minutes, and `extract-*` / `ffmpeg-extract` dirs older than 1 hour inside `tela-install` (skipped while an install is running; symlinks and unknown files untouched). The archive is then extracted and `ffmpeg.exe` / `ffprobe.exe` are installed automatically to `<installation folder>\bin`. Cancelling stops the download, including its automatic ffmpeg stage. It also supports manually selecting an existing `tela.exe`.
- **Environment self-check**: discovers tela / ffmpeg and reads their versions; whether models are usable is now determined by the explicit per-version file checks for each feature
- **Start / stop / adopt**: launches `tela serve`; after a DSH restart, it adopts an existing healthy engine on the port; when stopping, it looks up the PID by port if necessary and ends it
- **Paths and caches**:
  - The model directory defaults to `<tela installation folder>\model`; when tela is not detected, it displays "Not set"
  - Output / input / logs / index are placed in `<tela installation folder>\output`, `input`, `studio-workbench.log`, and `library.json`
  - Cache directory `<tela installation folder>\cache`, with spill in `<tela installation folder>\cache\spill`; `TELA_CACHE` / `TELA_SPILL_DIR` are passed when starting tela
  - Automatically creates `model\vae`, `model\text_encoders`, and `model\upscale_models`
- **Main generation pipelines**:
  - First/Last frame (FL2VA): text only / first frame only / last frame only / both, plus optional reference images/videos/audio (note: in Tela 0.6.1 `serve`, image `job.refs` triggers an upstream `cannot upgrade shared ledger gate` defect, fixed in 0.6.2+ — see `AGENT.md`); audio offers only "Generate audio / No audio", with Generate audio as the default (the "Auto" option is no longer offered)
  - Reference (Ref2VA): reference image, video, and extra audio limits are raised to **16** each (first 9 ref slots and first 4 audio slots visible by default, the rest collapsible); exceeding a limit returns 400 instead of silently truncating. Supports per-slot reference modifiers (`size` / `window` / `prompt_only`) sent as JSON `images` / `videos` / `audios` objects (240 MB encoded cap) plus `pins` preflight. Audio for new shots defaults to "Auto": when there is exactly one reference video with sound and no extra audio, it keeps the original audio; otherwise it generates audio. Reference images, reference video frames, reference original audio, and extra audio all display reference tags
  - Images: Text to image and Image edit (reference image editing) each have an independent model version page, with LoRA configured separately; supports **H3-Image**, **Ideogram 4.6**, and **Ref2VA still** (`kind=ref2va`, defaulting to **4 MP `2048x2048`** for text-to-image instead of H3-Image's 16 MP default). `imageVae` on Text to image is optional/`auto` (empty omits `--image-vae`; `auto` passes `--image-vae auto`, falling back to Video VAE). Non-Ideogram Image edit requires a Video VAE to encode reference media (Ideogram 4.6 uses the Flux.2 VAE and needs no Video VAE). Includes **Ideogram 4.6 low-VRAM text encoder stacks** (`int8-w4a16` / `int8-w4a8` / Blackwell-only `int8-nvfp4`), live geometry/token-budget/snapback-noop prechecks (`src/server/ideogram-rules.js`), and **H3 32-multiple size precheck**. Text to image supports 1–10 images in a single request with `seed+i` derivation for fixed seeds; output format (PNG/JPEG/WebP) follows the engine's Default image output format (changes apply immediately), and quality is entered per generation on the Text to image page (0–100, leave blank for the engine's default quality). Non-Ideogram Redraw uses a Ref2VA main model + Image VAE + Video VAE (required, encodes the base image) to generate a still frame; results go into the Image library
- **Local image generation / editing (DSH tools)**: the top hardware status row has a "DSH local image generation/editing" switch; when enabled, DSH conversations provide `studio_generate_image` (using the current Text to image version) and/or `studio_edit_image` (using the current Image edit version) based on availability. The two image model pages are checked independently: when only one passes, it still enables and registers that tool while showing a dismissible soft notice in the workbench for the other page; enabling is blocked only when neither passes. Changing either image model page triggers a recheck
- **Long video**: "AI dynamic" mode is the default: the AI plans 2–12 clips with 5–362 frames each (`17n+5`), and during generation writes each segment's prompt from the actual first frame or the previous clip's real last frame, then generates and merges the clips automatically. Text-only and first-frame planning correspond to clip 1 without an image or using the user's first frame. "Manual storyboard" keeps the old clip-editing flow. Audio offers only "Generate audio / No audio", with Generate audio as the default
- **Person replacement / Scene replacement (Viggle Remake)**: guide video + reference images + prompt; Person replacement supports “AI image prompt”: upload 1–4 reference images (no fixed groups or face close-up / three-view pairing), and the user states which person each image replaces first; a harness plans with the current vision-capable DSH model, loads fixed skills plus editable notes to have the model write the official MiniMax-H3 six-section prompt, then validates it and repairs at most once (no tools are exposed to the model). Pin frames are optional; for Scene replacement, the target frame is recommended to be pinned to a source frame (without a pin it only serves as an appearance reference and the model decides the composition). The reference slots and the job results below reuse the First/Last frame image-slot and task-list interactions respectively; up to 4 reference images for Person replacement and 2 target frames for Scene replacement; audio is always the guide video's original audio. Includes ffmpeg utilities (frame rate, trim, transcode, frame count, normalize)
- **Upscale**: a separate `tela render` process, with source files from the Video library; both the model and its matching VAE come from the current version of the Upscale page
- **Video library**: unified player (loads the complete media into a local Blob first, then uses native browser controls: play/pause, click or drag to seek, volume/mute, fullscreen; shows loading progress and allows retry on media errors; video/audio go through `/clip` or `/preview`), open folder, single/batch delete, and pagination
- **Continuation and merging**: the Video library and saved jobs can "Continue from last frame" / "Continue reference"; selecting multiple entries enables "Merge selected" with reordering (first `-c copy`, falling back to automatic re-encoding on failure)
- **Prompt tools**: FL2VA three-part / Ref2VA six-part; "Format prompt" organizes the text and converts colloquial asset references into reference tags while preserving narration, dialogue, signage, and on-screen text verbatim; "AI expand" reads images according to the current DSH model's capabilities. The selector next to AI expand is "Prompt style"; standard H3 follows the official h3-prompt-writing, and the standard style does not preset additional optional requirements; for every video mode, expanded prompt prose is fixed to English (quoted narration, dialogue, signage, and on-screen text stay verbatim), and custom styles can add optional/extra requirements and shot preference but cannot change the prose language. H3 fields, structure, tags, time notation, and original-text retention cannot be changed; official FL2VA rules usually prefer a single shot, while Ref2VA can still use multiple shots. The prompt management entry is at the bottom of the Prompt style menu and is consistent in the main prompt area and the long video area; extra requirements can be used to paste skill text
- **Long video prompts**: in AI dynamic mode, `/long-video/plan` first creates a plan, then the segment-writing stage writes each three-part segment prompt from the actual first frame or previous clip's real last frame just before generation. Fixed skills live in `skills/long-video`; planning uses the fixed plan skill, while segment writing uses the fixed base/segment skills, fixed H3 rules, and the current `long` prompt style. Descriptive prose is always English; dialogue, narration/voice-over, lyrics, signage, and on-screen text keep their original language. Each model call gets at most one repair. Planning and segment writing do not check model vision capability; if the model cannot read images the call fails instead of silently downgrading
- **Live status**: one long-lived SSE connection pushes engine, job, upscale, and long video progress; the client reads the full `/state` only when needed
- **Top bar**: Documentation / Model downloads / Credits dialogs, Refresh (soft-refreshes data without navigating), Clear draft (clears the form, completed/failed upscale task records, and the Person replacement results; running or queued Person replacement jobs stay, while configuration and generated files are untouched)

## What it does not do

- Does not schedule the GPU itself: `tela serve` already serializes rendering
- Does not parse rendering progress from engine logs: it reads the HTTP `progress` field
- Does not download models automatically; download links are in the top bar's "Model downloads", the installation guide, and `docs/MODELS.md`
- Does not implement automatic long video in reference mode: long video currently uses only the First/Last frame (FL2VA) pipeline
- Does not kill running jobs just to switch models: model switching does not abort active jobs; to stop work, click Cancel on queued/running video jobs, or Cancel long video to immediately cancel the current clip and stop remaining clips

## Default paths and environment variables

| Item | Default | Override |
|---|---|---|
| Engine binary | `<tela installation folder>\bin\tela.exe` (user-saved configuration takes precedence) | `STUDIO_WORKBENCH_EXE` |
| Model directory | `<tela installation folder>\model` | `modelsDir` in settings or `STUDIO_WORKBENCH_MODELS` |
| ComfyUI model directory | auto-detected as `~/ComfyUI/models` when unset | `comfyDir` in settings or `COMFYUI_MODELS` |
| Text encoder | saved explicitly per model version | `files.textEncoder` of the feature version (the legacy configuration's `textEncoder` is only used for migration) |
| Output / input | `<tela installation folder>\output` / `input` | `STUDIO_WORKBENCH_OUTPUT` / `INPUT` |
| Cache | `<tela installation folder>\cache` | `STUDIO_WORKBENCH_CACHE` / `TELA_CACHE` |
| spill | `<tela installation folder>\cache\spill` | `STUDIO_WORKBENCH_SPILL` / `TELA_SPILL_DIR` |
| Port | `8765` | `STUDIO_WORKBENCH_PORT` |
| Finished-clip index | `<tela installation folder>\library.json` | `STUDIO_WORKBENCH_INDEX` |
| Diagnostic log | `<tela installation folder>\studio-workbench.log` | `STUDIO_WORKBENCH_LOG` |
| Idle policy | free after 10 minutes / stop after 60 minutes | `STUDIO_WORKBENCH_IDLE_FREE_MIN` / `_STOP_MIN` |
| ffmpeg / ffprobe | `bin` next to tela, falling back to system `PATH` | `STUDIO_FFMPEG` / `STUDIO_FFPROBE` |

When tela is not detected, the working directory temporarily resides in `studio-workbench` under the DSH profile, the model directory displays "Not set", and it does not create `~/.tela/models` on the C: drive.

### Profile configuration

`%DSH_PROFILE_DIR%\studio-workbench.json` now contains `schemaVersion: 2`, `pageConfigs`, `imageToolsEnabled` (the DSH local image generation/editing switch), and `imageEditSplitDone` (the image configuration split migration marker); legacy fields (`exe`, `modelsDir`, `comfyDir`, `textEncoder`, `preset`, `upscaleModel`, `vramBudget`, `gpuLimit`, `autoSave`, `installDir`, etc.) are retained.
Prompt styles are stored separately in `%DSH_PROFILE_DIR%\studio-prompt-profiles.json`, not in the model configuration file; when the file does not exist, the Host first generates an editable initial standard style, which is written on the first save. Each group keeps at least one style. The standard style no longer carries the plugin's old default requirements; historical default requirements inside the old default style are cleaned up on read, while custom styles are kept.

The keys of `pageConfigs` are internal feature IDs: `fl`, `ref`, `image`, `imgedit`, `repaint`, `remake`, `scene`, `upscale`. Each feature has an `activeVersionId` and `versions[]`. A version contains:

- `id`, `name`, `kind` (`standard` / `dwd` / `pih3` / `fasth3` / `anyflow2` / `lightx2v` / `ref2va` / `ideogram4` / `relayvsr` / `seedvr2`, per feature)
- `files`: `checkpoint`, `textEncoder`, `platoKey` (for 2B/4B/8B small encoders on non-Ideogram H3 pages; excluded on Ideogram), `videoVae`, `audioVae`, `imageVae`, `dwdAdapter`, `upscaler`, `upscalerVae` (used as needed per feature)
- `quantText`: text encoder quantization override (`''`/`auto`/`int8`/`w4a16`/`int4`/`w4a8`/`nvfp4`/`nvfp4a8`/`bf16`); `w4a16` repacks INT8/BF16 files online, while both `int4` and `w4a8` expect pre-baked W4A8 INT4 encoder files
- `loras[]`: `path`, `strength`, `apply`
- `params`: version-level sampling parameters such as sampler, steps, cfg, knots, shift, and spark
- `confirmations`: user-confirmation records for files whose role cannot be inferred from the filename (path + size + modification time)
- `migrationPending`: waiting for confirmation after migration from a legacy preset

### Model version configuration (schema 2)

All model paths must be explicit absolute paths. `/model-config` validates paths, safetensors headers, roles, and file existence; files whose role cannot be determined require user confirmation, while clearly wrong roles (for example, using a VAE as the main model) cannot be bypassed through confirmation.

- `fl`: normal versions require `checkpoint`, `textEncoder`, `videoVae`, `audioVae`; `kind=dwd` skips `videoVae` and adds `dwdAdapter`; `kind=pih3` (pi-H3 1.5 LoRA overlay) keeps `videoVae`, forces `:fold`, and requires INT8/BF16 pruned FL2VA + 2/4/8 steps; `kind=fasth3` (FastH3 Omni) defaults to `scheduleMode='auto'` and omits `steps`/`knots`/`shift`/`sampler` so Tela loads the checkpoint's embedded `pdd_sigmas`; `kind=anyflow2` (AnyFlow 2.0) emits `euler`/`cfg=1.0`/`shift=12/3`/`steps=4`/`spark=on` and enforces basis-head conflict rules; `kind=lightx2v` (LightX2V 8-step) fixes `euler`/`cfg=1.0`/`shift=6/3` and the 9-point knots. LoRA is optional
- `ref` / `remake` / `scene`: require `checkpoint`, `textEncoder`, `videoVae`, `audioVae` (`ref` also supports `fasth3` and `anyflow2`); LoRA is editable only for the Reference feature. Remake no longer enforces exact 24 fps or raw `17k+5` frame counts (Tela 0.6.1 resamples to 24 fps and rounds output frames up to `17k+5`); the UI validates that guide duration covers target frames (with 0.1 s tolerance)
- `image` (Text to image): H3-Image requires `checkpoint` and `textEncoder`, while `imageVae` is optional/`auto` (empty omits `--image-vae`; `auto` passes `--image-vae auto`, falling back to Video VAE); `kind=ref2va` (Ref2VA still) requires `videoVae` and defaults to 4 MP `2048x2048`; LoRA is configured separately
- `imgedit` (Image edit): non-Ideogram versions (H3-Image and `ref2va` still) require `checkpoint`, `textEncoder`, and `videoVae` (required, encodes reference media), plus optional/`auto` `imageVae` for H3-Image, with LoRA configured separately; Ideogram 4.6 versions use the Ideogram main model, 8B text encoder, and Flux.2 VAE and do not need `videoVae` or `platoKey`
- Plato Key: non-Ideogram H3 pages accept Qwen3-VL 2B / 4B / 8B encoders when paired with `platoKey` (passed at startup via `--plato-key`, `plato_keys/` folder); Ideogram 4.6 is fixed to 8B and **never exposes or passes `platoKey`**
- `repaint` (Redraw): non-Ideogram versions require `checkpoint` (Ref2VA main model), `textEncoder`, `imageVae`, and `videoVae` (required, encodes the base image); Ideogram 4.6 versions use the Ideogram main model, 8B text encoder, and Flux.2 VAE
- `upscale`: requires `upscaler` and `upscalerVae`, whose scales must match; it has no text encoder, main model, or audio VAE
- The DWD Adapter is required only for pi-H3 DWD versions; it appears in the configuration dialog and the summary cards (DWD shows DWD Adapter instead of an empty Video VAE card), and is checked by full preflight on save, engine start, engine switch, and before generation
- DWD (pi-H3 1.5) rules: recommended stacks only offer INT8 / BF16; the checkpoint must contain `adaln_t_table` (pruned) and the audio branch (`audio_patch_proj.weight`), and INT4/W4A8/W4A4/NVFP4 pre-quantized checkpoints are rejected. Steps are limited to 2 / 4 / 8 (top-level `dwdSteps` takes precedence over the adapter filename and only controls the `piflow` schedule — it never renames the adapter file); forces `sampler=piflow`, `cfg=1.0`, `shift=12/3`, omits video VAE, and forbids `window-frames` (including global `extraArgs`) and `cfg>1`
- LoRA rules: strengths preserve `0` (temporarily disabled) and negative values, and always serialize as three segments `file:strength:apply` (`fold`/`branch`/`ref`). `:ref` is offered only on H3 audio-video pages (not Ideogram or H3-Image), limited to one slot and standard LoRA only; `ref-tokens=codec` requires a `:ref` LoRA with strength `>0`. LoHa / DoRA / `.diff` cannot use `branch` (LoKr is allowed); pre-quantized INT4/W4A8/W4A4/NVFP4 checkpoints forbid `fold`. On H3 pages, LoRA safetensors headers are prechecked for `lora_A`/`lora_down` input dimensions on matched block GEMMs (`qkv_proj`/`fc1` 5376, `out_proj` 7168, `fc2` 14336, skipping `adaln` special widths), rejecting non-H3 LoRAs (such as Qwen) at save/check time before engine launch
- Inference cross-checks: `spectral` (`on`/`speed` active modes) conflicts with windowing, `dub`, `extend`, non-linear `guidance`, active `slg`, `remake`, `diff-diffusion=on`, `canvas`/`mask`/`facefix`, `stop-after-step`, `resume-step>0`, `controlnet`, latent upscaler, `keyframe-until>0`, `denoise<1`, samplers outside `lcm`/`euler`/`piflow`/`res_multistep`/`dpmpp_2m`, and `knots` starting away from pure noise. `cfg>1` requires non-empty `prompt-neg`, non-linear `guidance` needs `cfg>1`, `slg` conflicts with `controlnet`, `window-frames>0` forbids `cfg>1` and non-default `guidance`/`slg`, and `remake`/`scene`/`repaint` `knots` must be in `[0,1]`, strictly decreasing and end in `0`. Enforced on both version save and `submitJob`/`generateImage` (submission error code `INFERENCE_PARAMS_INVALID`); when `spectral` conflicts, the UI offers a one-click Turn off spectral button

### Main UI and three-level configuration dialog

- Main UI tabs: First/Last frame / Reference / Text to image / Image edit / Redraw / Long video / Person replacement / Scene replacement / Upscale / Image library / Video library / Engine logs; Long video reuses the current First/Last frame version; Text to image and Image edit each have an independent model version configuration (both use H3-Image as the main model)
- The currently active model tab combines the feature name and current version into one control, for example `First/Last frame | Pika H3 ▾`; clicking the version opens a dropdown where you can switch the current version, open "Modify configuration", or choose "＋ Add model version"
- A fixed "Modify configuration" entry is on the right side of the tab bar. The engine area keeps only a compact "current model + engine status" notice and no longer shows the six-cell file summary
- "Modify configuration" is a three-level dialog: level 1 selects the feature (First/Last frame, Reference, Text to image, Image edit, Redraw, Person replacement, Scene replacement, Upscale), level 2 selects/adds a model version, and level 3 fills in the version name, type, files, LoRA, and parameters
- The "Model configuration" page has a scan bar at the top: it automatically shows the Tela model directory, allows adding a ComfyUI model directory, and refreshes candidates with "Rescan" on the right. Each model file has a candidate dropdown, an absolute-path input, and a "Choose file" button; the file picker starts in the directory of the current path
- The user enters new version names; version names cannot repeat within the same feature. A new version is automatically set as the active version after it is saved and passes checks; for an existing version, after saving you can click "Set as active" in the dialog or switch in the tab dropdown
- The engine area has a compact status row showing the current feature's model version, whether the engine has loaded this model, and the model the engine is actually using; when they differ, it offers "Switch and restart"

### Migration from legacy presets

Older versions used tela's fixed preset files (`presets\dsh-{fl2va,ref2va,viggle-swap,viggle-edit}.txt`). On first load of the new version:

1. First back up the old `studio-workbench.json` to `studio-workbench.v1-backup-<UTC time>.json`
2. Migrate the main model, LoRA, and fixed parameters from the fixed presets and the legacy configuration's `preset` target
3. During migration, search the legacy configuration's model root once for text encoders, VAEs, and upscale models (legacy configuration completion logic; routine scanning is handled by the scan bar at the top of the model configuration page)
4. Generate initial versions for five features, all marked `migrationPending: true`
5. Write `schemaVersion: 2`, and record `migration.from`, `at`, and `backup` in the configuration

The user must check the migration confirmation in the feature's "Modify configuration" and save before the engine preflight passes. Legacy preset files themselves are not modified. On first run (no legacy configuration), only an empty schema 2 configuration is created without model versions; you must click "＋ Add version" in "Modify configuration" to configure the first version.

Migrated legacy default names receive a one-time friendlier naming: `Pika FL2VA` / `Pika Ref2VA` → `Pika H3`, and `pi-H3 DWD` → `Pi H3`; version names entered by users are left unchanged. Afterwards, new versions must have a name.

### Text to image / Image edit split migration

Legacy configurations have only one combined `image` page. The first upgrade performs an automatic one-time migration (marked as `imageEditSplitDone`):

1. The original `image` page and its current version remain unchanged as "Text to image".
2. Create a copy of the current version for `imgedit` (Image edit): keep the name and type; copy `checkpoint`, `textEncoder`, `imageVae`, the `videoVae` selected by the old version (if any), parameters, `migrationPending`, and related role confirmations; clear `loras` and generate a new version id.
3. If `imgedit` already has versions or the old `image` page is empty, nothing is copied; the migration marker is still written to prevent repeats later.

There is no "Copy configuration from Text to image" button; afterwards, LoRA and files are maintained separately for the two pages.

## Feature model configuration API and engine behavior

- `GET /model-config?page=<id>` returns the feature, all versions, version default parameters, validation results, scan candidates, and scan directories (`candidates`, `scanDirs`)
- `GET /model-candidates` returns the current candidates and scan directories; `POST /model-candidates` clears the 30-second cache and forces a rescan. The ComfyUI model directory is saved through `POST /settings { comfyDir }`
- `GET /image-tools` returns the local image generation / editing switch state, ready pages (`readyPages` / `partial`), and notice details; `POST /image-tools { enabled }` requests enabling or disabling, and `POST /image-tools { dismiss: true }` dismisses the workbench notice (mutually exclusive with `enabled`; dismissing an enabled-but-unready state also disables and persists it, while dismissing a partial-ready notice keeps the ready tool enabled). Enabling checks the current versions of `image` and `imgedit` independently and proceeds with a soft notice whenever at least one passes
- `POST /model-config/check` only checks and does not write to disk, with the same request body as save; it returns `version.validation`
- `POST /model-config/save` saves a version; non-`dryRun` saves only write to disk when `validation.ok` is true and otherwise return 400 `MODEL_CONFIG_INVALID` (`dryRun: true` returns check results without writing); the version name is required and must be unique on the page. `confirmMigration` clears the migration marker, `confirmRoles` records user confirmation of unknown roles, and `activate` can be used for new versions
- `POST /model-config/active` switches the current version; returns 409 while a job is in progress
- `POST /model-config/delete` / `duplicate` manage versions; the last version cannot be deleted
- `/state` adds `modelPages` and `promptProfiles` at the top level; the former contains every feature's version list, current version, summary, and configuration fingerprint; the latter is the full prompt style list grouped by feature, including the initial standard style
- `/engine/start` and `/engine/ensure` accept `{ page, versionId? }`; before generation, the client calls `/engine/ensure` first. When the engine is idle and the target differs, or the configuration of the same version has changed, it stops the old engine and starts a new one; switching is refused while jobs are running. `POST /jobs` also validates `body.page` (`fl`/`ref`/`remake`/`scene`) and the target version's `fingerprint`/`launchSignature`: on mismatch it switches safely via serialized `startEngine` (409 when busy), and concurrent `/jobs` requests are serialized so jobs never land on another model's session
- The engine session stores `pageId`, `versionId`, `kind`, and `fingerprint`; requests strictly use the current configuration
- Pre-generation checks include the feature's visible roles, hidden additional roles such as DWD Adapter, LoRA files, and migration confirmation; any failed check returns a structured `MODEL_CONFIG_INVALID` preflight error, and the client opens a configuration check dialog

The legacy `/preset-config`, `/preset-save`, and `/switch` routes are temporarily kept for compatibility/migration, but the new UI no longer calls them.

## Launch command

The plugin generates a runtime preset inside the profile for the current version (`studio-runtime\<page>-<versionId>.txt`) containing only non-model-path parameters and `checkpoint=...`, then passes the model files explicitly:

```
tela serve --preset <runtime preset> --quant text=auto
           --quant vae-video-dec=<int8|int4|fp16>
           --video-vae <version video VAE> --video-vae-decode <version video VAE>
           --audio-vae <version audio VAE> --text-encoder <version text encoder>
           --listen 127.0.0.1:8765
           [--dwd-adapter <version DWD Adapter>]
           [--lora <path:strength:fold|branch|ref> ...]
           [--vram-budget <x>gb] [--gpu-limit <n>%]
```

Versions with `kind=dwd` do not pass `--video-vae` and do not pass video decode quantization. Normal video versions pass the same version's video VAE to both the encoder and decoder; decode precision is chosen by filename as int8 / int4 / fp16. Note `int4` decode (including automatic inference from an `int4` VAE filename) is rejected on `compute_cap >= 9.0` (`sm_90` and newer, including RTX 50-series) by both settings-save and pre-startup gates, which prompt for `int8`/`fp16` instead; `nvfp4`/`fp4` quantization is limited to `sm_120`/`sm_121`. Engine settings disable hardware-incompatible `--quant` options live based on the current GPU's `compute_cap`; `metadata` is only passed to standalone upscale `tela render`, never to `serve`, and changing it does not restart the engine.

The child process environment includes `TELA_MODELS`, `COMFYUI_MODELS` (when a ComfyUI directory is set), `TELA_CACHE`, and `TELA_SPILL_DIR`; tela's `bin` directory is prepended to `PATH` so tela can find ffmpeg/ffprobe. **`--quant dit=` is not passed**; tela determines the precision automatically from the checkpoint.

Since Tela 0.5.22, the multipart form fields `audio` / `audios` on `/v1/videos` are preferentially treated as audio reference assets. All of the plugin's video jobs (First/Last frame, Reference, Long video, Person replacement, Scene replacement) share `submitJob`, and the audio mode is sent through the `options` field (for example, `options=["audio=generate"]`) instead of sending an `audio` field directly; audio assets are still uploaded through `ref`. Passing `--video-vae-decode` explicitly avoids Tela falling back to the flat VAE filenames in its own model root.

## Long video implementation

- Front-end state is stored in `localStorage['studio-workbench.long.v1']`: name, clip 1 first frame, overall idea, `mode` (`auto` by default / `manual`), `plan`, `planMode` (`text` / `firstframe`), manual segmented script, manual clip list (prompt + seconds), aspect ratio/resolution/audio. Switching modes does not delete the other mode's content
- Fixed harness: `longfilm-harness.js`; fixed skills: `skills/long-video/`
- AI dynamic mode:
  - `POST /long-video/plan { mode, idea, first?, language? }`: planning uses the current DSH chat model and chooses 2–12 clips and each clip's frame count. Every `frames` value must be `5 + 17n` within 5–362 (24 fps; 362 frames ≈ 15.08 s). The plan JSON contains characters/setting/lighting/camera/audio/anchors/segments; anchors number at least 3; validation failures get at most one repair. The planning stage does not use the `long` prompt style
  - `POST /long-film/start` dynamic requests carry `dynamic: { plan, mode, idea, promptProfileId }`: the server re-validates the plan and sets each `shot.frames` to the plan's frame count; `shots` length must match the plan; each shot's `size` is still supplied by the front end
  - Segment writing: before submitting each clip, `runLongFilm` calls `writeLongVideoSegmentPrompt` with the fixed skills, plan, original user idea, fixed H3 rules, and the current `long` prompt style. Before writing, Markdown sections of the style extra whose headings describe output modes, output formats, or bilingual delivery are removed for this long-video context only; the original style file is unchanged. Clip 1 in first-frame mode sends the user's first frame; clip 1 in text mode sends no image and follows the plan; later clips send the previous clip's real last frame. The model observes the actual image (if any), outputs `start_observation`, and then writes the clip's three-part prompt. The plan's clip count and frame counts are fixed
  - Each segment output must strictly contain `start_observation`, `integrated_multimodal_description`, `overall_soundscape`, and `non_diegetic_music`; the harness validates `[Shot 1]`, later `[Shot N] At MM:SS.mmm` timestamps, timestamps remaining within the clip duration, absence of `片段N：`, absence of `<Picture N>/<Video N>/<Audio N>` reference tags, and plan anchors. Anchors are checked across all three H3 fields (visual anchors in the visual field; audible anchors in the sound fields); with an actual image, only anchors present in the actual observation are hard-required, and the text-only first clip requires all anchors. Each segment gets at most one repair; if it still fails, the long video stops and completed clips are kept
  - There is no single long-script 6000-token cap: planning uses `maxTokens: 6000` and segment writing uses `maxTokens: 6000`; each call writes only the plan or one segment. `finish` reasons and usage are logged; an invalid-JSON repair omits the malformed output and runs at a lower temperature
  - The `longFilm` snapshot adds `prompts`, `currentPrompt`, and boolean `dynamic`; the front end shows generation stages and lets the user expand "Actual prompts for this run"
  - `firstframe` mode: when the first frame is missing, the front-end button remains clickable and reminds the user to upload it; `/long-video/plan` returns 400; dynamic start also blocks. Planning, clip 1 writing, and generation use that first frame. `text` mode: planning does not read the first frame, and dynamic start forcibly clears it for clip 1, so clip 1 has no image. The dynamic long-video flow does not check model vision capability; if the model cannot read images the call fails without silent downgrade
- Manual mode:
  - Keeps the old script-splitting / per-clip editing flow; the UI shows 0.2–15 seconds per clip (5–15 seconds recommended), and actual frames are rounded to `17n+5`; it requires 2–12 clips with a prompt each. The first frame is optional and used for clip 1
- Long video reuses the currently active version of the "First/Last frame" feature; both manual and dynamic starts first ensure the engine is using that FL2VA version
- The background job `longFilm` runs serially:
  1. The first clip uses the user's first frame only in dynamic `firstframe` mode; manual mode keeps its optional first frame; later clips use the previous clip's real last frame as their first frame
  2. Last-frame extraction uses `ffmpeg -sseof -0.5 -i <source> -vf reverse -frames:v 1` to guarantee the real final frame (avoiding jumps and stutters at the seam); on failure it falls back to the old method
  3. After each clip completes, the long video flow saves it (to avoid duplication with auto-save), then submits the next clip
  4. After all clips finish, merges them with `concatVideos`: first `-f concat -c copy`, falling back to `libx264 crf16 + aac` on failure
  5. Output is named `<name>` or `长视频-MMDD-HHmm`, with clips named `<name>-01` and so on; merged results are marked `source: 'long-video'` in the index
- Supports `POST /long-film/cancel`: immediately cancels the current running/queued clip (upstream `DELETE` plus waking sleep timers) and stops remaining clips, keeping completed clips; if the engine does not confirm the current clip stopped, the UI honestly notes the current clip may still be generating (and can be canceled again). Calling it when nothing is running and no segment is unconfirmed returns `{ alreadyStopped: true }`; if the current clip has not yet confirmed stopping, calling again retries cancelling that specific clip and returns `segmentCancelRetried: true` (the notice clears once confirmed); state is in `/state` and the SSE `longFilm` field
- Section 4 of the long-video page shows the current running status plus the latest completed long video; in dynamic mode it can also show the actual prompts for the run

## Viggle Remake (Person replacement / Scene replacement)

- Pages: Person replacement (`remake`) uses the Viggle Remake swap LoRA and has a fixed set of 4 reference slots; 1–4 images can be filled. Scene replacement (`scene`) uses the edit LoRA, with up to 2 target frames. Tela 0.6.1 resamples the guide video to 24 fps and rounds output frames up to `17n+5`, so the UI relaxes strict 24 fps / `17n+5` hard errors and checks only that guide duration covers target frames (with 0.1 s tolerance); 3–12 seconds is still recommended, with optional one-click 24 fps / trim tools.
- The reference slots share `ImageSlot` / `ImageBox` interactions with First/Last frame: click to focus and set the paste target, drag in to replace, upload/replace, hover to enlarge, and clear; images received by the Person replacement / Scene replacement root node go into the currently selected slot, otherwise the next empty slot, and into the last slot when all are full; the guide video drop zone stops event bubbling.
- Reference images are numbered `<Picture 1>`… by the actual order of filled slots; empty slots are neither numbered nor submitted; `refs` and `pins` include only filled slots when submitting. Person replacement and Scene replacement states have fixed 4 / 2 slots respectively and load old drafts; invalid paths clear the corresponding slot. Person replacement requires at least 1 and at most 4 reference images, with no pairing or fixed roles; both AI image prompt and submission check for at least one image.
- The Person replacement “AI image prompt” reads the user's explicit mapping under Target and reference mapping (it never guesses from left/right or upload order), then calls `/remake/prompt` (`idea`, `guide`, `refs[]`, `language`, `seconds`, `skillNotes`; `skillNotes` is capped at 4000 characters). The harness first asks the current DSH vision model to plan, identify the video principal people, and validate the mapping; it then loads the fixed base / scenario skills in `skills/person-swap` plus the editable `skillNotes`, and the model writes the official MiniMax-H3 six-section bodies itself. The harness then checks the six sections, tags, reference use, target / preserved subjects, and prohibited instructions, with at most one automatic repair. The model is not given tools. The generated prose is always English (`language` only affects user-facing messages); the original target's `targetTraits` are no longer extracted or injected. When the chat model cannot read images the action reports an explicit error and manual writing remains available. Scene replacement still uses the six-part template.
- Pin frames: the API's `--pins` is optional; the official [Viggle Remake PROMPTING.md](https://huggingface.co/Viggle/Viggle-Remake/blob/main/PROMPTING.md) explains that without a pin the reference image is only "set the look" and the model decides placement, so pin frames when there is a shot cut or composition matters. Person replacement reference images therefore usually don't need pin frames; for Scene replacement, setting the target frame's pin to its source frame number is recommended. Tela CLI's [`--pins`](https://github.com/sfumato-ai/tela/blob/main/docs/cli.md) is also optional, and current submission validation does not require a pin for Scene replacement. In the UI, Person replacement pin frames are inside the "Frame lock" section, while Scene replacement pin frames are shown directly below the target frame.
- Generation results share `renderTaskPanel` / `JobRow` with First/Last frame: the job panel filters by name prefix (`人物替换|换人|person-replacement-|person-swap-` for Person replacement, `场景替换|换场景|scene-replacement-|scene-change-` for Scene replacement) and offers the same set of actions: preview, save, discard, open folder, Continue from last frame, Continue reference, and so on; First/Last frame still attributes results to clips by `source`.
- The Person replacement page shows running or queued jobs separately from completed/failed/canceled results. Clear draft calls `POST /jobs/clear` (`kind: 'remake'`) to hide only terminal Person replacement results; running or queued jobs stay. Running or queued jobs can be stopped immediately with Cancel (marked Canceled, then Discard to remove the record); already generated files are not deleted.

## Video library, continuation, and merging

- The Video library lists mp4 files in the output directory and supports playback, locating in folder, deletion, pagination, and selection
- "Continue from last frame" / "Continue reference": calls `POST /extract-last-frame` to extract the real last frame into `input`, creates a new shot at the **top of the list** on the First/Last frame / Reference page (filling the frame into the first frame or reference image 1), and scrolls to the top
- "Merge selected": the dialog allows moving up/down/removing entries and calls `POST /concat` in order; only files in the output directory are allowed; the resulting filename is `长视频-MMDD-HHmm` and it is written to the index
- Unified player: all features share `VideoModal`; playback always goes through `/clip?path=<full path>` (unsaved temporary results use `/preview?id=`), and the `/file` route has been removed. The player first fetches the complete video/audio into a Blob and hands playback to native `<video controls>` / `<audio controls>`, so click/drag seeking no longer depends on browser buffering decisions for streamed Range. Full-file loading uses temporary memory proportional to file size; loading, media decode errors, and retry are handled in the same player, and switching items remounts it

## Upscale

- Supports **Auto (`auto`) / HTTP standalone (`http`) / CLI exclusive (`cli`)** modes: while the main engine is running, `auto` routes directly to HTTP `/v1/videos` standalone upscale (omitting `model`/`prompt`, no engine stop needed); when stopped, it runs a separate `tela render` process. Chained upscaling (`upscalerVersionId`/`upscalerSpec`, incompatible with latent two-stage) is also available on generation APIs
- Supports per-job version (`modelId`), `scale`, and quantization/advanced modifiers (RelayVSR: `detail`/`interval`/`seed`; SeedVR2: `color-fix`/`batch`/`overlap`/`tile`/`tile-overlap`/`noise`/`seed`), validated and serialized by `src/server/upscale-rules.js` as `bare_model_id`; RelayVSR strictly checks `__metadata__.config.upscale_factor`
- H3 latent upscaling supports 5 modes (`split`, `refine`, `upscale_only`, `same_size`, `refvsr` TaoMate-RefVSR 2K), auto-detected via `spatial_residual.*` tensor keys; `POST /upscale/clear` cleans finished records while preserving in-flight HTTP cancellations
- Upscale versions using remote `hf://` / `https://` URLs require CLI exclusive mode or local cached files
- The upscale version is validated before queueing; if migration is unconfirmed or files are invalid, it returns a preflight error instead of queueing first and failing later
- Output naming: `<source filename>_upscale<N>x.mp4`, with `_2` added on name collisions; the UI truncates overly long source names to 28 characters
- Upscale results automatically enter the Video library; start/cancel/failure states are written to `<installation folder>\studio-upscale-run.json`, so leftover processes can be identified after the plugin reloads
- Upscale tasks are listed newest first by creation time; running, queued, completed, failed, and recovered tasks share this ordering

## Prompts

- Prompt styles are grouped by `fl` / `ref` / `long`; users can create, modify, copy, and delete styles. They are saved to `%DSH_PROFILE_DIR%\studio-prompt-profiles.json`; when the file does not exist, `/state` returns an editable initial "Standard H3 prompt expansion" (default IDs `default-{fl,ref,long}-standard`). `GET /prompt-profiles` reads them, and `POST /prompt-profiles/save { profiles[] }` saves the full list, with at least one style per group. The dropdown next to AI expand selects the current style; the manager is reachable from "Prompt management" at the top right of the prompt area or "Manage prompt styles…" in that dropdown, with the structure feature tabs → style list → style details. The current `profileId` is stored in `localStorage['studio-workbench.prompt-prefs.v1']` (the body language is no longer saved).
- `/prompt`: `mode=expand` expands / `mode=format` formats into the standard format; `pipeline=fl2va` uses three parts and `ref2va` uses six parts; when the current DSH model can read images, reference images / first/last frame images are attached; otherwise the `note` says "only text was used". `expand` receives `promptProfileId`; `format` does not apply a style. For every video mode, expanded prompt prose is fixed to English, and the selected style cannot change the prose language; H3 fields and tags stay unchanged.
- `/long-video/plan`: AI dynamic planning endpoint; accepts `mode` (`text` / `firstframe`), `idea`, `first` (required in first-frame mode), and `language`; uses the fixed plan skill and the current DSH chat model, exposes no tools, and does not check model vision capability; returns the plan JSON plus planning metadata; validation gets at most one repair
- FL2VA three-part format:
  - `integrated_multimodal_description: [Shot 1] ...`; one or more shots are allowed, and subsequent shots use `[Shot 2] At MM:SS.mmm, ...`
  - `overall_soundscape:` and `non_diegetic_music: N/A`
- Ref2VA six-part format: `subject_definitions` / `summary` / `retention_analysis` / `detailed_description` / `overall_soundscape` / `non_diegetic_music`
- Official H3 requirements (from `h3-prompt-writing`): field names and order, shot labels and time notation, reference tags, official English body text, retaining the original text of narration/dialogue/lyrics/signage/on-screen text, and describing per shot while avoiding plot summaries and duration mismatches. The official FL2VA guide usually prefers a single shot; use multiple shots when the user explicitly requests it or the story/overall idea explicitly describes shot cuts or shot changes; Ref2VA can use multiple shots. Long video clip markers and frame continuation are plugin conventions and are shown separately.
- Safety boundaries for prompt styles: custom style requirements can change content, style, and shot preference, but cannot change H3 field names, output structure, structure tags, time notation, the prose language (fixed to English for every video mode), or original-text retention rules. Long-video segment writing removes Markdown sections of the extra whose headings explicitly call for output modes, output formats, or bilingual delivery from that context without modifying the style file. The standard style no longer presets the plugin's old default requirements.
- Save flow: the client runs full validation before saving and only calls `/model-config/save` to write and close when checks pass; on failure it shows specific errors and blocks saving (the `/model-config/save` backend also rejects non-`dryRun` versions with `validation.ok === false` with `MODEL_CONFIG_INVALID`), never writing half-configured drafts

## Panel API (prefix `/api/studio-workbench`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/state` | Full snapshot: engine, jobs, finished clips (with probe/meta), `modelPages`, `promptProfiles`, logs, telemetry, `longFilm` |
| GET | `/events` | SSE long connection that pushes engine/job/upscale/long video progress |
| GET | `/settings` / POST `/settings` | Read or save engine settings (includes `previewMode`, quantization gates, `extraArgs`, and cross-version warnings `extraArgsVersionWarnings`) |
| GET | `/model-config?page=` | Read feature versions, defaults, and validation results |
| GET / POST | `/image-tools` | Read or toggle the DSH local image generation / editing switch, or dismiss its notice (`{ dismiss: true }`) |
| POST | `/model-config/check`, `/model-config/save`, `/model-config/active`, `/model-config/delete`, `/model-config/duplicate` | Pre-save check, save, switch, delete, and duplicate model versions |
| GET | `/preset-config` / POST `/preset-save` | Legacy fixed-preset configuration compatibility endpoints (not used by the new UI) |
| POST | `/scan` | Rediscover tela and run doctor |
| POST | `/engine/start`, `/engine/ensure`, `/engine/stop`, `/free` | Start (optionally specifying feature/version), ensure the target configuration is running, stop, release VRAM |
| GET | `/update` | Read-only check for a new tela version |
| POST | `/switch` | Legacy preset-switch compatibility endpoint (not used by the new UI) |
| POST | `/install-tela`, `/install-tela/cancel` | One-click tela installation (requires `dir`) and cancellation; the automatic ffmpeg stage is aborted by the same cancel request |
| POST | `/install-ffmpeg`, `/install-ffmpeg/cancel` | Automatic ffmpeg/ffprobe installation and cancellation |
| POST | `/resources` | VRAM / GPU limits |
| POST | `/autosave` | Auto-save switch |
| POST | `/jobs`, GET `/job`, POST `/save` | Job submission (verifies target session; supports `canvas`/`mask`/`dub`/`extend`/modifiers/ControlNet/RefMod/Dials/`window_*`/`shots`/`preview`), lookup, and save |
| POST | `/jobs/remix` | Submit a remix job from a completed video task (`/v1/videos/{id}/remix`), inheriting model/size/frames |
| GET | `/preview-frame`, GET `/job-events` | Fetch live preview PNG frame (`X-Tela-Preview-*` headers) and proxy `/v1/videos/{id}/events` SSE stream |
| POST | `/jobs/cancel` | Immediately cancel a queued or running video job (when upstream `DELETE` succeeds or is already 404, finalizes locally as `cancelled` and records cancel history once; completed jobs are never canceled and their video is kept) |
| POST | `/discard` | Discard a job record: non-terminal (running/queued) jobs return 409 `JOB_STILL_ACTIVE`; only terminal jobs are removed (if upstream temp cleanup fails, the local record is still removed and `engineCleaned: false` is returned) |
| POST | `/jobs/clear` | Hide terminal Person replacement results (`kind: 'remake'`); running or queued jobs stay |
| GET | `/outputs` | Finished-clip pagination (with probe, meta) |
| POST | `/delete-file`, `/delete-files`, `/reveal` | Delete finished clips and reveal them in Explorer |
| POST | `/upload` | Upload images/videos/audio to the input directory |
| GET | `/image`, `/clip`, `/preview` | Read images, stream local videos (Range), and preview temporary results |
| GET | `/frame-count`, `/audio-meta`, `/clip-meta` | Actual frame count, reference audio duration, and whether a video has an audio track |
| POST | `/extract-frame`, `/extract-last-frame` | Extract a base image by frame number and extract the last frame (for continuation) |
| POST | `/video-tool` | ffmpeg tools: `fps \| trim \| transcode \| frames \| normalize` |
| POST | `/concat` | Merge videos in the output directory (copy → reencode) |
| GET | `/upscalers`, POST `/upscale`, POST `/upscale/cancel`, POST `/upscale/clear` | List upscale models/versions, submit (supports `modelId`/`scale`/`modifiers`/`mode: auto|http|cli`), cancel, clear finished records |
| GET | `/refmods`, GET `/dials` | List baked/local RefMods (merged with `GET /v1/refmods`) and Dials |
| GET | `/refmods/bake/status`, POST `/refmods/bake`, POST `/refmods/bake/cancel` | Status, start, and cancel for async `tela refmod` baking |
| POST | `/prompt` | Prompt expansion/formatting |
| POST | `/remake/prompt` | Use the current DSH model to plan, write the six-section prompt from the person-replacement skills, and validate it |
| POST | `/long-video/plan` | AI long-video planning: chooses 2–12 clips and 5–362 frames each (`17n+5`); text or first-frame mode; fixed plan skill; at most one repair |
| GET / POST | `/prompt-profiles` / `/prompt-profiles/save` | Read or save prompt styles |
| POST | `/long-film/start`, `/long-film/cancel` | Start long video generation (supports `execMode: 'concat' | 'windowed' | 'shots'`; `concat` carries `shots`/`dynamic`, native modes carry `nativeSpec`) / immediately cancel the current clip and stop remaining clips |
| POST | `/check-paths` | Clean up references to files that no longer exist from browser drafts |
| POST | `/diag` | Client writes errors into the Host log |

## Known limitations

- tela 0.6.1: `/v1/videos` does not accept local paths; images/videos/audio must be uploaded (multipart without modifiers; JSON `data:` URI objects when reference modifiers are used); the multipart `audio` / `audios` fields are reserved for audio assets. **0.6.1 upstream defect (fixed in 0.6.2+)**: `POST /v1/videos` with image `job.refs` or `POST /v1/images/edits` with reference images (including multipart `image`) triggers `cannot upgrade shared ledger gate` (see `AGENT.md`); `first_frame` / `last_frame` and canvas-only redraw are unaffected, while image-edit reference images have no equivalent bypass on 0.6.1—upgrade to 0.6.2+ to use them normally
- Video cancellation (updated per Tela 0.6.1): `DELETE /v1/videos/{id}` supports both `queued` and `in_progress` jobs (upstream immediately removes the job from its queue and table and returns 200, so subsequent `GET` returns 404; on 200/404 the plugin marks local state and history `cancelled`, and when upstream rejects with 409 it never fakes cancellation). The image `/v1/images/*` endpoints are synchronous and have no `DELETE` cancel endpoint, so in-flight image generation cannot be canceled mid-request
- **Full `v0.6.1` adaptation baseline implemented** (see `docs/MODEL_ADAPTATION_GAPS.md`): HTTP chained/standalone upscaling and modifiers, 5 H3 latent modes (incl. TaoMate-RefVSR 2K), ControlNet-Union / RefMod (with baking) / Dials, video inpainting/`dub`/`forced:START-END` audio window lock/`extend`, native `windowed` and `shots` long video, `remix` / live `preview` frames and SSE, HF Hub cache scanning (`HF_HUB_CACHE`/`HF_HOME`), remote `hf://`/HuggingFace/Civitai URL model slots, generalized safetensors header variant detection, and full global `extraArgs` × version preset cross-conflict validation
- Legacy routes such as `/file` and `/open-presets` have been removed
- Whether "AI expand" can read images depends on whether the current DSH model supports image input; when it does not, it displays "only text was used". The new long-video planning and segment writing do not perform this check: first-frame or real-last-frame images are sent directly to the current model, and a model that cannot read images returns an error instead of silently downgrading
- Long video `concat` (last-frame stitching) mode supports only FL2VA versions; native `windowed` and `shots` modes support both FL2VA and Ref2VA
- Remote URL model slots download once at engine startup (or CLI) and cache locally; HTTP requests never download. Uncached remote URLs combined with `--offline` are blocked at preflight
- After modifying a feature version's files/parameters, if the engine is idle, it restarts automatically on the next generation or manual start; while jobs are running, wait for them to finish before switching the current version
- Actually switching models in the engine still requires a restart and weight loading (usually about 30 seconds); the plugin does not interrupt running jobs
