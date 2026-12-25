# Tela Workbench

Unofficial Windows plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) that installs, configures, and drives the local [tela](https://github.com/sfumato-ai/tela) (MiniMax-H3 and H3-Image) engine from a DSH panel.

> **Unofficial community project.** This plugin is not affiliated with, sponsored by, or endorsed by Sfumato AI / ScrapeGraphAI Inc. "tela", "MiniMax-H3", and other names are the property of their respective owners. The plugin does not include tela source code, tela binaries, or model weights.

English | [中文](#中文)

Repository: <https://github.com/gjunyoung/dsh-tela> · Latest release: [v1.6.0](https://github.com/gjunyoung/dsh-tela/releases/tag/v1.6.0) · npm: [dsh-tela](https://www.npmjs.com/package/dsh-tela)

## Features

- Install or update tela and ffmpeg into a folder you choose, and detect an existing tela installation
- Configure the engine and per-function model versions with explicit absolute paths, saved LoRAs, and sampling parameters
- Scan the Tela model folder and an optional ComfyUI models folder; candidate dropdowns and **重新扫描** refresh suggestions without selecting or saving paths automatically, while every path can still be pasted or picked directly
- Choose the model version beside the active function tab; **修改配置** opens a three-level dialog: function → model version → files and parameters
- **文生图** and **图生图** use separate model-version lists (both H3-Image) with independent LoRAs; **图生图** can add a video VAE for reference-image encoding. Existing combined image configs migrate automatically without copying LoRAs, and a fresh install starts with no placeholder model versions
- Generate clips with:
  - first/last-frame conditioning
  - reference images, videos, and audio
  - AI-planned long videos: a bounded planning stage chooses 2–12 clips and each clip's frame count (5–362, `17n+5`), then every clip prompt is written just before generation from the actual first frame or the previous clip's last frame; clips are chained and merged automatically. First-frame planning uses the uploaded first frame for clip 1; text-only planning uses no starting image for clip 1. Long-video planning and prompt writing do not gate on a model image-input capability
  - person replacement (Viggle Remake): a bounded AI prompt harness for the official MiniMax-H3 six-section prompt. Upload 1–4 reference images in any combination (no fixed face close-up / three-view pairing); write which person each image replaces, and the current vision-capable DSH chat model loads the selected fixed person-replacement skill plus your editable experience notes to write the sections, which the harness validates with at most one repair. The generated prompt stays editable; no tools are used; identity references work without pinned frames
  - scene replacement (Viggle Edit): pin target frames to their source frames when composition must be locked; unpinned images are references only, and the model chooses where they land
- Audio controls: first/last-frame and long-video jobs choose between generating audio and no audio and default to generating audio; reference jobs keep **自动** (reuse the guide video's audio when possible), forced original audio, generate, and no audio; person-replacement and scene-replacement jobs keep the guide video's original audio
- Text-to-image, reference-image editing, and canvas redraw with MiniMax-H3-Image / Ref2VA; results are saved in the image library
- Enable the **DSH local image generation/editing** switch in the top hardware-status row to expose `tela_generate_image` (using **文生图**) and/or `tela_edit_image` (using **图生图**); each page is checked independently, so passing one enables that tool with a dismissible soft notice for the other, and enabling is blocked only when neither passes
- Viggle reference slots and result task lists use the same image-slot and job-row behavior as the first/last-frame page
- Upscale existing clips with RelayVSR or SeedVR2; the model version includes the upscaler and its matched VAE, and the task list shows newest jobs first
- Video library: playback in the shared player (the complete file is loaded before playback and uses browser-native controls for reliable seeking), reveal, delete, merge selected clips, continue from the last frame, auto-save, thumbnails, and run metadata
- AI prompt expansion and long-video planning / per-segment prompt writing through your configured DSH chat model, with per-function prompt styles; the long-video plan and segment-writing harness are fixed, and the selected prompt style is applied to each segment's prompt; the long-video writer ignores style sections whose headings prescribe output modes, output formats, or bilingual duplicate delivery (for example Mode A–J), without modifying the style file; for every video mode the expanded prompt prose is fixed to English (quoted narration, dialogue, signage, and on-screen text stay verbatim in their original language); the standard H3 style follows the official h3-prompt-writing rules, while custom styles can add their own requirements and shot preferences; format conversion does not apply prompt styles
- Prompt styles are selected from the prompt-style button beside AI expand; the style menu bottom opens the manager for creating, editing, copying, and deleting per-function styles. H3 structure, labels and original-language preservation are read-only, and no extra optional requirements are preloaded into the standard style
- Model-config saves check before writing; passing checks save and close, while failures let you return to editing or save a draft and close
- English / 中文 interface; new generated files use default names in the selected language
- Monitor engine logs, VRAM/RAM usage, running jobs, and progress from the panel

## Changelog

The complete v1.6.0, v1.5.0, v1.4.0, v1.3.1, v1.3.0, v1.2.0, v1.1.0, v1.0.1 and v1.0.0 change list is in [CHANGELOG.md](CHANGELOG.md).

- **v1.6.0** — Person replacement (formerly Person swap) now accepts 1–4 independent reference images instead of fixed two-image pairs, maps each picture to a target, and recommends one image for close-ups and two for medium/long shots; Scene replacement (formerly Scene change) is the new label; documentation tested versions were updated to DSH 0.3.0-rc.5 and Tela 0.5.26.
- **v1.5.0** — Long video now defaults to an AI-planned, dynamic tail-frame workflow: the harness chooses 2–12 clips and each clip's frame count (5–362, `17n+5`), writes every segment prompt from the real start frame just before generation, validates plan/segment output, and shows actual prompts; first-frame warnings, prompt-style output-format isolation, audio-anchor checks, English progress labels, and Node tests are included. Chinese/English user docs and developer docs were refreshed. The old single-pass `/long-video/prompt` route and AI long-text buttons are removed; Manual storyboard remains available.
- **v1.4.0** — the shared media player now loads the full file first and uses browser-native controls for reliable seeking; Person replacement AI prompt generation is now a bounded, skill-driven harness with fixed two-image reference pairs, explicit target mapping, and one validation repair; running/queued Person replacement jobs are shown separately from completed/failed results, and Clear draft removes only finished Person replacement results.
- **v1.3.1** — installer downloads are more reliable: SHA-256-verified mirrors are tried first, tela is fetched in parallel chunks, stalled chunks retry automatically, verified cached archives are reused, and cancellation now stops both the tela download and the automatic ffmpeg step.
- **v1.3.0** — video playback now uses a self-drawn seekable timeline in the shared DSH player; video-mode prompt prose is fixed to English while native-language spoken/on-screen text stays verbatim; Person replacement AI prompts record the original target's visible traits and remove that target; SeedVR2 upscaling is documented alongside RelayVSR.
- **v1.2.0** — AI read-image generation of the official MiniMax-H3 six-section person-replacement prompt, with other visible people preserved as `<Subject N>`; standalone person-replacement template buttons removed; upscale task list sorted newest first; English/Chinese docs, panel help, and package metadata updated.
- **v1.1.0** — model scanning and candidate pickers; placeholder-free fresh configs; separate **文生图** / **图生图** model versions with automatic migration; DSH image-tool validation across both image pages; first/last-frame audio-default cleanup; Tela 0.5.22+ multipart `audio` workaround and explicit video-VAE decoder paths; completed English panel localization, English editions of all four detailed docs, and refreshed README screenshots.
- **v1.0.1** — npm publication (`dsh-tela`), complete changelog and release notes, README install updates; runtime code is unchanged from v1.0.0.
- **v1.0.0** — per-function model versions and migration; H3-Image text-to-image, image-to-image and redraw plus the image library; reference-audio labels and extra audio; prompt normalization and per-function prompt styles; model download guide with the H3-Image NVFP4 warning; UI and documentation updates.

## Screenshots

English UI:

![Tela Workbench first/last-frame panel in English](assets/screenshots/01-first-last-frame-en.png)

![Tela Workbench long-video panel in English](assets/screenshots/02-long-video-en.png)

![Tela Workbench model configuration in English](assets/screenshots/03-model-settings-en.png)

![Tela Workbench video library in English](assets/screenshots/04-video-library-en.png)

![Tela Workbench text-to-image panel in English](assets/screenshots/06-text-to-image-en.png)

Chinese UI:

![Tela Workbench first/last-frame panel in Chinese](assets/screenshots/05-first-last-frame-zh.png)

> The model-configuration and video-library screenshots include paths and files created during development. Existing files keep their names; new files generated in the current UI language use its default name prefix.

## Requirements

- **Windows only** at the moment. The plugin uses Windows PowerShell and built-in Windows commands.
- DSH `^0.3.0-rc.2` (tested with DSH 0.3.0-rc.5)
- A supported NVIDIA GPU and driver; see tela's hardware requirements
- tela (tested with 0.5.26), ffmpeg/ffprobe, and model files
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
   dsh plugin add https://github.com/gjunyoung/dsh-tela/releases/download/v1.6.0/dsh-tela-1.6.0.tgz

   # Or install directly from the GitHub repository
   dsh plugin add github:gjunyoung/dsh-tela
   ```

   You can also paste `dsh-tela`, the Release tarball URL, or the repository URL into **Plugins → Add plugin**.
   The npm package is [`dsh-tela`](https://www.npmjs.com/package/dsh-tela); `dsh plugin add dsh-tela` installs the latest npm release.
3. Enable the plugin if it is not enabled yet. Open the **Tela** entry in the left sidebar.
4. Use **Install engine / 一键下载并安装** in the engine card to install tela and ffmpeg, or point **Engine settings / 引擎设置** at an existing `tela.exe`. The installer downloads tela in parallel chunks, prefers the SHA-256-verified `gh-proxy.com` / `ghproxy.net` mirrors (GitHub is the fallback), retries stalled chunks, reuses a verified cached archive, and can be cancelled during both the tela download and the automatic ffmpeg stage.
5. Open **模型下载** beside **说明文档** (or [docs/MODELS.md](docs/MODELS.md)) and download the required models. You can place them anywhere you prefer; an existing ComfyUI folder is fine for compatible files.
6. In a model function, click the version beside the tab (for example **首尾帧 | Pika H3**) or **修改配置**. A fresh installation starts with no model versions: open **修改配置**, click **＋ 新增版本**, and enter its name, type and file paths. At the top of **模型配置**, use **添加 ComfyUI 目录** to add an existing ComfyUI `models` folder and **重新扫描** to refresh candidates from the Tela model folder and that ComfyUI folder. The dialog walks through **function → model version → files and parameters**. Each model file has a path input, a file picker and a candidate dropdown; any path can still be entered manually. Version names are yours to choose, for example Pika H3 / Pi H3. **文生图** and **图生图** now have separate model-version lists (both use H3-Image), so they can have different LoRAs; the **图生图** version can also set a video VAE for reference-image encoding. Existing combined configurations migrate automatically: the **文生图** version is kept and **图生图** receives a copy of its base model files plus the old video VAE selection (if one was set), without any LoRA; no copy button is added.

Detailed documentation is available in English ([INSTALL](docs/en/INSTALL.md), [MODELS](docs/en/MODELS.md), [DETAIL](docs/en/DETAIL.md), [AGENT](docs/en/AGENT.md)) and Chinese ([INSTALL](docs/INSTALL.md), [MODELS](docs/MODELS.md), [DETAIL](docs/DETAIL.md), [AGENT](docs/AGENT.md)).

## First-run notes

- Runtime model selection is explicit: every version stores absolute paths for its checkpoint, text encoder, VAEs, LoRA files, and optional extra files. VAE files may stay in nested ComfyUI folders; they do not need to be copied into a flat `vae` folder.
- The **模型配置** page scans the Tela model folder and an optional user-added ComfyUI models folder. Candidates are suggestions only: they are never selected or saved automatically, and paths can still be pasted directly or picked with the file picker. Ordinary ComfyUI / Comfy-Org NVFP4 H3-Image main models remain visible as candidates and trigger a compatibility warning instead of being filtered out.
- A fresh installation does not pre-create placeholder model versions. Add the first version from **修改配置 → ＋ 新增版本**. Existing old presets still migrate automatically.
- The old combined image configuration also splits once automatically: the existing image version stays **文生图**; **图生图** gets the base files and the old video VAE selection (if any), while LoRAs are not copied. **文生图** no longer exposes a video VAE field.
- The active model function tab displays its current version beside it (for example **首尾帧 | Pika H3**); the dropdown switches versions or opens the config dialog. The rest of the tabs are unchanged.
- Upgrading from the previous schema migrates the old presets into per-function versions and saves a backup (`tela-workbench.v1-backup-*.json`). Migrated versions are marked for confirmation; review them, tick the migration confirmation, and save before they can start the engine.
- Model files are not bundled. The **模型下载** page links to the official and mirror model files, and the plugin can reuse compatible files already available under a ComfyUI installation (H3-Image NVFP4 compatibility is limited as described above).

## Network and data

The plugin itself runs on your machine and starts tela/ffmpeg locally. It uses the network for:

- loading tela release information from the GitHub API and downloading tela archives from the `gh-proxy.com` / `ghproxy.net` mirrors or GitHub Releases when you request an install/update; every archive is checked against the SHA-256 digest returned by the GitHub API, stalled chunks are retried, and a verified cached archive is reused
- downloading ffmpeg/ffprobe from their upstream download sources when you request the ffmpeg install
- opening the model download links you choose (Hugging Face and other upstream pages)
- prompt expansion and long-video planning / per-segment writing through the chat model configured in DSH; the selected prompt text, overall idea, long-video plan, attached reference frames/images, and real frame images extracted for continuity may be sent to that model provider

The plugin implements no separate analytics or telemetry service. Generated videos, logs, input files, and caches are stored in the folders selected in the plugin.

The plugin exposes local routes under `/api/tela-workbench` on the DSH Web server and talks to a local tela HTTP server. Review the code before running it on a shared machine.

## Limitations

- Windows only (see above)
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

最新发布：[v1.6.0](https://github.com/gjunyoung/dsh-tela/releases/tag/v1.6.0) · npm：[dsh-tela](https://www.npmjs.com/package/dsh-tela)

### 功能

- 一键安装/更新 tela 和 ffmpeg，或指定已有的 `tela.exe`
- 配置引擎；每个功能可保存多个模型版本，版本里明确记录所有文件绝对路径、LoRA 和采样参数
- 在页签旁直接选择和切换模型版本；配置窗口分三级：功能 → 模型版本 → 文件与参数
- 模型配置页顶部可扫描 Tela 模型目录，并可添加 ComfyUI 的 `models` 目录后「重新扫描」；每个模型文件有候选下拉、路径输入框和「选择文件」按钮，扫描只提供候选，不会自动选中或保存
- 「文生图」和「图生图」使用各自独立的模型版本页（主模型都是 H3-Image），LoRA 分开配置；图生图可以另配视频 VAE 来编码参考图。旧的合并图片配置会自动一次性拆分，不提供「从文生图复制」按钮；全新安装不会预建空的模型版本
- 生成首尾帧、参考图、长视频、人物替换和场景替换视频；人物替换支持由 harness 驱动的 AI 读图：放 1–4 张参考图（不要求固定分组或脸部特写/三视图配对），在「目标与参考图映射」中写清每张参考图对应哪个人，模型读取固定 skill 和可编辑补充经验后自己写官方 MiniMax-H3 六段式，harness 校验并最多修复一次（模型不调用工具，需要支持图片输入的模型）；人物替换参考图可不钉帧，场景替换目标帧建议钉帧
- 长视频：默认使用 AI 动态规划（AI 自行决定 2–12 段和每段 5–362 帧，帧数必须符合 `17n+5`）；开始后逐段按实际首帧/上一段真实尾帧写提示词，再自动串行生成并合并；首帧模式第 1 段使用上传首帧，纯文字规划第 1 段不使用首帧；长视频规划与逐段提示词写作不按模型是否支持图片输入做降级；需要手写片段提示词时可切到「手动分镜」
- 文生图、参考图改图和底图重绘：结果保存到图片库；参考图改图最多支持 16 张参考图
- 顶部硬件状态行的「DSH 本地生图 / 改图能力」开关打开后，DSH 对话按可用情况提供 `tela_generate_image`（使用文生图）和/或 `tela_edit_image`（使用图生图）；两个图片模型页独立检查，仅一个通过时也会放行并注册对应工具、另一页在工作台内做可关闭的软提醒，两个都未通过才阻止开启
- 参考图页音频可选“自动 / 沿用参考视频原声 / 生成 / 无音频”；自动在只有一个带原声的参考视频且没有额外音频时沿用原声。参考图、参考视频画面、参考原声、额外音频都会显示引用标签；额外音频区默认收起，需要时再点“添加额外音频”。参考视频自带的声音和额外音频的编号关系会明确显示；写完提示词后可用“规范提示词”把口语化的素材引用改成正确标签，AI 扩写也使用同一份标签清单
- 首尾帧的音频只有“生成音频 / 无音频”两个显式选项，默认生成音频（不再提供“自动”）；长视频也只提供“生成音频 / 无音频”，人物替换 / 场景替换固定沿用引导视频原声
- 人物替换 / 场景替换的参考图槽与首尾帧共用拖动、粘贴、上传、更换和放大逻辑；下方任务结果也与首尾帧使用同一套任务行
- 超分：支持 **RelayVSR** 和 **SeedVR2**，超分模型和配套 VAE 都保存在超分功能的模型版本里；超分任务列表按创建时间倒序显示，新任务在上
- 视频库：共用播放器完整载入后使用浏览器原生控制条播放（可靠拖动和点击跳转）、打开文件夹、删除、合并所选、续首帧/续参考图、自动保存、缩略图和运行信息
- 用 DSH 已配置的对话模型做 AI 扩写和长视频动态规划/逐段提示词写作：按功能选择提示词风格；长视频的规划与逐段写作使用固定 skill，所选提示词风格用于逐段提示词正文（风格 extra 中标题写明输出模式、输出格式或双语交付的章节，例如 Mode A–J 路由，在长视频写作时会被忽略，不修改风格文件）；所有视频模式的扩写正文固定为英文（旁白、对白、招牌、画面文字等原文保留），自定义风格可以追加自己的要求并调整内容、风格和镜头偏好，但不能改变正文语言；标准 H3 按官方 h3-prompt-writing，标准风格不预置额外的可选要求；「规范提示词」不套用风格
- 主提示词区和长视频区都从提示词风格菜单底部进入“管理提示词风格…”；按功能列出提示词风格，可以新建、复制、删除并进入详情编辑。H3 字段、结构、标签和原文保留规则固定，其余要求由用户添加
- 模型配置保存先检查再决定是否写盘；检查通过后保存并关闭，发现问题可返回修改，或保存为草稿并关闭
- 中英文界面切换；新生成文件的默认文件名跟随当前界面语言

### 更新记录

完整列表见 [CHANGELOG.md](CHANGELOG.md)。

- **v1.6.0** — 人物替换（原换人）改为支持 1–4 张独立参考图，不再固定两张一组；新增逐张目标映射，并在目标映射标签中建议近景用一张、中远景用两张；场景替换（原换场景）同步改名；文档测试版本同步为 DSH 0.3.0-rc.5 / Tela 0.5.26。
- **v1.5.0** — 长视频默认改为 AI 规划、动态尾帧续写：harness 决定 2–12 段和每段帧数（5–362，`17n+5`），在每段生成前按真实起始帧写该段提示词，校验计划/分段结果并显示实际提示词；包含首帧缺图提醒、提示词风格输出格式隔离、声音锚点校验、英文进度提示、Node 测试以及中英文和开发文档更新。旧的单次 `/long-video/prompt` 路由和 AI 写长文按钮已移除；保留手动分镜。
- **v1.4.0** — 共用播放器改为先完整载入文件再使用浏览器原生控制条，拖动与跳转更可靠；人物替换 AI 读图改为 skill 驱动的有边界 harness，固定每组两张参考图、要求用户明确映射，并在校验后最多修复一次；正在执行或排队的人物替换任务与已完成/已失败的生成结果分开展示，清空草稿只清空已完成/已失败的人物替换结果。
- **v1.3.1** — 安装器下载更稳定：优先使用经 SHA-256 校验的镜像，tela 安装包按 24 段并发下载并在分块卡住时自动重试，校验通过的缓存安装包会复用；取消安装会中止当前 tela 下载以及自动安装 ffmpeg 的阶段。
- **v1.3.0** — 共用播放器改用自绘时间轴，支持在 DSH 面板内拖动和点击跳转；视频模式扩写正文固定为英文并保留旁白/画面文字原文；人物替换 AI 提示词会记录原目标外观并明确移除原目标；SeedVR2 超分与 RelayVSR 一并更新到文档。
- **v1.2.0** — 人物替换新增 AI 读图生成官方 MiniMax-H3 六段式提示词，并把其他可见人物写为保留主体；移除人物替换页独立的自然语言/六段式模板按钮；超分任务列表改为按创建时间倒序；同步中英文文档、面板帮助和包元数据。
- **v1.1.0** — 模型扫描和候选选择、全新安装不建空版本、文生图 / 图生图拆分与一次性迁移、DSH 生图工具双页检查、首尾帧音频默认值整理、Tela 0.5.22+ 的 multipart `audio` 字段兼容与显式视频 VAE 解码路径修复；补全英文界面、新增四份英文详细文档并更新 README 截图。
- **v1.0.1** — npm 发布（`dsh-tela`），补齐完整更新记录、README 和 Release 说明；运行时代码与 v1.0.0 相同。
- **v1.0.0** — 按功能保存模型版本与迁移；H3-Image 文生图/图生图/重绘和图片库；参考音频标签与额外音频；规范提示词和提示词风格；带 H3-Image NVFP4 警告的模型下载页；界面与文档更新。

### 要求

- 目前**仅支持 Windows**
- DSH `^0.3.0-rc.2`（已在 DSH 0.3.0-rc.5 上测试）
- 支持 tela 的 NVIDIA 显卡和驱动
- tela（测试版本 0.5.26）、ffmpeg/ffprobe 和 MiniMax-H3 / H3-Image 模型文件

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
     dsh plugin add https://github.com/gjunyoung/dsh-tela/releases/download/v1.6.0/dsh-tela-1.6.0.tgz
     ```

   - 或直接安装 GitHub 仓库：

     ```powershell
     dsh plugin add github:gjunyoung/dsh-tela
     ```

   - 也可以在 DSH 的 **插件 → 添加插件**里粘贴 `dsh-tela`、Release 包地址或仓库地址。
   - npm 包是 [`dsh-tela`](https://www.npmjs.com/package/dsh-tela)，`dsh plugin add dsh-tela` 会安装 npm 上的最新版本。
3. 启用插件，点击左侧边栏的 **Tela**。
4. 用「一键下载并安装」安装 tela 和 ffmpeg，或在「引擎设置」里指定已有的 `tela.exe`。安装器会分 24 段并发下载 tela，优先走经 SHA-256 校验的 `gh-proxy.com` / `ghproxy.net` 镜像（GitHub 作为回退），卡住的分块会自动重试，校验通过的缓存包会复用；在下载 tela 或自动安装 ffmpeg 的阶段都可以点击「取消安装」中止。
5. 点顶栏 **说明文档旁边的“模型下载”**（或看 [docs/MODELS.md](docs/MODELS.md)），按自己的显存档位下载模型，放到任意目录；已经在 ComfyUI 里且 Tela 兼容的文件也可以直接用。
6. 在模型功能里，点页签旁的模型版本（如「首尾帧 | Pika H3」），或点「修改配置」。全新安装还没有模型版本：打开「修改配置」，点「＋ 新增版本」，填写名称、类型和文件路径。模型配置顶部会自动扫出 Tela 模型目录；如果模型在 ComfyUI 里，先点「添加 ComfyUI 目录」选择 ComfyUI 的 `models` 文件夹，再点「重新扫描」。配置窗口按「功能 → 模型版本 → 文件与参数」三级操作：每个模型文件有地址输入框、「选择文件」按钮和候选下拉，可以从扫描结果里选，也可以直接填写或选择任意路径。版本名称自己填写，例如 Pika H3、Pi H3。「文生图」和「图生图」现在是两个独立的模型版本页（主模型都是 H3-Image），可以分别设置 LoRA；图生图版本还可以单独选择视频 VAE 来编码参考图。旧的合并配置会自动迁移：原图片版本保留给文生图，图生图自动获得一份基础模型文件副本和旧版本选过的视频 VAE（如有），但不会复制 LoRA，也不提供「从文生图复制」按钮。

升级说明：旧版本的模型预设会在插件首次加载时迁移为每个功能的版本，并自动备份为 `tela-workbench.v1-backup-*.json`。迁移出的版本带「请确认」标记，需要打开「修改配置」，核对文件并勾选迁移确认后才能启动引擎。所有模型都按绝对路径使用；VAE 可以留在 ComfyUI 的嵌套子文件夹里，不再需要复制到平铺目录。文生图 / 图生图拆分配置是自动的一次性迁移：原图片版本留给文生图，图生图得到基础文件副本和旧版本选过的视频 VAE（如有）；LoRA 不会复制，也没有复制按钮。

全新安装不会预建空的模型版本：先打开「修改配置」，点「＋ 新增版本」，再填写名称、类型和文件路径。

完整的安装、模型目录和排错说明提供英文版（[docs/en/INSTALL.md](docs/en/INSTALL.md)、[docs/en/MODELS.md](docs/en/MODELS.md)、[docs/en/DETAIL.md](docs/en/DETAIL.md)、[docs/en/AGENT.md](docs/en/AGENT.md)）和中文版（[docs/INSTALL.md](docs/INSTALL.md)、[docs/MODELS.md](docs/MODELS.md)、[docs/DETAIL.md](docs/DETAIL.md)）；版本历史见 [CHANGELOG.md](CHANGELOG.md)。

模型文件不随仓库分发；tela 和模型权重分别遵守它们自己的许可证。tela 当前使用 Business Source License 1.1，使用前请阅读[上游许可证](https://github.com/sfumato-ai/tela/blob/main/LICENSE)。

GitHub 仓库是 `gjunyoung/dsh-tela`，npm 包是 [`dsh-tela`](https://www.npmjs.com/package/dsh-tela)。

## Development

The plugin source is plain JavaScript for the DSH Host and Client:

- `index.js` — Host plugin (engine setup, local HTTP routes, jobs, files, tela integration)
- `client.js` — Client plugin (DSH panel, slots, forms, video library)
- `locale/` — DSH plugin-manager metadata
- `docs/` — detailed documentation (English in `docs/en/`, Chinese in `docs/`)

The plugin has no npm runtime dependencies and no install-time build scripts. Check syntax with:

```bash
node --check index.js
node --check client.js
```
