// Workbench-level developer mode state and GitHub star verification dialog.
// Lives outside the Inspiration tab so users can manage Developer Mode from
// Workbench Settings on any tab, while keeping Inspiration synchronized.
import React from 'react'
import { rawH, uiLang } from '../i18n/runtime.js'
import { c, call } from '../api.js'
import { LockIcon } from '../components/primitives.js'

export const INSPIRATION_BASKET_KEY = 'studio-workbench.inspiration-basket.v1'
export const INSPIRATION_SFW_KEY = 'studio-workbench.inspiration-sfw.v1'
export const DEVELOPER_REPO_URL = 'https://github.com/GDWhisper/dsh-creative-studio'

function CloseIcon({ size = 16 } = {}) {
  return rawH('svg', {
    viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': true, focusable: 'false',
    fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
    style: { display: 'block', flex: '0 0 auto' },
  }, rawH('path', { d: 'M6 6l12 12M18 6L6 18' }))
}

function InfoIcon({ size = 16 } = {}) {
  return rawH('svg', {
    viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': true, focusable: 'false',
    fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
    style: { display: 'block', flex: '0 0 auto' },
  },
  rawH('circle', { cx: 12, cy: 12, r: 8.5 }),
  rawH('path', { d: 'M12 11v5' }),
  rawH('path', { d: 'M12 7.6h.01' }))
}

export function describeDevError(err, en) {
  const tr = (zh, eng) => (en ? eng : zh)
  const code = String((err && err.payload && err.payload.code) || (err && err.code) || '')
  if (code === 'gh_missing') {
    return tr('未找到本机 GitHub CLI（gh）。请先安装 GitHub CLI 并执行 gh auth login，再重试。',
      'GitHub CLI (gh) was not found. Install GitHub CLI and run gh auth login, then retry.')
  }
  if (code === 'gh_unauthenticated') {
    return tr('本机 gh 尚未登录 GitHub。请在终端运行 gh auth login 后重试。',
      'The local gh CLI is not signed in. Run gh auth login in a terminal, then retry.')
  }
  if (code === 'gh_timeout') {
    return tr('验证超时，请检查网络后重试。', 'Verification timed out. Check your network and retry.')
  }
  if (code === 'invalid_response') {
    return tr('GitHub CLI 返回了无法识别的验证结果，请更新 gh 后重试。',
      'GitHub CLI returned an unexpected verification result. Update gh and retry.')
  }
  if (code === 'gh_failed') {
    return tr('GitHub CLI 验证失败，请检查网络或 gh 登录状态后重试。',
      'Verification failed. Check your network or gh sign-in, then retry.')
  }
  if (code === 'gh_aborted') {
    return tr('验证已取消。', 'Verification was cancelled.')
  }
  return tr('验证失败：', 'Verification failed: ') + String((err && err.message) || err || '')
}

export function purgeNsfwFromStorage() {
  try { window.localStorage.removeItem(INSPIRATION_SFW_KEY) } catch { /* ignore */ }
  try {
    const raw = window.localStorage.getItem(INSPIRATION_BASKET_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || !parsed.slots || typeof parsed.slots !== 'object') return
    const nextSlots = {}
    let changed = false
    for (const key of ['character', 'portrait', 'costume', 'pose']) {
      const item = parsed.slots[key]
      if (!item) continue
      if (item.is_nsfw || item.isNsfw) changed = true
      else nextSlots[key] = item
    }
    if (changed) {
      window.localStorage.setItem(INSPIRATION_BASKET_KEY, JSON.stringify(Object.assign({}, parsed, { slots: nextSlots })))
    }
  } catch { /* ignore */ }
}

