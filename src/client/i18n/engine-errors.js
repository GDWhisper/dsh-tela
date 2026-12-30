// Plain-language mappings for raw tela.exe engine errors.
//
// The native engine reports failures in terse internal English (its shared
// memory-ledger, heap borrow/spill, and NVML subsystems). Server logs and
// history records keep that raw text verbatim so it stays searchable; only
// panel display text is localized here, and an exact-match display keeps the
// original engine phrase in parentheses after the explanation.
//
// Rule order matters: specific patterns (with parameters) come before the
// generic fallbacks that would also match them. {1}..{9} in zh/en are filled
// from the pattern's capture groups.

const ENGINE_ERROR_RULES = [
  {
    code: 'shared-ledger-gate',
    pattern: /cannot upgrade shared ledger gate/i,
    zh: '引擎账本锁冲突（Tela 0.6.1 serve 上游缺陷，0.6.2 起已修复）：HTTP 请求携带参考素材（视频 refs 或图生图/图片编辑的参考图 image/refs）即触发，释放显存或重启重试无效；请升级 Tela 到 0.6.2 及以上（推荐 0.6.3）。0.6.1 下视频可改用首帧 first_frame 绕过；图生图没有 first_frame 等价参数，需升级引擎或暂改用无参考文生图',
    en: "Engine ledger lock conflict (Tela 0.6.1 serve upstream bug, fixed in 0.6.2+): triggered whenever an HTTP request carries reference media (video refs, or reference images sent as image/refs on image edits); freeing VRAM or restarting will not help. Upgrade Tela to 0.6.2 or newer (0.6.3 recommended). On 0.6.1, video can bypass via first_frame, but image edit has no first_frame equivalent—upgrade the engine or temporarily use text-to-image without reference images",
  },
  {
    code: 'memory-admission-denied',
    pattern: /memory admission denied \(kind=([^\s]+) id=([^\s]+) free=([^\s]+) floor=([^\s]+) owned=([^\s]+) shortfall=([^)\s]+)\)/i,
    zh: '显存准入被拒（{1}）：可用显存不足（空闲 {3}，保留下限 {4}，缺口 {6}），请降低分辨率/帧数、关掉其他占显存的程序，或重启引擎后重试',
    en: 'VRAM admission denied ({1}): not enough free VRAM (free {3}, floor {4}, shortfall {6}); lower the resolution/frame count, close other GPU apps, or restart the engine and retry',
  },
  {
    code: 'memory-admission-denied-generic',
    pattern: /memory admission denied/i,
    zh: '显存准入被拒：可用显存不足，请降低分辨率/帧数、关掉其他占显存的程序，或重启引擎后重试',
    en: 'VRAM admission denied: not enough free VRAM; lower the resolution/frame count, close other GPU apps, or restart the engine and retry',
  },
  {
    code: 'memory-observation-unavailable',
    pattern: /required memory observation unavailable/i,
    zh: '引擎读不到当前显存占用（NVML 查询失败），无法做准入判断，请重启引擎后重试',
    en: 'The engine could not read current VRAM usage (NVML query failed), so it cannot make an admission decision; restart the engine and retry',
  },
  {
    code: 'closed-memory-ledger',
    pattern: /closed memory ledger/i,
    zh: '引擎显存账本已关闭（引擎正在停止或已经停止），请重新启动引擎',
    en: 'The engine VRAM ledger is closed (the engine is stopping or stopped); start the engine again',
  },
  {
    code: 'stale-memory-grant',
    pattern: /stale memory grant/i,
    zh: '显存额度已过期（保留状态已经失效），请重启引擎后重试',
    en: 'The VRAM grant is stale (its reservation state has expired); restart the engine and retry',
  },
  {
    code: 'memory-grant-not-pending',
    pattern: /memory grant is not pending/i,
    zh: '显存额度不在待确认状态（保留状态不对），请重启引擎后重试',
    en: 'The VRAM grant is not in pending state (bad reservation state); restart the engine and retry',
  },
  {
    code: 'cannot-absorb-grant',
    pattern: /cannot absorb incompatible memory grant/i,
    zh: '引擎无法合并这份不兼容的显存额度（保留状态不一致），请重启引擎后重试',
    en: 'The engine cannot absorb this incompatible VRAM grant (reservation state mismatch); restart the engine and retry',
  },
  {
    code: 'memory-grant-not-backed',
    pattern: /memory grant is not backed/i,
    zh: '这份显存额度没有实际显存支撑（保留未生效），请重启引擎后重试',
    en: 'This VRAM grant is not backed by actual memory (the reservation never took effect); restart the engine and retry',
  },
  {
    code: 'partial-release-exceeds-grant',
    pattern: /partial release exceeds grant/i,
    zh: '释放的显存超过了保留额度（账本不一致），请重启引擎后重试',
    en: 'The release exceeds the granted VRAM (ledger mismatch); restart the engine and retry',
  },
  {
    code: 'memory-ownership-lost',
    pattern: /memory ownership lost/i,
    zh: '显存归属丢失（账本记录与实际占用对不上），请重启引擎后重试',
    en: 'VRAM ownership was lost (the ledger no longer matches actual usage); restart the engine and retry',
  },
  {
    code: 'memory-backing-lost',
    pattern: /memory backing lost during cleanup/i,
    zh: '清理时显存映射已丢失（引擎正在收尾或重启），请重新启动引擎',
    en: 'The memory backing was lost during cleanup (the engine is shutting down or restarting); start the engine again',
  },
  {
    code: 'memory-teardown-failed',
    pattern: /memory teardown failed/i,
    zh: '引擎释放显存时失败（进程状态异常），建议重启引擎；仍失败可在任务管理器结束 tela.exe',
    en: 'The engine failed while releasing VRAM (bad process state); restart the engine, or end tela.exe in Task Manager if it persists',
  },
  {
    code: 'empty-memory-reservation',
    pattern: /empty memory reservation/i,
    zh: '引擎的显存保留为空（没有可用的保留额度），请重启引擎后重试',
    en: 'The engine VRAM reservation is empty (no usable reservation); restart the engine and retry',
  },
  {
    code: 'missing-shared-memory-resource',
    pattern: /missing shared memory resource/i,
    zh: '引擎找不到共享显存资源，请重启引擎后重试',
    en: 'A shared VRAM resource is missing in the engine; restart the engine and retry',
  },
  {
    code: 'unknown-memory-resource',
    pattern: /unknown memory (?:observation )?resource/i,
    zh: '引擎遇到了未知的显存资源（账本状态异常），请重启引擎后重试',
    en: 'The engine hit an unknown VRAM resource (bad ledger state); restart the engine and retry',
  },
  {
    code: 'invalid-memory-limits',
    pattern: /invalid (?:discovered )?memory limits?/i,
    zh: '引擎的显存上限设置无效（自动探测或手动填写的上限不合法），请把显存上限改成自动或重启引擎后重试',
    en: 'The VRAM limit is invalid (the detected or configured cap is not usable); set the VRAM limit to Auto or restart the engine and retry',
  },
  {
    code: 'heap-snapshot-partial',
    pattern: /Heap: cannot snapshot partially unmapped heap/i,
    zh: '引擎无法给部分卸载的显存堆做快照（正在切换显存状态），请等引擎就绪后重试',
    en: 'The engine cannot snapshot a partially unmapped VRAM heap (it is switching memory state); wait until the engine is ready and retry',
  },
  {
    code: 'heap-restore-no-snapshot',
    pattern: /Heap: cannot restore without a valid host snapshot/i,
    zh: '引擎缺少有效的主机内存快照，无法恢复显存堆，请重启引擎后重试',
    en: 'The engine has no valid host snapshot to restore the VRAM heap from; restart the engine and retry',
  },
  {
    code: 'heap-borrow-overlap',
    pattern: /Heap::borrow_range: overlapping borrowed span/i,
    zh: '引擎借用的显存范围互相重叠（内部状态异常），请重启引擎后重试',
    en: 'Borrowed VRAM ranges overlap (internal state error); restart the engine and retry',
  },
  {
    code: 'heap-borrow-readonly',
    pattern: /borrowed bytes are read-only/i,
    zh: '引擎要写一块只读的借用显存（内部状态异常），请重启引擎后重试',
    en: 'The engine tried to write read-only borrowed VRAM (internal state error); restart the engine and retry',
  },
  {
    code: 'heap-range-exceeds',
    pattern: /range exceeds heap/i,
    zh: '引擎访问的显存范围超出了显存堆（内部状态异常），请重启引擎后重试',
    en: 'The engine accessed VRAM outside its heap (internal state error); restart the engine and retry',
  },
  {
    code: 'heap-align-granularity',
    pattern: /Heap: align_granularity while (partially unmapped|parked)/i,
    zh: '引擎正在调整显存对齐时堆处于未就绪状态，暂时不能操作，请等引擎就绪后重试',
    en: "The engine heap is '{1}' while it adjusts alignment, so it cannot proceed right now; wait until the engine is ready and retry",
  },
  {
    code: 'nvml-query-unavailable',
    pattern: /NVML query unavailable/i,
    zh: '读不到显卡显存信息（NVML 查询失败），请重启引擎后重试',
    en: 'GPU memory info is unavailable (NVML query failed); restart the engine and retry',
  },
  {
    code: 'nvml-gpu-lost',
    pattern: /NVML GPU lost\/reset/i,
    zh: '显卡被重置或丢失（驱动/系统占用导致），请关掉其他占显存的程序并重启引擎后重试',
    en: 'The GPU was lost or reset (driver/system contention); close other GPU apps, restart the engine, and retry',
  },
  {
    code: 'nvml-access-violation',
    pattern: /access violation in nvml\.dll/i,
    zh: '显卡驱动接口崩溃（NVML 访问冲突，驱动可能已损坏或被重置），请重启引擎；仍失败请更新显卡驱动',
    en: 'The GPU driver interface crashed (NVML access violation; the driver may be damaged or reset); restart the engine, or update the GPU driver if it persists',
  },
  {
    code: 'nvml-invalid-reading',
    pattern: /invalid NVML memory reading/i,
    zh: '引擎读到的显存数字不合法（驱动返回异常值），请重启引擎后重试',
    en: 'The engine read an invalid VRAM figure from the driver; restart the engine and retry',
  },
  {
    code: 'vram-tight-resident0',
    pattern: /tight VRAM even at resident=0 \(peak_mib=([^\s)]+) usable_mib=([^)\s]+)\)/i,
    zh: '显存极紧：即使不常驻任何权重，峰值需求 {1} MiB 也超过可用上限 {2} MiB，请降低分辨率/帧数或关掉其他占显存的程序',
    en: 'VRAM is too tight: peak need {1} MiB exceeds the usable cap {2} MiB even with nothing resident; lower the resolution/frame count or close other GPU apps',
  },
  {
    code: 'vram-budget-exceeded',
    pattern: /requires (\d+(?:\.\d+)?) GiB VRAM[^.\n]{0,60}?exceeds the (\d+(?:\.\d+)?) GiB usable VRAM budget/i,
    zh: '本次生成需要约 {1} GiB 显存，超过可用上限 {2} GiB；请降低分辨率/帧数，或调高显存上限',
    en: 'This generation needs about {1} GiB VRAM, exceeding the usable cap of {2} GiB; lower the resolution/frame count or raise the VRAM limit',
  },
  {
    code: 'vram-required-exceeds-budget',
    pattern: /required VRAM exceeds budget/i,
    zh: '所需显存超过引擎的显存上限，请降低分辨率/帧数或调高显存上限',
    en: 'Required VRAM exceeds the engine budget; lower the resolution/frame count or raise the VRAM limit',
  },
  {
    code: 'free-vram-unavailable',
    pattern: /free_vram unavailable/i,
    zh: '引擎拿不到空闲显存数字，请重启引擎后重试',
    en: 'The engine cannot read free VRAM; restart the engine and retry',
  },
]

