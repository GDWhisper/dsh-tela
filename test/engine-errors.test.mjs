import test from 'node:test'
import assert from 'node:assert/strict'
import { ENGINE_ERROR_RULES, localizeEngineErrorText } from '../src/client/i18n/engine-errors.js'

test('localizes the shared ledger gate error in both languages, keeping the raw phrase', () => {
  const zh = localizeEngineErrorText('cannot upgrade shared ledger gate', 'zh')
  assert.ok(zh.includes('账本锁冲突'))
  assert.ok(zh.includes('cannot upgrade shared ledger gate'))
  assert.ok(zh.includes('图生图'), 'zh guidance covers image edits, not only video refs')
  assert.ok(zh.includes('0.6.2') && zh.includes('0.6.3'), 'zh guidance points to fixed upstream releases')
  assert.ok(zh.includes('first_frame'), 'zh guidance keeps first_frame as video-only bypass')
  assert.ok(zh.includes('图生图没有 first_frame 等价参数'), 'zh guidance must not suggest first_frame for image edits')
  assert.ok(!zh.includes('释放显存后重试'))
  const en = localizeEngineErrorText('cannot upgrade shared ledger gate', 'en')
  assert.ok(en.includes('ledger lock conflict'))
  assert.ok(en.includes('cannot upgrade shared ledger gate'))
  assert.ok(en.includes('image edit'), 'en guidance covers image edits, not only video refs')
  assert.ok(en.includes('0.6.2') && en.includes('0.6.3'), 'en guidance points to fixed upstream releases')
  assert.ok(en.includes('image edit has no first_frame equivalent'), 'en guidance must not suggest first_frame for image edits')
  assert.ok(!en.includes('free VRAM, then retry'))
  assert.notEqual(zh, en)
})

test('replaces an engine phrase embedded in a longer sentence inline', () => {
  const zh = localizeEngineErrorText('image generation failed: cannot upgrade shared ledger gate', 'zh')
  assert.ok(zh.startsWith('image generation failed: '))
  assert.ok(zh.includes('账本锁冲突'))
  assert.ok(!zh.includes('（image generation failed'))
})

test('fills admission-denied parameters and never leaks raw key names', () => {
  const raw = 'memory admission denied (kind=image-edit id=job42 free=6144MiB floor=8192MiB owned=2048MiB shortfall=2048MiB)'
  const zh = localizeEngineErrorText(raw, 'zh')
  assert.ok(zh.includes('6144MiB'), zh)
  assert.ok(zh.includes('8192MiB'), zh)
  assert.ok(zh.includes('2048MiB'), zh)
  // The explanation itself uses plain labels; the raw parameter list is
  // only kept in the appended original phrase.
  assert.ok(!zh.split('（memory admission denied')[0].includes('free='), zh)
  const en = localizeEngineErrorText(raw, 'en')
  assert.ok(en.includes('free 6144MiB'), en)
})

test('generic admission fallback still localizes without parameters', () => {
  const zh = localizeEngineErrorText('memory admission denied', 'zh')
  assert.ok(zh.includes('显存准入被拒'), zh)
})

test('heap and NVML phrases localize', () => {
  assert.ok(localizeEngineErrorText('Heap: cannot restore without a valid host snapshot', 'zh').includes('快照'))
  assert.ok(localizeEngineErrorText('NVML query unavailable (status nvml_unavailable)', 'en').includes('NVML'))
  const align = localizeEngineErrorText('Heap: align_granularity while parked', 'en')
  assert.ok(align.includes("'parked'"), align)
})

test('unknown language defaults to Chinese', () => {
  const out = localizeEngineErrorText('stale memory grant', 'fr')
  assert.ok(out.includes('已过期'), out)
})

test('no match returns null and leaves ordinary text untouched', () => {
  assert.equal(localizeEngineErrorText('something else broke', 'zh'), null)
  assert.equal(localizeEngineErrorText('', 'en'), null)
  assert.equal(localizeEngineErrorText(undefined, 'en'), null)
  assert.equal(localizeEngineErrorText('Memory settings saved', 'zh'), null)
})

test('every rule carries non-empty zh and en text (bilingual parity)', () => {
  assert.ok(ENGINE_ERROR_RULES.length >= 20)
  for (const rule of ENGINE_ERROR_RULES) {
    assert.ok(rule.code, 'rule missing code')
    assert.ok(rule.pattern instanceof RegExp, rule.code)
    assert.ok(rule.zh && rule.zh.trim(), rule.code + ' zh')
    assert.ok(rule.en && rule.en.trim(), rule.code + ' en')
    assert.notEqual(rule.zh, rule.en, rule.code)
  }
})

