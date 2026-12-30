import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildPromptFeedback,
  normalizeFeedbackDetails,
  describeRequestFailure,
  formatPromptError,
} from '../src/client/prompt-feedback.js'
import {
  consumeModelStream,
  emptyPromptOutputMessage,
} from '../src/server/llm-bridge.js'

test('normalizeFeedbackDetails trims, deduplicates, and caps items', () => {
  const raw = ['  one  ', '', null, 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
  assert.deepEqual(normalizeFeedbackDetails(raw), [
    'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight',
  ])
})

test('buildPromptFeedback returns null when empty and normalizes tone', () => {
  assert.equal(buildPromptFeedback({ text: '   ', details: [] }), null)
  const warn = buildPromptFeedback({ tone: 'warn', text: 'notice', at: '12:00:00' })
  assert.deepEqual(warn, { tone: 'warn', text: 'notice', details: [], at: '12:00:00' })
  const err = buildPromptFeedback({ tone: 'other', text: 'boom', details: ['a'], at: '12:00:01' })
  assert.deepEqual(err, { tone: 'error', text: 'boom', details: ['a'], at: '12:00:01' })
})

test('describeRequestFailure maps timeouts and network errors in both languages', () => {
  const abortErr = Object.assign(new Error('aborted'), { name: 'AbortError' })
  assert.match(describeRequestFailure(abortErr, { lang: 'zh', timeoutMs: 130000 }), /超时.*130/)
  assert.match(describeRequestFailure(abortErr, { lang: 'en', timeoutMs: 130000 }), /timed out.*130/i)

  const netErr = new Error('Failed to fetch')
  assert.match(describeRequestFailure(netErr, { lang: 'zh' }), /无法连接到工作台后端/)
  assert.match(describeRequestFailure(netErr, { lang: 'en' }), /Could not reach the workbench backend/)
})

test('formatPromptError preserves details and timeoutMs from error or payload', () => {
  const err = Object.assign(new Error('Validation failed'), {
    payload: { details: ['issue 1', 'issue 2'] },
  })
  const fb = formatPromptError(err, { lang: 'en', at: '09:10:11' })
  assert.deepEqual(fb, {
    tone: 'error',
    text: 'Validation failed',
    details: ['issue 1', 'issue 2'],
    at: '09:10:11',
  })

  const timeoutErr = Object.assign(new Error('aborted'), {
    code: 'REQUEST_TIMEOUT',
    timeoutMs: 250000,
  })
  assert.match(formatPromptError(timeoutErr, { lang: 'zh', at: '09:10:12' }).text, /超过 250 秒/)
  assert.match(formatPromptError(timeoutErr, { lang: 'en', at: '09:10:12' }).text, /over 250 s/i)
})

test('consumeModelStream collects text, usage, and finish kind', async () => {
  async function* gen() {
    yield { type: 'text-delta', text: 'hello ' }
    yield { type: 'text-delta', text: 'world' }
    yield { type: 'usage', usage: { outputTokens: 2 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const res = await consumeModelStream(gen(), { timeoutMs: 1000, lang: 'en' })
  assert.equal(res.output, 'hello world')
  assert.equal(res.finishKind, 'stop')
  assert.deepEqual(res.usage, { outputTokens: 2 })
})

test('consumeModelStream throws on error/aborted finish reason', async () => {
  async function* gen() {
    yield { type: 'text-delta', text: 'partial' }
    yield { type: 'finish', reason: { kind: 'error', failure: { message: 'bad key' } } }
  }
  await assert.rejects(
    () => consumeModelStream(gen(), { timeoutMs: 1000, lang: 'en' }),
    (error) => error.status === 502 && /bad key/.test(error.message),
  )
})

test('consumeModelStream times out with 504 and calls iterator.return()', async () => {
  let resolveReturned
  const returnedPromise = new Promise((resolve) => { resolveReturned = resolve })
  const hangingStream = {
    [Symbol.asyncIterator]() {
      return {
        next() {
          return new Promise(() => {})
        },
        return() {
          resolveReturned(true)
          return Promise.resolve({ done: true })
        },
      }
    },
  }
  await assert.rejects(
    () => consumeModelStream(hangingStream, { timeoutMs: 40, lang: 'zh' }),
    (error) => error.status === 504 && error.code === 'MODEL_TIMEOUT' && /超时/.test(error.message),
  )
  assert.equal(await returnedPromise, true)
})

test('consumeModelStream guards non-string text, returns on non-error finish, and rejects invalid streams', async () => {
  async function* gen() {
    yield { type: 'text-delta', text: 'ok' }
    yield { type: 'text-delta', text: null }
    yield { type: 'text-delta' }
    yield { type: 'finish', reason: { kind: 'stop' } }
    await new Promise(() => {}) // never closes after finish
  }
  const res = await consumeModelStream(gen(), { timeoutMs: 200, lang: 'en' })
  assert.equal(res.output, 'ok')
  assert.equal(res.finishKind, 'stop')

  await assert.rejects(
    () => consumeModelStream(null, { timeoutMs: 100, lang: 'en' }),
    (error) => error.status === 502 && /unavailable/i.test(error.message),
  )
})

test('emptyPromptOutputMessage explains max-tokens and content-filter', () => {
  assert.match(emptyPromptOutputMessage('max-tokens', 'zh'), /最大输出长度/)
  assert.match(emptyPromptOutputMessage('max-tokens', 'en'), /max-tokens/)
  assert.match(emptyPromptOutputMessage('content-filter', 'zh'), /内容过滤/)
  assert.match(emptyPromptOutputMessage('content-filter', 'en'), /content filtering/)
  assert.match(emptyPromptOutputMessage('stop', 'zh'), /没有返回内容/)
  assert.match(emptyPromptOutputMessage('stop', 'en'), /returned no content/)
})
