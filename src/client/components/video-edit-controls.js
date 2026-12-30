// Per-shot collapsible controls for video inpainting (canvas/mask/denoise/
// diff-diffusion/facefix), dubbing (dub), partial audio window lock
// (forced:START-END), and continuation (extend).
import React from 'react'
import { rawH } from '../i18n/runtime.js'
import { uiLang } from '../i18n/runtime.js'
import { c, uploadWithProgress, mono, pathName } from '../api.js'
import { button, field } from './primitives.js'
import { isLatentFile } from '../../server/video-edit-rules.js'

const vt = (zh, en) => (uiLang === 'en' ? en : zh)

export function VideoEditShotBar({ shot, patchShot, busy }) {
  const [uploading, setUploading] = React.useState('')
  const [err, setErr] = React.useState('')
  const mountedRef = React.useRef(true)
  const shotIdRef = React.useRef(shot.id)
  const uploadSeqRef = React.useRef(0)
  const extendItems = Array.isArray(shot.extendItems) ? shot.extendItems : []
  const extendItemsRef = React.useRef(extendItems)
  extendItemsRef.current = extendItems

  React.useEffect(() => {
    if (shotIdRef.current !== shot.id) {
      shotIdRef.current = shot.id
      uploadSeqRef.current += 1
      setUploading('')
      setErr('')
    }
  }, [shot.id])

  React.useEffect(() => () => {
    mountedRef.current = false
    uploadSeqRef.current += 1
  }, [])
  const hasAudioWin = String(shot.audioWindowStart ?? '') !== '' && String(shot.audioWindowEnd ?? '') !== ''
  const badges = [
    shot.canvas ? 'Canvas' : '',
    shot.mask ? 'Mask' : '',
    shot.dub ? 'Dub' : '',
    extendItems.length ? 'Extend ' + extendItems.length : '',
    hasAudioWin ? 'AudioWin' : '',
  ].filter(Boolean).join(' · ')

  const clearField = (targetKey) => {
    if (targetKey === 'canvas') {
      patchShot(shot.id, {
        canvas: '', mask: '', maskInvert: false, maskGrow: '', maskFeather: '',
        denoise: '', diffDiffusion: '', facefix: false,
      })
      return
    }
    if (targetKey === 'mask') {
      patchShot(shot.id, { mask: '', maskInvert: false, maskGrow: '', maskFeather: '', facefix: false })
      return
    }
    patchShot(shot.id, { [targetKey]: '' })
  }

  const uploadField = async (targetKey, event) => {
    const file = event.target.files && event.target.files[0]
    event.target.value = ''
    if (!file) return
    const seq = ++uploadSeqRef.current
    const targetShotId = shot.id
    setUploading(targetKey)
    setErr('')
    try {
      const out = await uploadWithProgress(file, () => {})
      if (!mountedRef.current || seq !== uploadSeqRef.current || shotIdRef.current !== targetShotId) return
      if (out && out.path) {
        if (targetKey === 'canvas' && isLatentFile(out.path)) {
          patchShot(targetShotId, {
            canvas: out.path, mask: '', maskInvert: false, maskGrow: '', maskFeather: '', facefix: false,
          })
        } else {
          patchShot(targetShotId, { [targetKey]: out.path })
        }
      }
    } catch (e) {
      if (mountedRef.current && seq === uploadSeqRef.current && shotIdRef.current === targetShotId) {
        setErr(e.message || String(e))
      }
    } finally {
      if (mountedRef.current && seq === uploadSeqRef.current) setUploading('')
    }
  }

  const addExtendUpload = async (event) => {
    const file = event.target.files && event.target.files[0]
    event.target.value = ''
    if (!file) return
    const seq = ++uploadSeqRef.current
    const targetShotId = shot.id
    setUploading('extend')
    setErr('')
    try {
      const out = await uploadWithProgress(file, () => {})
      if (!mountedRef.current || shotIdRef.current !== targetShotId) return
      if (out && out.path) {
        const next = [...extendItemsRef.current, { path: out.path, frames: '', at: '', anchor: '', noAudio: false, soft: false }]
        extendItemsRef.current = next
        patchShot(targetShotId, { extendItems: next })
      }
    } catch (e) {
      if (mountedRef.current && seq === uploadSeqRef.current && shotIdRef.current === targetShotId) {
        setErr(e.message || String(e))
      }
    } finally {
      if (mountedRef.current && seq === uploadSeqRef.current) setUploading('')
    }
  }

  const addExtendManual = () => {
    patchShot(shot.id, {
      extendItems: [...extendItems, { path: '', frames: '', at: '', anchor: '', noAudio: false, soft: false }],
    })
  }

  const updateExtendAt = (idx, patch) => {
    patchShot(shot.id, {
      extendItems: extendItems.map((item, i) => (i === idx ? Object.assign({}, item, patch) : item)),
    })
  }

  const removeExtendAt = (idx) => {
    patchShot(shot.id, {
      extendItems: extendItems.filter((_, i) => i !== idx),
    })
  }

  const fileRow = (label, key, accept, allowManual = false) => rawH('div', { style: { display: 'grid', gap: 4 } },
    rawH('div', { style: { fontSize: 11.5, fontWeight: 600, color: c.text } }, label),
    rawH('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
      rawH('input', {
        type: 'file', disabled: busy || Boolean(uploading), accept,
        style: { maxWidth: '100%', minWidth: 0 },
        onChange: (e) => uploadField(key, e),
      }),
      allowManual ? rawH('input', {
        className: 'tw-cfg-input',
        style: { flex: '1 1 160px', minWidth: 0 },
        disabled: busy,
        value: shot[key] || '',
        placeholder: vt('或填 .safetensors 路径', 'Or .safetensors path'),
        onChange: (e) => {
          const val = e.target.value
          if (key === 'canvas' && (!val || isLatentFile(val))) {
            patchShot(shot.id, {
              canvas: val, mask: '', maskInvert: false, maskGrow: '', maskFeather: '',
              facefix: false, ...(val ? {} : { denoise: '', diffDiffusion: '' }),
            })
          } else {
            patchShot(shot.id, { [key]: val })
          }
        },
      }) : null,
      shot[key]
        ? rawH('span', { style: { fontSize: 11, fontFamily: mono, color: c.text, overflowWrap: 'anywhere', minWidth: 0 } }, pathName(shot[key]))
        : null,
      shot[key]
        ? button(vt('清除', 'Clear'), () => clearField(key), { disabled: busy })
        : null,
    ))

  const canvasIsLatent = Boolean(shot.canvas && isLatentFile(shot.canvas))

  return rawH('details', { className: 'tw-cfg-disclosure' },
    rawH('summary', null, vt('视频编辑 / 配音 / 续写（canvas · mask · dub · extend）', 'Video edit / dub / extend (canvas · mask · dub · extend)')
      + (badges ? ' · ' + badges : '')),
    rawH('div', { className: 'tw-cfg-disclosure-body', style: { display: 'grid', gap: 12 } },
      // Partial audio window lock (forced:START-END)
      rawH('div', { style: { display: 'grid', gap: 6 } },
        rawH('div', { style: { fontSize: 11.5, fontWeight: 600, color: c.text } },
          vt('局部音频锁定（forced:START-END，可选）', 'Partial audio lock (forced:START-END, optional)')),
        rawH('div', { className: 'tw-cfg-note', style: { lineHeight: 1.5 } },
          vt('需搭配单条音轨（音频参考槽或带原声参考视频），留空则整段沿用/生成；填写起止秒数自动下发 forced:START-END。',
            'Pair with a single audio track (audio ref slot or video with audio). Leave blank for full-clip audio; fill start/end seconds to send forced:START-END.')),
        rawH('div', { className: 'tw-cfg-grid-2', style: { gap: 8 } },
          field(vt('锁定起点（秒，如 0）', 'Start (s, e.g. 0)'), rawH('input', {
            type: 'number', step: '0.1', min: '0', className: 'tw-cfg-input', disabled: busy,
            value: shot.audioWindowStart !== undefined ? shot.audioWindowStart : '',
            placeholder: '0',
            onChange: (e) => patchShot(shot.id, { audioWindowStart: e.target.value }),
          })),
          field(vt('锁定终点（秒，如 3.5）', 'End (s, e.g. 3.5)'), rawH('input', {
            type: 'number', step: '0.1', min: '0', className: 'tw-cfg-input', disabled: busy,
            value: shot.audioWindowEnd !== undefined ? shot.audioWindowEnd : '',
            placeholder: '3.5',
            onChange: (e) => patchShot(shot.id, { audioWindowEnd: e.target.value }),
          })),
        ),
      ),

      // Video inpaint (canvas + mask + denoise + diff-diffusion + facefix)
      rawH('div', { style: { display: 'grid', gap: 8, borderTop: '1px solid ' + c.border, paddingTop: 10 } },
        fileRow(vt('视频局部重绘底片（canvas，视频/图片或 latent .safetensors）', 'Video inpaint canvas (video/image or latent .safetensors)'), 'canvas', 'video/*,image/*,.safetensors', true),
        shot.canvas && !canvasIsLatent ? fileRow(vt('重绘蒙版（mask，图片或视频，可选）', 'Inpaint mask (image or video, optional)'), 'mask', 'image/*,video/*') : null,
        shot.canvas ? rawH('div', { className: 'tw-cfg-grid-2', style: { gap: 8 } },
          field('denoise (0..1]', rawH('input', {
            type: 'number', step: '0.05', min: '0.05', max: '1', className: 'tw-cfg-input', disabled: busy,
            value: shot.denoise !== undefined ? shot.denoise : '',
            placeholder: '1.0',
            onChange: (e) => patchShot(shot.id, { denoise: e.target.value }),
          })),
          field('diff-diffusion', rawH('select', {
            className: 'tw-cfg-select', disabled: busy,
            value: shot.diffDiffusion || '',
            onChange: (e) => patchShot(shot.id, { diffDiffusion: e.target.value }),
          }, [
            rawH('option', { key: 'def', value: '' }, vt('默认（auto）', 'Default (auto)')),
            rawH('option', { key: 'auto', value: 'auto' }, 'auto'),
            rawH('option', { key: 'on', value: 'on' }, 'on'),
            rawH('option', { key: 'off', value: 'off' }, 'off'),
          ])),
        ) : null,
        shot.mask && !canvasIsLatent ? rawH('div', { style: { display: 'grid', gap: 8 } },
          rawH('div', { className: 'tw-cfg-grid-2', style: { gap: 8 } },
            field(vt('蒙版扩张（mask_grow 0..256）', 'Mask grow (0..256 px)'), rawH('input', {
              type: 'number', step: '1', min: '0', max: '256', className: 'tw-cfg-input', disabled: busy,
              value: shot.maskGrow !== undefined ? shot.maskGrow : '',
              placeholder: '0',
              onChange: (e) => patchShot(shot.id, { maskGrow: e.target.value }),
            })),
            field(vt('蒙版羽化（mask_feather 0..256）', 'Mask feather (0..256 px)'), rawH('input', {
              type: 'number', step: '1', min: '0', max: '256', className: 'tw-cfg-input', disabled: busy,
              value: shot.maskFeather !== undefined ? shot.maskFeather : '',
              placeholder: '0',
              onChange: (e) => patchShot(shot.id, { maskFeather: e.target.value }),
            })),
          ),
          rawH('div', { style: { display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 11.5 } },
            rawH('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' } },
              rawH('input', {
                type: 'checkbox', checked: Boolean(shot.maskInvert), disabled: busy,
                onChange: (e) => patchShot(shot.id, { maskInvert: e.target.checked }),
              }),
              vt('反转蒙版（mask_invert）', 'Invert mask')),
            rawH('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' } },
              rawH('input', {
                type: 'checkbox', checked: Boolean(shot.facefix), disabled: busy,
                onChange: (e) => patchShot(shot.id, { facefix: e.target.checked }),
              }),
              vt('人脸精修（facefix，禁与首尾帧/pins 同用）', 'Face fix (cannot combine with first/last/pins)')),
          ),
        ) : null,
      ),

      // Lossless re-dubbing (dub)
      rawH('div', { style: { display: 'grid', gap: 6, borderTop: '1px solid ' + c.border, paddingTop: 10 } },
        fileRow(vt('无损重配音视频（dub，禁与 canvas/extend/超分/DWD 同用）', 'Lossless re-dub video (dub, excludes canvas/extend/upscale/DWD)'), 'dub', 'video/*'),
      ),

      // Continuation (extend)
      rawH('div', { style: { display: 'grid', gap: 8, borderTop: '1px solid ' + c.border, paddingTop: 10 } },
        rawH('div', { style: { fontSize: 11.5, fontWeight: 600, color: c.text } },
          vt('视频 / latent 续写（extend，可多段）', 'Video / latent extend (repeatable)')),
        rawH('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
          rawH('input', {
            type: 'file', disabled: busy || Boolean(uploading), accept: 'video/*,.safetensors',
            style: { maxWidth: '100%', minWidth: 0 },
            onChange: addExtendUpload,
          }),
          button(vt('+ 添加本地路径', '+ Add local path'), addExtendManual, { disabled: busy }),
        ),
        extendItems.map((item, idx) => rawH('div', {
          key: 'ext-' + idx,
          style: { display: 'grid', gap: 6, padding: 8, borderRadius: 8, background: c.layer2, border: '1px solid ' + c.border },
        },
          rawH('div', { style: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' } },
            rawH('input', {
              className: 'tw-cfg-input',
              style: { flex: '1 1 180px', minWidth: 0, fontFamily: mono },
              value: item.path || '',
              disabled: busy,
              placeholder: vt('视频或 .safetensors 绝对路径', 'Video or .safetensors absolute path'),
              onChange: (e) => updateExtendAt(idx, { path: e.target.value }),
            }),
            button(vt('移除', 'Remove'), () => removeExtendAt(idx), { disabled: busy }),
          ),
          rawH('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 11.5 } },
            rawH('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 4, color: c.text2 } },
              'frames',
              rawH('input', {
                type: 'number', min: '1', step: '1', className: 'tw-cfg-input', style: { width: 64 }, disabled: busy,
                value: item.frames !== undefined ? item.frames : '',
                placeholder: '39',
                onChange: (e) => updateExtendAt(idx, { frames: e.target.value }),
              })),
            rawH('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 4, color: c.text2 } },
              'at=',
              rawH('input', {
                type: 'number', step: '1', className: 'tw-cfg-input', style: { width: 64 }, disabled: busy,
                value: item.at !== undefined ? item.at : '',
                placeholder: '0',
                onChange: (e) => updateExtendAt(idx, { at: e.target.value }),
              })),
            rawH('select', {
              className: 'tw-cfg-select', style: { width: 'auto' }, disabled: busy,
              value: item.anchor || '',
              onChange: (e) => updateExtendAt(idx, { anchor: e.target.value }),
            }, [
              rawH('option', { key: 'auto', value: '' }, 'auto'),
              rawH('option', { key: 'head', value: 'head' }, 'head'),
              rawH('option', { key: 'tail', value: 'tail' }, 'tail'),
            ]),
            rawH('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' } },
              rawH('input', {
                type: 'checkbox', checked: Boolean(item.noAudio), disabled: busy,
                onChange: (e) => updateExtendAt(idx, { noAudio: e.target.checked }),
              }),
              'no-audio'),
            rawH('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' } },
              rawH('input', {
                type: 'checkbox', checked: Boolean(item.soft), disabled: busy,
                onChange: (e) => updateExtendAt(idx, { soft: e.target.checked }),
              }),
              'soft'),
          ),
        )),
      ),

      err ? rawH('div', { className: 'tw-cfg-error', style: { fontSize: 11.5, overflowWrap: 'anywhere' } }, err) : null,
    ))
}