// Cheap pre-check so ordinary UI strings skip the full rule scan.
const ENGINE_ERROR_HINT = /(ledger|memory|grant|nvml|heap|vram|borrow|align_granularity|host snapshot|partially unmapped)/i

function fillGroups(text, match) {
  return text.replace(/\{(\d)\}/g, (whole, digit) => {
    const value = match[Number(digit)]
    return value === undefined ? whole : String(value)
  })
}

// Returns the localized display text, or null when no known engine error
// phrase matches. lang 'en' selects English; anything else selects Chinese.
// An input that is exactly the engine phrase keeps the raw phrase appended
// in parentheses; a phrase embedded in a longer sentence is replaced inline.
function findNext(pattern, text, from) {
  const match = pattern.exec(text.slice(from))
  if (!match) return null
  return { groups: match, index: match.index + from, text: match[0] }
}

// A match enclosed in parentheses is treated as an already-localized
// original kept by an earlier pass, so re-running stays idempotent instead
// of nesting explanations.
function isKeptOriginal(text, hit) {
  const before = text[hit.index - 1]
  const after = text[hit.index + hit.text.length]
  return (before === '(' || before === '（') && (after === ')' || after === '）')
}

function localizeEngineErrorText(input, lang) {
  if (typeof input !== 'string' || !input || !ENGINE_ERROR_HINT.test(input)) return null
  const en = lang === 'en'
  let result = input
  let replacements = 0
  let soleHit = null
  // Spans of already-localized originals kept in parentheses. A generic
  // fallback pattern can match a prefix of a kept parameterized original
  // (e.g. 'memory admission denied' inside the kept '(kind=...)' text),
  // so any match overlapping a kept span is skipped too.
  const keptSpans = []
  for (const rule of ENGINE_ERROR_RULES) {
    let from = 0
    for (;;) {
      const hit = findNext(rule.pattern, result, from)
      if (!hit) break
      const hitEnd = hit.index + hit.text.length
      const inKeptSpan = keptSpans.some((span) => hit.index < span.end && hitEnd > span.start)
      if (inKeptSpan || isKeptOriginal(result, hit)) {
        keptSpans.push({ start: hit.index, end: hitEnd })
        from = hitEnd
        continue
      }
      const explanation = fillGroups(en ? rule.en : rule.zh, hit.groups)
      if (replacements === 0) soleHit = { start: hit.index, end: hit.index + hit.text.length, text: hit.text }
      result = result.slice(0, hit.index) + explanation + result.slice(hit.index + hit.text.length)
      replacements++
      from = hit.index + explanation.length
    }
  }
  if (replacements === 0) return null
  if (replacements === 1 && soleHit && input.trim() === soleHit.text) {
    return en ? `${result.trim()} (${soleHit.text})` : `${result.trim()}（${soleHit.text}）`
  }
  return result
}

export { ENGINE_ERROR_RULES, localizeEngineErrorText }
