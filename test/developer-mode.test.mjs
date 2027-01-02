import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createDeveloperModeService,
  DEVELOPER_MODE_REPO,
} from '../src/server/developer-mode.js'

const STARRED_PAYLOAD = JSON.stringify({
  data: {
    viewer: { login: 'octocat' },
    repository: { nameWithOwner: 'GDWhisper/dsh-creative-studio', viewerHasStarred: true },
  },
})

function makeRunOnce(handler) {
  const calls = []
  const runOnce = async (cmd, args, opts) => {
    calls.push({ cmd, args, opts })
    return handler(cmd, args, opts)
  }
  runOnce.calls = calls
  return runOnce
}

function failure(fields) {
  return Object.assign(new Error('gh failed'), fields)
}

test('developer mode starts locked, verifies a star via local gh, and revokes', async () => {
  const runOnce = makeRunOnce(async () => ({ stdout: STARRED_PAYLOAD, stderr: '' }))
  const service = createDeveloperModeService({ runOnce, ghBin: 'C:/fake/gh.exe', diag: () => {} })

  const initial = service.status()
  assert.equal(initial.verified, false)
  assert.equal(initial.login, '')
  assert.equal(initial.repo, 'GDWhisper/dsh-creative-studio')
  assert.equal(initial.repoUrl, 'https://github.com/GDWhisper/dsh-creative-studio')
  assert.equal(initial.sessionOnly, true)
  assert.equal(service.isVerified(), false)

  const result = await service.verify()
  assert.equal(result.verified, true)
  assert.equal(result.starred, true)
  assert.equal(result.login, 'octocat')
  assert.ok(result.checkedAt > 0)
  assert.equal(service.isVerified(), true)

  assert.equal(runOnce.calls.length, 1)
  const call = runOnce.calls[0]
  assert.equal(call.cmd, 'C:/fake/gh.exe')
  assert.deepEqual(call.args.slice(0, 5), ['api', '--hostname', 'github.com', 'graphql', '-f'])
  assert.match(call.args[5], /^query=/)
  assert.match(call.args[5], /repository\(owner: "GDWhisper", name: "dsh-creative-studio"\)/)
  assert.match(call.args[5], /viewerHasStarred/)
  assert.doesNotMatch(call.args[5], /starredRepository\(/)
  assert.equal(call.args.length, 6)
  assert.equal(call.opts.env.GH_PROMPT_DISABLED, '1')
  assert.equal(call.opts.timeout > 0, true)
  assert.equal(call.opts.windowsHide, true)
  assert.equal(call.opts.signal instanceof AbortSignal, true)

  const revoked = service.revoke()
  assert.equal(revoked.verified, false)
  assert.equal(revoked.login, '')
  assert.equal(service.isVerified(), false)
})

test('developer mode reports a signed-in account that has not starred the repository', async () => {
  const runOnce = makeRunOnce(async () => ({
    stdout: JSON.stringify({
      data: {
        viewer: { login: 'octocat' },
        repository: { nameWithOwner: 'GDWhisper/dsh-creative-studio', viewerHasStarred: false },
      },
    }),
    stderr: '',
  }))
  const service = createDeveloperModeService({ runOnce, ghBin: 'gh', diag: () => {} })
  const result = await service.verify()
  assert.equal(result.verified, false)
  assert.equal(result.starred, false)
  assert.equal(result.login, 'octocat')
  assert.equal(service.isVerified(), false)
  assert.equal(service.status().login, '')

  // A mismatched repository payload must never unlock even if the boolean is true.
  const wrongRepo = createDeveloperModeService({
    runOnce: makeRunOnce(async () => ({
      stdout: JSON.stringify({
        data: {
          viewer: { login: 'octocat' },
          repository: { nameWithOwner: 'someone/else', viewerHasStarred: true },
        },
      }),
    })),
    diag: () => {},
  })
  const wrongResult = await wrongRepo.verify()
  assert.equal(wrongResult.verified, false)
  assert.equal(wrongResult.starred, false)
  assert.equal(wrongRepo.isVerified(), false)
})

test('developer mode maps gh failures to explicit, non-leaking error codes', async () => {
  const cases = [
    {
      name: 'missing binary',
      error: failure({ code: 'ENOENT' }),
      status: 503,
      code: 'gh_missing',
    },
    {
      name: 'not signed in',
      error: failure({ code: 4, stderr: 'To get started with GitHub CLI, please run:  gh auth login' }),
      status: 400,
      code: 'gh_unauthenticated',
    },
    {
      name: 'timeout',
      error: failure({ killed: true, signal: 'SIGTERM', stderr: '' }),
      status: 504,
      code: 'gh_timeout',
    },
    {
      name: 'network failure',
      error: failure({ code: 1, stderr: 'error connecting to api.github.com' }),
      status: 502,
      code: 'gh_failed',
    },
  ]
  for (const item of cases) {
    const runOnce = makeRunOnce(async () => { throw item.error })
    const service = createDeveloperModeService({ runOnce, ghBin: 'gh', diag: () => {} })
    await assert.rejects(
      () => service.verify(),
      (err) => err.status === item.status && err.code === item.code,
    )
    assert.equal(service.isVerified(), false, item.name + ' must keep developer mode locked')
  }
})

test('developer mode maps malformed and GraphQL responses without unlocking', async () => {
  const invalidJson = createDeveloperModeService({
    runOnce: makeRunOnce(async () => ({ stdout: 'not json', stderr: '' })),
    diag: () => {},
  })
  await assert.rejects(() => invalidJson.verify(), (err) => err.code === 'invalid_response')
  assert.equal(invalidJson.isVerified(), false)

  const badLogin = createDeveloperModeService({
    runOnce: makeRunOnce(async () => ({
      stdout: JSON.stringify({
        data: {
          viewer: { login: 'bad login' },
          repository: { nameWithOwner: 'GDWhisper/dsh-creative-studio', viewerHasStarred: true },
        },
      }),
      stderr: '',
    })),
    diag: () => {},
  })
  await assert.rejects(() => badLogin.verify(), (err) => err.code === 'invalid_response')
  assert.equal(badLogin.isVerified(), false)

  const authGraphql = createDeveloperModeService({
    runOnce: makeRunOnce(async () => ({
      stdout: JSON.stringify({ errors: [{ message: 'Bad credentials' }] }),
      stderr: '',
    })),
    diag: () => {},
  })
  await assert.rejects(() => authGraphql.verify(), (err) => err.code === 'gh_unauthenticated')
  assert.equal(authGraphql.isVerified(), false)

  const otherGraphql = createDeveloperModeService({
    runOnce: makeRunOnce(async () => ({
      stdout: JSON.stringify({ errors: [{ message: 'API rate limit exceeded' }] }),
      stderr: '',
    })),
    diag: () => {},
  })
  await assert.rejects(() => otherGraphql.verify(), (err) => err.code === 'gh_failed')
  assert.equal(otherGraphql.isVerified(), false)

  const scopeGraphql = createDeveloperModeService({
    runOnce: makeRunOnce(async () => ({
      stdout: JSON.stringify({ errors: [{ message: 'Resource not accessible by personal access token' }] }),
      stderr: '',
    })),
    diag: () => {},
  })
  await assert.rejects(() => scopeGraphql.verify(), (err) => err.code === 'gh_failed')
  assert.equal(scopeGraphql.isVerified(), false)
})

test('developer mode deduplicates concurrent verifications and aborts/ignores stale results after revoke', async () => {
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const runOnce = makeRunOnce(async () => {
    await gate
    return { stdout: STARRED_PAYLOAD, stderr: '' }
  })
  const service = createDeveloperModeService({ runOnce, diag: () => {} })
  const p1 = service.verify()
  const p2 = service.verify()
  assert.equal(runOnce.calls.length, 1)
  release()
  const [r1, r2] = await Promise.all([p1, p2])
  assert.equal(r1.verified, true)
  assert.equal(r2.verified, true)
  assert.equal(service.isVerified(), true)

  let release2
  const gate2 = new Promise((resolve) => { release2 = resolve })
  let calls2 = 0
  const signals = []
  const runOnce2 = makeRunOnce(async (cmd, args, opts) => {
    calls2 += 1
    if (calls2 === 1) {
      signals.push(opts.signal)
      await gate2
    }
    return { stdout: STARRED_PAYLOAD, stderr: '' }
  })
  const service2 = createDeveloperModeService({ runOnce: runOnce2, diag: () => {} })
  const pending = service2.verify()
  const revoked = service2.revoke()
  assert.equal(revoked.verified, false)
  assert.equal(signals.length, 1)
  assert.equal(signals[0].aborted, true)

  // A fresh verification after revoke succeeds; the stale first one must not
  // overwrite that state or report a contradictory verified/starred pair.
  const fresh = await service2.verify()
  assert.equal(fresh.verified, true)
  assert.equal(fresh.starred, true)
  assert.equal(service2.isVerified(), true)
  release2()
  const stale = await pending
  assert.equal(stale.verified, false)
  assert.equal(stale.starred, false)
  assert.equal(stale.login, '')
  assert.equal(service2.isVerified(), true)
})

test('on-demand recheck waits for the TTL, locks only on confirmed unstar, and keeps the session on inconclusive failures', async () => {
  let clock = 1000000
  let starred = true
  let mode = 'ok'
  const runOnce = makeRunOnce(async () => {
    if (mode === 'timeout') throw failure({ killed: true, signal: 'SIGTERM', stderr: '' })
    if (mode === 'network') throw failure({ code: 1, stderr: 'error connecting to api.github.com' })
    return {
      stdout: JSON.stringify({
        data: {
          viewer: { login: 'octocat' },
          repository: { nameWithOwner: 'GDWhisper/dsh-creative-studio', viewerHasStarred: starred },
        },
      }),
      stderr: '',
    }
  })
  const service = createDeveloperModeService({
    runOnce,
    recheckTtlMs: 1000,
    recheckBackoffMs: 500,
    now: () => clock,
    diag: () => {},
  })

  // A locked session never queries gh.
  const locked = await service.recheck()
  assert.equal(locked.recheck, 'locked')
  assert.equal(locked.verified, false)
  assert.equal(runOnce.calls.length, 0)

  const verified = await service.verify()
  assert.equal(verified.verified, true)
  assert.equal(verified.checkedAt, clock)
  assert.equal(runOnce.calls.length, 1)

  clock += 999
  const fresh = await service.recheck()
  assert.equal(fresh.recheck, 'fresh')
  assert.equal(fresh.verified, true)
  assert.equal(runOnce.calls.length, 1)

  clock += 1
  const again = await service.recheck()
  assert.equal(again.recheck, 'verified')
  assert.equal(again.verified, true)
  assert.equal(again.checkedAt, clock)
  assert.equal(runOnce.calls.length, 2)

  // Network failure: inconclusive, so the verified session is kept. A retry
  // inside the short backoff window does not spawn gh again.
  clock += 1000
  mode = 'network'
  const dropped = await service.recheck()
  assert.equal(dropped.verified, true)
  assert.equal(dropped.recheck, 'error')
  assert.equal(dropped.recheckError, 'gh_failed')
  assert.equal(service.isVerified(), true)
  assert.equal(runOnce.calls.length, 3)
  clock += 100
  const backedOff = await service.ensureFresh()
  assert.equal(backedOff.verified, true)
  assert.equal(backedOff.recheck, 'unavailable')
  assert.equal(backedOff.recheckError, 'gh_failed')
  assert.equal(runOnce.calls.length, 3)

  // After the backoff, a timeout is also inconclusive and must not lock.
  clock += 400
  mode = 'timeout'
  const timedOut = await service.recheck()
  assert.equal(timedOut.verified, true)
  assert.equal(timedOut.recheck, 'error')
  assert.equal(timedOut.recheckError, 'gh_timeout')
  assert.equal(service.isVerified(), true)
  assert.equal(runOnce.calls.length, 4)

  // Only a successful query that confirms the star is gone revokes.
  clock += 500
  mode = 'ok'
  starred = false
  const unstarred = await service.recheck()
  assert.equal(unstarred.verified, false)
  assert.equal(unstarred.recheck, 'unstarred')
  assert.equal(unstarred.starred, false)
  assert.equal(unstarred.login, 'octocat')
  assert.equal(service.isVerified(), false)
  assert.equal(runOnce.calls.length, 5)

  const after = await service.recheck()
  assert.equal(after.recheck, 'locked')
  assert.equal(after.verified, false)
  assert.equal(runOnce.calls.length, 5)
})

test('on-demand recheck deduplicates concurrent checks and ignores stale results after revoke', async () => {
  let clock = 1000000
  let gate = null
  let release = () => {}
  let waiting = false
  const runOnce = makeRunOnce(async () => {
    if (waiting) await gate
    return { stdout: STARRED_PAYLOAD, stderr: '' }
  })
  const service = createDeveloperModeService({
    runOnce,
    recheckTtlMs: 1000,
    recheckBackoffMs: 500,
    now: () => clock,
    diag: () => {},
  })
  await service.verify()
  assert.equal(runOnce.calls.length, 1)

  clock += 1000
  waiting = true
  gate = new Promise((resolve) => { release = resolve })
  const p1 = service.recheck()
  const p2 = service.recheck()
  assert.equal(runOnce.calls.length, 2)
  release()
  const [r1, r2] = await Promise.all([p1, p2])
  assert.equal(r1.recheck, 'verified')
  assert.equal(r2.recheck, 'verified')
  assert.equal(service.isVerified(), true)

  // Revoke while a recheck is in flight: the stale result must not restore verification.
  clock += 1000
  let release2 = () => {}
  gate = new Promise((resolve) => { release2 = resolve })
  const p3 = service.recheck()
  const call = runOnce.calls[2]
  assert.ok(call && call.opts.signal instanceof AbortSignal)
  assert.equal(call.opts.signal.aborted, false)
  service.revoke()
  assert.equal(call.opts.signal.aborted, true)
  release2()
  const stale = await p3
  assert.equal(stale.verified, false)
  assert.equal(stale.recheck, 'locked')
  assert.equal(service.isVerified(), false)
})

test('an authorize failure joined to an in-flight recheck keeps an already verified session', async () => {
  let clock = 1000000
  let calls = 0
  let gate = null
  let release = () => {}
  const runOnce = makeRunOnce(async () => {
    calls += 1
    if (calls === 1) return { stdout: STARRED_PAYLOAD, stderr: '' }
    await gate
    throw failure({ code: 1, stderr: 'error connecting to api.github.com' })
  })
  const service = createDeveloperModeService({
    runOnce,
    recheckTtlMs: 1000,
    recheckBackoffMs: 500,
    now: () => clock,
    diag: () => {},
  })
  await service.verify()
  assert.equal(service.isVerified(), true)

  clock += 1000
  gate = new Promise((resolve) => { release = resolve })
  const rechecking = service.recheck()
  const verifying = service.verify()
  assert.equal(runOnce.calls.length, 2)
  release()
  const [recheckResult, verifyError] = await Promise.all([
    rechecking,
    verifying.then(() => null, (err) => err),
  ])
  assert.ok(verifyError instanceof Error)
  assert.equal(recheckResult.verified, true)
  assert.equal(recheckResult.recheck, 'error')
  assert.equal(recheckResult.recheckError, 'gh_failed')
  assert.equal(service.isVerified(), true)
})

test('developer mode repo constant matches the published package repository', () => {
  assert.equal(DEVELOPER_MODE_REPO.fullName, 'GDWhisper/dsh-creative-studio')
  assert.equal(DEVELOPER_MODE_REPO.url, 'https://github.com/GDWhisper/dsh-creative-studio')
})
