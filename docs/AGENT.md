# 给 AI 的配置与排错手册（创作台）

读者是**代替用户操作的智能体**。这里只写可验证的事实、命令和判定标准。
面向人的步骤见 `INSTALL.md`；模型下载地址见 `MODELS.md`；面板接口与实现见 `DETAIL.md`。

界面显示名是 **创作台**；npm 包名和客户端模块 ID 为 `dsh-creative-studio`。面板 ID、右侧页签 ID、API 路由、profile 配置文件名和草稿 localStorage key 统一使用 `dsh-studio-workbench` / `studio-workbench`（已从旧标识 `dsh-tela-workbench` / `tela-workbench` 迁出）；日常不要随意改动这些内部标识，否则会丢 profile 配置或草稿数据。

界面里把模型配置页统一称为「功能」；内部代码、配置字段和 API 参数仍沿用 `page` / `pageId`。

---

## 1. 这个插件做什么

把本地 `tela`（MiniMax-H3 / H3-Image 的 C++/CUDA 推理引擎）接进 DSH：
安装/探测引擎、按功能管理模型版本（显式绝对路径 + LoRA + 参数）、启动引擎、提交首尾帧 / 参考图 / 长视频 / 文生图 / 图生图 / 重绘 / 人物替换 / 场景替换 / 超分任务、保存成片和图片、管理视频库和图片库。

界面入口：左侧边栏「创作台」图标打开主面板；对话顶部「创作台」按钮通过 `sidebarRight.openTab('studio-workbench')` 在右侧边栏打开同一个工作台。右侧页签类型注册依赖客户端插件注入 `sidebarRightTabs` 与 `sidebarRight`（详见 `DETAIL.md` 的「界面入口与右侧边栏」）。

界面支持中英文切换：顶栏按钮在 `English` / `中文` 间切换，只影响插件面板，不修改 DSH 的语言设置（不要调用 `locale.setLocale`）；左侧边栏标签通过 `brandTitle` 函数提供（注册时读取一次，切换面板内语言时不会强制刷新宿主侧栏）。语言选择存 `localStorage['studio-workbench.lang.v1']`，英文文案字典内嵌在 `client.js` 的 `EN_DICT`；宿主返回的中文错误/状态也会经过同一套翻译（精确匹配 + 动态规则 + 片段回退），文件名和路径受保护不改写。

英文界面下新建任务的默认文件名用英文前缀（`first-last-frame-`、`reference-`、`person-replacement-`、`scene-replacement-`、`long-video-`、`last-frame-`），中文界面使用 `首尾帧-` / `参考图-` / `人物替换-` / `场景替换-` / `长视频-` / `尾帧-`；按名称分组/识别任务时还兼容旧前缀 `person-swap-` / `scene-change-` / `换人-` / `换场景-`。相关请求会把当前 `lang` 或默认 `name` 传给宿主，宿主生成中间帧/合并文件时也按该语言命名。

**已经可以自动完成**：下载安装 tela（镜像优先、分块卡住自动重试、分块断点续传 24h 内有效、安装包用后自动删除且后台定时清理过期分块/残留包）、自动安装 ffmpeg/ffprobe、下载缓存目录、抽尾帧、合并视频。
**仍需用户手动**：下载模型权重（顶栏「模型下载」和 `MODELS.md` 提供国内/国外链接）、在功能的「修改配置」里为新版本选择模型文件。

对用户的副作用（必须先征得同意）：
- 启动引擎会占用显存与 10–20 GB 内存，并使 GPU 满载数分钟
- 一键安装会下载并写入所选安装目录（约 500 MB 压缩包，解压后约 1.5 GB；ffmpeg 约 35 MB 压缩包）；下载 tela 或自动安装 ffmpeg 的阶段都可以取消
- 写 profile 配置 `%DSH_PROFILE_DIR%\studio-workbench.json`
- 删除成片会真的删磁盘文件
- 长视频会串行提交多个生成任务，可能运行很久

---

## 2. 环境事实

以用户选的 **`<tela 安装目录>`** 为基准（默认示例 `D:\Tela`）：

| 项 | 值 |
|---|---|
| 插件配置 | `%DSH_PROFILE_DIR%\studio-workbench.json` |
| 引擎二进制 | `<安装目录>\bin\tela.exe`（`STUDIO_WORKBENCH_EXE` 覆盖） |
| 模型目录 | `<安装目录>\model`（未检测到 tela 时显示「未设置」，不自动建 C 盘目录） |
| 输出 / 输入 | `<安装目录>\output` / `<安装目录>\input` |
| 缓存 | `<安装目录>\cache`；spill 为 `<安装目录>\cache\spill` |
| 日志 / 索引 | `<安装目录>\studio-workbench.log` / `library.json` |
| 模型版本配置 | `%DSH_PROFILE_DIR%\studio-workbench.json` → `schemaVersion: 2`、`pageConfigs` |
| 提示词风格 | `%DSH_PROFILE_DIR%\studio-prompt-profiles.json`（保存后的完整风格数组） |
| 旧固定预设 | `<安装目录>\presets\dsh-{fl2va,ref2va,viggle-swap,viggle-edit}.txt`（只作为迁移来源） |
| ffmpeg / ffprobe | `<安装目录>\bin\ffmpeg.exe` / `ffprobe.exe` |
| 服务端口 | `127.0.0.1:8765`（`STUDIO_WORKBENCH_PORT` 覆盖） |
| 面板 API 前缀 | `/api/studio-workbench` |

子进程环境由插件注入：`TELA_MODELS=<模型目录>`、有 ComfyUI 目录时 `COMFYUI_MODELS=<comfyDir>`、`TELA_CACHE=<缓存目录>`、`TELA_SPILL_DIR=<spill 目录>`，并把 `<安装目录>\bin` 放到 `PATH` 前面（Windows 上的 tela 通过 PATH 找 ffmpeg/ffprobe；当前按 0.6.1 测试）。

没有 tela 时工作目录回退到 profile 下的 `studio-workbench`；检测到 tela 后自动切到安装目录。

---

## 3. 检测流程

### 3.1 找 tela

顺序：profile 配置里的 `exe` → 环境变量 `STUDIO_WORKBENCH_EXE` → `where tela`（PATH） → 常见目录（`<安装目录>\bin`、`D:\tela\bin`、`%LOCALAPPDATA%\tela\bin`、`~\tela\bin` 等）。
对候选跑 `tela --version`，第一个成功的选中并写回配置；`POST /scan` 可手动触发。

