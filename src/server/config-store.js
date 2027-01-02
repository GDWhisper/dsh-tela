// Profile directory discovery, config file I/O with mutation locking, and tela binary detection.
import { existsSync, promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveMediaTool } from './ffmpeg-path.js'

export function createConfigStore(ctx) {
  const { runOnce, RELEASE_API, env, paths, engine, state, services } = ctx
  const { TELA_EXE, MODEL_ROOT, TEXT_ENCODER } = env

  // Keep working files next to the chosen tela install (the same drive the user
  // picked), falling back to the profile only when tela has not been located.
  function applyProfileDirs() {
    const exe = state.detection.exe || TELA_EXE
    const installBase = exe ? path.dirname(path.dirname(exe)) : ''
    const dir = profileDir()
    const base = installBase || (dir ? path.join(dir, 'studio-workbench') : '')
    if (!base) return
    if (!process.env.STUDIO_WORKBENCH_CACHE) state.CACHE_DIR = path.join(base, 'cache')
    if (!process.env.STUDIO_WORKBENCH_SPILL) state.SPILL_DIR = path.join(state.CACHE_DIR, 'spill')
    if (!process.env.STUDIO_WORKBENCH_OUTPUT) state.OUTPUT_DIR = path.join(base, 'output')
    if (!process.env.STUDIO_WORKBENCH_INPUT) state.INPUT_DIR = path.join(base, 'input')
    if (!process.env.STUDIO_WORKBENCH_LOG) state.DIAG_FILE = path.join(base, 'studio-workbench.log')
    if (!process.env.STUDIO_WORKBENCH_INDEX) state.INDEX_FILE = path.join(base, 'library.json')
    if (!process.env.STUDIO_WORKBENCH_HISTORY) state.HISTORY_FILE = path.join(base, 'history.json')
    if (!process.env.STUDIO_WORKBENCH_INSPIRATION) state.INSPIRATION_FILE = path.join(base, 'inspiration.json')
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
      await services.modelConfig.walkSafetensors(path.join(root, 'text_encoders'), files)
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
    syncToolPaths()
    try { await fsp.mkdir(path.dirname(state.DIAG_FILE), { recursive: true }) } catch { /* best effort */ }
    // Create the working folders up front: the first thing a fresh panel does is
    // "open output folder", and that must work before the first render.
    const workingDirs = [state.OUTPUT_DIR, state.INPUT_DIR, state.SPILL_DIR, state.CACHE_DIR]
    if (state.OUTPUT_DIR) workingDirs.push(services.engine.videoOutputDir(), services.engine.imageOutputDir())
    for (const dir of workingDirs) {
      if (!dir) continue
      try { await fsp.mkdir(dir, { recursive: true }) } catch { /* best effort */ }
    }
    const config = await readConfig()
    // Default model dir: next to the tela install so it stays on the same drive
    // the user picked (e.g. D:\Tela\model). ~/.tela/models is only the fallback
    // when tela itself has not been located yet.
    const installRoot = state.detection.exe ? path.dirname(path.dirname(state.detection.exe)) : ''
    const defaultModelDir = installRoot ? path.join(installRoot, 'model') : path.join(os.homedir(), '.tela', 'models')
    paths.models = state.detection.exe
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
      || process.env.STUDIO_WORKBENCH_TEXT_ENCODER
      || (TEXT_ENCODER && existsSync(TEXT_ENCODER) ? TEXT_ENCODER : '')
      || await findTextEncoderFile().catch(() => '')
    // Fresh users should see the folders the warnings tell them to use.
    if (state.detection.exe && paths.models) {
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
        if (/studio-workbench/.test(text)) {
          profileDirCache = path.dirname(patch)
          services.telemetry.diag(`profile dir from overlay: ${profileDirCache}`)
          return profileDirCache
        }
        if (mtime > fallbackMtime) { fallbackMtime = mtime; fallback = path.dirname(patch) }
      }
      profileDirCache = fallback
      if (fallback) services.telemetry.diag(`profile dir fallback: ${fallback}`)
      return fallback
    })()
    return profileDirProbe
  }
  function configPath() {
    const dir = profileDir()
    return dir ? path.join(dir, 'studio-workbench.json') : ''
  }
  function promptProfilesPath() {
    const dir = profileDir()
    return dir ? path.join(dir, 'studio-prompt-profiles.json') : ''
  }
  // User presets live next to the plugin config so a plugin update never touches
  // them. Anything dropped here shows up in the picker on the next load.
  function userPresetsDir() {
    const dir = profileDir()
    return dir ? path.join(dir, 'studio-presets') : ''
  }

  // `sfumato tela 0.5.20 (abi v5)` -> `0.5.20`
  async function installedVersion() {
    if (state.installedVersionCache) return state.installedVersionCache
    try {
      const { stdout } = await runOnce(state.detection.exe || TELA_EXE, ['--version'], { timeout: 15000, env: services.engine.childEnv() })
      const match = /tela\s+([0-9][^\s(]*)/i.exec(String(stdout))
      state.installedVersionCache = match ? match[1] : String(stdout).trim()
    } catch {
      state.installedVersionCache = null
    }
    return state.installedVersionCache
  }

  // --- discovery -------------------------------------------------------------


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

  let configMutationQueue = Promise.resolve()

  function withConfigMutationLock(task) {
    const next = configMutationQueue.then(task, task)
    configMutationQueue = next.catch(() => undefined)
    return next
  }

  // Mutating operations must never treat an unreadable config as an empty one:
  // writing a single preference back would otherwise erase every model version.
  async function readConfigForWrite() {
    const target = configPath()
    if (!target) return {}
    let text
    try {
      text = await fsp.readFile(target, 'utf8')
    } catch (error) {
      if (error && error.code === 'ENOENT') return {}
      throw Object.assign(new Error('读取模型配置失败：' + String((error && error.message) || error)), { status: 500 })
    }
    try {
      const parsed = JSON.parse(text.replace(/^\uFEFF/, ''))
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('配置文件顶层必须是对象')
      }
      return parsed
    } catch (error) {
      throw Object.assign(new Error('模型配置文件无法解析：' + path.basename(target)
        + '（' + String((error && error.message) || error) + '）'), { status: 500 })
    }
  }

  async function writeConfigFileUnlocked(config) {
    const target = configPath()
    if (!target) return
    await fsp.mkdir(path.dirname(target), { recursive: true })
    const temp = target + '.tmp-' + process.pid + '-' + Date.now().toString(36)
      + '-' + Math.random().toString(36).slice(2, 8)
    try {
      await fsp.writeFile(temp, JSON.stringify(config, null, 2), 'utf8')
      await fsp.rename(temp, target)
    } catch (error) {
      await fsp.rm(temp, { force: true }).catch(() => undefined)
      throw error
    }
  }

  async function writeConfig(patch) {
    return withConfigMutationLock(async () => {
      const target = configPath()
      if (!target) return
      const current = await readConfigForWrite()
      await writeConfigFileUnlocked({ ...current, ...patch })
    })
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
      state.installedVersionCache = null
      state.detection = {
        exe: '', version: '', source: '', doctor: null, candidates: [], checkedAt: Date.now(),
        error: '没有找到 tela.exe',
      }
      syncToolPaths()
      services.telemetry.diag('detect tela: not found')
      return state.detection
    }

    const chosen = found[0]
    state.installedVersionCache = chosen.version || null
    // Expose the exe first: the default model dir is relative to where tela is
    // installed (so an install on D keeps its models on D too).
    state.detection = {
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
    const doctor = await runDoctor(chosen.path, services.engine.childEnv())
    const bare = await runDoctor(chosen.path, bareEnv())
    state.detection = {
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
    services.telemetry.diag(`detect tela exe=${chosen.path} source=${chosen.source} version=${chosen.version} doctor=${doctor ? 'ok' : 'missing'} bare=${bare && bare.models ? bare.models.dir : '-'}`)
    return state.detection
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
    const effective = read(state.detection.doctor)
    // The engine is started with an explicit --text-encoder path, so a missing
    // text_encoders directory is not a real problem when that file exists.
    const textEncoderFile = paths.text || TEXT_ENCODER || ''
    const textEncoderExists = Boolean(textEncoderFile) && existsSync(textEncoderFile)
    if (textEncoderExists) {
      effective.missing = effective.missing.filter((entry) => entry !== 'text_encoders')
      effective.ok = effective.missing.length === 0
    }
    return {
      exe: state.detection.exe,
      version: state.detection.version,
      source: state.detection.source,
      error: state.detection.error,
      checkedAt: state.detection.checkedAt,
      effective,
      bare: read(state.detection.bare),
      textEncoder: {
        path: textEncoderFile || null,
        exists: textEncoderExists,
        folder: path.join(paths.models || MODEL_ROOT, 'text_encoders'),
      },
      modelDir: paths.models || MODEL_ROOT,
      vaeFolder: path.join(paths.models || MODEL_ROOT, 'vae'),
      candidates: (state.detection.candidates || []).map((item) => ({ path: item.path, source: item.source, version: item.version })),
    }
  }

  async function latestRelease() {
    const res = await fetch(RELEASE_API, {
      headers: { 'User-Agent': 'dsh-creative-studio', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(20000),
    })
    if (!res.ok) throw new Error('GitHub 返回 ' + res.status)
    const data = await res.json()
    return {
      tag: String(data.tag_name || '').replace(/^v/, ''),
      publishedAt: data.published_at || null,
      url: data.html_url || null,
      assets: Array.isArray(data.assets)
        ? data.assets.map((item) => ({
          name: String(item.name || ''), url: String(item.browser_download_url || ''),
          size: Number(item.size) || 0, digest: String(item.digest || ''),
        }))
        : [],
    }
  }

  // Tela release archives do not always ship ffmpeg/ffprobe. Prefer binaries next
  // to the chosen tela.exe (or its install root's bin folder), then system PATH
  // (WinGet, Chocolatey, manual installs). Also runs when tela itself is missing.
  function syncToolPaths() {
    const dir = state.detection.exe ? path.dirname(state.detection.exe) : ''
    const localDirs = dir
      ? [dir, path.join(dir, 'bin'), path.join(dir, '..', 'bin')]
      : []
    state.FFMPEG = resolveMediaTool('ffmpeg', {
      explicit: process.env.STUDIO_FFMPEG,
      localDirs,
    })
    state.FFPROBE = resolveMediaTool('ffprobe', {
      explicit: process.env.STUDIO_FFPROBE,
      localDirs,
    })
  }

  return {
    applyProfileDirs,
    firstExisting,
    findTextEncoderFile,
    refreshPaths,
    profileDir,
    ensureProfileDir,
    configPath,
    promptProfilesPath,
    userPresetsDir,
    installedVersion,
    readConfig,
    withConfigMutationLock,
    readConfigForWrite,
    writeConfigFileUnlocked,
    writeConfig,
    bareEnv,
    parseVersion,
    whereIsTela,
    runDoctor,
    detectTela,
    detectionSummary,
    latestRelease,
    syncToolPaths,
  }
}
