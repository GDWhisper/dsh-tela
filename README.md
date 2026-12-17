# Tela Workbench

Unofficial Windows plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) that installs, configures, and drives the local [tela](https://github.com/sfumato-ai/tela) (MiniMax-H3 and H3-Image) engine from a DSH panel.

> **Unofficial community project.** This plugin is not affiliated with, sponsored by, or endorsed by Sfumato AI / ScrapeGraphAI Inc. "tela", "MiniMax-H3", and other names are the property of their respective owners. The plugin does not include tela source code, tela binaries, or model weights.

English | [中文](#中文)

Repository: <https://github.com/gjunyoung/dsh-tela> · Latest release: [v1.0.1](https://github.com/gjunyoung/dsh-tela/releases/tag/v1.0.1) · npm: [dsh-tela](https://www.npmjs.com/package/dsh-tela)

## Features

- Install or update tela and ffmpeg into a folder you choose, and detect an existing tela installation
- Configure the engine and per-function model versions with explicit absolute paths, saved LoRAs, and sampling parameters
- Choose the model version beside the active function tab; **修改配置** opens a three-level dialog: function → model version → files and parameters
- Generate clips with:
  - first/last-frame conditioning
  - reference images, videos, and audio
  - segmented long videos with automatic segment-to-segment chaining and merging
  - person swap (Viggle Remake): natural-language or six-section prompts; identity reference images work without pinned frames
  - scene change (Viggle Edit): pin target frames to their source frames when composition must be locked; unpinned images are references only, and the model chooses where they land
- Text-to-image, reference-image editing, and canvas redraw with MiniMax-H3-Image / Ref2VA; results are saved in the image library
- Viggle reference slots and result task lists use the same image-slot and job-row behavior as the first/last-frame page
- Upscale existing clips with RelayVSR; the model version includes the upscaler and its matched VAE
- Video library: playback, reveal, delete, merge selected clips, continue from the last frame, auto-save, thumbnails, and run metadata
- AI prompt expansion and long-video script drafting through your configured DSH chat model, with per-function prompt styles; the standard H3 style follows the official h3-prompt-writing rules, while custom styles can add their own requirements, including explicit prose-language and shot preferences; format conversion does not apply prompt styles
- Prompt styles are selected from the prompt-style button beside AI expand; the style menu bottom opens the manager for creating, editing, copying, and deleting per-function styles. H3 structure, labels and original-language preservation are read-only, and no extra optional requirements are preloaded into the standard style
- Model-config saves check before writing; passing checks save and close, while failures let you return to editing or save a draft and close
- English / 中文 interface; new generated files use default names in the selected language
- Monitor engine logs, VRAM/RAM usage, running jobs, and progress from the panel

## Changelog

The complete v1.0.1/v1.0.0 change list is in [CHANGELOG.md](CHANGELOG.md).

- **v1.0.1** — npm publication (`dsh-tela`), complete changelog and release notes, README install updates; runtime code is unchanged from v1.0.0.
- **v1.0.0** — per-function model versions and migration; H3-Image text-to-image, image-to-image and redraw plus the image library; reference-audio labels and extra audio; prompt normalization and per-function prompt styles; model download guide with the H3-Image NVFP4 warning; UI and documentation updates.

## Screenshots

English UI:

![Tela Workbench first/last-frame panel in English](assets/screenshots/01-first-last-frame-en.png)

![Tela Workbench long-video panel in English](assets/screenshots/02-long-video-en.png)

![Tela Workbench video library in English](assets/screenshots/04-video-library-en.png)

Chinese UI:

![Tela Workbench first/last-frame panel in Chinese](assets/screenshots/05-first-last-frame-zh.png)

> The video-library screenshot includes files created during development. Existing files keep their names; new files generated in the current UI language use its default name prefix.

## Requirements

- **Windows only** at the moment. The plugin uses Windows PowerShell and built-in Windows commands.
- DSH `^0.3.0-rc.2` (tested with DSH 0.3.0-rc.2)
- A supported NVIDIA GPU and driver; see tela's hardware requirements
- tela (tested with 0.5.21), ffmpeg/ffprobe, and model files
- Enough disk space for tela and the MiniMax-H3 / H3-Image model files

## Model downloads

Open the **模型下载** button beside **说明文档** in the panel top bar, or use [docs/MODELS.md](docs/MODELS.md). Every required model is listed with both a domestic mirror link (`hf-mirror.com`) and a Hugging Face link, grouped by feature. File names must stay unchanged.

**Still images (H3-Image): use only Tela-supported weights.** The ordinary ComfyUI / Comfy-Org NVFP4 H3-Image DiT (`Comfy-Org/MiniMax-H3-Image` → `diffusion_models/minimax_h3_image_pruned_nvfp4.safetensors`, and community ComfyUI NVFP4 image packs) is **not compatible with Tela**. Use the Comfy-Org H3-Image INT8 `convrot` DiT, or the Sfumato INT4/W4A8 or NVFP4 models listed in the download page. Tela NVFP4 requires a Blackwell GPU (RTX 50-series / RTX PRO 6000 / GB10); RTX 30/40 must use INT8 or INT4.

## Install

1. Install DSH on Windows.
2. Install the plugin with one of these methods:

   ```bash
   # npm package
   dsh plugin add dsh-tela

   # Or prebuilt GitHub Release package
   dsh plugin add https://github.com/gjunyoung/dsh-tela/releases/download/v1.0.1/dsh-tela-1.0.1.tgz

   # Or install directly from the GitHub repository
   dsh plugin add github:gjunyoung/dsh-tela
   ```

   You can also paste `dsh-tela`, the Release tarball URL, or the repository URL into **Plugins → Add plugin**.
   The npm package is [`dsh-tela`](https://www.npmjs.com/package/dsh-tela); `dsh plugin add dsh-tela` installs the latest npm release.
3. Enable the plugin if it is not enabled yet. Open the **Tela** entry in the left sidebar.
4. Use **Install engine / 一键下载并安装** in the engine card to install tela and ffmpeg, or point **Engine settings / 引擎设置** at an existing `tela.exe`.
5. Open **模型下载** beside **说明文档** (or [docs/MODELS.md](docs/MODELS.md)) and download the required models. You can place them anywhere you prefer; an existing ComfyUI folder is fine for compatible files.
6. In a model function, click the version beside the tab (for example **首尾帧 | Pika H3**) or **修改配置**. The dialog walks through **function → model version → files and parameters**. Each model file has one path input and one **Choose file / 选择文件** button; choose any file manually. Version names are yours to choose, for example Pika H3 / Pi H3.

Detailed Chinese documentation is in [docs/INSTALL.md](docs/INSTALL.md), [docs/MODELS.md](docs/MODELS.md), [docs/DETAIL.md](docs/DETAIL.md), and [docs/AGENT.md](docs/AGENT.md).

## First-run notes

- Runtime model selection is explicit: every version stores absolute paths for its checkpoint, text encoder, VAEs, LoRA files, and optional extra files. VAE files may stay in nested ComfyUI folders; they do not need to be copied into a flat `vae` folder.
- No model folders are scanned. Paths can be pasted directly into the input or selected with the file picker. The dialog has no candidate-file list.
- The active model function tab displays its current version beside it (for example **首尾帧 | Pika H3**); the dropdown switches versions or opens the config dialog. The rest of the tabs are unchanged.
- Upgrading from the previous schema migrates the old presets into per-function versions and saves a backup (`tela-workbench.v1-backup-*.json`). Migrated versions are marked for confirmation; review them, tick the migration confirmation, and save before they can start the engine.
- Model files are not bundled. The **模型下载** page links to the official and mirror model files, and the plugin can reuse compatible files already available under a ComfyUI installation (H3-Image NVFP4 compatibility is limited as described above).

## Network and data

The plugin itself runs on your machine and starts tela/ffmpeg locally. It uses the network for:

- loading tela release information from the GitHub API and downloading tela archives from GitHub Releases when you request an install/update
- downloading ffmpeg/ffprobe from their upstream download sources when you request the ffmpeg install
- opening the model download links you choose (Hugging Face and other upstream pages)
- prompt expansion and long-video script drafting through the chat model configured in DSH; the selected prompt text and any attached reference frames/images may be sent to that model provider

The plugin implements no separate analytics or telemetry service. Generated videos, logs, input files, and caches are stored in the folders selected in the plugin.

The plugin exposes local routes under `/api/tela-workbench` on the DSH Web server and talks to a local tela HTTP server. Review the code before running it on a shared machine.

## Limitations

- Windows only (see above)
- Only RelayVSR upscaling is currently integrated
- tela and model licenses are separate from this plugin's license
- Switching functions, versions, or model-content changes requires an engine restart (about 30 seconds); the panel shows when the running engine differs from the current function and switches automatically before the next generation when no job is running
- Some operations (model validation, upscaling, engine start) can take a long time and depend on the local GPU and files

## License and upstream notices

- The plugin code in this repository is available under the **MIT License**. See [LICENSE](LICENSE).
- [tela](https://github.com/sfumato-ai/tela) is a separate project by ScrapeGraphAI Inc. (Sfumato AI). Its source and releases are distributed under the Business Source License 1.1 (BUSL-1.1); see [tela's LICENSE](https://github.com/sfumato-ai/tela/blob/main/LICENSE). Your use of tela is governed by that license and its additional use grant.
- MiniMax-H3 model weights and other model files are distributed separately by their respective publishers under their own licenses. Do not redistribute model files unless the applicable license allows it.
- This repository does not redistribute tela, its binaries, or model weights. When the plugin downloads them, it obtains them from the upstream sources.

This is an unofficial community integration. If you are unsure whether your use of tela meets its license terms, review the upstream license or contact Sfumato AI.

## 中文

**Tela 工作台**是一个非官方 Windows DSH 插件，用来在 DSH 面板里安装、配置并驱动本地 [tela](https://github.com/sfumato-ai/tela)（MiniMax-H3 / H3-Image）引擎。

> 本项目是社区作品，与 Sfumato AI / ScrapeGraphAI Inc. 没有关联，也未获得其赞助或背书。仓库不包含 tela 源码、tela 二进制或模型权重。

最新发布：[v1.0.1](https://github.com/gjunyoung/dsh-tela/releases/tag/v1.0.1) · npm：[dsh-tela](https://www.npmjs.com/package/dsh-tela)

### 功能

- 一键安装/更新 tela 和 ffmpeg，或指定已有的 `tela.exe`
- 配置引擎；每个功能可保存多个模型版本，版本里明确记录所有文件绝对路径、LoRA 和采样参数
- 在页签旁直接选择和切换模型版本；配置窗口分三级：功能 → 模型版本 → 文件与参数
- 生成首尾帧、参考图、长视频（自动逐段串行并合并）、换人和换场景视频；换人参考图可不钉帧，换场景目标帧建议钉帧
- 文生图、参考图改图和底图重绘：结果保存到图片库；参考图改图最多支持 16 张参考图
- 参考图页音频可选“自动 / 沿用参考视频原声 / 生成 / 无音频”；自动在只有一个带原声的参考视频且没有额外音频时沿用原声。参考图、参考视频画面、参考原声、额外音频都会显示引用标签；额外音频区默认收起，需要时再点“添加额外音频”。参考视频自带的声音和额外音频的编号关系会明确显示；写完提示词后可用“规范提示词”把口语化的素材引用改成正确标签，AI 扩写也使用同一份标签清单
- 换人 / 换场景的参考图槽与首尾帧共用拖动、粘贴、上传、更换和放大逻辑；下方任务结果也与首尾帧使用同一套任务行
- 超分：目前接入 **RelayVSR**，超分模型和配套 VAE 都保存在超分功能的模型版本里
- 视频库：播放、打开文件夹、删除、合并所选、续首帧/续参考图、自动保存、缩略图和运行信息
- 用 DSH 已配置的对话模型做 AI 扩写和整段长视频脚本：按功能选择提示词风格；标准 H3 按官方 h3-prompt-writing，标准风格不预置额外的可选要求，自定义风格可以追加自己的要求并显式覆盖正文语言和镜头偏好；「规范提示词」不套用风格
- 主提示词区和长视频区都从提示词风格菜单底部进入“管理提示词风格…”；按功能列出提示词风格，可以新建、复制、删除并进入详情编辑。H3 字段、结构、标签和原文保留规则固定，其余要求由用户添加
- 模型配置保存先检查再决定是否写盘；检查通过后保存并关闭，发现问题可返回修改，或保存为草稿并关闭
- 中英文界面切换；新生成文件的默认文件名跟随当前界面语言

### 更新记录

完整列表见 [CHANGELOG.md](CHANGELOG.md)。

- **v1.0.1** — npm 发布（`dsh-tela`），补齐完整更新记录、README 和 Release 说明；运行时代码与 v1.0.0 相同。
- **v1.0.0** — 按功能保存模型版本与迁移；H3-Image 文生图/图生图/重绘和图片库；参考音频标签与额外音频；规范提示词和提示词风格；带 H3-Image NVFP4 警告的模型下载页；界面与文档更新。

### 要求

- 目前**仅支持 Windows**
- DSH `^0.3.0-rc.2`（已在 DSH 0.3.0-rc.2 上测试）
- 支持 tela 的 NVIDIA 显卡和驱动
- tela（测试版本 0.5.21）、ffmpeg/ffprobe 和 MiniMax-H3 / H3-Image 模型文件

### 模型下载

点顶栏 **说明文档** 旁边的 **模型下载**，或直接看 [docs/MODELS.md](docs/MODELS.md)。每个模型都列出国内（`hf-mirror.com` 镜像）和国外（Hugging Face）两个直链，按功能分组。**文件名不要改。**

**生图模型（H3-Image）特别说明：** 文生图/图生图必须使用 Tela 支持的 H3-Image 主模型。**普通的 ComfyUI / Comfy-Org NVFP4 H3-Image 主模型不能用于 Tela**，例如 `Comfy-Org/MiniMax-H3-Image` 里的 `diffusion_models/minimax_h3_image_pruned_nvfp4.safetensors` 和社区 ComfyUI NVFP4 生图包；它们即使文件名里有 `nvfp4` 也不能填进 Tela。请使用下载页列出的 Comfy-Org H3-Image INT8 convrot、Sfumato INT4/W4A8 或 Sfumato NVFP4（仅 Blackwell）模型。NVFP4 只支持 Blackwell（RTX 50 系 / RTX PRO 6000 / GB10）；RTX 30/40 请用 INT8 或 INT4。

### 安装

1. 在 Windows 上安装 DSH。
2. 任选一种方式安装：
   - npm 包：

     ```powershell
     dsh plugin add dsh-tela
     ```

   - GitHub Release 安装包：

     ```powershell
     dsh plugin add https://github.com/gjunyoung/dsh-tela/releases/download/v1.0.1/dsh-tela-1.0.1.tgz
     ```

   - 或直接安装 GitHub 仓库：

     ```powershell
     dsh plugin add github:gjunyoung/dsh-tela
     ```

   - 也可以在 DSH 的 **插件 → 添加插件**里粘贴 `dsh-tela`、Release 包地址或仓库地址。
   - npm 包是 [`dsh-tela`](https://www.npmjs.com/package/dsh-tela)，`dsh plugin add dsh-tela` 会安装 npm 上的最新版本。
3. 启用插件，点击左侧边栏的 **Tela**。
4. 用「一键下载并安装」安装 tela 和 ffmpeg，或在「引擎设置」里指定已有的 `tela.exe`。
5. 点顶栏 **说明文档旁边的“模型下载”**（或看 [docs/MODELS.md](docs/MODELS.md)），按自己的显存档位下载模型，放到任意目录；已经在 ComfyUI 里且 Tela 兼容的文件也可以直接用。
6. 在模型功能里，点页签旁的模型版本（如「首尾帧 | Pika H3」），或点「修改配置」。配置窗口按「功能 → 模型版本 → 文件与参数」三级操作：每个模型文件都有一个地址输入框和「选择文件」按钮，直接填写路径或选择文件；不再扫描模型目录。版本名称自己填写，例如 Pika H3、Pi H3。

升级说明：旧版本的模型预设会在插件首次加载时迁移为每个功能的版本，并自动备份为 `tela-workbench.v1-backup-*.json`。迁移出的版本带「请确认」标记，需要打开「修改配置」，核对文件并勾选迁移确认后才能启动引擎。所有模型都按绝对路径使用；VAE 可以留在 ComfyUI 的嵌套子文件夹里，不再需要复制到平铺目录。

完整的安装、模型目录和排错说明见 [docs/INSTALL.md](docs/INSTALL.md)、[docs/MODELS.md](docs/MODELS.md) 与 [docs/DETAIL.md](docs/DETAIL.md)；版本历史见 [CHANGELOG.md](CHANGELOG.md)。

模型文件不随仓库分发；tela 和模型权重分别遵守它们自己的许可证。tela 当前使用 Business Source License 1.1，使用前请阅读[上游许可证](https://github.com/sfumato-ai/tela/blob/main/LICENSE)。

GitHub 仓库是 `gjunyoung/dsh-tela`，npm 包是 [`dsh-tela`](https://www.npmjs.com/package/dsh-tela)。

## Development

The plugin source is plain JavaScript for the DSH Host and Client:

- `index.js` — Host plugin (engine setup, local HTTP routes, jobs, files, tela integration)
- `client.js` — Client plugin (DSH panel, slots, forms, video library)
- `locale/` — DSH plugin-manager metadata
- `docs/` — detailed Chinese documentation

The plugin has no npm runtime dependencies and no install-time build scripts. Check syntax with:

```bash
node --check index.js
node --check client.js
```