### 3.2 模型版本检查（替代旧 doctor 模型判定）

环境检测只负责找到 tela / ffmpeg 并读取版本。模型是否可用由每个功能版本的显式文件校验决定（`GET /model-config?page=<id>` 或 `/state` 的 `modelPages`）：

- 每个版本必须有所需角色（checkpoint、text encoder、video VAE、audio VAE；DWD 版本用 DWD Adapter 替代 video VAE；超分功能用 upscaler + upscalerVae）
- 文件必须是绝对路径、存在且可读取 safetensors 头
- 角色明显错误不能通过确认；无法识别角色的文件可勾选确认
- 迁移出来的版本还带 `migrationPending`，需要用户勾选确认
- 当前按 tela 0.6.1 测试；低于 0.5.20 → 参数可能对不上，先升级

### 3.3 验证服务

- `GET /api/studio-workbench/model-config?page=fl` 看当前版本、默认参数和逐版本校验
- `GET /api/studio-workbench/state` 看 `engine.status`、`engine.session`、`modelPages`、`longFilm`
- `POST /api/studio-workbench/engine/ensure { page: "fl" }` 后等 `engine.status === "ready"`；配置未通过会返回 `code: "MODEL_CONFIG_INVALID"`

---

## 4. 模型清单（精确文件名）

模型可以留在原有目录（包括 ComfyUI 的嵌套目录），但必须在功能的版本配置里明确选择绝对路径。文件名会影响角色识别，不建议随意改名；无法识别的文件可以让用户确认。

完整的国内（`hf-mirror.com`）/ 国外（`huggingface.co`）文件直链见 `docs/MODELS.md`。

### 主模型

| 用途 | 文件 | 大小 | 来源 |
|---|---|---|---|
| 首尾帧 INT8 | `minimax_h3_fl2va_pruned_int8_convrot.safetensors` | 21 GB | `Comfy-Org/MiniMax-H3` → `diffusion_models/` |
| 参考图 INT8（官方基础版） | `minimax_h3_ref2va_pruned_int8_convrot.safetensors` | 21 GB | `Comfy-Org/MiniMax-H3` → `diffusion_models/` |
| 参考图 INT8（Singularity 社区版，二选一） | `Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors` | 21 GB | `WarmBloodAban/Minimax-h3_Singularity` |
| 首尾帧 INT4 | `minimax-h3-fl2va-int4.safetensors` | 11.78 GB | `sfumato-ai/MiniMax-H3-INT4` → `dit/` |
| 参考图 INT4 | `minimax-h3-ref2va-int4.safetensors` | 11.77 GB | `sfumato-ai/MiniMax-H3-INT4` → `dit/` |
| 首尾帧 NVFP4（仅 Blackwell） | `minimax-h3-fl2va-nvfp4.safetensors` | 12.83 GB | `sfumato-ai/MiniMax-H3-NVFP4` → `dit/` |
| 参考图 NVFP4（仅 Blackwell） | `minimax-h3-ref2va-nvfp4.safetensors` | 12.83 GB | `sfumato-ai/MiniMax-H3-NVFP4` → `dit/` |
| 文生图/图生图 INT8（H3-Image） | `minimax_h3_image_pruned_int8_convrot.safetensors` | 21 GB | `Comfy-Org/MiniMax-H3-Image` → `diffusion_models/` |
| 文生图/图生图 INT4（H3-Image） | `minimax-h3-image-int4.safetensors` | 11.78 GB | `sfumato-ai/MiniMax-H3-INT4` → `dit/` |
| 文生图/图生图 NVFP4（H3-Image，仅 Blackwell） | `minimax-h3-image-nvfp4.safetensors` | 12.83 GB | `sfumato-ai/MiniMax-H3-NVFP4` → `dit/` |

### H3-Image 兼容性

- Tela 支持的 H3-Image 主模型以 `docs/MODELS.md` 和 Tela 官方清单为准：`Comfy-Org/MiniMax-H3-Image` 的 INT8 convrot、`sfumato-ai/MiniMax-H3-INT4` 的 INT4/W4A8、`sfumato-ai/MiniMax-H3-NVFP4` 的 NVFP4（仅 Blackwell）。
- **普通 ComfyUI / Comfy-Org 的 NVFP4 H3-Image 主模型（如 `Comfy-Org/MiniMax-H3-Image` → `diffusion_models/minimax_h3_image_pruned_nvfp4.safetensors`，或社区 ComfyUI NVFP4 生图包）不能用于 Tela。**
- 不能只根据文件名的角色检查判断 Tela 量化兼容性：插件可能只确认“主模型”角色，真正的 Tela 加载仍需要匹配的 Tela 权重。
- “重绘”使用 Ref2VA 主模型 + 2D 图片 VAE；“文生图”和“图生图”现在是两个独立的 `image` / `imgedit` 模型配置页，均使用 H3-Image 主模型 + 2D 图片 VAE，但 LoRA 分别配置；图生图版本可另外设置视频 VAE 来编码参考图。两者不能与重绘混用。

### Viggle Remake 主模型

| 用途 | 文件 | 来源 |
|---|---|---|
| 人物替换 INT8（推荐） | `viggle_remake_swap_pruned_int8_convrot.safetensors` | `Viggle/Viggle-Remake` → `int8/` |
| 场景替换 INT8（推荐） | `viggle_remake_edit_pruned_int8_convrot.safetensors` | `Viggle/Viggle-Remake` → `int8/` |
| 人物替换 / 场景替换 INT4（可选） | `viggle-remake-swap-int4.safetensors` / `viggle-remake-edit-int4.safetensors` | `sfumato-ai/Viggle-Remake-INT4` → `dit/` |
| 人物替换 / 场景替换 NVFP4（可选，仅 Blackwell） | `viggle-remake-swap-nvfp4.safetensors` / `viggle-remake-edit-nvfp4.safetensors` | `sfumato-ai/Viggle-Remake-NVFP4` → `dit/` |

### 文本编码器

| 配套 | 文件 | 大小 | 来源 |
|---|---|---|---|
| INT8 主模型 | `qwen3vl_32b_minimax_h3_int8_convrot.safetensors` | 27.14 GB | `Comfy-Org/MiniMax-H3` → `text_encoders/` |
| INT4 主模型 | `qwen3vl_32b_minimax_h3_int4.safetensors` | 14.73 GB | `sfumato-ai/MiniMax-H3-INT4` → `text_encoders/` |
| NVFP4 主模型（仅 Blackwell） | `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` | 15.69 GB | `Comfy-Org/MiniMax-H3` → `text_encoders/` |

