// Prompt profile selector menu, H3 prompt profile manager modal, and image prompt template modal.
import React from 'react'
import { h, uiLang } from '../i18n/runtime.js'
import {
  PROMPT_GROUP_IDS,
  PROMPT_GROUP_LABELS,
  PROMPT_DEFAULT_IDS,
  PROMPT_DEFAULT_NAME,
  PROMPT_FIXED_REQUIREMENTS,
  PROMPT_PLUGIN_REQUIREMENTS,
  fallbackPromptProfiles,
  newImageTemplateId,
  sanitizeImageTemplates,
  c,
  PROMPT_BUTTON_STYLE,
  mono,
  ShellMenuContext,
  computeShellMenuPos,
  call,
} from '../api.js'
import { button, ConfirmDialog } from '../components/primitives.js'

function PromptProfileMenuButton({ group, profile, profiles, onSelectProfile, onManage, panelRef, leadingAction, unified }) {
  const shellMenu = React.useContext(ShellMenuContext)
  const menuIdRef = React.useRef('prompt-' + Math.random().toString(36).slice(2, 9))
  const [open, setOpen] = React.useState(false)
  const [menuPos, setMenuPos] = React.useState(null)
  const wrapRef = React.useRef(null)
  const buttonRef = React.useRef(null)
  const menuElRef = React.useRef(null)
  const menuNodeRef = React.useRef(null)
  React.useEffect(() => {
    if (!open) return undefined
    const closeOnOutside = (event) => {
      const target = event.target
      if (wrapRef.current && wrapRef.current.contains(target)) return
      if (menuElRef.current && menuElRef.current.contains(target)) return
      setOpen(false)
    }
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        setOpen(false)
        if (buttonRef.current && typeof buttonRef.current.focus === 'function') buttonRef.current.focus({ preventScroll: true })
      }
    }
    const closeOnScroll = (event) => {
      const target = event.target
      if (menuElRef.current && menuElRef.current.contains(target)) return
      setOpen(false)
    }
    let observer = null
    const shellEl = panelRef && panelRef.current
    if (shellEl && typeof ResizeObserver === 'function') {
      const prevW = shellEl.clientWidth
      const prevH = shellEl.clientHeight
      observer = new ResizeObserver(() => {
        if (shellEl.clientWidth !== prevW || shellEl.clientHeight !== prevH) setOpen(false)
      })
      observer.observe(shellEl)
    }
    document.addEventListener('pointerdown', closeOnOutside, true)
    document.addEventListener('keydown', closeOnEscape)
    document.addEventListener('scroll', closeOnScroll, true)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside, true)
      document.removeEventListener('keydown', closeOnEscape)
      document.removeEventListener('scroll', closeOnScroll, true)
      if (observer) observer.disconnect()
    }
  }, [open, panelRef])
  React.useEffect(() => { setOpen(false) }, [group])
  const profileName = profile && profile.name ? profile.name : PROMPT_DEFAULT_NAME
  const label = profileName
  const toggleMenu = () => {
    if (open) {
      setOpen(false)
      return
    }
    const button = buttonRef.current
    if (button) {
      const pos = computeShellMenuPos(button, panelRef && panelRef.current, {
        minWidth: 170, maxWidth: 230, align: 'left', minFlip: 180, maxHeight: 360,
      })
      setMenuPos({
        position: 'absolute',
        top: pos.top, bottom: pos.bottom, left: pos.left, right: 'auto',
        width: pos.width, minWidth: 0, maxWidth: 'none',
        maxHeight: pos.maxHeight, overflowY: 'auto',
      })
    } else {
      setMenuPos(null)
    }
    setOpen(true)
  }
  const pickProfile = (profileId) => {
    setOpen(false)
    onSelectProfile(profileId)
  }
  const manage = () => {
    setOpen(false)
    if (onManage) onManage()
  }
  const combined = Boolean(leadingAction)
  const unifiedButton = Boolean(unified) && !combined
  const profileLabel = unifiedButton
    ? h('span', {
      style: {
        flex: '0 1 auto', minWidth: 0, overflow: 'hidden',
        textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      },
    }, '提示词风格：' + label)
    : h('span', {
      style: {
        display: 'grid', gap: 0, textAlign: 'left', minWidth: 0, maxWidth: '100%',
      },
    },
    h('span', {
      style: {
        fontSize: 9.5, fontWeight: 600, lineHeight: 1,
        color: c.text2, whiteSpace: 'nowrap',
      },
    }, '提示词风格'),
    h('span', {
      style: {
        minWidth: 0, overflow: 'hidden', lineHeight: 1.15,
        textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      },
    }, label))
  const menuNode = open ? h('div', { ref: menuElRef, className: 'tw-menu', role: 'menu', style: menuPos || undefined },
      h('div', { className: 'tw-menu-head' }, '提示词风格'),
      (profiles || []).map((item) => h('button', {
        key: item.id, type: 'button', role: 'menuitemradio',
        'aria-checked': Boolean(profile && item.id === profile.id),
        className: 'tw-menu-item' + (profile && item.id === profile.id ? ' is-current' : ''),
        title: item.name,
        onClick: () => pickProfile(item.id),
      },
      h('span', { className: 'tw-menu-check' }, profile && item.id === profile.id ? '✓' : ''),
      h('span', { className: 'tw-menu-name' }, item.name))),
      h('div', { className: 'tw-menu-sep' }),
      h('button', {
        type: 'button', className: 'tw-menu-item', role: 'menuitem', onClick: manage,
      },
      h('span', { className: 'tw-menu-check' }, ''),
      h('span', { className: 'tw-menu-name' }, '管理提示词风格…'))
    ) : null
  React.useEffect(() => {
    if (!shellMenu) return undefined
    const id = menuIdRef.current
    if (open && menuNode) shellMenu.show(id, menuNode, () => setOpen(false))
    else shellMenu.hide(id)
    return undefined
  }, [open, menuPos, profiles, profile, shellMenu])
  React.useEffect(() => () => {
    if (shellMenu) shellMenu.hide(menuIdRef.current)
  }, [shellMenu])
  return h('span', {
    ref: wrapRef,
    className: combined ? 'tw-ai-pair' : undefined,
    style: combined
      ? undefined
      : { position: 'relative', display: 'inline-flex', alignItems: 'center', flex: '0 1 auto', minWidth: 0, maxWidth: '100%' },
  },
    combined ? h('button', {
      type: 'button',
      className: 'tw-ai-action',
      onClick: leadingAction.onClick,
      disabled: Boolean(leadingAction.disabled),
      title: leadingAction.title || leadingAction.label,
    }, leadingAction.label) : null,
    h('button', {
      ref: buttonRef,
      type: 'button', onClick: toggleMenu,
      className: combined ? 'tw-ai-pick' : (unifiedButton ? 'tw-btn' : 'tw-btn tw-soft'),
      'aria-haspopup': 'menu', 'aria-expanded': open,
      title: '选择 AI 扩写使用的提示词风格（当前：' + label + '）；菜单底部可以管理提示词风格',
      style: combined ? undefined : (unifiedButton
        ? Object.assign({}, PROMPT_BUTTON_STYLE, { maxWidth: 260, minWidth: 0 })
        : {
        maxWidth: 230, padding: '2px 6px', borderRadius: 8, fontSize: 11.5, lineHeight: 1.15,
        display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap',
        border: '1px solid ' + c.border, background: c.layer2, color: c.text, cursor: 'pointer',
        }),
    },
    profileLabel,
    h('svg', {
      viewBox: '0 0 24 24', width: 12, height: 12, fill: 'none',
      stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round',
      'aria-hidden': 'true',
      style: {
        flex: '0 0 auto', opacity: 0.65, transition: 'transform .15s ease',
        transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
      },
    }, h('path', { d: 'M6 9l6 6 6-6' }))),
    !shellMenu ? menuNode : null)
}

