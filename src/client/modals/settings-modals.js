// Engine/path/CLI settings modal and workbench preferences modal.
import { rawH, h, uiLang, setUiLang } from '../i18n/runtime.js'
import { c, mono, call } from '../api.js'
import { button } from '../components/primitives.js'
import { HeaderEntrySetting } from '../components/dsh-slots.js'
import {
  QUANT_PART_TYPES,
  parseComputeCapSm,
  formatComputeCapSm,
  quantHardwareIssuesForMap,
  engineQuantWarnings,
} from '../../../engine-settings.js'

export function renderEngineSettingsModal(ctx) {
  const { DEFAULT_ENGINE_OPTS, run, saveSettings, setSettingsForm, settingsForm, state } = ctx
  if (settingsForm) {
      const st = (zh, en) => (uiLang === 'en' ? en : zh)
      const opts = settingsForm.engineOptions || DEFAULT_ENGINE_OPTS
      const setField = (key, value) => setSettingsForm((prev) => prev && Object.assign({}, prev, { [key]: value, extraArgsWarnings: [], error: '' }))
      const setOpt = (key, value) => setSettingsForm((prev) => prev && Object.assign({}, prev, {
        engineOptions: Object.assign({}, prev.engineOptions || DEFAULT_ENGINE_OPTS, { [key]: value }),
        extraArgsWarnings: [],
        error: '',
      }))
      const pickDir = (key) => run(async () => {
        const out = await call('POST', '/pick-file', { kind: 'folder' })
        if (out && out.path) setField(key, out.path)
      })
      const vramTotal = state && state.sys && state.sys.vramTotalMB ? state.sys.vramTotalMB / 1024 : 0
      const vramSteps = [3, 4, 6, 8, 12, 16, 24, 32, 40, 48, 64, 80]
      const savedVramMatch = /^(\d+)gb$/i.exec(settingsForm.vramBudget || '')
      const savedVramNum = savedVramMatch ? Number(savedVramMatch[1]) : 0
      const usableVram = (() => {
        const base = vramTotal ? vramSteps.filter((size) => size < vramTotal + 0.5) : vramSteps.slice()
        if (savedVramNum && !base.includes(savedVramNum)) base.push(savedVramNum)
        return base.sort((a, b) => a - b)
      })()
      const liveExtraWarnings = (() => {
        const raw = String(opts.extraArgs || '').trim()
        if (!raw) return []
        // Strip quoted strings before matching flag tokens to avoid false positives inside values.
        const unquoted = raw.replace(/"(?:\\.|[^"\\])*"|'(?:[^']*)'/g, '""')
        const list = []
        const forbidden = ['--preset', '--listen', '--port', '--models', '--checkpoint', '--api-key', '--api-key-file', '--request', '-i', '--input', '-o', '--output']
        for (const f of forbidden) {
          if (new RegExp('(?:^|\\s)' + f.replace(/-/g, '\\-') + '(?:=|\\s|$)').test(unquoted)) {
            list.push(st(`参数 ${f} 由工作台托管，保存时会被拒绝`, `Flag ${f} is managed by the workbench and will be rejected on save`))
          }
        }
        const conflictPairs = [
          ['--vram-budget', settingsForm.vramBudget && settingsForm.vramBudget !== 'auto', st('显存上限', 'VRAM budget')],
          ['--gpu-limit', Number(settingsForm.gpuLimit) < 100, st('GPU 上限', 'GPU limit')],
          ['--ram-budget', Boolean(opts.ramBudget), st('内存上限', 'RAM budget')],
          ['--qkv-chunk', Boolean(opts.qkvChunk), st('QKV 分块', 'QKV chunk')],
          ['--preload-codecs', Boolean(opts.preloadCodecs), st('编解码器预加载', 'Preload codecs')],
          ['--refiner-residency', Boolean(opts.refinerResidency), st('Refiner 驻留', 'Refiner residency')],
          ['--cuda-graph', Boolean(opts.cudaGraph), 'CUDA Graph'],
          ['--strict-fastpath', Boolean(opts.strictFastpath), st('严格快路径', 'Strict fastpath')],
          ['--swiglu-quant', Boolean(opts.swigluQuant), st('SwiGLU 量化', 'SwiGLU quant')],
          ['--spark-reblock-reuse', Boolean(opts.sparkReblockReuse), st('Spark 块复用', 'Spark reblock reuse')],
          ['--video-codec', Boolean(opts.videoCodec), st('视频编码器', 'Video codec')],
          ['--crf', opts.crf !== '' && opts.crf !== undefined, 'CRF'],
          ['--pix-fmt', Boolean(opts.pixFmt), st('像素格式', 'Pixel format')],
          ['--video-preset', Boolean(opts.videoPreset), st('编码预设', 'Video preset')],
        ]
        for (const [flag, active, label] of conflictPairs) {
          if (active && new RegExp('(?:^|\\s)' + flag.replace(/-/g, '\\-') + '(?:=|\\s|$)').test(unquoted)) {
            list.push(st(`${flag} 与上方「${label}」重复，额外参数排在后面可能覆盖前者`,
              `${flag} duplicates "${label}" above; extraArgs are appended later and may override it`))
          }
        }
        const quantMatches = unquoted.match(/(?:^|\s)--quant(?:=|\s+)([a-z0-9-]+)=/gi) || []
        const quantActive = {
          text: true,
          dit: Boolean(opts.quantDit),
          attn: Boolean(opts.quantAttn),
          'attn-dense': Boolean(opts.quantAttnDense),
          'attn-sparse': Boolean(opts.quantAttnSparse),
          'vae-video-enc': Boolean(opts.quantVaeVideoEnc),
          'vae-video-dec': Boolean(opts.quantVaeVideoDec),
        }
        for (const m of quantMatches) {
          const partMatch = /([a-z0-9-]+)=$/i.exec(m)
          const part = partMatch ? partMatch[1].toLowerCase() : ''
          if (quantActive[part]) {
            list.push(st(`--quant ${part}=... 与上方量化设置重复，额外参数排在后面可能覆盖前者`,
              `--quant ${part}=... duplicates the quantization override above and may override it`))
          }
        }
        return list
      })()
      const sField = (label, control, hint) => rawH('label', { className: 'tw-settings-field' },
        rawH('span', { className: 'tw-settings-field-label' }, label),
        control,
        hint ? rawH('span', { style: { fontSize: 11, color: c.text2, lineHeight: 1.5 } }, hint) : null)
      const optSelect = (key, options, fallbackLabel) => rawH('select', {
        className: 'tw-cfg-select',
        value: opts[key] || '',
        disabled: settingsForm.saving,
        onChange: (event) => setOpt(key, event.target.value),
      }, options.map(([val, lbl, optDisabled]) => rawH('option', {
        key: val || '__default', value: val, disabled: Boolean(optDisabled),
      }, lbl || fallbackLabel)))
      const gpuInfo = settingsForm.gpu || (state && state.sys
        ? { computeCap: state.sys.computeCap || '', gpuName: state.sys.gpuName || '' } : null)
      const gpuSm = parseComputeCapSm(gpuInfo)
      const gpuCcLabel = formatComputeCapSm(gpuSm)
      const quantPartOptions = (part, headRows = []) => headRows.concat(QUANT_PART_TYPES[part].map((v) => {
        const blocked = quantHardwareIssuesForMap({ [part]: v }, gpuInfo).length > 0
        return [v, blocked ? v + st('（当前显卡不支持）', ' (unsupported on this GPU)') : v, blocked]
      }))
      const liveQuantWarnings = engineQuantWarnings(opts, gpuInfo)
      const quantTextOpts = quantPartOptions('text')
      const quantDitOpts = quantPartOptions('dit', [['', st('自动（推荐）', 'Auto (recommended)')]])
      const quantAttnOpts = quantPartOptions('attn', [['', st('默认', 'Default')]])
      const quantAttnDenseOpts = quantPartOptions('attn-dense', [['', st('默认', 'Default')]])
      const quantAttnSparseOpts = quantPartOptions('attn-sparse', [['', st('默认', 'Default')]])
      const quantVaeEncOpts = quantPartOptions('vae-video-enc', [['', st('默认', 'Default')]])
      const quantVaeDecOpts = quantPartOptions('vae-video-dec', [['', st('自动按文件名推断', 'Auto-infer from filename')]])
      const vaeDecHint = gpuSm !== null && gpuSm >= 90
        ? st('文件名含 int4 的 VAE 自动推断会被启动拦截（sm_90+ 不支持 int4 VAE 解码），请改用 int8 VAE 或显式指定 int8。',
          'VAE filenames with int4 auto-map to int4 decode, which is blocked on sm_90+ at startup; use an int8 VAE or set vae-video-dec=int8.')
        : null
      const quantGpuHintKnown = st(
        '本机显卡 compute capability：' + gpuCcLabel + '（sm_' + gpuSm + '）。硬件红线项已禁用：dit=w4a4 与 vae-video-dec=int4 在 sm_90 及以上不可用（sm_75/86/89 可用），fp4/nvfp4 仅限 sm_120/sm_121。',
        'GPU compute capability: ' + gpuCcLabel + ' (sm_' + gpuSm + '). Hardware-redline options are disabled: dit=w4a4 and vae-video-dec=int4 are unavailable on sm_90+ (allowed on sm_75/86/89); fp4/nvfp4 require sm_120/sm_121.')
      const quantGpuHintUnknown = st(
        '暂未读取到显卡 compute capability：此处开放枚举合法的量化项；保存或启动引擎前会在能读到显卡信息时再次校验硬件红线。',
        'GPU compute capability not detected yet: enum-valid options are enabled here and hardware limits are re-checked once GPU telemetry is available.')

      return rawH('div', {
        key: 'settings-modal',
        className: 'tw-panel-overlay',
        style: { background: 'rgba(0,0,0,0.55)', zIndex: 10000, display: 'grid', placeItems: 'center', padding: 18 },
        onClick: (event) => { if (event.target === event.currentTarget) setSettingsForm(null) },
      },
      rawH('section', {
        className: 'tw-card tw-form tw-settings-modal',
        role: 'dialog',
        'aria-modal': true,
        'aria-label': st('引擎设置', 'Engine Settings'),
      },
      rawH('div', { className: 'tw-settings-modal-head' },
        rawH('div', { style: { fontSize: 15, fontWeight: 500, color: c.text } }, st('引擎设置', 'Engine Settings')),
        rawH('div', { style: { flex: 1 } }),
        rawH('button', {
          type: 'button', onClick: () => setSettingsForm(null), title: st('关闭', 'Close'), 'aria-label': st('关闭', 'Close'),
          style: { border: 'none', background: 'transparent', color: c.text2, fontSize: 15, cursor: 'pointer', padding: 4, lineHeight: 1 },
        }, '✕')),
      rawH('div', { className: 'tw-settings-modal-body' },
      rawH('div', { className: 'tw-settings-note' },
        st('所有改动统一在点击「保存」后写入配置；「取消」会丢弃本次修改。标记「重启生效」的项目将在下次启动引擎时生效。界面显示偏好请点击顶栏的「工作台设置」。',
          'All changes are persisted only when you click Save; Cancel discards edits. Items marked "restart required" apply on the next engine start. For UI preferences, open Workbench Settings in the header.')),

      // Section 1: Paths, port, idle policy
      rawH('div', { className: 'tw-settings-section', style: { borderTop: 'none', paddingTop: 0 } },
        rawH('div', { className: 'tw-settings-section-head' },
          rawH('div', { className: 'tw-settings-section-title' }, st('路径、端口与闲置策略', 'Paths, port & idle policy')),
          rawH('div', { className: 'tw-settings-section-hint' }, st('路径与端口重启生效', 'Paths & port apply on restart'))),
        rawH('div', { className: 'tw-settings-field' },
          rawH('span', { className: 'tw-settings-field-label' }, 'tela.exe'),
          rawH('div', { style: { display: 'flex', gap: 8 } },
            rawH('input', {
              className: 'tw-settings-input',
              style: { fontFamily: mono, flex: 1 },
              value: settingsForm.exe || '',
              placeholder: st('留空 = 自动查找 tela.exe', 'Leave blank to auto-detect tela.exe'),
              onChange: (event) => setField('exe', event.target.value),
            }),
            rawH('button', {
              type: 'button', className: 'tw-btn tw-ghost',
              onClick: () => run(async () => {
                const out = await call('POST', '/pick-file', { kind: 'all' })
                if (out && out.path) setField('exe', out.path)
              }),
              style: { padding: '7px 14px', borderRadius: 8, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', color: c.text },
            }, st('选择文件…', 'Browse…')))),
        rawH('div', { className: 'tw-settings-row' },
          rawH('div', { className: 'tw-settings-field' },
            rawH('span', { className: 'tw-settings-field-label' }, st('Tela 模型目录（TELA_MODELS）', 'Tela models dir (TELA_MODELS)')),
            rawH('div', { style: { display: 'flex', gap: 6 } },
              rawH('input', {
                className: 'tw-settings-input',
                style: { fontFamily: mono, flex: 1 },
                value: settingsForm.modelsDir || '',
                placeholder: st('留空 = 自动探测', 'Leave blank to auto-detect'),
                onChange: (event) => setField('modelsDir', event.target.value),
              }),
              rawH('button', {
                type: 'button', className: 'tw-btn tw-ghost', onClick: () => pickDir('modelsDir'),
                style: { padding: '6px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', color: c.text },
              }, st('选择…', 'Pick…')))),
          rawH('div', { className: 'tw-settings-field' },
            rawH('span', { className: 'tw-settings-field-label' }, st('ComfyUI 模型目录（COMFYUI_MODELS）', 'ComfyUI models dir (COMFYUI_MODELS)')),
            rawH('div', { style: { display: 'flex', gap: 6 } },
              rawH('input', {
                className: 'tw-settings-input',
                style: { fontFamily: mono, flex: 1 },
                value: settingsForm.comfyDir || '',
                placeholder: st('可选；与「模型配置」扫描栏同步', 'Optional; synced with Model Config scan bar'),
                onChange: (event) => setField('comfyDir', event.target.value),
              }),
              rawH('button', {
                type: 'button', className: 'tw-btn tw-ghost', onClick: () => pickDir('comfyDir'),
                style: { padding: '6px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', color: c.text },
              }, st('选择…', 'Pick…'))))),
        rawH('div', { className: 'tw-settings-row' },
          sField(
            st('监听端口（--listen）', 'Listen port (--listen)'),
            rawH('input', {
              className: 'tw-settings-input', inputMode: 'numeric', style: { fontFamily: mono },
              value: settingsForm.port,
              placeholder: '8765',
              onChange: (event) => setField('port', event.target.value),
            }),
            settingsForm.engineRunning && Number(settingsForm.port) !== Number(settingsForm.activePort)
              ? st(`当前运行在 ${settingsForm.activePort}；新端口将在重启引擎后生效`, `Currently running on ${settingsForm.activePort}; new port applies after restart`)
              : st('范围 1024–65535，默认 8765', 'Range 1024–65535, default 8765')),
          rawH('div', { className: 'tw-settings-row', style: { gap: 8 } },
            sField(st('闲置释放显存（分）', 'Idle free VRAM (min)'), rawH('input', {
              className: 'tw-settings-input', inputMode: 'numeric',
              value: settingsForm.idleFreeMin,
              placeholder: '10',
              onChange: (event) => setField('idleFreeMin', event.target.value),
            }), st('0 = 关闭', '0 = off')),
            sField(st('闲置停止引擎（分）', 'Idle stop engine (min)'), rawH('input', {
              className: 'tw-settings-input', inputMode: 'numeric',
              value: settingsForm.idleStopMin,
              placeholder: '60',
              onChange: (event) => setField('idleStopMin', event.target.value),
            }), st('0 = 关闭', '0 = off'))))),

      // Section 2: Resources & acceleration
      rawH('div', { className: 'tw-settings-section' },
        rawH('div', { className: 'tw-settings-section-head' },
          rawH('div', { className: 'tw-settings-section-title' }, st('显存、算力与加速（重启生效）', 'VRAM, compute & acceleration (restart required)')),
          rawH('div', { className: 'tw-settings-section-hint' }, st('超分同样应用显存与 GPU 上限', 'VRAM & GPU caps also apply to upscaling'))),
        rawH('div', { className: 'tw-settings-row' },
          sField(st('显存上限（--vram-budget）', 'VRAM budget (--vram-budget)'), rawH('select', {
            className: 'tw-cfg-select',
            value: settingsForm.vramBudget || 'auto',
            disabled: settingsForm.saving,
            onChange: (event) => setField('vramBudget', event.target.value),
          }, [rawH('option', { key: 'auto', value: 'auto' }, st('自动', 'Auto'))].concat(
            usableVram.map((size) => rawH('option', { key: size, value: size + 'gb' }, size + ' GB'))))),
          sField(st('GPU 上限（--gpu-limit）', 'GPU limit (--gpu-limit)'), rawH('select', {
            className: 'tw-cfg-select',
            value: String(settingsForm.gpuLimit ?? 100),
            disabled: settingsForm.saving,
            onChange: (event) => setField('gpuLimit', event.target.value),
          }, [[100, '100%'], [80, '80%'], [60, '60%'], [40, '40%']].map(([v, l]) => rawH('option', { key: v, value: String(v) }, l)))),
          sField(st('内存上限（--ram-budget）', 'RAM budget (--ram-budget)'), rawH('input', {
            className: 'tw-settings-input', value: opts.ramBudget || '',
            placeholder: st('默认（如 auto / 16gb / 8192mb）', 'Default (e.g. auto / 16gb / 8192mb)'),
            onChange: (event) => setOpt('ramBudget', event.target.value),
          })),
          sField(st('QKV 分块（--qkv-chunk）', 'QKV chunk (--qkv-chunk)'), rawH('input', {
            className: 'tw-settings-input', value: opts.qkvChunk || '',
            placeholder: st('默认（auto / off / 正整数）', 'Default (auto / off / positive int)'),
            onChange: (event) => setOpt('qkvChunk', event.target.value),
          })),
          sField(st('编解码器预加载（--preload-codecs）', 'Preload codecs (--preload-codecs)'),
            optSelect('preloadCodecs', [['', st('默认（不传）', 'Default (omit)')], ['on', 'on'], ['off', 'off']])),
          sField(st('Refiner 驻留（--refiner-residency）', 'Refiner residency (--refiner-residency)'),
            optSelect('refinerResidency', [['', st('默认（不传）', 'Default (omit)')], ['auto', 'auto'], ['host', st('host（约 1.5 GB 内存）', 'host (~1.5 GB RAM)')]])),
          sField('CUDA Graph (--cuda-graph)',
            optSelect('cudaGraph', [['', st('默认（不传）', 'Default (omit)')], ['auto', 'auto'], ['on', 'on'], ['off', 'off']])),
          sField(st('严格快路径（--strict-fastpath）', 'Strict fastpath (--strict-fastpath)'),
            optSelect('strictFastpath', [['', st('默认（不传）', 'Default (omit)')], ['on', 'on'], ['off', 'off']])),
          sField(st('SwiGLU 量化（--swiglu-quant）', 'SwiGLU quant (--swiglu-quant)'),
            optSelect('swigluQuant', [['', st('默认（不传）', 'Default (omit)')], ['on', 'on'], ['off', 'off']])),
          sField(st('Spark 块复用（--spark-reblock-reuse）', 'Spark reblock reuse (--spark-reblock-reuse)'),
            optSelect('sparkReblockReuse', [['', st('默认（不传）', 'Default (omit)')], ['on', 'on'], ['off', 'off']])))),

      // Section 3: Encoding & output
      rawH('div', { className: 'tw-settings-section' },
        rawH('div', { className: 'tw-settings-section-head' },
          rawH('div', { className: 'tw-settings-section-title' }, st('编码与输出', 'Encoding & output')),
          rawH('div', { className: 'tw-settings-section-hint' }, st('视频参数重启生效；图片默认格式立即生效', 'Video options apply on restart; image format applies immediately'))),
        rawH('div', { className: 'tw-settings-row' },
          sField(st('视频编码器（--video-codec）', 'Video codec (--video-codec)'),
            optSelect('videoCodec', [['', st('默认（libx264）', 'Default (libx264)')], ['libx264', 'libx264'], ['h264_nvenc', 'h264_nvenc'], ['auto', 'auto']])),
          sField(st('CRF 画质（--crf）', 'CRF quality (--crf)'), rawH('input', {
            className: 'tw-settings-input', inputMode: 'numeric', value: opts.crf || '',
            placeholder: st('默认 16（0–51，越小越清晰）', 'Default 16 (0–51, lower is sharper)'),
            onChange: (event) => setOpt('crf', event.target.value),
          })),
          sField(st('像素格式（--pix-fmt）', 'Pixel format (--pix-fmt)'),
            optSelect('pixFmt', [['', st('默认（yuv420p）', 'Default (yuv420p)')], ['yuv420p', 'yuv420p'], ['yuv444p', 'yuv444p']])),
          sField(st('编码预设（--video-preset）', 'Video preset (--video-preset)'), rawH('input', {
            className: 'tw-settings-input', value: opts.videoPreset || '',
            placeholder: st('例如 fast / medium / slow / p4', 'e.g. fast / medium / slow / p4'),
            onChange: (event) => setOpt('videoPreset', event.target.value),
          })),
          sField(st('元数据写入（仅独立超分生效）', 'Metadata (standalone upscale only)'),
            optSelect('metadata', [['', st('默认（不传）', 'Default (omit)')], ['embed', 'embed'], ['sidecar', 'sidecar'], ['none', 'none']]),
            st('只对独立超分渲染（tela render）生效；引擎 serve 不写元数据，修改此项不会重启引擎（生成参数已记录在「生成历史」中）。',
              'Only applies to standalone upscale (tela render); engine serve does not write metadata. Changing this does not restart the engine (job parameters are recorded in Generation History).')),
          sField(st('图片默认输出格式（output_format）', 'Default image format (output_format)'),
            optSelect('imageOutputFormat', [['png', 'PNG'], ['jpeg', 'JPEG'], ['webp', 'WebP']])),
          sField(st('视频实时预览帧（preview，按任务生效）', 'Live video preview frames (per-job, no restart)'),
            optSelect('previewMode', [
              ['', st('关闭（默认）', 'Off (default)')],
              ['off', 'off'],
              ['on', 'on'],
              ['auto', 'auto'],
              ['linear', 'linear'],
              ['vae', 'vae'],
            ])))),

      // Section 4: Quant overrides (collapsible)
      rawH('details', { className: 'tw-cfg-disclosure', open: liveQuantWarnings.length > 0 },
        rawH('summary', null, st('量化覆盖（--quant，重启生效）', 'Quantization overrides (--quant, restart required)')),
        rawH('div', { className: 'tw-cfg-disclosure-body' },
          rawH('div', { className: 'tw-settings-row' },
            sField('text', optSelect('quantText', quantTextOpts)),
            sField('dit', optSelect('quantDit', quantDitOpts)),
            sField('attn', optSelect('quantAttn', quantAttnOpts)),
            sField('attn-dense', optSelect('quantAttnDense', quantAttnDenseOpts)),
            sField('attn-sparse', optSelect('quantAttnSparse', quantAttnSparseOpts)),
            sField('vae-video-enc', optSelect('quantVaeVideoEnc', quantVaeEncOpts)),
            sField('vae-video-dec', optSelect('quantVaeVideoDec', quantVaeDecOpts), vaeDecHint)),
          rawH('div', { className: 'tw-cfg-note', style: { fontSize: 11.5, lineHeight: 1.55, marginTop: 8 } },
            gpuCcLabel ? quantGpuHintKnown : quantGpuHintUnknown),
          liveQuantWarnings.length
            ? rawH('div', { className: 'tw-settings-warn', style: { marginTop: 8 } },
              liveQuantWarnings.map((w, i) => h('div', { key: i }, w)))
            : null)),

      // Section 5: Extra native CLI flags passthrough (collapsible)
      rawH('details', { className: 'tw-cfg-disclosure', open: Boolean(opts.extraArgs || (settingsForm.extraArgsWarnings && settingsForm.extraArgsWarnings.length)) },
        rawH('summary', null, st('高级：额外原生启动参数透传（重启生效）', 'Advanced: extra native CLI flags (restart required)')),
        rawH('div', { className: 'tw-cfg-disclosure-body' },
          rawH('textarea', {
            className: 'tw-settings-textarea',
            style: { fontFamily: mono },
            value: opts.extraArgs || '',
            disabled: settingsForm.saving,
            placeholder: st('例如：--preview off --ref-cache auto', 'e.g. --preview off --ref-cache auto'),
            onChange: (event) => setOpt('extraArgs', event.target.value),
          }),
          rawH('div', { style: { fontSize: 11, color: c.text2, lineHeight: 1.55 } },
            st('仅允许白名单内的 Tela 原生参数（支持 --quant、--spectral、--step-cache、--guidance、--slg、--window-*、--ref-*、--preview、--offline 等）；--preset、--listen、--port、--models、--checkpoint、--api-key 等受管参数会被拦截。直接以参数数组传给进程，不经过 shell。',
              'Only allowlisted Tela native flags are accepted (--quant, --spectral, --step-cache, --guidance, --slg, --window-*, --ref-*, --preview, --offline, etc.). Managed flags like --preset, --listen, --port, --models, --checkpoint, --api-key are blocked. Passed as an argv array without a shell.')),
          (liveExtraWarnings.length || (settingsForm.extraArgsWarnings && settingsForm.extraArgsWarnings.length))
            ? rawH('div', { className: 'tw-settings-warn' },
                Array.from(new Set(liveExtraWarnings.concat(settingsForm.extraArgsWarnings || []))).map((w, i) => h('div', { key: i }, '· ' + w)))
            : null)),

      settingsForm.error ? h('div', { style: { fontSize: 12, color: c.error, lineHeight: 1.5 } }, settingsForm.error) : null),
      rawH('div', { className: 'tw-settings-modal-foot' },
        button(st('取消', 'Cancel'), () => setSettingsForm(null), { disabled: settingsForm.saving }),
        button(settingsForm.saving ? st('保存中…', 'Saving…') : st('保存', 'Save'), saveSettings, { primary: true, disabled: settingsForm.saving }))))
  }
  return null
}