每个功能版本单独保存文本编码器路径。H3 功能默认使用 Qwen3-VL 32B；非 Ideogram 的 H3 页面也支持 **Qwen3-VL 2B / 4B / 8B**，但必须同时配置配套 `platoKey`（放 `plato_keys/`，启动参数传 `--plato-key`，Ideogram 4.6 固定 8B 且禁用 `platoKey`）。`quantText` 语义：`w4a16` 在线重打包 INT8/BF16 文件，`int4` 与 `w4a8` 均要求预烘焙 W4A8 INT4 编码器文件。

### VAE

| 用途 | 文件 | 来源 |
|---|---|---|
| 视频 | `minimax_h3_video_vae_int8_convrot.safetensors` | `Comfy-Org/MiniMax-H3` → `vae/` |
| 音频 | `minimax_h3_audio_vae_fp32.safetensors` | 同上 |
| 图像（静帧才需要，推荐） | `ostris_h3_image_vae_fp16.safetensors` | `ostris/ostris_h3_image_vae` |
| 图像（官方备用，2D） | `minimax_h3_image_vae_fp16.safetensors` | `Comfy-Org/MiniMax-H3-Image` → `vae/` |

### 超分权重

- 模型权重放任意目录；超分文件可以直接填写路径，或从已扫描出的模型目录候选里选择
- 超分版本分别保存 `upscaler` 和 `upscalerVae` 的绝对路径；提交前校验两者倍率一致
- RelayVSR 的倍率写在 checkpoint 里：2x 权重只能配 2x VAE；超分功能可配置 RelayVSR 或 SeedVR2

### 加速 LoRA（可选）

| 管线 | 文件 | 来源 |
|---|---|---|
| 首尾帧 6 步 | `pika_h3_flex_fl2va_v1_bf16.safetensors` | `Comfy-Org/MiniMax-H3` → `loras/` |
| 参考图 6 步 | `pika_h3_flex_ref2va_v1_bf16.safetensors` | 同上 |
| 首尾帧 comfy 版 | `pika_h3_flex_fl2va_comfy_bf16.safetensors` | `Pika-Labs/Pika-H3-Flex` 的 `comfy/loras/` |
| 参考图 comfy 版 | `pika_h3_flex_ref2va_comfy_bf16.safetensors` | 同上 |

版本里的 LoRA 路径必须是绝对路径。不加 LoRA 是 25 步原版，质量最好但慢 3–4 倍。

Pi-H3 1.5（DWD）还需要 DWD Adapter：`Lakonik/pi-H3` → `pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors`（或 2 步版）；只有 `kind=dwd` 版本需要它。

---

## 5. 文件放置与检查规则

- **运行时不再依赖平铺目录**：tela 的扁平 VAE 自动发现限制不影响本插件，因为插件将每个版本选中的 `--video-vae`、`--video-vae-decode`、`--audio-vae`、`--text-encoder` 等作为显式参数传给 `tela serve`（或超分时传给 `tela render`）
- VAE 可以放在 ComfyUI 的任意嵌套目录；用户只需在版本配置里选项中选中对应文件
- 模型配置页顶部可扫描 Tela 模型目录，并可添加 ComfyUI 模型目录后「重新扫描」；每个模型文件都有候选下拉、“路径输入框 + 选择文件”按钮，也支持直接粘贴绝对路径。扫描不排除普通 NVFP4 H3-Image 主模型，生图主模型字段会显示兼容性提醒
- 迁移旧预设时，查找器会递归扫描 tela 与 ComfyUI 模型根，并为各功能选择常见文件；找不到的文件会留在对应版本里并触发错误，等用户修正
- 旧预设文件本身不会被修改；它们是迁移来源，不是运行时配置
- Tela 0.5.22+ 的 `/v1/videos` multipart 会把表单字段 `audio` / `audios` 优先当成音频参考素材。插件的所有视频入口共用 `submitJob`，音频模式通过 `options` 字段发（如 `audio=generate`），音频素材通过 `ref` 上传；不要把音频模式改回 `audio` 字段

---

## 6. 模型版本配置（schema 2）

配置在 `%DSH_PROFILE_DIR%\studio-workbench.json`；每个功能都有 `activeVersionId` 和 `versions[]`。版本字段：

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

相关 API：

- `GET /model-config?page=<fl|ref|image|imgedit|repaint|remake|scene|upscale>`：返回版本、默认参数、每版本校验、扫描候选（`candidates`）与扫描目录（`scanDirs`）
- `GET /model-candidates` / `POST /model-candidates`：返回 / 强制重新扫描模型候选；ComfyUI 模型目录通过 `POST /settings { comfyDir }` 保存
- `POST /model-config/check`：与 save 相同的请求体，只做检查、不写盘；返回 `version.validation`
- `POST /model-config/save`：保存版本；非 `dryRun` 仅在 `validation.ok` 时写盘，未通过返回 400 `MODEL_CONFIG_INVALID`（`dryRun: true` 只返回校验结果不写盘）。`confirmMigration`、`confirmRoles`、`activate` 为可选控制
- 保存与提交前统一预检（`validateVersion` 与 `submitJob`/`generateImage` 双路执行）：
  - LoRA：强度保留 `0` 与负数，恒序列化为三段 `file:strength:apply`；`:ref` 仅 H3 音视频页、单槽、标准 LoRA（Ideogram 与 H3-Image 不支持），`ref-tokens=codec` 要求存在 `:ref` 且强度 `>0`；LoHa/DoRA/`.diff` 禁 `branch`（LoKr 允许），预量化 INT4/W4A8/W4A4/NVFP4 主模型禁 `fold`
  - 角色与套组：非 Ideogram `imgedit`/`repaint` 的 `videoVae` 必填（Ideogram 使用 Flux.2 VAE 不需要）；`image` 的 `imageVae` 可选/`auto`（留空不传、`auto` 传 `--image-vae auto`）；非 Ideogram H3 支持 `platoKey` + 2B/4B/8B 小编码器（Ideogram 排除 `platoKey`）；新 kind 包括 `fasth3`（auto PDD，省略 `steps`/`knots`/`shift`/`sampler`）、`anyflow2`（basis 头互斥校验）、`lightx2v`（8 步固定 knots）、`pih3`（LoRA overlay：强制 `:fold`、保留 Video VAE、INT8/BF16 pruned FL2VA、2/4/8 步）及 `image`/`imgedit` 的 `ref2va` 静帧（文生图默认 4MP `2048x2048`）
  - 几何与参考规则：Ideogram 4.6 预检（16 倍数、256..8192、<=16.77MP、<=6:1、参考 token<=20480、snapback 静默失效检测）与 H3 32 倍数尺寸预检（`src/server/ideogram-rules.js`）；参考上限放宽为 16/16/16（图/视频/音频，超限报 400 不截断），支持 JSON 修饰符（`images`/`videos`/`audios` 对象：`size`/`window`/`prompt_only`，编码上限 240 MB）与 `pins` 预检（`src/server/reference-rules.js`）
  - DWD 仅支持 INT8/BF16、含 `adaln_t_table` 与音频分支的 pruned FL2VA，步数限 2/4/8（顶层 `dwdSteps` 优先，只控制 `piflow` 曲线，不改适配器文件名），禁 `window-frames` 与 `cfg>1`
  - 推理交叉规则（`src/server/inference-rules.js`）：`spectral` 互斥矩阵、`guidance`/`slg` 格式与前置、`cfg>1` 需非空 `prompt-neg`、`window-frames>0` 禁 `cfg>1`/非默认 guidance/slg、`remake`/`scene`/`repaint` 的 `knotsValid`（`[0,1]` 严格递减以 `0` 结尾）
