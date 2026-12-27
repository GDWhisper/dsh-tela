// LLM provider & reasoning effort configuration modal (DSH host, NTR bridge, and custom pi-ai providers).
import { h, uiLang } from '../i18n/runtime.js'
import { c, mono } from '../api.js'
import { chip, button } from '../components/primitives.js'

export function renderLlmModal(ctx) {
  const { closeLlmModal, discoverCustomModels, emptyProviderDraft, llmModal, loadLlmModalData, nextLlmRowKey, saveCustomProvider, saveLlmSelection, setLlmDeleteConfirm, setLlmModal, suggestLlmRoute, updateProviderDraft } = ctx
  if (!llmModal) return null
      const lt = (zh, en) => (uiLang === 'en' ? en : zh)
      const snap = llmModal.snapshot
      const caps = snap && snap.capabilities ? snap.capabilities : {}
      const providers = snap && Array.isArray(snap.providers) ? snap.providers : []
      const ntrAgents = snap && Array.isArray(snap.ntrAgents) ? snap.ntrAgents : []
      const selectedNtrAgentObj = ntrAgents.find((a) => a.id === llmModal.ntrAgent) || null
      const selectedNtrModels = selectedNtrAgentObj && Array.isArray(selectedNtrAgentObj.models) ? selectedNtrAgentObj.models : []
      const selectedNtrModelObj = llmModal.ntrModel ? (selectedNtrModels.find((m) => m.id === llmModal.ntrModel) || null) : null
      const selectedNtrReasoning = llmModal.ntrModel
        ? (selectedNtrModelObj && selectedNtrModelObj.reasoning ? selectedNtrModelObj.reasoning : null)
        : (selectedNtrAgentObj && selectedNtrAgentObj.reasoning ? selectedNtrAgentObj.reasoning : null)
      const selectedNtrEfforts = selectedNtrReasoning && Array.isArray(selectedNtrReasoning.efforts) ? selectedNtrReasoning.efforts : []
      const selectedNtrDefaultEffortObj = selectedNtrReasoning && selectedNtrReasoning.defaultEffort
        ? selectedNtrEfforts.find((e) => e.id === selectedNtrReasoning.defaultEffort) || null
        : null
      const showNtrOption = Boolean(caps.hasNtrLlm || llmModal.mode === 'ntr' || (snap && snap.active && snap.active.source === 'ntr'))
      const customProviders = snap && Array.isArray(snap.customProviders) ? snap.customProviders : []
      const selectedProviderObj = providers.find((p) => p.id === llmModal.provider) || null
      const selectedProviderModels = selectedProviderObj && Array.isArray(selectedProviderObj.models) ? selectedProviderObj.models : []
      const selectedModelObj = selectedProviderModels.find((m) => m.id === llmModal.model) || null
      const selectedDshReasoningKey = llmModal.provider && llmModal.model ? (llmModal.provider + '\0' + llmModal.model) : ''
      const selectedDshReasoning = llmModal.dshModelReasoningKey === selectedDshReasoningKey
        ? llmModal.dshModelReasoning
        : (selectedModelObj && selectedModelObj.reasoning ? selectedModelObj.reasoning : null)
      const selectedDshEfforts = selectedDshReasoning && Array.isArray(selectedDshReasoning.efforts) ? selectedDshReasoning.efforts : []
      const selectedDshDefaultEffortObj = selectedDshReasoning && selectedDshReasoning.defaultEffort
        ? selectedDshEfforts.find((e) => e.id === selectedDshReasoning.defaultEffort) || null
        : null
      const dshEffortLoading = Boolean(llmModal.dshModelReasoningLoading && llmModal.dshModelReasoningKey === selectedDshReasoningKey)
      const protocols = snap && Array.isArray(snap.protocols) && snap.protocols.length
        ? snap.protocols
        : ['openai-completions', 'openai-responses', 'anthropic-messages', 'google-generative-ai']
      const protocolLabelMap = {
        'openai-completions': lt('OpenAI Chat Completions (兼容)', 'OpenAI Chat Completions (compatible)'),
        'openai-responses': 'OpenAI Responses',
        'anthropic-messages': 'Anthropic Messages',
        'google-generative-ai': 'Google Gemini',
      }
      const draft = llmModal.providerDraft || emptyProviderDraft()
      const llmBusy = Boolean(llmModal.saving || draft.saving || draft.discovering)
      const inputStyle = {
        width: '100%', minWidth: 0, padding: '7px 10px', borderRadius: 8, fontSize: 12,
        color: c.text, background: c.layer1, border: '1px solid ' + c.borderStrong,
        outline: 'none', boxSizing: 'border-box',
      }
      const monoInputStyle = Object.assign({}, inputStyle, { fontFamily: mono })
      const addedModelIds = new Set((draft.models || []).map((m) => String(m.id || '').trim()))
      const filterText = String(draft.discoverFilter || '').trim().toLowerCase()
      const filteredDiscovered = (draft.discovered || []).filter((m) => {
        if (!filterText) return true
        return String(m.id || '').toLowerCase().includes(filterText)
          || String(m.name || '').toLowerCase().includes(filterText)
      })
      const active = snap ? snap.active : null
      const defaultModel = snap ? snap.defaultModel : null
      const canSaveSelection = !llmModal.loading && !llmBusy
        && (llmModal.mode === 'default'
          || (llmModal.mode === 'dsh' && Boolean(llmModal.provider && llmModal.model))
          || (llmModal.mode === 'ntr' && Boolean(caps.hasNtrLlm && llmModal.ntrAgent && ntrAgents.some((a) => a.id === llmModal.ntrAgent))))
      const startEditCustom = (entry) => {
        updateProviderDraft({
          editing: true,
          isCatalog: Boolean(entry.isCatalog),
          baseURLDirty: false,
          route: entry.route,
          routeTouched: true,
          displayName: entry.displayName === entry.route ? '' : entry.displayName,
          api: entry.api || 'openai-completions',
          baseURL: entry.baseURL || '',
          apiKey: '',
          clearKey: false,
          apiKeyEnv: entry.apiKeyEnv || '',
          apiKeyConfigured: Boolean(entry.apiKeyConfigured),
          models: (entry.models || []).map((m) => ({
            _key: nextLlmRowKey(),
            id: m.id,
            name: m.name && m.name !== m.id ? m.name : '',
            vision: Boolean(m.vision),
            contextWindow: m.contextWindow || '',
            maxTokens: m.maxTokens || '',
          })),
          discovered: [],
          discoverFilter: '',
          setAsActive: false,
          error: '',
        })
      }
      const toggleDiscoveredModel = (m) => {
        const exists = addedModelIds.has(m.id)
        const nextModels = exists
          ? (draft.models || []).filter((item) => String(item.id || '').trim() !== m.id)
          : (draft.models || []).concat([{
            _key: nextLlmRowKey(),
            id: m.id,
            name: m.name && m.name !== m.id ? m.name : '',
            vision: Boolean(m.vision),
            contextWindow: m.contextWindow || '',
            maxTokens: m.maxTokens || '',
          }])
        updateProviderDraft({ models: nextModels })
      }
      return h('div', {
        key: 'llm-modal',
        className: 'tw-panel-overlay',
        style: { background: 'rgba(0,0,0,0.55)', zIndex: 10000, display: 'grid', placeItems: 'center', padding: 18 },
        onClick: (event) => { if (event.target === event.currentTarget && !llmBusy) closeLlmModal() },
      },
      h('section', {
        className: 'tw-card tw-form',
        style: { padding: 18, display: 'grid', gap: 12, width: 'min(760px, 100%)', maxWidth: '100%', maxHeight: '100%', overflowY: 'auto', overflowX: 'hidden', boxSizing: 'border-box', alignContent: 'start', wordBreak: 'break-word' },
      },
      h('div', { className: 'tw-llm-head' },
        h('div', { className: 'tw-llm-head-title' }, lt('LLM 设置', 'LLM Settings')),
        h('span', { className: 'tw-llm-head-sub' },
          lt('用于 AI 扩写、长视频规划、人物替换', 'For AI prompt expansion, long-video planning, and person replacement')),
        h('div', { className: 'tw-llm-head-spacer' }),
        h('div', { className: 'tw-llm-head-refresh' },
          button(lt('刷新列表', 'Refresh list'), () => loadLlmModalData(llmModal.sessionId, { keepDraft: true }), { disabled: llmModal.loading || llmBusy })),
        h('button', {
          type: 'button', className: 'tw-llm-head-close', onClick: closeLlmModal, disabled: llmBusy, title: lt('关闭', 'Close'),
          style: { border: 'none', background: 'transparent', color: c.text2, fontSize: 15, cursor: llmBusy ? 'default' : 'pointer', opacity: llmBusy ? 0.4 : 1, padding: 4, lineHeight: 1 },
        }, '✕')),
      h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', borderBottom: '1px solid ' + c.border, paddingBottom: 8 } },
        button(lt('选择模型', 'Select model'), () => setLlmModal((prev) => prev && Object.assign({}, prev, { tab: 'select', error: '' })), { primary: llmModal.tab === 'select', disabled: llmBusy }),
        button(
          lt('自定义接口', 'Custom providers') + (customProviders.length ? ' (' + customProviders.length + ')' : ''),
          () => setLlmModal((prev) => prev && Object.assign({}, prev, { tab: 'custom', error: '' })),
          { primary: llmModal.tab === 'custom', disabled: llmBusy },
        )),
      llmModal.notice ? h('div', {
        style: { padding: '7px 10px', borderRadius: 8, background: c.layer2, border: '1px solid ' + c.ok, fontSize: 12, color: c.ok },
      }, llmModal.notice) : null,
      llmModal.error ? h('div', {
        style: { padding: '7px 10px', borderRadius: 8, background: c.layer2, border: '1px solid ' + c.error, fontSize: 12, color: c.error },
      }, llmModal.error) : null,
      llmModal.loading && !snap ? h('div', { style: { padding: '16px 0', fontSize: 12.5, color: c.text2 } }, lt('正在读取 DSH 模型列表…', 'Loading DSH model list…')) : null,
      snap && llmModal.tab === 'select' ? h('div', { style: { display: 'grid', gap: 12 } },
        h('div', {
          style: { padding: '10px 12px', borderRadius: 8, background: c.layer2, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12 },
        },
        h('span', { style: { color: c.text2 } }, lt('当前生效', 'Active now')),
        h('span', { style: { fontFamily: mono, fontWeight: 600, color: c.text } },
          active
            ? (active.provider + (active.model ? ' / ' + active.model : (active.source === 'ntr' ? lt('（默认模型）', ' (agent default)') : '')))
            : lt('暂无可用模型', 'None available')),
        active && active.reasoningEffort ? chip(lt('思考：', 'Effort: ') + active.reasoningEffort, 'idle') : null,
        active ? chip(
          active.source === 'ntr'
            ? 'NTR ACP'
            : (active.source === 'dsh' ? lt('Tela 单独指定', 'Tela override') : lt('跟随 DSH 默认', 'DSH default')),
          active.source === 'default' ? 'idle' : 'ok',
        ) : null,
        active && active.source !== 'ntr' && snap.activeVision === true ? chip(lt('支持读图', 'Vision'), 'ok') : null,
        active && active.source !== 'ntr' && snap.activeVision === false ? chip(lt('仅文本', 'Text only'), 'warn') : null),
        snap.activeAvailable === false && active ? h('div', {
          style: { padding: '8px 10px', borderRadius: 8, background: c.layer2, border: '1px solid ' + c.warn, fontSize: 12, color: c.warn },
        }, active.source === 'ntr'
          ? lt(
            '当前选中的 NTR ACP 智能体不可用，请确认 dsh-ntr 已启用且该智能体仍已配置。',
            'The selected NTR ACP agent is unavailable. Ensure dsh-ntr is enabled and the agent is still configured.',
          )
          : lt(
            '当前选中的模型已不在 DSH 模型列表中，请重新选择或检查对应提供方的 API Key。',
            'The currently selected model is missing from the host model list. Pick another model or check the provider API key.',
          )) : null,
        h('label', {
          style: {
            display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px', borderRadius: 8, cursor: 'pointer',
            border: '1px solid ' + (llmModal.mode === 'default' ? c.accent : c.border),
            background: llmModal.mode === 'default' ? c.layer2 : 'transparent',
          },
        },
        h('input', {
          type: 'radio', name: 'tw-llm-mode', checked: llmModal.mode === 'default',
          onChange: () => setLlmModal((prev) => prev && Object.assign({}, prev, { mode: 'default', error: '' })),
          style: { marginTop: 3 },
        }),
        h('div', { style: { display: 'grid', gap: 2, fontSize: 12 } },
          h('span', { style: { fontWeight: 600, color: c.text } }, lt('跟随 DSH 默认模型', 'Follow DSH default model')),
          h('span', { style: { color: c.text2, fontFamily: defaultModel ? mono : 'inherit' } },
            defaultModel ? (defaultModel.provider + ' / ' + defaultModel.model) : lt('DSH 暂未配置默认对话模型', 'No default model configured in DSH')))),
        h('div', {
          style: {
            display: 'grid', gap: 10, padding: '10px 12px', borderRadius: 8,
            border: '1px solid ' + (llmModal.mode === 'dsh' ? c.accent : c.border),
            background: llmModal.mode === 'dsh' ? c.layer2 : 'transparent',
          },
        },
        h('label', { style: { display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontSize: 12 } },
          h('input', {
            type: 'radio', name: 'tw-llm-mode', checked: llmModal.mode === 'dsh',
            onChange: () => setLlmModal((prev) => prev && Object.assign({}, prev, { mode: 'dsh', error: '' })),
          }),
          h('span', { style: { fontWeight: 600, color: c.text } }, lt('指定 DSH 已有模型', 'Use a specific DSH model')),
          h('span', { style: { color: c.text2, fontSize: 11.5 } },
            lt('（不会修改 DSH 的默认对话模型）', '(does not change DSH default chat model)'))),
        providers.length ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 } },
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('提供方', 'Provider')),
            h('select', {
              value: llmModal.provider || '',
              disabled: llmModal.mode !== 'dsh',
              onChange: (event) => {
                const nextProvider = event.target.value
                const obj = providers.find((p) => p.id === nextProvider)
                const nextModel = obj && obj.models && obj.models[0] ? obj.models[0].id : ''
                setLlmModal((prev) => prev && Object.assign({}, prev, {
                  mode: 'dsh', provider: nextProvider, model: nextModel, dshEffort: '',
                  dshModelReasoning: null, dshModelReasoningKey: '', dshModelReasoningLoading: false, error: '',
                }))
              },
              style: inputStyle,
            }, providers.map((p) => h('option', { key: p.id, value: p.id },
              p.name + ' (' + p.id + ', ' + (p.models ? p.models.length : 0) + ')')))),
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('模型', 'Model')),
            h('select', {
              value: llmModal.model || '',
              disabled: llmModal.mode !== 'dsh' || !selectedProviderModels.length,
              onChange: (event) => setLlmModal((prev) => prev && Object.assign({}, prev, {
                mode: 'dsh', model: event.target.value, dshEffort: '',
                dshModelReasoning: null, dshModelReasoningKey: '', dshModelReasoningLoading: false, error: '',
              })),
              style: monoInputStyle,
            }, selectedProviderModels.length
              ? selectedProviderModels.map((m) => h('option', { key: m.id, value: m.id },
                (m.vision ? '[Vision] ' : '') + (m.name && m.name !== m.id ? (m.name + ' (' + m.id + ')') : m.id)))
              : [h('option', { key: '_empty', value: '' }, lt('该提供方暂无可用模型（请检查 API Key）', 'No available models (check API key)'))])),
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('思考等级（可选）', 'Thinking level (optional)')),
            h('select', {
              value: llmModal.dshEffort || '',
              disabled: llmModal.mode !== 'dsh' || !selectedProviderModels.length || (!selectedDshEfforts.length && !llmModal.dshEffort),
              onChange: (event) => setLlmModal((prev) => prev && Object.assign({}, prev, {
                mode: 'dsh', dshEffort: event.target.value, error: '',
              })),
              style: inputStyle,
            }, selectedDshEfforts.length
              ? [h('option', { key: '_default', value: '' },
                selectedDshDefaultEffortObj
                  ? lt('跟随模型默认（' + selectedDshDefaultEffortObj.name + '）', 'Follow model default (' + selectedDshDefaultEffortObj.name + ')')
                  : lt('跟随模型默认', 'Follow model default'))].concat(
                selectedDshEfforts.map((e) => h('option', { key: e.id, value: e.id },
                  e.name && e.name !== e.id ? (e.name + ' (' + e.id + ')') : e.id)),
                llmModal.dshEffort && !selectedDshEfforts.some((e) => e.id === llmModal.dshEffort)
                  ? [h('option', { key: '_stale:' + llmModal.dshEffort, value: llmModal.dshEffort },
                    llmModal.dshEffort + lt('（当前不可用）', ' (unavailable)'))]
                  : [])
              : (llmModal.dshEffort
                ? (dshEffortLoading
                  ? [
                    h('option', { key: '_default', value: '' }, lt('跟随模型默认', 'Follow model default')),
                    h('option', { key: '_loading:' + llmModal.dshEffort, value: llmModal.dshEffort },
                      llmModal.dshEffort + lt('（正在校验…）', ' (loading…)')),
                  ]
                  : [
                    h('option', { key: '_default', value: '' }, lt('跟随模型默认', 'Follow model default')),
                    h('option', { key: '_stale:' + llmModal.dshEffort, value: llmModal.dshEffort },
                      llmModal.dshEffort + lt('（当前不可用）', ' (unavailable)')),
                  ])
                : [h('option', { key: '_none', value: '' },
                  dshEffortLoading
                    ? lt('正在读取思考等级…', 'Loading thinking levels…')
                    : lt('该模型不支持调整思考等级', 'Not configurable for this model'))]))))
          : h('div', { style: { fontSize: 12, color: c.text2 } },
            lt(
              'DSH 暂未返回可用模型提供方，可切换到「自定义接口」添加一个 OpenAI 兼容接口。',
              'No providers returned by DSH yet. Add a custom OpenAI-compatible provider in the next tab.',
            )),
        llmModal.mode === 'dsh' && selectedModelObj && !selectedModelObj.vision ? h('div', {
          style: { fontSize: 11.5, color: c.warn },
        }, lt(
          '该模型未声明支持读图；人物替换和基于参考图/首尾帧的 AI 扩写需要支持图片输入的模型。',
          'This model is marked text-only. Person replacement and image-based prompt expansion need a vision-capable model.',
        )) : null,
        h('div', { style: { display: 'flex', justifyContent: 'flex-start' } },
          h('button', {
            type: 'button', className: 'tw-head-link',
            onClick: () => setLlmModal((prev) => prev && Object.assign({}, prev, { tab: 'custom', error: '' })),
          }, lt('没有想要的接口？去添加自定义 OpenAI 兼容接口 →', 'Add a custom OpenAI-compatible provider →')))),
        showNtrOption ? h('div', {
          style: {
            display: 'grid', gap: 10, padding: '10px 12px', borderRadius: 8,
            border: '1px solid ' + (llmModal.mode === 'ntr' ? c.accent : c.border),
            background: llmModal.mode === 'ntr' ? c.layer2 : 'transparent',
          },
        },
        h('label', { style: { display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontSize: 12 } },
          h('input', {
            type: 'radio', name: 'tw-llm-mode', checked: llmModal.mode === 'ntr',
            onChange: () => setLlmModal((prev) => prev && Object.assign({}, prev, {
              mode: 'ntr',
              ntrAgent: prev.ntrAgent || (ntrAgents[0] ? ntrAgents[0].id : ''),
              error: '',
            })),
          }),
          h('span', { style: { fontWeight: 600, color: c.text } }, lt('使用 NTR ACP 智能体', 'Use NTR ACP agent')),
          h('span', { style: { color: c.text2, fontSize: 11.5 } },
            lt('（复用 dsh-ntr 已配置智能体，隐藏临时会话，仅放行只读工具）', '(reuses dsh-ntr agents, hidden session, read-only tools allowed)'))),
        ntrAgents.length ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 } },
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('ACP 智能体', 'ACP agent')),
            h('select', {
              value: llmModal.ntrAgent || '',
              disabled: llmModal.mode !== 'ntr',
              onChange: (event) => {
                const nextAgent = event.target.value
                setLlmModal((prev) => prev && Object.assign({}, prev, {
                  mode: 'ntr', ntrAgent: nextAgent, ntrModel: '', ntrEffort: '', error: '',
                }))
              },
              style: inputStyle,
            }, ntrAgents.map((a) => h('option', { key: a.id, value: a.id },
              a.title + ' (' + a.id + ')')))),
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('模型（可选）', 'Model (optional)')),
            h('select', {
              value: llmModal.ntrModel || '',
              disabled: llmModal.mode !== 'ntr',
              onChange: (event) => setLlmModal((prev) => prev && Object.assign({}, prev, {
                mode: 'ntr', ntrModel: event.target.value, ntrEffort: '', error: '',
              })),
              style: monoInputStyle,
            }, [h('option', { key: '_default', value: '' }, lt('跟随智能体默认模型', 'Follow agent default'))].concat(
              selectedNtrModels.map((m) => h('option', { key: m.id, value: m.id },
                m.name && m.name !== m.id ? (m.name + ' (' + m.id + ')') : m.id)),
              llmModal.ntrModel && !selectedNtrModels.some((m) => m.id === llmModal.ntrModel)
                ? [h('option', { key: '_stale:' + llmModal.ntrModel, value: llmModal.ntrModel },
                  llmModal.ntrModel + lt('（当前不可用）', ' (unavailable)'))]
                : []))),
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('思考等级（可选）', 'Thinking level (optional)')),
            h('select', {
              value: llmModal.ntrEffort || '',
              disabled: llmModal.mode !== 'ntr' || (!selectedNtrEfforts.length && !llmModal.ntrEffort),
              onChange: (event) => setLlmModal((prev) => prev && Object.assign({}, prev, {
                mode: 'ntr', ntrEffort: event.target.value, error: '',
              })),
              style: inputStyle,
            }, selectedNtrEfforts.length
              ? [h('option', { key: '_default', value: '' },
                selectedNtrDefaultEffortObj
                  ? lt('跟随智能体默认（' + selectedNtrDefaultEffortObj.name + '）', 'Follow agent default (' + selectedNtrDefaultEffortObj.name + ')')
                  : lt('跟随智能体默认', 'Follow agent default'))].concat(
                selectedNtrEfforts.map((e) => h('option', { key: e.id, value: e.id },
                  e.name && e.name !== e.id ? (e.name + ' (' + e.id + ')') : e.id)),
                llmModal.ntrEffort && !selectedNtrEfforts.some((e) => e.id === llmModal.ntrEffort)
                  ? [h('option', { key: '_stale:' + llmModal.ntrEffort, value: llmModal.ntrEffort },
                    llmModal.ntrEffort + lt('（当前不可用）', ' (unavailable)'))]
                  : [])
              : (llmModal.ntrEffort
                ? [
                  h('option', { key: '_default', value: '' }, lt('跟随智能体默认', 'Follow agent default')),
                  h('option', { key: '_stale:' + llmModal.ntrEffort, value: llmModal.ntrEffort },
                    llmModal.ntrEffort + lt('（当前不可用）', ' (unavailable)')),
                ]
                : [h('option', { key: '_none', value: '' },
                  selectedNtrReasoning
                    ? lt('该模型不支持调整思考等级', 'Not configurable for this model')
                    : lt('暂未获取到思考等级', 'No thinking levels reported'))]))))
          : h('div', { style: { fontSize: 12, color: c.text2 } },
            !caps.hasNtrLlm
              ? lt(
                '当前 DSH 未检测到 dsh-ntr 的 ntrLlm 服务，请确认 dsh-ntr 已启用。',
                'The dsh-ntr ntrLlm service is unavailable. Ensure dsh-ntr is enabled.',
              )
              : lt(
                'dsh-ntr 暂未返回已配置的 ACP 智能体，请先在「设置 → NTR」中添加。',
                'No configured ACP agents returned by dsh-ntr yet. Add one under Settings → NTR.',
              )),
        h('div', { style: { fontSize: 11.5, color: c.text2 } },
          lt(
            '图片会直接透传给 ACP 智能体；若所选模型不支持识图，将由 ACP 侧直接报错。',
            'Images are forwarded directly to the ACP agent; unsupported models report errors from the ACP side.',
          ))) : null,
        Array.isArray(snap.providerErrors) && snap.providerErrors.length ? h('div', {
          style: { fontSize: 11.5, color: c.warn, lineHeight: 1.6 },
        }, lt(
          '部分提供方拉取模型列表失败：' + snap.providerErrors.map((e) => e.provider + '（' + e.error + '）').join('；'),
          'Some providers failed to list models: ' + snap.providerErrors.map((e) => e.provider + ' (' + e.error + ')').join('; '),
        )) : null,
        h('div', { style: { display: 'flex', gap: 10, justifyContent: 'flex-end', borderTop: '1px solid ' + c.border, paddingTop: 12, position: 'sticky', bottom: 0, zIndex: 2, background: c.layer1 } },
          button(lt('取消', 'Cancel'), closeLlmModal, { disabled: llmBusy }),
          button(lt('保存', 'Save'), saveLlmSelection, { primary: true, disabled: !canSaveSelection }))) : null,
      snap && llmModal.tab === 'custom' ? h('div', { style: { display: 'grid', gap: 12 } },
        h('div', {
          style: { padding: '8px 10px', borderRadius: 8, background: c.layer2, fontSize: 12, color: c.text2, lineHeight: 1.65 },
        }, lt(
          '自定义提供方直接保存到 DSH 宿主模型配置（' + (caps.settingsNs || 'llm-pi-ai') + ' + 凭据存储），同时可在 DSH 与本插件中选用；不会修改 DSH 默认对话模型，API Key 不会明文写入插件配置。',
          'Custom providers are written directly to DSH host settings (' + (caps.settingsNs || 'llm-pi-ai') + ' + credential store), so they work in both DSH and this plugin. DSH default chat model is unchanged, and API keys are never stored in plaintext inside plugin JSON.',
        )),
        !caps.canManageProviders ? h('div', {
          style: { padding: '8px 10px', borderRadius: 8, background: c.layer2, border: '1px solid ' + c.warn, fontSize: 12, color: c.warn },
        }, lt(
          '当前 DSH 宿主未开放可写的 llm-pi-ai 模型配置；请前往 DSH 官方「设置 → 模型」添加自定义提供方后，回到「选择模型」刷新列表。',
          'This DSH host does not expose writable llm-pi-ai settings. Add custom providers in DSH Settings → Models, then refresh the Select Model tab.',
        )) : null,
        customProviders.length ? h('div', { style: { display: 'grid', gap: 6 } },
          h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } },
            lt('已配置的自定义提供方', 'Configured custom providers')),
          customProviders.map((entry) => h('div', {
            key: entry.route,
            style: {
              display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
              padding: '8px 10px', borderRadius: 8, background: c.layer2, border: '1px solid ' + c.border, fontSize: 12,
            },
          },
          h('div', { style: { flex: '1 1 240px', minWidth: 0, display: 'grid', gap: 2 } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
              h('span', { style: { fontWeight: 600, color: c.text } }, entry.displayName),
              h('span', { style: { fontFamily: mono, fontSize: 11, color: c.text2 } }, entry.route),
              entry.isCatalog ? chip(lt('内置目录', 'Catalog'), 'idle') : null,
              chip(
                entry.apiKeyEnv ? (entry.apiKeyConfigured ? lt('已配置 Key', 'Key set') : lt('未配置 Key', 'Key missing')) : lt('无需 Key', 'No key'),
                entry.apiKeyEnv ? (entry.apiKeyConfigured ? 'ok' : 'warn') : 'idle',
              )),
            h('div', { style: { fontFamily: mono, fontSize: 11, color: c.text2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
              entry.api + ' · ' + (entry.baseURL || '-') + ' · ' + (entry.models ? entry.models.length : 0) + ' models')),
          h('div', { style: { display: 'flex', gap: 6 } },
            entry.models && entry.models.length ? button(lt('使用', 'Use'), () => {
              const first = entry.models[0].id
              setLlmModal((prev) => prev && Object.assign({}, prev, {
                tab: 'select', mode: 'dsh', provider: entry.route, model: first, error: '',
              }))
            }, { disabled: !caps.hasLlm || llmBusy }) : null,
            entry.editable ? button(lt('编辑', 'Edit'), () => startEditCustom(entry), { disabled: !caps.canManageProviders || llmBusy }) : null,
            entry.deletable ? button(lt('删除', 'Delete'), () => setLlmDeleteConfirm(entry.route), { disabled: !caps.canManageProviders || llmBusy }) : null)))) : null,
        h('div', {
          style: { display: 'grid', gap: 10, padding: 12, borderRadius: 8, border: '1px solid ' + c.border, background: c.layer2 },
        },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
          h('div', { style: { fontSize: 12.5, fontWeight: 600, color: c.text } },
            draft.editing
              ? lt('编辑提供方：' + draft.route, 'Edit provider: ' + draft.route)
              : lt('新增自定义 OpenAI 兼容接口', 'Add custom OpenAI-compatible provider')),
          h('div', { style: { flex: 1 } }),
          draft.editing ? button(lt('取消编辑', 'Cancel edit'), () => updateProviderDraft(emptyProviderDraft()), { disabled: llmBusy }) : null),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 } },
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('显示名称', 'Display name')),
            h('input', {
              type: 'text', value: draft.displayName || '', disabled: !caps.canManageProviders || draft.saving,
              placeholder: lt('例如：我的中转 / 本地 Ollama', 'e.g. My Gateway / Local Ollama'),
              onChange: (event) => {
                const val = event.target.value
                const patch = { displayName: val }
                if (!draft.editing && !draft.routeTouched) {
                  patch.route = suggestLlmRoute(val) || suggestLlmRoute(draft.baseURL)
                }
                updateProviderDraft(patch)
              },
              style: inputStyle,
            })),
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('提供方 ID', 'Provider ID')),
            h('input', {
              type: 'text', value: draft.route || '', disabled: !caps.canManageProviders || draft.saving || draft.editing,
              placeholder: 'my-openai',
              onChange: (event) => updateProviderDraft({ route: event.target.value, routeTouched: true }),
              style: monoInputStyle,
            }))),
        h('div', { className: 'tw-llm-proto-grid' },
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('协议', 'Protocol')),
            h('select', {
              value: draft.api || 'openai-completions', disabled: !caps.canManageProviders || draft.saving,
              onChange: (event) => updateProviderDraft({ api: event.target.value }),
              style: inputStyle,
            }, protocols.map((proto) => h('option', { key: proto, value: proto }, protocolLabelMap[proto] || proto)))),
          h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
            h('span', null, lt('接口地址 Base URL', 'Base URL')),
            h('input', {
              type: 'text', value: draft.baseURL || '', disabled: !caps.canManageProviders || draft.saving,
              placeholder: 'https://api.openai.com/v1',
              onChange: (event) => {
                const val = event.target.value
                const patch = { baseURL: val, baseURLDirty: true }
                if (!draft.editing && !draft.routeTouched && !suggestLlmRoute(draft.displayName)) {
                  patch.route = suggestLlmRoute(val)
                }
                updateProviderDraft(patch)
              },
              style: monoInputStyle,
            }))),
        h('label', { style: { display: 'grid', gap: 4, fontSize: 12, color: c.text2 } },
          h('span', null, 'API Key'),
          h('input', {
            type: 'password', value: draft.apiKey || '', autoComplete: 'new-password',
            disabled: !caps.canManageProviders || draft.saving || draft.clearKey,
            placeholder: draft.editing && draft.apiKeyConfigured
              ? lt('留空保持现有密钥不变（' + draft.apiKeyEnv + '）', 'Leave blank to keep stored key (' + draft.apiKeyEnv + ')')
              : lt('可选；留空表示无需认证', 'Optional; leave blank if endpoint requires no auth'),
            onChange: (event) => updateProviderDraft({ apiKey: event.target.value }),
            style: monoInputStyle,
          }),
          draft.editing && draft.apiKeyEnv ? h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: c.text2, cursor: 'pointer' } },
            h('input', {
              type: 'checkbox', checked: Boolean(draft.clearKey),
              disabled: !caps.canManageProviders || draft.saving,
              onChange: (event) => updateProviderDraft({ clearKey: event.target.checked, apiKey: event.target.checked ? '' : draft.apiKey }),
            }),
            lt('清除已存密钥', 'Clear stored key')) : null,
          !caps.credentialsWritable ? h('span', { style: { fontSize: 11.5, color: c.warn } },
            lt(
              '注意：当前宿主凭据服务不可写；请留空 API Key 并通过环境变量配置。',
              'Note: DSH credentials service is not writable in this host; leave API Key blank and set the env var manually.',
            )) : null),
        h('div', { style: { display: 'grid', gap: 8 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('span', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, lt('模型列表', 'Models')),
            h('div', { style: { flex: 1 } }),
            button(draft.discovering ? lt('获取中…', 'Fetching…') : lt('获取模型列表', 'Fetch models'), discoverCustomModels, {
              disabled: !caps.canDiscover || draft.discovering || draft.saving || (!draft.baseURL && !draft.editing),
            }),
            button(lt('手动添加模型', 'Add model manually'), () => updateProviderDraft({
              models: (draft.models || []).concat([{ _key: nextLlmRowKey(), id: '', name: '', vision: false, contextWindow: '', maxTokens: '' }]),
            }), { disabled: !caps.canManageProviders || draft.saving })),
          draft.discovered && draft.discovered.length ? h('div', {
            style: { display: 'grid', gap: 6, padding: 8, borderRadius: 8, background: c.layer1, border: '1px solid ' + c.border },
          },
          draft.discovered.length > 10 ? h('input', {
            type: 'text', value: draft.discoverFilter || '',
            placeholder: lt('筛选拉取到的模型…', 'Filter discovered models…'),
            onChange: (event) => updateProviderDraft({ discoverFilter: event.target.value }),
            style: monoInputStyle,
          }) : null,
          h('div', { style: { maxHeight: 150, overflowY: 'auto', display: 'flex', flexWrap: 'wrap', gap: 6 } },
            filteredDiscovered.map((m) => {
              const picked = addedModelIds.has(m.id)
              return h('button', {
                key: m.id, type: 'button',
                className: 'tw-btn' + (picked ? '' : ' tw-ghost'),
                onClick: () => toggleDiscoveredModel(m),
                style: {
                  padding: '4px 8px', fontSize: 11.5, borderRadius: 6, fontFamily: mono, cursor: 'pointer',
                  border: '1px solid ' + (picked ? c.accent : c.borderStrong),
                  color: picked ? c.accent : c.text,
                },
              }, (picked ? '✓ ' : '+ ') + m.id + (m.vision ? ' [Vision]' : ''))
            }))) : null,
          (draft.models || []).length ? h('div', { style: { display: 'grid', gap: 6 } },
            (draft.models || []).map((m, idx) => h('div', {
              key: m._key || m.id || idx,
              className: 'tw-llm-model-row',
            },
            h('input', {
              type: 'text', value: m.id || '', disabled: !caps.canManageProviders || draft.saving,
              placeholder: 'gpt-4o / qwen-vl',
              onChange: (event) => {
                const nextModels = draft.models.slice()
                nextModels[idx] = Object.assign({}, m, { id: event.target.value })
                updateProviderDraft({ models: nextModels })
              },
              style: monoInputStyle,
            }),
            h('input', {
              type: 'text', value: m.name || '', disabled: !caps.canManageProviders || draft.saving,
              placeholder: lt('显示名（可选）', 'Display name (opt)'),
              onChange: (event) => {
                const nextModels = draft.models.slice()
                nextModels[idx] = Object.assign({}, m, { name: event.target.value })
                updateProviderDraft({ models: nextModels })
              },
              style: inputStyle,
            }),
            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: c.text2, whiteSpace: 'nowrap', cursor: 'pointer' } },
              h('input', {
                type: 'checkbox', checked: Boolean(m.vision),
                disabled: !caps.canManageProviders || draft.saving,
                onChange: (event) => {
                  const nextModels = draft.models.slice()
                  nextModels[idx] = Object.assign({}, m, { vision: event.target.checked })
                  updateProviderDraft({ models: nextModels })
                },
              }),
              lt('支持读图', 'Vision')),
            h('button', {
              type: 'button', className: 'tw-btn tw-ghost',
              disabled: !caps.canManageProviders || draft.saving,
              onClick: () => updateProviderDraft({ models: draft.models.filter((_, i) => i !== idx) }),
              style: { padding: '5px 8px', fontSize: 11.5, cursor: 'pointer', color: c.text2 },
            }, '✕'))))
            : h('div', { style: { fontSize: 11.5, color: c.text2 } },
              lt(
                '点击上方「获取模型列表」或「手动添加模型」，至少添加 1 个模型 ID。',
                'Click "Fetch models" above or "Add model manually" to add at least one model ID.',
              ))),
        h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: c.text, cursor: 'pointer' } },
          h('input', {
            type: 'checkbox', checked: Boolean(draft.setAsActive),
            disabled: !caps.canManageProviders || draft.saving,
            onChange: (event) => updateProviderDraft({ setAsActive: event.target.checked }),
          }),
          lt('保存后立即设为 Tela 当前 LLM', 'Use as Tela active LLM after saving')),
        draft.error ? h('div', { style: { fontSize: 11.5, color: c.error } }, draft.error) : null,
        h('div', { style: { display: 'flex', gap: 10, justifyContent: 'flex-end', paddingTop: 6 } },
          button(lt('关闭', 'Close'), closeLlmModal, { disabled: llmBusy }),
          button(lt('保存到 DSH', 'Save to DSH'), saveCustomProvider, {
            primary: true,
            disabled: !caps.canManageProviders || llmBusy || !(draft.models && draft.models.length),
          })))) : null))
}
