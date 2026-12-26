// Legacy per-target preset configuration modal.
import { h } from '../i18n/runtime.js'
import { c, mono, call } from '../api.js'
import { button, field } from '../components/primitives.js'

export function renderPresetModal(ctx) {
  const { closePresetForm, flash, openPresetForm, presetDrafts, presetForm, presetTextEncoder, run, savePresetForm, setPresetForm, setPresetTextEncoder, state } = ctx
  if (!presetForm) return null

  return h('div', {
      key: 'preset-modal',
      className: 'tw-panel-overlay',
      style: { background: 'rgba(0,0,0,0.55)', zIndex: 10000, display: 'grid', placeItems: 'center', padding: 18 },
      onClick: (event) => { if (event.target === event.currentTarget) closePresetForm() },
    },
    h('section', {
      className: 'tw-card tw-form',
      style: { padding: 18, display: 'grid', gap: 12, width: 'min(720px, 100%)', maxWidth: '100%', maxHeight: '100%', overflowY: 'auto', overflowX: 'hidden', boxSizing: 'border-box', alignContent: 'start', wordBreak: 'break-word' },
    },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
      h('div', { style: { fontSize: 14, fontWeight: 600 } }, '配置模型'),
      h('span', { style: { fontSize: 11.5, color: c.text2, fontFamily: mono, minWidth: 0, overflowWrap: 'anywhere' } },
        String(presetForm.file || '').split(/[\\/]/).pop()),
      h('div', { style: { flex: 1 } }),
      h('button', {
        type: 'button', onClick: closePresetForm, title: '关闭',
        style: { border: 'none', background: 'transparent', color: c.text2, fontSize: 15, cursor: 'pointer', padding: 4, lineHeight: 1 },
      }, '✕')),
    h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
      [['fl', '首尾帧'], ['ref', '参考图'], ['remake', '人物替换'], ['scene', '场景替换']].map(([id, label]) =>
        h('button', {
          key: id, type: 'button', onClick: () => openPresetForm(id),
          style: {
            padding: '6px 14px', borderRadius: 8, fontSize: 12.5, cursor: 'pointer',
            border: '1px solid ' + (presetForm.target === id ? c.brand : c.border),
            background: presetForm.target === id ? c.layer2 : 'transparent',
            fontWeight: presetForm.target === id ? 600 : 400,
            color: c.text,
          },
        }, label))),
    (() => {
      const det = state && state.engine && state.engine.detected
      const eff = det && det.effective
      if (!det || !det.exe || !eff || eff.mainModels !== 0) return null
      return h('div', {
        style: {
          padding: '8px 10px', borderRadius: 8, fontSize: 11.5, lineHeight: 1.7, color: c.text2,
          border: '1px solid color-mix(in srgb, ' + c.warn + ' 40%, transparent)',
          background: 'color-mix(in srgb, ' + c.warn + ' 8%, transparent)',
        },
      },
      h('div', { style: { color: c.warn, fontWeight: 600 } }, '还没有模型'),
      h('div', null, 'tela 本身不带模型。至少需要：'),
      h('div', null, '· 主模型（首尾帧或参考图）'),
      h('div', null, '· 文本编码器'),
      h('div', null, '· 视频 / 音频 VAE'),
      h('div', null, '下载后放到 tela 安装文件夹下的 model 里；或填好 ComfyUI 模型目录后自动使用那边的模型。'),
      h('div', null, '放好以后关闭这个窗口，点「重新扫描」。'))
    })(),
    (() => {
      const det = state && state.engine && state.engine.detected
      const missing2 = det && det.effective && Array.isArray(det.effective.missing) ? det.effective.missing : []
      if (!missing2.includes('vae')) return null
      return h('div', {
        style: {
          padding: '8px 10px', borderRadius: 8, fontSize: 11.5, lineHeight: 1.7, color: c.text2,
          border: '1px solid color-mix(in srgb, ' + c.warn + ' 40%, transparent)',
          background: 'color-mix(in srgb, ' + c.warn + ' 8%, transparent)',
        },
      },
      h('div', null,
        '需要 MiniMax H3 的视频 VAE 和音频 VAE：',
        h('br', null),
        '· 视频 VAE：如 minimax_h3_video_vae_int8_convrot.safetensors（或 minimax_h3_video_vae_fp16.safetensors）',
        h('br', null),
        '· 音频 VAE：如 minimax_h3_audio_vae_fp32.safetensors',
        h('br', null),
        '放到当前模型目录下的 vae 里（默认是 tela 安装文件夹下的 model\\vae；直接放进去，不要放子文件夹）。',
        h('br', null),
        'ComfyUI 用户：打开 ComfyUI 的 vae 文件夹，把里面的 minimax_h3_video_vae_*.safetensors 和 minimax_h3_audio_vae_fp32.safetensors 复制到当前模型目录下的 vae 里（默认是 tela 安装文件夹下的 model\\vae）。',
        h('br', null),
        '注意：不要设置错了路径——ComfyUI 的 models 文件夹请填到「ComfyUI 模型目录」，「模型目录」留空（只有模型放在别处才填）；VAE 要平铺放在当前模型目录的 vae 里。',
        h('br', null),
        '放完以后关闭这个窗口，点「重新扫描」。'))
    })(),
    (() => {
      const det = state && state.engine && state.engine.detected
      const enc = det && det.textEncoder
      const miss = det && det.effective && Array.isArray(det.effective.missing)
        && det.effective.missing.includes('text_encoders')
      if (!miss || (enc && enc.exists)) return null
      return h('div', {
        style: {
          padding: '8px 10px', borderRadius: 8, fontSize: 11.5, lineHeight: 1.7, color: c.text2,
          border: '1px solid color-mix(in srgb, ' + c.warn + ' 40%, transparent)',
          background: 'color-mix(in srgb, ' + c.warn + ' 8%, transparent)',
        },
      },
      h('div', { style: { color: c.warn, fontWeight: 600 } }, '还缺少文本编码器'),
      h('div', null, '需要 MiniMax H3 的文本编码器：'),
      h('div', null, '· INT8 主模型：qwen3vl_32b_minimax_h3_int8_convrot.safetensors（约 27 GB）'),
      h('div', null, '· INT4 主模型：qwen3vl_32b_minimax_h3_int4.safetensors（约 14.7 GB）'),
      h('div', null, '放到 tela 安装文件夹下的 model\\text_encoders 里。'),
      h('div', null, 'ComfyUI 用户填好 ComfyUI 模型目录后会自动使用那边的，不用下载；找不到的话，也可以把文本编码器文件复制到 tela 安装文件夹下的 model\\text_encoders 里。'),
      h('div', null, '放好以后关闭这个窗口，点「重新扫描」。'))
    })(),
    field('模型文件',
      h('select', {
        className: 'tw-select',
        value: presetForm.checkpoint,
        onChange: (event) => setPresetForm(Object.assign({}, presetForm, { checkpoint: event.target.value, dirty: true })),
      },
      (() => {
        const rows = presetForm.models.slice()
        if (presetForm.checkpoint && !rows.some((row) => row.path.toLowerCase() === String(presetForm.checkpoint).toLowerCase() || row.name.toLowerCase() === String(presetForm.checkpoint).toLowerCase())) {
          rows.unshift({ name: String(presetForm.checkpoint), path: presetForm.checkpoint, root: 'x', missing: true })
        }
        return rows.map((row) => h('option', { key: row.path, value: row.path },
          row.name + (row.looksLike === false ? '（可能不是这个功能的模型）' : '') + (row.missing ? '（当前正在用）' : '')))
      })())),
    h('div', { style: { fontSize: 11, color: c.text2 } },
      '模型来自 tela 的模型目录和（设置了的话）ComfyUI 的模型目录；找不到就手动填路径。'),
    field('手动选择模型文件',
      h('div', { style: { display: 'flex', gap: 8 } },
        h('input', {
          value: presetForm.manualPath || '', readOnly: true, placeholder: '还没选择（列表里能找到就不用选）',
          title: presetForm.manualPath || '',
          style: { flex: 1, minWidth: 0, padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text, fontFamily: mono,
            background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none' },
        }),
        h('button', {
          type: 'button', className: 'tw-btn tw-ghost',
          onClick: () => run(async () => {
            const out = await call('POST', '/pick-file', { kind: 'safetensors' })
            if (out && out.path) {
              setPresetForm((prev) => prev && Object.assign({}, prev, { manualPath: out.path, dirty: true }))
            } else if (out && out.error) {
              flash(out.error, c.error)
            }
          }),
          style: { padding: '7px 14px', borderRadius: 8, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', color: c.text },
        }, '选择文件…'))),
    presetForm.fixed
      ? h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.7, padding: '8px 10px', borderRadius: 8, background: c.layer2 } },
          '人物替换 / 场景替换只需要选模型，其他参数（采样、步数、音频等）都是官方固定值，不需要改。')
      : h('div', { style: { display: 'grid', gap: 10 } },
          h('div', { className: 'tw-preset-grid' },
            field('LoRA',
              h('select', {
                className: 'tw-select',
                value: presetForm.lora,
                onChange: (event) => setPresetForm(Object.assign({}, presetForm, { lora: event.target.value, dirty: true })),
              }, [h('option', { key: 'none', value: 'none' }, '暂不配置（速度会很慢）')].concat(
                presetForm.loras.map((row) => h('option', { key: row.path, value: row.path }, row.name))))),
            field('强度', h('input', {
              value: presetForm.loraStrength, inputMode: 'decimal',
              onChange: (event) => setPresetForm(Object.assign({}, presetForm, { loraStrength: event.target.value, dirty: true })),
              style: { width: '100%', boxSizing: 'border-box', padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text,
                background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none' },
            }))),
          h('div', { className: 'tw-preset-grid' },
            field('采样方式',
              h('select', {
                className: 'tw-select',
                value: presetForm.sampler,
                onChange: (event) => setPresetForm(Object.assign({}, presetForm, { sampler: event.target.value, dirty: true })),
              }, ['', 'euler', 'lcm', 'piflow', 'res_multistep', 'res_2s', 'er_sde', 'dpmpp_2m'].map((name) =>
                h('option', { key: name, value: name }, name || '默认')))),
            field('cfg（一般不用改）', h('input', {
              value: presetForm.cfg, inputMode: 'decimal', placeholder: '默认',
              onChange: (event) => setPresetForm(Object.assign({}, presetForm, { cfg: event.target.value, dirty: true })),
              style: { width: '100%', boxSizing: 'border-box', padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text,
                background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none' },
            }))),
          field('采样步数表（默认用 pika 版 H3 的 6 步采样，留空用默认；要改必须递减并以 0 结尾）', h('input', {
            value: presetForm.knots, placeholder: '1.0,0.972...,0.0',
            onChange: (event) => setPresetForm(Object.assign({}, presetForm, { knots: event.target.value, dirty: true })),
            style: { padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text,
              background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none' },
          })),
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, color: c.text2, cursor: 'pointer' } },
            h('input', {
              type: 'checkbox', checked: Boolean(presetForm.spark),
              onChange: (event) => setPresetForm(Object.assign({}, presetForm, { spark: event.target.checked, dirty: true })),
            }),
            '加速开关（spark）')),
    h('div', { style: { display: 'grid', gap: 5, fontSize: 12, color: c.text2 } },
      h('span', { style: { color: c.text, fontWeight: 600 } }, '文本编码器'),
      h('div', { style: { display: 'flex', gap: 8 } },
        h('input', {
          value: presetTextEncoder,
          placeholder: '留空 = 自动在模型目录和 ComfyUI 的 text_encoders 里查找',
          onChange: (event) => setPresetTextEncoder(event.target.value),
          style: {
            flex: 1, minWidth: 0, padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text,
            fontFamily: mono, background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none',
          },
        }),
        h('button', {
          type: 'button', className: 'tw-btn tw-ghost',
          onClick: () => run(async () => {
            const out = await call('POST', '/pick-file', { kind: 'safetensors' })
            if (out && out.path) setPresetTextEncoder(out.path)
            else if (out && out.error) flash(out.error, c.error)
          }),
          style: { padding: '7px 14px', borderRadius: 8, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', color: c.text },
        }, '选择文件…')),
      h('span', { style: { fontSize: 11, color: c.text2 } },
        '整个工作台共用。保存后会自动重新扫描；启动或重启引擎后生效。')),
    presetForm.error ? h('div', { style: { fontSize: 11.5, color: c.error } }, presetForm.error) : null,
    h('div', { style: { display: 'flex', gap: 10, justifyContent: 'flex-end', borderTop: '1px solid ' + c.border, paddingTop: 12, paddingBottom: 2, position: 'sticky', bottom: 0, background: c.layer1, zIndex: 2, marginTop: 2 } },
      button('取消', closePresetForm, { disabled: presetForm.saving }),
      button('保存', savePresetForm, { primary: true, disabled: presetForm.saving || !(Boolean(presetForm.checkpoint || String(presetForm.manualPath || '').trim()) || Object.values(presetDrafts.current).some((d) => d && d.dirty && d.target !== presetForm.target && (d.checkpoint || String(d.manualPath || '').trim()))) }))))
}
