# Changelog

Notable user-visible changes to Tela Workbench. English and Chinese sections are provided for each release.

## v1.0.1 — 2026-12-18

### English

- **npm distribution:** published the plugin on npm as `dsh-tela`; install with `dsh plugin add dsh-tela`.
- **Complete release notes:** added this changelog, filled in the full cumulative v1.0.0 change list in the README and GitHub Release notes, and refreshed the install links for v1.0.1.
- **Package maintenance:** included this changelog in the published package. Runtime code is unchanged from v1.0.0.

### 中文

- **npm 发布：** 插件以 `dsh-tela` 发布到 npm，可直接用 `dsh plugin add dsh-tela` 安装。
- **完整更新说明：** 新增本变更记录，在 README 和 GitHub Release 中补齐 v1.0.0 以来的累计改动，并更新 v1.0.1 安装链接。
- **包维护：** 发布包包含本文件；运行时代码与 v1.0.0 相同。

## v1.0.0 — 2026-12-18

### English

#### Model configuration and migration

- Per-function model versions: each version stores explicit absolute paths for its checkpoint, text encoder, video/audio/image VAEs, optional DWD adapter, LoRAs and sampling parameters.
- New three-level **function → model version → files and parameters** dialog, with file-role checks, save validation, draft saving, version switching beside the active tab, and automatic engine switching before the next job.
- Old presets migrate into per-function versions with `tela-workbench.v1-backup-*.json` backups. Migrated versions must be confirmed before they can start the engine.

#### Still images (MiniMax-H3-Image)

- Text-to-image, image-to-image and canvas redraw with Ref2VA; results are saved to the new image library.
- Image prompt template library, per-mode prompt settings, a fixed-base prompt, seed/aspect-ratio/count controls, and a redraw mask editor.
- Optional local DSH image generation and image editing tools.

#### Reference media and prompt labels

- Reference slots accept images and videos; the extra-audio area is folded by default and can be added explicitly.
- Audio modes: auto, keep the reference video's original audio, generate audio, or no audio. Reference-video original sound and extra audio are shown with distinct, clear numbering.
- `规范提示词` turns colloquial references into canonical `<Picture N>` / `<Video N>` / `<Audio N>` labels; AI prompt expansion receives the same media-label manifest.

#### Prompt styles

- Per-function prompt styles with a manager to create, copy, edit and delete styles; selectable beside AI expand.
- The standard H3 style follows the official h3-prompt-writing requirements, with fixed H3 structure, labels and original-language rules. Custom styles can add requirements, including language and shot preferences; format normalization does not apply a style.

#### Video workflows

- Viggle reference image slots share drag/drop, paste, upload, replace, zoom and clear interactions with the first/last-frame page; task rows are shared too.
- Person swap supports natural-language and six-section prompts, and reference images without pinned frames. Scene change explains when target frames should be pinned to source frames.
- Existing first/last-frame, reference, long-video, Viggle Remake and RelayVSR workflows remain available.

#### Model downloads and documentation

- New `docs/MODELS.md` and the in-panel **模型下载 / Model downloads** page: 29 model files grouped by component and feature, with separate domestic (`hf-mirror.com`) and international (Hugging Face) links in tables.
- Tela compatibility warning: ordinary ComfyUI / Comfy-Org NVFP4 H3-Image main weights are not Tela-compatible. Use Tela-supported Comfy-Org H3-Image INT8 `convrot`, Sfumato INT4/W4A8, or Sfumato NVFP4 (Blackwell only).
- Covers H3-Image, FL2VA, Ref2VA, Viggle Remake, RelayVSR, text encoders, VAEs, LoRA and DWD adapters, with a note that models can also be downloaded from ModelScope.
- README, INSTALL, DETAIL and AGENT documentation updated; package descriptions and English/Chinese metadata refreshed.
- UI consistency: unified button and disabled states, reorganized prompt toolbars, clearer module labels and help content.

### 中文

#### 模型配置与迁移

- 每个功能可保存多个**模型版本**：每个版本明确记录主模型、文本编码器、视频/音频/图片 VAE、可选 DWD 适配器、LoRA 和采样参数的绝对路径。
- 新的三级配置窗口：**功能 → 模型版本 → 文件与参数**，带文件角色校验、保存检查、草稿保存、页签旁的版本切换，以及任务前自动切换引擎。
- 旧预设会迁移为按功能的模型版本，并备份为 `tela-workbench.v1-backup-*.json`；迁移版本需要确认后才能启动引擎。

#### 静态图像（MiniMax-H3-Image）

- 新增文生图、参考图改图和底图重绘（Ref2VA）；结果保存到图片库。
- 图片提示词模板库、按模式的提示词设置、固定底稿、种子/比例/张数设置、重绘遮罩编辑器。
- 可选的 DSH 本地生图和改图工具。

#### 参考素材与提示词标签

- 参考图槽支持图片和视频；额外音频区默认收起，需要时再点「添加额外音频」。
- 音频模式：自动 / 沿用参考视频原声 / 生成 / 无音频。参考视频自带的声音和额外音频分别显示，并明确编号。
- 「规范提示词」把口语化引用改成规范的 `<Picture N>` / `<Video N>` / `<Audio N>` 标签；AI 扩写使用同一份素材标签清单。

#### 提示词风格

- 按功能的提示词风格：可以新建、复制、编辑和删除；从 AI 扩写旁的提示词风格按钮选择。
- 标准 H3 风格遵循官方 h3-prompt-writing；H3 字段、结构和原文保留规则固定。自定义风格可以追加要求，包括正文语言和镜头偏好；「规范提示词」不套用风格。

#### 视频功能

- 换人/换场景的参考图槽与首尾帧共用拖动、粘贴、上传、更换、放大和清除操作；任务结果也使用同一套任务行。
- 换人支持自然语言和六段式提示词，参考图可以不钉帧；换场景会说明何时应把目标帧钉到来源帧。
- 首尾帧、参考图、长视频、换人/换场景和 RelayVSR 超分等原有流程继续可用。

#### 模型下载和文档

- 新增 `docs/MODELS.md` 和面板里的「模型下载」页：按组件和功能分区，用表格列出 29 个模型文件的国内（hf-mirror.com 镜像）和国外（Hugging Face）直链。
- 明确生图兼容性：普通 ComfyUI / Comfy-Org NVFP4 H3-Image 主模型不能用于 Tela；请用 Tela 支持的 Comfy-Org H3-Image INT8 `convrot`、Sfumato INT4/W4A8，或 Sfumato NVFP4（仅 Blackwell）。
- 覆盖 H3-Image、FL2VA、Ref2VA、Viggle Remake、RelayVSR、文本编码器、VAE、LoRA 和 DWD 适配器，并提示也可以去魔搭自行下载。
- 更新 README、INSTALL、DETAIL、AGENT 文档，以及包描述和中英文元数据。
- 界面细节：统一按钮和禁用状态，重新整理提示词工具栏，模块名称和说明文案更清楚。

## v0.1.0 — 2026-12-15

Initial public release. See the [v0.1.0 release notes](https://github.com/gjunyoung/dsh-tela/releases/tag/v0.1.0).
