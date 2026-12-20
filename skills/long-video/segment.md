# 单段提示词写作

- 只写计划中的当前片段，不写前后片段，不写片段标记，不写计划、说明或分析。
- 如果附带了实际首帧图，先观察它，把实际可见的起始状态写进 `start_observation`。`start_observation` 是给 harness 的简短英文观察记录，不属于最终 H3 提示词。
- 以实际首帧为当前片段的第 1 帧：人物位置、朝向、视线、服装、场景、光线和机位都从它开始。计划中的 `start` 与之不同时，使用实际画面，并写清可见的过渡动作。
- 没有实际首帧时（纯文字第 1 段），从计划的 `start` 写起，并在 `start_observation` 中说明是按计划起始。
- 推进计划的当前 `beat`，收束到计划的 `end`，但不要把后续片段的内容提前写进这一段。
- 计划锚点按类别写进对应字段：视觉锚点（人物、服装、地点、光线、镜头）自然写进 `integrated_multimodal_description`；声音锚点（机械低频、雨声、警笛等）写进 `overall_soundscape` 或 `non_diegetic_music`。实际首帧已经显示某锚点的具体状态时，以实际画面为准，不要为了满足锚点写与画面矛盾的“当前状态”。
- 遵守固定规则里的空间关系、连续性、镜头、语言和字段要求；最终只返回：
  - `start_observation`
  - `integrated_multimodal_description`
  - `overall_soundscape`
  - `non_diegetic_music`
