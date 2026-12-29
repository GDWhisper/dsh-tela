// Session-scoped developer mode for the Inspiration tab's content-safety
// controls. The user must explicitly ask the server to check their local
// GitHub CLI login; the backend then verifies a star on this repository.
// Verification lives only in memory so restarting DSH re-locks the controls.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

export const DEVELOPER_MODE_REPO = {
  owner: 'GDWhisper',
  name: 'dsh-tela',
  fullName: 'GDWhisper/dsh-tela',
  url: 'https://github.com/GDWhisper/dsh-tela',
}

const VERIFY_TIMEOUT_MS = 15000
const MAX_GH_OUTPUT = 256 * 1024
const GH_QUERY = 'query { viewer { login } repository(owner: "' + DEVELOPER_MODE_REPO.owner
  + '", name: "' + DEVELOPER_MODE_REPO.name + '") { nameWithOwner viewerHasStarred } }'

function devError(status, code, message) {
  const err = new Error(message)
  err.status = status
  err.code = code
  return err
}

function mapGhFailure(error) {
  if (error && (error.name === 'AbortError' || error.code === 'ABORT_ERR')) {
    return devError(499, 'gh_aborted', 'GitHub CLI 验证已取消')
  }
  if (error && error.code === 'ENOENT') {
    return devError(503, 'gh_missing', '未找到本机 GitHub CLI（gh），请先安装并登录后再试')
  }
  if (error && (error.killed || error.signal === 'SIGTERM' || error.code === 'ETIMEDOUT')) {
    return devError(504, 'gh_timeout', 'GitHub CLI 验证超时，请检查网络后重试')
  }
  const output = String((error && error.stderr) || '') + '\n' + String((error && error.stdout) || '')
  if (
    Number(error && error.code) === 4
    || /not logged into any GitHub hosts|gh auth login|please run.*auth login|HTTP 401|bad credentials|requires authentication|authentication required|must authenticate/i.test(output)
  ) {
    return devError(400, 'gh_unauthenticated', '本机 GitHub CLI 尚未登录，请先在终端运行 gh auth login')
  }
  return devError(502, 'gh_failed', 'GitHub CLI 验证失败，请检查网络或 gh 登录状态后重试')
}

export function createDeveloperModeService(options = {}) {
  const runOnce = options.runOnce || promisify(execFile)
  // Optional override for a custom gh install; the isolated verification
  // harness uses it to substitute a fake binary without touching the user's gh.
  const ghBin = options.ghBin || process.env.TELA_WORKBENCH_GH || 'gh'
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : VERIFY_TIMEOUT_MS
  const diag = typeof options.diag === 'function' ? options.diag : () => {}
  const ghEnv = Object.assign({}, process.env, options.env || {}, {
    GH_PROMPT_DISABLED: '1',
    NO_COLOR: '1',
    GH_NO_UPDATE_NOTIFIER: '1',
  })

  let state = { verified: false, login: '', checkedAt: 0 }
  let pending = null
  let pendingAbort = null
  let generation = 0

  function snapshot() {
    return {
      verified: state.verified,
      login: state.verified ? state.login : '',
      checkedAt: state.checkedAt,
      repo: DEVELOPER_MODE_REPO.fullName,
      repoUrl: DEVELOPER_MODE_REPO.url,
      sessionOnly: true,
    }
  }

  function lockedResult() {
    return {
      verified: false,
      login: '',
      checkedAt: 0,
      starred: false,
      repo: DEVELOPER_MODE_REPO.fullName,
      repoUrl: DEVELOPER_MODE_REPO.url,
      sessionOnly: true,
    }
  }

  async function runVerification(signal) {
    // Fixed args, no shell: the only variable input is the executable path.
    const args = ['api', '--hostname', 'github.com', 'graphql', '-f', 'query=' + GH_QUERY]
    let result
    try {
      result = await runOnce(ghBin, args, {
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: MAX_GH_OUTPUT,
        env: ghEnv,
        signal,
      })
    } catch (error) {
      throw mapGhFailure(error)
    }
    let payload
    try {
      payload = JSON.parse(String((result && result.stdout) || '').trim())
    } catch {
      throw devError(502, 'invalid_response', 'GitHub CLI 返回了无法识别的验证结果')
    }
    const errors = Array.isArray(payload && payload.errors) ? payload.errors : []
    if (errors.length) {
      const message = errors
        .map((entry) => (entry && typeof entry.message === 'string') ? entry.message : '')
        .filter(Boolean)
        .join('; ')
      if (/bad credentials|http 401|not logged into|gh auth login|requires authentication|authentication required|must authenticate/i.test(message)) {
        throw devError(400, 'gh_unauthenticated', '本机 GitHub CLI 尚未登录，请先在终端运行 gh auth login')
      }
      throw devError(502, 'gh_failed', 'GitHub CLI 验证失败，请检查网络或 gh 登录状态后重试')
    }
    const viewer = payload && payload.data && payload.data.viewer
    const login = viewer && typeof viewer.login === 'string' ? viewer.login : ''
    // Keep only plausible GitHub login characters before echoing or storing it.
    if (!login || !/^[A-Za-z0-9-]{1,39}$/.test(login)) {
      throw devError(502, 'invalid_response', 'GitHub CLI 返回了无法识别的验证结果')
    }
    const repo = payload.data && payload.data.repository
    const starred = Boolean(
      repo
      && repo.viewerHasStarred === true
      && String(repo.nameWithOwner || '').toLowerCase() === DEVELOPER_MODE_REPO.fullName.toLowerCase(),
    )
    return { login, starred }
  }

  function verify() {
    if (pending) return pending
    const gen = generation
    const controller = new AbortController()
    const task = runVerification(controller.signal)
      .then((result) => {
        if (gen !== generation) return lockedResult()
        if (!result.starred) {
          state = { verified: false, login: '', checkedAt: 0 }
          diag('developer mode denied: @' + result.login + ' has not starred ' + DEVELOPER_MODE_REPO.fullName)
          return Object.assign(snapshot(), { starred: false, login: result.login })
        }
        state = { verified: true, login: result.login, checkedAt: Date.now() }
        diag('developer mode verified for @' + result.login)
        return Object.assign(snapshot(), { starred: true })
      })
      .catch((error) => {
        if (gen !== generation) return lockedResult()
        state = { verified: false, login: '', checkedAt: 0 }
        diag('developer mode verification failed: ' + String((error && error.code) || 'error'))
        throw error
      })
    pending = task
    pendingAbort = controller
    const clear = () => {
      if (pending === task) {
        pending = null
        pendingAbort = null
      }
    }
    task.then(clear, clear)
    return task
  }

  function revoke() {
    generation += 1
    const abort = pendingAbort
    pending = null
    pendingAbort = null
    state = { verified: false, login: '', checkedAt: 0 }
    if (abort) {
      try { abort.abort() } catch { /* already settled */ }
    }
    diag('developer mode revoked')
    return snapshot()
  }

  return {
    status: snapshot,
    verify,
    revoke,
    isVerified: () => state.verified,
  }
}
