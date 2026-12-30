// Shared UI controls for ControlNet-Union, RefMod (list + `tela refmod` baker),
// and Dials steering vectors across model-config modal, shot cards, and Remake.
import React from 'react'
import { rawH, h, uiLang } from '../i18n/runtime.js'
import { c, call, uploadWithProgress, mono, pathName } from '../api.js'
import { button, field } from './primitives.js'
import { REFMOD_RETENTION_PRESETS, REFMOD_DTYPES } from '../../server/ecology-rules.js'

const et = (zh, en) => (uiLang === 'en' ? en : zh)

function formatSize(bytes) {
  const n = Number(bytes)
  if (!Number.isFinite(n) || n <= 0) return ''
  if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB'
  if (n >= 1024) return Math.round(n / 1024) + ' KB'
  return n + ' B'
}

function useEcologyCatalog(enabled) {
  const [refmods, setRefmods] = React.useState([])
  const [dials, setDials] = React.useState([])
  const [bake, setBake] = React.useState(null)
  const [loading, setLoading] = React.useState(false)
  const seqRef = React.useRef(0)
  const mountedRef = React.useRef(true)

  React.useEffect(() => () => {
    mountedRef.current = false
    seqRef.current += 1
  }, [])

  const refresh = React.useCallback(async () => {
    if (!enabled) return
    const seq = ++seqRef.current
    setLoading(true)
    try {
      const [rmRes, dlRes] = await Promise.all([
        call('GET', '/refmods').catch(() => null),
        call('GET', '/dials').catch(() => null),
      ])
      if (!mountedRef.current || seq !== seqRef.current) return
      if (rmRes && Array.isArray(rmRes.items)) setRefmods(rmRes.items)
      if (rmRes && rmRes.bake) setBake(rmRes.bake)
      if (dlRes && Array.isArray(dlRes.items)) setDials(dlRes.items)
    } finally {
      if (mountedRef.current && seq === seqRef.current) setLoading(false)
    }
  }, [enabled])

  React.useEffect(() => {
    if (enabled) refresh()
    else seqRef.current += 1
  }, [enabled, refresh])

  return { refmods, dials, bake, setBake, loading, refresh }
}

function RefModEditorList({ value, onChange, catalog, disabled }) {
  const list = Array.isArray(value) ? value : []
  const [pickId, setPickId] = React.useState('')

  const addItem = () => {
    const id = String(pickId || '').trim()
    if (!id) return
    onChange([...list, { id, strength: 1, copies: 1 }])
    setPickId('')
  }
  const updateAt = (idx, patch) => {
    onChange(list.map((row, i) => (i === idx ? Object.assign({}, row, patch) : row)))
  }
  const removeAt = (idx) => {
    onChange(list.filter((_, i) => i !== idx))
  }

  return rawH('div', { style: { display: 'grid', gap: 6 } },
    rawH('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
      rawH('select', {
        className: 'tw-cfg-select',
        style: { flex: '1 1 160px', minWidth: 0 },
        disabled,
        value: pickId,
        onChange: (e) => setPickId(e.target.value),
      }, [
        rawH('option', { key: '__empty', value: '' }, et('选择 RefMod 包…', 'Select RefMod package…')),
        ...catalog.map((item) => rawH('option', { key: item.id, value: item.id },
          item.id + (item.bytes ? ' (' + formatSize(item.bytes) + ')' : ''))),
      ]),
      rawH('input', {
        className: 'tw-cfg-input',
        style: { flex: '1 1 120px', minWidth: 0 },
        disabled,
        value: pickId,
        placeholder: et('或输入裸名称', 'Or type bare name'),
        onChange: (e) => setPickId(e.target.value),
      }),
      button(et('添加', 'Add'), addItem, { disabled: disabled || !String(pickId || '').trim() }),
    ),
    list.map((row, idx) => rawH('div', {
      key: (row.id || '') + '-' + idx,
      style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 11.5 },
    },
      rawH('span', { style: { flex: '1 1 110px', fontFamily: mono, color: c.text, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } }, row.id),
      rawH('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 4, color: c.text2 } },
        et('强度', 'Strength'),
        rawH('input', {
          type: 'number', step: '0.05', min: '0', max: '1', disabled,
          className: 'tw-cfg-input', style: { width: 66 },
          value: row.strength !== undefined ? row.strength : 1,
          onChange: (e) => updateAt(idx, { strength: e.target.value }),
        })),
      rawH('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 4, color: c.text2 } },
        et('copies', 'Copies'),
        rawH('input', {
          type: 'number', step: '1', min: '1', max: '10', disabled,
          className: 'tw-cfg-input', style: { width: 54 },
          value: row.copies !== undefined ? row.copies : 1,
          onChange: (e) => updateAt(idx, { copies: e.target.value }),
        })),
      button(et('移除', 'Remove'), () => removeAt(idx), { disabled }),
    )),
  )
}

