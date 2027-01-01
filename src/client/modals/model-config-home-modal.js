// Model configuration overview modal: GPU profile, scan directories, and per-page version cards.
import React from 'react'
import { h, uiLang } from '../i18n/runtime.js'
import { c, MODEL_PAGES, MODEL_VERSION_KINDS, MODEL_ROLE_LABELS, MODEL_ROLE_LABELS_EN, call } from '../api.js'
import { button } from '../components/primitives.js'

const GPU_TIER_LABELS = {
  nvfp4: '推荐 NVFP4',
  int8: '推荐 INT8',
  int4: '推荐 INT4/W4A8',
}

function tr(zh, en) {
  return uiLang === 'en' ? en : zh
}

function roleLabel(role) {
  if (uiLang === 'en') return MODEL_ROLE_LABELS_EN[role] || role
  return MODEL_ROLE_LABELS[role] || role
}

function readinessKindLabel(kind) {
  if (uiLang === 'en') {
    if (kind.kindId === 'dwd') return 'Pi-H3 1.5 (DWD)'
    if (kind.kindId === 'pih3') return 'pi-H3 1.5 (LoRA)'
  }
  return kind.label
}

function readinessKindMeta(kind) {
  if (kind.status === 'ready') {
    return {
      pillClass: 'ok',
      text: tr('已就绪 ' + kind.foundCount + '/' + kind.requiredCount, 'Ready ' + kind.foundCount + '/' + kind.requiredCount),
    }
  }
  if (kind.status === 'partial') {
    return {
      pillClass: 'warn',
      text: tr('缺 ' + kind.missingCount + ' 项', 'Missing ' + kind.missingCount),
    }
  }
  if (kind.status === 'unsupported') {
    return { pillClass: 'warn', text: tr('显卡不支持', 'Unsupported GPU') }
  }
  return { pillClass: '', text: tr('未下载', 'Not found') }
}

function readinessPagePillClass(page) {
  const total = Number(page.totalKinds) || 0
  const ready = Number(page.readyKinds) || 0
  const partial = Number(page.partialKinds) || 0
  if (total > 0 && ready === total) return 'ok'
  if (ready > 0 || partial > 0) return 'warn'
  return ''
}

function formatGpuSummary(gpuProfile, lang) {
  if (!gpuProfile || !(gpuProfile.gpuName || gpuProfile.vramGB)) return null
  const name = gpuProfile.gpuName || ''
  const vram = gpuProfile.vramGB ? gpuProfile.vramGB + ' GB' : ''
  const heading = [name, vram].filter(Boolean).join(' · ')
  const badge = GPU_TIER_LABELS[gpuProfile.recommendedTier] || ''
  const rawReason = String((lang === 'en' ? gpuProfile.reasonEn : gpuProfile.reason) || '').trim()
  let detail = rawReason
  const sepMatch = heading ? rawReason.match(/GB[)）]\s*[:：]\s*/i) : null
  if (sepMatch) {
    detail = rawReason.slice(sepMatch.index + sepMatch[0].length).trim()
    if (lang === 'en' && detail) {
      detail = detail[0].toUpperCase() + detail.slice(1)
    }
  }
  if (lang !== 'en') detail = detail.replace(/。$/, '')
  return { heading, badge, detail }
}

