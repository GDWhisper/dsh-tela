// Person-replacement (Viggle Remake) tab: guide video, reference frames, AI prompt, and tasks.
import React from 'react'
import { h, uiLang } from '../i18n/runtime.js'
import { checkRemakeGuideDuration } from '../../server/reference-rules.js'
import { formatAspectRatio, parseDimsText } from '../media-aspect.js'
import { API, REMAKE_PROMPT_TIMEOUT_MS, buildPromptFeedback, formatPromptError, normalizeRefSlots, c, mono, pathName, shortStamp, defaultNamePrefix, FPS, call, uploadWithProgress } from '../api.js'
import { PromptFeedbackBanner } from '../components/prompt-feedback.js'
import { AspectPreview, button } from '../components/primitives.js'
import { ImageSlot } from '../components/media-slots.js'
import { SubmitEngineHint } from '../components/engine-controls.js'
import { isTerminalJobStatus } from '../../server/job-cancel.js'
import { RemakeRefModRow } from '../components/ecology-controls.js'

export function renderRemakeTab(ctx) {
  const {
    engine, ensureEngineForPage, flash, modelPages, remakeActiveRef, remakeAspect, remakeBase,
    remakeBaseAt, remakeBaseFrame, remakeGuide, remakeGuideFps, remakeGuideFrames, remakeGuideH,
    remakeGuideSeconds, remakeGuideW, remakeIdea, remakeMP, remakePinsOpen, remakePrompt,
    remakePromptBusy, remakePromptFeedback, remakeRefs, remakeRefmods, remakeSkillNotes, remakeToolResult, remakeToolRunnerRef,
    remakeUpload, renderTaskPanel, run, setPlaying, setRemakeActiveRef, setRemakeAspect,
    setRemakeBase, setRemakeBaseAt, setRemakeBaseFrame, setRemakeGuide, setRemakeGuideFps,
    setRemakeGuideFrames, setRemakeGuideH, setRemakeGuideSeconds, setRemakeGuideW, setRemakeIdea,
    setRemakeMP, setRemakePinsOpen, setRemakePrompt, setRemakePromptBusy, setRemakePromptFeedback, setRemakeRefs, setRemakeRefmods,
    setRemakeSkillNotes, setRemakeTool, setRemakeToolResult, setRemakeUpload, setZoom, state,
    workInProgress,
  } = ctx

  // --- Viggle Remake tab ----------------------------------------------------
  // Recasting an existing clip: 1 guide video + up to 4 painted reference frames.
  // The frame count MUST equal the guide's, so it is read from the file.
  const remakeView = () => {
    const smallBtn = (text, onClick, opts) => button(text, onClick, opts)
    const inputStyle = {
      width: 78, padding: '5px 10px', borderRadius: 8, fontSize: 12,
      color: c.text, background: 'var(--dsw-alias-bg-layer-1)',
      border: '1px solid ' + c.border, outline: 'none', boxSizing: 'border-box',
    }
    const clips = (state && Array.isArray(state.outputs)) ? state.outputs : []
    const guideRow = clips.find((row) => row.path === remakeGuide)
    const guideFrames = remakeGuideFrames || (guideRow && guideRow.probe ? guideRow.probe.frames : 0) || 0
    // Uploaded files live in the input folder, so the tracked values are the only
    // source for fps/duration; the library lookup is just a fallback.
    const guideFps = remakeGuideFps || (guideRow && guideRow.probe && guideRow.probe.fps ? guideRow.probe.fps : 0)
    const guideSeconds = remakeGuideSeconds || (guideRow && guideRow.probe && guideRow.probe.duration ? guideRow.probe.duration : 0)
    // Duration comes from the probe; dividing frames by 24 only matches clips
    // that are already 24 fps (a 30 fps clip would look 25% longer).
    const seconds = (guideSeconds > 0
      ? guideSeconds
      : (guideFrames && guideFps > 0 ? guideFrames / guideFps : (guideFrames ? guideFrames / FPS : 0))
    ).toFixed(2)
    // Output size = aspect ratio x megapixels, aligned to multiples of 32.
    // uto takes the guide's own ratio; the MP default (0.38) matches the
    // viggle-remake preset, but the user can pick any value.
    const aspectRatio = (() => {
      if (remakeAspect !== 'auto') {
        const parts = String(remakeAspect).split(':').map(Number)
        if (parts.length === 2 && parts[0] > 0 && parts[1] > 0) return parts[0] / parts[1]
      }
      if (remakeGuideW > 0 && remakeGuideH > 0) return remakeGuideW / remakeGuideH
      return 9 / 16
    })()
    const aspectLabel = remakeAspect === 'auto'
      ? '跟随引导视频' + (remakeGuideW > 0 && remakeGuideH > 0
          ? '（' + remakeGuideW + ':' + remakeGuideH + '）'
          : '（未选视频，按 9:16）')
      : remakeAspect
    const mpValue = Math.min(4, Math.max(0.05, Number(remakeMP) || 0.38))
    const sizeValue = (() => {
      const area = mpValue * 1e6
      const align = (value) => Math.max(32, Math.round(value / 32) * 32)
      const width = align(Math.sqrt(area * aspectRatio))
      const height = align(Math.sqrt(area / aspectRatio))
      return width + 'x' + height
    })()
    const sizeDims = parseDimsText(sizeValue)
    const fpsOk = guideFps > 0 && Math.abs(guideFps - 24) < 0.02
    const durationOk = guideSeconds > 0 && guideSeconds >= 3 && guideSeconds <= 12
    const remakeJobs = (state && Array.isArray(state.jobs) ? state.jobs : [])
      .filter((job) => /^(?:人物替换|换人|person-replacement-|person-swap-)/i.test(job.name || ''))
    const remakeRunningJobs = remakeJobs.filter((job) => !isTerminalJobStatus(job.status))
    const remakeResultJobs = remakeJobs.filter((job) => isTerminalJobStatus(job.status))
    const remakeRows = normalizeRefSlots(remakeRefs, 4)
    const remakeFilled = remakeRows
      .map((row, index) => ({ row, index }))
      .filter((item) => item.row.path)
    const activeRefmods = Array.isArray(remakeRefmods) ? remakeRefmods.filter((r) => r && String(r.id || '').trim()) : []
    const refsDone = remakeFilled.length > 0 || activeRefmods.length > 0
    const pinnedRefs = remakeFilled.filter((item) => String(item.row.pin || '').trim()).length
    const promptDone = Boolean(remakePrompt.trim())
    // Tela v0.6.1 resamples any guide fps to 24 fps and rounds output frames up
    // to 17k+5; compute the largest safe 17k+5 output count from resampled duration.
    const legalFrames = (value) => (value >= 5 ? 5 + 17 * Math.floor((value - 5) / 17) : 0)
    const framesLegal = Boolean(guideFrames && legalFrames(guideFrames) === guideFrames)
    const resampledFrames = guideSeconds > 0
      ? Math.floor(guideSeconds * 24)
      : (fpsOk ? guideFrames : 0)
    const targetOutputFrames = legalFrames(resampledFrames)
    const durationCover = remakeGuide && targetOutputFrames >= 5
      ? checkRemakeGuideDuration({ targetFrames: targetOutputFrames, guideDurationSec: guideSeconds > 0 ? guideSeconds : (targetOutputFrames / 24), toleranceSec: 0 })
      : { ok: false, requiredFrames: 5, requiredSec: 5 / 24, error: '引导视频过短，至少需要 5 帧（约 0.21 秒）' }
    const ready = Boolean(remakeGuide && durationCover.ok && refsDone && promptDone)
    const blockReason = ready
      ? (uiLang === 'en' ? 'Ready to submit' : '可以提交了')
      : (!remakeGuide
        ? (uiLang === 'en' ? 'Start with step ①' : '先做第 ① 步')
        : (!durationCover.ok
          ? (uiLang === 'en'
            ? 'Guide video is too short for the target frame count'
            : durationCover.error || '引导视频时长不足以覆盖目标帧数')
          : (!refsDone
            ? (uiLang === 'en'
              ? 'Add at least one reference image'
              : '至少放 1 张参考图')
            : (uiLang === 'en' ? 'Write or generate the prompt in step ④' : '先做第 ④ 步的提示词'))))
    const submitHint = remakePromptBusy
      ? (uiLang === 'en' ? 'AI is reading and writing the prompt; wait for it to finish' : 'AI 正在读图写提示词，请等它完成')
      : blockReason
    const upload = (file, done) => run(async () => {
      if (!file) throw new Error('没有读到文件')
      setRemakeUpload({ name: file.name, pct: 0 })
      try {
        const payload = await uploadWithProgress(file, (pct) => {
          setRemakeUpload({ name: file.name, pct })
        })
        await done(payload)
      } finally {
        setRemakeUpload(null)
      }
    })
    const applyClip = (payload) => {
      setRemakeGuide(payload.path)
      setRemakeGuideFrames(payload.probe && payload.probe.frames ? payload.probe.frames : 0)
      setRemakeGuideFps(payload.probe && payload.probe.fps ? payload.probe.fps : 0)
      setRemakeGuideSeconds(payload.probe && payload.probe.duration ? payload.probe.duration : 0)
      setRemakeGuideW(payload.probe && payload.probe.width ? payload.probe.width : 0)
      setRemakeGuideH(payload.probe && payload.probe.height ? payload.probe.height : 0)
      // Container metadata can be off; ask the Host for the decoded count.
      call('GET', '/frame-count?path=' + encodeURIComponent(payload.path))
        .then((info) => { if (info && info.frames) setRemakeGuideFrames(info.frames) })
        .catch(() => undefined)
    }
    // Any container is accepted: non-mp4 files are re-encoded once so the
    // engine and the browser player always see a plain mp4.
    const ingestGuide = (file) => {
      if (!file) return
      upload(file, async (payload) => {
        if (/\.mp4$/i.test(payload.path)) { applyClip(payload); return }
        const out = await call('POST', '/video-tool', { path: payload.path, action: 'normalize' })
        applyClip({ path: out.path, probe: out.probe })
        flash('已转成 mp4：' + out.name)
      })
    }
    const pickGuide = (event) => {
      const file = event.target.files && event.target.files[0]
      event.target.value = ''
      ingestGuide(file)
    }
    const putRemakeRef = (file, index) => run(async () => {
      if (!file) return
      if (!/^image\//.test(file.type || '') && !/\.(jpe?g|png|webp)$/i.test(file.name || '')) {
        throw new Error('参考图只支持图片')
      }
      const payload = await uploadWithProgress(file, () => undefined)
      setRemakeRefs((prev) => {
        const next = normalizeRefSlots(prev, 4)
        next[index] = { path: payload.path, pin: next[index] ? next[index].pin : '' }
        return next
      })
      setRemakeActiveRef(index)
    })
    const clearRemakeRef = (index) => setRemakeRefs((prev) => {
      const next = normalizeRefSlots(prev, 4)
      next[index] = { path: '', pin: '' }
      return next
    })
    const remakePasteTarget = () => {
      if (remakeActiveRef !== null && remakeActiveRef >= 0 && remakeActiveRef < 4) return remakeActiveRef
      const empty = normalizeRefSlots(remakeRefs, 4).findIndex((row) => !row.path)
      return empty >= 0 ? empty : 3
    }
    const onRemakePaste = (event) => {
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
        putRemakeRef(file, remakePasteTarget())
        return
      }
    }
    const onRemakeRefDrop = (event) => {
      event.preventDefault()
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
      if (file) putRemakeRef(file, remakePasteTarget())
    }
    const runTool = (payload) => run(async () => {
      if (!remakeGuide) throw new Error('先选引导视频')
      const out = await call('POST', '/video-tool', Object.assign({ path: remakeGuide }, payload))
      applyClip(out)
      setRemakeTool(null)
      setRemakeToolResult({ name: out.name, path: out.path, action: payload.action })
      flash((payload.action === 'fps' ? '已转成 24fps：' : (payload.action === 'trim' ? '已截取：' : '已压缩：')) + out.name)
    })
    const extractBase = () => run(async () => {
      if (!remakeGuide) throw new Error('先选引导视频')
      const out = await call('POST', '/extract-frame', {
        path: remakeGuide, frame: Number(remakeBaseAt) || 0,
      })
      setRemakeBase(out.path)
      setRemakeBaseFrame(out.frame || 0)
      flash('底图已生成（第 ' + (out.frame || 0) + ' 帧）：' + out.name)
    })
    const aiRemakePrompt = () => {
      const en = uiLang === 'en'
      if (!remakeGuide) {
        const msg = en ? 'Select a guide video first.' : '先选引导视频'
        if (setRemakePromptFeedback) setRemakePromptFeedback(buildPromptFeedback({ tone: 'warn', text: msg }))
        return
      }
      if (!remakeFilled.length) {
        const msg = en
          ? 'Add at least one reference image for AI prompt reading.'
          : 'AI 读图生成提示词需要至少放 1 张参考图。'
        if (setRemakePromptFeedback) setRemakePromptFeedback(buildPromptFeedback({ tone: 'warn', text: msg }))
        return
      }
      const idea = remakeIdea.trim()
      if (!idea) {
        const msg = en
          ? 'Write the target/reference mapping first (e.g. "picture 1 -> the person on the right"), then click AI image prompt.'
          : '先在「目标与参考图映射」里写清哪张参考图换谁（如：图1 → 右边的人），再点「AI 读图生成」。'
        if (setRemakePromptFeedback) setRemakePromptFeedback(buildPromptFeedback({ tone: 'warn', text: msg }))
        return
      }
      return run(async () => {
        if (setRemakePromptFeedback) setRemakePromptFeedback(null)
        setRemakePromptBusy(true)
        try {
          const out = await call('POST', '/remake/prompt', {
            idea,
            guide: remakeGuide,
            refs: remakeFilled.map((item) => item.row.path),
            language: en ? 'en' : 'zh',
            seconds: Number(seconds) || 0,
            skillNotes: remakeSkillNotes.trim(),
          }, { timeoutMs: REMAKE_PROMPT_TIMEOUT_MS })
          if (!out || !out.text) throw new Error(en ? 'The model returned no prompt.' : '模型没有返回提示词')
          setRemakePrompt(out.text)
          const parts = [en ? 'Generated official six-section person-replacement prompt' : '已生成官方六段式人物替换提示词']
          if (Number(out.targets) > 0) {
            parts.push((en ? 'targets: ' : '替换目标：') + Number(out.targets) + (en ? '' : ' 人'))
          }
          if (Number(out.preservedMain) > 0) {
            parts.push((en ? 'main people preserved: ' : '保留主人物：') + Number(out.preservedMain) + (en ? '' : ' 人'))
          }
          if (Number(out.retries) > 0) {
            parts.push(en ? 'auto-repaired once' : '自动修复 1 次')
          }
          if (Number(out.images) > 0) {
            parts.push((en ? 'read ' : '读取 ') + out.images + (en ? ' images/frames' : ' 张图/帧'))
          }
          if (out.note) {
            if (setRemakePromptFeedback) setRemakePromptFeedback(buildPromptFeedback({ tone: 'warn', text: out.note }))
          }
          flash(parts.join(' · '), out.note || Number(out.retries) > 0 ? c.warn : c.ok)
        } catch (error) {
          if (setRemakePromptFeedback) setRemakePromptFeedback(formatPromptError(error, { lang: uiLang }))
          throw error
        } finally {
          setRemakePromptBusy(false)
        }
      }, { suppressErrorToast: true })
    }
    const submit = () => run(async () => {
      if (remakePromptBusy) throw new Error('AI 正在生成提示词，请等它完成后再提交')
      if (!remakeGuide) throw new Error('先选引导视频')
      if (!refsDone) throw new Error('至少放 1 张参考图或选择 1 个视觉 RefMod')
      if (!remakePrompt.trim()) throw new Error('提示词是空的')
      if (!guideSeconds && !guideFrames) throw new Error('读不到引导视频的时长或帧数')
      // Target frames align to 17k+5 from resampled 24 fps duration (no +0.1 inflation
      // so Tela never rejects "guide has N frames, M needed").
      let exact = guideFrames
      if (fpsOk && exact) {
        try {
          const info = await call('GET', '/frame-count?path=' + encodeURIComponent(remakeGuide))
          if (info && info.frames) exact = info.frames
        } catch { /* fall back to the probed count */ }
      }
      const resampledCount = (fpsOk && exact)
        ? exact
        : (guideSeconds > 0 ? Math.floor(guideSeconds * 24) : exact)
      const submitFrames = legalFrames(resampledCount)
      if (submitFrames < 5) {
        throw new Error('引导视频过短，至少需要 5 帧（约 0.21 秒）')
      }
      if (guideSeconds > 0) {
        const cov = checkRemakeGuideDuration({ targetFrames: submitFrames, guideDurationSec: guideSeconds, toleranceSec: 0 })
        if (!cov.ok) throw new Error(cov.error)
      }
      // All-blank means "no pins at all": tela rejects `--pins none,none...`,
      // the option has to be omitted instead.
      const rawPins = remakeFilled.map((item) => String(item.row.pin || '').trim())
      const pinned = rawPins.filter(Boolean).length > 0
      const pins = pinned
        ? rawPins.map((raw) => {
            if (!raw) return 'none'
            const frame = Number(raw)
            if (!Number.isInteger(frame) || frame < 0) throw new Error('钉帧必须是整数帧号：' + raw)
            if (frame >= submitFrames) throw new Error('钉帧 ' + frame + ' 超出范围（目标帧数 ' + submitFrames + '）')
            return String(frame)
          }).join(',')
        : ''
      const post = (frames) => call('POST', '/jobs', {
        name: defaultNamePrefix('remake') + shortStamp(),
        prompt: remakePrompt,
        size: sizeValue,
        frames,
        seed: '-1',
        audio: 'forced',
        pins: pins || undefined,
        refmods: activeRefmods.length ? activeRefmods : undefined,
        refs: remakeFilled.map((item) => item.row.path).concat([remakeGuide]),
      })
      await ensureEngineForPage('remake')
      await post(submitFrames)
      if (exact) setRemakeGuideFrames(exact)
      flash('已提交人物替换任务：' + submitFrames + ' 帧')
    })
    // Numbered step header: the flow is linear, so say where you are.
    const stepHead = (number, title, done, hint) => h('div', {
      className: 'tw-step-head',
    },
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
    const remakeRefSlot = (index) => {
      const row = remakeRows[index]
      const filledBefore = remakeRows.slice(0, index).filter((item) => item.path).length
      const pictureNumber = filledBefore + 1
      const label = row.path
        ? h(React.Fragment, null,
            uiLang === 'en' ? 'Reference' : '参考图',
            h('span', { style: { fontFamily: mono, fontSize: 11, opacity: 0.75 } },
              ' <Picture ' + pictureNumber + '>'))
        : (uiLang === 'en'
          ? 'Add reference'
          : '添加参考图')
      const pin = row.path && remakePinsOpen
        ? h('div', {
            style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: c.text2, marginTop: 2 },
          },
          h('span', null, '钉帧'),
          h('input', {
            value: row.pin, inputMode: 'numeric', placeholder: '留空',
            onChange: (event) => {
              const value = event.target.value
              setRemakeRefs((prev) => {
                const next = normalizeRefSlots(prev, 4)
                next[index] = Object.assign({}, next[index], { pin: value })
                return next
              })
            },
            style: {
              width: 52, padding: '2px 6px', borderRadius: 6, fontSize: 10.5, color: c.text,
              background: c.layer1, border: '1px solid ' + c.border, outline: 'none',
            },
          })) : null
      return h('div', { key: 'remake-ref-' + index, style: { display: 'grid', gap: 6, width: '100%', minWidth: 0 } },
        h(ImageSlot, {
          label,
          file: row.path,
          active: remakeActiveRef === index,
          onSelect: () => setRemakeActiveRef(index),
          onFile: (file) => putRemakeRef(file, index),
          onOpen: () => { if (row.path) setZoom({ path: row.path }) },
          onClear: () => clearRemakeRef(index),
          accept: 'image/png,image/jpeg,image/webp',
          fill: true,
        }),
        pin)
    }
    const stepOne = h('section', { className: 'tw-card', style: { padding: 14, display: 'flex', flexDirection: 'column', gap: 10 } },
      stepHead(1, '上传引导视频', Boolean(remakeGuide), remakeGuide ? pathName(remakeGuide) : '要替换人物的那段，3–12 秒'),
      // Large clips take a while: show real byte progress instead of a silent wait.
      remakeUpload
        ? h('div', { style: { display: 'grid', gap: 6 } },
            h('div', {
              style: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 11.5, color: c.text2 },
            },
            h('span', {
              style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            }, '正在上传 ' + remakeUpload.name),
            h('div', { style: { flex: 1 } }),
            h('span', { style: { fontFamily: mono, fontVariantNumeric: 'tabular-nums', color: c.text } }, remakeUpload.pct + '%')),
            h('div', {
              style: {
                height: 4, borderRadius: 999, overflow: 'hidden',
                background: 'var(--dsw-alias-bg-layer-2)',
              },
            },
            h('div', {
              style: {
                width: remakeUpload.pct + '%', height: '100%', background: c.brand,
                transition: 'width .2s ease',
              },
            })))
        : null,
      h('div', {
        onDragOver: (event) => event.preventDefault(),
        onDrop: (event) => {
          event.preventDefault()
          event.stopPropagation()
          const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
          ingestGuide(file)
        },
        style: {
          flex: '1 1 auto', minHeight: remakeGuide ? 150 : 190, display: 'grid', placeItems: 'center', borderRadius: 12,
          background: 'var(--dsw-alias-bg-layer-2)',
          border: '1px ' + (remakeGuide ? 'solid' : 'dashed') + ' ' + (remakeGuide ? c.borderStrong : c.border),
        },
      },
      remakeGuide
        ? h('div', { style: { display: 'grid', gap: 8, justifyItems: 'center', padding: 12, minWidth: 0, maxWidth: '100%', boxSizing: 'border-box' } },
            h('div', { style: { fontSize: 12.5, fontFamily: mono, minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere', textAlign: 'center' } }, pathName(remakeGuide)),
            h('div', { style: { fontSize: 11.5, color: c.text2, fontFamily: mono } },
              guideFrames + ' 帧 · ' + seconds + ' 秒' + (guideFps ? ' · ' + guideFps.toFixed(2) + ' fps' : '')),
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' } },
              smallBtn('播放', () => setPlaying({
                name: pathName(remakeGuide),
                url: API + '/clip?path=' + encodeURIComponent(remakeGuide),
                saved: true,
                path: remakeGuide,
              })),
              h('label', {
                className: 'tw-btn tw-ghost',
                style: { padding: '6px 14px', borderRadius: 8, fontSize: 13, cursor: 'pointer', color: c.text },
              },
              h('input', { type: 'file', accept: 'video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v', style: { display: 'none' }, onChange: pickGuide }),
              '更换'),
              smallBtn('清除', () => {
                setRemakeGuide('')
                setRemakeGuideFrames(0)
              })))
        : h('label', { style: { display: 'grid', gap: 8, justifyItems: 'center', cursor: 'pointer', padding: 30 } },
            h('input', { type: 'file', accept: 'video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v', style: { display: 'none' }, onChange: pickGuide }),
            h('span', { style: { fontSize: 26, color: c.text2, lineHeight: 1 } }, '＋'),
            h('span', { style: { fontSize: 13, color: c.text2 } }, '点击上传，或把 mp4 拖到这里'))))
    const stepTwo = h('section', { className: 'tw-card', style: { padding: 14, display: 'flex', flexDirection: 'column', gap: 10 } },
      stepHead(2, '检查规格', Boolean(remakeGuide && fpsOk && framesLegal), '硬性要求：24 fps、17n+5 帧；3–12 秒只是建议'),
      h('div', { style: { display: 'grid', gap: 6, fontSize: 12 } },
        h('div', { className: 'tw-spec-row' },
          h('span', { style: { minWidth: 52, flex: '0 0 auto', color: c.text2 } }, '帧率'),
          h('span', { style: { fontFamily: mono, color: guideFps ? (fpsOk ? c.ok : c.warn) : c.text2 } },
            guideFps ? guideFps.toFixed(2) + ' fps' : '未选择视频'),
          fpsOk ? h('span', { style: { color: c.ok } }, '✔') : null,
          fpsOk || !remakeGuide ? null : h('span', { style: { color: c.text2 } }, '引擎会自动重采样到 24 fps（可按需先转码）'),
          h('div', { style: { flex: 1 } }),
          remakeGuide && !fpsOk ? smallBtn('转成 24fps', () => runTool({ action: 'fps', fps: 24 })) : null),
        h('div', { className: 'tw-spec-row' },
          h('span', { style: { minWidth: 52, flex: '0 0 auto', color: c.text2 } }, '时长'),
          h('span', { style: { fontFamily: mono, color: guideSeconds ? (durationOk ? c.ok : c.warn) : c.text2 } },
            guideSeconds ? guideSeconds.toFixed(2) + ' 秒' : '未选择视频'),
          durationOk ? h('span', { style: { color: c.ok } }, '✔') : null,
          guideSeconds && !durationOk ? h('span', { style: { color: c.warn } }, '建议 3–12 秒，当前偏短或偏长（不影响提交）') : null,
          h('div', { style: { flex: 1 } }),
          remakeGuide ? smallBtn('截取片段', () => setRemakeTool({ type: 'trim', start: '0', end: seconds })) : null),
        h('div', { className: 'tw-spec-row' },
          h('span', { style: { minWidth: 52, flex: '0 0 auto', color: c.text2 } }, '体积'),
          h('span', { style: { color: c.text2 } }, '太大可以重新压缩'),
          h('div', { style: { flex: 1 } }),
          remakeGuide ? smallBtn('压缩 / 转码', () => setRemakeTool({ type: 'transcode', crf: '20', height: '' })) : null),
        h('div', { className: 'tw-spec-row' },
          h('span', { style: { minWidth: 52, flex: '0 0 auto', color: c.text2 } }, '帧数'),
          h('span', {
            style: { fontFamily: mono, color: guideFrames ? (framesLegal ? c.ok : c.warn) : c.text2 },
          }, guideFrames ? guideFrames + ' 帧' : '未选择视频'),
          framesLegal ? h('span', { style: { color: c.ok } }, '✔ 17n+5') : null,
          guideFrames && !framesLegal
            ? h('span', { style: { color: c.text2 } },
                '引擎会自动对齐 17k+5（可选先裁到 ' + legalFrames(guideFrames) + ' 帧）')
            : null,
          h('div', { style: { flex: 1 } }),
          remakeGuide && !framesLegal
            ? smallBtn('裁到 ' + legalFrames(guideFrames) + ' 帧',
                () => runTool({ action: 'frames', frames: legalFrames(guideFrames) }))
            : null)),
      // Tool output stays visible: where it is, and a way to open the folder.
      remakeToolResult
        ? h('div', {
            style: {
              display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 11.5,
              padding: '6px 10px', borderRadius: 9, color: c.text2,
              background: 'color-mix(in srgb, ' + c.ok + ' 10%, transparent)',
              border: '1px solid color-mix(in srgb, ' + c.ok + ' 32%, transparent)',
            },
          },
          h('span', { style: { color: c.ok } },
            remakeToolResult.action === 'fps' ? '已转成 24fps' : (remakeToolResult.action === 'trim' ? '已截取片段' : '已压缩')),
          h('span', { style: { flex: '1 1 120px', fontFamily: mono, color: c.text, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
            remakeToolResult.name),
          smallBtn('打开文件夹', () => run(async () => {
            await call('POST', '/reveal', { path: remakeToolResult.path })
          })))
        : null,
      h('div', {
        style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 11.5, color: c.text2, borderTop: '1px solid ' + c.border, paddingTop: 8 },
      },
      h('span', { style: { flex: '0 0 auto', color: c.text2 } }, '抽帧当底图（可选）'),
      h('input', {
        value: remakeBaseAt, inputMode: 'numeric', placeholder: '0',
        onChange: (event) => setRemakeBaseAt(event.target.value),
        style: Object.assign({}, inputStyle, { width: 62 }),
      }),
      h('span', null, '帧号'),
      smallBtn('抽帧', extractBase, { disabled: !remakeGuide })),
      // Result lives on its own row: a changing filename must not resize the
      // row above it.
      remakeBase
        ? h('div', {
            className: 'tw-spec-row',
            style: { fontSize: 11.5, color: c.text2 },
          },
          h('span', { style: { minWidth: 44, flex: '0 0 auto', color: c.text2 } }, '底图'),
          h('span', {
            title: remakeBase,
            style: {
              flex: '1 1 auto', minWidth: 0, fontFamily: mono, color: c.text,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            },
          }, pathName(remakeBase) + '（第 ' + remakeBaseFrame + ' 帧）'),
          smallBtn('打开文件夹', () => run(async () => {
            await call('POST', '/reveal', { path: remakeBase })
          })))
        : null,
      remakeBase
        ? h('div', { style: { fontSize: 10.5, color: c.warn } },
            uiLang === 'en'
              ? 'The base image is only a helper; upload it in step ③ after drawing.'
              : '底图只是辅助：画好后上传到第 ③ 步。')
        : null)
    const stepThree = h('section', { className: 'tw-card', style: { padding: 14, display: 'flex', flexDirection: 'column', gap: 14 } },
      stepHead(3,
        uiLang === 'en' ? 'Reference images (1–4)' : '放参考图（1–4 张）',
        refsDone,
        refsDone
          ? (uiLang === 'en' ? remakeFilled.length + ' images uploaded' : '已放 ' + remakeFilled.length + ' 张')
          : (uiLang === 'en'
            ? 'Add 1–4 images; the filled order defines <Picture N>'
            : '可放 1–4 张，按填写顺序编号')),
      h('div', { className: 'tw-step-refs' },
        [0, 1, 2, 3].map(remakeRefSlot)),
      h(RemakeRefModRow, {
        value: remakeRefmods || [],
        onChange: setRemakeRefmods,
        disabled: remakePromptBusy,
      }),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 10.5, color: c.text2 } },
        h('button', {
          type: 'button', className: 'tw-prompt-quiet',
          'aria-expanded': remakePinsOpen,
          onClick: () => setRemakePinsOpen((open) => !open),
        }, uiLang === 'en'
          ? (remakePinsOpen ? 'Hide frame lock' : 'Frame lock') + (pinnedRefs ? ' · ' + pinnedRefs + ' set' : '')
          : (remakePinsOpen ? '收起帧锁定' : '帧锁定') + (pinnedRefs ? ' · 已设置 ' + pinnedRefs + ' 个' : ''))),
      )
    const stepFour = h('section', { className: 'tw-card', style: { padding: 14, display: 'flex', flexDirection: 'column', gap: 10 } },
      stepHead(4, '提示词与提交', Boolean(promptDone && ready)),
      h('div', { style: { display: 'grid', gap: 6 } },
        h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } },
          uiLang === 'en' ? 'Target and reference mapping (required for AI; 1 image for close-ups, 2 for medium/long shots)' : '目标与参考图映射（AI 读图必填，近景建议用一张，中远景建议用两张）'),
        h('textarea', {
          value: remakeIdea,
          onChange: (event) => setRemakeIdea(event.target.value),
          spellCheck: false,
          'aria-required': 'true',
          disabled: remakePromptBusy,
          placeholder: uiLang === 'en'
            ? 'e.g. "picture 1 -> the person on the right; picture 2 -> the person on the left."'
            : '例如：图1 → 换视频右边的人；图2 → 换视频左边的人。',
          style: {
            width: '100%', minHeight: 88, padding: '10px 12px', borderRadius: 10, outline: 'none',
            fontSize: 12.5, lineHeight: 1.7, color: c.text,
            background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border,
            boxSizing: 'border-box', resize: 'vertical',
          },
        })),
      h('details', {
        key: 'remake-skill-details',
        style: {
          border: '1px solid ' + c.border, borderRadius: 10, padding: '8px 10px',
          background: 'var(--dsw-alias-bg-base)',
        },
      },
      h('summary', { style: { cursor: 'pointer', fontSize: 11.5, color: c.text2 } },
        uiLang === 'en' ? 'Editable experience (optional)' : '可编辑经验（可选）'),
      h('div', { style: { display: 'grid', gap: 6, marginTop: 8 } },
        h('textarea', {
          value: remakeSkillNotes,
          onChange: (event) => setRemakeSkillNotes(event.target.value),
          spellCheck: false,
          maxLength: 4000,
          disabled: remakePromptBusy,
          placeholder: uiLang === 'en'
            ? 'Extra preferences or domain notes for this replacement, e.g. "keep the author-like wording", "mention the outfit texture in detail".'
            : '补充你的偏好或场景经验，例如“保留作者的措辞风格”“多写服装纹理”。',
          style: {
            width: '100%', minHeight: 80, padding: '10px 12px', borderRadius: 10, outline: 'none',
            fontSize: 12.5, lineHeight: 1.7, color: c.text,
            background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border,
            boxSizing: 'border-box', resize: 'vertical',
          },
        }),
        h('div', { style: { display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', fontSize: 10.5, color: c.text2 } },
          h('span', { style: { flex: '1 1 auto' } }, uiLang === 'en'
            ? 'Loaded after the fixed skills. It cannot override the MiniMax format, reference assignments, or target mapping.'
            : '会在固定 skill 之后加载，不能覆盖 MiniMax 格式、参考图分配和目标映射。'),
          h('span', { style: { flex: '0 0 auto', fontFamily: mono } }, remakeSkillNotes.length + '/4000')))),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 12 } },
        h('span', { style: { color: c.text2 } }, '比例'),
        h('select', {
          className: 'tw-select tw-select-compact',
          value: remakeAspect,
          onChange: (event) => setRemakeAspect(event.target.value),
        }, [
          ['auto', '跟随引导视频'],
          ['9:16', '9:16'],
          ['16:9', '16:9'],
          ['1:1', '1:1'],
          ['3:4', '3:4'],
          ['4:3', '4:3'],
          ['3:2', '3:2'],
          ['2:3', '2:3'],
        ].map(([value, text]) => h('option', { key: value, value }, text))),
        h('span', { style: { color: c.text2 } }, '像素'),
        h('input', {
          value: remakeMP, inputMode: 'decimal', placeholder: '0.38',
          onChange: (event) => setRemakeMP(event.target.value),
          style: Object.assign({}, inputStyle, { width: 66, height: 34 }),
        }),
        h('span', { style: { color: c.text2 } }, 'MP'),
        h('span', { style: { color: c.text2, fontFamily: mono } },
          sizeValue + (remakeAspect === 'auto' && remakeGuideW > 0 && remakeGuideH > 0
            ? ' · ' + formatAspectRatio(remakeGuideW, remakeGuideH, uiLang)
            : '')),
        h(AspectPreview, {
          width: sizeDims ? sizeDims.w : 0,
          height: sizeDims ? sizeDims.h : 0,
          size: 34,
        }),
        h('span', { style: { color: c.text2, fontFamily: mono } },
          guideFrames ? guideFrames + ' 帧 · ' + seconds + ' 秒（跟随引导视频）' : '帧数跟随引导视频'),
        h('div', { style: { flex: 1 } }),
        smallBtn(uiLang === 'en'
          ? (remakePromptBusy ? 'Analyzing and writing…' : 'AI image prompt')
          : (remakePromptBusy ? '分析生成中…' : 'AI 读图生成'),
          aiRemakePrompt,
          {
            disabled: remakePromptBusy,
            title: uiLang === 'en'
              ? 'The harness validates your reference assignments and explicit mapping, has the current DSH chat model load the selected person-replacement skill and write the six MiniMax-H3 sections, validates them, and repairs at most once. This replaces the prompt below. No tools are used; a vision-capable DSH model is required.'
              : 'harness 先检查参考图分配和你的明确对应关系，再让当前 DSH 对话模型读取对应人物替换 skill 写官方 MiniMax-H3 六段式，然后校验，必要时最多自动修复一次。会覆盖下方提示词，不调用工具；需要支持读图的 DSH 对话模型。',
          })),
      h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } },
        uiLang === 'en' ? 'Person-replacement prompt (editable)' : '人物替换提示词（生成后可编辑）'),
      h('textarea', {
        value: remakePrompt,
        onChange: (event) => setRemakePrompt(event.target.value),
        spellCheck: false,
        disabled: remakePromptBusy,
        placeholder: uiLang === 'en'
          ? 'The model-written six-section prompt appears here and can be edited. For manual use, write the complete prompt yourself.'
          : 'AI 按 skill 写好的六段式会出现在这里，可继续修改；也可以直接手写完整提示词。',
        style: {
          width: '100%', flex: '1 1 auto', minHeight: 200, padding: '10px 12px', borderRadius: 10, outline: 'none',
          fontSize: 12.5, lineHeight: 1.7, color: c.text,
          background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border,
          fontFamily: mono, boxSizing: 'border-box', resize: 'vertical',
        },
      }),
      h(PromptFeedbackBanner, {
        feedback: remakePromptFeedback,
        onDismiss: () => setRemakePromptFeedback && setRemakePromptFeedback(null),
      }),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
        smallBtn('提交人物替换任务', submit, { primary: true, disabled: !ready || remakePromptBusy }),
        h('span', {
          style: { fontSize: 11.5, color: ready && !remakePromptBusy ? c.ok : c.text2 },
        }, submitHint)),
      h(SubmitEngineHint, {
        pageId: 'remake', pages: modelPages, engine, workRunning: workInProgress,
      }))
    remakeToolRunnerRef.current = runTool
    const main = h('div', {
      key: 'remake-main', onPaste: onRemakePaste, onDrop: onRemakeRefDrop,
      onDragOver: (event) => event.preventDefault(), style: { display: 'grid', gap: 12 },
    },
      // 2×2 steps: ① ② on the first row, ③ ④ on the second, result below.
      h('div', {
        className: 'tw-steps-grid',
      }, stepOne, stepTwo, stepThree, stepFour),
      renderTaskPanel(remakeRunningJobs, uiLang === 'en' ? 'Running' : '正在执行'),
      renderTaskPanel(remakeResultJobs, '生成结果'))
    return main
  }

  return remakeView()
}