export function useDeveloperMode({ flash } = {}) {
  const [developer, setDeveloper] = React.useState({
    loaded: false,
    verified: false,
    login: '',
    repoUrl: DEVELOPER_REPO_URL,
  })
  const [devDialogOpen, setDevDialogOpen] = React.useState(false)
  const [devBusy, setDevBusy] = React.useState(false)
  const [devError, setDevError] = React.useState(null) // { code, message } | null
  const [devNotStarred, setDevNotStarred] = React.useState('')
  const [devRecheckBusy, setDevRecheckBusy] = React.useState(false)
  const [devRecheckWarning, setDevRecheckWarning] = React.useState(null) // { kind: 'error' | 'offline', code } | null

  const mountedRef = React.useRef(true)
  const flashRef = React.useRef(flash)
  flashRef.current = flash
  const langRef = React.useRef(uiLang)
  langRef.current = uiLang
  const devStatusSeqRef = React.useRef(0)
  const devVerifiedRef = React.useRef(false)
  const devBusyRef = React.useRef(false)
  const devRevokeRef = React.useRef(null)
  const devRecheckSeqRef = React.useRef(0)
  const inspHandlersRef = React.useRef(null)

  React.useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const trNow = (zh, eng) => (langRef.current === 'en' ? eng : zh)

  const registerInspirationHandlers = React.useCallback((handlers) => {
    inspHandlersRef.current = handlers
    return () => {
      if (inspHandlersRef.current === handlers) inspHandlersRef.current = null
    }
  }, [])

  const lockDeveloperLocal = React.useCallback((message, opts = {}) => {
    // Invalidate in-flight status/recheck requests, wipe persisted NSFW state,
    // and let a mounted Inspiration tab cancel its own requests and clear UI.
    devVerifiedRef.current = false
    devBusyRef.current = false
    devStatusSeqRef.current += 1
    devRecheckSeqRef.current += 1
    setDeveloper((prev) => ({
      loaded: true,
      verified: false,
      login: '',
      repoUrl: (prev && prev.repoUrl) || DEVELOPER_REPO_URL,
    }))
    setDevDialogOpen(false)
    setDevBusy(false)
    setDevError(null)
    setDevNotStarred('')
    setDevRecheckBusy(false)
    setDevRecheckWarning(null)
    purgeNsfwFromStorage()
    if (inspHandlersRef.current && typeof inspHandlersRef.current.onLocked === 'function') {
      inspHandlersRef.current.onLocked({ silent: false, refresh: opts.refresh !== false })
    }
    if (message && flashRef.current) flashRef.current(message, c.warn)
  }, [])

  const refreshDeveloperStatus = React.useCallback(async () => {
    const seq = ++devStatusSeqRef.current
    try {
      const data = await call('GET', '/inspiration/developer')
      if (!mountedRef.current || seq !== devStatusSeqRef.current) return
      const verified = Boolean(data && data.verified === true)
      if (verified) {
        const wasVerified = devVerifiedRef.current
        devVerifiedRef.current = true
        setDeveloper({
          loaded: true,
          verified: true,
          login: String(data.login || ''),
          repoUrl: String(data.repoUrl || DEVELOPER_REPO_URL),
        })
        setDevDialogOpen(false)
        setDevBusy(false)
        setDevError(null)
        setDevNotStarred('')
        if (!wasVerified && inspHandlersRef.current && typeof inspHandlersRef.current.onVerified === 'function') {
          inspHandlersRef.current.onVerified({ fresh: false })
        }
      } else {
        if (devVerifiedRef.current) {
          lockDeveloperLocal()
          return
        }
        setDeveloper((prev) => ({
          loaded: true,
          verified: false,
          login: '',
          repoUrl: String((data && data.repoUrl) || (prev && prev.repoUrl) || DEVELOPER_REPO_URL),
        }))
        purgeNsfwFromStorage()
        if (inspHandlersRef.current && typeof inspHandlersRef.current.onLocked === 'function') {
          inspHandlersRef.current.onLocked({ silent: true })
        }
      }
    } catch {
      if (!mountedRef.current || seq !== devStatusSeqRef.current) return
      // Fail closed: if status cannot be read, keep safe mode enforced.
      if (devVerifiedRef.current) {
        lockDeveloperLocal()
        return
      }
      setDeveloper((prev) => ({
        loaded: true,
        verified: false,
        login: '',
        repoUrl: (prev && prev.repoUrl) || DEVELOPER_REPO_URL,
      }))
      purgeNsfwFromStorage()
      if (inspHandlersRef.current && typeof inspHandlersRef.current.onLocked === 'function') {
        inspHandlersRef.current.onLocked({ silent: true })
      }
    }
  }, [lockDeveloperLocal])

  React.useEffect(() => {
    refreshDeveloperStatus()
  }, [refreshDeveloperStatus])

  const openDeveloperDialog = React.useCallback(() => {
    setDevError(null)
    setDevNotStarred('')
    setDevDialogOpen(true)
  }, [])

  const closeDeveloperDialog = React.useCallback(() => {
    if (devBusyRef.current) return
    setDevDialogOpen(false)
  }, [])

  React.useEffect(() => {
    if (!devDialogOpen) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !devBusyRef.current) {
        e.stopPropagation()
        setDevDialogOpen(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [devDialogOpen])

  const verifyDeveloper = React.useCallback(async () => {
    if (devBusyRef.current) return
    devBusyRef.current = true
    const seq = ++devStatusSeqRef.current
    setDevBusy(true)
    setDevError(null)
    setDevNotStarred('')
    try {
      // A previous exit may still be revoking on the server. Wait for it so a
      // slow revoke cannot land after (and undo) this fresh verification.
      if (devRevokeRef.current) {
        try { await devRevokeRef.current } catch { /* ignore */ }
        if (!mountedRef.current || seq !== devStatusSeqRef.current) {
          if (seq === devStatusSeqRef.current) devBusyRef.current = false
          return
        }
      }
      const res = await call('POST', '/inspiration/developer/authorize', { consent: true })
      if (!mountedRef.current || seq !== devStatusSeqRef.current) return
      devBusyRef.current = false
      setDevBusy(false)
      if (res && res.verified) {
        devVerifiedRef.current = true
        // Fresh verification always starts in SFW safe mode even when the
        // Inspiration tab is currently unmounted.
        try { window.localStorage.removeItem(INSPIRATION_SFW_KEY) } catch { /* ignore */ }
        setDeveloper({
          loaded: true,
          verified: true,
          login: String(res.login || ''),
          repoUrl: String(res.repoUrl || DEVELOPER_REPO_URL),
        })
        setDevDialogOpen(false)
        setDevRecheckBusy(false)
        setDevRecheckWarning(null)
        if (inspHandlersRef.current && typeof inspHandlersRef.current.onVerified === 'function') {
          inspHandlersRef.current.onVerified({ fresh: true })
        }
        if (flashRef.current) {
          flashRef.current(
            trNow('开发者模式已开启，灵感库已显示内容安全设置',
              'Developer mode enabled — content safety settings are now visible in Inspiration'),
            c.ok,
          )
        }
      } else {
        setDevNotStarred(String((res && res.login) || ''))
      }
    } catch (err) {
      if (!mountedRef.current || seq !== devStatusSeqRef.current) return
      devBusyRef.current = false
      setDevBusy(false)
      setDevError({
        code: String((err && err.payload && err.payload.code) || ''),
        message: String((err && err.message) || err || ''),
      })
    }
  }, [])

  const exitDeveloperMode = React.useCallback(async () => {
    // Lock the UI immediately; a slow/hung revoke request must not leave the
    // SFW setting usable in the meantime.
    lockDeveloperLocal(trNow('已退出开发者模式，SFW 安全模式已重新锁定',
      'Developer mode exited — SFW safe mode is locked on again'), { refresh: false })
    const revokePromise = call('POST', '/inspiration/developer/revoke', {}).catch(() => {})
    devRevokeRef.current = revokePromise
    try { await revokePromise } finally {
      if (devRevokeRef.current === revokePromise) devRevokeRef.current = null
    }
    if (!mountedRef.current) return
    if (inspHandlersRef.current && typeof inspHandlersRef.current.onRefreshLists === 'function') {
      inspHandlersRef.current.onRefreshLists()
    }
  }, [lockDeveloperLocal])

  const handleDeveloperLocked = React.useCallback((err) => {
    if (!(err && err.payload && err.payload.code === 'developer_mode_required')) return false
    lockDeveloperLocal(trNow('开发者模式已失效，已切回 SFW 安全模式',
      'Developer mode expired — switched back to SFW safe mode'))
    return true
  }, [lockDeveloperLocal])

  const recheckDeveloper = React.useCallback(async () => {
    if (!devVerifiedRef.current || !mountedRef.current) return { verified: devVerifiedRef.current }
    const seq = ++devRecheckSeqRef.current
    setDevRecheckBusy(true)
    setDevRecheckWarning(null)
    try {
      const res = await call('POST', '/inspiration/developer/recheck', {})
      if (!mountedRef.current || seq !== devRecheckSeqRef.current) return { stale: true, verified: devVerifiedRef.current }
      setDevRecheckBusy(false)
      if (!res || res.verified !== true) {
        const msg = res && res.recheck === 'unstarred'
          ? trNow('GitHub Star 已取消，开发者模式已重新锁定', 'GitHub star removed — developer mode locked again')
          : trNow('开发者模式已失效，已切回 SFW 安全模式', 'Developer mode expired — switched back to SFW safe mode')
        lockDeveloperLocal(msg)
        return { verified: false }
      }
      if (res.recheck === 'error' || res.recheck === 'unavailable') {
        setDevRecheckWarning({ kind: 'error', code: String(res.recheckError || '') })
      }
      if (res.login) {
        setDeveloper((prev) => (prev.verified && prev.login !== res.login ? Object.assign({}, prev, { login: res.login }) : prev))
      }
      return { verified: true, recheck: String(res.recheck || '') }
    } catch (err) {
      if (!mountedRef.current || seq !== devRecheckSeqRef.current) return { stale: true, verified: devVerifiedRef.current }
      setDevRecheckBusy(false)
      if (handleDeveloperLocked(err)) return { verified: false }
      // A failed recheck request is inconclusive; never lock the session for it.
      setDevRecheckWarning({ kind: 'offline', code: '' })
      return { verified: true, recheck: 'error' }
    }
  }, [handleDeveloperLocked, lockDeveloperLocal])

  const clearRecheckWarning = React.useCallback(() => {
    setDevRecheckWarning(null)
  }, [])

  return {
    developer,
    devDialogOpen,
    devBusy,
    devError,
    devNotStarred,
    devRecheckBusy,
    devRecheckWarning,
    refreshDeveloperStatus,
    openDeveloperDialog,
    closeDeveloperDialog,
    verifyDeveloper,
    exitDeveloperMode,
    recheckDeveloper,
    handleDeveloperLocked,
    clearRecheckWarning,
    registerInspirationHandlers,
  }
}

export function formatRecheckWarning(warning, en) {
  if (!warning) return ''
  if (warning.kind === 'offline') {
    return en
      ? 'Could not recheck the GitHub star (workbench service unreachable); this session stays verified.'
      : '无法复查 GitHub Star（无法连接工作台服务），已保留当前会话的验证状态。'
  }
  if (!warning.code) {
    return en
      ? 'Star recheck was inconclusive. This session stays verified.'
      : 'Star 复查未完成，已保留当前会话的验证状态。'
  }
  const info = describeDevError({ code: warning.code, message: warning.code }, en)
  return (en ? 'Star recheck was inconclusive: ' : 'Star 复查未完成：')
    + info
    + (en ? ' This session stays verified.' : '已保留当前会话的验证状态。')
}

export function renderDeveloperModeModal(devMode) {
  if (!devMode || !devMode.devDialogOpen) return null
  const en = uiLang === 'en'
  const tr = (zh, eng) => (en ? eng : zh)
  const {
    developer,
    devBusy,
    devError,
    devNotStarred,
    closeDeveloperDialog,
    verifyDeveloper,
  } = devMode
  const errorText = devError ? describeDevError(devError, en) : ''

  return rawH('div', {
    key: 'developer-mode-modal',
    className: 'tw-insp-modal-backdrop',
    onClick: (e) => { if (e.target === e.currentTarget && !devBusy) closeDeveloperDialog() },
  }, rawH('div', {
    className: 'tw-insp-modal tw-insp-dev-modal',
    role: 'dialog', 'aria-modal': 'true',
    'aria-label': tr('开发者模式', 'Developer mode'),
    'aria-describedby': 'tw-insp-dev-desc',
  },
  rawH('div', { className: 'tw-insp-modal-head' },
    rawH('div', { className: 'tw-insp-modal-heading' },
      rawH('div', { className: 'tw-insp-modal-titleline' },
        rawH('span', { className: 'tw-insp-modal-type' }, rawH(LockIcon, { size: 11 }), tr('Star 验证', 'Star check')),
        rawH('div', { className: 'tw-insp-modal-title' }, tr('开发者模式', 'Developer mode'))),
      rawH('div', { className: 'tw-insp-modal-sub' },
        tr('保护内容安全设置，普通浏览不受影响', 'Protects the content safety setting; normal browsing is unaffected'))),
    rawH('button', {
      type: 'button', className: 'tw-insp-iconbtn is-lg',
      title: tr('关闭', 'Close'), 'aria-label': tr('关闭', 'Close'),
      disabled: devBusy,
      onClick: closeDeveloperDialog,
    }, rawH(CloseIcon, { size: 16 }))),
  rawH('div', { className: 'tw-insp-dev-lead', id: 'tw-insp-dev-desc' },
    tr('灵感库的内容安全设置默认锁定为 SFW 安全模式；只有通过 GitHub Star 验证后才会显示。',
      'Content safety settings in Inspiration are locked to SFW safe mode by default and appear only after GitHub star verification.')),
  rawH('div', { className: 'tw-insp-dev-box' },
    rawH('div', null,
      tr('点击「允许并验证」后，创作台会在本机调用 GitHub CLI（gh），读取当前登录的 GitHub 账号，并查询该账号是否已给 ',
        'When you choose "Allow & verify", Creative Studio runs your local GitHub CLI (gh) to read the signed-in GitHub account and check whether it has starred '),
      rawH('strong', null, 'GDWhisper/dsh-creative-studio'),
      tr(' 点了 Star。创作台不会读取或上传你的 GitHub Token；验证结果仅在本次 DSH 运行期间保留，重启后自动重新锁定。',
        '. Creative Studio never reads or uploads your GitHub token. The result is kept only for this DSH run; restarting re-locks it.')),
    rawH('a', {
      className: 'tw-insp-dev-repo',
      href: (developer && developer.repoUrl) || DEVELOPER_REPO_URL,
      target: '_blank', rel: 'noreferrer noopener',
    }, tr('在 GitHub 打开项目 ↗', 'Open the repository on GitHub ↗'))),
  rawH('div', { className: 'tw-insp-dev-note' },
    tr('开发者模式只校验 Star，不是年龄或身份验证；请确认你已成年并遵守当地法律法规。',
      'Developer mode only checks a star; it is not age or identity verification. Make sure you are an adult and follow local laws.')),
  devNotStarred
    ? rawH('div', { className: 'tw-insp-dev-error is-warn', role: 'status' },
      rawH(InfoIcon, { size: 15 }),
      rawH('span', null, tr('当前 GitHub 账号 @' + devNotStarred + ' 尚未给本项目点 Star。点 Star 后再重新验证。',
        'The GitHub account @' + devNotStarred + ' has not starred this project yet. Star it, then verify again.')))
    : null,
  errorText
    ? rawH('div', { className: 'tw-insp-dev-error', role: 'alert' },
      rawH(InfoIcon, { size: 15 }),
      rawH('span', null, errorText))
    : null,
  rawH('div', { className: 'tw-insp-dev-foot' },
    rawH('button', {
      type: 'button', className: 'tw-insp-btn',
      disabled: devBusy,
      onClick: closeDeveloperDialog,
    }, devNotStarred || errorText ? tr('关闭', 'Close') : tr('取消', 'Cancel')),
    rawH('button', {
      type: 'button', className: 'tw-insp-btn is-primary',
      disabled: devBusy,
      onClick: verifyDeveloper,
    }, devBusy
      ? tr('正在验证…', 'Verifying…')
      : ((devNotStarred || errorText) ? tr('重新验证', 'Verify again') : tr('允许并验证', 'Allow & verify'))))))
}
