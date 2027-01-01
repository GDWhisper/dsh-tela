// Detailed model version editor modal with GPU stack presets, companion auto-pairing, and compatibility checks.
import React from 'react'
import { rawH, h, uiLang } from '../i18n/runtime.js'
import {
  c,
  MODEL_PAGES,
  MODEL_PAGE_LABELS,
  MODEL_ROLE_LABELS,
  MODEL_ROLE_LABELS_EN,
  MODEL_SAMPLERS,
  editorFileRoles,
  pathName,
  call,
} from '../api.js'
import { pickAutoFillStack, buildAutoFilledDraft, missingRequiredLoraRole } from '../model-stack-autofill.js'
import { button, field, ConfirmDialog } from '../components/primitives.js'
import { analyzeSpectralCompatibility, LIGHTX2V_KNOTS } from '../../server/inference-rules.js'
import { EcologyModelSection } from '../components/ecology-controls.js'
import {
  detectPrecisionTier,
  isUnsupportedComfyImageNvfp4,
  isIdeogramKind,
} from '../../server/model-registry.js'
import { listPassThroughParamKeys } from '../../server/tela-discovery.js'

function roleLabel(role) {
  if (uiLang === 'en') return MODEL_ROLE_LABELS_EN[role] || role
  return MODEL_ROLE_LABELS[role] || role
}