function ModelConfigHomeModal({ pages, workRunning, busy, onClose, onAdd, onEdit, onActivate, onDuplicate, onDelete, onOpenDownloads }) {
  const [pendingDelete, setPendingDelete] = React.useState('')
  const [scanDirs, setScanDirs] = React.useState(null)
  const [candidateCounts, setCandidateCounts] = React.useState(null)
  const [readiness, setReadiness] = React.useState(null)
  const [gpuProfile, setGpuProfile] = React.useState(null)
  const [scanning, setScanning] = React.useState(true)
  const [scanFailed, setScanFailed] = React.useState(false)
  const [scanError, setScanError] = React.useState('')
  const scanReqRef = React.useRef(0)
  const mountedRef = React.useRef(true)
  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      scanReqRef.current += 1
    }
  }, [])
  const loadScanInfo = async (rescan) => {
    const reqId = scanReqRef.current + 1
    scanReqRef.current = reqId
    setScanning(true)
    setScanError('')
    try {
      const out = await call(rescan ? 'POST' : 'GET', '/model-candidates')
      if (!mountedRef.current || scanReqRef.current !== reqId) return
      setScanFailed(false)
      setScanDirs((out && out.scanDirs) || null)
      setGpuProfile((out && out.gpuProfile) || null)
      setReadiness((out && out.readiness) || null)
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
      setScanFailed(true)
      setScanError(String((error && error.message) || error))
    } finally {
      if (mountedRef.current && scanReqRef.current === reqId) setScanning(false)
    }
  }
  React.useEffect(() => { loadScanInfo(false) }, [])
  const addComfyDirectory = async () => {
    try {
      const picked = await call('POST', '/pick-file', {
        kind: 'folder', description: '选择 ComfyUI 的 models 模型目录',
      })
      if (!mountedRef.current) return
      if (!picked || !picked.path) {
        if (picked && picked.error) setScanError(String(picked.error))
        return
      }
      setScanError('')
      await call('POST', '/settings', { comfyDir: picked.path })
      if (!mountedRef.current) return
      await loadScanInfo(true)
    } catch (error) {
      if (!mountedRef.current) return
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
        boxShadow: version.id === activeId ? 'var(--tw-shadow-sub)' : 'var(--tw-shadow-chip)',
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
  const candidateChips = candidateCounts
    ? candidateSummaryItems
        .map(([role, label]) => ({ role, label, count: Number(candidateCounts[role]) || 0 }))
        .filter((item) => item.count > 0)
    : []
  const gpuSummary = formatGpuSummary(gpuProfile, uiLang)
  const telaDir = scanDirs && scanDirs.tela ? scanDirs.tela : ''
  const comfyDir = scanDirs && scanDirs.comfy ? scanDirs.comfy : ''
  const scanBar = h('div', { className: 'tw-cfg-section tw-scan-card' },
    h('div', { className: 'tw-scan-head' },
      h('div', { className: 'tw-scan-title' }, '扫描目录'),
      h('div', { className: 'tw-scan-actions' },
        button(comfyDir ? '更换 ComfyUI 目录…' : '添加 ComfyUI 目录…', addComfyDirectory, {
          disabled: scanning || busy,
          style: { height: 32, padding: '0 12px', fontSize: 12.5 },
        }),
        button(scanning ? '扫描中…' : '重新扫描', () => loadScanInfo(true), {
          disabled: scanning || busy,
          style: { height: 32, padding: '0 12px', fontSize: 12.5 },
        }))),
    h('div', { className: 'tw-scan-dirs' },
      h('span', { className: 'tw-scan-dir-label' }, 'Tela 模型目录'),
      h('span', { className: 'tw-scan-dir-value' + (telaDir ? '' : ' is-muted') },
        telaDir || (scanning ? '正在读取…' : (scanFailed && !scanDirs ? '读取失败' : '未找到（请先安装 tela）'))),
      h('span', { className: 'tw-scan-dir-label' }, 'ComfyUI 模型目录'),
      h('span', { className: 'tw-scan-dir-value' + (comfyDir ? '' : ' is-muted') },
        comfyDir || (scanning ? '正在读取…' : (scanFailed && !scanDirs ? '读取失败' : '未添加')))),
    (scanning && !candidateCounts) || candidateCounts
      ? h('div', { className: 'tw-scan-group' },
          candidateCounts && (candidateChips.length > 0 || scanning)
            ? h('div', { className: 'tw-scan-group-head' },
                h('span', { className: 'tw-scan-group-label' }, '已扫到候选'),
                h('span', { className: 'tw-scan-total' }, String(candidateTotal)),
                scanning
                  ? h('span', { className: 'tw-scan-status' }, '刷新中…')
                  : null)
            : null,
          scanning && !candidateCounts
            ? h('div', { className: 'tw-scan-status' }, '正在扫描候选模型…')
            : (candidateChips.length > 0
                ? h('div', { className: 'tw-scan-chips' },
                    candidateChips.map((item) => h('span', { key: 'cand-' + item.role, className: 'tw-scan-chip' },
                      h('span', { className: 'tw-scan-chip-label' }, item.label),
                      h('span', { className: 'tw-scan-chip-count' }, String(item.count)))))
                : h('div', { className: 'tw-scan-status' }, '未扫到符合目录和命名规则的候选模型')))
      : null,
    gpuSummary
      ? h('div', { className: 'tw-scan-group tw-scan-gpu' },
          h('div', { className: 'tw-scan-gpu-row' },
            gpuSummary.heading
              ? h('span', { className: 'tw-scan-gpu-name' }, gpuSummary.heading)
              : null,
            gpuSummary.badge
              ? h('span', { className: 'tw-cfg-pill latent' }, gpuSummary.badge)
              : null),
          gpuSummary.detail
            ? h('div', { className: 'tw-scan-gpu-detail' }, gpuSummary.detail)
            : null)
      : null,
    h('div', { className: 'tw-scan-note' }, '仅作候选，点下方「＋ 新增版本」或「修改」后选用并保存检查'),
    scanError
      ? h('div', { className: 'tw-scan-error' }, scanError)
      : null)
  const readinessCard = readiness && Array.isArray(readiness.pages) ? (() => {
    const summary = readiness.summary || {}
    const totalKinds = Number(summary.totalKinds) || 0
    const readyKinds = Number(summary.readyKinds) || 0
    const partialKinds = Number(summary.partialKinds) || 0
    const missingKinds = Number(summary.missingKinds) || 0
    const unsupportedKinds = Number(summary.unsupportedKinds) || 0
    const sep = uiLang === 'en' ? ', ' : '、'
    return h('div', { className: 'tw-cfg-section tw-ready-card' },
      h('div', { className: 'tw-cfg-section-head' },
        h('div', { className: 'tw-cfg-section-title' }, tr('本机模型体检', 'Local model checkup')),
        h('div', { className: 'tw-cfg-section-hint' },
          tr('按当前显卡推荐档位检查本机已扫描文件；只提示缺失项，不自动下载。',
            'Checks scanned files against the GPU-recommended tier; reports gaps only, never downloads.'))),
      h('div', { className: 'tw-ready-summary' },
        h('span', { className: 'tw-cfg-pill ok' }, tr('已就绪 ', 'Ready ') + readyKinds + '/' + totalKinds),
        partialKinds > 0 ? h('span', { className: 'tw-cfg-pill warn' }, tr('部分就绪 ', 'Partial ') + partialKinds) : null,
        missingKinds > 0 ? h('span', { className: 'tw-cfg-pill' }, tr('缺文件 ', 'Missing ') + missingKinds) : null,
        unsupportedKinds > 0 ? h('span', { className: 'tw-cfg-pill warn' }, tr('显卡不支持 ', 'Unsupported ') + unsupportedKinds) : null,
        onOpenDownloads ? h('button', {
          type: 'button',
          className: 'tw-file-btn tw-ready-download-btn',
          onClick: onOpenDownloads,
        }, tr('查看模型下载地址', 'Model download links')) : null),
      h('div', { className: 'tw-ready-pages' },
        readiness.pages.map((page) => {
          const total = Number(page.totalKinds) || 0
          const ready = Number(page.readyKinds) || 0
          const partial = Number(page.partialKinds) || 0
          return h('details', { key: 'ready-page-' + page.pageId, className: 'tw-ready-page' },
            h('summary', { className: 'tw-ready-page-summary' },
              h('span', { className: 'tw-ready-page-label' }, page.label),
              h('span', { className: 'tw-cfg-pill ' + readinessPagePillClass(page) },
                tr(ready + '/' + total + ' 就绪', ready + '/' + total + ' ready')),
              partial > 0
                ? h('span', { className: 'tw-ready-page-meta' }, tr(partial + ' 种缺文件', partial + ' partial'))
                : null),
            h('div', { className: 'tw-ready-kinds' },
              (page.kinds || []).map((kind) => {
                const meta = readinessKindMeta(kind)
                const stackLabel = uiLang === 'en' ? (kind.stackLabelEn || kind.stackLabel) : kind.stackLabel
                const missingText = (kind.missingRoles || []).map(roleLabel).join(sep)
                return h('div', { key: 'ready-kind-' + page.pageId + '-' + kind.kindId, className: 'tw-ready-kind' },
                  h('div', { className: 'tw-ready-kind-head' },
                    h('span', { className: 'tw-ready-kind-name' }, readinessKindLabel(kind)),
                    stackLabel ? h('span', { className: 'tw-ready-kind-stack' }, stackLabel) : null,
                    h('span', { className: 'tw-cfg-pill ' + meta.pillClass }, meta.text)),
                  missingText
                    ? h('div', { className: 'tw-ready-kind-missing' },
                        tr(
                          '已扫到 ' + kind.foundCount + '/' + kind.requiredCount + ' 项；缺少：' + missingText,
                          'Scanned ' + kind.foundCount + '/' + kind.requiredCount + '; missing: ' + missingText))
                    : null)
              })))
        })),
      h('div', { className: 'tw-scan-note' },
        tr('体检结果只读；补齐模型或切换目录后点「重新扫描」刷新。',
          'Read-only checkup; click Rescan after adding files or switching directories.')))
  })() : null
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
    h('div', { className: 'tw-cfg-body' }, scanBar, readinessCard, MODEL_PAGES.map(pageSection)),
    h('div', { className: 'tw-cfg-foot' },
      h('span', { className: 'tw-cfg-note', style: { flex: '1 1 240px', lineHeight: 1.7 } }, lockNote),
      button('关闭', onClose, { disabled: busy }))))
}

export { ModelConfigHomeModal }
