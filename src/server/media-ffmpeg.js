// Media probing (ffprobe/ffmpeg), frame extraction, lossless/re-encoded concatenation,
// Ref2VA reference-tag mapping, and HTTP Range video/image streaming.
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isMediaToolAvailable } from './ffmpeg-path.js'

export const TELA_VIDEO_RE = /\.(mp4|mov|webm|mkv|avi|m4v|wmv|flv|ts)$/i
export const TELA_AUDIO_RE = /\.(wav|mp3|flac|ogg|m4a)$/i

export function normaliseMediaItems(items) {
  return (Array.isArray(items) ? items : []).map((item, index) => {
    if (typeof item === 'string') {
      return { path: item, slot: '', slotIndex: index + 1 }
    }
    const raw = item && typeof item === 'object' ? item : {}
    return {
      path: String(raw.path || ''),
      slot: String(raw.slot || ''),
      slotIndex: Number.isInteger(Number(raw.slotIndex)) && Number(raw.slotIndex) > 0
        ? Number(raw.slotIndex) : index + 1,
    }
  }).filter((item) => item.path)
}

// Tela numbers references per media type in input order. A video soundtrack
// consumes an <Audio N> label and standalone audio refs continue after it.
// Keep this map in one place so the prompt writer, UI and job validation agree.

export function resolveReferenceAudioMode(choice, refMap) {
  const selected = String(choice || 'generate').trim().toLowerCase()
  if (selected === 'auto') return refMap.autoAudioMode
  if (selected.startsWith('forced:')) {
    const standaloneCount = (refMap && refMap.counts && Number(refMap.counts.audios)) || 0
    if (refMap.forcedAllowed || standaloneCount === 1) return selected
    throw new Error('不能沿用参考视频原声：' + (refMap.forcedReason || '请提供单条音频参考或带原声的单个参考视频'))
  }
  if (selected === 'forced') {
    if (!refMap.forcedAllowed) {
      throw new Error('不能沿用参考视频原声：' + (refMap.forcedReason || '当前参考素材不满足条件'))
    }
    return 'forced'
  }
  if (selected === 'none') return 'none'
  if (selected === 'generate') return 'generate'
  return 'generate'
}

export function referenceMapPromptText(refMap, audioMode) {
  const lines = []
  for (const item of refMap.items) {
    const slot = item.slot
      ? (item.kind === 'audio' ? '音频槽 ' : '输入槽 ')
        + (item.slotIndex || item.slot) + '（' + item.slot + '）'
      : '参考项 ' + (item.slotIndex || '?')
    const kind = item.kind === 'image' ? '图片'
      : (item.kind === 'video' ? '视频' : '额外添加的音频')
    let line = '- ' + slot + ' → ' + item.label + '（' + kind + '）'
    if (item.kind === 'video') {
      line += item.hasAudio === null ? '；音轨状态未知'
        : (item.hasAudio ? '；参考原声 ' + item.audioLabel : '；没有声音')
    }
    lines.push(line)
  }
  const isForcedAudio = audioMode === 'forced' || String(audioMode || '').startsWith('forced:')
  if (refMap.forcedAllowed && isForcedAudio) {
    const audioTrack = refMap.audioTracks.find((track) => track.kind === 'video')
    if (audioTrack) {
      lines.push('- 原声复用：' + audioTrack.sourceLabel + ' 的参考原声 ' + audioTrack.label
        + ' 是当前参考视频自带的声音')
    }
  }
  lines.push('')
  lines.push('提示词规则：')
  lines.push('- 只能使用上面的规范标签；不要把“参考视频5”“输入槽5”“方框5”写进最终提示词。')
  lines.push('- 用户说“方框5”“输入槽5”“参考视频5”时，先按参考槽 5 查看清单；说“参考音频2”时先按音频槽 2 查找。若该槽为空或类型不符，再按该类型的序号理解；最终必须转换成对应的 <Picture N>/<Video N>/<Audio N>。')
  lines.push('- 用户说“用参考视频N的音频”时，使用清单中该视频的参考原声标签，不要臆造额外音频标签。')
  lines.push('- 用户说“额外音频”“下面音频”时，只能使用清单中标注为“额外添加的音频”的标签，不能改用视频的参考原声标签。')
  lines.push('- 参考视频自带的声音已经占用引用标签；下面额外音频从后续编号开始，不要把下面第一个额外音频默认写成 <Audio 1>。')
  lines.push('- 参考视频的原声是独立编号的音频标签，不能假设 <Video N> 与 <Audio N> 编号相同。')
  if (isForcedAudio) {
    lines.push('- 当前音频模式是 forced（沿用原声）：不要写 (S1) 或 <d> 新对白标签；把对应 <Audio N> 标为原声复用/fully_copy，并让嘴型与保留的原声同步。')
  } else if (audioMode === 'generate') {
    lines.push('- 当前音频模式是 generate（生成音频）：新对白使用 (S1) 和 <d> 标签；如果引用了音频标签，明确它是音色参考还是原始音轨。')
  } else {
    lines.push('- 当前输出无音频：不要要求保留或生成声音。')
  }
  return lines.join('\n')
}