function ModelConfigModal({ initialPageId, initialVersionId, startNew, startKind, workRunning, fromHome, onClose, onChanged, onSaved }) {
  const [pageId, setPageId] = React.useState(initialPageId || 'fl')
  const [data, setData] = React.useState(null)
  const [draft, setDraft] = React.useState(null)
  const [validation, setValidation] = React.useState(null)
  const [loading, setLoading] = React.useState(true)
  const [loadError, setLoadError] = React.useState('')
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState('')
  const [notice, setNotice] = React.useState('')
  const [dirty, setDirty] = React.useState(false)
  const [confirmRoles, setConfirmRoles] = React.useState({})
  const [confirmMigration, setConfirmMigration] = React.useState(false)
  const [picking, setPicking] = React.useState('')
  const [pairingNote, setPairingNote] = React.useState('')
  const [liveRanked, setLiveRanked] = React.useState(null)
  const [confirmDialog, setConfirmDialog] = React.useState(null)
  const [presetOpen, setPresetOpen] = React.useState(false)
  const [presetLoading, setPresetLoading] = React.useState(false)
  const [presetList, setPresetList] = React.useState([])
  const [presetError, setPresetError] = React.useState('')
  const [presetNote, setPresetNote] = React.useState('')
  const initialSelectionRef = React.useRef(startNew
    ? { mode: 'new', kind: startKind || '' }
    : { mode: 'existing', versionId: initialVersionId || '' })
  const lastSelectionRef = React.useRef(initialSelectionRef.current)
  const seqRef = React.useRef(0)
  const suggestSeqRef = React.useRef(0)
  const presetSeqRef = React.useRef(0)
  const mountedRef = React.useRef(true)
  const autoActivateRef = React.useRef(Boolean(startNew))
  const autoFilledRef = React.useRef(null)
  React.useEffect(() => () => {
    mountedRef.current = false
    suggestSeqRef.current += 1
    presetSeqRef.current += 1
  }, [])

  function runWithDiscard(action) {
    if (!dirty) {
      action()
      return
    }
    setConfirmDialog({
      title: '有未保存的修改',
      detail: '放弃当前修改并继续？',
      confirmLabel: '放弃并继续',
      onConfirm: () => {
        setConfirmDialog(null)
        action()
      },
      onCancel: () => setConfirmDialog(null),
    })
  }

  function resetTransient() {
    suggestSeqRef.current += 1
    presetSeqRef.current += 1
    autoFilledRef.current = null
    setDirty(false)
    setError('')
    setNotice('')
    setPairingNote('')
    setPresetOpen(false)
    setPresetLoading(false)
    setPresetError('')
    setPresetNote('')
    setLiveRanked(null)
    setConfirmRoles({})
    setConfirmMigration(false)
  }

  async function toggleTelaPresets() {
    if (presetOpen) {
      presetSeqRef.current += 1
      setPresetOpen(false)
      setPresetLoading(false)
      return
    }
    const reqId = ++presetSeqRef.current
    setPresetOpen(true)
    setPresetLoading(true)
    setPresetError('')
    try {
      const payload = await call('GET', '/models/tela-presets')
      if (!mountedRef.current || reqId !== presetSeqRef.current) return
      setPresetList(Array.isArray(payload && payload.presets) ? payload.presets : [])
      setPresetLoading(false)
    } catch (err) {
      if (!mountedRef.current || reqId !== presetSeqRef.current) return
      setPresetError(String((err && err.message) || err))
      setPresetLoading(false)
    }
  }

  async function importTelaPreset(name) {
    if (!draft || !name) return
    const reqId = ++presetSeqRef.current
    const reqPage = pageId
    setPresetLoading(true)
    setPresetError('')
    setPresetNote('')
    try {
      const res = await call('POST', '/models/tela-presets/import', { name, page: reqPage })
      if (!mountedRef.current || reqId !== presetSeqRef.current) return
      const patch = (res && res.patch) || {}
      const nextKind = patch.kind && (data && data.kinds || []).some((k) => k.id === patch.kind)
        ? patch.kind
        : draft.kind
      const nextFiles = Object.assign({}, draft.files || {}, patch.files || {})
      const nextLoras = patch.clearLoras
        ? []
        : (Array.isArray(patch.loras) && patch.loras.length ? patch.loras : (draft.loras || []))
      const incomingParams = patch.params && typeof patch.params === 'object' ? patch.params : {}
      const nextParams = Object.assign({}, draft.params || {})
      if (incomingParams.steps !== undefined) delete nextParams.knots
      if (incomingParams.knots !== undefined) delete nextParams.steps
      Object.assign(nextParams, incomingParams)
      if (nextKind === 'dwd') delete nextParams.steps
      const nextScheduleMode = nextKind === 'fasth3'
        ? (incomingParams.knots ? 'sigma' : (incomingParams.steps ? 'steps' : 'auto'))
        : ((nextKind === 'standard' && (reqPage === 'fl' || reqPage === 'ref'))
          ? (patch.scheduleMode || draft.scheduleMode)
          : '')
      const nextDwdSteps = nextKind === 'dwd'
        ? (incomingParams.steps && ['2', '4', '8'].includes(String(incomingParams.steps)) ? String(incomingParams.steps) : (draft.dwdSteps || ''))
        : ''
      const nextDraft = Object.assign({}, draft, {
        kind: nextKind,
        files: nextFiles,
        loras: nextLoras,
        params: nextParams,
        scheduleMode: nextScheduleMode,
        dwdSteps: nextDwdSteps,
      })
      touch(nextDraft)
      setPresetOpen(false)
      setPresetLoading(false)
      const matchedCount = Object.keys(res.matchedFiles || {}).length + ((res.matchedLoras && res.matchedLoras.length) || 0)
      const missingNames = (res.missingFiles || []).map((m) => m.file).filter(Boolean)
      const extraCount = (res.extraKeys || []).length
      const parts = [
        uiLang === 'en'
          ? `Imported ${name} (${matchedCount} local file(s) matched)`
          : `已导入预设 ${name}（匹配到 ${matchedCount} 个本地文件）`,
      ]
      if (extraCount > 0) {
        parts.push(uiLang === 'en'
          ? `${extraCount} extra parameter(s) kept as pass-through`
          : `保留 ${extraCount} 个透传参数`)
      }
      if (missingNames.length > 0) {
        parts.push(uiLang === 'en'
          ? `missing locally (existing slots kept): ${missingNames.join(', ')}`
          : `本地未找到（已保留原槽位）：${missingNames.join('、')}`)
      }
      setPresetNote(parts.join(uiLang === 'en' ? '; ' : '；'))
    } catch (err) {
      if (!mountedRef.current || reqId !== presetSeqRef.current) return
      setPresetError(String((err && err.message) || err))
      setPresetLoading(false)
    }
  }

  function makeNewDraft(pageData, kind, targetPageId) {
    const defaults = (pageData.defaults && pageData.defaults[kind]) || {}
    return {
      id: '', name: '', kind,
      files: Object.fromEntries(editorFileRoles(targetPageId, kind).map((item) => [item.role, ''])),
      loras: [],
      params: Object.assign({}, defaults.params || {}),
      quantText: '',
      latentPlan: '',
      latentCustomSteps: '',
      latentRecipe: '',
      scheduleMode: kind === 'fasth3' ? 'auto' : '',
      confirmations: {},
      migrationPending: false,
    }
  }

  function loadExistingVersion(versionId) {
    if (!data) return false
    const versions = data.versions || []
    const version = versions.find((item) => item.id === versionId)
      || versions.find((item) => item.id === data.activeVersionId)
      || versions[0]
    if (!version) return false
    const copy = JSON.parse(JSON.stringify(version))
    delete copy.validation
    setDraft(copy)
    setValidation(version.validation || null)
    resetTransient()
    return true
  }

  function autoFillNoteFor(stack, addedLora, missingLora) {
    const stackLabel = uiLang === 'en' ? (stack.labelEn || stack.label) : stack.label
    const sep = uiLang === 'en' ? ', ' : '、'
    const missingLabels = (stack.missingRoles || []).map(roleLabel)
    if (missingLora) {
      const loraLabel = roleLabel(missingLora)
      if (!missingLabels.includes(loraLabel)) missingLabels.push(loraLabel)
    }
    const found = Number(stack.foundCount) || 0
    const total = Number(stack.requiredCount) || 0
    const withLora = (text) => {
      if (!addedLora) return text
      const name = pathName(addedLora.path)
      return uiLang === 'en'
        ? text.replace(/\.$/, '') + '; added LoRA ' + name + '.'
        : text.replace(/。$/, '') + '；已自动填入 LoRA ' + name + '。'
    }
    if (stack.recommended) {
      if (stack.ready && !missingLora) {
        return withLora(uiLang === 'en'
          ? `Auto-filled the GPU-recommended "${stackLabel}" stack (${found}/${total}). You can save & check now.`
          : `已按本机显卡推荐自动填入「${stackLabel}」套组（${found}/${total} 项），可直接保存并检查。`)
      }
      if (stack.ready) {
        return withLora(uiLang === 'en'
          ? `Auto-filled the GPU-recommended "${stackLabel}" stack (${found}/${total}); still missing: ${missingLabels.join(sep)} (add it manually or see Model downloads).`
          : `已按本机显卡推荐自动填入「${stackLabel}」套组（${found}/${total} 项）；仍缺少：${missingLabels.join(sep)}（可手动添加或查看模型下载地址）。`)
      }
      if (stack.partial) {
        return withLora(uiLang === 'en'
          ? `Auto-filled ${found}/${total} local item(s) for the GPU-recommended "${stackLabel}" stack; missing: ${missingLabels.join(sep)} (pick manually or see Model downloads).`
          : `已按本机显卡推荐自动填入「${stackLabel}」套组本地已有的 ${found}/${total} 项；仍缺少：${missingLabels.join(sep)}（可手动选择或查看模型下载地址）。`)
      }
    }
    if (stack.ready && !missingLora) {
      return withLora(uiLang === 'en'
        ? `GPU-recommended tier was not found locally; filled the available "${stackLabel}" stack (${found}/${total}).`
        : `本机未扫到显卡推荐档位，已填入可用的「${stackLabel}」套组（${found}/${total} 项）。`)
    }
    if (stack.ready) {
      return withLora(uiLang === 'en'
        ? `GPU-recommended tier was not found locally; filled the available "${stackLabel}" stack (${found}/${total}); still missing: ${missingLabels.join(sep)}.`
        : `本机未扫到显卡推荐档位，已填入可用的「${stackLabel}」套组（${found}/${total} 项）；仍缺少：${missingLabels.join(sep)}。`)
    }
    return withLora(uiLang === 'en'
      ? `GPU-recommended tier was not found locally; filled ${found}/${total} local item(s) from the "${stackLabel}" stack; missing: ${missingLabels.join(sep)}.`
      : `本机未扫到显卡推荐档位，已填入「${stackLabel}」套组本地已有的 ${found}/${total} 项；仍缺少：${missingLabels.join(sep)}。`)
  }

  function autoFillNewDraft(pageData, freshDraft, targetPageId) {
    const stacks = (pageData && pageData.recommendedStacksByKind && pageData.recommendedStacksByKind[freshDraft.kind]) || []
    const stack = pickAutoFillStack(stacks)
    if (!stack) {
      const hasAnyFiles = stacks.some((item) => item && item.supported && (Number(item.foundCount) > 0))
      const note = hasAnyFiles ? '' : (uiLang === 'en'
        ? 'No scanned files matched the recommended stack; pick files manually or see Model downloads.'
        : '本机未扫到推荐套组文件，可手动选择或到模型下载页查看。')
      return { draft: freshDraft, note }
    }
    const auto = buildAutoFilledDraft(freshDraft, stack, targetPageId)
    let nextDraft = auto.draft
    if (!String(nextDraft.name || '').trim()) {
      const suggestedName = suggestedNameForKind(nextDraft.kind, stack.tier, stack.label, pageData, targetPageId)
      if (suggestedName) {
        nextDraft = Object.assign({}, nextDraft, { name: suggestedName })
        autoFilledRef.current = { name: suggestedName, tier: String(stack.tier || '').trim() }
      }
    }
    return { draft: nextDraft, note: autoFillNoteFor(stack, auto.addedLora, auto.missingLora) }
  }

  async function fetchPage(targetPage, selection) {
    const seq = ++seqRef.current
    lastSelectionRef.current = selection || { mode: 'existing', versionId: '' }
    setPageId(targetPage)
    setLoading(true)
    setLoadError('')
    setData(null)
    setDraft(null)
    setValidation(null)
    resetTransient()
    try {
      const payload = await call('GET', '/model-config?page=' + encodeURIComponent(targetPage))
      if (seq !== seqRef.current) return
      setData(payload)
      if (selection && selection.mode === 'new') {
        const requestedKind = (payload.kinds || []).find((item) => item.id === selection.kind)
        const kind = requestedKind ? selection.kind
          : ((payload.kinds && payload.kinds[0] && payload.kinds[0].id) || 'standard')
        const fresh = makeNewDraft(payload, kind, targetPage)
        const auto = autoFillNewDraft(payload, fresh, targetPage)
        setDraft(auto.draft)
        setValidation(null)
        if (auto.note) setPairingNote(auto.note)
        autoActivateRef.current = true
      } else {
        autoActivateRef.current = false
        const versions = payload.versions || []
        const version = versions.find((item) => item.id === (selection && selection.versionId))
          || versions.find((item) => item.id === payload.activeVersionId)
          || versions[0]
        if (version) {
          const copy = JSON.parse(JSON.stringify(version))
          delete copy.validation
          setDraft(copy)
          setValidation(version.validation || null)
        } else {
          setLoadError('这个功能还没有可编辑的模型版本')
        }
      }
      setLoading(false)
    } catch (err) {
      if (seq !== seqRef.current) return
      setLoadError(String((err && err.message) || err))
      setLoading(false)
    }
  }

  function switchPage(nextPageId) {
    if (saving || !nextPageId || nextPageId === pageId) return
    runWithDiscard(() => {
      autoActivateRef.current = false
      fetchPage(nextPageId, { mode: 'existing', versionId: '' })
    })
  }

  function selectExisting(versionId) {
    if (saving) return
    if (draft && draft.id === versionId) return
    runWithDiscard(() => {
      autoActivateRef.current = false
      if (!loadExistingVersion(versionId)) setError('这个版本已不存在，请重新选择。')
    })
  }

  function selectNewVersion() {
    if (saving || !data || (draft && !draft.id)) return
    runWithDiscard(() => {
      const kind = (data.kinds && data.kinds[0] && data.kinds[0].id) || 'standard'
      autoActivateRef.current = true
      const fresh = makeNewDraft(data, kind, pageId)
      resetTransient()
      const auto = autoFillNewDraft(data, fresh, pageId)
      setDraft(auto.draft)
      setValidation(null)
      if (auto.note) setPairingNote(auto.note)
    })
  }

  function cancelNewVersion() {
    if (saving) return
    runWithDiscard(() => {
      autoActivateRef.current = false
      if (!data || !loadExistingVersion(data.activeVersionId)) setError('取消新增失败，请重试。')
    })
  }

  function touch(next) {
    presetSeqRef.current += 1
    setDraft(next)
    setDirty(true)
    setValidation(null)
    setConfirmRoles({})
    setConfirmMigration(false)
    setPresetNote('')
    setError('')
    setNotice('')
  }

  function formatBytesShort(bytes) {
    const n = Number(bytes)
    if (!Number.isFinite(n) || n <= 0) return ''
    if (n >= 1024 * 1024 * 1024) return (n / (1024 * 1024 * 1024)).toFixed(1) + ' GB'
    if (n >= 1024 * 1024) return Math.round(n / (1024 * 1024)) + ' MB'
    return ''
  }

  function clientDetectTier(file) {
    return detectPrecisionTier(file)
  }

  function clientIsBadComfyImageNvfp4(file) {
    return isUnsupportedComfyImageNvfp4(file)
  }

  async function autoPairAfterCheckpoint(nextDraft, checkpointPath) {
    if (!checkpointPath) return
    const reqId = ++suggestSeqRef.current
    const reqPageId = pageId
    const reqKind = nextDraft.kind
    try {
      const out = await call('POST', '/model-config/suggest-companions', {
        page: reqPageId,
        kind: reqKind,
        checkpoint: checkpointPath,
        files: nextDraft.files || {},
        loras: nextDraft.loras || [],
      })
      if (!mountedRef.current || reqId !== suggestSeqRef.current) return
      if (out && out.rankedCandidates) setLiveRanked(out.rankedCandidates)
      const suggestion = out && out.suggestion
      if (!suggestion) return
      const changedRoles = (suggestion.changes || []).map((item) => MODEL_ROLE_LABELS[item.role] || item.role)
      const loraAdjusted = Number(suggestion.loraAdjusted) || 0
      const recLora = suggestion.recommendedLora && ['anyflow2', 'lightx2v', 'pih3'].includes(reqKind)
        ? suggestion.recommendedLora
        : null
      if (!changedRoles.length && !loraAdjusted && !recLora) return
      // Compute what will actually change from nextDraft outside the React updater
      // so React 18 batching can never skip pairingNote / setValidation(null).
      const applicableChanges = (suggestion.changes || []).filter(
        (item) => !String((nextDraft.files && nextDraft.files[item.role]) || '').trim(),
      )
      const willAdjustLoras = loraAdjusted > 0 && Array.isArray(nextDraft.loras)
        && nextDraft.loras.some((row) => row && String(row.apply || 'fold').toLowerCase() === 'fold')
      const willAddLora = Boolean(recLora && !(Array.isArray(nextDraft.loras) && nextDraft.loras.some((r) => r && r.path)))
      if (!applicableChanges.length && !willAdjustLoras && !willAddLora) return
      setDraft((prev) => {
        if (!prev || prev.kind !== reqKind) return prev
        const prevCkpt = reqPageId === 'upscale'
          ? String((prev.files && prev.files.upscaler) || '')
          : String((prev.files && prev.files.checkpoint) || '')
        if (prevCkpt !== checkpointPath) return prev
        let dirty = false
        const mergedFiles = Object.assign({}, prev.files)
        for (const item of suggestion.changes || []) {
          if (!String(mergedFiles[item.role] || '').trim()) {
            mergedFiles[item.role] = item.path
            dirty = true
          }
        }
        let mergedLoras = prev.loras
        if (loraAdjusted > 0 && Array.isArray(prev.loras)) {
          mergedLoras = prev.loras.map((row) => (
            row && String(row.apply || 'fold').toLowerCase() === 'fold'
              ? (dirty = true, Object.assign({}, row, { apply: 'branch' }))
              : row
          ))
        }
        if (recLora && !(Array.isArray(mergedLoras) && mergedLoras.some((r) => r && r.path))) {
          mergedLoras = [{ path: recLora.path, strength: recLora.strength ?? 1, apply: recLora.apply || 'fold' }]
          dirty = true
        }
        return dirty ? Object.assign({}, prev, { files: mergedFiles, loras: mergedLoras }) : prev
      })
      setValidation(null)
      const notes = []
      const listSep = uiLang === 'en' ? ', ' : '、'
      const appliedRoleLabels = applicableChanges.map((item) => MODEL_ROLE_LABELS[item.role] || item.role)
      if (appliedRoleLabels.length) notes.push('已按主模型自动补全配套：' + appliedRoleLabels.join(listSep))
      if (willAdjustLoras) notes.push('已将 ' + loraAdjusted + ' 个 LoRA 应用方式切换为 branch（INT4/NVFP4 必需）')
      if (willAddLora && recLora) notes.push('已自动填入配套 LoRA：' + (recLora.name || pathName(recLora.path)))
      if (notes.length) setPairingNote(notes.join('；') + '。')
    } catch { /* non-fatal: manual selection still works */ }
  }

  function suggestedNameForKind(targetKind, tier, label, pageData = data, targetPageId = pageId) {
    const baseName = String((pageData && pageData.defaults && pageData.defaults[targetKind] && pageData.defaults[targetKind].name) || '').trim()
    if (targetPageId === 'upscale' || pageId === 'upscale') return baseName || String(label || '').trim()
    if (!baseName) return ''
    const tierText = String(tier || '').trim().toUpperCase()
    return tierText ? baseName + ' (' + tierText + ')' : baseName
  }

  function applyRecommendedStack(stack) {
    if (!draft || !stack || !stack.supported || saving) return
    suggestSeqRef.current += 1
    const nextKind = (pageId === 'upscale' && stack.kind) ? stack.kind : draft.kind
    const files = Object.assign({}, draft.files)
    const filledRoles = []
    for (const [role, filePath] of Object.entries(stack.files || {})) {
      if (filePath) {
        files[role] = filePath
        filledRoles.push(MODEL_ROLE_LABELS[role] || role)
      } else {
        // Clear stale file from a previous tier/family so a partial stack never leaves an incompatible leftover.
        files[role] = ''
      }
    }
    let loras = (draft.loras || []).map((row) => {
      if (!row) return row
      if (nextKind !== 'pih3' && (stack.loraApply === 'branch') && String(row.apply || 'fold').toLowerCase() === 'fold') {
        return Object.assign({}, row, { apply: 'branch' })
      }
      return Object.assign({}, row)
    })
    const needsRecommendedLora = nextKind === 'pika'
      || nextKind === 'anyflow2'
      || nextKind === 'lightx2v'
      || nextKind === 'pih3'
      || (nextKind === 'latent' && draft.latentRecipe === 'pika')
    if (stack.recommendedLora && (needsRecommendedLora || pageId === 'repaint') && !loras.some((r) => r && r.path)) {
      loras = [{ path: stack.recommendedLora.path, strength: 1, apply: stack.recommendedLora.apply || stack.loraApply || 'fold' }]
    }
    let nextName = draft.name
    const currentName = String(draft.name || '').trim()
    const autoFilled = autoFilledRef.current
    // Keep updating the suggested name when switching stacks until the user enters one manually.
    if (!draft.id && (!currentName || (autoFilled && currentName === autoFilled.name))) {
      const suggestedName = suggestedNameForKind(nextKind, stack.tier, stack.label)
      if (suggestedName) {
        nextName = suggestedName
        autoFilledRef.current = { name: suggestedName, tier: String(stack.tier || '').trim() }
      }
    }
    const nextQuantText = Object.prototype.hasOwnProperty.call(stack, 'quantText')
      ? String(stack.quantText || '')
      : String(draft.quantText || '')
    const nextDraft = Object.assign({}, draft, { kind: nextKind, name: nextName, files, loras, quantText: nextQuantText })
    touch(nextDraft)
    setLiveRanked(null)
    const stackLabel = uiLang === 'en' ? (stack.labelEn || stack.label) : stack.label
    const missingLabels = (stack.missingRoles || []).map(roleLabel)
    const missingLora = missingRequiredLoraRole(pageId, nextDraft, loras)
    if (missingLora) {
      const loraLabel = roleLabel(missingLora)
      if (!missingLabels.includes(loraLabel)) missingLabels.push(loraLabel)
    }
    const listSep = uiLang === 'en' ? ', ' : '、'
    if (missingLabels.length) {
      setPairingNote(uiLang === 'en'
        ? `Filled ${filledRoles.length} local item(s) from "${stackLabel}"; still missing: ${missingLabels.join(listSep)} (pick manually or see Model downloads).`
        : '已填入「' + stackLabel + '」本地已扫描到的 ' + filledRoles.length + ' 项；仍缺少：' + missingLabels.join(listSep) + '（可手动选择或查看模型下载文档）。')
    } else {
      setPairingNote(uiLang === 'en'
        ? `Applied the complete "${stackLabel}" stack. You can click Save & check.`
        : '已一键填入「' + stackLabel + '」完整推荐套组，可直接点击「保存并检查」。')
    }
  }

  function alignTextEncoderToCheckpoint(targetPath) {
    if (!draft || !targetPath || saving) return
    const files = Object.assign({}, draft.files, { textEncoder: targetPath })
    touch(Object.assign({}, draft, { files }))
    setPairingNote('已将文本编码器切换为与主模型同档位的：' + pathName(targetPath))
  }

  function setFile(role, value) {
    const files = Object.assign({}, draft.files, { [role]: value })
    const nextDraft = Object.assign({}, draft, { files })
    setPairingNote('')
    touch(nextDraft)
    if (role === 'checkpoint' || role === 'upscaler') {
      suggestSeqRef.current += 1
      const trimmed = String(value || '').trim()
      if (trimmed) autoPairAfterCheckpoint(nextDraft, trimmed)
      else setLiveRanked(null)
    }
  }

  function setDwdStep(step) {
    // Only adjust piflow steps; keep the chosen adapter file path untouched.
    touch(Object.assign({}, draft, { dwdSteps: String(step) }))
  }

  function changeKind(kind) {
    suggestSeqRef.current += 1
    presetSeqRef.current += 1
    setLiveRanked(null)
    setPairingNote('')
    setPresetNote('')
    const files = Object.assign({}, draft.files)
    const switchingImageFamily = (pageId === 'image' || pageId === 'imgedit' || pageId === 'repaint')
      && draft.kind !== kind
    const switchingVideoKind = (pageId === 'fl' || pageId === 'ref')
      && draft.kind !== kind
      && (['fasth3', 'anyflow2', 'lightx2v', 'dwd', 'pih3'].includes(draft.kind)
        || ['fasth3', 'anyflow2', 'lightx2v', 'dwd', 'pih3'].includes(kind))
    const switchingFamily = switchingImageFamily || switchingVideoKind
    if (switchingImageFamily) {
      for (const key of Object.keys(files)) files[key] = ''
    } else if (kind === 'ideogram4') {
      files.platoKey = ''
      files.videoVae = ''
    }
    for (const item of editorFileRoles(pageId, kind)) {
      if (files[item.role] === undefined) files[item.role] = ''
    }
    const params = Object.assign({}, draft.params)
    const defaults = (data.defaults && data.defaults[kind] && data.defaults[kind].params) || {}
    if (switchingFamily) {
      for (const key of ['steps', 'knots', 'sampler', 'cfg', 'shift', 'spark', 'prompt-neg', 'guidance', 'slg', 'ref-tokens', 'spectral']) {
        delete params[key]
      }
      for (const [key, value] of Object.entries(defaults)) params[key] = value
    }
    if (kind === 'dwd' || kind === 'fasth3' || kind === 'anyflow2' || kind === 'lightx2v' || kind === 'pih3') {
      for (const [key, value] of Object.entries(defaults)) if (!params[key]) params[key] = value
    }
    if (kind === 'latent') {
      if (draft.kind !== 'latent') {
        delete params.steps
        delete params.knots
        delete params.sampler
        delete params.shift
      }
      for (const [key, value] of Object.entries(defaults)) params[key] = value
    }
    let nextName = draft.name
    const currentName = String(draft.name || '').trim()
    const autoFilled = autoFilledRef.current
    if (!draft.id && kind !== draft.kind && autoFilled && currentName === autoFilled.name) {
      const suggestedName = suggestedNameForKind(kind, autoFilled.tier, '')
      if (suggestedName) {
        nextName = suggestedName
        autoFilledRef.current = { name: suggestedName, tier: pageId === 'upscale' ? kind : autoFilled.tier }
      }
    }
    const nextLoras = switchingImageFamily
      ? []
      : (kind === 'pih3'
        ? (draft.loras || []).map((row) => row ? Object.assign({}, row, { apply: 'fold' }) : row)
        : (draft.loras || []))
    touch(Object.assign({}, draft, {
      kind, name: nextName, files, params,
      dwdSteps: kind === 'dwd' ? String(draft.dwdSteps || '') : '',
      loras: nextLoras,
      quantText: switchingImageFamily ? '' : (draft.quantText || ''),
      latentPlan: '',
      latentCustomSteps: '',
      latentRecipe: '',
      scheduleMode: kind === 'fasth3' ? 'auto' : '',
    }))
  }

  function setParam(key, value) {
    touch(Object.assign({}, draft, { params: Object.assign({}, draft.params, { [key]: value }) }))
  }

  function setLatentPlan(plan) {
    touch(Object.assign({}, draft, { latentPlan: plan }))
  }

  function setLatentCustomSteps(value) {
    touch(Object.assign({}, draft, { latentCustomSteps: value }))
  }

  function setLatentMode(mode) {
    const nextFiles = Object.assign({}, draft.files)
    const patch = { latentMode: mode }
    if (mode === 'same_size') nextFiles.latentUpscaler = ''
    if (mode === 'split' || mode === 'upscale_only') {
      patch.latentDenoise = ''
      patch.latentStepsOverride = ''
    }
    if (mode === 'upscale_only') {
      patch.latentSampler = ''
      patch.latentSparkWarmup = ''
    }
    if (mode !== 'split') {
      patch.latentSplitSigma = ''
    }
    if (mode === 'refvsr' && !String(draft.latentDenoise || '').trim()) {
      patch.latentDenoise = '0.5'
    }
    if (mode === 'refine' && !String(draft.latentDenoise || '').trim()) {
      patch.latentDenoise = '0.4'
    }
    if (mode === 'same_size' && !String(draft.latentDenoise || '').trim()) {
      patch.latentDenoise = '0.35'
    }
    patch.files = nextFiles
    touch(Object.assign({}, draft, patch))
  }

  function setLatentField(key, value) {
    touch(Object.assign({}, draft, { [key]: value }))
  }

  function setLatentRecipe(recipe) {
    const params = Object.assign({}, draft.params)
    if (recipe === 'pika') {
      for (const key of ['steps', 'knots', 'sampler', 'cfg', 'shift']) delete params[key]
    }
    touch(Object.assign({}, draft, {
      latentRecipe: recipe,
      latentPlan: recipe === 'pika' ? '6' : '',
      latentCustomSteps: '',
      params,
    }))
  }

  function setScheduleMode(mode) {
    const params = Object.assign({}, draft.params)
    if (mode === 'auto') {
      delete params.steps
      delete params.knots
      delete params.shift
      delete params.sampler
    }
    if (mode === 'sigma') delete params.steps
    if (mode === 'steps') delete params.knots
    touch(Object.assign({}, draft, { scheduleMode: mode, params }))
  }

  function updateLoras(next) {
    touch(Object.assign({}, draft, { loras: next }))
  }

  function loraPathPatch(row, nextPath, refAllowed) {
    const prevIsCodecOpsd = /codecopsd/i.test(String((row && row.path) || ''))
    const nextIsCodecOpsd = /codecopsd/i.test(String(nextPath || ''))
    const apply = (!prevIsCodecOpsd && nextIsCodecOpsd && refAllowed)
      ? 'ref'
      : ((row && row.apply) || 'fold')
    return { path: nextPath, apply }
  }

  async function pickRoleFile(role, index) {
    if (saving) return
    const key = role + ':' + (index === undefined ? '' : index)
    setPicking(key)
    setError('')
    try {
      const current = role === 'lora'
        ? String((draft.loras && draft.loras[index] && draft.loras[index].path) || '')
        : String((draft.files && draft.files[role]) || '')
      const out = await call('POST', '/pick-file', { kind: 'safetensors', current })
      if (out && out.path) {
        if (role === 'lora') {
          const rows = (draft.loras || []).slice()
          const refAllowedNow = validation && validation.pageId === pageId
            ? Boolean(validation.supportsRefLora)
            : (draft.kind !== 'ideogram4' && pageId !== 'image' && pageId !== 'imgedit' && pageId !== 'upscale')
          rows[index] = Object.assign({}, rows[index], loraPathPatch(rows[index], out.path, refAllowedNow))
          updateLoras(rows)
        } else {
          setFile(role, out.path)
        }
      } else if (out && out.error) {
        setError(String(out.error))
      }
    } catch (err) {
      setError(String((err && err.message) || err))
    } finally {
      setPicking('')
    }
  }

  function savePayload(name) {
    const roles = editorFileRoles(pageId, draft.kind)
    const files = Object.assign({}, draft.files)
    for (const item of roles) if (typeof files[item.role] !== 'string') files[item.role] = ''
    const version = Object.assign({}, draft, { name, files })
    if (version.kind === 'latent') {
      version.params = Object.assign({}, version.params)
      delete version.params.steps
      version.latentMode = String(version.latentMode || 'split').trim().toLowerCase() || 'split'
      if (version.latentMode === 'same_size') version.files.latentUpscaler = ''
      if (version.latentRecipe === 'pika') {
        version.latentPlan = '6'
        version.latentCustomSteps = ''
        for (const key of ['knots', 'sampler', 'cfg', 'shift']) delete version.params[key]
      }
    }
    if ((pageId === 'fl' || pageId === 'ref') && version.kind === 'fasth3') {
      version.params = Object.assign({}, version.params)
      const mode = String(version.scheduleMode || 'auto').toLowerCase()
      if (mode === 'auto') {
        for (const key of ['steps', 'knots', 'shift', 'sampler']) delete version.params[key]
      } else if (mode === 'sigma') {
        delete version.params.steps
      } else if (mode === 'steps') {
        delete version.params.knots
      }
      version.scheduleMode = mode
    }
    if ((pageId === 'fl' || pageId === 'ref') && version.kind === 'standard') {
      version.params = Object.assign({}, version.params)
      if (version.scheduleMode === 'sigma') {
        delete version.params.steps
      }
      if (version.scheduleMode === 'steps') {
        delete version.params.knots
      }
    }
    if ((pageId === 'fl' || pageId === 'ref') && version.kind === 'pika') {
      version.params = Object.assign({}, version.params)
      for (const key of ['steps', 'knots', 'sampler', 'cfg', 'shift']) {
        delete version.params[key]
      }
      version.scheduleMode = ''
    }
    if (pageId === 'fl' && version.kind === 'pih3' && Array.isArray(version.loras)) {
      version.loras = version.loras.map((row) => (
        row && row.path ? Object.assign({}, row, { apply: 'fold' }) : row
      ))
    }
    delete version.validation
    delete version.confirmations
    return {
      page: pageId,
      version,
      confirmRoles: Object.keys(confirmRoles).filter((role) => confirmRoles[role]),
      confirmMigration,
      activate: false,
    }
  }

  function issueSummary(validation) {
    const lines = []
    if (!validation) return lines
    if (validation.migrationPending) lines.push('- 旧配置迁移尚未确认')
    for (const error of validation.errors || []) {
      lines.push('- ' + (error.roleLabel || error.role || '模型文件') + '：' + (error.message || '未通过检查'))
    }
    for (const item of validation.confirmRequired || []) {
      lines.push('- ' + (item.roleLabel || item.role || '模型文件') + '：需要确认使用这个文件')
    }
    if (!lines.length && validation.loraOk === false) lines.push('- LoRA 文件未通过检查')
    if (!lines.length) lines.push('- 模型配置未通过检查')
    if (lines.length > 8) return lines.slice(0, 8).concat(['- 还有更多问题，请返回修改查看完整列表。'])
    return lines
  }

  function applySavedResult(out) {
    const saved = (out && out.version) || {}
    if (!saved.id) throw new Error('保存失败：Host 没有返回版本 ID')
    const nextValidation = saved.validation || null
    const savedEntry = Object.assign({}, saved, { validation: nextValidation })
    const nextDraft = JSON.parse(JSON.stringify(saved))
    delete nextDraft.validation
    setDraft(nextDraft)
    setValidation(nextValidation)
    setData((prev) => {
      if (!prev) return prev
      const versions = (prev.versions || []).slice()
      const index = versions.findIndex((item) => item.id === savedEntry.id)
      if (index >= 0) versions[index] = savedEntry
      else versions.push(savedEntry)
      return Object.assign({}, prev, {
        versions,
        activeVersionId: (out && out.activeVersionId) || prev.activeVersionId,
      })
    })
    autoFilledRef.current = null
    setDirty(false)
    setConfirmRoles({})
    setConfirmMigration(false)
    return { nextDraft, nextValidation }
  }

  async function commitSave(body) {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const out = await call('POST', '/model-config/save', body)
      const { nextDraft, nextValidation } = applySavedResult(out)
      if (nextValidation && nextValidation.ok) {
        let activated = false
        let activateError = ''
        const wantsAutoActivate = autoActivateRef.current
        if (wantsAutoActivate && !workRunning && nextDraft.id) {
          try {
            await call('POST', '/model-config/active', { page: pageId, versionId: nextDraft.id })
            activated = true
            autoActivateRef.current = false
            setData((prev) => (prev ? Object.assign({}, prev, { activeVersionId: nextDraft.id }) : prev))
          } catch (activeErr) {
            activateError = String((activeErr && activeErr.message) || activeErr)
          }
        }
        if (activateError) {
          setError('已保存，但设为当前版本失败：' + activateError)
          setNotice('配置已保存，之后可以在这个功能点「设为当前」。')
          setSaving(false)
          if (onChanged) await Promise.resolve(onChanged())
          return
        }
        if (onChanged) await Promise.resolve(onChanged())
        if (onSaved) {
          onSaved(
            activated ? '模型配置已保存，并设为当前版本。'
              : (wantsAutoActivate && workRunning ? '模型配置已保存；当前有任务在运行，稍后可设为当前版本。' : '模型配置已保存。'),
            c.ok)
        }
        setSaving(false)
        onClose()
        return
      }
      setSaving(false)
      if (onChanged) await Promise.resolve(onChanged())
      setError('模型配置未通过检查，未保存；请修正后再试。')
      setNotice('')
    } catch (err) {
      setSaving(false)
      const payload = err && err.payload
      if (payload && payload.code === 'MODEL_CONFIG_INVALID' && payload.details) {
        // Render structured per-item errors inline (each translates cleanly)
        // instead of the joined Chinese err.message wrapper in the footer.
        setValidation(payload.details)
        setError('模型配置未通过检查，本次没有保存；请补齐必填项或修正错误后再保存。')
      } else {
        setError(String((err && err.message) || err))
      }
    }
  }

  async function save() {
    if (!draft || saving) return
    presetSeqRef.current += 1
    const name = String(draft.name || '').trim()
    if (!name) {
      setError('请先填写模型版本名称，例如 Pika H3 或 Pi-H3 1.5（DWD）。')
      setNotice('')
      return
    }
    const latentRecipe = draft.kind === 'latent' ? String(draft.latentRecipe || '') : ''
    if (draft.kind === 'latent') {
      if (!['pika', 'h3'].includes(latentRecipe)) {
        setError('请先选择二采配方：Pika 二采或其他 H3 二采。')
        setNotice('')
        return
      }
    }
    if (draft.kind === 'latent' && latentRecipe === 'h3' && (String(draft.latentMode || 'split') === 'split')) {
      const plan = String(draft.latentPlan || '')
      if (!['6', '8', 'custom'].includes(plan)) {
        setError('请先选择二采总步数方案：6步二采、8步二采或自定义。')
        setNotice('')
        return
      }
      if (plan === 'custom') {
        const raw = String(draft.latentCustomSteps === undefined || draft.latentCustomSteps === null
          ? '' : draft.latentCustomSteps).trim()
        const value = Number(raw)
        if (!/^\d+$/.test(raw) || !Number.isInteger(value)
          || value < 2 || value > 2147483647) {
          setError('自定义二采总步数必须是 2 到 2147483647 的整数。')
          setNotice('')
          return
        }
      }
    }
    if ((pageId === 'fl' || pageId === 'ref') && draft.kind === 'standard') {
      const mode = String(draft.scheduleMode || '')
      if (!['steps', 'sigma'].includes(mode)) {
        setError('请先选择调度方案：按步数或手动 Sigma。')
        setNotice('')
        return
      }
      if (mode === 'steps') {
        const raw = String(draft.params && draft.params.steps !== undefined
          && draft.params.steps !== null ? draft.params.steps : '').trim()
        const value = Number(raw)
        if (!/^\d+$/.test(raw) || !Number.isInteger(value) || value < 1 || value > 2147483647) {
          setError('按步数调度需要填写步数，且必须是 1 到 2147483647 的整数。')
          setNotice('')
          return
        }
      }
      if (mode === 'sigma' && !String((draft.params && draft.params.knots) || '').trim()) {
        setError('手动 Sigma 需要填写 Sigma 值列表。')
        setNotice('')
        return
      }
    }
    const needsPikaLora = draft.kind === 'pika' || latentRecipe === 'pika'
    if ((pageId === 'fl' || pageId === 'ref') && needsPikaLora
      && !(draft.loras || []).some((item) => /pika/i.test(pathName(item && item.path)))) {
      setError((draft.kind === 'pika' ? 'Pika H3' : 'Pika 二采')
        + ' 需要至少一个文件名包含 Pika 的 LoRA。')
      setNotice('')
      return
    }
    const badLoraStrength = (draft.loras || []).some((item) => {
      if (!item || !String(item.path || '').trim()) return false
      const raw = item.strength === undefined || item.strength === null ? '' : String(item.strength).trim()
      return !raw || !Number.isFinite(Number(raw))
    })
    if (badLoraStrength) {
      setError('LoRA 强度必须是有限数字（支持 0 或负数）。')
      setNotice('')
      return
    }
    const body = savePayload(name)
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const checked = await call('POST', '/model-config/check', body)
      const checkValidation = checked && checked.version && checked.version.validation
      if (checkValidation && !checkValidation.ok) {
        setValidation(checkValidation)
        setSaving(false)
        setError('模型配置未通过检查，本次没有保存；请补齐必填项或修正错误后再保存。')
        setNotice('')
        return
      }
      await commitSave(body)
    } catch (err) {
      setSaving(false)
      setError(String((err && err.message) || err))
    }
  }

  async function makeActive() {
    if (!draft || !draft.id || saving || dirty || workRunning) return
    if (!validation || !validation.ok) {
      setError('配置检查通过后才能设为当前版本。')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await call('POST', '/model-config/active', { page: pageId, versionId: draft.id })
      autoActivateRef.current = false
      setData((prev) => (prev ? Object.assign({}, prev, { activeVersionId: draft.id }) : prev))
      setNotice('已设为当前版本。')
      if (onChanged) onChanged()
    } catch (err) {
      setError(String((err && err.message) || err))
    } finally {
      setSaving(false)
    }
  }

  async function deleteCurrentVersionNow(versionId) {
    if (!versionId || saving || dirty || workRunning) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await call('POST', '/model-config/delete', { page: pageId, versionId })
      autoActivateRef.current = false
      if (onChanged) onChanged()
      await fetchPage(pageId, { mode: 'existing', versionId: '' })
      setNotice('已删除版本。')
    } catch (err) {
      setError(String((err && err.message) || err))
    } finally {
      setSaving(false)
    }
  }

  function deleteCurrentVersion() {
    if (!draft || !draft.id || saving || dirty || workRunning) return
    if (!data || (data.versions || []).length <= 1) return
    if (draft.id === data.activeVersionId) return
    const target = draft
    setConfirmDialog({
      title: '删除模型版本',
      detail: '删除「' + (target.name || '未命名') + '」？\n\n只会删除配置，磁盘上的模型文件不会删除。',
      confirmLabel: '删除版本',
      onConfirm: () => {
        setConfirmDialog(null)
        deleteCurrentVersionNow(target.id)
      },
      onCancel: () => setConfirmDialog(null),
    })
  }

  function requestClose() {
    if (saving) return
    runWithDiscard(onClose)
  }

  function shell(content, footer) {
    return h('div', {
      className: 'tw-cfg-overlay',
      onClick: (event) => { if (event.target === event.currentTarget) requestClose() },
    },
    h('section', { className: 'tw-cfg-card tw-form' },
      h('div', { className: 'tw-cfg-head' },
        h('div', { style: { minWidth: 0, flex: 1 } },
          h('div', { className: 'tw-cfg-title' }, '模型配置'),
          h('div', { className: 'tw-cfg-subtitle' },
            fromHome
              ? '填写当前功能的模型版本；必填项未补齐时不能保存，可以返回模型配置主页。'
              : '按 1 → 2 → 3 选择功能和模型版本，再填写文件路径；保存后会检查文件。')),
        h('button', {
          type: 'button', className: 'tw-cfg-close', onClick: requestClose,
          disabled: saving, title: '关闭',
        }, '✕')),
      h('div', { className: 'tw-cfg-body' }, ...(Array.isArray(content) ? content : [content])),
      footer ? h('div', { className: 'tw-cfg-foot' }, footer) : null),
    confirmDialog ? h(ConfirmDialog, {
      title: confirmDialog.title,
      detail: confirmDialog.detail,
      confirmLabel: confirmDialog.confirmLabel,
      cancelLabel: confirmDialog.cancelLabel,
      onConfirm: confirmDialog.onConfirm,
      onCancel: confirmDialog.onCancel,
    }) : null
  )
  }

  React.useEffect(() => {
    fetchPage(initialPageId || 'fl', initialSelectionRef.current)
    return () => { seqRef.current += 1 }
  }, [])

  if (loading) {
    return shell(h('div', { className: 'tw-cfg-note', style: { padding: '16px 0' } }, '正在读取模型配置…'),
      h('div', { className: 'tw-cfg-actions', style: { marginLeft: 'auto' } },
        button(fromHome ? '返回模型配置' : '关闭', requestClose, { disabled: saving })))
  }
  if (loadError && !data) {
    return shell(h('div', { className: 'tw-cfg-error' }, loadError),
      h('div', { className: 'tw-cfg-actions', style: { marginLeft: 'auto' } },
        button('重试', () => fetchPage(pageId, lastSelectionRef.current), {}),
        button(fromHome ? '返回模型配置' : '关闭', requestClose, {})))
  }
  if (!data || !draft) {
    return shell(h('div', { className: 'tw-cfg-error' }, '没有可编辑的模型版本。'),
      h('div', { className: 'tw-cfg-actions', style: { marginLeft: 'auto' } },
        button(fromHome ? '返回模型配置' : '关闭', requestClose, {})))
  }

  const kinds = data.kinds || []
  const roles = editorFileRoles(pageId, draft.kind)
  const roleResults = (validation && validation.results) || {}
  const pendingMigration = Boolean(validation ? validation.migrationPending : draft.migrationPending)
  const confirmable = (validation && validation.confirmRequired) || []
  const errors = (validation && validation.errors) || []
  const warnings = (validation && validation.warnings) || []
  const loraErrors = ((validation && validation.loras) || []).filter((item) => item.state !== 'ok')
  const versions = data.versions || []
  const isNewDraft = !draft.id
  const pageLabel = MODEL_PAGE_LABELS[pageId] || data.label || pageId
  const latentRecipeValue = draft.kind === 'latent' ? String(draft.latentRecipe || '') : ''
  const latentPika = draft.kind === 'latent' && latentRecipeValue === 'pika'
  const latentH3 = draft.kind === 'latent' && latentRecipeValue === 'h3'
  const pikaLoRARequired = draft.kind === 'pika' || latentPika

  const messageClass = (result) => {
    if (!result) return 'tw-file-msg'
    return (result.state === 'confirm' || result.state === 'warning'
      || (result.state === 'ok' && result.warning))
      ? 'tw-file-msg warn'
      : 'tw-file-msg'
  }

  const candidates = data.candidates || {}
  const gpuProfile = data.gpuProfile || null
  const recommendedStacks = (data.recommendedStacksByKind && data.recommendedStacksByKind[draft.kind]) || []
  const rankedCandidates = liveRanked
    || (data.rankedCandidatesByKind && data.rankedCandidatesByKind[draft.kind])
    || candidates
  const ckptPath = String((draft.files && draft.files.checkpoint) || '')
  const textEncPath = String((draft.files && draft.files.textEncoder) || '')
  const ckptTier = clientDetectTier(ckptPath)
  const textTier = clientDetectTier(textEncPath)
  const candidateRowsFor = (role, current) => {
    const list = ((rankedCandidates && rankedCandidates[role]) || (candidates && candidates[role]) || []).slice()
    if (current && !list.some((row) => String(row.path).toLowerCase() === String(current).toLowerCase())) {
      list.unshift({ name: pathName(current) + '（当前）', path: current, compatible: 'ok', badge: '' })
    }
    return list
  }
  const optionLabel = (row) => {
    const tags = []
    if (row.source === 'hf') tags.push('HF')
    if (row.badge) tags.push(row.badge)
    const sz = formatBytesShort(row.bytes)
    if (sz) tags.push(sz)
    return tags.length ? row.name + '  [' + tags.join(' · ') + ']' : row.name
  }
  const candidateSelect = (role, current, onChoose) => {
    const rows = candidateRowsFor(role, current)
    const recommendedRows = rows.filter((r) => r.compatible === 'recommended')
    const okRows = rows.filter((r) => r.compatible !== 'recommended' && r.compatible !== 'wrong' && r.compatible !== 'caution')
    const otherRows = rows.filter((r) => r.compatible === 'caution' || r.compatible === 'wrong')
    const usableCount = recommendedRows.length + okRows.length
    const hasGroups = recommendedRows.length > 0 || otherRows.length > 0
    const optionNodes = [
      h('option', { key: 'empty', value: '' },
        rows.length
          ? (usableCount > 0
            ? '从扫描结果选择（' + usableCount + ' 个匹配候选' + (otherRows.length ? ' / ' + otherRows.length + ' 个不推荐' : '') + '）'
            : '未扫到匹配候选（另有 ' + otherRows.length + ' 个不兼容文件）')
          : '没有扫描到候选；可手动填写'),
    ]
    if (hasGroups) {
      if (recommendedRows.length) {
        optionNodes.push(h('optgroup', { key: 'g-rec', label: '★ 推荐 / 配套' },
          recommendedRows.map((row) => h('option', { key: row.path, value: row.path }, optionLabel(row)))))
      }
      if (okRows.length) {
        optionNodes.push(h('optgroup', { key: 'g-ok', label: '其他可用候选' },
          okRows.map((row) => h('option', { key: row.path, value: row.path }, optionLabel(row)))))
      }
      if (otherRows.length) {
        optionNodes.push(h('optgroup', { key: 'g-other', label: '⚠ 不匹配或不兼容（慎选）' },
          otherRows.map((row) => h('option', { key: row.path, value: row.path }, optionLabel(row)))))
      }
    } else {
      for (const row of rows) optionNodes.push(h('option', { key: row.path, value: row.path }, optionLabel(row)))
    }
    const matchedRow = current
      ? rows.find((row) => String(row.path).toLowerCase() === String(current).toLowerCase())
      : null
    return h('select', {
      className: 'tw-cfg-select tw-select',
      value: matchedRow ? matchedRow.path : '',
      disabled: saving,
      title: '从扫描结果中选择文件（也可以继续手动填写）',
      onChange: (event) => onChoose(event.target.value),
    }, optionNodes)
  }

  // Live client-side compatibility hint (updates immediately while editing before Save).
  const liveCombo = (() => {
    if (pageId === 'upscale') return null
    const isIdeogram = isIdeogramKind(pageId, draft.kind)
    if (isIdeogram && ckptPath && (ckptTier === 'int4' || ckptTier === 'nvfp4')) {
      return {
        tone: 'is-error',
        text: 'Ideogram 4.6 仅支持 INT8 或 BF16 主模型，不支持 INT4 或 NVFP4。',
      }
    }
    if (!isIdeogram && (pageId === 'image' || pageId === 'imgedit') && ckptPath && clientIsBadComfyImageNvfp4(ckptPath)) {
      return {
        tone: 'is-error',
        text: '当前选中的 H3-Image NVFP4 属于 ComfyUI / Comfy-Org 格式，Tela 不支持；请换用 Sfumato 校准版（minimax-h3-image-nvfp4.safetensors）或 INT8 / INT4。',
      }
    }
    if (gpuProfile && gpuProfile.supportsNvfp4 === false && (ckptTier === 'nvfp4' || textTier === 'nvfp4')) {
      return {
        tone: 'is-error',
        text: isIdeogram
          ? '当前显卡（' + (gpuProfile.gpuName || gpuProfile.arch) + '）不支持 NVFP4（仅 RTX 50 Blackwell / PRO 6000 / GB10 可运行）；请改选 INT8 或 BF16。'
          : '当前显卡（' + (gpuProfile.gpuName || gpuProfile.arch) + '）不支持 NVFP4（仅 RTX 50 Blackwell / PRO 6000 / GB10 可运行）；请改选 INT8 或 INT4/W4A8。',
      }
    }
    const allowedTiers = isIdeogram ? ['int8', 'bf16'] : ['int8', 'int4', 'nvfp4']
    if (ckptTier && textTier && allowedTiers.includes(ckptTier) && allowedTiers.includes(textTier)) {
      if (ckptTier === textTier) {
        return {
          tone: 'is-ok',
          text: '当前组合已对齐：' + ckptTier.toUpperCase() + ' 主模型 + ' + textTier.toUpperCase() + ' 文本编码器' + ((ckptTier === 'int8' || ckptTier === 'bf16') ? '（LoRA 可用 fold）' : '（LoRA 请用 branch）') + '。',
        }
      }
      const matchingEncoder = ((rankedCandidates && rankedCandidates.textEncoder) || [])
        .find((r) => r.compatible !== 'wrong' && r.tier === ckptTier)
      return {
        tone: 'is-warn',
        text: '当前为跨档位混配：主模型 ' + ckptTier.toUpperCase() + ' + 文本编码器 ' + textTier.toUpperCase() + '（Tela 允许混配，但同档位配套显存与速度更均衡）。',
        alignEncoder: matchingEncoder || null,
      }
    }
    return null
  })()

  const recommendedStackSection = recommendedStacks.length ? h('div', { className: 'tw-cfg-section' },
    h('div', { className: 'tw-cfg-section-head' },
      h('div', { className: 'tw-cfg-section-title' }, '推荐套组（一键填入本地文件）'),
      h('div', { className: 'tw-cfg-section-hint' }, gpuProfile && (gpuProfile.gpuName || gpuProfile.vramGB)
        ? (uiLang === 'en' ? gpuProfile.reasonEn : gpuProfile.reason)
        : '点击卡片可一次性填入同档位主模型、文本编码器与默认 VAE；之后仍可自由微调')),
    h('div', { className: 'tw-stack-grid' + (recommendedStacks.length === 2 ? ' cols-2' : '') },
      recommendedStacks.map((stack) => {
        const missingLabels = (stack.missingRoles || []).map((r) => MODEL_ROLE_LABELS[r] || r)
        const statusPill = !stack.supported
          ? h('span', { className: 'tw-cfg-pill warn' }, '显卡不支持')
          : (stack.ready
            ? h('span', { className: 'tw-cfg-pill ok' }, '本机齐全')
            : (stack.partial
              ? h('span', { className: 'tw-cfg-pill warn' }, '缺 ' + missingLabels.length + ' 项')
              : h('span', { className: 'tw-cfg-pill' }, '未下载')))
        const actionHint = !stack.supported
          ? '仅 RTX 50 / Blackwell'
          : (stack.ready
            ? '点击一键填入 →'
            : (stack.partial
              ? '缺少：' + missingLabels.join(uiLang === 'en' ? ', ' : '、')
              : '目录未扫到该档位文件'))
        const disabled = saving || !stack.supported || (!stack.ready && !stack.partial)
        return h('button', {
          key: 'stack-' + stack.id,
          type: 'button',
          disabled,
          className: 'tw-stack-card' + (stack.recommended ? ' is-recommended' : '') + (disabled ? ' is-disabled' : ''),
          title: uiLang === 'en' ? stack.summaryEn : stack.summary,
          onClick: () => applyRecommendedStack(stack),
        },
        h('div', { className: 'tw-stack-head' },
          h('span', { className: 'tw-stack-title' }, uiLang === 'en' ? stack.labelEn : stack.label),
          stack.recommended ? h('span', { className: 'tw-cfg-pill latent' }, '本机推荐') : null),
        h('div', { className: 'tw-stack-desc' }, uiLang === 'en' ? stack.summaryEn : stack.summary),
        h('div', { className: 'tw-stack-foot' },
          statusPill,
          h('span', { style: { color: stack.ready ? c.brand : c.text2 } }, actionHint)))
      })),
    pairingNote
      ? h('div', { className: 'tw-combo-banner is-ok' }, pairingNote)
      : null,
    liveCombo && !(pairingNote && liveCombo.tone === 'is-ok')
      ? h('div', { className: 'tw-combo-banner ' + liveCombo.tone },
          h('span', { style: { flex: '1 1 220px' } }, liveCombo.text),
          liveCombo.alignEncoder
            ? h('button', {
                type: 'button',
                className: 'tw-file-btn',
                style: { height: 28, padding: '0 10px', fontSize: 12 },
                disabled: saving,
                onClick: () => alignTextEncoderToCheckpoint(liveCombo.alignEncoder.path),
              }, '对齐为 ' + ckptTier.toUpperCase() + ' 编码器')
            : null)
      : null)
    : null

  const roleField = (item) => {
    const role = item.role
    const isIdeogram = isIdeogramKind(pageId, draft.kind)
    const smallEncoderSelected = !isIdeogram && /(?:^|[_-])(?:2|4|8)b(?:[_.-]|$)/i.test(pathName((draft.files && draft.files.textEncoder) || ''))
    const isRequired = role === 'platoKey' ? smallEncoderSelected : Boolean(item.required)
    const label = (isIdeogram && role === 'imageVae') ? 'VAE（Flux.2）' : (MODEL_ROLE_LABELS[role] || role)
    const current = String((draft.files && draft.files[role]) || '')
    const result = roleResults[role]
    const resultMessage = result && (result.message || result.warning)
    const nvfp4Disabled = gpuProfile && gpuProfile.supportsNvfp4 === false
    const quantTextOptions = [
      ['', uiLang === 'en' ? 'Follow global / auto' : '跟随全局 / auto'],
      ['auto', 'auto'],
      ['int8', 'int8'],
      ['w4a16', uiLang === 'en' ? 'w4a16 (online repack from INT8)' : 'w4a16（INT8 在线重打包）'],
      ['w4a8', uiLang === 'en' ? 'w4a8 (pre-baked INT4 file)' : 'w4a8（预烘焙 INT4 文件）'],
      ['int4', uiLang === 'en' ? 'int4 (same as W4A8 file)' : 'int4（同预烘焙 W4A8）'],
      ['nvfp4', nvfp4Disabled ? (uiLang === 'en' ? 'nvfp4 (Blackwell only)' : 'nvfp4（当前显卡不支持）') : 'nvfp4'],
      ['nvfp4a8', nvfp4Disabled ? (uiLang === 'en' ? 'nvfp4a8 (Blackwell only)' : 'nvfp4a8（当前显卡不支持）') : 'nvfp4a8'],
      ['bf16', 'bf16'],
    ]
    return h('div', { key: 'role-' + role, className: 'tw-file-field' },
      h('div', { className: 'tw-file-label' },
        h('span', null, label),
        h('span', { className: 'tw-cfg-note' }, isRequired ? '必需' : '可选')),
      candidateSelect(role, current, (value) => setFile(role, value)),
      role === 'imageVae' && pageId === 'image' && !isIdeogram
        ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11, color: c.text2 } },
            h('span', null, uiLang === 'en' ? 'Optional: leave empty or use auto (falls back to Video VAE).' : '可选：留空或填 auto（找不到 2D 图片 VAE 时回退 Video VAE）。'),
            h('button', {
              type: 'button', className: 'tw-file-btn', style: { height: 24, padding: '0 8px', fontSize: 11 },
              disabled: saving,
              onClick: () => setFile('imageVae', 'auto'),
            }, uiLang === 'en' ? 'Use auto' : '设为 auto'),
            current ? h('button', {
              type: 'button', className: 'tw-file-btn', style: { height: 24, padding: '0 8px', fontSize: 11 },
              disabled: saving,
              onClick: () => setFile('imageVae', ''),
            }, uiLang === 'en' ? 'Clear' : '清空') : null)
        : null,
      role === 'platoKey'
        ? h('div', { style: { fontSize: 11, color: smallEncoderSelected ? c.warn : c.text2, lineHeight: 1.6 } },
            smallEncoderSelected
              ? (uiLang === 'en' ? 'Required for 2B/4B/8B small text encoder (plato_keys/).' : '已选择 2B/4B/8B 小型文本编码器，必须配置对应 Plato Key（plato_keys/ 目录）。')
              : (uiLang === 'en' ? 'Only required when using a 2B/4B/8B encoder instead of 32B.' : '仅使用 2B/4B/8B 小型编码器时需要；32B 编码器可留空。'))
        : null,
      role === 'textEncoder'
        ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11.5 } },
            h('span', { style: { color: c.text2 } }, uiLang === 'en' ? 'Encoder quant (text)' : '编码器量化（text）'),
            h('select', {
              className: 'tw-cfg-select',
              value: String(draft.quantText || ''),
              disabled: saving,
              style: { maxWidth: 260, height: 28, fontSize: 12 },
              onChange: (event) => touch(Object.assign({}, draft, { quantText: event.target.value })),
            }, quantTextOptions.map(([val, text]) => h('option', {
              key: val || 'default',
              value: val,
              disabled: nvfp4Disabled && (val === 'nvfp4' || val === 'nvfp4a8'),
            }, text))))
        : null,
      (pageId === 'imgedit' || pageId === 'repaint') && role === 'videoVae'
        ? h('div', { style: { fontSize: 11, color: c.text2, lineHeight: 1.6 } },
            '非 Ideogram 图生图/重绘必填：视频 VAE 用于编码参考素材，保存前会检查。')
        : null,
      h('div', { className: 'tw-file-row' },
        h('input', {
          className: 'tw-file-input',
          value: current,
          placeholder: isRequired ? '输入完整路径或 HF / Civitai URL' : '可留空（或填 HF / Civitai URL）',
          title: current,
          disabled: saving,
          onChange: (event) => setFile(role, event.target.value),
        }),
        h('button', {
          type: 'button', className: 'tw-file-btn',
          disabled: saving || picking === role + ':',
          onClick: () => pickRoleFile(role),
        }, picking === role + ':' ? '选择中…' : '选择文件')),
      resultMessage
        ? h('div', { className: messageClass(result) }, resultMessage)
        : null,
      !isIdeogram && (pageId === 'image' || pageId === 'imgedit') && draft.kind !== 'ref2va' && role === 'checkpoint'
        ? h('div', { style: { fontSize: 11, color: c.warn, lineHeight: 1.6 } },
            '提醒：NVFP4 H3-Image 主模型只能用 Tela 支持清单里的 Sfumato 版本；普通 ComfyUI / Comfy-Org NVFP4 H3-Image 主模型不能用于 Tela。')
        : null)
  }

  const loraList = draft.loras || []
  const localRefAllowed = draft.kind !== 'ideogram4'
    && pageId !== 'image' && pageId !== 'imgedit' && pageId !== 'upscale'
  const refAllowed = validation && validation.pageId === pageId && validation.kind === draft.kind
    ? Boolean(validation.supportsRefLora)
    : localRefAllowed
  const loraVariantHint = pageId === 'fl' || pageId === 'ref'
    ? '请确认文件变体与当前页面匹配：首尾帧用 FL2VA，参考图用 Ref2VA（LoRA 变体不会自动拦截）。'
    : ''
  const loraRefHint = refAllowed ? ' （强度支持 0 或负数；:ref 仅标准 LoRA、最多 1 个）' : ''
  const loraSection = pageId === 'upscale' ? null : h('div', { className: 'tw-cfg-section' },
    h('div', { className: 'tw-cfg-section-head' },
      h('div', { className: 'tw-cfg-section-title' }, pikaLoRARequired ? 'LoRA（至少一个 Pika）' : 'LoRA（可选）'),
      h('div', { className: 'tw-cfg-section-hint' }, (pikaLoRARequired
        ? 'Pika 配方需要至少一个文件名包含 Pika 的 LoRA；其它 LoRA 可以继续添加。' + loraVariantHint
        : '每个 LoRA 单独填写路径；不需要就留空。' + loraVariantHint), loraRefHint || null),
      h('button', {
        type: 'button', className: 'tw-file-btn', disabled: saving,
        onClick: () => updateLoras(loraList.concat([{ path: '', strength: 1, apply: 'fold' }])),
      }, '＋ 添加 LoRA')),
    loraList.length
      ? loraList.map((row, index) => {
        const applyModes = refAllowed || row.apply === 'ref' ? ['fold', 'branch', 'ref'] : ['fold', 'branch']
        const refUsedElsewhere = loraList.some((other, i) => i !== index && other && other.apply === 'ref')
        return h('div', { key: 'lora-' + index, className: 'tw-lora-card' },
          candidateSelect('lora', row.path || '', (value) => {
            const next = loraList.slice()
            next[index] = Object.assign({}, next[index], loraPathPatch(row, value, refAllowed))
            updateLoras(next)
          }),
          h('div', { className: 'tw-lora-row' },
            h('input', {
              className: 'tw-file-input', value: row.path || '',
              placeholder: 'LoRA 完整路径或 HF / Civitai URL', title: row.path || '',
              disabled: saving,
              onChange: (event) => {
                const next = loraList.slice()
                next[index] = Object.assign({}, row, loraPathPatch(row, event.target.value, refAllowed))
                updateLoras(next)
              },
            }),
            h('button', {
              type: 'button', className: 'tw-file-btn',
              disabled: saving || picking === 'lora:' + index,
              onClick: () => pickRoleFile('lora', index),
            }, picking === 'lora:' + index ? '选择中…' : '选择文件')),
          h('div', { className: 'tw-lora-row' },
            h('span', { className: 'tw-cfg-note' }, '强度'),
            h('input', {
              className: 'tw-lora-control', value: String(row.strength === undefined ? 1 : row.strength),
              inputMode: 'decimal', title: 'LoRA 强度（支持正数、0 临时停用、负数）', placeholder: '1', disabled: saving,
              onChange: (event) => {
                const next = loraList.slice()
                next[index] = Object.assign({}, next[index], { strength: event.target.value })
                updateLoras(next)
              },
            }),
            h('span', { className: 'tw-cfg-note' }, '应用'),
            h('select', {
              className: 'tw-lora-control', value: draft.kind === 'pih3' ? 'fold' : (row.apply || 'fold'),
              title: draft.kind === 'pih3'
                ? 'pi-H3 1.5 LoRA overlay 强制使用 fold（需 INT8/BF16 主模型）'
                : (row.apply === 'ref' ? ':ref 参考行通道（单槽，仅标准 LoRA）' : '应用方式'),
              disabled: saving || draft.kind === 'pih3', style: { width: 92 },
              onChange: (event) => {
                const next = loraList.slice()
                next[index] = Object.assign({}, next[index], { apply: event.target.value })
                updateLoras(next)
              },
            }, applyModes.map((value) => h('option', {
              key: value,
              value,
              disabled: value === 'ref' && (!refAllowed || (refUsedElsewhere && row.apply !== 'ref')),
            }, value))),
            h('span', { style: { flex: 1 } }),
            h('button', {
              type: 'button', className: 'tw-file-btn',
              style: { color: c.error }, disabled: saving,
              onClick: () => updateLoras(loraList.filter((_, i) => i !== index)),
            }, '移除')))
      })
        : h('div', { className: 'tw-cfg-note' }, '没有添加 LoRA。'),
    loraErrors.flatMap((item, index) => {
      const messages = Array.isArray(item.messages) && item.messages.length
        ? item.messages
        : [item.message || 'LoRA 无效']
      return messages.map((message, msgIndex) => h('div', {
        key: 'lora-error-' + index + '-' + msgIndex, className: 'tw-cfg-error',
      }, message + '：' + pathName(item.path || '')))
    }))

  const showParams = pageId === 'fl' || pageId === 'ref'
  const ordinaryH3 = showParams && draft.kind === 'standard'
  const fastH3Kind = showParams && draft.kind === 'fasth3'
  const anyflow2Kind = showParams && draft.kind === 'anyflow2'
  const lightx2vKind = showParams && draft.kind === 'lightx2v'
  const pih3Kind = showParams && draft.kind === 'pih3'
  const pikaH3 = showParams && draft.kind === 'pika'
  const scheduleMode = String(draft.scheduleMode || (fastH3Kind ? 'auto' : ''))
  const standardModeReady = !ordinaryH3 || ['steps', 'sigma'].includes(scheduleMode)
  const dwdUi = (zh, en) => (uiLang === 'en' ? en : zh)
  const dwdAdapterName = pathName(draft.files && draft.files.dwdAdapter).toLowerCase()
  const dwdMatch = /(\d+)[\s_-]*step/.exec(dwdAdapterName)
  const dwdInferredSteps = dwdMatch && Number(dwdMatch[1]) >= 1 && Number(dwdMatch[1]) <= 64
    ? Number(dwdMatch[1]) : 0
  const dwdExplicitSteps = String(draft.dwdSteps === undefined || draft.dwdSteps === null ? '' : draft.dwdSteps).trim()
  const dwdSteps = dwdExplicitSteps
    ? (['2', '4', '8'].includes(dwdExplicitSteps) ? Number(dwdExplicitSteps) : 0)
    : dwdInferredSteps
  const dwdChoice = (step, label) => h('label', {
    key: 'dwd-step-' + step,
    style: {
      display: 'inline-flex', alignItems: 'center', gap: 6,
      cursor: 'pointer', color: c.text, fontSize: 12.5,
      opacity: saving ? 0.55 : 1,
    },
  },
  h('input', {
    type: 'radio', name: 'tw-dwd-step', value: String(step),
    checked: dwdSteps === Number(step), disabled: saving,
    accentColor: c.brand,
    onChange: () => setDwdStep(step),
  }), h('span', null, label))
  const PIKA_DEFAULT_SIGMA = '1.0, 0.972973, 0.923077, 0.8, 0.571429, 0.333333, 0.0'
  const hideStepField = draft.kind === 'latent' || draft.kind === 'dwd' || draft.kind === 'pika'
    || (ordinaryH3 && scheduleMode !== 'steps')
  const stepHint = draft.kind === 'latent'
    ? (latentPika
      ? 'Pika 二采：固定使用 Tela 默认 Pika 6步，不需要填写步数或 Sigma'
      : (latentH3
        ? '二采总步数由上方方案决定；不需要覆盖默认值时留空即可'
        : '请先选择二采配方'))
    : (draft.kind === 'dwd'
      ? dwdUi('Pi-H3 1.5（DWD）：选择 2、4 或 8 步，其它采样参数固定', 'Pi-H3 1.5 (DWD): choose 2, 4, or 8 steps; other sampling settings are fixed')
      : (draft.kind === 'pika'
        ? 'Pika H3：固定使用 Tela 默认 Pika 6步，不需要填写步数或 Sigma'
        : (ordinaryH3
          ? (scheduleMode === 'steps'
            ? '按步数：Tela 按步数和 shift 生成调度，步数必填'
            : (scheduleMode === 'sigma'
              ? '手动 Sigma：按下方 Sigma 运行，步数由列表长度决定'
              : '请先选择调度方案'))
          : '不需要覆盖默认值时留空即可')))
  const scheduleModeHint = scheduleMode === 'steps'
    ? '适合其他 H3 或没有固定 Sigma 的 LoRA；必须填写步数。'
    : (scheduleMode === 'sigma'
      ? '适合自带 Sigma 列表的 LoRA 或 H3 底模；请填写下方 Sigma 值。'
      : 'Pika LoRA 版本请使用 Pika H3 类型；其他 H3 请选择按步数或手动 Sigma。')
  const scheduleModeSection = ordinaryH3 ? h('div', { style: { display: 'grid', gap: 6 } },
    field('调度方案（必选）', h('select', {
      className: 'tw-cfg-select', value: scheduleMode, disabled: saving,
      onChange: (event) => setScheduleMode(event.target.value),
    }, [
      h('option', { key: 'blank', value: '' }, '请选择调度方案'),
      h('option', { key: 'steps', value: 'steps' }, '按步数'),
      h('option', { key: 'sigma', value: 'sigma' }, '手动 Sigma'),
    ])),
    h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } }, scheduleModeHint)) : null
  const scheduleFieldGrid = h('div', { className: 'tw-cfg-grid-2', style: { gap: 10 } },
    field(draft.kind === 'dwd'
      ? '采样方式（Pi-H3 DWD 使用 piflow）'
      : '采样方式（不填使用默认值 lcm）', h('select', {
      className: 'tw-cfg-select', value: draft.params.sampler || '', disabled: saving,
      onChange: (event) => setParam('sampler', event.target.value),
    }, MODEL_SAMPLERS.map((name) => h('option', { key: name, value: name }, name || '默认（lcm）')))),
    hideStepField ? null : field(scheduleMode === 'steps'
      ? '步数（必填；Tela 按步数和 shift 生成）'
      : '步数（不填使用 Tela 默认值）', h('input', {
        className: 'tw-cfg-input', value: draft.params.steps || '', inputMode: 'numeric',
        disabled: saving,
        onChange: (event) => setParam('steps', event.target.value),
      })),
    field('CFG（不填使用默认值 1.0）', h('input', {
      className: 'tw-cfg-input', value: draft.params.cfg || '', inputMode: 'decimal',
      disabled: saving,
      onChange: (event) => setParam('cfg', event.target.value),
    })),
    field('shift（视频 / 音频，不填使用默认值 12/3）', h('input', {
      className: 'tw-cfg-input', value: draft.params.shift || '',
      disabled: saving,
      onChange: (event) => setParam('shift', event.target.value),
    })))
  const sparkField = h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, color: c.text2, cursor: 'pointer' } },
    h('input', {
      type: 'checkbox', checked: (draft.params.spark || 'on') !== 'off',
      disabled: saving, accentColor: c.brand,
      onChange: (event) => setParam('spark', event.target.checked ? 'on' : 'off'),
    }), '加速开关（spark）')
  const dwdStepBlock = h('div', { style: { display: 'grid', gap: 8 } },
    field(dwdUi('DWD 步数方案', 'DWD step count'), h('div', { style: { display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' } },
      dwdChoice('2', dwdUi('2 步', '2 steps')),
      dwdChoice('4', dwdUi('4 步', '4 steps')),
      dwdChoice('8', dwdUi('8 步', '8 steps')))),
    !dwdExplicitSteps && !dwdInferredSteps ? h('div', { className: 'tw-cfg-error', style: { lineHeight: 1.7 } },
      dwdUi('未能从适配器文件名识别步数，请在上方显式选择 2、4 或 8 步。',
        'Cannot infer step count from the adapter filename; select 2, 4, or 8 above.')) : null,
    h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } },
      dwdUi('步数只控制 piflow 采样曲线，不会替换 DWD Adapter 文件；未手动选择时按适配器文件名（如 4step）推断。',
        'Step count only controls the piflow schedule and never replaces the DWD adapter file; defaults to the adapter filename (e.g. 4step) unless chosen manually.')),
    h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } },
      dwdUi('固定配方：采样方式 piflow；步数 ', 'Fixed recipe: sampler piflow; steps ')
      + (dwdSteps ? (uiLang === 'en' ? dwdSteps : dwdSteps + ' 步') : dwdUi('待选择', 'not selected'))
      + dwdUi('；CFG 1.0；shift 12/3。', '; CFG 1.0; shift 12/3.')))
  const pikaScheduleBlock = h('div', { style: { display: 'grid', gap: 8 } },
    h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } },
      '固定调度：Tela 默认 Pika 6步；采样方式 lcm；步数 6；CFG 1.0；shift 12/3。'),
    h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } },
      '不需要填写步数、Sigma 或调度方案。更换底模或额外 LoRA 时仍使用同一套 Pika 调度。'))
  const pikaLatentScheduleBlock = h('div', { style: { display: 'grid', gap: 8 } },
    h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } },
      '固定调度：Tela 默认 Pika 6步；二采总步数 6；采样方式 lcm；CFG 1.0；shift 12/3。'),
    h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } },
      '不需要填写步数或 Sigma；潜空间放大器继续使用。'))
  const fastH3ScheduleBlock = fastH3Kind ? h('div', { style: { display: 'grid', gap: 8 } },
    field(dwdUi('FastH3 调度模式', 'FastH3 schedule mode'), h('select', {
      className: 'tw-cfg-select', value: ['steps', 'sigma'].includes(scheduleMode) ? scheduleMode : 'auto', disabled: saving,
      onChange: (event) => setScheduleMode(event.target.value),
    }, [
      h('option', { key: 'auto', value: 'auto' }, dwdUi('自动（使用权重自带 PDD 曲线，推荐）', 'Auto (use checkpoint embedded PDD sigmas, recommended)')),
      h('option', { key: 'steps', value: 'steps' }, dwdUi('手动步数', 'Manual steps')),
      h('option', { key: 'sigma', value: 'sigma' }, dwdUi('手动 Sigma', 'Manual Sigma')),
    ])),
    scheduleMode === 'auto' || !['steps', 'sigma'].includes(scheduleMode)
      ? h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } },
          dwdUi('自动模式仅写入 cfg=1.0 和 spark，不写 steps/knots/shift/sampler，以便 Tela 自动启用权重自带的 8 步 pdd_sigmas。',
            'Auto mode writes only cfg=1.0 and spark (omits steps/knots/shift/sampler) so Tela activates the checkpoint embedded pdd_sigmas automatically.'))
      : (scheduleMode === 'steps'
        ? field(dwdUi('步数', 'Steps'), h('input', {
            className: 'tw-cfg-input', value: draft.params.steps || '', inputMode: 'numeric', placeholder: '8', disabled: saving,
            onChange: (event) => setParam('steps', event.target.value),
          }))
        : field(dwdUi('Sigma 值', 'Sigma knots'), h('input', {
            className: 'tw-cfg-input', value: draft.params.knots || '', disabled: saving,
            onChange: (event) => setParam('knots', event.target.value),
          })))) : null
  const anyflow2ScheduleBlock = anyflow2Kind ? h('div', { style: { display: 'grid', gap: 8 } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
      h('span', { className: 'tw-cfg-note' }, dwdUi('推荐步数：', 'Recommended steps:')),
      ...[4, 6, 8].map((n) => h('button', {
        key: 'af-' + n, type: 'button', className: 'tw-file-btn',
        style: {
          height: 28, padding: '0 10px', fontSize: 12,
          borderColor: String(draft.params.steps || '4') === String(n) ? c.brand : undefined,
          color: String(draft.params.steps || '4') === String(n) ? c.brand : undefined,
        },
        disabled: saving,
        onClick: () => setParam('steps', String(n)),
      }, n + (uiLang === 'en' ? ' steps' : ' 步')))),
    h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } },
      dwdUi('固定配方：euler · CFG 1.0 · shift 12/3；预设写入 steps 由引擎自动生成 basis 调度（INT4/NVFP4 主模型请使用 branch 模式挂载 AnyFlow2 LoRA，且不可与 Pika/DWD/PDD 头叠用）。',
        'Fixed recipe: euler · CFG 1.0 · shift 12/3; writes steps so Tela builds the horizon_basis schedule automatically (use :branch on INT4/NVFP4 checkpoints; never stack with Pika/DWD/PDD LoRAs).'))) : null
  const lightx2vScheduleBlock = lightx2vKind ? h('div', { style: { display: 'grid', gap: 8 } },
    h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } },
      dwdUi('固定配方：euler · CFG 1.0 · shift 6/3 · 官方 8 步 Sigma 曲线（' + LIGHTX2V_KNOTS + '）。',
        'Fixed recipe: euler · CFG 1.0 · shift 6/3 · official 8-step knots (' + LIGHTX2V_KNOTS + ').'))) : null
  const pih3ScheduleBlock = pih3Kind ? h('div', { style: { display: 'grid', gap: 8 } },
    field(dwdUi('pi-H3 步数方案', 'pi-H3 step count'), h('div', { style: { display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' } },
      ...[2, 4, 8].map((n) => h('label', {
        key: 'pih3-step-' + n,
        style: { display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', color: c.text, fontSize: 12.5 },
      },
      h('input', {
        type: 'radio', name: 'tw-pih3-step', value: String(n),
        checked: String(draft.params.steps || '4') === String(n), disabled: saving,
        accentColor: c.brand,
        onChange: () => setParam('steps', String(n)),
      }), h('span', null, n + (uiLang === 'en' ? ' steps' : ' 步')))))),
    h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } },
      dwdUi('固定配方：piflow · CFG 1.0 · shift 12/3；pi-H3 LoRA overlay 强制使用 fold 模式（仅 INT8/BF16 pruned 主模型）并保留 Video VAE。',
        'Fixed recipe: piflow · CFG 1.0 · shift 12/3; pi-H3 LoRA overlay forces :fold (INT8/BF16 pruned checkpoint only) and keeps the Video VAE.'))) : null
  const paramSection = showParams ? h('div', { className: 'tw-cfg-section' },
    h('div', { className: 'tw-cfg-section-head' },
      h('div', { className: 'tw-cfg-section-title' }, '调度'),
      h('div', { className: 'tw-cfg-section-hint' }, stepHint)),
    scheduleModeSection,
    ordinaryH3
      ? (standardModeReady ? scheduleFieldGrid : null)
      : (fastH3Kind
        ? fastH3ScheduleBlock
        : (anyflow2Kind
          ? anyflow2ScheduleBlock
          : (lightx2vKind
            ? lightx2vScheduleBlock
            : (pih3Kind
              ? pih3ScheduleBlock
              : (draft.kind === 'dwd'
                ? dwdStepBlock
                : (draft.kind === 'pika'
                  ? pikaScheduleBlock
                  : (draft.kind === 'latent'
                    ? (latentPika ? pikaLatentScheduleBlock : (latentH3 ? scheduleFieldGrid : null))
                    : scheduleFieldGrid))))))),
    sparkField
  ) : null
  const sigmaInput = h('input', {
    className: 'tw-cfg-input', value: draft.params.knots || '',
    disabled: saving,
    onChange: (event) => setParam('knots', event.target.value),
  })
  let sigmaSection = null
  if (showParams && pikaH3) {
    sigmaSection = h('div', { className: 'tw-cfg-section' },
      h('div', { className: 'tw-cfg-section-head' },
        h('div', { className: 'tw-cfg-section-title' }, 'Sigma 值'),
        h('div', { className: 'tw-cfg-section-hint' }, 'Pika 默认 6步')),
      h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } },
        '默认 Sigma：' + PIKA_DEFAULT_SIGMA + '。Pika H3 直接使用这套曲线，不需要填写。'))
  } else if (showParams && ordinaryH3) {
    if (scheduleMode === 'steps') {
      sigmaSection = h('div', { className: 'tw-cfg-section' },
        h('div', { className: 'tw-cfg-section-head' },
          h('div', { className: 'tw-cfg-section-title' }, 'Sigma 值'),
          h('div', { className: 'tw-cfg-section-hint' }, '按步数生成')),
        h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } },
          '当前调度方案按步数和 shift 生成 Sigma，不使用手填 Sigma。'
          + '要使用 LoRA 自带的固定 Sigma，请把调度方案改成「手动 Sigma」。'))
    } else if (scheduleMode === 'sigma') {
      sigmaSection = h('div', { className: 'tw-cfg-section' },
        h('div', { className: 'tw-cfg-section-head' },
          h('div', { className: 'tw-cfg-section-title' }, 'Sigma 值'),
          h('div', { className: 'tw-cfg-section-hint' }, '手动模式必填')),
        field('Sigma 值（手动模式必填）', sigmaInput),
        h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } },
          '用逗号分隔，数字从高到低、最后必须是 0。填写后步数由列表长度决定。'))
    } else {
      sigmaSection = h('div', { className: 'tw-cfg-section' },
        h('div', { className: 'tw-cfg-section-head' },
          h('div', { className: 'tw-cfg-section-title' }, 'Sigma 值')),
        h('div', { className: 'tw-cfg-note' }, '请先选择调度方案。'))
    }
  } else if (showParams && draft.kind === 'dwd') {
    sigmaSection = h('div', { className: 'tw-cfg-section' },
      h('div', { className: 'tw-cfg-section-head' },
        h('div', { className: 'tw-cfg-section-title' }, 'Sigma 值'),
        h('div', { className: 'tw-cfg-section-hint' }, '自动生成')),
      h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } },
        'Sigma 由 piflow 按 pi-H3 1.5 方案自动生成，不需要填写，也没有手动 Sigma 覆盖。'))
  } else if (showParams && latentPika) {
    sigmaSection = h('div', { className: 'tw-cfg-section' },
      h('div', { className: 'tw-cfg-section-head' },
        h('div', { className: 'tw-cfg-section-title' }, 'Sigma 值'),
        h('div', { className: 'tw-cfg-section-hint' }, 'Pika 默认 6步')),
      h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } },
        '默认 Sigma：' + PIKA_DEFAULT_SIGMA + '。Pika 二采直接使用这套曲线，不需要填写。'))
  } else if (showParams && latentH3) {
    sigmaSection = h('div', { className: 'tw-cfg-section' },
      h('div', { className: 'tw-cfg-section-head' },
        h('div', { className: 'tw-cfg-section-title' }, 'Sigma 值'),
        h('div', { className: 'tw-cfg-section-hint' }, '可留空')),
      field('Sigma 值（不填由 Tela 自动生成）', sigmaInput),
      h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7 } },
        '用逗号分隔，数字从高到低、最后必须是 0。留空时由 Tela 自动生成；'
        + '填写时数量必须等于上方总步数加一，否则不能保存。'))
  }

  const isIdeogramDraft = (pageId === 'image' || pageId === 'imgedit' || pageId === 'repaint') && draft.kind === 'ideogram4'
  const showSpecializedSchedule = pageId === 'remake' || pageId === 'scene' || (pageId === 'repaint' && !isIdeogramDraft)
  const showNativeInference = pageId === 'fl' || pageId === 'ref' || showSpecializedSchedule
  const mt = (zh, en) => (uiLang === 'en' ? en : zh)
  const ideogramScheduleSection = isIdeogramDraft ? rawH('div', { className: 'tw-cfg-section' },
    rawH('div', { className: 'tw-cfg-section-head' },
      rawH('div', { className: 'tw-cfg-section-title' }, mt('Ideogram 4.6 采样设置', 'Ideogram 4.6 sampling')),
      rawH('div', { className: 'tw-cfg-section-hint' }, mt('固定 Euler · CFG-free（1.0）', 'Fixed Euler · CFG-free (1.0)'))),
    rawH('div', { className: 'tw-cfg-grid-2', style: { gap: 10 } },
      field(mt('步数（默认 12）', 'Steps (default 12)'), rawH('input', {
        className: 'tw-cfg-input', value: draft.params.steps === undefined ? '12' : draft.params.steps, inputMode: 'numeric',
        placeholder: '12', disabled: saving,
        onChange: (event) => setParam('steps', event.target.value),
      })),
      field(mt('采样方式', 'Sampler'), rawH('input', {
        className: 'tw-cfg-input', value: 'euler', disabled: true, readOnly: true,
      }))),
    rawH('div', { className: 'tw-cfg-note', style: { lineHeight: 1.65 } },
      mt('Ideogram 4.6 使用 12 步 CFG-free Euler，不支持负面提示词与其他采样器；文生图/多参考图编辑/重绘均共用 Qwen3-VL-8B + Flux.2 VAE。',
        'Ideogram 4.6 uses 12-step CFG-free Euler (no negative prompt or other samplers). All image modes share Qwen3-VL-8B + Flux.2 VAE.'))) : null
  const specializedScheduleSection = showSpecializedSchedule ? rawH('details', { className: 'tw-cfg-disclosure' },
    rawH('summary', null, mt('调度与采样参数（默认折叠，保留官方默认）', 'Schedule & sampling params (collapsed, keeps official defaults)')),
    rawH('div', { className: 'tw-cfg-disclosure-body' },
      rawH('div', { className: 'tw-cfg-note', style: { lineHeight: 1.65 } },
        mt('以下参数已预填官方推荐值；非必要请保持默认，清空某项则回退 Tela 默认行为。',
          'Prefilled with official defaults. Leave unchanged unless needed; clearing a field falls back to Tela default.')),
      rawH('div', { className: 'tw-cfg-grid-2', style: { gap: 10 } },
        field(mt('采样方式（sampler）', 'Sampler'), rawH('select', {
          className: 'tw-cfg-select', value: draft.params.sampler || '', disabled: saving,
          onChange: (event) => setParam('sampler', event.target.value),
        }, MODEL_SAMPLERS.map((name) => rawH('option', { key: name, value: name }, name || mt('默认', 'Default'))))),
        field('CFG', rawH('input', {
          className: 'tw-cfg-input', value: draft.params.cfg || '', inputMode: 'decimal',
          placeholder: '1.0', disabled: saving,
          onChange: (event) => setParam('cfg', event.target.value),
        })),
        pageId === 'remake' || pageId === 'scene' ? field(mt('关键帧维持（keyframe-until）', 'Keyframe until'), rawH('input', {
          className: 'tw-cfg-input', value: draft.params['keyframe-until'] || '', inputMode: 'decimal',
          placeholder: '0.9', disabled: saving,
          onChange: (event) => setParam('keyframe-until', event.target.value),
        })) : null,
        pageId === 'remake' || pageId === 'scene' ? field(mt('默认像素量（megapixels）', 'Megapixels'), rawH('input', {
          className: 'tw-cfg-input', value: draft.params.megapixels || '', inputMode: 'decimal',
          placeholder: '0.38', disabled: saving,
          onChange: (event) => setParam('megapixels', event.target.value),
        })) : null,
        pageId === 'remake' || pageId === 'scene' ? field(mt('默认音频模式（audio）', 'Default audio mode'), rawH('select', {
          className: 'tw-cfg-select', value: draft.params.audio || '', disabled: saving,
          onChange: (event) => setParam('audio', event.target.value),
        }, [
          rawH('option', { key: 'auto', value: '' }, mt('默认', 'Default')),
          rawH('option', { key: 'forced', value: 'forced' }, 'forced'),
          rawH('option', { key: 'generate', value: 'generate' }, 'generate'),
          rawH('option', { key: 'none', value: 'none' }, 'none'),
        ])) : null),
      field(mt('Sigma 列表（knots，逗号分隔，降序且以 0 结尾）', 'Sigma knots (comma-separated, descending, ending in 0)'), rawH('input', {
        className: 'tw-cfg-input', value: draft.params.knots || '', disabled: saving,
        onChange: (event) => setParam('knots', event.target.value),
      })),
      rawH('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, color: c.text2, cursor: 'pointer' } },
        rawH('input', {
          type: 'checkbox', checked: (draft.params.spark || 'on') !== 'off',
          disabled: saving, accentColor: c.brand,
          onChange: (event) => setParam('spark', event.target.checked ? 'on' : 'off'),
        }), mt('加速开关（spark）', 'Spark sparse attention')))) : null

  const spectralLockedByKind = Boolean(draft && (draft.kind === 'latent' || pageId === 'repaint'))
  const spectralLockReason = draft && draft.kind === 'latent'
    ? mt('二采每次生成都启用潜空间放大器（latent-upscaler），引擎禁止与 spectral 同用，因此已禁用 on / speed。',
      'Two-stage (latent) always runs the latent upscaler, which the engine forbids with spectral; on / speed are disabled.')
    : mt('重绘每次生成都上传底图（canvas），而 spectral 禁止与 canvas 同用，因此已禁用 on / speed。',
      'Redraw always uploads a canvas image, which the engine forbids with spectral; on / speed are disabled.')
  const spectralUi = draft
    ? analyzeSpectralCompatibility({ pageId, kind: draft.kind, params: draft.params || {} })
    : { active: false, formatError: '', conflicts: [] }
  const spectralProblemMessages = spectralUi.formatError
    ? [spectralUi.formatError]
    : spectralUi.conflicts.map((item) => item.message)
  const spectralFeedback = spectralProblemMessages.length
    ? rawH('div', {
      className: 'tw-cfg-warning',
      style: { marginTop: 10, padding: '8px 10px', borderRadius: 8, fontSize: 12, lineHeight: 1.6 },
    },
      rawH('div', { style: { fontWeight: 600, marginBottom: 4 } },
        mt('spectral 当前组合会被引擎拒绝：', 'The engine will reject this spectral setting:')),
      spectralProblemMessages.map((msg, idx) => h('div', { key: idx }, msg)),
      rawH('div', { style: { marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 8 } },
        button(mt('关闭 spectral', 'Turn off spectral'), () => setParam('spectral', ''), {
          disabled: saving,
          style: { height: 28, padding: '0 10px', fontSize: 12 },
        })))
    : null

  const nativeInferenceSection = showNativeInference ? rawH('details', { className: 'tw-cfg-disclosure' },
    rawH('summary', null, mt('高级推理参数（Tela 原生）', 'Advanced inference params (Tela native)')),
    rawH('div', { className: 'tw-cfg-disclosure-body' },
      rawH('div', { className: 'tw-cfg-note', style: { lineHeight: 1.65 } },
        mt('以下原生参数随本模型版本写入运行时 preset，留空则不传（保持 Tela 默认）；修改后重启引擎生效。',
          'Written into this version runtime preset. Leave blank to keep Tela defaults; restart the engine to apply.')),
      field(mt('负面提示词（prompt-neg）', 'Negative prompt (prompt-neg)'), rawH('textarea', {
        className: 'tw-settings-textarea',
        value: draft.params['prompt-neg'] || '',
        disabled: saving,
        placeholder: mt('留空 = 不传负面提示词；换行会合并为空格', 'Leave empty to omit; newlines are collapsed to spaces'),
        onChange: (event) => setParam('prompt-neg', event.target.value),
      })),
      rawH('div', { className: 'tw-cfg-grid-2', style: { gap: 10 } },
        field(mt('引导策略（guidance）', 'Guidance (--guidance)'), rawH('input', {
          className: 'tw-cfg-input',
          value: draft.params.guidance || '',
          disabled: saving,
          placeholder: 'off / linear / zero-star / apg / tcfg',
          onChange: (event) => setParam('guidance', event.target.value),
        })),
        field(mt('跳层引导（slg）', 'SLG (--slg)'), rawH('input', {
          className: 'tw-cfg-input',
          value: draft.params.slg || '',
          disabled: saving,
          placeholder: 'off / 7,8:scale=2.0:range=0.2..0.8',
          onChange: (event) => setParam('slg', event.target.value),
        })),
        field(mt('频谱加速（spectral）', 'Spectral (--spectral)'), rawH('select', {
          className: 'tw-cfg-select',
          value: draft.params.spectral || '',
          disabled: saving,
          title: mt('支持 lcm / euler / piflow / res_multistep / dpmpp_2m；要求从纯噪声起步，且与二采、重绘、Remake、非线性 guidance、slg、窗口化等互斥',
            'Supports lcm / euler / piflow / res_multistep / dpmpp_2m; requires a pure-noise start and excludes two-stage, redraw, Remake, non-linear guidance, slg, windowing, etc.'),
          onChange: (event) => setParam('spectral', event.target.value),
        }, [
          rawH('option', { key: 'default', value: '' }, mt('默认（不传 / off）', 'Default (omit / off)')),
          rawH('option', { key: 'off', value: 'off' }, 'off'),
          rawH('option', { key: 'on', value: 'on', disabled: spectralLockedByKind }, 'on'),
          rawH('option', { key: 'speed', value: 'speed', disabled: spectralLockedByKind }, 'speed'),
        ])),
        field(mt('步缓存（step-cache）', 'Step cache (--step-cache)'), rawH('select', {
          className: 'tw-cfg-select',
          value: draft.params['step-cache'] || '',
          disabled: saving,
          onChange: (event) => setParam('step-cache', event.target.value),
        }, [
          rawH('option', { key: 'default', value: '' }, mt('默认（不传 / off）', 'Default (omit / off)')),
          rawH('option', { key: 'off', value: 'off' }, 'off'),
          rawH('option', { key: 'reuse', value: 'reuse' }, 'reuse'),
          rawH('option', { key: 'tea', value: 'tea' }, 'tea'),
          rawH('option', { key: 'taylor', value: 'taylor' }, 'taylor'),
          rawH('option', { key: 'reuse+tea', value: 'reuse+tea' }, 'reuse+tea'),
          rawH('option', { key: 'reuse+taylor', value: 'reuse+taylor' }, 'reuse+taylor'),
          rawH('option', { key: 'liteca', value: 'liteca' }, 'liteca'),
        ]))),
      spectralLockedByKind && !spectralProblemMessages.length
        ? rawH('div', { className: 'tw-cfg-note', style: { marginTop: 10, fontSize: 11.5, lineHeight: 1.55 } }, spectralLockReason)
        : null,
      spectralFeedback)) : null

  const migrationRow = pendingMigration
    ? h('div', { className: 'tw-cfg-warning' },
        h('label', { style: { display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer' } },
          h('input', {
            type: 'checkbox', checked: Boolean(confirmMigration),
            disabled: saving, accentColor: c.brand,
            onChange: (event) => { setConfirmMigration(event.target.checked); setDirty(true); setNotice('') },
          }),
          h('span', null, '旧配置已迁移，我已核对这个版本的文件和参数，确认使用。')))
    : null

  const confirmRows = confirmable.length
    ? h('div', { className: 'tw-cfg-warning' },
        h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '请确认这些无法从文件名判断角色的文件：'),
        confirmable.map((item) => h('label', {
          key: 'confirm-' + item.role,
          style: { display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 11.5, color: c.text2, lineHeight: 1.6, cursor: 'pointer', marginTop: 4 },
        },
        h('input', {
          type: 'checkbox', checked: Boolean(confirmRoles[item.role]),
          disabled: saving, accentColor: c.brand,
          onChange: (event) => {
            setConfirmRoles((prev) => Object.assign({}, prev, { [item.role]: event.target.checked }))
            setDirty(true)
          },
        }),
        h('span', null, (MODEL_ROLE_LABELS[item.role] || item.roleLabel || item.role) + '：' + (item.message || '无法确认角色') + ' — ' + (item.path || '')))))
    : null

  const issueRows = errors.length || warnings.length
    ? h('div', { className: 'tw-cfg-section' },
        h('div', { className: 'tw-cfg-section-title' }, '检查信息'),
        errors.map((item, index) => h('div', { key: 'err-' + index, className: 'tw-cfg-error' },
          '✕ ' + (MODEL_ROLE_LABELS[item.role] || item.roleLabel || item.role) + '：' + item.message)),
        warnings.map((item, index) => h('div', { key: 'warn-' + index, className: 'tw-cfg-note' },
          '! ' + (MODEL_ROLE_LABELS[item.role] || item.roleLabel || item.role) + '：' + item.message)))
    : null

  const pageLevel = h('div', { className: 'tw-cfg-level' },
    h('div', { className: 'tw-cfg-level-label' }, '1 · 选择功能'),
    h('div', { className: 'tw-cfg-pages' },
      MODEL_PAGES.map((page) => h('button', {
        key: page.id, type: 'button',
        className: 'tw-cfg-page' + (page.id === pageId ? ' is-active' : ''),
        disabled: saving,
        onClick: () => switchPage(page.id),
      }, page.label))))

  const versionLevel = h('div', { className: 'tw-cfg-level' },
    h('div', { className: 'tw-cfg-level-label' }, '2 · 选择模型版本'),
    h('div', { className: 'tw-cfg-versions' },
      versions.map((version) => h('button', {
        key: version.id, type: 'button',
        className: 'tw-cfg-version' + (draft.id === version.id ? ' is-selected' : ''),
        disabled: saving,
        title: version.name,
        onClick: () => selectExisting(version.id),
      },
      h('span', { className: 'tw-cfg-version-name' }, version.name),
      version.kind === 'latent' ? h('span', { className: 'tw-cfg-pill latent' }, '二采') : null,
      version.id === data.activeVersionId ? h('span', { className: 'tw-cfg-pill ok' }, '当前') : null,
      version.migrationPending ? h('span', { className: 'tw-cfg-pill warn' }, '待确认') : null)),
      isNewDraft
        ? h('div', { className: 'tw-cfg-version is-add is-selected' },
            h('span', { className: 'tw-cfg-version-name' }, draft.name || '新模型版本'),
            h('span', { className: 'tw-cfg-pill warn' }, '未保存'))
        : h('button', {
            type: 'button', className: 'tw-cfg-version is-add', disabled: saving,
            onClick: selectNewVersion,
          }, '＋ 新增模型版本')))

  const actions = []
  if (pageId !== 'upscale') {
    actions.push(button(presetOpen ? '收起预设' : '导入 Tela 预设', toggleTelaPresets, {
      disabled: saving,
      title: '读取本机 Tela 安装目录自带的 presets/*.txt 预设并填入当前草稿',
    }))
  }
  if (!fromHome) {
    if (isNewDraft) {
      actions.push(button('取消新增', cancelNewVersion, {
        disabled: saving, title: '放弃这个尚未保存的新版本',
      }))
    } else {
      if (draft.id !== data.activeVersionId) {
        actions.push(button('设为当前', makeActive, {
          disabled: saving || workRunning || dirty || !validation || !validation.ok,
          title: workRunning ? '任务运行中，完成后再切换当前版本'
            : (dirty ? '请先保存当前修改' : (validation && validation.ok ? '把当前版本设为功能正在使用的版本' : '检查通过后才能设为当前版本')),
        }))
      }
      if (versions.length > 1 && draft.id !== data.activeVersionId) {
        actions.push(button('删除版本', deleteCurrentVersion, {
          disabled: saving || workRunning || dirty,
          title: dirty ? '请先保存当前修改' : (workRunning ? '任务运行中，完成后再删除版本' : '删除这个模型版本（不会删除磁盘文件）'),
          style: {
            color: c.error,
            border: '1px solid color-mix(in srgb, ' + c.error + ' 55%, transparent)',
            background: 'transparent',
          },
        }))
      }
    }
  }

  const latentPlanValue = String(draft.latentPlan || '')
  const latentRecipeChoice = (value, label) => h('label', {
    key: 'latent-recipe-' + value,
    style: { display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', color: c.text, fontSize: 12.5 },
  },
  h('input', {
    type: 'radio', name: 'tw-latent-recipe', value,
    checked: latentRecipeValue === value, disabled: saving,
    accentColor: c.brand,
    onChange: () => setLatentRecipe(value),
  }), h('span', null, label))
  const latentRecipeHint = latentRecipeValue === 'pika'
    ? 'Pika 二采需要 Pika LoRA，固定使用 Tela 默认 Pika 6步；不用填写步数或采样参数。'
    : (latentRecipeValue === 'h3'
      ? '其他 H3 二采按下方总步数方案和采样参数运行。'
      : '必选：Pika LoRA 配方选 Pika 二采；其他配方选其他 H3 二采。')
  const latentRecipeSection = draft.kind === 'latent' ? h('div', { className: 'tw-cfg-section' },
    h('div', { className: 'tw-cfg-section-head' },
      h('div', { className: 'tw-cfg-section-title' }, '二采配方'),
      h('div', { className: 'tw-cfg-section-hint' }, '必填；决定二采调度方式')),
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' } },
      latentRecipeChoice('pika', 'Pika 二采（固定 6步）'),
      latentRecipeChoice('h3', '其他 H3 二采（按步数 / Sigma）')),
    h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7, marginTop: 8 } }, latentRecipeHint))
    : null
  const planChoice = (value, label) => h('label', {
    key: 'latent-plan-' + value,
    style: { display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', color: c.text, fontSize: 12.5 },
  },
  h('input', {
    type: 'radio', name: 'tw-latent-plan', value,
    checked: latentPlanValue === value, disabled: saving,
    accentColor: c.brand,
    onChange: () => setLatentPlan(value),
  }), h('span', null, label))
  const latentPlanHint = latentPlanValue === '6'
    ? '总步数 6；下方调度留空时，Tela 会按步数和 shift 生成调度。'
    : (latentPlanValue === '8'
      ? '总步数设为 8。Tela 不会自动按 8步 LoRA 切换采样方案；如该 LoRA 需要专用采样器或 Sigma 值，请在下方按它的说明填写。'
      : (latentPlanValue === 'custom'
        ? '输入总步数（≥2）；下方调度可留空，Sigma 留空时 Tela 按总步数自动生成。'
        : '必选：请选择 6步二采、8步二采，或自定义总步数。'))
  const latentModeValue = draft.kind === 'latent' ? (String(draft.latentMode || 'split').trim().toLowerCase() || 'split') : 'split'
  const latentModeChoice = (value, label) => h('label', {
    key: 'latent-mode-' + value,
    style: { display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', color: c.text, fontSize: 12.5 },
  },
  h('input', {
    type: 'radio', name: 'tw-latent-mode', value,
    checked: latentModeValue === value, disabled: saving,
    accentColor: c.brand,
    onChange: () => setLatentMode(value),
  }), h('span', null, label))
  const latentModeSection = draft.kind === 'latent' ? h('div', { className: 'tw-cfg-section' },
    h('div', { className: 'tw-cfg-section-head' },
      h('div', { className: 'tw-cfg-section-title' }, '潜空间模式'),
      h('div', { className: 'tw-cfg-section-hint' }, '匹配官方 3D-Conv 与 TaoMate-RefVSR 2K')),
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' } },
      latentModeChoice('split', '拆步二采（S1+S2）'),
      latentModeChoice('refine', '精修二采（refine）'),
      latentModeChoice('upscale_only', '纯放大（不二采）'),
      latentModeChoice('same_size', '同尺寸精修（免模型）'),
      latentModeChoice('refvsr', 'TaoMate-RefVSR 2K')),
    latentModeValue === 'refine' || latentModeValue === 'same_size' || latentModeValue === 'refvsr'
      ? h('div', { className: 'tw-cfg-grid-2', style: { marginTop: 10 } },
          field('去噪强度（denoise）', h('input', {
            className: 'tw-cfg-input', value: draft.latentDenoise || '',
            placeholder: latentModeValue === 'refvsr' ? '默认 0.5' : '0 < d <= 1',
            disabled: saving,
            onChange: (event) => setLatentField('latentDenoise', event.target.value),
          })),
          field(latentModeValue === 'refvsr' ? '二采步数（仅 1 或 2）' : '二采步数（可选）', h('input', {
            className: 'tw-cfg-input', value: draft.latentStepsOverride || '',
            inputMode: 'numeric',
            placeholder: latentModeValue === 'refvsr' ? '默认 2（1/2）' : '默认自动',
            disabled: saving,
            onChange: (event) => setLatentField('latentStepsOverride', event.target.value),
          })),
          field('二采采样器（可选）', h('input', {
            className: 'tw-cfg-input', value: draft.latentSampler || '',
            placeholder: latentModeValue === 'refvsr' ? '默认 euler' : '留空跟随默认',
            disabled: saving,
            onChange: (event) => setLatentField('latentSampler', event.target.value),
          })),
          field('Spark 预热比例（可选）', h('input', {
            className: 'tw-cfg-input', value: draft.latentSparkWarmup || '',
            placeholder: '0..1',
            disabled: saving,
            onChange: (event) => setLatentField('latentSparkWarmup', event.target.value),
          })))
      : (latentModeValue === 'split'
          ? h('div', { className: 'tw-cfg-grid-2', style: { marginTop: 10 } },
              field('自定义分割 sigma（可选）', h('input', {
                className: 'tw-cfg-input', value: draft.latentSplitSigma || '',
                placeholder: '0 < sigma < 1',
                disabled: saving,
                onChange: (event) => setLatentField('latentSplitSigma', event.target.value),
              })),
              field('二采采样器（可选）', h('input', {
                className: 'tw-cfg-input', value: draft.latentSampler || '',
                placeholder: '留空跟随默认',
                disabled: saving,
                onChange: (event) => setLatentField('latentSampler', event.target.value),
              })))
          : h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7, marginTop: 8 } },
              '纯放大仅执行潜空间放大，不做二采去噪；不可与 DWD 适配器同用，但可与 ControlNet 共存。')),
    latentModeValue === 'same_size'
      ? h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7, marginTop: 6 } },
          '同尺寸精修使用 none:denoise=... 免权重原地精修，支持窗口化长视频；请留空潜空间放大器文件。')
      : null,
    latentModeValue === 'refvsr'
      ? h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7, marginTop: 6 } },
          'TaoMate-RefVSR 2K 通过 spatial_residual 张量自动识别，不要求文件名包含 latent_upscaler；严禁 S1+S2，步数仅允许 1 或 2。')
      : null)
    : null
  const latentPlanSection = draft.kind === 'latent' && latentRecipeValue === 'h3' && latentModeValue === 'split' ? h('div', { className: 'tw-cfg-section' },
    h('div', { className: 'tw-cfg-section-head' },
      h('div', { className: 'tw-cfg-section-title' }, '二采总步数方案'),
      h('div', { className: 'tw-cfg-section-hint' }, '必填；生成页的一采/二采拆分以此总步数为准')),
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' } },
      planChoice('6', '6步二采'),
      planChoice('8', '8步二采'),
      h('label', {
        key: 'latent-plan-custom',
        style: { display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', color: c.text, fontSize: 12.5 },
      },
      h('input', {
        type: 'radio', name: 'tw-latent-plan', value: 'custom',
        checked: latentPlanValue === 'custom', disabled: saving,
        accentColor: c.brand,
        onChange: () => setLatentPlan('custom'),
      }),
      h('span', null, '自定义'),
      h('input', {
        className: 'tw-cfg-input', value: draft.latentCustomSteps || '',
        inputMode: 'numeric', placeholder: '总步数',
        disabled: saving || latentPlanValue !== 'custom',
        style: { width: 92, display: 'inline-block' },
        'aria-label': '自定义二采总步数',
        onChange: (event) => setLatentCustomSteps(event.target.value),
      }))),
    h('div', { className: 'tw-cfg-note', style: { lineHeight: 1.7, marginTop: 8 } }, latentPlanHint))
    : null

  const passThroughKeys = draft.kind === 'standard' ? listPassThroughParamKeys(draft.params) : []
  const unknownFamilies = (data.discovery && Array.isArray(data.discovery.unknownFamilies))
    ? data.discovery.unknownFamilies
    : []
  const unknownFamilyBanner = unknownFamilies.length > 0
    ? h('div', {
        className: 'tw-combo-banner is-warn',
        style: { marginTop: 10 },
      },
      h('span', null,
        uiLang === 'en'
          ? 'Running Tela engine reports model families not yet profiled by this plugin: '
            + unknownFamilies.map((f) => {
                const caps = Object.keys(f.capabilities || {}).filter((k) => f.capabilities[k])
                return f.family + (caps.length ? ' (' + caps.join(', ') + ')' : '')
              }).join(', ')
            + '. You can import a shipped Tela preset or confirm files under the generic mode to try them.'
          : '当前运行中的 Tela 引擎报告了插件尚未内置适配的新模型家族：'
            + unknownFamilies.map((f) => {
                const caps = Object.keys(f.capabilities || {}).filter((k) => f.capabilities[k])
                return f.family + (caps.length ? '（' + caps.join(' / ') + '）' : '')
              }).join('、')
            + '。可在通用模式下导入 Tela 预设或手动确认文件先行试用。'))
    : null
  const telaPresetPanel = presetOpen
    ? h('div', {
        className: 'tw-cfg-note',
        style: {
          padding: '10px 12px', marginTop: 10, borderRadius: 8,
          border: '1px solid ' + c.border, background: c.layer2,
          display: 'grid', gap: 8,
        },
      },
      h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
        h('strong', { style: { color: c.text, fontSize: 12.5 } },
          uiLang === 'en' ? 'Import shipped Tela preset (fills draft only)' : '导入本机 Tela 自带预设（仅填入草稿）'),
        h('span', { style: { fontSize: 11.5, color: c.text2 } },
          uiLang === 'en' ? 'Save & check afterwards' : '导入后请点击「保存并检查」')),
      presetError ? h('div', { className: 'tw-cfg-error' }, presetError) : null,
      presetLoading
        ? h('div', { style: { fontSize: 12, color: c.text2 } }, uiLang === 'en' ? 'Loading presets…' : '正在读取预设…')
        : (presetList.length === 0
          ? h('div', { style: { fontSize: 12, color: c.text2 } },
              uiLang === 'en' ? 'No shipped presets found in Tela presets/ folder.' : 'Tela 安装目录的 presets/ 中没有可导入的预设文件。')
          : h('div', { style: { display: 'grid', gap: 6 } },
              presetList.map((item) => h('div', {
                key: item.name,
                style: {
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  gap: 8, flexWrap: 'wrap', padding: '6px 8px', borderRadius: 6,
                  border: '1px solid ' + c.border, background: c.layer1,
                },
              },
              h('div', { style: { minWidth: 0, flex: '1 1 180px' } },
                h('div', { style: { color: c.text, fontSize: 12.5, fontWeight: 600, wordBreak: 'break-all' } },
                  item.title && item.title !== item.name.replace(/\.txt$/i, '')
                    ? item.title + ' (' + item.name + ')'
                    : item.name),
                h('div', { style: { color: c.text2, fontSize: 11.5 } },
                  item.summary || (uiLang === 'en' ? 'Custom preset parameters' : '自定义预设参数'))),
              button(uiLang === 'en' ? 'Import' : '导入', () => importTelaPreset(item.name), {
                disabled: saving || presetLoading,
              }))))))
    : null
  const passThroughSection = passThroughKeys.length > 0
    ? h('div', {
        className: 'tw-cfg-section',
        style: { marginTop: 10 },
      },
      h('div', { className: 'tw-cfg-section-head' },
        h('div', { className: 'tw-cfg-section-title' },
          uiLang === 'en' ? 'Pass-through preset parameters' : '透传预设参数'),
        h('div', { className: 'tw-cfg-section-hint' },
          uiLang === 'en' ? 'Written as-is to the runtime preset for Tela' : '原样写入运行时预设供 Tela 读取')),
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
        passThroughKeys.map((key) => h('span', {
          key: 'pt-' + key,
          className: 'tw-cfg-pill',
          style: {
            display: 'inline-flex', alignItems: 'center', gap: 5,
            maxWidth: '100%', whiteSpace: 'normal', wordBreak: 'break-all',
            background: c.layer2, border: '1px solid ' + c.border, color: c.text,
            padding: '3px 8px', borderRadius: 6, lineHeight: 1.4, flex: '0 1 auto',
          },
        },
        h('span', null, key + '=' + String(draft.params[key])),
        h('button', {
          type: 'button',
          disabled: saving,
          'aria-label': (uiLang === 'en' ? 'Remove ' : '移除 ') + key,
          style: {
            border: 'none', background: 'transparent', color: c.text2,
            cursor: 'pointer', padding: '0 2px', fontSize: 13, lineHeight: 1, flexShrink: 0,
          },
          onClick: () => {
            const nextParams = Object.assign({}, draft.params)
            delete nextParams[key]
            touch(Object.assign({}, draft, { params: nextParams }))
          },
        }, '×')))))
    : null
  const body = [
    ...(fromHome ? [] : [pageLevel, versionLevel]),
    h('div', { className: 'tw-cfg-level' },
      h('div', { className: 'tw-cfg-level-label' }, '3 · 配置文件与参数'),
      h('div', { className: 'tw-cfg-toolbar' },
        h('div', { className: 'tw-cfg-toolbar-title' },
          h('span', null, pageLabel),
          h('span', { style: { opacity: 0.45 } }, '·'),
          h('strong', { title: draft.name || '' }, draft.name || (isNewDraft ? '新模型版本' : '未命名版本')),
          draft.id && draft.id === data.activeVersionId ? h('span', { className: 'tw-cfg-pill ok' }, '当前使用') : null,
          pendingMigration ? h('span', { className: 'tw-cfg-pill warn' }, '待确认') : null),
        h('div', { className: 'tw-cfg-actions' }, ...actions)),
      unknownFamilyBanner,
      telaPresetPanel,
      presetNote ? h('div', { className: 'tw-combo-banner is-ok', style: { marginTop: 10 } }, presetNote) : null,
      pageId === 'repaint' && !isIdeogramDraft
        ? h('div', {
            className: 'tw-cfg-note',
            style: {
              padding: '10px 12px', marginTop: 10, borderRadius: 8,
              border: '1px solid ' + c.border, background: c.layer2, lineHeight: 1.75,
            },
          },
          h('div', { style: { color: c.text, fontWeight: 600 } }, '重绘模型说明'),
          h('div', null, '大模型：用 Ref2VA 主模型，不要选 H3-Image'),
          h('div', null, '图片 VAE：H3 图片 VAE，不要选视频或音频 VAE'),
          h('div', null, 'LoRA：官方建议用 Pika 的 Ref2VA 加速 LoRA，强度 1、应用选 fold'),
          h('div', null, '这些文件可直接复用「参考图」页和「文生图」页里的同款文件；下方折叠区可按需调整采样与高级推理参数'))
        : null,
      workRunning
        ? h('div', { className: 'tw-cfg-warning' }, '当前有任务运行：可以编辑或保存未激活的版本；当前使用中的版本要等任务结束后才能修改；新版本也不会自动设为当前。')
        : null,
      latentRecipeSection,
      latentModeSection,
      latentPlanSection,
      h('div', { className: 'tw-cfg-section' },
        h('div', { className: 'tw-cfg-section-head' },
          h('div', { className: 'tw-cfg-section-title' }, '基本信息')),
        h('div', {
          className: kinds.length > 1 ? 'tw-cfg-grid-2' : undefined,
          style: kinds.length > 1 ? undefined : { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 },
        },
        field('版本名称', h('input', {
    className: 'tw-cfg-input', value: draft.name || '', placeholder: '例如：Pika H3、Pi-H3 1.5（DWD）',
          disabled: saving, autoFocus: isNewDraft,
          onChange: (event) => {
            autoFilledRef.current = null
            touch(Object.assign({}, draft, { name: event.target.value }))
          },
        })),
        kinds.length > 1 ? field('模型类型', h('select', {
          className: 'tw-cfg-select', value: draft.kind, disabled: saving,
          onChange: (event) => changeKind(event.target.value),
        }, kinds.map((kind) => h('option', { key: kind.id, value: kind.id }, kind.label)))) : null),
        kinds.length > 1
          ? h('div', { className: 'tw-cfg-note' }, isIdeogramDraft
          ? 'Ideogram 4.6 使用 Qwen3-VL-8B 文本编码器 + Flux.2 VAE，不需要 H3 视频 VAE。'
          : ((pageId === 'image' || pageId === 'imgedit') && draft.kind === 'ref2va'
          ? 'Ref2VA 静帧模式使用 Ref2VA 主模型出单帧（默认 25 步 Euler / shift 3/3，挂载 Pika LoRA 时自动走 6 步曲线），默认 4 MP。'
          : (pageId === 'image' || pageId === 'imgedit'
          ? 'H3-Image 使用 Qwen3-VL-32B（或 2B/4B/8B + Plato Key）文本编码器 + H3 2D 图片 VAE（文生图可留空/auto；图生图额外必填 H3 视频 VAE）。'
          : (pageId === 'repaint'
          ? 'Ref2VA 使用 Qwen3-VL-32B 文本编码器 + H3 图片 VAE + 视频 VAE。'
          : (draft.kind === 'fasth3'
          ? 'FastH3 Omni 为 8 步 PDD 原生音视频主模型，自动模式下无需手填 steps/knots。'
          : (draft.kind === 'anyflow2'
          ? 'AnyFlow 2.0 为 4 步 basis 头 LoRA（可配 INT8/INT4/NVFP4 主模型；INT4/NVFP4 用 branch）。'
          : (draft.kind === 'lightx2v'
          ? 'LightX2V 8步使用官方 FL2VA 8 步加速 LoRA 与固定 Sigma 曲线。'
          : (draft.kind === 'pih3'
          ? 'pi-H3 1.5（LoRA overlay）保留 Video VAE，强制 fold 应用模式，仅支持 INT8/BF16 pruned FL2VA。'
          : (draft.kind === 'dwd'
          ? 'Pi-H3 1.5（DWD）版本使用 DWD Adapter，不使用视频 VAE。'
            : (draft.kind === 'latent'
          ? '二采版本使用 Pika H3 / 其他 H3 的视频模型，并额外需要潜空间放大器；不使用 DWD Adapter。'
          : 'Pika H3 / 其他 H3 使用视频 VAE 和音频 VAE。'))))))))))
          : null),
      draft.kind === 'latent' ? h('div', {
        className: 'tw-cfg-note',
        style: {
          padding: '10px 12px', marginTop: 10, borderRadius: 8,
          border: '1px solid ' + c.border, background: c.layer2, lineHeight: 1.75,
        },
      },
        h('div', { style: { color: c.text, fontWeight: 600 } }, '二采使用建议'),
        h('div', null,
          h('span', { style: { color: c.ok, fontWeight: 600, marginRight: 6 } }, '可用'),
          '标准 H3 的首尾帧（文生、首帧、尾帧）和参考图（Ref2VA，含参考图/视频/音频），可搭配 Pika 或其它兼容 LoRA；按模型总步数自由拆分（一采 + 二采 = 总步数）；普通音频生成。'),
        h('div', null,
          h('span', { style: { color: c.error, fontWeight: 600, marginRight: 6 } }, '不可用'),
          'Pi-H3 1.5（DWD）、人物替换、场景替换、重绘/局部重绘、分窗长视频、文生图/改图、成品超分。'),
        h('div', { style: { color: c.text2 } },
          '总步数由上方「二采步数方案」决定；6步二采默认使用 Tela 的 Pika 6步 Sigma，8步二采需要和 8步 LoRA 的采样方案匹配（Tela 不会自动识别）。'),
        h('div', { style: { color: c.text2 } },
          '生成时选择一采/二采步数，二者相加必须等于总步数；每步 sigma 由 Tela 自动生成。潜空间放大器请选择 latent_upscale_models 目录下的 .safetensors；其它基础文件可选择本页 Pika 版本所使用的相同文件。'),
        h('div', { style: { color: c.text2 } },
          '二采是可选的模型类型；不需要时可以不创建、删除或改成其他类型。'))
        : null,
      recommendedStackSection,
      h('div', { className: 'tw-cfg-section' },
        h('div', { className: 'tw-cfg-section-head' },
      h('div', { className: 'tw-cfg-section-title' }, '模型文件'),
      h('div', { className: 'tw-cfg-section-hint' },
        h('span', null, '直接填写完整路径（或 HF / Civitai URL），或点右侧按钮选择文件'),
        data.scanDirs && data.scanDirs.hf ? h('span', null, ' · 已自动扫描 HF 缓存') : null,
        (pageId === 'fl' || pageId === 'ref')
          ? h('span', null, '；请确认文件变体与当前页面匹配：首尾帧用 FL2VA，参考图用 Ref2VA')
          : null)),
        roles.map((item) => {
          const dynamicReq = (draft.kind === 'latent' && item.role === 'latentUpscaler')
            ? latentModeValue !== 'same_size'
            : item.required
          return roleField(Object.assign({}, item, { required: dynamicReq }))
        })),
      loraSection,
      paramSection,
      passThroughSection,
      ideogramScheduleSection,
      sigmaSection,
      specializedScheduleSection,
      nativeInferenceSection,
      h(EcologyModelSection, {
        pageId,
        kind: draft.kind,
        draft,
        saving,
        onPatchDraft: (patch) => touch(Object.assign({}, draft, patch)),
      }),
      migrationRow,
      confirmRows,
      issueRows,
    ),
  ]

  const footer = h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', width: '100%' } },
    h('span', {
      className: error ? 'tw-cfg-error' : 'tw-cfg-note',
      style: { flex: '1 1 240px' },
    },
    error || notice || (isNewDraft
      ? '保存并通过检查后，新版本会自动设为当前版本。'
      : '保存只更新当前版本；要切换功能正在使用的版本，请点「设为当前」或页签旁的版本按钮。')),
    button(fromHome ? '返回模型配置' : '关闭', requestClose, { disabled: saving }),
    button(saving ? '保存中…' : '保存并检查', save, { primary: true, disabled: saving }))

  return shell(body, footer)
}

export { ModelConfigModal }
