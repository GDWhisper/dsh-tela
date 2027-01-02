import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  createRuntimeLog,
  cleanLogLine,
  normalizeLlmEntry,
  summarizeLlmEntry,
} from '../src/server/runtime-log.js'

async function tempDir() {
  return fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-creative-studio-runtime-log-'))
}

function makeClock() {
  let tick = 0
  return () => new Date(Date.UTC(2026, 11, 31, 3, 0, 0, tick++))
}

test('runtime log writes leveled workbench lines, parses legacy lines, and classifies HTTP access', async () => {
  const dir = await tempDir()
  try {
    const file = path.join(dir, 'studio-workbench.log')
    const log = createRuntimeLog({ getWorkbenchFile: () => file, now: makeClock() })
    log.diag('settings updated models=D:/models')
    log.diag('auto-save failed job-1: disk full', 'warn')
    log.diag('handler error on POST /api/x: boom', 'error')
    log.diag('GET /api/studio-workbench/history?page=1 -> 200 12ms')
    log.diag('POST /api/studio-workbench/prompt -> 400 5ms')
    log.diag('GET /api/studio-workbench/state -> 500 2000ms')
    log.diag('line one\nline two', 'info')
    await log.flush()

    const raw = await fsp.readFile(file, 'utf8')
    const lines = raw.trim().split('\n')
    assert.equal(lines.length, 7)
    assert.match(lines[0], /^\d{4}-\d{2}-\d{2}T\S+ INFO settings updated models=D:\/models$/)
    assert.match(lines[1], / WARN auto-save failed/)
    assert.match(lines[6], / line one ⏎ line two$/)

    const read = await log.read('workbench')
    assert.equal(read.entries.length, 7)
    assert.deepEqual(read.entries.map((entry) => entry.level), ['INFO', 'WARN', 'ERROR', 'INFO', 'WARN', 'ERROR', 'INFO'])
    assert.equal(read.entries[3].kind, 'http')
    assert.equal(read.entries[3].status, 200)
    assert.equal(read.entries[4].level, 'WARN')
    assert.equal(read.entries[5].level, 'ERROR')
    assert.equal(read.entries[0].kind, 'event')
    assert.equal(read.entries[0].text, 'settings updated models=D:/models')
    assert.equal(read.hasMore, false)
  } finally {
    await fsp.rm(dir, { recursive: true, force: true })
  }
})

test('runtime log filters by level, keyword, hides HTTP access, and pages backwards with cursors', async () => {
  const dir = await tempDir()
  try {
    const file = path.join(dir, 'studio-workbench.log')
    const log = createRuntimeLog({ getWorkbenchFile: () => file, now: makeClock() })
    for (let index = 0; index < 12; index += 1) {
      log.diag(`event marker-${index}`, index === 4 ? 'warn' : (index === 8 ? 'error' : 'info'))
    }
    log.diag('GET /api/studio-workbench/logs -> 200 1ms')
    await log.flush()

    const all = await log.read('workbench', { limit: 5 })
    assert.equal(all.entries.length, 5)
    assert.equal(all.entries[0].seq, 8)
    assert.equal(all.entries[4].seq, 12)
    assert.equal(all.hasMore, true)

    const older = await log.read('workbench', { limit: 5, before: all.entries[0].seq })
    assert.deepEqual(older.entries.map((entry) => entry.seq), [3, 4, 5, 6, 7])
    assert.equal(older.hasMore, true)

    const oldest = await log.read('workbench', { limit: 5, before: older.entries[0].seq })
    assert.deepEqual(oldest.entries.map((entry) => entry.seq), [0, 1, 2])
    assert.equal(oldest.hasMore, false)

    const hidden = await log.read('workbench', { hideHttp: true })
    assert.equal(hidden.entries.length, 12)
    assert.equal(hidden.entries.some((entry) => entry.kind === 'http'), false)
    const shown = await log.read('workbench')
    assert.equal(shown.entries.at(-1).kind, 'http')

    const errors = await log.read('workbench', { level: 'error' })
    assert.deepEqual(errors.entries.map((entry) => entry.text), ['event marker-8'])
    const warns = await log.read('workbench', { level: 'warn' })
    assert.deepEqual(warns.entries.map((entry) => entry.text), ['event marker-4'])
    const search = await log.read('workbench', { q: 'MARKER-1' })
    assert.deepEqual(search.entries.map((entry) => entry.text), ['event marker-1', 'event marker-10', 'event marker-11'])
  } finally {
    await fsp.rm(dir, { recursive: true, force: true })
  }
})

