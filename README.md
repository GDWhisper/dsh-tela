# Creative Studio

Unofficial Windows plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) that installs, configures, and drives the local [tela](https://github.com/sfumato-ai/tela) (MiniMax-H3 / H3-Image) engine from a DSH panel.

English | [中文](README.zh.md)

## Features

- **Video generation** — first/last-frame (with optional extra refs), reference image/video/audio (up to 16 each with `size`/`window`/`prompt_only` modifiers and `pins` precheck), video inpainting (`canvas` + `mask` + `denoise` + `facefix`), `dub` audio replacement, `forced:START-END` audio window lock, `extend` continuation, ControlNet-Union v2, RefMod (with in-app baking), Dials, long video (AI/manual ffmpeg concat, native `windowed` streaming, and up to 64-shot `shots` storyboards), person replacement (AI read-image harness or visual RefMod), and scene replacement; active video jobs support immediate Cancel, live preview frames / SSE progress, and one-click `remix`
- **Image generation** — text-to-image (1–10 images per request with derived seeds, PNG/JPEG/WebP output and quality setting), reference-image editing (up to 16 reference images), and canvas redraw (MiniMax-H3-Image, Ref2VA still, and Ideogram 4.6), with an image library; optionally expose `studio_generate_image` / `studio_edit_image` to DSH chat from the top hardware-status switch
- **Upscaling and libraries** — RelayVSR x2/x4 and SeedVR2 3B/7B Sharp pixel upscaling (HTTP standalone without stopping the main engine, or CLI exclusive mode, plus chained upscaling and quantization/advanced modifiers), 5 H3 latent upscaling modes (including TaoMate-RefVSR 2K), video library, image library, and persistent generation history
- **Inspiration tab** — browse POSE & CHARACTER Atlas character cards, poses/depth maps, clothing, and portraits; favorite items or send them into any workflow (requires the Atlas MCP server configured in DSH). Content safety stays locked to SFW safe mode by default; the developer-mode setting that reveals it requires a signed-in local GitHub CLI (`gh`) and a star on this repository, is rechecked on demand after 10 minutes, and re-locks when DSH restarts (an inconclusive network check keeps an already verified session).
- **AI prompt tools** — prompt expansion, long-video planning, and per-segment writing through the chat model configured in DSH, with editable per-function prompt styles
- **Model configuration** — one-click tela/ffmpeg install or point at an existing `tela.exe`; per-function model versions scanning Tela, ComfyUI, and HuggingFace Hub caches (`HF_HUB_CACHE`/`HF_HOME`), remote `hf://` / HuggingFace / Civitai URL model slots (downloaded once at engine startup, never on HTTP request), safetensors header variant detection (prevents renamed-file bypasses), full global `extraArgs` × version preset cross-conflict matrix, pi-H3 DWD / LoRA overlay, FastH3 Omni, AnyFlow 2.0, LightX2V 8-step, Plato Key + 2B/4B/8B encoders, LoRA rules, `spectral`/`guidance`/`slg`/`cfg` cross-checks, required Video VAE for non-Ideogram image edit/redraw, and per-GPU compute-capability `--quant` gates
- **Monitoring** — engine logs, VRAM/RAM usage, live preview frames, running jobs, and progress in the panel; English / Chinese UI

## Screenshots

![First/last-frame panel](assets/screenshots/01-first-last-frame-en.png)

<details>
<summary>More screenshots</summary>

![Long-video panel](assets/screenshots/02-long-video-en.png)

![Model configuration](assets/screenshots/03-model-settings-en.png)

![Video library](assets/screenshots/04-video-library-en.png)

![Text-to-image panel](assets/screenshots/06-text-to-image-en.png)

</details>

> Model-configuration and video-library screenshots show paths from a development machine.

## Requirements

- **Windows only** (the plugin uses PowerShell and Windows commands)
- DSH `^0.3.0-rc.2 || ^0.4.0-alpha.1` (tested with DSH 0.3.0-rc.5)
- A supported NVIDIA GPU and driver (see tela's hardware requirements)
- tela (tested with 0.6.1), ffmpeg/ffprobe, and MiniMax-H3 / H3-Image model files — none are bundled
- Optional: GitHub CLI (`gh`, signed in) and a star on this repository — required to unlock developer mode and adjust the Inspiration SFW setting

## Quick start

1. Install DSH on Windows, then add the plugin in any of these ways (or paste the name/URL into **Plugins → Add plugin**):

   ```bash
   dsh plugin add dsh-studio            # npm package (once published; repository currently at github:GDWhisper/dsh-tela)
   dsh plugin add github:GDWhisper/dsh-tela
   # or download the .tgz from the latest GitHub Release and pass its URL to `dsh plugin add`
   ```

2. Enable the plugin and open **Creative Studio** in the left sidebar. Use **Download and install in one click** to install tela and ffmpeg, or point **Engine settings** at an existing `tela.exe`.
3. Open **Model downloads** beside **Documentation** (or [docs/MODELS.md](docs/en/MODELS.md)) and download the models for your GPU tier. They can live anywhere; compatible files already under a ComfyUI folder can be reused.
4. In a function, click the version beside the tab or **Modify configuration**, add a version with **＋ Add version**, and set its file paths (candidate dropdown, file picker, or typed path). A fresh install starts with no model versions; see [docs/INSTALL.md](docs/en/INSTALL.md) for the full walkthrough.

> **H3-Image warning:** the ordinary ComfyUI / Comfy-Org NVFP4 H3-Image DiT (e.g. `diffusion_models/minimax_h3_image_pruned_nvfp4.safetensors`) is **not compatible with Tela**, even though the filename says NVFP4. Use the Tela-supported H3-Image weights listed in [docs/MODELS.md](docs/en/MODELS.md); Tela NVFP4 requires a Blackwell GPU (RTX 50-series / RTX PRO 6000 / GB10), RTX 30/40 must use INT8 or INT4.

## Documentation

Detailed guides are in [docs/](docs/) — English in `docs/en/`, Chinese in `docs/`:

- [INSTALL](docs/en/INSTALL.md) — installation, engine setup, and first-run configuration
- [MODELS](docs/en/MODELS.md) — model download links (Hugging Face + domestic mirror) grouped by feature
- [DETAIL](docs/en/DETAIL.md) — every workflow: audio modes, prompt styles, AI harnesses, libraries, troubleshooting
- [AGENT](docs/en/AGENT.md) — notes for agents driving the panel
- [CHANGELOG](CHANGELOG.md) — full version history

## Network and data

Everything runs locally and talks to a local tela HTTP server. The plugin uses the network only to: fetch tela release info and archives from GitHub (SHA-256 verified, mirror-preferred) and ffmpeg from its upstream sources, when you request an install; open the model download links you choose; and send prompt text plus attached/extracted reference frames to the DSH chat model provider when you use AI expansion or long-video planning. There is no separate analytics or telemetry service. Generated files, logs, and caches stay in the folders you select. Review the code before running it on a shared machine.

## Limitations

- Windows only
- Switching functions, model versions, or model files requires an engine restart (about 30 seconds); the panel switches automatically before the next generation when no job is running
- Model validation, upscaling, and engine start can take a long time and depend on the local GPU and files

## License

- Plugin code: **Business Source License 1.1 (`BUSL-1.1`)** — see [LICENSE](LICENSE). Free for personal/non-commercial use, academic/non-profit research, non-production evaluation, and production use with Total Finances under USD $1,000,000 (with a 60-day growth grace period); automatically converts to **Apache-2.0** four years after release (`2031-01-02` for this release). For commercial licensing above the threshold or excluded hosted services, contact [gdwhisper@protonmail.com](mailto:gdwhisper@protonmail.com).
- Prior releases and upstream fork notices: see [NOTICE](NOTICE) (portions derived from `gjunyoung/dsh-tela` remain under the MIT License; releases published prior to the switch remain under their originally distributed licenses).
- [tela](https://github.com/sfumato-ai/tela) is a separate ScrapeGraphAI Inc. (Sfumato AI) project under the Business Source License 1.1; your use of tela is governed by [its license](https://github.com/sfumato-ai/tela/blob/main/LICENSE).
- MiniMax-H3 / H3-Image weights and other model files are distributed by their respective publishers under their own licenses. Do not redistribute them unless the applicable license allows it.

## Acknowledgements

This project began as a fork of [gjunyoung/dsh-tela](https://github.com/gjunyoung/dsh-tela), originally created by **gjunyoung**, and has since evolved independently in this repository. Thanks also to [Sfumato AI](https://github.com/sfumato-ai/tela) for the tela engine, and to the publishers of the MiniMax-H3 / H3-Image model weights.

## Development

Plain JavaScript for the DSH Host and Client, no runtime dependencies and no install-time build scripts:

- `index.js` — host wiring and Cordis lifecycle; backend features live in focused ES modules under `src/server/` (routes in `src/server/routes/`)
- `src/client/` — panel source; `client.js` is generated from it by `npm run build:client` (do not edit `client.js` directly)
- `locale/` — plugin-manager metadata; `docs/` — detailed documentation (English in `docs/en/`, Chinese in `docs/`)

```bash
node --check index.js
npm run build:client   # rebuild client.js from src/client/
npm test               # node:test suites under test/
```

---

Repository: <https://github.com/GDWhisper/dsh-tela> · [Latest release](https://github.com/GDWhisper/dsh-tela/releases/latest) · npm: [dsh-tela](https://www.npmjs.com/package/dsh-tela) · [Changelog](CHANGELOG.md)

> **Unofficial community project.** Not affiliated with, sponsored by, or endorsed by Sfumato AI / ScrapeGraphAI Inc. This repository does not include tela source code, tela binaries, or model weights; those keep their own licenses (see [License](#license)).
