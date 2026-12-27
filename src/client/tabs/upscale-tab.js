// Super-resolution (RelayVSR / SeedVR2) tab for videos and images.
import { h } from '../i18n/runtime.js'
import { API, c, mono, pathName, call } from '../api.js'
import { button, field, bar } from '../components/primitives.js'

export function renderUpscaleTab(ctx) {
  const {
    engine, flash, loadAllImagesForUpscale, modelPages, run, setPlaying, setUpscaleExtra,
    setUpscaleLibraryImages, setUpscaleSel, setUpscaleSourceKind, setZoom, state, upscaleExtra,
    upscaleLibraryImages, upscaleSel, upscaleSourceKind,
  } = ctx

  // --- super-resolution tab -------------------------------------------------
  // Upscaling is a separate model, so it can only run with the engine stopped.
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
  const upscaleFiles = () => (upscaleSourceKind === 'image' ? upscaleImageFiles() : upscaleVideoFiles())
  const pickedSources = () => upscaleVideoFiles().concat(upscaleImageFiles())
    .filter((row) => upscaleSel[row.path])
    .map((row) => row.path)

  const submitUpscale = (sources) => run(async () => {
    if (!sources.length) throw new Error('先选择要超分的文件')
    const out = await call('POST', '/upscale', { sources })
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

  const upscaleView = () => {
    const upscaleModelPage = modelPages && modelPages.upscale
    const upscaleSummary = upscaleModelPage && upscaleModelPage.summary
    const upscaleVersionName = upscaleSummary ? upscaleSummary.versionName : ''
    const upscaleModelField = upscaleSummary && Array.isArray(upscaleSummary.fields)
      ? upscaleSummary.fields.find((field) => field && field.role === 'upscaler')
      : null
    const upscaleModelFile = String(
      (upscaleModelField && (upscaleModelField.title || upscaleModelField.value)) || '',
    )
    const upscaleIsSeedvr = Boolean(
      (upscaleSummary && upscaleSummary.kind === 'seedvr2') || /seedvr/i.test(upscaleModelFile),
    )
    // RelayVSR is a one-step keyframe pass plus a flash decoder, so 0.12s/frame
    // is only a rough guide for that family. SeedVR2 speed varies too much to
    // pretend we can estimate it here.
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
    const busy = engine.status === 'ready' || engine.status === 'starting'
    const videos = upscaleVideoFiles()
    const images = upscaleImageFiles()
    const sourceIsImage = upscaleSourceKind === 'image'
    const files = sourceIsImage ? images : videos
    const picked = pickedSources()
    const runs = upscaleRuns().slice().sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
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
    // Stop only. Starting the upscale is the user's next, separate action.
    const stopOnly = () => run(async () => {
      await call('POST', '/engine/stop')
      flash('引擎已停止，现在可以开始超分', c.ok)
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
          padding: '4px 10px', borderRadius: 6, fontSize: 11.5, cursor: 'pointer',
          border: '1px solid ' + (active ? c.brand : 'transparent'),
          background: active ? 'color-mix(in srgb, ' + c.brand + ' 15%, transparent)' : 'transparent',
          color: active ? c.brand : c.text2,
          whiteSpace: 'nowrap',
        },
      }, label + (count ? ' (' + count + ')' : ''))
    }
    const imageSourceModeLabel = (meta) => meta.mode === 'edit' ? '图生图'
      : (meta.mode === 'redraw' ? '重绘'
        : (meta.mode === 'text' ? '文生图'
          : (meta.mode === 'upscale' ? '超分' + (meta.scale ? ' ×' + meta.scale : '') : '')))
    const imageSourceTile = (file) => {
      const meta = file.meta || {}
      const isSelected = Boolean(upscaleSel[file.path])
      const facts = [
        meta.width && meta.height ? meta.width + '×' + meta.height : '分辨率未知',
        imageSourceModeLabel(meta),
        typeof file.bytes === 'number' && file.bytes
          ? (file.bytes / 1048576).toFixed(1) + ' MB'
          : null,
        file.at
          ? new Date(file.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
          : null,
      ].filter(Boolean).join(' · ')
      return h('div', {
        key: file.path,
        className: 'tw-row',
        style: {
          position: 'relative', display: 'grid', gap: 5, padding: 6, borderRadius: 10,
          border: '1px solid ' + (isSelected ? c.brand : c.border), background: c.layer2,
          minWidth: 0,
        },
      },
      h('label', {
        title: '选择这张图片',
        onClick: (event) => event.stopPropagation(),
        style: {
          position: 'absolute', top: 8, left: 8, zIndex: 2,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          padding: 3, borderRadius: 6, border: '1px solid rgba(255,255,255,0.32)',
          background: 'rgba(0,0,0,0.58)', cursor: 'pointer',
        },
      }, h('input', {
        type: 'checkbox',
        checked: isSelected,
        'aria-label': '选择图片',
        onChange: () => toggle(file.path),
        style: { width: 14, height: 14, margin: 0, cursor: 'pointer' },
      })),
      h('button', {
        type: 'button', title: file.path,
        onClick: () => setZoom({ path: file.path }),
        style: {
          display: 'block', width: '100%', aspectRatio: '1', padding: 0, border: 'none',
          background: 'transparent', cursor: 'zoom-in', borderRadius: 8, overflow: 'hidden',
        },
      }, h('img', {
        src: API + '/image?path=' + encodeURIComponent(file.path),
        alt: file.name || '图片',
        loading: 'lazy', decoding: 'async',
        style: {
          display: 'block', width: '100%', height: '100%', objectFit: 'cover',
          background: 'var(--dsw-alias-bg-layer-1)',
        },
      })),
      h('div', {
        title: file.path,
        style: {
          minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          fontSize: 11, color: c.text,
        },
      }, file.name),
      h('div', {
        title: facts,
        style: {
          minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          fontSize: 10.5, color: c.text2, fontFamily: mono,
        },
      }, facts))
    }
    const videoSourceRow = (file) => {
      const probe = file.probe || {}
      const meta = file.meta || {}
      const facts = [
        probe.width ? probe.width + '×' + probe.height : '分辨率未知',
        probe.duration ? probe.duration.toFixed(1) + ' 秒' : null,
        estimate(file) ? '预计 ' + pace(estimate(file)) : null,
        typeof file.bytes === 'number' && file.bytes
          ? (file.bytes / 1048576).toFixed(1) + ' MB'
          : null,
        file.at
          ? new Date(file.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
          : null,
      ].filter(Boolean).join(' · ')
      return h('label', {
        key: file.path,
        className: 'tw-row',
        style: {
          display: 'flex', gap: 10, alignItems: 'center', padding: '7px 8px',
          borderRadius: 8, cursor: 'pointer', fontSize: 12,
        },
      },
      h('input', {
        type: 'checkbox', checked: Boolean(upscaleSel[file.path]),
        onChange: () => toggle(file.path),
      }),
      h('div', { style: { flex: '1 1 auto', minWidth: 0, display: 'grid', gap: 2 } },
        h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 } },
          h('span', {
            style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            title: file.path,
          }, file.name),
          meta.scale
            ? h('span', {
                style: {
                  flex: '0 0 auto', fontSize: 10, padding: '0 6px', borderRadius: 999,
                  color: c.ok, background: 'color-mix(in srgb, ' + c.ok + ' 15%, transparent)',
                  border: '1px solid color-mix(in srgb, ' + c.ok + ' 35%, transparent)',
                },
              }, '已超分 ×' + meta.scale)
            : null),
        h('div', {
          style: { color: c.text2, fontFamily: mono, fontSize: 10.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
        }, facts)),
      h('button', {
        type: 'button', className: 'tw-btn tw-soft',
        onClick: (event) => {
          event.preventDefault()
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
    return h('div', { style: { display: 'grid', gap: 12 } },
      h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 10 } },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' } },
          h('div', { style: { fontSize: 13, fontWeight: 600 } }, '超分（把已有视频或图片放大）'),
          h('div', { style: { fontSize: 11.5, color: c.text2 } },
            '模型、VAE 和倍率由当前超分版本'
            + (upscaleVersionName ? '「' + upscaleVersionName + '」' : '')
            + '配置决定')),
        busy
          ? h('div', {
              style: {
                display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap',
                padding: '8px 10px', borderRadius: 9,
                background: 'color-mix(in srgb, ' + c.warn + ' 12%, transparent)',
                border: '1px solid color-mix(in srgb, ' + c.warn + ' 35%, transparent)',
              },
            },
            h('span', { style: { fontSize: 12, color: c.warn } },
              '超分需要先关闭生成模型（引擎正在运行，占着显存）'),
            h('div', { style: { flex: 1 } }),
            button('停止引擎', stopOnly, { primary: true }))
          : null,
        h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' } },
          button(busy ? '开始超分（先停引擎）' : '开始超分', startNow, { primary: true, disabled: busy || !chosenCount }),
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
            h('div', { style: { fontSize: 12.5, fontWeight: 600, marginBottom: 2 } }, '超分任务'),
            runs.map((runRow) => {
              const rowIsImage = runRow.kind === 'image'
                || (runRow.kind !== 'video' && isUpscaleImageName(runRow.output || runRow.source))
              const rowDir = rowIsImage ? (state && state.imageDir) : (state && state.videoDir)
              const outputPath = runRow.path || ((rowDir || '') + '\\' + (runRow.output || ''))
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
              // tela prints no percentage under a pipe, so a running job shows a
              // moving stripe plus elapsed time instead of a frozen 0% bar.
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
            runRow.status === 'running' ? h('button', {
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

  return upscaleView()
}
