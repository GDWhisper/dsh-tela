# 模型下载地址（Tela 工作台）

本页列出 Tela 工作台各功能用到的模型文件。模型文件由上游发布，不随本插件分发；请遵守各自的许可证。

- **国内地址**：`hf-mirror.com`（Hugging Face 镜像）
- **国外地址**：`huggingface.co`
- 同一行两边是同一个文件的镜像，选一个下载即可。
- 也可以去魔搭上自行下载，不过魔搭上有些只是原版或社区量化仓库，第三方 ComfyUI 量化包不保证 Tela 兼容；请以本页列出的发布者和文件名为准。
- **文件名不要改**。插件的文件角色检查和 Tela 都依赖这些文件名。
- 下面的 `model\...` 是建议目录（默认 `<tela 安装目录>\model\`）；插件不要求扫描目录，也可以直接在功能版本的「修改模型配置」里选择 ComfyUI 或任意位置的兼容文件。

> 本文里的“Tela 支持”以 [Tela 官方模型说明](https://github.com/sfumato-ai/tela/blob/main/docs/cli.md) 为准。模型地址是官方仓库和其 `hf-mirror.com` 镜像。

## 先选显存档位

| 显卡 / 显存 | 推荐档位 | 说明 |
|---|---|---|
| RTX 30 / 40 / 50，24GB 左右 | **INT8** | 画质最好，文件最大；16GB 也能跑一部分任务 |
| RTX 30 / 40 / 50，16GB 或更低 | **INT4（W4A8）** | Sfumato 4-bit 权重，显存占用更低 |
| RTX 50 系 Blackwell / RTX PRO 6000 / GB10 | 可用 **NVFP4** | 必须使用本页列出的 Sfumato Tela 校准版；RTX 30/40 不能运行 NVFP4 |

同一套模型的主模型、文本编码器要配套：

- INT8 主模型 + `qwen3vl_32b_minimax_h3_int8_convrot.safetensors`
- INT4（W4A8）主模型 + `qwen3vl_32b_minimax_h3_int4.safetensors`
- NVFP4 主模型 + `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors`（仅 Blackwell）
- VAE 三套通用；LoRA 是可选项。

## ⚠ 「文生图 / 图生图」生图模型特别说明

**普通的 ComfyUI / Comfy-Org NVFP4 H3-Image 主模型不能用于 Tela。**

- 例如 `Comfy-Org/MiniMax-H3-Image` 里的 `diffusion_models/minimax_h3_image_pruned_nvfp4.safetensors`，以及社区里各种名字带 NVFP4 的 ComfyUI 生图包，都是给 ComfyUI 用的，不是 Tela 支持的权重。
- 不要因为文件名同样带 `nvfp4` 就直接拿来用；Tela 的 NVFP4 只支持下面列出的 **Sfumato 为 Tela 校准的** H3-Image NVFP4 模型，而且只能在 Blackwell 显卡上运行。
- Comfy-Org 的 H3-Image **INT8 convrot** 主模型在 Tela 支持清单里，可以使用；不要把它和 Comfy-Org 的 NVFP4 包混淆。
- 文生图 / 图生图必须选 **H3-Image** 主模型；重绘使用 **Ref2VA** 主模型 + 图片 VAE。
- 图片 VAE 必须是 2D 图片 VAE，不能用视频 VAE 或音频 VAE。
- 插件改配置时的文件名角色检查只能判断文件不是明显选错类型；它不能判断 Tela 量化格式是否兼容。请以本页列出的文件和 Tela 官方清单为准。

## 公共模型：文本编码器

这些模型放在 `model\text_encoders\`（或直接在版本里选择现有路径）。

| 用途 | 来源 → 文件 | 放置目录 | 国内（HF 镜像） | 国外（Hugging Face） |
|---|---|---|---|---|
| 文本编码器 · INT8（默认） | `Comfy-Org/MiniMax-H3` → `text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors`（27.14 GB） | `model\text_encoders\` | [国内](https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors) | [国外](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors) |
| 文本编码器 · INT4（低内存） | `sfumato-ai/MiniMax-H3-INT4` → `text_encoders/qwen3vl_32b_minimax_h3_int4.safetensors`（14.73 GB） | `model\text_encoders\` | [国内](https://hf-mirror.com/sfumato-ai/MiniMax-H3-INT4/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_int4.safetensors) | [国外](https://huggingface.co/sfumato-ai/MiniMax-H3-INT4/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_int4.safetensors) |
| 文本编码器 · NVFP4-AWQ（仅 Blackwell） | `Comfy-Org/MiniMax-H3` → `text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors`（15.69 GB） | `model\text_encoders\` | [国内](https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors) | [国外](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors) |

> 首尾帧、参考图、重绘、人物替换、场景替换、文生图/图生图默认使用 Qwen3-VL 32B 文本编码器；非 Ideogram 的 H3 功能也支持搭配 **Plato Key** 使用小型 **Qwen3-VL 2B / 4B / 8B** 编码器（Ideogram 4.6 固定 8B 且不支持 Plato Key）。

### 小型文本编码器（2B / 4B / 8B）与 Plato Key

| 用途 | 约定文件 / 目录 | 说明 |
|---|---|---|
| 小型文本编码器 · Qwen3-VL 2B / 4B / 8B | 放 `model\text_encoders\` | 仅用于非 Ideogram 的 H3 功能；配置后必须同时指定匹配的 Plato Key（缺 Key 会在保存与启动前被拦截）。 |
| Plato Key 投影文件 | 放 `model\plato_keys\` | 使用 Tela 上游脚本 `tools/calibrate_plato_key.py` 针对对应编码器与 DiT 校准生成（参见 [Tela v0.6.1 CLI 文档](https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md)）。`plato-key` 仅支持启动参数传入，Ideogram 4.6 不支持。 |

### `quantText` 量化语义说明

- **`w4a16`**：复用 INT8 / BF16 文本编码器文件，在加载时**在线重打包**为 W4A16（更省显存，启动略慢）。
- **`int4` 与 `w4a8`**：两者都要求**预烘焙的 W4A8 INT4 编码器文件**（如 `qwen3vl_32b_minimax_h3_int4.safetensors`），不能直接配在 INT8/BF16 文件上；如果只有 INT8/BF16 文件又想省显存，请改选 `w4a16`。
- **`nvfp4` / `nvfp4a8`**：仅限 Blackwell（`sm_120`/`sm_121`），非 Blackwell 显卡会被预检拦截。

## 公共模型：VAE

这些模型放在 `model\vae\`。

| 用途 | 来源 → 文件 | 放置目录 | 国内（HF 镜像） | 国外（Hugging Face） |
|---|---|---|---|---|
| 视频 VAE | `Comfy-Org/MiniMax-H3` → `vae/minimax_h3_video_vae_int8_convrot.safetensors` | `model\vae\` | [国内](https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_video_vae_int8_convrot.safetensors) | [国外](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_video_vae_int8_convrot.safetensors) |
| 音频 VAE | `Comfy-Org/MiniMax-H3` → `vae/minimax_h3_audio_vae_fp32.safetensors` | `model\vae\` | [国内](https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_audio_vae_fp32.safetensors) | [国外](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/vae/minimax_h3_audio_vae_fp32.safetensors) |
| 图片 VAE（推荐，2D） | `ostris/ostris_h3_image_vae` → `ostris_h3_image_vae_fp16.safetensors` | `model\vae\` | [国内](https://hf-mirror.com/ostris/ostris_h3_image_vae/resolve/main/ostris_h3_image_vae_fp16.safetensors) | [国外](https://huggingface.co/ostris/ostris_h3_image_vae/resolve/main/ostris_h3_image_vae_fp16.safetensors) |
| 图片 VAE（官方备用，2D） | `Comfy-Org/MiniMax-H3-Image` → `vae/minimax_h3_image_vae_fp16.safetensors` | `model\vae\` | [国内](https://hf-mirror.com/Comfy-Org/MiniMax-H3-Image/resolve/main/vae/minimax_h3_image_vae_fp16.safetensors) | [国外](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/vae/minimax_h3_image_vae_fp16.safetensors) |

- 视频、音频 VAE 用于视频生成（首尾帧、参考图、长视频、人物替换/场景替换）。
- 普通视频功能会把选中的视频 VAE 同时传给 Tela 的编码器和解码器；解码精度按文件名选择（int8 / int4 / fp16）。文件可以留在 ComfyUI 的嵌套目录里，插件会传绝对路径。注意：`int4` 解码（含文件名带 `int4` 自动推断）在 `compute_cap ≥ 9.0`（`sm_90` 及以上，含 RTX 50 系）不被 Tela 支持，插件保存引擎设置与启动引擎前都会拦截并提示改用 `int8` 或 `fp16`；同理 `--quant` 的 `nvfp4`/`nvfp4a8`/`fp4` 仅限 Blackwell `sm_120`/`sm_121`，`dit=w4a4` 在 `sm_90+` 禁用，引擎设置弹窗会按当前显卡 `compute_cap` 自动禁用硬件红线选项。
- 图片 VAE 用于文生图、图生图、重绘。Ostris 版是 Tela 推荐项，官方版是自动回退项；两个二选一即可。

## 主模型：首尾帧 / 长视频

这些模型放在 `model\diffusion_models\`。这是 FL2VA 系列。

| 档位 / 来源 | 文件 | 国内（HF 镜像） | 国外（Hugging Face） |
|---|---|---|---|
| INT8 · `Comfy-Org/MiniMax-H3` | `minimax_h3_fl2va_pruned_int8_convrot.safetensors`（21 GB） | [国内](https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors) | [国外](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors) |
| INT4/W4A8 · `sfumato-ai/MiniMax-H3-INT4` | `minimax-h3-fl2va-int4.safetensors`（11.78 GB） | [国内](https://hf-mirror.com/sfumato-ai/MiniMax-H3-INT4/resolve/main/dit/minimax-h3-fl2va-int4.safetensors) | [国外](https://huggingface.co/sfumato-ai/MiniMax-H3-INT4/resolve/main/dit/minimax-h3-fl2va-int4.safetensors) |
| NVFP4 · `sfumato-ai/MiniMax-H3-NVFP4`（仅 Blackwell） | `minimax-h3-fl2va-nvfp4.safetensors`（12.83 GB） | [国内](https://hf-mirror.com/sfumato-ai/MiniMax-H3-NVFP4/resolve/main/dit/minimax-h3-fl2va-nvfp4.safetensors) | [国外](https://huggingface.co/sfumato-ai/MiniMax-H3-NVFP4/resolve/main/dit/minimax-h3-fl2va-nvfp4.safetensors) |

### FastH3 Omni（8 步原生 PDD，首尾帧 / 参考图可用）

| 档位 / 说明 | 文件 | 放置目录 |
|---|---|---|
| INT8 · 8 步 PDD 原生音视频主模型 | `fasth3_omniref_8step_pruned_int8_convrot.safetensors` | `model\diffusion_models\` |

权重自带 32-bin `pdd_sigmas`。在首尾帧或参考图功能将模型类型选为 **FastH3 Omni**（默认 `scheduleMode='auto'`）时，插件不写 `steps`/`knots`/`shift`/`sampler`，以触发引擎自动加载内置 `pdd_sigmas` 与 `euler`；不需要额外叠加 Pika / AnyFlow LoRA。下载来源与最新说明见 [Tela v0.6.1 CLI 文档](https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md)。

可选 LoRA（放 `model\loras\`）：`pika_h3_flex_fl2va_v1_bf16.safetensors`。不加 LoRA 也能运行。INT4/NVFP4 主模型配 LoRA 时需要按 Tela 的说明使用对应应用方式；不熟悉时先不加 LoRA。

## 主模型：参考图 / 重绘

这些模型放在 `model\diffusion_models\`。这是 Ref2VA 系列。

| 档位 / 来源 | 文件 | 国内（HF 镜像） | 国外（Hugging Face） |
|---|---|---|---|
| INT8 · Tela 官方基础版 · `Comfy-Org/MiniMax-H3` | `minimax_h3_ref2va_pruned_int8_convrot.safetensors`（21 GB） | [国内](https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors) | [国外](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors) |
| INT8 · Singularity 社区版 · `WarmBloodAban/Minimax-h3_Singularity` | `Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors`（21 GB） | [国内](https://hf-mirror.com/WarmBloodAban/Minimax-h3_Singularity/resolve/main/Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors) | [国外](https://huggingface.co/WarmBloodAban/Minimax-h3_Singularity/resolve/main/Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors) |
| INT4/W4A8 · `sfumato-ai/MiniMax-H3-INT4` | `minimax-h3-ref2va-int4.safetensors`（11.77 GB） | [国内](https://hf-mirror.com/sfumato-ai/MiniMax-H3-INT4/resolve/main/dit/minimax-h3-ref2va-int4.safetensors) | [国外](https://huggingface.co/sfumato-ai/MiniMax-H3-INT4/resolve/main/dit/minimax-h3-ref2va-int4.safetensors) |
| NVFP4 · `sfumato-ai/MiniMax-H3-NVFP4`（仅 Blackwell） | `minimax-h3-ref2va-nvfp4.safetensors`（12.83 GB） | [国内](https://hf-mirror.com/sfumato-ai/MiniMax-H3-NVFP4/resolve/main/dit/minimax-h3-ref2va-nvfp4.safetensors) | [国外](https://huggingface.co/sfumato-ai/MiniMax-H3-NVFP4/resolve/main/dit/minimax-h3-ref2va-nvfp4.safetensors) |

- **参考图**：选一个 Ref2VA 主模型；INT8 的官方基础版和 Singularity 版二选一。
- **重绘**：使用 Ref2VA 主模型 + 图片 VAE；它不使用 H3-Image 主模型。
- 可选 LoRA（放 `model\loras\`）：`pika_h3_flex_ref2va_v1_bf16.safetensors`。

## 主模型：人物替换 / 场景替换

这些模型放在 `model\diffusion_models\`。

| 功能 / 档位 | 来源 → 文件 | 国内（HF 镜像） | 国外（Hugging Face） |
|---|---|---|---|
| 人物替换 · INT8（推荐） | `Viggle/Viggle-Remake` → `int8/viggle_remake_swap_pruned_int8_convrot.safetensors` | [国内](https://hf-mirror.com/Viggle/Viggle-Remake/resolve/main/int8/viggle_remake_swap_pruned_int8_convrot.safetensors) | [国外](https://huggingface.co/Viggle/Viggle-Remake/resolve/main/int8/viggle_remake_swap_pruned_int8_convrot.safetensors) |
| 场景替换 · INT8（推荐） | `Viggle/Viggle-Remake` → `int8/viggle_remake_edit_pruned_int8_convrot.safetensors` | [国内](https://hf-mirror.com/Viggle/Viggle-Remake/resolve/main/int8/viggle_remake_edit_pruned_int8_convrot.safetensors) | [国外](https://huggingface.co/Viggle/Viggle-Remake/resolve/main/int8/viggle_remake_edit_pruned_int8_convrot.safetensors) |
| 人物替换 · INT4/W4A8 | `sfumato-ai/Viggle-Remake-INT4` → `dit/viggle-remake-swap-int4.safetensors` | [国内](https://hf-mirror.com/sfumato-ai/Viggle-Remake-INT4/resolve/main/dit/viggle-remake-swap-int4.safetensors) | [国外](https://huggingface.co/sfumato-ai/Viggle-Remake-INT4/resolve/main/dit/viggle-remake-swap-int4.safetensors) |
| 场景替换 · INT4/W4A8 | `sfumato-ai/Viggle-Remake-INT4` → `dit/viggle-remake-edit-int4.safetensors` | [国内](https://hf-mirror.com/sfumato-ai/Viggle-Remake-INT4/resolve/main/dit/viggle-remake-edit-int4.safetensors) | [国外](https://huggingface.co/sfumato-ai/Viggle-Remake-INT4/resolve/main/dit/viggle-remake-edit-int4.safetensors) |
| 人物替换 · NVFP4（仅 Blackwell） | `sfumato-ai/Viggle-Remake-NVFP4` → `dit/viggle-remake-swap-nvfp4.safetensors` | [国内](https://hf-mirror.com/sfumato-ai/Viggle-Remake-NVFP4/resolve/main/dit/viggle-remake-swap-nvfp4.safetensors) | [国外](https://huggingface.co/sfumato-ai/Viggle-Remake-NVFP4/resolve/main/dit/viggle-remake-swap-nvfp4.safetensors) |
| 场景替换 · NVFP4（仅 Blackwell） | `sfumato-ai/Viggle-Remake-NVFP4` → `dit/viggle-remake-edit-nvfp4.safetensors` | [国内](https://hf-mirror.com/sfumato-ai/Viggle-Remake-NVFP4/resolve/main/dit/viggle-remake-edit-nvfp4.safetensors) | [国外](https://huggingface.co/sfumato-ai/Viggle-Remake-NVFP4/resolve/main/dit/viggle-remake-edit-nvfp4.safetensors) |

人物替换/场景替换还需要文本编码器、视频 VAE 和音频 VAE；首次配置选 INT8 那一行即可。如果 Hugging Face 页面要求同意许可证，请先在页面上完成登录和接受。

## 主模型：文生图 / 图生图（H3-Image）

这些模型放在 `model\diffusion_models\`。下面三种是 Tela 支持的 H3-Image 主模型。**NVFP4 选项只适用于 Blackwell。**

| 档位 / 来源 | 文件 | 国内（HF 镜像） | 国外（Hugging Face） |
|---|---|---|---|
| INT8 · `Comfy-Org/MiniMax-H3-Image` | `minimax_h3_image_pruned_int8_convrot.safetensors`（21 GB） | [国内](https://hf-mirror.com/Comfy-Org/MiniMax-H3-Image/resolve/main/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors) | [国外](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors) |
| INT4/W4A8 · `sfumato-ai/MiniMax-H3-INT4` | `minimax-h3-image-int4.safetensors`（11.78 GB） | [国内](https://hf-mirror.com/sfumato-ai/MiniMax-H3-INT4/resolve/main/dit/minimax-h3-image-int4.safetensors) | [国外](https://huggingface.co/sfumato-ai/MiniMax-H3-INT4/resolve/main/dit/minimax-h3-image-int4.safetensors) |
| NVFP4 · `sfumato-ai/MiniMax-H3-NVFP4`（仅 Blackwell） | `minimax-h3-image-nvfp4.safetensors`（12.83 GB） | [国内](https://hf-mirror.com/sfumato-ai/MiniMax-H3-NVFP4/resolve/main/dit/minimax-h3-image-nvfp4.safetensors) | [国外](https://huggingface.co/sfumato-ai/MiniMax-H3-NVFP4/resolve/main/dit/minimax-h3-image-nvfp4.safetensors) |

**不要使用：** `Comfy-Org/MiniMax-H3-Image` 的 `diffusion_models/minimax_h3_image_pruned_nvfp4.safetensors`（普通 ComfyUI NVFP4）或任何社区 ComfyUI NVFP4 生图权重。它们不在 Tela 支持清单中。NVFP4 H3-Image 请只用上表的 `sfumato-ai/MiniMax-H3-NVFP4` 文件，并且只能用于 Blackwell 显卡。

文生图和图生图是两个独立的模型配置页，两者都需要 [文本编码器](#公共模型文本编码器) 和 [图片 VAE](#公共模型vae)，并可以分别设置 LoRA。**非 Ideogram 图生图必须配置一个 H3 视频 VAE** 来编码参考素材；请在图生图版本的「视频 VAE」一栏选择它（`minimax_h3_video_vae_int8_convrot.safetensors` 或 fp16 版都可以，若文件在 ComfyUI 的嵌套子文件夹里也能选）。文生图版本不需要视频 VAE；非 Ideogram 图生图和重绘缺视频 VAE 时，插件会在保存版本与提交任务前直接预检拦截并提示缺少「视频 VAE」（不再等到引擎报 `video VAE encoder not found`）。Ideogram 4.6 图生图使用 Flux.2 VAE，不需要视频 VAE。

## 主模型：文生图 / 图生图 / 重绘（Ideogram 4.6 dev）

Ideogram 4.6 dev 是独立的文生图、文字排版、多参考图编辑与蒙版重绘模型（12 步 CFG-free Euler），**不使用 H3 的 32B 编码器与 H3 VAE**，需要下面配套的 **Qwen3-VL-8B** 文本编码器和 **Flux.2 VAE**（不需要视频 VAE，也不需要 Plato Key）。官方仓库为协议受限仓库，下载前请先在 Hugging Face 页面登录并同意许可协议。

| 用途 | 来源 → 文件 | 放置目录 | 国内（HF 镜像） | 国外（Hugging Face） |
|---|---|---|---|---|
| 主模型 · INT8（推荐） | `ideogram-ai/Ideogram-4.6-dev-Comfy` → `diffusion_models/ideogram_4.6_int8_convrot.safetensors`（9.0 GB） | `model\diffusion_models\` | [国内](https://hf-mirror.com/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/diffusion_models/ideogram_4.6_int8_convrot.safetensors) | [国外](https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/diffusion_models/ideogram_4.6_int8_convrot.safetensors) |
| 主模型 · BF16（可选） | `ideogram-ai/Ideogram-4.6-dev-Comfy` → `diffusion_models/ideogram_4.6_bf16.safetensors`（18.0 GB） | `model\diffusion_models\` | [国内](https://hf-mirror.com/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/diffusion_models/ideogram_4.6_bf16.safetensors) | [国外](https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/diffusion_models/ideogram_4.6_bf16.safetensors) |
| 文本编码器 · 8B INT8（默认） | `ideogram-ai/Ideogram-4.6-dev-Comfy` → `text_encoders/qwen3vl_8b_int8_convrot.safetensors`（8.8 GB） | `model\text_encoders\` | [国内](https://hf-mirror.com/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/text_encoders/qwen3vl_8b_int8_convrot.safetensors) | [国外](https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/text_encoders/qwen3vl_8b_int8_convrot.safetensors) |
| 文本编码器 · 8B BF16（可选） | `ideogram-ai/Ideogram-4.6-dev-Comfy` → `text_encoders/qwen3vl_8b_bf16.safetensors`（16.4 GB） | `model\text_encoders\` | [国内](https://hf-mirror.com/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/text_encoders/qwen3vl_8b_bf16.safetensors) | [国外](https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/text_encoders/qwen3vl_8b_bf16.safetensors) |
| VAE · Flux.2 32-ch | `ideogram-ai/Ideogram-4.6-dev-Comfy` → `vae/flux2-vae.safetensors`（321 MB） | `model\vae\` | [国内](https://hf-mirror.com/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/vae/flux2-vae.safetensors) | [国外](https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-Comfy/resolve/main/vae/flux2-vae.safetensors) |

- 在「文生图」「图生图」「重绘」的模型版本配置里，将「模型类型」选为 **Ideogram 4.6** 即可配置，支持一键推荐套组和自动配对。
- 图生图页选中 Ideogram 4.6 版本时会显示 **背景锁定（Snapback）** 开关：开启（默认）会在输出尺寸与第一张参考图一致时锁死未改动区域像素；全局换光、换背景或多图合成时可关闭。

## 超分：RelayVSR x2 / x4 与 SeedVR2（可选）

模型放 `model\upscale_models\`，VAE 放 `model\vae\`。超分功能的模型版本需要同时选择模型和匹配的 VAE。

| 用途 | 来源 → 文件 | 国内（HF 镜像） | 国外（Hugging Face） |
|---|---|---|---|
| RelayVSR x2 模型 | `Comfy-Org/RelayVSR` → `diffusion_models/relayvsr_x2_lightx2v_int8_convrot.safetensors` | [国内](https://hf-mirror.com/Comfy-Org/RelayVSR/resolve/main/diffusion_models/relayvsr_x2_lightx2v_int8_convrot.safetensors) | [国外](https://huggingface.co/Comfy-Org/RelayVSR/resolve/main/diffusion_models/relayvsr_x2_lightx2v_int8_convrot.safetensors) |
| RelayVSR x2 Flash VAE | `Comfy-Org/RelayVSR` → `vae/relayvsr_flash_vae_x2_fp32.safetensors` | [国内](https://hf-mirror.com/Comfy-Org/RelayVSR/resolve/main/vae/relayvsr_flash_vae_x2_fp32.safetensors) | [国外](https://huggingface.co/Comfy-Org/RelayVSR/resolve/main/vae/relayvsr_flash_vae_x2_fp32.safetensors) |

其他 Tela 支持的超分权重（详见 [Tela v0.6.1 CLI 文档](https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md)）：

| 用途 | 约定文件名 | 放置目录 | 匹配与注意事项 |
|---|---|---|---|
| RelayVSR x4 模型 | `relayvsr_x4_lightx2v_int8_convrot.safetensors` | `model\upscale_models\` | **权重的 `__metadata__.config.upscale_factor` 必须与请求倍率严格一致**（x4 配 x4，x2 权重不可传 x4）。 |
| RelayVSR x4 Flash VAE | `relayvsr_flash_vae_x4_fp32.safetensors`（或 `bf16`/`fp16`） | `model\vae\` | 与 RelayVSR x4 模型配套。 |
| SeedVR2 3B 模型 | `seedvr2_3b_int8_convrot.safetensors` | `model\upscale_models\` | 需搭配 SeedVR2 EMA VAE，不能与 RelayVSR 混配。 |
| SeedVR2 7B Sharp 模型 | `seedvr2_7b_sharp_fp16.safetensors` | `model\upscale_models\` | 默认在线转 INT8，也可按需使用 BF16；需搭配 SeedVR2 EMA VAE。 |
| SeedVR2 EMA VAE | `seedvr2_ema_vae_fp16.safetensors`（或 `_bf16`） | `model\vae\` | 供 SeedVR2 3B / 7B Sharp 使用。 |

> 说明：主引擎运行时默认走 **HTTP 独立超分**（免停机，按裸文件名从模型根目录解析权重）；引擎停止时自动走 CLI 独占模式。若使用远程 `hf://` / `https://` URL，仅支持 CLI 独占模式或先缓存到本地模型目录。