- `POST /model-config/active`、`/model-config/delete`、`/model-config/duplicate`：版本管理；有任务运行时 active/delete 返回 409
- `/engine/start` 或 `/engine/ensure`：`{ page, versionId? }`；会使用该功能的激活版本；模型配置错误返回 `MODEL_CONFIG_INVALID` 和结构化详情
- `GET /image-tools` / `POST /image-tools { enabled }` / `POST /image-tools { dismiss: true }`：读取、设置 DSH 本地生图与改图开关，或关闭当前工作台内的提示；开启时分别检查 `image` 和 `imgedit`，只要其中至少一个通过就会放行并仅注册对应工具，另一个未就绪时在工作台内做可关闭的软提醒（`dismiss` 与 `enabled` 互斥；仅在 `enabled && !ready` 时会一并关闭并写回 `imageToolsEnabled: false`，部分开启状态下仅关闭软提醒）

旧 `presets\*.txt` 仍可由旧 `/preset-config` / `/preset-save` 兼容接口读取，但新界面不调用；旧 `textEncoder` 全局字段只用于迁移。当前界面是：页签旁版本下拉 + 三级「修改配置」弹窗（功能 → 版本 → 文件/参数），DWD Adapter 在配置里显示并在引擎预检时检查。模型版本名必填且同页不能重复。

版本改名规则：`Pika FL2VA` / `Pika Ref2VA` 自动变为 `Pika H3`，`pi-H3 DWD` 变为 `Pi H3`，用户自定义的版本名保留。

全新安装直接写入空配置（`schemaVersion: 2`，各功能的 `versions` 为空），不预建占位模型版本；只有旧配置才需要迁移。

### 文生图 / 图生图拆分与本地生图工具

- 旧配置只有一个合并的 `image` 页面；首次加载时自动一次性拆分。原 `image` 页面保留给文生图；`imgedit`（图生图）得到当前版本副本，保留名称和类型，复制 `checkpoint`、`textEncoder`、`imageVae`、旧版本已选的 `videoVae`、参数、`migrationPending` 和对应确认，清空 `loras`，生成新版本 id。标记为顶层 `imageEditSplitDone: true`；`imgedit` 已有版本或旧 image 为空时不复制，但仍写标记。没有「从文生图复制」按钮
- `image`（文生图）的 `imageVae` 已改为可选/`auto`（`ref2va` 静帧版本需 `videoVae`，默认 4MP `2048x2048`）；非 Ideogram `imgedit`（图生图）与 `repaint`（重绘）的 `videoVae` 必填（Ideogram 4.6 使用 Flux.2 VAE 不需要 `videoVae` 或 `platoKey`）
- DSH 本地生图 / 改图开关对应顶层配置 `imageToolsEnabled` 和接口 `GET/POST /image-tools`。开启时 `checkImageToolsConfig` 分别检查 `image` 与 `imgedit` 当前版本：全部通过时注册 `studio_generate_image`（文生图）和 `studio_edit_image`（图生图）；仅一个通过时放行并只注册对应工具，同时在工作台内显示可关闭的软提醒（`pageId` 指向未就绪页面）；两个都未通过才阻止开启。任一页面配置改动后会重新检查

### 提示词风格（AI 扩写）

- `promptProfiles` 是功能级“提示词风格”，不再叫“预设”。分 `fl` / `ref` / `long` 三组；风格可由用户新建、修改、复制、删除；保存后在 profile 目录的 `studio-prompt-profiles.json`。文件不存在时提供可编辑的初始「标准 H3 提示词扩写」（ID 为 `default-{fl,ref,long}-standard`）并首次保存写入。每个分组至少保留一个风格。
- 标准 H3 与官方视频 skill [h3-prompt-writing](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/SKILL.md) 对齐：字段名/顺序、`[Shot N]`/时间记法、参考标签、原文保留、英文官方正文规则等。FL2VA 通常偏好单镜头；用户明确要求，或故事/整体想法中明确描述切镜头/镜头切换时，改用多镜头并写 `[Shot N]`。标准风格不预置插件自定的可选要求；旧的插件默认要求（`fl-time-beats` 等）在读取默认风格时被清理，自定义风格保留。
- 所有视频模式的扩写正文固定为英文（旁白、对白、招牌、画面文字等原文保留）；自定义风格的要求条目/额外要求可调整内容、风格和镜头偏好，但不能覆盖正文语言、H3 字段名、结构、标签、时间记法和原文保留。读取时默认风格内的旧默认可选要求会被清理，下一次保存写回。
- 长视频的 `片段1：` 标记和自动续帧属于插件工作流固定约定，不冒充 H3 官方要求；提示词管理详情中单独显示。
- `GET /state` 返回 `promptProfiles`；`GET /prompt-profiles` 也可读取；`POST /prompt-profiles/save { profiles[] }` 保存完整风格列表。主提示词区和长视频区都从提示词风格菜单底部进入「管理提示词风格…」；管理器结构是「功能页签 → 风格列表 → 风格详情」。
- 当前选择仍在 AI 扩写旁的提示词风格按钮里切换，只存 `localStorage['studio-workbench.prompt-prefs.v1']` 中每组 `profileId`。视频模式扩写的正文语言固定为官方英文，不再跟随界面或所选风格的语言要求；旁白、对白、招牌、画面文字等原文仍原样保留；`mode=format` 不套用风格。