const RULE_SAMPLES = {
  'shared-ledger-gate': 'cannot upgrade shared ledger gate',
  'memory-admission-denied': 'memory admission denied (kind=image-edit id=job42 free=6144MiB floor=8192MiB owned=2048MiB shortfall=2048MiB)',
  'memory-admission-denied-generic': 'memory admission denied',
  'memory-observation-unavailable': 'required memory observation unavailable',
  'closed-memory-ledger': 'closed memory ledger',
  'stale-memory-grant': 'stale memory grant',
  'memory-grant-not-pending': 'memory grant is not pending',
  'cannot-absorb-grant': 'cannot absorb incompatible memory grant',
  'memory-grant-not-backed': 'memory grant is not backed',
  'partial-release-exceeds-grant': 'partial release exceeds grant',
  'memory-ownership-lost': 'memory ownership lost',
  'memory-backing-lost': 'memory backing lost during cleanup',
  'memory-teardown-failed': 'memory teardown failed: driver error 3',
  'empty-memory-reservation': 'empty memory reservation',
  'missing-shared-memory-resource': 'missing shared memory resource',
  'unknown-memory-resource': 'unknown memory observation resource',
  'invalid-memory-limits': 'invalid discovered memory limit',
  'heap-snapshot-partial': 'Heap: cannot snapshot partially unmapped heap',
  'heap-restore-no-snapshot': 'Heap: cannot restore without a valid host snapshot',
  'heap-borrow-overlap': 'Heap::borrow_range: overlapping borrowed span',
  'heap-borrow-readonly': 'borrowed bytes are read-only',
  'heap-range-exceeds': 'Heap::borrow_range: range exceeds heap',
  'heap-align-granularity': 'Heap: align_granularity while parked',
  'nvml-query-unavailable': 'NVML query unavailable (status nvml_unavailable)',
  'nvml-gpu-lost': 'NVML GPU lost/reset (status nvml_tdr_fault)',
  'nvml-access-violation': 'access violation in nvml.dll (TDR); NVML disabled',
  'nvml-invalid-reading': 'invalid NVML memory reading',
  'vram-tight-resident0': 'tight VRAM even at resident=0 (peak_mib=1024.0 usable_mib=512.0)',
  'vram-budget-exceeded': 'controlnet: x requires 20.50 GiB VRAM (16G) which exceeds the 12.00 GiB usable VRAM budget; raise --vram-budget',
  'vram-required-exceeds-budget': 'tae: required VRAM exceeds budget',
  'free-vram-unavailable': 'free_vram unavailable',
}

test('every rule matches its canonical engine phrase in both languages', () => {
  for (const rule of ENGINE_ERROR_RULES) {
    const sample = RULE_SAMPLES[rule.code]
    assert.ok(sample, 'missing sample for ' + rule.code)
    const zh = localizeEngineErrorText(sample, 'zh')
    const en = localizeEngineErrorText(sample, 'en')
    assert.ok(zh !== null && zh !== sample, rule.code + ' zh')
    assert.ok(en !== null && en !== sample, rule.code + ' en')
    assert.notEqual(zh, en, rule.code)
  }
})

test('multiple engine phrases in one string are all replaced', () => {
  const zh = localizeEngineErrorText('first: stale memory grant; second: closed memory ledger', 'zh')
  assert.ok(zh.includes('已过期'), zh)
  assert.ok(zh.includes('已关闭'), zh)
  assert.ok(!zh.includes('stale memory grant'), zh)
  assert.ok(!zh.includes('closed memory ledger'), zh)
})

test('embedded teardown keeps its trailing root-cause detail', () => {
  const zh = localizeEngineErrorText('stop failed: memory teardown failed: driver error 3', 'zh')
  assert.ok(zh.includes('driver error 3'), zh)
  assert.ok(zh.startsWith('stop failed: '), zh)
})

test('localization is idempotent (kept originals are not re-localized)', () => {
  for (const lang of ['zh', 'en']) {
    for (const sample of Object.values(RULE_SAMPLES)) {
      const once = localizeEngineErrorText(sample, lang)
      // null means 'nothing left to localize' (callers keep the input);
      // either way a second pass must not nest or grow the text.
      const twice = localizeEngineErrorText(once, lang)
      assert.ok(twice === null || twice === once, lang + ' ' + sample + ' -> ' + twice)
    }
  }
})