### H3 潜空间放大（5 模式与 TaoMate-RefVSR 2K）

放在 `model\latent_upscale_models\` 下，支持官方 3D-Conv（`minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors`）与 **TaoMate-RefVSR 2K**（按 `spatial_residual.*` 张量键自动识别，不要求文件名含 `latent_upscaler`）。插件支持 5 种模式：`split`（拆步二采 `S1+S2`，禁窗口化）、`refine`（保留画质二采，可与窗口化共存）、`upscale_only`（纯放大不二采，禁 DWD）、`same_size`（免模型文件 `none:denoise=...`）与 `refvsr`（TaoMate 2K，步数仅 `1` 或 `2`，严禁 `S1+S2`）。

## H3 生态扩展（ControlNet-Union / RefMod / Dials）

| 扩展 | 放置目录 | 要点与约束 |
|---|---|---|
| ControlNet-Union v2.0 | `model\model_patches\`（`minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors`） | 仅支持 pruned INT8/BF16 H3 音视频主模型（不支持 H3-Image / Ideogram）；**Tela 不做 pose/depth/canny 预处理**，需提供已预处理的控制图/视频。与 `step-cache`/`ref-cache`/`window-frames`/`pcrg`/`canvas`/`dub`/`slg`/`spectral`/`:ref`/两阶段二采互斥。 |
| RefMod（预编码参考包） | `model\refmods\` | 可在插件内通过 `tela refmod` 在线烘焙（无需加载主 DiT），支持 `strength`（0–1）与 `copies`（1–10）；Viggle Swap 可用视觉 RefMod 替代参考图。 |
| Dials（转向向量） | `model\dials\` 或 `model\loras\dials\` | 免训练转向向量，可多选并支持 `:hold` 正交化；仅 H3 音视频模型支持（H3-Image 与 Ideogram 4.6 不支持）。 |

> 候选扫描自动覆盖 `TELA_MODELS`、`COMFYUI_MODELS` 与本机 HuggingFace Hub 缓存（`HF_HUB_CACHE` / `HF_HOME` / `~/.cache/huggingface/hub`；设 `off` 可禁用）。模型槽支持直接填入 `hf://`、`https://huggingface.co/...` 或 `https://civitai.com/...` URL（启动时下载一次并缓存，HTTP 请求永不下载）。插件会基于 safetensors 文件头张量维度与量化键识别改名后的模型、编码器和 Flux.2 VAE，防止改名绕过硬校验。

