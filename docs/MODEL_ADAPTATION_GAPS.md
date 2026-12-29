# Tela 引擎模型支持与插件适配缺口（v0.6.1 基线）

**Status: Baseline Audit（差距跟踪清单，供后续适配排期与回归核对使用）**

> - **调查日期**：2026-12-29
> - **上游引擎基线**：`sfumato-ai/tela` tag **`v0.6.1`**（commit `f606750be9eb8a3dc5a6f14f314ebca2c767b374`，核查时与 `main` HEAD 相同）；本机已安装二进制 `M:\tela\tela-windows-x86_64-cu134\bin\tela.exe` 实测为 `sfumato tela 0.6.1 (abi v5)`。
> - **插件基线**：核查时 HEAD 为 `a08df1c`（含工作区在途改动）。本文内插件源码链接行号已按核查时工作区逐一校准；后续代码变动导致行号漂移时，请以链接附近的符号名/字符串重新定位。
> - **注意事项**：本机 `M:\Coding\tela` 目录停留在旧提交 `4397d15`（2026-12-20，早于 v0.6.0），**不能**代表当前 Tela 能力；核查上游能力应以 `v0.6.1` tag 源码或本机 `tela.exe --version` 对应的发行版为准。
> - **生命周期**：本文是「引擎能力 vs 插件适配」的差距清单，不是用户手册。每完成一项适配，请更新第 5 节跟踪表的状态并在对应用户文档（`INSTALL.md` / `MODELS.md` / `DETAIL.md` / `AGENT.md` 及 `en/` 镜像）同步行为；全部落地后归档或删除本文。

## Table of Contents

