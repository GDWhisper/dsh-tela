# 给 AI 的配置与排错手册（Tela 工作台）

读者是**代替用户操作的智能体**。这里只写可验证的事实、命令和判定标准。
面向人的步骤见 `INSTALL.md`；面板接口与实现见 `DETAIL.md`。

界面显示名是 **Tela 工作台**；npm 包名和客户端模块 ID 为 `dsh-tela`。面板 ID、右侧页签 ID、API 路由、profile 配置文件名和草稿 localStorage key 仍沿用 `dsh-tela-workbench`；这些内部标识不要改，否则会丢 profile 配置或草稿数据。

---

## 1. 这个插件做什么

把本地 `tela`（MiniMax-H3 的 C++/CUDA 推理引擎）接进 DSH：
安装/探测引擎、配置路径和文本编码器、启动引擎、提交首尾帧 / 参考图 / 长视频 / 换人 / 换场景 / 超分任务、保存成片、管理视频库。

界面入口：左侧边栏「Tela」图标打开主面板；对话顶部「Tela 工作台」按钮通过 `sidebarRight.openTab('tela-workbench')` 在右侧边栏打开同一个工作台。右侧页签类型注册依赖客户端插件注入 `sidebarRightTabs` 与 `sidebarRight`（详见 `DETAIL.md` 的「界面入口与右侧边栏」）。

界面支持中英文切换：顶栏最左侧按钮在 `English` / `中文` 间切换，只影响插件面板，不修改 DSH 的语言设置（不要调用 `locale.setLocale`）；左侧边栏名称固定为 `Tela`。语言选择存 `localStorage['tela-workbench.lang.v1']`，英文文案字典内嵌在 `client.js` 的 `EN_DICT`；宿主返回的中文错误/状态也会经过同一套翻译（精确匹配 + 动态规则 + 片段回退），文件名和路径受保护不改写。

英文界面下新建任务的默认文件名用英文前缀（`first-last-frame-`、`reference-`、`person-swap-`、`scene-change-`、`long-video-`、`last-frame-`），中文界面保持中文前缀；按名称分组/识别任务时兼容两种前缀。相关请求会把当前 `lang` 或默认 `name` 传给宿主，宿主生成中间帧/合并文件时也按该语言命名。

**已经可以自动完成**：下载安装 tela、自动安装 ffmpeg/ffprobe、下载缓存目录、抽尾帧、合并视频。
**仍需用户手动**：下载模型权重（提供链接）、放 VAE。

对用户的副作用（必须先征得同意）：
- 启动引擎会占用显存与 10–20 GB 内存，并使 GPU 满载数分钟
- 一键安装会下载并写入所选安装目录（约 500 MB 压缩包，解压后约 1.5 GB；ffmpeg 约 35 MB 压缩包）
- 写 profile 配置 `%DSH_PROFILE_DIR%\tela-workbench.json`
- 删除成片会真的删磁盘文件
- 长视频会串行提交多个生成任务，可能运行很久

---

## 2. 环境事实

以用户选的 **`<tela 安装目录>`** 为基准（默认示例 `D:\Tela`）：

| 项 | 值 |
|---|---|
| 插件配置 | `%DSH_PROFILE_DIR%\tela-workbench.json` |
| 引擎二进制 | `<安装目录>\bin\tela.exe`（`TELA_WORKBENCH_EXE` 覆盖） |
| 模型目录 | `<安装目录>\model`（未检测到 tela 时显示「未设置」，不自动建 C 盘目录） |
| 输出 / 输入 | `<安装目录>\output` / `<安装目录>\input` |
| 缓存 | `<安装目录>\cache`；spill 为 `<安装目录>\cache\spill` |
| 日志 / 索引 | `<安装目录>\tela-workbench.log` / `library.json` |
| 预设 | `<安装目录>\presets\dsh-{fl2va,ref2va,viggle-swap,viggle-edit}.txt` |
| ffmpeg / ffprobe | `<安装目录>\bin\ffmpeg.exe` / `ffprobe.exe` |
| 服务端口 | `127.0.0.1:8765`（`TELA_WORKBENCH_PORT` 覆盖） |
| 面板 API 前缀 | `/api/tela-workbench` |