function PromptManagerModal({ initialGroup, profiles, prefs, onClose, onSave }) {
  const groups = PROMPT_GROUP_IDS
  const startGroup = groups.includes(initialGroup) ? initialGroup : 'fl'
  const [draft, setDraft] = React.useState(() => JSON.parse(JSON.stringify(profiles || fallbackPromptProfiles())))
  const initialFingerprintRef = React.useRef(JSON.stringify(draft))
  const [group, setGroup] = React.useState(startGroup)
  const [view, setView] = React.useState('list')
  const [profileId, setProfileId] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  const [closeConfirm, setCloseConfirm] = React.useState(false)
  const list = Array.isArray(draft[group]) ? draft[group] : []
  const current = profileId ? list.find((item) => item.id === profileId) || null : null
  const dirty = JSON.stringify(draft) !== initialFingerprintRef.current
  const activeId = prefs && prefs[group] && prefs[group].profileId

  function makeId(prefix) {
    return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
  }
  function uniqueName(base, items) {
    let candidate = base
    let suffix = 2
    while (items.some((item) => item.name === candidate)) {
      candidate = base + ' ' + suffix
      suffix += 1
    }
    return candidate
  }
  function updateProfile(mutator) {
    if (!current) return
    setDraft((prev) => {
      const next = JSON.parse(JSON.stringify(prev))
      const sourceList = Array.isArray(next[group]) ? next[group] : []
      const target = sourceList.find((item) => item.id === profileId)
      if (target) mutator(target)
      next[group] = sourceList
      return next
    })
    setError('')
  }
  function switchGroup(nextGroup) {
    if (nextGroup === group) return
    setGroup(nextGroup)
    setView('list')
    setProfileId('')
    setError('')
  }
  function openProfile(id) {
    setProfileId(id)
    setView('detail')
    setError('')
  }
  function backToList() {
    setView('list')
    setProfileId('')
    setError('')
  }
  function copyProfile(item) {
    if (!item || busy) return
    const sourceList = list
    const copy = JSON.parse(JSON.stringify(item))
    copy.id = makeId('custom-' + group)
    copy.group = group
    copy.name = uniqueName(String(item.name || '风格') + ' 副本', sourceList)
    copy.rules = (copy.rules || []).map((rule) => Object.assign({}, rule, { id: makeId('rule') }))
    setDraft((prev) => {
      const next = JSON.parse(JSON.stringify(prev))
      const targetList = Array.isArray(next[group]) ? next[group] : []
      targetList.push(copy)
      next[group] = targetList
      return next
    })
    setProfileId(copy.id)
    setView('detail')
    setError('')
  }
  function newProfile() {
    if (busy) return
    const profile = {
      id: makeId('custom-' + group),
      group,
      name: uniqueName('新风格', list),
      rules: [],
      extra: '',
    }
    setDraft((prev) => {
      const next = JSON.parse(JSON.stringify(prev))
      const targetList = Array.isArray(next[group]) ? next[group] : []
      targetList.push(profile)
      next[group] = targetList
      return next
    })
    setProfileId(profile.id)
    setView('detail')
    setError('')
  }
  function deleteProfile(item) {
    if (!item || busy) return
    if (list.length <= 1) {
      setError('每个功能至少保留一个风格')
      return
    }
    setDraft((prev) => {
      const next = JSON.parse(JSON.stringify(prev))
      next[group] = (Array.isArray(next[group]) ? next[group] : []).filter((entry) => entry.id !== item.id)
      return next
    })
    if (profileId === item.id) {
      setView('list')
      setProfileId('')
    }
    setError('')
  }
  function patchProfile(patch) {
    updateProfile((target) => Object.assign(target, patch))
  }
  function addRule() {
    updateProfile((target) => {
      const rules = Array.isArray(target.rules) ? target.rules : []
      rules.push({ id: makeId('rule'), label: '', text: '', enabled: true })
      target.rules = rules
    })
  }
  function patchRule(index, patch) {
    updateProfile((target) => {
      const rules = Array.isArray(target.rules) ? target.rules : []
      rules[index] = Object.assign({}, rules[index], patch)
      target.rules = rules
    })
  }
  function removeRule(index) {
    updateProfile((target) => {
      const rules = Array.isArray(target.rules) ? target.rules : []
      rules.splice(index, 1)
      target.rules = rules
    })
  }
  function requestClose() {
    if (busy) return
    if (dirty) {
      setCloseConfirm(true)
      return
    }
    onClose()
  }
  function saveManager() {
    if (busy) return
    for (const groupId of groups) {
      const groupList = Array.isArray(draft[groupId]) ? draft[groupId] : []
      if (!groupList.length) {
        setGroup(groupId)
        setView('list')
        setProfileId('')
        setError('每个功能至少保留一个风格')
        return
      }
      const seenNames = new Set()
      for (const item of groupList) {
        const name = String(item.name || '').trim()
        if (!name) {
          setGroup(groupId)
          setProfileId(item.id)
          setView('detail')
          setError('风格名称不能为空')
          return
        }
        if (seenNames.has(name)) {
          setGroup(groupId)
          setProfileId(item.id)
          setView('detail')
          setError('同一功能下的风格名称不能重复：' + name)
          return
        }
        seenNames.add(name)
      }
    }
    const all = []
    for (const groupId of groups) {
      for (const item of (draft[groupId] || [])) {
        all.push({
          id: item.id,
          group: groupId,
          name: String(item.name || '').trim(),
          rules: (item.rules || [])
            .filter((rule) => String(rule.text || '').trim())
            .map((rule) => ({
              id: rule.id,
              label: String(rule.label || '').trim(),
              text: String(rule.text || '').trim(),
              enabled: rule.enabled !== false,
            })),
          extra: String(item.extra || '').trim(),
        })
      }
    }
    setBusy(true)
    setError('')
    Promise.resolve(onSave(all)).then(
      () => { setBusy(false); onClose() },
      (err) => { setBusy(false); setError(String((err && err.message) || err)) })
  }

  const inputStyle = {
    width: '100%', boxSizing: 'border-box', padding: '6px 9px', borderRadius: 8,
    border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
    font: 'inherit', fontSize: 12, lineHeight: 1.55,
  }
  const smallButtonStyle = {
    padding: '5px 10px', borderRadius: 8, fontSize: 11.5, cursor: 'pointer',
    border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
    whiteSpace: 'nowrap',
  }
  const primaryButtonStyle = {
    padding: '6px 12px', borderRadius: 8, fontSize: 12, cursor: busy ? 'default' : 'pointer',
    border: '1px solid transparent', background: c.brand, color: 'var(--dsw-alias-bg-base)',
    fontWeight: 600, whiteSpace: 'nowrap', opacity: busy ? 0.55 : 1,
  }
  const profileTab = (item) => h('button', {
    key: item[0], type: 'button', onClick: () => switchGroup(item[0]),
    disabled: busy,
    style: {
      padding: '5px 12px', borderRadius: 8, fontSize: 12, cursor: busy ? 'default' : 'pointer',
      border: '1px solid ' + (group === item[0] ? c.brand : c.border),
      background: group === item[0] ? 'color-mix(in srgb, ' + c.brand + ' 14%, transparent)' : c.layer2,
      color: c.text, fontWeight: group === item[0] ? 600 : 400,
    },
  }, item[1])
  const currentBadge = () => h('span', {
    className: 'tw-badge',
    style: { padding: '1px 8px', borderRadius: 999, fontSize: 10.5 },
  }, '当前使用')
  const profileSummary = (item) => {
    const count = (item.rules || [])
      .filter((rule) => rule.enabled !== false && String(rule.text || '').trim()).length
    const extraLength = String(item.extra || '').trim().length
    if (!count && !extraLength) return '仅 H3 固定要求'
    return count + ' 条可选要求' + (extraLength ? ' · 额外要求 ' + extraLength + ' 字' : '')
  }

  const groupTabs = h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
    PROMPT_GROUP_IDS.map((id) => profileTab([id, PROMPT_GROUP_LABELS[id]])))

  const listView = h('div', { style: { display: 'grid', gap: 10 } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
      h('div', { style: { fontSize: 13, fontWeight: 600, color: c.text } }, '风格列表'),
      h('span', { style: { fontSize: 11.5, color: c.text2 } }, '共 ' + list.length + ' 个'),
      h('div', { style: { flex: 1 } }),
      h('button', {
        type: 'button', onClick: newProfile, disabled: busy,
        style: primaryButtonStyle,
      }, '＋ 新建风格')),
    h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.6 } },
      '当前使用哪个风格仍在 AI 扩写旁的下拉中切换；这里负责新建和编辑。'),
    !list.length ? h('div', {
      style: { padding: '18px 12px', border: '1px dashed ' + c.border, borderRadius: 10, fontSize: 12, color: c.text2 },
    }, '还没有风格；点击右上角「＋ 新建风格」开始。') :
      list.map((item) => h('div', {
        key: item.id,
        style: {
          display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
          padding: '10px 12px', border: '1px solid ' + c.border, borderRadius: 10, background: c.layer2,
        },
      },
      h('button', {
        type: 'button', onClick: () => openProfile(item.id), disabled: busy,
        style: {
          flex: '1 1 260px', minWidth: 0, display: 'flex', alignItems: 'center', gap: 10,
          border: 'none', background: 'transparent', color: c.text, padding: 0,
          textAlign: 'left', cursor: busy ? 'default' : 'pointer',
        },
      },
      h('div', { style: { minWidth: 0, flex: 1, display: 'grid', gap: 3 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
          h('span', {
            style: {
              minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              fontSize: 13, fontWeight: 600, color: c.text,
            },
          }, item.name),
          activeId === item.id ? currentBadge() : null),
        h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.5 } }, profileSummary(item))),
      h('span', { style: { flex: '0 0 auto', fontSize: 11.5, color: c.text2, whiteSpace: 'nowrap' } }, '编辑 ›')),
      h('button', {
        type: 'button', onClick: () => copyProfile(item), disabled: busy,
        style: Object.assign({}, smallButtonStyle, { opacity: busy ? 0.55 : 1 }),
      }, '复制'),
      h('button', {
        type: 'button', onClick: () => deleteProfile(item), disabled: busy || list.length <= 1,
        title: list.length <= 1 ? '每个功能至少保留一个风格' : '删除这个风格',
        style: Object.assign({}, smallButtonStyle, {
          color: c.error,
          opacity: busy || list.length <= 1 ? 0.55 : 1,
          cursor: busy || list.length <= 1 ? 'default' : 'pointer',
        }),
      }, '删除'))))

  const detailView = current ? h('div', { style: { display: 'grid', gap: 10 } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
      h('button', {
        type: 'button', onClick: backToList, disabled: busy,
        style: {
          padding: 0, border: 'none', background: 'transparent', color: c.text2,
          fontSize: 12, cursor: busy ? 'default' : 'pointer',
        },
      }, '← 返回风格列表'),
      h('div', { style: { flex: 1 } }),
      activeId === current.id ? currentBadge() : null),
    h('div', { style: { display: 'grid', gap: 6 } },
      h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '风格名称'),
      h('input', {
        value: current.name || '',
        onChange: (event) => patchProfile({ name: event.target.value }),
        placeholder: '例如：真实感增强提示词扩写',
        style: inputStyle,
      })),
    h('div', {
      style: {
        display: 'grid', gap: 6, padding: '10px 12px', borderRadius: 10,
        border: '1px solid ' + c.border, background: c.layer2,
      },
    },
    h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, 'H3 固定要求（官方 h3-prompt-writing）'),
    h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.6 } },
      '按官方标准：字段、结构、标签、时间记法和原文保留规则不可修改，所有视频模式的扩写正文固定为英文（旁白、对白、招牌、画面文字等原文保留），标准风格 FL2VA 偏好单镜头；自定义风格可以调整内容、风格和镜头偏好，但不能改变正文语言。'),
    h('ul', {
      style: {
        margin: 0, paddingLeft: 18, display: 'grid', gap: 4,
        fontSize: 11.5, color: c.text2, lineHeight: 1.65,
      },
    }, (PROMPT_FIXED_REQUIREMENTS[group] || []).map((text, index) => h('li', { key: 'fixed-' + index }, text)))),
    (PROMPT_PLUGIN_REQUIREMENTS[group] || []).length ? h('div', {
      style: {
        display: 'grid', gap: 6, padding: '10px 12px', borderRadius: 10,
        border: '1px solid ' + c.border, background: c.layer2,
      },
    },
    h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '插件固定约定'),
    h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.6 } },
      '长视频拆分、续帧和合并使用的固定输出约定，不是 H3 官方要求。'),
    h('ul', {
      style: {
        margin: 0, paddingLeft: 18, display: 'grid', gap: 4,
        fontSize: 11.5, color: c.text2, lineHeight: 1.65,
      },
    }, PROMPT_PLUGIN_REQUIREMENTS[group].map((text, index) => h('li', { key: 'plugin-' + index }, text)))) : null,
    h('div', { style: { display: 'grid', gap: 8 } },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
        h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '可选要求'),
        h('span', { style: { fontSize: 11, color: c.text2 } }, '勾选后作为要求发给 AI；名称和内容可以修改')),
      h('div', { style: { display: 'grid', gap: 8 } },
        (Array.isArray(current.rules) ? current.rules : []).map((rule, index) => h('div', {
          key: rule.id || index,
          className: 'tw-rule-row',
        },
        h('input', {
          type: 'checkbox', checked: rule.enabled !== false,
          style: { marginTop: 8 }, onChange: (event) => patchRule(index, { enabled: event.target.checked }),
        }),
        h('input', {
          value: rule.label || '', placeholder: '要求名称',
          onChange: (event) => patchRule(index, { label: event.target.value }),
          style: inputStyle,
        }),
        h('textarea', {
          value: rule.text || '', placeholder: '写清这条要求', rows: 2,
          onChange: (event) => patchRule(index, { text: event.target.value }),
          style: Object.assign({}, inputStyle, { resize: 'vertical' }),
        }),
        h('button', {
          type: 'button', onClick: () => removeRule(index), disabled: busy,
          style: Object.assign({}, smallButtonStyle, {
            padding: '5px 8px', fontSize: 11, color: c.error,
            opacity: busy ? 0.55 : 1,
          }),
        }, '移除'))),
        !current.rules || !current.rules.length
          ? h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.6 } },
            '还没有可选要求；可以添加，也可以只保留 H3 固定要求。')
          : null),
      h('button', {
        type: 'button', onClick: addRule, disabled: busy,
        style: Object.assign({}, smallButtonStyle, {
          justifySelf: 'start', opacity: busy ? 0.55 : 1,
        }),
      }, '＋ 添加要求')),
    h('div', { style: { display: 'grid', gap: 6 } },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
        h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '额外要求'),
        h('span', { style: { fontSize: 11, color: c.text2 } }, '可直接粘贴 skill 要求')),
      h('textarea', {
        value: current.extra || '', rows: 5,
        placeholder: '把 skill 的方法要求整理后粘贴在这里…',
        onChange: (event) => patchProfile({ extra: event.target.value }),
        style: Object.assign({}, inputStyle, { resize: 'vertical' }),
      }))) : h('div', { style: { display: 'grid', gap: 8 } },
    h('button', {
      type: 'button', onClick: backToList, disabled: busy,
      style: {
        justifySelf: 'start', padding: 0, border: 'none', background: 'transparent',
        color: c.text2, fontSize: 12, cursor: busy ? 'default' : 'pointer',
      },
    }, '← 返回风格列表'),
    h('div', { style: { fontSize: 12, color: c.text2 } }, '找不到这个风格，请返回风格列表。'))

  return h('div', {
    className: 'tw-panel-overlay',
    style: {
      background: 'rgba(0,0,0,0.55)', zIndex: 10001,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, cursor: 'default',
    },
    onClick: (event) => { if (event.target === event.currentTarget) requestClose() },
  },
  h('div', {
    className: 'tw-cfg-card tw-form tw-prompt-style-card',
  },
  h('div', { className: 'tw-cfg-head' },
    h('div', { style: { minWidth: 0, flex: 1 } },
      h('div', { className: 'tw-cfg-title' }, '管理提示词风格'),
      h('div', { className: 'tw-cfg-subtitle' }, '按功能管理提示词风格；H3 固定结构不变，其余可选和额外要求由你调整。')),
    h('button', {
      type: 'button', className: 'tw-cfg-close', onClick: requestClose,
      disabled: busy, title: '关闭',
    }, '✕')),
  h('div', { className: 'tw-cfg-body' },
    groupTabs,
    view === 'detail' ? detailView : listView),
  h('div', { className: 'tw-cfg-foot' },
    h('span', { style: { fontSize: 11.5, color: error ? c.error : c.text2, flex: '1 1 260px' } },
      error || '修改风格后请点保存并关闭。'),
    h('div', { style: { display: 'flex', gap: 8 } },
      h('button', {
        type: 'button', onClick: requestClose, disabled: busy,
        style: {
          padding: '7px 14px', borderRadius: 8, fontSize: 12.5, cursor: busy ? 'default' : 'pointer',
          border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
        },
      }, '关闭'),
      h('button', {
        type: 'button', onClick: saveManager, disabled: busy,
        style: {
          padding: '7px 14px', borderRadius: 8, fontSize: 12.5, cursor: busy ? 'default' : 'pointer',
          border: '1px solid transparent', background: c.brand, color: 'var(--dsw-alias-bg-base)',
          fontWeight: 600,
        },
      }, busy ? '保存中…' : '保存并关闭')))),
  closeConfirm ? h(ConfirmDialog, {
    title: '放弃未保存的修改？',
    detail: '提示词风格的修改还没有保存。',
    confirmLabel: '放弃并关闭',
    cancelLabel: '继续编辑',
    onConfirm: () => { setCloseConfirm(false); onClose() },
    onCancel: () => setCloseConfirm(false),
  }) : null)
}

