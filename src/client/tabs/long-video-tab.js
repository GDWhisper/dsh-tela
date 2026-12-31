// Long-video workflow tab: multi-segment serial generation and AI-assisted script planning.
import { h, uiLang } from '../i18n/runtime.js'
import { API, c, mono, RATIOS, call, formatElapsed, formatShortTime } from '../api.js'
import { formatAspectRatio, parseDimsText } from '../media-aspect.js'
import { AspectPreview, field, input, NumberBox } from '../components/primitives.js'
import { ImageSlot } from '../components/media-slots.js'
import { SubmitEngineHint } from '../components/engine-controls.js'
import { PromptProfileMenuButton } from '../modals/prompt-modals.js'
import { PromptFeedbackBanner } from '../components/prompt-feedback.js'

export function renderLongVideoTab(ctx) {
  const {
    activePromptProfile, addLongSegment, autoAspectFor, cancelLongFilm, changePromptProfile, clearLongFirstDims,
    engine, framesFor, imageBusyNow, longFilmInfo, longFilmJob, longFirstDims, longForm, longPromptBusy,
    longPromptFeedback, longShotOf, longSlot, longWriteSegments, modelPages, moveLongSegment, onLongFirstMeta,
    openPromptManager, outputs, patchLongSegment, promptProfilesForGroup, removeLongSegment, run, setAllLongSeconds,
    setLongForm, setLongPromptFeedback, setLongSegmentCount, setLongSlot, setMetaDetail, setPlaying, setZoom,
    shellRef, sizeFor, splitLongMaster, startLongFilm, uploadLongFirst, upscalesActiveNow, workInProgress,
  } = ctx
  const longMode = longForm.mode === 'manual' ? 'manual' : 'auto'
  const longPlan = longForm.plan && Array.isArray(longForm.plan.segments) ? longForm.plan : null
  // Auto ratio for long video follows the optional clip-1 first frame; with
  // no frame yet it falls back to the old 9:16 default.
  const longAutoSource = longForm.ratio === 'auto' && autoAspectFor ? autoAspectFor(null, 'long') : null
  const longAutoHint = longForm.ratio !== 'auto'
    ? ''
    : (!longAutoSource
      ? (uiLang === 'en' ? 'Auto ratio: no first frame yet, using 9:16' : '自动比例：还没放首帧，先按 9:16')
      : (longAutoSource.w > 0
        ? (uiLang === 'en'
          ? 'Auto ratio: follows first frame ' + longAutoSource.w + '×' + longAutoSource.h
            + ' · ' + formatAspectRatio(longAutoSource.w, longAutoSource.h, uiLang)
          : '自动比例：跟随首帧 ' + longAutoSource.w + '×' + longAutoSource.h
            + ' · ' + formatAspectRatio(longAutoSource.w, longAutoSource.h, uiLang))
        : (uiLang === 'en'
          ? 'Auto ratio: follows first frame, reading dimensions…'
          : '自动比例：跟随首帧，正在读取尺寸…')))
  const longSize = sizeFor ? sizeFor(longShotOf({}), 'long') : ''
  const longDims = parseDimsText(longSize)
  const longPlanSummaryText = () => {
    if (!longPlan) return ''
    const en = uiLang === 'en'
    const plan = longPlan
    const lines = []
    lines.push((en ? 'Plan mode: ' : '规划模式：')
      + (longForm.planMode === 'firstframe'
        ? (en ? 'first frame' : '首帧')
        : (en ? 'text only' : '纯文字')))
    const totalFrames = plan.segments.reduce((sum, segment) => sum + (Number(segment.frames) || 0), 0)
    lines.push((en ? 'Clips: ' : '片段数：') + plan.segments.length
      + (en ? ' · ' : ' · 总时长约 ') + (totalFrames / 24).toFixed(2) + (en ? ' s' : ' 秒'))
    if (Array.isArray(plan.characters) && plan.characters.length) {
      lines.push('', en ? 'Characters:' : '角色：')
      plan.characters.forEach((item) => lines.push('- ' + item))
    }
    if (plan.setting) lines.push('', (en ? 'Setting: ' : '场景：') + plan.setting)
    if (plan.lighting) lines.push((en ? 'Lighting: ' : '光线：') + plan.lighting)
    if (plan.camera) lines.push((en ? 'Camera: ' : '镜头：') + plan.camera)
    if (plan.audio) lines.push((en ? 'Audio: ' : '声音：') + plan.audio)
    if (Array.isArray(plan.anchors) && plan.anchors.length) {
      lines.push((en ? 'Anchors: ' : '锚点：') + plan.anchors.join(', '))
    }
    plan.segments.forEach((segment, index) => {
      lines.push('', (en ? 'Clip ' : '片段 ') + (index + 1)
        + ' · ' + segment.frames + (en ? ' frames' : ' 帧')
        + ' / ' + (Number(segment.frames) / 24).toFixed(2) + (en ? ' s' : ' 秒'))
      lines.push((en ? 'Start: ' : '起始：') + segment.start)
      lines.push((en ? 'Beat: ' : '动作：') + segment.beat)
      lines.push((en ? 'End: ' : '结束：') + segment.end)
    })
    return lines.join('\n')
  }
  const longPromptMissing = longForm.segments.findIndex((seg) => !String(seg.prompt || '').trim())
  const longProblems = []
  const execMode = longForm.execMode === 'windowed' || longForm.execMode === 'shots' ? longForm.execMode : 'concat'
  const nativePage = longForm.nativePage === 'ref' ? 'ref' : 'fl'
  if (execMode === 'windowed') {
    if (!String(longForm.idea || '').trim()) {
      longProblems.push(uiLang === 'en' ? 'Fill in the prompt for native windowed mode' : '请先在「整体想法」填写提示词（可用 " || " 分隔）')
    }
  } else if (execMode === 'shots') {
    if (!longForm.segments.length) longProblems.push(uiLang === 'en' ? 'Add at least 1 shot' : '故事板至少需要 1 个镜头')
    if (longPromptMissing >= 0) longProblems.push('第 ' + (longPromptMissing + 1) + ' 段还没有提示词')
  } else if (longMode === 'auto') {
    if (!longPlan) {
      longProblems.push(uiLang === 'en' ? 'Generate the AI plan first' : '先生成 AI 动态计划')
    } else {
      if (longPlan.segments.length < 2) {
        longProblems.push(uiLang === 'en' ? 'The plan needs at least 2 clips' : '计划至少需要 2 个片段')
      }
      if (longPlan.segments.length > 12) {
        longProblems.push(uiLang === 'en' ? 'The plan has too many clips (max 12)' : '计划片段太多（最多 12 段）')
      }
      if (longForm.planMode === 'firstframe' && !String(longForm.first || '').trim()) {
        longProblems.push(uiLang === 'en'
          ? 'Upload the first frame for clip 1, or regenerate the plan with text-only mode'
          : '先上传「第 1 段首帧」，或改用纯文字规划重新生成计划')
      }
    }
  } else {
    if (longForm.segments.length < 2) longProblems.push('至少需要 2 个片段')
    if (longPromptMissing >= 0) longProblems.push('第 ' + (longPromptMissing + 1) + ' 段还没有提示词')
  }
  if (execMode === 'concat' && ((((modelPages.fl || {}).summary || {}).kind) === 'latent')) {
  longProblems.push('长视频暂不支持二采，请先在首尾帧页切回 Pika H3 或其他 H3')
  }
  if (execMode !== 'concat') {
    const nativeKind = (((modelPages[nativePage] || {}).summary || {}).kind) || ''
    if (nativeKind === 'dwd') {
      longProblems.push(uiLang === 'en' ? 'Native windowed/storyboard mode cannot use DWD adapter' : '原生窗口化/故事板模式不能使用 DWD 适配器')
    }
    if (execMode === 'windowed' && nativeKind === 'latent') {
      const lMode = (((modelPages[nativePage] || {}).summary || {}).latentMode) || 'split'
      if (lMode === 'split') {
        longProblems.push(uiLang === 'en'
          ? 'Windowed generation (window-frames) cannot be combined with S1+S2 split mode; use refine or same-size refine'
          : '窗口化长视频（window-frames）不能与两阶段拆步（S1+S2）同用，请改用 refine 或同尺寸精修')
      }
    }
  }
  if (imageBusyNow) longProblems.push('图片生成还在占用引擎，等它完成后再开始长视频')
  if (upscalesActiveNow) longProblems.push('超分还在使用显卡，等它完成后再开始长视频')
  const longStartBlocked = Boolean(longFilmInfo.running) || Boolean(longPromptBusy) || longProblems.length > 0
  const smallAction = {
    padding: '5px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
    border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
  }
  const longTextArea = {
    width: '100%', minHeight: 130, padding: '8px 10px', borderRadius: 8, fontSize: 13,
    fontFamily: mono, color: c.text, background: c.layer1,
    border: '1px solid ' + c.borderStrong, resize: 'vertical', boxSizing: 'border-box',
  }
  const segmentAction = {
    padding: '4px 10px', borderRadius: 7, fontSize: 11.5, cursor: 'pointer',
    border: '1px solid ' + c.borderStrong, background: c.layer1, color: c.text,
  }
  const longSectionStyle = {
    border: '1px solid ' + c.borderStrong, borderRadius: 12, background: c.layer1,
    boxShadow: '0 1px 3px rgba(0,0,0,0.07)', padding: 14, display: 'grid', gap: 10,
  }
  const longPrimary = {
    padding: '8px 18px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
    border: '1px solid transparent', background: c.brand, color: 'var(--dsw-alias-bg-base)',
    fontWeight: 600,
  }
  const longSectionTitle = (number, title, hint) => h('div', {
    style: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' },
  },
  h('span', { style: { fontSize: 13, fontWeight: 600, color: c.text } }, number + '. ' + title),
  hint ? h('span', { style: { fontSize: 11.5, color: c.text2 } }, hint) : null)
  const longSecondValues = longForm.segments.map((seg) => String(seg.seconds))
  const longUniformSeconds = longSecondValues.every((value) => value === longSecondValues[0])
    ? longSecondValues[0] : ''
  const longTotalSeconds = longForm.segments
    .reduce((sum, seg) => sum + framesFor(longShotOf(seg)) / 24, 0)
  const finishedLongVideos = (outputs || [])
    .filter((file) => (file.meta && file.meta.source === 'long-video')
      || /^(?:长视频|long-video)-\d{4}-\d{4}(?:_\d+)?\.mp4$/i.test(String(file.name || '')))
    .slice(0, 10)
  const longElapsedS = longFilmInfo.elapsedS !== undefined && longFilmInfo.elapsedS !== null
    ? Number(longFilmInfo.elapsedS)
    : (longFilmInfo.finishedAt && longFilmInfo.startedAt
      ? Math.max(0, (longFilmInfo.finishedAt - longFilmInfo.startedAt) / 1000)
      : (longFilmInfo.running && longFilmInfo.startedAt
        ? Math.max(0, (Date.now() - longFilmInfo.startedAt) / 1000)
        : null))
  const longVideoView = () => h('div', { style: { display: 'grid', gap: 14 } },
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' } },
      h('div', { style: { fontSize: 14, fontWeight: 600, color: c.text } }, '长视频'),
      h('div', { style: { fontSize: 11.5, color: c.text2 } }, '多段自动串行生成，最后拼成一条；使用首尾帧功能当前选中的 FL2VA 模型版本')),
    h('section', { style: longSectionStyle },
      longSectionTitle(1, '首帧图与整体想法', '第 1 段可以只用文字，也可以用一张图当开头；后面的片段自动接上一段的最后一帧'),
      h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
        h('span', { style: { fontSize: 12, fontWeight: 600, color: c.text } },
          uiLang === 'en' ? 'Engine mode' : '执行引擎'),
        h('select', {
          value: execMode,
          disabled: longPromptBusy || longFilmInfo.running,
          onChange: (event) => setLongForm((prev) => Object.assign({}, prev, {
            execMode: event.target.value,
            ...(event.target.value !== 'concat' ? { mode: 'manual' } : {}),
          })),
          style: {
            padding: '6px 10px', borderRadius: 8, fontSize: 12.5, color: c.text, maxWidth: '100%',
            background: c.layer1, border: '1px solid ' + c.borderStrong, boxSizing: 'border-box',
          },
        },
        h('option', { value: 'concat' }, uiLang === 'en' ? 'Tail-frame concat (default)' : '尾帧拼接分段（默认）'),
        h('option', { value: 'windowed' }, uiLang === 'en' ? 'Native windowed (window_*)' : '原生窗口化（window_*）'),
        h('option', { value: 'shots' }, uiLang === 'en' ? 'Storyboard (shots)' : '原生故事板（shots）')),
        execMode === 'concat'
          ? h('span', { style: { fontSize: 12, fontWeight: 600, color: c.text } },
            uiLang === 'en' ? 'Generation mode' : '生成方式')
          : null,
        execMode === 'concat'
          ? h('select', {
            value: longMode,
            disabled: longPromptBusy || longFilmInfo.running,
            onChange: (event) => setLongForm((prev) => Object.assign({}, prev, {
              mode: event.target.value === 'manual' ? 'manual' : 'auto',
            })),
            style: {
              padding: '6px 10px', borderRadius: 8, fontSize: 12.5, color: c.text, maxWidth: '100%',
              background: c.layer1, border: '1px solid ' + c.borderStrong, boxSizing: 'border-box',
            },
          },
          h('option', { value: 'auto' }, uiLang === 'en' ? 'AI dynamic (default)' : 'AI 动态（默认）'),
          h('option', { value: 'manual' }, uiLang === 'en' ? 'Manual storyboard' : '手动分镜'))
          : null,
        (execMode !== 'concat')
          ? h('select', {
              value: nativePage,
              disabled: longPromptBusy || longFilmInfo.running,
              onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { nativePage: event.target.value })),
              style: {
                padding: '6px 10px', borderRadius: 8, fontSize: 12.5, color: c.text, maxWidth: '100%',
                background: c.layer1, border: '1px solid ' + c.borderStrong, boxSizing: 'border-box',
              },
            },
            h('option', { value: 'fl' }, uiLang === 'en' ? 'Model: FL2VA' : '模型：首尾帧（FL2VA）'),
            h('option', { value: 'ref' }, uiLang === 'en' ? 'Model: Ref2VA' : '模型：参考图（Ref2VA）'))
          : null,
        (execMode === 'windowed')
          ? h('div', { style: { flexBasis: '100%', minWidth: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8, marginTop: 4 } },
              field(uiLang === 'en' ? 'Total seconds' : '总时长（秒）', input({
                type: 'number', min: '2', max: '180',
                value: longForm.windowSeconds !== undefined ? longForm.windowSeconds : 30,
                onChange: (e) => setLongForm((prev) => Object.assign({}, prev, { windowSeconds: e.target.value })),
              })),
              field('window-frames', input({
                type: 'number', min: '0', step: '17',
                value: longForm.windowFrames !== undefined ? longForm.windowFrames : 124,
                onChange: (e) => setLongForm((prev) => Object.assign({}, prev, { windowFrames: e.target.value })),
              })),
              field('window-overlap', input({
                type: 'number', min: '0',
                value: longForm.windowOverlap !== undefined ? longForm.windowOverlap : 0,
                onChange: (e) => setLongForm((prev) => Object.assign({}, prev, { windowOverlap: e.target.value })),
              })),
              field('window-blend', h('select', {
                className: 'tw-select',
                value: longForm.windowBlend || 'auto',
                onChange: (e) => setLongForm((prev) => Object.assign({}, prev, { windowBlend: e.target.value })),
              }, ['auto', 'average', 'pin', 'warmup:4:5'].map((v) => h('option', { key: v, value: v }, v)))),
              field('window-rope', h('select', {
                className: 'tw-select',
                value: longForm.windowRope || 'local',
                onChange: (e) => setLongForm((prev) => Object.assign({}, prev, { windowRope: e.target.value })),
              }, [h('option', { key: 'local', value: 'local' }, 'local'), h('option', { key: 'global', value: 'global' }, 'global')])),
              h('div', { style: { gridColumn: '1 / -1', fontSize: 11, color: c.text2 } },
                uiLang === 'en'
                  ? 'Use " || " (with spaces on both sides) in the idea/prompt field to separate window beats.'
                  : '在下方「整体想法」填写提示词，用带空格的 " || " 分隔各窗口动作节拍。'))
          : null,
        (longForm.execMode === 'shots')
          ? h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: c.text2, cursor: 'pointer' } },
              h('input', {
                type: 'checkbox', checked: longForm.shotsChain !== false,
                onChange: (e) => setLongForm((prev) => Object.assign({}, prev, { shotsChain: e.target.checked })),
              }),
              uiLang === 'en' ? 'Chain shots (last frame → next first frame)' : '自动衔接上一镜头尾帧（chain）')
          : null,
        longMode === 'auto' && (!longForm.execMode || longForm.execMode === 'concat')
          ? h('span', { style: { fontSize: 11.5, color: c.text2 } },
            uiLang === 'en'
              ? 'The AI chooses clip count and clip frames; prompts are written one by one from the real tail frame during generation.'
              : 'AI 自行决定段数和每段帧数；生成时按实际尾帧逐段写提示词')
          : null),
      h('div', { style: { display: 'flex', gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' } },
        h('div', { style: { flex: '0 0 auto', display: 'grid', gap: 6 } },
          h(ImageSlot, {
          label: '第 1 段首帧（可选）',
          file: longForm.first,
          dims: longFirstDims,
          reserveDims: true,
          active: longSlot,
          onSelect: () => setLongSlot(true),
            onFile: uploadLongFirst,
            onOpen: () => { if (longForm.first) setZoom({ path: longForm.first }) },
            onMeta: onLongFirstMeta,
            onClear: () => {
              if (clearLongFirstDims) clearLongFirstDims()
              setLongForm((prev) => Object.assign({}, prev, { first: '' }))
            },
          }),
          h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.7, maxWidth: 190 } },
            uiLang === 'en'
              ? "Used by the first-frame plan and manual storyboard for clip 1; the text-only plan ignores it. Drag in, click, or press Ctrl+V to paste; later clips continue from the previous clip's last frame."
              : '用于「AI 根据首帧规划」和手动分镜的第 1 段；纯文字规划不使用这张图。拖入、点击上传、Ctrl+V 粘贴都可以；后面的片段自动接上一段最后一帧。')),
        h('div', { style: { flex: '1 1 300px', minWidth: 0, display: 'grid', gap: 8 } },
          field('名称（可选）', input({
            value: longForm.name,
            placeholder: '比如：雨夜街头；留空自动用时间命名',
            onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { name: event.target.value })),
          })),
          execMode !== 'shots'
            ? h('div', { style: { display: 'grid', gap: 6 } },
              h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } },
                execMode === 'windowed'
                  ? (uiLang === 'en' ? 'Windowed prompt (separate beats with " || ")' : '分窗提示词（用 " || " 分隔各窗口）')
                  : '整体想法（你写一句或一段故事）'),
              h('textarea', {
                value: longForm.idea,
                placeholder: execMode === 'windowed'
                  ? (uiLang === 'en' ? 'Beat 1 ... || Beat 2 ... || Beat 3 ...' : '窗口1动作 ... || 窗口2动作 ... || 窗口3动作 ...')
                  : '比如：一个女生在雨夜街头等人，看到男生走来，两人一起转身离开。',
                onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { idea: event.target.value })),
                style: Object.assign({}, longTextArea, { minHeight: 76 }),
              }))
            : null,
          (execMode === 'shots' || (execMode === 'concat' && longMode === 'manual'))
            ? h('div', { className: 'tw-grid-2', style: { gap: 10 } },
              field(execMode === 'shots' ? (uiLang === 'en' ? 'Shot count (1–64)' : '镜头数量（1–64）') : '片段数量（2–12）', h(NumberBox, {
                min: execMode === 'shots' ? 1 : 2, max: execMode === 'shots' ? 64 : 12, step: 1, value: longForm.segments.length, onCommit: setLongSegmentCount,
              })),
              field('每段时长（秒）', h(NumberBox, {
                min: 0.2, max: 15, step: 0.1, value: longUniformSeconds,
                placeholder: longUniformSeconds === '' ? '各段不同' : '',
                onCommit: setAllLongSeconds,
              })))
            : null,
          (execMode === 'shots' || (execMode === 'concat' && longMode === 'manual'))
            ? h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.7 } },
              uiLang === 'en'
                ? 'Clips: ' + longForm.segments.length + ' · total about ' + longTotalSeconds.toFixed(2)
                  + ' s; each clip 0.2–15 s (5–15 s recommended); edit the prompts directly in manual mode.'
                : '共 ' + longForm.segments.length + ' 段 · 总时长约 ' + longTotalSeconds.toFixed(2)
                  + ' 秒；每段 0.2–15 秒（建议 5–15 秒）；手动模式请直接编辑下方提示词')
            : null,
          (execMode === 'concat' && longMode === 'auto')
            ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' } },
              h('button', {
                type: 'button',
                disabled: longPromptBusy || longFilmInfo.running,
                onClick: () => longWriteSegments(false),
                title: uiLang === 'en'
                  ? 'Plan without using the first frame; clip 1 is generated from the plan only'
                  : '纯文字规划不使用首帧，第 1 段只按计划生成',
                style: Object.assign({}, longPrimary, {
                  opacity: longPromptBusy || longFilmInfo.running ? 0.55 : 1,
                  cursor: longPromptBusy || longFilmInfo.running ? 'default' : 'pointer',
                }),
              }, longPromptBusy
                ? (uiLang === 'en' ? 'AI is planning…' : 'AI 正在规划…')
                : (longPlan
                  ? (uiLang === 'en' ? 'Re-plan (text)' : '重新规划（纯文字）')
                  : (uiLang === 'en' ? 'Text-only AI plan' : '纯文字 AI 规划'))),
              h('button', {
                type: 'button',
                disabled: longPromptBusy || longFilmInfo.running,
                onClick: () => longWriteSegments(true),
                title: longForm.first
                  ? (uiLang === 'en'
                    ? 'Send the first frame to the AI so the plan starts from it'
                    : '把第 1 段首帧发给 AI，让计划从这张图开始')
                  : (uiLang === 'en'
                    ? 'No first frame yet; click to get a reminder'
                    : '还没有上传首帧，点击后会提示先上传'),
                style: Object.assign({}, longPrimary, {
                  opacity: longPromptBusy || longFilmInfo.running ? 0.55 : 1,
                  cursor: longPromptBusy || longFilmInfo.running ? 'default' : 'pointer',
                }),
              }, longPromptBusy
                ? (uiLang === 'en' ? 'AI is planning…' : 'AI 正在规划…')
                : (longPlan
                  ? (uiLang === 'en' ? 'Re-plan (first frame)' : '重新规划（根据首帧）')
                  : (uiLang === 'en' ? 'AI plan from first frame' : 'AI 根据首帧规划'))),
              h(PromptProfileMenuButton, {
                group: 'long',
                profile: activePromptProfile('long'),
                profiles: promptProfilesForGroup('long'),
                unified: true,
                onSelectProfile: (id) => changePromptProfile('long', id),
                onManage: () => openPromptManager('long'),
                panelRef: shellRef,
              }),
              h('span', { style: { fontSize: 11.5, color: c.text2 } },
                '台词保留原文语言，不翻译'))
            : null,
          (execMode === 'concat' && longMode === 'auto')
            ? h(PromptFeedbackBanner, {
              feedback: longPromptFeedback,
              onDismiss: () => setLongPromptFeedback && setLongPromptFeedback(null),
            })
            : null),
        )),
    h('section', { style: longSectionStyle },
      longMode === 'auto'
        ? longSectionTitle(2,
          uiLang === 'en' ? 'AI dynamic plan and picture settings' : 'AI 动态计划与画面设置',
          longPlan
            ? (uiLang === 'en'
              ? 'Review the AI-chosen clip count and lengths; each prompt is written from the real tail frame during generation.'
              : '先检查 AI 决定的段数和时长；生成时每段提示词会按实际尾帧写出。')
            : (uiLang === 'en'
              ? 'Generate an AI plan with the buttons above.'
              : '先用上面的 AI 规划按钮生成计划。'))
        : longSectionTitle(2, '分段长文与画面设置', '先检查或手动修改长文，再设置全片共用的画面参数'),
      (execMode === 'concat' && longMode === 'manual')
        ? h('div', { style: { display: 'grid', gap: 6 } },
          h('span', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '分段长文（每段以「片段1：」「片段2：」开头）'),
          h('textarea', {
            value: longForm.master,
            placeholder: uiLang === 'en'
              ? 'You can write or edit it yourself:\nClip 1:\nintegrated_multimodal_description: ...\n\nClip 2:\n...'
              : '也可以自己写 / 修改：\n片段1：\nintegrated_multimodal_description: ...\n\n片段2：\n...',
            onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { master: event.target.value })),
            style: Object.assign({}, longTextArea, { minHeight: 190 }),
          }))
        : longPlan
          ? h('div', { style: { display: 'grid', gap: 6 } },
            h('span', { style: { fontSize: 12, fontWeight: 600, color: c.text } },
              uiLang === 'en' ? 'AI dynamic plan (read-only)' : 'AI 动态计划（只读）'),
            h('textarea', {
              value: longPlanSummaryText(),
              readOnly: true,
              style: Object.assign({}, longTextArea, { minHeight: 190 }),
            }))
          : null,
      h('div', { className: 'tw-grid-3' },
        field('画面比例', h('select', {
          value: longForm.ratio,
          onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { ratio: event.target.value })),
          style: {
            width: '100%', padding: '7px 10px', borderRadius: 8, fontSize: 13, color: c.text,
            background: c.layer1, border: '1px solid ' + c.borderStrong, boxSizing: 'border-box',
          },
        }, [
          h('option', { key: 'auto', value: 'auto' }, '自动（跟随首帧）'),
          ...RATIOS.map(([label]) => h('option', { key: label, value: label }, label)),
        ])),
        field('清晰度（MP）', input({
          type: 'number', step: '0.1', min: '0.1', value: longForm.mp,
          onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { mp: event.target.value })),
        })),
        field('音频', h('select', {
          value: longForm.audio,
          onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { audio: event.target.value })),
          style: {
            width: '100%', padding: '7px 10px', borderRadius: 8, fontSize: 13, color: c.text,
            background: c.layer1, border: '1px solid ' + c.borderStrong, boxSizing: 'border-box',
          },
        }, [['generate', '生成音频'], ['none', '无音频']].map(([value, label]) => h('option', { key: value, value }, label))))),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 11.5, color: c.text2, lineHeight: 1.7 } },
        h(AspectPreview, {
          width: longDims ? longDims.w : 0,
          height: longDims ? longDims.h : 0,
          size: 36,
        }),
        longDims ? h('span', {
          style: { fontFamily: mono, color: c.text, fontVariantNumeric: 'tabular-nums' },
        }, longSize.replace('x', '×')) : null,
        h('span', { style: { flex: '1 1 240px', minWidth: 0 } },
          (longMode === 'auto'
            ? (uiLang === 'en'
              ? "Picture ratio / resolution / audio are shared by the whole video; the AI plan sets each clip's length."
              : '画面比例 / 清晰度 / 音频是全片共用的；每段时长由 AI 计划决定。')
            : (uiLang === 'en'
              ? 'Aspect ratio / resolution / audio are shared across the whole video; each segment\'s duration is set separately in the segment cards below.'
              : '画面比例 / 清晰度 / 音频 是全片共用的；每一段的时长在下面的片段卡片里单独设置。'))
          + (longAutoHint ? ' · ' + longAutoHint : '')))),
    (execMode === 'shots' || (execMode === 'concat' && longMode === 'manual')) ? h('section', { style: longSectionStyle },
      longSectionTitle(3, '拆分并编辑片段', '把长文拆成片段，检查后一次性生成整条长视频'),
      execMode === 'concat' ? h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' } },
        h('button', {
          type: 'button', disabled: !String(longForm.master || '').trim(), onClick: splitLongMaster,
          style: Object.assign({}, longPrimary, {
            padding: '9px 22px', fontSize: 14,
            opacity: !String(longForm.master || '').trim() ? 0.55 : 1,
            cursor: !String(longForm.master || '').trim() ? 'default' : 'pointer',
          }),
        }, '拆分长文到片段'),
        h('span', { style: { fontSize: 11.5, color: c.text2 } },
          '点一下，自动拆成片段并填到下面的提示词框')) : null,
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
        h('div', { style: { fontSize: 12.5, fontWeight: 600, color: c.text } }, '片段列表'),
        h('div', { style: { fontSize: 11.5, color: c.text2, flex: 1 } }, '共 ' + longForm.segments.length + ' 段的 H3 三段式提示词'),
        h('button', { type: 'button', onClick: addLongSegment, style: smallAction }, '添加片段')),
      h('div', { style: { display: 'grid', gap: 10 } },
        longForm.segments.map((segment, index) => {
          const shot = longShotOf(segment)
          const frames = framesFor(shot)
          return h('div', {
            key: segment.id,
            style: {
              border: '1px solid ' + c.border, borderRadius: 10, background: c.layer1,
              padding: 10, display: 'grid', gap: 8,
            },
          },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('span', { style: { fontSize: 12.5, fontWeight: 600, color: c.text } }, '片段 ' + (index + 1)),
            index === 0
              ? h('span', { style: { fontSize: 11, color: c.text2 } },
                longForm.first ? '首帧：已上传' : '首帧：不用（纯文字开头）')
              : h('span', { style: { fontSize: 11, color: c.text2 } },
                execMode === 'shots' && longForm.shotsChain === false
                  ? (uiLang === 'en' ? 'First frame: independent (chain off)' : '首帧：独立（未开启自动衔接）')
                  : '首帧：自动接上一段尾帧'),
            h('div', { style: { flex: 1 } }),
            h('button', {
              type: 'button', disabled: index === 0, onClick: () => moveLongSegment(segment.id, -1),
              style: Object.assign({}, segmentAction, {
                opacity: index === 0 ? 0.55 : 1, cursor: index === 0 ? 'default' : 'pointer',
              }),
            }, '上移'),
            h('button', {
              type: 'button', disabled: index === longForm.segments.length - 1,
              onClick: () => moveLongSegment(segment.id, 1),
              style: Object.assign({}, segmentAction, {
                opacity: index === longForm.segments.length - 1 ? 0.55 : 1,
                cursor: index === longForm.segments.length - 1 ? 'default' : 'pointer',
              }),
            }, '下移'),
            h('button', { type: 'button', onClick: () => removeLongSegment(segment.id), style: segmentAction }, '删除')),
          h('div', { style: { display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' } },
            field('时长（秒）', h(NumberBox, {
              min: 0.2, max: 15, step: 0.1, value: segment.seconds,
              onCommit: (number) => patchLongSegment(segment.id, { seconds: number }),
            })),
            h('span', { style: { fontSize: 11.5, color: c.text2, paddingBottom: 8 } },
              '实际 ' + frames + ' 帧 / ' + (frames / 24).toFixed(2) + ' 秒；提示词时间范围要写到 '
                + (frames / 24).toFixed(2) + ' s')),
          h('textarea', {
            value: segment.prompt,
            placeholder: uiLang === 'en'
              ? 'Standard H3 three-part prompt; paste it directly, or write above and split'
              : '标准 H3 三段式提示词；可以直接粘贴，或在上面手动编写后拆分',
            onChange: (event) => patchLongSegment(segment.id, { prompt: event.target.value }),
            style: Object.assign({}, longTextArea, { minHeight: 140 }),
          }))
        })),
      h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.7 } },
        '顺序就是拼接顺序；每段时长可单独改。尺寸、比例、音频全体共用，尺寸或编码不一致时会自动重新编码合并。')) : null,
    h('section', { style: longSectionStyle },
      longSectionTitle(4, '正在生成 / 已完成的视频', '下面的列表会随生成进度自动更新'),
      !longFilmInfo.running ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
        h('button', {
          type: 'button', disabled: longStartBlocked, onClick: startLongFilm,
          style: Object.assign({}, longPrimary, {
            opacity: longStartBlocked ? 0.55 : 1,
            cursor: longStartBlocked ? 'default' : 'pointer',
          }),
        }, '开始生成长视频'),
        longProblems.length ? h('span', { style: { fontSize: 11.5, color: c.text2 } }, longProblems.join('；')) : null) : null,
      !longFilmInfo.running
        ? h(SubmitEngineHint, {
            pageId: execMode === 'concat' ? 'fl' : nativePage, taskLabel: '长视频', pages: modelPages,
            engine, workRunning: workInProgress,
          })
        : null,
      longFilmInfo.running ? h('div', {
        style: {
          padding: '10px 12px', borderRadius: 10, border: '1px solid ' + c.borderStrong,
          background: c.layer2, display: 'grid', gap: 8,
        },
      },
      h('div', { style: { fontSize: 12.5, fontWeight: 600, color: c.text } },
        '正在跑：' + (longFilmInfo.stage || '准备') + '（'
          + Math.min(longFilmInfo.index + 1, longFilmInfo.total || 1) + ' / ' + (longFilmInfo.total || 0) + '）'),
      longFilmJob ? h('div', { style: { fontSize: 11.5, color: c.text2, fontFamily: mono } },
        '当前任务 ' + (longFilmJob.status || '') + ' · ' + Math.round(longFilmJob.progress || 0) + '%'
          + (longFilmJob.error ? ' · ' + longFilmJob.error : '')) : null,
      h('div', { style: { fontSize: 11.5, color: c.text2, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
        h('span', null, '已完成 ' + (longFilmInfo.clips || []).length + ' 段'),
        longElapsedS !== null ? h('span', null, '· ' + (uiLang === 'en' ? 'Elapsed ' : '已耗时 ') + formatElapsed(longElapsedS, uiLang)) : null,
        longFilmInfo.cancelRequested ? h('span', null, (uiLang === 'en' ? '· Cancelling…' : '· 正在取消…')) : null),
      h('div', { style: { display: 'flex', gap: 8 } },
        h('button', {
          type: 'button', disabled: Boolean(longFilmInfo.cancelRequested), onClick: cancelLongFilm,
          style: Object.assign({}, smallAction, {
            opacity: longFilmInfo.cancelRequested ? 0.55 : 1,
            cursor: longFilmInfo.cancelRequested ? 'default' : 'pointer',
          }),
        }, uiLang === 'en' ? 'Cancel long video' : '取消长视频'))) : null,
      !longFilmInfo.running && (longFilmInfo.stage || longFilmInfo.error || longFilmInfo.output)
        ? h('div', {
          style: {
            padding: '10px 12px', borderRadius: 10, border: '1px solid ' + c.borderStrong,
            background: c.layer2, display: 'grid', gap: 8,
          },
        },
        longFilmInfo.error && !longFilmInfo.cancelled ? h('div', { style: { fontSize: 12, color: c.error } },
          (uiLang === 'en' ? 'Failed: ' : '失败：') + longFilmInfo.error
          + (longElapsedS !== null ? (uiLang === 'en' ? ' (' : '（耗时 ') + formatElapsed(longElapsedS, uiLang) + (uiLang === 'en' ? ')' : '）') : '')) : null,
        longFilmInfo.cancelled ? h('div', { style: { fontSize: 12, color: c.warn, display: 'flex', gap: 6, flexWrap: 'wrap' } },
          h('span', null, uiLang === 'en'
            ? 'Cancelled; completed clips are kept in the video library.'
            : '已取消；已完成的段落保留在视频库。'),
          longElapsedS !== null ? h('span', null, (uiLang === 'en' ? 'Elapsed ' : '已耗时 ') + formatElapsed(longElapsedS, uiLang)) : null) : null,
        longFilmInfo.cancelled && longFilmInfo.cancelledWithActiveSegment
          ? h('div', { style: { fontSize: 11.5, color: c.warn, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
            h('span', { style: { flex: '1 1 200px' } }, uiLang === 'en'
              ? 'The current clip has not yet confirmed stopping on the engine. You can retry cancelling it.'
              : '当前片段尚未确认在引擎中停止，可点击右侧按钮再次尝试取消。'),
            h('button', {
              type: 'button', onClick: cancelLongFilm,
              style: Object.assign({}, smallAction, { cursor: 'pointer' }),
            }, uiLang === 'en' ? 'Retry clip cancel' : '重试取消当前段')) : null,
        longFilmInfo.output ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
          h('span', { style: { fontSize: 12, color: c.text } },
            (longFilmInfo.mode === 'windowed' || longFilmInfo.mode === 'shots'
              ? (uiLang === 'en' ? 'Completed: ' : '已生成：')
              : '已合并：')
              + (longFilmInfo.outputName || String(longFilmInfo.output).split(/[\\/]/).pop())
              + (longFilmInfo.mode === 'reencode'
                ? '（参数不一致，已重新编码）'
                : (longFilmInfo.mode === 'copy'
                  ? '（无损拼接）'
                  : (longFilmInfo.mode === 'windowed'
                    ? (uiLang === 'en' ? ' (native windowed)' : '（原生窗口化）')
                    : (longFilmInfo.mode === 'shots'
                      ? (uiLang === 'en' ? ' (storyboard)' : '（原生故事板）')
                      : ''))))),
          longElapsedS !== null ? h('span', { style: { fontSize: 11.5, color: c.text2, fontFamily: mono } },
            '· ' + (uiLang === 'en' ? 'Total ' : '总耗时 ') + formatElapsed(longElapsedS, uiLang)) : null,
          h('button', {
            type: 'button',
            onClick: () => setPlaying({
              name: longFilmInfo.outputName || '长视频',
              url: API + '/clip?path=' + encodeURIComponent(longFilmInfo.output),
              saved: true, path: longFilmInfo.output,
            }),
            style: longPrimary,
          }, '播放长视频'),
          h('button', {
            type: 'button',
            onClick: () => run(async () => { await call('POST', '/reveal', { path: longFilmInfo.output }) }),
            style: smallAction,
          }, '在文件夹中查看')) : null) : null,
      longFilmInfo.dynamic && Array.isArray(longFilmInfo.prompts)
        && longFilmInfo.prompts.some((text) => String(text || '').trim())
        ? h('details', {
          style: {
            border: '1px solid ' + c.border, borderRadius: 10, padding: '8px 10px', background: c.layer2,
          },
        },
        h('summary', { style: { cursor: 'pointer', fontSize: 12, fontWeight: 600, color: c.text } },
          uiLang === 'en' ? 'Actual prompts for this run' : '本轮实际提示词'),
        h('div', { style: { display: 'grid', gap: 8, marginTop: 8 } },
          longFilmInfo.prompts.map((text, index) => String(text || '').trim()
            ? h('div', { key: 'long-actual-prompt-' + index, style: { display: 'grid', gap: 4 } },
              h('div', { style: { fontSize: 11.5, color: c.text2 } },
                (uiLang === 'en' ? 'Clip ' : '片段 ') + (index + 1)),
              h('pre', {
                style: {
                  margin: 0, padding: '8px 10px', borderRadius: 8, background: c.layer1,
                  border: '1px solid ' + c.border, fontSize: 11.5, lineHeight: 1.6,
                  whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 240, overflow: 'auto',
                  fontFamily: mono, color: c.text,
                },
              }, text))
            : null)))
        : null,
      h('div', { style: { display: 'grid', gap: 6 } },
        h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '已完成的长视频'),
        finishedLongVideos.length
          ? finishedLongVideos.map((file) => {
            const meta = file.meta || {}
            const clipElapsed = meta.elapsedS !== undefined && meta.elapsedS !== null
              ? formatElapsed(meta.elapsedS, uiLang) : ''
            const infoParts = [
              meta.clipCount ? (meta.clipCount + (uiLang === 'en' ? ' clips' : ' 段')) : '',
              clipElapsed ? ((uiLang === 'en' ? '' : '耗时 ') + clipElapsed) : '',
              file.at ? formatShortTime(file.at, uiLang) : '',
            ].filter(Boolean).join(' · ')
            return h('div', {
              key: file.path,
              style: {
                display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '5px 8px', borderRadius: 8,
                border: '1px solid ' + c.border, background: c.layer2, fontSize: 12, minWidth: 0,
              },
            },
            h('span', {
              title: file.path,
              style: {
                flex: '1 1 160px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis',
                whiteSpace: 'nowrap', fontFamily: mono, color: c.text,
              },
            }, file.name),
            h('span', { style: { fontSize: 11, color: c.text2, whiteSpace: 'nowrap', flex: '0 0 auto', fontVariantNumeric: 'tabular-nums' } },
              infoParts),
            setMetaDetail ? h('button', {
              type: 'button',
              onClick: () => setMetaDetail(Object.assign({
                kind: 'long-video',
                name: meta.name || file.name,
                file: file.name,
                path: file.path,
                bytes: file.bytes,
                savedAt: file.at,
              }, meta)),
              style: Object.assign({}, segmentAction, { whiteSpace: 'nowrap', flex: '0 0 auto' }),
            }, uiLang === 'en' ? 'Details' : '详情') : null,
            h('button', {
              type: 'button',
              onClick: () => setPlaying({
                name: file.name, url: API + '/clip?path=' + encodeURIComponent(file.path),
                saved: true, path: file.path,
              }),
              style: Object.assign({}, segmentAction, { whiteSpace: 'nowrap', flex: '0 0 auto' }),
            }, '播放'),
            h('button', {
              type: 'button',
              onClick: () => run(async () => { await call('POST', '/reveal', { path: file.path }) }),
              style: Object.assign({}, segmentAction, { whiteSpace: 'nowrap', flex: '0 0 auto' }),
            }, '文件夹'))
          })
          : h('div', { style: { fontSize: 11.5, color: c.text2 } }, '还没有完成的长视频'))
    )
  )

  return longVideoView()
}
