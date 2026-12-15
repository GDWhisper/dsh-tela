/**
 * dsh-tela — Host half.
 *
 * Owns exactly three things, because the engine already owns the rest:
 *   1. the `tela serve` process (weights stay warm between jobs),
 *   2. the keyframe job queue (tela serializes GPU work itself),
 *   3. the local output folder.
 *
 * Node builtins only. The panel talks to these routes under /api/tela-workbench.
 */
import { execFile, spawn } from 'node:child_process'
import { appendFile, createReadStream, createWriteStream, existsSync, promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const runOnce = promisify(execFile)

export const name = 'dsh-tela'

const TELA_EXE = process.env.TELA_WORKBENCH_EXE || ''
const MODEL_ROOT = process.env.TELA_WORKBENCH_MODELS || path.join(os.homedir(), '.tela', 'models')
const PRESET_FILE = process.env.TELA_WORKBENCH_PRESET || ''
const TEXT_ENCODER = process.env.TELA_WORKBENCH_TEXT_ENCODER || ''
let SPILL_DIR = process.env.TELA_WORKBENCH_SPILL || ''
let CACHE_DIR = process.env.TELA_WORKBENCH_CACHE || ''
let OUTPUT_DIR = process.env.TELA_WORKBENCH_OUTPUT || ''
let INPUT_DIR = process.env.TELA_WORKBENCH_INPUT || ''
const PORT = Number(process.env.TELA_WORKBENCH_PORT || 8765)
const BASE = `http://127.0.0.1:${PORT}`
const ROUTE = '/api/tela-workbench'
const LOG_LIMIT = 600
let DIAG_FILE = process.env.TELA_WORKBENCH_LOG || ''
const RELEASE_API = 'https://api.github.com/repos/sfumato-ai/tela/releases/latest'
let FFPROBE = process.env.TELA_FFPROBE || 'ffprobe.exe'
let FFMPEG = process.env.TELA_FFMPEG || 'ffmpeg.exe'
let INDEX_FILE = process.env.TELA_WORKBENCH_INDEX || ''
const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url))

// Resolved paths: user settings (profile config) override env, then discovery.
// `childEnv()` and the preset scanner read this instead of the raw constants.
const paths = { models: '', comfy: '', text: '' }


// Keep working files next to the chosen tela install (the same drive the user
// picked), falling back to the profile only when tela has not been located.
function applyProfileDirs() {
  const exe = detection.exe || TELA_EXE
  const installBase = exe ? path.dirname(path.dirname(exe)) : ''
  const dir = profileDir()
  const base = installBase || (dir ? path.join(dir, 'tela-workbench') : '')
  if (!base) return
  if (!process.env.TELA_WORKBENCH_CACHE) CACHE_DIR = path.join(base, 'cache')
  if (!process.env.TELA_WORKBENCH_SPILL) SPILL_DIR = path.join(CACHE_DIR, 'spill')
  if (!process.env.TELA_WORKBENCH_OUTPUT) OUTPUT_DIR = path.join(base, 'output')
  if (!process.env.TELA_WORKBENCH_INPUT) INPUT_DIR = path.join(base, 'input')
  if (!process.env.TELA_WORKBENCH_LOG) DIAG_FILE = path.join(base, 'tela-workbench.log')
  if (!process.env.TELA_WORKBENCH_INDEX) INDEX_FILE = path.join(base, 'library.json')
}
function firstExisting(candidates) {
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate
  }
  return ''
}


// Find an H3 text encoder inside model roots (ComfyUI keeps them in nested
// folders, which tela does not scan itself).
async function findTextEncoderFile() {
  const roots = [paths.models, paths.comfy].filter(Boolean)
  for (const root of roots) {
    const files = []
    await walkSafetensors(path.join(root, 'text_encoders'), files)
    for (const file of files) {
      const name = path.basename(file).toLowerCase()
      if (!/qwen3vl_32b/i.test(name)) continue
      if (/gemma|qwen3\.5|qwen35/i.test(name)) continue
      return file
    }
  }
  return ''
}
async function refreshPaths() {
  applyProfileDirs()
  try { await fsp.mkdir(path.dirname(DIAG_FILE), { recursive: true }) } catch { /* best effort */ }
  // Create the working folders up front: the first thing a fresh panel does is
  // "open output folder", and that must work before the first render.
  for (const dir of [OUTPUT_DIR, INPUT_DIR, SPILL_DIR, CACHE_DIR]) {
    if (!dir) continue
    try { await fsp.mkdir(dir, { recursive: true }) } catch { /* best effort */ }
  }
  const config = await readConfig()
  // Default model dir: next to the tela install so it stays on the same drive
  // the user picked (e.g. D:\Tela\model). ~/.tela/models is only the fallback
  // when tela itself has not been located yet.
  const installRoot = detection.exe ? path.dirname(path.dirname(detection.exe)) : ''
  const defaultModelDir = installRoot ? path.join(installRoot, 'model') : path.join(os.homedir(), '.tela', 'models')
  paths.models = detection.exe
    ? (config.modelsDir
      || (process.env.TELA_MODELS && existsSync(process.env.TELA_MODELS) ? process.env.TELA_MODELS : '')
      || firstExisting([
        installRoot ? path.join(installRoot, 'model') : '',
        installRoot ? path.join(installRoot, 'models') : '',
        path.join(os.homedir(), '.tela', 'models'),
        MODEL_ROOT,
      ])
      || defaultModelDir)
    : ''
  paths.comfy = config.comfyDir
    || (process.env.COMFYUI_MODELS && process.env.COMFYUI_MODELS !== 'none' ? process.env.COMFYUI_MODELS : '')
    || firstExisting([
      path.join(os.homedir(), 'ComfyUI', 'models'),
    ])
  paths.text = config.textEncoder
    || process.env.TELA_WORKBENCH_TEXT_ENCODER
    || (TEXT_ENCODER && existsSync(TEXT_ENCODER) ? TEXT_ENCODER : '')
    || await findTextEncoderFile().catch(() => '')
  // Fresh users should see the folders the warnings tell them to use.
  if (detection.exe && paths.models) {
    for (const sub of ['vae', 'text_encoders', 'upscale_models']) {
      try { await fsp.mkdir(path.join(paths.models, sub), { recursive: true }) } catch { /* best effort */ }
    }
  }
}

// The profile directory is not exported as an env var to the Host process; it is
// recovered from `profileContext.overlayPaths` at apply time. Everything below
// resolves lazily so ordering never matters.
let profileDirCache = ''
function profileDir() {
  return process.env.DSH_PROFILE_DIR || profileDirCache || ''
}

// Discovery order: the env var (tools and tests have it), then the profile whose
// overlay actually references this plugin, then the most recently written one.
// The Host process exports none of this, which is why a probe is not enough.
let profileDirProbe = null
async function ensureProfileDir() {
  if (process.env.DSH_PROFILE_DIR) return process.env.DSH_PROFILE_DIR
  if (profileDirCache) return profileDirCache
  if (profileDirProbe) return profileDirProbe
  profileDirProbe = (async () => {
    const root = path.join(os.homedir(), '.dsh', 'profiles')
    let entries = []
    try { entries = await fsp.readdir(root, { withFileTypes: true }) } catch { return '' }
    let fallback = ''
    let fallbackMtime = 0
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const patch = path.join(root, entry.name, 'cordis.patch.yml')
      let text = ''
      try { text = await fsp.readFile(patch, 'utf8') } catch { continue }
      const stats = await fsp.stat(patch).catch(() => null)
      const mtime = stats ? stats.mtimeMs : 0
      if (/tela-workbench/.test(text)) {
        profileDirCache = path.dirname(patch)
        diag(`profile dir from overlay: ${profileDirCache}`)
        return profileDirCache
      }
      if (mtime > fallbackMtime) { fallbackMtime = mtime; fallback = path.dirname(patch) }
    }
    profileDirCache = fallback
    if (fallback) diag(`profile dir fallback: ${fallback}`)
    return fallback
  })()
  return profileDirProbe
}
function configPath() {
  const dir = profileDir()
  return dir ? path.join(dir, 'tela-workbench.json') : ''
}
// User presets live next to the plugin config so a plugin update never touches
// them. Anything dropped here shows up in the picker on the next load.
function userPresetsDir() {
  const dir = profileDir()
  return dir ? path.join(dir, 'tela-presets') : ''
}

const engine = {
  child: null, status: 'stopped', startedAt: 0, readyAt: 0, log: [], error: null,
  // `parked` means the process is alive but its VRAM was returned to the system
  // through POST /free; the next render restores it in under a second.
  parked: false,
  // `adopted` means the process was found already running (left by a previous
  // DSH) instead of spawned here, so it has no child handle.
  adopted: false,
  // What the running process was actually started with.
  session: { preset: '', checkpoint: '', pipeline: 'unknown', startedAt: 0, served: '' },
}

// Idle policy: heartbeats do not count as activity, jobs always win.
const IDLE_FREE_MIN = Number(process.env.TELA_WORKBENCH_IDLE_FREE_MIN ?? 10)
const IDLE_STOP_MIN = Number(process.env.TELA_WORKBENCH_IDLE_STOP_MIN ?? 60)
let lastAction = Date.now()

// --- live state stream -----------------------------------------------------
// The panel subscribes once and receives pushes; it never polls. Frames carry
// only what changes often (engine status + job progress); the heavier lists still
// come from /state when something actually happens.
const sseClients = new Set()
let lastPushed = ''

// Machine telemetry for the strip at the top of the panel. nvidia-smi is a
// process spawn, so it is throttled and only sampled while someone is watching.
let sysCache = { at: 0, value: null }

async function sampleSystem() {
  if (Date.now() - sysCache.at < 3000 && sysCache.value) return sysCache.value
  const value = {
    ramTotalMB: Math.round(os.totalmem() / 1048576),
    ramFreeMB: Math.round(os.freemem() / 1048576),
    vramTotalMB: null, vramUsedMB: null, gpuUtil: null, gpuTempC: null, gpuName: '',
  }
  try {
    const { stdout } = await runOnce('nvidia-smi.exe', [
      '--query-gpu=utilization.gpu,temperature.gpu,memory.used,memory.total,name',
      '--format=csv,noheader,nounits',
    ], { timeout: 5000 })
    const first = String(stdout).trim().split(/\r?\n/)[0] || ''
    const parts = first.split(',').map((part) => part.trim())
    if (parts.length >= 4) {
      value.gpuUtil = Number(parts[0])
      value.gpuTempC = Number(parts[1])
      value.vramUsedMB = Number(parts[2])
      value.vramTotalMB = Number(parts[3])
      value.gpuName = parts.slice(4).join(', ')
    }
  } catch { /* no NVIDIA driver or no nvidia-smi: RAM only */ }
  sysCache = { at: Date.now(), value }
  return value
}

function quickState() {
  return {
    engine: {
      status: engine.status,
      parked: Boolean(engine.parked),
      running: Boolean(engine.child || engine.adopted),
      readyAt: engine.readyAt,
      // The page's event handler only merges this frame, so anything it must
      // redraw live (installer progress, exe detection) has to be in here.
      install: {
        running: telaInstall.running, stage: telaInstall.stage, percent: telaInstall.percent,
        received: telaInstall.received, total: telaInstall.total, asset: telaInstall.asset,
        version: telaInstall.version, error: telaInstall.error, finishedAt: telaInstall.finishedAt,
      },
      ffmpegInstall: {
        running: ffmpegInstall.running, stage: ffmpegInstall.stage, percent: ffmpegInstall.percent,
        received: ffmpegInstall.received, total: ffmpegInstall.total, error: ffmpegInstall.error,
        finishedAt: ffmpegInstall.finishedAt,
      },
      detected: detectionSummary(),
    },
    jobs: [...jobs.values()].map((job) => ({
      id: job.id,
      status: (job.snapshot && job.snapshot.status) || 'queued',
      progress: (job.snapshot && job.snapshot.progress) ?? 0,
      elapsed: (job.snapshot && job.snapshot.elapsed_s) ?? 0,
      error: (job.snapshot && job.snapshot.error) || null,
      savedTo: job.savedTo,
    })),
    at: Date.now(),
    sys: sysCache.value,
    upscales: upscaleSnapshot(),
    longFilm: longFilmSnapshot(),
  }
}

function pushState(force) {
  if (!sseClients.size) return
  const payload = quickState()
  const text = JSON.stringify(payload)
  if (!force && text === lastPushed) return
  lastPushed = text
  const frame = `data: ${text}\n\n`
  for (const client of sseClients) {
    try { client.write(frame) } catch { sseClients.delete(client) }
  }
}

async function idleTick() {
  if (!engine.child) return
  const unfinished = [...jobs.values()].some((job) => {
    const state = job.snapshot && job.snapshot.status
    return state !== 'completed' && state !== 'failed'
  })
  if (unfinished) return
  const idleMinutes = (Date.now() - lastAction) / 60000
  if (!engine.parked && IDLE_FREE_MIN > 0 && idleMinutes >= IDLE_FREE_MIN) {
    try {
      await fetch(`${BASE}/free`, { method: 'POST', signal: AbortSignal.timeout(20000) })
      engine.parked = true
      pushState(true)
      diag(`idle ${IDLE_FREE_MIN}m: freed VRAM (process kept)`)
    } catch (error) {
      diag(`idle free failed: ${String((error && error.message) || error)}`)
    }
  }
  if (IDLE_STOP_MIN > 0 && idleMinutes >= IDLE_STOP_MIN) {
    diag(`idle ${IDLE_STOP_MIN}m: stopping engine`)
    await stopEngine().catch(() => undefined)
  }
}
const jobs = new Map()
// Long film = run the 首尾帧 shots in order, chaining each clip's last frame
// into the next shot's first frame, then merge the saved clips.
const longFilm = {
  running: false, stage: '', index: 0, total: 0, currentJobId: '', error: '',
  output: '', outputName: '', clips: [], mode: '', stamp: '',
  startedAt: 0, finishedAt: 0, cancelRequested: false, cancelled: false,
}
function longFilmSnapshot() {
  return {
    running: longFilm.running, stage: longFilm.stage, index: longFilm.index, total: longFilm.total,
    currentJobId: longFilm.currentJobId, error: longFilm.error, output: longFilm.output,
    outputName: longFilm.outputName, clips: longFilm.clips.slice(), mode: longFilm.mode,
    startedAt: longFilm.startedAt, finishedAt: longFilm.finishedAt,
    cancelRequested: longFilm.cancelRequested, cancelled: longFilm.cancelled,
  }
}
let installedVersionCache = null

// Written next to the engine, so a failure survives the page that produced it.
function diag(line) {
  try {
    appendFile(DIAG_FILE, `${new Date().toISOString()} ${line}\n`, () => undefined)
  } catch { /* diagnostics never break the request */ }
}

function pushLog(text) {
  for (const line of String(text).split(/\r?\n/)) {
    if (line.trim()) engine.log.push(line)
  }
  if (engine.log.length > LOG_LIMIT) engine.log.splice(0, engine.log.length - LOG_LIMIT)
}

function childEnv() {
  const env = {
    ...process.env,
    TELA_MODELS: paths.models || MODEL_ROOT,
    // Only point tela at ComfyUI when we actually know a directory; otherwise
    // leave tela's own fallback alone instead of forcing it off.
    ...(paths.comfy ? { COMFYUI_MODELS: paths.comfy } : {}),
    // Keep tela's own prompt/quant/spill cache on the same drive as the install
    // instead of defaulting to ~/.cache/tela on C.
    ...(CACHE_DIR ? { TELA_CACHE: CACHE_DIR } : {}),
    TELA_SPILL_DIR: SPILL_DIR,
    NO_COLOR: '1',
  }
  // tela 0.5.x finds ffmpeg/ffprobe through PATH on Windows (even its own bin
  // folder is not enough). Put the tela bin folder first so the binaries our
  // installer drops there are visible to `serve` and `render`.
  const exe = detection.exe || TELA_EXE
  const binDir = exe ? path.dirname(exe) : ''
  if (binDir) {
    const current = env.PATH || env.Path || ''
    delete env.Path
    env.PATH = current ? binDir + path.delimiter + current : binDir
  }
  return env
}

// Kill whatever is listening on our port. Windows has no parent-child kill here:
// an engine left behind by a previous DSH process has no handle to call.
async function killByPort(port) {
  try {
    const { stdout } = await runOnce('netstat.exe', ['-ano', '-p', 'TCP'], { timeout: 15000 })
    const pids = new Set()
    for (const line of String(stdout).split(/\r?\n/)) {
      if (!/LISTENING/i.test(line)) continue
      if (!new RegExp('[:.]' + port + '\\s').test(line)) continue
      const pid = line.trim().split(/\s+/).pop()
      if (/^\d+$/.test(pid) && pid !== '0') pids.add(pid)
    }
    for (const pid of pids) {
      await runOnce('taskkill.exe', ['/PID', pid, '/F'], { timeout: 10000 }).catch(() => undefined)
    }
    return [...pids]
  } catch {
    return []
  }
}

async function health() {
  try {
    const res = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(2500) })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