test('runtime log source files stay bounded with size rotation and keep backups readable', async () => {
  const dir = await tempDir()
  try {
    const file = path.join(dir, 'studio-workbench.log')
    const log = createRuntimeLog({ getWorkbenchFile: () => file, rotateBytes: 260, keepFiles: 3, now: makeClock() })
    for (let index = 0; index < 40; index += 1) log.engine(`engine output line ${String(index).padStart(2, '0')}`)
    await log.flush()

    const engineFile = path.join(dir, 'studio-engine.log')
    const files = (await log.listFiles('engine')).map((item) => item.id).sort()
    assert.deepEqual(files, ['1', '2', 'active'])
    for (const id of files) {
      const target = id === 'active' ? engineFile : `${engineFile}.${id}`
      const stats = await fsp.stat(target)
      assert.ok(stats.size <= 260, `${id} size ${stats.size} exceeds bound`)
    }
    await assert.rejects(fsp.stat(`${engineFile}.3`), { code: 'ENOENT' })

    // Active only holds the newest lines; backups hold older slices.
    const active = await log.read('engine')
    assert.match(active.entries.at(-1).text, /engine output line 39$/)
    assert.ok(active.entries.length < 20, 'active page should be a rotated slice, not the full history')
    const backup1 = await log.read('engine', { file: '1' })
    assert.ok(backup1.entries.length > 0)
    assert.ok(backup1.file.name.endsWith('studio-engine.log.1'))
    const fileNames = active.files.map((item) => item.name)
    assert.ok(fileNames.includes('studio-engine.log'))
    assert.ok(fileNames.includes('studio-engine.log.1'))
    assert.ok(fileNames.includes('studio-engine.log.2'))
    await assert.rejects(log.read('engine', { file: '3' }), (error) => error.status === 400)
    await assert.rejects(log.read('engine', { file: '9' }), (error) => error.status === 400)
    await assert.rejects(log.read('unknown'), (error) => error.status === 400)
  } finally {
    await fsp.rm(dir, { recursive: true, force: true })
  }
})