子进程环境由插件注入：`TELA_MODELS=<模型目录>`、有 ComfyUI 目录时 `COMFYUI_MODELS=<comfyDir>`、`TELA_CACHE=<缓存目录>`、`TELA_SPILL_DIR=<spill 目录>`，并把 `<安装目录>\bin` 放到 `PATH` 前面（tela 0.5.20 在 Windows 上只从 PATH 找 ffmpeg/ffprobe）。

没有 tela 时工作目录回退到 profile 下的 `tela-workbench`；检测到 tela 后自动切到安装目录。

---

## 3. 检测流程

### 3.1 找 tela

顺序：profile 配置里的 `exe` → 环境变量 `TELA_WORKBENCH_EXE` → `where tela`（PATH） → 常见目录（`<安装目录>\bin`、`D:\tela\bin`、`%LOCALAPPDATA%\tela\bin`、`~\tela\bin` 等）。
对候选跑 `tela --version`，第一个成功的选中并写回配置；`POST /scan` 可手动触发。

### 3.2 doctor

检测会跑带插件环境的 `tela doctor --json`（以及裸环境用于对比）。关键判定：

- `ok=false` 且 `missing_components` 非空 → 缺组件，按名字补
- `vaes` 为空但文件在 → VAE 放在子文件夹里了（不递归，必须平铺到 `model\vae\`）
- 文本编码器缺失但插件会传显式 `--text-encoder`（文件存在）→ 不算问题
- 版本低于 0.5.20 → 参数可能对不上，先升级

### 3.3 验证服务

- `GET /api/tela-workbench/settings` 看 `settings` 与 `effective`
- `GET /api/tela-workbench/state` 看 `engine.status`、`engine.detected`、`longFilm`
- `POST /api/tela-workbench/engine/start` 后等 `engine.status === "ready"`

---

## 4. 模型清单（精确文件名）

主模型放 `<模型目录>\diffusion_models\`，文本编码器放 `text_encoders\`，VAE 放 `vae\`，LoRA 放 `loras\`。**文件名不能改**。

### 主模型

| 用途 | 文件 | 大小 | 来源 |
|---|---|---|---|
| 首尾帧 INT8 | `minimax_h3_fl2va_pruned_int8_convrot.safetensors` | 21 GB | `Comfy-Org/MiniMax-H3` → `diffusion_models/` |
| 参考图 INT8 | `Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors` | 21 GB | `WarmBloodAban/Minimax-h3_Singularity` |
| 首尾帧 INT4 | `minimax-h3-fl2va-int4.safetensors` | 11.78 GB | `sfumato-ai/MiniMax-H3-INT4` → `dit/` |
| 参考图 INT4 | `minimax-h3-ref2va-int4.safetensors` | 11.77 GB | `sfumato-ai/MiniMax-H3-INT4` → `dit/` |

### 文本编码器

| 配套 | 文件 | 大小 | 来源 |
|---|---|---|---|
| INT8 主模型 | `qwen3vl_32b_minimax_h3_int8_convrot.safetensors` | 27.14 GB | `Comfy-Org/MiniMax-H3` → `text_encoders/` |
| INT4 主模型 | `qwen3vl_32b_minimax_h3_int4.safetensors` | 14.73 GB | `sfumato-ai/MiniMax-H3-INT4` → `text_encoders/` |

标准布局下 tela 会自动挑选；也可以在「路径设置」或「配置模型」弹窗里手动指定文本编码器（全局配置 `textEncoder`）。

### VAE（必须平铺）

| 用途 | 文件 | 来源 |
|---|---|---|
| 视频 | `minimax_h3_video_vae_int8_convrot.safetensors` | `Comfy-Org/MiniMax-H3` → `vae/` |
| 音频 | `minimax_h3_audio_vae_fp32.safetensors` | 同上 |
| 图像（静帧才需要） | `ostris_h3_image_vae_fp16.safetensors` | `ostris/ostris_h3_image_vae` |

### 超分权重（RelayVSR 2x）

- 模型权重放 `<模型目录>\upscale_models\`，或留在 ComfyUI 的 `models\upscale_models\` / `models\diffusion_models\seedvr2\`（插件会扫描）
- VAE **只能**从 `<模型目录>\vae\relayvsr_flash_vae_x2_fp32.safetensors` 取（平铺）；找不到提交返回 400，不会去 ComfyUI 的 vae 目录找
- RelayVSR 的倍率写在 checkpoint 里：2x 权重只能配 2x VAE

### 加速 LoRA（可选）

| 管线 | 文件 | 来源 |
|---|---|---|
| 首尾帧 6 步 | `pika_h3_flex_fl2va_v1_bf16.safetensors` | `Comfy-Org/MiniMax-H3` → `loras/` |
| 参考图 6 步 | `pika_h3_flex_ref2va_v1_bf16.safetensors` | 同上 |
| 首尾帧 comfy 版 | `pika_h3_flex_fl2va_comfy_bf16.safetensors` | `Pika-Labs/Pika-H3-Flex` 的 `comfy/loras/` |
| 参考图 comfy 版 | `pika_h3_flex_ref2va_comfy_bf16.safetensors` | 同上 |

预设里写的名字必须和磁盘文件名一致。不加 LoRA 是 25 步原版，质量最好但慢 3–4 倍。

---

## 5. 放置规则（实测结论，别猜）

**VAE 只在 `<模型目录>\vae\*.safetensors` 这一层被发现，不递归子目录。**

| 结构 | doctor 结果 |
|---|---|
| `vae/minimax_video/*.safetensors`（嵌套一层） | `vae=0`，缺 VAE |
| `vae/*.safetensors`（平铺） | 正常 |

复用 ComfyUI 的 VAE 时复制到 `<模型目录>\vae\` 平铺即可，不用硬链接/软链接。主模型、LoRA、文本编码器、超分模型没有这个限制，可以嵌套。

---

## 6. 预设与文本编码器

### 预设格式

`presets\*.txt`，每行 `key=value`，`#` 开头是注释。例：

```
# name: 首尾帧（dsh 工作台）
checkpoint=<文件名或绝对路径>
lora=<文件名或绝对路径>:<强度>:fold
sampler=euler
cfg=1.0
knots=1.0,0.972973,0.923077,0.8,0.571429,0.333333,0.0
spark=on
```

插件为四个功能维护固定文件：`dsh-fl2va.txt`、`dsh-ref2va.txt`、`dsh-viggle-swap.txt`、`dsh-viggle-edit.txt`，保存在当前 tela 的 `presets` 目录（或 profile 旧预设目录）。旧安装路径留下的预设文件不会被解析使用。界面「配置模型」弹窗保存这些文件；底部的「文本编码器」保存到全局配置。

### 文本编码器联动

- 配置项：profile 配置里的 `textEncoder`
- 入口：「路径设置」和「配置模型」弹窗底部，读写同一个值
- 保存后：`POST /settings` 写入配置 → `refreshPaths()` → `detectTela()` 重新扫描
- 启动引擎时若 `paths.text` 存在则传 `--text-encoder <路径>`
- 留空表示自动查找（模型目录的 `text_encoders` 与配置的 ComfyUI 目录）
- 改完要**重启引擎**才生效

---

## 7. 提交参数

`POST /api/tela-workbench/jobs`

| 字段 | 说明 |
|---|---|
| `prompt` | 提示词。FL2VA 三段式 / Ref2VA 六段式 |
| `first` / `last` | 首帧 / 尾帧图片的本地绝对路径（插件 multipart 上传） |
| `refs` | 参考素材数组，最多 9 个；图片或视频，逐个 multipart `ref` 上传 |
| `audios` | 参考音频数组（wav/mp3/flac/ogg/m4a）；有音频时强制 `audio=generate` |
| `size` | 宽x高，或面板算出的 `WxH` / `0.92mp` |
| `frames` | 必须是 `17n+5`：5、22、39、…、124≈5s、362≈15s（24 fps） |
| `audio` | `generate` / `forced` / `none` |
| `seed` | 空或 `-1` → 插件抽一个具体种子并记录；其它值原样提交 |
| `name` | 保存文件名；非法字符替换，重名自动加 `_2` |
| `source` | 面板用来把任务归属到某个镜头/片段的 id |

`POST /long-film/start` 额外接收 `shots[]`（每项含 `prompt`、`first`、`last`、`size`、`frames`、`seed`、`audio`、`source`）和可选 `name`（长视频/分段文件名前缀）。

---

## 8. 长视频（当前实现）

- 独立页面，不依赖首尾帧队列；表单存 `localStorage['tela-workbench.long.v1']`
- 片段 2–12 个，每段 0.2–60 秒（建议 5–15 秒）；帧数按 `17n+5`
- 提示词生成：
  - `POST /long-video/prompt { idea, durations[], first? }`
  - 纯文字生成带 `片段1：` / `片段2：` 标记的标准三段式长文；`first` 存在且当前 DSH 模型支持读图时会附上第 1 段首帧
  - 规则：段数和每段时长以页面字段为准，忽略整体想法中写的不同段数/总时长；**台词保留用户原文语言，不翻译**（描写用英文）
  - 前端 `parseLongSegments` 兼容 `片段1：`、`片段 1`、`第1段`、markdown 标题、`**片段 1：**` 等写法
- 后台执行：
  - 第 1 段使用镜头首帧（可选）；后续段首帧为上一段真实最后一帧
  - 尾帧提取：`ffmpeg -y -sseof -0.5 -i 源 -vf reverse -frames:v 1 <png>`；失败回退 `-sseof -0.12`
  - **不要用 `-sseof -0.12` 作为首选**：24fps 下它通常取到倒数第 2 帧，接缝会回跳、卡顿
  - 每段完成后由长视频流程自行保存，避免与自动保存重复；全部完成后合并
  - 合并：先 `ffmpeg -f concat -safe 0 -i list -c copy`；失败自动重编码 `libx264 crf16 + aac`
  - 结果在 `library.json` 里记 `source: 'long-video'`
  - 取消：当前段跑完后停止，已完成段落保留
- 长视频页第 4 区只显示当前/最新一条长视频

---

## 9. 续拍、合并与播放

- `POST /extract-last-frame { path }`：抽真正最后一帧到 `input\尾帧-<时间>-<原名>.png`
- 视频库/已保存任务的「续首尾帧」「续参考图」：新建镜头放到对应队列**最上面**（有首帧或参考图 1），切页并滚到顶部
- `POST /concat { paths[] }`：只允许输出目录内的文件；按传入顺序合并；结果 `长视频-MMDD-HHmm.mp4`，先 copy 后 reencode；返回 `{ path, name, mode }`
- 统一播放器：所有播放都走 `/clip?path=...`（未保存临时结果用 `/preview?id=...`）；`/file`、`/open-presets` 已移除
- 视频库分页接口 `/outputs` 会附带 `probe` 与 `meta`（index 记录）

---

## 10. 超分

- 独立 `tela render` 进程，不在 `tela serve` 内部

```
tela render -i <源片> --upscaler <权重绝对路径>:x2[:vae=<VAE路径>] -o <输出> [--vram-budget ...]
```

- 主引擎运行时 `POST /upscale` 返回 409；已有遗留 render 时也 409
- 模型目录：`TELA_WORKBENCH_UPSCALERS`、`<模型目录>\upscale_models`、ComfyUI 的 `upscale_models` / `diffusion_models\seedvr2`；面板目前只启用 RelayVSR 2x
- VAE 只从 `<模型目录>\vae\relayvsr_flash_vae_x2_fp32.safetensors` 取
- 输出 `<源名>_upscale<N>x.mp4`；界面源名过长会截到 28 字符；重名加 `_2`
- 失败/取消会删除半截输出；状态存 `<安装目录>\tela-upscale-run.json`，插件重载后可认出遗留进程

---

## 11. 错误对照表

| 现象 | 原因 | 处理 |
|---|---|---|
| `spawn ENOENT` | 找不到 tela.exe | 一键安装或在路径设置选 exe，再 `POST /scan` |
| `models not found` | 模型目录为空/不存在 | 检查「模型目录」设置；放模型文件 |
| `vae=0` 但文件在 | VAE 放进了子文件夹 | 平铺到 `model\vae\` |
| 启动后长时间 `starting` | 首次加载权重 | 等 30–120 秒；看引擎日志 |
| 出片极慢 | 显存不足/模型太大 | 换 INT4，或设置显存/GPU 上限（重启生效） |
| 提交 409 | 引擎没启动/加载中 | 启动引擎并等就绪 |
| 缺文本编码器告警 | 没找到编码器 | 下载到 `model\text_encoders` 或手填并重启 |
| 长视频提示「引擎还没启动」 | 未启动或当前不是首尾帧预设 | 点横幅「切换并重启」，或先启动引擎 |
| 长视频接缝卡顿 | 尾帧取错 | 确认使用 `-sseof -0.5 -vf reverse`（新代码）；旧成片需要重新生成 |
| 续首尾帧/续参考图没看到变化 | 新镜头在列表最上面，之前滚动在下方 | 新版本会自动滚到顶部；看顶部提示 |
| 提示词 AI 没读图 | 当前 DSH 模型不支持读图，或当时还没有图 | 检查接口返回 `note`/`images`；不支持就手写描述或换支持图片的模型 |
| 改文本编码器不生效 | 未保存或未重启引擎 | 保存后重新扫描，再启动/重启引擎 |

---

## 12. 已知限制（0.5.20 实测）

- `tela serve` 不提供放大能力，超分必须走独立 render
- `/v1/videos` 不接受本地路径，素材必须 multipart 上传
- `DELETE /v1/videos/{id}` 只支持 queued/completed/failed，**in_progress 无法取消**
- serve 模式成片在引擎临时目录，有 `expires_at`（约 70 分钟），不会自动落盘
- 参考图与 FL 预设混用不会报错，只会静默按 FL2VA 跑；面板在预设不匹配时给黄条提示
- 长视频只支持首尾帧（FL2VA），不支持自动参考图长视频
- 外部音频轨（指定一段音乐当作片子音轨）HTTP 接口不支持；参考音频只做音色参考
- 超分目前只启用 RelayVSR 2x；SeedVR2 代码保留但面板不列出

---

## 13. 验证清单（改完配置后按序做）

1. `POST /api/tela-workbench/scan` → `detected.effective.ok === true`（或有可解释的缺失项）
2. `POST /api/tela-workbench/engine/start` → 等 `state.engine.status === 'ready'`
3. 提交最小任务（`size=320x576`、`frames=5`、无图片）→ 完成
4. `POST /save` → 文件出现在 `output`，视频库 `/outputs` 能看到
5. 视频库点「续首尾帧」→ 首尾帧页最上面出现带首帧的新镜头
6. 长视频选 2 段长文 → 拆分 → 生成 → 合并成 `长视频-*`（或自定义名称）
7. `POST /engine/stop` → 显存释放