async function waitReady(timeoutMs = 180000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (!engine.child) throw new Error('engine process exited before it became ready')
    const snapshot = await health()
    if (snapshot && snapshot.ready) {
      engine.status = 'ready'
      engine.readyAt = Date.now()
      pushLog(`[engine] ready (${snapshot.version}) in ${Math.round((engine.readyAt - engine.startedAt) / 1000)}s`)
      return { status: 'ready', health: snapshot }
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  engine.status = 'error'
  engine.error = 'engine did not become ready'
  throw new Error(engine.error)
}

// Presets: the plugin ships quickstart (official INT4) and a ComfyUI example;
// tela's own preset folder is listed too. The picked one is remembered.
// A filename alone says nothing. Read the preset and summarise what it will
// actually load: pipeline, precision, and whether a distillation LoRA is used.
async function describePreset(file) {
  try {
    const text = (await fsp.readFile(file, 'utf8')).replace(/^\uFEFF/, '')
    const map = {}
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const index = trimmed.indexOf('=')
      if (index < 0) continue
      map[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim()
    }
    const checkpoint = map.checkpoint || ''
    const lora = map.lora || ''
    // A preset may name itself in Chinese via a leading `# 名称: ...` comment, so
    // the picker can stay readable while the filename stays ASCII.
    const titleLine = text.split(/\r?\n/).find((line) => /^#\s*(名称|名字|title|name)\s*[:：=]/.test(line.trim()))
    const title = titleLine ? titleLine.replace(/^#\s*(名称|名字|title|name)\s*[:：=]\s*/i, '').trim() : ''
    // Absolute paths only work on the machine that wrote them.
    const localPath = /^[A-Za-z]:[\\/]/.test(checkpoint) || /^[A-Za-z]:[\\/]/.test(lora)
    const pipeline = /ref2va/i.test(checkpoint) ? 'Ref2VA' : (/fl2va/i.test(checkpoint) ? 'FL2VA' : 'Unknown')
    const precision = /int4|w4a8/i.test(checkpoint)
      ? 'INT4'
      : (/int8/i.test(checkpoint) ? 'INT8' : (/nvfp4/i.test(checkpoint) ? 'NVFP4' : '?'))
    // Step count: the filename wins when it says so, then the knots ladder, then
    // the known distillation families (pika ships 6-step, AnyFlow2 ships 4-step).
    let steps = '25 steps (base)'
    if (lora && !/^(none|off)$/i.test(lora)) {
      const named = /(\d+)step/i.exec(lora)
      const knots = String(map.knots || '').split(',').map((part) => part.trim()).filter(Boolean)
      if (named) steps = named[1] + ' steps'
      else if (knots.length > 1) steps = (knots.length - 1) + ' steps'
      else if (/pika/i.test(lora)) steps = '6 steps'
      else if (/anyflow2/i.test(lora)) steps = '4 steps'
      else steps = 'LoRA'
    }
    return {
      pipeline, precision, steps, title, localPath,
      summary: (title ? '' : pipeline + ' ' + precision + ' · ' + steps),
    }
  } catch {
    return {}
  }
}

async function listPresets() {
  const rows = []
  const scan = async (dir, source, prefix) => {
    let names = []
    try { names = await fsp.readdir(dir) } catch { return }
    for (const name of names) {
      if (!name.toLowerCase().endsWith('.txt')) continue
      if (prefix && !name.toLowerCase().startsWith(prefix)) {
        const known = Object.values(TARGET_PRESET_NAMES).some((names) => names.includes(name.toLowerCase()))
        if (!known) continue
      }
      const full = path.join(dir, name)
      rows.push({ name, path: full, source, ...(await describePreset(full)) })
    }
  }
  const userDir = userPresetsDir()
  if (userDir) await scan(userDir, 'custom')
  // Presets that live next to tela itself are picked up only when they carry our
  // dsh- names, so tela's own shipped presets never pollute the picker.
  const telaDir = telaPresetsDir()
  if (telaDir) await scan(telaDir, 'custom', 'dsh-')
  // tela's own presets are deliberately not listed: they are tuned for other
  // pipelines (Viggle, AnyFlow) and only made the picker look wrong. A preset
  // chosen from outside is still shown, because the select must match the value.
  const current = await resolvePreset()
  if (current && !rows.some((row) => row.path === current) && existsSync(current)) {
    rows.push({ name: path.basename(current), path: current, source: 'custom', ...(await describePreset(current)) })
  }
  // The same file can arrive twice (scan used backslashes, the stored config used
  // forward slashes); collapse those so the picker never lists one preset twice.
  const seen = new Set()
  return rows.filter((row) => {
    const key = String(row.path).toLowerCase().replace(/\//g, '\\')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// One fixed preset file per feature tab, so a page and its weights cannot drift
// apart. Order matters: tela's own folder first, then the profile folder.
const TARGET_PRESET_NAMES = {
  fl: ['dsh-fl2va.txt'],
  ref: ['dsh-ref2va.txt'],
  remake: ['dsh-viggle-swap.txt'],
  scene: ['dsh-viggle-edit.txt'],
}
const TARGET_LABELS = { fl: '首尾帧', ref: '参考图', remake: '换人', scene: '换场景' }

function telaPresetsDir() {
  const exe = detection.exe || TELA_EXE
  return exe ? path.join(path.dirname(exe), '..', 'presets') : ''
}

async function resolveTargets() {
  const dirs = []
  const telaDir = telaPresetsDir()
  if (existsSync(telaDir)) dirs.push(telaDir)
  const userDir = userPresetsDir()
  if (userDir) dirs.push(userDir)
  const rows = []
  for (const id of ['fl', 'ref', 'remake', 'scene']) {
    let found = ''
    for (const name of TARGET_PRESET_NAMES[id]) {
      for (const dir of dirs) {
        const candidate = path.join(dir, name)
        if (existsSync(candidate)) { found = candidate; break }
      }
      if (found) break
    }
    rows.push({ id, label: TARGET_LABELS[id], preset: found, exists: Boolean(found) })
  }
  return rows
}
async function resolvePreset() {
  const config = await readConfig()
  // A saved preset must belong to the current tela install or the profile
  // folder; an old install path surviving on disk must not shadow a new one.
  const inside = (value, dir) => {
    if (!value || !dir) return false
    const full = path.resolve(value).toLowerCase()
    const base = path.resolve(dir).toLowerCase().replace(/[\\/]+$/, '')
    return full.startsWith(base + path.sep)
  }
  const allowed = (value) => Boolean(value) && existsSync(value)
    && (inside(value, telaPresetsDir()) || inside(value, userPresetsDir()))
  if (allowed(config.preset)) return config.preset
  const fromEnv = process.env.TELA_WORKBENCH_PRESET
  if (fromEnv && existsSync(fromEnv)) return fromEnv
  if (existsSync(PRESET_FILE)) return PRESET_FILE
  // No bundled presets any more: fall back to the first fixed target that
  // actually exists on disk.
  const targets = await resolveTargets()
  const first = targets.find((item) => item.exists)
  return first && first.preset ? first.preset : ''
}

// Finished jobs are downloaded automatically unless the user turns this off.
let autoSaveEnabled = true

// Resource caps are start-up flags, so they live in the profile config and take
// effect on the next engine start. `auto`/`100` mean "no cap".
// tela accepts any `<GiB>gb`; these are the documented steps.
const VRAM_CHOICES = ['auto', '3gb', '4gb', '6gb', '8gb', '12gb', '16gb', '24gb', '32gb', '40gb', '48gb', '64gb', '80gb']
const GPU_CHOICES = [100, 80, 60, 40]

async function resolveResources() {
  const config = await readConfig()
  const vramBudget = VRAM_CHOICES.includes(config.vramBudget) ? config.vramBudget : 'auto'
  const gpuLimit = GPU_CHOICES.includes(Number(config.gpuLimit)) ? Number(config.gpuLimit) : 100
  return { vramBudget, gpuLimit }
}

async function startEngine() {
  await refreshPaths().catch(() => undefined)
  if (engine.child) {
    const snapshot = await health()
    if (snapshot && snapshot.ready) {
      engine.status = 'ready'
      if (!engine.readyAt) engine.readyAt = Date.now()
      return { status: 'ready', health: snapshot }
    }
    return { status: engine.status }
  }
  // A previous DSH process may have left the engine running. Adopting it beats
  // failing to bind the port, and `stopEngine` can still kill it by port.
  const orphan = await health()
  // Only trust it when it looks like our engine, not some other app on the port.
  if (orphan && orphan.ready && (orphan.vram_total_mb !== undefined || orphan.model)) {
    engine.adopted = true
    engine.status = 'ready'
    engine.readyAt = Date.now()
    engine.parked = false
    diag(`adopted engine already listening on ${PORT}`)
    pushState(true)
    return { status: 'ready', adopted: true, health: orphan }
  }
  await fsp.mkdir(OUTPUT_DIR, { recursive: true })
  await fsp.mkdir(SPILL_DIR, { recursive: true })
  const exe = detection.exe || TELA_EXE
  if (!exe) {
    const error = new Error('还没有安装 tela：先点「一键下载并安装」')
    error.status = 400
    throw error
  }
  const preset = await resolvePreset()
  if (!preset || !existsSync(preset)) {
    const error = new Error('还没有配置模型，先去点「配置模型」')
    error.status = 400
    throw error
  }
  const resources = await resolveResources()
  // Remember what this process was started with: the running engine cannot be
  // interrogated for its pipeline, so this is the only truthful source.
  const session = { preset, checkpoint: '', pipeline: 'unknown', startedAt: Date.now(), served: '' }
  try {
    const text = (await fsp.readFile(preset, 'utf8')).replace(/^\uFEFF/, '')
    const line = text.split(/\r?\n/).find((row) => /^\s*checkpoint\s*=/.test(row))
    session.checkpoint = line ? path.basename(line.split('=').slice(1).join('=').trim()) : ''
    if (/ref2va/i.test(session.checkpoint)) session.pipeline = 'ref2va'
    else if (/fl2va/i.test(session.checkpoint)) session.pipeline = 'fl2va'
  } catch { /* keep unknown */ }
  engine.session = session
  const args = [
    'serve',
    '--preset', preset,
    '--quant', 'text=auto',
    '--quant', 'vae-video-dec=int8',
    '--listen', `127.0.0.1:${PORT}`,
  ]
  // Let tela pick the DiT precision from the checkpoint itself: forcing int8 here
  // would break every INT4 preset. The text encoder is passed only when that
  // exact file exists, so a standard model layout can rely on auto-discovery.
  if (paths.text && existsSync(paths.text)) args.push('--text-encoder', paths.text)
  if (resources.vramBudget !== 'auto') args.push('--vram-budget', resources.vramBudget)
  if (resources.gpuLimit < 100) args.push('--gpu-limit', String(resources.gpuLimit) + '%')
  diag(`engine resources vram=${resources.vramBudget} gpu=${resources.gpuLimit}%`)
  pushLog(`[engine] ${exe} ${args.join(' ')}`)
  const child = spawn(exe, args, { env: childEnv(), windowsHide: true })
  engine.child = child
  engine.parked = false
  engine.adopted = false
  pushState(true)
  engine.status = 'starting'
  engine.startedAt = Date.now()
  engine.readyAt = 0
  engine.error = null
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', pushLog)
  child.stderr.on('data', pushLog)
  child.on('exit', (code) => {
    pushLog(`[engine] exited with code ${code}`)
    if (engine.child === child) {
      engine.child = null
      engine.readyAt = 0
      if (engine.status !== 'stopped') engine.status = 'stopped'
    }
  })
  return waitReady()
}

async function stopEngine() {
  const child = engine.child
  engine.status = 'stopped'
  engine.readyAt = 0
  // An adopted engine was not spawned here, so there is no child handle to kill:
  // find whatever owns the port and terminate that.
  if (engine.adopted) {
    engine.adopted = false
    const pids = await killByPort(PORT)
    diag(`stopped adopted engine pids=${pids.join(',') || 'none'}`)
    pushState(true)
    return { status: 'stopped', pids }
  }
  if (!child) return { status: 'stopped' }
  engine.child = null
  try { child.kill() } catch { /* already gone */ }
  // Whatever was queued dies with the process; say so instead of leaving rows
  // spinning at "渲染中" forever.
  for (const job of jobs.values()) {
    const state = job.snapshot && job.snapshot.status
    if (state === 'completed' || state === 'failed') continue
    job.snapshot = Object.assign({}, job.snapshot || {}, {
      status: 'failed',
      error: '引擎已停止',
      progress: (job.snapshot && job.snapshot.progress) || 0,
    })
  }
  pushLog('[engine] stop requested')
  pushState(true)
  return { status: 'stopped' }
}

async function submitJob(input) {
  engine.parked = false
  const form = new FormData()
  form.set('prompt', String(input.prompt || ''))
  // Accept the multiplication sign people actually type: tela only parses "x".
  const size = String(input.size || '736x1312').replace(/[×✕✖＊*]/g, 'x').replace(/\s+/g, '')
  form.set('size', size)
  form.set('frames', String(input.frames || 362))
  form.set('audio', String(input.audio || 'generate'))
  // Empty or -1 means "surprise me": draw one concrete seed here, send that, and
  // keep it, so the clip can be reproduced later. Any other value is literal.
  const rawSeed = input.seed === undefined || input.seed === null ? '' : String(input.seed).trim()
  const randomSeed = rawSeed === '' || rawSeed === '-1'
  const seed = randomSeed ? String(Math.floor(Math.random() * 2147483646) + 1) : rawSeed
  form.set('seed', seed)
  for (const [field, file] of [['first_frame', input.first], ['last_frame', input.last]]) {
    if (!file) continue
    const bytes = await fsp.readFile(file)
    form.append(field, new Blob([bytes]), path.basename(file))
  }
  // Reference images (Ref2VA). The engine refuses local paths over HTTP, so each
  // one is uploaded as a repeatable `ref` part.
  const refs = Array.isArray(input.refs) ? input.refs.filter(Boolean).slice(0, 9) : []
  // Reference audio is a `ref` too, but it is a voice guide: without audio
  // generation it would be treated as a soundtrack to copy.
  const audios = Array.isArray(input.audios) ? input.audios.filter(Boolean).slice(0, 4) : []
  if (audios.length) form.set('audio', 'generate')
  // `pins` pins each reference image to an output frame; one entry per image,
  // `none` leaves that image unpinned (tela rejects a mismatch).
  const pinsValue = String(input.pins || '').trim()
  if (pinsValue) form.set('pins', pinsValue)
  const uploadedRefs = []
  for (const file of refs.concat(audios)) {
    const ext = path.extname(file).toLowerCase()
    const isVideo = ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v', '.wmv', '.flv', '.ts'].includes(ext)
    const isAudio = ['.wav', '.mp3', '.flac', '.ogg', '.m4a'].includes(ext)
    if (!isVideo && !isAudio && !['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
      throw new Error('参考素材只支持图片 / 视频 / 音频（wav、mp3、flac、ogg、m4a）：' + path.basename(file))
    }
    const bytes = await fsp.readFile(file)
    const AUDIO_TYPES = {
      '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.flac': 'audio/flac',
      '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
    }
    const type = AUDIO_TYPES[ext]
      || (isVideo
        ? (ext === '.webm' ? 'video/webm' : 'video/mp4')
        : (ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg')))
    form.append('ref', new Blob([bytes], { type }), path.basename(file))
    uploadedRefs.push(path.basename(file))
  }
  const res = await fetch(`${BASE}/v1/videos`, { method: 'POST', body: form })
  const payload = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(payload?.error?.message || `HTTP ${res.status}`)
  const record = {
    id: payload.id,
    source: String(input.source || ''),
    name: String(input.name || '').trim() || String(input.prompt || '').replace(/\s+/g, ' ').slice(0, 60),
    size: payload.size,
    frames: payload.frames,
    seconds: payload.seconds,
    seed,
    seedRandom: randomSeed,
    promptHead: String(input.prompt || '').slice(0, 90),
    first: input.first || '',
    last: input.last || '',
    refs: uploadedRefs,
    createdAt: Date.now(),
    savedTo: null,
    snapshot: payload,
  }
  jobs.set(payload.id, record)
  pushState(true)
  return record
}

async function pollJob(id) {
  const res = await fetch(`${BASE}/v1/videos/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(10000) })
  const payload = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(payload?.error?.message || `HTTP ${res.status}`)
  // The engine reports errors as an object; flatten it so the panel can show text.
  if (payload && payload.error && typeof payload.error === 'object') {
    payload.error = String(payload.error.message || payload.error.code || JSON.stringify(payload.error))
  }
  const record = jobs.get(id)
  if (record) record.snapshot = payload
  return payload
}

// Windows-safe file stem: no reserved characters, no trailing dots or spaces,
// and short enough to stay usable in Explorer.
function safeStem(text) {
  const cleaned = String(text || '')
    .replace(/[\\/:*?"<>|\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
  return cleaned.slice(0, 60) || ''
}

// Uploaded files carry `<epoch>-<original>` chains; strip those prefixes so tool
// output stays readable instead of compounding timestamps.
function cleanStem(name) {
  const base = path.basename(String(name || ''), path.extname(String(name || '')))
  return safeStem(base.replace(/^(\d+-)+/, '')) || 'clip'
}

// Append `_2`, `_3` … until the target name is free.
async function uniqueFile(dir, stem, ext) {
  await fsp.mkdir(dir, { recursive: true })
  let target = path.join(dir, stem + ext)
  let counter = 2
  for (;;) {
    try {
      await fsp.access(target)
      target = path.join(dir, `${stem}_${counter}${ext}`)
      counter += 1
    } catch {
      return target
    }
  }
}

// Grab the last frame of a clip (same trick tela-studio uses: the first frame
// of the final 0.12 s) so it can be fed back as the next clip's first frame.
async function extractLastFrameFile(source, lang) {
  if (!source || !existsSync(source)) throw new Error('找不到视频文件')
  if (!existsSync(FFMPEG)) throw new Error('没有找到 ffmpeg：' + FFMPEG)
  await fsp.mkdir(INPUT_DIR, { recursive: true })
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  const stamp = pad(now.getMonth() + 1) + pad(now.getDate()) + '-' + pad(now.getHours()) + pad(now.getMinutes())
  const stem = cleanStem(source).slice(0, 18)
  const prefix = /^en/i.test(String(lang || '')) ? 'last-frame' : '尾帧'
  const target = await uniqueFile(INPUT_DIR, `${prefix}-${stamp}-${stem}`, '.png')
  try {
    // `-sseof -0.12` selects the first frame inside the last 0.12 s, which at
    // 24 fps is usually one or two frames BEFORE the true last frame; chaining
    // from that frame makes the join jump backwards and stutter. Seek a short
    // tail and reverse it so the first output frame really is the final frame.
    try {
      await runOnce(FFMPEG, [
        '-y', '-sseof', '-0.5', '-i', source, '-vf', 'reverse', '-frames:v', '1', target,
      ], { timeout: 60000 })
    } catch {
      // Very short clips may reject the -0.5 s tail seek; fall back to the old
      // method rather than failing the whole long-video run.
      await runOnce(FFMPEG, [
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
async function concatVideos(files, stem, source) {
  if (!existsSync(FFMPEG)) throw new Error('没有找到 ffmpeg：' + FFMPEG)
  if (!Array.isArray(files) || files.length < 2) throw new Error('至少需要 2 个视频')
  const target = await uniqueFile(OUTPUT_DIR, stem, '.mp4')
  const listFile = path.join(os.tmpdir(), `tela_concat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.txt`)
  const lines = files.map((file) => `file '${String(file).replace(/'/g, "'\\''")}'`)
  try {
    await fsp.writeFile(listFile, lines.join('\n') + '\n', 'utf8')
    let mode = 'copy'
    try {
      await runOnce(FFMPEG, [
        '-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', target,
      ], { timeout: 10 * 60 * 1000 })
      if (!existsSync(target)) throw new Error('没有生成文件')
    } catch {
      mode = 'reencode'
      try { await fsp.rm(target, { force: true }) } catch { /* ignore */ }
      await runOnce(FFMPEG, [
        '-y', '-f', 'concat', '-safe', '0', '-i', listFile,
        '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-c:a', 'aac', target,
      ], { timeout: 20 * 60 * 1000 })
      if (!existsSync(target)) throw new Error('没有生成文件')
    }
    diag(`concat ${files.length} clips (${mode}) -> ${path.basename(target)}`)
    await writeIndexEntry({
      file: path.basename(target), job: '', name: stem, source: source || '',
      promptHead: '', size: '', frames: null, seconds: null, seed: null, savedAt: Date.now(),
    }).catch((error) => diag(`concat index write failed: ${String((error && error.message) || error)}`))
    return { path: target, name: path.basename(target), mode }
  } catch (error) {
    try { await fsp.rm(target, { force: true }) } catch { /* ignore */ }
    throw new Error('合并失败：' + String((error && error.message) || error))
  } finally {
    try { await fsp.rm(listFile, { force: true }) } catch { /* ignore */ }
  }
}

async function readIndex() {
  try {
    return JSON.parse(await fsp.readFile(INDEX_FILE, 'utf8'))
  } catch {
    return {}
  }
}

async function writeIndexEntry(entry) {
  const index = await readIndex()
  index[entry.file] = entry
  await fsp.mkdir(path.dirname(INDEX_FILE), { recursive: true })
  await fsp.writeFile(INDEX_FILE, JSON.stringify(index, null, 2), 'utf8')
}

// --- super-resolution ------------------------------------------------------
// Upscaling is a different model on the same GPU, so it is a standalone
// `tela render -i <clip> --upscaler ...` run, never a `serve` request.
const upscales = new Map()
// Survives a plugin reload: without it a running render becomes an untracked
// orphan and the panel silently forgets it was ever started.
const UPSCALE_STATE_FILE = process.env.TELA_WORKBENCH_UPSCALE_STATE
  || path.join(path.dirname(DIAG_FILE), 'tela-upscale-run.json')

function upscaleStem(base, factor) {
  // Keep generated names readable even when the source came from a long upload
  // name or a previous output.
  const clean = safeStem(base) || 'clip'
  const short = clean.length > 28 ? clean.slice(0, 28).trim() : clean
  return short + '_upscale' + factor + 'x'
}

async function rememberUpscaleRun(state) {
  try {
    await fsp.mkdir(path.dirname(UPSCALE_STATE_FILE), { recursive: true })
    if (!state) await fsp.rm(UPSCALE_STATE_FILE, { force: true })
    else await fsp.writeFile(UPSCALE_STATE_FILE, JSON.stringify(state, null, 2), 'utf8')
  } catch { /* best effort */ }
}

async function pidIsTela(pid) {
  if (!pid) return false
  try {
    const { stdout } = await runOnce('tasklist.exe', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { timeout: 10000 })
    return /^"tela\.exe"/im.test(String(stdout).trim())
  } catch {
    return false
  }
}

// Called once on load: adopt the record of a render that outlived the last Host.
async function recoverUpscaleRun() {
  let saved = null
  try {
    saved = JSON.parse(await fsp.readFile(UPSCALE_STATE_FILE, 'utf8'))
  } catch {
    return
  }
  if (!saved || !saved.pid) return
  if (!(await pidIsTela(saved.pid))) {
    await rememberUpscaleRun(null)
    return
  }
  upscales.set(saved.id || ('up_orphan_' + saved.pid), {
    id: saved.id || ('up_orphan_' + saved.pid),
    source: saved.source || '',
    output: saved.output || '',
    model: saved.model || '',
    scale: saved.scale || 2,
    status: 'orphan',
    progress: 0,
    elapsed: Math.round((Date.now() - (saved.startedAt || Date.now())) / 1000),
    error: null,
    stage: '上次会话遗留的超分进程，仍在运行（结束后文件会出现在视频库）',
    startedAt: saved.startedAt || Date.now(),
    log: [],
  })
  diag(`recovered orphan upscale pid=${saved.pid}`)
}

function upscaleRoots() {
  const roots = []
  const extra = process.env.TELA_WORKBENCH_UPSCALERS
  if (extra) {
    for (const dir of extra.split(path.delimiter)) {
      if (dir.trim()) roots.push(dir.trim())
    }
  }
  roots.push(path.join(paths.models || MODEL_ROOT, 'upscale_models'))
  const comfyBases = [paths.comfy].filter(Boolean)
  for (const base of comfyBases) {
    roots.push(path.join(base, 'upscale_models'))
    roots.push(path.join(base, 'diffusion_models', 'seedvr2'))
    roots.push(path.join(base, 'diffusion_models', 'upscale_models'))
  }
  return [...new Set(roots)]
}

function findVaeFor(file) {
  // VAEs live only in tela's own model root: whether they were downloaded or
  // copied over from ComfyUI, the panel never links back into ComfyUI's tree.
  const candidates = [
    path.join(paths.models || MODEL_ROOT, 'vae', 'seedvr2_ema_vae_fp16.safetensors'),
    path.join(path.dirname(file), 'seedvr2_ema_vae_fp16.safetensors'),
    path.join(path.dirname(path.dirname(file)), 'vae', 'seedvr2', 'seedvr2_ema_vae_fp16.safetensors'),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

function findRelayVae(scale) {
  // VAEs always live in tela's own model root so generation and upscaling see
  // the same layout.
  const candidate = path.join(paths.models || MODEL_ROOT, 'vae', `relayvsr_flash_vae_x${scale}_fp32.safetensors`)
  return existsSync(candidate) ? candidate : null
}

// Only report upscalers that are actually on disk: a greyed-out entry beats a
// button that fails at runtime.
async function findUpscalers() {
  const found = []
  const seen = new Set()
  for (const root of upscaleRoots()) {
    let names = []
    try { names = await fsp.readdir(root) } catch { continue }
    for (const name of names) {
      if (!/\.safetensors$/i.test(name)) continue
      if (!/seedvr|relay|esrgan|upscal/i.test(name)) continue
      const full = path.join(root, name)
      if (seen.has(full.toLowerCase())) continue
      seen.add(full.toLowerCase())
      let bytes = 0
      try { bytes = (await fsp.stat(full)).size } catch { /* unreadable */ }
      const relay = /relay/i.test(name)
      const sevenB = /7b/i.test(name)
      const threeB = /3b/i.test(name)
      const label = relay
        ? 'RelayVSR' + (/x4/i.test(name) ? '' : '')
        : 'SeedVR2 ' + (sevenB ? '7B' : (threeB ? '3B' : '?'))
      found.push({
        id: full.toLowerCase(),
        path: full,
        name,
        label,
        kind: relay ? 'relayvsr' : 'seedvr2',
        scale: relay ? (/x4/i.test(name) ? 4 : 2) : 2,
        vae: relay ? findRelayVae(/x4/i.test(name) ? 4 : 2) : findVaeFor(full),
        bytes,
        // Rough VRAM need, used to warn before a small card tries something big.
        needMB: Math.round(bytes / 1048576 * 1.25) + 1500,
      })
    }
  }
  // A model picked explicitly on the upscale page may live outside the usual
  // folders; still offer it.
  const config = await readConfig().catch(() => ({}))
  const picked = String(config.upscaleModel || '').trim()
  if (picked && existsSync(picked) && !seen.has(picked.toLowerCase())) {
    let bytes = 0
    try { bytes = (await fsp.stat(picked)).size } catch { /* unreadable */ }
    const name = path.basename(picked)
    found.push({
      id: picked.toLowerCase(),
      path: picked,
      name,
      label: 'RelayVSR',
      kind: 'relayvsr',
      scale: /x4/i.test(name) ? 4 : 2,
      vae: findRelayVae(/x4/i.test(name) ? 4 : 2),
      bytes,
      needMB: Math.round(bytes / 1048576 * 1.25) + 1500,
    })
  }
  found.sort((a, b) => a.needMB - b.needMB)
  // Only RelayVSR is wired up in the panel now: SeedVR2 entries stay on disk but
  // are no longer offered.
  return found.filter((item) => item.kind === 'relayvsr')
}

async function uniqueOutput(stem) {
  await fsp.mkdir(OUTPUT_DIR, { recursive: true })
  let target = path.join(OUTPUT_DIR, stem + '.mp4')
  let counter = 2
  for (;;) {
    try {
      await fsp.access(target)
      target = path.join(OUTPUT_DIR, `${stem}_${counter}.mp4`)
      counter += 1
    } catch {
      return target
    }
  }
}

// `tela render -i <clip> --upscaler <file>:x2[:vae=...]` — pure super-resolution.
async function startUpscale({ source, modelId, scale }) {
  if (engine.child || engine.adopted) {
    const error = new Error('引擎正在运行，超分需要独占显存：请先停止引擎')
    error.status = 409
    throw error
  }
  const file = path.resolve(String(source || ''))
  if (!existsSync(file)) {
    const error = new Error('找不到源文件：' + (source || ''))
    error.status = 400
    throw error
  }
  const models = await findUpscalers()
  const model = models.find((item) => item.id === String(modelId || '').toLowerCase())
    || models[0]
  if (!model) {
    const error = new Error('没有找到放大模型（upscale_models 目录为空）')
    error.status = 400
    throw error
  }
  // SeedVR2 cannot run without its paired VAE; failing here beats failing after
  // minutes of GPU time.
  if (model.kind === 'seedvr2' && !model.vae) {
    const error = new Error('缺少 SeedVR2 的 VAE（seedvr2_ema_vae_fp16.safetensors）：请放到模型根的 vae\\ 目录')
    error.status = 400
    throw error
  }
  // RelayVSR also needs its matched Flash VAE, and now it must live in tela's
  // own vae\ folder (copy it from ComfyUI if that's where it was downloaded).
  if (model.kind === 'relayvsr' && !model.vae) {
    const error = new Error('缺少 RelayVSR 的 VAE（relayvsr_flash_vae_x'
      + model.scale + '_fp32.safetensors）：请放到 ' + path.join(paths.models || MODEL_ROOT, 'vae') + ' 目录')
    error.status = 400
    throw error
  }
  // RelayVSR checkpoints carry their own factor; a mismatched :x value fails, so
  // the checkpoint wins over whatever the UI sent.
  const factor = model.kind === 'relayvsr' ? model.scale : (scale === 4 ? 4 : (scale === 2 ? 2 : model.scale))
  const stem = upscaleStem(path.basename(file, path.extname(file)), factor)
  const output = await uniqueOutput(stem)
  const spec = model.path + ':x' + factor + (model.vae ? ':vae=' + model.vae : '')
  const args = ['render', '-i', file, '--upscaler', spec, '-o', output]
  const resources = await resolveResources()
  if (resources.vramBudget !== 'auto') args.push('--vram-budget', resources.vramBudget)

  const id = 'up_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  const record = {
    id, source: file, output, model: model.label, modelPath: model.path,
    scale: factor, status: 'running', progress: 0, elapsed: 0, error: null,
    startedAt: Date.now(), log: [],
  }
  upscales.set(id, record)
  pushLog(`[upscale] ${model.label} x${factor} <- ${path.basename(file)}`)
  diag(`upscale start id=${id} model=${model.label} x${factor} src=${file}`)
  pushState(true)
  await rememberUpscaleRun({
    id, pid: null, source: file, output, model: model.label, scale: factor, startedAt: record.startedAt,
  })

  const child = spawn(detection.exe || TELA_EXE, args, { env: childEnv(), windowsHide: true })
  record.child = child
  await rememberUpscaleRun({
    id, pid: child.pid, source: file, output, model: model.label, scale: factor, startedAt: record.startedAt,
  })
  const feed = (chunk) => {
    const text = String(chunk)
    record.log.push(text)
    if (record.log.length > 200) record.log.splice(0, record.log.length - 200)
    // Without a TTY tela prints no percentage, so keep the latest meaningful line
    // as a stage hint instead of pretending a bar knows where it is.
    const line = text.split(/\r?\n/).map((row) => row.trim()).filter(Boolean).pop()
    if (line) record.stage = line.replace(/\s+/g, ' ').slice(0, 160)
    const percent = text.match(/(\d{1,3})\s*%/)
    const frames = text.match(/(\d+)\s*\/\s*(\d+)\s*(?:帧|frames?)/i)
    if (frames && Number(frames[2]) > 0) {
      record.progress = Math.min(99, Math.round((Number(frames[1]) / Number(frames[2])) * 100))
    } else if (percent && Number(percent[1]) <= 100) {
      record.progress = Math.max(record.progress, Number(percent[1]))
    }
  }
  child.stdout.on('data', feed)
  child.stderr.on('data', feed)
  const timer = setInterval(() => {
    record.elapsed = Math.round((Date.now() - record.startedAt) / 1000)
  }, 1000)
  timer.unref?.()
  child.on('close', async (code) => {
    clearInterval(timer)
    record.child = null
    record.elapsed = Math.round((Date.now() - record.startedAt) / 1000)
    if (code === 0 && existsSync(output)) {
      record.status = 'done'
      record.progress = 100
      try {
        await writeIndexEntry({
          file: path.basename(output),
          source: path.basename(file),
          model: model.label,
          scale: factor,
          at: Date.now(),
        })
      } catch { /* index is best effort */ }
      diag(`upscale done id=${id} out=${path.basename(output)} ${record.elapsed}s`)
    } else {
      record.status = 'failed'
      const tail = record.log.join('').split(/\r?\n/).filter(Boolean).slice(-3).join(' ')
      // A user cancel is not a crash: keep the reason the user actually caused.
      record.error = record.cancelled ? '已取消' : (tail.slice(-300) || ('退出码 ' + code))
      diag(`upscale failed id=${id} code=${code}`)
      // A killed or crashed render leaves a truncated mp4 behind; drop it so the
      // library never shows an unplayable clip.
      await fsp.rm(output, { force: true }).catch(() => undefined)
    }
    await rememberUpscaleRun(null)
    pushState(true)
    pumpUpscale()
  })
  child.on('error', (error) => {
    clearInterval(timer)
    record.status = 'failed'
    record.error = String((error && error.message) || error)
    record.child = null
    fsp.rm(output, { force: true }).catch(() => undefined)
    rememberUpscaleRun(null)
    pushState(true)
    pumpUpscale()
  })
  return { id, output: path.basename(output), model: model.label, scale: factor, needMB: model.needMB }
}

function upscaleSnapshot() {
  const rows = [...upscales.values()].map((record) => ({
    id: record.id, source: path.basename(record.source), output: path.basename(record.output),
    model: record.model, scale: record.scale, status: record.status,
    path: record.output,
    progress: record.progress,
    // An adopted orphan has no timer of its own: derive its age from startedAt.
    elapsed: record.status === 'orphan'
      ? Math.round((Date.now() - (record.startedAt || Date.now())) / 1000)
      : record.elapsed,
    error: record.error,
    stage: record.stage || '',
  }))
  // Queued sources are visible too: a list that only shows the running item made
  // a five-file queue look like a single file.
  upscaleQueue.forEach((item, index) => {
    rows.push({
      // Index keeps two queued copies of the same file from sharing a React key.
      id: 'q_' + index + '_' + path.basename(item.source),
      source: path.basename(item.source), output: '',
      model: '', scale: item.scale, status: 'queued',
      progress: 0, elapsed: 0, error: null, stage: '等待前面的任务',
    })
  })
  return rows
}

// One GPU, one upscale at a time: extra sources wait in this queue and start as
// the previous process exits.
const upscaleQueue = []

async function enqueueUpscales({ sources, modelId, scale }) {
  if (engine.child || engine.adopted) {
    const error = new Error('引擎正在运行，超分需要独占显存：请先停止引擎')
    error.status = 409
    throw error
  }
  // A render adopted from the previous Host still owns the GPU.
  const orphan = [...upscales.values()].find((record) => record.status === 'orphan')
  if (orphan) {
    const error = new Error('上次会话的超分进程仍在运行，等它结束再开始（或到任务管理器结束 tela.exe）')
    error.status = 409
    throw error
  }
  const list = (Array.isArray(sources) ? sources : [sources]).filter(Boolean)
  if (!list.length) {
    const error = new Error('没有选择要超分的文件')
    error.status = 400
    throw error
  }
  for (const source of list) {
    const file = path.resolve(String(source))
    if (!existsSync(file)) {
      const error = new Error('找不到源文件：' + path.basename(String(source)))
      error.status = 400
      throw error
    }
    upscaleQueue.push({ source: file, modelId, scale: Number(scale) || 2 })
  }
  pumpUpscale()
  return { queued: list.length, running: upscaleQueue.length }
}

function pumpUpscale() {
  const running = [...upscales.values()].some((record) => record.status === 'running')
  if (running || !upscaleQueue.length) return
  const next = upscaleQueue.shift()
  startUpscale(next).catch((error) => {
    diag(`upscale start failed: ${String((error && error.message) || error)}`)
    pushState(true)
    pumpUpscale()
  })
}

async function saveJob(id, preferredName) {
  const record = jobs.get(id)
  const stem = safeStem(preferredName || (record && record.name) || '')
  const base = stem || String(id).replace(/[^A-Za-z0-9._-]/g, '_')
  await fsp.mkdir(OUTPUT_DIR, { recursive: true })
  let target = path.join(OUTPUT_DIR, base + '.mp4')
  let counter = 2
  for (;;) {
    try {
      await fsp.access(target)
      target = path.join(OUTPUT_DIR, `${base}_${counter}.mp4`)
      counter += 1
    } catch {
      break
    }
  }
  const res = await fetch(`${BASE}/v1/videos/${encodeURIComponent(id)}/content`, { signal: AbortSignal.timeout(120000) })
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`)
  const bytes = Buffer.from(await res.arrayBuffer())
  await fsp.writeFile(target, bytes)
  if (record) record.savedTo = target
  pushState(true)
  await writeIndexEntry({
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
  }).catch((error) => diag(`index write failed: ${String((error && error.message) || error)}`))
  diag(`saved ${id} -> ${path.basename(target)}`)
  return { path: target, bytes: bytes.length }
}

async function runLongFilm(shots, stamp, base, lang) {
  const clips = []
  let previous = ''
  try {
    for (let i = 0; i < shots.length; i += 1) {
      const shot = shots[i]
      longFilm.index = i
      if (longFilm.cancelRequested) {
        longFilm.running = false
        longFilm.finishedAt = Date.now()
        longFilm.cancelled = true
        longFilm.stage = '已取消'
        pushState(true)
        return
      }
      let first = String(shot.first || '')
      if (i > 0) {
        longFilm.stage = '提取第 ' + i + ' 段尾帧'
        pushState(true)
        const frame = await extractLastFrameFile(previous, lang)
        first = frame.path
        diag(`long-film frame ${i} -> ${frame.name}`)
      }
      const name = String(shot.name || '').trim() || `${base}-${String(i + 1).padStart(2, '0')}`
      longFilm.stage = '生成第 ' + (i + 1) + ' 段'
      pushState(true)
      const record = await submitJob({
        source: shot.source || ('longfilm-' + stamp + '-' + i),
        name,
        prompt: String(shot.prompt || ''),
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
      pushState(true)
      diag(`long-film submit ${i + 1}/${shots.length} ${record.id}`)
      let failures = 0
      for (;;) {
        await new Promise((resolve) => setTimeout(resolve, 1000))
        try {
          await pollJob(record.id)
          failures = 0
        } catch (error) {
          failures += 1
          if (failures >= 20) throw new Error('引擎连接中断：' + String((error && error.message) || error))
        }
        const current = jobs.get(record.id)
        if (!current) throw new Error('任务已被移除')
        const state = current.snapshot && current.snapshot.status
        if (state === 'failed') throw new Error(current.snapshot.error || ('第 ' + (i + 1) + ' 段生成失败'))
        if (state === 'completed') break
      }
      longFilm.stage = '保存第 ' + (i + 1) + ' 段'
      pushState(true)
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
      pushState(true)
      diag(`long-film saved ${i + 1}/${shots.length} ${path.basename(savedPath)}`)
      if (longFilm.cancelRequested) {
        longFilm.running = false
        longFilm.finishedAt = Date.now()
        longFilm.cancelled = true
        longFilm.stage = '已取消'
        pushState(true)
        return
      }
    }
    longFilm.stage = '合并长视频'
    pushState(true)
    const merged = await concatVideos(clips.map((clip) => clip.path), base, 'long-video')
    longFilm.output = merged.path
    longFilm.outputName = merged.name
    longFilm.mode = merged.mode
    longFilm.stage = '完成'
    longFilm.running = false
    longFilm.finishedAt = Date.now()
    longFilm.currentJobId = ''
    pushState(true)
    pushLog('[长视频] 完成 ' + merged.name)
    diag(`long-film done ${merged.name} (${merged.mode})`)
  } catch (error) {
    longFilm.running = false
    longFilm.finishedAt = Date.now()
    longFilm.currentJobId = ''
    longFilm.error = String((error && error.message) || error)
    longFilm.stage = '失败'
    diag(`long-film failed: ${longFilm.error}`)
    pushState(true)
  }
}

async function startLongFilm(shots, title, lang) {
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  const stamp = pad(now.getMonth() + 1) + pad(now.getDate()) + '-' + pad(now.getHours()) + pad(now.getMinutes())
  const base = safeStem(String(title || '').replace(/\.mp4$/i, '').trim()).slice(0, 40)
    || (/^en/i.test(String(lang || '')) ? `long-video-${stamp}` : `长视频-${stamp}`)
  Object.assign(longFilm, {
    running: true, stage: '准备', index: 0, total: shots.length, currentJobId: '',
    error: '', output: '', outputName: '', clips: [], mode: '', stamp: base,
    startedAt: Date.now(), finishedAt: 0, cancelRequested: false, cancelled: false,
  })
  pushState(true)
  runLongFilm(shots, stamp, base, lang).catch((error) => {
    longFilm.running = false
    longFilm.finishedAt = Date.now()
    longFilm.stage = '失败'
    longFilm.error = String((error && error.message) || error)
    diag(`long-film crashed: ${longFilm.error}`)
    pushState(true)
  })
  return longFilmSnapshot()
}

async function listOutputs() {
  try {
    const names = await fsp.readdir(OUTPUT_DIR)
    const rows = []
    for (const entry of names) {
      if (!entry.toLowerCase().endsWith('.mp4')) continue
      const full = path.join(OUTPUT_DIR, entry)
      const info = await fsp.stat(full)
      rows.push({ name: entry, path: full, bytes: info.size, at: info.mtimeMs })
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
  const index = await readIndex()
  return Promise.all(rows.map(async (row) => Object.assign({}, row, {
    probe: await probeClip(row.path),
    meta: index[row.name] || null,
  })))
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
    const { stdout } = await runOnce(FFPROBE, [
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
    const { stdout } = await runOnce(FFPROBE, [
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
        const { stdout } = await runOnce(FFPROBE, [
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
    const info = {
      duration: Number((parsed.format && parsed.format.duration) || 0),
      width: stream.width || 0,
      height: stream.height || 0,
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


// One page at a time: probing is the expensive part, so only the visible slice
// is touched.
async function listOutputsPage(page, size) {
  const rows = await listOutputs()
  const index = await readIndex()
  const total = rows.length
  const pages = Math.max(1, Math.ceil(total / size))
  const current = Math.min(Math.max(1, page), pages)
  const slice = rows.slice((current - 1) * size, current * size)
  const outputs = await Promise.all(slice.map(async (row) => Object.assign({}, row, {
    probe: await probeClip(row.path),
    meta: index[row.name] || null,
  })))
  return { outputs, total, page: current, pages, size, dir: OUTPUT_DIR }
}

// `sfumato tela 0.5.20 (abi v5)` -> `0.5.20`
async function installedVersion() {
  if (installedVersionCache) return installedVersionCache
  try {
    const { stdout } = await runOnce(detection.exe || TELA_EXE, ['--version'], { timeout: 15000, env: childEnv() })
    const match = /tela\s+([0-9][^\s(]*)/i.exec(String(stdout))
    installedVersionCache = match ? match[1] : String(stdout).trim()
  } catch {
    installedVersionCache = null
  }
  return installedVersionCache
}

// --- discovery -------------------------------------------------------------

// Sample three frames from a reference clip so the prompt model can see what the
// video actually contains. Temporary PNGs are removed by the caller.
async function extractFrames(file) {
  const frames = []
  try {
    let duration = 0
    try {
      const { stdout } = await runOnce(FFPROBE, [
        '-v', 'error', '-show_entries', 'format=duration',
        '-of', 'default=nw=1:nk=1', file,
      ], { timeout: 15000 })
      duration = Number(String(stdout).trim()) || 0
    } catch { /* fall back to a single frame at 0 */ }
    // 10 / 50 / 90 %: covers opening, the main action, and the ending pose.
    const points = duration > 0.6 ? [duration * 0.1, duration * 0.5, duration * 0.9] : [0]
    for (const at of points) {
      const target = path.join(os.tmpdir(), `tela-frame-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`)
      try {
        await runOnce(FFMPEG, [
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

async function readConfig() {
  const target = configPath()
  if (!target) return {}
  try {
    // Windows editors and PowerShell can add a BOM; JSON.parse rejects it.
    const text = (await fsp.readFile(target, 'utf8')).replace(/^\uFEFF/, '')
    return JSON.parse(text)
  } catch {
    return {}
  }
}

async function writeConfig(patch) {
  const target = configPath()
  if (!target) return
  const current = await readConfig()
  await fsp.mkdir(path.dirname(target), { recursive: true })
  await fsp.writeFile(target, JSON.stringify({ ...current, ...patch }, null, 2), 'utf8')
}

// Discovery must not inherit the overrides injected when starting the engine:
// the question is what tela can see on its own, not what we want it to see.
function bareEnv() {
  const env = { ...process.env }
  for (const key of ['TELA_MODELS', 'COMFYUI_MODELS', 'TELA_SPILL_DIR', 'TELA_CACHE']) delete env[key]
  return env
}

function parseVersion(stdout) {
  const match = /([0-9]+\.[0-9]+\.[0-9]+)/.exec(String(stdout))
  return match ? match[1] : String(stdout).trim()
}

const COMMON_BIN_DIRS = [
  path.join(process.env.LOCALAPPDATA || '', 'DeepSeekHarness', 'tela'),
  path.join(process.env.LOCALAPPDATA || '', 'DeepSeekHarness', 'tela', 'bin'),
  path.join(process.env.LOCALAPPDATA || '', 'tela', 'bin'),
  path.join(os.homedir(), '.tela', 'bin'),
  path.join(os.homedir(), 'tela', 'bin'),
]

async function whereIsTela() {
  try {
    const { stdout } = await runOnce('where.exe', ['tela'], { timeout: 5000, env: bareEnv() })
    const first = String(stdout).split(/\r?\n/).map((line) => line.trim()).filter(Boolean)[0]
    return first || ''
  } catch {
    return ''
  }
}

let detection = {
  exe: '', version: '', source: '',
  doctor: null,       // with the environment the engine will actually start with
  bare: null,         // what tela resolves entirely on its own
  candidates: [], checkedAt: 0, error: null,
}

async function runDoctor(exe, env) {
  try {
    const { stdout } = await runOnce(exe, ['doctor', '--json'], { timeout: 30000, env })
    return JSON.parse(stdout)
  } catch (error) {
    // doctor exits non-zero when something is missing, but still prints the report.
    if (error && error.stdout) {
      try { return JSON.parse(error.stdout) } catch { /* keep null */ }
    }
    return null
  }
}

async function detectTela() {
  await refreshPaths().catch(() => undefined)
  const config = await readConfig()
  const candidates = []
  const push = (target, source) => {
    if (!target) return
    if (candidates.some((item) => item.path.toLowerCase() === target.toLowerCase())) return
    candidates.push({ path: target, source })
  }
  push(config.exe, 'saved')
  push(await whereIsTela(), 'path')
  for (const dir of COMMON_BIN_DIRS) push(path.join(dir, 'tela.exe'), 'common')
  push(TELA_EXE, 'default')

  const found = []
  for (const candidate of candidates) {
    try {
      const stats = await fsp.stat(candidate.path)
      if (!stats.isFile()) continue
      const { stdout } = await runOnce(candidate.path, ['--version'], { timeout: 15000, env: bareEnv() })
      found.push({ path: candidate.path, source: candidate.source, version: parseVersion(stdout) })
    } catch { /* not this one */ }
  }

  if (!found.length) {
    detection = {
      exe: '', version: '', source: '', doctor: null, candidates: [], checkedAt: Date.now(),
      error: '没有找到 tela.exe',
    }
    diag('detect tela: not found')
    return detection
  }

  const chosen = found[0]
  // Expose the exe first: the default model dir is relative to where tela is
  // installed (so an install on D keeps its models on D too).
  detection = {
    exe: chosen.path,
    version: chosen.version,
    source: chosen.source,
    doctor: null,
    bare: null,
    candidates: found,
    checkedAt: Date.now(),
    error: null,
  }
  await refreshPaths().catch(() => undefined)
  // Two reports: what our startup will see, and what tela can find unaided.
  // The gap between them is exactly the "you have ComfyUI, we hid it" case.
  const doctor = await runDoctor(chosen.path, childEnv())
  const bare = await runDoctor(chosen.path, bareEnv())
  detection = {
    exe: chosen.path,
    version: chosen.version,
    source: chosen.source,
    doctor,
    bare,
    candidates: found,
    checkedAt: Date.now(),
    error: doctor ? null : 'doctor 没有返回可解析的结果',
  }
  syncToolPaths()
  if (configPath() && config.exe !== chosen.path) {
    await writeConfig({ exe: chosen.path }).catch(() => undefined)
  }
  diag(`detect tela exe=${chosen.path} source=${chosen.source} version=${chosen.version} doctor=${doctor ? 'ok' : 'missing'} bare=${bare && bare.models ? bare.models.dir : '-'}`)
  return detection
}

function detectionSummary() {
  const read = (report) => {
    const models = report && report.models ? report.models : null
    const checkpoints = models && Array.isArray(models.checkpoints) ? models.checkpoints : []
    const textEncoders = models && Array.isArray(models.text_encoders) ? models.text_encoders : []
    return {
      ok: report ? Boolean(report.ok) : null,
      modelsDir: models ? models.dir : null,
      mediaFfmpeg: report && report.media ? Boolean(report.media.ffmpeg) : null,
      mediaFfprobe: report && report.media ? Boolean(report.media.ffprobe) : null,
      vaes: models && Array.isArray(models.vaes) ? models.vaes.length : 0,
      checkpoints: checkpoints.length,
      // Main generation weights only (upscalers are checkpoints too, but they
      // are not enough to run a prompt).
      mainModels: checkpoints.filter((entry) => entry && !entry.upscaler).length,
      textEncoders: textEncoders.length,
      loras: models && Array.isArray(models.loras) ? models.loras.length : 0,
      missing: models && Array.isArray(models.missing_components) ? models.missing_components : [],
    }
  }
  const effective = read(detection.doctor)
  // The engine is started with an explicit --text-encoder path, so a missing
  // text_encoders directory is not a real problem when that file exists.
  const textEncoderFile = paths.text || TEXT_ENCODER || ''
  const textEncoderExists = Boolean(textEncoderFile) && existsSync(textEncoderFile)
  if (textEncoderExists) {
    effective.missing = effective.missing.filter((entry) => entry !== 'text_encoders')
    effective.ok = effective.missing.length === 0
  }
  return {
    exe: detection.exe,
    version: detection.version,
    source: detection.source,
    error: detection.error,
    checkedAt: detection.checkedAt,
    effective,
    bare: read(detection.bare),
    textEncoder: {
      path: textEncoderFile || null,
      exists: textEncoderExists,
      folder: path.join(paths.models || MODEL_ROOT, 'text_encoders'),
    },
    modelDir: paths.models || MODEL_ROOT,
    vaeFolder: path.join(paths.models || MODEL_ROOT, 'vae'),
    candidates: (detection.candidates || []).map((item) => ({ path: item.path, source: item.source, version: item.version })),
  }
}

async function latestRelease() {
  const res = await fetch(RELEASE_API, {
    headers: { 'User-Agent': 'dsh-tela', Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) throw new Error('GitHub 返回 ' + res.status)
  const data = await res.json()
  return {
    tag: String(data.tag_name || '').replace(/^v/, ''),
    publishedAt: data.published_at || null,
    url: data.html_url || null,
    assets: Array.isArray(data.assets)
      ? data.assets.map((item) => ({ name: String(item.name || ''), url: String(item.browser_download_url || ''), size: Number(item.size) || 0 }))
      : [],
  }
}

// ffmpeg/ffprobe ship inside the tela bundle, so follow the chosen tela.exe
// instead of assuming a fixed drive.
function syncToolPaths() {
  const dir = detection.exe ? path.dirname(detection.exe) : ''
  if (!dir) return
  if (!process.env.TELA_FFMPEG) {
    const found = firstExisting([path.join(dir, 'ffmpeg.exe'), path.join(dir, '..', 'bin', 'ffmpeg.exe')])
    if (found) FFMPEG = found
  }
  if (!process.env.TELA_FFPROBE) {
    const found = firstExisting([path.join(dir, 'ffprobe.exe'), path.join(dir, '..', 'bin', 'ffprobe.exe')])
    if (found) FFPROBE = found
  }
}

// The model the panel will hand a prompt to, read fresh each time.
function currentModel(host) {
  try {
    const owner = host && host.ctx ? host.ctx.get('agentDefaultModel') : undefined
    if (!owner) return null
    const selection = owner.currentSelection()
    if (!selection || !selection.provider || !selection.model) return null
    return { provider: selection.provider, model: selection.model }
  } catch {
    return null
  }
}

function sendJson(res, code, value) {
  const body = JSON.stringify(value)
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(body)
}

function promptSystem(kind, seconds, withImages, pipeline) {
  const end = seconds.toFixed(2)
  // Ref2VA is a different contract from FL2VA: six sections, explicit retention
  // statements, and <Picture N> placeholders that match the uploaded references.
  if (pipeline === 'ref2va') {
    const refRules = [
      '- Use the uploaded pictures: refer to them as <Picture 1>, <Picture 2>, … in the order given.',
      '- subject_definitions must describe each referenced person/prop/scene by what the picture actually shows (face, hair, wardrobe, colours, build).',
      '- retention_analysis must state, per subject, exactly what is preserved: fully_preserved / partially_preserved / attribute_transfer.',
      '- Labels are written as "<Subject 1>: …"; never invent subjects that are not in the pictures.',
      '- English only.',
    ]
    if (withImages) {
      refRules.push('- The attached images are the references; match their appearance exactly and never contradict them.')
    }
    if (kind === 'format') {
      return [
        'You reformat a user\'s prompt into the MiniMax-H3 Ref2VA prompt structure.',
        'Keep the user\'s intent and every concrete detail. Do NOT invent subjects, actions, props, locations or style the user did not write.',
        'Return only the prompt, with no preamble and no markdown fence:',
        '',
        'subject_definitions:',
        '<Subject 1>: <what <Picture 1> shows>',
        '',
        'summary:',
        '[reference generation] <one sentence describing the clip>',
        '',
        'retention_analysis:',
        '<Subject 1> (throughout [Shot 1]): <what must be preserved> from <Picture 1>.',
        '',
        'detailed_description:',
        '[Shot 1] <framing, lens, lighting, action, camera movement — 0.00–' + end + ' s in one continuous shot>',
        '',
        'overall_soundscape: <ambience implied by the scene>',
        '',
        'non_diegetic_music: N/A',
        '',
        'Rules:',
      ].concat(refRules).join('\n')
    }
    return [
      'You write prompts for the MiniMax-H3 video model (tela), Ref2VA pipeline: the clip is generated FROM the uploaded reference pictures.',
      'The user gives a rough idea, often in Chinese and only a few words. Rewrite it into ONE English prompt with exactly this structure, and return nothing else:',
      '',
      'subject_definitions:',
      '<Subject 1>: <describe <Picture 1> precisely: face, hair, wardrobe, build>',
      '',
      'summary:',
      '[reference generation] <one sentence: what happens in the clip>',
      '',
      'retention_analysis:',
      '<Subject 1> (throughout [Shot 1]): <face / wardrobe / identity> fully_preserved from <Picture 1>.',
      '',
      'detailed_description:',
      '[Shot 1] <one continuous shot, 0.00–' + end + ' s: framing, lens, light, action, camera movement>',
      '',
      'overall_soundscape: <ambience, foley, voices>',
      '',
      'non_diegetic_music: N/A',
      '',
      'Rules:',
    ].concat(refRules).join('\n')
  }
  const rules = [
    '- Time ranges start at 0.00 and end exactly at ' + end + ' s, with no gaps and no overlaps; use 2 or 3 beat ranges.',
    '- One continuous shot, no cuts, and no shot label other than [Shot 1].',
    '- overall_soundscape describes what the clip sounds like; non_diegetic_music stays N/A unless there is a score.',
    '- English only, at most 200 words.',
  ]
  if (withImages) {
    rules.push('- Keyframe images are attached and labelled: write the prompt to match what they actually show (people, wardrobe, place, light, framing). Never contradict them.')
  }
  if (kind === 'format') {
    return [
      'You reformat a user\'s prompt into the MiniMax-H3 video prompt structure.',
      'Keep the user\'s intent and every concrete detail. Do NOT invent subjects, actions, props, locations or style that the user did not write — you may only translate into English, fix grammar, and organise the text.',
      'Return only the prompt, with no preamble and no markdown fence:',
      '',
      'integrated_multimodal_description: [Shot 1] <the user\'s content, as one continuous shot>',
      '  0.00–A.AA s: <beats>',
      '  A.AA–B.BB s: <beats>',
      '  B.BB–' + end + ' s: <beats>',
      '',
      'overall_soundscape: <ambience implied by the scene>',
      '',
      'non_diegetic_music: N/A',
      '',
      'Rules:',
    ].concat(rules).join('\n')
  }
  return [
    'You write prompts for the MiniMax-H3 video model (tela). The user gives a rough idea, often in Chinese and often only a few words.',
    'Rewrite it into ONE English prompt in exactly this structure, and return nothing else — no preamble, no markdown fence:',
    '',
    'integrated_multimodal_description: [Shot 1] <one continuous shot: framing, lens, lighting, subject, camera movement>',
    '  0.00–A.AA s: <beats>',
    '  A.AA–B.BB s: <beats>',
    '  B.BB–' + end + ' s: <beats>',
    '',
    'overall_soundscape: <ambience, foley, voices>',
    '',
    'non_diegetic_music: N/A',
    '',
    'Rules:',
    '- Time ranges start at 0.00 and end exactly at ' + end + ' s, with no gaps and no overlaps; use 2 or 3 beat ranges.',
    '- One continuous shot, no cuts, and no shot label other than [Shot 1].',
    '- Concrete, filmable detail: subject, action, environment, light, colour, lens.',
  ].concat(rules).join('\n')
}

function longVideoPromptSystem(durations, withFirst) {
  const count = durations.length
  const lines = [
    'You write a long-video plan for the MiniMax-H3 video model (tela, FL2VA pipeline), split into ' + count + ' separately generated clips.',
    'The user gives a rough story idea, often in Chinese. Write one complete standard H3 prompt for EACH clip, in order.',
    'Clip 1 starts from the user-supplied first frame if any; every later clip starts from the last frame of the previous clip.',
    'Return ONLY the segmented text, no preamble and no markdown fences. Start each clip with a line exactly like "片段1：" (Chinese label + full-width colon).',
    'Each section must be in English and use exactly this structure:',
    '',
    'integrated_multimodal_description: [Shot 1] <one continuous shot: framing, lens, lighting, subject, action, camera movement>',
    '  0.00–<t1> s: <beat>',
    '  <t1>–<end> s: <beat>',
    '',
    'overall_soundscape: <ambience, foley, voices>',
    '',
    'non_diegetic_music: N/A',
    '',
    'Clip durations (time ranges must start at 0.00 and end exactly at each end time; 2 or 3 beat ranges, no gaps and no overlaps):',
    ...durations.map((seconds, index) => '  片段' + (index + 1) + ': ' + Number(seconds).toFixed(2) + ' s'),
    '',
    'Rules:',
    '- One continuous shot per clip, no cuts, and no shot labels other than [Shot 1].',
    '- Continuity: each clip from 2 onward must continue the same people, wardrobe, location, lighting, camera direction and motion from the final moment of the previous clip; never jump to a new scene or new characters.',
    '- Describe characters concretely (hair, clothing, age, build) and keep those details identical in every clip.',
    '- Concrete, filmable detail: subject, action, environment, light, colour, lens. Write the descriptive text in English; at most 200 words per section.',
    '- Spoken dialogue: keep every quoted line in the original language and wording the user used (Chinese dialogue stays Chinese inside quotes). Never translate dialogue lines into English.',
    '- The number of clips and each clip\'s duration are fixed by the values supplied below; ignore any different clip count or total duration written in the user\'s idea.',
    '- Output exactly ' + count + ' sections labelled 片段1 .. 片段' + count + '; only the markers are Chinese, the prompts themselves are English.',
  ]
  if (withFirst) {
    lines.push("- An image of clip 1's first frame is attached. Clip 1's prompt must match exactly what that image shows (people, clothing, place, light, framing). Never contradict it.")
  }
  return lines.join('\n')
}

async function readJsonBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}


// ---------------------------------------------------------------------------
// Path settings + preset builder
// ---------------------------------------------------------------------------
const SETTINGS_KEYS = ['exe', 'modelsDir', 'comfyDir', 'textEncoder', 'upscaleModel']
const TARGET_SWAP_KNOTS = '1.0,0.990476,0.965243,0.923077,0.8,0.631579,0.0'
const TARGET_EDIT_KNOTS = '1.0,0.983607,0.96,0.923077,0.857143,0.705882,0.0'
const PREFERRED_PIPELINE = { fl: 'FL2VA', ref: 'Ref2VA', remake: '', scene: '' }

function presetDirNow() {
  const exe = detection.exe || TELA_EXE
  if (!exe) throw Object.assign(new Error('还没有安装 tela：先点「一键下载并安装」'), { status: 400 })
  return path.join(path.dirname(exe), '..', 'presets')
}

async function walkSafetensors(dir, out, depth = 0, limit = 1200) {
  if (depth > 6 || out.length >= limit) return
  let entries = []
  try { entries = await fsp.readdir(dir, { withFileTypes: true }) } catch { return }
  for (const entry of entries) {
    if (out.length >= limit) return
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) await walkSafetensors(full, out, depth + 1, limit)
    else if (entry.isFile() && /\.safetensors$/i.test(entry.name)) out.push(full)
  }
}

function rootPos(file, root) {
  if (!root) return false
  const a = path.resolve(file).toLowerCase()
  const b = path.resolve(root).toLowerCase()
  return a === b || a.startsWith(b + path.sep)
}

async function listSafetensors(kind) {
  const sub = kind === 'lora' ? 'loras' : 'diffusion_models'
  const roots = [paths.models, paths.comfy].filter(Boolean)
  const seen = new Set()
  const rows = []
  for (const root of roots) {
    const files = []
    await walkSafetensors(path.join(root, sub), files)
    for (const file of files) {
      const key = file.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      let bytes = 0
      try { bytes = (await fsp.stat(file)).size } catch { /* unreadable */ }
      rows.push({
        name: path.basename(file),
        path: file,
        root: rootPos(file, paths.models) ? 'tela' : 'comfy',
        bytes,
      })
    }
  }
  rows.sort((a, b) => a.name.localeCompare(b.name))
  return rows
}

// Values written with a bare filename travel between machines; absolute paths
// only survive on this one, so we prefer filenames whenever the file lives in a
// known model root.
function portableValue(file) {
  // Only tela's own model root is guaranteed to be scanned by tela; files in a
  // ComfyUI root stay absolute (the directory is machine-specific anyway).
  if (paths.models && rootPos(file, paths.models)) return path.basename(file)
  return file
}

function parsePresetText(text) {
  const keys = {}
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const at = line.indexOf('=')
    if (at < 1) continue
    keys[line.slice(0, at).trim()] = line.slice(at + 1).trim()
  }
  return keys
}

function knotsValid(value) {
  const parts = String(value || '').split(',').map((item) => Number(item.trim()))
  if (parts.length < 2 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 1)) return false
  if (Math.abs(parts[parts.length - 1]) > 1e-9) return false
  for (let i = 1; i < parts.length; i += 1) if (parts[i] > parts[i - 1] + 1e-9) return false
  return true
}

function buildPresetText(target, keys) {
  const order = ['remake', 'checkpoint', 'lora', 'sampler', 'cfg', 'knots', 'audio', 'megapixels', 'keyframe-until', 'spark']
  const lines = ['# name: ' + TARGET_LABELS[target] + '（dsh 工作台）', '# 由插件的预设配置生成，可直接修改']
  const done = new Set()
  for (const key of order) {
    if (keys[key] === undefined) continue
    lines.push(key + '=' + keys[key])
    done.add(key)
  }
  for (const key of Object.keys(keys)) {
    if (done.has(key)) continue
    lines.push(key + '=' + keys[key])
  }
  return lines.join('\r\n') + '\r\n'
}

async function presetConfigFor(target) {
  const file = await resolveTargetFile(target)
  let keys = {}
  if (file && existsSync(file)) {
    try { keys = parsePresetText(await fsp.readFile(file, 'utf8')) } catch { /* keep empty */ }
  }
  const models = await listSafetensors('model')
  const loras = await listSafetensors('lora')
  // `lora=path:strength:fold` — Windows drive colons mean we must split from
  // the right, not on every colon.
  let loraFile = 'none'
  let loraStrength = '1.0'
  const loraRaw = String(keys.lora || 'none')
  if (loraRaw !== 'none') {
    const match = /^(.+):([0-9.]+)(?::[A-Za-z]+)?$/.exec(loraRaw)
    if (match) { loraFile = match[1]; loraStrength = match[2] } else { loraFile = loraRaw }
  }
  const preferred = PREFERRED_PIPELINE[target]
  const hintName = preferred.toLowerCase()
  for (const row of models) {
    const name = row.name.toLowerCase()
    row.looksLike = preferred
      ? name.includes(hintName)
      : (target === 'remake' ? /viggle/i.test(name) && /swap/i.test(name)
        : /viggle/i.test(name) && /edit/i.test(name))
  }
  return {
    target,
    label: TARGET_LABELS[target],
    file,
    exists: Boolean(file && existsSync(file)),
    keys,
    loraFile,
    loraStrength,
    models,
    loras,
    textEncoder: paths.text || '',
    fixed: target === 'remake' || target === 'scene',
  }
}

async function resolveTargetFile(target) {
  const names = TARGET_PRESET_NAMES[target]
  if (!names) return ''
  const targets = await resolveTargets()
  const row = targets.find((item) => item.id === target)
  if (row && row.preset) return row.preset
  return path.join(presetDirNow(), names[0])
}

async function savePresetFromForm(target, body) {
  const names = TARGET_PRESET_NAMES[target]
  if (!names) throw Object.assign(new Error('未知页签'), { status: 400 })
  const file = await resolveTargetFile(target)
  let checkpoint = String(body.checkpoint || '').trim()
  if (!checkpoint) throw Object.assign(new Error('请选择模型'), { status: 400 })
  let checkpointFile = checkpoint
  if (!existsSync(checkpointFile)) {
    const models = await listSafetensors('model')
    const found = models.find((row) => row.path.toLowerCase() === checkpoint.toLowerCase())
      || models.find((row) => row.name.toLowerCase() === path.basename(checkpoint).toLowerCase())
    if (!found) throw Object.assign(new Error('找不到模型文件：' + checkpoint), { status: 400 })
    checkpointFile = found.path
  }
  const keys = {}
  keys.checkpoint = body.keepAbsolute ? checkpointFile : portableValue(checkpointFile)
  if (target === 'remake' || target === 'scene') {
    keys.remake = 'on'
    keys.lora = 'none'
    keys.sampler = 'euler'
    keys.cfg = '1.0'
    keys.knots = target === 'remake' ? TARGET_SWAP_KNOTS : TARGET_EDIT_KNOTS
    keys.audio = 'forced'
    keys.megapixels = '0.38'
    keys['keyframe-until'] = '0.9'
    keys.spark = 'on'
  } else {
    const lora = String(body.lora === undefined ? '' : body.lora).trim()
    if (lora && lora !== 'none') {
      let loraFile = lora
      if (!existsSync(loraFile)) {
        const loras = await listSafetensors('lora')
        const found = loras.find((row) => row.path.toLowerCase() === lora.toLowerCase())
          || loras.find((row) => row.name.toLowerCase() === path.basename(lora).toLowerCase())
        if (!found) throw Object.assign(new Error('找不到 LoRA 文件：' + lora), { status: 400 })
        loraFile = found.path
      }
      const strength = Number(body.loraStrength)
      const strengthText = Number.isFinite(strength) && strength > 0 ? String(strength) : '1.0'
      keys.lora = portableValue(loraFile) + ':' + strengthText + ':fold'
    } else if (body.lora === 'none') {
      keys.lora = 'none'
    }
    if (body.sampler) keys.sampler = String(body.sampler)
    if (body.cfg !== undefined && String(body.cfg).trim() !== '' && Number.isFinite(Number(body.cfg))) {
      keys.cfg = String(Number(body.cfg))
    }
    if (body.knots !== undefined && String(body.knots).trim() !== '') {
      if (!knotsValid(body.knots)) throw Object.assign(new Error('knots 格式不对：必须递减并以 0 结尾'), { status: 400 })
      keys.knots = String(body.knots).replace(/\s+/g, '')
    }
    if (body.spark !== undefined) keys.spark = body.spark ? 'on' : 'off'
  }
  // Keep unrelated existing keys (e.g. shift) so power users do not lose them.
  const previous = existsSync(file) ? parsePresetText(await fsp.readFile(file, 'utf8')) : {}
  for (const key of Object.keys(previous)) {
    if (keys[key] === undefined && !['remake', 'checkpoint', 'lora', 'sampler', 'cfg', 'knots', 'audio', 'megapixels', 'keyframe-until', 'spark'].includes(key)) {
      keys[key] = previous[key]
    }
  }
  await fsp.mkdir(path.dirname(file), { recursive: true })
  await fsp.writeFile(file, buildPresetText(target, keys), 'utf8')
  diag('preset saved target=' + target + ' file=' + file)
  return { file, keys }
}


// ---------------------------------------------------------------------------
// One-click tela install (Windows)
// ---------------------------------------------------------------------------

async function pickFolder() {
  const script = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
    "$d.Description = '选择安装文件夹'",
    "if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }",
  ].join('; ')
  try {
    const { stdout } = await runOnce('powershell.exe', ['-NoProfile', '-STA', '-Command', script], { timeout: 300000 })
    return String(stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || ''
  } catch {
    return ''
  }
}
async function findFileInTree(dir, fileName, depth = 0) {
  if (depth > 5) return ''
  let entries = []
  try { entries = await fsp.readdir(dir, { withFileTypes: true }) } catch { return '' }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isFile() && entry.name.toLowerCase() === fileName.toLowerCase()) return full
    if (entry.isDirectory()) {
      const hit = await findFileInTree(full, fileName, depth + 1)
      if (hit) return hit
    }
  }
  return ''
}

async function detectCudaTag() {
  try {
    const { stdout } = await runOnce('nvidia-smi', ['--query-gpu=driver_version', '--format=csv,noheader'], { timeout: 8000 })
    const major = Number(String(stdout).trim().split('.')[0]) || 0
    return major >= 580 ? 'cu134' : 'cu128'
  } catch {
    return 'cu128'
  }
}

const telaInstall = {
  running: false, stage: '', percent: 0, received: 0, total: 0,
  asset: '', version: '', error: '', cancel: false, finishedAt: 0,
}

const FFMPEG_SOURCES = [
  { url: 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.7z', kind: '7z' },
  { url: 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip', kind: 'zip' },
  { url: 'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip', kind: 'zip' },
]

const ffmpegInstall = {
  running: false, stage: '', percent: 0, received: 0, total: 0,
  error: '', cancel: false, finishedAt: 0,
}

async function archiveSize(url) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'dsh-tela', Range: 'bytes=0-0' },
      signal: AbortSignal.timeout(30000),
    })
    const range = res.headers.get('content-range') || ''
    try { await res.body?.cancel?.() } catch { /* ignore */ }
    if (res.status !== 206) return 0
    return Number((range.split('/')[1] || '').trim()) || 0
  } catch {
    return 0
  }
}

function spawnCurlPart(url, start, end, out) {
  return spawn('curl.exe', [
    '-sS', '-L', '--fail', '--retry', '3', '--retry-delay', '2',
    '--speed-limit', '1000', '--speed-time', '60', '--max-time', '1800',
    '-r', start + '-' + end, '-o', out, url,
  ], { windowsHide: true, stdio: 'ignore' })
}

async function downloadChunks(url, target, total, cancelCheck, onProgress) {
  const count = 6
  const size = Math.ceil(total / count)
  const partsDir = target + '.parts'
  await fsp.rm(partsDir, { recursive: true, force: true })
  await fsp.mkdir(partsDir, { recursive: true })
  const children = []
  const parts = []
  try {
    for (let i = 0; i < count; i += 1) {
      const start = i * size
      const end = Math.min(total - 1, (i + 1) * size - 1)
      const out = path.join(partsDir, 'part-' + i)
      parts.push(out)
      children.push(spawnCurlPart(url, start, end, out))
    }
    const results = children.map((child) => new Promise((resolve) => {
      child.on('error', () => resolve(1))
      child.on('exit', (code) => resolve(code === null ? 1 : code))
    }))
    let codes = null
    const all = Promise.all(results).then((value) => { codes = value; return value })
    while (codes === null) {
      if (cancelCheck()) {
        for (const child of children) { try { child.kill() } catch { /* ignore */ } }
        throw new Error('已取消')
      }
      let got = 0
      for (const part of parts) {
        try { got += (await fsp.stat(part)).size } catch { /* not created yet */ }
      }
      onProgress(total ? Math.min(100, Math.round(got * 100 / total)) : 0, got)
      await Promise.race([all, new Promise((resolve) => setTimeout(resolve, 500))])
    }
    if (codes.some((code) => code !== 0)) throw new Error('分块下载失败')
    const sink = createWriteStream(target)
    try {
      for (const part of parts) {
        await new Promise((resolve, reject) => {
          const source = createReadStream(part)
          source.on('error', reject)
          source.on('end', resolve)
          source.pipe(sink, { end: false })
        })
      }
    } finally {
      await new Promise((resolve) => sink.end(() => resolve()))
    }
    const stats = await fsp.stat(target)
    if (total && stats.size !== total) throw new Error('下载大小不对')
  } finally {
    await fsp.rm(partsDir, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function downloadStream(url, target, cancelCheck, onProgress) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'dsh-tela' },
    signal: AbortSignal.timeout(30 * 60 * 1000),
  })
  if (!res.ok || !res.body) throw new Error('HTTP ' + res.status)
  const total = Number(res.headers.get('content-length')) || 0
  const reader = res.body.getReader()
  const file = createWriteStream(target)
  let got = 0
  try {
    for (;;) {
      if (cancelCheck()) throw new Error('已取消')
      const { done, value } = await reader.read()
      if (done) break
      got += value.length
      await new Promise((resolve, reject) => {
        file.write(value, (error) => (error ? reject(error) : resolve()))
      })
      onProgress(total ? Math.min(100, Math.round(got * 100 / total)) : 0, got, total)
    }
  } finally {
    await new Promise((resolve) => file.end(() => resolve()))
  }
}

async function installFfmpeg() {
  if (ffmpegInstall.running) throw Object.assign(new Error('正在安装 ffmpeg，请稍等'), { status: 409 })
  const exe = detection.exe || TELA_EXE
  if (!exe) throw Object.assign(new Error('请先安装 tela'), { status: 400 })
  const installBase = path.dirname(path.dirname(exe))
  const binDir = path.join(installBase, 'bin')
  const cacheDir = path.join(path.dirname(installBase), 'tela-install')
  const extractDir = path.join(cacheDir, 'ffmpeg-extract')
  ffmpegInstall.running = true
  ffmpegInstall.stage = '下载 ffmpeg'
  ffmpegInstall.percent = 0
  ffmpegInstall.received = 0
  ffmpegInstall.total = 0
  ffmpegInstall.error = ''
  ffmpegInstall.cancel = false
  ffmpegInstall.finishedAt = 0
  pushState(true)
  let lastError = null
  try {
    await fsp.mkdir(cacheDir, { recursive: true })
    let installed = false
    for (const source of FFMPEG_SOURCES) {
      if (ffmpegInstall.cancel) throw new Error('已取消')
      const archivePath = path.join(cacheDir, source.url.split('/').pop())
      try {
        pushLog('[ffmpeg] downloading ' + source.url)
        ffmpegInstall.stage = '下载 ffmpeg'
        ffmpegInstall.percent = 0
        ffmpegInstall.received = 0
        pushState(true)
        const total = await archiveSize(source.url)
        const onProgress = (percent, received, totalSize) => {
          ffmpegInstall.percent = percent
          ffmpegInstall.received = received
          if (totalSize) ffmpegInstall.total = totalSize
          pushState()
        }
        if (total > 0) {
          ffmpegInstall.total = total
          try {
            await downloadChunks(source.url, archivePath, total, () => ffmpegInstall.cancel, onProgress)
          } catch (error) {
            if (String((error && error.message) || '') === '已取消') throw error
            pushLog('[ffmpeg] chunked download failed: ' + String((error && error.message) || error))
            await downloadStream(source.url, archivePath, () => ffmpegInstall.cancel, onProgress)
          }
        } else {
          await downloadStream(source.url, archivePath, () => ffmpegInstall.cancel, onProgress)
        }
        if (ffmpegInstall.cancel) throw new Error('已取消')
        pushLog('[ffmpeg] downloaded -> ' + archivePath)
        ffmpegInstall.stage = '解压 ffmpeg'
        ffmpegInstall.percent = 100
        pushState(true)
        await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => undefined)
        await fsp.mkdir(extractDir, { recursive: true })
        let extracted = false
        if (source.kind === '7z') {
          try {
            await runOnce('tar.exe', ['-xf', archivePath, '-C', extractDir], { timeout: 10 * 60 * 1000 })
            extracted = true
          } catch (error) {
            pushLog('[ffmpeg] tar extract failed: ' + String((error && error.message) || error))
          }
        }
        if (!extracted) {
          await runOnce('powershell.exe', ['-NoProfile', '-Command',
            "Expand-Archive -LiteralPath '" + archivePath.replace(/'/g, "''") + "' -DestinationPath '" + extractDir.replace(/'/g, "''") + "' -Force",
          ], { timeout: 10 * 60 * 1000 })
          extracted = true
        }
        if (ffmpegInstall.cancel) throw new Error('已取消')
        const ffmpeg = await findFileInTree(extractDir, 'ffmpeg.exe')
        const ffprobe = await findFileInTree(extractDir, 'ffprobe.exe')
        if (!ffmpeg || !ffprobe) throw new Error('下载包里没有找到 ffmpeg.exe / ffprobe.exe')
        ffmpegInstall.stage = '安装 ffmpeg'
        pushState(true)
        await fsp.mkdir(binDir, { recursive: true })
        await fsp.copyFile(ffmpeg, path.join(binDir, 'ffmpeg.exe'))
        await fsp.copyFile(ffprobe, path.join(binDir, 'ffprobe.exe'))
        await runOnce(path.join(binDir, 'ffmpeg.exe'), ['-version'], { timeout: 20000 })
        await runOnce(path.join(binDir, 'ffprobe.exe'), ['-version'], { timeout: 20000 })
        await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => undefined)
        installed = true
        break
      } catch (error) {
        const message = String((error && error.message) || error)
        if (message === '已取消') throw error
        lastError = message
        pushLog('[ffmpeg] source failed (' + source.url + '): ' + message)
      }
    }
    if (!installed) throw new Error('下载 ffmpeg 失败：' + String(lastError || '没有可用的下载源'))
    ffmpegInstall.stage = '完成'
    ffmpegInstall.percent = 100
    ffmpegInstall.finishedAt = Date.now()
    pushLog('[ffmpeg] installed -> ' + binDir)
    return { ok: true, dir: binDir }
  } catch (error) {
    const message = String((error && error.message) || error)
    if (message === '已取消') {
      ffmpegInstall.stage = '已取消'
      ffmpegInstall.error = ''
    } else {
      ffmpegInstall.stage = '出错'
      ffmpegInstall.error = message
    }
    throw error
  } finally {
    ffmpegInstall.running = false
    pushState(true)
  }
}
async function installTela(requestedDir) {
  if (telaInstall.running) throw Object.assign(new Error('已经在安装了，请稍等'), { status: 409 })
  const release = await latestRelease()
  const cuda = await detectCudaTag()
  const assets = release.assets || []
  const isWin = (asset) => /windows/i.test(asset.name) && /x86_64/i.test(asset.name) && /\.zip$/i.test(asset.name)
  const asset = assets.find((item) => isWin(item) && item.name.toLowerCase().includes(cuda))
    || assets.find((item) => isWin(item) && !/cu1\d\d/i.test(item.name))
    || assets.find(isWin)
  if (!asset) throw new Error('发布页里没有找到 Windows 的压缩包')
  const outDir = String(requestedDir || '').trim()
  if (!outDir) throw Object.assign(new Error('请先选择安装目录（建议选空间大的盘，比如 D 盘）'), { status: 400 })
  // Keep the download next to where the program goes, never on C just because
  // the default profile lives there.
  const installRoot = path.join(path.dirname(outDir), 'tela-install')
  const zipPath = path.join(installRoot, asset.name)
  telaInstall.running = true
  telaInstall.stage = '下载中'
  telaInstall.percent = 0
  telaInstall.received = 0
  telaInstall.total = asset.size || 0
  telaInstall.asset = asset.name
  telaInstall.version = ''
  telaInstall.error = ''
  telaInstall.cancel = false
  telaInstall.finishedAt = 0
  pushLog('[tela] downloading ' + asset.name + ' (' + Math.round((asset.size || 0) / 1048576) + ' MB)')
  pushState(true)
  let file = null
  try {
    await fsp.mkdir(installRoot, { recursive: true })
    const response = await fetch(asset.url, {
      headers: { 'User-Agent': 'dsh-tela' },
      signal: AbortSignal.timeout(30 * 60 * 1000),
    })
    if (!response.ok || !response.body) throw new Error('下载失败：HTTP ' + response.status)
    const total = Number(response.headers.get('content-length')) || asset.size || 0
    telaInstall.total = total
    const reader = response.body.getReader()
    file = createWriteStream(zipPath)
    const writeChunk = (chunk) => new Promise((resolve, reject) => {
      file.write(chunk, (error) => (error ? reject(error) : resolve()))
    })
    let lastPush = 0
    for (;;) {
      if (telaInstall.cancel) throw new Error('已取消')
      const { done, value } = await reader.read()
      if (done) break
      await writeChunk(value)
      telaInstall.received += value.length
      telaInstall.percent = total ? Math.min(100, Math.round(telaInstall.received * 100 / total)) : 0
      const now = Date.now()
      if (now - lastPush > 800) { lastPush = now; pushState() }
    }
    await new Promise((resolve, reject) => file.end((error) => (error ? reject(error) : resolve())))
    file = null
    if (telaInstall.cancel) throw new Error('已取消')
    pushLog('[tela] downloaded -> ' + zipPath)
    telaInstall.stage = '解压中'
    telaInstall.percent = 100
    pushState(true)
    await fsp.mkdir(outDir, { recursive: true })
    await runOnce('powershell.exe', ['-NoProfile', '-Command',
      "Expand-Archive -LiteralPath '" + zipPath.replace(/'/g, "''") + "' -DestinationPath '" + outDir.replace(/'/g, "''") + "' -Force",
    ], { timeout: 10 * 60 * 1000 })
    if (telaInstall.cancel) throw new Error('已取消')
    pushLog('[tela] extracted -> ' + outDir)
    telaInstall.stage = '验证中'
    pushState(true)
    const exe = await findFileInTree(outDir, 'tela.exe')
    if (!exe) throw new Error('压缩包里没有找到 tela.exe')
    const { stdout } = await runOnce(exe, ['--version'], { timeout: 20000 })
    const version = parseVersion(stdout)
    await writeConfig({ exe, installDir: outDir })
    await detectTela()
    // tela needs ffmpeg/ffprobe for probing clips and muxing audio. Install them
    // next to tela.exe as part of the same one-click setup so a non-technical
    // user never has to fetch binaries by hand.
    const media = detection.doctor && detection.doctor.media ? detection.doctor.media : null
    if (!media || !media.ffmpeg || !media.ffprobe) {
      telaInstall.stage = '下载并安装 ffmpeg'
      pushState(true)
      try {
        await installFfmpeg()
        await detectTela()
        probeCache.clear()
        realFrameCache.clear()
      } catch (ffmpegError) {
        pushLog('[tela] ffmpeg install failed: ' + String((ffmpegError && ffmpegError.message) || ffmpegError))
      }
    }
    telaInstall.stage = '完成'
    telaInstall.version = version
    telaInstall.percent = 100
    telaInstall.finishedAt = Date.now()
    pushLog('[tela] installed ' + exe + ' v' + version)
    return { ok: true, exe, version, dir: path.dirname(exe), release: release.tag, asset: asset.name }
  } catch (error) {
    const message = String((error && error.message) || error)
    if (message === '已取消') {
      telaInstall.stage = '已取消'
      telaInstall.error = ''
    } else {
      telaInstall.stage = '出错'
      telaInstall.error = message
    }
    throw error
  } finally {
    if (file) { try { file.destroy() } catch { /* ignore */ } }
    telaInstall.running = false
    pushState(true)
  }
}
async function handle(req, res, host) {
  const url = new URL(req.url, 'http://127.0.0.1')
  const sub = url.pathname.slice(ROUTE.length)
  const method = req.method || 'GET'
  // Cheap after the first call; guarantees profile paths exist before any route
  // that needs them runs.
  await ensureProfileDir().catch(() => '')
  await refreshPaths().catch(() => undefined)

  // One long-lived connection replaces polling: the Host pushes engine status and
  // job progress as they change, and sends a comment every 20 s to keep it open.
  if (sub === '/events' && method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    res.write(': connected\n\n')
    sseClients.add(res)
    diag(`sse connected (clients=${sseClients.size})`)
    const drop = () => {
      if (sseClients.delete(res)) diag(`sse closed (clients=${sseClients.size})`)
    }
    res.on('close', drop)
    res.on('error', drop)
    try { res.write(`data: ${JSON.stringify(quickState())}\n\n`) } catch { drop() }
    return undefined
  }

  if (sub === '/state' && method === 'GET') {
    // A failed probe must never rewrite durable state: the engine keeps 21 GB
    // pinned and /health can miss a 2.5 s deadline under load, which used to
    // flip a live engine to "stopped" and disable the submit button forever.
    // An adopted engine has no child handle, so the process check has to include it.
    const live = Boolean(engine.child || engine.adopted)
    const snapshot = live ? await health() : null
    // `starting` means "never became ready yet". Once it has, a missed health
    // probe (the engine holds ~21 GB and the probe has a 2.5 s budget) must not
    // send the panel back to the loading state.
    const status = !live ? 'stopped' : (snapshot && snapshot.ready ? 'ready' : (engine.readyAt ? 'ready' : 'starting'))
    const probeStale = Boolean(live && !snapshot && engine.readyAt)
    if (snapshot && snapshot.ready && !engine.readyAt) engine.readyAt = Date.now()
    if (status === 'ready' && engine.status !== 'ready') engine.status = 'ready'
    // Cross-check the preset's checkpoint against what the engine actually
    // serves; they can differ when a preset omits `checkpoint=`.
    if (status === 'ready' && !engine.session.served) {
      try {
        const served = await fetch(`${BASE}/v1/models`, { signal: AbortSignal.timeout(2000) })
        if (served.ok) {
          const payload = await served.json()
          const list = Array.isArray(payload) ? payload : (payload && Array.isArray(payload.data) ? payload.data : [])
          const first = list[0]
          engine.session.served = (first && (first.id || first.name)) || ''
        }
      } catch { /* endpoint is optional */ }
    }

    // This route is the panel's only feed, so unfinished jobs have to be pulled
    // here: nothing else asks the engine for progress, and a cached snapshot
    // would freeze every row at "排队 0%" while the render actually finishes.
    const unfinished = [...jobs.values()].filter((job) => {
      const state = job.snapshot && job.snapshot.status
      return state !== 'completed' && state !== 'failed'
    })
    if (live) {
      await Promise.all(unfinished.slice(0, 12).map((job) => pollJob(job.id).catch(() => undefined)))
    }

    return sendJson(res, 200, {
      engine: {
        status,
        version: await installedVersion(),
        model: currentModel(host),
        configFile: profileDir() ? path.join(profileDir(), 'cordis.patch.yml') : null,
        running: Boolean(engine.child || engine.adopted),
        parked: Boolean(engine.parked),
        adopted: Boolean(engine.adopted),
        healthOnline: Boolean(snapshot),
        probeStale,
        canSubmit: Boolean(live && ((snapshot && snapshot.ready) || engine.readyAt)),
        port: PORT,
      readyAt: engine.readyAt,
      startedAt: engine.startedAt,
      error: engine.error,
      health: snapshot,
      session: engine.session,
        preset: await resolvePreset(),
        resources: await resolveResources(),
        presets: await listPresets(),
      targets: await resolveTargets(),
        presetDir: userPresetsDir() || null,
        exe: detection.exe || TELA_EXE,
        models: paths.models,
        output: OUTPUT_DIR,
        detected: detectionSummary(),
        install: {
          running: telaInstall.running, stage: telaInstall.stage, percent: telaInstall.percent,
          received: telaInstall.received, total: telaInstall.total, asset: telaInstall.asset,
          version: telaInstall.version, error: telaInstall.error, finishedAt: telaInstall.finishedAt,
        },
        ffmpegInstall: {
          running: ffmpegInstall.running, stage: ffmpegInstall.stage, percent: ffmpegInstall.percent,
          received: ffmpegInstall.received, total: ffmpegInstall.total, error: ffmpegInstall.error,
          finishedAt: ffmpegInstall.finishedAt,
        },
      },
      jobs: [...jobs.values()].map((job) => ({
        id: job.id,
        source: job.source,
        name: job.name,
        seed: job.seed,
        seedRandom: Boolean(job.seedRandom),
        size: job.size,
        frames: job.frames,
        seconds: job.seconds,
        promptHead: job.promptHead,
        first: job.first,
        last: job.last,
        refs: job.refs || [],
        createdAt: job.createdAt,
        completedAt: job.snapshot && job.snapshot.completed_at ? job.snapshot.completed_at * 1000 : null,
        savedTo: job.savedTo,
        status: job.snapshot?.status || 'queued',
        progress: job.snapshot?.progress ?? 0,
        elapsed: job.snapshot?.elapsed_s ?? 0,
        error: job.snapshot?.error || null,
      })),
      outputs: await listOutputsWithProbe(),
      outputDir: OUTPUT_DIR,
      autoSave: autoSaveEnabled,
      upscales: upscaleSnapshot(),
      longFilm: longFilmSnapshot(),
      sys: await sampleSystem().catch(() => null),
      log: engine.log.slice(-200),
    })
  }

  if (sub === '/engine/start' && method === 'POST') {
    try {
      const result = await startEngine()
      return sendJson(res, 200, result)
    } catch (error) {
      return sendJson(res, error.status || 500, { error: String((error && error.message) || error) })
    }
  }

  if (sub === '/engine/stop' && method === 'POST') {
    const result = await stopEngine()
    return sendJson(res, 200, result)
  }

  if (sub === '/jobs' && method === 'POST') {
    // An adopted engine has no child handle but is perfectly usable.
    const live = Boolean(engine.child || engine.adopted)
    const snapshot = live ? await health() : null
    if (!snapshot || !snapshot.ready) {
      diag(`jobs rejected child=${Boolean(engine.child)} adopted=${Boolean(engine.adopted)} health=${Boolean(snapshot)}`)
      return sendJson(res, 409, {
        error: live ? '引擎还在加载权重，稍等它就绪' : '引擎没有在运行，先点「启动引擎」',
      })
    }
    const body = await readJsonBody(req)
    diag(`jobs submit first=${body.first || '-'} last=${body.last || '-'} size=${body.size} frames=${body.frames} prompt=${String(body.prompt || '').length}ch`)
    try {
      const record = await submitJob(body)
      diag(`jobs accepted id=${record.id}`)
      return sendJson(res, 200, record)
    } catch (error) {
      diag(`jobs failed: ${String(error && error.message || error)}`)
      throw error
    }
  }

  // Long video prompt plan: one text-only LLM call writes a whole segmented
  // story (片段1 / 片段2 ...), which the panel splits into per-clip prompts.
  if (sub === '/long-video/prompt' && method === 'POST') {
    const body = await readJsonBody(req)
    const idea = String(body.idea || '').trim()
    if (!idea) return sendJson(res, 400, { error: '先在「整体想法」里写一句或一段故事' })
    const durations = (Array.isArray(body.durations) ? body.durations : []).map((value) => {
      const seconds = Number(value)
      return Math.max(0.2, Math.min(60, Number.isFinite(seconds) ? seconds : 5))
    })
    if (durations.length < 2) return sendJson(res, 400, { error: '至少要有 2 个片段' })
    if (durations.length > 12) return sendJson(res, 400, { error: '片段太多，最多 12 段' })
    const llm = host && host.ctx ? host.ctx.get('llm') : undefined
    const selection = currentModel(host)
    if (!llm || !selection) return sendJson(res, 503, { error: '这个 DSH 里没有可用的对话模型' })
    const firstFile = String(body.first || '').trim()
    const content = [{ type: 'text', text: idea }]
    let imagesSent = 0
    let imageNote = null
    if (firstFile && existsSync(firstFile)) {
      try {
        const attachments = host.ctx.get('attachments')
        const info = typeof llm.resolveModelInfo === 'function'
          ? await llm.resolveModelInfo(selection.provider, selection.model).catch(() => null)
          : null
        const vision = Boolean(info && Array.isArray(info.inputModalities) && info.inputModalities.includes('image'))
        if (!attachments) {
          imageNote = '没有附件服务，只用了文字'
        } else if (!vision) {
          imageNote = '当前模型不支持读图，只用了文字'
        } else {
          const bytes = await fsp.readFile(firstFile)
          const ext = path.extname(firstFile).toLowerCase()
          const mediaType = ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg')
          const ref = await attachments.saveImage({ data: bytes, mediaType, name: path.basename(firstFile) })
          content.push({ type: 'text', text: '第 1 段首帧：' })
          content.push({ type: 'image', attachment: ref })
          imagesSent = 1
        }
      } catch (error) {
        imageNote = '首帧图片没能发给模型：' + String((error && error.message) || error)
      }
    }
    let text = ''
    try {
      for await (const chunk of llm.stream({
        provider: selection.provider,
        model: selection.model,
        system: longVideoPromptSystem(durations, imagesSent > 0),
        messages: [{ role: 'user', content }],
        temperature: 0.7,
        maxTokens: Math.min(6000, 600 + durations.length * 900),
      })) {
        if (chunk.type === 'text-delta') text += chunk.text
        if (chunk.type === 'finish' && chunk.reason && chunk.reason.kind === 'error') {
          throw new Error((chunk.reason.failure && chunk.reason.failure.message) || '模型调用失败')
        }
      }
    } catch (error) {
      diag(`long-video prompt failed: ${String((error && error.message) || error)}`)
      throw error
    }
    if (!text.trim()) return sendJson(res, 502, { error: '模型没有返回内容' })
    diag(`long-video prompt ${selection.provider}/${selection.model} segments=${durations.length} in=${idea.length} out=${text.length} images=${imagesSent}${imageNote ? ' note=' + imageNote : ''}`)
    return sendJson(res, 200, {
      text: text.trim(),
      provider: selection.provider,
      model: selection.model,
      segments: durations.length,
      images: imagesSent,
      note: imageNote,
    })
  }

  // Long video: run the segment list in order, chaining the last frame of each
  // clip into the next shot's first frame, then merge everything at the end.
  if (sub === '/long-film/start' && method === 'POST') {
    const live = Boolean(engine.child || engine.adopted)
    const snapshot = live ? await health() : null
    if (!snapshot || !snapshot.ready) {
      return sendJson(res, 409, {
        error: live ? '引擎还在加载权重，等它就绪' : '引擎没有在运行，先点「启动引擎」',
      })
    }
    if (longFilm.running) return sendJson(res, 409, { error: '已经有一条长视频在跑' })
    const body = await readJsonBody(req)
    const shots = Array.isArray(body.shots) ? body.shots : []
    if (shots.length < 2) return sendJson(res, 400, { error: '至少需要 2 个片段，每段都要有提示词' })
    for (let i = 0; i < shots.length; i += 1) {
      if (!String(shots[i].prompt || '').trim()) {
        return sendJson(res, 400, { error: '第 ' + (i + 1) + ' 段没有提示词' })
      }
      if (!shots[i].size || !shots[i].frames) {
        return sendJson(res, 400, { error: '第 ' + (i + 1) + ' 段缺少尺寸或帧数' })
      }
    }
    const result = await startLongFilm(shots, String(body.name || '').trim(), body.lang)
    return sendJson(res, 200, result)
  }

  if (sub === '/long-film/cancel' && method === 'POST') {
    if (!longFilm.running) return sendJson(res, 400, { error: '现在没有在跑长视频' })
    longFilm.cancelRequested = true
    pushState(true)
    return sendJson(res, 200, longFilmSnapshot())
  }

  // Read-only: compare the installed binary with the latest GitHub release.
  if (sub === '/update' && method === 'GET') {
    const installed = await installedVersion()
    let latest = null
    let error = null
    try {
      latest = await latestRelease()
    } catch (failure) {
      error = String((failure && failure.message) || failure)
   }
    const upToDate = Boolean(installed && latest && latest.tag && installed === latest.tag)
    diag(`update check installed=${installed} latest=${latest && latest.tag} error=${error || '-'}`)
    return sendJson(res, 200, {
      installed,
      latest: latest ? latest.tag : null,
      publishedAt: latest ? latest.publishedAt : null,
      url: latest ? latest.url : null,
      upToDate,
      error,
    })
  }

  // Client-side capability probe: the page reports what it actually resolved.
  if (sub === '/diag' && method === 'POST') {
    const body = await readJsonBody(req)
    diag(`client diag: ${String(body && body.text || '').slice(0, 400)}`)
    return sendJson(res, 200, { ok: true })
  }

  // Re-run discovery: the user may have installed or moved tela since load.
  if (sub === '/scan' && method === 'POST') {
    await detectTela()
    return sendJson(res, 200, { detected: detectionSummary() })
  }

  if (sub === '/upscalers' && method === 'GET') {
    const config = await readConfig().catch(() => ({}))
    const vaePath = findRelayVae(2) || ''
    return sendJson(res, 200, {
      items: await findUpscalers(),
      vae: {
        path: vaePath,
        expected: path.join(paths.models || MODEL_ROOT, 'vae', 'relayvsr_flash_vae_x2_fp32.safetensors'),
      },
      configured: {
        model: config.upscaleModel || '',
        modelsDir: paths.models || '',
      },
      vramTotalMB: sysCache.value ? sysCache.value.vramTotalMB : null,
    })
  }

  if (sub === '/upscale' && method === 'POST') {
    const body = await readJsonBody(req)
    try {
      const started = await enqueueUpscales({
        sources: body.sources || body.source,
        modelId: body.modelId,
        scale: Number(body.scale) || 2,
      })
      return sendJson(res, 200, started)
    } catch (error) {
      return sendJson(res, error.status || 500, { error: String((error && error.message) || error) })
    }
  }

  if (sub === '/upscale/cancel' && method === 'POST') {
    const body = await readJsonBody(req)
    const record = upscales.get(String(body.id || ''))
    if (!record) return sendJson(res, 404, { error: '没有这条超分任务' })
    // An adopted orphan has no handle here; marking it failed would lie while the
    // GPU keeps working.
    if (record.status === 'orphan' || !record.child) {
      if (record.status === 'orphan') {
        return sendJson(res, 409, { error: '这是上次会话遗留的进程，面板无法取消：请在任务管理器结束 tela.exe' })
      }
    }
    if (record.child) {
      try { record.child.kill() } catch { /* already gone */ }
    }
    record.cancelled = true
    record.status = 'failed'
    record.error = '已取消'
    pushState(true)
    return sendJson(res, 200, { id: record.id, status: record.status })
  }

  // Manual equivalent of the idle policy: park the weights, keep the process.
  if (sub === '/free' && method === 'POST') {
    if (!(engine.child || engine.adopted)) return sendJson(res, 409, { error: '引擎没有在运行' })
    try {
      const upstream = await fetch(`${BASE}/free`, { method: 'POST', signal: AbortSignal.timeout(60000) })
      engine.parked = true
      lastAction = Date.now()
      pushState(true)
      diag(`manual free: engine parked (http ${upstream.status})`)
      return sendJson(res, 200, { parked: true, ok: upstream.ok })
    } catch (error) {
      return sendJson(res, 502, { error: '释放失败：' + String((error && error.message) || error) })
    }
  }

  // Remember which preset to start with. Takes effect on the next engine start.
  if (sub === '/preset' && method === 'POST') {
    const body = await readJsonBody(req)
    const target = String(body.path || '')
    if (!target || !existsSync(target)) return sendJson(res, 400, { error: '这个预设文件不存在' })
    await writeConfig({ preset: target })
    diag(`preset selected ${target}`)
    return sendJson(res, 200, { preset: target })
  }

  if (sub === '/settings' && method === 'GET') {
    const config = await readConfig()
    return sendJson(res, 200, {
      settings: {
        exe: config.exe || '',
        modelsDir: config.modelsDir || '',
        comfyDir: config.comfyDir || '',
        textEncoder: config.textEncoder || '',
        upscaleModel: config.upscaleModel || '',
      },
      effective: { ...paths },
      detected: {
        exe: detection.exe || '',
        version: detection.version || '',
        modelsDir: detection.doctor && detection.doctor.models ? detection.doctor.models.dir : '',
      },
    })
  }

  if (sub === '/settings' && method === 'POST') {
    const body = await readJsonBody(req)
    const patch = {}
    for (const key of SETTINGS_KEYS) {
      if (!(key in body)) continue
      const value = String(body[key] || '').trim()
      if (value) {
        let stats = null
        try { stats = await fsp.stat(value) } catch { stats = null }
        if (!stats) {
          return sendJson(res, 400, { error: key + ' 指向的路径不存在：' + value })
        }
        const wantsDir = key === 'modelsDir' || key === 'comfyDir'
        if (wantsDir && !stats.isDirectory()) {
          return sendJson(res, 400, { error: key + ' 要填文件夹，不是文件：' + value })
        }
        if (!wantsDir && !stats.isFile()) {
          return sendJson(res, 400, { error: key + ' 要填文件，不是文件夹：' + value })
        }
      }
      patch[key] = value
    }
    await writeConfig(patch)
    await refreshPaths()
    // Saving paths is an explicit user action, so re-read the environment in
    // the same breath: the warnings and counts below then always match the
    // paths that were just saved instead of mixing old doctor output with new
    // paths (which made half the warnings disappear until a manual rescan).
    await detectTela()
    diag(`settings updated models=${paths.models} comfy=${paths.comfy || '-'} text=${paths.text || '-'}`)
    return sendJson(res, 200, { effective: { ...paths }, detected: detectionSummary() })
  }

  if (sub === '/preset-config' && method === 'GET') {
    const target = String(url.searchParams.get('target') || 'fl')
    if (!TARGET_PRESET_NAMES[target]) return sendJson(res, 400, { error: '未知页签：' + target })
    return sendJson(res, 200, await presetConfigFor(target))
  }

  // Native file picker: the browser cannot reveal a real path, so the Host
  // opens a Windows dialog and returns the chosen file.
  if (sub === '/pick-file' && method === 'POST') {
    const body = await readJsonBody(req)
    const kind = String(body.kind || 'model')
    if (kind === 'folder') {
      return sendJson(res, 200, { path: await pickFolder() })
    }
    const filter = kind === 'safetensors'
      ? '模型 (*.safetensors)|*.safetensors|所有文件 (*.*)|*.*'
      : '所有文件 (*.*)|*.*'
    const startDir = kind === 'video' ? INPUT_DIR : (paths.models || MODEL_ROOT)
    const escaped = (value) => String(value || '').replace(/'/g, "''")
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$d = New-Object System.Windows.Forms.OpenFileDialog',
      "$d.Title = '选择文件'",
      "$d.Filter = '" + filter.replace(/'/g, "''") + "'",
      startDir && existsSync(startDir) ? "$d.InitialDirectory = '" + escaped(startDir) + "'" : '',
      "if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.FileName }",
    ].filter(Boolean).join('; ')
    try {
      const { stdout } = await runOnce('powershell.exe', ['-NoProfile', '-STA', '-Command', script], { timeout: 300000 })
      const picked = String(stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || ''
      return sendJson(res, 200, { path: picked })
    } catch (error) {
      return sendJson(res, 200, { path: '', error: String((error && error.message) || error) })
    }
  }
  if (sub === '/install-tela' && method === 'POST') {
    try {
      const body = await readJsonBody(req).catch(() => ({}))
      const result = await installTela(body.dir)
      return sendJson(res, 200, result)
    } catch (error) {
      return sendJson(res, error.status || 500, { error: String((error && error.message) || error) })
    }
  }
  if (sub === '/install-tela/cancel' && method === 'POST') {
    if (telaInstall.running) telaInstall.cancel = true
    return sendJson(res, 200, { canceling: telaInstall.running })
  }
  if (sub === '/install-ffmpeg' && method === 'POST') {
    try {
      const result = await installFfmpeg()
      await detectTela()
      // Earlier probes failed while ffmpeg was missing; drop those cached
      // failures so thumbnails/durations/estimates fill in immediately.
      probeCache.clear()
      realFrameCache.clear()
      return sendJson(res, 200, result)
    } catch (error) {
      return sendJson(res, error.status || 500, { error: String((error && error.message) || error) })
    }
  }
  if (sub === '/install-ffmpeg/cancel' && method === 'POST') {
    if (ffmpegInstall.running) ffmpegInstall.cancel = true
    return sendJson(res, 200, { canceling: ffmpegInstall.running })
  }
  if (sub === '/preset-save' && method === 'POST') {
    const body = await readJsonBody(req)
    const target = String(body.target || '')
    try {
      const saved = await savePresetFromForm(target, body)
      return sendJson(res, 200, { ok: true, ...saved })
    } catch (error) {
      return sendJson(res, error.status || 400, { error: String((error && error.message) || error) })
    }
  }

  // Auto-save toggle: when on, a finished job is downloaded without asking.
  if (sub === '/autosave' && method === 'POST') {
    const body = await readJsonBody(req)
    autoSaveEnabled = Boolean(body.enabled)
    await writeConfig({ autoSave: autoSaveEnabled })
    diag(`auto-save ${autoSaveEnabled ? 'on' : 'off'}`)
    return sendJson(res, 200, { autoSave: autoSaveEnabled })
  }

  // Resource caps are start-up flags: remember them, apply on next start.
  if (sub === '/resources' && method === 'POST') {
    const body = await readJsonBody(req)
    const patch = {}
    if (body.vramBudget !== undefined) {
      if (!VRAM_CHOICES.includes(String(body.vramBudget))) {
        return sendJson(res, 400, { error: '不支持的显存上限' })
      }
      patch.vramBudget = String(body.vramBudget)
    }
    if (body.gpuLimit !== undefined) {
      const limit = Number(body.gpuLimit)
      if (!GPU_CHOICES.includes(limit)) return sendJson(res, 400, { error: '不支持的 GPU 上限' })
      patch.gpuLimit = limit
    }
    if (!Object.keys(patch).length) return sendJson(res, 400, { error: '没有要改的项' })
    await writeConfig(patch)
    diag(`resources set ${JSON.stringify(patch)}`)
    return sendJson(res, 200, await resolveResources())
  }

  // Switching pipeline means switching checkpoint, which only a restart can do.
  // One call so the tab can offer a single button.
  if (sub === '/switch' && method === 'POST') {
    const body = await readJsonBody(req)
    const target = String(body.preset || '')
    if (!target || !existsSync(target)) return sendJson(res, 400, { error: '这个预设文件不存在' })
    await writeConfig({ preset: target })
    diag(`switch preset ${path.basename(target)} + restart`)
    await stopEngine().catch(() => undefined)
    try {
      await startEngine()
    } catch (error) {
      return sendJson(res, 200, { preset: target, error: String((error && error.message) || error) })
    }
    return sendJson(res, 200, { preset: target, status: engine.status, session: engine.session })
  }

  // One rough idea in, one H3-shaped prompt out, using the model this DSH is
  // already configured with.
  if (sub === '/prompt' && method === 'POST') {
    const body = await readJsonBody(req)
    const idea = String(body.idea || '').trim()
    if (!idea) return sendJson(res, 400, { error: '先在提示词框里写一句话' })
    const seconds = Math.max(0.2, Math.min(60, Number(body.seconds) || 15))
    const kind = body.mode === 'format' ? 'format' : 'expand'
    const llm = host && host.ctx ? host.ctx.get('llm') : undefined
    const selection = currentModel(host)
    if (!llm || !selection) {
      return sendJson(res, 503, { error: '这个 DSH 里没有可用的对话模型' })
    }
    // Images go to the model as image parts when it can see them, labelled so the
    // prompt describes the actual people instead of guessing. Ref2VA sends the
    // reference pictures as <Picture N>; FL2VA sends the keyframes.
    const pipeline = body.pipeline === 'ref2va' ? 'ref2va' : 'fl2va'
    const content = [{ type: 'text', text: idea }]
    // The model cannot hear the clips, but it must know they exist so it labels
    // the speakers as <Audio 1>…<Audio N> in the prompt it writes.
    const audioRefs = Array.isArray(body.audios) ? body.audios.filter(Boolean) : []
    if (audioRefs.length) {
      const labels = audioRefs.map((_, index) => '<Audio ' + (index + 1) + '>').join('、')
      content.push({
        type: 'text',
        text: '附加信息：本次提交还带有 ' + audioRefs.length + ' 个参考音频（'
          + labels + '），用于指定说话人的音色。请在有对白的段落里用 <Audio N> 标注是谁在说话；'
          + '你听不到音频内容，不要描述声音本身。',
      })
    }
    let imagesSent = 0
    let imageNote = null
    const refList = Array.isArray(body.refs) ? body.refs.filter(Boolean) : []
    // A video reference cannot be attached as an image: stills are sent as-is and
    // clips contribute two sampled frames so the model can describe their content.
    const isClip = (file) => /\.(mp4|mov|webm)$/i.test(String(file || ''))
    const temporary = []
    let images = []
    if (pipeline === 'ref2va') {
      const stills = refList.filter((file) => !isClip(file)).slice(0, 6)
      const clips = refList.filter(isClip).slice(0, 2)
      images = stills.map((file, index) => ['<Picture ' + (index + 1) + '>', file])
      for (let index = 0; index < clips.length; index += 1) {
        const frames = await extractFrames(clips[index])
        for (const frame of frames) temporary.push(frame)
        frames.forEach((frame, order) => {
          images.push(['<Video ' + (index + 1) + '> 第 ' + (order + 1) + ' 帧', frame])
        })
      }
    } else {
      images = [['首帧', body.first], ['尾帧', body.last]].filter(([, file]) => file)
    }
    if (images.length) {
      const attachments = host.ctx.get('attachments')
      try {
        const info = typeof llm.resolveModelInfo === 'function'
          ? await llm.resolveModelInfo(selection.provider, selection.model).catch(() => null)
          : null
        const vision = Boolean(info && Array.isArray(info.inputModalities) && info.inputModalities.includes('image'))
        if (!attachments) {
          imageNote = '没有附件服务，只用了文字'
        } else if (!vision) {
          imageNote = '当前模型不支持读图，只用了文字'
        } else {
          for (const [label, file] of images) {
            const bytes = await fsp.readFile(file)
            const ext = path.extname(file).toLowerCase()
            const mediaType = ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg')
            const ref = await attachments.saveImage({ data: bytes, mediaType, name: path.basename(file) })
            content.push({ type: 'text', text: label + '：' })
            content.push({ type: 'image', attachment: ref })
            imagesSent += 1
          }
        }
      } catch (error) {
        imageNote = '图片没能发给模型：' + String((error && error.message) || error)
      }
    }
    const options = {
      provider: selection.provider,
      model: selection.model,
      system: promptSystem(kind, seconds, imagesSent > 0, pipeline),
      messages: [{ role: 'user', content }],
      temperature: 0.7,
      maxTokens: 1500,
    }
    let text = ''
    try {
      for await (const chunk of llm.stream(options)) {
        if (chunk.type === 'text-delta') text += chunk.text
        if (chunk.type === 'finish' && chunk.reason && chunk.reason.kind === 'error') {
          throw new Error((chunk.reason.failure && chunk.reason.failure.message) || '模型调用失败')
        }
      }
    } catch (error) {
      diag(`prompt expansion failed: ${String((error && error.message) || error)}`)
      throw error
    }
    // Sampled frames were only needed for this call.
    for (const file of temporary) {
      await fsp.rm(file, { force: true }).catch(() => undefined)
    }
    if (!text.trim()) return sendJson(res, 502, { error: '模型没有返回内容' })
    diag(`prompt ${kind} ${selection.provider}/${selection.model} in=${idea.length} out=${text.length} images=${imagesSent}${imageNote ? ' note=' + imageNote : ''}`)
    return sendJson(res, 200, {
      text: text.trim(),
      provider: selection.provider,
      model: selection.model,
      mode: kind,
      images: imagesSent,
      note: imageNote,
    })
  }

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
    await fsp.mkdir(INPUT_DIR, { recursive: true })
    const target = path.join(INPUT_DIR, `${Date.now()}-${raw.replace(/[^\w.\-]/g, '_')}`)
    await fsp.writeFile(target, Buffer.concat(chunks))
    diag(`upload ${raw} -> ${target} ${total}B`)
    // Send the probe back so the upscale list can show real facts for dropped
    // files, which are not part of the output folder listing.
    const probe = isVideo ? await probeClip(target) : (isAudio ? await probeAudio(target) : null)
    return sendJson(res, 200, { path: target, bytes: total, probe })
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
    const cacheDir = path.join(os.tmpdir(), 'tela-preview')
    const file = path.join(cacheDir, String(id).replace(/[^A-Za-z0-9._-]/g, '_') + '.mp4')
    if (!existsSync(file)) {
      const upstream = await fetch(`${BASE}/v1/videos/${encodeURIComponent(id)}/content`, {
        signal: AbortSignal.timeout(120000),
      })
      if (!upstream.ok || !upstream.body) {
        return sendJson(res, upstream.status === 404 ? 404 : 502, { error: '引擎没有返回这个视频' })
      }
      await fsp.mkdir(cacheDir, { recursive: true })
      await fsp.writeFile(file, Buffer.from(await upstream.arrayBuffer()))
    }
    await streamFileWithRange(req, res, file, 'video/mp4')
    return undefined
  }

  // Drop the engine-side temp file and forget the job.
  if (sub === '/discard' && method === 'POST') {
    const body = await readJsonBody(req)
    if (!body.id) return sendJson(res, 400, { error: 'missing id' })
    let engineResult = null
    try {
      const upstream = await fetch(`${BASE}/v1/videos/${encodeURIComponent(body.id)}`, {
        method: 'DELETE',
        signal: AbortSignal.timeout(15000),
      })
      engineResult = await upstream.json().catch(() => null)
    } catch (error) {
      diag(`discard engine call failed ${body.id}: ${String((error && error.message) || error)}`)
    }
    jobs.delete(body.id)
    diag(`discarded ${body.id}`)
    return sendJson(res, 200, { discarded: true, engine: engineResult })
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

  // Only files inside the output folder can be deleted this way.
  if (sub === '/delete-file' && method === 'POST') {
    const body = await readJsonBody(req)
    const target = path.resolve(String(body.path || ''))
    const root = path.resolve(OUTPUT_DIR)
    if (!target.startsWith(root + path.sep)) {
      return sendJson(res, 400, { error: '只能删除输出目录里的文件' })
    }
    try {
      await fsp.unlink(target)
      probeCache.delete(target)
      diag(`deleted ${path.basename(target)}`)
      return sendJson(res, 200, { deleted: true })
    } catch (error) {
      return sendJson(res, 404, { error: '删不掉：' + String((error && error.message) || error) })
    }
  }

  if (sub === '/delete-files' && method === 'POST') {
    const body = await readJsonBody(req)
    const list = Array.isArray(body.paths) ? body.paths : []
    const root = path.resolve(OUTPUT_DIR) + path.sep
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
    diag(`deleted ${deleted.length} file(s)${failed.length ? ', ' + failed.length + ' failed' : ''}`)
    return sendJson(res, 200, { deleted, failed })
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
    return undefined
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
    if (!existsSync(FFMPEG)) return sendJson(res, 400, { error: '没有找到 ffmpeg：' + FFMPEG })
    await fsp.mkdir(INPUT_DIR, { recursive: true })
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
    const target = await uniqueFile(INPUT_DIR, stem + suffix, '.mp4')
    const name = path.basename(target)
    try {
      await runOnce(FFMPEG, args.concat(['-y', target]), { timeout: 15 * 60 * 1000 })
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
    if (!existsSync(FFMPEG)) return sendJson(res, 400, { error: '没有找到 ffmpeg：' + FFMPEG })
    const at = Math.max(0, Number(body.at) || 0)
    // Frame index is what `pins` needs; seconds is what ffmpeg needs. Keep both.
    const frame = Number.isFinite(Number(body.frame))
      ? Math.max(0, Math.round(Number(body.frame)))
      : Math.round(at * 24)
    const seekSeconds = Number.isFinite(Number(body.frame)) ? frame / 24 : at
    await fsp.mkdir(INPUT_DIR, { recursive: true })
    const stem = safeStem(path.basename(source, path.extname(source))) || 'clip'
    const target = await uniqueFile(INPUT_DIR, `base-f${frame}`, '.png')
    const name = path.basename(target)
    try {
      await runOnce(FFMPEG, [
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
    const root = path.resolve(OUTPUT_DIR)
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
    return undefined
  }

  return sendJson(res, 404, { error: 'unknown route' })
}

// Serve a file with HTTP range support; without 206 responses the browser can
// create a video but cannot seek in it.
async function streamFileWithRange(req, res, file, contentType) {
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
export function apply(ctx) {
  ensureProfileDir().catch(() => undefined)

  // A render left over from the previous Host is adopted (never killed): the user
  // must still be able to see that something is running.
  recoverUpscaleRun().catch(() => undefined)

  // Restore the auto-save preference from the profile config.
  readConfig().then((config) => {
    if (typeof config.autoSave === 'boolean') autoSaveEnabled = config.autoSave
  }).catch(() => undefined)

  // Discovery runs once at load in the background: the panel asks for /state
  // immediately and should not wait on two child processes.
  // Profile first, so working dirs/logs never fall back to a hardcoded D:\tela.
  ensureProfileDir().then(() => {
    applyProfileDirs()
    return detectTela()
  }).catch((error) => diag(`detect failed: ${String((error && error.message) || error)}`))

  // Stop the engine when the plugin unloads: an orphaned `tela serve` keeps
  // ~14 GB of weights resident and the next start fights it for VRAM.
  ctx.effect(() => () => { stopEngine().catch(() => undefined) }, `${name}: engine cleanup`)

  // One minute is plenty for a 10/60 minute policy and costs nothing when idle.
  const idleTimer = setInterval(() => { idleTick().catch(() => undefined) }, 60000)
  idleTimer.unref?.()
  ctx.effect(() => () => { clearInterval(idleTimer) }, `${name}: idle policy`)

  // The Host pumps job progress itself and pushes it; the page never asks.
  const pump = setInterval(async () => {
    try {
      const live = Boolean(engine.child || engine.adopted)
      const unfinished = [...jobs.values()].filter((job) => {
        const state = job.snapshot && job.snapshot.status
        return state !== 'completed' && state !== 'failed'
      })
      // With nothing to watch and nothing running there is no reason to poll:
      // the page closed, the queue is empty, so stay idle until something happens.
      if (!sseClients.size && (!live || !unfinished.length)) return
      if (live && unfinished.length) {
        await Promise.all(unfinished.slice(0, 12).map((job) => pollJob(job.id).catch(() => undefined)))
      }
      // Auto-save: a finished job is downloaded before the engine can forget it.
      if (autoSaveEnabled) {
        for (const job of jobs.values()) {
          const state = job.snapshot && job.snapshot.status
          if (state !== 'completed' || job.savedTo || job.autoSaved) continue
          job.autoSaved = true
          try {
            await saveJob(job.id, job.name)
            pushLog('[auto-save] ' + (job.name || job.id))
            diag(`auto-saved ${job.id}`)
          } catch (error) {
            job.autoSaved = false
            diag(`auto-save failed ${job.id}: ${String((error && error.message) || error)}`)
          }
        }
      }
      // Telemetry only while someone is watching: one nvidia-smi spawn per 3 s.
      if (sseClients.size) await sampleSystem().catch(() => undefined)
      pushState()
    } catch (error) {
      diag(`pump error: ${String((error && error.message) || error)}`)
    }
  }, 2000)
  const ping = setInterval(() => {
    for (const client of sseClients) {
      try { client.write(': ping\n\n') } catch { sseClients.delete(client) }
    }
  }, 20000)
  pump.unref?.()
  ping.unref?.()
  ctx.effect(() => () => { clearInterval(pump); clearInterval(ping) }, `${name}: state pump`)

  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => {
      const dispose = webCtx.webServer.register({
        kind: 'prefix',
        path: ROUTE,
        handler: async (req, res) => {
          const started = Date.now()
          const heartbeat = req.method === 'GET' && /\/state(\?|$)/.test(String(req.url || ''))
          // A heartbeat is not user activity: it must never keep the engine awake,
          // and it must not fill the diagnostic log with one line every 10 s.
          if (!heartbeat) lastAction = Date.now()
          res.on('finish', () => {
            const took = Date.now() - started
            if (heartbeat && res.statusCode === 200 && took < 1000) return
            diag(`${req.method} ${req.url} -> ${res.statusCode} ${took}ms`)
          })
          try {
            await handle(req, res, { ctx })
          } catch (error) {
            diag(`handler error on ${req.method} ${req.url}: ${String(error && error.stack || error)}`)
            if (!res.headersSent) sendJson(res, 500, { error: String(error?.message || error) })
            else res.end()
          }
        },
      })
      return () => { try { dispose() } catch { /* ignore */ } }
    }, `${name}: routes`)
  })
}
