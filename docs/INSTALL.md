# 安装与快速开始（创作台）

创作台把本地 [tela](https://github.com/sfumato-ai/tela)（MiniMax-H3 / H3-Image 的本地视频和图片生成引擎）接进 DSH。
装好后可以在面板里点鼠标完成安装引擎、配置模型、生成视频和图片、超分、保存和管理成片与图片，不用敲命令。

模型的完整下载地址单独放在 [MODELS.md](MODELS.md)，面板顶栏「说明文档」旁边也有 **模型下载** 按钮。

> 名字说明：界面显示名是 **创作台**，npm 包名为 `dsh-studio`。面板 ID、API 路由、配置文件名和草稿 key 使用 `dsh-studio-workbench` / `studio-workbench`（已从 `dsh-tela-workbench` / `tela-workbench` 迁出），日常不要修改这些内部标识，以免丢配置或草稿。
>
> 安装插件：发布到 npm 后可运行 `dsh plugin add dsh-studio`；当前 GitHub 仓库仍为 `GDWhisper/dsh-tela`，可使用 `dsh plugin add github:GDWhisper/dsh-tela` 或 Release 安装包；版本变化见 [CHANGELOG.md](../CHANGELOG.md)。

**打开面板**：

- 左侧边栏点「创作台」图标 → 在主区域打开完整面板
- 对话顶部点「创作台」按钮 → 在右侧边栏打开同一个工作台（可一边看对话一边生成）
- 右侧边栏的引导页里也有「创作台」卡片；页签关掉后可以重新打开
- 顶栏的 `English / 中文` 按钮可以切换插件界面的语言（只影响插件面板，不改 DSH 语言设置）；选择会自动记住

---

## 第 1 步：安装 tela 和 ffmpeg

打开创作台，在引擎区域点 **「一键下载并安装」**，选一个安装文件夹（**必须选**，建议 D 盘，例如 `D:\Tela`）。

插件会：

1. 下载最新版 tela zip（镜像优先，GitHub 回退；24 段并发下载、卡住自动重试，支持断点续传），临时分块放在安装目录旁边的 `tela-install` 文件夹，通过 GitHub API 返回的 SHA-256 校验后解压。中断/失败/取消时保留未完成分块供下次续传（同一发布包自首次下载起 **24 小时**内有效，重试和换镜像均从已下载字节接着下）；**安装包用完即自动删除**（成功、失败或取消退出后都会删掉 zip 和 ffmpeg 压缩包，后台每 10 分钟再清扫一次过期分块、残留压缩包和崩溃遗留的解压目录，绝不长期缓存安装包）
2. 解压到所选目录（`<安装目录>\bin\tela.exe`）
3. 自动下载 `ffmpeg.exe` 和 `ffprobe.exe` 到 `<安装目录>\bin`

> tela 的发行包不自带 ffmpeg/ffprobe，插件会自动安装。也可以在「引擎设置」里手动选择已有的 `tela.exe`。
>
> 安装器优先尝试第三方镜像 `gh-proxy.com`、`ghproxy.net`，GitHub 官方包作为回退；无论哪个来源，安装包都必须通过 GitHub API 返回的 SHA-256 校验，校验不通过不会解压。在下载 tela 或自动安装 ffmpeg 的阶段都可以点击「取消安装」中止。
>
> 当前按 tela 0.6.1 测试。
>
> 显卡要求：NVIDIA RTX 30 / 40 / 50 系（20 系及更老不支持）。
>
> 安装完成后，模型、输入、输出、缓存、日志都放在你选的安装目录下，不会在 C 盘用户目录里生成大缓存。

---

## 第 2 步：下载模型

完整文件清单见 **[MODELS.md](MODELS.md)**：按功能分组，每个文件同时给两个直链：

- **国内地址**：`hf-mirror.com`（Hugging Face 镜像）
- **国外地址**：`huggingface.co`

面板顶栏「说明文档」旁边的 **模型下载** 按钮打开同一份地址。模型文件不随插件或仓库分发。

### 先选一套

| 显卡 / 显存 | 推荐档位 | 说明 |
|---|---|---|
| RTX 30 / 40 / 50，24GB 左右 | INT8 | 画质最好；主模型约 21 GB，文本编码器 27.14 GB |
| RTX 30 / 40 / 50，16GB 或更低 | INT4（W4A8） | 省显存；主模型约 11.8 GB，文本编码器 14.73 GB |
| RTX 50 系 Blackwell / RTX PRO 6000 / GB10 | NVFP4 | 只能使用 Sfumato 为 Tela 校准的 NVFP4 主模型；RTX 30/40 不能运行 |

同一套里主模型和文本编码器要配套：

- INT8 主模型 + `qwen3vl_32b_minimax_h3_int8_convrot.safetensors`
- INT4 主模型 + `qwen3vl_32b_minimax_h3_int4.safetensors`
- NVFP4 主模型 + `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors`（仅 Blackwell）
- 视频/音频 VAE 和图片 VAE 三套通用；LoRA 可选。
- 小型文本编码器（Qwen3-VL 2B / 4B / 8B）可用于非 Ideogram 的 H3 功能，但必须同时配置配套的 **Plato Key**（`model\plato_keys\`）；`quantText` 选项中 `w4a16` 会在加载时把 INT8/BF16 编码器在线重打包为 W4A16，`int4` 与 `w4a8` 都要求预烘焙的 W4A8 INT4 编码器文件。

### 每个功能要哪些模型

| 功能 | 主模型 | 还需要的文件 |
|---|---|---|
| 首尾帧 / 长视频 | FL2VA（或 FastH3 Omni / AnyFlow 2.0 / LightX2V 8步 / pi-H3 1.5 LoRA overlay） | Qwen3-VL 32B 文本编码器（或 2B/4B/8B + Plato Key）、视频 VAE、音频 VAE；可选 FL2VA / 加速 LoRA |
| 参考图 | Ref2VA（或 FastH3 Omni / AnyFlow 2.0） | 文本编码器（32B，或 2B/4B/8B + Plato Key）、视频 VAE、音频 VAE；可选 Ref2VA / 加速 LoRA |
| 重绘 | Ref2VA | 文本编码器、图片 VAE（2D）、视频 VAE（编码底图） |
| 文生图 | H3-Image（或 Ideogram 4.6 / Ref2VA 静帧） | H3-Image：文本编码器、图片 VAE（可留空或填 `auto`，默认回退视频 VAE）；Ref2VA 静帧：文本编码器、视频 VAE（图片 VAE 可选）；Ideogram 4.6：8B 文本编码器、Flux.2 VAE |
| 图生图 | H3-Image（或 Ideogram 4.6 / Ref2VA 静帧） | 非 Ideogram：文本编码器、图片 VAE（2D）、视频 VAE（必填，编码参考素材）；Ideogram 4.6：8B 文本编码器、Flux.2 VAE（不需要视频 VAE） |
| 人物替换 | Viggle Remake Swap | 文本编码器、视频 VAE、音频 VAE |
| 场景替换 | Viggle Remake Edit | 文本编码器、视频 VAE、音频 VAE |
| 超分 | RelayVSR 2x/4x 或 SeedVR2 3B/7B Sharp | 与所选超分模型匹配的 VAE（RelayVSR 倍率须与权重一致，SeedVR2 使用 EMA VAE） |

### ⚠ 生图（H3-Image）特别说明

**普通的 ComfyUI / Comfy-Org NVFP4 H3-Image 主模型不能用于 Tela。** 例如 `Comfy-Org/MiniMax-H3-Image` 的 `diffusion_models/minimax_h3_image_pruned_nvfp4.safetensors`，以及社区里各种 ComfyUI NVFP4 生图权重，都不能填进 Tela 的 H3-Image 主模型位置。

请使用 [MODELS.md](MODELS.md) 里列出的 Tela 支持版本：

- `Comfy-Org/MiniMax-H3-Image` 的 INT8 convrot 主模型；
- `sfumato-ai/MiniMax-H3-INT4` 的 `minimax-h3-image-int4.safetensors`；
- `sfumato-ai/MiniMax-H3-NVFP4` 的 `minimax-h3-image-nvfp4.safetensors`（仅 Blackwell）。

文生图和图生图是两个独立的模型配置页，都需要 Qwen3-VL 32B 文本编码器和 2D 图片 VAE（推荐 `ostris_h3_image_vae_fp16.safetensors`，官方备用 `minimax_h3_image_vae_fp16.safetensors`）；两个页面可以分别设置 LoRA。**图生图 / 改图还需要一个 H3 视频 VAE 编码器**（图片 VAE 不能代替它），图生图版本里会有一个「视频 VAE」可选字段，选择 `minimax_h3_video_vae_int8_convrot.safetensors` 或 fp16 版即可；纯文字文生图不需要它。重绘使用 Ref2VA 主模型 + 图片 VAE，不要选成 H3-Image。

如果旧版本使用的是合并图片配置，升级后会自动一次性拆分：原图片版本保留给「文生图」，「图生图」得到基础模型文件、参数和旧版本选过的视频 VAE（如有）的副本；LoRA 不会复制，也没有「从文生图复制配置」按钮。

### 放哪里和文件放置

默认模型目录是 **`<tela 安装目录>\model`**（例如 `D:\Tela\model`），插件会自动建好 `vae`、`text_encoders`、`upscale_models` 等子文件夹。下表是建议位置。打开「修改模型配置」时，顶部会自动扫描 Tela 模型目录；也可以点「添加 ComfyUI 目录」选择 ComfyUI 的 `models` 文件夹，再点「重新扫描」。扫描结果只作为候选，每个功能版本仍然可以使用任意位置的绝对路径，ComfyUI 里已经有的兼容文件也可以直接复用。

| 类型 | 建议位置 |
|---|---|
| 主模型（FL2VA / Ref2VA / FastH3 Omni / H3-Image / Viggle） | `model\diffusion_models\` |
| 文本编码器 | `model\text_encoders\` |
| Plato Key（配 H3 的 2B/4B/8B 小编码器） | `model\plato_keys\` |
| 视频 / 音频 / 图片 / 超分 VAE | `model\vae\` |
| 可选 LoRA、AnyFlow 2.0、LightX2V 8步、pi-H3 overlay、DWD 适配器 | `model\loras\` |
| 超分模型（RelayVSR / SeedVR2） | `model\upscale_models\` |

**文件名不要改**。插件和 Tela 都会用文件名判断模型角色和量化类型。

### 仓库入口（文件直链见 MODELS.md）

| 模型仓库 | 国内（HF 镜像） | 国外（Hugging Face） |
|---|---|---|
| Comfy-Org/MiniMax-H3（INT8 视频、文本编码器、VAE、LoRA） | [国内](https://hf-mirror.com/Comfy-Org/MiniMax-H3) | [国外](https://huggingface.co/Comfy-Org/MiniMax-H3) |
| Comfy-Org/MiniMax-H3-Image（H3-Image INT8、图片 VAE 备用） | [国内](https://hf-mirror.com/Comfy-Org/MiniMax-H3-Image) | [国外](https://huggingface.co/Comfy-Org/MiniMax-H3-Image) |
| sfumato-ai/MiniMax-H3-INT4（INT4 视频/生图、INT4 文本编码器） | [国内](https://hf-mirror.com/sfumato-ai/MiniMax-H3-INT4) | [国外](https://huggingface.co/sfumato-ai/MiniMax-H3-INT4) |
| sfumato-ai/MiniMax-H3-NVFP4（NVFP4 视频/生图，仅 Blackwell） | [国内](https://hf-mirror.com/sfumato-ai/MiniMax-H3-NVFP4) | [国外](https://huggingface.co/sfumato-ai/MiniMax-H3-NVFP4) |
| ostris/ostris_h3_image_vae（推荐图片 VAE） | [国内](https://hf-mirror.com/ostris/ostris_h3_image_vae) | [国外](https://huggingface.co/ostris/ostris_h3_image_vae) |
| Viggle/Viggle-Remake（人物替换 / 场景替换） | [国内](https://hf-mirror.com/Viggle/Viggle-Remake) | [国外](https://huggingface.co/Viggle/Viggle-Remake) |
| Comfy-Org/RelayVSR（超分） | [国内](https://hf-mirror.com/Comfy-Org/RelayVSR) | [国外](https://huggingface.co/Comfy-Org/RelayVSR) |

用命令行下载时，国内镜像可以先设：

```powershell
$env:HF_ENDPOINT = "https://hf-mirror.com"
```

---

## 第 3 步：配置每个功能的模型版本

主界面包含「首尾帧 / 参考图 / 文生图 / 图生图 / 重绘 / 长视频 / 人物替换 / 场景替换 / 超分 / 图片库 / 视频库 / 引擎日志」等页签。在「首尾帧 / 参考图 / 文生图 / 图生图 / 重绘 / 人物替换 / 场景替换 / 超分」任一功能：

1. 点当前页签右侧的模型版本（例如 **首尾帧 | Pika H3**）打开版本下拉，或点页签栏右侧的 **「修改配置」**。全新安装还没有模型版本，先点「＋ 新增版本」创建第一个版本
2. 配置窗口按三级操作：
   - **第一级：功能** — 首尾帧 / 参考图 / 文生图 / 图生图 / 重绘 / 人物替换 / 场景替换 / 超分；长视频共用首尾帧版本
   - **第二级：模型版本** — 例如 `Pika H3`、`Pi H3`，以及 `＋ 新增模型版本`。新版本名称由你填写，不再自动生成技术性名字
   - **第三级：文件与参数** — 版本名称、模型类型、模型文件、LoRA 和采样参数
3. 每个模型文件有地址输入框、「选择文件」按钮和候选下拉；可以直接粘贴绝对路径、点按钮选择文件，或从扫描出的候选里选择。插件会扫描顶部列出的 Tela / ComfyUI 模型目录，但扫描只提供候选，不会自动保存。
4. 首尾帧功能的版本类型是「标准」或「Pi H3（DWD）」。DWD 版本不使用视频 VAE，但需要 DWD Adapter；标准版本使用视频 / 音频 VAE。文生图、图生图各自使用 H3-Image 主模型 + 文本编码器 + 图片 VAE；图生图版本再补一个「视频 VAE」编码器，LoRA 按页面分别设置。重绘选择 Ref2VA 主模型 + 文本编码器 + 图片 VAE +「视频 VAE」，**不要选反**
5. 点「保存并检查」。保存前会先检查：通过后保存并自动关闭窗口；新版本检查通过后会自动设为当前版本。发现问题会弹窗，可「返回修改」，或「保存为草稿并关闭」；如果改的是当前正在使用的版本，保存前会额外提醒。已有版本保存后如需设为当前，可在页签旁的版本下拉里切换，或重新打开配置点「设为当前」

引擎会使用每个功能当前选中的版本。**不需要先手动启动引擎**：生成任务、长视频和手动「启动当前功能引擎」都会使用当前功能的版本，并在需要时自动启动或重启引擎。

「引擎设置」里现在只保留 **tela.exe**。模型目录扫描在「修改模型配置」页顶部：Tela 模型目录与本机 HuggingFace Hub 缓存（`HF_HUB_CACHE`/`HF_HOME`，可设 `off` 禁用）自动带出，ComfyUI 模型目录可手动添加；模型槽还支持直接填写 `hf://`、`https://huggingface.co/...` 或 `https://civitai.com/...` 远程 URL（启动时下载一次并缓存，HTTP 请求永不下载）。全局 `extraArgs` 与各版本 preset 会执行全量交叉冲突检查。

---

## 第 4 步：生成

在功能里直接提交即可。如果引擎没有启动、功能版本和引擎当前版本不一致，或者模型内容有变化，插件会自动启动 / 切换并重启引擎（约 30 秒）。有任务运行时会阻止切换。

AI 扩写旁边的**「提示词风格」按钮**用来选择当前功能使用的提示词风格；菜单底部「管理提示词风格…」按功能列出风格，可新建、复制、删除并进入详情编辑。标准 H3 按官方视频 skill `h3-prompt-writing`，标准风格不预置额外的可选要求；所有视频模式的扩写正文固定为英文（旁白、对白、招牌、画面文字等原文保留），自定义风格可以追加自己的要求并调整内容、风格和镜头偏好，但不能改变正文语言。H3 字段、结构、标签和原文保留规则固定；自定义风格里的 skill 要求可以粘贴在「额外要求」中。「规范提示词」不套用这些风格。

- **首尾帧**：填提示词，可给首帧/尾帧或纯文字（也可折叠展开附加参考素材）；支持 ControlNet-Union v2（需已预处理控制图/视频）、RefMod、Dials、视频局部重绘（`canvas`+`mask`+`denoise`+`facefix`）、`dub` 配音与 `extend` 续写；任务运行中可即时取消并查看实时预览帧（需在引擎设置开启 `previewMode`），完成后支持一键 `remix` 重混
- **参考图**：放参考图/视频/音频（各最多 16 个，支持 `size`/`window`/`prompt_only` 修饰符与 `pins` 钉帧预检），支持 `forced:START-END` 局部音频锁定、ControlNet-Union v2、RefMod（含在线烘焙）与 Dials，写六段式提示词，提交任务
- **文生图 / 图生图**：两个独立模型配置页，均用 H3-Image 主模型生成或修改图片（也支持 Ref2VA 静帧与 Ideogram 4.6）；**必须使用 Tela 支持的 H3-Image 模型，不能用普通 ComfyUI NVFP4 生图权重**
- **重绘**：用 Ref2VA 主模型 + 图片 VAE 对底图重绘，改图需要「视频 VAE」编码底图；它与文生图 / 图生图使用不同的主模型
- **长视频**：支持三种执行模式——尾帧拼接（默认 AI 动态规划 2–12 段与每段 5–362 帧 `17n+5`，也支持手动分镜，限 FL2VA）、原生窗口化（`windowed`，FL2VA/Ref2VA 恒定显存无缝长片，支持 `window-frames`/`overlap`/`blend`/`rope`）与故事板（`shots`，单次会话最多 64 镜头，默认 `chain` 衔接）
- **人物替换 / 场景替换**：人物替换用引导视频 + 1–4 张参考图（或视觉 RefMod，不要求固定配对，按需要分配角色）+ 提示词，钉帧可选；场景替换用源视频 + 目标帧 + 提示词，目标帧建议钉到它取自的源帧号，尤其是有切镜或需要锁定构图时；不钉帧时参考图只作为外观参考，位置由模型决定。两页的参考图框都支持拖动、粘贴、上传/更换、放大和清除；下方结果与首尾帧一样显示为任务列表
- **超分**：在超分功能里选择视频库/图片库源文件或本地文件 → 选版本/倍率/量化与修饰符 → 开始（引擎运行时默认走 **HTTP 独立超分** 免停机，引擎停止时走 **CLI 独占模式**，也可手动切换）
- **视频库**：播放、打开文件夹、删除、合并所选；每行可「续首尾帧」「续参考图」把最后一帧接到新镜头

音频方面：首尾帧和长视频支持「生成音频 / 无音频」，默认生成音频；参考图默认「自动（按素材）」，也可选沿用参考视频原声、`forced:START-END` 局部音频窗口锁定、生成或无音频；另外视频任务支持上传 `dub` 视频做无损重配音；人物替换 / 场景替换固定沿用引导视频原声。

顶部硬件状态行还有「DSH 本地生图 / 改图能力」开关。打开后，DSH 对话按可用情况提供 `studio_generate_image`（使用文生图当前版本）和/或 `studio_edit_image`（使用图生图当前版本）；文生图和图生图独立检查，只要至少一个通过就会放行并注册对应工具，另一个未就绪时在工作台内做可关闭的软提醒；两个都未通过时开关保持关闭并提示要修哪个页面。

任务完成后默认自动保存到 `<安装目录>\output`，视频在视频库里出现，图片在图片库里出现（文件在 `output\image`）。

---

## 三类用户怎么开始

### 1. 全新用户

```
创作台 → 一键下载并安装（选 D:\Tela 之类的目录）
→ 按第 2 步下载模型放到 D:\Tela\model
→ 在首尾帧页签旁点版本或点「修改配置」，选择模型文件并保存
→ 直接提交第一条视频（引擎会自动启动）
```

### 2. ComfyUI 用户

1. 打开页签旁的版本下拉或「修改配置」，直接填写 / 选择 ComfyUI 里的模型文件路径
2. 主模型、LoRA、文本编码器和 VAE 都可以留在 ComfyUI 原来的目录里，不需要复制；VAE 可以直接选择嵌套子目录里的文件
3. 文件选择器会从当前路径所在目录附近开始，方便连续选择同一个模型文件夹里的文件
4. 保存并检查（检查通过后自动关闭）；生成时引擎会自动启动或切换
5. **只复用 Tela 支持的权重**：Comfy-Org / ComfyUI 的普通 NVFP4 H3-Image 生图主模型不能用于 Tela，详见 [MODELS.md](MODELS.md) 的生图说明

### 3. 原来就用 tela 的用户

1. 在「引擎设置」的 `tela.exe` 一格选择你现有的 `tela.exe`
2. 升级插件并重新加载后，首次使用新版本时会自动把旧预设迁移成各功能的模型版本，并备份旧配置为 `studio-workbench.v1-backup-*.json`
3. 迁移出的版本带「请确认」标记；打开各功能的「修改配置」，核对文件并勾选迁移确认后再使用
4. 同一功能可以保存多个版本（例如 `Pika H3` 和 `Pi H3`），在页签旁的下拉框切换；旧的固定预设文件不会被改写
5. 旧合并图片配置会额外自动拆分为「文生图」和「图生图」两个版本页；原图片版本保留给文生图，图生图得到基础文件副本和旧视频 VAE（如有），LoRA 不复制

---

## 目录检查

以 `D:\Tela` 为例（实际用你选的目录）：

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
├── output\          ← 成片
├── input\           ← 上传素材、抽帧、尾帧
├── cache\           ← tela 缓存（text_encoders/prompts/spill）
├── spill\
├── library.json
└── studio-workbench.log
```

VAE 可以放在任意目录（包括 ComfyUI 的嵌套 `vae` 子目录）；在功能版本配置里直接选择/填写文件路径即可。

---

## 命令行批量下载（可选）

```powershell
$root = "D:\Tela\model"
mkdir "$root\diffusion_models", "$root\text_encoders", "$root\vae", "$root\loras" -Force

# 视频 INT8（首尾帧 + 参考图共用文本编码器和 VAE）
hf download Comfy-Org/MiniMax-H3 `
  diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors `
  diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors `
  text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors `
  vae/minimax_h3_video_vae_int8_convrot.safetensors `
  vae/minimax_h3_audio_vae_fp32.safetensors `
  loras/pika_h3_flex_fl2va_v1_bf16.safetensors `
  loras/pika_h3_flex_ref2va_v1_bf16.safetensors `
  --local-dir "$root"

# H3-Image 生图 INT8 主模型 + 推荐 2D 图片 VAE
hf download Comfy-Org/MiniMax-H3-Image `
  diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors `
  --local-dir "$root"
hf download ostris/ostris_h3_image_vae `
  ostris_h3_image_vae_fp16.safetensors `
  --local-dir "$root\vae"
```

没装 `hf` 命令：`pip install -U "huggingface_hub[cli]"`。这里只演示 INT8 视频和 H3-Image；其余 INT4、NVFP4、参考图、人物替换/场景替换、超分和文件直链见 [MODELS.md](MODELS.md)。

---

## 常见问题

| 问题 | 处理 |
|---|---|
| 找不到 tela / 按钮灰 | 先一键安装，或在「引擎设置」里选 `tela.exe` |
| 缺 ffmpeg / 播放没时长 | 引擎区点自动安装 ffmpeg，或从 https://www.gyan.dev/ffmpeg/builds/ 手动下载后放到 `<安装目录>\bin` |
| 缺文本编码器 | 在对应功能版本里点「修改配置」，选择文本编码器文件（默认 Qwen3-VL 32B；非 Ideogram 的 H3 功能使用 2B/4B/8B 时必须同时配置配套 Plato Key） |
| 缺 VAE | 在对应功能版本里点「修改配置」，直接选择 VAE 文件；不需要平铺复制 |
| 生图报错 / 模型加载失败 | 如果是普通 ComfyUI NVFP4 H3-Image 主模型，Tela 不支持；改用 [MODELS.md](MODELS.md) 列出的 Tela 支持版本（INT8 / INT4 / NVFP4） |
| NVFP4 无法启动 | NVFP4 只支持 Blackwell（RTX 50 系 / RTX PRO 6000 / GB10）；RTX 30/40 请用 INT8 或 INT4，并确认主模型和文本编码器配套 |
| 引擎启动慢 | 首次加载权重需要 30–120 秒，看「引擎日志」确认进度 |
| 长视频提示引擎未启动 | 长视频复用首尾帧功能当前选中的版本；直接点开始即可，插件会自动启动 / 切换 |
| 旧配置迁移后不能启动 | 打开功能「修改配置」，核对文件并勾选迁移确认，保存后再试 |
| 图生图报 `video VAE encoder not found` | 非 Ideogram 图生图/重绘现已强制要求视频 VAE，保存或提交前插件会直接预检提示缺少「视频 VAE」；打开对应功能的「修改配置」在版本中选择 H3 视频 VAE 并保存（图片 VAE 不能替代；Ideogram 4.6 不需要） |
| 视频报 `video VAE decoder not found` | 更新插件；确认对应视频功能的版本里选了有效的视频 VAE。插件现在会把同一文件同时作为编码器和解码器传给 Tela |
| `local file paths are not allowed over HTTP for 'audio'` | 这是 Tela 0.5.22+ 对 multipart `audio` 字段的处理变化；更新插件后视频任务会通过 `options` 传音频模式 |
| DSH 本地生图 / 改图开关打不开 | 至少需要文生图或图生图其中一页有一个校验通过的当前版本；打开对应页面的「修改配置」查看具体错误 |
| 改了引擎/模型不生效 | 在功能里选择/保存版本；生成前会自动切换，也可点摘要里的「切换并重启」 |
| 想清理填写的内容 | 顶栏「清空草稿…」会清掉功能表单、人物替换页的生成结果和已完成/已失败的超分任务记录；正在执行或排队中的人物替换任务保留，配置和已生成的文件不动 |
| 想释放 C 盘空间 | 模型、缓存、输出已经都在安装目录下；如以前留过 `C:\Users\<你>\.cache\tela` 可自行删除 |

模型地址完整见 [MODELS.md](MODELS.md)；更多实现细节见 `DETAIL.md`，排错手册见 `AGENT.md`。面板顶栏的「说明文档」「模型下载」「致谢」也能看到说明、下载地址和项目链接。
