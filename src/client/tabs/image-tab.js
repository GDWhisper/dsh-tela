// H3-Image workflows (text-to-image, image-edit, redraw) and image library tab.
import React from 'react'
import { h, uiLang } from '../i18n/runtime.js'
import { validateIdeogramGeometry, validateH3ImageSize, analyzeSnapback } from '../../server/ideogram-rules.js'
import { formatAspectRatio } from '../media-aspect.js'
import { API, IMAGE_RESULTS_KEY, IMAGE_EDIT_MAX_REFS, PROMPT_REQUEST_TIMEOUT_MS, buildPromptFeedback, formatPromptError, readImageResults, normalizeImageResults, normalizeImageCount, buildImageExpandInput, pageEngineMatch, pageModelNeedsConfig, c, SLOT_BUTTON_BORDER, PROMPT_BUTTON_STYLE, mono, shortStamp, formatElapsed, formatShortTime, defaultNamePrefix, RATIOS, RATIO_MAP, solveSize, call, copyImageToClipboard } from '../api.js'
import { PromptFeedbackBanner } from '../components/prompt-feedback.js'
import { button, AspectPreview } from '../components/primitives.js'
import { ImageSlot, ImageAddTile } from '../components/media-slots.js'
import { MaskSlot } from '../components/mask-editor.js'
import { SubmitEngineHint } from '../components/engine-controls.js'

