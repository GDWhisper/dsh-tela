# Tela Workbench

Unofficial Windows plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) that installs, configures, and drives the local [tela](https://github.com/sfumato-ai/tela) (MiniMax-H3) video engine from a DSH panel.

> **Unofficial community project.** This plugin is not affiliated with, sponsored by, or endorsed by Sfumato AI / ScrapeGraphAI Inc. "tela", "MiniMax-H3", and other names are the property of their respective owners. The plugin does not include tela source code, tela binaries, or model weights.

English | [中文](#中文)

Repository: <https://github.com/gjunyoung/dsh-tela>

## Features

- Install or update tela and ffmpeg into a folder you choose, and detect an existing tela installation
- Configure the engine, model preset, model directory, and ComfyUI model directory from the panel
- Generate clips with:
  - first/last-frame conditioning
  - reference images, videos, and audio
  - segmented long videos with automatic segment-to-segment chaining and merging
  - person swap (Viggle Remake)
  - scene change (Viggle Edit)
- Upscale existing clips: **RelayVSR 2x is the only upscaler integrated at the moment**
- Video library: playback, reveal, delete, merge selected clips, continue from the last frame, auto-save, thumbnails, and run metadata
- Prompt expansion and long-video script drafting through your configured DSH chat model
- English / 中文 interface; new generated files use default names in the selected language
- Monitor engine logs, VRAM/RAM usage, running jobs, and progress from the panel

## Screenshots

English UI:

![Tela Workbench first/last-frame panel in English](assets/screenshots/01-first-last-frame-en.png)

![Tela Workbench long-video panel in English](assets/screenshots/02-long-video-en.png)

![Tela Workbench model settings dialog in English](assets/screenshots/03-model-settings-en.png)

![Tela Workbench video library in English](assets/screenshots/04-video-library-en.png)

Chinese UI:

![Tela Workbench first/last-frame panel in Chinese](assets/screenshots/05-first-last-frame-zh.png)

> The video-library screenshot includes files created during development. Existing files keep their names; new files generated in the current UI language use its default name prefix.

## Requirements

- **Windows only** at the moment. The plugin uses Windows PowerShell and built-in Windows commands.
- DSH `^0.3.0-rc.2` (tested with DSH 0.3.0-rc.2)
- A supported NVIDIA GPU and driver; see tela's hardware requirements
- tela (tested with 0.5.21), ffmpeg/ffprobe, and model files
- Enough disk space for tela and the MiniMax-H3 model files

## Install

1. Install DSH on Windows.
2. Install the plugin with one of these methods:

   ```bash
   # Prebuilt GitHub Release package (recommended)
   dsh plugin add https://github.com/gjunyoung/dsh-tela/releases/download/v0.1.0/dsh-tela-0.1.0.tgz

   # Or install directly from the GitHub repository
   dsh plugin add github:gjunyoung/dsh-tela
   ```

   You can also paste either the Release tarball URL or the repository URL into **Plugins → Add plugin**.
   The npm package name is prepared as `dsh-tela`, but it is not published on npm yet; once it is, `dsh plugin add dsh-tela` will work too.
3. Enable the plugin if it is not enabled yet. Open the **Tela** entry in the left sidebar.
4. Use **Install engine / 一键下载并安装** in the engine card to install tela and ffmpeg, or point **Path settings / 路径设置** at an existing `tela.exe`.
5. Download the required model files from the links shown in the panel and place them in the model folders, or reuse a local ComfyUI model directory in **Path settings**.
6. Click **Configure models / 配置模型**, select a model preset, and start the engine.

Detailed Chinese documentation is in [docs/INSTALL.md](docs/INSTALL.md), [docs/DETAIL.md](docs/DETAIL.md), and [docs/AGENT.md](docs/AGENT.md).

## First-run notes

- The default model directory is `<tela install folder>/model`; VAE files must be placed directly in its `vae` folder (not in subfolders).
- If you use ComfyUI models, enter the ComfyUI `models` folder in **ComfyUI model directory**, and leave **Model directory** empty unless your models are elsewhere. The path settings dialog warns when these two fields look reversed.
- Model files are not bundled. The panel links to the official model pages and can reuse compatible files already available under a ComfyUI installation.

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
- Only RelayVSR 2x upscaling is currently integrated
- tela and model licenses are separate from this plugin's license
- Switching pipelines/checkpoints requires an engine restart; the panel provides a **Switch and restart** button when needed
- Some operations (model scans, upscaling, engine start) can take a long time and depend on the local GPU and files

## License and upstream notices

- The plugin code in this repository is available under the **MIT License**. See [LICENSE](LICENSE).
- [tela](https://github.com/sfumato-ai/tela) is a separate project by ScrapeGraphAI Inc. (Sfumato AI). Its source and releases are distributed under the Business Source License 1.1 (BUSL-1.1); see [tela's LICENSE](https://github.com/sfumato-ai/tela/blob/main/LICENSE). Your use of tela is governed by that license and its additional use grant.
- MiniMax-H3 model weights and other model files are distributed separately by their respective publishers under their own licenses. Do not redistribute model files unless the applicable license allows it.
- This repository does not redistribute tela, its binaries, or model weights. When the plugin downloads them, it obtains them from the upstream sources.

This is an unofficial community integration. If you are unsure whether your use of tela meets its license terms, review the upstream license or contact Sfumato AI.

## 中文

**Tela 工作台**是一个非官方 Windows DSH 插件，用来在 DSH 面板里安装、配置并驱动本地 [tela](https://github.com/sfumato-ai/tela)（MiniMax-H3）引擎。

> 本项目是社区作品，与 Sfumato AI / ScrapeGraphAI Inc. 没有关联，也未获得其赞助或背书。仓库不包含 tela 源码、tela 二进制或模型权重。

### 功能

- 一键安装/更新 tela 和 ffmpeg，或指定已有的 `tela.exe`
- 在面板里配置引擎、预设、模型目录和 ComfyUI 模型目录
- 生成首尾帧、参考图、长视频（自动逐段串行并合并）、换人和换场景视频
- 超分：目前仅接入 **RelayVSR 2x**
- 视频库：播放、打开文件夹、删除、合并所选、续首帧/续参考图、自动保存、缩略图和运行信息
- 用 DSH 已配置的对话模型辅助扩写提示词、生成整段长视频脚本
- 中英文界面切换；新生成文件的默认文件名跟随当前界面语言

### 要求

- 目前**仅支持 Windows**
- DSH `^0.3.0-rc.2`（已在 DSH 0.3.0-rc.2 上测试）
- 支持 tela 的 NVIDIA 显卡和驱动
- tela（测试版本 0.5.21）、ffmpeg/ffprobe 和 MiniMax-H3 模型文件

### 安装

1. 在 Windows 上安装 DSH。
2. 任选一种方式安装：
   - 推荐：GitHub Release 安装包：

     ```powershell
     dsh plugin add https://github.com/gjunyoung/dsh-tela/releases/download/v0.1.0/dsh-tela-0.1.0.tgz
     ```

   - 或直接安装 GitHub 仓库：

     ```powershell
     dsh plugin add github:gjunyoung/dsh-tela
     ```

   - 也可以在 DSH 的 **插件 → 添加插件**里粘贴上面任一地址。
   - npm 包名已准备为 `dsh-tela`，但尚未发布；发布后也可以直接填 `dsh-tela`。
3. 启用插件，点击左侧边栏的 **Tela**。
4. 用「一键下载并安装」安装 tela 和 ffmpeg，或在「路径设置」里指定已有的 `tela.exe`。
5. 按面板里的链接下载模型，放到模型目录，或在「路径设置」里填写 ComfyUI 模型目录来复用已有模型。
6. 点「配置模型」选择预设，再启动引擎。

完整的安装、模型目录和排错说明见 [docs/INSTALL.md](docs/INSTALL.md) 与 [docs/DETAIL.md](docs/DETAIL.md)。

模型文件不随仓库分发；tela 和模型权重分别遵守它们自己的许可证。tela 当前使用 Business Source License 1.1，使用前请阅读[上游许可证](https://github.com/sfumato-ai/tela/blob/main/LICENSE)。

GitHub 仓库是 `gjunyoung/dsh-tela`，npm 包名已准备为 `dsh-tela`（暂未发布）。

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
