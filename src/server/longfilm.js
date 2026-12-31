// Long-film chained shot execution, completed job saving, and video library output listing.
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { compactObject, normalizePromptHead, roundSeconds } from './history.js'
import { JOB_CANCELLED_STATUS } from './job-cancel.js'

export function createLongFilmService(ctx) {
  const { engineBase, jobs, services } = ctx

  // Long film = run the 首尾帧 shots in order, chaining each clip's last frame
  // into the next shot's first frame, then merge the saved clips.
  const longFilm = {
    running: false, stage: '', index: 0, total: 0, currentJobId: '', error: '',
    output: '', outputName: '', clips: [], mode: '', execMode: 'concat', stamp: '',
    startedAt: 0, finishedAt: 0, elapsedS: null, cancelRequested: false, cancelled: false,
    cancelledWithActiveSegment: false, cancelUnconfirmedJobId: '',
    dynamic: null, prompts: [], currentPrompt: '',
  }
  // Resolver for the current runner tick sleep so /long-film/cancel wakes the loop
  // immediately (0ms instead of waiting out the 1s poll interval). Never serialized.
  let wakeRunCancel = null
  // Run-generation token so a stale runner from a prior run cannot overwrite a newer run's state.
  let runSeq = 0
  function longFilmSnapshot() {
    const elapsedS = longFilm.finishedAt && longFilm.startedAt
      ? roundSeconds(longFilm.finishedAt - longFilm.startedAt)
      : (longFilm.running && longFilm.startedAt
        ? roundSeconds(Date.now() - longFilm.startedAt)
        : longFilm.elapsedS)
    return {
      running: longFilm.running, stage: longFilm.stage, index: longFilm.index, total: longFilm.total,
      currentJobId: longFilm.currentJobId, error: longFilm.error, output: longFilm.output,
      outputName: longFilm.outputName, clips: longFilm.clips.slice(), mode: longFilm.mode,
      execMode: longFilm.execMode || 'concat',
      startedAt: longFilm.startedAt, finishedAt: longFilm.finishedAt, elapsedS,
      cancelRequested: longFilm.cancelRequested, cancelled: longFilm.cancelled,
      cancelledWithActiveSegment: Boolean(longFilm.cancelledWithActiveSegment),
      cancelUnconfirmedJobId: longFilm.cancelUnconfirmedJobId || '',
      dynamic: Boolean(longFilm.dynamic), prompts: (longFilm.prompts || []).slice(),
      currentPrompt: longFilm.currentPrompt || '',
    }
  }

  async function saveJob(id, preferredName) {
    const record = jobs.get(id)
    if (record && (record.cancelled || (record.snapshot && record.snapshot.status === JOB_CANCELLED_STATUS))) {
      throw Object.assign(new Error('任务已取消，没有可保存的视频'), { status: 400 })
    }
    const stem = services.engine.safeStem(preferredName || (record && record.name) || '')
    const base = stem || String(id).replace(/[^A-Za-z0-9._-]/g, '_')
    const target = await services.upscale.uniqueOutput(base)
    const res = await fetch(`${engineBase()}/v1/videos/${encodeURIComponent(id)}/content`, { signal: AbortSignal.timeout(120000) })
    if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`)
    const bytes = Buffer.from(await res.arrayBuffer())
    await fsp.writeFile(target, bytes)
    if (record) record.savedTo = target
    services.telemetry.pushState(true)
    const savedAt = Date.now()
    const snap = record && record.snapshot ? record.snapshot : {}
    const createdAt = record && record.createdAt ? Number(record.createdAt) : 0
    const completedAt = (record && record.completedAt)
      || (snap.completed_at ? Math.round(snap.completed_at * 1000) : savedAt)
    const rawElapsedS = Number(snap.elapsed_s)
    const elapsedMs = (record && Number.isFinite(record.elapsedMs))
      ? record.elapsedMs
      : (Number.isFinite(rawElapsedS) && rawElapsedS > 0
        ? Math.round(rawElapsedS * 1000)
        : (createdAt > 0 && completedAt >= createdAt ? Math.round(completedAt - createdAt) : null))
    const elapsedS = (record && Number.isFinite(record.elapsedS))
      ? record.elapsedS
      : (Number.isFinite(rawElapsedS) && rawElapsedS > 0
        ? Number(rawElapsedS.toFixed(1))
        : (elapsedMs !== null ? roundSeconds(elapsedMs) : null))
    const historyId = record ? (record.historyId || record.id || id) : id
    const fileName = path.basename(target)
    await services.engine.writeIndexEntry(compactObject({
      file: fileName,
      kind: 'video',
      job: id,
      historyId,
      pageId: record ? record.pageId : '',
      name: stem || base,
      source: record ? record.source : '',
      promptHead: record ? normalizePromptHead(record.promptHead || record.prompt || '', 160) : '',
      size: record ? record.size : '',
      frames: record ? record.frames : null,
      seconds: record ? record.seconds : null,
      seed: record ? record.seed : null,
      seedRandom: record ? Boolean(record.seedRandom) : null,
      bytes: bytes.length,
      model: record ? record.model : '',
      modelKind: record ? record.modelKind : '',
      checkpoint: record ? record.checkpoint : '',
      params: record ? record.params : null,
      createdAt: createdAt || null,
      startedAt: createdAt || null,
      completedAt: completedAt || null,
      elapsedMs,
      elapsedS,
      savedAt,
    })).catch((error) => services.telemetry.diag(`index write failed: ${String((error && error.message) || error)}`, 'warn'))
    if (services.history) {
      const patched = await services.history.patchHistory(historyId, {
        file: fileName,
        path: target,
        bytes: bytes.length,
        savedAt,
        completedAt,
        elapsedMs,
        elapsedS,
        status: 'completed',
      }).catch(() => null)
      if (!patched && record) {
        record.historyRecorded = true
        await services.history.recordHistory({
          id: historyId,
          kind: 'video',
          pageId: record.pageId || '',
          mode: record.modelKind || '',
          status: 'completed',
          name: stem || base,
          file: fileName,
          path: target,
          source: record.source || '',
          prompt: record.prompt || record.promptHead || '',
          promptHead: record.promptHead || '',
          model: record.model || '',
          modelKind: record.modelKind || '',
          checkpoint: record.checkpoint || '',
          seed: record.seed,
          seedRandom: Boolean(record.seedRandom),
          size: record.size || '',
          frames: record.frames || null,
          seconds: record.seconds || null,
          bytes: bytes.length,
          params: record.params || null,
          createdAt: createdAt || savedAt,
          startedAt: createdAt || savedAt,
          completedAt,
          savedAt,
          elapsedMs,
          elapsedS,
        }).catch(() => undefined)
      }
    }
    services.telemetry.diag(`saved ${id} -> ${fileName}`)
    return { path: target, bytes: bytes.length }
  }

  async function runLongFilm(shots, stamp, base, lang, dynamic, runToken) {
    const clips = []
    let previous = ''
    const en = /^en/i.test(String(lang || ''))
    const runStartedAt = longFilm.startedAt || Date.now()
    const historyId = services.history ? services.history.newHistoryId('long') : ('long_' + runStartedAt.toString(36))
    const session = ctx.engine && ctx.engine.session ? ctx.engine.session : {}
    const totalFrames = shots.reduce((sum, shot) => sum + (Number(shot && shot.frames) || 0), 0)
    const totalSeconds = shots.reduce((sum, shot) => sum + (Number(shot && shot.seconds) || 0), 0) || (totalFrames > 0 ? totalFrames / 24 : 0)
    const firstSize = String((shots[0] && shots[0].size) || '')
    const ideaText = dynamic && dynamic.idea ? String(dynamic.idea) : ''
    let longHistoryFinalized = false
    const recordLongHistory = (status, extra = {}) => {
      if (!services.history || longHistoryFinalized) return
      longHistoryFinalized = true
      const finishedAt = extra.completedAt || Date.now()
      const elapsedMs = Math.max(0, finishedAt - runStartedAt)
      const elapsedS = roundSeconds(elapsedMs)
      longFilm.elapsedS = elapsedS
      const promptList = (longFilm.prompts || []).filter((text) => String(text || '').trim())
      const combinedPrompt = ideaText
        ? (promptList.length ? `${ideaText}\n\n${promptList.map((p, idx) => `[${idx + 1}] ${p}`).join('\n\n')}` : ideaText)
        : promptList.map((p, idx) => `[${idx + 1}] ${p}`).join('\n\n')
      services.history.recordHistory({
        id: historyId,
        kind: 'long-video',
        pageId: 'feature',
        mode: (dynamic && !dynamic.nativeSpec) ? 'auto' : 'manual',
        status,
        name: base,
        file: extra.file || '',
        path: extra.path || '',
        source: 'long-video',
        prompt: combinedPrompt,
        promptHead: normalizePromptHead(ideaText || promptList[0] || '', 160),
        model: session.versionName || '',
        modelKind: session.kind || '',
        checkpoint: session.checkpoint || '',
        size: firstSize,
        frames: totalFrames || null,
        seconds: totalSeconds > 0 ? Number(totalSeconds.toFixed(2)) : null,
        params: compactObject({
          clipCount: shots.length,
          completedClips: clips.length,
          clips: clips.map((clip) => clip.name),
          concatMode: extra.concatMode || '',
          dynamic: Boolean(dynamic && !dynamic.nativeSpec),
          audioMode: (shots[0] && shots[0].audio) || '',
        }),
        createdAt: runStartedAt,
        startedAt: runStartedAt,
        completedAt: finishedAt,
        savedAt: extra.file ? finishedAt : null,
        elapsedMs,
        elapsedS,
        error: extra.error || null,
      }).catch((err) => services.telemetry.diag(`long-film history write failed: ${String((err && err.message) || err)}`, 'warn'))
    }
    let segmentStillActive = false
    let segmentStillActiveJobId = ''
    const finishCancelled = () => {
      longFilm.running = false
      longFilm.finishedAt = Date.now()
      longFilm.cancelled = true
      longFilm.cancelRequested = false
      longFilm.cancelledWithActiveSegment = segmentStillActive
      longFilm.cancelUnconfirmedJobId = segmentStillActive ? (segmentStillActiveJobId || longFilm.currentJobId || '') : ''
      longFilm.error = ''
      longFilm.currentJobId = ''
      longFilm.stage = en ? 'Canceled' : '已取消'
      longFilm.elapsedS = roundSeconds(longFilm.finishedAt - runStartedAt)
      recordLongHistory('cancelled', { completedAt: longFilm.finishedAt, error: en ? 'Canceled' : '已取消' })
      services.telemetry.pushState(true)
    }
    const cancelSegmentJob = async (jobId) => {
      segmentStillActive = false
      segmentStillActiveJobId = ''
      if (!jobId) return
      try {
        if (services.engine.cancelVideoJob) await services.engine.cancelVideoJob(jobId)
      } catch (error) {
        services.telemetry.diag(`long-film cancel current job ${jobId}: ${String((error && error.message) || error)}`)
      }
      const rec = jobs.get(jobId)
      const st = rec && rec.snapshot && rec.snapshot.status
      segmentStillActive = Boolean(rec && st !== 'completed' && st !== 'failed' && st !== JOB_CANCELLED_STATUS)
      segmentStillActiveJobId = segmentStillActive ? jobId : ''
    }
    const cancellableSleep = (ms) => new Promise((resolve) => {
      const timer = setTimeout(() => {
        wakeRunCancel = null
        resolve()
      }, ms)
      wakeRunCancel = () => {
        clearTimeout(timer)
        wakeRunCancel = null
        resolve()
      }
    })
    try {
      const execMode = (dynamic && dynamic.execMode) || 'concat'
      if (execMode === 'windowed' || execMode === 'shots') {
        const nativeSpec = dynamic.nativeSpec || {}
        const targetPage = nativeSpec.page === 'ref' ? 'ref' : 'fl'
        longFilm.index = 0
        longFilm.total = execMode === 'shots' ? (nativeSpec.shots ? nativeSpec.shots.length : 1) : 1
        longFilm.stage = execMode === 'shots'
          ? (en ? 'Rendering storyboard' : '故事板渲染中')
          : (en ? 'Rendering windowed video' : '原生窗口化渲染中')
        longFilm.currentPrompt = execMode === 'shots'
          ? (nativeSpec.shots && nativeSpec.shots[0] ? nativeSpec.shots[0].prompt : '')
          : String(nativeSpec.prompt || '')
        services.telemetry.pushState(true)
        const payload = {
          source: 'long-video',
          page: targetPage,
          name: base,
          size: nativeSpec.size,
          seed: nativeSpec.seed || '-1',
          audio: nativeSpec.audio || 'generate',
          refs: Array.isArray(nativeSpec.refs) ? nativeSpec.refs : [],
          audios: Array.isArray(nativeSpec.audios) ? nativeSpec.audios : [],
        }
        if (execMode === 'windowed') {
          payload.frames = nativeSpec.frames
          payload.first = nativeSpec.first || ''
          payload.prompt = nativeSpec.prompt
          payload.windowFrames = nativeSpec.windowFrames
          payload.windowOverlap = nativeSpec.windowOverlap
          payload.windowBlend = nativeSpec.windowBlend
          payload.windowRope = nativeSpec.windowRope
        } else {
          payload.prompt = ''
          payload.shots = nativeSpec.shots
        }
        const record = await services.engine.submitJob(payload)
        if (runToken !== runSeq) return
        record.autoSaved = true
        longFilm.currentJobId = record.id
        services.telemetry.pushState(true)
        if (longFilm.cancelRequested) {
          await cancelSegmentJob(record.id)
          return finishCancelled()
        }
        let failures = 0
        for (;;) {
          if (longFilm.cancelRequested) {
            await cancelSegmentJob(record.id)
            return finishCancelled()
          }
          await cancellableSleep(1000)
          if (runToken !== runSeq) return
          if (longFilm.cancelRequested) {
            await cancelSegmentJob(record.id)
            return finishCancelled()
          }
          try {
            await services.engine.pollJob(record.id)
            failures = 0
          } catch (error) {
            if (runToken !== runSeq) return
            if (longFilm.cancelRequested) {
              await cancelSegmentJob(record.id)
              return finishCancelled()
            }
            failures += 1
            if (failures >= 20) throw new Error((en ? 'Engine connection lost: ' : '引擎连接中断：') + String((error && error.message) || error))
          }
          if (runToken !== runSeq) return
          const current = jobs.get(record.id)
          const currentStatus = current && current.snapshot && current.snapshot.status
          if (currentStatus === JOB_CANCELLED_STATUS) return finishCancelled()
          if (longFilm.cancelRequested && currentStatus !== 'completed') {
            await cancelSegmentJob(record.id)
            return finishCancelled()
          }
          if (!current) throw new Error(en ? 'The job was removed' : '任务已被移除')
          if (currentStatus === 'failed') {
            if (longFilm.cancelRequested) return finishCancelled()
            throw new Error(current.snapshot.error || (en ? 'Long video failed' : '长视频生成失败'))
          }
          if (currentStatus === 'completed') break
        }
        const current = jobs.get(record.id)
        let savedPath = current && current.savedTo
        if (!savedPath) {
          const saved = await saveJob(record.id, base)
          if (runToken !== runSeq) return
          savedPath = saved.path
        }
        if (longFilm.cancelRequested) return finishCancelled()
        longFilm.currentJobId = ''
        longFilm.running = false
        longFilm.cancelRequested = false
        longFilm.cancelledWithActiveSegment = false
        longFilm.cancelUnconfirmedJobId = ''
        longFilm.finishedAt = Date.now()
        longFilm.elapsedS = roundSeconds(Math.max(0, longFilm.finishedAt - runStartedAt))
        longFilm.output = savedPath
        longFilm.outputName = path.basename(savedPath)
        longFilm.mode = execMode
        longFilm.stage = en ? 'Completed' : '完成'
        recordLongHistory('completed', { file: path.basename(savedPath), path: savedPath, concatMode: execMode, completedAt: longFilm.finishedAt })
        services.telemetry.pushState(true)
        return
      }
      for (let i = 0; i < shots.length; i += 1) {
        const shot = shots[i]
        longFilm.index = i
        if (longFilm.cancelRequested) {
          return finishCancelled()
        }
        let first = String(shot.first || '')
        if (i === 0 && dynamic && dynamic.mode === 'text') first = ''
        if (i > 0) {
          longFilm.stage = en ? 'Extracting last frame of clip ' + i : '提取第 ' + i + ' 段尾帧'
          services.telemetry.pushState(true)
          const frame = await services.mediaFfmpeg.extractLastFrameFile(previous, lang)
          first = frame.path
          services.telemetry.diag(`long-film frame ${i} -> ${frame.name}`)
        }
        let prompt = String(shot.prompt || '')
        if (dynamic) {
          longFilm.stage = en ? 'Writing prompt for clip ' + (i + 1) : '写第 ' + (i + 1) + ' 段提示词'
          longFilm.currentPrompt = ''
          services.telemetry.pushState(true)
          const written = await services.llmBridge.writeLongVideoSegmentPrompt({
            dynamic, index: i, imageFile: first, language: lang,
          })
          prompt = written.prompt
          longFilm.prompts[i] = prompt
          longFilm.currentPrompt = prompt
          services.telemetry.diag(`long-film prompt ${i + 1}/${shots.length} chars=${prompt.length} images=${first ? 1 : 0} repairs=${written.retries}`)
          services.telemetry.pushState(true)
          if (longFilm.cancelRequested) {
            return finishCancelled()
          }
        } else {
          longFilm.prompts[i] = prompt
          longFilm.currentPrompt = prompt
        }
        const name = String(shot.name || '').trim() || `${base}-${String(i + 1).padStart(2, '0')}`
        longFilm.stage = en ? 'Generating clip ' + (i + 1) : '生成第 ' + (i + 1) + ' 段'
        services.telemetry.pushState(true)
        const record = await services.engine.submitJob({
          source: shot.source || ('longfilm-' + stamp + '-' + i),
          page: 'fl',
          name,
          prompt,
          first,
          last: String(shot.last || ''),
          size: shot.size,
          frames: shot.frames,
          seed: shot.seed,
          audio: shot.audio || 'generate',
          refs: [],
          audios: [],
        })
        // The runner saves and merges by itself; stop the background auto-saver
        // from racing it and producing duplicate files.
        record.autoSaved = true
        longFilm.currentJobId = record.id
        services.telemetry.pushState(true)
        services.telemetry.diag(`long-film submit ${i + 1}/${shots.length} ${record.id}`)
        if (longFilm.cancelRequested) {
          // Cancel arrived while submitJob's HTTP POST was still in flight.
          await cancelSegmentJob(record.id)
          return finishCancelled()
        }
        let failures = 0
        for (;;) {
          if (longFilm.cancelRequested) {
            await cancelSegmentJob(record.id)
            return finishCancelled()
          }
          await cancellableSleep(1000)
          if (longFilm.cancelRequested) {
            await cancelSegmentJob(record.id)
            return finishCancelled()
          }
          try {
            await services.engine.pollJob(record.id)
            failures = 0
          } catch (error) {
            if (longFilm.cancelRequested) {
              await cancelSegmentJob(record.id)
              return finishCancelled()
            }
            failures += 1
            if (failures >= 20) throw new Error((en ? 'Engine connection lost: ' : '引擎连接中断：') + String((error && error.message) || error))
          }
          const current = jobs.get(record.id)
          const currentStatus = current && current.snapshot && current.snapshot.status
          if (currentStatus === JOB_CANCELLED_STATUS) {
            return finishCancelled()
          }
          if (longFilm.cancelRequested && currentStatus !== 'completed') {
            await cancelSegmentJob(record.id)
            return finishCancelled()
          }
          if (!current) throw new Error(en ? 'The job was removed' : '任务已被移除')
          if (currentStatus === 'failed') {
            if (longFilm.cancelRequested) return finishCancelled()
            throw new Error(current.snapshot.error || (en ? 'Clip ' + (i + 1) + ' generation failed' : '第 ' + (i + 1) + ' 段生成失败'))
          }
          if (currentStatus === 'completed') break
        }
        longFilm.stage = en ? 'Saving clip ' + (i + 1) : '保存第 ' + (i + 1) + ' 段'
        services.telemetry.pushState(true)
        const current = jobs.get(record.id)
        let savedPath = current && current.savedTo
        if (!savedPath) {
          const saved = await saveJob(record.id, name)
          savedPath = saved.path
        }
        clips.push({ path: savedPath, name: path.basename(savedPath), shot: i + 1 })
        longFilm.clips = clips.slice()
        previous = savedPath
        longFilm.currentJobId = ''
        services.telemetry.pushState(true)
        services.telemetry.diag(`long-film saved ${i + 1}/${shots.length} ${path.basename(savedPath)}`)
        if (longFilm.cancelRequested) {
          return finishCancelled()
        }
      }
      if (longFilm.cancelRequested) return finishCancelled()
      longFilm.stage = en ? 'Merging long video' : '合并长视频'
      services.telemetry.pushState(true)
      const merged = await services.mediaFfmpeg.concatVideos(clips.map((clip) => clip.path), base, 'long-video', {
        historyId,
        promptHead: normalizePromptHead(ideaText || (longFilm.prompts && longFilm.prompts[0]) || '', 160),
        model: session.versionName || '',
        modelKind: session.kind || '',
        checkpoint: session.checkpoint || '',
        size: firstSize,
        frames: totalFrames || null,
        seconds: totalSeconds > 0 ? Number(totalSeconds.toFixed(2)) : null,
        startedAt: runStartedAt,
        clipCount: clips.length,
        clips: clips.map((clip) => clip.name),
      })
      const finishedAt = Date.now()
      longFilm.output = merged.path
      longFilm.outputName = merged.name
      longFilm.mode = merged.mode
      longFilm.stage = en ? 'Done' : '完成'
      longFilm.running = false
      longFilm.finishedAt = finishedAt
      longFilm.elapsedS = roundSeconds(finishedAt - runStartedAt)
      longFilm.currentJobId = ''
      longFilm.cancelRequested = false
      longFilm.cancelledWithActiveSegment = false
      longFilm.cancelUnconfirmedJobId = ''
      recordLongHistory('completed', {
        file: merged.name,
        path: merged.path,
        concatMode: merged.mode,
        completedAt: finishedAt,
      })
      services.telemetry.pushState(true)
      services.telemetry.pushLog((en ? '[Long video] Completed ' : '[长视频] 完成 ') + merged.name + ` (${longFilm.elapsedS}s)`)
      services.telemetry.diag(`long-film done ${merged.name} (${merged.mode}) ${longFilm.elapsedS}s`)
    } catch (error) {
      if (runToken !== undefined && runToken !== runSeq) return
      if (longFilm.cancelRequested) {
        finishCancelled()
        return
      }
      longFilm.running = false
      longFilm.finishedAt = Date.now()
      longFilm.elapsedS = roundSeconds(longFilm.finishedAt - runStartedAt)
      longFilm.currentJobId = ''
      longFilm.cancelRequested = false
      longFilm.cancelledWithActiveSegment = false
      longFilm.cancelUnconfirmedJobId = ''
      longFilm.error = String((error && error.message) || error)
      longFilm.stage = en ? 'Failed' : '失败'
      recordLongHistory('failed', { completedAt: longFilm.finishedAt, error: longFilm.error })
      services.telemetry.diag(`long-film failed: ${longFilm.error}`, 'error')
      services.telemetry.pushState(true)
    } finally {
      if (runToken === undefined || runToken === runSeq) wakeRunCancel = null
    }
  }

  async function cancelLongFilm() {
    if (!longFilm.running) {
      const retryId = longFilm.cancelledWithActiveSegment ? (longFilm.cancelUnconfirmedJobId || '') : ''
      if (!retryId) return Object.assign({}, longFilmSnapshot(), { alreadyStopped: true })
      // The long-film runner already stopped, but its current segment was never confirmed
      // cancelled upstream (e.g. DELETE failed). Retry cancelling that specific job now.
      let immediateCancel = false
      if (services.engine.cancelVideoJob) {
        try {
          const out = await services.engine.cancelVideoJob(retryId)
          immediateCancel = Boolean(out && out.cancelled)
        } catch (error) {
          services.telemetry.diag(`long-film retry cancel segment ${retryId} failed: ${String((error && error.message) || error)}`)
        }
      }
      const rec = jobs.get(retryId)
      const st = rec && rec.snapshot && rec.snapshot.status
      const stillActive = rec
        ? (st !== 'completed' && st !== 'failed' && st !== JOB_CANCELLED_STATUS)
        : !immediateCancel
      longFilm.cancelledWithActiveSegment = stillActive
      longFilm.cancelUnconfirmedJobId = stillActive ? retryId : ''
      services.telemetry.pushState(true)
      return Object.assign({}, longFilmSnapshot(), { segmentCancelRetried: true, immediateCancel })
    }
    longFilm.cancelRequested = true
    if (wakeRunCancel) {
      try { wakeRunCancel() } catch { /* already resolved */ }
    }
    const currentId = longFilm.currentJobId
    let immediateCancel = false
    if (currentId && services.engine.cancelVideoJob) {
      try {
        const out = await services.engine.cancelVideoJob(currentId)
        immediateCancel = Boolean(out && out.cancelled)
      } catch (error) {
        services.telemetry.diag(`long-film immediate cancel ${currentId} failed: ${String((error && error.message) || error)}`)
      }
    }
    services.telemetry.pushState(true)
    return Object.assign({}, longFilmSnapshot(), { immediateCancel })
  }

  async function startLongFilm(shots, title, lang, dynamic = null) {
    const en = /^en/i.test(String(lang || ''))
    // Synchronous guard inside the service so concurrent callers cannot double-start.
    if (longFilm.running) {
      throw Object.assign(new Error(en ? 'A long video job is already running' : '已经有一条长视频在跑'), { status: 409 })
    }
    const now = new Date()
    const pad = (value) => String(value).padStart(2, '0')
    const stamp = pad(now.getMonth() + 1) + pad(now.getDate()) + '-' + pad(now.getHours()) + pad(now.getMinutes())
    const base = services.engine.safeStem(String(title || '').replace(/\.mp4$/i, '').trim()).slice(0, 40)
      || (en ? `long-video-${stamp}` : `长视频-${stamp}`)
    Object.assign(longFilm, {
      running: true, stage: en ? 'Preparing' : '准备', index: 0, total: shots.length, currentJobId: '',
      error: '', output: '', outputName: '', clips: [], mode: '',
      execMode: (dynamic && dynamic.execMode) || 'concat', stamp: base,
      startedAt: Date.now(), finishedAt: 0, elapsedS: 0, cancelRequested: false, cancelled: false,
      cancelledWithActiveSegment: false, cancelUnconfirmedJobId: '',
      dynamic, prompts: shots.map((shot) => (dynamic && !dynamic.nativeSpec ? '' : String(shot.prompt || ''))),
      currentPrompt: '',
    })
    services.telemetry.pushState(true)
    const runToken = ++runSeq
    runLongFilm(shots, stamp, base, lang, dynamic, runToken).catch((error) => {
      if (runToken !== runSeq || longFilm.cancelled) return
      longFilm.running = false
      longFilm.finishedAt = Date.now()
      longFilm.cancelRequested = false
      longFilm.stage = en ? 'Failed' : '失败'
      longFilm.error = String((error && error.message) || error)
      services.telemetry.diag(`long-film crashed: ${longFilm.error}`, 'error')
      services.telemetry.pushState(true)
    })
    return longFilmSnapshot()
  }

  async function listOutputs() {
    try {
      const dir = services.engine.videoOutputDir()
      if (!dir) return []
      const rows = []
      const names = await fsp.readdir(dir)
      for (const entry of names) {
        if (!entry.toLowerCase().endsWith('.mp4')) continue
        const full = path.join(dir, entry)
        try {
          const info = await fsp.stat(full)
          if (!info.isFile()) continue
          rows.push({ name: entry, path: full, bytes: info.size, at: info.mtimeMs })
        } catch { /* file vanished */ }
      }
      rows.sort((a, b) => b.at - a.at)
      return rows
    } catch {
      return []
    }
  }

  // `/state` feeds the upscale source list, which needs frame counts for its time
  // estimate; probes are cached by mtime so this stays cheap after the first call.
  async function listOutputsWithProbe() {
    const rows = await listOutputs()
    const index = await services.engine.readIndex()
    return Promise.all(rows.map(async (row) => Object.assign({}, row, {
      probe: await services.mediaFfmpeg.probeClip(row.path),
      meta: index[row.name] || null,
    })))
  }



  // One page at a time: probing is the expensive part, so only the visible slice
  // is touched.
  async function listOutputsPage(page, size) {
    const rows = await listOutputs()
    const index = await services.engine.readIndex()
    const total = rows.length
    const pages = Math.max(1, Math.ceil(total / size))
    const current = Math.min(Math.max(1, page), pages)
    const slice = rows.slice((current - 1) * size, current * size)
    const outputs = await Promise.all(slice.map(async (row) => Object.assign({}, row, {
      probe: await services.mediaFfmpeg.probeClip(row.path),
      meta: index[row.name] || null,
    })))
    return { outputs, total, page: current, pages, size, dir: services.engine.videoOutputDir() }
  }

  return {
    longFilm,
    longFilmSnapshot,
    saveJob,
    runLongFilm,
    startLongFilm,
    cancelLongFilm,
    listOutputs,
    listOutputsWithProbe,
    listOutputsPage,
  }
}
