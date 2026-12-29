// Pure video-job cancellation state helpers shared by server routes/services and client tabs.
// Upstream Tela v0.6.1 `DELETE /v1/videos/{id}` (native/apps/tela/serve/jobs.cpp:286-311)
// erases the job from jobs/queue/job_order and returns 200 {"deleted":true}; subsequent
// GETs return 404 (never a 'cancelled' status). Plugin tracks cancellation locally and
// projects a terminal 'cancelled' status so polling, auto-save, history, and UI agree.

export const JOB_CANCELLED_STATUS = 'cancelled'

export function isTerminalJobStatus(status) {
  const s = String(status || '')
  return s === 'completed' || s === 'failed' || s === JOB_CANCELLED_STATUS
}

export function isJobActiveStatus(status) {
  return !isTerminalJobStatus(status)
}

export function buildCancelledSnapshot(prevSnapshot, id) {
  const base = prevSnapshot && typeof prevSnapshot === 'object' && !Array.isArray(prevSnapshot)
    ? prevSnapshot
    : {}
  return Object.assign({}, base, {
    id: String(id || base.id || ''),
    status: JOB_CANCELLED_STATUS,
    error: null,
  })
}

/** Pure patch marking a local job record cancelled with consistent timing fields. */
export function buildCancelledRecordPatch(record, now = Date.now()) {
  const prev = (record && record.snapshot) || {}
  const completedAt = prev.completed_at ? Math.round(Number(prev.completed_at) * 1000) : now
  const createdAt = Number(record && record.createdAt) || completedAt
  const rawElapsedS = Number(prev.elapsed_s)
  const elapsedMs = Number.isFinite(rawElapsedS) && rawElapsedS > 0
    ? Math.round(rawElapsedS * 1000)
    : Math.max(0, completedAt - createdAt)
  const elapsedS = Number((elapsedMs / 1000).toFixed(1))
  return {
    cancelled: true,
    cancelRequested: false,
    snapshot: buildCancelledSnapshot(prev, record && record.id),
    completedAt,
    elapsedMs,
    elapsedS,
  }
}

/**
 * Decide the plugin outcome of a single-job cancel request given a fresh upstream
 * GET and (when needed) upstream DELETE result. Kept pure for exhaustive unit tests
 * of race branches (just-completed, already-gone 404, conflict 409, transport errors).
 */
export function resolveCancelOutcome(input = {}) {
  const upstream = input.upstream || null
  if (input.networkError) {
    return { action: 'error', httpStatus: 502, code: 'CANCEL_UNREACHABLE', message: JOB_CANCEL_MESSAGES.cancelUnreachable }
  }
  if (upstream && upstream.getStatus === 404) {
    return { action: 'cancelled', httpStatus: 200, via: 'already-gone' }
  }
  if (upstream && upstream.getStatus !== undefined && upstream.getStatus !== 200) {
    return { action: 'error', httpStatus: 502, code: 'CANCEL_STATUS_FAILED', message: JOB_CANCEL_MESSAGES.cancelStatusFailed }
  }
  const upJobStatus = upstream && upstream.body ? String(upstream.body.status || '') : ''
  // Job finished before our DELETE could land: preserve the completed artifact.
  if (upJobStatus === 'completed') {
    return { action: 'already-completed', httpStatus: 200 }
  }
  if (upJobStatus === 'failed') {
    return { action: 'already-failed', httpStatus: 409 }
  }
  // upstream.deleteStatus present means DELETE was already issued; otherwise caller
  // should issue DELETE now (caller orchestrates GET then DELETE, calling this helper after each).
  if (upstream.deleteStatus !== undefined && upstream.deleteStatus !== null) {
    if (upstream.deleteOk || upstream.deleteStatus === 404) {
      return { action: 'cancelled', httpStatus: 200, via: upstream.deleteStatus === 404 ? 'delete-404' : 'deleted' }
    }
    if (upstream.deleteStatus === 409) {
      return { action: 'error', httpStatus: 409, code: 'CANCEL_CONFLICT', message: JOB_CANCEL_MESSAGES.cancelConflict }
    }
    return { action: 'error', httpStatus: 502, code: 'CANCEL_DELETE_FAILED', message: JOB_CANCEL_MESSAGES.cancelDeleteFailed }
  }
  return { action: 'send-delete', httpStatus: 200 }
}

export const JOB_CANCEL_MESSAGES = Object.freeze({
  missingId: '缺少任务 ID',
  jobNotFound: '任务不存在或已清理',
  stillRunning: '任务仍在运行或排队中，请先点击「取消」停止任务',
  discardUpstreamFailed: '清理引擎临时文件失败，任务记录已保留，请稍后重试',
  alreadyFailed: '任务已经结束（失败状态），无需取消',
  cancelUnreachable: '取消请求未送达引擎，任务可能仍在运行，请重试或检查引擎状态',
  cancelStatusFailed: '无法读取引擎任务状态，请稍后重试',
  cancelConflict: '引擎拒绝了这次取消（当前后端不支持取消正在运行的任务），任务未被本地移除，请重试或稍后停止引擎',
  cancelDeleteFailed: '引擎取消请求失败，任务可能仍在运行，请重试',
})