function ImagePromptTemplateModal({
  modeLabel, templates, fixedBaseId, startNew, initialName, initialText,
  onClose, onChange, onSetFixedBase,
}) {
  const list = Array.isArray(templates) ? templates : []
  const [view, setView] = React.useState(startNew ? 'edit' : 'list')
  const [editingId, setEditingId] = React.useState('')
  const [name, setName] = React.useState(initialName || '')
  const [text, setText] = React.useState(initialText || '')
  const [error, setError] = React.useState('')
  const [pendingDelete, setPendingDelete] = React.useState('')
  React.useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const inputStyle = {
    width: '100%', boxSizing: 'border-box', padding: '7px 10px', borderRadius: 8,
    fontSize: 12.5, color: c.text, background: 'var(--dsw-alias-bg-base)',
    border: '1px solid ' + c.borderStrong, outline: 'none',
  }
  const smallButton = {
    padding: '5px 9px', borderRadius: 7, fontSize: 11.5, cursor: 'pointer',
    border: '1px solid ' + c.borderStrong, background: c.layer1, color: c.text,
  }
  const beginNew = () => {
    setEditingId('')
    setName('')
    setText('')
    setError('')
    setPendingDelete('')
    setView('edit')
  }
  const beginEdit = (item) => {
    setEditingId(item.id)
    setName(item.name || '')
    setText(item.text || '')
    setError('')
    setPendingDelete('')
    setView('edit')
  }
  const backToList = () => {
    setView('list')
    setEditingId('')
    setError('')
    setPendingDelete('')
  }
  const saveTemplate = () => {
    const cleanName = name.trim()
    const content = text.trim()
    if (!cleanName) { setError('请输入模板名称'); return }
    if (!content) { setError('请输入模板内容'); return }
    if (list.some((item) => item.name.trim() === cleanName && item.id !== editingId)) {
      setError('模板名称已经存在')
      return
    }
    const next = editingId
      ? list.map((item) => (item.id === editingId
        ? Object.assign({}, item, { name: cleanName, text: content })
        : item))
      : list.concat([{ id: newImageTemplateId(), name: cleanName, text: content }])
    onChange(next)
    backToList()
  }
  const removeTemplate = (id) => {
    if (pendingDelete !== id) {
      setPendingDelete(id)
      return
    }
    onChange(list.filter((item) => item.id !== id))
    if (fixedBaseId === id) onSetFixedBase('')
    setPendingDelete('')
  }
  const title = view === 'edit'
    ? (editingId ? '编辑模板' : '新建模板')
    : '提示词模板库'
  return h('div', {
    className: 'tw-panel-overlay',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': title,
    style: {
      background: 'rgba(0,0,0,0.55)', zIndex: 10001,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, cursor: 'default',
    },
    onClick: (event) => { if (event.target === event.currentTarget) onClose() },
  },
  h('div', {
    className: 'tw-cfg-card tw-form',
    style: { width: 'min(720px, 100%)' },
    onClick: (event) => event.stopPropagation(),
  },
    h('div', { className: 'tw-cfg-head' },
      h('div', { style: { minWidth: 0, flex: 1 } },
        h('div', { className: 'tw-cfg-title' }, title),
        h('div', { className: 'tw-cfg-subtitle' },
          [modeLabel, ' · ', '模板只属于当前模式'])),
      h('button', {
        type: 'button', className: 'tw-cfg-close', onClick: onClose, title: '关闭',
      }, '✕')),
    h('div', { className: 'tw-cfg-body' },
      view === 'edit'
        ? h('div', { style: { display: 'grid', gap: 12 } },
          h('div', { style: { display: 'grid', gap: 6 } },
            h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '模板名称'),
            h('input', {
              value: name, onChange: (event) => setName(event.target.value),
              placeholder: '例如：写实棚拍产品', style: inputStyle,
            })),
          h('div', { style: { display: 'grid', gap: 6 } },
            h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '模板内容'),
            h('textarea', {
              value: text, rows: 8, spellCheck: false,
              onChange: (event) => setText(event.target.value),
              placeholder: '写入固定底稿或完整提示词；套用时会填入当前提示词。',
              style: Object.assign({}, inputStyle, { lineHeight: 1.7, resize: 'vertical', minHeight: 170 }),
            })),
          error ? h('div', { style: { fontSize: 11.5, color: c.error } }, error) : null)
        : h('div', { style: { display: 'grid', gap: 10 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
            h('button', {
              type: 'button',
              onClick: beginNew,
              style: Object.assign({}, smallButton, {
                border: '1px solid transparent', background: c.brand,
                color: 'var(--dsw-alias-bg-base)', fontWeight: 600,
              }),
            }, '＋ 新建模板'),
            h('span', { style: { fontSize: 11.5, color: c.text2 } },
              '固定底稿从当前模式的模板里选择；没有选择时为无。')),
          !list.length
            ? h('div', { style: { fontSize: 12, color: c.text2, lineHeight: 1.7 } },
              '还没有模板。可以先在提示词框写好后点「存为模板」，或者点上面的「新建模板」。')
            : h('div', { style: { display: 'grid', gap: 8 } },
              list.map((item) => h('div', {
                key: item.id,
                style: {
                  display: 'grid', gap: 6, padding: '9px 10px', borderRadius: 10,
                  border: '1px solid ' + c.border, background: c.layer2,
                },
              },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 } },
                  h('div', {
                    title: item.name || '',
                    style: {
                      fontSize: 12.5, fontWeight: 600, color: c.text, minWidth: 0,
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    },
                  }, item.name || '未命名模板'),
                  item.id === fixedBaseId
                    ? h('span', {
                      style: {
                        flex: '0 0 auto', padding: '1px 6px', borderRadius: 999,
                        fontSize: 10, color: c.text2, border: '1px solid ' + c.border,
                      },
                    }, '当前固定底稿')
                    : null),
                h('div', {
                  title: item.text || '',
                  style: {
                    fontSize: 11.5, color: c.text2, lineHeight: 1.6, whiteSpace: 'pre-wrap',
                    display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2,
                    overflow: 'hidden',
                  },
                }, item.text || ''),
                h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                  h('button', {
                    type: 'button', onClick: () => beginEdit(item),
                    style: smallButton,
                  }, '编辑'),
                  h('button', {
                    type: 'button', onClick: () => removeTemplate(item.id),
                    style: Object.assign({}, smallButton, {
                      color: pendingDelete === item.id ? c.error : c.text,
                      borderColor: pendingDelete === item.id ? c.error : c.borderStrong,
                    }),
                  }, pendingDelete === item.id ? '确认删除' : '删除'),
                  h('button', {
                    type: 'button',
                    onClick: () => onSetFixedBase(item.id === fixedBaseId ? '' : item.id),
                    style: Object.assign({}, smallButton, {
                      borderColor: item.id === fixedBaseId ? c.brand : c.borderStrong,
                      color: item.id === fixedBaseId ? c.brand : c.text,
                    }),
                  }, item.id === fixedBaseId ? '取消固定底稿' : '设为固定底稿'))))))),
    h('div', { className: 'tw-cfg-foot' },
      h('span', { style: { fontSize: 11.5, color: error ? c.error : c.text2, flex: '1 1 260px' } },
        view === 'edit'
          ? (error || '模板只保存正文，不会自动改写提示词或影响其他模式。')
          : '模板独立于草稿保存，清空草稿不会删除。'),
      h('div', { style: { display: 'flex', gap: 8 } },
        view === 'edit'
          ? [
              h('button', {
                key: 'back', type: 'button', className: 'tw-btn tw-soft', onClick: backToList,
                style: { padding: '7px 14px', borderRadius: 8, fontSize: 12.5, color: c.text },
              }, '返回'),
              h('button', {
                key: 'save', type: 'button', onClick: saveTemplate,
                style: {
                  padding: '7px 14px', borderRadius: 8, fontSize: 12.5, cursor: 'pointer',
                  border: '1px solid transparent', background: c.brand,
                  color: 'var(--dsw-alias-bg-base)', fontWeight: 600,
                },
              }, '保存模板'),
            ]
          : h('button', {
              type: 'button', onClick: onClose,
              style: {
                padding: '7px 14px', borderRadius: 8, fontSize: 12.5, cursor: 'pointer',
                border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
              },
            }, '关闭')))))
}

export {
  PromptProfileMenuButton,
  PromptManagerModal,
  ImagePromptTemplateModal,
}