- [1. 核心结论](#1-核心结论)
- [2. Tela 引擎支持的模型清单](#2-tela-引擎支持的模型清单)
  - [2.1 家族注册边界](#21-家族注册边界)
  - [2.2 视频生成模型（H3 音视频家族）](#22-视频生成模型h3-音视频家族)
  - [2.3 H3 配套生态能力](#23-h3-配套生态能力)
  - [2.4 超分模型（像素与潜空间）](#24-超分模型像素与潜空间)
  - [2.5 图片生成与编辑模型](#25-图片生成与编辑模型)
- [3. tela serve HTTP 能力边界（适配依据）](#3-tela-serve-http-能力边界适配依据)
- [4. 插件适配现状总览](#4-插件适配现状总览)
- [5. 适配缺口明细与跟踪表](#5-适配缺口明细与跟踪表)
- [6. 建议落地批次与工程约束](#6-建议落地批次与工程约束)

---

## 1. 核心结论

1. **引擎底层只注册 4 个模型家族**：`h3`、`ideogram4`、`relayvsr`、`seedvr2`（按张量键探测，不看文件名）。Flux、Wan 视频、LTX、Qwen-Image、Z-Image、Hunyuan、SD/SDXL 均**不支持生成**（Flux.2 仅为 Ideogram 4.6 提供 VAE；`wan_vae` 目录只是未被引用的 VAE 模块）。`tela pull` 内置下载配方目前也只有 `ref2va` 一个（[recipes.json](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/presets/recipes.json#L1-L10)）。
2. **引擎能力已明显超出插件文档标称的测试基线 `0.5.26`**（[README.md:41](../README.md#L41)、[docs/INSTALL.md:35](./INSTALL.md#L35)，安装器实际下载最新 release）。插件已覆盖 FL2VA/Ref2VA 基础与 Pika 加速、pi-H3 DWD（部分）、官方 3D-Conv 二采（仅 S1+S2）、Viggle Swap/Edit、H3-Image、Ideogram 4.6 与 CLI 独立超分。
3. **主要缺口集中在四方面**：
   - **热门模型/编码器缺位**：FastH3 Omni、AnyFlow 2.0、LightX2V 8 步、Plato Key + 2B/4B/8B 小编码器。
   - **整层 H3 生态未接入**：ControlNet-Union、RefMod 烘焙与挂载、Dials 转向向量、CodecOPSD `:ref` 参考行 LoRA。
   - **`serve` HTTP 已支持的任务形态仍按旧限制实现**：HTTP 链式/独立超分（无需停主引擎）、Ref2VA 直出静帧、视频局部重绘（`canvas`+`mask`）、`dub` 配音与音频窗口锁定、`extend` 续写、原生 `window_*` 窗口化、`shots` 故事板、`remix`、实时预览与运行中取消、图片 `n` 1..10。
   - **部分现有校验与引擎规则冲突或缺失**：DWD 推荐 INT4/NVFP4 套组、Ideogram 可选 `:ref` LoRA、`spectral` 与二采/Remake 同开、`knots` 校验不严、GPU 量化硬件红线未拦、固定种子多图产出相同图片。

---

## 2. Tela 引擎支持的模型清单

### 2.1 家族注册边界

`builtin_families()` 只包含 `h3`、`seedvr2`、`relayvsr`、`ideogram4`（[registry.cpp#L78-L86](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/engine/registry.cpp#L78-L86)）。引擎通过权重张量键识别模型（例如 H3 的 `has_audio` 区分音视频 H3 与 H3-Image；`StepHead` 张量识别 PDD/basis/DWD/overlay；`spatial_residual` 识别 TaoMate 超分），文件名仅用于模型根目录搜索与同名覆盖。

模型根搜索顺序：`--models` > `TELA_MODELS`（默认 `~/.tela/models`）> `COMFYUI_MODELS`（Windows 自动探测 `Documents\ComfyUI\models`）> HuggingFace Hub 缓存（`HF_HUB_CACHE`/`HF_HOME`）> 显式文件路径；也接受 HF / Civitai URL（仅启动参数下载一次并缓存，HTTP 请求永不下载）（[SKILL.md#L77-L89](https://github.com/sfumato-ai/tela/blob/v0.6.1/skills/tela/SKILL.md#L77-L89)、[SKILL.md#L110](https://github.com/sfumato-ai/tela/blob/v0.6.1/skills/tela/SKILL.md#L110)）。

模型根下的约定子目录：`diffusion_models/`、`text_encoders/`、`vae/`、`vae_approx/`、`upscale_models/`、`latent_upscale_models/`、`loras/`、`model_patches/`、`dials/`、`refmods/`、`plato_keys/`（[SKILL.md#L89](https://github.com/sfumato-ai/tela/blob/v0.6.1/skills/tela/SKILL.md#L89)）。

### 2.2 视频生成模型（H3 音视频家族）

共性：`family="h3"`、`has_audio=true`，24fps、原生立体声音轨（BigVGAN 音频 VAE），帧数遵循 `5 + 17k`，宽高为 32 的倍数；单次 Spark 支持到 651 帧（约 27.1 秒），更长视频用窗口化或分段。

| 模型 / 变体 | 代表权重与 preset | 调度与关键参数 | 硬约束与事实 |
| --- | --- | --- | --- |
| **MiniMax-H3 FL2VA**（T2V、I2V 首尾帧、循环） | `minimax_h3_fl2va_pruned_int8_convrot`、`minimax-h3-fl2va-int4` (W4A8)、`minimax-h3-fl2va-nvfp4`、BF16 / 非剪枝 Comfy-Org 权重（非剪枝权重加载时做在线 rank-8 AdaLN 投影） | 引擎默认 sampler 为 `lcm`（[options.h#L70-L71](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/options.h#L70-L71)）、默认 `shift=12/3`、`cfg=1.0`（[minimax-h3.md#L211](https://github.com/sfumato-ai/tela/blob/v0.6.1/skills/tela/models/minimax-h3.md#L211)）；官方配方基础权重用 25 步 `euler`、`shift=6/3`（或 `cfg=4.5` + 负提示词）；LightX2V 8 步 Turbo 权重 `minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors`（`euler`、`shift=6/3`、专用 9 个 knots）；Pika FL2VA LoRA（`lcm` + 6 步 knots） | 预量化 INT4/W4A8/W4A4/NVFP4 禁 `:fold` LoRA，需 `:branch`（[dit_weights.cpp#L638-L654](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/dit_weights.cpp#L638-L654)）。`--first-frame`/`--last-frame` 可与 `--ref` 参考图/视频混用；一旦显式传 `--checkpoint` 或 `--preset` 就不会自动加载 `default.txt`（需自己带 LoRA/knots/`spark=on`，[minimax-h3.md#L212](https://github.com/sfumato-ai/tela/blob/v0.6.1/skills/tela/models/minimax-h3.md#L212)） |
| **MiniMax-H3 Ref2VA**（参考图/视频/音频驱动） | `minimax_h3_ref2va_pruned_int8_convrot`、`minimax-h3-ref2va-int4`、`minimax-h3-ref2va-nvfp4`；`default.txt` 默认 checkpoint 为 `Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors`（[default.txt](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/presets/default.txt#L1-L5)） | 基础 25 步 `shift=6/3`；`default` 预设为 Pika Ref2VA 6 步 + `spark=on`；支持 Pika / LightX2V / AnyFlow2 Ref2VA LoRA | 最多 **16 个视频参考**与 **16 个音频参考**；`pins` 钉帧；音频 `forced`/`generate`/`none` 与 `forced:START-END` 局部锁定；参考修饰符 `:0.5mp`/`:size=WxH`/`:match`/`:max`/`:w` 窗口/`:prompt`（仅文本语义参考，跳过 VAE 与 DiT 行） |
| **AnyFlow 2.0**（basis-head 4 步 LoRA，非独立 DiT） | `anyflow2_h3_t2va_33b_4step_bf16.safetensors`（配 FL2VA DiT）、`anyflow2_h3_ref2va_33b_4step_bf16.safetensors`（配 Ref2VA DiT） | preset `anyflow2-t2va` / `anyflow2-ref2va`：`euler`、`cfg=1.0`、`shift=12/3`、`steps=4`、`spark=on`（[anyflow2-t2va.txt](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/presets/anyflow2-t2va.txt#L1-L7)、[anyflow2-ref2va.txt](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/presets/anyflow2-ref2va.txt#L1-L7)） | `anyflow2-t2va` **不含 checkpoint 行**，必须显式传 FL2VA checkpoint；`anyflow2-ref2va` 自带 Singularity checkpoint。LoRA 识别为 `horizon_basis` 头后自动补 `shift=12/3` 与 basis knots（[h3/options.cpp#L1145-L1177](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/options.cpp#L1145-L1177)）。basis LoRA 只能一个，不能与 DWD/PDD 头叠加；上游 `.pt` 需先用 `scripts/convert_anyflow2.py` 转 `.safetensors` |
| **FastH3 Omni**（8 步 PDD 原生音视频 checkpoint） | `fasth3_omniref_8step_pruned_int8_convrot.safetensors` | checkpoint 自带 32-bin `pdd_sigmas`；非 plain `StepHead` 自动 `euler`/`cfg=1.0`/`shift=6/3`。**只有 `steps=0` 且无显式 knots 时才自动用自带 `pdd_sigmas`** | `h3` family（`has_audio=true`），文件名不含 `fl2va`/`ref2va`；支持参考素材与 LoRA |
| **pi-H3 1.5（形态 A：DWD 适配器）** | `--dwd-adapter pi_h3_1_5_{2,4}step_dwd_adapter_int8_convrot.safetensors`（`loras/` 或 `model_patches/`） | `sampler=piflow`、`shift=12/3`、`cfg=1.0`、steps 2 / 4（也可 8） | 跳过 Video VAE 解码；**主 DiT 必须是 INT8 或 BF16 且为 pruned checkpoint**；只能单段运行，禁 `window-frames`；`dwd-adapter` 为 HTTP `deny`，只能启动传入（[h3/options.cpp#L668](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/options.cpp#L668)） |
| **pi-H3 1.5（形态 B：LoRA overlay）** | `--lora pi_h3_1_5_4step_adapter/diffusion_pytorch_model.safetensors` | 同样 `piflow`、`shift=12/3`、`cfg=1.0` | 检测到 overlay 张量后引擎**强制 `:fold`**、保留 Video VAE（仍要求 INT8/BF16 主模型），见 [h3/pipeline.cpp#L1694-L1708](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/pipeline.cpp#L1694-L1708) |
| **Viggle Remake Swap / Edit** | `viggle-remake-swap-{int4,nvfp4}` / `viggle_remake_swap_pruned_int8_convrot`；Edit 同理换 `edit`；preset `viggle-remake`（**不含 checkpoint**，[viggle-remake.txt](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/presets/viggle-remake.txt#L1-L9)） | `remake=on`；Swap knots `1.0,0.990476,0.965243,0.923077,0.8,0.631579,0.0`；Edit knots `1.0,0.983607,0.96,0.923077,0.857143,0.705882,0.0` | 恰好 1 个引导视频 + 至少 1 个图像参考或视觉 RefMod；禁 `:prompt`/`facefix`/`spectral`/窗口化；引导视频短于输出帧数时报错，输入帧率由引擎自动重采样到 24fps、帧数对齐 `17k+5` |

### 2.3 H3 配套生态能力

- **LoRA 三模式与格式限制**（[SKILL.md#L45-L55](https://github.com/sfumato-ai/tela/blob/v0.6.1/skills/tela/SKILL.md#L45-L55)）：
  - `:fold` 仅支持未预量化权重（INT8/BF16，overlay 特例除外）；`:branch` 支持普通 LoRA 与 LoKr，**不支持 LoHa、DoRA、full-rank `.diff`**（这类需先用 `tela quantize --lora` 烘焙，见 [lora/stack.cpp#L708-L741](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/lora/stack.cpp#L708-L741)）。强度支持正、零、负浮点数。
  - `:ref` 是 **CodecOPSD 参考行专用通道**（代表权重 `codecopsd_minimax_h3_ref2va.safetensors`，[minimax-h3.md#L205-L206](https://github.com/sfumato-ai/tela/blob/v0.6.1/skills/tela/models/minimax-h3.md#L205-L206)）：严格三段式 `file:strength:ref`（两段式 `file:ref` 报错）、全局单槽（多个 `:ref` 后写覆盖前写；同文件重复 LoRA 会去重并保留最后一条）、只作用于参考 token 行的 6 个模块，兼容 INT8/INT4/NVFP4；与 ControlNet 互斥、会关闭 CUDA Graph；`ref-tokens=codec` 强制要求搭配 `:ref` LoRA（[h3/options.cpp#L337-L348](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/options.cpp#L337-L348)、[h3/pipeline.cpp#L301-L308](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/pipeline.cpp#L301-L308)）。
  - **32B 文本编码器官方文件名与量化含义**：`qwen3vl_32b_minimax_h3_int8_convrot.safetensors`（27.14 GB INT8）、`qwen3vl_32b_minimax_h3_int4.safetensors`（14.73 GB 预烘焙 W4A8）、`qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors`（NVFP4-AWQ，Blackwell）。注意 `--quant text=int4` 与 `text=w4a8` 都加载预烘焙 W4A8 文件；只有 `text=w4a16` 才是把 INT8 文件在线重打包成 W4A16（较慢），不要把 `text=int4` 当成通用 int4 量化算法（[minimax-h3.md#L204-L213](https://github.com/sfumato-ai/tela/blob/v0.6.1/skills/tela/models/minimax-h3.md#L204-L213)）。
- **ControlNet-Union v2.0**：权重 `minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors` 放在 `model_patches/`。`--controlnet <file[:strength[:start[:end]]]>` + `--control <视频或图片>`。**Tela 不做 pose/depth/canny 预处理**，需外部先备好控制图/视频。仅限 **pruned H3 音视频 DiT + `dit=int8|bf16`**，不支持 H3-Image/Ideogram；与 `step-cache`/`step-cache-*`、`reuse`、`ref-cache`、`window-frames`、`pcrg`、`canvas`/`dub`、`slg`、`spectral`、`:ref` LoRA、latent 二采拆段/refine 等互斥（[h3/pipeline.cpp#L281-L291](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/pipeline.cpp#L281-L291)、[h3/pipeline.cpp#L146-L170](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/pipeline.cpp#L146-L170)）。8–24 GiB 显卡上非驻留控制块自动走 Ring 流式卸载（[SKILL.md#L53](https://github.com/sfumato-ai/tela/blob/v0.6.1/skills/tela/SKILL.md#L53)）。
- **Dials（免训练转向向量）**：`dial=name[:strength[:hold]]`（`dials/` 或 `loras/dials/` 目录；可叠加多个，`:hold` 做正交化，`none` 清空），仅 H3 支持（`supports_dials=true`），见 [common/dial.cpp#L65-L108](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/common/dial.cpp#L65-L108)。
- **RefMod（预编码参考模态包）**：`tela refmod` CLI 把参考素材离线烘焙为 v4/v5 包（也兼容 ComfyUI-MiniMaxH3Mod v1–v5）存进 `refmods/`；请求参数 `--refmod name[:strength[:copies]]`（`strength` 0–1、`copies` 1–10）。`GET /v1/refmods` 列出已烘焙包；HTTP 不提供 RefMod 上传。Viggle Swap 支持用视觉 RefMod 替代参考图。
- **Plato Key 与小编码器**：H3 文本编码器除默认 Qwen3-VL 32B 外支持 **Qwen3-VL 2B / 4B / 8B** 配合 `--plato-key`（放在 `plato_keys/`）。`plato-key` 与 `text-encoder` 均为 HTTP `deny`（[h3/options.cpp#L674](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/options.cpp#L674)、[engine/options.cpp#L433](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/engine/options.cpp#L433)）。
- **其他推理参数**：免训练参考剪枝 `pcrg`、`ref-cache=auto`、`spark` 系列（`spark`、`spark-warmup` 等）、`step-cache` 系列、`guidance`（zero-star/apg/tcfg/norm，需 `cfg>1` 与非空 `prompt-neg`）、`slg`（与 ControlNet 互斥）、`spectral`（互斥表见 [h3/options.cpp#L1039-L1067](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/options.cpp#L1039-L1067)）。这些 `spark`/`step-cache`/`spectral`/`guidance`/`slg` 均为 **H3 家族专属**选项，传给 Ideogram 会返回 `unknown_parameter` 400。

### 2.4 超分模型（像素与潜空间）

超分权重本身拒绝 `--lora`。HTTP 中 `upscaler` 是 `bare_model_id`（裸文件名 + 冒号修饰符，不能带 `/`、`\` 或盘符）。

| 类型 | 模型与权重 | 精度 / 参数要点 |
| --- | --- | --- |
| **像素超分：RelayVSR x2 / x4** | x2：`relayvsr_x2_lightx2v_int8_convrot` 等；x4：`relayvsr_x4_lightx2v_int8_convrot` 等。配套 Flash VAE：`relayvsr_flash_vae_x{2,4}_{fp32,bf16,fp16}` | **权重 `__metadata__.config` 的 `upscale_factor` 必须与请求倍率严格一致**（x2 权重不可传 x4，[relayvsr/options.cpp#L267-L273](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/relayvsr/options.cpp#L267-L273)）；支持 `:quant=int8|bf16` 与 `vae=` 修饰符；参数 `detail`、`interval` |
| **像素超分：SeedVR2 3B / 7B Sharp** | 别名 `seedvr2`/`seedvr2-3b`（`seedvr2_3b_int8_convrot`）、`seedvr2-7b`（`seedvr2_7b_sharp_fp16`）；VAE 用 `seedvr2_ema_vae_fp16` / `ema_vae_fp16` / `_bf16` | 默认倍率 x2，允许 `(0,8]`；`:quant=int8|bf16`（7B 默认在线转 INT8，`quant=bf16` 可选参考画质）；参数 `color-fix`、`batch`（4k+1）、`overlap`、`tile`、`tile-overlap`、`noise`、`seed` |
| **潜空间超分：官方 3D-Conv / SelfLift** | `minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors` 等，放 `latent_upscale_models/` | **四种用法**：纯潜空间放大 `file:x2`（`upscale_only`，不二采，与 DWD 互斥）、拆步二采 `file:S1+S2:size=...`（禁窗口化）、保留画质二采 `file:denoise=<d>:steps=<n>:...`（`refine`，**可与窗口化共存**）、免文件同尺寸精修 `none:denoise=<d>`（[SKILL.md#L55](https://github.com/sfumato-ai/tela/blob/v0.6.1/skills/tela/SKILL.md#L55)、[h3/pipeline/upscale.cpp#L157-L330](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/pipeline/upscale.cpp#L157-L330)） |
| **潜空间超分：TaoMate-RefVSR 2K** | 含 `spatial_residual` 张量的权重（按张量自动识别并自动切换为 `refvsr` 模式，不要求文件名含 `latent_upscaler`）+ RefVSR LoRA | `refvsr` 模式（如 `file:x2` 或 `file:x2:steps=1`）：`steps` 只允许 `1` 或 `2`、默认 `2`（`refvsr_steps()`），`denoise` 默认 `0.5`；**严禁 `S1+S2`**；可配合 `--canvas` 视频直接放大而不跑一段 DiT（[latent_upscaler.cpp#L245-L262](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/latent_upscaler.cpp#L245-L262)、[options.h#L62](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/options.h#L62)）。注意：非 TaoMate 权重单独传 `:steps=` 而不带 `:denoise=` 也会报错（[options.cpp#L833-L834](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/options.cpp#L833-L834)） |

### 2.5 图片生成与编辑模型

1. **MiniMax-H3-Image**（`family=h3`、`has_audio=false`、`supports_controlnet=false`、`supports_dials=false`）：
   - 权重：`minimax_h3_image_pruned_int8_convrot`、`minimax-h3-image-int4`、`minimax-h3-image-nvfp4`（**仅支持 Sfumato 校准版连字符命名 NVFP4**；Comfy-Org 的 `minimax_h3_image_pruned_nvfp4.safetensors` 不兼容）。
   - VAE：2D Image VAE（`--image-vae` 支持 `off`/`auto`/路径；`auto` 优先找 Ostris `ostris_h3_image_vae_fp16`，再回退官方 `minimax_h3_image_vae_fp16` 或 Video VAE 解码）。`use_image_vae` 仅在 `video_t == 1` **解码**时生效，**所有参考图/首尾帧/引导视频/canvas 的编码仍强制使用 Video VAE**（[codecs.cpp#L510-L511](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/codecs.cpp#L510-L511)、[codecs.cpp#L1115-L1216](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/codecs.cpp#L1115-L1216)）。
   - 默认约 16MP（如 4736×3552），默认自动 6 步 PDD Euler；支持文生图、多参考图生图、静帧局部重绘（canvas+mask+`denoise`+`facefix`）与 `spectral`。`/v1/images/*` 不支持 `dub`（[routes.cpp#L874-L875](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/routes.cpp#L874-L875)）。
2. **Ref2VA / FL2VA 零样本静帧**（音视频 H3 checkpoint 传 `frames=1`）：Ref2VA 可直接出 4–8MP 精修静帧（25 步 `euler`、`shift=3/3`）或 2MP Pika 6 步草稿图，不依赖 H3-Image 权重（上游 `skills/tela/tasks/minimax-h3/t2i.md`）。
3. **Ideogram 4.6 dev**（`family=ideogram4`）：
   - 权重：`ideogram_4.6_int8_convrot`（9GB）或 `ideogram_4.6_bf16`（18GB）。**DiT 仅支持 `int8`/`bf16`**（支持在线 ConvRot）；文本编码器固定 **Qwen3-VL-8B**（13 taps、纯文本、**不支持 Plato Key**），`text` 量化支持 `int8/bf16/w4a8/int4/nvfp4/nvfp4a8/w4a16`（[ideogram4/options.cpp#L35-L44](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/ideogram4/options.cpp#L35-L44)）。
   - VAE 为 Flux.2 32 通道 VAE（`flux2-vae.safetensors`，`vae` 参数为 HTTP `deny`）。
   - 采样固定 `euler`、CFG-free（`cfg=1`）、分辨率自适应 LogitNormal shift，默认 12 步（[ideogram4.6.txt](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/presets/ideogram4.6.txt#L1-L6)）。几何约束：16 倍数、`256..8192`、面积 `<= 4096x4096`（16.77MP）、宽高比 `<= 6:1`；参考图总 token 预算 `<= 20480`（按 `(w/32)*(h/32)` 累加）、文本 token `<= 2048`。
   - 支持多参考编辑、`canvas`/`mask`/`denoise`/`diff-diffusion`/`facefix` 原生局部重绘，以及 `snapback=on|off`（**仅当无 canvas、`refs` 非空且输出尺寸等于 `refs[0]` 原始尺寸时生效**，[ideogram4/pipeline.cpp#L807-L813](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/ideogram4/pipeline.cpp#L807-L813)）。
   - LoRA 仅支持 `:fold`/`:branch`，传 `:ref` 会报 `unsupported Ideogram 4.6 option`。不支持 `controlnet`/`dial`/`refmod`/`spectral`/`spark`/`slg`/`guidance` 等 H3 专属键（H3 专属定义在 [h3/options.cpp#L663-L715](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/options.cpp#L663-L715)，全局定义在 [engine/options.cpp#L430-L468](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/engine/options.cpp#L430-L468)）。低显存下流式推理可低至约 3GB VRAM + 8GB RAM。

---

## 3. tela serve HTTP 能力边界（适配依据）

`HttpPolicy` 四种策略（[pipeline.h#L44](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/engine/pipeline.h#L44)、[render_spec.cpp#L885-L948](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/render_spec.cpp#L885-L948)）决定了缺口“走启动参数还是按请求字段”的接入方式：

| 策略 | 含义 | 典型参数 |
| --- | --- | --- |
| `deny` | 只允许启动 CLI 或 preset 传入；HTTP 传了报 400。同族请求间持续保留 | `quant`（`dit`/`attn`/`text`/`vae-video-*` 全部量化）、`text-encoder`、`video-vae`、`video-vae-decode`、`image-vae`、`audio-vae`、`dwd-adapter`、`plato-key`、`preset`、`prompt-refs`、`stop-after-step` |
| `allow` | HTTP 请求体顶层字段或 `options:["k=v"]` 可按请求覆盖 | `steps`、`sampler`、`cfg`、`shift`、`knots`、`seed`、`size`、`frames`、`prompt-neg`、`window-frames`、`window-overlap`、`window-blend`、`window-rope`、`audio`（模式或 `forced:START-END`）、`remake`、`pins`、`keyframe-until`、`denoise`、`diff-diffusion`、`facefix`、`snapback`（Ideogram）、`ref-tokens`、`spark*`、`step-cache*`、`spectral`、`guidance`、`slg` |
| `bare_model_id` | HTTP 可按请求传裸文件名 + 冒号修饰符；禁止 `/`、`\`、`..`、盘符；在对应模型子目录解析；`lora=none` 清空启动 LoRA | `checkpoint`（`diffusion_models`）、`lora`（`loras`）、`dial`（`dials`）、`upscaler`、`controlnet`（`model_patches`）、`refmod`（`refmods`）、`latent-upscaler`（`latent_upscale_models`） |
| `upload_only` | 本地路径字符串仅在 `--allow-local-paths` 时接受；不开该开关可用 **multipart 文件字段**或 **JSON `"data:..."` base64 URI** | `control`、`first-frame`、`last-frame`、`extend`（repeatable，支持 AV latent 续写）、`canvas`、`mask`、`dub`、`ref-mask` |

其他关键 HTTP 事实：

- **参数预检**：H3 请求 `cfg > 1.0` 必须有非空 `prompt-neg`（[routes.cpp#L737-L751](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/routes.cpp#L737-L751)）。
- **外部音频**：`audio` 字符串只解析模式词（`forced`/`generate`/`none` 及 `forced:START-END` 时间窗），不接受文件路径。外部音轨应放入 `audios`/`ref`（或 multipart 音频字段）上传，再配 `audio=forced` 或 `audio=forced:START-END`。
- **参考修饰符安全传法**：不要把 `:size`/`:prompt` 直接拼到 base64 `data:` URI 字符串后面（会被当作 base64 一部分解码失败）。用对象格式放进 `images`/`videos`/`audios`/`image` 字段：`{"data":"data:...","size":"0.5mp","window":"0-2","prompt_only":true}`（[routes.cpp#L564-L599](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/routes.cpp#L564-L599)）。`refs`/`ref` 字段只接受字符串或字符串数组。
- **蒙版图片编辑**：`/v1/images/edits` 传 `mask` 时若没有 `canvas`，会自动把第一张参考图提升为 `canvas`；支持顶层 `mask_invert`/`mask_grow`/`mask_feather`（[routes.cpp#L415-L427](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/routes.cpp#L415-L427)、[routes.cpp#L618-L675](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/routes.cpp#L618-L675)）。
- **图片批量与格式**：`n` 支持 **1..10**（一次请求出多张，固定 `seed` 时按 `seed+i` 派生，`seed=0` 时每张独立随机），支持 `output_format`（png/jpeg/webp）和 `output_compression`（0–100）（[routes.cpp#L769-L777](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/routes.cpp#L769-L777)、[routes.cpp#L827-L829](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/routes.cpp#L827-L829)）。不支持 `stream=true`。
- **HTTP 超分**：`/v1/videos` 与 `/v1/images/*` 均可传 `upscaler`。有主模型 `model` 时是“生成后自动释放 DiT 显存再超分”的链式模式；视频请求**省略 `model`** 且带 `upscaler` 时是**独立 HTTP 超分**（`requires_prompt=false` 无需 prompt，保留源 FPS 与音轨）（[routes.cpp#L331-L347](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/routes.cpp#L331-L347)）。
- **`shots` 故事板与预览**：`POST /v1/videos` 支持 `shots`（JSON 数组或 multipart 字段，最多 **64** 镜头，默认 `chain`/`continue` 衔接上一镜头尾帧，支持每镜头 `refmod`/`prompt_neg`/`options`；与顶层 `prompt` 互斥，见 [shots.h#L21](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/shots.h#L21)、[routes.cpp#L945-L950](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/routes.cpp#L945-L950)）。`preview` 字段只在 `/v1/videos` 接受（默认 `off`），开启后可请求 `/v1/videos/{id}/preview` 或订阅 `/events` SSE（[routes.cpp#L936-L960](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/routes.cpp#L936-L960)）。
- **`remix` 与取消**：`POST /v1/videos/{id}/remix` 基于已完成视频重混（自动带入源视频作参考并继承模型/尺寸/帧数，要求源任务已 `completed`，[routes.cpp#L1049-L1066](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/routes.cpp#L1049-L1066)）。`DELETE /v1/videos/{id}` 在 `in_progress` 且当前无同步渲染（`active_sync_renders == 0`）时调用 `tela_cancel` **立即中断当前渲染**并返回 200；若有并发同步渲染在跑则只标记取消不触发 `cancel`（[jobs.cpp#L286-L311](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/jobs.cpp#L286-L311)、[http.cpp#L600](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/http.cpp#L600)）。
- **模型热切换与 `/v1/models`**：HTTP 顶层 `model` 或 `checkpoint`/`lora` 裸名可按请求切换；`serve` 单锁串行渲染，配置变化时 `tela_set(reset=on,...)` 或重载权重（[http.cpp#L286-L295](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/http.cpp#L286-L295)）。`GET /v1/models` 返回 `id`/`family`/`format`/`bytes`/`upscaler`/`default_fps`/`capabilities:{image,video,audio,controlnet,dials,spectral}`，但**不区分 FL2VA/Ref2VA/FastH3/Viggle 子型号**，子型号仍需文件名或启发式判断（[render_spec.cpp#L1302-L1345](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/render_spec.cpp#L1302-L1345)）。
- **元数据与下载**：`tela serve` 在 HTTP 请求中**永不下载模型**，也**不写入 RenderSpec 元数据**（`write_output_media` 传 `{}`，[http.cpp#L360](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/http.cpp#L360)）；`--metadata` 只对 CLI `tela render` 生效。`--from` / `--guides` 也仅为 CLI 参数，HTTP 不可用。

---

## 4. 插件适配现状总览

### 4.1 已覆盖能力（避免误伤重做）

- 8 个功能页管理模型版本：首尾帧 `fl`（`pika`/`dwd`/`latent`/`standard`）、参考图 `ref`（`pika`/`latent`/`standard`）、文生图 `image`、图生图 `imgedit`（`image`/`ideogram4`）、重绘 `repaint`（`ref2va`/`ideogram4`）、人物替换 `remake`（Swap）、场景替换 `scene`（Edit）、超分 `upscale`（`relayvsr`/`seedvr2`），见 [src/server/model-config.js#L268-L329](../src/server/model-config.js#L268-L329)。
- 套组一键填充与跨档位 `fold`→`branch` 自动切换（前端 `needsPika` 条件已避免给 DWD 误加 Pika LoRA，[model-config-modal.js#L309-L312](../src/client/modals/model-config-modal.js#L309-L312)）。
- 已有硬校验：Comfy-Org NVFP4 H3-Image 文件名拦截（[model-recipes.js#L193-L204](../model-recipes.js#L193-L204)）、Ideogram DiT INT4/NVFP4 与 32B/8B 编码器错配拦截、RelayVSR 与 SeedVR2 混配拦截、`compute_cap` 优先的 GPU 架构识别。
- H3-Image 文生图/图生图与重绘、Ideogram 参考图编辑和 `snapback` 开关、Viggle AI 提示词 Harness、ffmpeg 拼接长视频、独立 CLI 超分队列与孤儿进程恢复。

### 4.2 覆盖矩阵

> 注：本表及下文各缺口的“现象与证据”为修复前审计快照（保留问题原始依据）；当前实际落地状态与剩余范围以第 5 节跟踪表和各小节「落地记录」为准。

| 能力 / 模型 | 引擎 `v0.6.1` | 插件现状 |
| --- | --- | --- |
| FL2VA / Ref2VA 基础与 Pika | ✅ | ✅ 已覆盖（参考数量有自限） |
| FastH3 Omni 8 步 | ✅ | ❌ 识别为 `unknown`，且强制指定 steps/knots 破坏自带 PDD |
| AnyFlow 2.0 / LightX2V 8 步 | ✅ preset / LoRA | ⚠️ 仅能手填进 `standard`，无套组/一键配方 |
| pi-H3 DWD 适配器 | ✅ | ⚠️ 部分覆盖，缺 INT8/BF16、pruned、窗口硬校验 |
| pi-H3 LoRA overlay（保留 Video VAE） | ✅ | ❌ 未引导 |
| Plato Key + 2B/4B/8B 编码器 | ✅ | ❌ 代码写死拒绝（`wrong`） |
| ControlNet-Union v2 / RefMod / Dials | ✅ | ❌ 未接入 UI 与请求（仅 `extraArgs` 可全局塞部分参数） |
| CodecOPSD `:ref` 与 `pcrg` | ✅ | ❌ 无配套；`:ref` 反被错误开放给 Ideogram 且可多选 |
| 潜空间超分 4 模式 + TaoMate 2K | ✅ | ⚠️ 只支持官方 3D-Conv 的 `S1+S2` 拆步二采 |
| 像素超分（RelayVSR x2/x4、SeedVR2 3B/7B） | ✅ CLI 与 HTTP | ⚠️ 仅 CLI 独占模式，不支持 `:quant` 与参数修饰符，停主引擎硬拦截 |
| H3-Image 文生图 / 图生图 | ✅ | ✅ 已覆盖（采样参数 UI 锁死、Video VAE 一致性有小瑕疵） |
| Ref2VA / FL2VA 零样本直出静帧 | ✅ | ❌ 被图片页家族校验硬拒 |
| Ideogram 4.6 生图/多参考/蒙版编辑 | ✅ | ✅ 主流程已覆盖（几何/token 预算未预检，缺低显存 text 套组） |
| 视频局部重绘（canvas+mask 出视频）、`dub`、音频窗口锁定、`extend` | ✅ HTTP | ❌ 未接入 |
| 原生 `window_*` 窗口化长视频 / `shots` 故事板 | ✅ HTTP | ❌ 长视频走 ffmpeg 尾帧拼接分段 |
| 运行中任务即时取消、`remix`、实时预览帧 / SSE | ✅ HTTP | ❌ 未接入（`serve` 未开 preview，2s 轮询任务 JSON） |

---

## 5. 适配缺口明细与跟踪表

状态说明：`未开始` / `进行中` / `部分落地`（跨批次拆分且只完成了部分子项，需注明剩余范围）/ `已落地`（落地后同时更新用户文档与测试，并在详情中标注提交号）。

| ID | 优先级 | 状态 | 缺口摘要 | 主要落点 |
| --- | --- | --- | --- | --- |
| `GAP-P0-1` | P0 | 已落地 | DWD 套组误推 INT4/NVFP4、缺硬校验、摘要卡显示空 Video VAE | `model-recipes.js`、`src/server/model-config.js` |
| `GAP-P0-2` | P0 | 未开始 | Plato Key 与 Qwen3-VL 2B/4B/8B 编码器被硬拒 | `src/server/model-config.js`、`engine-settings.js`（无需改）、模态框 |
| `GAP-P0-3` | P0 | 未开始 | FastH3 Omni 不识别，强制 steps/knots 破坏自带 `pdd_sigmas` | `src/server/model-config.js`、`src/server/engine.js` |
| `GAP-P0-4` | P0 | 已落地 | `:ref` LoRA 误开放给 Ideogram、默认 `fold`、多选静默覆盖 | `model-config-modal.js`、`src/server/model-config.js` |
| `GAP-P0-5` | P0 | 已落地 | 固定种子批量出图产出完全相同的多张图；未用 `n` 1..10 | `src/server/engine.js`、`src/client/tabs/image-tab.js` |
| `GAP-P0-6` | P0 | 已落地 | 运行中视频任务无即时取消，长视频取消需等当前段跑完 | `workflow-routes.js`、`src/server/longfilm.js`、`media-routes.js`、UI |
| `GAP-P1-1` | P1 | 未开始 | 像素超分未用 HTTP 链式/独立模式；缺 `:quant` 与修饰符；停引擎硬拦截 | `src/server/upscale.js`、超分 UI、文档 |
| `GAP-P1-2` | P1 | 未开始 | 潜空间超分只支持 S1+S2，且文件名/目录规则挡住 TaoMate-RefVSR 2K | `src/server/engine.js`、`src/server/model-config.js`、模态框 |
| `GAP-P1-3` | P1 | 未开始 | AnyFlow 2.0、LightX2V 8 步、pi-H3 LoRA 缺一键配方与预设 | `model-recipes.js`、模态框、模型下载文档 |
| `GAP-P1-4` | P1 | 未开始 | Ref2VA 静帧与 FL2VA 参考叠加被页面家族锁死 | `src/server/model-config.js`、提交参数构造 |
| `GAP-P1-5` | P1 | 未开始 | ControlNet-Union、RefMod、Dials 三块生态未接入 | 新增 `src/server/` 域模块、`model-config.js`、新路由、模态框/任务表单 |
| `GAP-P1-6` | P1 | 未开始 | 视频局部重绘（canvas+mask）、`dub` 配音、音频窗口锁定、`extend` 未接入 | `src/server/engine.js`、UI 表单、重绘页输出逻辑 |
| `GAP-P1-7` | P1 | 未开始 | 长视频未利用原生 `window_*` 窗口化与 `shots` 故事板，且不带参考素材 | `src/server/longfilm.js`、`longfilm-harness.js` |
| `GAP-P1-8` | P1 | 未开始 | 未使用 `remix` 与 `preview` 实时预览帧 / SSE 进度 | `src/server/engine.js`、`index.js`、视频库/任务行 UI |
| `GAP-P1-9` | P1 | 未开始 | Ideogram 几何/token 预算未预检；缺低显存编码器套组；`snapback` 静默失效场景 | `src/server/engine.js`、`model-recipes.js`、图片页 UI |
| `GAP-P2-1` | P2 | 部分落地 | GPU 量化硬件红线未拦；纯文件名识别可绕过 `wrong`；不扫 HF 缓存/不支持 URL | `engine-settings.js`、`src/server/model-config.js` |
| `GAP-P2-2` | P2 | 已落地 | LoRA 强度 `0`/负数被改成 1；未禁 LoHa/DoRA 的 `:branch` | `src/server/model-config.js` |
| `GAP-P2-3` | P2 | 已落地 | `spectral`/`guidance`/`slg`/`knots` 互斥与格式预检不全 | `model-config-modal.js`、`src/server/model-config.js` |
| `GAP-P2-4` | P2 | 已落地 | 非 Ideogram 图生图/重绘 `videoVae` 必填性三处不一致 | `model-recipes.js`、`src/server/model-config.js` |
| `GAP-P2-5` | P2 | 未开始 | 参考数截断 9/4（引擎 16）、缺参考修饰符、`pins` 不预检、Remake UI 自限过严 | `src/server/engine.js`、`remake-tab.js`、参考槽 UI |
| `GAP-P2-6` | P2 | 部分落地 | 全局 `extraArgs` 绕过校验；`metadata` 对 `serve` 误导；`/jobs` 不查会话匹配；文档过时 | `engine-settings.js`、`workflow-routes.js`、README/`docs/` |

**第一批验证汇总**：全量 `npm test` **167/167** 通过（`client.js` 与 `src/client/` 打包同步校验通过）；真实 `tela 0.6.1` 三阶段 GPU 冒烟总报告 `overall=true`（图片批量与格式/种子、DWD INT8+NVFP4 出 MP4、CodecOPSD V1.0 `:ref` 剪枝与 `0`/`-0.5` 强度加载、运行中视频取消与 `/discard` 保护、长视频当前段即时取消全部实测通过；另实机查明上游 `serve` 图片 `job.refs` 锁升级缺陷并如实呈现，详见 `GAP-P0-4` 落地记录）；隔离临时 `DSH_HOME` 的 `dsh web` + Playwright 完成中英文（ZH/EN）、桌面与 640/480/375px 窄屏视觉检查（弹窗内部横向溢出 0px、取消按钮与「取消中…/已取消/放弃」状态切换及英文翻译通过，Playwright console 为 **0 errors / 0 warnings**）；实现阶段独立审查的有效发现已在 `539ae36`、`01cc0b7` 中修复并补回归测试。

**第一批收尾更新（2026-12-29，代码/测试提交 `2a0ed90`，文档提交 `fd10c09`）**：第一批实施报告列出的非 GAP「尚未处理事项」已全部清理完毕，跟踪表中各 GAP 状态不变（全量落地 7 项、部分落地 2 项、未开始 12 项）：
- **非 H3 LoRA 维度预检已落地**：`lora-rules.js` 解析二维 `lora_down`/`lora_A` 输入宽度，按上游键解析规则核对 H3 块级 GEMM（`qkv_proj`/`fc1` 5376、`out_proj` 7168、`fc2` 14336；跳过 `adaln` 特殊宽度与越界块索引 50 / 2），4096 维等 Qwen LoRA 在 `validateVersion` 阶段判 `invalid`，保存与引擎启动前均拦截（详见 `GAP-P0-4` 落地记录与中英 `DETAIL.md`）。
- **历史英文 i18n 瑕疵清零**：`LoRA（可选）` 英文修正为 `LoRA (optional)`；显存软警告补齐 `：文件名` 后缀与 `· <label>：`（PreflightModal 警告行）前缀匹配，不再落入短语碎片兜底产生 `CurrentGPUVRAM为...`；同一 LoRA 多条错误改为后端逐条下发 `errors`、前端按 `messages` 分行渲染，400 保存失败 footer 改为固定英文提示 + 内联结构化错误，`fold` 限制文案补英文动态规则。
- **测试日志隔离**：`test/inspiration.test.mjs` 的 developer revoke/recheck 路由测试改用本地 `createInspirationRouteHarness` stub，不再经全局 `__handleForTest` 触发真实 telemetry 写日志；实测用户真实 `tela-workbench.log` 无 `developer mode revoked` 测试残留，临时验证目录、junction、`.playwright-cli` 快照及上一任 scratch 文件均已清理。
- **口径与上游边界复核**：§6.0 第 8 条 `seed=0` 口径已与 `resolveImageSeed` 实现（随机非零 `base` 显式下发 + 上游 `base+i` 派生）对齐；上游 Tela 0.6.1 `serve` 图片 `job.refs` 触发 `cannot upgrade shared ledger gate` 属上游二进制锁缺陷，插件提示与中英文档（`AGENT.md` / `engine-errors.js`）已准确说明原因及 `first_frame` 绕过方案，维持不改。
- **收尾验证**：全量 `npm test` **173/173** 通过（含新增维度/去重/索引边界/i18n 管线断言）；独立代码审查发现的 2 项重要 i18n 拼接问题与 3 项建议全部修复后复验；隔离临时 `DSH_HOME` / `DSH_PROFILE_DIR` 的 `dsh web` + Playwright 在 ZH/EN、桌面 1440px 与窄屏 480px 下确认标签、显存警告、单条/多条 LoRA 错误与保存拦截提示渲染正确，console **0 errors / 0 warnings**，验证进程树与临时端口已全部回收。

### P0：会导致运行失败、产出错误或硬拦截合法模型

#### `GAP-P0-1` DWD（pi-H3 1.5）套组精度、约束校验与摘要展示错误
- **现象与证据**：
  - `buildRecommendedStacks` 对 `kind === 'dwd'` 同样遍历 `TIER_ORDER`（`int8`/`int4`/`nvfp4`），只按 GPU 过滤 `nvfp4`；INT4 永远 `supported: true`，16GB 显卡还会把 INT4 DWD 标为 `recommended`（[model-recipes.js#L556-L572](../model-recipes.js#L556-L572)、[#L559](../model-recipes.js#L559)）。上游 `dit_weights.cpp` 对自量化 INT4/NVFP4 base 直接拒绝 DWD。
  - `analyzeVersionCompatibility` 只硬拦 Ideogram 的 INT4/NVFP4 DiT，未拦 DWD × INT4/W4A8/W4A4/NVFP4，也未检查 DWD 要求 **pruned AdaLN** checkpoint 和禁用 `window-frames`（[model-recipes.js#L677](../model-recipes.js#L677) 起，尤其 [#L688-L745](../model-recipes.js#L688-L745)）。
  - 步数只靠文件名正则识别，识别失败仅发软警告仍可保存（[src/server/model-config.js#L1370-L1379](../src/server/model-config.js#L1370-L1379)）；UI 步数切换写死 2/4 步（[model-config-modal.js#L1208-L1213](../src/client/modals/model-config-modal.js#L1208-L1213)），不支持上游允许的 8 步或 LoRA overlay 形态。
  - 主卡片 6 格摘要（`summaryFieldsFor`）对 DWD 仍输出空白的「视频 VAE」槽，而不显示 `dwdAdapter`（[src/server/model-config.js#L1589-L1598](../src/server/model-config.js#L1589-L1598)）。
- **建议接入方式**：DWD 套组只生成 INT8/BF16 档；`analyzeVersionCompatibility` 对 DWD × 自量化低比特主模型给硬错误并校验 pruned（safetensors `adaln_t_table` 张量存在，或明确 pruned 命名+可读取头）及窗口/CFG 冲突；版本校验在文件名无法识别步数时要求用户显式选择步数（UI 提供官方 2/4/8 选项并优先按适配器文件名预选），`versionPresetLines` 写入所选 `steps`；`summaryFieldsFor` 在 DWD 下把 `videoVae` 位置换成 `dwdAdapter`（参照 `videoRoles` 对 `latent` 的写法）。
- **落地记录**（`fa9e693`）：套组只推 INT8/BF16（`DWD_TIER_ORDER=['int8','bf16']`）；主模型校验 pruned（`adaln_t_table`）与音频分支（`audio_patch_proj.weight`）并禁 INT4/W4A8/W4A4/NVFP4 预量化主模型；步数限 2/4/8、顶层 `dwdSteps` 优先于适配器文件名且绝不重命名适配器文件；`versionPresetLines` 强制 `sampler=piflow`、`cfg=1.0`、`shift=12/3`、`steps=<dwdSteps>`，不传 `--video-vae`/`--video-vae-decode`；禁 `window-frames`（含全局 `extraArgs`）与 `cfg>1`；摘要卡与弹窗展示 `dwdAdapter`（`visibleRolesFor`/`summaryFieldsFor`）。验证：单测通过；真实 `tela 0.6.1` 下 INT8 pruned FL2VA + NVFP4 编码器 + 4step 适配器 93.28s 启动就绪，22 帧 512×320 `piflow` 任务约 12s 完成并下载 105,622 字节合法 MP4。

#### `GAP-P0-2` Plato Key 与 Qwen3-VL 2B/4B/8B 小编码器被硬拒
- **现象与证据**：`recogniseFileRole` 对非 `32b` 文本编码器返回 `state: 'wrong'`，文案直接写明未支持：`这个功能需要 Qwen3-VL 32B 文本编码器；小型编码器还需要 Plato Key，插件暂未支持`（[src/server/model-config.js#L1028-L1033](../src/server/model-config.js#L1028-L1033)）。版本角色里也没有 `platoKey` 槽位，`extraArgs` 白名单未放行 `--plato-key`（且 `plato-key` 涉及本地模型路径，不宜走裸 `extraArgs` 字符串拼接）。
- **建议接入方式**：为 H3 视频/图片页新增 `platoKey` 角色，扫描 `plato_keys/` 目录；`textEncoder` 对 H3 放开带 `2b`/`4b`/`8b` 的编码器并要求配置对应 `platoKey`（缺 Key 报硬错误）。在 `buildServeArgs` 启动参数中传 `--plato-key <abs path>`（`plato-key` 与 `text-encoder` 都是 HTTP `deny`，必须启动传入），`text` 量化按编码器实际精度或引擎支持值下发。**Ideogram 页面禁止暴露 `platoKey`**（固定 8B 编码器且不支持 Plato Key）。

#### `GAP-P0-3` FastH3 Omni 识别与自带 PDD 调度不适配
- **现象与证据**：`recogniseFileRole` 在 `fl`/`ref` 只认 `fl2va`/`ref2va`（`isH3Fl` 为 true 才在 `fl` 给 `ok`，见 [src/server/model-config.js#L968](../src/server/model-config.js#L968)），`fasth3_omniref_8step_pruned_int8_convrot.safetensors` 落到 `unknown`，每次保存要人工确认且候选排序被降权。即便放进 `standard` kind，`standard` 强制要求填 `steps` 或 `knots` 之一（[#L1226-L1278](../src/server/model-config.js#L1226-L1278)），而上游只在 `steps==0` 且无显式 knots 时才用权重自带 `pdd_sigmas`（[h3/options.cpp#L1155-L1177](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/options.cpp#L1155-L1177)）。
- **建议接入方式**：新增 `fasth3` kind（放在 `fl`/`ref` 或统一的 OmniRef 入口），`recogniseFileRole` 对 `fasth3`/`omniref` 命名返回 `ok`；该 kind 下 preset 默认**不写** `steps`/`knots`/`shift`（仅写 `spark=on` 与固定 `cfg=1.0`），允许 `scheduleMode='auto'`（留空跳过 steps/knots 非空校验）。`checkpointMatchesPage` 候选匹配需给 `fasth3` 关键字对应权重正分。

#### `GAP-P0-4` LoRA `:ref` 模式误开放、默认 `fold` 与多槽覆盖
- **现象与证据**：模态框对所有非超分页（含 Ideogram）统一渲染 `['fold', 'branch', 'ref']` 下拉（[model-config-modal.js#L1105](../src/client/modals/model-config-modal.js#L1105)）。Ideogram 收到 `:ref` 会直接报错；多个 LoRA 同选 `ref` 时上游单槽覆盖，静默只有最后一个生效；`:ref` 还与 ControlNet 互斥。`normaliseLora` 默认 `apply` 为 `'fold'`（[src/server/model-config.js#L415-L424](../src/server/model-config.js#L415-L424)），`codecopsd` 权重不会自动归入 `:ref`，也没有 `ref-tokens=codec` 配套校验。
- **建议接入方式**：仅在支持 `:ref` 的 H3 音视频页显示 `ref` 选项（Ideogram 与 H3-Image 禁选并做后端校验）；同一版本最多 1 个 `ref` LoRA，且只接受标准 LoRA（读取 safetensors header 拦截 LoKr/LoHa/DoRA/`.diff`）；文件名含 `codecopsd` 的 LoRA 在允许 `ref` 的版本里自动建议 `apply: 'ref'`；开启 `ref-tokens=codec` 时校验必须存在 `:ref` LoRA 且其强度 `> 0`（`ref-tokens` 本身为 HTTP `allow`，也可写入版本 preset，注意 `lora=none` 会连带清空 `codec_opsd.lora`）。
- **落地记录**（`cb16d8e`、`522dd84`）：新增 `src/server/lora-rules.js` 与 `supportsRefLora`；`:ref` 仅 H3 音视频页开放（Ideogram 与 H3-Image 后端拦截、前端不开放），单槽（第 2 个 `:ref` 禁用选项并报错）、仅标准 LoRA；`codecopsd` 文件名自动建议 `apply:'ref'`；`ref-tokens=codec` 要求搭配 `:ref` 且强度 `>0`。验证：单测与英文翻译断言通过；实机下载 CodecOPSD **V1.0**（SHA256 `6836d3496613f806e2c3bd69b81e267c9f8741a0bb9ef24ad1ea3692ed1b79c8` 与 ModelScope 官方一致；未选 v1.5 因其要求 `lora_rows=all` 新加载器）后用官方 `tela render` CLI 配真实参考图实测参考 token 剪枝（`sheet=39/169`）并产出 361,869 字节合法 MP4；`serve` 下 `codecopsd:1:ref` + `ref-tokens=codec` 正常启动加载。
  - 实机顺带查明的上游边界：Tela 0.6.1 `serve` 的 `POST /v1/videos` 若携带图片参考 `job.refs`，会在 `ref_grant.back` 共享门内加载图片并调用 `require_host_memory`（申请独占门），触发上游账本防死锁抛错 `cannot upgrade shared ledger gate`（与插件校验、LoRA 或强度无关，释放显存重试无效；插件如实将任务标为 `failed` 并显示说明该上游锁冲突与 `first_frame` 绕过方案的本地化提示）。首帧 `first_frame`（走 options，不进 `job.refs`）已实机验证在该 `serve` 引擎上 20.26s 产出 418,573 字节合法 MP4。另观察到 4096 维的非 H3 LoRA 可凭 `transformer_blocks.*` 键名通过现有 LoRA 类型检查而在引擎启动时报 `lora_A ... expected [rank, 5376]`。后续收尾已补 LoRA 二维张量输入维度预检（提交 `2a0ed90`）：`lora-rules.js` 按上游 `strip_prefixes` / 块级别名解析到 `qkv_proj`（5376）/`out_proj`（7168）/`fc1`（5376）/`fc2`（14336）模块并核对 `lora_down`/`lora_A` 的第二维，跳过含特殊 `skip_in_cols` 兼容的 `adaln_proj.linear`（8/2688 不误伤）与非 H3 映射键；不匹配的 H3 版本在 `validateVersion` 阶段判 `invalid`，保存与启动前均拦截。

#### `GAP-P0-5` 图片批量生成产出重复图与 `n` 限制过时
- **现象与证据**：`generateImage` 以“Tela 0.5.21 supports exactly one image”为由拒绝 `n !== 1`，且请求体硬编码 `n: 1`（[src/server/engine.js#L1271-L1274](../src/server/engine.js#L1271-L1274)、[#L1291](../src/server/engine.js#L1291)）。前端串行发 `count` 次请求，每次传**同一个** `seed: modeSeed`（[src/client/tabs/image-tab.js#L236-L240](../src/client/tabs/image-tab.js#L236-L240)）：用户设置固定种子 + 张数 >1 时得到的多张图**完全相同**。另外上游把 `seed=0` 视为随机种子，插件把 `0` 当固定种子。图片卡角标写死 `'PNG'`（[src/client/tabs/image-tab.js#L762](../src/client/tabs/image-tab.js#L762)），选 jpeg/webp 后仍显示 PNG。
- **建议接入方式**：后端 `generateImage` 支持 `n` 整数 1..10（多图响应解码端已支持多图），单次请求传 `n = count` 由上游派生 `seed+i`（或保留循环但固定种子时传 `seed + index`）；UI 张数上限与 `n <= 10` 对齐。角标显示实际 `outputFormat`；可顺带暴露 `output_compression`（0–100）。
- **落地记录**（`0c2ea9e`）：`generateImage` 单次请求 `n` 整数 1..10（`n=11` 拦截）；`resolveImageSeed` 将空/`-1`/`0` 映射为非零随机基底并派生 `base+i`（与 6.0 第 8 条消除“固定种子批量重复图”的目标一致，且插件主动抽非零基底可保证返回与历史中记录的具体种子可直接复现——实机两次 `seed='0'` 得到不同随机非零种子与不同图片）；支持 `outputFormat`（`png`/`jpeg`/`webp`）与 `outputCompression`（0–100 quality，越大越清晰），前端显示画质输入与真实格式角标，引擎默认图片格式改动立即生效且不触发重启。验证：单测通过；真实 Ideogram 4.6 引擎上 `n=2` 固定种子出 2 张不同 PNG（`123456`/`123457`）、JPEG q85 出 2 个有效 `.jpg`、WebP q80 出有效 `.webp`、`n=11` 被拦截。

#### `GAP-P0-6` 运行中视频任务缺少即时取消
- **现象与证据**：长视频 `/long-film/cancel` 只置 `longFilm.cancelRequested = true`，等当前分段渲染完才在下一段循环退出（[src/server/routes/workflow-routes.js#L239-L244](../src/server/routes/workflow-routes.js#L239-L244)、[src/server/longfilm.js#L197-L202](../src/server/longfilm.js#L197-L202)）。普通视频任务没有取消入口；`/discard` 调上游 `DELETE` 后不检查 `upstream.ok` 就执行 `jobs.delete(body.id)`（[src/server/routes/media-routes.js#L91-L106](../src/server/routes/media-routes.js#L91-L106)），上游渲染若未中止会继续占用 GPU。
- **建议接入方式**：为运行中的单段视频和长视频当前段提供「取消」操作，调用上游 `DELETE /v1/videos/{id}` 并检查 HTTP 响应；在本地记录取消意图，使后续轮询遇到 404 或引擎中断时报为「已取消」而非「失败」（上游 `DELETE` 会立即删除 job 记录，见 6.0）。注意 `active_sync_renders > 0` 时上游只标记不触发 `tela_cancel` 的限制；长视频取消时同时置 `cancelRequested` 并取消当前分段 job，长视频轮询循环优先响应取消标记；`/discard` 仅对终态任务开放，运行中任务提示先取消。
- **落地记录**（`7d82401`、`539ae36`、`01cc0b7`、`f354943`）：新增 `src/server/job-cancel.js` 与 `POST /jobs/cancel`；仅在上游 `DELETE` 返回 200/404 时本地收尾为 `cancelled` 并记录一次取消历史；已完成任务返回 `alreadyCompleted` 保留成片；上游 409/502 或网络异常时先清 `cancelRequested` 再轮询真实状态，绝不伪标已取消；`pollJob` 信任真实 `200 failed/completed`；`failUnfinishedJobs` 不再跳过取消中的任务避免停引擎留下孤儿。`/discard` 对非终态任务返回 409 `JOB_STILL_ACTIVE`，终态任务上游不可达仍删本地记录并返回 `engineCleaned`。长视频 `cancelLongFilm` 唤醒睡眠定时器并立即取消当前分段，runner 各检查点统一收口 `cancelled` 且记录一次历史，新增并发双开保护。任务行 UI 在 `queued`/`in_progress` 显示防连点「取消/取消中…」按钮，`cancelled` 琥珀色显示并给「放弃」，全局状态派生对 `cancelled` 静默不弹失败 toast。另加固 `submitJob` 准备期 `jobSubmitPending` 与 `engineStartPending` 计数及会话身份复核。验证：单测（含竞态回归）与独立审查复核通过；实机 768×768×124 帧任务运行中 `/discard` 返回 409 `JOB_STILL_ACTIVE` 且上游仍 `in_progress`，`/jobs/cancel` HTTP 30ms、上游 31ms 返回 404、历史恰好 1 条 `cancelled`、`hasActiveWork=false`，取消后新任务顺利完成；长视频第 1 段真实 `in_progress` 时取消 HTTP 18ms、上游 404、仅提交 1 段、幂等二次取消返回 `alreadyStopped`。另经独立审查补齐长视频未确认停止分段闭环：`longFilmSnapshot` 透出 `cancelledWithActiveSegment` 与 `cancelUnconfirmedJobId`，长视频页显示带「重试取消当前段」按钮的提示，再次调用 `/long-film/cancel` 会针对该分段任务重试取消（返回 `segmentCancelRetried`），附路由与服务级回归测试（`f354943`）。

### P1：引擎已支持的核心模型、工作流与大块生态缺口

#### `GAP-P1-1` 像素超分仍按“停主引擎 + 独立 CLI”旧模式实现，参数面窄
- **现象与证据**：`startUpscaleUnlocked`（`upscale.js`）和批量入队函数在 `engine.child || engine.adopted` 存在时直接返回 409 `引擎正在运行，超分需要独占显存：请先停止引擎`（[src/server/upscale.js#L460-L461](../src/server/upscale.js#L460-L461)、[#L762](../src/server/upscale.js#L762)），源码注释也写明“never a `serve` request”（[#L14](../src/server/upscale.js#L14)），用户文档同步写着“需要先停主引擎”（[docs/INSTALL.md#L159](./INSTALL.md#L159)）。但引擎 `v0.6.1` 的 HTTP `/v1/videos` 已支持链式超分和省略 `model` 的独立超分（见第 3 节），会自动卸载 DiT 显存后超分。
- `upscaleLaunchArgs` 只拼 `upscaler:x{factor}:vae=...`（[src/server/upscale.js#L75-L78](../src/server/upscale.js#L75-L78)）：不支持 `:quant=bf16`（SeedVR2 7B 无法选最高参考画质 BF16），不支持 `detail`/`interval`/`color-fix`/`batch`/`overlap`/`tile`/`tile-overlap`/`noise`/`seed` 修饰符；`startUpscaleUnlocked` 忽略入参 `modelId` 与 `scale`，固定用超分页激活版本和文件名猜出的倍率（[src/server/upscale.js#L467-L488](../src/server/upscale.js#L467-L488)）。
- 下载文档只列了 RelayVSR 2x，缺 SeedVR2 权重/EMA VAE 与 RelayVSR x4 的下载指引（[docs/INSTALL.md#L78-L118](./INSTALL.md#L78-L118)、`docs/MODELS.md` 及客户端内嵌 `ModelDownloadDoc`）。
- **建议接入方式**：
  - 保留现有 CLI 独占模式作为选项，同时新增 `serve` HTTP 超分路径：独立超分在 `/v1/videos` multipart 中上传源文件并传 `upscaler=<裸文件名>:x<f>:vae=<vae 裸名>`（必要时加 `:quant=bf16` 等冒号段）；链式超分在视频/图片生成请求里直接附 `upscaler` 字段。
  - 校验 RelayVSR 权重内嵌倍率与 `:x` 严格一致（不可给 x2 权重强传 `:x4`），SeedVR2 允许 `(0,8]`；把常用修饰符做成结构化表单并序列化进 `upscaler` 字符串；超分请求可指定超分版本而非只读激活版本。
  - 补全下载目录与弹窗条目（记得同步 `src/client/i18n/en-dict.js`）。

#### `GAP-P1-2` 潜空间超分只支持 S1+S2 一种模式，TaoMate-RefVSR 2K 被规则挡住
- **现象与证据**：`buildLatentJobSpec` 固定返回 `info.id + ':' + split.s1 + '+' + split.s2 + ...`（[src/server/engine.js#L543-L569](../src/server/engine.js#L543-L569)），只支持官方拆步二采。不支持 `upscale_only`（纯放大不二采）、`refine`（`:denoise=`，上游唯一支持窗口化的二采模式）、免文件 `none:denoise=` 同尺寸精修、以及 TaoMate-RefVSR 2K。
- `latentUpscaler` 识别要求文件名匹配 `/latent[_-]?upscaler/i`（[src/server/model-config.js#L1094](../src/server/model-config.js#L1094)）且父目录名严格等于 `latent_upscale_models`（[#L1137-L1142](../src/server/model-config.js#L1137-L1142)），`buildLatentJobSpec` 也强查 `info.folderOk`（[src/server/engine.js#L553](../src/server/engine.js#L553)）。TaoMate 权重常为 `upsampler.safetensors`（靠 `spatial_residual` 张量识别），会被这里挡住。
- **建议接入方式**：把二采参数拆成模式枚举（`split` S1+S2 / `refine` / `upscale_only` / `same_size` / `refvsr`），按模式决定是否必填权重文件、是否允许 `steps`/`denoise` 及与窗口化的兼容性；TaoMate 放宽文件名限制（允许 `latent_upscale_models/` 下不含 `latent_upscaler` 字样但经 safetensors 头确认含 `spatial_residual` 的文件，或允许用户手动确认 `unknown`）；补齐互斥硬校验（`refvsr` 禁 `S1+S2`、`upscale_only` 禁 DWD、latent 二采禁 `dub`/`remake`/`facefix` 等）。

#### `GAP-P1-3` AnyFlow 2.0、LightX2V 8 步、pi-H3 LoRA overlay 缺一键配方
- **现象与证据**：`fl`/`ref` 只有 `pika`/`dwd`/`latent`/`standard` 四种 kind；`buildRecommendedStacks` 只自动挑选 Pika LoRA（[model-recipes.js#L579-L588](../model-recipes.js#L579-L588)）。`standard` 手配 AnyFlow 2 需自行写对 `euler`、`shift=12/3` 与 `:fold`（INT4/NVFP4 下还必须手改 `:branch`，否则预量化权重拒绝 fold）；LightX2V 8 步需 `euler`、`shift=6/3` 与特定 9 值 knots，UI 只有文字提示。官方 FL2VA 主推的 LightX2V 8 步在下载文档里也缺失。
- **建议接入方式**：新增 `anyflow2`（细分 T2VA/Ref2VA 校验）与 `lightx2v`（8 步）kind 与推荐 LoRA 候选/下载链接；`buildRecommendedStacks` 与 `suggestCompanionsForCheckpoint` 按 kind 推荐对应 LoRA、步数、`shift` 与 `loraApply`（INT4/NVFP4 自动 `branch`）；preset 写入规则允许 LoRA 自带 basis 头自举 knots 时留空或填官方 4/6/8 步配方；模态框对 basis 头限制“不可与 Pika/DWD/PDD 头 LoRA 混叠”。补充 pi-H3 LoRA overlay 说明（走 Video VAE、强制 `fold`、INT8/BF16 主模型）；下载说明提及 AnyFlow2 `.pt` 需 `scripts/convert_anyflow2.py` 转换。

#### `GAP-P1-4` Ref2VA 零样本静帧与 FL2VA 参考叠加被页面锁死
- **现象与证据**：`recogniseFileRole` 在 `image`/`imgedit` 页把 `isH3Fl || isH3Ref` 判为 `wrong`（[src/server/model-config.js#L993-L995](../src/server/model-config.js#L993-L995)），阻止用 Ref2VA 直出 4–8MP 静帧（上游 `--frames 1` 25 步 `shift=3/3` 或 Pika 6 步 2MP）。`fl` 页表单不展示参考图/视频槽，而上游 FL2VA 支持首尾帧与 `--ref` 混用。
- **建议接入方式**：在 `image`/`imgedit` 允许 Ref2VA 作为可选基础模型（或在 `image` 增加 `ref2va` kind），选中 Ref2VA 时提交固定 `frames=1`、25 步 `shift=3/3`（Pika 时走 Pika 曲线），后端按 checkpoint 子类型下发正确尺寸默认（静帧推荐 4–8MP 区间而非 16MP）；`fl` 页放开可选 `refs`/`audios` 参考输入（注意 FL2VA 的音频/参考语义与 Ref2VA 差异，做好 `ref` 页现有的变体软提示对齐）。

#### `GAP-P1-5` ControlNet-Union、RefMod、Dials 三块生态未接入
- **现象与证据**：`controlnet` 与 `refmod` 虽列在 `MODEL_PATH_KEYS`（[src/server/model-config.js#L351-L354](../src/server/model-config.js#L351-L354)），却不在任何 `PAGE_DEFS.roles` 中，也没有 `files` 槽位或 UI 控件；版本归一化逻辑会把 `params` 里键名命中 `MODEL_PATH_KEYS` 的项直接跳过丢弃（[src/server/model-config.js#L444-L447](../src/server/model-config.js#L444-L447)），因此即使手动写 `params.controlnet` 也保存不下来。`extraArgs` 白名单未放行 `--controlnet`/`--control`；`--dial`/`--refmod` 即便手塞进全局 `extraArgs` 也只能全局固定，无法按任务切换。
- **建议接入方式**（按第 3 节 HTTP 策略拆分，不需要开 `--allow-local-paths`）：
  - **ControlNet**：新建纯逻辑模块（如 `src/server/controlnet.js`）负责互斥矩阵校验与参数序列化，配 `node:test` 单测并加入 `package.json` `scripts.test`。版本/任务增加 `controlnet` 角色扫描 `model_patches/` 识别 `minimax_h3_fun_controlnet_union`；通过启动参数 `--controlnet <basename>[:strength[:start[:end]]]`（或请求 `options` 中裸名 `controlnet=...`，`bare_model_id`）下发，并在 `submitJob` 的 multipart 中追加 `control` 文件 part（`upload_only`）。UI 明确提示需提供**已预处理好的**控制图/视频（pose/depth/canny，引擎不做预处理），并硬校验：pruned H3 音视频 DiT（非 H3-Image/Ideogram）、`dit=int8|bf16`、不与 `step-cache`/`reuse`/`ref-cache`/`window-frames`/`pcrg`/`canvas`/`dub`/`slg`/`spectral`/`:ref` LoRA/latent 二采拆段或 refine 同开。
  - **RefMod**：后端封装 `tela refmod` 子命令（烘焙到模型根 `refmods/`，无需加载主 DiT）与 `GET /v1/refmods` 代理路由；任务/版本增加 `refmod` 选择，按请求通过 `options` 传 `refmod=<裸名>:<strength>:<copies>`（`bare_model_id`，`refmods/` 子目录；`strength` 0–1、`copies` 1–10）。支持 Viggle Swap 用视觉 RefMod 替代图像参考时同步放宽 Remake 的参考图必填校验。
  - **Dials**：扫描 `dials/` 与 `loras/dials/`，提供多选 + 强度/`:hold` 编辑，仅对 H3 家族开放（Ideogram `supports_dials=false` 禁选）；按请求通过 `options` 传裸名 `dial=<name>:<strength>[:hold]` 或顶层 `dials` 字段。

#### `GAP-P1-6` 视频局部重绘、`dub` 配音、音频窗口锁定、`extend` 续写未接入
- **现象与证据**：`submitJob` 的 multipart 字段只有 `prompt`/`size`/`frames`/`seed`、`first_frame`/`last_frame`、`latent_upscaler`、`refs` 与 `options:["audio=<mode>"]`（[src/server/engine.js#L964-L1032](../src/server/engine.js#L964-L1032)）：
  - `repaint` 页固定走 `/v1/images/edits` 输出静态 PNG（[src/server/engine.js#L1409](../src/server/engine.js#L1409)），无法输出局部重绘后的 MP4。
  - `audio` 只接受 `forced`/`generate`/`none` 三种模式，非 `ref` 页遇到 `audios` 会强制改回 `generate`（[#L1002](../src/server/engine.js#L1002)），不支持 `forced:START-END` 片段锁音，也不支持 `dub`（无损重配音）和 `extend` 续写上传。
- **建议接入方式**（全部无需 `--allow-local-paths`）：
  - 视频局部重绘：在 `ref` 或新增视频 inpaint 入口提交 `/v1/videos`，multipart 传 `canvas`（底片视频或图片文件）+ `mask`（蒙版图片文件）+ `options` 或顶层字段传 `denoise`、`diff-diffusion`、`facefix`（注意 `mask`/`facefix`/`denoise<1` 需 `canvas`，`facefix` 禁与 `pins`/`first`/`last`/`remake` 同开，与 `spectral` 互斥）。
  - `dub`：multipart 传 `dub` 视频文件字段；预检禁与 `canvas`/`mask`/`extend`/DWD/latent-upscaler/pixel-upscaler/`spectral`/`audio=none` 同用。
  - 外部音频局部锁定：把音轨作为 `audios`/`ref` 上传并允许 `audio` 传 `forced:START-END` 格式（正则校验秒数区间合法、`START < END`）。
  - `--extend`：multipart 允许重复 `extend` 文件字段（或 latent 文件配合 `:frames:at=...` 修饰），并处理超长上传体积（客户端注意 `serve` 请求体上限与 base64/multipart 大小，必要时用 multipart 而非 base64）。

#### `GAP-P1-7` 长视频走 ffmpeg 拼接，未用原生窗口化与 `shots` 故事板
- **现象与证据**：长视频 AI 拆段每段硬限 `5+17k <= 362` 帧（约 15.08 秒，[longfilm-harness.js#L21-L39](../longfilm-harness.js#L21-L39)，低于单次 Spark 651 帧上限）；执行时每段独立提交且 `refs: []`、`audios: []`、`audio` 默认 `generate`（[src/server/longfilm.js#L254-L256](../src/server/longfilm.js#L254-L256)），靠抽尾帧做下一段首帧再 `ffmpeg concat` 拼接，不带参考身份锚点。
- **建议接入方式**：保留现有 AI 分镜与 ffmpeg 拼接作为兼容模式，新增基于引擎原生能力的执行器：
  - **原生窗口模式**：单任务传 `window-frames`/`window-overlap`/`window-blend`（如 `warmup:4:5` 或 `average`）/`window-rope`（均 HTTP `allow`）与 `||` 分隔的分窗提示词、`:w` 窗口参考修饰符，让引擎单流式会话恒定显存生成无拼接缝长片。注意 `window-frames` 禁与 `spectral`/DWD/ControlNet/部分二采模式同用。
  - **`shots` 故事板模式**：单次 `POST /v1/videos` 传 `shots` JSON 数组（最多 64 镜头，注意与顶层 `prompt` 互斥，由 shots 承载各镜头 prompt），配置 `chain` 自动衔接尾帧；同时给分段补上参考图与角色一致性参考。
  - 长视频目前只挂 `fl` 页版本，可考虑允许挂 Ref2VA 版本以支持参考角色长片。

#### `GAP-P1-8` 未使用 `remix` 与实时预览帧 / SSE
- **现象与证据**：插件未给 `serve` 开 `preview`，`submitJob` 不传 `preview`，只靠 `index.js` 定时器约每 2 秒 `pollJob` 拉取任务 JSON（[index.js#L202-L226](../index.js#L202-L226)）。`tela serve` 支持 `preview` 字段（[routes.cpp#L936-L960](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/routes.cpp#L936-L960)）和 `/v1/videos/{id}/preview`（带 `X-Tela-Preview-Step/Steps` 头）、`/events` SSE，以及 `POST /v1/videos/{id}/remix`。
- **建议接入方式**：为版本或引擎设置增加 `preview` 开关（默认关以免增加显存/开销），开启时请求 `/v1/videos` 带 `preview=on` 并在任务进度卡片里按 step 拉取 `/preview` 或订阅 `/events`；视频库已完成任务卡片增加「重混（remix）」按钮，调用 `/remix` 并继承源模型与参数（注意 remix 源任务必须先 `completed`）。优先级低于模型适配本身。

#### `GAP-P1-9` Ideogram 参数边界未预检、缺低显存编码器套组与 `snapback` 提示
- **现象与证据**：`generateImage` 只检查尺寸字符串格式 `^\d{2,5}x\d{2,5}$`（[src/server/engine.js#L1277](../src/server/engine.js#L1277)），未检查 Ideogram 的 16 倍数、`256..8192`、面积 `<=4096x4096`、比例 `<=6:1` 与参考图总 token `<=20480`（H3 也未查 32 倍数）。`IDEOGRAM_TIER_ORDER` 只含 `int8`/`bf16`（[model-recipes.js#L34](../model-recipes.js#L34)），一键推荐不提供 `int4`/`w4a8`/`nvfp4` 文本编码器套组。`snapback` 在无 `canvas` 且输出尺寸 == `refs[0]` 尺寸时才生效，UI 默认尺寸常不等于首参考图尺寸，勾选后静默无效。
- **建议接入方式**：在 `engine.js` 预检或独立纯函数模块中按 `session.kind === 'ideogram4'` 校验几何与参考 token 预算（超限报可读中文/英文错误并给出建议尺寸）；`image` 页支持 `imageVae` 填 `auto` 或留空（上游默认 auto 回退）；`IDEOGRAM_TIER_ORDER` 增加低显存 text 档（DiT 仍只 `int8`/`bf16`，`text` 允许 `w4a8`/`int4`/`nvfp4`/`nvfp4a8` 并按 `supportsNvfp4` 过滤）；`snapback` 勾选且尺寸不匹配时提示“将输出尺寸设为第一张参考图尺寸”并提供一键匹配。

### P2：硬约束校验不全、LoRA/参数细节缺陷与一致性/文档问题

#### `GAP-P2-1` GPU 量化硬件红线未强制、文件名识别易绕过、不扫 HF 缓存
- **现象与证据**：`engine-settings.js` 枚举允许 `dit=w4a4`、`vae-video-dec=int4`、`attn=fp4`、`text=nvfp4` 等（[engine-settings.js#L14-L20](../engine-settings.js#L14-L20)），但校验函数只做枚举白名单检查（[#L288-L294](../engine-settings.js#L288-L294)），不结合 GPU `compute_cap` 拦截。上游官方硬件门禁（[minimax-h3.md#L219](https://github.com/sfumato-ai/tela/blob/v0.6.1/skills/tela/models/minimax-h3.md#L219) 与 [#L265-L267](https://github.com/sfumato-ai/tela/blob/v0.6.1/skills/tela/models/minimax-h3.md#L265-L267)）：
  - `dit=w4a4` 与 `vae-video-dec=int4` 不可在 Blackwell `sm_120`/`sm_121` 上使用（`s4x4` MMA 在 `sm_90+` 移除；`vae-video-dec=int4` 在代码层对 `cc >= 9.0` 直接抛错，[h3/options.cpp#L1229-L1235](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/options.cpp#L1229-L1235)）；
  - `nvfp4`/`nvfp4a8`/`attn=fp4` 不可在 Ampere/Ada（`sm_86`/`sm_89`）上使用；官方 H3 NVFP4 权重标注架构为 `sm_120`/`sm_121`（`minimax-h3.md#L201`）。
  VAE 文件名带 `int4` 时插件自动推 `vae-video-dec=int4` 会在上述 `cc >= 9.0` 显卡上触发拒绝。模型识别只靠文件名正则，改名后的编码器或第三方 NVFP4 H3-Image 会落入 `unknown` 被人工确认绕过 `wrong` 硬拦截。候选扫描不覆盖 `HF_HUB_CACHE`/`HF_HOME`，也不支持上游启动参数支持的 HF/Civitai URL（[SKILL.md#L77-L89](https://github.com/sfumato-ai/tela/blob/v0.6.1/skills/tela/SKILL.md#L77-L89)）。
- **建议接入方式**：`validateEngineOptions`/`updateEngineOptions` 增加 `gpu` profile 参数（项目已采集 `compute_cap`），在后端硬拦硬件不支持的 quant 组合并同步在引擎设置 UI 禁用对应选项；`inspectSafetensors` 除容器头外读取 safetensors header JSON 中的 tensor keys/shapes 与 `__metadata__.quantization`，用于识别 `has_audio`、`spatial_residual`（TaoMate）、预量化类型与 H3-Image/音视频变体；扫描根补充 HF Hub 缓存快照目录；模型槽支持填入 HF/Civitai URL 时改写为启动 `--checkpoint`/`--lora` 参数（由引擎在启动阶段下载，而非 HTTP）。
- **落地记录（部分落地）**（`38cc58a`）：本批范围内「GPU 量化硬件门禁」已全部落地——`engine-settings.js` 新增 7 个 part 精确上游枚举 `QUANT_PART_TYPES`、`validateQuantSpec`、`parseComputeCapSm`、`quantHardwareIssuesForMap`：按 6.0 第 5 条口径拦截 `dit=w4a4`/`vae-video-dec=int4` 于 `sm_90+`、限制 `nvfp4`/`nvfp4a8`/`fp4` 于 `sm_120`/`sm_121`、限制 `attn*` `fp8` 于 `sm_89+`（`computeCap` 未知时不硬拦硬件、仅查枚举）；`POST /settings` 保存、`extraArgs` 中 `--quant` 解析、引擎 `spawn` 前 `assertServeQuantSupported`（含文件名自动推断 `int4` 解码 + 实时遥测复查）三路拦截；设置弹窗禁用红线选项并加中英「当前显卡不支持」后缀、显示 computeCap 提示与实时警告；中英文消息经 `EN_DICT` 精确翻译。剩余未做子项（属本条其它部分）：HF 缓存（`HF_HUB_CACHE`/`HF_HOME`）扫描接入候选与套组；模型槽 `hf://` 及 HF/Civitai URL 输入；泛化张量 header 变体识别（用 tensor shapes/dtypes/`__metadata__` 识别改名后的量化主模型与编码器变体，替代纯文件名判定）。

#### `GAP-P2-2` LoRA 强度 `0`/负数被篡改；未拦 LoHa/DoRA 的 `:branch`
- **现象与证据**：`normaliseLora` 把非正强度统一改成 `1`（[src/server/model-config.js#L420-L424](../src/server/model-config.js#L420-L424)）；`normalisePresetLoRA` 把 `<= 0` 的强度改成 `'1'`（[src/server/model-config.js#L228-L230](../src/server/model-config.js#L228-L230)）。上游支持 `0`（临时禁用）和负强度。此外预量化只拦 `fold`，未拦上游同样禁止 `:branch` 的 LoHa/DoRA/full-rank `.diff`（[lora/stack.cpp#L708-L741](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/lora/stack.cpp#L708-L741)）。
- **建议接入方式**：强度仅拒绝非有限数值（`!Number.isFinite(n)`），允许 `0` 与负数，并同步修复 `normaliseLora`、旧 preset 保存、`splitLegacyLoraSpec` 与运行时 `engine.js` `loraSpecValue` 四处（详见 6.0）；对 `:branch` 增加 LoHa/DoRA/full-rank `.diff`/`.diff_b` 的拦截（读取 safetensors header 键结构做准确硬拦截，文件名特征只做辅助提示，LoKr 允许），提示改用 `:fold`（INT8/BF16）或先用 `tela quantize --lora` 烘焙。
- **落地记录**（`cb16d8e`）：`normalizeLoraStrength`/`loraStrengthText`/`serializeLoraSpec` 统一四处与旧 preset 解析，`0` 与负数原样保留并恒输出三段 `file:strength:apply`（仅非有限值回退默认）；读取 safetensors header 键由 `classifyLoraTensorKeys` 判定 LoHa/DoRA/`.diff`（含 `.diff_b`）禁 `branch`、LoKr 放行，并保留低档位预量化禁 `fold`；提示文案按中英双语精确翻译（含文件路径后缀行）。验证：单测与真实 `runtime.js` 英文环境测试通过；实机 `DANCE-minimax-h3.safetensors:0:fold` 与 `:-0.5:fold` 均在真实 `tela 0.6.1` 启动横幅确认加载（`DANCE-minimax-h3 0.0 fold`、`DANCE-minimax-h3 -0.5 fold`）。

#### `GAP-P2-3` `spectral` / `guidance` / `slg` / `knots` 预检不全
- **现象与证据**：
  - `showNativeInference` 包含 `fl`（含 `latent` 二采）、`ref`（含 `latent`）、`remake`、`scene` 与非 Ideogram `repaint`（[model-config-modal.js#L1305-L1306](../src/client/modals/model-config-modal.js#L1305-L1306)），`spectral` 下拉对它们全部开放（[#L1398](../src/client/modals/model-config-modal.js#L1398)）。但上游 `check_spectral` 禁与 `latent-upscaler`（二采任务必传）、`remake`、`keyframe-until>0`、`canvas`/`mask`/`facefix`/`denoise<1`、`dub`、`window-frames`、`extend`、`controlnet`、`slg`、非线性 `guidance`、非白名单 sampler 同用（[h3/options.cpp#L1039-L1067](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/options.cpp#L1039-L1067)）。
  - `guidance`（非线性）需要 `cfg>1`，H3 `cfg>1` 又要求非空 `prompt-neg`；`slg` 与 ControlNet 互斥；`remake`/`scene`/`repaint` 的 `cfg` 只查 `>=0`（[src/server/model-config.js#L1389](../src/server/model-config.js#L1389)）。
  - `remake`/`scene`/`repaint` 的 knots 用 `normalizeKnotText` 判错（[#L1386](../src/server/model-config.js#L1386)），该函数只验证“是数字列表”（[#L101-L113](../src/server/model-config.js#L101-L113)），不查 `[0,1]`、严格递减和末值 `0`（正确的检查在 `knotsValid` [#L115](../src/server/model-config.js#L115)）。
- **建议接入方式**：抽取统一的推理参数交叉校验函数（放在独立模块供 `validateVersion` 和 `submitJob` 调用），覆盖 `spectral` 全量互斥表、`cfg>1 -> prompt-neg` 非空、`guidance`/`slg` 前置条件；`validateVersion` 第 1386 行改用 `knotsValid`；UI 在选中 `spectral=on` 或冲突 kind 时禁用并隐藏/提示不兼容组合。
- **落地记录**（`7567f19`、`539ae36`）：新增纯模块 `src/server/inference-rules.js`（前后端共用，零 Node 内置依赖）实现 `parseSpectralSpec`/`parseGuidanceSpec`/`parseSlgSpec`/`analyzeSpectralCompatibility`/`checkInferenceRules`/`knotsValid` 等；`spectral` 值只接受合法 `off`/`on`/`speed`（空字符串省略），互斥判定严格对齐上游 `needsCfg`/`has_slg`/`auto` 等非激活语义；`cfg>1` 要求非空 `prompt-neg`、非线性 `guidance` 需 `cfg>1`、`slg` 禁 `controlnet`、`window-frames` 交叉限制；`remake`/`scene`/`repaint` 改用 `knotsValid`；Ideogram 屏蔽 H3-only `spectral`/`guidance`/`slg`/`ref-tokens`。`validateVersion` 以 `presetLinesToParams(versionPresetLines(...))` + `extraArgs` 计算有效参数与 `submitJob`/`generateImage`（抛 400 `INFERENCE_PARAMS_INVALID`）双路执行。UI 在 `latent`/`repaint` 禁用 `spectral` `on`/`speed` 并显示锁定原因，其他冲突组合显示冲突列表与一键「关闭 spectral」按钮；复合错误按 ` ‖ ` 分隔并在英文模式逐条精确查表翻译（测试覆盖内部含 `；` 的消息）。验证：单测、真实 `runtime.js` 英文测试与隔离 UI 中英文截图检查通过。

#### `GAP-P2-4` 非 Ideogram 图生图/重绘 `videoVae` 必填性不一致
- **现象与证据**：
  - `requiredRolesFor` 把 `imgedit`/`repaint` 返回为 `['checkpoint', 'textEncoder', 'imageVae']`（不含 `videoVae`，[src/server/model-config.js#L588](../src/server/model-config.js#L588)）；
  - `analyzeVersionCompatibility` 只对 `imgedit` 缺 `videoVae` 发软警告，漏掉 `repaint`（[model-recipes.js#L764](../model-recipes.js#L764)）；
  - `stackRolesFor` 包含 `videoVae`（[model-recipes.js#L470](../model-recipes.js#L470)），但 `buildRecommendedStacks` 把 `repaint` 的 `videoVae` 放进 `optionalRoles` 视为可选（[model-recipes.js#L556](../model-recipes.js#L556)）。
  - 上游事实：**任何非 `prompt_only` 的参考图/首尾帧/底图/canvas 编码都走 `ensure_video_enc()`（Video VAE 编码器）**（[codecs.cpp#L1115-L1216](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/codecs.cpp#L1115-L1216)），`imageVae` 只负责 `video_t == 1` 的最终静帧解码（[#L510-L511](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/codecs.cpp#L510-L511)）。
- **建议接入方式**：统一规则：非 Ideogram 的 `imgedit`（带参考图）和 `repaint`（带 canvas/底图）必须有 `videoVae`（若两者都无参考素材的纯文生图模式才可用 Video VAE 解码替代）；`requiredRolesFor`、`stackRolesFor`/`optionalRoles` 与 `analyzeVersionCompatibility` 三处按同一规则收敛，避免推荐卡片显示“已就绪”但提交时报 `video VAE encoder not found`。
- **落地记录**（`7567f19`、`522dd84`、`f354943`）：`requiredRolesFor`、`stackRolesFor`/`buildRecommendedStacks`（移出 `optionalRoles`）、编辑器 `editorFileRoles`（`required: true`）与 `summaryFieldsFor` 摘要卡统一为非 Ideogram `imgedit`/`repaint` 必填 `videoVae`（Ideogram 4.6 例外使用 Flux.2 VAE），移除 `analyzeVersionCompatibility` 中的旧软警告避免矛盾重复提示；保存校验与提交预检双路拦截，弹窗字段下方提示、应用内说明文档与 `DETAIL`/`INSTALL`/`MODELS`/`AGENT` 中英文用户文档同步改为必填表述。验证：单测与隔离 UI 中英文截图检查通过。

#### `GAP-P2-5` 参考数量截断、修饰符与 `pins` 预检缺失、Remake UI 自限过严
- **现象与证据**：`submitJob` 把 `refs` 截断为 9 个、`audios` 截断为 4 个（[src/server/engine.js#L985](../src/server/engine.js#L985)、[#L988](../src/server/engine.js#L988)），上游各支持 **16** 个；所有参考混塞进同一 `ref` multipart 字段（[#L1029](../src/server/engine.js#L1029)），不支持按参考指定 `:0.5mp`/`:match`/`:max`/`:prompt`/`:w` 修饰符。`pins` 只在表单字符串非空时透传（[#L1011](../src/server/engine.js#L1011)），不预检 pin 条目数与参考图数量是否一致（上游不一致直接报错）。Remake 前端强制源视频必须精确 24fps（误差很小）且原始帧数本身满足 `17n+5`（[src/client/tabs/remake-tab.js#L258](../src/client/tabs/remake-tab.js#L258)、[#L293](../src/client/tabs/remake-tab.js#L293)），上游其实会自动重采样帧率并按目标输出帧数对齐 `17k+5`。
- **建议接入方式**：上限提升到 16/16（UI 槽位同步放宽并确认窄屏布局）；参考列表支持可选修饰符，走 multipart 时把修饰符编码进文件名或使用 JSON `data:` URI + 对象格式 `{"data":...,"size":...,"window":...,"prompt_only":...}` 放 `images`/`videos`/`audios` 字段（切勿给 base64 字符串直接拼 `:size` 后缀）；提交前校验 `pins` 数量与非 prompt 图像参考数一致；Remake 放宽客户端对原始帧数 `17n+5` 的硬限制（保留一键转 24fps/裁剪工具作为可选优化），改为校验引导视频时长足以覆盖目标 `frames`。

#### `GAP-P2-6` 全局 `extraArgs` 绕过页面校验、`metadata` 误导、`POST /jobs` 不查会话、文档过时
- **现象与证据**：
  - 全局 `extraArgs`（白名单含 `--window-frames`、`--ref-tokens` 等，[engine-settings.js#L56-L63](../engine-settings.js#L56-L63)）拼进所有 `serve` 启动命令，但版本保存时不检查版本 preset 是否与全局 `extraArgs` 冲突（例如全局 `--window-frames` 叠加到 DWD 或 `spectral` 版本）；`extraArgs` 中手写的 `--quant` 值也不走枚举校验。
  - `metadata` 被写入 `buildEngineServeArgs`（[engine-settings.js#L417](../engine-settings.js#L417)），但 `tela serve` 不写 RenderSpec 元数据（`http.cpp#L360` 传 `{}`），该选项只对插件的 CLI 独立超分 `tela render` 生效。
  - `POST /jobs` 直接把请求发给当前 `serve` 会话（[src/server/routes/workflow-routes.js#L19](../src/server/routes/workflow-routes.js#L19)），不像图片接口那样确保当前会话匹配目标版本配置指纹；外部直接调 API 时可能把 `fl` 请求发给正在运行的 `ref` 或图片引擎。
  - 文档标称测试版本停留在 `0.5.26`（[README.md#L41](../README.md#L41)、[docs/INSTALL.md#L35](./INSTALL.md#L35)），`docs/DETAIL.md` / `docs/AGENT.md` 仍有“超分需停引擎”、“运行中不可取消”、“外部音轨 HTTP 不支持”等过时结论（注意 AGENT.md 的中文/英文两份与客户端内嵌 `GuideDoc` 同步更新）。
- **建议接入方式**：保存版本时把全局 `extraArgs` 解析后的参数纳入交叉冲突预检，并校验 `extraArgs` 中 `--quant` 的 part/type 枚举；设置 UI 为 `metadata` 加注“仅独立超分渲染生效（`serve` 不写元数据）”或由插件侧自行记录 sidecar（插件 `history.json` 已存参数，可复用）；`POST /jobs` 提交前校验当前引擎会话与请求版本的 fingerprint（不匹配时触发 `ensureEngine` 切换或明确返回 409）；将引擎测试基线更新到 `0.6.1` 并做一次 `npm test` + 隔离环境实测回归。
- **落地记录（部分落地）**（`49a58bf`、`7d82401`、`539ae36`、`f354943`）：本批范围（`metadata` 与 `POST /jobs` 会话校验 + `extraArgs --quant` 门禁）已落地：`metadata` 移出 `buildEngineServeArgs` 与 `engineLaunchSignature`（保留在 `RENDER_COMPAT_FLAGS`/`buildEngineRenderArgs` 供独立超分 `tela render` 使用），设置 UI 标签改为「元数据写入（仅独立超分生效）」并附不重启引擎说明；`parseExtraArgs` 的 `managedMap` 与设置 UI `conflictPairs` 移除 `--metadata` 重复冲突；`POST /jobs` 校验目标 `page`/`versionId`（未知返回 400 / `TARGET_VERSION_NOT_FOUND`），核对 `session.fingerprint` 与 `engineLaunchSignature`，不一致经串行 `startEngine` 安全切换（忙时 409），整段路由包在 `jobPostChain` 串行执行，`submitJob` 内部在 POST `/v1/videos` 前复核子进程与会话对象未变；`extraArgs` 中 `--quant` 枚举与硬件门禁已随 `GAP-P2-1` 落地。另经独立审查补齐 HTTP 契约一致性（`f354943`）：`POST /model-config/save` 透传 `body.dryRun`（`dryRun: true` 只校验不写盘）并在校验失败时返回 `code: 'MODEL_CONFIG_INVALID'` 与 `details`（附该路由单测）；图片生成 HTTP 接口同步透传 `INFERENCE_PARAMS_INVALID` `code`（预检拦截本身已有提交前服务级测试覆盖）。剩余未做子项：`extraArgs` 其它参数与版本 preset 的全量交叉冲突预检矩阵；文档 `0.5.26` 基线字样全量刷新为 `0.6.1` 与超分/外部音轨等其余结论的全量同步（本批仅同步第一批已改变行为的段落）。

---

## 6. 建议落地批次与工程约束

### 6.0 实施前源码复核勘误与批次范围口径（2026-12-29 二次核对）

本节依据 `v0.6.1` tag 源码树与 `f606750` 逐文件复核结果写成（已对文中全部 71 个 GitHub 源码链接做存在性核对，仅 `native/src/models/h3/lora/stack.cpp` 路径不存在，已改为 `native/src/lora/stack.cpp`）。本机实测环境：`tela.exe 0.6.1 (abi v5)`、RTX 5070 Ti（`compute_cap=12.0`，16 GiB 显存）。当本节与原条目 prose 有出入时，以本节核实的源码行为为准。

1. **LoRA 强度改写有 4 处（另含旧 preset 保存）**：除 `normaliseLora`（`model-config.js`）与旧 preset `loraStrength` 外，`splitLegacyLoraSpec` 的正则不支持负号且 `Number(...) || 1` 吞掉 `0`，真正拼 `--lora` 启动参数的 `engine.js` `loraSpecValue` 也把 `strength <= 0` 改成 `1`。必须全部统一为「仅拒绝 `!Number.isFinite(n)`」。
2. **`:ref` 通道精确机制**：`lora::Apply` 只有 `fold`/`branch`（[lora.h#L24-L25](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/lora/lora.h#L24-L25)），两段式 `file:ref` 在普通 `apply_lora` 处因 `ref` 不是合法枚举值报错；三段式 `file:strength:ref` 经 `apply_lora` 写入 `opts.extra`（[engine/options.cpp#L35-L61](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/engine/options.cpp#L35-L61)），再由 `apply_ref_lora` 存入 `options.codec_opsd.lora` 与 `lora_strength`，后写覆盖前写，且 `lora=none` 会连带清空 `codec_opsd.lora`（[h3/options.cpp#L337-L348](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/options.cpp#L337-L348)、[#L628-L630](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/options.cpp#L628-L630)）。`:ref` 加载器要求每个命中的目标槽恰好解析出 1 个标准 `lora` 因子（[h3/ref_lora.cpp#L139-L143](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/ref_lora.cpp#L139-L143)），LoKr/LoHa/DoRA/`.diff` 在 `:ref` 下都会报错；并且必须匹配参考行模块（`dims.ref_block_prefix`，文件不匹配时报 `contains no ... LoRA weights`）。`ref-tokens=codec` 硬要求 `:ref` 存在且 `lora_strength > 0`（[h3/pipeline.cpp#L301-L306](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/pipeline.cpp#L301-L306)）。
3. **LoHa/DoRA/`.diff` 与 `:branch` 的真实条件**：`Linear.branch` 默认是 `BranchKind::kernel`（[lora.h#L28](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/lora/lora.h#L28)、[#L41](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/lora/lora.h#L41)），`reject_branch_kernel`（[lora/stack.cpp#L708-L741](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/lora/stack.cpp#L708-L741)）在 `apply == branch && lin.branch == kernel` 时拒绝 LoHa、DoRA、full-rank `.diff` 及 `.diff_b`（`bias` 非 `has_bias` 时另有分支）。H3 块级 GEMM 属于 kernel 分支，因此 LoHa/DoRA/`.diff` 选 `:branch` 在主注意力/MLP 目标上**不论主模型精度都会被拒**；LoKr（`has_kron`）不在拒绝列表内。识别 LoHa 用 `hada_w1`/`hada_w2` 等 Hadamard 键、DoRA 用 `.dora_scale` 键、full-rank 用 `.diff`（排除伴随 `.diff_b`），以 safetensors header 实际键名为准。
4. **DWD 硬约束精确依据**：pruned 的代码判据是 checkpoint 含 `adaln_t_table` 张量（[h3/step_head.cpp#L218-L222](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/step_head.cpp#L218-L222)、[dit_weights.cpp#L260-L262](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/dit_weights.cpp#L260-L262)），比文件名 `pruned` 更可靠；自量化 INT4（含 W4A8/W4A4 自包含格式）和自包含 NVFP4 拒绝 adapter overlay（[dit_weights.cpp#L627-L654](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/dit_weights.cpp#L627-L654)）；窗口化 MultiDiffusion 禁 DWD（[h3/pack.cpp#L1343-L1344](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/pack.cpp#L1343-L1344)）；DWD 禁 `cfg > 1.0`（[#L1298-L1299](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/pack.cpp#L1298-L1299)）与 `dub`（[pipeline/inpaint.cpp#L71-L72](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/pipeline/inpaint.cpp#L71-L72)）。官方步数为 2 / 4 / 8（[minimax-h3.md#L279](https://github.com/sfumato-ai/tela/blob/v0.6.1/skills/tela/models/minimax-h3.md#L279)）。
5. **GPU 量化硬件门禁精确矩阵**：`dit=w4a4` 与 `vae-video-dec=int4` 走 `Format::int4` + `Path::base` 判定，在 `cc >= 90`（即 `compute_cap >= 9.0`：sm_90 Hopper、sm_120/sm_121 Blackwell；**不含** sm_89 Ada）被拒（[gpu/profile.cpp#L118-L126](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/gpu/profile.cpp#L118-L126)、[h3/options.cpp#L1231-L1237](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/models/h3/options.cpp#L1231-L1237)）。`nvfp4` / `nvfp4a8`（`dit` 或 `text`）以及 `attn` / `attn-dense` / `attn-sparse` 的 `fp4` 要求 `has_fp4`，而 `has_fp4` 严格等于 `cc == 120 || cc == 121`（[gpu/profile.cpp#L63](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/gpu/profile.cpp#L63)、[#L127-L130](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/src/gpu/profile.cpp#L127-L130)）。另外 `buildServeArgs` 对 `vae-video-dec` 有按 VAE 文件名推断 `int4` 的逻辑（`engine.js` `videoDecodeQuant`），门禁必须同时管住显式设置、自动推断结果和 `extraArgs` 里的 `--quant`，并在引擎启动前兜底复检（防换卡/旧配置绕过）。
6. **即时取消的真实语义与 404 陷阱**（[serve/jobs.cpp#L286-L311](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/jobs.cpp#L286-L311)）：`DELETE /v1/videos/{id}` 会立即把任务从 `jobs`、`queue`、`job_order` 中删除并返回 200，后续 `GET /v1/videos/{id}` 得到的是 **404** 而非 `failed`；`active_sync_renders` 统计的是同步渲染守卫（`SyncRenderGuard` / `begin_render`）计数，视频工作线程渲染另计 `active_video_renders`（[#L145-L165](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/jobs.cpp#L145-L165)），因此只有并发同步图片渲染在跑时 `trigger_cancel` 才为 `false`（只标记不触发 `tela_cancel`）。插件取消时必须记录本地取消标记，轮询/长视频循环遇到 404 或取消错误时按「已取消」收尾，不能误报任务失败或触发失败 toast。
7. **`preview` HTTP 支持澄清（供第三批，第一批不改）**：虽然通用选项表把 `preview` 标为 `HttpPolicy::deny`（`engine/options.cpp#L454`），但 `serve` 有专门分支处理：顶层/JSON/multipart `preview` 经 `validate_http_preview` 接受布尔或 `off`/`on`/`auto`/`linear`/`vae`（禁路径与 URL，见 [serve/http.cpp#L110-L124](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/http.cpp#L110-L124)、[serve/routes.cpp#L955-L960](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/routes.cpp#L955-L960)、[#L1028-L1036](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/routes.cpp#L1028-L1036)），未显式开启时服务端默认 `preview=off`（`serve/http.cpp#L507`）。因此 P1-8 按请求传 `preview` 的方向是成立的，切勿误改成只能启动开启。
8. **`knots` 与 `seed=0` 精确口径**：上游 `parse_knots` 只检查首值 `<= 1`、末值 `>= 0` 且严格递减（`h3/options.cpp#L56-L63`），并不强制末值为 `0`；插件 `knotsValid` 额外要求末值为 `0` 属于更严的安全子集，第一批保留该口径不变（与既有测试/曲线一致），只修 `remake`/`scene`/`repaint` 误用宽松 `normalizeKnotText` 的问题。图片接口在 `seed=0` 时每张调 `random_seed()`、非零时按 `base_seed + i` 派生（[serve/routes.cpp#L887-L905](https://github.com/sfumato-ai/tela/blob/v0.6.1/native/apps/tela/serve/routes.cpp#L887-L905)）；视频侧 `http.cpp#L328` 同样把 `seed=0` 视为随机。插件图片侧落地口径（`GAP-P0-5` 落地记录一致，保留不改）：`resolveImageSeed` 把空/`-1`/`0` 解析为一个随机抽出的非零整数 `base` 并作为显式 `seed` 下发，由上游按 `base+i` 派生同批各张种子——这样既能避免“固定种子批量出重复图”，又保证历史记录与实际返回的具体种子可直接复现（若把 `0` 原样透传给上游，历史里记下的 `0` 无法复现该批图片）；显式非零种子同样按 `seed+i` 派生。

**第一批范围边界（防止部分子项被误标为整条 `已落地`）**：
- **全量落地（标 `已落地`）**：`GAP-P0-1`、`GAP-P0-4`、`GAP-P0-5`、`GAP-P0-6`、`GAP-P2-2`、`GAP-P2-3`、`GAP-P2-4`。
- **部分落地（标 `部分落地`）**：
  - `GAP-P2-1` 本批只做 **GPU 量化硬件门禁**（后端 `validateEngineOptions` + GPU profile 校验、引擎启动参数组装兜底、`extraArgs` 中 `--quant` 枚举与硬件红线校验、设置 UI 禁用与中英提示）。HF 缓存扫描、HF/Civitai URL 模型槽不在本批；safetensors header 仅补充本批校验必需的轻量特征（如 `adaln_t_table` / `spatial_residual` / LoRA 格式键分类），全量张量变体识别泛化留后续。
  - `GAP-P2-6` 本批只做 **`metadata` 与 `POST /jobs` 会话校验**：`metadata` 不再拼进 `serve` 启动参数与 `engineLaunchSignature`（仅保留在独立超分 `buildEngineRenderArgs`），设置 UI 文案注明仅独立超分生效；`POST /jobs` 提交前校验当前引擎会话与目标版本 fingerprint（不匹配时安全切换或明确 409）。`extraArgs` 与版本 preset 的全量交叉冲突预检不在本批（但 `extraArgs` 的 `--quant` 硬件/枚举门禁随上一条落地）；`0.6.1` 全量文档基线刷新与超分/外部音轨结论更新随第二/三批对应能力落地，本批只同步第一批已改变行为的用户文档段落。

### 6.1 三批落地顺序

1. **第一批（止损与小成本规则修正，优先纯逻辑模块 + 单测）**（当前进度：已完成并收尾非 GAP 遗留项，见第 5 节「第一批收尾更新」；`GAP-P2-1`、`GAP-P2-6` 剩余尾项留后续批次）
   - `GAP-P0-5`（批量出图 `n` 与种子）、`GAP-P0-4`（`:ref` 误开放与强度）、`GAP-P2-2`（LoRA 强度/`branch` 格式）。
   - `GAP-P0-1`（DWD 硬校验与套组/摘要）、`GAP-P0-6`（即时取消，改动小收益高）、`GAP-P2-3`（`spectral`/`knots`/`cfg` 互斥）、`GAP-P2-1` 中的 GPU 量化硬件红线、`GAP-P2-4`（`videoVae` 一致性）、`GAP-P2-6` 中的 `metadata` 文案与 `POST /jobs` 会话校验。
2. **第二批（热门模型与一键体验补齐）**
   - `GAP-P0-3`（FastH3 Omni + 自动 PDD）、`GAP-P1-3`（AnyFlow 2.0 / LightX2V / pi-H3 LoRA 套组）。
   - `GAP-P0-2`（Plato Key + 2B/4B/8B）、`GAP-P1-4`（Ref2VA 静帧与 FL2VA 参考）、`GAP-P1-9`（Ideogram 预检与低显存 text 套组）。
   - `GAP-P2-5`（参考上限 16 与修饰符、Remake 限制放宽）、`GAP-P1-1` 中的下载目录补全与 `GAP-P2-6` 的文档基线更新。
3. **第三批（大能力接入与流程升级）**
   - `GAP-P1-1` 与 `GAP-P1-2`（HTTP 链式/独立超分 + 修饰符 + Latent 全模式与 TaoMate-RefVSR 2K）。
   - `GAP-P1-5`（RefMod、Dials、ControlNet-Union；建议按 RefMod/Dials → ControlNet 顺序，ControlNet 互斥矩阵最大）。
   - `GAP-P1-6`（视频局部重绘、`dub`、音频窗口锁定、`extend`）、`GAP-P1-7`（原生窗口化/`shots` 长视频）与 `GAP-P1-8`（`remix` 与实时预览）。

### 6.2 实施时必须遵守的工程约束（引自根 `AGENTS.md`）

- **后端模块化**：新领域逻辑放聚焦的 ES 模块（根目录或 `src/server/`，路由放 `src/server/routes/`），不要在 `index.js` 内联膨胀；纯函数逻辑必须写 `node:test` 单测，并把测试文件加进 `package.json` `scripts.test`；新增运行时模块需确认 `package.json` `files` 已覆盖（`src/server` 已包含，根目录新文件需单独加入 `files`）。
- **前端构建与分包**：绝不直接编辑根 `client.js`；所有 UI、样式和 i18n 改动放在 `src/client/` 下并运行 `npm run build:client`（`test/client-bundle.test.mjs` 会校验同步）。`src/client` 保持在 `files` 之外（发布的是预构建 `./client.js`）。
- **规则在代码里强制**：硬不兼容必须在后端拒绝保存/启动并给出实时 UI 提示；软取舍允许保存但给清晰警告和一键修复按钮。不要制造 `invalid` 与 `confirmRequired` 同时存在的矛盾状态，也不要对同一缺失文件刷重复错误横幅。
- **异步与 Windows 细节**：所有异步扫描/推荐请求使用单调递增 request sequence ref + 卸载 ref，切换页/版本/kind 时使在途请求失效；`<select>` 匹配 Windows 路径要大小写不敏感并回填候选的精确 `row.path`；新网格/卡片在 `<= 680px` / `<= 540px` 下正常折叠；所有新字符串（含 `<optgroup label>`、徽章、动态提示、错误信息）必须有中英双语对应，分隔符按语言区分（中文 `、`，英文 `, `）。
- **提交策略**：结构性重构（搬代码到模块）与行为变更分开提交，保持 diff 可审阅；只提交本任务相关文件（本仓库工作区常并行存在其他未提交改动，提交时按文件名精确 `git add`）。

### 6.3 可视化与引擎回归验证要求

- **本地 UI 验证**：不要使用 `http://localhost:1808/`（那是 `dsh-mobile-plugin` 的远程入口登录页）。按根 `AGENTS.md` 的「Visual Verification (DSH Web)」流程：在临时目录建独立 `DSH_HOME` 与 `tela-verify` profile，junction 链接本仓库，`dsh --profile tela-verify --host 127.0.0.1 --port <空闲端口> --no-open` 后台启动，记录真实 `node.exe` PID 与端口。用 `playwright-cli` 在**单条 shell 命令**中完成打开 token URL、关闭启动弹窗、进入 Tela、桌面与窄屏截图、中英文模式切换与 console 0 error/warning 检查，并读图核对排版。验证结束后 `taskkill /PID <pid> /T /F` 杀掉进程树、确认端口无监听者，再清理临时目录与 `.playwright-cli/page-*.yml` 快照。
- **真实 Tela 冒烟验证**：仅做 mock/单测不能证明预设与 HTTP 参数组合可运行。涉及 preset 调度（PDD/PDD 步数留空、AnyFlow2、DWD、quant、`controlnet`/`refmod` 裸名、`upload_only` multipart 字段）的改动，应在本机 `M:\tela\tela-windows-x86_64-cu134\bin\tela.exe`（`0.6.1`）或隔离启动的 `tela serve` 上跑最小样例确认无 `unknown_parameter` / `bare model identifier` / 互斥报错。可在渲染早期用 `--stop-after-step`（仅 CLI）或短帧小样例控制验证成本。
