// Pure derivation and transition detection for out-of-panel Tela running status.
// Zero React/DOM dependencies so it can be unit-tested directly with node:test.

const IDLE_STATUS = Object.freeze({
  phase: 'idle',
  progress: null,
  activeCount: 0,
  queuedCount: 0,
  runningCount: 0,
  badgeCount: 0,
  labelZh: '',
  labelEn: '',
  ariaZh: '',
  ariaEn: '',
  source: 'none',
  detail: '',
})

function clampPercent(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return null
  return Math.max(0, Math.min(100, num))
}

function baseName(filePath) {
  const raw = String(filePath || '').trim()
  if (!raw) return ''
  const parts = raw.split(/[\\/]/)
  return parts[parts.length - 1] || raw
}

function jobLabel(job) {
  if (!job) return ''
  return baseName(job.savedTo) || String(job.name || '').trim() || ''
}

function upscaleLabel(row) {
  if (!row) return ''
  return baseName(row.path) || baseName(row.output) || baseName(row.source) || ''
}

function buildOutcomeStatus(outcome) {
  if (outcome.phase === 'error') {
    return {
      phase: 'error',
      progress: null,
      activeCount: 0,
      queuedCount: 0,
      runningCount: 0,
      badgeCount: 0,
      labelZh: '失败',
      labelEn: 'Failed',
      ariaZh: outcome.titleZh || 'Tela 任务失败',
      ariaEn: outcome.titleEn || 'Tela task failed',
      source: outcome.source || 'job',
      detail: outcome.detail || '',
    }
  }
  return {
    phase: 'done',
    progress: 100,
    activeCount: 0,
    queuedCount: 0,
    runningCount: 0,
    badgeCount: 0,
    labelZh: '完成',
    labelEn: 'Done',
    ariaZh: outcome.titleZh || 'Tela 任务已完成',
    ariaEn: outcome.titleEn || 'Tela task finished',
    source: outcome.source || 'job',
    detail: outcome.detail || '',
  }
}

/**
 * Pure derivation of the compact out-of-panel status from a quickState() or /state snapshot.
 * `outcome` is an optional sticky 'done' | 'error' state emitted by observed transitions.
 */
