# 创作台

把本地 [tela](https://github.com/sfumato-ai/tela)（MiniMax-H3 的 C++/CUDA 推理引擎）接进 DSH 的面板：
安装与配置引擎、生成首尾帧 / 参考图 / 长视频 / 人物替换 / 场景替换 / 超分，管理成片与提示词。

面向人的安装步骤见 `INSTALL.md`，面向 AI 的配置与排错见 `AGENT.md`。本文档描述**实现与当前行为**。

界面里把模型配置页统一称为「功能」；内部代码、配置字段和 API 参数仍沿用 `page` / `pageId`。

## 界面入口与右侧边栏

- **左侧边栏图标**：注册在 `sidebar.panellist`，`label` 由 `brandTitle` 提供（中文「创作台」/ 英文「Creative Studio」，宿主在注册时读取），点击后在主区域显示完整面板
- **对话顶部快捷图标**：注册在 `conversation.session.header.utilities`，显示为无边框单图标（悬停显示「在右侧栏打开创作台」），点击后调用 `ctx.sidebarRight.openTab('studio-workbench')`，在右侧边栏打开同一个工作台；可在工作台「引擎设置」弹窗或 DSH 插件详情页（`plugins.bundle.config`）开关显示，默认开启，切换后立即生效并保存在 `localStorage['studio-workbench.header-entry.v1']`
- **右侧边栏页签**：通过 `ctx.sidebarRightTabs.register({ id: 'dsh-studio-workbench/workbench', kind: 'studio-workbench', title, guide, keepMounted: true })` 注册类型，正文注册在 `sidebar.right.pane.tab`（key 必须等于定义 `id`）
- 客户端插件需声明注入 `['slots', 'sidebarRight', 'sidebarRightTabs']`；缺少 `sidebarRightTabs` 会导致页签类型和正文都不注册，缺少 `sidebarRight` 会导致顶部按钮打不开
- 右侧引导页卡片使用当前 API 的 `guide` 结构：`{ order, title(), description() }`
- npm 包名和客户端模块 ID 为 `dsh-creative-studio`；面板 ID、右侧页签 ID、API 路由、配置文件和草稿 key 统一使用 `dsh-studio-workbench` / `studio-workbench`（已从 `dsh-tela-workbench` / `tela-workbench` 迁出），界面显示名统一为「创作台」
- **中英文切换**：顶栏按钮在 `English` / `中文` 间切换，只切换插件面板自身的界面语言，不修改 DSH 的语言设置；选择保存在 `localStorage['studio-workbench.lang.v1']`。界面所有文案通过内嵌的 `EN_DICT`（836 条原文翻译 + 人工修正）与动态消息规则翻译，英文模式下文档/弹窗随之切换。左侧边栏标签在宿主注册时读取 `brandTitle`，面板内切换语言时不会强制刷新宿主侧栏
- **默认文件名跟随界面语言**：英文界面新任务使用 `first-last-frame-` / `reference-` / `person-replacement-` / `scene-replacement-` / `long-video-` / `last-frame-` 前缀；中文界面使用 `首尾帧-` / `参考图-` / `人物替换-` / `场景替换-` / `长视频-` / `尾帧-`。任务列表和长视频识别同时兼容旧前缀 `person-swap-` / `scene-change-` / `换人-` / `换场景-`

## 它做什么

- **安装与发现**：用户选一个安装目录后，插件下载 tela 最新版 zip：当 GitHub API 提供 SHA-256 摘要时优先走 `gh-proxy.com` / `ghproxy.net` 镜像，GitHub 作为回退；tela 按 24 段并发下载，支持断点续传（半截分块按磁盘已有字节偏移续拉追加，完整分块直接跳过，未完成 `.parts` 分块缓存自首次下载起 24 小时内有效，超期或换版本自动清空重下；合并并校验大小后删除 `.parts`）。压缩包本身**不长期缓存**：`installTela` 在 `finally` 中无论成败删除 tela zip，`installFfmpeg` 每次源尝试结束删除压缩包；`cleanupInstallCache` 在插件启动后及复用每分钟 `idleTimer`（内部 10 分钟节流）自动清理 `tela-install` 下过期 `.parts`、空闲超 10 分钟的残留 zip/7z、超 1 小时的 `extract-*` / `ffmpeg-extract` 目录（安装进行中跳过，符号链接与未知文件不动）。随后解压并自动安装 `ffmpeg.exe` / `ffprobe.exe` 到 `<安装目录>\bin`。取消会中止下载，也覆盖解压后自动安装 ffmpeg 的阶段。也支持手动选择已有 `tela.exe`。
- **环境自检**：发现 tela / ffmpeg 并读取版本；模型是否可用改由每个功能版本的显式文件检查负责
- **启动 / 停止 / 接管**：拉起 `tela serve`，DSH 重启后若端口上已有健康引擎则接管；停止时必要时按端口查 PID 后结束
- **路径与缓存**：
  - 模型目录默认 `<tela 安装目录>\model`；未检测到 tela 时显示「未设置」
  - 输出 / 输入 / 日志 / 索引放在 `<tela 安装目录>\output`、`input`、`studio-workbench.log`、`library.json`
  - 缓存目录 `<tela 安装目录>\cache`，spill 在 `<tela 安装目录>\cache\spill`；启动 tela 时传入 `TELA_CACHE` / `TELA_SPILL_DIR`
  - 自动创建 `model\vae`、`model\text_encoders`、`model\upscale_models`
- **主生成管线**：
  - 首尾帧（FL2VA）：纯文字 / 仅首帧 / 仅尾帧 / 首尾都给，也支持叠加可选参考图/视频/音频（但注意 Tela 0.6.1 `serve` 下带图片 `job.refs` 会触发上游 `cannot upgrade shared ledger gate` 锁缺陷，0.6.2+ 已修复，见 `AGENT.md`）；音频只有“生成音频 / 无音频”，默认生成音频，不再提供“自动”选项
  - 参考图（Ref2VA）：参考图、参考视频、额外音频上限各放宽至 **16**（前 9 个参考槽与前 4 个音频槽默认可见，其余折叠），超限直接报 400 而不静默截断；支持 per-slot 参考修饰符（`size` / `window` / `prompt_only`），带修饰符时改走 JSON `images` / `videos` / `audios` 字段传输（单次编码上限 240 MB），并内置 `pins` 预检。新镜头音频默认“自动”，只有一个带声音的参考视频且没有额外音频时沿用原声，否则生成音频；参考图、参考视频画面、参考原声、额外音频都显示引用标签
  - 图片：文生图、图生图（参考图改图）各有独立的模型版本页，LoRA 分开配置；支持 **H3-Image**、**Ideogram 4.6** 与 **Ref2VA 静帧**（`kind=ref2va`，文生图默认 **4MP `2048x2048`**，避免 H3-Image 默认 16MP）。文生图的 `imageVae` 已改为可选/`auto`（留空不传、填 `auto` 传 `--image-vae auto`，缺失时回退视频 VAE）；非 Ideogram 图生图必须配置视频 VAE 编码参考素材（Ideogram 4.6 使用 Flux.2 VAE，不需要视频 VAE）。内置 **Ideogram 4.6 低显存文本编码器套组**（`int8-w4a16` / `int8-w4a8` / 仅 Blackwell 的 `int8-nvfp4`）、几何/参考图 token 预算/snapback 静默失效实时预检（`src/server/ideogram-rules.js`）以及 **H3 32 倍数尺寸预检**。文生图单次请求支持 1–10 张批量、固定种子按 `seed+i` 派生；输出格式（PNG/JPEG/WebP）跟随引擎设置的「图片默认输出格式」（修改立即生效），画质在文生图页按需填写（0–100，留空用引擎默认质量）。非 Ideogram 重绘使用 Ref2VA 主模型 + 图片 VAE + 视频 VAE（必填，编码底图）生成静帧；结果进入图片库
- **本地生图 / 改图（DSH 工具）**：顶部硬件状态行有「DSH 本地生图 / 改图能力」开关；开启后 DSH 对话按可用情况提供 `studio_generate_image`（使用文生图当前版本）和/或 `studio_edit_image`（使用图生图当前版本）。两个图片模型页独立检查：仅一个通过时也会放行并注册对应工具，另一个未就绪时在工作台内做可关闭的软提醒；两个都未通过才阻止开启。任一图片模型页改动后会重新检查
- **长视频**：默认「AI 动态」模式：AI 先规划 2–12 段和每段 5–362 帧（`17n+5`），开始生成后由 AI 在每段提交前根据实际首帧/上一段真实末帧写该段提示词，再自动串行生成并合并；纯文字规划与首帧规划分别对应第 1 段无首帧/使用用户首帧。「手动分镜」保留原有编辑片段流程。音频只提供「生成音频 / 无音频」，默认生成音频
- **人物替换 / 场景替换（Viggle Remake）**：引导视频 + 参考图 + 提示词；人物替换支持「AI 读图生成」：上传 1–4 张参考图（不要求固定分组或脸部特写/三视图配对），先在「目标与参考图映射」中指定每张参考图对应哪个人；harness 用当前 DSH 视觉模型做场景规划，按固定 skill 和可编辑补充经验让模型写官方 MiniMax-H3 六段式，再校验并最多修复一次（模型不调用工具，需要支持图片输入的模型）。钉帧可选；场景替换目标帧建议钉到来源帧（不钉时只作为外观参考、构图由模型决定）。参考图槽和下方任务结果分别复用首尾帧的图片槽与任务列表交互；人物替换最多 4 张参考图、场景替换最多 2 张目标帧；音频固定沿用引导视频原声。带 ffmpeg 小工具（帧率、裁剪、转码、帧数、normalize）
- **超分**：独立 `tela render` 进程，源文件来自视频库；模型和配套 VAE 都来自「超分」页当前版本
- **视频库**：统一播放器（先将完整媒体取回为本地 Blob，再使用浏览器原生控制条：播放/暂停、点击或拖动进度、音量/静音、全屏；加载中显示进度动画，媒体错误可重试；视频/音频走 `/clip` 或 `/preview`）、打开文件夹、单条/批量删除、分页
- **续拍与合并**：视频库/已保存任务可「续首尾帧」「续参考图」；勾选多条可「合并所选」并调整顺序（先 `-c copy`，失败自动重编码）
- **提示词工具**：FL2VA 三段式 / Ref2VA 六段式；「规范提示词」整理文本并把口语化的素材引用改成引用标签，同时保留旁白、对白、招牌、画面文字等原文；「AI 扩写」根据当前 DSH 模型能力读取图片。AI 扩写旁选择的是「提示词风格」；标准 H3 按官方 h3-prompt-writing，标准风格不预置额外可选要求；所有视频模式的扩写正文固定为英文（旁白、对白、招牌、画面文字等原文保留），自定义风格可追加可选/额外要求并调整镜头偏好，但不能改变正文语言。H3 字段、结构、标签、时间记法和原文保留不可改；FL2VA 官方规则通常偏好单镜头，Ref2VA 仍可使用多镜头。提示词管理入口在提示词风格菜单底部，主提示词区和长视频区一致；额外要求可用于粘贴 skill 文本
- **长视频提示词**：AI 动态模式先由 `/long-video/plan` 生成计划，再由逐段写作阶段在每段生成前根据实际首帧/上一段真实末帧写当前段的三段式提示词。固定 skill 位于 `skills/long-video`；规划使用固定 plan skill，逐段写作使用固定 base/segment skill、固定 H3 规则和当前 `long` 提示词风格。所有描述正文固定英文，台词、旁白/画外音、歌词、招牌和画面文字保留原文；每个模型调用最多修复一次；规划与逐段写作都不检查模型视觉能力，模型不能读图时调用失败，不静默降级
- **实时状态**：SSE 一条长连接推送引擎、任务、超分、长视频进度；客户端只在需要时读取完整 `/state`
- **顶栏**：说明文档 / 模型下载 / 致谢弹窗、刷新（软刷新数据，不跳转）、清空草稿（清掉表单、已完成/已失败的超分任务记录和人物替换页的生成结果；正在执行或排队的人物替换任务保留，不动配置与已生成文件）

## 它不做什么

- 不自己调度 GPU：`tela serve` 已把渲染串行化
- 不解析引擎的渲染日志进度：读取 HTTP 的 `progress` 字段
- 不自动下载模型；下载地址在顶栏「模型下载」、安装说明和 `docs/MODELS.md` 里
- 不实现参考图模式的自动长视频：长视频目前只使用首尾帧（FL2VA）管线
- 不强杀正在运行的任务来切换模型：切换模型不直接终止运行中的任务；如需停止，排队/运行中的视频任务可点「取消」，长视频可点「取消长视频」立即取消当前分段并停止后续分段

## 默认路径与环境变量

| 项 | 默认值 | 覆盖方式 |
|---|---|---|
| 引擎二进制 | `<tela 安装目录>\bin\tela.exe`（用户保存的配置优先） | `STUDIO_WORKBENCH_EXE` |
| 模型目录 | `<tela 安装目录>\model` | 设置里的 `modelsDir` 或 `STUDIO_WORKBENCH_MODELS` |
| ComfyUI 模型目录 | 未设置时自动探测 `~/ComfyUI/models` | 设置里的 `comfyDir` 或 `COMFYUI_MODELS` |
| 文本编码器 | 每个模型版本显式保存 | 功能版本的 `files.textEncoder`（旧配置的 `textEncoder` 只用于迁移） |
| 输出 / 输入 | `<tela 安装目录>\output` / `input` | `STUDIO_WORKBENCH_OUTPUT` / `INPUT` |
| 缓存 | `<tela 安装目录>\cache` | `STUDIO_WORKBENCH_CACHE` / `TELA_CACHE` |
| spill | `<tela 安装目录>\cache\spill` | `STUDIO_WORKBENCH_SPILL` / `TELA_SPILL_DIR` |
| 端口 | `8765` | `STUDIO_WORKBENCH_PORT` |
| 成片索引 | `<tela 安装目录>\library.json` | `STUDIO_WORKBENCH_INDEX` |
| 诊断日志 | `<tela 安装目录>\studio-workbench.log` | `STUDIO_WORKBENCH_LOG` |
| 闲置策略 | 10 分钟 free / 60 分钟停止 | `STUDIO_WORKBENCH_IDLE_FREE_MIN` / `_STOP_MIN` |
| ffmpeg / ffprobe | tela 同级 `bin` 目录，找不到时回退到系统 `PATH` | `STUDIO_FFMPEG` / `STUDIO_FFPROBE` |

未检测到 tela 时，工作目录暂存在 DSH profile 下的 `studio-workbench`，模型目录显示「未设置」，不会在 C 盘创建 `~/.tela/models`。

### Profile 配置

`%DSH_PROFILE_DIR%\studio-workbench.json` 现在包含 `schemaVersion: 2`、`pageConfigs`、`imageToolsEnabled`（DSH 本地生图 / 改图开关）和 `imageEditSplitDone`（图片配置拆分迁移标记）；旧字段（`exe`、`modelsDir`、`comfyDir`、`textEncoder`、`preset`、`upscaleModel`、`vramBudget`、`gpuLimit`、`autoSave`、`installDir` 等）会保留。
提示词风格单独保存在 `%DSH_PROFILE_DIR%\studio-prompt-profiles.json`，不写入模型配置文件；文件不存在时先由 Host 生成可编辑的初始标准风格，首次保存后写入。每个分组至少保留一个风格。标准风格不再自带插件旧默认要求；旧的默认风格内的历史默认要求会在读取时被清理，自定义风格保留。

`pageConfigs` 的键是内部功能 ID：`fl`、`ref`、`image`、`imgedit`、`repaint`、`remake`、`scene`、`upscale`。每个功能有 `activeVersionId` 和 `versions[]`。一个版本包含：

- `id`、`name`、`kind`（`standard` / `dwd` / `pih3` / `fasth3` / `anyflow2` / `lightx2v` / `ref2va` / `ideogram4` / `relayvsr` / `seedvr2` 等，按功能可用）
- `files`：`checkpoint`、`textEncoder`、`platoKey`（非 Ideogram H3 页配 2B/4B/8B 小编码器用，Ideogram 页禁用）、`videoVae`、`audioVae`、`imageVae`、`dwdAdapter`、`upscaler`、`upscalerVae`（按功能取用）
- `quantText`：文本编码器量化覆写（`''`/`auto`/`int8`/`w4a16`/`int4`/`w4a8`/`nvfp4`/`nvfp4a8`/`bf16`）；`w4a16` 在线重打包 INT8/BF16 文件，`int4` 与 `w4a8` 均要求预烘焙 W4A8 INT4 编码器文件
- `loras[]`：`path`、`strength`、`apply`
- `params`：sampler、steps、cfg、knots、shift、spark 等版本级采样参数
- `confirmations`：对无法从文件名判断角色的文件的用户确认记录（路径 + 大小 + 修改时间）
- `migrationPending`：从旧预设迁移后等待确认

### 模型版本配置（schema 2）

所有模型路径都必须是显式绝对路径。`/model-config` 会校验路径、safetensors 头、角色和文件存在性；无法判断角色的文件需要用户确认，角色明显错误（例如把 VAE 当主模型）不能通过确认绕过。

- `fl`：普通版本需要 `checkpoint`、`textEncoder`、`videoVae`、`audioVae`；`kind=dwd` 跳过 `videoVae` 并增加 `dwdAdapter`；`kind=pih3`（pi-H3 1.5 LoRA overlay）保留 `videoVae`、强制 `:fold`、仅限 INT8/BF16 pruned FL2VA 与 2/4/8 步；`kind=fasth3`（FastH3 Omni）默认 `scheduleMode='auto'`，预设省略 `steps`/`knots`/`shift`/`sampler` 以触发权重自带 `pdd_sigmas`；`kind=anyflow2`（AnyFlow 2.0）写 `euler`/`cfg=1.0`/`shift=12/3`/`steps=4`/`spark=on` 并校验 basis 头互斥；`kind=lightx2v`（LightX2V 8步）固定 `euler`/`cfg=1.0`/`shift=6/3` 与 9 点 knots。LoRA 可选
- `ref` / `remake` / `scene`：需要 `checkpoint`、`textEncoder`、`videoVae`、`audioVae`（`ref` 另支持 `fasth3`、`anyflow2`）；LoRA 仅参考图功能可编辑。Remake 引导视频不再硬卡精确 24fps 或 `17k+5` 原始帧数（Tela 0.6.1 自动重采样到 24fps 并向上对齐 `17k+5`），UI 改为校验引导视频时长足以覆盖目标帧数（含 0.1s 容差）
- `image`（文生图）：H3-Image 需要 `checkpoint`、`textEncoder`，`imageVae` 可选/`auto`（留空不传，`auto` 传 `--image-vae auto`，缺失时回退视频 VAE）；`kind=ref2va`（Ref2VA 静帧）需 `videoVae`，默认 4MP `2048x2048`；LoRA 单独配置
- `imgedit`（图生图）：非 Ideogram 版本（含 H3-Image 与 `ref2va` 静帧）需要 `checkpoint`、`textEncoder`、`videoVae`（必填，编码参考素材），H3-Image 另需 `imageVae`（可选/`auto`），LoRA 单独配置；Ideogram 4.6 版本使用 Ideogram 主模型、8B 文本编码器、Flux.2 VAE，不需要 `videoVae` 或 `platoKey`
- Plato Key：非 Ideogram 的 H3 页面放开 Qwen3-VL 2B / 4B / 8B 编码器，选中后必须同时填写 `platoKey`（启动传 `--plato-key`，`plato_keys/` 目录）；Ideogram 4.6 固定 8B 且**禁止暴露/传入 `platoKey`**
- `repaint`（重绘）：非 Ideogram 版本需要 `checkpoint`（Ref2VA 主模型）、`textEncoder`、`imageVae`、`videoVae`（必填，编码底图）；Ideogram 4.6 版本使用 Ideogram 主模型、8B 文本编码器与 Flux.2 VAE
- `upscale`：需要 `upscaler` 与 `upscalerVae`，两者必须匹配倍率；没有文本编码器、主模型或音频 VAE
- DWD Adapter 只在 pi-H3 DWD 版本中必需；它显示在配置弹窗和主卡片摘要里（DWD 不显示空视频 VAE 卡），保存、启动引擎、切换引擎和生成前的完整预检都会检查它
- DWD（pi-H3 1.5）规则：套组只推荐 INT8 / BF16；主模型须含 `adaln_t_table`（剪枝 pruned）与音频分支（`audio_patch_proj.weight`），禁 INT4/W4A8/W4A4/NVFP4 预量化主模型；步数只可选 2 / 4 / 8（顶层 `dwdSteps` 优先于适配器文件名，只决定 `piflow` 步数曲线，**不改写适配器文件名**）；强制 `sampler=piflow`、`cfg=1.0`、`shift=12/3`，不传视频 VAE，禁 `window-frames`（含全局 `extraArgs`）与 `cfg>1`
- LoRA 规则：强度保留 `0`（临时停用）与负数，启动参数恒为三段 `file:strength:apply`（`fold`/`branch`/`ref`）。`:ref` 仅 H3 音视频页开放（Ideogram 与 H3-Image 不开放），单槽、仅标准 LoRA；`ref-tokens=codec` 必须搭配 `:ref` 且其强度 `>0`；LoHa / DoRA / `.diff` 禁 `branch`（LoKr 允许）；INT4/W4A8/W4A4/NVFP4 预量化主模型禁 `fold`；H3 页面会读取 LoRA safetensors 头预检 `lora_A`/`lora_down` 输入维度（块级 `qkv_proj`/`fc1` 5376、`out_proj` 7168、`fc2` 14336，跳过 `adaln` 特殊维度），拦截 Qwen 等非 H3 LoRA 在保存/启动前报错
- 推理参数交叉预检：`spectral`（`on`/`speed` 等激活态）与窗口化、`dub`、`extend`、非线性 `guidance`、活跃 `slg`、`remake`、`diff-diffusion=on`、`canvas`/`mask`/`facefix`、`stop-after-step`、`resume-step>0`、`controlnet`、潜空间放大、`keyframe-until>0`、`denoise<1`、非白名单采样器（`lcm`/`euler`/`piflow`/`res_multistep`/`dpmpp_2m` 之外）及非纯噪声 `knots` 起点互斥；`cfg>1` 需非空 `prompt-neg`，非线性 `guidance` 需 `cfg>1`，`slg` 禁配 `controlnet`，`window-frames>0` 禁 `cfg>1` 与非默认 `guidance`/`slg`；`remake`/`scene`/`repaint` 的 `knots` 须满足 `[0,1]` 严格递减且以 `0` 结尾。版本保存与 `submitJob`/`generateImage` 提交双路拦截（提交时错误码 `INFERENCE_PARAMS_INVALID`）；`spectral` 冲突时 UI 给出一键「关闭 spectral」按钮

### 主界面与三级配置窗口

- 主界面页签包含：首尾帧 / 参考图 / 文生图 / 图生图 / 重绘 / 长视频 / 人物替换 / 场景替换 / 超分 / 图片库 / 视频库 / 引擎日志；长视频复用首尾帧当前版本；文生图和图生图各有独立的模型版本配置（主模型同为 H3-Image）
- 当前激活的模型页签把功能名和当前版本合成一个控件，例如 `首尾帧 | Pika H3 ▾`；点击版本打开下拉，可切换当前版本、打开「修改配置」或「＋ 新增模型版本」
- 页签栏右侧有固定的「修改配置」入口。引擎区只保留一条紧凑的“当前模型 + 引擎状态”提示，不再显示六格文件摘要
- 「修改配置」是三级弹窗：第一级选择功能（首尾帧、参考图、文生图、图生图、重绘、人物替换、场景替换、超分），第二级选择/新增模型版本，第三级填写版本名称、类型、文件、LoRA 和参数
- 「模型配置」页顶部有扫描栏：自动显示 Tela 模型目录，可添加 ComfyUI 模型目录，并用右侧「重新扫描」刷新候选。每个模型文件有候选下拉、绝对路径输入框和「选择文件」按钮；文件选择器会用当前路径的目录作为起始目录
- 新版本名称由用户填写；同一功能的版本名称不能重复。新版本保存并通过检查后会自动设为当前版本，已有版本保存后可在弹窗里点「设为当前」或在页签下拉切换
- 引擎区有一行紧凑状态条：显示当前功能的模型版本、引擎是否已加载此模型，以及引擎正在使用的模型；不一致时提供「切换并重启」

### 从旧预设迁移

旧版本使用 tela 的固定预设文件（`presets\dsh-{fl2va,ref2va,viggle-swap,viggle-edit}.txt`）。新版本首次加载时：

1. 先将旧 `studio-workbench.json` 备份为 `studio-workbench.v1-backup-<UTC 时间>.json`
2. 从固定预设及旧配置的 preset 指向迁移主模型、LoRA 和固定参数
3. 迁移时一次性在旧配置的模型根中查找文本编码器、VAE 和超分模型（旧配置补全逻辑；日常扫描由模型配置页顶部的扫描栏负责）
4. 生成五个功能的初始版本，全部标记 `migrationPending: true`
5. 写入 `schemaVersion: 2`，配置里记录 `migration.from`、`at`、`backup`

用户必须在功能的「修改配置」里勾选迁移确认并保存，才能通过引擎预检。旧预设文件本身不被修改。首次运行（没有旧配置）时只创建空的 schema 2 配置，不创建模型版本；需要在「修改配置」里点「＋ 新增版本」配置第一个版本。

已迁移的旧默认名称会做一次友好化：`Pika FL2VA` / `Pika Ref2VA` → `Pika H3`，`pi-H3 DWD` → `Pi H3`；用户自己填写的版本名保持不变。之后新增版本必须填写名称。

### 文生图 / 图生图拆分迁移

旧配置只有一个合并的 `image` 页面。首次升级时会做一次自动迁移（标记为 `imageEditSplitDone`）：

1. 原 `image` 页面及其当前版本保持不变，作为「文生图」。
2. 为 `imgedit`（图生图）创建当前版本副本：保留名称和类型，复制 `checkpoint`、`textEncoder`、`imageVae`、旧版本已选的 `videoVae`（如有）、参数、`migrationPending` 及相关角色确认；`loras` 清空，生成新的版本 id。
3. 如果 `imgedit` 已有版本，或旧 `image` 页面为空，则不复制；迁移标记仍会写入，避免之后重复。

没有「从文生图复制配置」按钮；之后两个页面的 LoRA 和文件分别维护。

## 功能模型配置 API 与引擎行为

- `GET /model-config?page=<id>` 返回功能、所有版本、版本默认参数、校验结果、扫描候选和扫描目录（`candidates`、`scanDirs`）
- `GET /model-candidates` 返回当前候选和扫描目录；`POST /model-candidates` 清除 30 秒缓存后强制重新扫描。ComfyUI 模型目录通过 `POST /settings { comfyDir }` 保存
- `GET /image-tools` 返回本地生图 / 改图开关状态、已就绪页面（`readyPages` / `partial`）和提示信息；`POST /image-tools { enabled }` 请求开启或关闭，`POST /image-tools { dismiss: true }` 关闭工作台内的提示（与 `enabled` 互斥；仅在已开启但未就绪时一并关闭并持久化，部分开启时保留已就绪工具）。开启时分别检查 `image` 和 `imgedit` 页面的当前版本，至少一个通过即放行并对未就绪页做软提醒
- `POST /model-config/check` 只检查、不写盘，请求体与 save 相同；返回 `version.validation`
- `POST /model-config/save` 保存版本；非 `dryRun` 保存仅在 `validation.ok` 时写盘，未通过校验或未确认文件角色时返回 400 `MODEL_CONFIG_INVALID`（`dryRun: true` 只返回检查结果不写盘）；版本名称必填且同页不能重复。`confirmMigration` 清除迁移标记，`confirmRoles` 记录用户对未知角色的确认，新建版本可用 `activate`
- `POST /model-config/active` 切换当前版本；任务运行中会返回 409
- `POST /model-config/delete` / `duplicate` 管理版本；不能删除最后一个版本
- `/state` 顶层增加 `modelPages` 和 `promptProfiles`；前者包含所有功能的版本列表、当前版本、摘要与配置指纹；后者是按功能分组、包含初始标准风格在内的完整提示词风格列表
- `/engine/start` 和 `/engine/ensure` 接受 `{ page, versionId? }`；生成前客户端会先调用 `/engine/ensure`。引擎空闲且目标不同、或同一版本的配置内容发生变化时，会停止旧引擎并启动新引擎；有任务运行时拒绝切换。`POST /jobs` 额外校验 `body.page`（`fl`/`ref`/`remake`/`scene`）与目标版本 `fingerprint`/`launchSignature`：不一致时经串行 `startEngine` 安全切换（忙时 409），并发 `/jobs` 请求串行执行，不会把任务投到别的模型会话
- 引擎会话保存 `pageId`、`versionId`、`kind`、`fingerprint`；请求严格使用当前配置
- 生成前检查包括功能可见角色、DWD Adapter 等隐藏附加角色、LoRA 文件和迁移确认；任何未通过项返回结构化 `MODEL_CONFIG_INVALID` 预检错误，客户端弹出配置检查弹窗

旧 `/preset-config`、`/preset-save`、`/switch` 路由暂时保留用于兼容/迁移，但新界面不再调用它们。

## 启动命令

插件为当前版本生成 profile 内的运行时预设（`studio-runtime\<page>-<versionId>.txt`），只含非模型路径参数和 `checkpoint=...`，然后显式传模型文件：

```
tela serve --preset <运行时预设> --quant text=auto
           --quant vae-video-dec=<int8|int4|fp16>
           --video-vae <版本视频 VAE> --video-vae-decode <版本视频 VAE>
           --audio-vae <版本音频 VAE> --text-encoder <版本文本编码器>
           --listen 127.0.0.1:8765
           [--dwd-adapter <版本 DWD Adapter>]
           [--lora <路径:强度:fold|branch|ref> ...]
           [--vram-budget <x>gb] [--gpu-limit <n>%]
```

`kind=dwd` 的版本不传 `--video-vae`，也不传视频解码量化。普通视频版本会把同一个版本视频 VAE 同时传给编码器和解码器；解码精度按文件名选择 int8 / int4 / fp16。注意 `int4` 解码（含文件名带 `int4` 自动推断）在 `compute_cap >= 9.0`（`sm_90` 及以上，含 RTX 50 系）会被插件保存设置与启动前门禁拦截并提示改用 `int8`/`fp16`；`nvfp4`/`fp4` 量化仅限 `sm_120`/`sm_121`。引擎设置中的 `--quant` 各部件选项按当前显卡 `compute_cap` 实时禁用硬件红线项；`metadata` 选项只传给独立超分的 `tela render`，不传给 `serve`，也不触发引擎重启。

子进程环境包括 `TELA_MODELS`、`COMFYUI_MODELS`（填了 ComfyUI 目录时）、`TELA_CACHE`、`TELA_SPILL_DIR`；`PATH` 前插入 tela 的 `bin` 目录，确保 tela 能找到 ffmpeg/ffprobe。**不传 `--quant dit=`**，由 tela 按 checkpoint 自动判断精度。

Tela 0.5.22 起，`/v1/videos` 的 multipart 表单字段 `audio` / `audios` 会被优先当作音频参考素材。插件的所有视频任务（首尾帧、参考图、长视频、人物替换、场景替换）共用 `submitJob`，音频模式通过 `options` 字段发送（例如 `options=["audio=generate"]`），不再直接发送 `audio` 字段；音频素材仍通过 `ref` 上传。显式传 `--video-vae-decode` 则是为了避免 Tela 退回它自己模型根目录下的平铺 VAE 文件名。

## 长视频实现

- 前端状态存在 `localStorage['studio-workbench.long.v1']`：名称、第 1 段首帧、整体想法、`mode`（`auto` 默认 / `manual`）、`plan`、`planMode`（`text` / `firstframe`）、手动分段长文、手动片段列表（提示词 + 秒数）、画面比例/清晰度/音频。切换模式不会删除另一模式的内容
- 固定 harness 在 `longfilm-harness.js`，固定 skills 在 `skills/long-video/`
- AI 动态模式：
  - `POST /long-video/plan { mode, idea, first?, language? }`：规划阶段使用当前 DSH 对话模型，自行决定 2–12 段和每段帧数。每段 `frames` 必须为 `5 + 17n` 且位于 5–362（24fps，362 帧约 15.08 秒）；规划 JSON 包含 characters/setting/lighting/camera/audio/anchors/segments，锚点至少 3 个，校验失败最多修复一次。规划阶段不使用 `long` 提示词风格
  - `POST /long-film/start` 的动态请求带 `dynamic: { plan, mode, idea, promptProfileId }`：服务端重新校验计划，把每段 `shot.frames` 设为计划帧数；`shots` 数量必须与计划一致；每段 `size` 仍由前端提供
  - 逐段写作：`runLongFilm` 在每段提交前调用 `writeLongVideoSegmentPrompt`，使用固定 skill、计划、用户原始想法、固定 H3 规则和当前 `long` 提示词风格。写入前会从风格 extra 中剔除标题为输出模式/输出格式/双语交付等 Markdown 章节，只保留画面、镜头、光线等风格内容；原风格文件不变。首帧模式第 1 段发送用户首帧；纯文字模式第 1 段不发送图、按计划写；后续段发送上一段真实尾帧。模型先观察实际图（若有）并输出 `start_observation`，再写当前段三段式提示词。计划决定的段数和帧数固定不变
  - 逐段输出必须严格包含 `start_observation`、`integrated_multimodal_description`、`overall_soundscape`、`non_diegetic_music`；harness 校验 `[Shot 1]`、后续 `[Shot N] At MM:SS.mmm` 时间戳、时间不超出片段时长、无 `片段N：`、无 `<Picture N>/<Video N>/<Audio N>` 引用标签，并校验计划锚点。锚点在三个 H3 字段合并检查（视觉锚点写画面字段，声音锚点写声音字段）；有实际图时只对实际观察中出现的锚点做硬校验，纯文字首段校验全部锚点。每段最多修复一次；仍失败则长视频失败，已完成片段保留
  - 不再有单次输出全篇长文的 6000 token 限制：规划 `maxTokens: 6000`，每段写作 `maxTokens: 6000`；每次调用只写计划或一个片段。记录 `finish`/usage；无效 JSON 的修复不回显坏输出，并降低修复温度
  - `longFilm` 快照新增 `prompts`、`currentPrompt` 和布尔 `dynamic`；前端生成中显示阶段，完成后可展开「本轮实际提示词」
  - `firstframe` 模式：没有首帧时前端按钮仍可点击并提示先上传，`/long-video/plan` 返回 400，动态开始前也会阻止；规划、第 1 段写作和生成都使用该首帧。`text` 模式：规划不读取首帧，动态开始时强制清空第 1 段首帧，第 1 段无图。长视频动态流程不检查模型视觉能力，模型不能读图时调用失败，不静默降级
- 手动模式：
  - 保留原有从长文拆分/逐段编辑流程；界面每段秒数限制 0.2–15（建议 5–15 秒），实际帧数按 `17n+5` 取整；要求 2–12 段且每段有提示词。首帧可选，用于第 1 段
- 长视频复用「首尾帧」功能当前激活的版本；手动模式或动态模式开始时，客户端都会先确保引擎使用该 FL2VA 版本
- 后台任务 `longFilm` 串行执行：
  1. 动态首段只在 `firstframe` 模式使用用户首帧；手动模式沿用可选首帧；之后每段用上一段真实最后一帧作为首帧
  2. 尾帧提取用 `ffmpeg -sseof -0.5 -i 源 -vf reverse -frames:v 1`，保证取到真正的最后一帧（避免接缝处回跳、卡顿）；失败时回退旧方法
  3. 每段完成后由长视频流程保存（避免与自动保存重复），再提交下一段
  4. 全部完成后用 `concatVideos` 合并：先 `-f concat -c copy`，失败回退 `libx264 crf16 + aac`
  5. 输出命名为 `<名称>` 或 `长视频-MMDD-HHmm`，分段为 `<名称>-01` 等；合并结果在 index 中标记 `source: 'long-video'`
- 支持 `POST /long-film/cancel`：立即取消当前正在运行/排队的分段（调上游 `DELETE` 并唤醒等待定时器）并停止后续分段，已完成段落保留；若上游未确认当前分段停止，界面如实提示当前段可能仍在生成中（可再次取消）。未在运行且无未确认停止的分段时重复调用返回 `{ alreadyStopped: true }`；若当前分段尚未确认停止，再次调用会针对该分段重试取消并返回 `segmentCancelRetried: true`（确认停止后清除提示）；运行中状态在 `/state` 和 SSE 的 `longFilm` 字段中
- 长视频功能第 4 区显示正在生成的状态与**最新一条**已完成长视频；动态模式还可查看本轮实际提示词

## Viggle Remake（人物替换 / 场景替换）

- 页面：人物替换（`remake`）走 Viggle Remake swap LoRA，固定 4 个参考图槽，实际填 1–4 张；场景替换（`scene`）走 edit LoRA，最多 2 张目标帧。Tela 0.6.1 会把引导视频自动重采样到 24 fps 并将输出帧数向上对齐 `17n+5`，UI 已放宽精确 24fps / `17n+5` 硬错误，仅校验引导视频时长能覆盖目标帧数（含 0.1 秒容差），界面仍建议 3–12 秒并提供可选的一键转 24fps / 裁剪工具。
- 参考图槽与首尾帧共用 `ImageSlot` / `ImageBox` 交互：点击聚焦并设为粘贴目标、拖入替换、上传/更换、悬停放大、清除；人物替换/场景替换根节点接收的图片会进入当前选中槽，否则进入下一个空槽，槽满时进入最后一个槽；引导视频拖放区会阻止冒泡。
- 参考图按已填槽位的实际顺序编号为 `<Picture 1>`…，空槽不参与编号也不提交；提交时 `refs` 和 `pins` 都只取已填槽位。人物替换和场景替换状态分别固定为 4 / 2 个槽位并读取旧草稿，失效路径会清空对应槽。人物替换要求至少 1 张、最多 4 张参考图，不要求成对或固定角色；AI 读图与提交都检查至少有 1 张。
- 人物替换的「AI 读图生成」在「目标与参考图映射」中读取用户明确写出的替换关系（不按左/右或上传顺序猜），再调用 `/remake/prompt`（`idea`、`guide`、`refs[]`、`language`、`seconds`、`skillNotes`；`skillNotes` 最多 4000 字）。Harness 先用当前 DSH 视觉模型做场景规划，识别主人物并验证映射；然后加载 `skills/person-swap` 的固定基础 / 场景 skill 和 `skillNotes` 可编辑补充经验，由模型写出官方 MiniMax-H3 六段式正文；随后检查六段字段、标签、参考图使用、目标 / 保留主体和禁止项，失败时最多自动修复一次。不向模型提供工具。生成正文固定为英文（`language` 只影响界面提示/错误消息）；不再提取或注入原目标的 `targetTraits`。没有读图模型时明确报错，仍可手写提示词。场景替换当前仍使用六段式模板。
- 钉帧：API 的 `--pins` 可省略；官方 [Viggle Remake PROMPTING.md](https://huggingface.co/Viggle/Viggle-Remake/blob/main/PROMPTING.md) 说明不钉时参考图只是“set the look”，位置由模型决定，有切镜或构图重要时应钉帧。因此人物替换参考图通常不必钉帧；场景替换目标帧建议填其来源帧号。Tela CLI 的 [`--pins`](https://github.com/sfumato-ai/tela/blob/main/docs/cli.md) 同样是可选项，当前提交校验也未强制场景替换必须填钉帧。界面中人物替换的钉帧在「帧锁定」折叠里，场景替换的钉帧直接显示在目标帧下方。
- 生成结果与首尾帧共用 `renderTaskPanel` / `JobRow`：任务面板按名称前缀筛选（人物替换 `人物替换|换人|person-replacement-|person-swap-`，场景替换 `场景替换|换场景|scene-replacement-|scene-change-`），提供预览、保存、放弃、打开文件夹、续首尾帧、续参考图等同一套操作；首尾帧仍按 `source` 归属到片段。
- 人物替换页把正在执行或排队的任务与已完成/已失败/已取消的生成结果分开展示。清空草稿调用 `POST /jobs/clear`（`kind: 'remake'`），只隐藏已终态的人物替换结果；正在执行或排队的任务保留。运行中或排队任务可直接点「取消」即时停止（标记为「已取消」，再点「放弃」清理记录）；已经生成的文件不会被删除。

## 视频库、续拍与合并

- 视频库列出输出目录的 mp4，支持播放、文件夹定位、删除、分页、勾选
- 「续首尾帧」「续参考图」：调用 `POST /extract-last-frame` 抽真正最后一帧到 `input`，在首尾帧/参考图页**列表最上面**新建镜头（首帧或参考图 1 填入该帧），并滚动到顶部
- 「合并所选」：弹窗可上移/下移/移除，按顺序调用 `POST /concat`；仅允许输出目录内文件；结果文件名 `长视频-MMDD-HHmm` 并写入索引
- 统一播放器：所有功能共用 `VideoModal`；播放统一走 `/clip?path=<完整路径>`（未保存临时结果用 `/preview?id=`），`/file` 路由已移除。播放器会先用 `fetch` 把完整视频/音频取回为 Blob，再交给原生 `<video controls>` / `<audio controls>` 播放，因此拖动和点击跳转不再依赖浏览器对流式 Range 的缓存判断。整段加载会占用与文件大小成正比的临时内存；加载中、媒体解码错误和重试都在同一个播放器中处理，切换播放项会重建播放器

## 超分

- 支持 **自动（`auto`）/ HTTP 独立超分（`http`）/ CLI 独占（`cli`）** 三种模式：主引擎运行时默认走 HTTP `/v1/videos` 独立超分（省略 `model`/`prompt`，免停机）；引擎停止时走独立 `tela render` 进程。同时后端支持生成时链式超分（`upscalerVersionId`/`upscalerSpec`，与潜空间二采互斥）
- 支持指定超分版本（`modelId`）、倍率（`scale`）与量化/高级修饰符（RelayVSR：`detail`/`interval`/`seed`；SeedVR2：`color-fix`/`batch`/`overlap`/`tile`/`tile-overlap`/`noise`/`seed`），由 `src/server/upscale-rules.js` 校验并序列化为 `bare_model_id`；RelayVSR 严格校验 `__metadata__.config.upscale_factor`
- 潜空间放大支持 5 种模式（`split`、`refine`、`upscale_only`、`same_size`、`refvsr` TaoMate-RefVSR 2K），按 `spatial_residual.*` 张量自动识别；`POST /upscale/clear` 清理已完成记录（保护在途 HTTP 取消记录）
- 若超分版本权重为远程 `hf://` / `https://` URL，仅支持 CLI 独占模式或先缓存到本地模型目录
- 仅 `cli` 独占模式要求主引擎停止；遗留 `render` 进程存在时同样返回 409
- 模型与 VAE 来自「超分」页当前激活版本；校验要求倍率一致（例如 RelayVSR x2 配 Flash VAE x2）。可配置 RelayVSR 或 SeedVR2
- 提交队列前先校验超分版本；迁移未确认或文件无效时返回预检错误，不会先入队再失败
- 输出命名：`<源文件名>_upscale<N>x.mp4`，重名加 `_2`；界面源名过长会截断到 28 字符
- 超分结果自动进入视频库；启动/取消/失败状态写入 `<安装目录>\studio-upscale-run.json`，插件重载后可识别遗留进程
- 超分任务列表按创建时间倒序显示，新的在上；运行中、排队中、完成、失败和恢复的任务使用同一顺序

## 提示词

- 提示词风格按 `fl` / `ref` / `long` 分组；风格可由用户新建、修改、复制、删除。保存到 `%DSH_PROFILE_DIR%\studio-prompt-profiles.json`；文件不存在时，`/state` 返回可编辑的初始「标准 H3 提示词扩写」（默认 ID 为 `default-{fl,ref,long}-standard`）。`GET /prompt-profiles` 读取，`POST /prompt-profiles/save { profiles[] }` 保存完整列表，每个分组至少一个风格。AI 扩写旁的下拉选择当前风格；管理器可从提示词区域右上方的「提示词管理」或该下拉中的「管理提示词风格…」进入，结构为功能页签 → 风格列表 → 风格详情。当前 `profileId` 存 `localStorage['studio-workbench.prompt-prefs.v1']`（不再保存正文语言）。
- `/prompt`：`mode=expand` 扩写 / `mode=format` 整理成标准格式；`pipeline=fl2va` 用三段式，`ref2va` 用六段式；当前 DSH 模型能读图时附上参考图/首尾帧图片，否则在 `note` 里说明「只用了文字」。`expand` 接收 `promptProfileId`；`format` 不套用风格。所有视频模式的扩写正文固定为英文，所选风格的要求不能改变正文语言；H3 字段和标签不变。
- `/long-video/plan`：AI 动态规划端点；接收 `mode`（`text` / `firstframe`）、`idea`、`first`（首帧模式必填）、`language`；使用固定 plan skill 和当前 DSH 对话模型，不调用工具，不检查模型视觉能力；返回计划 JSON 与规划元信息，校验失败最多修复一次
- FL2VA 三段式：
  - `integrated_multimodal_description: [Shot 1] ...`；允许一个或多个镜头，后续镜头使用 `[Shot 2] At MM:SS.mmm, ...`
  - `overall_soundscape:`、`non_diegetic_music: N/A`
- Ref2VA 六段式：`subject_definitions` / `summary` / `retention_analysis` / `detailed_description` / `overall_soundscape` / `non_diegetic_music`
- 官方 H3 要求（来自 `h3-prompt-writing`）：字段名与顺序、镜头标签和时间记法、参考标签、英文官方正文、保留旁白/对白/歌词/招牌/画面文字的原文、按镜头描述并避免情节概述和时长不匹配。FL2VA 官方指南通常偏好单镜头；用户明确要求，或故事/整体想法中明确描述切镜头/镜头切换时使用多镜头；Ref2VA 可以使用多个镜头。长视频片段标记与续帧是插件约定，单独显示。
- 提示词风格的安全边界：自定义风格的要求可以改变内容、风格和镜头偏好，但不能改变 H3 字段名、输出结构、结构标签、时间记法、正文语言（所有视频模式固定英文）和原文保留规则。长视频逐段写作会把 extra 中标题明确为输出模式/输出格式/双语交付的 Markdown 章节从该次上下文剔除，不修改风格文件。标准风格不再预置插件旧默认要求。
- 保存流程：客户端保存前做完整校验，检查通过才调用 `/model-config/save` 写盘并关闭；未通过检查时展示具体错误并拦截保存（`/model-config/save` 后端对非 `dryRun` 请求同样拒绝 `validation.ok === false` 的版本，返回 `MODEL_CONFIG_INVALID`），不留半成品草稿配置

## 面板 API（前缀 `/api/studio-workbench`）

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/state` | 全量快照：引擎、任务、成片（带 probe/meta）、`modelPages`、`promptProfiles`、日志、遥测、`longFilm` |
| GET | `/events` | SSE 长连接，推送引擎/任务/超分/长视频进度 |
| GET | `/settings` / POST `/settings` | 读取或保存引擎设置（含 `previewMode`、量化门禁、`extraArgs` 与跨版本冲突警告 `extraArgsVersionWarnings`） |
| GET | `/model-config?page=` | 读取功能版本、默认值和校验结果 |
| GET / POST | `/image-tools` | 读取、切换 DSH 本地生图 / 改图能力开关，或关闭工作台内的提示（`{ dismiss: true }`） |
| POST | `/model-config/check`、`/model-config/save`、`/model-config/active`、`/model-config/delete`、`/model-config/duplicate` | 保存前检查、保存、切换、删除、复制模型版本 |
| GET | `/preset-config` / POST `/preset-save` | 旧版固定预设配置兼容接口（新界面不使用） |
| POST | `/scan` | 重新发现 tela 并跑 doctor |
| POST | `/engine/start`、`/engine/ensure`、`/engine/stop`、`/free` | 启动（可指定功能/版本）、确保目标配置在运行、停止、释放显存 |
| GET | `/update` | 只读检查 tela 是否有新版本 |
| POST | `/switch` | 旧版预设切换兼容接口（新界面不使用） |
| POST | `/install-tela`、`/install-tela/cancel` | 一键安装 tela（需传 `dir`）及取消；自动安装 ffmpeg 的阶段也会被同一取消请求中止 |
| POST | `/install-ffmpeg`、`/install-ffmpeg/cancel` | 自动安装 ffmpeg/ffprobe 及取消 |
| POST | `/resources` | 显存 / GPU 上限 |
| POST | `/autosave` | 自动保存开关 |
| POST | `/jobs`、GET `/job`、POST `/save` | 任务提交（核对并安全匹配目标会话；支持 `canvas`/`mask`/`dub`/`extend`/修饰符/ControlNet/RefMod/Dials/`window_*`/`shots`/`preview`）、查询、保存 |
| POST | `/jobs/remix` | 基于已完成的视频任务提交重混任务（`/v1/videos/{id}/remix`），继承源模型/尺寸/帧数 |
| GET | `/preview-frame`、GET `/job-events` | 获取运行中任务的实时预览帧 PNG（`X-Tela-Preview-*` 头）与代理 `/v1/videos/{id}/events` SSE 进度流 |
| POST | `/jobs/cancel` | 即时取消排队或运行中的视频任务（上游 `DELETE` 成功或已 404 时本地收尾为 `cancelled` 并记一次取消历史；已完成任务不取消，保留成片） |
| POST | `/discard` | 放弃任务记录：非终态（运行中/排队）任务返回 409 `JOB_STILL_ACTIVE`，仅终态任务可移除（上游临时文件清理失败仍移除本地记录并返回 `engineCleaned: false`） |
| POST | `/jobs/clear` | 隐藏已终态的人物替换结果（`kind: 'remake'`）；正在执行或排队的任务保留 |
| GET | `/outputs` | 成片分页（带 probe、meta） |
| POST | `/delete-file`、`/delete-files`、`/reveal` | 删除成片、在资源管理器中定位 |
| POST | `/upload` | 上传图片/视频/音频到输入目录 |
| GET | `/image`、`/clip`、`/preview` | 读图片、流式播放本地视频（Range）、临时预览 |
| GET | `/frame-count`、`/audio-meta`、`/clip-meta` | 真实帧数、参考音频时长、视频是否有音轨 |
| POST | `/extract-frame`、`/extract-last-frame` | 按帧号抽底图、抽最后一帧（续拍用） |
| POST | `/video-tool` | ffmpeg 工具：`fps \| trim \| transcode \| frames \| normalize` |
| POST | `/concat` | 合并输出目录内的视频（copy → reencode） |
| GET | `/upscalers`、POST `/upscale`、POST `/upscale/cancel`、POST `/upscale/clear` | 列出可用超分模型与版本、提交（支持 `modelId`/`scale`/`modifiers`/`mode: auto|http|cli`）、取消、清理已完成记录 |
| GET | `/refmods`、GET `/dials` | 列出已烘焙/本地扫描的 RefMod（合并 `GET /v1/refmods`）与 Dials |
| GET | `/refmods/bake/status`、POST `/refmods/bake`、POST `/refmods/bake/cancel` | `tela refmod` 在线异步烘焙状态、启动与取消 |
| POST | `/prompt` | 提示词扩写/格式化 |
| POST | `/remake/prompt` | 用当前 DSH 模型做场景规划、按人物替换 skill 写六段式并校验，生成官方 MiniMax-H3 人物替换提示词 |
| POST | `/long-video/plan` | AI 规划长视频：决定 2–12 段、每段 5–362 帧（`17n+5`）；纯文字或首帧模式；固定 plan skill；最多修复一次 |
| GET / POST | `/prompt-profiles` / `/prompt-profiles/save` | 读取或保存提示词风格 |
| POST | `/long-film/start`、`/long-film/cancel` | 开始长视频生成（支持 `execMode: 'concat' | 'windowed' | 'shots'`；`concat` 带 `shots`/`dynamic`，原生模式带 `nativeSpec`）/ 立即取消当前分段并停止后续分段 |
| POST | `/check-paths` | 清理浏览器草稿中已不存在的文件引用 |
| POST | `/diag` | 客户端把错误写进 Host 日志 |

## 已知限制

- tela 0.6.1：`/v1/videos` 不接受本地路径，图片/视频/音频必须上传（无修饰符走 multipart，带参考修饰符走 JSON `data:` URI 对象）；multipart 的 `audio` / `audios` 字段保留给音频素材。**0.6.1 上游缺陷（0.6.2+ 已修复）**：`POST /v1/videos` 携带图片 `job.refs` 或 `POST /v1/images/edits` 携带参考图（含 multipart `image`）会触发 `cannot upgrade shared ledger gate`（见 `AGENT.md`）；首尾帧 `first_frame` / `last_frame` 与仅 `canvas` 重绘不受影响，图生图参考图无等价绕过参数，升级到 0.6.2+ 即可正常使用
- 视频取消（按 Tela 0.6.1 更新）：`DELETE /v1/videos/{id}` 支持 `queued` 和 `in_progress` 任务（上游立即从队列与任务表移除并返回 200，后续 `GET` 为 404；插件收到 200/404 后将本地与历史记为 `cancelled`，上游返回 409 拒绝时不伪标已取消）；图片 `/v1/images/*` 为同步接口无 `DELETE` 取消端点，不能中途即时取消
- **已完整落地 `v0.6.1` 基线全部缺口**（详见 `docs/MODEL_ADAPTATION_GAPS.md`）：包括 HTTP 链式/独立超分与修饰符、潜空间 5 模式（含 TaoMate-RefVSR 2K）、ControlNet-Union / RefMod（含烘焙） / Dials、视频局部重绘/`dub`/`forced:START-END` 局部锁音/`extend`、原生 `windowed` 窗口化与 `shots` 故事板、`remix` / 实时 `preview` 预览帧与 SSE、HF Hub 缓存扫描（`HF_HUB_CACHE`/`HF_HOME`）、远程 `hf://`/HuggingFace/Civitai URL 模型槽、泛化 safetensors 文件头变体识别，以及全局 `extraArgs` × 版本 preset 全量交叉冲突矩阵
- 已移除 `/file`、`/open-presets` 等旧路由
- 「AI 扩写」是否能读图取决于当前 DSH 模型是否支持图片输入；不支持时会显示「只用了文字」。新的长视频动态规划与逐段写作不做这个检查：首帧或真实尾帧图片会直接发给当前模型，模型不支持时报错，不自动降级
- 长视频 `concat`（尾帧拼接）模式仅支持 FL2VA（首尾帧）版本；原生 `windowed` 与 `shots` 模式同时支持 FL2VA 与 Ref2VA
- 远程 URL 模型槽仅在引擎启动（或 CLI）时下载一次并缓存，HTTP 请求永不下载；配合 `--offline` 时未缓存的远程 URL 会被预检拦截
- 修改功能版本文件/参数后，如果引擎空闲，会在下次生成或手动启动时自动重启；有任务运行时需等任务结束后再切换当前版本
- 引擎真正切换模型仍需重启并加载权重（通常约 30 秒），插件不会中断正在运行的任务