---

## 7. 提交参数

`POST /api/studio-workbench/jobs`

| 字段 | 说明 |
|---|---|
| `prompt` | 提示词。H3 用三段式 / 六段式；人物替换的 AI 读图由 harness 和模型读取 skill 写出官方 H3 六段式，也可手写 |
| `first` / `last` | 首帧 / 尾帧图片的本地绝对路径（插件 multipart 上传） |
| `refs` | 参考素材数组，图片/视频上限各 16 个（超出报 400 不截断）；无修饰符时逐个 multipart `ref` 上传，带 `size`/`window`/`prompt_only` 修饰符时走 JSON `images`/`videos`/`audios` 对象（上限 240 MB）。`fl` 页也支持可选参考，但 Tela 0.6.1 `serve` 下带图片 `job.refs` 会触发上游锁缺陷（0.6.2+ 已修复） |
| `pins` | 可选，逗号分隔的帧号（与全部参考图顺序一致，含 `prompt_only`；`none` 表示跳过，禁写 `-1`），全部留空则整个字段省略；由 `reference-rules.js` 预检 |
| `audios` | 参考音频数组（wav/mp3/flac/ogg/m4a/aac），上限 16 个（超出报 400 不截断）；音频规则按下面的参考页规则解析 |
| `size` | 宽x高，或面板算出的 `WxH` / `0.92mp` |
| `frames` | 必须是 `17n+5`：5、22、39、…、124≈5s、362≈15s（24 fps） |
| `audio` | `auto` / `generate` / `forced` / `none`；`auto` 在 Host 解析后提交引擎 |
| `page` | 视频任务目标页（`fl` / `ref` / `remake` / `scene`；省略时用当前引擎会话页，未知或其它页返回 400）。提交前服务端核对目标版本 `fingerprint` 与 `launchSignature`，不一致时经串行 `startEngine` 安全切换（忙时 409），并发 `/jobs` 串行执行；`versionId` 可指定版本，找不到返回 400 `TARGET_VERSION_NOT_FOUND` |
| `seed` | 空或 `-1` → 插件抽一个具体种子并记录；其它值原样提交 |
| `name` | 保存文件名；非法字符替换，重名自动加 `_2` |
| `source` | 面板用来把任务归属到某个镜头/片段的 id |

参考页（`page=ref`）的音频规则：恰好一个参考视频、该视频有声音、且没有额外音频时，`auto` 提交 `forced`；否则提交 `generate`。显式 `forced` 不满足这些条件时返回 400 并说明原因。`none` 和 `generate` 原样提交。

当前界面的音频默认值：首尾帧和长视频只有 `generate` / `none`，默认 `generate`（首尾帧旧草稿里的 `auto` 会加载为 `generate`）；参考图默认 `auto`；人物替换 / 场景替换固定提交 `forced`。Host 仍接受旧调用方发来的 `auto`：参考页按上面的规则解析，非参考页按 `generate` 处理（有额外音频时也是 `generate`）。所有视频入口的 Host 提交都通过 `options` 传音频模式，不发送 multipart `audio` 字段。

参考编号与提示词清单：Tela 按图片、视频、额外音频分别从 1 编号；参考视频自带的声音先占用 `<Audio N>`，额外音频接在其后。界面输入槽号不是 Tela 标签，每个已填槽位显示“槽 N → 引用标签”。额外音频区默认收起，没有额外音频时不显示，点“添加额外音频”才展开；展开后写明参考视频已占用哪些编号以及下面第一个额外音频的标签。参考视频的声音和额外音频使用不同的标签，转写规则会明确要求不要把下面第一个额外音频默认写成 `<Audio 1>`。`/prompt` 接收 `refItems` / `audioItems`（含 `slot`、`slotIndex`）和 `audioMode`，把清单传给模型，并在返回前校验不存在的标签、残留的界面说法，以及 `forced` 模式下误用的新对白标签；这些检查只发生在“规范提示词”/AI 扩写动作里，提交任务时不检查提示词语法。`/clip-meta` 返回视频 `hasAudio`。

`POST /long-film/start` 额外接收 `shots[]`（每项含 `prompt`、`first`、`last`、`size`、`frames`、`seed`、`audio`、`source`）和可选 `name`（长视频/分段文件名前缀）。已在运行时重复开始返回 409。

- **即时取消与放弃**：
  - `POST /jobs/cancel { id }`：取消排队或运行中的视频任务（调上游 `DELETE /v1/videos/{id}`；上游返回 200 或已 404 时本地状态与生成历史记为 `cancelled` 且不触发失败 toast；并发重复点击合并为一次取消）。若任务已完成返回 `{ cancelled: false, alreadyCompleted: true }` 并保留成片；上游 409/502 或网络异常时不伪标已取消，先清本地取消标记并刷新真实状态后返回错误。
  - `POST /discard { id }`：只清理终态任务（含 `cancelled`）；非终态任务返回 409 `JOB_STILL_ACTIVE` 且不发上游 `DELETE`、不删本地记录。终态任务即使引擎不可达也会移除本地记录并返回 `{ discarded: true, engineCleaned, engine }`（`engineCleaned: false` 表示引擎临时文件未清到）。
  - `POST /long-film/cancel`：立即取消当前分段并停止后续分段；未在运行且无未确认停止的分段时返回 `{ alreadyStopped: true }`。若当前分段未确认停止（快照 `cancelledWithActiveSegment: true`、`cancelUnconfirmedJobId` 带分段任务 ID），长视频页会显示「重试取消当前段」按钮，再次调用本接口会针对该分段重试取消并返回 `segmentCancelRetried: true`。

### 7.1 人物替换 / 场景替换（Viggle Remake）

