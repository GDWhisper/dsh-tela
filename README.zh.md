# 创作台

**创作台**是一个非官方 Windows DSH 插件，用来在 DSH 面板里安装、配置并驱动本地 [tela](https://github.com/sfumato-ai/tela)（MiniMax-H3 / H3-Image）引擎。

[English](README.md) | 中文

## 功能

- **视频生成** — 首尾帧（可附加参考素材）、参考图/视频/音频（各最多 16 个，支持 `size`/`window`/`prompt_only` 修饰符与 `pins` 钉帧预检）、视频局部重绘（`canvas` + `mask` + `denoise` + `facefix`）、`dub` 无损配音、`forced:START-END` 音频窗口锁定、`extend` 续写、ControlNet-Union v2、RefMod（含在线烘焙）、Dials、长视频（AI/手动尾帧拼接、原生 `windowed` 窗口化流式长片、最多 64 镜头的 `shots` 故事板）、人物替换（AI 读图生成官方六段式或视觉 RefMod）、场景替换；运行中任务支持即时取消、实时预览帧 / SSE 进度与完成后一键 `remix` 重混
- **图片生成** — 文生图（单次请求 1–10 张批量、种子自动派生、PNG/JPEG/WebP 格式与画质设置）、参考图改图（最多 16 张参考图）和底图重绘（MiniMax-H3-Image、Ref2VA 静帧及 Ideogram 4.6），结果进入图片库；顶部硬件状态行可开启开关，将 `studio_generate_image` / `studio_edit_image` 暴露给 DSH 对话
- **超分与资料库** — RelayVSR x2/x4 与 SeedVR2 3B/7B Sharp 像素超分（引擎运行时支持 HTTP 独立超分免停机，或 CLI 独占模式；支持链式超分、量化与参数修饰符）、5 种 H3 潜空间二采模式（含 TaoMate-RefVSR 2K）；视频库、图片库与持久化生成历史
- **灵感页签** — 浏览 POSE & CHARACTER Atlas 的角色卡、姿势/深度图、服装与人像，可收藏并一键发送到各工作流（需要在 DSH 里配置好 Atlas MCP 服务）。内容安全默认锁定为 SFW 安全模式；显示并调整该设置的开发者模式需已登录本机的 GitHub CLI（`gh`）且已给本项目点 Star，每 10 分钟后的按需操作会复查 Star，DSH 重启后自动重新锁定（复查遇到网络超时等无法确认的情况时保留当前已验证会话）。
- **AI 提示词工具** — 通过 DSH 里已配置的对话模型做提示词扩写、长视频规划与逐段写作，并可按功能保存可编辑的提示词风格
- **模型配置** — 一键安装/更新 tela 与 ffmpeg，或指定已有的 `tela.exe`；扫描 Tela、ComfyUI 与本机 HuggingFace Hub 缓存（`HF_HUB_CACHE`/`HF_HOME`）；模型槽支持远程 `hf://` / HuggingFace / Civitai URL（启动时下载一次并缓存，HTTP 请求永不下载）；泛化 safetensors 文件头变体识别（防止改名绕过硬校验）；全局 `extraArgs` × 版本 preset 全量交叉冲突矩阵；内置 FastH3 Omni、AnyFlow 2.0、LightX2V 8 步、pi-H3 DWD / LoRA overlay、Plato Key + 2B/4B/8B 编码器、LoRA 规则、`spectral`/`guidance`/`slg`/`cfg` 交叉预检、非 Ideogram 图生图/重绘必填视频 VAE 与显卡算力 `--quant` 门禁
- **监控与界面** — 面板内查看引擎日志、显存/内存、实时预览帧、运行任务与进度；中英文界面可切换

## 截图

![首尾帧面板（中文界面）](assets/screenshots/05-first-last-frame-zh.png)

<details>
<summary>更多截图</summary>

![长视频面板（英文界面）](assets/screenshots/02-long-video-en.png)

![模型配置（英文界面）](assets/screenshots/03-model-settings-en.png)

![视频库（英文界面）](assets/screenshots/04-video-library-en.png)

![文生图面板（英文界面）](assets/screenshots/06-text-to-image-en.png)

</details>

> 模型配置和视频库截图中的路径为开发机环境，仅作示意。

## 要求

- **目前仅支持 Windows**（插件使用 PowerShell 和 Windows 命令）
- DSH `^0.3.0-rc.2 || ^0.4.0-alpha.1`（已在 DSH 0.3.0-rc.5 上测试）
- 支持 tela 的 NVIDIA 显卡和驱动（见 tela 的硬件要求）
- tela（测试版本 0.6.1）、ffmpeg/ffprobe 和 MiniMax-H3 / H3-Image 模型文件——均不随仓库分发
- 可选：已登录的 GitHub CLI（`gh`）且已给本项目点 Star——用于开启开发者模式并调整灵感页的内容安全设置

## 快速开始

1. 在 Windows 上安装 DSH，然后任选一种方式添加插件（也可以在 **插件 → 添加插件** 里粘贴名称或地址）：

   ```powershell
   dsh plugin add dsh-studio            # npm 包（发布后可用；当前 GitHub 仓库仍为 GDWhisper/dsh-tela）
   dsh plugin add github:GDWhisper/dsh-tela
   # 或者从最新 GitHub Release 下载 .tgz，再把它的地址传给 `dsh plugin add`
   ```

2. 启用插件并点击左侧边栏的 **创作台**。用「一键下载并安装」安装 tela 和 ffmpeg，或在「引擎设置」里指定已有的 `tela.exe`。
3. 点顶栏 **说明文档** 旁边的「模型下载」（或看 [docs/MODELS.md](docs/MODELS.md)），按自己的显存档位下载模型，放到任意目录；已经在 ComfyUI 里且 Tela 兼容的文件也可以直接用。
4. 在某个功能页签旁点模型版本（如「首尾帧 | Pika H3」），或点「修改配置」，用「＋ 新增版本」新建版本并填写文件路径（可从候选下拉里选、用选择文件、或直接输入路径）。全新安装不预建任何模型版本；完整流程见 [docs/INSTALL.md](docs/INSTALL.md)。

> **生图模型警告：** 普通的 ComfyUI / Comfy-Org NVFP4 H3-Image 主模型（例如 `diffusion_models/minimax_h3_image_pruned_nvfp4.safetensors`）**不能用于 Tela**，即使文件名里写着 nvfp4。请使用 [docs/MODELS.md](docs/MODELS.md) 里列出的 Tela 支持的 H3-Image 权重；Tela 的 NVFP4 只支持 Blackwell 显卡（RTX 50 系 / RTX PRO 6000 / GB10），RTX 30/40 请用 INT8 或 INT4。

## 文档

详细说明在 [docs/](docs/) 目录：中文版在根目录，英文版在 `docs/en/`：

- [INSTALL](docs/INSTALL.md) — 安装、引擎设置与首次配置
- [MODELS](docs/MODELS.md) — 按功能分组的模型下载链接（Hugging Face + 国内镜像）
- [DETAIL](docs/DETAIL.md) — 全部工作流细节：音频模式、提示词风格、AI harness、资料库、排错
- [AGENT](docs/AGENT.md) — 供 Agent 操作面板时的说明
- [CHANGELOG](CHANGELOG.md) — 完整版本历史

## 网络与数据

插件在本机运行，并与本地 tela HTTP 服务通信。它联网只用于：你请求安装时，从 GitHub 获取 tela 发布信息与安装包（经 SHA-256 校验、优先镜像）和从上游源下载 ffmpeg；打开你点击的模型下载链接；以及在使用 AI 扩写或长视频规划时，把提示词文本和参考帧/图片发送给你在 DSH 中配置的对话模型服务商。插件没有独立的分析或遥测服务；生成文件、日志和缓存都留在你选择的目录里。在共享机器上运行前请先审阅代码。

## 限制

- 仅支持 Windows
- 切换功能、模型版本或模型文件内容需要重启引擎（约 30 秒）；没有任务在跑时，面板会在下一次生成前自动切换
- 模型校验、超分和引擎启动可能耗时较长，取决于本地显卡和文件

## 许可证

- 插件代码：**Business Source License 1.1（`BUSL-1.1`）**，见 [LICENSE](LICENSE)。个人非商业使用、学术/非营利研究、非生产评估，以及综合财务规模（Total Finances）严格低于 **100 万美元**的生产使用均免费（超额后有 60 天宽限期）；首次公开发布 4 年后自动转为 **Apache-2.0**（本版本为 `2031-01-02`）。超过门槛或涉及排除的托管服务需联系 [gdwhisper@protonmail.com](mailto:gdwhisper@protonmail.com) 获取商业授权。
- 历史版本与上游声明：见 [NOTICE](NOTICE)（源自 `gjunyoung/dsh-tela` 的原始部分仍遵守 MIT 许可证；本次切换前已发布的版本仍适用其原发布许可证）。
- [tela](https://github.com/sfumato-ai/tela) 是 ScrapeGraphAI Inc.（Sfumato AI）的独立项目，使用 Business Source License 1.1；你对 tela 的使用受其[许可证](https://github.com/sfumato-ai/tela/blob/main/LICENSE)约束。
- MiniMax-H3 / H3-Image 权重及其他模型文件由各自发行方按其许可证分发；除非适用许可证允许，不要二次分发这些文件。

## 致谢

本项目最初源自 [gjunyoung/dsh-tela](https://github.com/gjunyoung/dsh-tela)，原作者为 **gjunyoung**；此后已在本仓库独立演进。同时感谢 tela 引擎作者 [Sfumato AI](https://github.com/sfumato-ai/tela)，以及 MiniMax-H3 / H3-Image 模型权重的发行方。

## 开发

插件主体是面向 DSH Host 与 Client 的原生 JavaScript，没有运行时依赖、也没有安装期构建脚本：

- `index.js` — 宿主接线与 Cordis 生命周期；后端功能在 `src/server/` 的聚焦 ES 模块中（路由在 `src/server/routes/`）
- `src/client/` — 面板源码；`client.js` 由它通过 `npm run build:client` 生成，不要直接改 `client.js`
- `locale/` — 插件管理器元数据；`docs/` — 详细文档（中文在根目录、英文在 `docs/en/`）

```bash
node --check index.js
npm run build:client   # 从 src/client/ 重新生成 client.js
npm test               # test/ 下的 node:test 测试套件
```

---

仓库：<https://github.com/GDWhisper/dsh-tela> · [最新发布](https://github.com/GDWhisper/dsh-tela/releases/latest) · npm：[dsh-tela](https://www.npmjs.com/package/dsh-tela) · [更新记录](CHANGELOG.md)

> **本项目是社区作品**，与 Sfumato AI / ScrapeGraphAI Inc. 没有关联，也未获得其赞助或背书。仓库不包含 tela 源码、tela 二进制或模型权重；它们各自遵守自己的许可证（见[许可证](#许可证)）。