test('runtime log stores LLM calls as JSON lines with clipped previews and resolves them in read', async () => {
  const dir = await tempDir()
  try {
    const file = path.join(dir, 'studio-workbench.log')
    const log = createRuntimeLog({ getWorkbenchFile: () => file, now: makeClock() })
    const big = 'x'.repeat(7000)
    log.llm({
      task: 'prompt:fl2va:expand',
      provider: 'magpie',
      model: 'sensenova-6.9-flash',
      source: 'dsh',
      durationMs: 22755,
      finish: 'stop',
      usage: { inputTokens: 120, outputTokens: 531, reasoningTokens: 40 },
      inputChars: 18,
      outputChars: 531,
      images: 1,
      ok: true,
      system: 'system prompt',
      prompt: big,
      output: 'generated prompt',
    })
    log.llm({ task: 'prompt:image:generate', ok: false, level: 'error', durationMs: 1500, error: 'model timeout' })
    log.llm({ task: 'llm-config', summary: 'llm-config updated mode=dsh' })
    await log.flush()

    const raw = await fsp.readFile(path.join(dir, 'studio-llm.log'), 'utf8')
    const rows = raw.trim().split('\n').map((line) => JSON.parse(line))
    assert.equal(rows.length, 3)
    assert.equal(rows[0].ts, '2026-12-31T03:00:00.000Z')
    assert.equal(rows[0].level, 'INFO')
    assert.equal(rows[0].prompt.length < 7000, true)
    assert.match(rows[0].prompt, /truncated \d+ chars/)

    const read = await log.read('llm')
    assert.equal(read.entries.length, 3)
    const first = read.entries[0]
    assert.equal(first.kind, 'llm')
    assert.equal(first.ts, '2026-12-31T03:00:00.000Z')
    assert.equal(first.data.task, 'prompt:fl2va:expand')
    assert.equal(first.data.usage.outputTokens, 531)
    assert.match(first.text, /prompt:fl2va:expand · magpie\/sensenova-6\.9-flash · 22\.8s/)
    assert.match(first.text, /finish=stop/)
    assert.equal(read.entries[1].level, 'ERROR')
    assert.match(read.entries[1].text, /FAILED/)
    assert.equal(read.entries[2].text, 'llm-config updated mode=dsh')

    const errors = await log.read('llm', { level: 'error' })
    assert.equal(errors.entries.length, 1)
    const search = await log.read('llm', { q: 'sensenova' })
    assert.equal(search.entries.length, 1)
    const searchOutput = await log.read('llm', { q: 'generated prompt' })
    assert.equal(searchOutput.entries.length, 1)
  } finally {
    await fsp.rm(dir, { recursive: true, force: true })
  }
})

test('runtime log clear removes active and rotated files and keeps writer usable', async () => {
  const dir = await tempDir()
  try {
    const file = path.join(dir, 'studio-workbench.log')
    const log = createRuntimeLog({ getWorkbenchFile: () => file, rotateBytes: 200, keepFiles: 3, now: makeClock() })
    for (let index = 0; index < 20; index += 1) log.diag(`line ${index} padding-padding-padding`)
    await log.flush()
    const before = await log.listFiles('workbench')
    assert.ok(before.length >= 2)

    const cleared = await log.clear('workbench')
    assert.equal(cleared.ok, true)
    assert.equal(cleared.removed, before.length)
    assert.deepEqual(await log.listFiles('workbench'), [])
    const empty = await log.read('workbench')
    assert.equal(empty.entries.length, 0)
    assert.equal(empty.file.exists, false)

    log.diag('after clear')
    await log.flush()
    const after = await log.read('workbench')
    assert.deepEqual(after.entries.map((entry) => entry.text), ['after clear'])
    await assert.rejects(log.clear('nope'), (error) => error.status === 400)
  } finally {
    await fsp.rm(dir, { recursive: true, force: true })
  }
})

test('runtime log no-ops safely when no workbench file is configured', async () => {
  const log = createRuntimeLog({ getWorkbenchFile: () => '' })
  log.diag('ignored')
  log.engine('ignored')
  log.llm({ task: 'ignored' })
  await log.flush()
  const result = await log.read('workbench')
  assert.equal(result.entries.length, 0)
  assert.equal(result.file.exists, false)
  assert.deepEqual(await log.listFiles('engine'), [])
})

test('runtime log helpers strip ANSI, collapse multi-line text, and normalize entries', () => {
  assert.equal(cleanLogLine('\u001b[31mred\u001b[0m\nnext\r\nthird'), 'red ⏎ next ⏎ third')
  const entry = normalizeLlmEntry({ task: 'plan', output: 'a\nb', durationMs: 450, usage: { outputTokens: 3, junk: 'x' } }, '2026-01-01T00:00:00.000Z')
  assert.equal(entry.ts, '2026-01-01T00:00:00.000Z')
  assert.equal(entry.output, 'a\nb')
  assert.deepEqual(entry.usage, { outputTokens: 3 })
  assert.equal(summarizeLlmEntry(entry), 'plan · 450ms · out=3')
})