export function renderWorkbenchSettingsModal(ctx) {
  const { busy, devMode, refresh, run, setWorkbenchSettingsOpen, state, toggleImageTools, workbenchSettingsOpen } = ctx
  if (workbenchSettingsOpen) {
      const wt = (zh, en) => (uiLang === 'en' ? en : zh)
      const autoSaveOn = Boolean(state && state.autoSave)
      const imgToolsInfo = state && state.imageTools ? state.imageTools : null
      const imgToolsEnabled = Boolean(imgToolsInfo && imgToolsInfo.enabled)
      const imgToolsBusy = Boolean(imgToolsInfo && imgToolsInfo.busy)
      const switchRow = (title, desc, checked, ariaLabel, onToggle, disabled) => rawH('div', { className: 'tw-entry-setting' },
        rawH('div', { className: 'tw-entry-setting-text' },
          rawH('div', { className: 'tw-entry-setting-title' }, title),
          rawH('div', { className: 'tw-entry-setting-desc' }, desc)),
        rawH('button', {
          type: 'button',
          role: 'switch',
          'aria-checked': checked,
          'aria-label': ariaLabel,
          disabled: Boolean(disabled),
          className: 'tw-switch' + (checked ? ' is-on' : ''),
          style: disabled ? { opacity: 0.55, cursor: 'default' } : undefined,
          onClick: onToggle,
        }, rawH('span', { className: 'tw-switch-thumb', 'aria-hidden': true })))
      return rawH('div', {
        key: 'workbench-settings-modal',
        className: 'tw-panel-overlay',
        style: { background: 'rgba(0,0,0,0.55)', zIndex: 10000, display: 'grid', placeItems: 'center', padding: 18 },
        onClick: (event) => { if (event.target === event.currentTarget) setWorkbenchSettingsOpen(false) },
      },
      rawH('section', {
        className: 'tw-card tw-form',
        role: 'dialog',
        'aria-modal': true,
        'aria-label': wt('工作台设置', 'Workbench Settings'),
        style: { padding: 18, display: 'grid', gap: 12, width: 'min(580px, 100%)', maxWidth: '100%', maxHeight: '100%', overflowY: 'auto', overflowX: 'hidden', boxSizing: 'border-box', alignContent: 'start', wordBreak: 'break-word' },
      },
      rawH('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
        rawH('div', { style: { fontSize: 15, fontWeight: 500, color: c.text } }, wt('工作台设置', 'Workbench Settings')),
        rawH('div', { style: { flex: 1 } }),
        rawH('button', {
          type: 'button', onClick: () => setWorkbenchSettingsOpen(false), title: wt('关闭', 'Close'), 'aria-label': wt('关闭', 'Close'),
          style: { border: 'none', background: 'transparent', color: c.text2, fontSize: 15, cursor: 'pointer', padding: 4, lineHeight: 1 },
        }, '✕')),
      rawH('div', { className: 'tw-settings-note' },
        wt('以下均为工作台界面与插件偏好，修改后立即生效；引擎路径、端口、显存/GPU、量化、编码及 Tela 原生参数请在引擎栏右侧的「引擎设置」中修改。',
          'These workbench UI and plugin preferences take effect immediately. For engine paths, port, VRAM/GPU limits, quantization, encoding, and native Tela flags, open Engine Settings in the engine bar.')),
      rawH(HeaderEntrySetting),
      rawH('div', { className: 'tw-entry-setting' },
        rawH('div', { className: 'tw-entry-setting-text' },
          rawH('div', { className: 'tw-entry-setting-title' }, wt('界面语言 / Language', 'Interface language / 界面语言')),
          rawH('div', { className: 'tw-entry-setting-desc' }, wt('仅切换 Tela 工作台语言，不影响 DSH 宿主界面。', 'Only switches Tela Workbench language without changing DSH itself.'))),
        rawH('div', { style: { display: 'inline-flex', gap: 6, flex: '0 0 auto' } },
          button('中文', () => setUiLang('zh'), {
            primary: uiLang === 'zh',
            style: { padding: '5px 12px', fontSize: 12 },
          }),
          button('English', () => setUiLang('en'), {
            primary: uiLang === 'en',
            style: { padding: '5px 12px', fontSize: 12 },
          }))),
      switchRow(
        wt('默认自动保存生成结果', 'Auto-save generated outputs'),
        wt('视频任务完成后自动下载保存到本地输出目录。', 'Automatically download finished video jobs to the local output folder.'),
        autoSaveOn,
        wt('切换默认自动保存', 'Toggle auto-save'),
        () => run(async () => {
          await call('POST', '/autosave', { enabled: !autoSaveOn })
          await refresh()
        })),
      (() => {
        const ready = Boolean(imgToolsInfo && imgToolsInfo.ready)
        const readyPages = Array.isArray(imgToolsInfo && imgToolsInfo.readyPages) ? imgToolsInfo.readyPages : []
        const partial = Boolean(imgToolsEnabled && ready && (imgToolsInfo.partial || readyPages.length === 1))
        const checking = Boolean(imgToolsInfo && imgToolsInfo.checking)
        const unready = imgToolsEnabled && !ready && !checking
        const errMsg = imgToolsInfo && imgToolsInfo.error ? String(imgToolsInfo.errorDetail || imgToolsInfo.error) : ''
        const desc = partial
          ? wt('允许 DSH 调用本机 Tela；当前仅部分功能就绪' + (errMsg ? '：' + errMsg : ''),
              'Allow DSH to invoke local Tela; only partially ready' + (errMsg ? ': ' + errMsg : ''))
          : (errMsg
              ? wt('当前不可用：' + errMsg, 'Currently unavailable: ' + errMsg)
              : (unready
                  ? wt('工具尚未就绪，可尝试关闭后重新开启。', 'Tools are not ready yet; try toggling off and back on.')
                  : wt('允许 DSH 对话代理调用本机 Tela 生成或编辑图片。', 'Allow DSH agents to invoke local Tela image generation and editing tools.')))
        return switchRow(
          wt('DSH 本地生图 / 改图能力', 'DSH local image generation / editing'),
          desc,
          imgToolsEnabled,
          wt('切换 DSH 本地生图 / 改图能力', 'Toggle DSH local image tools'),
          () => toggleImageTools(),
          busy || checking || !imgToolsInfo || imgToolsBusy)
      })(),
      devMode ? (() => {
        const dev = devMode.developer || {}
        const verified = Boolean(dev.verified)
        const loginLabel = dev.login ? '@' + dev.login : ''
        return rawH('div', { className: 'tw-entry-setting' },
          rawH('div', { className: 'tw-entry-setting-text' },
            rawH('div', { className: 'tw-entry-setting-title', style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
              wt('开发者模式', 'Developer mode'),
              verified
                ? rawH('span', { className: 'tw-dev-status-badge' },
                  loginLabel ? wt('已验证 · ', 'Verified · ') + loginLabel : wt('已验证', 'Verified'))
                : null),
            rawH('div', { className: 'tw-entry-setting-desc' },
              verified
                ? wt('已解锁灵感库内容安全设置；退出后恢复 SFW 安全模式。',
                    'Content safety (SFW / 18+) settings are visible in Inspiration; exiting locks SFW safe mode back on.')
                : wt('验证 GitHub Star 后解锁灵感库内容安全设置（仅本次运行有效）。',
                    'Verify a GitHub star to reveal content safety (SFW / 18+) settings in Inspiration. Session-only.'))),
          verified
            ? rawH('button', {
              type: 'button',
              className: 'tw-btn tw-dev-exit-btn',
              onClick: () => devMode.exitDeveloperMode(),
              style: {
                flex: '0 0 auto', height: 32, padding: '0 12px', borderRadius: 8, fontSize: 12,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer', whiteSpace: 'nowrap', boxSizing: 'border-box',
              },
            }, wt('退出并锁定', 'Exit & lock'))
            : rawH('button', {
              type: 'button',
              className: 'tw-btn',
              onClick: () => devMode.openDeveloperDialog(),
              style: {
                flex: '0 0 auto', height: 32, padding: '0 12px', borderRadius: 8, fontSize: 12,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer', whiteSpace: 'nowrap', boxSizing: 'border-box',
                border: '1px solid color-mix(in srgb, var(--dsw-alias-label-primary) 20%, transparent)',
                background: c.layer2, color: c.text,
              },
            }, wt('验证开启', 'Verify')))
      })() : null,
      rawH('div', { className: 'tw-entry-setting' },
        rawH('div', { className: 'tw-entry-setting-text' },
          rawH('div', { className: 'tw-entry-setting-title' }, wt('运行日志', 'Runtime logs')),
          rawH('div', { className: 'tw-entry-setting-desc' },
            wt('查看工作台、引擎与 LLM 的运行日志，支持搜索、按级别筛选和自动刷新；历史文件超过大小上限后自动轮转清理。',
              'Inspect workbench, engine, and LLM logs with search, level filters, and auto-refresh; old files rotate automatically to stay bounded.'))),
        button(wt('查看', 'View'), () => ctx.setLogViewerOpen(true), {
          style: {
            flex: '0 0 auto', height: 32, padding: '0 12px', borderRadius: 8, fontSize: 12,
            border: '1px solid color-mix(in srgb, var(--dsw-alias-label-primary) 20%, transparent)',
            background: c.layer2, color: c.text,
          },
        })),
      rawH('div', { style: { display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid ' + c.border, paddingTop: 12 } },
        button(wt('完成', 'Done'), () => setWorkbenchSettingsOpen(false), { primary: true }))))
  }
  return null
}
