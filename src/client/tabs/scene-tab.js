// Scene/background replacement (Viggle Edit) tab.
import React from 'react'
import { h, uiLang } from '../i18n/runtime.js'
import { API, normalizeRefSlots, c, mono, pathName, shortStamp, defaultNamePrefix, call, uploadWithProgress } from '../api.js'
import { formatAspectRatio, parseDimsText } from '../media-aspect.js'
import { AspectPreview, button } from '../components/primitives.js'
import { ImageSlot } from '../components/media-slots.js'
import { SubmitEngineHint } from '../components/engine-controls.js'

export function renderSceneTab(ctx) {
  const {
    engine, ensureEngineForPage, flash, modelPages, renderTaskPanel, run, sceneActiveRef,
    sceneAspect, sceneFps, sceneFrames, sceneGuide, sceneMP, scenePrompt, scenePxH, scenePxW,
    sceneRefs, sceneSeconds, sceneUpload, setPlaying, setSceneActiveRef, setSceneAspect,
    setSceneFps, setSceneFrames, setSceneGuide, setSceneMP, setScenePrompt, setScenePxH,
    setScenePxW, setSceneRefs, setSceneSeconds, setSceneUpload, setZoom, state, workInProgress,
  } = ctx

  // --- Viggle Edit tab (场景/背景替换) ------------------------------------
  // Same engine family as 人物替换, but the edit LoRA: the prompt plus painted
  // frames describe what changes, while motion, camera and audio stay.
  const sceneView = () => {
    const tiny = (text, onClick, opts) => button(text, onClick, opts)
    const inputStyle = {
      width: 78, padding: '5px 10px', borderRadius: 8, fontSize: 12,
      color: c.text, background: 'var(--dsw-alias-bg-layer-1)',
      border: '1px solid ' + c.border, outline: 'none', boxSizing: 'border-box',
    }
    const legalFrames = (value) => (value >= 5 ? 5 + 17 * Math.floor((value - 5) / 17) : 0)
    const fpsOk = sceneFps > 0 && Math.abs(sceneFps - 24) < 0.02
    const framesLegal = Boolean(sceneFrames && legalFrames(sceneFrames) === sceneFrames)
    const secondsText = (sceneSeconds > 0
      ? sceneSeconds
      : (sceneFrames && sceneFps > 0 ? sceneFrames / sceneFps : 0)).toFixed(2)
    const aspectRatio = (() => {
      if (sceneAspect !== 'auto') {
        const parts = String(sceneAspect).split(':').map(Number)
        if (parts.length === 2 && parts[0] > 0 && parts[1] > 0) return parts[0] / parts[1]
      }
      if (scenePxW > 0 && scenePxH > 0) return scenePxW / scenePxH
      return 9 / 16
    })()
    const mpValue = Math.min(4, Math.max(0.05, Number(sceneMP) || 0.38))
    const sizeValue = (() => {
      const area = mpValue * 1e6
      const align = (value) => Math.max(32, Math.round(value / 32) * 32)
      return align(Math.sqrt(area * aspectRatio)) + 'x' + align(Math.sqrt(area / aspectRatio))
    })()
    const sizeDims = parseDimsText(sizeValue)
    const sceneRows = normalizeRefSlots(sceneRefs, 2)
    const sceneFilled = sceneRows
      .map((row, index) => ({ row, index }))
      .filter((item) => item.row.path)
    const sceneOrder = new Map(sceneFilled.map((item, order) => [item.index, order + 1]))
    const refsDone = sceneFilled.length > 0
    const promptDone = Boolean(scenePrompt.trim())
    const ready = Boolean(sceneGuide && fpsOk && framesLegal && refsDone && promptDone)
    const blockReason = ready
      ? '可以提交了'
      : (!sceneGuide
        ? '先做第 ① 步'
        : (!fpsOk
          ? '引导视频必须是 24 fps，去第 ② 步转成 24fps'
          : (!framesLegal
            ? '帧数必须是 17n+5（当前 ' + sceneFrames + '，最接近 ' + legalFrames(sceneFrames) + '）'
            : (!refsDone ? '先做第 ③ 步（放一张目标帧）' : '先写第 ④ 步的提示词'))))
    const applyClip = (payload) => {
      setSceneGuide(payload.path)
      setSceneFrames(payload.probe && payload.probe.frames ? payload.probe.frames : 0)
      setSceneFps(payload.probe && payload.probe.fps ? payload.probe.fps : 0)
      setSceneSeconds(payload.probe && payload.probe.duration ? payload.probe.duration : 0)
      setScenePxW(payload.probe && payload.probe.width ? payload.probe.width : 0)
      setScenePxH(payload.probe && payload.probe.height ? payload.probe.height : 0)
      call('GET', '/frame-count?path=' + encodeURIComponent(payload.path))
        .then((info) => { if (info && info.frames) setSceneFrames(info.frames) })
        .catch(() => undefined)
    }
    const ingest = (file) => {
      if (!file) return
      run(async () => {
        setSceneUpload({ name: file.name, pct: 0 })
        try {
          const payload = await uploadWithProgress(file, (pct) => setSceneUpload({ name: file.name, pct }))
          if (/\.mp4$/i.test(payload.path)) {
            applyClip(payload)
          } else {
            const out = await call('POST', '/video-tool', { path: payload.path, action: 'normalize' })
            applyClip({ path: out.path, probe: out.probe })
            flash('已转成 mp4：' + out.name)
          }
        } finally {
          setSceneUpload(null)
        }
      })
    }
    const pickScene = (event) => {
      const file = event.target.files && event.target.files[0]
      event.target.value = ''
      ingest(file)
    }
    const dropScene = (event) => {
      event.preventDefault()
      event.stopPropagation()
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
      ingest(file)
    }
    const runTool = (payload) => run(async () => {
      if (!sceneGuide) throw new Error('先选视频')
      const out = await call('POST', '/video-tool', Object.assign({ path: sceneGuide }, payload))
      applyClip({ path: out.path, probe: out.probe })
      flash('已生成：' + out.name)
    })
    const putSceneRef = (file, index) => run(async () => {
      if (!file) return
      if (!/^image\//.test(file.type || '') && !/\.(jpe?g|png|webp)$/i.test(file.name || '')) {
        throw new Error('目标帧只支持图片')
      }
      const payload = await uploadWithProgress(file, () => undefined)
      setSceneRefs((prev) => {
        const next = normalizeRefSlots(prev, 2)
        next[index] = { path: payload.path, pin: next[index] ? next[index].pin : '' }
        return next
      })
      setSceneActiveRef(index)
    })
    const clearSceneRef = (index) => setSceneRefs((prev) => {
      const next = normalizeRefSlots(prev, 2)
      next[index] = { path: '', pin: '' }
      return next
    })
    const scenePasteTarget = () => {
      if (sceneActiveRef !== null && sceneActiveRef >= 0 && sceneActiveRef < 2) return sceneActiveRef
      const empty = normalizeRefSlots(sceneRefs, 2).findIndex((row) => !row.path)
      return empty >= 0 ? empty : 1
    }
    const onScenePaste = (event) => {
      const items = event.clipboardData && event.clipboardData.items
        ? Array.from(event.clipboardData.items)
        : []
      for (const item of items) {
        if (item.kind !== 'file') continue
        const file = item.getAsFile()
        if (!file) continue
        const isImage = /^image\//.test(file.type || '') || /\.(jpe?g|png|webp)$/i.test(file.name || '')
        if (!isImage) continue
        event.preventDefault()
        putSceneRef(file, scenePasteTarget())
        return
      }
    }
    const onSceneRefDrop = (event) => {
      event.preventDefault()
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
      if (file) putSceneRef(file, scenePasteTarget())
    }
    const sceneRefSlot = (index) => {
      const row = sceneRows[index]
      const order = sceneOrder.get(index)
      const label = row.path
        ? h(React.Fragment, null,
            '目标帧 ' + order,
            h('span', { style: { fontFamily: mono, fontSize: 11, opacity: 0.75 } },
              ' <Picture ' + order + '>'))
        : '添加目标帧'
      const pin = row.path
        ? h('div', {
            style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: c.text2, marginTop: 2 },
          },
          h('span', null, '钉帧'),
          h('input', {
            value: row.pin, inputMode: 'numeric', placeholder: '留空',
            onChange: (event) => {
              const value = event.target.value
              setSceneRefs((prev) => {
                const next = normalizeRefSlots(prev, 2)
                next[index] = Object.assign({}, next[index], { pin: value })
                return next
              })
            },
            style: {
              width: 56, padding: '2px 6px', borderRadius: 6, fontSize: 10.5, color: c.text,
              background: c.layer1, border: '1px solid ' + c.border, outline: 'none',
            },
          })) : null
      return h('div', { key: 'scene-ref-' + index, style: { display: 'grid', gap: 6, width: '100%', minWidth: 0 } },
        h(ImageSlot, {
          label,
          file: row.path,
          active: sceneActiveRef === index,
          onSelect: () => setSceneActiveRef(index),
          onFile: (file) => putSceneRef(file, index),
          onOpen: () => { if (row.path) setZoom({ path: row.path }) },
          onClear: () => clearSceneRef(index),
          accept: 'image/png,image/jpeg,image/webp',
          fill: true,
        }),
        pin)
    }
    const template = () => setScenePrompt([
      'subject_definitions:',
      '<Subject 1>: 你在 <Picture 1> 里画的人物（保持长相、发型、服装不变）。',
      '',
      'summary:',
      '[reference generation] 把 <Video 1> 的背景和场景替换成 <Picture 1> 里的样子，人物、动作、镜头和原声保持不变。',
      '',
      'retention_analysis:',
      '<Video 1> (throughout [Shot 1]): 表演、运镜、剪辑与音轨逐帧保留。',
      '<Picture 1> (throughout [Shot 1]): 背景结构、家具、光线方向和色调来自这张目标帧。',
      '',
      'detailed_description:',
      '[Shot 1] One continuous shot, 0.00–' + secondsText + ' s: 背景换成 <Picture 1> 的场景，人物与动作照 <Video 1> 保持不变。',
      '',
      'overall_soundscape:',
      '沿用 <Video 1> 的原声。',
      '',
      'non_diegetic_music: N/A',
    ].join('\n'))
    const submit = () => run(async () => {
      if (!sceneGuide) throw new Error('先上传视频')
      if (!fpsOk) throw new Error('引导视频必须是 24 fps，请先在第 ② 步点「转成 24fps」')
      if (!framesLegal) throw new Error('帧数必须是 17n+5，先点「裁到 ' + legalFrames(sceneFrames) + ' 帧」')
      if (!sceneFilled.length) throw new Error('至少放一张目标帧')
      if (!scenePrompt.trim()) throw new Error('提示词是空的')
      const rawPins = sceneFilled.map((item) => String(item.row.pin || '').trim())
      const pinned = rawPins.filter(Boolean).length > 0
      const pins = pinned
        ? rawPins.map((raw) => {
            if (!raw) return 'none'
            const frame = Number(raw)
            if (!Number.isInteger(frame) || frame < 0) throw new Error('钉帧必须是整数帧号：' + raw)
            if (frame >= sceneFrames) throw new Error('钉帧 ' + frame + ' 超出范围（总帧数 ' + sceneFrames + '）')
            return String(frame)
          }).join(',')
        : ''
      await ensureEngineForPage('scene')
      await call('POST', '/jobs', {
        name: defaultNamePrefix('scene') + shortStamp(),
        prompt: scenePrompt,
        size: sizeValue,
        frames: sceneFrames,
        seed: '-1',
        audio: 'forced',
        pins: pins || undefined,
        refs: sceneFilled.map((item) => item.row.path).concat([sceneGuide]),
      })
      flash('已提交场景替换任务：' + sceneFrames + ' 帧')
    })
    const sceneJobs = (state && Array.isArray(state.jobs) ? state.jobs : []).filter((job) => /^(?:场景替换|换场景|scene-replacement-|scene-change-)/i.test(job.name || ''))
    const stepHead = (number, title, done, hint) => h('div', { className: 'tw-step-head' },
      h('span', {
        style: {
          width: 22, height: 22, borderRadius: 999, display: 'grid', placeItems: 'center',
          fontSize: 11.5, fontWeight: 600, flex: '0 0 auto',
          color: done ? 'var(--dsw-alias-bg-base)' : c.text2,
          background: done ? c.ok : 'var(--dsw-alias-bg-layer-2)',
          border: '1px solid ' + (done ? 'transparent' : c.border),
        },
      }, done ? '✓' : String(number)),
      h('span', { style: { fontSize: 12.5, fontWeight: 600 } }, title),
      h('div', { style: { flex: 1 } }),
      hint ? h('span', { style: { fontSize: 11, color: c.text2, minWidth: 0, overflowWrap: 'anywhere' } }, hint) : null)
    const stepOne = h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 12 } },
      stepHead(1, '上传要改的视频', Boolean(sceneGuide), sceneGuide ? pathName(sceneGuide) : '换好人的成片，或原始视频'),
      sceneUpload
        ? h('div', { style: { display: 'grid', gap: 6 } },
            h('div', { style: { display: 'flex', gap: 10, fontSize: 11.5, color: c.text2 } },
              h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, '正在上传 ' + sceneUpload.name),
              h('div', { style: { flex: 1 } }),
              h('span', { style: { fontFamily: mono, fontVariantNumeric: 'tabular-nums', color: c.text } }, sceneUpload.pct + '%')),
            h('div', { style: { height: 4, borderRadius: 999, overflow: 'hidden', background: 'var(--dsw-alias-bg-layer-2)' } },
              h('div', { style: { width: sceneUpload.pct + '%', height: '100%', background: c.brand, transition: 'width .2s ease' } })))
        : null,
      h('div', {
        onDragOver: (event) => event.preventDefault(),
        onDrop: dropScene,
        style: {
          display: 'grid', placeItems: 'center', gap: 8, minHeight: 120, padding: 16,
          borderRadius: 12, border: '1px dashed ' + c.border, background: 'var(--dsw-alias-bg-layer-1)',
        },
      },
      h('label', {
        style: {
          display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 14px', borderRadius: 9,
          fontSize: 12, cursor: 'pointer', color: c.text, border: '1px solid ' + c.borderStrong,
          background: 'var(--dsw-alias-bg-layer-2)',
        },
      }, '选择视频', h('input', { type: 'file', accept: 'video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v', style: { display: 'none' }, onChange: pickScene })),
      h('span', { style: { fontSize: 12, color: c.text2, minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere', textAlign: 'center', fontFamily: sceneGuide ? mono : undefined } }, sceneGuide ? pathName(sceneGuide) : '或把视频拖到这里'),
      sceneGuide
        ? h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' } },
            tiny('播放', () => setPlaying({
              name: pathName(sceneGuide),
              url: API + '/clip?path=' + encodeURIComponent(sceneGuide),
              saved: true,
              path: sceneGuide,
            })),
            tiny('清除', () => { setSceneGuide(''); setSceneFrames(0); setSceneFps(0); setSceneSeconds(0); setScenePxW(0); setScenePxH(0) }))
        : null))
    const stepTwo = h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 8 } },
      stepHead(2, '检查规格', Boolean(sceneGuide && fpsOk && framesLegal), '硬性要求：24 fps、17n+5 帧'),
      h('div', { style: { display: 'grid', gap: 6, fontSize: 12 } },
        h('div', { className: 'tw-spec-row' },
          h('span', { style: { minWidth: 48, flex: '0 0 auto', color: c.text2 } }, '帧率'),
          h('span', { style: { fontFamily: mono, color: sceneFps ? (fpsOk ? c.ok : c.warn) : c.text2 } },
            sceneFps ? sceneFps.toFixed(2) + ' fps' : '未选择视频'),
          fpsOk ? h('span', { style: { color: c.ok } }, '✓') : null,
          h('div', { style: { flex: 1 } }),
          sceneGuide && !fpsOk ? tiny('转成 24fps', () => runTool({ action: 'fps', fps: 24 }), { primary: true }) : null),
        h('div', { className: 'tw-spec-row' },
          h('span', { style: { minWidth: 48, flex: '0 0 auto', color: c.text2 } }, '时长'),
          h('span', { style: { fontFamily: mono, color: sceneGuide ? c.text : c.text2 } }, sceneGuide ? secondsText + ' 秒' : '未选择视频')),
        h('div', { className: 'tw-spec-row' },
          h('span', { style: { minWidth: 48, flex: '0 0 auto', color: c.text2 } }, '帧数'),
          h('span', { style: { fontFamily: mono, color: sceneFrames ? (framesLegal ? c.ok : c.warn) : c.text2 } },
            sceneFrames ? sceneFrames + ' 帧' : '未选择视频'),
          framesLegal ? h('span', { style: { color: c.ok } }, '✓ 17n+5') : null,
          h('div', { style: { flex: 1 } }),
          sceneGuide && !framesLegal
            ? tiny('裁到 ' + legalFrames(sceneFrames) + ' 帧', () => runTool({ action: 'frames', frames: legalFrames(sceneFrames) }), { primary: true })
            : null)))
    const stepThree = h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 12 } },
      stepHead(3, '放目标帧（1–2 张）', refsDone, '源视频某帧，背景已换成你要的样子'),
      h('div', { className: 'tw-step-refs' },
        [0, 1].map(sceneRefSlot)),
      h('div', { style: { fontSize: 10.5, color: c.text2 } },
        '做法：从视频里抽一帧 → 把背景 PS 成目标场景（人保持原样）→ 上传；「钉帧」填这张图取自第几帧，留空也行。'))
    const stepFour = h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 10 } },
      stepHead(4, '提示词与提交', Boolean(promptDone && ready), '六段式，用 <Picture 1> / <Video 1>'),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 12 } },
        h('span', { style: { color: c.text2 } }, '比例'),
        h('select', {
          className: 'tw-select tw-select-compact',
          value: sceneAspect,
          onChange: (event) => setSceneAspect(event.target.value),
        }, [
          ['auto', '跟随视频'],
          ['9:16', '9:16'],
          ['16:9', '16:9'],
          ['1:1', '1:1'],
          ['3:4', '3:4'],
          ['4:3', '4:3'],
        ].map(([value, text]) => h('option', { key: value, value }, text))),
        h('span', { style: { color: c.text2 } }, '像素'),
        h('input', {
          value: sceneMP, inputMode: 'decimal', placeholder: '0.38',
          onChange: (event) => setSceneMP(event.target.value),
          style: Object.assign({}, inputStyle, { width: 66, height: 34 }),
        }),
        h('span', { style: { color: c.text2 } }, 'MP'),
        h('span', { style: { fontFamily: mono } },
          sizeValue + (sceneAspect === 'auto' && scenePxW > 0 && scenePxH > 0
            ? ' · ' + formatAspectRatio(scenePxW, scenePxH, uiLang)
            : '')),
        h(AspectPreview, {
          width: sizeDims ? sizeDims.w : 0,
          height: sizeDims ? sizeDims.h : 0,
          size: 34,
        }),
        h('div', { style: { flex: 1 } }),
        tiny('生成模板', template)),
      h('textarea', {
        value: scenePrompt,
        placeholder: '六段式提示词：说明人物保留、背景按 <Picture 1> 替换',
        onChange: (event) => setScenePrompt(event.target.value),
        style: {
          width: '100%', minHeight: 150, padding: 10, borderRadius: 10, fontSize: 12, lineHeight: 1.5,
          color: c.text, background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border,
          fontFamily: mono, boxSizing: 'border-box', resize: 'vertical',
        },
      }),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
        tiny('提交场景替换任务', submit, { primary: true, disabled: !ready }),
        h('span', { style: { fontSize: 11.5, color: ready ? c.ok : c.text2 } }, blockReason)),
      h(SubmitEngineHint, {
        pageId: 'scene', pages: modelPages, engine, workRunning: workInProgress,
      }))
    return h('div', {
      key: 'scene-main', onPaste: onScenePaste, onDrop: onSceneRefDrop,
      onDragOver: (event) => event.preventDefault(), style: { display: 'grid', gap: 12 },
    },
      h('div', { className: 'tw-steps-grid' },
        stepOne, stepTwo, stepThree, stepFour),
      renderTaskPanel(sceneJobs, '生成结果'))
  }

  return sceneView()
}