test('telemetry routes diag and engine stdout into the bounded runtime log', async () => {
  const dir = await tempDir()
  try {
    const file = path.join(dir, 'studio-workbench.log')
    const runtimeLog = createRuntimeLog({ getWorkbenchFile: () => file, now: makeClock() })
    const { createTelemetry } = await import('../src/server/telemetry.js')
    const engine = { log: [] }
    const telemetry = createTelemetry({
      engine,
      jobs: new Map(),
      sseClients: new Set(),
      state: {},
      services: { runtimeLog },
      LOG_LIMIT: 600,
    })
    telemetry.diag('settings updated mode=dsh')
    telemetry.diag('something broke', 'warn')
    telemetry.pushLog('[engine] ready in 3s')
    telemetry.pushLog('stdout line\nstderr line', 'error')
    await runtimeLog.flush()

    const workbench = await runtimeLog.read('workbench')
    assert.deepEqual(workbench.entries.map((entry) => [entry.level, entry.text]), [
      ['INFO', 'settings updated mode=dsh'],
      ['WARN', 'something broke'],
    ])
    const engineLog = await runtimeLog.read('engine')
    assert.deepEqual(engineLog.entries.map((entry) => [entry.level, entry.text]), [
      ['INFO', '[engine] ready in 3s'],
      ['ERROR', 'stdout line'],
      ['ERROR', 'stderr line'],
    ])
    assert.deepEqual(engine.log, ['[engine] ready in 3s', 'stdout line', 'stderr line'])
  } finally {
    await fsp.rm(dir, { recursive: true, force: true })
  }
})

test('log routes expose GET /logs and POST /logs/clear with validation', async () => {
  const dir = await tempDir()
  try {
    const file = path.join(dir, 'studio-workbench.log')
    const runtimeLog = createRuntimeLog({ getWorkbenchFile: () => file, now: makeClock() })
    runtimeLog.diag('alpha event')
    runtimeLog.diag('GET /api/studio-workbench/state -> 200 1ms')
    runtimeLog.llm({ task: 'prompt:fl2va:expand', ok: true, durationMs: 1200, output: 'done' })
    await runtimeLog.flush()
    const { createRoutes } = await import('../src/server/routes/log-routes.js')
    const route = createRoutes({ services: { runtimeLog }, sendJson: (res, code, value) => {
      res.code = code
      res.body = value
      return true
    }, readJsonBody: async (req) => {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      return JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } })

    const res1 = {}
    const handled = await route({}, res1, null, new URL('http://127.0.0.1/api/studio-workbench/logs?source=workbench&hideHttp=1'), '/logs', 'GET')
    assert.equal(handled, true)
    assert.equal(res1.code, 200)
    assert.equal(res1.body.ok, true)
    assert.deepEqual(res1.body.entries.map((entry) => entry.text), ['alpha event'])
    assert.equal(res1.body.source, 'workbench')

    const res2 = {}
    await route({}, res2, null, new URL('http://127.0.0.1/api/studio-workbench/logs?source=llm&q=prompt&level=info'), '/logs', 'GET')
    assert.equal(res2.code, 200)
    assert.equal(res2.body.entries.length, 1)
    assert.equal(res2.body.entries[0].kind, 'llm')

    const res3 = {}
    await route({}, res3, null, new URL('http://127.0.0.1/api/studio-workbench/logs?source=bad'), '/logs', 'GET')
    assert.equal(res3.code, 400)
    assert.match(res3.body.error, /unknown log source/)

    const req = { async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ source: 'llm' })) } }
    const res4 = {}
    await route(req, res4, null, new URL('http://127.0.0.1/api/studio-workbench/logs/clear'), '/logs/clear', 'POST')
    assert.equal(res4.code, 200)
    assert.equal(res4.body.removed, 1)
    const after = await runtimeLog.read('llm')
    assert.equal(after.entries.length, 0)
    const otherSource = await runtimeLog.read('workbench', { hideHttp: true })
    assert.equal(otherSource.entries.length, 1, 'clearing one source must not touch the others')
  } finally {
    await fsp.rm(dir, { recursive: true, force: true })
  }
})
