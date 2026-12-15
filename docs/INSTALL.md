# 安装与快速开始（Tela 工作台）

Tela 工作台把本地 [tela](https://github.com/sfumato-ai/tela)（MiniMax-H3 的本地视频生成引擎）接进 DSH。
装好后可以在面板里点鼠标完成安装引擎、配置模型、生成视频、超分、保存和管理成片，不用敲命令。

> 名字说明：界面显示名是 **Tela 工作台**，npm 包名为 `dsh-tela`。面板 ID、API 路由、配置文件名和草稿 key 仍沿用 `dsh-tela-workbench`，不要修改这些内部标识，以免丢配置或草稿。

**打开面板**：

- 左侧边栏点「Tela」图标 → 在主区域打开完整面板
- 对话顶部点「Tela 工作台」按钮 → 在右侧边栏打开同一个工作台（可一边看对话一边生成）
- 右侧边栏的引导页里也有「Tela 工作台」卡片；页签关掉后可以重新打开
- 顶栏最左边的 `English / 中文` 按钮可以切换插件界面的语言（只影响插件面板，不改 DSH 语言设置）；选择会自动记住

---

## 第 1 步：安装 tela 和 ffmpeg

打开 Tela 工作台，在引擎区域点 **「一键下载并安装」**，选一个安装文件夹（**必须选**，建议 D 盘，例如 `D:\Tela`）。

插件会：

1. 下载最新版 tela zip，缓存在安装目录旁边的 `tela-install` 文件夹里
2. 解压到所选目录（`<安装目录>\bin\tela.exe`）
3. 自动下载 `ffmpeg.exe` 和 `ffprobe.exe` 到 `<安装目录>\bin`

> tela 的发行包不自带 ffmpeg/ffprobe，插件会自动安装。也可以在「路径设置」里手动选择已有的 `tela.exe`。
>
> 显卡要求：NVIDIA RTX 30 / 40 / 50 系（20 系及更老不支持）。
>
> 安装完成后，模型、输入、输出、缓存、日志都放在你选的安装目录下，不会在 C 盘用户目录里生成大缓存。

---

## 第 2 步：下载模型

默认模型目录是 **`<tela 安装目录>\model`**（例如 `D:\Tela\model`），插件会自动建好 `vae`、`text_encoders`、`upscale_models` 等子文件夹。

直接下载地址（右键另存或用浏览器打开都可以）。**文件名不要改**，tela 按名字匹配。

### A 套：INT8（画质最好）

24G 显存最舒服；16G 也能跑。

**主模型 · 首尾帧** → `model\diffusion_models\`

https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors

**主模型 · 参考图** → `model\diffusion_models\`

https://huggingface.co/WarmBloodAban/Minimax-h3_Singularity/resolve/main/Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors

**文本编码器** → `model\text_encoders\`

https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors

**视频 VAE** → `model\vae\`

https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_video_vae_int8_convrot.safetensors

**音频 VAE** → `model\vae\`

https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_audio_vae_fp32.safetensors

**加速 LoRA · 首尾帧** → `model\loras\`

https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/loras/pika_h3_flex_fl2va_v1_bf16.safetensors

**加速 LoRA · 参考图** → `model\loras\`

https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/loras/pika_h3_flex_ref2va_v1_bf16.safetensors

### B 套：INT4（16G 显存首选）

**主模型 · 首尾帧** → `model\diffusion_models\`

https://huggingface.co/sfumato-ai/MiniMax-H3-INT4/resolve/main/dit/minimax-h3-fl2va-int4.safetensors

**主模型 · 参考图** → `model\diffusion_models\`

https://huggingface.co/sfumato-ai/MiniMax-H3-INT4/resolve/main/dit/minimax-h3-ref2va-int4.safetensors

**文本编码器** → `model\text_encoders\`

https://huggingface.co/sfumato-ai/MiniMax-H3-INT4/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_int4.safetensors

**VAE 和 LoRA**：和 A 套完全相同，照上面 4 个链接下载即可。

### 超分权重（可选）

放在 `<模型目录>\upscale_models\`；配套 VAE 平铺放到 `<模型目录>\vae\`：

- [relayvsr_x2_lightx2v_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/RelayVSR/blob/main/diffusion_models/relayvsr_x2_lightx2v_int8_convrot.safetensors)
- [relayvsr_flash_vae_x2_fp32.safetensors](https://huggingface.co/Comfy-Org/RelayVSR/blob/main/vae/relayvsr_flash_vae_x2_fp32.safetensors)

### 国内下载慢

```powershell
$env:HF_ENDPOINT = "https://hf-mirror.com"
```

模型也可以手动下载，不要求命令行；使用 `hf` 命令批量下载见下方「命令行批量下」。

---

## 第 3 步：配置模型与文本编码器

点引擎区的 **「配置模型」**：

1. 选「首尾帧」或「参考图」页签，选择主模型（checkpoint）
2. 需要的话选 LoRA 和强度，其他采样参数一般保持默认
3. 底部「文本编码器」可以留空让插件自动查找，也可以点「选择文件…」指定
   - 文本编码器是整个工作台共用的；路径设置里的「文本编码器文件」也是同一项
   - 保存后会自动重新扫描；**启动/重启引擎后生效**
4. 点「保存」

也可以打开「路径设置」：

- **模型目录**：只有模型不在 `<安装目录>\model` 时才需要填
- **ComfyUI 模型目录**：ComfyUI 用户填 ComfyUI 的 `models` 文件夹
- **tela.exe**：更换已有 tela 安装时选它

---

## 第 4 步：启动引擎并生成

点 **「启动引擎」**，看到「就绪」后：

- **首尾帧**：填提示词，可给首帧/尾帧或纯文字；可点「转 H3 格式」整理提示词，提交任务
- **参考图**：放参考图/视频/音频，写六段式提示词，提交任务
- **长视频**：自己管理片段，支持 AI 写分段长文、拆分、自动串行生成、自动合并
- **换人 / 换场景**：上传引导视频，按页面 4 步填参考帧/底图/提示词后提交
- **超分**：在超分页选择视频库里的源文件 → 选模型 → 开始（需要先停主引擎）
- **视频库**：播放、打开文件夹、删除、合并所选；每行可「续首尾帧」「续参考图」把最后一帧接到新镜头

任务完成后默认自动保存到 `<安装目录>\output`，并在视频库里出现。

---

## 三类用户怎么开始

### 1. 全新用户

```
Tela 工作台 → 一键下载并安装（选 D:\Tela 之类的目录）
→ 按第 2 步下载模型放到 D:\Tela\model
→ 配置模型（选模型 / 文本编码器）
→ 启动引擎 → 首尾帧页生成第一条视频
```

### 2. ComfyUI 用户

1. 打开「路径设置」，在「ComfyUI 模型目录」填 ComfyUI 的 `models` 文件夹，保存后自动扫描
2. 主模型、LoRA、文本编码器可以直接复用 ComfyUI 里的，不需要复制
3. **VAE 需要复制**到 `<tela 安装目录>\model\vae`，平铺不要放子文件夹；超分 VAE 也一样
4. 配置模型 → 启动引擎

### 3. 原来就用 tela 的用户

1. 在「路径设置」的 `tela.exe` 一格直接选择你现有的 `tela.exe`
2. 如果模型不在安装目录下的 `model`，填正确的「模型目录」
3. 在「配置模型」里选首尾帧/参考图/换人/换场景的模型配置，启动引擎即可
4. 缓存、输出、输入、日志都会集中到当前安装目录下，不会再占 C 盘用户目录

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
└── tela-workbench.log
```

**VAE 必须平铺在 `model\vae\` 下面**，不能放进子文件夹（tela 不递归子目录）。文本编码器、主模型、LoRA 可以嵌套在子目录里。

---

## 命令行批量下载（可选）

```powershell
$root = "D:\Tela\model"
mkdir "$root\diffusion_models", "$root\text_encoders", "$root\vae", "$root\loras" -Force

# A 套 INT8
hf download Comfy-Org/MiniMax-H3 `
  diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors `
  text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors `
  vae/minimax_h3_video_vae_int8_convrot.safetensors `
  vae/minimax_h3_audio_vae_fp32.safetensors `
  loras/pika_h3_flex_fl2va_v1_bf16.safetensors `
  loras/pika_h3_flex_ref2va_v1_bf16.safetensors `
  --local-dir "$root"
```

没装 `hf` 命令：`pip install -U "huggingface_hub[cli]"`。

---

## 常见问题

| 问题 | 处理 |
|---|---|
| 找不到 tela / 按钮灰 | 先一键安装，或在路径设置里选 `tela.exe` |
| 缺 ffmpeg / 播放没时长 | 引擎区点自动安装 ffmpeg，或从 https://www.gyan.dev/ffmpeg/builds/ 手动下载后放到 `<安装目录>\bin` |
| 缺文本编码器 | 下载文本编码器放到 `model\text_encoders`，或在「配置模型」/「路径设置」手填文件；保存后重新扫描 |
| 缺 VAE | 把 VAE 平铺放到 `model\vae`（不能放子文件夹） |
| 引擎启动慢 | 首次加载权重需要 30–120 秒，看「引擎日志」确认进度 |
| 长视频提示引擎未启动 | 点横幅的「切换并重启」或先启动引擎；长视频需要首尾帧（FL2VA）预设 |
| 改了引擎/模型/文本编码器不生效 | 重新扫描并启动或重启引擎 |
| 想清理填写的内容 | 顶栏「清空草稿…」只清页面表单，不动配置和文件 |
| 想释放 C 盘空间 | 模型、缓存、输出已经都在安装目录下；如以前留过 `C:\Users\<你>\.cache\tela` 可自行删除 |

更多实现细节见 `DETAIL.md`，排错手册见 `AGENT.md`；面板顶栏的「说明文档」「致谢」也能看到简介和项目链接。
