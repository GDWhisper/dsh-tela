// Regex-based ZH -> EN translation rules for dynamically composed UI messages.
import { FIXED_I18N_MESSAGES } from './en-dict.js'

export function createDynamicRules(translateString) {
  const DYNAMIC_RULES = [
    [/^--quant 参数格式应为 <part>=<type>：([\s\S]+)$/, (match) => '--quant format must be <part>=<type>: ' + match[1]],
    [/^quant 分区不支持：([^（]+)（可选：([^）]+)）$/, (match) => 'Unsupported --quant part: ' + match[1].trim() + ' (allowed: ' + match[2] + ')'],
    [/^quant 类型不支持：([^=（]+)=([^（]+)（可选：([^）]+)）$/, (match) => 'Unsupported --quant type: ' + match[1].trim() + '=' + match[2].trim() + ' (allowed: ' + match[3] + ')'],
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
