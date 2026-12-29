// Regex-based ZH -> EN translation rules for dynamically composed UI messages.
export function createDynamicRules(translateString) {
  const DYNAMIC_RULES = [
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
    [/^当前组合已对齐：([A-Z0-9]+) 主模型 \+ ([A-Z0-9]+) 文本编码器(.*)。$/, (match) => 'Stack aligned: ' + match[1] + ' checkpoint + ' + match[2] + ' text encoder' + translateString(match[3], false) + '.'],
    [/^当前为跨档位混配：主模型 ([A-Z0-9]+) \+ 文本编码器 ([A-Z0-9]+)（Tela 允许混配，但同档位配套显存与速度更均衡）。$/, (match) => 'Mixed tiers: ' + match[1] + ' checkpoint + ' + match[2] + ' text encoder (allowed by Tela, though matching tiers balance VRAM and speed better).'],
    [/^已拆分 (\d+) 段，填进下面的片段提示词框$/, (match) => 'Split into ' + match[1] + ' clips and filled into the clip prompt boxes below'],
    [/^用时 (.+)$/, (match) => 'Elapsed ' + match[1]],
    [/^生成耗时：(.+)$/, (match) => 'Generation time: ' + match[1]],
  ]
  const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // Fixed bilingual validation messages that may also appear with a trailing
  // "：filename" suffix in modal LoRA error lines. Match both shapes so EN mode
  // never leaves Chinese punctuation or untranslated fragments behind.
  const FIXED_RULE_MESSAGES = [
    ['当前页面不支持 :ref LoRA（仅 H3 音视频模型支持；Ideogram 与 H3-Image 不支持）', 'The current page does not support :ref LoRA (H3 audio-video models only; not Ideogram or H3-Image)'],
    [':ref 仅支持标准 LoRA 权重（不支持 LoKr / LoHa / DoRA / .diff）', ':ref only supports standard LoRA weights (no LoKr / LoHa / DoRA / .diff)'],
    ['同一版本最多只能配置 1 个 :ref LoRA（上游单槽会覆盖前一项）', 'At most one :ref LoRA is allowed per version (upstream single slot overwrites earlier entries)'],
    ['ref-tokens 是 H3 专属参数，Ideogram 4.6 不支持', 'ref-tokens is an H3-only parameter and is not supported by Ideogram 4.6'],
    ['ref-tokens=codec 必须搭配 1 个 :ref 模式的 LoRA（如 codecopsd_minimax_h3_ref2va.safetensors）', 'ref-tokens=codec requires one :ref LoRA (such as codecopsd_minimax_h3_ref2va.safetensors)'],
    ['ref-tokens=codec 要求 :ref LoRA 的强度大于 0（当前为 0 或负数）', 'ref-tokens=codec requires the :ref LoRA strength to be greater than 0 (currently 0 or negative)'],
    ['ref-tokens 仅支持 full、off、codec[:drop|threshold] 或 pcrg[:drop[:sigma]]', 'ref-tokens only supports full, off, codec[:drop|threshold], or pcrg[:drop[:sigma]]'],
    ['ref-tokens 的 full / off 模式不能带参数', 'ref-tokens full / off modes take no parameters'],
    ['ref-tokens 的 codec 模式格式应为 codec 或 codec:<0 到 1 之间的小数> 或 codec:threshold', 'ref-tokens codec format must be codec, codec:<decimal in (0, 1)>, or codec:threshold'],
    ['ref-tokens 的 codec drop 必须在 (0, 1) 之间（或写 threshold）', 'ref-tokens codec drop must be in (0, 1) (or write threshold)'],
    ['ref-tokens 的 pcrg 模式格式应为 pcrg[:drop[:sigma]]', 'ref-tokens pcrg format must be pcrg[:drop[:sigma]]'],
    ['ref-tokens 的 pcrg drop 必须在 (0, 1) 之间', 'ref-tokens pcrg drop must be in (0, 1)'],
    ['ref-tokens 的 pcrg sigma 必须在 [0, 1] 之间', 'ref-tokens pcrg sigma must be in [0, 1]'],
    ['LoRA 强度必须是有限数字（支持 0 或负数）。', 'LoRA strength must be a finite number (0 and negative values allowed).'],
    ['LoRA 强度（支持正数、0 临时停用、负数）', 'LoRA strength (positive, 0 to disable temporarily, or negative)'],
    [':ref 参考行通道（单槽，仅标准 LoRA）', ':ref reference-row channel (single slot, standard LoRA only)'],
    [' （强度支持 0 或负数；:ref 仅标准 LoRA、最多 1 个）', ' (Strength supports 0 or negative values; :ref takes standard LoRA only, max 1)'],
  ]
  for (const [zh, en] of FIXED_RULE_MESSAGES) {
    DYNAMIC_RULES.push([
      new RegExp('^' + escapeRegExp(zh) + '(?:：([^：]+))?$'),
      (match) => en + (match[1] ? ': ' + match[1] : ''),
    ])
  }
  DYNAMIC_RULES.push([
    /^(.+?) 权重不支持 branch（kernel 分支限制）；(.+?)(?:：([^：]+))?$/,
    (match) => match[1] + ' weights cannot use branch (kernel branch limitation); '
      + translateString(match[2], false) + (match[3] ? ': ' + match[3] : ''),
  ])
  return DYNAMIC_RULES
}
