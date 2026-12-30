// Super-resolution (RelayVSR / SeedVR2) tab for videos and images.
// Supports both Tela v0.6.1 standalone HTTP upscaling (no engine restart) and
// legacy exclusive CLI (`tela render`) execution, plus per-job version, scale,
// and structured modifier selection.
import React from 'react'
import { h } from '../i18n/runtime.js'
import { API, c, mono, pathName, call } from '../api.js'
import { button, bar } from '../components/primitives.js'

const { useState, useEffect, useRef } = React

function UpscaleTabView(ctx) {
  const {
    engine, flash, loadAllImagesForUpscale, modelPages, run, setPlaying, setUpscaleExtra,
    setUpscaleLibraryImages, setUpscaleSel, setUpscaleSourceKind, setZoom, state, upscaleExtra,
    upscaleLibraryImages, upscaleSel, upscaleSourceKind,
  } = ctx

  const [versions, setVersions] = useState([])
  const [selectedModelId, setSelectedModelId] = useState('')
  const [execMode, setExecMode] = useState('auto')
  const [scaleInput, setScaleInput] = useState('')
  const [quant, setQuant] = useState('auto')
  const [detail, setDetail] = useState('')
  const [interval, setIntervalVal] = useState('')
  const [colorFix, setColorFix] = useState('')
  const [batch, setBatch] = useState('')
  const [overlap, setOverlap] = useState('')
  const [tile, setTile] = useState('')
  const [tileOverlap, setTileOverlap] = useState('')
  const [noise, setNoise] = useState('')
  const [seed, setSeed] = useState('')
  const reqSeqRef = useRef(0)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    const seq = ++reqSeqRef.current
    call('GET', '/upscalers').then((res) => {
      if (!mountedRef.current || seq !== reqSeqRef.current) return
      const list = Array.isArray(res && res.versions) ? res.versions : []
      setVersions(list)
      setSelectedModelId((prev) => {
        if (prev && list.some((v) => v.id === prev)) return prev
        const active = list.find((v) => v.active) || list[0]
        return active ? active.id : ''
      })
    }).catch(() => undefined)
    return () => { mountedRef.current = false }
  }, [
    modelPages && modelPages.upscale && modelPages.upscale.activeVersionId,
    modelPages && modelPages.upscale && modelPages.upscale.summary && modelPages.upscale.summary.fingerprint,
    modelPages && modelPages.upscale && Array.isArray(modelPages.upscale.versions) ? modelPages.upscale.versions.map((v) => v.id + ':' + v.name).join('|') : '',
  ])

  const selectedVersion = versions.find((v) => v.id === selectedModelId) || versions[0] || null
  const upscaleModelPage = modelPages && modelPages.upscale
  const upscaleSummary = upscaleModelPage && upscaleModelPage.summary
  const upscaleVersionName = (selectedVersion && selectedVersion.name) || (upscaleSummary ? upscaleSummary.versionName : '')
  const upscaleModelField = upscaleSummary && Array.isArray(upscaleSummary.fields)
    ? upscaleSummary.fields.find((field) => field && field.role === 'upscaler')
    : null
  const upscaleModelFile = String(
    (upscaleModelField && (upscaleModelField.title || upscaleModelField.value)) || '',
  )
  const activeFamily = (selectedVersion && selectedVersion.family)
    || ((upscaleSummary && upscaleSummary.kind === 'seedvr2') || /seedvr/i.test(upscaleModelFile) ? 'seedvr2' : 'relayvsr')
  const upscaleIsSeedvr = activeFamily === 'seedvr2'
  const upscaleIsRelay = activeFamily === 'relayvsr'
  const relayFixedFactor = upscaleIsRelay
    ? ((selectedVersion && (selectedVersion.ditFactor || selectedVersion.vaeFactor || selectedVersion.defaultScale)) || 2)
    : 0
  const effectiveScale = upscaleIsRelay
    ? String(relayFixedFactor)
    : (scaleInput !== '' ? scaleInput : String((selectedVersion && selectedVersion.defaultScale) || 2))
  const preQuantInt8 = Boolean(selectedVersion && selectedVersion.isPreQuantInt8)

  const upscaleRuns = () => (state && Array.isArray(state.upscales) ? state.upscales : [])
  const upscaleMediaName = /\.(?:mp4|mov|webm|mkv|avi|m4v|wmv|flv|ts|png|jpe?g|webp)$/i
  const isUpscaleImageName = (value) => /\.(?:png|jpe?g|webp)$/i.test(String(value || ''))
  const isUpscaleVideoName = (value) => /\.(?:mp4|mov|webm|mkv|avi|m4v|wmv|flv|ts)$/i.test(String(value || ''))
  const upscaleVideoFiles = () => {
    const base = state && Array.isArray(state.outputs) ? state.outputs : []
    const rows = base.map((row) => ({ path: row.path, name: row.name, probe: row.probe, kind: 'video' }))
    for (const extra of upscaleExtra) {
      if (!isUpscaleVideoName(extra.path)) continue
      if (!rows.some((row) => row.path === extra.path)) rows.unshift(Object.assign({}, extra, { kind: 'video' }))
    }
    return rows
  }
  const upscaleImageFiles = () => {
    const base = Array.isArray(upscaleLibraryImages) ? upscaleLibraryImages : []
    const rows = base.map((row) => ({
      path: row.path, name: row.name, bytes: row.bytes, at: row.at,
      meta: row.meta || null, probe: null, kind: 'image',
    }))
    for (const extra of upscaleExtra) {
      if (!isUpscaleImageName(extra.path)) continue
      if (!rows.some((row) => row.path === extra.path)) rows.unshift(Object.assign({}, extra, { kind: 'image' }))
    }
    return rows
  }
  const pickedSources = () => upscaleVideoFiles().concat(upscaleImageFiles())
    .filter((row) => upscaleSel[row.path])
    .map((row) => row.path)

  const buildModifiersPayload = () => {
    const mods = {}
    if (quant && quant !== 'auto') mods.quant = quant
    if (seed.trim() !== '') mods.seed = seed.trim()
    if (upscaleIsRelay) {
      if (detail.trim() !== '') mods.detail = detail.trim()
      if (interval.trim() !== '') mods.interval = interval.trim()
    } else if (upscaleIsSeedvr) {
      if (colorFix) mods.colorFix = colorFix
      if (batch.trim() !== '') mods.batch = batch.trim()
      if (overlap.trim() !== '') mods.overlap = overlap.trim()
      if (tile.trim() !== '') mods.tile = tile.trim()
      if (tileOverlap.trim() !== '') mods.tileOverlap = tileOverlap.trim()
      if (noise.trim() !== '') mods.noise = noise.trim()
    }
    return mods
  }

  const submitUpscale = (sources) => run(async () => {
    if (!sources.length) throw new Error('先选择要超分的文件')
    const out = await call('POST', '/upscale', {
      sources,
      modelId: selectedModelId || undefined,
      scale: effectiveScale ? Number(effectiveScale) : undefined,
      modifiers: buildModifiersPayload(),
      mode: execMode,
    })
    flash('已加入超分队列：' + (out.queued || sources.length) + ' 个', c.ok)
    setUpscaleSel({})
    setUpscaleExtra([])
  })

  const addUpscaleFiles = (rawFiles) => {
    const files = Array.from(rawFiles || [])
      .filter((file) => upscaleMediaName.test(file.name || ''))
    if (!files.length) { flash('只能添加视频或图片文件', c.warn); return }
    run(async () => {
      const added = []
      for (const file of files) {
        const fallbackType = isUpscaleImageName(file.name)
          ? (/\.png$/i.test(file.name) ? 'image/png'
            : (/\.webp$/i.test(file.name) ? 'image/webp' : 'image/jpeg'))
          : 'video/mp4'
        const res = await fetch(API + '/upload?name=' + encodeURIComponent(file.name), {
          method: 'POST',
          headers: { 'Content-Type': file.type || fallbackType },
          body: file,
        })
        const payload = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(payload.error || ('上传失败 HTTP ' + res.status))
        const uploadedPath = payload.path
        added.push({
          path: uploadedPath,
          name: pathName(uploadedPath),
          bytes: payload.bytes,
          probe: payload.probe || null,
          at: Date.now(),
          kind: isUpscaleImageName(uploadedPath) ? 'image' : 'video',
        })
      }
      setUpscaleExtra((prev) => prev.concat(added))
      if (added[0] && added[0].kind) setUpscaleSourceKind(added[0].kind)
      setUpscaleSel((prev) => {
        const next = Object.assign({}, prev)
        for (const row of added) next[row.path] = true
        return next
      })
      flash('已加入 ' + added.length + ' 个文件')
    })
  }

  const dropUpscale = (event) => {
    event.preventDefault()
    event.stopPropagation()
    addUpscaleFiles(event.dataTransfer && event.dataTransfer.files)
  }

  const SECONDS_PER_FRAME = 0.12
  const estimate = (file) => {
    if (upscaleIsSeedvr) return 0
    const probe = file.probe || {}
    const frames = probe.frames || (probe.duration && probe.fps ? Math.round(probe.duration * probe.fps) : 0)
    if (!frames) return 0
    return Math.round(frames * SECONDS_PER_FRAME)
  }
  const pace = (seconds) => seconds >= 90
    ? '约 ' + Math.round(seconds / 60) + ' 分钟'
    : '约 ' + Math.max(1, Math.round(seconds)) + ' 秒'

  const engineRunning = engine.status === 'ready' || engine.status === 'starting'
  const effectiveMode = execMode === 'auto' ? (engineRunning ? 'http' : 'cli') : execMode
  const blockedByEngine = effectiveMode === 'cli' && engineRunning
  const blockedNoEngine = effectiveMode === 'http' && !engineRunning
  const canStart = !blockedByEngine && !blockedNoEngine

  const videos = upscaleVideoFiles()
  const images = upscaleImageFiles()
  const sourceIsImage = upscaleSourceKind === 'image'
  const files = sourceIsImage ? images : videos
  const picked = pickedSources()
  const runs = upscaleRuns().slice().sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
  const hasFinishedRuns = runs.some((row) => row.status === 'done' || row.status === 'failed')
  const videoSelected = videos.filter((file) => upscaleSel[file.path]).length
  const imageSelected = images.filter((file) => upscaleSel[file.path]).length
  const chosenVideos = videos.filter((file) => upscaleSel[file.path])
  const chosenImages = images.filter((file) => upscaleSel[file.path])
  const chosenCount = chosenVideos.length + chosenImages.length
  const totalSeconds = chosenVideos.reduce((sum, file) => sum + estimate(file), 0)
  const chosenParts = []
  if (chosenVideos.length) chosenParts.push('视频 ' + chosenVideos.length + ' 个')
  if (chosenImages.length) chosenParts.push('图片 ' + chosenImages.length + ' 张')
  const refreshImages = () => run(async () => {
    setUpscaleLibraryImages(await loadAllImagesForUpscale())
    flash('已刷新图片库', c.ok)
  })
  const startNow = () => submitUpscale(picked)
  const stopOnly = () => run(async () => {
    await call('POST', '/engine/stop')
    flash('引擎已停止，现在可以开始超分', c.ok)
  })
  const clearFinished = () => run(async () => {
    await call('POST', '/upscale/clear')
    flash('已清理已结束任务', c.ok)
  })
  const toggle = (file) => setUpscaleSel((prev) => {
    const next = Object.assign({}, prev)
    if (next[file]) delete next[file]
    else next[file] = true
    return next
  })

  const sourceKindButton = (kind, label, count) => {
    const active = upscaleSourceKind === kind
    return h('button', {
      type: 'button',
      onClick: () => setUpscaleSourceKind(kind),
      style: {
        padding: '4px 10px', borderRadius: 7, fontSize: 11.5, cursor: 'pointer',
        border: '1px solid ' + (active ? c.brand : 'transparent'),
        background: active ? 'color-mix(in srgb, ' + c.brand + ' 16%, transparent)' : 'transparent',
        color: active ? c.text : c.text2,
        fontWeight: active ? 600 : 400,
        whiteSpace: 'nowrap',
      },
    }, label + (count ? ' (' + count + ')' : ''))
  }

  const imageSourceTile = (file) => {
    const checked = Boolean(upscaleSel[file.path])
    const dims = file.meta && file.meta.width && file.meta.height
      ? file.meta.width + '×' + file.meta.height
      : ''
    const url = API + '/image?path=' + encodeURIComponent(file.path)
    return h('div', {
      key: file.path,
      onClick: () => toggle(file.path),
      style: {
        display: 'grid', gap: 6, padding: 8, borderRadius: 10, cursor: 'pointer',
        border: '1px solid ' + (checked ? c.brand : c.border),
        background: checked ? 'color-mix(in srgb, ' + c.brand + ' 10%, transparent)' : c.layer2,
      },
    },
    h('div', {
      style: {
        position: 'relative', borderRadius: 7, overflow: 'hidden',
        aspectRatio: '1 / 1', background: c.layer,
      },
    },
    h('img', {
      src: url, alt: file.name, loading: 'lazy',
      style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
    }),
    h('span', {
      style: {
        position: 'absolute', top: 6, left: 6, width: 18, height: 18,
        borderRadius: 5, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        background: checked ? c.brand : 'rgba(0,0,0,0.55)',
        border: '1px solid ' + (checked ? c.brand : 'rgba(255,255,255,0.45)'),
        color: '#fff', fontSize: 12, fontWeight: 700,
      },
    }, checked ? '✓' : '')),
    h('div', { style: { fontSize: 11.5, color: c.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: file.name }, file.name),
    h('div', { style: { fontSize: 10.5, color: c.text2, fontFamily: mono } }, dims || '图片'))
  }

  const videoSourceRow = (file) => {
    const checked = Boolean(upscaleSel[file.path])
    const probe = file.probe || {}
    const meta = [
      probe.width && probe.height ? probe.width + '×' + probe.height : '',
      probe.duration ? Number(probe.duration).toFixed(1) + 's' : '',
      probe.fps ? Math.round(probe.fps) + 'fps' : '',
    ].filter(Boolean).join(' · ')
    return h('div', {
      key: file.path,
      onClick: () => toggle(file.path),
      className: 'tw-row',
      style: {
        display: 'flex', gap: 10, alignItems: 'center', padding: '7px 8px',
        borderRadius: 8, cursor: 'pointer',
        border: '1px solid ' + (checked ? c.brand : 'transparent'),
      },
    },
    h('input', {
      type: 'checkbox', checked, onChange: () => undefined,
      style: { accentColor: c.brand, cursor: 'pointer' },
    }),
    h('div', { style: { flex: '1 1 auto', minWidth: 0 } },
      h('div', { style: { fontSize: 12, color: c.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: file.name }, file.name),
      meta ? h('div', { style: { fontSize: 10.5, color: c.text2, fontFamily: mono } }, meta) : null),
    h('button', {
      type: 'button',
      className: 'tw-btn tw-soft',
      onClick: (event) => {
        event.stopPropagation()
        setPlaying({
          name: file.name,
          url: API + '/clip?path=' + encodeURIComponent(file.path),
          saved: true,
          path: file.path,
        })
      },
      style: {
        flex: '0 0 auto', padding: '4px 10px', borderRadius: 8, fontSize: 11.5,
        cursor: 'pointer', color: c.text,
      },
    }, '▶ 播放'))
  }

  const miniField = (label, node) => h('label', { style: { display: 'grid', gap: 4, minWidth: 0 } },
    h('span', { style: { fontSize: 11, color: c.text2 } }, label),
    node)

  return h('div', { style: { display: 'grid', gap: 12 } },
    h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 10 } },
      h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' } },
        h('div', { style: { fontSize: 13, fontWeight: 600 } }, '超分（把已有视频或图片放大）'),
        h('div', { style: { fontSize: 11.5, color: c.text2, display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
          h('span', null, '当前版本'),
          upscaleVersionName ? h('span', null, upscaleVersionName) : null,
          h('span', null, '·'),
          h('span', null, effectiveMode === 'http' ? 'HTTP（不中断引擎）' : 'CLI（独占显存）'))),
      h('div', { className: 'tw-grid-2', style: { gap: 10 } },
        miniField('超分版本', h('select', {
          className: 'tw-select',
          value: selectedModelId,
          onChange: (event) => {
            setSelectedModelId(event.target.value)
            setScaleInput('')
          },
        }, versions.length
          ? versions.map((v) => {
              const famTag = v.family === 'relayvsr'
                ? 'RelayVSR x' + (v.ditFactor || v.defaultScale)
                : (v.family === 'seedvr2' ? 'SeedVR2' : '自定义超分')
              return h('option', { key: v.id, value: v.id },
                v.name + (v.active ? ' · ' + '当前使用' : '') + ' · ' + famTag)
            })
          : [h('option', { key: 'none', value: '' }, upscaleVersionName || '未配置超分版本')])),
        miniField('执行模式', h('select', {
          className: 'tw-select',
          value: execMode,
          onChange: (event) => setExecMode(event.target.value),
        },
        h('option', { value: 'auto' }, '自动（引擎运行时走 HTTP，否则 CLI）'),
        h('option', { value: 'http' }, 'HTTP（不停止引擎）'),
        h('option', { value: 'cli' }, 'CLI（独占显存）'))),
        miniField(upscaleIsRelay ? '放大倍率（与权重一致）' : '放大倍率（0..8）',
          upscaleIsRelay
            ? h('input', {
                className: 'tw-input',
                value: 'x' + relayFixedFactor,
                disabled: true,
                readOnly: true,
              })
            : h('input', {
                className: 'tw-input',
                type: 'number',
                step: '0.5',
                min: '0.5',
                max: '8',
                value: effectiveScale,
                onChange: (event) => setScaleInput(event.target.value),
              })),
        miniField('量化（:quant）', h('select', {
          className: 'tw-select',
          value: quant,
          onChange: (event) => setQuant(event.target.value),
        },
        h('option', { value: 'auto' }, 'auto（默认）'),
        h('option', { value: 'int8' }, 'int8'),
        h('option', { value: 'bf16', disabled: preQuantInt8 }, preQuantInt8 ? 'bf16（INT8 权重不支持）' : 'bf16'),
        h('option', { value: 'fp16', disabled: preQuantInt8 }, preQuantInt8 ? 'fp16（INT8 权重不支持）' : 'fp16')))),
      h('details', { style: { fontSize: 11.5, color: c.text2 } },
        h('summary', { style: { cursor: 'pointer', color: c.text, userSelect: 'none' } }, '高级修饰符（可选）'),
        h('div', { className: 'tw-grid-2', style: { gap: 10, marginTop: 8 } },
          upscaleIsRelay
            ? h(React.Fragment, null,
                miniField('细节强度 detail（0..1）', h('input', {
                  className: 'tw-input', placeholder: '默认 1.0', value: detail,
                  onChange: (event) => setDetail(event.target.value),
                })),
                miniField('关键帧间隔 interval（>=1）', h('input', {
                  className: 'tw-input', placeholder: '默认 15', value: interval,
                  onChange: (event) => setIntervalVal(event.target.value),
                })))
            : h(React.Fragment, null,
                miniField('色彩修正 color-fix', h('select', {
                  className: 'tw-select', value: colorFix,
                  onChange: (event) => setColorFix(event.target.value),
                },
                h('option', { value: '' }, '默认（lab）'),
                h('option', { value: 'lab' }, 'lab'),
                h('option', { value: 'wavelet' }, 'wavelet'),
                h('option', { value: 'adain' }, 'adain'),
                h('option', { value: 'off' }, 'off'))),
                miniField('批大小 batch（0 或 4n+1）', h('input', {
                  className: 'tw-input', placeholder: '默认 0（自动）', value: batch,
                  onChange: (event) => setBatch(event.target.value),
                })),
                miniField('时间重叠 overlap（>=0）', h('input', {
                  className: 'tw-input', placeholder: '默认 2', value: overlap,
                  onChange: (event) => setOverlap(event.target.value),
                })),
                miniField('分块 tile（0 或 16 倍数>=64）', h('input', {
                  className: 'tw-input', placeholder: '默认 0（自动）', value: tile,
                  onChange: (event) => setTile(event.target.value),
                })),
                miniField('分块重叠 tile-overlap（8 倍数）', h('input', {
                  className: 'tw-input', placeholder: '默认 64', value: tileOverlap,
                  onChange: (event) => setTileOverlap(event.target.value),
                })),
                miniField('噪声强度 noise（0..2）', h('input', {
                  className: 'tw-input', placeholder: '默认 1.0', value: noise,
                  onChange: (event) => setNoise(event.target.value),
                }))),
          miniField('种子 seed（可选非负整数）', h('input', {
            className: 'tw-input', placeholder: '留空随机', value: seed,
            onChange: (event) => setSeed(event.target.value),
          })))),
      blockedByEngine
        ? h('div', {
            style: {
              display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap',
              padding: '8px 10px', borderRadius: 9,
              background: 'color-mix(in srgb, ' + c.warn + ' 12%, transparent)',
              border: '1px solid color-mix(in srgb, ' + c.warn + ' 35%, transparent)',
            },
          },
          h('span', { style: { fontSize: 12, color: c.warn } },
            'CLI 独占模式需要先关闭生成模型（或改用 HTTP 模式不中断引擎）'),
          h('div', { style: { flex: 1 } }),
          button('停止引擎', stopOnly, { primary: true }))
        : (effectiveMode === 'http' && engineRunning
            ? h('div', {
                style: {
                  fontSize: 11.5, color: c.brand, padding: '6px 10px', borderRadius: 8,
                  background: 'color-mix(in srgb, ' + c.brand + ' 10%, transparent)',
                  border: '1px solid color-mix(in srgb, ' + c.brand + ' 28%, transparent)',
                },
              }, 'HTTP 模式：运行中引擎可直接超分（完成后自动释放 DiT 显存），无需停机')
            : (blockedNoEngine
                ? h('div', {
                    style: {
                      fontSize: 11.5, color: c.warn, padding: '6px 10px', borderRadius: 8,
                      background: 'color-mix(in srgb, ' + c.warn + ' 10%, transparent)',
                      border: '1px solid color-mix(in srgb, ' + c.warn + ' 28%, transparent)',
                    },
                  }, '当前没有运行中的引擎，请先启动引擎或切换为 CLI 独占模式')
                : null)),
      h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' } },
        button(blockedByEngine ? '开始超分（先停引擎）' : '开始超分', startNow, { primary: true, disabled: !canStart || !chosenCount }),
        h('span', { style: { fontSize: 11.5, color: c.text2 } },
          chosenCount
            ? '已选 ' + chosenParts.join('、') + '，按顺序处理'
              + (totalSeconds ? ' · 视频预计 ' + pace(totalSeconds) : '')
            : '先在下面选择或拖入视频或图片'))),
    h('section', {
      className: 'tw-card',
      style: { padding: 12, display: 'grid', gap: 8 },
      onDragOver: (event) => event.preventDefault(),
      onDrop: dropUpscale,
    },
    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
        h('div', { style: { fontSize: 12.5, fontWeight: 600 } }, '源文件'),
        h('div', {
          style: {
            display: 'inline-flex', gap: 2, padding: 2, borderRadius: 8,
            border: '1px solid ' + c.border, background: c.layer2,
          },
        },
        sourceKindButton('video', '视频', videoSelected),
        sourceKindButton('image', '图片', imageSelected))),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
        sourceIsImage
          ? h('button', {
              type: 'button', className: 'tw-btn tw-ghost', onClick: refreshImages,
              style: { padding: '4px 10px', borderRadius: 8, fontSize: 11.5, cursor: 'pointer', color: c.text },
            }, '刷新图片')
          : null,
        h('label', {
          title: '选择视频或图片文件',
          style: {
            padding: '4px 10px', borderRadius: 8, fontSize: 11.5, cursor: 'pointer',
            border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
            whiteSpace: 'nowrap',
          },
        }, '添加文件',
        h('input', {
          type: 'file', multiple: true,
          accept: 'image/png,image/jpeg,image/webp,video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v,.png,.jpg,.jpeg,.webp',
          style: { display: 'none' },
          onChange: (event) => {
            const list = Array.from(event.target.files || [])
            event.target.value = ''
            addUpscaleFiles(list)
          },
        })),
        h('div', { style: { fontSize: 11, color: c.text2 } }, '或拖入'))),
    h('div', {
      style: {
        display: 'grid', gap: 4,
        maxHeight: sourceIsImage ? 380 : 260,
        overflowY: 'auto',
      },
    },
    files.length
      ? sourceIsImage
        ? h('div', {
            style: {
              display: 'grid', gap: 10,
              gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))',
              alignContent: 'start',
            },
          }, files.map(imageSourceTile))
        : files.map(videoSourceRow)
      : h('div', { style: { fontSize: 12, color: c.text2 } },
        sourceIsImage && upscaleLibraryImages === null
          ? '读取中…'
          : (sourceIsImage ? '图片库是空的，先出图或拖入图片' : '视频库是空的，先出片或拖入文件'))),
    h('div', {
      onDragOver: (event) => event.preventDefault(),
      onDrop: dropUpscale,
      style: {
        padding: '14px 10px', borderRadius: 10, textAlign: 'center',
        border: '1px dashed ' + c.borderStrong, fontSize: 12, color: c.text2,
      },
    }, '把视频或图片拖到这里加入列表')),
    runs.length
      ? h('section', { className: 'tw-card', style: { padding: 12, display: 'grid', gap: 6 } },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 2 } },
            h('div', { style: { fontSize: 12.5, fontWeight: 600 } }, '超分任务'),
            hasFinishedRuns
              ? h('button', {
                  type: 'button', className: 'tw-btn tw-ghost', onClick: clearFinished,
                  style: { padding: '3px 10px', borderRadius: 8, fontSize: 11, cursor: 'pointer', color: c.text2 },
                }, '清理已完成')
              : null),
          runs.map((runRow) => {
            const rowIsImage = runRow.kind === 'image'
              || (runRow.kind !== 'video' && isUpscaleImageName(runRow.output || runRow.source))
            const rowDir = rowIsImage ? (state && state.imageDir) : (state && state.videoDir)
            const outputPath = runRow.path || ((rowDir || '') + '\\' + (runRow.output || ''))
            const modeBadge = runRow.executionMode === 'http' ? 'HTTP' : 'CLI'
            return h('div', {
              key: runRow.id,
              className: 'tw-row',
              style: { display: 'grid', gap: 4, padding: '7px 8px', borderRadius: 8 },
            },
            h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', fontSize: 12 } },
              h('span', { style: { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                runRow.source + (runRow.output ? ' → ' + runRow.output : '')),
              h('span', {
                style: {
                  fontSize: 10, padding: '1px 6px', borderRadius: 6,
                  border: '1px solid ' + c.border, color: c.text2, fontFamily: mono,
                },
              }, modeBadge),
              h('span', {
                style: {
                  color: runRow.status === 'failed' ? c.error : (runRow.status === 'done' ? c.ok : c.brand),
                  fontSize: 11.5, whiteSpace: 'nowrap',
                },
              }, runRow.status === 'done'
                ? '完成'
                : (runRow.status === 'failed'
                  ? '失败'
                  : (runRow.status === 'queued'
                    ? '排队中'
                    : (runRow.status === 'orphan' ? '遗留进程' : '超分中'))))),
            h('div', { style: { display: 'flex', gap: 10, alignItems: 'center' } },
              h('div', { style: { flex: '1 1 auto', minWidth: 60 } },
                (runRow.status === 'running' || runRow.status === 'orphan') && !runRow.progress
                  ? h('div', { className: 'tw-indet', style: { height: 5 } })
                  : bar(runRow.progress, runRow.status === 'failed' ? c.error : (runRow.status === 'done' ? c.ok : c.brand))),
              h('span', { style: { fontSize: 10.5, color: c.text2, fontFamily: mono, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } },
                runRow.status === 'queued'
                  ? '等待'
                  : (runRow.progress ? Math.round(runRow.progress) + '% · ' : '') + runRow.elapsed + '秒')),
            runRow.stage ? h('div', {
              style: { fontSize: 10.5, color: c.text2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: 0.85 },
              title: runRow.stage,
            }, runRow.stage) : null,
            runRow.error ? h('div', {
              style: { fontSize: 10.5, color: c.error, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
              title: runRow.error,
            }, runRow.error) : null,
            runRow.status === 'done' ? h('div', { style: { display: 'flex', gap: 6, marginTop: 2 } },
              rowIsImage
                ? h('button', {
                    type: 'button', className: 'tw-btn tw-soft',
                    onClick: () => setZoom({ path: outputPath }),
                    style: { padding: '3px 10px', borderRadius: 8, fontSize: 11, cursor: 'pointer', color: c.text },
                  }, '查看')
                : h('button', {
                    type: 'button', className: 'tw-btn tw-soft',
                    onClick: () => setPlaying({
                      name: runRow.output,
                      url: API + '/clip?path=' + encodeURIComponent(outputPath),
                      saved: true,
                      path: outputPath,
                    }),
                    style: { padding: '3px 10px', borderRadius: 8, fontSize: 11, cursor: 'pointer', color: c.text },
                  }, '播放'),
              h('button', {
                type: 'button', className: 'tw-btn tw-soft',
                onClick: () => run(async () => {
                  await call('POST', '/reveal', { path: outputPath })
                }),
                style: { padding: '3px 10px', borderRadius: 8, fontSize: 11, cursor: 'pointer', color: c.text },
              }, '在文件夹中显示')) : null,
            (runRow.status === 'running' || runRow.status === 'queued') ? h('button', {
              type: 'button',
              className: 'tw-btn tw-soft',
              onClick: () => run(async () => {
                await call('POST', '/upscale/cancel', { id: runRow.id })
                flash('已取消', c.warn)
              }),
              style: { justifySelf: 'start', padding: '3px 10px', borderRadius: 8, fontSize: 11, color: c.error, cursor: 'pointer' },
            }, '取消') : null)}))
      : null)
}

export function renderUpscaleTab(ctx) {
  return h(UpscaleTabView, ctx)
}