## 可选：LoRA 和 DWD 适配器

首次跑通可以先不下载这些。

使用规则（插件保存与启动前强制执行）：

- LoRA 强度保留 `0`（临时停用）和负数；应用方式支持 `fold`（仅 INT8/BF16 等非预量化主模型）与 `branch`（各精度主模型通用）。INT4/W4A8/W4A4/NVFP4 预量化主模型不能用 `fold`；LoHa / DoRA / `.diff` 不支持 `branch`（LoKr 支持），需改用 `fold` 或先 `tela quantize --lora` 烘焙。
- `:ref` 是 H3 音视频模型的参考行通道（Ideogram 与 H3-Image 不支持），每版本最多 1 个且仅限标准 LoRA；配置 `ref-tokens=codec` 时必须搭配 `:ref` LoRA 且强度 `>0`。
- pi-H3 1.5 DWD 只用 INT8 / BF16 剪枝（pruned，含 `adaln_t_table`）且含音频分支的 FL2VA 主模型（不支持 INT4/W4A8/W4A4/NVFP4 预量化主模型），需配 DWD Adapter 且**不使用**视频 VAE；步数只支持 2 / 4 / 8，只决定 `piflow` 采样曲线而**不改适配器文件名**（采样固定 `piflow`、`cfg=1.0`、`shift=12/3`，禁 `window-frames` 与 `cfg>1`）。

