// First/last-frame (fl) and reference-image (ref) shot cards and queue helpers.
import { h, uiLang } from '../i18n/runtime.js'
import { API, c, SLOT_BUTTON_BORDER, PROMPT_BUTTON_STYLE, mono, isVideoPath, buildTelaReferenceLabels, pathName, FPS, RATIOS, REFERENCE_SLOT_KEYS, AUDIO_SLOT_KEYS, latentSplitOptionsFor, resolveLatentSplit, latentSplitLabel, latentHighSizeFor } from '../api.js'
import { classifyRefMediaExt, validateRefSizeModifier, normalizeRefWindowSpec, validatePinsSpec } from '../../server/reference-rules.js'
import { formatAspectRatio, parseDimsText } from '../media-aspect.js'
import { AspectPreview, button, field, input } from '../components/primitives.js'
import { SubmitEngineHint } from '../components/engine-controls.js'
import { PromptProfileMenuButton } from '../modals/prompt-modals.js'
import { PromptFeedbackBanner } from '../components/prompt-feedback.js'
import { AudioSlot } from '../components/media-slots.js'
import { EcologyShotBar } from '../components/ecology-controls.js'
import { VideoEditShotBar } from '../components/video-edit-controls.js'

export function createShotTabRenderers(ctx) {
  const {
    acceptAudio, activePromptProfile, addShot, audioPanelsOpen, autoAspectFor, busy, changePromptProfile, engine,
    estimate, form, framesFor, imageField, modelPages, mpFor, openPromptManager, patchShot,
    promptBusy, promptFeedbackByShot, promptProfilesForGroup, removeShot, renderTaskPanel, runPrompt, setAudioPanelsOpen,
    setPlaying, setPromptFeedbackByShot, setUndoMap, shellRef, sizeFor, state, submitShot, undoMap, videoAudioMeta,
    workInProgress,
  } = ctx

  // One card per clip: its own keyframes, prompt, duration and seed. Ratio and
  // pixel budget stay global because a batch is normally delivered in one format.
  const shotCard = (shot, index, mode) => {
    const frames = framesFor(shot)
    const manualTypedText = shot.manual ? String(shot.framesText || '').trim() : ''
    const manualTypedFrames = Number(manualTypedText)
    const manualFrameAdjusted = Boolean(manualTypedText
      && (!Number.isFinite(manualTypedFrames) || manualTypedFrames !== frames))
    const busyMode = promptBusy && promptBusy.shotId === shot.id ? promptBusy.mode : null
    const stored = undoMap[shot.id]
    const canUndo = typeof stored === 'string'
    const refKeys = REFERENCE_SLOT_KEYS
    const baseRefKeys = refKeys.slice(0, 9)
    const extraRefKeys = refKeys.slice(9)
    const audioKeys = AUDIO_SLOT_KEYS
    const baseAudioKeys = audioKeys.slice(0, 4)
    const extraAudioKeys = audioKeys.slice(4)
    const refUsed = refKeys.filter((key) => shot[key]).length
    const extraRefUsed = extraRefKeys.filter((key) => shot[key]).length
    const audioUsed = audioKeys.filter((key) => shot[key]).length
    const extraAudioUsed = extraAudioKeys.filter((key) => shot[key]).length
    const refMods = shot.refMods && typeof shot.refMods === 'object' ? shot.refMods : {}
    const updateRefMod = (key, patch) => {
      const prev = refMods[key] && typeof refMods[key] === 'object' ? refMods[key] : {}
      patchShot(shot.id, { refMods: Object.assign({}, refMods, { [key]: Object.assign({}, prev, patch) }) })
    }
    const imageRefItems = refKeys
      .map((key) => {
        const filePath = shot[key]
        if (!filePath || isVideoPath(filePath)) return null
        const mod = refMods[key] || {}
        return { path: filePath, promptOnly: Boolean(mod.promptOnly) }
      })
      .filter(Boolean)
    const pinsCheck = String(shot.pins || '').trim()
      ? validatePinsSpec({
          rawPins: shot.pins,
          imageRefs: imageRefItems,
          frames,
          hasFirst: Boolean(shot.first),
          hasLast: Boolean(shot.last),
        })
      : { ok: true, error: '' }
    const promptGroup = mode === 'ref' ? 'ref' : 'fl'
    const promptProfile = activePromptProfile(promptGroup)
    const promptProfiles = promptProfilesForGroup(promptGroup)
    // Tela numbers pictures/videos independently; a video's reference audio
    // takes an Audio label before extra audio. Show both the input slot and
    // the canonical label so users can write prompts unambiguously.
    const referenceMap = buildTelaReferenceLabels(shot, videoAudioMeta)
    const refLabels = {}
    for (let index = 0; index < refKeys.length; index += 1) {
      const key = refKeys[index]
      const file = shot[key]
      const map = referenceMap.labels[key]
      if (!file) {
        refLabels[key] = '参考图 / 视频（可选）'
      } else if (isVideoPath(file)) {
        refLabels[key] = '槽 ' + (index + 1) + ' · 参考视频 ' + map.tag
          + (map.hasAudio === true ? ' · 参考原声 ' + map.audioTag
            : (map.hasAudio === false ? ' · 没有声音' : ''))
      } else {
        refLabels[key] = '槽 ' + (index + 1) + ' · 参考图 ' + map.tag
      }
    }
    const audioLabels = {}
    for (const key of audioKeys) {
      const map = referenceMap.labels[key]
      audioLabels[key] = shot[key]
        ? { label: '额外添加的音频', tag: map.tag }
        : { label: '额外音频（可选）', tag: '' }
    }
    const videoItems = referenceMap.items.filter((item) => item.kind === 'video')
    const videoAudioTags = videoItems.filter((item) => item.audioTag).map((item) => item.audioTag)
    let audioNumberingNote = ''
    if (mode === 'ref') {
      if (videoItems.some((item) => item.hasAudio === null)) {
        audioNumberingNote = '正在检测参考视频有没有声音；检测完成后再确定下面额外音频的编号。'
      } else if (videoAudioTags.length) {
        audioNumberingNote = '参考视频的声音 ' + videoAudioTags.join('、')
          + ' 已占用；下面第一个额外音频是 <Audio ' + (videoAudioTags.length + 1) + '>，不是 <Audio 1>。'
      } else {
        audioNumberingNote = '参考视频没有声音；下面第一个额外音频是 <Audio 1>。'
      }
    }
    const showAudioPanel = mode === 'ref' && (audioUsed > 0 || Boolean(audioPanelsOpen[shot.id]))
    let audioChoice = ['auto', 'forced', 'generate', 'none'].includes(shot.audio)
      ? shot.audio
      : 'generate'
    if (mode !== 'ref' && audioChoice === 'auto') audioChoice = 'generate'
    const autoWouldForce = mode === 'ref' && referenceMap.forcedAllowed
    let audioModeHint = ''
    let audioModeWarn = false
    if (mode === 'ref') {
      if (audioChoice === 'auto') {
        audioModeHint = autoWouldForce
          ? '自动：将沿用参考视频原声（Tela forced）；提示词不要写 (S1) 或 <d> 新对白标签，改为保留原声并让嘴型同步。'
          : '自动：将生成音频（Tela generate）。'
      } else if (audioChoice === 'forced') {
        audioModeHint = referenceMap.forcedAllowed
          ? '沿用参考视频原声（Tela forced）；提示词不要写 (S1) 或 <d> 新对白标签，改为保留原声并让嘴型同步。'
          : '不可用：' + referenceMap.forcedReason
        audioModeWarn = !referenceMap.forcedAllowed
      } else if (audioChoice === 'none') {
        audioModeHint = '输出无音频（Tela none）。'
      } else {
        audioModeHint = '生成音频（Tela generate）；新对白用 (S1) 和 <d> 标签，音色参考用 <Audio N>。'
        if (autoWouldForce) {
          audioModeHint += ' 检测到带原声的参考视频；想保留原声请改成「自动」或「沿用参考视频原声」。'
          audioModeWarn = true
        }
      }
    }
    const audioModeOptions = mode === 'ref' ? [
      ['auto', '自动（按素材）'],
      ['forced', '沿用参考视频原声'],
      ['generate', '生成音频'],
      ['none', '无音频'],
    ] : [
      ['generate', '生成音频'],
      ['none', '无音频'],
    ]
    const audioModeSelect = h('select', {
      className: 'tw-select',
      value: audioChoice,
      onChange: (e) => patchShot(shot.id, { audio: e.target.value }),
      title: mode === 'ref' ? '参考视频原声、生成音频或无音频' : '生成音频或无音频',
    }, audioModeOptions.map(([value, label]) => h('option', {
      key: value, value,
      disabled: value === 'forced' && !referenceMap.forcedAllowed,
    }, label)))
    // First 9 reference slots stay visible in a 3x3 block; slots 10..16 live in
    // a clean collapsible disclosure so the default card stays compact.
    const renderRefField = (key) => {
      const file = shot[key]
      const mod = refMods[key] || {}
      const mediaKind = file ? classifyRefMediaExt(file) : ''
      const szErr = file && mod.size ? validateRefSizeModifier(mod.size, mediaKind || 'image').error : ''
      const winErr = file && mod.window ? normalizeRefWindowSpec(mod.window).error : ''
      return h('div', { key, style: { minWidth: 0, display: 'grid', gap: 4 } },
        imageField(shot, key, refLabels[key], { fill: true }),
        file ? h('details', {
          open: Boolean(mod.size || mod.window || mod.promptOnly || szErr || winErr),
          style: { fontSize: 10.5, color: c.text2 },
        },
          h('summary', { style: { cursor: 'pointer', userSelect: 'none' } },
            uiLang === 'en' ? 'Ref modifiers' : '参考修饰符'),
          h('div', { style: { display: 'grid', gap: 4, marginTop: 4, padding: 6, borderRadius: 6, background: c.layer1, border: '1px solid ' + c.border } },
            h('input', {
              value: mod.size || '',
              placeholder: mediaKind === 'video' ? 'size: 0.5mp' : 'size: 0.5mp / match / max',
              onChange: (e) => updateRefMod(key, { size: e.target.value }),
              style: { width: '100%', boxSizing: 'border-box', padding: '3px 6px', borderRadius: 5, fontSize: 10.5, border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text },
            }),
            h('input', {
              value: mod.window || '',
              placeholder: uiLang === 'en' ? 'window: e.g. 0-2' : '窗口 window：如 0-2',
              onChange: (e) => updateRefMod(key, { window: e.target.value }),
              style: { width: '100%', boxSizing: 'border-box', padding: '3px 6px', borderRadius: 5, fontSize: 10.5, border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text },
            }),
            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' } },
              h('input', {
                type: 'checkbox',
                checked: Boolean(mod.promptOnly),
                onChange: (e) => updateRefMod(key, { promptOnly: e.target.checked }),
                style: { margin: 0, accentColor: c.brand },
              }),
              h('span', null, uiLang === 'en' ? 'Prompt only (:prompt)' : '仅文本参考（:prompt）')),
            (szErr || winErr) ? h('div', { style: { color: c.error, lineHeight: 1.4 } }, szErr || winErr) : null)) : null)
    }
    const refFields = baseRefKeys.map(renderRefField)
    const extraRefFields = extraRefKeys.map(renderRefField)
    const pinsBar = (mode === 'ref' || refUsed > 0) ? h('div', {
      style: { display: 'grid', gap: 4, marginTop: 4 },
    },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11 } },
        h('span', { style: { color: c.text2 } }, 'pins'),
        h('input', {
          value: shot.pins || '',
          placeholder: uiLang === 'en' ? 'e.g. 0,none (1 per image ref)' : '钉帧，如 0,none（数量须与参考图一致）',
          onChange: (e) => patchShot(shot.id, { pins: e.target.value }),
          style: { flex: '1 1 160px', minWidth: 0, padding: '4px 8px', borderRadius: 6, fontSize: 11, border: '1px solid ' + (pinsCheck.ok ? c.borderStrong : c.error), background: c.layer1, color: c.text },
        })),
      pinsCheck.ok ? null : h('div', { style: { fontSize: 10.5, color: c.error, lineHeight: 1.5 } }, pinsCheck.error)) : null
    const renderAudioSlot = (key) => h(AudioSlot, {
      key,
      file: shot[key],
      label: audioLabels[key].label,
      tag: audioLabels[key].tag,
      onFile: (picked) => acceptAudio(picked, { shotId: shot.id, field: key }),
      onClear: () => patchShot(shot.id, { [key]: '' }),
      onPlay: () => setPlaying({
        name: pathName(shot[key]),
        url: API + '/clip?path=' + encodeURIComponent(shot[key]),
        audio: true,
        saved: true,
        path: shot[key],
      }),
    })
    // "Auto" follows the first available source: keyframes, then optional
    // refs for FL2VA; reference slots in order for Ref2VA. The hint names the
    // source so it is clear which picture/video defines the ratio.
    let autoRatioHint = ''
    if (shot.ratio === 'auto') {
      const source = autoAspectFor ? autoAspectFor(shot, mode) : null
      const sourceLabel = (item) => {
        if (!item) return ''
        if (item.field === 'first') return uiLang === 'en' ? 'first frame' : '首帧'
        if (item.field === 'last') return uiLang === 'en' ? 'last frame' : '尾帧'
        const slot = String(item.field).replace(/^ref/, '') || '1'
        const video = isVideoPath(item.path)
        return uiLang === 'en'
          ? (video ? 'reference video ' : 'reference image ') + slot
          : (video ? '参考视频 ' : '参考图 ') + slot
      }
      if (!source) {
        autoRatioHint = uiLang === 'en'
          ? 'Auto ratio: no media yet, using 9:16'
          : '自动比例：还没放素材，先按 9:16'
      } else if (source.w > 0) {
        autoRatioHint = (uiLang === 'en' ? 'Auto ratio: follows ' : '自动比例：跟随')
          + sourceLabel(source) + ' ' + source.w + '×' + source.h
          + ' · ' + formatAspectRatio(source.w, source.h, uiLang)
      } else {
        autoRatioHint = (uiLang === 'en' ? 'Auto ratio: follows ' : '自动比例：跟随')
          + sourceLabel(source) + (uiLang === 'en' ? ', reading dimensions…' : '，正在读取尺寸…')
      }
    }
    const accent = mode === 'fl' ? '#4f8cff' : '#a855f7'
    const generationSummary = (modelPages[mode] || {}).summary || {}
    const latentActive = generationSummary.kind === 'latent'
    const latentStepTotal = Number(generationSummary.latentSteps)
    const latentSplitChoices = latentActive ? latentSplitOptionsFor(latentStepTotal) : []
    const latentSplitValue = latentActive ? resolveLatentSplit(latentStepTotal, shot.latentSplit) : ''
    const lowSize = sizeFor(shot, mode)
    const actualDims = parseDimsText(lowSize)
    const latentHigh = latentActive ? latentHighSizeFor(lowSize, shot.latentScale) : ''
    const highMp = latentHigh
      ? (latentHigh.split('x').map(Number).reduce((a, b) => a * b, 1) / 1048576).toFixed(2)
      : ''
    return h('div', {
      key: shot.id,
      className: 'tw-card',
      style: {
        padding: '14px 16px 14px 18px', display: 'grid', gap: 12,
        '--tw-accent': accent,
      },
    },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
      // Sequence badge stays, but quietly: it is only a position hint and it
      // shifts when a clip is deleted, so the name is what identifies a clip.
      h('span', {
        className: 'tw-badge',
        style: {
          display: 'inline-flex', alignItems: 'center', flex: '0 0 auto',
          padding: '2px 10px', borderRadius: 999, fontSize: 11,
        },
      }, '片段 ' + (index + 1)),
      h('input', {
        value: shot.name,
        placeholder: '请输入名称（默认用提示词开头）',
        onChange: (e) => patchShot(shot.id, { name: e.target.value }),
        style: {
          flex: '1 1 220px', maxWidth: 340, minWidth: 0, padding: '7px 12px', borderRadius: 8,
          fontSize: 13, color: c.text, background: c.layer1, boxSizing: 'border-box',
          border: '1px solid ' + c.borderStrong, outline: 'none',
          boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
        },
      }),
      h('div', { style: { flex: 1 } }),
      form.shots.length > 1 ? h('button', {
        type: 'button', onClick: () => removeShot(shot.id),
        className: 'tw-prompt-manage is-danger', title: '删除这个片段',
      },
      h('svg', {
        viewBox: '0 0 24 24', width: 14, height: 14, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
      h('path', { d: 'M4 7h16' }),
      h('path', { d: 'M9 7V4h6v3' }),
      h('path', { d: 'M6 7l1 13h10l1-13' }),
      h('path', { d: 'M10 11v5M14 11v5' })),
      h('span', null, '删除')) : null),
    h('div', { className: 'tw-shot-grid' },
      // Two separate material columns: keyframes belong to FL2VA, references
      // to Ref2VA. Keeping them apart stops the two pipelines from looking
      // like one pool of ten pictures.
      h('div', {
        className: mode === 'ref' ? 'tw-ref-col' : 'tw-fl-col',
      },
        h('div', {
          className: 'tw-inset',
          style: { display: 'grid', gap: 8, padding: 10, minWidth: 0 },
        },
        mode === 'fl'
          ? h('div', { style: { fontSize: 12, color: accent, fontWeight: 600 } }, '首尾帧（FL2VA）')
          : h('div', { style: { fontSize: 12, color: accent, fontWeight: 600 } },
              '参考图（Ref2VA） · 已放 ' + refUsed + ' 张'),
        // Nine references read as a 3×3 block; slots 10..16 expand cleanly below.
        h('div', {
          className: mode === 'ref' ? 'tw-ref-grid' : 'tw-fl-slots',
        },
          mode === 'fl'
            ? [imageField(shot, 'first', '首帧（可选）', { fill: true }), imageField(shot, 'last', '尾帧（可选）', { fill: true })]
            : refFields),
        mode === 'ref' ? h('details', {
          open: extraRefUsed > 0,
          style: { fontSize: 11, color: c.text2 },
        },
          h('summary', { style: { cursor: 'pointer', userSelect: 'none' } },
            uiLang === 'en'
              ? 'More reference slots (10–16, ' + extraRefUsed + ' used)'
              : '更多参考槽（10–16，已放 ' + extraRefUsed + ' 个）'),
          h('div', { className: 'tw-ref-grid', style: { marginTop: 8 } }, extraRefFields)) : null,
        mode === 'fl' ? h('details', {
          open: refUsed > 0 || audioUsed > 0,
          style: { fontSize: 11, color: c.text2, marginTop: 4 },
        },
          h('summary', { style: { cursor: 'pointer', userSelect: 'none' } },
            uiLang === 'en'
              ? 'Optional refs & audio (FL2VA, ' + (refUsed + audioUsed) + ' used)'
              : '附加参考素材 / 音频（FL2VA 可选，已放 ' + (refUsed + audioUsed) + ' 项）'),
          h('div', { style: { display: 'grid', gap: 8, marginTop: 8 } },
            h('div', {
              style: {
                fontSize: 10.5, lineHeight: 1.55, color: c.warn, padding: '6px 8px', borderRadius: 6,
                background: 'color-mix(in srgb, ' + c.warn + ' 10%, transparent)',
                border: '1px solid color-mix(in srgb, ' + c.warn + ' 30%, transparent)',
              },
            }, uiLang === 'en'
              ? 'Tela 0.6.1 serve limit: HTTP image refs (job.refs) trigger an upstream ledger lock conflict (fixed in 0.6.2+). On 0.6.1, first_frame / last_frame are unaffected.'
              : 'Tela 0.6.1 serve 已知边界：携带图片参考（job.refs）会触发上游账本锁冲突（0.6.2+ 已修复）；0.6.1 下首尾帧 first_frame / last_frame 不受影响。'),
            h('div', { className: 'tw-ref-grid' }, refFields),
            extraRefUsed > 0 ? h('div', { className: 'tw-ref-grid' }, extraRefFields) : null,
            h('div', { className: 'tw-audio-grid' }, baseAudioKeys.map(renderAudioSlot)))) : null,
        pinsBar,
        mode === 'ref' && !showAudioPanel ? h('div', {
          style: { display: 'grid', gap: 5 },
        },
        h('button', {
          type: 'button',
          onClick: () => setAudioPanelsOpen((prev) => Object.assign({}, prev, { [shot.id]: true })),
          title: '参考视频自带的声音会自动编号；这里只放你另外上传的音频',
          style: {
            width: '100%', padding: '6px 10px', borderRadius: 8,
            border: '1px solid ' + c.borderStrong, background: c.layer2,
            color: c.text, fontSize: 11.5, cursor: 'pointer', textAlign: 'center',
          },
        }, '＋ 添加额外音频'),
        h('div', { style: { fontSize: 10.5, color: c.text2, lineHeight: 1.55 } },
          '参考视频自带的声音会自动编号；需要另外上传声音时再添加。')) : null),
        mode === 'ref' && showAudioPanel ? h('div', {
          className: 'tw-inset',
          style: { display: 'grid', gap: 8, padding: 10, minWidth: 0 },
        },
        h('div', {
          style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
        },
        h('div', { style: { fontSize: 12, color: accent, fontWeight: 600 } },
          '额外添加的音频 · 已放 ' + audioUsed + ' 个'),
        audioUsed === 0 ? h('button', {
          type: 'button',
          onClick: () => setAudioPanelsOpen((prev) => Object.assign({}, prev, { [shot.id]: false })),
          style: {
            padding: '2px 8px', borderRadius: 6, border: '1px solid ' + c.borderStrong,
            background: c.layer2, color: c.text2, fontSize: 10.5, cursor: 'pointer',
          },
        }, '收起') : null),
        audioNumberingNote ? h('div', {
          style: {
            fontSize: 10.5, lineHeight: 1.55, color: c.text,
            background: c.layer1, border: '1px solid ' + c.borderStrong,
            borderRadius: 8, padding: '6px 8px',
          },
        }, audioNumberingNote) : null,
        h('div', { className: 'tw-audio-grid' }, baseAudioKeys.map(renderAudioSlot)),
        h('details', {
          open: extraAudioUsed > 0,
          style: { fontSize: 11, color: c.text2 },
        },
          h('summary', { style: { cursor: 'pointer', userSelect: 'none' } },
            uiLang === 'en'
              ? 'More audio slots (5–16, ' + extraAudioUsed + ' used)'
              : '更多音频槽（5–16，已放 ' + extraAudioUsed + ' 个）'),
          h('div', { className: 'tw-audio-grid', style: { marginTop: 8 } }, extraAudioKeys.map(renderAudioSlot))),
        h('div', { style: { fontSize: 10.5, color: c.text2, lineHeight: 1.65 } },
          '每个已填参考槽会显示引用标签；AI 扩写会收到同一份清单。'
          + '最终提示词不要使用“参考视频5 / 槽5”这类界面编号，直接使用引用标签。')) : null),
      h('div', { className: 'tw-prompt-col' },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h('span', { style: { color: c.text, fontWeight: 600 } }, '提示词'),
          h('div', {
            className: 'tw-prompt-tools',
          },
          canUndo ? h('button', {
            type: 'button',
            className: 'tw-btn',
            onClick: () => {
              patchShot(shot.id, { prompt: stored })
              setUndoMap((prev) => {
                const next = Object.assign({}, prev)
                delete next[shot.id]
                return next
              })
            },
            title: '撤销上一次提示词生成',
            style: PROMPT_BUTTON_STYLE,
          },
          h('svg', {
            viewBox: '0 0 24 24', width: 14, height: 14, fill: 'none',
            stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
            'aria-hidden': 'true',
          },
          h('path', { d: 'M9 14 4 9l5-5' }),
          h('path', { d: 'M4 9h10a6 6 0 0 1 0 12h-2' })),
          h('span', null, '撤销')) : null,
          h('button', {
            type: 'button', className: 'tw-btn',
            onClick: () => runPrompt(shot, 'format', mode),
            disabled: promptBusy !== null,
            title: '把提示词整理成 H3 格式，并把口语化的素材引用改成正确标签（不新增内容）',
            style: Object.assign({}, PROMPT_BUTTON_STYLE, {
              cursor: promptBusy !== null ? 'default' : 'pointer',
              opacity: promptBusy !== null ? 0.55 : 1,
            }),
          }, busyMode === 'format' ? '整理中…' : '规范提示词'),
          h('button', {
            type: 'button', className: 'tw-btn',
            onClick: () => runPrompt(shot, 'expand', mode),
            disabled: promptBusy !== null,
            title: '使用当前提示词风格做 AI 扩写。使用顶部「LLM 设置」中选用的对话模型（不是 Tela 视频引擎模型）。',
            style: Object.assign({}, PROMPT_BUTTON_STYLE, {
              cursor: promptBusy !== null ? 'default' : 'pointer',
              opacity: promptBusy !== null ? 0.55 : 1,
            }),
          }, busyMode === 'expand' ? '扩写中…' : 'AI 扩写'),
          h(PromptProfileMenuButton, {
            group: promptGroup,
            profile: promptProfile,
            profiles: promptProfiles,
            unified: true,
            onSelectProfile: (id) => changePromptProfile(promptGroup, id),
            onManage: () => openPromptManager(promptGroup),
            panelRef: shellRef,
          }),
        )),
        h('textarea', {
          value: shot.prompt,
          onChange: (e) => patchShot(shot.id, { prompt: e.target.value }),
          style: {
            flex: 1, minHeight: 224, padding: '10px 12px', fontSize: 13,
            fontFamily: mono, resize: 'vertical', boxSizing: 'border-box',
          },
        }),
        h(PromptFeedbackBanner, {
          feedback: promptFeedbackByShot && promptFeedbackByShot[shot.id],
          onDismiss: () => setPromptFeedbackByShot && setPromptFeedbackByShot((prev) => {
            if (!prev || !prev[shot.id]) return prev
            const next = Object.assign({}, prev)
            delete next[shot.id]
            return next
          }),
        })),
    ),
    h('div', {
      className: 'tw-param-grid',
    },
      field('画面比例', h('select', {
        className: 'tw-select',
        value: shot.ratio,
        onChange: (e) => patchShot(shot.id, { ratio: e.target.value }),
      }, [
        h('option', { key: 'auto', value: 'auto' },
          mode === 'ref' ? '自动（跟随参考图/视频）' : '自动（跟随首尾帧）'),
        ...RATIOS.map(([label]) => h('option', { key: label, value: label }, label)),
      ])),
      field(latentActive ? '一采像素量（MP）' : '像素量（MP）', input({
        type: 'number', step: '0.1', min: '0.1', value: shot.mp,
        onChange: (e) => patchShot(shot.id, { mp: e.target.value }),
      })),
      field('时长（秒）', input({
        type: 'number', step: '0.1', min: '0.2', value: shot.seconds,
        onChange: (e) => patchShot(shot.id, { seconds: e.target.value }),
      })),
      field('种子', input({
        value: shot.seed,
        placeholder: '-1 随机',
        title: '留空或 -1 = 每次随机；填数字 = 固定可复现',
        onChange: (e) => patchShot(shot.id, { seed: e.target.value }),
      }), { title: '留空或 -1 = 每次随机；填数字 = 固定可复现' }),
      field('音频', audioModeSelect),
    ),
    autoRatioHint ? h('div', {
      style: {
        fontSize: 11, lineHeight: 1.55, color: c.text2, marginTop: -4,
        overflowWrap: 'anywhere',
      },
    }, autoRatioHint) : null,
    mode === 'ref' ? h('div', {
      style: {
        fontSize: 11, lineHeight: 1.55, color: audioModeWarn ? c.warn : c.text2,
        marginTop: -4, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
        overflowWrap: 'anywhere',
      },
    },
    h('span', null, audioModeHint),
    audioChoice === 'generate' && autoWouldForce ? h('button', {
      type: 'button',
      onClick: () => patchShot(shot.id, { audio: 'auto' }),
      style: {
        padding: '2px 8px', borderRadius: 6, border: '1px solid ' + SLOT_BUTTON_BORDER,
        background: c.layer2, color: c.text, fontSize: 10.5, cursor: 'pointer',
      },
    }, '改用自动') : null) : null,
    latentActive ? h('div', {
      className: 'tw-grid-2',
    },
    field('二采拆分（总步数 ' + (Number.isInteger(latentStepTotal) && latentStepTotal >= 2 ? latentStepTotal : '?') + '）', h('select', {
        className: 'tw-select',
        value: latentSplitValue,
        disabled: latentSplitChoices.length === 0,
        onChange: (e) => patchShot(shot.id, { latentSplit: e.target.value }),
        style: { opacity: latentSplitChoices.length === 0 ? 0.55 : 1 },
      }, latentSplitChoices.length
        ? latentSplitChoices.map((value) => h('option', { key: value, value }, latentSplitLabel(value)))
        : [h('option', { key: 'invalid', value: '' }, '当前模型总步数无效')])),
      field('二采倍率（相对一采）', input({
        type: 'number', step: '0.25', min: '1', max: '4', value: shot.latentScale || '2',
        onChange: (e) => patchShot(shot.id, { latentScale: e.target.value }),
      })),
      h('div', {
        style: { gridColumn: '1 / -1', fontSize: 11, color: c.text2, lineHeight: 1.6 },
      },
      '一采 + 二采 = 总步数；每步 sigma 由 Tela 按当前模型调度自动生成。' +
      '总步数在「修改模型配置 → 二采总步数方案」里改。')) : null,
    h(EcologyShotBar, { shot, patchShot, busy }),
    h(VideoEditShotBar, { shot, patchShot, busy }),
    h('div', {
      className: 'tw-shot-actual',
    },
      h(AspectPreview, {
        width: actualDims ? actualDims.w : 0,
        height: actualDims ? actualDims.h : 0,
        size: 38,
      }),
      h('span', null, '实际：'),
      h('b', { style: { color: c.text, fontFamily: mono } },
        latentActive && latentHigh
          ? lowSize.replace('x', '×') + ' → ' + latentHigh.replace('x', '×')
            + ' · 一采 ' + mpFor(shot, mode) + ' MP → 二采 ' + highMp + ' MP · '
            + frames + ' 帧 · ' + (frames / FPS).toFixed(1) + ' 秒'
          : sizeFor(shot, mode).replace('x', '×') + ' · ' + mpFor(shot, mode) + ' MP · '
            + frames + ' 帧 · ' + (frames / FPS).toFixed(1) + ' 秒'),
      h('span', { style: { color: c.brand, fontFamily: mono } }, '≈ ' + estimate(shot, mode)),
      h('span', null, '（宽高取最近 32 倍数，同 ComfyUI；帧数取 17n+5，H3 模型要求）'),
      h('div', { style: { flex: 1 } }),
      h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', whiteSpace: 'nowrap', flex: '0 0 auto' } },
        h('input', {
          type: 'checkbox', checked: shot.manual,
          onChange: (e) => patchShot(shot.id, { manual: e.target.checked }),
        }),
        '手动指定'),
    ),
    shot.manual ? h('div', { className: 'tw-grid-2' },
      field('尺寸（写成 宽x高，只能是字母 x）', input({
        value: shot.sizeText, placeholder: sizeFor(shot, mode),
        onChange: (e) => patchShot(shot.id, { sizeText: e.target.value }),
      })),
      field('帧数（17n+5）', input({
        value: shot.framesText, placeholder: String(frames),
        onChange: (e) => patchShot(shot.id, { framesText: e.target.value }),
      })),
    ) : null,
    shot.manual && manualFrameAdjusted ? h('div', {
      style: { fontSize: 11, color: c.warn, lineHeight: 1.6 },
    }, !Number.isFinite(manualTypedFrames)
      ? '帧数输入无法识别，会按 ' + frames + ' 帧提交。'
      : '手动帧数会按 17n+5 对齐为 ' + frames + ' 帧提交。') : null,
    h('div', { className: 'tw-shot-submit' },
      button('提交任务', () => submitShot(shot), { primary: true, disabled: busy }),
      h('span', { style: { fontSize: 12.5, color: c.text2 } }, '只提交本片段任务')),
    h(SubmitEngineHint, {
      pageId: mode === 'ref' ? 'ref' : 'fl',
      pages: modelPages,
      engine,
      workRunning: workInProgress,
    }))
  }

  // Tasks belong to the clip that produced them, so each card carries its own
  // list instead of one global table.
  const shotTasks = (shot) => renderTaskPanel(
    (state ? state.jobs || [] : []).filter((job) => job.source === shot.id),
    '本片段的任务',
    shot.name,
  )

  const addBlock = () => h('section', {
    key: 'add',
    className: 'tw-add',
    style: {
      border: '1px dashed ' + c.borderStrong, borderRadius: 12,
      background: c.layer1, padding: 10,
    },
  },
  h('button', {
    type: 'button', onClick: addShot,
    style: {
      width: '100%', padding: '20px 24px', borderRadius: 10, fontSize: 16, fontWeight: 600,
      letterSpacing: 0.3, cursor: 'pointer', border: '1px dashed ' + c.borderStrong,
      background: c.layer2, color: c.text, whiteSpace: 'nowrap',
    },
  }, '+ 添加下一个片段'))

  return { shotCard, shotTasks, addBlock }
}