function deriveTelaStatus(snapshot, outcome) {
  if (!snapshot || typeof snapshot !== 'object') {
    if (outcome && (outcome.phase === 'done' || outcome.phase === 'error')) {
      return buildOutcomeStatus(outcome)
    }
    return IDLE_STATUS
  }

  const engine = snapshot.engine || {}
  const jobs = Array.isArray(snapshot.jobs) ? snapshot.jobs : []
  const upscales = Array.isArray(snapshot.upscales) ? snapshot.upscales : []
  const longFilm = snapshot.longFilm || null
  const imageBusy = Boolean(snapshot.imageBusy)
  const telaInstall = engine.install && engine.install.running ? engine.install : null
  const ffmpegInstall = engine.ffmpegInstall && engine.ffmpegInstall.running ? engine.ffmpegInstall : null

  const runningJobs = jobs.filter((j) => j && j.status === 'in_progress')
  const queuedJobs = jobs.filter((j) => j && j.status === 'queued')
  const runningUpscales = upscales.filter((u) => u && (u.status === 'running' || u.status === 'orphan'))
  const queuedUpscales = upscales.filter((u) => u && u.status === 'queued')
  const longFilmRunning = Boolean(longFilm && longFilm.running)

  // When longFilm runs, it drives a single currentJobId inside `jobs`; avoid double-counting that job.
  const longJobId = longFilmRunning && longFilm.currentJobId ? longFilm.currentJobId : null
  const independentRunningJobs = longJobId
    ? runningJobs.filter((j) => j.id !== longJobId)
    : runningJobs

  const runningCount = independentRunningJobs.length
    + runningUpscales.length
    + (longFilmRunning ? 1 : 0)
    + (imageBusy ? 1 : 0)
    + (telaInstall ? 1 : 0)
    + (ffmpegInstall ? 1 : 0)
  const queuedCount = queuedJobs.length + queuedUpscales.length
  const totalCount = runningCount + queuedCount

  if (totalCount > 0) {
    let progress = null
    let source = 'job'
    let detail = ''

    if (longFilmRunning) {
      source = 'longFilm'
      const total = Math.max(1, Number(longFilm.total) || 1)
      const doneClips = Math.max(0, Math.min(total, Number(longFilm.index) || 0))
      const currentJob = longJobId ? runningJobs.find((j) => j.id === longJobId) : null
      const subPct = currentJob ? (clampPercent(currentJob.progress) ?? 0) : 0
      progress = Math.max(0, Math.min(100, ((doneClips + subPct / 100) / total) * 100))
      detail = String(longFilm.outputName || '').trim()
    } else if (runningJobs.length > 0) {
      source = 'job'
      const first = runningJobs[0]
      progress = clampPercent(first.progress) ?? 0
      detail = jobLabel(first)
    } else if (runningUpscales.length > 0) {
      source = 'upscale'
      const first = runningUpscales[0]
      progress = first.status === 'orphan' ? null : (clampPercent(first.progress) ?? 0)
      detail = upscaleLabel(first)
    } else if (telaInstall) {
      source = 'install'
      progress = clampPercent(telaInstall.percent)
      detail = 'Tela'
    } else if (ffmpegInstall) {
      source = 'install'
      progress = clampPercent(ffmpegInstall.percent)
      detail = 'ffmpeg'
    } else if (imageBusy) {
      source = 'image'
      progress = null
    } else if (queuedCount > 0) {
      progress = 0
      source = queuedJobs.length > 0 ? 'job' : 'upscale'
    }

    const pctRounded = progress === null ? null : Math.round(progress)

    if (totalCount > 1) {
      const allRunning = queuedCount === 0
      return {
        phase: allRunning ? 'running' : 'queued',
        progress,
        activeCount: totalCount,
        queuedCount,
        runningCount,
        badgeCount: totalCount,
        labelZh: (allRunning ? '并行 ' : '排队 ') + totalCount,
        labelEn: allRunning ? (totalCount + ' active') : ('Queue ' + totalCount),
        ariaZh: '创作台正在处理 ' + totalCount + ' 个任务' + (pctRounded === null ? '' : '，当前 ' + pctRounded + '%'),
        ariaEn: 'Creative Studio processing ' + totalCount + ' tasks' + (pctRounded === null ? '' : ', current ' + pctRounded + '%'),
        source,
        detail,
      }
    }

    if (source === 'image') {
      return {
        phase: 'running',
        progress: null,
        activeCount: 1,
        queuedCount: 0,
        runningCount: 1,
        badgeCount: 0,
        labelZh: '生图中',
        labelEn: 'Imaging',
        ariaZh: '创作台正在生成图片',
        ariaEn: 'Creative Studio generating image',
        source,
        detail,
      }
    }

    if (source === 'install') {
      const pctText = pctRounded === null ? '' : ' ' + pctRounded + '%'
      return {
        phase: 'running',
        progress,
        activeCount: 1,
        queuedCount: 0,
        runningCount: 1,
        badgeCount: 0,
        labelZh: '安装中' + pctText,
        labelEn: 'Install' + pctText,
        ariaZh: '创作台正在安装组件' + pctText,
        ariaEn: 'Creative Studio installing component' + pctText,
        source,
        detail,
      }
    }

    if (runningCount === 0 && queuedCount === 1) {
      return {
        phase: 'queued',
        progress: 0,
        activeCount: 1,
        queuedCount: 1,
        runningCount: 0,
        badgeCount: 0,
        labelZh: '排队中',
        labelEn: 'Queued',
        ariaZh: '创作台有 1 个任务排队中',
        ariaEn: 'Creative Studio has 1 queued task',
        source,
        detail,
      }
    }

    return {
      phase: 'running',
      progress: progress === null ? null : progress,
      activeCount: 1,
      queuedCount: 0,
      runningCount: 1,
      badgeCount: 0,
      labelZh: pctRounded === null ? '运行中' : pctRounded + '%',
      labelEn: pctRounded === null ? 'Running' : pctRounded + '%',
      ariaZh: '创作台正在运行' + (pctRounded === null ? '' : '，进度 ' + pctRounded + '%'),
      ariaEn: 'Creative Studio running' + (pctRounded === null ? '' : ', ' + pctRounded + '%'),
      source,
      detail,
    }
  }

  if (engine.status === 'starting') {
    return {
      phase: 'starting',
      progress: null,
      activeCount: 0,
      queuedCount: 0,
      runningCount: 0,
      badgeCount: 0,
      labelZh: '启动中',
      labelEn: 'Starting',
      ariaZh: 'Tela 引擎启动中',
      ariaEn: 'Tela engine starting',
      source: 'engine',
      detail: '',
    }
  }

  if (outcome && (outcome.phase === 'done' || outcome.phase === 'error')) {
    return buildOutcomeStatus(outcome)
  }

  return IDLE_STATUS
}

