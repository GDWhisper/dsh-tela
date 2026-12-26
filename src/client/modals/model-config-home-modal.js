// Model configuration overview modal: GPU profile, scan directories, and per-page version cards.
import React from 'react'
import { h, uiLang } from '../i18n/runtime.js'
import {
  c,
  mono,
  MODEL_PAGES,
  MODEL_VERSION_KINDS,
  MODEL_ROLE_LABELS,
  call,
} from '../api.js'
import { button, ConfirmDialog } from '../components/primitives.js'

function ModelConfigHomeModal({ pages, workRunning, busy, onClose, onAdd, onEdit, onActivate, onDuplicate, onDelete }) {
  const [pendingDelete, setPendingDelete] = React.useState('')
  const [scanDirs, setScanDirs] = React.useState(null)
  const [candidateCounts, setCandidateCounts] = React.useState(null)
  const [gpuProfile, setGpuProfile] = React.useState(null)
  const [scanning, setScanning] = React.useState(true)
  const [scanError, setScanError] = React.useState('')
  const scanReqRef = React.useRef(0)
  const mountedRef = React.useRef(true)
  React.useEffect(() => () => { mountedRef.current = false }, [])
  const loadScanInfo = async (rescan) => {
    const reqId = scanReqRef.current + 1
    scanReqRef.current = reqId
    setScanning(true)
    setScanError('')
    try {
      const out = await call(rescan ? 'POST' : 'GET', '/model-candidates')
      if (!mountedRef.current || scanReqRef.current !== reqId) return
      setScanDirs((out && out.scanDirs) || null)
      setGpuProfile((out && out.gpuProfile) || null)
      const rawCandidates = (out && out.candidates) || null
      if (rawCandidates && typeof rawCandidates === 'object') {
        const counts = {}
        for (const [role, rows] of Object.entries(rawCandidates)) {
          counts[role] = Array.isArray(rows) ? rows.length : 0
        }
        setCandidateCounts(counts)
      } else {
        setCandidateCounts(null)
      }
    } catch (error) {
      if (!mountedRef.current || scanReqRef.current !== reqId) return
      setCandidateCounts(null)
      setScanError(String((error && error.message) || error))
    } finally {
      if (mountedRef.current && scanReqRef.current === reqId) setScanning(false)
    }
  }
  React.useEffect(() => { loadScanInfo(false) }, [])
  const addComfyDirectory = async () => {
    setScanError('')
    try {
      const picked = await call('POST', '/pick-file', {
        kind: 'folder', description: '选择 ComfyUI 的 models 模型目录',
      })
      if (!picked || !picked.path) {
        if (picked && picked.error) setScanError(String(picked.error))
        return
      }
      await call('POST', '/settings', { comfyDir: picked.path })
      await loadScanInfo(true)
    } catch (error) {
      setScanError(String((error && error.message) || error))
    }
  }
  const allPages = pages || {}
  const kindLabel = (pageId, kindId) => {
    const kinds = MODEL_VERSION_KINDS[pageId] || []
    return (kinds.find((item) => item.id === kindId) || {}).label || kindId || ''
  }
  const lockNote = workRunning
    ? '当前有任务在运行：可以新增或修改非当前版本；切换版本和删除要先等任务结束。'
    : '新增版本或修改后，都要先通过必填项和文件检查才能保存；取消不会留下空版本。'
  const versionRow = (pageId, version, activeId, count) => {
    const canDelete = !busy && !workRunning && version.id !== activeId && count > 1
    return h('div', {
      key: 'home-version-' + pageId + '-' + version.id,
      style: {
        display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
        padding: '9px 11px', borderRadius: 9,
        border: '1px solid ' + (version.id === activeId ? c.borderStrong : c.border),
        background: c.layer2,
      },
    },
    h('div', { style: { minWidth: 0, flex: '1 1 220px', display: 'grid', gap: 3 } },
      h('span', { style: { fontSize: 13.5, fontWeight: 500, color: c.text } }, version.name || '未命名'),
      h('span', { style: { fontSize: 12.5, color: c.text2 } }, kindLabel(pageId, version.kind))),
    version.id === activeId ? h('span', { className: 'tw-cfg-pill ok' }, '当前') : null,
    version.migrationPending ? h('span', { className: 'tw-cfg-pill warn' }, '待确认') : null,
    h('span', { style: { flex: 1 } }),
    version.id === activeId ? null : button('设为当前', () => onActivate(pageId, version.id), {
      disabled: Boolean(busy || workRunning),
      style: { height: 32, padding: '0 12px', fontSize: 12.5 },
    }),
    button('修改', () => onEdit(pageId, version.id), {
      disabled: busy,
      style: { height: 32, padding: '0 12px', fontSize: 12.5 },
    }),
    button('复制', () => onDuplicate(pageId, version.id), {
      disabled: busy,
      style: { height: 32, padding: '0 12px', fontSize: 12.5 },
    }),
    pendingDelete === version.id
      ? h('span', { style: { display: 'inline-flex', gap: 6 } },
          button('确认删除', () => {
            setPendingDelete('')
            onDelete(pageId, version.id)
          }, {
            disabled: !canDelete,
            style: { height: 32, padding: '0 12px', fontSize: 12.5, color: c.error, border: '1px solid ' + c.error },
          }),
          button('取消', () => setPendingDelete(''), {
            style: { height: 32, padding: '0 12px', fontSize: 12.5 },
          }))
      : button('删除', () => setPendingDelete(version.id), {
          disabled: !canDelete,
          title: version.id === activeId
            ? '当前版本不能删除，请先切换到其他版本'
            : (count <= 1 ? '至少要保留一个模型版本' : (workRunning ? '任务运行中，完成后再删除版本' : '删除这个模型版本（不会删除磁盘文件）')),
          style: { height: 32, padding: '0 12px', fontSize: 12.5 },
        }))
  }
  const pageSection = (page) => {
    const pageInfo = allPages[page.id] || {}
    const versions = pageInfo.versions || []
    const activeId = pageInfo.activeVersionId || ''
    const summary = pageInfo.summary || {}
    return h('div', { key: 'home-page-' + page.id, className: 'tw-cfg-section' },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
        h('div', { style: { fontSize: 14, fontWeight: 600, color: c.text } }, page.label),
        h('span', { style: { fontSize: 12.5, color: c.text2 } }, versions.length + ' 个版本'),
        versions.length > 0 && summary.ok === false
          ? h('span', { className: 'tw-cfg-pill warn', title: '当前版本未通过检查，请打开修改' }, '当前版本需检查')
          : null,
        h('span', { style: { flex: 1 } }),
        button('＋ 新增版本', () => onAdd(page.id), {
          disabled: busy,
          style: { height: 34, padding: '0 13px', fontSize: 12.5 },
        })),
      versions.length
        ? h('div', { style: { display: 'grid', gap: 7 } },
            versions.map((version) => versionRow(page.id, version, activeId, versions.length)))
        : h('div', { className: 'tw-cfg-note' }, '暂无模型版本；点右上角新增。'))
  }
  const candidateSummaryItems = [
    ['checkpoint', '主模型'],
    ['textEncoder', '文本编码器'],
    ['videoVae', '视频 VAE'],
    ['audioVae', '音频 VAE'],
    ['imageVae', '图片 VAE'],
    ['dwdAdapter', 'DWD'],
    ['latentUpscaler', '潜空间放大'],
    ['upscaler', '超分'],
    ['upscalerVae', '超分 VAE'],
    ['lora', 'LoRA'],
  ]
  const candidateTotal = candidateCounts
    ? candidateSummaryItems.reduce((sum, [role]) => sum + (Number(candidateCounts[role]) || 0), 0)
    : 0
  const candidateSummaryParts = candidateCounts
    ? candidateSummaryItems
        .filter(([role]) => (Number(candidateCounts[role]) || 0) > 0)
        .map(([role, label]) => label + ' ' + candidateCounts[role])
    : []
  const candidateSummaryText = scanning && !candidateCounts
    ? '正在扫描候选模型…'
    : (!candidateCounts
        ? ''
        : (candidateTotal > 0
            ? '已扫到候选：' + candidateSummaryParts.join(' · ') + (scanning ? '（刷新中…）' : '')
            : '未扫到符合目录和命名规则的候选模型'))
  const scanBar = h('div', {
    style: {
      padding: '14px 16px', borderRadius: 12, border: '1px solid ' + c.borderStrong,
      background: c.layer2, display: 'grid', gap: 8,
    },
  },
  h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' } },
    h('div', { style: { flex: '1 1 320px', minWidth: 0, display: 'grid', gap: 4, fontSize: 12.5, color: c.text2, lineHeight: 1.6 } },
      h('div', { style: { fontSize: 14, fontWeight: 600, color: c.text } }, '扫描目录'),
      h('div', { style: { wordBreak: 'break-all' } },
        'Tela 模型目录：' + (scanDirs && scanDirs.tela ? scanDirs.tela : (scanning ? '正在读取…' : '未找到（请先安装 tela）'))),
      h('div', { style: { wordBreak: 'break-all' } },
        'ComfyUI 模型目录：' + (scanDirs && scanDirs.comfy ? scanDirs.comfy : (scanning ? '正在读取…' : '未添加'))),
      candidateSummaryText
        ? h('div', { style: { color: candidateTotal > 0 ? c.text : c.text2, wordBreak: 'break-word' } },
            candidateSummaryText)
        : null,
      gpuProfile && (gpuProfile.gpuName || gpuProfile.vramGB)
        ? h('div', { style: { color: c.text, wordBreak: 'break-word' } },
            uiLang === 'en' ? gpuProfile.reasonEn : gpuProfile.reason)
        : null,
      h('div', { style: { fontSize: 12, opacity: 0.9 } },
        '扫描结果只是候选；点下方功能右上角「＋ 新增版本」或「修改」后才能选中并填入模型路径，仍要「保存并检查」。')),
    h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap', flex: '0 1 auto' } },
      button(scanDirs && scanDirs.comfy ? '更换 ComfyUI 目录…' : '添加 ComfyUI 目录…', addComfyDirectory, {
        disabled: scanning || busy,
        style: { height: 34, padding: '0 13px', fontSize: 12.5 },
      }),
      button(scanning ? '扫描中…' : '重新扫描', () => loadScanInfo(true), {
        disabled: scanning || busy,
        style: { height: 34, padding: '0 13px', fontSize: 12.5 },
      }))),
  scanError
    ? h('div', { style: { fontSize: 12.5, color: c.error, lineHeight: 1.6 } }, scanError)
    : null)
  return h('div', {
    className: 'tw-cfg-overlay',
    onClick: (event) => { if (event.target === event.currentTarget) onClose() },
  },
  h('section', { className: 'tw-cfg-card tw-form' },
    h('div', { className: 'tw-cfg-head' },
      h('div', { style: { minWidth: 0, flex: 1 } },
        h('div', { className: 'tw-cfg-title' }, '模型配置'),
        h('div', { className: 'tw-cfg-subtitle' }, '各功能和各功能下的模型版本；可以在这里新增、修改、删除或切换当前版本。')),
      h('button', {
        type: 'button', className: 'tw-cfg-close', onClick: onClose,
        disabled: busy, title: '关闭',
      }, '✕')),
    h('div', { className: 'tw-cfg-body' }, scanBar, MODEL_PAGES.map(pageSection)),
    h('div', { className: 'tw-cfg-foot' },
      h('span', { className: 'tw-cfg-note', style: { flex: '1 1 240px', lineHeight: 1.7 } }, lockNote),
      button('关闭', onClose, { disabled: busy }))))
}

export { ModelConfigHomeModal }