function DialEditorList({ value, onChange, catalog, disabled }) {
  const list = Array.isArray(value) ? value : []
  const [pickName, setPickName] = React.useState('')

  const addItem = () => {
    const name = String(pickName || '').trim()
    if (!name) return
    onChange([...list, { name, strength: 1, hold: false }])
    setPickName('')
  }
  const updateAt = (idx, patch) => {
    onChange(list.map((row, i) => (i === idx ? Object.assign({}, row, patch) : row)))
  }
  const removeAt = (idx) => {
    onChange(list.filter((_, i) => i !== idx))
  }

  return rawH('div', { style: { display: 'grid', gap: 6 } },
    rawH('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
      rawH('select', {
        className: 'tw-cfg-select',
        style: { flex: '1 1 160px', minWidth: 0 },
        disabled,
        value: pickName,
        onChange: (e) => setPickName(e.target.value),
      }, [
        rawH('option', { key: '__empty', value: '' }, et('选择 Dial 转向向量…', 'Select Dial steering vector…')),
        ...catalog.map((item) => rawH('option', { key: item.name, value: item.name },
          item.name + (item.bytes ? ' (' + formatSize(item.bytes) + ')' : ''))),
      ]),
      rawH('input', {
        className: 'tw-cfg-input',
        style: { flex: '1 1 120px', minWidth: 0 },
        disabled,
        value: pickName,
        placeholder: et('或输入裸名称', 'Or type bare name'),
        onChange: (e) => setPickName(e.target.value),
      }),
      button(et('添加', 'Add'), addItem, { disabled: disabled || !String(pickName || '').trim() }),
    ),
    list.map((row, idx) => rawH('div', {
      key: (row.name || '') + '-' + idx,
      style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 11.5 },
    },
      rawH('span', { style: { flex: '1 1 110px', fontFamily: mono, color: c.text, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } }, row.name),
      rawH('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 4, color: c.text2 } },
        et('强度', 'Strength'),
        rawH('input', {
          type: 'number', step: '0.1', disabled,
          className: 'tw-cfg-input', style: { width: 66 },
          value: row.strength !== undefined ? row.strength : 1,
          onChange: (e) => updateAt(idx, { strength: e.target.value }),
        })),
      rawH('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 4, color: c.text2, cursor: 'pointer' } },
        rawH('input', {
          type: 'checkbox', checked: Boolean(row.hold), disabled,
          onChange: (e) => updateAt(idx, { hold: e.target.checked }),
        }),
        'hold'),
      button(et('移除', 'Remove'), () => removeAt(idx), { disabled }),
    )),
  )
}

