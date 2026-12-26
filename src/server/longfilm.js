// Long-film chained shot execution, completed job saving, and video library output listing.
import { promises as fsp } from 'node:fs'
import path from 'node:path'

export function createLongFilmService(ctx) {
  const { engineBase, jobs, services } = ctx

  // Long film = run the 首尾帧 shots in order, chaining each clip's last frame
  // into the next shot's first frame, then merge the saved clips.
  const longFilm = {
    running: false, stage: '', index: 0, total: 0, currentJobId: '', error: '',
    output: '', outputName: '', clips: [], mode: '', stamp: '',
    startedAt: 0, finishedAt: 0, cancelRequested: false, cancelled: false,
    dynamic: null, prompts: [], currentPrompt: '',
  }
  function longFilmSnapshot() {
    return {
      running: longFilm.running, stage: longFilm.stage, index: longFilm.index, total: longFilm.total,
      currentJobId: longFilm.currentJobId, error: longFilm.error, output: longFilm.output,
      outputName: longFilm.outputName, clips: longFilm.clips.slice(), mode: longFilm.mode,
      startedAt: longFilm.startedAt, finishedAt: longFilm.finishedAt,
      cancelRequested: longFilm.cancelRequested, cancelled: longFilm.cancelled,
      dynamic: Boolean(longFilm.dynamic), prompts: (longFilm.prompts || []).slice(),
      currentPrompt: longFilm.currentPrompt || '',
    }
  }

  async function saveJob(id, preferredName) {
    const record = jobs.get(id)
    const stem = services.engine.safeStem(preferredName || (record && record.name) || '')
    const base = stem || String(id).replace(/[^A-Za-z0-9._-]/g, '_')
    const target = await services.upscale.uniqueOutput(base)
    const res = await fetch(`${engineBase()}/v1/videos/${encodeURIComponent(id)}/content`, { signal: AbortSignal.timeout(120000) })
    if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`)
    const bytes = Buffer.from(await res.arrayBuffer())
    await fsp.writeFile(target, bytes)
    if (record) record.savedTo = target
    services.telemetry.pushState(true)
    await services.engine.writeIndexEntry({
      file: path.basename(target),
      job: id,
      name: stem || base,
      source: record ? record.source : '',
      promptHead: record ? record.promptHead : '',
      size: record ? record.size : '',
      frames: record ? record.frames : null,
      seconds: record ? record.seconds : null,
      seed: record ? record.seed : null,
      savedAt: Date.now(),
    }).catch((error) => services.telemetry.diag(`index write failed: ${String((error && error.message) || error)}`))
    services.telemetry.diag(`saved ${id} -> ${path.basename(target)}`)
    return { path: target, bytes: bytes.length }
  }

  async function runLongFilm(shots, stamp, base, lang, dynamic) {
    const clips = []
    let previous = ''
    const en = /^en/i.test(String(lang || ''))
    try {
      for (let i = 0; i < shots.length; i += 1) {
        const shot = shots[i]
        longFilm.index = i
        if (longFilm.cancelRequested) {
          longFilm.running = false
          longFilm.finishedAt = Date.now()
          longFilm.cancelled = true
          longFilm.stage = en ? 'Canceled' : '已取消'
          services.telemetry.pushState(true)
          return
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
            longFilm.running = false
            longFilm.finishedAt = Date.now()
            longFilm.cancelled = true
            longFilm.stage = en ? 'Canceled' : '已取消'
            services.telemetry.pushState(true)
            return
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
        let failures = 0
        for (;;) {
          await new Promise((resolve) => setTimeout(resolve, 1000))
          try {
            await services.engine.pollJob(record.id)
            failures = 0
          } catch (error) {
            failures += 1
            if (failures >= 20) throw new Error((en ? 'Engine connection lost: ' : '引擎连接中断：') + String((error && error.message) || error))
          }
          const current = jobs.get(record.id)
          if (!current) throw new Error(en ? 'The job was removed' : '任务已被移除')
          const jobStatus = current.snapshot && current.snapshot.status
          if (jobStatus === 'failed') throw new Error(current.snapshot.error || (en ? 'Clip ' + (i + 1) + ' generation failed' : '第 ' + (i + 1) + ' 段生成失败'))
          if (jobStatus === 'completed') break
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
          longFilm.running = false
          longFilm.finishedAt = Date.now()
          longFilm.cancelled = true
          longFilm.stage = en ? 'Canceled' : '已取消'
          services.telemetry.pushState(true)
          return
        }
      }
      longFilm.stage = en ? 'Merging long video' : '合并长视频'
      services.telemetry.pushState(true)
      const merged = await services.mediaFfmpeg.concatVideos(clips.map((clip) => clip.path), base, 'long-video')
      longFilm.output = merged.path
      longFilm.outputName = merged.name
      longFilm.mode = merged.mode
      longFilm.stage = en ? 'Done' : '完成'
      longFilm.running = false
      longFilm.finishedAt = Date.now()
      longFilm.currentJobId = ''
      services.telemetry.pushState(true)
      services.telemetry.pushLog((en ? '[Long video] Completed ' : '[长视频] 完成 ') + merged.name)
      services.telemetry.diag(`long-film done ${merged.name} (${merged.mode})`)
    } catch (error) {
      longFilm.running = false
      longFilm.finishedAt = Date.now()
      longFilm.currentJobId = ''
      longFilm.error = String((error && error.message) || error)
      longFilm.stage = en ? 'Failed' : '失败'
      services.telemetry.diag(`long-film failed: ${longFilm.error}`)
      services.telemetry.pushState(true)
    }
  }

  async function startLongFilm(shots, title, lang, dynamic = null) {
    const now = new Date()
    const en = /^en/i.test(String(lang || ''))
    const pad = (value) => String(value).padStart(2, '0')
    const stamp = pad(now.getMonth() + 1) + pad(now.getDate()) + '-' + pad(now.getHours()) + pad(now.getMinutes())
    const base = services.engine.safeStem(String(title || '').replace(/\.mp4$/i, '').trim()).slice(0, 40)
      || (en ? `long-video-${stamp}` : `长视频-${stamp}`)
    Object.assign(longFilm, {
      running: true, stage: en ? 'Preparing' : '准备', index: 0, total: shots.length, currentJobId: '',
      error: '', output: '', outputName: '', clips: [], mode: '', stamp: base,
      startedAt: Date.now(), finishedAt: 0, cancelRequested: false, cancelled: false,
      dynamic, prompts: shots.map((shot) => (dynamic ? '' : String(shot.prompt || ''))),
      currentPrompt: '',
    })
    services.telemetry.pushState(true)
    runLongFilm(shots, stamp, base, lang, dynamic).catch((error) => {
      longFilm.running = false
      longFilm.finishedAt = Date.now()
      longFilm.stage = en ? 'Failed' : '失败'
      longFilm.error = String((error && error.message) || error)
      services.telemetry.diag(`long-film crashed: ${longFilm.error}`)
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
    listOutputs,
    listOutputsWithProbe,
    listOutputsPage,
  }
}
