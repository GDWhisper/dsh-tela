# Tela 工作台

把本地 [tela](https://github.com/sfumato-ai/tela)（MiniMax-H3 的 C++/CUDA 推理引擎）接进 DSH 的面板：
安装与配置引擎、生成首尾帧 / 参考图 / 长视频 / 换人 / 换场景 / 超分，管理成片与提示词。

面向人的安装步骤见 `INSTALL.md`，面向 AI 的配置与排错见 `AGENT.md`。本文档描述**实现与当前行为**。

## 界面入口与右侧边栏

- **左侧边栏图标**：注册在 `sidebar.panellist`，`label` 固定为 `Tela`，点击后在主区域显示完整面板
- **对话顶部按钮**：注册在 `conversation.session.header.utilities`，点击后调用 `ctx.sidebarRight.openTab('tela-workbench')`，在右侧边栏打开同一个工作台，方便一边看对话一边生成
- **右侧边栏页签**：通过 `ctx.sidebarRightTabs.register({ id: 'dsh-tela-workbench/workbench', kind: 'tela-workbench', title, guide, keepMounted: true })` 注册类型，正文注册在 `sidebar.right.pane.tab`（key 必须等于定义 `id`）
- 客户端插件需声明注入 `['slots', 'sidebarRight', 'sidebarRightTabs']`；缺少 `sidebarRightTabs` 会导致页签类型和正文都不注册，缺少 `sidebarRight` 会导致顶部按钮打不开
- 右侧引导页卡片使用当前 API 的 `guide` 结构：`{ order, title(), description() }`
- npm 包名和客户端模块 ID 为 `dsh-tela`；旧数据/内部标识（面板 ID、右侧页签 ID、API 路由、配置文件和草稿 key）仍为 `dsh-tela-workbench`，界面显示名统一为「Tela 工作台」
- **中英文切换**：顶栏最左侧按钮在 `English` / `中文` 间切换，只切换插件面板自身的界面语言，不修改 DSH 的语言设置；选择保存在 `localStorage['tela-workbench.lang.v1']`。界面所有文案通过内嵌的 `EN_DICT`（836 条原文翻译 + 人工修正）与动态消息规则翻译，英文模式下文档/弹窗随之切换。左侧边栏名称固定为 `Tela`
- **默认文件名跟随界面语言**：英文界面新任务使用 `first-last-frame-` / `reference-` / `person-swap-` / `scene-change-` / `long-video-` / `last-frame-` 前缀；中文界面仍用 `首尾帧-` / `参考图-` / `换人-` / `换场景-` / `长视频-` / `尾帧-`。任务列表和长视频识别同时兼容两种前缀

## 它做什么

- **安装与发现**：用户选一个安装目录后，插件下载 tela 最新版 zip（缓存在安装目录旁边的 `tela-install`）、解压，并自动安装 `ffmpeg.exe` / `ffprobe.exe` 到 `<安装目录>\bin`。也支持手动选择已有 `tela.exe`
- **环境自检**：运行 `tela doctor --json` 检查模型、VAE、文本编码器，结果在界面显示并提供修复提示
- **启动 / 停止 / 接管**：拉起 `tela serve`，DSH 重启后若端口上已有健康引擎则接管；停止时必要时按端口查 PID 后结束
- **路径与缓存**：
  - 模型目录默认 `<tela 安装目录>\model`；未检测到 tela 时显示「未设置」
  - 输出 / 输入 / 日志 / 索引放在 `<tela 安装目录>\output`、`input`、`tela-workbench.log`、`library.json`
  - 缓存目录 `<tela 安装目录>\cache`，spill 在 `<tela 安装目录>\cache\spill`；启动 tela 时传入 `TELA_CACHE` / `TELA_SPILL_DIR`
  - 自动创建 `model\vae`、`model\text_encoders`、`model\upscale_models`
- **两条主生成管线**：
  - 首尾帧（FL2VA）：纯文字 / 仅首帧 / 仅尾帧 / 首尾都给
  - 参考图（Ref2VA）：最多 9 个参考图/视频 + 4 个参考音频
- **长视频**：独立页面管理片段列表，支持「整体想法 → AI 写分段长文 → 拆分到片段 → 自动串行生成 → 自动合并」
- **换人 / 换场景（Viggle Remake）**：引导视频 + 参考帧/底图/提示词，带 ffmpeg 小工具（帧率、裁剪、转码、帧数、normalize）
- **超分**：独立 `tela render` 进程，源文件来自视频库；模型从 `model\upscale_models` 或配置的 ComfyUI 目录扫描，VAE 只从 `model\vae` 取
- **视频库**：统一播放器（原生 `<video controls>`，视频走 `/clip` Range）、打开文件夹、单条/批量删除、分页
- **续拍与合并**：视频库/已保存任务可「续首尾帧」「续参考图」；勾选多条可「合并所选」并调整顺序（先 `-c copy`，失败自动重编码）
- **提示词工具**：FL2VA 三段式 / Ref2VA 六段式；「转 H3 格式」整理文本；「AI 扩写」根据当前 DSH 模型能力读取图片
- **长视频提示词**：`/long-video/prompt` 一次把整体想法写成 `片段1：`、`片段2：` … 的标准三段式长文；台词保留用户原文语言，不翻译
- **实时状态**：SSE 一条长连接推送引擎、任务、超分、长视频进度；页面只在需要时读取完整 `/state`
- **顶栏**：说明文档 / 致谢弹窗、刷新（软刷新数据，不跳转）、清空草稿（只清表单，不动配置与文件）

## 它不做什么

- 不自己调度 GPU：`tela serve` 已把渲染串行化
- 不解析引擎的渲染日志进度：读取 HTTP 的 `progress` 字段
- 不自动下载模型（下载地址在安装文档和说明弹窗里）
- 不实现参考图模式的自动长视频：长视频目前只使用首尾帧（FL2VA）管线
- 不终止正在渲染的 tela 任务：长视频停止会等当前段完成后停止

## 默认路径与环境变量

| 项 | 默认值 | 覆盖方式 |
|---|---|---|
| 引擎二进制 | `<tela 安装目录>\bin\tela.exe`（用户保存的配置优先） | `TELA_WORKBENCH_EXE` |
| 模型目录 | `<tela 安装目录>\model` | 设置里的 `modelsDir` 或 `TELA_WORKBENCH_MODELS` |
| ComfyUI 模型目录 | 未设置时自动探测 `~/ComfyUI/models` | 设置里的 `comfyDir` 或 `COMFYUI_MODELS` |
| 文本编码器 | 自动在模型目录/ComfyUI 中查找，或手填 | 设置里的 `textEncoder` / `TELA_WORKBENCH_TEXT_ENCODER` |
| 输出 / 输入 | `<tela 安装目录>\output` / `input` | `TELA_WORKBENCH_OUTPUT` / `INPUT` |
| 缓存 | `<tela 安装目录>\cache` | `TELA_WORKBENCH_CACHE` / `TELA_CACHE` |
| spill | `<tela 安装目录>\cache\spill` | `TELA_WORKBENCH_SPILL` / `TELA_SPILL_DIR` |
| 端口 | `8765` | `TELA_WORKBENCH_PORT` |
| 成片索引 | `<tela 安装目录>\library.json` | `TELA_WORKBENCH_INDEX` |
| 诊断日志 | `<tela 安装目录>\tela-workbench.log` | `TELA_WORKBENCH_LOG` |
| 闲置策略 | 10 分钟 free / 60 分钟停止 | `TELA_WORKBENCH_IDLE_FREE_MIN` / `_STOP_MIN` |
| ffmpeg / ffprobe | `<tela 安装目录>\bin\x` | `TELA_FFMPEG` / `TELA_FFPROBE` |

未检测到 tela 时，工作目录暂存在 DSH profile 下的 `tela-workbench`，模型目录显示「未设置」，不会在 C 盘创建 `~/.tela/models`。

### Profile 配置

`%DSH_PROFILE_DIR%\tela-workbench.json` 保存：`exe`、`modelsDir`、`comfyDir`、`textEncoder`、`preset`、`upscaleModel`、`vramBudget`、`gpuLimit`、`autoSave`、`installDir` 等。

文本编码器是一个全局配置：路径设置弹窗和「配置模型」弹窗读写同一项，保存后自动重新扫描检测；启动引擎时若文件存在会传 `--text-encoder`。

## 固定模型配置（预设）

tela 的预设是 `presets\*.txt`（`key=value`，`#` 注释）。插件为四个功能维护固定文件：

- `<tela 安装目录>\presets\dsh-fl2va.txt` — 首尾帧 / 长视频
- `dsh-ref2va.txt` — 参考图
- `dsh-viggle-swap.txt` — 换人
- `dsh-viggle-edit.txt` — 换场景

只有位于当前 tela 预设目录或 profile 旧预设目录里的路径才会被解析使用。界面「配置模型」弹窗可改主模型、LoRA、采样器、CFG、knots、spark；换人/换场景固定官方参数；弹窗底部还提供全局文本编码器输入。

## 启动命令

```
tela serve --preset <当前预设> --quant text=auto --quant vae-video-dec=int8 --listen 127.0.0.1:8765
           [--text-encoder <路径，文件存在时>] [--vram-budget <x>gb] [--gpu-limit <n>%]
```

子进程环境包括 `TELA_MODELS`、`COMFYUI_MODELS`（填了 ComfyUI 目录时）、`TELA_CACHE`、`TELA_SPILL_DIR`；`PATH` 前插入 tela 的 `bin` 目录，确保 tela 能找到 ffmpeg/ffprobe。**不传 `--quant dit=`**，由 tela 按 checkpoint 自动判断精度。

## 长视频实现

- 前端状态存在 `localStorage['tela-workbench.long.v1']`：名称、第 1 段首帧、整体想法、分段长文、片段列表（提示词 + 每段时长）、画面比例/清晰度/音频
- 每段使用 FL2VA 标准三段式提示词；界面显示片段数量 2–12、每段时长 0.2–60 秒（建议 5–15 秒），实际帧数按 `17n+5` 取整
- `POST /long-video/prompt`：纯文字生成分段长文（可附第 1 段首帧图片）；模型返回 `片段1：` / `片段2：` … 标记；前端拆分后填入片段框
- 开始生成前要求：至少 2 段、每段有提示词、引擎使用 FL2VA 预设
- 后台任务 `longFilm` 串行执行：
  1. 第 1 段用用户首帧（可选）；之后每段用上一段最后一帧作为首帧
  2. 尾帧提取用 `ffmpeg -sseof -0.5 -i 源 -vf reverse -frames:v 1`，保证取到真正的最后一帧（避免接缝处回跳、卡顿）；失败时回退旧方法
  3. 每段完成后由长视频流程保存（避免与自动保存重复），再提交下一段
  4. 全部完成后用 `concatVideos` 合并：先 `-f concat -c copy`，失败回退 `libx264 crf16 + aac`
  5. 输出命名为 `<名称>` 或 `长视频-MMDD-HHmm`，分段为 `<名称>-01` 等；合并结果在 index 中标记 `source: 'long-video'`
- 支持 `POST /long-film/cancel`：当前段跑完后停止，已完成段落保留；状态在 `/state` 和 SSE 的 `longFilm` 字段中
- 长视频页第 4 区只显示正在生成的状态与**最新一条**已完成长视频

## 视频库、续拍与合并

- 视频库列出输出目录的 mp4，支持播放、文件夹定位、删除、分页、勾选
- 「续首尾帧」「续参考图」：调用 `POST /extract-last-frame` 抽真正最后一帧到 `input`，在首尾帧/参考图页**列表最上面**新建镜头（首帧或参考图 1 填入该帧），并滚动到顶部
- 「合并所选」：弹窗可上移/下移/移除，按顺序调用 `POST /concat`；仅允许输出目录内文件；结果文件名 `长视频-MMDD-HHmm` 并写入索引
- 统一播放器：所有页面共用 `VideoModal`；播放统一走 `/clip?path=<完整路径>`（未保存临时结果用 `/preview?id=`），`/file` 路由已移除

## 超分

- 独立 `tela render -i <源> --upscaler <权重绝对路径>:x2[:vae=<VAE路径>] -o <输出>` 进程，不在 `tela serve` 内
- 提交前要求主引擎停止，已有遗留 render 进程时返回 409
- 模型扫描：`TELA_WORKBENCH_UPSCALERS`、`<模型目录>\upscale_models`、ComfyUI 的 `upscale_models` / `diffusion_models\seedvr2`；目前只启用 RelayVSR 2x
- VAE 只从 `<模型目录>\vae\relayvsr_flash_vae_x2_fp32.safetensors` 取（平铺）
- 输出命名：`<源文件名>_upscale<N>x.mp4`，重名加 `_2`；界面源名过长会截断到 28 字符
- 超分结果自动进入视频库；启动/取消/失败状态写入 `<安装目录>\tela-upscale-run.json`，插件重载后可识别遗留进程

## 提示词

- `/prompt`：`mode=expand` 扩写 / `mode=format` 整理成标准格式；`pipeline=fl2va` 用三段式，`ref2va` 用六段式；当前 DSH 模型能读图时附上参考图/首尾帧图片，否则在 `note` 里说明「只用了文字」
- `/long-video/prompt`：只做长视频分段长文；可附第 1 段首帧图片；输出 `片段1：` 等标记；要求台词保留用户原文语言，描写用英文；段数与每段时长以页面字段为准
- FL2VA 三段式：
  - `integrated_multimodal_description: [Shot 1] ...` 下接 2~3 个时间节奏段
  - `overall_soundscape:`、`non_diegetic_music: N/A`
- Ref2VA 六段式：`subject_definitions` / `summary` / `retention_analysis` / `detailed_description` / `overall_soundscape` / `non_diegetic_music`

## 面板 API（前缀 `/api/tela-workbench`）

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/state` | 全量快照：引擎、任务、成片（带 probe/meta）、预设、日志、遥测、`longFilm` |
| GET | `/events` | SSE 长连接，推送引擎/任务/超分/长视频进度 |
| GET | `/settings` / POST `/settings` | 读取或保存路径设置（`exe`、`modelsDir`、`comfyDir`、`textEncoder`、`upscaleModel`） |
| GET | `/preset-config` / POST `/preset-save` | 读取/保存固定模型配置文件 |
| POST | `/scan` | 重新发现 tela 并跑 doctor |
| POST | `/engine/start`、`/engine/stop`、`/free` | 启动/停止/释放显存 |
| GET | `/update` | 只读检查 tela 是否有新版本 |
| POST | `/switch` | 切换预设并重启引擎 |
| POST | `/install-tela`、`/install-tela/cancel` | 一键安装 tela（需传 `dir`）及取消 |
| POST | `/install-ffmpeg`、`/install-ffmpeg/cancel` | 自动安装 ffmpeg/ffprobe 及取消 |
| POST | `/resources` | 显存 / GPU 上限 |
| POST | `/autosave` | 自动保存开关 |
| POST | `/jobs`、GET `/job`、POST `/save`、`/discard` | 任务提交、查询、保存、放弃 |
| GET | `/outputs` | 成片分页（带 probe、meta） |
| POST | `/delete-file`、`/delete-files`、`/reveal` | 删除成片、在资源管理器中定位 |
| POST | `/upload` | 上传图片/视频/音频到输入目录 |
| GET | `/image`、`/clip`、`/preview` | 读图片、流式播放本地视频（Range）、临时预览 |
| GET | `/frame-count`、`/audio-meta` | 真实帧数、参考音频时长 |
| POST | `/extract-frame`、`/extract-last-frame` | 按帧号抽底图、抽最后一帧（续拍用） |
| POST | `/video-tool` | ffmpeg 工具：`fps \| trim \| transcode \| frames \| normalize` |
| POST | `/concat` | 合并输出目录内的视频（copy → reencode） |
| GET | `/upscalers`、POST `/upscale`、`/upscale/cancel` | 超分模型探测、提交、取消 |
| POST | `/prompt` | 提示词扩写/格式化 |
| POST | `/long-video/prompt` | 把整体想法写成带 `片段N：` 标记的标准提示词长文 |
| POST | `/long-film/start`、`/long-film/cancel` | 开始/请求停止长视频生成（`{ shots, name }`） |
| POST | `/check-paths` | 清理浏览器草稿中已不存在的文件引用 |
| POST | `/diag` | 客户端把错误写进 Host 日志 |

## 已知限制

- tela 0.5.20：`/v1/videos` 不接受本地路径，图片/视频/音频必须 multipart 上传
- `DELETE /v1/videos/{id}` 只支持 `queued/completed/failed`，**in_progress 无法取消**；长视频「停止」会在当前段完成后停止
- 已移除 `/file`、`/open-presets` 等旧路由
- 「AI 扩写/根据首帧写长文」是否能读图取决于当前 DSH 模型是否支持图片输入；不支持时会显示「只用了文字」
- 长视频只支持 FL2VA（首尾帧）预设；要使用参考图流程，请手动逐段「续参考图」+ 合并
- 替换模型文件或文本编码器后需要重新扫描并重启引擎才生效