export function validatePromptReferenceTags(text, refMap, audioMode) {
  const issues = []
  const labelTypes = {
    Picture: refMap.counts.images,
    Video: refMap.counts.videos,
    Audio: refMap.counts.audios,
  }
  const tagRe = /<(Picture|Video|Audio)\s+(\d+)>/gi
  let match
  while ((match = tagRe.exec(String(text || '')))) {
    const type = match[1][0].toUpperCase() + match[1].slice(1).toLowerCase()
    const number = Number(match[2])
    const max = labelTypes[type]
    if (!max || number < 1 || number > max) {
      issues.push('提示词引用了不存在的标签 ' + match[0])
    }
  }
  const promptText = String(text || '')
  if (/(?:参考(?:视频|音频|图)|输入槽|音频槽|额外音频|方框|槽)\s*\d+/.test(promptText)
    || /(?:下方|下面)\s*(?:的\s*)?第(?:一|1)个?\s*(?:额外(?:添加的)?\s*)?(?:独立\s*)?音频/.test(promptText)
    || /第(?:一|1)个?\s*(?:额外(?:添加的)?|独立)\s*音频/.test(promptText)) {
    issues.push('提示词里仍有“参考视频N / 槽N / 下面第一个音频”这类界面说法，Tela 只识别引用标签')
  }
  const isForcedAudio = audioMode === 'forced' || String(audioMode || '').startsWith('forced:')
  if (isForcedAudio && !String(audioMode || '').includes(':') && (/\((S\d+)\)/.test(String(text || '')) || /<\s*d\s*>/i.test(String(text || '')))) {
    issues.push('当前为沿用原声模式，但提示词里出现了 (S1) 或 <d> 新对白标签')
  }
  return [...new Set(issues)]
}

// Serve a file with HTTP range support; without 206 responses the browser can
// create a video but cannot seek in it.
export async function streamFileWithRange(req, res, file, contentType) {
  const info = await fsp.stat(file)
  const total = info.size
  const header = String(req.headers.range || '')
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match || (match[1] === '' && match[2] === '')) {
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': String(total),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    })
    createReadStream(file).pipe(res)
    return
  }
  let start = match[1] === '' ? total - Number(match[2]) : Number(match[1])
  let end = match[1] === '' || match[2] === '' ? total - 1 : Number(match[2])
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0) start = 0
  if (end >= total) end = total - 1
  if (start > end) {
    res.writeHead(416, { 'Content-Range': 'bytes */' + total })
    res.end()
    return
  }
  res.writeHead(206, {
    'Content-Type': contentType,
    'Content-Length': String(end - start + 1),
    'Content-Range': 'bytes ' + start + '-' + end + '/' + total,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  })
  createReadStream(file, { start, end }).pipe(res)
}

