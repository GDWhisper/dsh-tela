// Video output library tab: listing, multi-select merge/delete, playback, and continue-from-frame.
import React from 'react'
import { h, uiLang } from '../i18n/runtime.js'
import { API, c, mono, call, formatElapsed } from '../api.js'

// Clickable poster frame; falls back to a play glyph when ffmpeg cannot make one.
function LibraryThumb({ file, label, onPlay }) {
  const [failed, setFailed] = React.useState(false)
  return h('button', {
    type: 'button',
    className: 'tw-lib-thumb',
    title: label,
    'aria-label': label + ' ' + file.name,
    onClick: onPlay,
  },
  !failed
    ? h('img', {
        src: API + '/video-thumb?path=' + encodeURIComponent(file.path),
        alt: '',
        loading: 'lazy',
        decoding: 'async',
        draggable: false,
        onError: () => setFailed(true),
      })
    : h('span', { className: 'tw-lib-thumb-fallback', 'aria-hidden': 'true' }, '▶'))
}

export function renderLibraryTab(ctx) {
  const {
    askDelete, clips, continueFromFrame, engine, pageInfo, pageSelected, pager, run, selected,
    setMergeList, setMetaDetail, setPlaying, setSelected, state, toggleSelected, returnOrigin, returnFromLibrary,
  } = ctx
  const en = uiLang === 'en'
  const playFile = (file) => setPlaying({
    name: file.name,
    url: API + '/clip?path=' + encodeURIComponent(file.path),
    saved: true,
    path: file.path,
  })

  return h('section', {
        style: {
          border: '1px solid ' + c.borderStrong, borderRadius: 12, background: c.layer1,
          boxShadow: '0 1px 3px rgba(0,0,0,0.07)', padding: 16,
        },
      },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 } },
        h('div', { style: { fontSize: 13, fontWeight: 600, color: c.text } },
          '视频库（' + pageInfo.total + '）'),
        h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginLeft: 'auto' } },
          returnOrigin && returnOrigin.fromTab !== 'outputs' ? h('button', {
            type: 'button',
            className: 'tw-file-btn tw-lib-back',
            onClick: () => returnFromLibrary && returnFromLibrary(),
          }, '← 返回' + returnOrigin.label) : null,
          h('button', {
            type: 'button',
            onClick: () => run(async () => {
              await call('POST', '/reveal', { path: (state && state.videoDir) || engine.output })
            }),
            style: {
              padding: '5px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
              border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
            },
          }, '打开文件夹'))),
      h('div', { style: { fontSize: 11.5, color: c.text2, marginBottom: 10, fontFamily: mono, wordBreak: 'break-all' } },
        state && state.videoDir ? '输出到 tela 安装文件夹下的 output\\video' : ''),
      h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 } },
        h('button', {
          type: 'button', disabled: pageSelected < 2,
          onClick: () => setMergeList(clips.filter((row) => selected[row.path]).map((row) => row.path)),
          style: {
            padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap', flex: '0 0 auto',
            cursor: pageSelected < 2 ? 'default' : 'pointer',
            opacity: pageSelected < 2 ? 0.55 : 1,
            border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
          },
        }, '合并所选'),
        h('button', {
          type: 'button', disabled: pageSelected === 0,
          onClick: () => askDelete(Object.keys(selected)),
          style: {
            padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap', flex: '0 0 auto',
            cursor: pageSelected === 0 ? 'default' : 'pointer',
            opacity: pageSelected === 0 ? 0.55 : 1,
            border: '1px solid ' + c.error, background: 'transparent', color: c.error,
          },
        }, '删除本页选中'),
        h('button', {
          type: 'button', disabled: pageSelected === 0,
          onClick: () => setSelected({}),
          style: {
            padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap', flex: '0 0 auto',
            cursor: pageSelected ? 'pointer' : 'default',
            opacity: pageSelected ? 1 : 0.55,
            border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
          },
        }, '取消选中'),
        h('div', {
          style: { marginLeft: 4, fontSize: 11.5, color: c.text2, whiteSpace: 'nowrap', flex: '0 0 auto' },
        }, '本页选中 ' + pageSelected + ' 条')),
      clips === null
        ? h('div', {
            className: 'tw-skel-rows',
            role: 'status',
            'aria-busy': 'true',
            'aria-label': '读取中…',
          }, h('span', { className: 'tw-sr-only' }, '读取中…'), [0, 1, 2, 3, 4, 5].map((i) => h('div', {
            key: 'vid-skel-' + i,
            className: 'tw-skel tw-skel-row',
            'aria-hidden': 'true',
          })))
        : clips.length
          ? h('div', null,
            h('div', { className: 'tw-lib-table' },
              h('div', { className: 'tw-lib-head' },
              h('span', { className: 'tw-lib-check' },
                h('input', {
                  type: 'checkbox',
                  checked: clips.length > 0 && clips.every((row) => selected[row.path]),
                  onChange: (event) => {
                    if (!event.target.checked) { setSelected({}); return }
                    const next = {}
                    for (const row of clips) next[row.path] = true
                    setSelected(next)
                  },
                })),
              h('span', { className: 'tw-lib-thumb-head' }, en ? 'Preview' : '预览'),
              h('span', null, '文件名'),
              h('span', { className: 'tw-lib-stat' }, '时长'),
              h('span', { className: 'tw-lib-stat' }, en ? 'Elapsed' : '耗时'),
              h('span', { className: 'tw-lib-stat' }, '分辨率'),
              h('span', { className: 'tw-lib-stat' }, '种子'),
              h('span', { className: 'tw-lib-stat' }, '大小'),
              h('span', { className: 'tw-lib-stat' }, '保存时间'),
              h('span', { className: 'tw-lib-stat' }, '操作')),
              clips.map((file) => {
                const meta = file.meta || {}
                const elapsedText = meta.elapsedS !== undefined && meta.elapsedS !== null
                  ? formatElapsed(meta.elapsedS, uiLang) : ''
                const nameTip = [
                  file.path,
                  meta.model ? (en ? 'Model: ' : '模型：') + meta.model : '',
                  elapsedText ? (en ? 'Elapsed: ' : '耗时：') + elapsedText : '',
                  meta.promptHead ? meta.promptHead : '',
                ].filter(Boolean).join('\n')
                return h('div', {
                key: file.path,
                className: 'tw-lib-row',
              },
              h('span', { className: 'tw-lib-check' },
                h('input', {
                  type: 'checkbox',
                  checked: Boolean(selected[file.path]),
                  onChange: () => toggleSelected(file.path),
                })),
              h(LibraryThumb, {
                file,
                label: en ? 'Play' : '播放',
                onPlay: () => playFile(file),
              }),
              h('span', {
                title: nameTip,
                className: 'tw-lib-name',
                style: { fontFamily: mono },
              }, file.name),
              h('div', { className: 'tw-lib-stats' },
                h('span', { className: 'tw-lib-stat', style: { fontFamily: mono } },
                  file.probe && file.probe.duration ? file.probe.duration.toFixed(1) + 's' : '—'),
                h('span', {
                  title: elapsedText ? (en ? 'Generation time: ' : '生成耗时：') + elapsedText : (en ? 'No timing record' : '没有耗时记录'),
                  className: 'tw-lib-stat',
                  style: { fontFamily: mono, color: elapsedText ? c.text : c.text2 },
                }, elapsedText || '—'),
                h('span', { className: 'tw-lib-stat', style: { fontFamily: mono } },
                  file.probe && file.probe.width ? file.probe.width + '×' + file.probe.height : '—'),
                // Seed comes from the library index: it is what makes a clip
                // reproducible, so it belongs in the table.
                h('span', {
                  title: meta.seed ? '种子 ' + meta.seed : '没有种子记录',
                  className: 'tw-lib-stat', style: { fontFamily: mono },
                }, meta.seed ? meta.seed : '—'),
                h('span', { className: 'tw-lib-stat' },
                  (Math.round(file.bytes / 1024 / 102.4) / 10) + ' MB'),
                h('span', { className: 'tw-lib-stat', style: { fontSize: 11 } },
                  new Date(file.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }))),
              h('div', { className: 'tw-lib-actions' },
                h('button', {
                  type: 'button',
                  onClick: () => playFile(file),
                  style: {
                    padding: '6px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                    border: '1px solid ' + c.borderStrong, background: c.layer1, color: c.text,
                  },
                }, '播放'),
                setMetaDetail ? h('button', {
                  type: 'button',
                  onClick: () => setMetaDetail(Object.assign({
                    kind: meta.kind || 'video',
                    name: meta.name || file.name,
                    file: file.name,
                    path: file.path,
                    bytes: file.bytes,
                    savedAt: file.at,
                    size: file.probe && file.probe.width ? file.probe.width + 'x' + file.probe.height : (meta.size || ''),
                    seconds: file.probe && file.probe.duration ? file.probe.duration : meta.seconds,
                  }, meta)),
                  style: {
                    padding: '6px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                    border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
                    whiteSpace: 'nowrap',
                  },
                }, en ? 'Details' : '详情') : null,
                h('button', {
                  type: 'button',
                  onClick: () => run(async () => { await call('POST', '/reveal', { path: file.path }) }),
                  style: {
                    padding: '6px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                    border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
                    whiteSpace: 'nowrap',
                  },
                }, '在文件夹中打开'),
                h('button', {
                  type: 'button',
                  onClick: () => continueFromFrame(file.path, 'fl'),
                  title: '提取这条视频的最后一帧，在首尾帧功能新建一个镜头并填成首帧',
                  style: {
                    padding: '5px 8px', borderRadius: 8, fontSize: 11.5, cursor: 'pointer',
                    border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
                    whiteSpace: 'nowrap',
                  },
                }, '续首尾帧'),
                h('button', {
                  type: 'button',
                  onClick: () => continueFromFrame(file.path, 'ref'),
                  title: '提取这条视频的最后一帧，在参考图页新建一个镜头并填成参考图 1',
                  style: {
                    padding: '5px 8px', borderRadius: 8, fontSize: 11.5, cursor: 'pointer',
                    border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
                    whiteSpace: 'nowrap',
                  },
                }, '续参考图'),
                h('button', {
                  type: 'button',
                  className: 'tw-lib-del',
                  onClick: () => askDelete([file.path]),
                  style: {
                    padding: '6px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                    border: '1px solid ' + c.error, background: 'transparent', color: c.error,
                    whiteSpace: 'nowrap',
                  },
                }, '删除')))
              })),
            pager)
          : h('div', { style: { fontSize: 12, color: c.text2 } },
            '视频库是空的。任务跑完后在「素材队列」里点「保存」，文件会出现在这里。'))
}
