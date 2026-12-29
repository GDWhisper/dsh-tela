import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createDeveloperModeService,
  DEVELOPER_MODE_REPO,
} from '../src/server/developer-mode.js'

const STARRED_PAYLOAD = JSON.stringify({
  data: {
    viewer: { login: 'octocat' },
    repository: { nameWithOwner: 'GDWhisper/dsh-tela', viewerHasStarred: true },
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
  assert.equal(initial.repo, 'GDWhisper/dsh-tela')
  assert.equal(initial.repoUrl, 'https://github.com/GDWhisper/dsh-tela')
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
  assert.match(call.args[5], /repository\(owner: "GDWhisper", name: "dsh-tela"\)/)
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
        repository: { nameWithOwner: 'GDWhisper/dsh-tela', viewerHasStarred: false },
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
          repository: { nameWithOwner: 'GDWhisper/dsh-tela', viewerHasStarred: true },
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

test('developer mode repo constant matches the published package repository', () => {
  assert.equal(DEVELOPER_MODE_REPO.fullName, 'GDWhisper/dsh-tela')
  assert.equal(DEVELOPER_MODE_REPO.url, 'https://github.com/GDWhisper/dsh-tela')
})