export function createMediaFfmpeg({
  runOnce,
  getFfmpeg,
  getFfprobe,
  getInputDir,
  diag,
  cleanStem,
  uniqueFile,
  uniqueOutput,
  writeIndexEntry,
}) {
  // Grab the last frame of a clip (same trick tela-studio uses: the first frame
  // of the final 0.12 s) so it can be fed back as the next clip's first frame.
  async function extractLastFrameFile(source, lang) {
    if (!source || !existsSync(source)) throw new Error('找不到视频文件')
    if (!isMediaToolAvailable(getFfmpeg())) throw new Error('没有找到 ffmpeg：' + getFfmpeg())
    await fsp.mkdir(getInputDir(), { recursive: true })
    const now = new Date()
    const pad = (value) => String(value).padStart(2, '0')
    const stamp = pad(now.getMonth() + 1) + pad(now.getDate()) + '-' + pad(now.getHours()) + pad(now.getMinutes())
    const stem = cleanStem(source).slice(0, 18)
    const prefix = /^en/i.test(String(lang || '')) ? 'last-frame' : '尾帧'
    const target = await uniqueFile(getInputDir(), `${prefix}-${stamp}-${stem}`, '.png')
    try {
      // `-sseof -0.12` selects the first frame inside the last 0.12 s, which at
      // 24 fps is usually one or two frames BEFORE the true last frame; chaining
      // from that frame makes the join jump backwards and stutter. Seek a short
      // tail and reverse it so the first output frame really is the final frame.
      try {
        await runOnce(getFfmpeg(), [
          '-y', '-sseof', '-0.5', '-i', source, '-vf', 'reverse', '-frames:v', '1', target,
        ], { timeout: 60000 })
      } catch {
        // Very short clips may reject the -0.5 s tail seek; fall back to the old
        // method rather than failing the whole long-video run.
        await runOnce(getFfmpeg(), [
          '-y', '-sseof', '-0.12', '-i', source, '-frames:v', '1', target,
        ], { timeout: 60000 })
      }
      if (!existsSync(target)) throw new Error('没有生成图片')
      return { path: target, name: path.basename(target) }
    } catch (error) {
      try { await fsp.rm(target, { force: true }) } catch { /* ignore */ }
      throw error
    }
  }

  // Merge clips in the order given. Stream copy first; if codecs/resolutions/audio
  // differ, fall back to a regular H.264/AAC encode.
  async function concatVideos(files, stem, source, meta = null) {
    if (!isMediaToolAvailable(getFfmpeg())) throw new Error('没有找到 ffmpeg：' + getFfmpeg())
    if (!Array.isArray(files) || files.length < 2) throw new Error('至少需要 2 个视频')
    const target = await uniqueOutput(stem)
    const listFile = path.join(os.tmpdir(), `studio_concat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.txt`)
    const lines = files.map((file) => `file '${String(file).replace(/'/g, "'\\''")}'`)
    const extra = meta && typeof meta === 'object' ? meta : {}
    try {
      await fsp.writeFile(listFile, lines.join('\n') + '\n', 'utf8')
      let mode = 'copy'
      try {
        await runOnce(getFfmpeg(), [
          '-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', target,
        ], { timeout: 10 * 60 * 1000 })
        if (!existsSync(target)) throw new Error('没有生成文件')
      } catch {
        mode = 'reencode'
        try { await fsp.rm(target, { force: true }) } catch { /* ignore */ }
        await runOnce(getFfmpeg(), [
          '-y', '-f', 'concat', '-safe', '0', '-i', listFile,
          '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-c:a', 'aac', target,
        ], { timeout: 20 * 60 * 1000 })
        if (!existsSync(target)) throw new Error('没有生成文件')
      }
      const savedAt = Date.now()
      const entry = {
        file: path.basename(target),
        kind: source === 'long-video' ? 'long-video' : 'video',
        job: '',
        name: stem,
        source: source || '',
        promptHead: extra.promptHead || '',
        size: extra.size || '',
        frames: extra.frames ?? null,
        seconds: extra.seconds ?? null,
        seed: extra.seed ?? null,
        concatMode: mode,
        clipCount: extra.clipCount || files.length,
        clips: Array.isArray(extra.clips) && extra.clips.length ? extra.clips : files.map((f) => path.basename(String(f))),
        savedAt,
      }
      if (extra.historyId) entry.historyId = extra.historyId
      if (extra.model) entry.model = extra.model
      if (extra.modelKind) entry.modelKind = extra.modelKind
      if (extra.checkpoint) entry.checkpoint = extra.checkpoint
      if (extra.startedAt) {
        entry.startedAt = extra.startedAt
        entry.completedAt = savedAt
        entry.elapsedMs = Math.max(0, savedAt - extra.startedAt)
        entry.elapsedS = Number((entry.elapsedMs / 1000).toFixed(1))
      } else {
        if (extra.completedAt) entry.completedAt = extra.completedAt
        if (Number.isFinite(Number(extra.elapsedMs))) entry.elapsedMs = extra.elapsedMs
        if (Number.isFinite(Number(extra.elapsedS))) entry.elapsedS = extra.elapsedS
      }
      diag(`concat ${files.length} clips (${mode}) -> ${path.basename(target)}`)
      await writeIndexEntry(entry).catch((error) => diag(`concat index write failed: ${String((error && error.message) || error)}`))
      return { path: target, name: path.basename(target), mode }
    } catch (error) {
      try { await fsp.rm(target, { force: true }) } catch { /* ignore */ }
      throw new Error('合并失败：' + String((error && error.message) || error))
    } finally {
      try { await fsp.rm(listFile, { force: true }) } catch { /* ignore */ }
    }
  }

  const probeCache = new Map()

  // Container metadata (`nb_frames`) can disagree with what the decoder actually
  // yields; Viggle counts decoded frames, so the panel must ask for the real count.
  const realFrameCache = new Map()
  async function probeRealFrames(file) {
    let stats = null
    try { stats = await fsp.stat(file) } catch { return null }
    const cached = realFrameCache.get(file)
    if (cached && cached.mtime === stats.mtimeMs) return cached.frames
    try {
      const { stdout } = await runOnce(getFfprobe(), [
        '-v', 'error', '-count_frames', '-select_streams', 'v:0',
        '-show_entries', 'stream=nb_read_frames', '-of', 'default=nw=1:nk=1', file,
      ], { timeout: 120000 })
      const frames = Number(String(stdout).trim()) || 0
      realFrameCache.set(file, { mtime: stats.mtimeMs, frames })
      return frames
    } catch {
      return null
    }
  }

  // Reference audio only needs its duration for the UI; there is no pixel data.
  async function probeAudio(file) {
    try {
      const { stdout } = await runOnce(getFfprobe(), [
        '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file,
      ], { timeout: 15000 })
      return { duration: Number(String(stdout).trim()) || 0 }
    } catch {
      return null
    }
  }

  // Duration and pixel size per saved clip, cached by mtime so polling stays cheap.
  async function probeClip(file) {
    let stats = null
    try { stats = await fsp.stat(file) } catch { return null }
    const cached = probeCache.get(file)
    if (cached && cached.mtime === stats.mtimeMs) return cached.info
    // A freshly written mp4 may still be missing its index (`moov atom not found`)
    // for a moment after the encoder exits, so retry briefly before giving up.
    try {
      let parsed = null
      let lastError = null
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          const { stdout } = await runOnce(getFfprobe(), [
            '-v', 'error',
            '-select_streams', 'v:0',
            '-show_entries', 'stream=width,height,nb_frames,avg_frame_rate',
            '-show_entries', 'format=duration',
            '-of', 'json', file,
          ], { timeout: 20000 })
          parsed = JSON.parse(stdout)
          lastError = null
          break
        } catch (error) {
          lastError = error
          if (error && (error.code === 'ENOENT' || error.code === 'EACCES')) break
          await new Promise((resolve) => setTimeout(resolve, 300))
        }
      }
      if (!parsed) throw lastError || new Error('probe failed')
      const stream = (parsed.streams && parsed.streams[0]) || {}
      let hasAudio = null
      try {
        const { stdout: audioOut } = await runOnce(getFfprobe(), [
          '-v', 'error', '-select_streams', 'a:0',
          '-show_entries', 'stream=index', '-of', 'csv=p=0', file,
        ], { timeout: 15000 })
        hasAudio = Boolean(String(audioOut || '').trim())
      } catch { /* a missing audio stream is a normal probe result */ }
      const info = {
        duration: Number((parsed.format && parsed.format.duration) || 0),
        width: stream.width || 0,
        height: stream.height || 0,
        hasAudio,
        // Frames drive the upscale time estimate; fall back to duration × fps.
        frames: Number(stream.nb_frames) || 0,
        fps: (() => {
          const [num, den] = String(stream.avg_frame_rate || '').split('/').map((part) => Number(part))
          return num && den ? num / den : 0
        })(),
      }
      probeCache.set(file, { mtime: stats.mtimeMs, info })
      return info
    } catch (error) {
      // Remember the failure for this mtime so a missing ffprobe does not cost
      // 5 retries on every state refresh for every clip.
      probeCache.set(file, { mtime: stats.mtimeMs, info: null })
      diag(`probe failed ${path.basename(file)}: ${String((error && error.message) || error)}`)
      return null
    }
  }

  async function buildReferenceMap(refsInput, audiosInput) {
    const refs = normaliseMediaItems(refsInput)
    const audios = normaliseMediaItems(audiosInput)
    let imageCount = 0
    let videoCount = 0
    let audioCount = 0
    const items = []
    const audioTracks = []
    for (const item of refs) {
      if (TELA_VIDEO_RE.test(item.path)) {
        videoCount += 1
        const probe = await probeClip(item.path)
        const hasAudio = probe && typeof probe.hasAudio === 'boolean' ? probe.hasAudio : null
        let audioLabel = ''
        if (hasAudio === true) {
          audioCount += 1
          audioLabel = '<Audio ' + audioCount + '>'
        }
        item.kind = 'video'
        item.label = '<Video ' + videoCount + '>'
        item.hasAudio = hasAudio
        item.audioLabel = audioLabel
        if (audioLabel) {
          audioTracks.push({
            label: audioLabel, kind: 'video', slot: item.slot, slotIndex: item.slotIndex,
            path: item.path, sourceIndex: videoCount, sourceLabel: item.label,
          })
        }
      } else {
        imageCount += 1
        item.kind = 'image'
        item.label = '<Picture ' + imageCount + '>'
        item.hasAudio = false
        item.audioLabel = ''
      }
      items.push(item)
    }
    const videoItems = items.filter((item) => item.kind === 'video')
    for (const item of audios) {
      audioCount += 1
      item.kind = 'audio'
      item.label = '<Audio ' + audioCount + '>'
      item.hasAudio = true
      item.audioLabel = item.label
      audioTracks.push({
        label: item.label, kind: 'audio', slot: item.slot, slotIndex: item.slotIndex,
        path: item.path, sourceIndex: audioCount, sourceLabel: item.label,
      })
      items.push(item)
    }
    const videoHasAudioCount = videoItems.filter((item) => item.hasAudio === true).length
    const guideVideo = videoItems[0] || null
    let forcedAllowed = false
    let forcedReason = ''
    if (videoCount === 0) {
      forcedReason = '没有参考视频'
    } else if (videoCount > 1) {
      forcedReason = '有多个参考视频；Tela 会改用生成音频，不能沿用原声'
    } else if (guideVideo.hasAudio === null) {
      forcedReason = '无法检测参考视频有没有声音'
    } else if (guideVideo.hasAudio !== true) {
      forcedReason = '参考视频没有声音'
    } else if (audios.length > 0) {
      forcedReason = '同时添加了额外音频'
    } else {
      forcedAllowed = true
    }
    return {
      refs: items.filter((item) => item.kind !== 'audio'),
      audios: items.filter((item) => item.kind === 'audio'),
      items,
      audioTracks,
      counts: {
        images: imageCount, videos: videoCount, audios: audioCount,
        videoHasAudio: videoHasAudioCount, standaloneAudios: audios.length,
      },
      forcedAllowed,
      forcedReason,
      autoAudioMode: forcedAllowed ? 'forced' : 'generate',
    }
  }

  const thumbInflight = new Map()

  // Poster frame for the video library. Cache by path + mtime + size in the temp
  // folder and dedupe concurrent requests so one row never spawns ffmpeg twice.
  async function videoThumbnail(source) {
    if (!source || !existsSync(source)) return null
    if (!isMediaToolAvailable(getFfmpeg())) return null
    let stats = null
    try { stats = await fsp.stat(source) } catch { return null }
    const cacheDir = path.join(os.tmpdir(), 'studio-video-thumbs')
    const key = createHash('sha1')
      .update(path.resolve(source) + '|' + stats.mtimeMs + '|' + stats.size)
      .digest('hex').slice(0, 24)
    const target = path.join(cacheDir, key + '.jpg')
    if (existsSync(target)) return target
    const pending = thumbInflight.get(key)
    if (pending) return pending
    const job = (async () => {
      await fsp.mkdir(cacheDir, { recursive: true })
      const args = (extra) => [
        '-y', ...extra, '-i', source, '-frames:v', '1',
        '-vf', "scale='min(320,iw)':-2", '-q:v', '5', target,
      ]
      try {
        // Seek a little past a possible black fade-in frame; very short clips
        // reject the seek, so fall back to the very first frame.
        try {
          await runOnce(getFfmpeg(), args(['-ss', '0.4']), { timeout: 30000 })
          if (!existsSync(target)) throw new Error('thumbnail not created')
        } catch {
          await runOnce(getFfmpeg(), args([]), { timeout: 30000 })
          if (!existsSync(target)) throw new Error('thumbnail not created')
        }
        return target
      } catch (error) {
        try { await fsp.rm(target, { force: true }) } catch { /* ignore */ }
        diag(`video thumb failed ${path.basename(source)}: ${String((error && error.message) || error)}`)
        return null
      } finally {
        thumbInflight.delete(key)
      }
    })()
    thumbInflight.set(key, job)
    return job
  }

  // Sample three frames from a reference clip so the prompt model can see what the
  // video actually contains. Temporary PNGs are removed by the caller.
  async function extractFrames(file) {
    const frames = []
    try {
      let duration = 0
      try {
        const { stdout } = await runOnce(getFfprobe(), [
          '-v', 'error', '-show_entries', 'format=duration',
          '-of', 'default=nw=1:nk=1', file,
        ], { timeout: 15000 })
        duration = Number(String(stdout).trim()) || 0
      } catch { /* fall back to a single frame at 0 */ }
      // 10 / 50 / 90 %: covers opening, the main action, and the ending pose.
      const points = duration > 0.6 ? [duration * 0.1, duration * 0.5, duration * 0.9] : [0]
      for (const at of points) {
        const target = path.join(os.tmpdir(), `studio-frame-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`)
        try {
          await runOnce(getFfmpeg(), [
            '-y', '-ss', at.toFixed(2), '-i', file,
            '-frames:v', '1', '-vf', 'scale=512:-2', target,
          ], { timeout: 25000 })
          frames.push(target)
        } catch { /* skip this frame */ }
      }
    } catch {
      return []
    }
    return frames
  }

  return {
    probeCache,
    realFrameCache,
    extractLastFrameFile,
    concatVideos,
    probeRealFrames,
    probeAudio,
    probeClip,
    buildReferenceMap,
    extractFrames,
    videoThumbnail,
  }
}
