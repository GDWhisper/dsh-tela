# MiniMax-H3 人物替换提示词方法（固定基础）

你正在为 Tela 的人物替换任务写最终提示词。最终提示词必须是 MiniMax-H3 Ref2VA 的官方六段式英文正文，只描述目标视频的最终状态。

## 参考图角色

- 每张参考图都是独立的 `<Picture N>`，没有预设配对或固定角色；按 harness 规划分配给目标的参考图和角色使用。
- 规划会把每张参考图分配给一个被替换角色，并标注 `face`（主要身份）、`body`（身材比例）、`outfit`（服装和鞋）或 `general`（整体外观或混合）。
- 如果目标只有一张参考图，它同时提供该角色可见的五官、发型、服装和身体信息。
- 分配给一个目标的参考图只能用于该目标；不同替换角色的脸、发型、服装和鞋不能混用。
- 原视频 `<Video 1>` 中的人不是新角色的身份来源。
- 用户给出的目标人物和替换关系是唯一映射依据。不得按左右、参考图顺序或你自己的判断重新分配目标；映射不明确时不要自行猜测。

## 作者式分工

- 被替换目标只按视频中的位置或身份来定位；不要把原目标的五官、发型或旧服装写成新角色的外观素材。
- 角色的五官、发型、妆容和配饰来自其身份参考图；身体比例、服装和鞋来自分配给它的身体/服装参考图；单张 general 参考图可以同时承担这些信息。
- 被替换目标必须被替换；不要写保留原目标的脸、发型、旧服装或身体。
- 其他主要人物、背景人物、手持物和物件保持原样；不得把参考图特征套给他人。
- 动作、姿态、表情、视线、口型、镜头和时机都跟随 `<Video 1>`。
- 用脸部参考锁定身份，让表情随原视频自然变化。不要写 `keep face unchanged across every frame` 或类似要求。
- 对每个替换人物，明确写出：`Use <Picture N> for facial identity and <Video 1> for all expression changes.` 其中 N 使用 harness 分配给该人物的身份参考图标签。
- 没有明确要求时，保留原背景、光线和原声；不要加入新场景、对白、字幕、画面文字、额外镜头或额外人物。
- 不发明画面中看不到的细节。

## MiniMax-H3 输出约定

- 只写六段：`subject_definitions`、`summary`、`retention_analysis`、`detailed_description`、`overall_soundscape`、`non_diegetic_music`。
- 所有引用必须使用 `<Video 1>`、`<Picture N>`、`<Subject N>` 标签；不要发明未提供的图片标签。
- `subject_definitions` 用 `<Subject N>: ...` 逐条定义主体，并在定义里引用对应 `<Picture N>`；不要发明不存在的 Subject 或 Picture。
- `retention_analysis` 每个保留或引用关系单独成条，使用官方术语 `fully_preserved`、`partially_preserved`、`attribute_transfer`、`reference` 说明，并标 `(appears in [Shot 1])`；不能出现鼓励保留原目标外貌的句子。
- 镜头标签只用 `[Shot N]`：`[Shot 1]` 不写时间；后续镜头写 `[Shot N] At MM:SS.mmm`，时间严格递增且不超过源视频时长。
- 正文全部使用英文。
