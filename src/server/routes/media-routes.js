// HTTP routes for media uploads, library listing/deletion, ffmpeg tools, frame extraction, concat, and Range streaming.
import { spawn } from 'node:child_process'
import { createReadStream, existsSync, promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { streamFileWithRange } from '../media-ffmpeg.js'
import { isMediaToolAvailable } from '../ffmpeg-path.js'
import { isTerminalJobStatus, JOB_CANCEL_MESSAGES } from '../job-cancel.js'

export function createRoutes(ctx) {
  const { runOnce, state, jobs, engineBase, sendJson, readJsonBody, services } = ctx
  const { pushState, diag } = services.telemetry
  const { pollJob, safeStem, cleanStem, uniqueFile, videoOutputDir, imageOutputDir, listImagesPage, writeIndexEntry } = services.engine
  const { saveJob, listOutputsPage } = services.longfilm
  const { probeCache, realFrameCache, extractLastFrameFile, concatVideos, probeRealFrames, probeAudio, probeClip, videoThumbnail } = services.mediaFfmpeg

  return async function route(req, res, host, url, sub, method) {
    if (sub === '/upload' && method === 'POST') {
      const raw = path.basename(url.searchParams.get('name') || `paste-${Date.now()}.png`)
      const ext = path.extname(raw).toLowerCase()
      // Reference videos are a first-class input for Ref2VA, so the uploader takes
      // clips too; keyframes stay image-only and are checked at submit time.
      const isVideo = ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v', '.wmv', '.flv', '.ts'].includes(ext)
      const isAudio = ['.wav', '.mp3', '.flac', '.ogg', '.m4a'].includes(ext)
      if (!isVideo && !isAudio && !['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
        return sendJson(res, 400, { error: '只支持 图片 / mp4 / mov / webm / wav / mp3 / flac / ogg / m4a' })
      }
      const chunks = []
      let total = 0
      const limit = isVideo ? 512 * 1024 * 1024 : 64 * 1024 * 1024
      for await (const chunk of req) {
        total += chunk.length
        if (total > limit) {
          return sendJson(res, 413, { error: (isVideo ? '视频' : '图片') + '太大（上限 ' + Math.round(limit / 1024 / 1024) + ' MB）' })
        }
        chunks.push(chunk)
      }
      if (!total) return sendJson(res, 400, { error: '收到 0 字节' })
      await fsp.mkdir(state.INPUT_DIR, { recursive: true })
      const target = path.join(state.INPUT_DIR, `${Date.now()}-${raw.replace(/[^\w.\-]/g, '_')}`)
      await fsp.writeFile(target, Buffer.concat(chunks))
      diag(`upload ${raw} -> ${target} ${total}B`)
      // Send the probe back so the upscale list can show real facts for dropped
      // files, which are not part of the output folder listing.
      const probe = isVideo ? await probeClip(target) : (isAudio ? await probeAudio(target) : null)
      return sendJson(res, 200, { path: target, bytes: total, probe })
    }

    if (sub === '/clip-meta' && method === 'GET') {
      const target = url.searchParams.get('path') || ''
      if (!target || !existsSync(target)) return sendJson(res, 404, { error: '文件不存在' })
      const info = await probeClip(target)
      if (!info) return sendJson(res, 400, { error: '无法读取视频信息' })
      return sendJson(res, 200, info)
    }

    if (sub === '/job' && method === 'GET') {
      const id = url.searchParams.get('id')
      if (!id) return sendJson(res, 400, { error: 'missing id' })
      return sendJson(res, 200, await pollJob(id))
    }

    if (sub === '/save' && method === 'POST') {
      const body = await readJsonBody(req)
      if (!body.id) return sendJson(res, 400, { error: 'missing id' })
      return sendJson(res, 200, await saveJob(body.id, body.name))
    }

    // Stream the engine's temporary copy straight to the page: previewing does not
    // create a file in the output folder.
    if (sub === '/preview' && method === 'GET') {
      const id = url.searchParams.get('id')
      if (!id) return sendJson(res, 400, { error: 'missing id' })
      // Cache the engine copy once, then serve it with range support so the
      // player can seek instead of only playing straight through.
      const cacheDir = path.join(os.tmpdir(), 'studio-preview')
      const file = path.join(cacheDir, String(id).replace(/[^A-Za-z0-9._-]/g, '_') + '.mp4')
      if (!existsSync(file)) {
        const upstream = await fetch(`${engineBase()}/v1/videos/${encodeURIComponent(id)}/content`, {
          signal: AbortSignal.timeout(120000),
        })
        if (!upstream.ok || !upstream.body) {
          return sendJson(res, upstream.status === 404 ? 404 : 502, { error: '引擎没有返回这个视频' })
        }
        await fsp.mkdir(cacheDir, { recursive: true })
        await fsp.writeFile(file, Buffer.from(await upstream.arrayBuffer()))
      }
      await streamFileWithRange(req, res, file, 'video/mp4')
      return true
    }

    // Proxy Tela v0.6.1 live step preview PNG while a video job is in_progress.
    // Separate from GET /preview (completed MP4 playback).
    if (sub === '/preview-frame' && method === 'GET') {
      const id = url.searchParams.get('id')
      if (!id) return sendJson(res, 400, { error: 'missing id' })
      const controller = new AbortController()
      const timer = setTimeout(() => { try { controller.abort() } catch { /* noop */ } }, 10000)
      const abort = () => { try { controller.abort() } catch { /* noop */ } }
      res.on?.('close', abort)
      let upstream
      try {
        upstream = await fetch(`${engineBase()}/v1/videos/${encodeURIComponent(id)}/preview`, {
          signal: controller.signal,
        })
      } catch {
        clearTimeout(timer)
        res.off?.('close', abort)
        if (controller.signal.aborted && (res.destroyed || res.writableEnded)) return true
        return sendJson(res, 502, { error: '无法连接引擎获取实时预览帧' })
      }
      clearTimeout(timer)
      if (!upstream.ok || upstream.status === 204) {
        res.off?.('close', abort)
        const body = await upstream.json().catch(() => ({}))
        const msg = (body && body.error && (body.error.message || body.error)) || '当前暂无可用预览帧'
        const status = upstream.status === 204 ? 404 : (upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502)
        return sendJson(res, status, { error: String(msg), code: body?.error?.code || 'preview_unavailable' })
      }
      const headers = {
        'Content-Type': upstream.headers.get('content-type') || 'image/png',
        'Cache-Control': 'no-store',
      }
      for (const hName of ['x-tela-preview-step', 'x-tela-preview-steps', 'x-tela-preview-seq']) {
        const val = upstream.headers.get(hName)
        if (val !== null) headers[hName] = val
      }
      const buf = Buffer.from(await upstream.arrayBuffer())
      res.off?.('close', abort)
      if (res.destroyed || res.writableEnded) return true
      res.writeHead(200, headers)
      res.end(buf)
      return true
    }

    // Proxy Tela v0.6.1 per-job SSE stream: GET /v1/videos/{id}/events
    if (sub === '/job-events' && method === 'GET') {
      const id = url.searchParams.get('id')
      if (!id) return sendJson(res, 400, { error: 'missing id' })
      const controller = new AbortController()
      const abort = () => { try { controller.abort() } catch { /* already closed */ } }
      req.on?.('close', abort)
      res.on?.('close', abort)
      res.on?.('error', abort)
      let upstream
      try {
        upstream = await fetch(`${engineBase()}/v1/videos/${encodeURIComponent(id)}/events`, {
          signal: controller.signal,
          headers: { Accept: 'text/event-stream' },
        })
      } catch {
        req.off?.('close', abort)
        res.off?.('close', abort)
        res.off?.('error', abort)
        if (res.headersSent || res.destroyed || res.writableEnded || controller.signal.aborted) {
          try { if (!res.writableEnded) res.end() } catch { /* closed */ }
          return true
        }
        return sendJson(res, 502, { error: '无法连接引擎订阅任务进度' })
      }
      if (!upstream.ok || !upstream.body) {
        req.off?.('close', abort)
        res.off?.('close', abort)
        res.off?.('error', abort)
        if (res.destroyed || res.writableEnded) return true
        const body = await upstream.json().catch(() => ({}))
        const status = upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502
        return sendJson(res, status, { error: (body && body.error && body.error.message) || '任务不存在或不支持事件流' })
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      })
      const reader = upstream.body.getReader()
      let streamDone = false
      try {
        for (;;) {
          if (res.destroyed || res.writableEnded || controller.signal.aborted) break
          const { done, value } = await reader.read()
          if (done) { streamDone = true; break }
          if (res.destroyed || res.writableEnded || controller.signal.aborted) break
          if (value && value.length) {
            const ok = res.write(value)
            if (ok === false && res.once) {
              await new Promise((resolve) => {
                const onStop = () => resolve()
                res.once('drain', onStop)
                res.once('close', onStop)
                res.once('error', onStop)
              })
            }
          }
        }
      } catch {
        /* client disconnected or upstream aborted */
      } finally {
        if (!streamDone && typeof reader.cancel === 'function') {
          await reader.cancel().catch(() => {})
        }
        abort()
        req.off?.('close', abort)
        res.off?.('close', abort)
        res.off?.('error', abort)
        try { if (!res.writableEnded) res.end() } catch { /* closed */ }
      }
      return true
    }

    // Drop the engine-side temp file and forget a terminal job. Active jobs must be
    // cancelled first so /discard can never silently abandon an in-flight render.
    if (sub === '/discard' && method === 'POST') {
      const body = await readJsonBody(req)
      if (!body.id) return sendJson(res, 400, { error: 'missing id' })
      const record = jobs.get(body.id)
      const localStatus = record ? ((record.snapshot && record.snapshot.status) || 'queued') : null
      if (record && !isTerminalJobStatus(localStatus)) {
        return sendJson(res, 409, {
          error: JOB_CANCEL_MESSAGES.stillRunning,
          code: 'JOB_STILL_ACTIVE',
        })
      }
      let engineResult = null
      let engineCleaned = false
      try {
        const upstream = await fetch(`${engineBase()}/v1/videos/${encodeURIComponent(body.id)}`, {
          method: 'DELETE',
          signal: AbortSignal.timeout(15000),
        })
        engineResult = await upstream.json().catch(() => null)
        engineCleaned = upstream.ok || upstream.status === 404
        if (!engineCleaned) diag(`discard engine refused ${body.id}: HTTP ${upstream.status}`)
      } catch (error) {
        // Engine stopped or offline: terminal local rows must still be cleanable.
        diag(`discard engine call failed ${body.id}: ${String((error && error.message) || error)}`, 'warn')
      }
      jobs.delete(body.id)
      pushState(true)
      diag(`discarded ${body.id} engineCleaned=${engineCleaned}`)
      return sendJson(res, 200, { discarded: true, engineCleaned, engine: engineResult })
    }

    // Open the containing folder in Explorer, selecting the file when it is one.
    if (sub === '/reveal' && method === 'POST') {
      const body = await readJsonBody(req)
      const target = String(body.path || '')
      if (!target) return sendJson(res, 400, { error: 'missing path' })
      try {
        const info = await fsp.stat(target)
        const args = info.isDirectory() ? [target] : ['/select,', target]
        spawn('explorer.exe', args, { detached: true, stdio: 'ignore' }).unref()
        diag(`reveal ${target}`)
        return sendJson(res, 200, { ok: true })
      } catch (error) {
        // A draft can point at a file deleted outside the panel; opening its
        // folder is still useful instead of a dead "path not found" toast.
        try {
          const folder = path.dirname(target)
          const info = await fsp.stat(folder)
          if (info.isDirectory()) {
            spawn('explorer.exe', [folder], { detached: true, stdio: 'ignore' }).unref()
            diag(`reveal fallback ${folder} (missing ${target})`)
            return sendJson(res, 200, { ok: true, fallback: folder })
          }
        } catch { /* fall through */ }
        return sendJson(res, 404, { error: '路径不存在：' + target })
      }
    }

    // Let the page drop localStorage drafts that point at files deleted outside
    // the panel (old install folder, cleaned input dir, ...).
    if (sub === '/check-paths' && method === 'POST') {
      const body = await readJsonBody(req).catch(() => ({}))
      const paths = Array.isArray(body.paths) ? body.paths.slice(0, 500) : []
      const exists = {}
      for (const item of paths) {
        if (typeof item === 'string' && item) exists[item] = existsSync(item)
      }
      return sendJson(res, 200, { exists })
    }

    // Saved clips with duration and pixel size, for the library tab.
    if (sub === '/outputs' && method === 'GET') {
      const size = Math.max(1, Math.min(200, Number(url.searchParams.get('size')) || 50))
      const page = Number(url.searchParams.get('page')) || 1
      return sendJson(res, 200, await listOutputsPage(page, size))
    }

    if (sub === '/images' && method === 'GET') {
      const size = Math.max(1, Math.min(200, Number(url.searchParams.get('size')) || 48))
      const page = Number(url.searchParams.get('page')) || 1
      return sendJson(res, 200, await listImagesPage(page, size))
    }

    // Only files inside the output folder can be deleted this way.
    if (sub === '/delete-file' && method === 'POST') {
      const body = await readJsonBody(req)
      const target = path.resolve(String(body.path || ''))
      const root = path.resolve(state.OUTPUT_DIR)
      if (!target.startsWith(root + path.sep)) {
        return sendJson(res, 400, { error: '只能删除输出目录里的文件' })
      }
      try {
        await fsp.unlink(target)
        probeCache.delete(target)
        if (services.history) {
          await services.history.deleteIndexEntries([path.basename(target)]).catch(() => undefined)
        }
        diag(`deleted ${path.basename(target)}`)
        return sendJson(res, 200, { deleted: true })
      } catch (error) {
        return sendJson(res, 404, { error: '删不掉：' + String((error && error.message) || error) })
      }
    }

    if (sub === '/delete-files' && method === 'POST') {
      const body = await readJsonBody(req)
      const list = Array.isArray(body.paths) ? body.paths : []
      const root = path.resolve(state.OUTPUT_DIR) + path.sep
      const deleted = []
      const failed = []
      for (const raw of list) {
        const target = path.resolve(String(raw || ''))
        if (!target.startsWith(root)) {
          failed.push({ path: String(raw || ''), error: '不在输出目录里' })
          continue
        }
        try {
          await fsp.unlink(target)
          probeCache.delete(target)
          deleted.push(path.basename(target))
        } catch (error) {
          failed.push({ path: path.basename(target), error: String((error && error.message) || error) })
        }
      }
      if (deleted.length && services.history) {
        await services.history.deleteIndexEntries(deleted).catch(() => undefined)
      }
      diag(`deleted ${deleted.length} file(s)${failed.length ? ', ' + failed.length + ' failed' : ''}`)
      return sendJson(res, 200, { deleted, failed })
    }

    // Persistent generation history (completed / failed / cancelled across all workflows).
    if (sub === '/history' && method === 'GET') {
      const size = Math.max(1, Math.min(200, Number(url.searchParams.get('size')) || 50))
      const page = Number(url.searchParams.get('page')) || 1
      const kind = url.searchParams.get('kind') || 'all'
      const status = url.searchParams.get('status') || 'all'
      const q = url.searchParams.get('q') || ''
      return sendJson(res, 200, await services.history.listHistory({ page, size, kind, status, q }))
    }

    if (sub === '/history/item' && method === 'GET') {
      const id = url.searchParams.get('id') || ''
      if (!id) return sendJson(res, 400, { error: 'missing id' })
      const entry = await services.history.getHistoryEntry(id)
      if (!entry) return sendJson(res, 404, { error: '没有找到这条历史记录' })
      return sendJson(res, 200, { item: entry })
    }

    if (sub === '/history/delete' && method === 'POST') {
      const body = await readJsonBody(req).catch(() => ({}))
      const ids = Array.isArray(body.ids) ? body.ids : (body.id ? [body.id] : [])
      const removed = await services.history.deleteHistory(ids)
      return sendJson(res, 200, { removed })
    }

    if (sub === '/history/clear' && method === 'POST') {
      const body = await readJsonBody(req).catch(() => ({}))
      const removed = await services.history.clearHistory(body.kind || 'all')
      return sendJson(res, 200, { removed })
    }

    // Thumbnails and the zoom view read whatever image path the form holds.
    // Extension is the gate; the route still needs the page's session cookie.
    if (sub === '/image' && method === 'GET') {
      const target = url.searchParams.get('path') || ''
      const ext = path.extname(target).toLowerCase()
      if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
        return sendJson(res, 400, { error: '不是支持的图片格式' })
      }
      try {
        const info = await fsp.stat(target)
        if (!info.isFile()) throw new Error('not a file')
        const type = ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg')
        res.writeHead(200, {
          'Content-Type': type,
          'Content-Length': String(info.size),
          'Cache-Control': 'no-store',
        })
        createReadStream(target).pipe(res)
      } catch (error) {
        diag(`image miss path=${JSON.stringify(target)} ${String((error && error.message) || error)}`)
        sendJson(res, 404, { error: '读不到这个文件' })
      }
      return true
    }

    // Play back an uploaded reference clip. Byte ranges are not supported, which is
    // fine for short references and keeps the response a single seek-free stream.
    // Exact decoded frame count: what the engine will compare against.
    if (sub === '/frame-count' && method === 'GET') {
      const target = url.searchParams.get('path') || ''
      if (!target || !existsSync(target)) return sendJson(res, 404, { error: '文件不存在' })
      const frames = await probeRealFrames(target)
      if (!frames) return sendJson(res, 500, { error: '读不到帧数' })
      return sendJson(res, 200, { frames })
    }

    // Small ffmpeg toolbox: convert to 24 fps, trim a segment, or re-encode smaller.
    // Everything lands in the input folder; the panel then switches the guide clip.
    if (sub === '/video-tool' && method === 'POST') {
      const body = await readJsonBody(req)
      const source = String(body.path || '')
      const action = String(body.action || '')
      if (!source || !existsSync(source)) return sendJson(res, 400, { error: '找不到视频文件' })
      if (!isMediaToolAvailable(state.FFMPEG)) return sendJson(res, 400, { error: '没有找到 ffmpeg：' + state.FFMPEG })
      await fsp.mkdir(state.INPUT_DIR, { recursive: true })
      const stem = cleanStem(source)
      const args = []
      let suffix = ''
      if (action === 'fps') {
        const fps = Math.max(1, Math.min(60, Number(body.fps) || 24))
        suffix = '-' + fps + 'fps'
        args.push('-i', source, '-vf', 'fps=' + fps, '-c:v', 'libx264', '-crf', '18',
          '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k')
      } else if (action === 'trim') {
        const start = Math.max(0, Number(body.start) || 0)
        const end = Math.max(0, Number(body.end) || 0)
        if (!(end > start)) return sendJson(res, 400, { error: '结束时间必须大于开始时间' })
        suffix = '-trim-' + String(start).replace('.', '_') + '-' + String(end).replace('.', '_')
        args.push('-ss', String(start), '-to', String(end), '-i', source,
          '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k')
      } else if (action === 'transcode') {
        const crf = Math.max(0, Math.min(51, Number(body.crf) || 20))
        const height = Math.max(0, Math.min(4096, Number(body.height) || 0))
        suffix = '-crf' + crf + (height ? '-h' + height : '')
        if (height) args.push('-i', source, '-vf', 'scale=-2:' + height)
        else args.push('-i', source)
        args.push('-c:v', 'libx264', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k')
      } else if (action === 'frames') {
        // Viggle needs `17n+5` frames, and the guide must match exactly.
        // No arbitrary upper clamp: the old 345 cap silently produced a different
        // file than the panel asked for.
        const target = Math.max(5, Math.min(2000, Number(body.frames) || 0))
        if (!target) return sendJson(res, 400, { error: '帧数无效' })
        const keep = 5 + 17 * Math.floor((target - 5) / 17)
        if (keep !== target) return sendJson(res, 400, { error: '帧数必须是 17n+5，例如 ' + keep })
        suffix = '-f' + target
        // `-t` gets one extra frame of slack so rounding never cuts the last frame.
        args.push('-i', source, '-frames:v', String(target), '-t', String((target + 1) / 24),
          '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k')
      } else if (action === 'normalize') {
        // Anything the user drops gets turned into a plain H.264/AAC mp4, which is
        // what both the engine and the browser player handle best.
        suffix = '-mp4'
        args.push('-i', source, '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart')
      } else {
        return sendJson(res, 400, { error: '不认识的操作：' + action })
      }
      const target = await uniqueFile(state.INPUT_DIR, stem + suffix, '.mp4')
      const name = path.basename(target)
      try {
        await runOnce(state.FFMPEG, args.concat(['-y', target]), { timeout: 15 * 60 * 1000 })
        if (!existsSync(target)) throw new Error('没有生成文件')
        const probe = await probeClip(target)
        diag(`video-tool ${action} ${path.basename(source)} -> ${name}`)
        return sendJson(res, 200, { path: target, name, probe })
      } catch (error) {
        return sendJson(res, 500, { error: '处理失败：' + String((error && error.message) || error) })
      }
    }

    // Grab one frame out of a clip: the base image a user paints before handing it
    // to Viggle Remake as a reference. It is a work file, never a reference itself.
    if (sub === '/extract-frame' && method === 'POST') {
      const body = await readJsonBody(req)
      const source = String(body.path || '')
      if (!source || !existsSync(source)) return sendJson(res, 400, { error: '找不到视频文件' })
      if (!isMediaToolAvailable(state.FFMPEG)) return sendJson(res, 400, { error: '没有找到 ffmpeg：' + state.FFMPEG })
      const at = Math.max(0, Number(body.at) || 0)
      // Frame index is what `pins` needs; seconds is what ffmpeg needs. Keep both.
      const frame = Number.isFinite(Number(body.frame))
        ? Math.max(0, Math.round(Number(body.frame)))
        : Math.round(at * 24)
      const seekSeconds = Number.isFinite(Number(body.frame)) ? frame / 24 : at
      await fsp.mkdir(state.INPUT_DIR, { recursive: true })
      const stem = safeStem(path.basename(source, path.extname(source))) || 'clip'
      const target = await uniqueFile(state.INPUT_DIR, `base-f${frame}`, '.png')
      const name = path.basename(target)
      try {
        await runOnce(state.FFMPEG, [
          '-ss', String(seekSeconds), '-i', source, '-frames:v', '1', '-y', target,
        ], { timeout: 60000 })
        if (!existsSync(target)) throw new Error('没有生成图片')
        diag(`extract frame ${path.basename(source)} #${frame} -> ${name}`)
        return sendJson(res, 200, { path: target, name, at: seekSeconds, frame })
      } catch (error) {
        return sendJson(res, 500, { error: '抽帧失败：' + String((error && error.message) || error) })
      }
    }

    // Continue from the previous clip: grab the last frame as a PNG that can be
    // fed back as the next clip's first frame (or reference image).
    if (sub === '/extract-last-frame' && method === 'POST') {
      const body = await readJsonBody(req)
      try {
        const out = await extractLastFrameFile(String(body.path || ''), body.lang)
        diag(`extract last frame ${path.basename(String(body.path || ''))} -> ${out.name}`)
        return sendJson(res, 200, out)
      } catch (error) {
        return sendJson(res, 500, { error: '提取尾帧失败：' + String((error && error.message) || error) })
      }
    }

    // Merge library clips in the order the user chose.
    if (sub === '/concat' && method === 'POST') {
      const body = await readJsonBody(req)
      const wanted = Array.isArray(body.paths) ? body.paths : []
      if (wanted.length < 2) return sendJson(res, 400, { error: '至少选择 2 个视频才能合并' })
      const root = path.resolve(state.OUTPUT_DIR)
      const files = []
      for (const item of wanted) {
        const abs = path.resolve(String(item || ''))
        if (!abs.toLowerCase().startsWith(root.toLowerCase() + path.sep)) {
          return sendJson(res, 400, { error: '只能合并视频库里的视频' })
        }
        if (existsSync(abs)) files.push(abs)
      }
      if (files.length < 2) return sendJson(res, 400, { error: '至少需要 2 个存在的视频' })
      const now = new Date()
      const pad = (value) => String(value).padStart(2, '0')
      const stamp = pad(now.getMonth() + 1) + pad(now.getDate()) + '-' + pad(now.getHours()) + pad(now.getMinutes())
      try {
        const requested = safeStem(String(body.name || '').replace(/\.mp4$/i, '').trim()).slice(0, 40)
        const out = await concatVideos(files, requested || `长视频-${stamp}`, 'long-video')
        return sendJson(res, 200, out)
      } catch (error) {
        return sendJson(res, 500, { error: String((error && error.message) || error) })
      }
    }

    // A restored draft only stores the audio path, so the panel asks for its
    // duration once instead of probing on every render.
    if (sub === '/audio-meta' && method === 'GET') {
      const target = url.searchParams.get('path') || ''
      if (!target || !existsSync(target)) return sendJson(res, 404, { error: '音频不存在' })
      return sendJson(res, 200, (await probeAudio(target)) || { duration: 0 })
    }

    // Cached poster frame for the video library rows.
    if (sub === '/video-thumb' && method === 'GET') {
      const target = url.searchParams.get('path') || ''
      const ext = path.extname(target).toLowerCase()
      if (!['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v'].includes(ext)) {
        return sendJson(res, 400, { error: '不是支持的视频格式' })
      }
      const thumb = await videoThumbnail(target)
      if (!thumb) return sendJson(res, 404, { error: '无法生成预览图' })
      try {
        const info = await fsp.stat(thumb)
        res.writeHead(200, {
          'Content-Type': 'image/jpeg',
          'Content-Length': String(info.size),
          'Cache-Control': 'no-store',
        })
        createReadStream(thumb).pipe(res)
      } catch (error) {
        diag(`video thumb miss path=${JSON.stringify(target)} ${String((error && error.message) || error)}`)
        sendJson(res, 404, { error: '读不到预览图' })
      }
      return true
    }

    if (sub === '/clip' && method === 'GET') {
      const target = url.searchParams.get('path') || ''
      const ext = path.extname(target).toLowerCase()
      const AUDIO_TYPES = {
        '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.flac': 'audio/flac',
        '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
      }
      if (!['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v'].includes(ext) && !AUDIO_TYPES[ext]) {
        return sendJson(res, 400, { error: '不是支持的视频或音频格式' })
      }
      try {
        const info = await fsp.stat(target)
        if (!info.isFile()) throw new Error('not a file')
        await streamFileWithRange(req, res, target,
          AUDIO_TYPES[ext] || (ext === '.webm' ? 'video/webm' : 'video/mp4'))
      } catch (error) {
        diag(`clip miss path=${JSON.stringify(target)} ${String((error && error.message) || error)}`)
        sendJson(res, 404, { error: '读不到这个文件' })
      }
      return true
    }


    return false
  }
}