下载条目：

- 首尾帧 / 长视频 6 步 LoRA：`Comfy-Org/MiniMax-H3` → `loras/pika_h3_flex_fl2va_v1_bf16.safetensors`（[国内](https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/loras/pika_h3_flex_fl2va_v1_bf16.safetensors) / [国外](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/loras/pika_h3_flex_fl2va_v1_bf16.safetensors)）
- 参考图 6 步 LoRA：`Comfy-Org/MiniMax-H3` → `loras/pika_h3_flex_ref2va_v1_bf16.safetensors`（[国内](https://hf-mirror.com/Comfy-Org/MiniMax-H3/resolve/main/loras/pika_h3_flex_ref2va_v1_bf16.safetensors) / [国外](https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/loras/pika_h3_flex_ref2va_v1_bf16.safetensors)）
- Pi-H3 1.5 DWD 适配器（首尾帧配置选 DWD 类型时需要）：`Lakonik/pi-H3` → `pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors` 或 `pi_h3_1_5_2step_dwd_adapter_int8_convrot.safetensors`（[4 步国内](https://hf-mirror.com/Lakonik/pi-H3/resolve/main/pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors) / [4 步国外](https://huggingface.co/Lakonik/pi-H3/resolve/main/pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors)；[2 步国内](https://hf-mirror.com/Lakonik/pi-H3/resolve/main/pi_h3_1_5_2step_dwd_adapter_int8_convrot.safetensors) / [2 步国外](https://huggingface.co/Lakonik/pi-H3/resolve/main/pi_h3_1_5_2step_dwd_adapter_int8_convrot.safetensors)）
- CodecOPSD 参考行 LoRA（`:ref` 专用）：`HikariDawn/CodecOPSD-H3-Ref2VA` → `codecopsd_minimax_h3_ref2va.safetensors`（约 2.44 GiB；**选 V1.0 原版** `codecopsd_minimax_h3_ref2va.safetensors`，不要选仓库里的 v1.5——v1.5 要求支持 `lora_rows=all` 的新加载器，而 Tela 的 `:ref` 使用原始参考行加载器）（[国内](https://hf-mirror.com/HikariDawn/CodecOPSD-H3-Ref2VA/resolve/main/codecopsd_minimax_h3_ref2va.safetensors) / [国外](https://huggingface.co/HikariDawn/CodecOPSD-H3-Ref2VA/resolve/main/codecopsd_minimax_h3_ref2va.safetensors)）。放入 `model\loras\`（或 ComfyUI `models\loras\`）后，版本应用方式选 `:ref`，并在参数中设置 `ref-tokens=codec`。
- **AnyFlow 2.0 4 步 basis-head LoRA**（放 `model\loras\`，区分变体，详见 [Tela v0.6.1 CLI 文档](https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md)）：
  - T2VA / FL2VA 变体：`anyflow2_h3_t2va_33b_4step_bf16.safetensors`（配 FL2VA 主模型）
  - Ref2VA 变体：`anyflow2_h3_ref2va_33b_4step_bf16.safetensors`（配 Ref2VA 主模型）
  - 上游原始 `.pt` 权重**必须先使用 Tela 的 `scripts/convert_anyflow2.py` 转换为 `.safetensors`** 后再配置。basis LoRA 仅允许 1 个，不能与 Pika / DWD / PDD 头或另一份 basis LoRA 叠加；INT4/NVFP4 主模型使用 `:branch`。
- **LightX2V 8 步 Turbo LoRA**（放 `model\loras\`，首尾帧 `lightx2v` 类型专用）：`minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors`（使用官方固定 `euler`、`shift=6/3` 与 9 点 knots；INT4/NVFP4 主模型使用 `:branch`）。
- **pi-H3 1.5 LoRA overlay**（放 `model\loras\`，首尾帧 `pih3` 类型专用）：`pi_h3_1_5_4step_adapter/diffusion_pytorch_model.safetensors`（**保留父目录名**以助识别；与 DWD 适配器不同，此形态检测到 overlay 张量后引擎**强制 `:fold`**、**保留 Video VAE**，仍要求 INT8 / BF16 剪枝 FL2VA 主模型，步数限 2 / 4 / 8）。

## 用法速查

1. 先确定显存档位，下载对应的一套主模型、文本编码器、VAE；需要某一个功能时再下载它的专用主模型。
2. 把文件放到上面的建议目录；也可以保留在 ComfyUI 原目录。**不要改文件名**。
3. 在功能页签旁的模型版本配置里逐个选择文件。**不要把 H3-Image 主模型选成 Ref2VA，也不要把 Ref2VA 选成 H3-Image。**
4. 如果下载慢，使用表格里的“国内”链接；用 `hf` 命令时也可以先设 `$env:HF_ENDPOINT = "https://hf-mirror.com"`。
5. 用 Tela 原生命令时，模型清单来源见 [Tela v0.6.1 CLI 文档](https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md)。