- 参考图槽复用首尾帧的 `ImageSlot` / `ImageBox`：点击选中后粘贴、拖入、上传/更换、放大、清除；人物替换固定 4 个槽、场景替换固定 2 个槽，读取旧草稿时补齐，空槽不参与编号也不提交；已填槽按已填顺序显示并提交为 `<Picture N>`。人物替换可放 1–4 张参考图，不要求成对或固定角色；AI 读图和提交都会检查至少有 1 张参考图。
- 根节点 `onPaste` / `onDrop` 优先当前选中槽，其次下一个空槽，槽满时最后一个槽；引导视频拖放和 `ImageBox` 拖放都会阻止冒泡，避免重复处理。
- 人物替换页使用「AI 读图生成」：在「目标与参考图映射」里写清每张参考图替换视频中的哪个人（不会按左/右或上传顺序猜），再调用 `POST /remake/prompt`（`idea`、`guide`、`refs[]`、`language`、`seconds`、`skillNotes`，其中 `skillNotes` 最多 4000 字）。Harness 先用当前 DSH 视觉模型做场景规划，识别视频主人物、把每张参考图映射到目标并标注参考角色（face / body / outfit / general）；再加载 `skills/person-swap` 中固定的基础 / 场景 skill 和用户补充经验；由模型自己写官方 MiniMax-H3 六段式正文；随后校验字段、标签、参考图角色、目标 / 保留主体和禁止项，失败时最多自动修复一次。模型不调用工具。生成正文固定为英文（`language` 只影响界面提示/错误消息语言）。不再提取或注入原目标的 `targetTraits`。需要支持图片输入的模型；参考图顺序对应 `<Picture 1>`…，场景替换当前仍用六段式模板。
- 钉帧由 API 的 `pins` 逐个参考图传递，API 可省略。官方 [Viggle Remake PROMPTING.md](https://huggingface.co/Viggle/Viggle-Remake/blob/main/PROMPTING.md) 说明：无 pin 时参考图只是外观参考，模型自行决定位置；有切镜或构图重要时应钉帧。因此人物替换通常不必钉帧，场景替换目标帧建议钉到来源帧；Tela 的 [`--pins`](https://github.com/sfumato-ai/tela/blob/main/docs/cli.md) 同样是可选项，当前提交校验尚未强制场景替换至少一个 pin。界面中人物替换钉帧在「帧锁定」折叠内，场景替换钉帧直接显示在目标帧下方。
- 结果区复用 `renderTaskPanel` / `JobRow`，提供与首尾帧相同的任务操作；人物替换任务按 `人物替换|换人|person-replacement-|person-swap-`、场景替换任务按 `场景替换|换场景|scene-replacement-|scene-change-` 名称前缀筛选，首尾帧仍按 `source` 归属片段。
- 人物替换页把正在执行或排队的任务与已完成/已失败的生成结果分开展示；清空草稿调用 `POST /jobs/clear`（`kind: 'remake'`），只隐藏已终态（完成/失败/已取消）的人物替换结果，正在执行或排队的任务保留。运行中或排队的任务可点「取消」立即中断并标记为「已取消」，再点「放弃」移除记录；已经生成的文件不会被删除。

---

## 8. 长视频（当前实现）

- 独立功能，不依赖首尾帧队列；表单存 `localStorage['studio-workbench.long.v1']`，字段包括 `mode`（`auto` 默认 / `manual`）、`plan`、`planMode`（`text` / `firstframe`）、手动 `segments` 等。切换模式不会删除另一模式的内容。
- 固定 harness：`longfilm-harness.js`；固定 skill：`skills/long-video/{plan.md,text-plan.md,first-frame-plan.md,base.md,segment.md}`。规划与逐段写作不给模型任何 tools。
- 规划阶段（AI 动态模式）：
  - `POST /long-video/plan { mode: 'text'|'firstframe', idea, first?, language? }`。`text` 不发送首帧；`firstframe` 必须发送已存在的图片首帧。使用当前 DSH 对话模型；不检查模型是否支持图片输入。
  - 规划模型自行决定 2–12 段和每段帧数。`frames` 必须为 `5 + 17n`，范围 5–362（24fps，362 帧约 15.08 秒）。输出 JSON `{ characters, setting, lighting, camera, audio, anchors, segments[] }`；每段包含 `frames/start/beat/end`，`anchors` 至少 3 个。校验失败最多自动修复一次；仍失败则接口报错。
  - 规划阶段不使用 `long` 提示词风格；提示词风格只在逐段写作阶段生效。
- 逐段写作（每段提交生成前执行）：
  - `runLongFilm` 在每段提交前调用 `writeLongVideoSegmentPrompt`。输入包括 `base.md`、`segment.md`、`plan` 全局设定与当前段、用户原始想法、固定 H3 规则（`promptOfficialRules` / `promptShotRules` / `promptDialogueRule` / `promptSpatialRelationshipRules`）以及当前 `long` 提示词风格。写入前会从风格 extra 中剔除标题含输出模式/输出格式/双语交付等标记的 Markdown 章节；只在这个长视频写作上下文中生效，不改用户风格文件。
  - 若当前段有实际首帧图（首帧模式第 1 段，或后续段的真实尾帧），发送图片；图片是权威起始状态。纯文字模式第 1 段不发送图，按计划写。计划段数和帧数不可改。
  - 输出 JSON：`start_observation` + `integrated_multimodal_description` + `overall_soundscape` + `non_diegetic_music`。harness 校验字段、`[Shot 1]`、后续 `[Shot N] At MM:SS.mmm` 时间戳、时间不超出片段时长、无 `片段N：` 标记、无 `<Picture N>/<Video N>/<Audio N>` 引用标签、以及计划锚点的连续性。锚点在三个 H3 字段合并检查：视觉锚点应落在 `integrated_multimodal_description`，声音锚点可落在 `overall_soundscape` 或 `non_diegetic_music`。有实际图片时，只把 `start_observation` 中确实出现的锚点当必须保留项；纯文字首段校验全部锚点。最多自动修复一次；仍失败则长视频失败，已完成片段保留。
  - 没有单次输出全篇长文的 6000 token 限制：规划每次 `maxTokens: 6000`，每段写作 `maxTokens: 6000`；一次调用只写计划或一个片段。写作会记录 `finish` 原因和 usage；JSON 解析失败时修复不会把坏输出原样回显，并降低修复温度。
- 模式与首段：
  - `firstframe`：规划时和逐段写作时都发送用户首帧；第 1 段使用该首帧。首帧缺失时前端按钮仍可点击并提示先上传；`/long-video/plan` 会返回 400；开始前也会阻止。
  - `text`：纯文字规划不读取首帧；动态开始时会强制清空传给服务器的第 1 段首帧，第 1 段写作没有图，按计划写。手动模式仍可在第 1 段使用已上传的首帧。
  - 长视频动态流程不检查模型视觉能力；模型不能读图时调用会失败，不降级为纯文字。
- 动态开始和后台执行：
  - `POST /long-film/start { shots[], name, lang, dynamic? }`。有 `dynamic: { plan, mode, idea, promptProfileId }` 时，服务端重新校验计划，把每段 `shot.frames` 设为计划帧数；`shots` 数量必须和计划一致。每段 `size` 仍需由前端给出。
  - `longFilm` 状态新增 `prompts`、`currentPrompt` 和布尔 `dynamic`；前端生成中显示阶段，完成后可展开「本轮实际提示词」。
  - 执行：动态首段首帧只在 `firstframe` 模式使用用户首帧；每段完成后保存并 `extractLastFrameFile` 取真实最后帧，作为下一段首帧，同时送入下一段提示词写作。全部完成后 `concatVideos` 合并。取帧/合并命令不变；取消改为即时生效（`POST /long-film/cancel` 立即取消当前分段上游任务、唤醒睡眠定时器并停止后续分段，已完成段落保留；若上游未确认当前分段已停止，界面如实提示当前段尚未确认停止并给出「重试取消当前段」按钮，点击后再次调用 `/long-film/cancel` 重试取消该分段）。
- 手动分镜保留原有从长文拆分/逐段编辑/首帧可选流程；UI 每段秒数输入限制 0.2–15（实际帧数按 `17n+5` 取整）。
- 旧 `POST /long-video/prompt` 单次长文端点已移除；自动模式通过 `/long-video/plan` 先规划，再在 `/long-film/start` 的运行过程里逐段写提示词。手动分镜只保留手动编辑、拆分和片段提示词生成。

---

## 9. 续拍、合并与播放

- `POST /extract-last-frame { path }`：抽真正最后一帧到 `input\尾帧-<时间>-<原名>.png`
- 视频库/已保存任务的「续首尾帧」「续参考图」：新建镜头放到对应队列**最上面**（有首帧或参考图 1），切页并滚到顶部
- `POST /concat { paths[] }`：只允许输出目录内的文件；按传入顺序合并；结果 `长视频-MMDD-HHmm.mp4`，先 copy 后 reencode；返回 `{ path, name, mode }`
- 统一播放器：所有播放都走 `/clip?path=...`（未保存临时结果用 `/preview?id=...`）；`/file`、`/open-presets` 已移除；播放器先用 `fetch` 把完整视频/音频取回为 Blob，再用浏览器原生 `<video controls>` / `<audio controls>` 播放，拖动和点击跳转不再依赖流式 Range 缓存状态。加载中、媒体错误和重试都在 `VideoModal` 中处理，切换播放项会重建播放器
- 视频库分页接口 `/outputs` 会附带 `probe` 与 `meta`（index 记录）

---

## 10. 超分

- 支持 `auto` / `http` / `cli` 三种模式：主引擎运行时 `auto` 直接走 HTTP `/v1/videos` 独立超分（省略 `model`/`prompt`，免停机）；引擎停止时走独立 `tela render` 进程。后端生成接口同样支持链式 `upscalerVersionId`/`upscalerSpec`（与潜空间二采互斥）。

```
tela render -i <源片> --upscaler <权重绝对路径>:x<倍率>:vae=<版本 VAE 路径> -o <输出> [--vram-budget ...]
```

- `POST /upscale` 接受 `{ sources, modelId?, scale?, modifiers?, mode?: 'auto'|'http'|'cli' }`；仅 `cli` 独占模式在主引擎运行时返回 409，遗留 `render` 进程存在时同样返回 409。`POST /upscale/clear` 清理已完成记录
- 模型和 VAE 来自「超分」功能当前版本；在超分功能的「修改配置」里选择。倍率必须一致（RelayVSR x2 配 Flash VAE x2 等）
- 提交前会校验版本；迁移未确认/缺文件会返回预检错误，不会先入队
- 输出 `<源名>_upscale<N>x.mp4`；界面源名过长会截到 28 字符；重名加 `_2`
- 失败/取消会删除半截输出；状态存 `<安装目录>\studio-upscale-run.json`，插件重载后可认出遗留进程
- 任务列表按创建时间倒序显示，新的在上；运行中、排队中、完成、失败和恢复的任务共用这一顺序

---

## 11. 错误对照表

| 现象 | 原因 | 处理 |
|---|---|---|
| `spawn ENOENT` | 找不到 tela.exe | 一键安装或在「引擎设置」选 exe，必要时 `POST /scan` |
| `MODEL_CONFIG_INVALID` | 功能版本缺文件、文件角色错误或迁移未确认 | 打开该功能「修改配置」，按返回的 `details` 修正/确认 |
| 看不到想选的模型文件 | 要扫描的目录没有添加，或文件不在对应角色子目录里 | 在模型配置顶部添加 ComfyUI 目录并点「重新扫描」，或直接在版本配置里粘贴路径、点「选择文件」 |
| 启动后长时间 `starting` | 首次加载权重 | 等 30–120 秒；看引擎日志 |
| 出片极慢 | 显存不足/模型太大 | 换 INT4，或设置显存/GPU 上限（重启生效） |
| 提交 409 | 引擎没启动/加载中，或任务运行中不能切换 | 客户端会自动 ensure；等当前任务结束后再切换；不要在有任务时改当前激活版本 |
| 缺文本编码器告警 | 当前版本未配置/不允许的文本编码器 | 在版本配置里选择 Qwen3-VL 32B 文件；小型编码器需要 Plato Key |
| 长视频提示「引擎还没启动」 | 首尾帧版本配置无效/未确认 | 打开首尾帧功能的「修改配置」；长视频复用当前 FL2VA 版本 |
| 长视频接缝卡顿 | 尾帧取错 | 确认使用 `-sseof -0.5 -vf reverse`（新代码）；旧成片需要重新生成 |
| 续首尾帧/续参考图没看到变化 | 新镜头在列表最上面，之前滚动在下方 | 新版本会自动滚到顶部；看顶部提示 |
| 提示词 AI 没读图 | 当前 DSH 模型不支持读图，或当时还没有图 | 检查接口返回 `note`/`images`；不支持就手写描述或换支持图片的模型 |
| 改文本编码器不生效 | 改的不是当前功能版本，或引擎正在任务中 | 保存正确版本；空闲时下次生成/启动会自动重启，任务中不能切换 |
| `local file paths are not allowed over HTTP for 'audio'` | Tela 0.5.22+ 把 multipart `audio` 字段当成音频素材 | 使用已修复的插件版本；视频任务应通过 `options` 传音频模式，不要传 `audio` 表单字段 |
| `video VAE decoder not found: ...\minimax_h3_video_vae_int8_convrot.safetensors` | 引擎没收到显式 `--video-vae-decode`，退回 Tela 自己的平铺模型目录 | 更新插件；视频版本需要有效的 `videoVae`，插件会把它同时传给编码器和解码器 |
| 图生图报 `video VAE encoder not found` | `imgedit` 版本没选视频 VAE（旧配置迁移遗留） | 非 Ideogram 图生图/重绘现已将 `videoVae` 设为必填，保存与提交前插件直接预检拦截提示；在对应模型版本里选 H3 视频 VAE（图片 VAE 不能替代）；Ideogram 4.6 不需要视频 VAE |
| 视频带参考或图生图/图片编辑带参考图报 `cannot upgrade shared ledger gate` | Tela 0.6.1 `serve` 上游缺陷：`POST /v1/videos` 带 `job.refs` 或 `POST /v1/images/edits` 带参考图（multipart `image`、JSON `image`/`images`/`refs` 也会进入 `refs`）时，在 `ref_grant.back` 共享门内读参考素材并触发 `require_host_memory`（`Ledger::refresh`）独占门 | 已在 v0.6.1 源码与实机复现确认，与 LoRA/强度/插件参数无关，释放显存或重启重试无效；插件会显示准确原因并把任务如实记为 `failed`（不误标已取消）。**上游 PR #595 已在 v0.6.2 / v0.6.3 修复，升级 Tela 到 0.6.2+ 即可根治**。仅在停留在 0.6.1 时：视频可改用 `first`（`first_frame`）首帧参数或用官方 `tela render` CLI 绕过（均不进 `job.refs`）；图生图的参考图在 0.6.1 `serve` HTTP 下无等价绕过参数（`first_frame` 不适用），只能升级引擎，或临时改用无参考文生图 / 仅 `canvas` 的底图重绘 |

---

## 12. 已知限制（0.6.1 基线）

- 插件已完整落地 `v0.6.1` 基线适配清单（详见 `docs/MODEL_ADAPTATION_GAPS.md`）：含 HTTP 链式/独立超分与修饰符、潜空间 5 模式（含 TaoMate-RefVSR 2K）、ControlNet-Union / RefMod（含在线烘焙） / Dials、视频局部重绘 / `dub` / `forced:START-END` / `extend`、原生 `windowed` / `shots` 长视频、`remix` / 实时预览帧 / SSE、HF 缓存扫描、远程 URL 模型槽、泛化文件头变体识别，以及全局 `extraArgs` × 版本 preset 全量冲突矩阵
- `/v1/videos` 不接受本地路径，素材必须上传（multipart 或带修饰符的 JSON `data:` URI 对象）；**0.6.1 上游缺陷（0.6.2+ 已修复，见 PR #595）**：`POST /v1/videos` 携带图片 `job.refs` 或 `POST /v1/images/edits` 携带参考图（含 multipart `image`）会触发 `cannot upgrade shared ledger gate`（影响 Ref2VA、FL2VA 可选图片参考与图生图/图片编辑参考图；首帧 `first_frame` 与仅 `canvas` 重绘不受影响）
- 视频取消（按 0.6.1 规则）：`DELETE /v1/videos/{id}` 支持 `queued` 和 `in_progress`（返回 200 后上游 `GET` 为 404，插件本地与历史记为 `cancelled`）；上游返回 409 时不伪标已取消；同步图片 `/v1/images/*` 无 `DELETE` 取消端点，不能中途即时取消
- serve 模式成片在引擎临时目录，有 `expires_at`（约 70 分钟），不会自动落盘
- 参考图与首尾帧功能各自使用自己的当前版本；旧“按预设名称判断管线”的提示条已移除，功能摘要会显示引擎当前是否使用同一配置
- 长视频 `concat`（尾帧拼接）仅支持 FL2VA；原生 `windowed` 与 `shots` 模式支持 FL2VA 与 Ref2VA
- 音频锁定：`POST /v1/videos` 支持 `forced:START-END` 局部时间窗锁音与 `dub` 无损重配音（独立音频仍通过 `audios`/`ref` 上传，不在 `audio` 字符串中填文件路径）
- 超分可配置 RelayVSR 或 SeedVR2；模型和 VAE 的倍率必须匹配

---

## 13. 验证清单（改完配置后按序做）

1. `GET /api/studio-workbench/model-config?page=fl` → 当前版本 `validation.ok === true`（迁移后需先用 `confirmMigration` 保存）
2. `GET /api/studio-workbench/state` → `modelPages.fl` 有版本列表和当前版本；`engine.session` 记录当前版本和指纹
3. 空闲时直接提交最小任务（`size=320x576`、`frames=5`、无图片）→ 客户端先 `/engine/ensure`，任务完成后等 `engine.status === 'ready'`
4. `POST /save` → 文件出现在 `output`，视频库 `/outputs` 能看到
5. 视频库点「续首尾帧」→ 首尾帧功能最上面出现带首帧的新镜头
6. 长视频默认 AI 动态模式走一遍：写整体想法 → 纯文字或根据首帧规划 → 检查计划 → 开始生成 → 展开实际提示词并确认合并成片；再切到手动分镜，「写或粘贴 2 段长文 → 拆分 → 生成 → 合并成 `长视频-*`」
7. 有任务运行中尝试切换功能版本/删除 → 返回 409，任务不受影响
8. `POST /engine/stop` → 显存释放

## 14. 本地测试与发布

- 自动化测试：`npm test` 运行 `package.json` `scripts.test` 中的全部 `node:test` 单测与集成测试（覆盖长视频规划/原生窗口化、模型配方、引擎设置与 `extraArgs` 冲突矩阵、HF/URL/文件头变体识别、LoRA/推理/参考/Ideogram/超分/生态/视频编辑规则、任务取消与客户端打包校验）。
- 任何代码改动后至少运行 `node --check index.js client.js longfilm-harness.js` 和 `npm test`；发布前用 `npm pack --dry-run` 确认 `files` 包含 `longfilm-harness.js`、`skills/long-video` 和 `docs`。
- 发布流程：更新 `package.json` 版本、`CHANGELOG.md` 和 README 的 Latest release / Release 安装包链接；提交并打 tag（例如 `Release v1.5.0` / `v1.5.0`）；推送到 GitHub；`npm publish`；`npm pack` 生成 tarball，再用 `gh release create <tag> dsh-creative-studio-<version>.tgz --title "vX.Y.Z — dsh-creative-studio" --notes-file <notes> --verify-tag --latest` 创建 GitHub Release。发布说明必须列出破坏性变更和删除的 API。
