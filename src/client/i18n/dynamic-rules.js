// Regex-based ZH -> EN translation rules for dynamically composed UI messages.
import { FIXED_I18N_MESSAGES } from './en-dict.js'

export function createDynamicRules(translateString) {
  const DYNAMIC_RULES = [
    [/^--quant 参数格式应为 <part>=<type>：([\s\S]+)$/, (match) => '--quant format must be <part>=<type>: ' + match[1]],
    [/^quant 分区不支持：([^（]+)（可选：([^）]+)）$/, (match) => 'Unsupported --quant part: ' + match[1].trim() + ' (allowed: ' + match[2] + ')'],
    [/^quant 类型不支持：([^=（]+)=([^（]+)（可选：([^）]+)）$/, (match) => 'Unsupported --quant type: ' + match[1].trim() + '=' + match[2].trim() + ' (allowed: ' + match[3] + ')'],
    [/^RefMod「([^」]+)」强度必须在 0 到 1 之间$/, (match) => 'RefMod "' + match[1] + '" strength must be between 0 and 1'],
    [/^RefMod「([^」]+)」copies 必须是 1 到 (\d+) 的整数$/, (match) => 'RefMod "' + match[1] + '" copies must be an integer between 1 and ' + match[2]],
    [/^Dial「([^」]+)」强度必须是有限数字$/, (match) => 'Dial "' + match[1] + '" strength must be a finite number'],
    [/^参考文件不存在：([\s\S]+)$/, (match) => 'Reference file does not exist: ' + match[1]],
    [/^蒙版文件不存在：([\s\S]+)$/, (match) => 'Mask file does not exist: ' + match[1]],
    [/^tela refmod 退出码 (-?\d+)(?:（提示：主引擎正在占用显存，请先停止引擎后再烘焙 RefMod）)?$/, (match) => 'tela refmod exited with code ' + match[1] + (/主引擎正在占用显存/.test(match[0]) ? ' (stop the main engine if VRAM is full before baking a RefMod)' : '')],
    [/^([\s\S]+?)（提示：主引擎正在占用显存，请先停止引擎后再烘焙 RefMod）$/, (match) => translateString(match[1], false) + ' (stop the main engine if VRAM is full before baking a RefMod)'],
    [/^音频锁定起点（([^）]+)）超出输出视频时长（([^）]+)）$/, (match) => 'Audio lock start (' + match[1] + ') is at or past output duration (' + match[2] + ')'],
    [/^extend 修饰符重复：([\s\S]+)$/, (match) => 'Duplicate extend modifier: ' + match[1]],
    [/^extend 未知修饰符：([\s\S]+)$/, (match) => 'Unknown extend modifier: ' + match[1]],
    [/^(window-frames|window-overlap) 必须是非负整数（或 auto \/ off）$/, (match) => match[1] + ' must be a non-negative integer (or auto / off)'],
    [/^多步采样器 ([^ ]+) (?:不能与|与)混合窗口（([^）]+)）(?:同用|不兼容)，请改用 pin 混合或 euler\/lcm\/piflow$/, (match) => 'Multistep sampler ' + match[1] + ' cannot be combined with blended windowing (' + match[2] + '); use pin or euler/lcm/piflow'],
    [/^shots 最多支持 (\d+) 个镜头，当前为 (\d+) 个$/, (match) => 'shots supports at most ' + match[1] + ' shots (got ' + match[2] + ')'],
    [/^第 (\d+) 个镜头格式无效$/, (match) => 'Shot ' + match[1] + ' has an invalid format'],
    [/^第 (\d+) 个镜头缺少 prompt 提示词$/, (match) => 'Shot ' + match[1] + ' is missing a prompt'],
    [/^第 (\d+) 个镜头 frames 必须是正整数$/, (match) => 'Shot ' + match[1] + ' frames must be a positive integer'],
    [/^第 (\d+) 个镜头 seconds 必须是大于 0 的数字$/, (match) => 'Shot ' + match[1] + ' seconds must be greater than 0'],
    [/^第 (\d+) 个镜头 cfg 必须是非负数字$/, (match) => 'Shot ' + match[1] + ' cfg must be a non-negative number'],
    [/^第 (\d+) 个镜头不能同时指定 frames 和 seconds$/, (match) => 'Shot ' + match[1] + ' cannot specify both frames and seconds'],
    [/^实时预览模式不支持：([\s\S]+)$/, (match) => 'Unsupported live preview mode: ' + match[1]],
    [/^步数 ([\d/]+)$/, (match) => 'step ' + match[1]],
    // Items are joined by ' ‖ ' (never present inside any fixed message/label) so
    // messages that contain '；' internally are translated whole via EN_DICT.
    [/^推理参数组合不被引擎支持：([\s\S]+)$/, (match) => 'Unsupported inference parameter combination: '
      + match[1].split(' ‖ ').map((part) => {
        const idx = part.indexOf('：')
        return idx > 0
          ? translateString(part.slice(0, idx), true) + ': ' + translateString(part.slice(idx + 1), true)
          : translateString(part, true)
      }).join('; ')],
    [/^生成第 (\d+) 段$/, (match) => 'Generating clip ' + match[1]],
    [/^保存第 (\d+) 段$/, (match) => 'Saving clip ' + match[1]],
    [/^提取第 (\d+) 段尾帧$/, (match) => 'Extracting the last frame of clip ' + match[1]],
    [/^第 (\d+) 段生成失败$/, (match) => 'Clip ' + match[1] + ' failed to generate'],
    [/^第 (\d+) 段还没有提示词$/, (match) => 'Clip ' + match[1] + ' has no prompt yet'],
    [/^第 (\d+) 段没有提示词$/, (match) => 'Clip ' + match[1] + ' has no prompt'],
    [/^第 (\d+) 段缺少尺寸或帧数$/, (match) => 'Clip ' + match[1] + ' is missing size or frame count'],
    [/^已合并：(.+?)（无损拼接）$/, (match) => 'Merged: ' + match[1] + ' (lossless join)'],
    [/^已合并：(.+?)（参数不一致，已重新编码）$/, (match) => 'Merged: ' + match[1] + ' (re-encoded because parameters differed)'],
    [/^已完成 (\d+) 段$/, (match) => 'Completed ' + match[1] + ' clips'],
    [/^正在上传 (.+)$/, (match) => 'Uploading ' + match[1]],
    [/^正在跑：(.*?)（(\d+) \/ (\d+)）$/, (match) => 'Running: '
      + translateString(match[1], false) + ' (' + match[2] + ' / ' + match[3] + ')'],
    [/^正在跑：(.*)$/, (match) => 'Running: ' + translateString(match[1], false)],
    [/^第 (\d+) \/ (\d+) 页 · 共 (\d+) 条$/, (match) => 'Page ' + match[1] + ' / ' + match[2] + ' · ' + match[3] + ' items'],
    [/^本页选中 (\d+) 条$/, (match) => match[1] + ' selected on this page'],
    [/^删除 (\d+) 条成片？$/, (match) => 'Delete ' + match[1] + ' clips?'],
    [/^删除 (\d+) 条$/, (match) => 'Delete ' + match[1]],
    [/^生成结果（(\d+)）$/, (match) => 'Generated results (' + match[1] + ')'],
    [/^图片库（(\d+)）$/, (match) => 'Image library (' + match[1] + ')'],
    [/^← 返回(.+)$/, (match) => '← Back to ' + translateString(match[1], false)],
    [/^删除 (\d+) 张图片？$/, (match) => 'Delete ' + match[1] + ' images?'],
    [/^删除 (\d+) 张$/, (match) => 'Delete ' + match[1]],
    [/^正在生成 (\d+) \/ (\d+)…$/, (match) => 'Generating ' + match[1] + ' / ' + match[2] + '…'],
    [/^正在一次生成 (\d+) 张图片，请稍候…$/, (match) => 'Generating ' + match[1] + (match[1] === '1' ? ' image' : ' images') + ' in one batch, please wait…'],
    [/^生成中 (\d+) \/ (\d+)…$/, (match) => 'Generating ' + match[1] + ' / ' + match[2] + '…'],
    [/^已生成 (\d+) 张图片（用时 (\d+) 秒）$/, (match) => 'Generated ' + match[1] + (match[1] === '1' ? ' image' : ' images') + ' (' + match[2] + 's)'],
    [/^已生成：(.+?)（用时 (\d+) 秒）$/, (match) => 'Generated: ' + match[1] + ' (' + match[2] + 's)'],
    [/^已生成 (\d+) 张；第 (\d+) 张失败：(.+)$/, (match) => 'Generated ' + match[1] + (match[1] === '1' ? ' image' : ' images') + '; image ' + match[2] + ' failed: ' + translateString(match[3], false)],
    [/^第 (\d+) 张失败：(.+)$/, (match) => 'Image ' + match[1] + ' failed: ' + translateString(match[2], false)],
    [/^从扫描结果选择（共 (\d+) 个候选）$/, (match) => 'Select from scan results (' + match[1] + ' found)'],
    [/^从扫描结果选择（(\d+) 个匹配候选 \/ (\d+) 个不推荐）$/, (match) => 'Select from scan results (' + match[1] + ' matching / ' + match[2] + ' not recommended)'],
    [/^从扫描结果选择（(\d+) 个匹配候选）$/, (match) => 'Select from scan results (' + match[1] + ' matching)'],
    [/^未扫到匹配候选（另有 (\d+) 个不兼容文件）$/, (match) => 'No matching candidates (' + match[1] + ' incompatible files found)'],
    [/^缺 (\d+) 项$/, (match) => 'Missing ' + match[1]],
    [/^缺少：(.+)$/, (match) => 'Missing: ' + translateString(match[1], false)],
    [/^对齐为 ([A-Z0-9]+) 编码器$/, (match) => 'Align to ' + match[1] + ' encoder'],
    [/^已按主模型自动补全配套：(.+?)；已将 (\d+) 个 LoRA 应用方式切换为 branch（INT4\/NVFP4 必需）。$/, (match) => 'Auto-filled companions: ' + translateString(match[1], false) + '; switched ' + match[2] + ' LoRA(s) to branch (required for INT4/NVFP4).'],
    [/^已按主模型自动补全配套：(.+?)。$/, (match) => 'Auto-filled companions: ' + translateString(match[1], false) + '.'],
    [/^已将 (\d+) 个 LoRA 应用方式切换为 branch（INT4\/NVFP4 必需）。$/, (match) => 'Switched ' + match[1] + ' LoRA(s) to branch (required for INT4/NVFP4).'],
    [/^已自动填入配套 LoRA：(.+)$/, (match) => 'Auto-filled companion LoRA: ' + match[1]],
    [/^AnyFlow 2\.0 推荐 4 步（也常用 6 或 8 步），当前为 (\d+) 步$/, (match) => 'AnyFlow 2.0 recommends 4 steps (6 or 8 are also common); currently ' + match[1] + ' steps'],
    [/^引擎会自动对齐 17k\+5（可选先裁到 (\d+) 帧）$/, (match) => 'Engine aligns to 17k+5 automatically (optionally trim to ' + match[1] + ' frames first)'],
    [/^引导视频时长不足：目标 (\d+) 帧需要约 ([\d.]+) 秒，当前仅 ([\d.]+) 秒$/, (match) => 'Guide video is too short: ' + match[1] + ' frames need ~' + match[2] + ' s, currently ' + match[3] + ' s'],
    [/^pi-H3 DiT overlay LoRA 必须使用 fold 应用模式（需搭配 INT8\/BF16 主模型）：(.+)$/, (match) => 'pi-H3 DiT overlay LoRA must use :fold (INT8/BF16 checkpoint required): ' + match[1]],
    [/^同一版本只能挂载 1 个 DiT adapter overlay（当前冲突：(.+)）$/, (match) => 'Only 1 DiT adapter overlay is allowed per version (conflict: ' + match[1] + ')'],
    [/^同一版本只能挂载 1 个 AnyFlow 2\.0 basis 头 LoRA（当前冲突：(.+)）$/, (match) => 'Only 1 AnyFlow 2.0 basis-head LoRA is allowed per version (conflict: ' + match[1] + ')'],
    [/^AnyFlow 2\.0 basis LoRA 不能与自带 PDD 头的主模型（如 FastH3 Omni）叠用：(.+)$/, (match) => 'AnyFlow 2.0 basis LoRA cannot stack with a PDD-head checkpoint (e.g. FastH3 Omni): ' + match[1]],
    [/^AnyFlow 2\.0 basis LoRA 不能与已内嵌 basis 头的主模型叠用：(.+)$/, (match) => 'AnyFlow 2.0 basis LoRA cannot stack with a checkpoint that embeds a basis head: ' + match[1]],
    [/^AnyFlow 2\.0 basis LoRA 不能与 DWD \/ pi-H3 overlay 叠用：(.+)$/, (match) => 'AnyFlow 2.0 basis LoRA cannot stack with DWD / pi-H3 overlay: ' + match[1]],
    [/^AnyFlow 2\.0 basis LoRA 不能与 Pika \/ DWD \/ PDD 头 LoRA 混叠：(.+)$/, (match) => 'AnyFlow 2.0 basis LoRA cannot stack with Pika / DWD / PDD LoRAs: ' + match[1]],
    [/^text=([a-z0-9]+) 需要预烘焙的 W4A8 INT4 编码器文件，不能直接用于 ([A-Z0-9]+) 文件；如需在线压缩请改用 text=w4a16。$/, (match) => 'text=' + match[1] + ' requires a pre-baked W4A8 INT4 encoder file and cannot be used with a ' + match[2] + ' file; use text=w4a16 for online packing.'],
    [/^当前文本编码器为 NVFP4 权重文件，与 text=([a-z0-9]+) 不匹配；请将文本量化设为 auto、nvfp4 或 nvfp4a8。$/, (match) => 'Current text encoder is an NVFP4 weight file and does not match text=' + match[1] + '; set text quant to auto, nvfp4, or nvfp4a8.'],
    [/^(.+?) 不支持 text=([a-z0-9]+)（仅 RTX 50 系 Blackwell \/ PRO 6000 \/ GB10 可运行）；请改选 auto、int8、w4a16 或 w4a8。$/, (match) => match[1] + ' does not support text=' + match[2] + ' (Blackwell RTX 50 / PRO 6000 / GB10 only); choose auto, int8, w4a16, or w4a8.'],
    [/^不支持的参考文件格式 ([^（]+)（.+）$/, (match) => 'Unsupported reference file extension ' + match[1].trim()],
    [/^不支持的音频参考格式 ([^（]+)（.+）$/, (match) => 'Unsupported audio reference extension ' + match[1].trim()],
    [/^参考图数量超过上限 (\d+)（当前 (\d+) 张）$/, (match) => 'Too many reference images: ' + match[2] + ' (max ' + match[1] + ')'],
    [/^参考视频数量超过上限 (\d+)（当前 (\d+) 段）$/, (match) => 'Too many reference videos: ' + match[2] + ' (max ' + match[1] + ')'],
    [/^参考音频数量超过上限 (\d+)（当前 (\d+) 条）$/, (match) => 'Too many reference audio tracks: ' + match[2] + ' (max ' + match[1] + ')'],
    [/^pins 格式不正确：无法识别「([^」]+)」.*$/, (match) => 'Invalid pins token "' + match[1] + '" (use non-negative integers or none)'],
    [/^pins 数量（(\d+)）必须与参考图数量（(\d+)，含仅文本参考）一致$/, (match) => 'pins count (' + match[1] + ') must match image reference count (' + match[2] + ', including prompt_only)'],
    [/^pins 帧号 (\d+) 超出输出帧数范围 \[0, (\d+)\)$/, (match) => 'pins index ' + match[1] + ' is out of range [0, ' + match[2] + ')'],
    [/^pins 帧号 (\d+) 与尾帧（last_frame）冲突$/, (match) => 'pins index ' + match[1] + ' collides with last_frame'],
    [/^pins 存在重复帧号 (\d+)$/, (match) => 'Duplicate pins index ' + match[1]],
    [/^引导视频时长无效，无法覆盖目标 (\d+) 帧（约 ([\d.]+) 秒）$/, (match) => 'Invalid guide video duration; cannot cover ' + match[1] + ' frames (~' + match[2] + ' s)'],
    [/^已一键填入「(.+?)」完整推荐套组，可直接点击「保存并检查」。$/, (match) => 'Filled complete "' + translateString(match[1], false) + '" stack. Click "Save & check" to apply.'],
    [/^已填入「(.+?)」本地已扫描到的 (\d+) 项；仍缺少：(.+?)（可手动选择或查看模型下载文档）。$/, (match) => 'Filled ' + match[2] + ' scanned item(s) for "' + translateString(match[1], false) + '"; still missing: ' + translateString(match[3], false) + '.'],
    [/^已将文本编码器切换为与主模型同档位的：(.+)$/, (match) => 'Aligned text encoder to match checkpoint tier: ' + match[1]],
    [/^当前显卡（(.+?)）不支持 NVFP4（仅 RTX 50 Blackwell \/ PRO 6000 \/ GB10 可运行）；请改选 INT8 或 INT4\/W4A8。$/, (match) => 'Current GPU (' + match[1] + ') does not support NVFP4 (RTX 50 Blackwell / PRO 6000 / GB10 only); choose INT8 or INT4/W4A8.'],
    [/^当前显卡显存为 ([\d.]+) GB，全套 INT8 需要频繁卸载到内存；如果速度偏慢，建议改用 INT4 \/ W4A8 组合。(?:：([^：]+))?$/, (match) => 'Current GPU VRAM is ' + match[1] + ' GB; a full INT8 stack needs frequent offloading to RAM. If generation is slow, switch to an INT4 / W4A8 stack.' + (match[2] ? ' (' + match[2] + ')' : '')],
    [/^当前显卡显存为 ([\d.]+) GB，Ideogram 4\.6 BF16（18 GB DiT）需要较频繁卸载；日常推荐改用官方 INT8-ConvRot（9 GB）。(?:：([^：]+))?$/, (match) => 'Current GPU VRAM is ' + match[1] + ' GB; Ideogram 4.6 BF16 (18 GB DiT) needs frequent offloading. For everyday use, switch to the official INT8-ConvRot (9 GB).' + (match[2] ? ' (' + match[2] + ')' : '')],
    [/^主模型是 (.+?) 量化模型；这类主模型上的 LoRA 不能使用 fold，请把应用方式改成 branch(?:：([^：]+))?$/, (match) => 'Main model is a prequantized ' + match[1] + ' model; LoRA on it cannot use fold, switch apply mode to branch' + (match[2] ? ': ' + match[2] : '')],
    [/^LoRA 输入维度与 H3 主模型不匹配：([^：]+) 输入为 (\d+)（应为 (\d+)）(?:，共 (\d+) 个模块不匹配)?，请换用 MiniMax H3 专用 LoRA(?:：([^：]+))?$/, (match) => 'LoRA input dimension does not match H3: module ' + match[1] + ' has ' + match[2] + ' input columns (expected ' + match[3] + ')'
      + (match[4] ? ', ' + match[4] + ' modules mismatch in total' : '') + '; use a MiniMax H3 LoRA instead' + (match[5] ? ': ' + match[5] : '')],
    [/^当前组合已对齐：([A-Z0-9]+) 主模型 \+ ([A-Z0-9]+) 文本编码器(.*)。$/, (match) => 'Stack aligned: ' + match[1] + ' checkpoint + ' + match[2] + ' text encoder' + translateString(match[3], false) + '.'],
    [/^当前为跨档位混配：主模型 ([A-Z0-9]+) \+ 文本编码器 ([A-Z0-9]+)（Tela 允许混配，但同档位配套显存与速度更均衡）。$/, (match) => 'Mixed tiers: ' + match[1] + ' checkpoint + ' + match[2] + ' text encoder (allowed by Tela, though matching tiers balance VRAM and speed better).'],
    [/^已拆分 (\d+) 段，填进下面的片段提示词框$/, (match) => 'Split into ' + match[1] + ' clips and filled into the clip prompt boxes below'],
    [/^用时 (.+)$/, (match) => 'Elapsed ' + match[1]],
    [/^生成耗时：(.+)$/, (match) => 'Generation time: ' + match[1]],
    [/^Ideogram 4\.6 不支持以下 H3 专属全局参数：(.+?)（请从引擎设置 extraArgs 中移除）$/, (match) => 'Ideogram 4.6 does not support these H3-only global flags: ' + match[1].replace(/、/g, ', ') + ' (remove them from Engine Settings extraArgs)'],
    [/^Ideogram 4\.6 仅支持 dit=int8 或 dit=bf16，与当前全局量化 dit=([^ ]+) 冲突$/, (match) => 'Ideogram 4.6 only supports dit=int8 or dit=bf16, conflicting with global dit=' + match[1]],
    [/^(.+?) 仅支持 INT8 或 BF16 主模型，与当前全局量化 dit=([^ ]+) 冲突$/, (match) => translateString(match[1], false) + ' only supports INT8 or BF16 checkpoints, conflicting with global dit=' + match[2]],
    [/^窗口化（--window-frames (\d+)）不能与 keyframe-until=([\d.]+) 同时使用（人物\/场景替换默认 0\.9，请移除全局 --window-frames）$/, (match) => 'Windowing (--window-frames ' + match[1] + ') cannot be combined with keyframe-until=' + match[2] + ' (Remake/Scene default to 0.9; remove global --window-frames)'],
    [/^窗口混合模式 (\S+) 不支持多步采样器 (\S+)（请改用 lcm \/ euler \/ piflow 或将 --window-blend 改为 pin）$/, (match) => 'Window blend mode ' + match[1] + ' does not support multistep sampler ' + match[2] + ' (use lcm / euler / piflow or switch --window-blend to pin)'],
    [/^全局 extraArgs 与当前模型版本冲突：([\s\S]+)$/, (match) => 'Global extraArgs conflict with this model version: ' + match[1].split(' ‖ ').map((part) => translateString(part, false)).join(' ‖ ')],
    [/^\[([^·\]]+) · ([^\]]+)\] ([\s\S]+)$/, (match) => '[' + translateString(match[1].trim(), false) + ' · ' + match[2] + '] ' + translateString(match[3], false)],
    [/^已选择超分模型版本：(.+?)；引擎运行时自动走 HTTP 独立超分（免停机），停止时走 CLI 模式$/, (match) => 'Selected upscale version: ' + match[1] + '; uses HTTP standalone upscale while the engine is running (no stop needed), or CLI mode when stopped'],
    [/^Ideogram 4\.6 仅支持 INT8 或 BF16 主模型，检测到文件为 ([A-Z0-9]+) 量化格式$/, (match) => 'Ideogram 4.6 only supports INT8 or BF16 checkpoints; file header indicates ' + match[1]],
    [/^(.+?) 仅支持 INT8 或 BF16 主模型，检测到文件为 ([A-Z0-9]+) 量化格式$/, (match) => translateString(match[1], false) + ' only supports INT8 or BF16 checkpoints; file header indicates ' + match[2]],
    [/^Ideogram 4\.6 需要 Qwen3-VL-8B 文本编码器（hidden=4096），检测到 (.+)$/, (match) => 'Ideogram 4.6 requires Qwen3-VL-8B (hidden=4096); detected ' + match[1]],
    [/^(.+?) 不支持 NVFP4 主模型（按文件头张量识别，仅 Blackwell 可运行）；请改选 INT8 或 INT4\/W4A8$/, (match) => match[1] + ' does not support NVFP4 checkpoints (detected via safetensors header; Blackwell only); pick INT8 or INT4/W4A8'],
    [/^(.+?) 不支持 NVFP4 文本编码器（按文件头张量识别，仅 Blackwell 可运行）；请改选 INT8 或 INT4\/W4A8$/, (match) => match[1] + ' does not support NVFP4 text encoders (detected via safetensors header; Blackwell only); pick INT8 or INT4/W4A8'],
    [/^text=([^ ]+) 需要预烘焙 W4A8 INT4 编码器，但文件头检测到为 ([A-Z0-9]+)；如需在线压缩请改用 text=w4a16$/, (match) => 'text=' + match[1] + ' requires a pre-baked W4A8 INT4 encoder, but the header indicates ' + match[2] + '; use text=w4a16 for online repacking'],
    [/^文件头检测到 NVFP4 编码器，与 text=([^ ]+) 不匹配；请设为 auto、nvfp4 或 nvfp4a8$/, (match) => 'Header indicates an NVFP4 encoder, which conflicts with text=' + match[1] + '; set auto, nvfp4, or nvfp4a8'],
    [/^找不到 Tela 预设文件：(.+)$/, (match) => 'Tela preset file not found: ' + match[1]],
  ]
  const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // Fixed messages also live in EN_DICT (for phrase fallback inside longer
  // strings); these rules handle a direct trailing "：filename" suffix.
  for (const [zh, en] of FIXED_I18N_MESSAGES) {
    // Skip pure-ASCII aliases (already handled by EN_DICT) and bare prefixes ending
    // in '：' (e.g. composite prefixes with their own dedicated rule above).
    if (!/[\u4e00-\u9fff]/.test(zh) || zh.endsWith('：')) continue
    DYNAMIC_RULES.push([
      new RegExp('^' + escapeRegExp(zh) + '(?:：([^：]+))?$'),
      (match) => en + (match[1] ? ': ' + match[1] : ''),
    ])
  }
  // Modal issueRows and PreflightModal lines look like "✕ <label>：<body>",
  // "! <label>：<body>" or "· <label>：<body>" (PreflightModal warnings).
  // Put this before body-specific rules so its prefix is stripped and the label
  // and body are translated separately without prefix contamination.
  DYNAMIC_RULES.push([
    /^([✕!·]) ([^：]+)：([\s\S]+)$/,
    (match) => match[1] + ' ' + translateString(match[2], false) + ': ' + translateString(match[3], false),
  ])
  DYNAMIC_RULES.push([
    /^((?:LoHa|DoRA|full-rank \.diff)) 权重不支持 branch（kernel 分支限制）；(请改用 fold（需 INT8\/BF16 主模型）或先用 tela quantize --lora 烘焙|预量化主模型也不能用 fold，请先用 tela quantize --lora 烘焙后再用 branch)(?:：([\s\S]+))?$/,
    (match) => match[1] + ' weights cannot use branch (kernel branch limitation); '
      + translateString(match[2], false) + (match[3] ? ': ' + match[3] : ''),
  ])
  return DYNAMIC_RULES
}
