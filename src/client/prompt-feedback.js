// Pure helpers for AI prompt expansion/formatting feedback and client request error normalization.

export const PROMPT_REQUEST_TIMEOUT_MS = 250_000
export const REMAKE_PROMPT_TIMEOUT_MS = 370_000
export const MAX_FEEDBACK_DETAILS = 8

export function formatFeedbackClock(timestamp = Date.now()) {
  try {
    return new Date(timestamp).toLocaleTimeString()
  } catch {
    return ''
  }
}

export function normalizeFeedbackDetails(rawDetails, limit = MAX_FEEDBACK_DETAILS) {
  if (!Array.isArray(rawDetails)) return []
  const cleaned = []
  const seen = new Set()
  for (const item of rawDetails) {
    const text = String(item || '').trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    cleaned.push(text)
    if (cleaned.length >= limit) break
  }
  return cleaned
}

export function buildPromptFeedback({ tone = 'error', text = '', details = null, at = Date.now() } = {}) {
  const cleanText = String(text || '').trim()
  const cleanDetails = normalizeFeedbackDetails(details)
  if (!cleanText && !cleanDetails.length) return null
  return {
    tone: tone === 'warn' ? 'warn' : 'error',
    text: cleanText,
    details: cleanDetails,
    at: typeof at === 'string' ? at : formatFeedbackClock(at),
  }
}

export function describeRequestFailure(error, { lang = 'zh', timeoutMs = 0 } = {}) {
  const en = lang === 'en'
  const secs = timeoutMs > 0 ? Math.max(1, Math.round(timeoutMs / 1000)) : 0
  if (error && (error.name === 'AbortError' || error.code === 'REQUEST_TIMEOUT')) {
    return en
      ? `Request timed out${secs ? ` (over ${secs} s)` : ''}. Check the model service or network in LLM Settings.`
      : `请求超时${secs ? `（超过 ${secs} 秒）` : ''}，请检查「LLM 设置」中的模型服务或网络`
  }
  const message = String((error && error.message) || error || '').trim()
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    return en
      ? 'Could not reach the workbench backend. Make sure DSH is still running and try again.'
      : '无法连接到工作台后端，请确认 DSH 仍在运行后重试'
  }
  return message || (en ? 'Request failed' : '请求失败')
}

export function formatPromptError(error, { lang = 'zh', fallback = '', at = Date.now() } = {}) {
  const en = lang === 'en'
  const rawDetails = error && Array.isArray(error.details)
    ? error.details
    : (error && error.payload && Array.isArray(error.payload.details) ? error.payload.details : [])
  const timeoutMs = error && Number(error.timeoutMs) > 0 ? Number(error.timeoutMs) : 0
  const text = describeRequestFailure(error, { lang, timeoutMs }) || fallback || (en ? 'AI prompt request failed.' : 'AI 提示词请求失败')
  return buildPromptFeedback({ tone: 'error', text, details: rawDetails, at })
}