/**
 * Pure transition detector between two snapshots.
 * Returns completion/failure events only for tasks observed moving from active -> terminal.
 */
function detectStatusEvents(tracker, snapshot) {
  const events = []
  const nextJobs = new Map()
  const nextUpscales = new Map()
  const engine = (snapshot && snapshot.engine) || {}
  const jobs = snapshot && Array.isArray(snapshot.jobs) ? snapshot.jobs : []
  const upscales = snapshot && Array.isArray(snapshot.upscales) ? snapshot.upscales : []
  const longFilm = (snapshot && snapshot.longFilm) || null
  const longJobId = longFilm && longFilm.running && longFilm.currentJobId ? longFilm.currentJobId : null
  const isInitial = !tracker.initialized

  for (const job of jobs) {
    if (!job || !job.id) continue
    const status = String(job.status || 'queued')
    nextJobs.set(job.id, status)
    if (isInitial) continue
    const prev = tracker.jobs.get(job.id)
    const wasActive = prev === 'queued' || prev === 'in_progress'
    // Suppress per-clip completion toast while longFilm is orchestrating those clips.
    const isLongClip = Boolean(tracker.longFilmRunning && tracker.longFilmJobId === job.id)
      || Boolean(longJobId && longJobId === job.id)
    if (wasActive && status === 'completed' && !isLongClip) {
      const name = jobLabel(job)
      events.push({
        id: 'job:' + job.id + ':done',
        phase: 'done',
        source: 'job',
        titleZh: '创作台视频生成完成',
        titleEn: 'Creative Studio video ready',
        detail: name,
        subZh: name ? name + ' 已保存，点此查看' : '已保存到输出目录，点此查看',
        subEn: name ? name + ' saved — click to view' : 'Saved to outputs — click to view',
      })
    } else if (wasActive && status === 'failed' && !isLongClip) {
      const err = String(job.error || '').trim()
      const name = jobLabel(job)
      events.push({
        id: 'job:' + job.id + ':error',
        phase: 'error',
        source: 'job',
        titleZh: '创作台生成失败',
        titleEn: 'Creative Studio generation failed',
        detail: name || err,
        subZh: err || (name ? name + ' 运行异常，切回查看日志' : '切回创作台查看日志'),
        subEn: err || (name ? name + ' failed — open logs' : 'Open Creative Studio to inspect logs'),
      })
    }
  }

  for (const row of upscales) {
    if (!row || !row.id) continue
    const status = String(row.status || 'queued')
    nextUpscales.set(row.id, status)
    if (isInitial) continue
    const prev = tracker.upscales.get(row.id)
    const wasActive = prev === 'queued' || prev === 'running' || prev === 'orphan'
    const wasCancelled = Boolean(row.cancelled) || String(row.error || '').trim() === '已取消'
    if (wasActive && status === 'done') {
      const name = upscaleLabel(row)
      events.push({
        id: 'upscale:' + row.id + ':done',
        phase: 'done',
        source: 'upscale',
        titleZh: '创作台超分完成',
        titleEn: 'Creative Studio upscale ready',
        detail: name,
        subZh: name ? name + ' 已保存，点此查看' : '超分结果已保存，点此查看',
        subEn: name ? name + ' saved — click to view' : 'Upscaled output saved — click to view',
      })
    } else if (wasActive && status === 'failed' && !wasCancelled) {
      const err = String(row.error || '').trim()
      const name = upscaleLabel(row)
      events.push({
        id: 'upscale:' + row.id + ':error',
        phase: 'error',
        source: 'upscale',
        titleZh: '创作台超分失败',
        titleEn: 'Creative Studio upscale failed',
        detail: name || err,
        subZh: err || '切回创作台查看超分状态',
        subEn: err || 'Open Creative Studio to inspect upscale status',
      })
    }
  }

  const nextLongRunning = Boolean(longFilm && longFilm.running)
  if (!isInitial && tracker.longFilmRunning && !nextLongRunning && longFilm && !longFilm.cancelled) {
    if (longFilm.error) {
      const err = String(longFilm.error).trim()
      events.push({
        id: 'long:' + (longFilm.finishedAt || 'err') + ':error',
        phase: 'error',
        source: 'longFilm',
        titleZh: '创作台长视频失败',
        titleEn: 'Creative Studio long video failed',
        detail: err,
        subZh: err || '切回创作台查看日志',
        subEn: err || 'Open Creative Studio to inspect logs',
      })
    } else if (longFilm.output || longFilm.outputName) {
      const name = String(longFilm.outputName || baseName(longFilm.output)).trim()
      events.push({
        id: 'long:' + (longFilm.finishedAt || 'done') + ':done',
        phase: 'done',
        source: 'longFilm',
        titleZh: '创作台长视频合成完成',
        titleEn: 'Creative Studio long video ready',
        detail: name,
        subZh: name ? name + ' 已保存，点此查看' : '已保存到输出目录，点此查看',
        subEn: name ? name + ' saved — click to view' : 'Saved to outputs — click to view',
      })
    }
  }

  const nextTelaInstalling = Boolean(engine.install && engine.install.running)
  if (!isInitial && tracker.telaInstalling && !nextTelaInstalling) {
    const err = engine.install && String(engine.install.error || '').trim()
    events.push(err ? {
      id: 'install:tela:' + (engine.install.finishedAt || 'err'),
      phase: 'error',
      source: 'install',
      titleZh: 'Tela 安装失败',
      titleEn: 'Tela install failed',
      detail: err,
      subZh: err,
      subEn: err,
    } : {
      id: 'install:tela:' + (engine.install && engine.install.finishedAt || 'done'),
      phase: 'done',
      source: 'install',
      titleZh: 'Tela 安装完成',
      titleEn: 'Tela installed',
      detail: 'Tela',
      subZh: '引擎组件已就绪',
      subEn: 'Engine component is ready',
    })
  }

  const nextFfmpegInstalling = Boolean(engine.ffmpegInstall && engine.ffmpegInstall.running)
  if (!isInitial && tracker.ffmpegInstalling && !nextFfmpegInstalling) {
    const err = engine.ffmpegInstall && String(engine.ffmpegInstall.error || '').trim()
    events.push(err ? {
      id: 'install:ffmpeg:' + (engine.ffmpegInstall.finishedAt || 'err'),
      phase: 'error',
      source: 'install',
      titleZh: 'ffmpeg 安装失败',
      titleEn: 'ffmpeg install failed',
      detail: err,
      subZh: err,
      subEn: err,
    } : {
      id: 'install:ffmpeg:' + (engine.ffmpegInstall && engine.ffmpegInstall.finishedAt || 'done'),
      phase: 'done',
      source: 'install',
      titleZh: 'ffmpeg 安装完成',
      titleEn: 'ffmpeg installed',
      detail: 'ffmpeg',
      subZh: '音视频工具已就绪',
      subEn: 'Media tool is ready',
    })
  }

  const nextEngineStatus = String(engine.status || 'stopped')
  if (!isInitial && tracker.engineStatus !== 'error' && nextEngineStatus === 'error') {
    events.push({
      id: 'engine:error:' + Date.now(),
      phase: 'error',
      source: 'engine',
      titleZh: 'Tela 引擎异常停止',
      titleEn: 'Tela engine error',
      detail: '',
      subZh: '切回创作台查看日志',
      subEn: 'Open Creative Studio to inspect logs',
    })
  }

  return {
    events,
    nextTracker: {
      initialized: true,
      jobs: nextJobs,
      upscales: nextUpscales,
      longFilmRunning: nextLongRunning,
      longFilmJobId: longJobId,
      telaInstalling: nextTelaInstalling,
      ffmpegInstalling: nextFfmpegInstalling,
      engineStatus: nextEngineStatus,
    },
  }
}

export {
  IDLE_STATUS,
  deriveTelaStatus,
  detectStatusEvents,
}