function RefModBakePanel({ bake, setBake, onDone }) {
  const [refsText, setRefsText] = React.useState('')
  const [outputName, setOutputName] = React.useState('')
  const [retention, setRetention] = React.useState('fully_preserved')
  const [dtype, setDtype] = React.useState('f32')
  const [msg, setMsg] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const mountedRef = React.useRef(true)
  const pollSeqRef = React.useRef(0)

  React.useEffect(() => () => {
    mountedRef.current = false
    pollSeqRef.current += 1
  }, [])

  React.useEffect(() => {
    if (!bake || bake.status !== 'running') return undefined
    const seq = ++pollSeqRef.current
    let cancelled = false
    let timer = null
    const poll = async () => {
      try {
        const snap = await call('GET', '/refmods/bake/status')
        if (cancelled || !mountedRef.current || seq !== pollSeqRef.current) return
        setBake(snap)
        if (snap && snap.status === 'running') {
          timer = setTimeout(poll, 1500)
        } else if (snap && snap.status === 'completed' && onDone) {
          onDone()
        }
      } catch {
        if (!cancelled && mountedRef.current && seq === pollSeqRef.current) {
          timer = setTimeout(poll, 2000)
        }
      }
    }
    timer = setTimeout(poll, 1500)
    return () => {
      cancelled = true
      pollSeqRef.current += 1
      if (timer) clearTimeout(timer)
    }
  }, [bake && bake.status, onDone, setBake])

  const pickRef = async (event) => {
    const file = event.target.files && event.target.files[0]
    event.target.value = ''
    if (!file) return
    setBusy(true)
    setMsg('')
    try {
      const uploaded = await uploadWithProgress(file, () => {})
      if (mountedRef.current && uploaded && uploaded.path) {
        setRefsText((prev) => (prev.trim() ? prev.trim() + '\n' : '') + uploaded.path)
      }
    } catch (err) {
      if (mountedRef.current) setMsg(err.message || String(err))
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }

  const startBake = async () => {
    const refs = refsText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
    if (!refs.length || !outputName.trim()) {
      setMsg(et('请填写输出名称并至少添加一个参考文件', 'Enter an output name and at least one reference file'))
      return
    }
    setBusy(true)
    setMsg('')
    pollSeqRef.current += 1
    try {
      const snap = await call('POST', '/refmods/bake', {
        refs,
        output: outputName.trim(),
        retention,
        dtype,
      })
      if (mountedRef.current) setBake(snap)
    } catch (err) {
      if (mountedRef.current) setMsg(err.message || String(err))
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }

  const cancelBake = async () => {
    try {
      const res = await call('POST', '/refmods/bake/cancel', {})
      if (mountedRef.current && res && res.bake) setBake(res.bake)
    } catch (err) {
      if (mountedRef.current) setMsg(err.message || String(err))
    }
  }

  const running = bake && bake.status === 'running'
  return rawH('details', { className: 'tw-cfg-disclosure', style: { marginTop: 6 } },
    rawH('summary', null, et('离线烘焙 RefMod（tela refmod）', 'Bake new RefMod (tela refmod)')),
    rawH('div', { className: 'tw-cfg-disclosure-body', style: { display: 'grid', gap: 8 } },
      rawH('div', { className: 'tw-cfg-note', style: { lineHeight: 1.55 } },
        et('输出保存到模型根目录 refmods/<名称>.safetensors；不会加载 DiT，但若显存已被主引擎占满请先停止引擎。',
          'Saves to <model-root>/refmods/<name>.safetensors. Does not load the DiT, though you may need to stop the engine if VRAM is full.')),
      rawH('div', { className: 'tw-cfg-grid-2', style: { gap: 8 } },
        field(et('输出名称（不含路径）', 'Output name (bare)'), rawH('input', {
          className: 'tw-cfg-input', value: outputName, disabled: running || busy,
          placeholder: 'hero_char',
          onChange: (e) => setOutputName(e.target.value),
        })),
        field(et('保留度（retention）', 'Retention'), rawH('select', {
          className: 'tw-cfg-select', value: retention, disabled: running || busy,
          onChange: (e) => setRetention(e.target.value),
        }, REFMOD_RETENTION_PRESETS.map((p) => rawH('option', { key: p, value: p }, p)))),
        field('dtype', rawH('select', {
          className: 'tw-cfg-select', value: dtype, disabled: running || busy,
          onChange: (e) => setDtype(e.target.value),
        }, REFMOD_DTYPES.map((d) => rawH('option', { key: d, value: d }, d)))),
        field(et('上传参考素材', 'Upload reference'), rawH('input', {
          type: 'file', disabled: running || busy,
          accept: 'image/*,video/*,audio/*',
          style: { maxWidth: '100%', minWidth: 0 },
          onChange: pickRef,
        })),
      ),
      rawH('textarea', {
        className: 'tw-settings-textarea',
        style: { minHeight: 54 },
        value: refsText,
        disabled: running || busy,
        placeholder: et('每行一个参考素材绝对路径（可带 :0.5mp / :match / :max）', 'One absolute reference path per line (optional :0.5mp / :match / :max)'),
        onChange: (e) => setRefsText(e.target.value),
      }),
      rawH('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
        running
          ? button(et('取消烘焙', 'Cancel bake'), cancelBake, {})
          : button(busy ? et('启动中…', 'Starting…') : et('开始烘焙', 'Start bake'), startBake, { primary: true, disabled: busy }),
        bake && bake.status && bake.status !== 'idle'
          ? rawH('span', { className: 'tw-cfg-note', style: { fontFamily: mono, overflowWrap: 'anywhere', minWidth: 0 } },
            bake.status + (bake.output ? ' · ' + bake.output : '') + (bake.error ? ' · ' + bake.error : ''))
          : null,
      ),
      msg ? rawH('div', { className: 'tw-cfg-error', style: { fontSize: 11.5 } }, msg) : null,
      bake && Array.isArray(bake.log) && bake.log.length
        ? rawH('pre', {
            style: { margin: 0, padding: 8, maxHeight: 110, overflow: 'auto', fontSize: 10.5, background: c.layer2, borderRadius: 6, border: '1px solid ' + c.border },
          }, bake.log.slice(-12).join('\n'))
        : null,
    ))
}

export function EcologyModelSection({ pageId, kind, draft, saving, onPatchDraft }) {
  const show = pageId !== 'upscale' && kind !== 'ideogram4'
  const showControlNet = ['fl', 'ref'].includes(pageId)
  const [open, setOpen] = React.useState(false)
  const catalog = useEcologyCatalog(show && open)
  if (!show) return null

  const cnCfg = draft.controlnetConfig && typeof draft.controlnetConfig === 'object'
    ? draft.controlnetConfig
    : { strength: 1, start: 0, end: 1 }
  const setCn = (patch) => onPatchDraft({ controlnetConfig: Object.assign({}, cnCfg, patch) })

  return rawH('details', {
    className: 'tw-cfg-disclosure',
    onToggle: (e) => setOpen(Boolean(e.target.open)),
  },
    rawH('summary', null, et('生态扩展（ControlNet / RefMod / Dials）', 'Ecology extensions (ControlNet / RefMod / Dials)')),
    rawH('div', { className: 'tw-cfg-disclosure-body', style: { display: 'grid', gap: 12 } },
      rawH('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
        rawH('span', { className: 'tw-cfg-note' },
          et('均按请求通过 HTTP bare_model_id 下发，切换无需重启引擎。', 'Sent per request via HTTP bare_model_id; switching requires no restart.')),
        button(catalog.loading ? et('扫描中…', 'Scanning…') : et('刷新列表', 'Refresh'), catalog.refresh, { disabled: catalog.loading }),
      ),
      showControlNet ? rawH('div', { style: { display: 'grid', gap: 6 } },
        rawH('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, et('ControlNet-Union 默认调度', 'ControlNet-Union default schedule')),
        rawH('div', { className: 'tw-cfg-note' },
          et('需在任务中上传已预处理好的控制图/视频（pose/depth/canny），引擎不做预处理。',
            'Upload a preprocessed control image/video (pose/depth/canny) per shot; Tela does not run preprocessors.')),
        rawH('div', { className: 'tw-cfg-grid-2', style: { gap: 8 } },
          field(et('强度（strength >= 0）', 'Strength (>= 0)'), rawH('input', {
            type: 'number', step: '0.05', min: '0', className: 'tw-cfg-input', disabled: saving,
            value: cnCfg.strength !== undefined ? cnCfg.strength : 1,
            onChange: (e) => setCn({ strength: e.target.value }),
          })),
          field(et('起始比例（start）', 'Start (0..1)'), rawH('input', {
            type: 'number', step: '0.05', min: '0', max: '1', className: 'tw-cfg-input', disabled: saving,
            value: cnCfg.start !== undefined ? cnCfg.start : 0,
            onChange: (e) => setCn({ start: e.target.value }),
          })),
          field(et('结束比例（end）', 'End (0..1)'), rawH('input', {
            type: 'number', step: '0.05', min: '0', max: '1', className: 'tw-cfg-input', disabled: saving,
            value: cnCfg.end !== undefined ? cnCfg.end : 1,
            onChange: (e) => setCn({ end: e.target.value }),
          })),
        ),
      ) : null,
      rawH('div', { style: { display: 'grid', gap: 6 } },
        rawH('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, et('默认 RefMod 包（refmods/）', 'Default RefMod packages (refmods/)')),
        h(RefModEditorList, {
          value: draft.refmods || [],
          onChange: (next) => onPatchDraft({ refmods: next }),
          catalog: catalog.refmods,
          disabled: saving,
        }),
        h(RefModBakePanel, { bake: catalog.bake, setBake: catalog.setBake, onDone: catalog.refresh }),
      ),
      rawH('div', { style: { display: 'grid', gap: 6 } },
        rawH('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, et('默认 Dials 转向向量（dials/）', 'Default Dials steering vectors (dials/)')),
        h(DialEditorList, {
          value: draft.dials || [],
          onChange: (next) => onPatchDraft({ dials: next }),
          catalog: catalog.dials,
          disabled: saving,
        }),
      ),
    ))
}

export function EcologyShotBar({ shot, patchShot, busy }) {
  const [open, setOpen] = React.useState(false)
  const [uploading, setUploading] = React.useState(false)
  const [err, setErr] = React.useState('')
  const catalog = useEcologyCatalog(open)
  const refmodCount = Array.isArray(shot.refmodItems) ? shot.refmodItems.length : 0
  const dialCount = Array.isArray(shot.dialItems) ? shot.dialItems.length : 0
  const activeBadges = [
    shot.control ? 'CN' : '',
    refmodCount ? 'RefMod ' + refmodCount : '',
    dialCount ? 'Dial ' + dialCount : '',
  ].filter(Boolean).join(' · ')

  const onControlFile = async (event) => {
    const file = event.target.files && event.target.files[0]
    event.target.value = ''
    if (!file) return
    setUploading(true)
    setErr('')
    try {
      const out = await uploadWithProgress(file, () => {})
      if (out && out.path) patchShot(shot.id, { control: out.path })
    } catch (e) {
      setErr(e.message || String(e))
    } finally {
      setUploading(false)
    }
  }

  return rawH('details', {
    className: 'tw-cfg-disclosure',
    onToggle: (e) => setOpen(Boolean(e.target.open)),
  },
    rawH('summary', null, et('生态控制（ControlNet / RefMod / Dials）', 'Ecology controls (ControlNet / RefMod / Dials)')
      + (activeBadges ? ' · ' + activeBadges : '')),
    rawH('div', { className: 'tw-cfg-disclosure-body', style: { display: 'grid', gap: 10 } },
      rawH('div', { style: { display: 'grid', gap: 6 } },
        rawH('div', { style: { fontSize: 11.5, fontWeight: 600, color: c.text } }, et('ControlNet 控制图/视频（需已预处理 pose/depth/canny）', 'ControlNet control image/video (preprocessed pose/depth/canny)')),
        rawH('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
          rawH('input', { type: 'file', disabled: busy || uploading, accept: 'image/*,video/*', style: { maxWidth: '100%', minWidth: 0 }, onChange: onControlFile }),
          shot.control
            ? rawH('span', { style: { fontSize: 11, fontFamily: mono, color: c.text, overflowWrap: 'anywhere', minWidth: 0 } }, pathName(shot.control))
            : null,
          shot.control
            ? button(et('清除', 'Clear'), () => patchShot(shot.id, { control: '' }), { disabled: busy })
            : null,
        ),
        shot.control ? rawH('div', { className: 'tw-cfg-grid-2', style: { gap: 8 } },
          field(et('强度', 'Strength'), rawH('input', {
            type: 'number', step: '0.05', min: '0', className: 'tw-cfg-input', disabled: busy,
            value: shot.controlnetStrength !== undefined && shot.controlnetStrength !== '' ? shot.controlnetStrength : '',
            placeholder: '1.0',
            onChange: (e) => patchShot(shot.id, { controlnetStrength: e.target.value }),
          })),
          field(et('起止（start / end）', 'Start / End'), rawH('div', { style: { display: 'flex', gap: 6 } },
            rawH('input', {
              type: 'number', step: '0.05', min: '0', max: '1', className: 'tw-cfg-input', disabled: busy,
              value: shot.controlnetStart !== undefined && shot.controlnetStart !== '' ? shot.controlnetStart : '',
              placeholder: '0.0',
              onChange: (e) => patchShot(shot.id, { controlnetStart: e.target.value }),
            }),
            rawH('input', {
              type: 'number', step: '0.05', min: '0', max: '1', className: 'tw-cfg-input', disabled: busy,
              value: shot.controlnetEnd !== undefined && shot.controlnetEnd !== '' ? shot.controlnetEnd : '',
              placeholder: '1.0',
              onChange: (e) => patchShot(shot.id, { controlnetEnd: e.target.value }),
            }),
          )),
        ) : null,
        err ? rawH('div', { className: 'tw-cfg-error', style: { fontSize: 11 } }, err) : null,
      ),
      rawH('div', { style: { display: 'grid', gap: 6 } },
        rawH('div', { style: { fontSize: 11.5, fontWeight: 600, color: c.text } }, et('本段 RefMod 包（留空跟随模型版本默认）', 'RefMod packages (blank uses version defaults)')),
        h(RefModEditorList, {
          value: shot.refmodItems || [],
          onChange: (next) => patchShot(shot.id, { refmodItems: next }),
          catalog: catalog.refmods,
          disabled: busy,
        }),
      ),
      rawH('div', { style: { display: 'grid', gap: 6 } },
        rawH('div', { style: { fontSize: 11.5, fontWeight: 600, color: c.text } }, et('本段 Dials 转向向量（留空跟随模型版本默认）', 'Dials steering vectors (blank uses version defaults)')),
        h(DialEditorList, {
          value: shot.dialItems || [],
          onChange: (next) => patchShot(shot.id, { dialItems: next }),
          catalog: catalog.dials,
          disabled: busy,
        }),
      ),
    ))
}

export function RemakeRefModRow({ value, onChange, disabled }) {
  const [open, setOpen] = React.useState(false)
  const catalog = useEcologyCatalog(open)
  const count = Array.isArray(value) ? value.length : 0

  return rawH('details', {
    className: 'tw-cfg-disclosure',
    onToggle: (e) => setOpen(Boolean(e.target.open)),
  },
    rawH('summary', null, et('或使用视觉 RefMod 替代参考图（可选）', 'Or use a visual RefMod instead of reference images (optional)')
      + (count ? ' · ' + count : '')),
    rawH('div', { className: 'tw-cfg-disclosure-body', style: { display: 'grid', gap: 6 } },
      rawH('div', { className: 'tw-cfg-note' },
        et('选中视觉 RefMod 后可不传参考图直接提交 Remake Swap；AI 读图生成提示词仍需上传参考图。',
          'With a visual RefMod selected, Remake Swap can submit without uploaded reference images. AI prompt reading still needs an image.')),
      h(RefModEditorList, {
        value: value || [],
        onChange,
        catalog: catalog.refmods,
        disabled,
      }),
    ))
}