export function createImageTabRenderers(ctx) {
  const {
    acceptRedrawBase, appendImageEditSlot, appendImageRedrawRefSlot, busy, clearImageEditRef,
    clearImageRedrawRef, engine, ensureEngineForPage, flash, imageAspect, imageClips, imageCount,
    imageEditActive, imageEditAspect, imageEditCount, imageEditDims, imageEditMP, imageEditName,
    imageEditPrompt, imageEditPromptBusy, imageEditPromptSettings, imageEditPromptUndo,
    imageEditSeed, imageEditSnapback, imageEditSources, imageMP, imageName, imageOutcomes, imageOutputQuality,
    imagePageInfo, imageProgress, imagePrompt,
    imagePromptBusy, imagePromptFeedback, imagePromptUndo, imageRedrawCount, imageRedrawDenoise, imageRedrawDims,
    imageRedrawFacefix, imageRedrawFocus, imageRedrawMask, imageRedrawMaskDims,
    imageRedrawMaskFeather, imageRedrawMaskGrow, imageRedrawMaskInvert, imageRedrawName,
    imageRedrawPrompt, imageRedrawPromptBusy, imageRedrawPromptSettings, imageRedrawPromptUndo,
    imageRedrawRefs, imageRedrawSeed, imageRedrawSource, imageResults, imageSeed, imageSelected,
    imageTextPromptSettings, modelPages, openImageTemplateManager, openRedrawMaskEditor,
    removeImageEditSlot, removeImageRedrawRefSlot, replaceImageEditRef, replaceImageRedrawRef, run,
    setImageAspect, setImageCount, setImageEditActive, setImageEditAspect, setImageEditCount,
    setImageEditDims, setImageEditMP, setImageEditName, setImageEditPrompt, setImageEditPromptBusy,
    setImageEditPromptSettings, setImageEditPromptUndo, setImageEditSeed, setImageEditSnapback, setImageMP, setImageName,
    setImageOutputQuality, setImagePage, setImageOutcomes, setImageProgress, setImagePrompt, setImagePromptBusy, setImagePromptFeedback, setImagePromptUndo,
    setImageRedrawCount, setImageRedrawDenoise, setImageRedrawDims, setImageRedrawFacefix,
    setImageRedrawFocus, setImageRedrawMask, setImageRedrawMaskDims, setImageRedrawMaskFeather,
    setImageRedrawMaskGrow, setImageRedrawMaskInvert, setImageRedrawName, setImageRedrawPrompt,
    setImageRedrawPromptBusy, setImageRedrawPromptSettings, setImageRedrawPromptUndo,
    setImageRedrawSeed, setImageRedrawSource, setImageResults, setImageSeed, setImageSelected,
    setImageTextPromptSettings, setMetaDetail, setPendingImageDelete, setTab, setZoom, state, toggleImageSelected,
    workInProgress, navigateTab, returnOrigin, returnFromLibrary,
  } = ctx
  const en = uiLang === 'en'

  // --- H3-Image tab ---------------------------------------------------------
  const imageView = (mode = 'text') => {
    const imageInput = {
      padding: '5px 10px', borderRadius: 8, fontSize: 12, color: c.text,
      background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border,
      outline: 'none', boxSizing: 'border-box',
    }
    const isEdit = mode === 'edit'
    const isRedraw = mode === 'redraw'
    const isText = !isEdit && !isRedraw
    const modePrompt = isRedraw
      ? imageRedrawPrompt
      : (isEdit ? imageEditPrompt : imagePrompt)
    const setModePrompt = isRedraw
      ? setImageRedrawPrompt
      : (isEdit ? setImageEditPrompt : setImagePrompt)
    const promptBusy = isRedraw
      ? imageRedrawPromptBusy
      : (isEdit ? imageEditPromptBusy : imagePromptBusy)
    const setPromptBusy = isRedraw
      ? setImageRedrawPromptBusy
      : (isEdit ? setImageEditPromptBusy : setImagePromptBusy)
    const promptUndo = isRedraw
      ? imageRedrawPromptUndo
      : (isEdit ? imageEditPromptUndo : imagePromptUndo)
    const setPromptUndo = isRedraw
      ? setImageRedrawPromptUndo
      : (isEdit ? setImageEditPromptUndo : setImagePromptUndo)
    const modePromptSettings = isRedraw
      ? imageRedrawPromptSettings
      : (isEdit ? imageEditPromptSettings : imageTextPromptSettings)
    const setModePromptSettings = isRedraw
      ? setImageRedrawPromptSettings
      : (isEdit ? setImageEditPromptSettings : setImageTextPromptSettings)
    const modeTemplates = Array.isArray(modePromptSettings.templates)
      ? modePromptSettings.templates : []
    const selectedBaseTemplate = modeTemplates.find(
      (item) => item.id === modePromptSettings.fixedBaseId,
    ) || null
    const fixedBaseText = selectedBaseTemplate && selectedBaseTemplate.text.trim()
      ? selectedBaseTemplate.text.trim() : ''
    const promptReady = Boolean(modePrompt.trim() || fixedBaseText)
    const updateModePromptSettings = (patch) => {
      setModePromptSettings((prev) => Object.assign({}, prev, patch))
    }
    const applyImageTemplate = (templateId) => {
      const template = modeTemplates.find((item) => item.id === templateId)
      if (!template || !template.text.trim()) return
      if (modePrompt === template.text) return
      setPromptUndo(modePrompt.trim() ? modePrompt : '')
      setModePrompt(template.text)
    }
    const modeName = isRedraw ? imageRedrawName : (isEdit ? imageEditName : imageName)
    const setModeName = isRedraw ? setImageRedrawName : (isEdit ? setImageEditName : setImageName)
    const modeAspect = isEdit ? imageEditAspect : imageAspect
    const setModeAspect = isEdit ? setImageEditAspect : setImageAspect
    const modeMP = isEdit ? imageEditMP : imageMP
    const setModeMP = isEdit ? setImageEditMP : setImageMP
    const modeSeed = isRedraw ? imageRedrawSeed : (isEdit ? imageEditSeed : imageSeed)
    const setModeSeed = isRedraw ? setImageRedrawSeed : (isEdit ? setImageEditSeed : setImageSeed)
    const modeCount = isRedraw ? imageRedrawCount : (isEdit ? imageEditCount : imageCount)
    const setModeCount = isRedraw ? setImageRedrawCount : (isEdit ? setImageEditCount : setImageCount)
    const modelPageId = isRedraw ? 'repaint' : (isEdit ? 'imgedit' : 'image')
    const modeLabel = isText ? '文生图' : (isEdit ? '图生图' : '重绘')
    const editSlots = isEdit ? imageEditSources : []
    const editFilled = isEdit ? imageEditSources.filter((path) => path) : []
    const editSlotLabels = []
    if (isEdit) {
      let order = 0
      for (const path of imageEditSources) {
        if (path) {
          order += 1
          editSlotLabels.push('参考图 ' + order)
        } else {
          editSlotLabels.push('参考图')
        }
      }
    }
    const editSlotLabelNodes = editSlotLabels.map((label, index) => {
      if (index < 2) return label
      return h('span', {
        style: { display: 'inline-flex', alignItems: 'center', gap: 4, maxWidth: '100%' },
      }, label,
        h('button', {
          type: 'button',
          title: '移除这个参考图框',
          'aria-label': '移除参考图框',
          onClick: (event) => { event.stopPropagation(); removeImageEditSlot(index) },
          style: {
            width: 18, height: 18, padding: 0, borderRadius: 999,
            border: '1px solid ' + c.borderStrong, background: c.layer1,
            color: c.text2, fontSize: 14, lineHeight: '16px', cursor: 'pointer',
            flex: '0 0 auto',
          },
        }, '−'))
    })
    const redrawRefLabels = []
    let redrawRefOrder = 0
    for (const path of imageRedrawRefs) {
      if (path) {
        redrawRefOrder += 1
        redrawRefLabels.push('参考图 ' + redrawRefOrder)
      } else {
        redrawRefLabels.push('参考图')
      }
    }
    const redrawRefLabelNodes = redrawRefLabels.map((label, index) => {
      if (index < 2) return label
      return h('span', {
        style: { display: 'inline-flex', alignItems: 'center', gap: 4, maxWidth: '100%' },
      }, label,
        h('button', {
          type: 'button',
          title: '移除这个参考图框',
          'aria-label': '移除参考图框',
          onClick: (event) => { event.stopPropagation(); removeImageRedrawRefSlot(index) },
          style: {
            width: 18, height: 18, padding: 0, borderRadius: 999,
            border: '1px solid ' + c.borderStrong, background: c.layer1,
            color: c.text2, fontSize: 14, lineHeight: '16px', cursor: 'pointer',
            flex: '0 0 auto',
          },
        }, '−'))
    })
    const imageSource = isRedraw ? imageRedrawSource : ''
    const imageSourceDims = isRedraw ? imageRedrawDims : null
    const firstEditDims = isEdit && editFilled.length
      ? (imageEditDims[editFilled[0]] || null)
      : null
    const imageInfo = pageEngineMatch(modelPageId, modelPages, engine)
    const imageConfigured = Boolean(imageInfo && !pageModelNeedsConfig(imageInfo.page))
    const activeImageKind = (imageInfo && imageInfo.summary && imageInfo.summary.kind) || ''
    const isIdeogramActive = activeImageKind === 'ideogram4'
    const outputFormat = String((engine && engine.imageOutputFormat) || 'png').toLowerCase()
    const formatBadge = outputFormat.toUpperCase()
    const editRatio = isEdit
      ? (modeAspect === 'auto'
          ? (firstEditDims ? [firstEditDims.w, firstEditDims.h] : null)
          : (RATIO_MAP[modeAspect] || RATIO_MAP['1:1']))
      : null
    const solved = isRedraw
      ? null
      : solveSize(isEdit ? (editRatio || RATIO_MAP['1:1']) : (RATIO_MAP[modeAspect] || RATIOS[2][1]), modeMP)
    const sizeValue = solved ? (solved.w + 'x' + solved.h) : ''
    const editRefDims = isEdit
      ? editFilled.map((p) => {
          const d = imageEditDims[p]
          return d && d.w > 0 && d.h > 0 ? { width: d.w, height: d.h } : null
        }).filter(Boolean)
      : []
    const liveGeo = !isRedraw && solved
      ? (isIdeogramActive
        ? validateIdeogramGeometry({ width: solved.w, height: solved.h, refDims: editRefDims, checkSize: true })
        : (() => {
            const h3 = validateH3ImageSize(sizeValue)
            return { ok: h3.ok, errors: h3.ok ? [] : [h3.error], tokenCount: 0, maxTokens: 0, suggestedSize: h3.suggestedSize }
          })())
      : null
    const liveSnapback = (isEdit && isIdeogramActive)
      ? analyzeSnapback({
          enabled: Boolean(imageEditSnapback),
          hasCanvas: false,
          firstRefDims: firstEditDims ? { width: firstEditDims.w, height: firstEditDims.h } : null,
          targetWidth: solved ? solved.w : 0,
          targetHeight: solved ? solved.h : 0,
        })
      : null
    const imageSizePending = isEdit && modeAspect === 'auto'
      && editFilled.length > 0 && !firstEditDims
    const sourceReady = isText
      ? true
      : (isEdit ? editFilled.length > 0 && !imageSizePending : Boolean(imageSource))
    const actionLabel = isText ? '生成图片' : (isEdit ? '开始改图' : '开始重绘')
    const outputEndpoint = isText ? '/image/generate' : (isEdit ? '/image/edit' : '/image/redraw')
    const defaultNameKind = isText ? 'image' : (isEdit ? 'imgedit' : 'redraw')
    const submitImage = () => run(async () => {
      const currentPrompt = modePrompt.trim()
      const prompt = fixedBaseText && currentPrompt
        ? fixedBaseText + '\n\n' + currentPrompt
        : (fixedBaseText || currentPrompt)
      if (!prompt) throw new Error('请先写提示词，或选择固定底稿')
      if (isEdit) {
        if (!editFilled.length) throw new Error('请先上传参考图')
        if (modeAspect === 'auto' && !firstEditDims) throw new Error('参考图尺寸还没读出来，稍等一下')
      }
      if (isRedraw) {
        if (!imageRedrawSource) throw new Error('请先上传底图')
        const denoise = Number(imageRedrawDenoise)
        if (!Number.isFinite(denoise) || denoise <= 0 || denoise > 1) {
          throw new Error('降噪必须在 0 到 1 之间（不能为 0）')
        }
        if (String(denoise) !== String(imageRedrawDenoise)) setImageRedrawDenoise(String(denoise))
        if (imageRedrawFacefix && !imageRedrawMask) throw new Error('facefix 需要先绘制遮罩')
        if (imageRedrawMask && imageRedrawDims && imageRedrawMaskDims
          && (imageRedrawDims.w !== imageRedrawMaskDims.w || imageRedrawDims.h !== imageRedrawMaskDims.h)) {
          throw new Error('遮罩尺寸必须与底图一致')
        }
      }
      const count = normalizeImageCount(modeCount)
      setModeCount(String(count))
      const outputName = String(modeName || '').trim()
        || (defaultNamePrefix(defaultNameKind) + shortStamp())
      let sessionResults = normalizeImageResults([
        ...(Array.isArray(imageResults) ? imageResults : []),
        ...readImageResults(),
      ])
      let startedAt = Date.now()
      let completed = 0
      let lastName = ''
      let lastPath = ''
      setImageOutcomes((prev) => {
        if (!prev || !prev[mode]) return prev
        const next = Object.assign({}, prev)
        delete next[mode]
        return next
      })
      setImageProgress({ mode, phase: 'starting', done: 0, total: count })
      try {
        await ensureEngineForPage(modelPageId)
        startedAt = Date.now()
        setImageProgress({ mode, phase: 'generating', done: 0, total: count })
        const payload = {
          prompt,
          seed: modeSeed,
          n: count,
          outputFormat,
          name: outputName,
        }
        const qualityText = String(imageOutputQuality || '').trim()
        if (outputFormat !== 'png' && qualityText !== '') {
          if (!/^\d+$/.test(qualityText) || Number(qualityText) > 100) {
            throw new Error('画质必须是 0 到 100 的整数，或留空使用默认')
          }
          payload.outputCompression = Number(qualityText)
        }
        if (isText) payload.size = sizeValue
        if (isEdit) {
          payload.size = sizeValue
          payload.images = editFilled
          if (isIdeogramActive) payload.snapback = Boolean(imageEditSnapback)
        }
        if (isRedraw) {
          payload.image = imageRedrawSource
          payload.denoise = String(Number(imageRedrawDenoise))
          if (imageRedrawMask) {
            payload.mask = imageRedrawMask
            payload.maskGrow = Number(imageRedrawMaskGrow) || 0
            payload.maskFeather = Number(imageRedrawMaskFeather) || 0
            payload.maskInvert = Boolean(imageRedrawMaskInvert)
          }
          if (imageRedrawFacefix) payload.facefix = true
          const redrawRefs = imageRedrawRefs.filter((path) => path)
          if (redrawRefs.length) payload.refs = redrawRefs
        }
        const out = await call('POST', outputEndpoint, payload)
        const generated = Array.isArray(out && out.images) ? out.images : []
        if (generated.length) {
          const last = generated[generated.length - 1]
          lastName = (last && last.name) || lastName
          lastPath = (last && last.path) || lastPath
        }
        completed = generated.length
        sessionResults = normalizeImageResults([
          ...generated,
          ...sessionResults,
        ])
        try {
          window.sessionStorage.setItem(IMAGE_RESULTS_KEY, JSON.stringify(sessionResults))
        } catch { /* storage blocked */ }
        setImageResults(sessionResults)
      } catch (error) {
        const rawReason = String((error && error.message) || error)
        setImageOutcomes((prev) => Object.assign({}, prev, {
          [mode]: {
            ok: false,
            at: Date.now(),
            text: rawReason,
          },
        }))
        throw error
      } finally {
        setImageProgress(null)
      }
      const elapsedS = Math.max(1, Math.round((Date.now() - startedAt) / 1000))
      const doneText = count > 1
        ? '已生成 ' + completed + ' 张图片（用时 ' + elapsedS + ' 秒）'
        : '已生成：' + (lastName || outputName) + '（用时 ' + elapsedS + ' 秒）'
      setImageOutcomes((prev) => Object.assign({}, prev, {
        [mode]: {
          ok: true,
          at: Date.now(),
          count: completed,
          name: lastName || outputName,
          path: lastPath,
          text: doneText,
        },
      }))
      flash(new Date().toLocaleTimeString() + ' · ' + doneText)
    })
    const setModePromptFeedback = (next) => {
      if (!setImagePromptFeedback) return
      setImagePromptFeedback((prev) => {
        if (!next) {
          if (!prev || !prev[mode]) return prev
          const copy = Object.assign({}, prev)
          delete copy[mode]
          return copy
        }
        return Object.assign({}, prev, { [mode]: next })
      })
    }
    const modePromptFeedback = imagePromptFeedback && imagePromptFeedback[mode] ? imagePromptFeedback[mode] : null
    const expandImagePrompt = () => run(async () => {
      const idea = modePrompt.trim()
      if (!idea) {
        const msg = en ? 'Write a short prompt first.' : '先在提示词框里写一句话'
        setModePromptFeedback(buildPromptFeedback({ tone: 'warn', text: msg }))
        return
      }
      if (isEdit && !editFilled.length) {
        const msg = en ? 'Upload reference images first.' : '请先上传参考图'
        setModePromptFeedback(buildPromptFeedback({ tone: 'warn', text: msg }))
        return
      }
      setModePromptFeedback(null)
      setPromptBusy(true)
      try {
        const promptInput = Object.assign(buildImageExpandInput({
          mode,
          idea,
          promptLanguage: modePromptSettings.language === 'zh' ? 'zh' : 'en',
          aspectRatio: modeAspect,
          canvas: imageRedrawSource,
          refs: imageRedrawRefs,
          images: editFilled,
          mask: imageRedrawMask,
        }), { language: en ? 'en' : 'zh' })
        const out = await call('POST', '/prompt', promptInput, { timeoutMs: PROMPT_REQUEST_TIMEOUT_MS })
        if (!out || typeof out.text !== 'string' || !out.text.trim()) {
          throw new Error(en ? 'The model returned no expanded prompt.' : '模型没有返回扩写结果')
        }
        setPromptUndo(modePrompt)
        setModePrompt(out.text)
        const noteText = typeof out.note === 'string' && out.note.trim() ? out.note.trim() : ''
        if (noteText) {
          setModePromptFeedback(buildPromptFeedback({ tone: 'warn', text: noteText }))
        }
        flash(new Date().toLocaleTimeString() + ' · 已扩写 · ' + (out.model || '模型'),
          noteText ? c.warn : c.ok)
      } catch (error) {
        setModePromptFeedback(formatPromptError(error, { lang: uiLang }))
        throw error
      } finally {
        setPromptBusy(false)
      }
    }, { suppressErrorToast: true })
    const redrawFieldLabel = { fontSize: 11.5, fontWeight: 600, color: c.text2, lineHeight: 1.2 }
    const redrawFieldHint = { fontSize: 11, color: c.text2, lineHeight: 1.5 }
    const aiExpandTitle = isRedraw
      ? '按官方 H3-Image 重绘提示词要求做 AI 扩写（使用「LLM 设置」中的对话模型）'
      : (isEdit
        ? '按官方 H3-Image 参考图编辑提示词要求做 AI 扩写（使用「LLM 设置」中的对话模型）'
        : '按官方 H3-Image 提示词要求做 AI 扩写（使用「LLM 设置」中的对话模型）')
    const imageExpandDisabled = promptBusy || busy || !modePrompt.trim() || (isEdit && !editFilled.length)
    const imagePromptButton = (disabled) => Object.assign({}, PROMPT_BUTTON_STYLE, {
      cursor: disabled ? 'default' : 'pointer',
      opacity: disabled ? 0.55 : 1,
    })
    const promptLanguageButton = (active) => Object.assign({}, PROMPT_BUTTON_STYLE, {
      border: '1px solid ' + (active ? c.brand : SLOT_BUTTON_BORDER),
      background: active ? c.layer1 : c.layer2, color: active ? c.text : c.text2,
    })
    // Results persist in one sessionStorage list, but each tab renders only
    // rows belonging to its own image mode.
    const modeProgress = imageProgress && imageProgress.mode === mode ? imageProgress : null
    const modeOutcome = imageOutcomes && imageOutcomes[mode] ? imageOutcomes[mode] : null
    const activeActionLabel = modeProgress
      ? (modeProgress.phase === 'starting'
        ? '启动引擎中…'
        : (modeProgress.total > 1
          ? '生成中 ' + Math.min(modeProgress.total, modeProgress.done + 1) + ' / ' + modeProgress.total + '…'
          : '生成中…'))
      : actionLabel
    const latest = (Array.isArray(imageResults) ? imageResults : [])
      .filter((row) => (row && row.mode ? row.mode : 'text') === mode)
    return h('div', { style: { display: 'grid', gap: 16 } },
      h('section', {
        className: 'tw-card',
        style: { padding: 16, display: 'grid', gap: 12 },
      },
      h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' } },
        h('div', { style: { fontSize: 15, fontWeight: 600, color: c.text } }, modeLabel),
        h('div', { style: { fontSize: 11.5, color: c.text2 } },
          isText
            ? ((isIdeogramActive ? 'Ideogram 4.6' : (activeImageKind === 'ref2va' ? 'Ref2VA' : 'MiniMax-H3-Image')) + ' · 结果自动保存到输出目录的 image 文件夹')
            : (isEdit
              ? ((isIdeogramActive ? 'Ideogram 4.6' : (activeImageKind === 'ref2va' ? 'Ref2VA' : 'MiniMax-H3-Image')) + ' · 参考图改图 · 结果自动保存到输出目录的 image 文件夹')
              : ((isIdeogramActive ? 'Ideogram 4.6' : 'Ref2VA') + ' · 底图重绘 · 结果自动保存到输出目录的 image 文件夹'))),
        h('div', { style: { flex: 1 } }),
        h('button', {
          type: 'button',
          onClick: () => (navigateTab ? navigateTab('images', { fromShortcut: true }) : setTab('images')),
          style: {
            padding: '5px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
            border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
          },
        }, '图片库')),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
        h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '名称'),
        h('input', {
          value: modeName,
          onChange: (event) => setModeName(event.target.value),
          placeholder: isText
            ? '留空自动用「文生图-月日-时分」命名'
            : (isEdit ? '留空自动用「图生图-月日-时分」命名' : '留空自动用「重绘-月日-时分」命名'),
          style: Object.assign({}, imageInput, {
            width: 280, maxWidth: '100%', flex: '0 1 280px', minWidth: 0,
          }),
        })),
      !isText ? h('div', {
        style: {
          display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap',
          padding: '10px 12px', borderRadius: 10, border: '1px solid ' + c.border,
          background: c.layer2,
        },
      },
      isEdit
        ? [
            ...editSlots.map((path, index) => h(ImageSlot, {
              key: 'edit-ref-' + index,
              label: editSlotLabelNodes[index] || '参考图',
              file: path || '',
              dims: path && imageEditDims[path] ? imageEditDims[path].w + '×' + imageEditDims[path].h : '',
              reserveDims: true,
              active: imageEditActive === index,
              onSelect: () => setImageEditActive(index),
              onFile: (file) => replaceImageEditRef(index, file),
              onOpen: () => { if (path) setZoom({ path }) },
              onMeta: (width, height) => {
                if (!path) return
                if (!(width > 0 && height > 0)) {
                  setImageEditDims((prev) => {
                    if (!Object.prototype.hasOwnProperty.call(prev, path)) return prev
                    const next = Object.assign({}, prev)
                    delete next[path]
                    return next
                  })
                  return
                }
                setImageEditDims((prev) => Object.assign({}, prev, { [path]: { w: width, h: height } }))
              },
              onClear: () => clearImageEditRef(index),
              accept: 'image/png,image/jpeg,image/webp',
            })),
            imageEditSources.length < IMAGE_EDIT_MAX_REFS ? h(ImageAddTile, {
              key: 'edit-ref-add',
              label: '添加参考图',
              reserveDims: true,
              onAdd: appendImageEditSlot,
            }) : null,
          ]
        : [
            h(ImageSlot, {
              key: 'redraw-base',
              label: '底图',
              file: imageSource,
              dims: imageSourceDims ? imageSourceDims.w + '×' + imageSourceDims.h : '',
              reserveDims: true,
                active: imageRedrawFocus === 'base',
                onSelect: () => setImageRedrawFocus('base'),
                onFile: (file) => {
                  setImageRedrawFocus('base')
                  acceptRedrawBase(file)
                },
              onOpen: () => { if (imageSource) setZoom({ path: imageSource }) },
              onMeta: (width, height) => {
                if (width > 0 && height > 0) setImageRedrawDims({ w: width, h: height })
                else setImageRedrawDims(null)
              },
                onClear: () => {
                  setImageRedrawSource('')
                  setImageRedrawDims(null)
                  setImageRedrawMask('')
                  setImageRedrawMaskDims(null)
                  setImageRedrawFacefix(false)
                  setImageRedrawMaskGrow('0')
                  setImageRedrawMaskFeather('0')
                  setImageRedrawMaskInvert(false)
                },
                accept: 'image/png,image/jpeg,image/webp',
              }),
              h(MaskSlot, {
                key: 'redraw-mask',
                label: '遮罩',
                file: imageRedrawMask,
                dims: imageRedrawMaskDims ? imageRedrawMaskDims.w + '×' + imageRedrawMaskDims.h : '',
                reserveDims: true,
                disabled: !imageSource,
                onEdit: openRedrawMaskEditor,
                onError: () => setImageRedrawMaskDims(null),
              }),
            ...imageRedrawRefs.map((path, index) => h(ImageSlot, {
              key: 'redraw-ref-' + index,
              label: redrawRefLabelNodes[index] || '参考图',
              file: path || '',
              reserveDims: true,
              active: imageRedrawFocus === 'ref:' + index,
              onSelect: () => setImageRedrawFocus('ref:' + index),
              onFile: (file) => replaceImageRedrawRef(index, file),
              onOpen: () => { if (path) setZoom({ path }) },
              onClear: () => clearImageRedrawRef(index),
              accept: 'image/png,image/jpeg,image/webp',
            })),
            imageRedrawRefs.length < IMAGE_EDIT_MAX_REFS ? h(ImageAddTile, {
              key: 'redraw-ref-add',
              label: '添加参考图',
              reserveDims: true,
              onAdd: appendImageRedrawRefSlot,
            }) : null,
          ])
      : null,
      h('div', { style: { display: 'grid', gap: 8 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '提示词'),
          h('select', {
            value: '',
            disabled: !modeTemplates.length,
            'aria-label': '套用模板',
            title: modeTemplates.length ? '把当前模式的模板填入提示词框' : '当前模式还没有模板',
            onChange: (event) => {
              const templateId = event.target.value
              event.target.value = ''
              if (templateId) applyImageTemplate(templateId)
            },
            style: Object.assign({}, imageInput, { width: 152 }),
          }, [
            h('option', { value: '' }, modeTemplates.length ? '套用模板…' : '还没有模板'),
            ...modeTemplates.map((item) => h('option', { key: item.id, value: item.id },
              item.name || '未命名模板')),
          ]),
          h('button', {
            type: 'button', className: 'tw-btn',
            onClick: () => openImageTemplateManager(mode, modeLabel, {
              startNew: true, initialText: modePrompt,
            }),
            disabled: !modePrompt.trim(),
            title: modePrompt.trim() ? '把当前提示词保存为模板' : '先在提示词框里写内容',
            style: imagePromptButton(!modePrompt.trim()),
          }, '存为模板'),
          h('button', {
            type: 'button', className: 'tw-btn',
            onClick: () => openImageTemplateManager(mode, modeLabel, {}),
            title: '管理当前模式的模板库',
            style: imagePromptButton(false),
          }, '管理模板')),
        h('textarea', {
          value: modePrompt,
          onChange: (event) => setModePrompt(event.target.value),
          spellCheck: false,
          placeholder: isText
            ? '描述你想要的画面，例如：阳光下的咖啡馆人像，35mm 镜头，纪实光感'
            : (isEdit
              ? '描述要改什么，例如：把参考图里的外套换成红色，背景保持不变；可用 <Picture 1> 指代参考图'
              : '描述目标画面，例如：把这张照片重绘成更清晰的 35mm 纪实摄影风格'),
          style: {
            width: '100%', minHeight: 170, padding: '10px 12px', borderRadius: 10, outline: 'none',
            fontSize: 12.5, lineHeight: 1.7, color: c.text,
            background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border,
            fontFamily: mono, boxSizing: 'border-box', resize: 'vertical',
          },
        }),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h('button', {
            type: 'button', className: 'tw-btn',
            onClick: expandImagePrompt,
            disabled: imageExpandDisabled,
            title: [
              aiExpandTitle,
              busy && !promptBusy ? (en ? 'another action is in progress' : '有其他任务正在执行，请稍候') : '',
              !modePrompt.trim() ? (en ? 'write a short prompt first' : '先在提示词框里写一句话') : '',
              isEdit && !editFilled.length ? (en ? 'upload reference images first' : '先上传参考图') : '',
            ].filter(Boolean).join(en ? '; ' : '；'),
            style: imagePromptButton(imageExpandDisabled),
          }, promptBusy ? '扩写中…' : 'AI 扩写'),
          h('span', { style: { fontSize: 11, color: c.text2 } }, '扩写语言'),
          h('button', {
            type: 'button',
            'aria-pressed': modePromptSettings.language === 'zh',
            title: 'AI 扩写结果使用中文',
            onClick: () => updateModePromptSettings({ language: 'zh' }),
            style: promptLanguageButton(modePromptSettings.language === 'zh'),
          }, '中文'),
          h('button', {
            type: 'button',
            'aria-pressed': modePromptSettings.language !== 'zh',
            title: 'AI 扩写结果使用英文',
            onClick: () => updateModePromptSettings({ language: 'en' }),
            style: promptLanguageButton(modePromptSettings.language !== 'zh'),
          }, 'English'),
          promptUndo ? h('button', {
            type: 'button', className: 'tw-btn',
            onClick: () => {
              setModePrompt(promptUndo)
              setPromptUndo('')
            },
            title: '撤销上一次提示词修改',
            style: PROMPT_BUTTON_STYLE,
          }, '撤销') : null),
        h(PromptFeedbackBanner, {
          feedback: modePromptFeedback,
          onDismiss: () => setModePromptFeedback(null),
        }),
        h('div', { style: { display: 'grid', gap: 6 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '固定底稿'),
            h('select', {
              value: selectedBaseTemplate ? selectedBaseTemplate.id : '',
              disabled: !modeTemplates.length,
              'aria-label': '固定底稿',
              title: '固定底稿会在生成时自动加在本次提示词前面；默认无',
              onChange: (event) => updateModePromptSettings({ fixedBaseId: event.target.value }),
              style: Object.assign({}, imageInput, { width: 210, maxWidth: '100%' }),
            }, [
              h('option', { value: '' }, '无（不拼接）'),
              ...modeTemplates.map((item) => h('option', { key: item.id, value: item.id },
                item.name || '未命名模板')),
            ]),
            h('span', { style: { fontSize: 11, color: c.text2 } },
              selectedBaseTemplate ? '生成时自动加在本次提示词前' : '当前不使用固定底稿')),
          selectedBaseTemplate ? h('div', {
            title: selectedBaseTemplate.text,
            style: {
              fontSize: 11, color: c.text2, lineHeight: 1.6,
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            },
          }, selectedBaseTemplate.text) : null)),
      isRedraw
        ? h('div', {
            className: 'tw-inset',
            style: { display: 'grid', gap: 12, padding: '12px 14px', border: '1px solid ' + c.border },
          },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '重绘参数'),
            h('span', {
              style: {
                padding: '2px 8px', borderRadius: 999, border: '1px solid ' + c.border,
                background: 'var(--dsw-alias-bg-layer-1)', fontSize: 11, color: c.text2,
              },
            }, '底图 ' + (imageSourceDims
              ? imageSourceDims.w + '×' + imageSourceDims.h
              : (imageSource ? '读取中…' : '未上传')))),
          h('div', {
            style: {
              display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
              gap: '12px 18px', alignItems: 'start',
            },
          },
            h('div', { style: { display: 'grid', gap: 6, minWidth: 0 } },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                h('span', { style: redrawFieldLabel }, '降噪'),
                h('span', { style: { flex: 1 } }),
                h('span', { style: { fontFamily: mono, fontSize: 12, color: c.text } }, imageRedrawDenoise)),
              h('input', {
                type: 'range', min: '0.05', max: '1', step: '0.05',
                value: imageRedrawDenoise,
                'aria-label': '降噪',
                onChange: (event) => setImageRedrawDenoise(event.target.value),
                style: { width: '100%', margin: 0, accentColor: c.brand },
              }),
              h('span', { style: redrawFieldHint }, '越低越接近底图，越高改动越大')),
            h('label', { style: { display: 'grid', gap: 6, minWidth: 0 } },
              h('span', { style: redrawFieldLabel }, '种子'),
            h('input', {
              value: modeSeed, inputMode: 'numeric', placeholder: '-1',
              'aria-label': '种子',
              onChange: (event) => setModeSeed(event.target.value),
                style: Object.assign({}, imageInput, { width: '100%', boxSizing: 'border-box' }),
              }),
              h('span', { style: redrawFieldHint }, '留空或 -1 每次随机；填数字固定可复现')),
            h('div', { style: { display: 'grid', gap: 6, minWidth: 0 } },
              h('span', { style: redrawFieldLabel }, 'facefix'),
              h('label', {
                title: '只重画遮罩圈出的人脸区域，再把结果贴回底图（需要先绘制遮罩）',
                style: {
                  display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 34,
                  color: imageRedrawMask ? c.text : c.text2,
                  cursor: imageRedrawMask ? 'pointer' : 'not-allowed',
                },
              },
                h('input', {
                  type: 'checkbox',
                  checked: imageRedrawFacefix,
                  disabled: !imageRedrawMask,
                  onChange: (event) => setImageRedrawFacefix(event.target.checked),
                }),
                h('span', null, imageRedrawMask ? '只精修遮罩内的人脸区域' : '需要先绘制遮罩')),
              h('span', { style: redrawFieldHint },
                imageRedrawMask ? '关闭时重绘整个遮罩区域' : '绘制遮罩后可用'))))
        : h('div', {
            style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 12 },
          },
          h('span', { style: { color: c.text2 } }, '比例'),
          h('select', {
            value: modeAspect,
            onChange: (event) => {
              setModeAspect(event.target.value)
            },
            style: Object.assign({}, imageInput, { width: isEdit ? 128 : 78 }),
          }, [
            ...(isEdit ? [h('option', { key: 'auto', value: 'auto' }, '自动（参考图）')] : []),
            ...RATIOS.map(([label]) => h('option', { key: label, value: label }, label)),
          ]),
          h('span', { style: { color: c.text2 } }, '像素'),
          h('input', {
            value: modeMP, inputMode: 'decimal', placeholder: '4',
            onChange: (event) => setModeMP(event.target.value),
            style: Object.assign({}, imageInput, { width: 66 }),
          }),
          h('span', { style: { color: c.text2 } }, 'MP'),
          h('span', { style: { color: c.text2, fontFamily: mono, fontVariantNumeric: 'tabular-nums', minWidth: '10ch' } },
            imageSizePending
              ? '读取参考图尺寸…'
              : sizeValue + (modeAspect === 'auto' && firstEditDims
                ? ' · ' + formatAspectRatio(firstEditDims.w, firstEditDims.h, uiLang)
                : '')),
          h(AspectPreview, {
            width: imageSizePending || !solved ? 0 : solved.w,
            height: imageSizePending || !solved ? 0 : solved.h,
            size: 34,
          }),
          h('span', { style: { color: c.text2 } },
            '种子（留空 / 0 / -1 = 随机；多张按 seed+i 派生）'),
          h('input', {
            value: modeSeed, inputMode: 'numeric', placeholder: '-1',
            onChange: (event) => setModeSeed(event.target.value),
            style: Object.assign({}, imageInput, { width: 130 }),
          }),
          isEdit && isIdeogramActive ? h('label', {
            title: '开启（默认）：锁死未改动区域的背景像素（要求输出尺寸与第一张参考图一致）；关闭：允许全局换光、换背景或多图新场景合成',
            style: { display: 'inline-flex', alignItems: 'center', gap: 6, color: c.text, cursor: 'pointer', userSelect: 'none' },
          },
            h('input', {
              type: 'checkbox',
              checked: Boolean(imageEditSnapback),
              onChange: (event) => setImageEditSnapback(event.target.checked),
              style: { margin: 0, accentColor: c.brand },
            }),
            h('span', null, '背景锁定（Snapback）')) : null),
      !isRedraw && liveGeo && !liveGeo.ok ? h('div', {
        style: {
          fontSize: 11.5, color: c.error, padding: '6px 10px', borderRadius: 8,
          background: 'color-mix(in srgb, ' + c.error + ' 10%, transparent)',
          border: '1px solid color-mix(in srgb, ' + c.error + ' 30%, transparent)',
          display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
        },
      },
        h('span', { style: { flex: '1 1 200px' } },
          liveGeo.errors.join(uiLang === 'en' ? '; ' : '；')
          + (liveGeo.suggestedSize ? (uiLang === 'en' ? ' (suggested ' + liveGeo.suggestedSize.text + ')' : '（建议 ' + liveGeo.suggestedSize.text + '）') : '')),
        liveGeo.suggestedSize ? button(uiLang === 'en' ? 'Use suggested MP' : '改用建议像素', () => {
          const mp = ((liveGeo.suggestedSize.width * liveGeo.suggestedSize.height) / (1024 * 1024)).toFixed(4).replace(/\.?0+$/, '')
          setModeMP(mp)
        }, { style: { height: 24, padding: '0 8px', fontSize: 11 } }) : null) : null,
      liveSnapback && liveSnapback.silentNoop && firstEditDims ? h('div', {
        style: {
          fontSize: 11.5, color: c.warn, padding: '6px 10px', borderRadius: 8,
          background: 'color-mix(in srgb, ' + c.warn + ' 10%, transparent)',
          border: '1px solid color-mix(in srgb, ' + c.warn + ' 30%, transparent)',
          display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
        },
      },
        h('span', { style: { flex: '1 1 200px' } },
          uiLang === 'en'
            ? 'Snapback will not take effect because output size differs from reference 1 (' + firstEditDims.w + 'x' + firstEditDims.h + ').'
            : liveSnapback.reason),
        button(uiLang === 'en' ? 'Match ref 1 size' : '匹配首图尺寸', () => {
          setModeAspect('auto')
          setModeMP(((firstEditDims.w * firstEditDims.h) / (1024 * 1024)).toFixed(4).replace(/\.?0+$/, ''))
        }, { style: { height: 24, padding: '0 8px', fontSize: 11 } })) : null,
      isEdit && isIdeogramActive && liveGeo && liveGeo.ok && editRefDims.length ? h('div', {
        style: { fontSize: 11, color: c.text2 },
      }, uiLang === 'en'
        ? 'Ref token budget: ' + liveGeo.tokenCount + ' / ' + liveGeo.maxTokens
        : '参考图 token 预算：' + liveGeo.tokenCount + ' / ' + liveGeo.maxTokens) : null,
      h('div', {
        style: {
          display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
          paddingTop: 12, borderTop: '1px solid ' + c.border,
        },
      },
        button(activeActionLabel, submitImage, {
          primary: true,
          disabled: busy || !imageConfigured || !promptReady || !sourceReady || Boolean(liveGeo && !liveGeo.ok),
        }),
        h('div', {
          title: '一次请求生成 1–10 张；固定种子按 seed、seed+1… 依次派生',
          style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: c.text2 },
        },
        h('span', null, '张数'),
        h('input', {
          type: 'number', min: 1, max: 10, step: 1,
          value: modeCount, disabled: busy,
          'aria-label': '生成张数',
          onChange: (event) => setModeCount(event.target.value),
          onBlur: () => setModeCount(String(normalizeImageCount(modeCount))),
          style: Object.assign({}, imageInput, { width: 62, textAlign: 'center' }),
        }),
        h('span', null, '张')),
        h('span', { style: { fontSize: 11.5, color: c.text2 } },
          !imageConfigured
            ? (isRedraw
              ? '请先在右侧「修改模型配置」里配置重绘模型（Ref2VA 或 Ideogram 4.6 主模型、文本编码器和 VAE）'
              : '请先在右侧「修改模型配置」里配置图片模型（H3-Image 或 Ideogram 4.6 主模型、文本编码器和 VAE）')
            : (busy
              ? (modeProgress && modeProgress.phase === 'starting'
                ? '正在启动或切换引擎，请稍候…'
                : (modeProgress && modeProgress.total > 1
                  ? '正在一次生成 ' + modeProgress.total + ' 张图片，请稍候…'
                  : '正在生成图片，请稍候…'))
              : (!sourceReady
                ? (isEdit
                  ? (imageSizePending ? '正在读取参考图尺寸…' : '请先上传参考图')
                  : '请先上传底图')
                : (!promptReady ? '请先写提示词，或选择固定底稿' : '')))),
        h('div', { style: { flex: 1 } }),
        outputFormat !== 'png' ? h('label', {
          title: '对应上游 output_compression（0–100），数值越高画质越好、文件越大；留空用引擎默认',
          style: { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, color: c.text2 },
        },
          h('span', null, '画质'),
          h('input', {
            type: 'number', min: 0, max: 100, step: 1,
            value: imageOutputQuality, disabled: busy,
            placeholder: outputFormat === 'webp' ? '95' : '100',
            'aria-label': '图片画质（0 到 100，留空默认）',
            onChange: (event) => setImageOutputQuality(event.target.value),
            onBlur: () => {
              const text = String(imageOutputQuality || '').trim()
              if (text === '') return
              const value = Number(text)
              if (Number.isInteger(value) && value >= 0 && value <= 100) setImageOutputQuality(String(value))
            },
            style: Object.assign({}, imageInput, { width: 54, padding: '3px 6px', fontSize: 11.5, textAlign: 'center' }),
          })) : null,
        h('span', {
          title: '当前输出格式（在引擎设置的「图片默认输出格式」中修改）',
          style: { fontSize: 11, fontWeight: 600, fontFamily: mono, color: c.text2, letterSpacing: '0.04em' },
        }, formatBadge)),
      h(SubmitEngineHint, {
        pageId: modelPageId, taskLabel: modeLabel, pages: modelPages,
        engine, workRunning: workInProgress,
      }),
      modeOutcome ? h('div', {
        role: modeOutcome.ok ? 'status' : 'alert',
        style: {
          display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
          padding: '9px 12px', borderRadius: 10, fontSize: 12,
          border: '1px solid ' + (modeOutcome.ok ? c.ok : c.error),
          background: c.layer2,
          color: modeOutcome.ok ? c.text : c.error,
        },
      },
        h('span', {
          style: {
            width: 7, height: 7, borderRadius: 999, flex: '0 0 auto',
            background: modeOutcome.ok ? c.ok : c.error,
          },
        }),
        h('span', {
          style: { flex: '1 1 200px', minWidth: 0, overflowWrap: 'anywhere' },
        },
          new Date(modeOutcome.at).toLocaleTimeString(),
          ' · ',
          modeOutcome.ok ? null : '上次生成失败：',
          modeOutcome.text),
        modeOutcome.ok && modeOutcome.path ? h('button', {
          type: 'button', className: 'tw-file-btn',
          onClick: () => setZoom({ path: modeOutcome.path }),
          style: { padding: '3px 9px', fontSize: 11.5 },
        }, '查看') : null) : null),
      h('section', {
        className: 'tw-card',
        style: { padding: 16, display: 'grid', gap: 12 },
      },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
        h('div', { style: { fontSize: 13, fontWeight: 600, color: c.text } },
          '生成结果（' + latest.length + '）'),
        h('div', { style: { flex: 1 } }),
        latest.length && state && state.imageDir ? h('button', {
          type: 'button', className: 'tw-file-btn',
          onClick: () => run(async () => {
            await call('POST', '/reveal', { path: state.imageDir })
          }),
          style: { padding: '4px 10px', fontSize: 11.5 },
        }, '打开文件夹') : null,
        h('button', {
          type: 'button', className: 'tw-file-btn',
          onClick: () => (navigateTab ? navigateTab('images', { fromShortcut: true }) : setTab('images')),
          style: { padding: '4px 10px', fontSize: 11.5 },
        }, '图片库')),
      latest.length ? h('div', {
        style: {
          display: 'grid', gap: 12,
          gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
        },
      }, latest.map((row) => h('div', {
          key: row.path,
          style: {
            position: 'relative',
            display: 'grid', gap: 6, padding: 8, borderRadius: 10,
            border: '1px solid ' + c.border, background: c.layer2,
          },
        },
        h('button', {
          type: 'button',
          title: '复制图片',
          onClick: (event) => {
            event.stopPropagation()
            run(async () => {
              await copyImageToClipboard(row.path)
              flash('已复制图片', c.ok)
            })
          },
          style: {
            position: 'absolute', top: 12, right: 12, zIndex: 2,
            padding: '4px 8px', borderRadius: 7, fontSize: 11, lineHeight: 1.2,
            border: '1px solid rgba(255,255,255,0.28)', background: 'rgba(0,0,0,0.58)',
            color: '#fff', cursor: 'pointer', backdropFilter: 'blur(4px)',
          },
        }, '复制'),
        h('button', {
          type: 'button', title: row.path,
          onClick: () => setZoom({ path: row.path }),
          style: {
            display: 'block', width: '100%', padding: 0, border: 'none',
            background: 'transparent', cursor: 'zoom-in', borderRadius: 8, overflow: 'hidden',
          },
        }, h('img', {
          src: API + '/image?path=' + encodeURIComponent(row.path),
          alt: row.name || '生成的图片',
          loading: 'lazy', decoding: 'async',
          style: {
            display: 'block', width: '100%', height: 200, objectFit: 'contain',
            background: 'var(--dsw-alias-bg-layer-1)',
          },
        })),
        h('div', {
          style: {
            display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: c.text2,
          },
        },
        h('span', {
          title: row.name || '',
          style: {
            flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis',
            whiteSpace: 'nowrap', fontFamily: mono, color: c.text,
          },
        }, row.name || 'image'),
        ),
        (() => {
          const elapsedText = row.elapsedS !== undefined && row.elapsedS !== null
            ? formatElapsed(row.elapsedS, uiLang) : ''
          const resultFacts = [
            (row.mode || 'text') === 'edit'
              ? '图生图'
              : ((row.mode || 'text') === 'redraw' ? '重绘' : '文生图'),
            row.width && row.height ? row.width + '×' + row.height : row.size,
            elapsedText ? (en ? elapsedText : '用时 ' + elapsedText) : '',
            row.seed !== undefined && row.seed !== null && row.seed !== '' ? '种子 ' + row.seed : '',
            row.bytes ? (Math.round(row.bytes / 1024) + ' KB') : '',
          ].filter(Boolean).join(' · ')
          const subMeta = [
            row.model || '',
            row.completedAt || row.at ? formatShortTime(row.completedAt || row.at, uiLang) : '',
          ].filter(Boolean).join(' · ')
          return h('div', { style: { display: 'grid', gap: 3 } },
            h('div', {
              title: resultFacts,
              style: {
                fontSize: 10.5, color: c.text2, whiteSpace: 'nowrap',
                overflow: 'hidden', textOverflow: 'ellipsis',
              },
            }, resultFacts),
            subMeta || setMetaDetail ? h('div', {
              style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: c.text2 },
            },
            subMeta ? h('span', {
              title: subMeta,
              style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            }, subMeta) : h('span', { style: { flex: 1 } }),
            setMetaDetail ? h('button', {
              type: 'button',
              onClick: () => setMetaDetail(Object.assign({
                kind: 'image',
                file: row.name,
              }, row)),
              style: {
                padding: '2px 7px', borderRadius: 6, fontSize: 10.5, cursor: 'pointer',
                border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
                flex: '0 0 auto',
              },
            }, en ? 'Details' : '详情') : null) : null)
        })())))
        : h('div', { style: { fontSize: 12, color: c.text2, lineHeight: 1.6 } },
          '当前还没有本页新生成的图片；已保存的历史图片可在右上角「图片库」中查看。')
      )
    )
  }
  const imageLibraryView = () => {
    const images = imageClips || []
    const imageDir = state && state.imageDir ? state.imageDir : ''
    const imagePageSelected = images.filter((row) => imageSelected[row.path]).length
    const actionStyle = {
      padding: '4px 8px', borderRadius: 7, fontSize: 11, cursor: 'pointer',
      border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
    }
    const imagePager = h('div', {
      style: {
        display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'center',
        marginTop: 12, fontSize: 12, color: c.text2, flexWrap: 'wrap',
      },
    },
    h('button', {
      type: 'button', disabled: imagePageInfo.page <= 1,
      onClick: () => setImagePage(Math.max(1, imagePageInfo.page - 1)),
      style: {
        padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap',
        cursor: imagePageInfo.page <= 1 ? 'default' : 'pointer',
        opacity: imagePageInfo.page <= 1 ? 0.55 : 1,
        border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
      },
    }, '‹ 上一页'),
    h('span', null, '第 ' + imagePageInfo.page + ' / ' + imagePageInfo.pages + ' 页 · 共 ' + imagePageInfo.total + ' 条'),
    h('button', {
      type: 'button', disabled: imagePageInfo.page >= imagePageInfo.pages,
      onClick: () => setImagePage(Math.min(imagePageInfo.pages, imagePageInfo.page + 1)),
      style: {
        padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap',
        cursor: imagePageInfo.page >= imagePageInfo.pages ? 'default' : 'pointer',
        opacity: imagePageInfo.page >= imagePageInfo.pages ? 0.55 : 1,
        border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
      },
    }, '下一页 ›'))
    const imageCard = (file) => {
      const meta = file.meta || {}
      const isSelected = Boolean(imageSelected[file.path])
      const elapsedText = meta.elapsedS !== undefined && meta.elapsedS !== null
        ? formatElapsed(meta.elapsedS, uiLang) : ''
      const facts = [
        meta.mode === 'edit' ? '图生图'
          : (meta.mode === 'redraw' ? '重绘'
            : (meta.mode === 'text' ? '文生图'
              : (meta.mode === 'upscale' ? '超分' + (meta.scale ? ' ×' + meta.scale : '') : ''))),
        meta.width && meta.height ? meta.width + '×' + meta.height : (meta.size || ''),
        elapsedText ? (en ? elapsedText : '用时 ' + elapsedText) : '',
        meta.seed !== undefined && meta.seed !== null ? '种子 ' + meta.seed : '',
        file.bytes ? (Math.round(file.bytes / 1024) + ' KB') : '',
      ].filter(Boolean).join(' · ')
      const subTip = [
        meta.model ? (en ? 'Model: ' : '模型：') + meta.model : '',
        elapsedText ? (en ? 'Elapsed: ' : '耗时：') + elapsedText : '',
        meta.promptHead || '',
        file.path,
      ].filter(Boolean).join('\n')
      const cardAction = (label, onClick, danger) => h('button', {
        type: 'button', onClick,
        style: Object.assign({}, actionStyle, danger
          ? { border: '1px solid ' + c.error, color: c.error }
          : {}),
      }, label)
      return h('div', {
        key: file.path,
        style: {
          position: 'relative',
          display: 'grid', gap: 6, padding: 8, borderRadius: 10,
          border: '1px solid ' + (isSelected ? c.brand : c.border), background: c.layer2,
        },
      },
      h('label', {
        key: 'select',
        title: '选择图片',
        onClick: (event) => event.stopPropagation(),
        style: {
          position: 'absolute', top: 12, left: 12, zIndex: 3,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          padding: 4, borderRadius: 7, border: '1px solid rgba(255,255,255,0.32)',
          background: 'rgba(0,0,0,0.58)', cursor: 'pointer', backdropFilter: 'blur(4px)',
        },
      }, h('input', {
        type: 'checkbox',
        checked: isSelected,
        'aria-label': '选择图片',
        onChange: () => toggleImageSelected(file.path),
        style: { width: 14, height: 14, margin: 0, cursor: 'pointer' },
      })),
      h('button', {
        key: 'copy',
        type: 'button', title: '复制图片',
        onClick: (event) => {
          event.stopPropagation()
          run(async () => {
            await copyImageToClipboard(file.path)
            flash('已复制图片', c.ok)
          })
        },
        style: {
          position: 'absolute', top: 12, right: 12, zIndex: 3,
          padding: '4px 8px', borderRadius: 7, fontSize: 11, lineHeight: 1.2,
          border: '1px solid rgba(255,255,255,0.28)', background: 'rgba(0,0,0,0.58)',
          color: '#fff', cursor: 'pointer', backdropFilter: 'blur(4px)',
        },
      }, '复制'),
      h('button', {
        type: 'button', title: file.path,
        onClick: () => setZoom({ path: file.path }),
        style: {
          display: 'block', width: '100%', padding: 0, border: 'none',
          background: 'transparent', cursor: 'zoom-in', borderRadius: 8, overflow: 'hidden',
        },
      }, h('img', {
        src: API + '/image?path=' + encodeURIComponent(file.path),
        alt: file.name || '图片',
        loading: 'lazy', decoding: 'async',
        style: {
          display: 'block', width: '100%', height: 200, objectFit: 'contain',
          background: 'var(--dsw-alias-bg-layer-1)',
        },
      })),
      h('div', {
        title: subTip,
        style: {
          minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          fontFamily: mono, fontSize: 11.5, color: c.text,
        },
      }, file.name || 'image'),
      h('div', {
        title: facts,
        style: {
          fontSize: 10.5, color: c.text2, whiteSpace: 'nowrap',
          overflow: 'hidden', textOverflow: 'ellipsis',
        },
      }, facts),
      h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
        cardAction('查看', () => setZoom({ path: file.path })),
        setMetaDetail ? cardAction(en ? 'Details' : '详情', () => setMetaDetail(Object.assign({
          kind: meta.mode === 'upscale' ? 'upscale' : 'image',
          name: meta.name || file.name,
          file: file.name,
          path: file.path,
          bytes: file.bytes,
          savedAt: file.at,
        }, meta))) : null,
        cardAction('文件夹', () => run(async () => {
          await call('POST', '/reveal', { path: file.path })
        })),
        cardAction('删除', () => setPendingImageDelete([file.path]), true)))
    }
    return h('section', {
      style: {
        border: '1px solid ' + c.borderStrong, borderRadius: 12, background: c.layer1,
        boxShadow: '0 1px 3px rgba(0,0,0,0.07)', padding: 16,
      },
    },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 } },
      h('div', { style: { fontSize: 13, fontWeight: 600, color: c.text } },
        '图片库（' + imagePageInfo.total + '）'),
      h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginLeft: 'auto' } },
        returnOrigin && returnOrigin.fromTab !== 'images' ? h('button', {
          type: 'button',
          className: 'tw-file-btn tw-lib-back',
          onClick: () => returnFromLibrary && returnFromLibrary(),
        }, '← 返回' + returnOrigin.label) : null,
        h('button', {
          type: 'button', disabled: !imageDir,
          onClick: () => run(async () => {
            if (!imageDir) throw new Error('图片文件夹还没有创建')
            await call('POST', '/reveal', { path: imageDir })
          }),
          style: {
            padding: '5px 12px', borderRadius: 8, fontSize: 12,
            cursor: imageDir ? 'pointer' : 'default', opacity: imageDir ? 1 : 0.55,
            border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
          },
        }, '打开文件夹'))),
    h('div', { style: { fontSize: 11.5, color: c.text2, marginBottom: 10, fontFamily: mono, wordBreak: 'break-all' } },
      imageDir ? '输出到 tela 安装文件夹下的 output\\image' : ''),
    h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 } },
      h('label', {
        title: '全选本页',
        style: {
          display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12,
          color: c.text2, whiteSpace: 'nowrap', cursor: images.length ? 'pointer' : 'default',
        },
      }, h('input', {
        type: 'checkbox',
        checked: images.length > 0 && imagePageSelected === images.length,
        disabled: !images.length,
        onChange: (event) => {
          if (!event.target.checked) { setImageSelected({}); return }
          const next = {}
          for (const row of images) next[row.path] = true
          setImageSelected(next)
        },
        style: { margin: 0, cursor: images.length ? 'pointer' : 'default' },
      }), '全选本页'),
      h('button', {
        type: 'button', disabled: imagePageSelected === 0,
        onClick: () => setPendingImageDelete(
          images.filter((row) => imageSelected[row.path]).map((row) => row.path),
        ),
        style: {
          padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap',
          cursor: imagePageSelected === 0 ? 'default' : 'pointer',
          opacity: imagePageSelected === 0 ? 0.55 : 1,
          border: '1px solid ' + c.error, background: 'transparent', color: c.error,
        },
      }, '删除本页选中'),
      h('button', {
        type: 'button', disabled: imagePageSelected === 0,
        onClick: () => setImageSelected({}),
        style: {
          padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap',
          cursor: imagePageSelected === 0 ? 'default' : 'pointer',
          opacity: imagePageSelected === 0 ? 0.55 : 1,
          border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
        },
      }, '取消选中'),
      h('div', { style: { marginLeft: 6, fontSize: 11.5, color: c.text2, whiteSpace: 'nowrap' } },
        '本页选中 ' + imagePageSelected + ' 条')),
    imageClips === null
      ? h('div', {
          className: 'tw-skel-grid',
          role: 'status',
          'aria-busy': 'true',
          'aria-label': '读取中…',
        }, h('span', { className: 'tw-sr-only' }, '读取中…'), [0, 1, 2, 3, 4, 5, 6, 7].map((i) => h('div', {
          key: 'img-skel-' + i,
          className: 'tw-skel-card',
          'aria-hidden': 'true',
        },
        h('div', { className: 'tw-skel', style: { height: 200, width: '100%' } }),
        h('div', { className: 'tw-skel', style: { height: 14, width: '68%' } }),
        h('div', { className: 'tw-skel', style: { height: 12, width: '48%' } }))))
      : images.length
        ? h('div', null,
          h('div', {
            style: {
              display: 'grid', gap: 12,
              gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
            },
          }, images.map(imageCard)),
          imagePager)
        : h('div', { style: { fontSize: 12, color: c.text2 } }, '图片库是空的。'))
  }

  return { imageView, imageLibraryView }
}
