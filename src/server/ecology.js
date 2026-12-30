// RefMod (GET /v1/refmods proxy, local refmods/ scan, `tela refmod` CLI baking)
// and Dials (local dials/ & loras/dials/ scan) service.
import { spawn } from 'node:child_process'
import { existsSync, statSync, promises as fsp } from 'node:fs'
import path from 'node:path'
import { validateRefModBuildRequest } from './ecology-rules.js'

const REFMOD_LIST_TIMEOUT_MS = 4000
const MAX_BAKE_LOG_LINES = 80

function stemOfSafetensors(name) {
  const lower = name.toLowerCase()
  return lower.endsWith('.safetensors') ? name.slice(0, -'.safetensors'.length) : ''
}

function isValidStemId(stem) {
  if (!stem || stem === '.' || stem === '..') return false
  return !stem.includes('/') && !stem.includes('\\') && !stem.includes(':')
}

async function scanSafetensorsFlat(dir) {
  const out = []
  if (!dir) return out
  let entries
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const ent of entries) {
    // Match Tela serve/routes.cpp: skip symlinks and non-regular files.
    if (ent.isSymbolicLink() || !ent.isFile()) continue
    const stem = stemOfSafetensors(ent.name)
    if (!isValidStemId(stem)) continue
    const full = path.join(dir, ent.name)
    let bytes = 0
    try {
      const st = await fsp.lstat(full)
      if (!st.isFile() || st.isSymbolicLink()) continue
      bytes = st.size
    } catch {
      continue
    }
    out.push({ id: stem, file: ent.name, path: full, bytes })
  }
  return out
}

export function createEcologyService(ctx) {
  const { env, paths, engine, engineBase, state, services } = ctx
  const { TELA_EXE, MODEL_ROOT } = env

  const bake = {
    status: 'idle', // idle | running | completed | failed | cancelled
    output: '',
    outputPath: '',
    pid: null,
    child: null,
    cancelRequested: false,
    startedAt: 0,
    endedAt: 0,
    error: '',
    log: [],
    exitCode: null,
  }

  function modelRootsForScan(config = null) {
    const cfg = config || {}
    const sessionRoots = (engine.session && Array.isArray(engine.session.modelRoots)) ? engine.session.modelRoots : []
    return [...new Set([
      ...sessionRoots,
      paths.models,
      paths.comfy,
      cfg.modelsDir,
      cfg.comfyDir,
      MODEL_ROOT,
    ].filter(Boolean))]
  }

  function pushBakeLog(line) {
    const text = String(line || '').trim()
    if (!text) return
    bake.log.push(text)
    if (bake.log.length > MAX_BAKE_LOG_LINES) bake.log.splice(0, bake.log.length - MAX_BAKE_LOG_LINES)
  }

  function bakeSnapshot() {
    return {
      status: bake.status,
      output: bake.output,
      outputPath: bake.outputPath,
      pid: bake.pid,
      cancelRequested: bake.cancelRequested,
      startedAt: bake.startedAt,
      endedAt: bake.endedAt,
      error: bake.error,
      exitCode: bake.exitCode,
      log: bake.log.slice(-40),
    }
  }

  async function listRefMods() {
    const config = await services.configStore.readConfig().catch(() => ({}))
    const roots = modelRootsForScan(config)
    const dirs = roots.map((r) => path.join(r, 'refmods'))
    const byId = new Map()
    const engineRunning = Boolean(engine.child || engine.adopted)
    let source = 'disk'

    if (engineRunning) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), REFMOD_LIST_TIMEOUT_MS)
      try {
        const res = await fetch(`${engineBase()}/v1/refmods`, { signal: controller.signal })
        if (res.ok) {
          const data = await res.json().catch(() => null)
          if (data && Array.isArray(data.data)) {
            source = 'engine'
            for (const row of data.data) {
              const id = String((row && row.id) || '').trim()
              if (!isValidStemId(id)) continue
              byId.set(id, { id, bytes: Number(row.bytes) || 0, source: 'engine' })
            }
          }
        }
      } catch {
        // Engine may be mid-startup or busy; fall back to local directory scan below.
      } finally {
        clearTimeout(timer)
      }
    }

    for (const dir of dirs) {
      const found = await scanSafetensorsFlat(dir)
      for (const row of found) {
        const existing = byId.get(row.id)
        if (!existing) {
          byId.set(row.id, { id: row.id, file: row.file, path: row.path, bytes: row.bytes, source: 'disk' })
        } else if (!existing.path) {
          existing.file = row.file
          existing.path = row.path
          if (!existing.bytes) existing.bytes = row.bytes
        }
      }
    }

    const items = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id))
    return { items, dirs, engineRunning, source, bake: bakeSnapshot() }
  }

  async function listDials() {
    const config = await services.configStore.readConfig().catch(() => ({}))
    const roots = modelRootsForScan(config)
    const dirs = []
    for (const root of roots) {
      dirs.push(path.join(root, 'dials'))
      dirs.push(path.join(root, 'loras', 'dials'))
    }
    const byName = new Map()
    for (const dir of dirs) {
      const found = await scanSafetensorsFlat(dir)
      for (const row of found) {
        if (!byName.has(row.id)) {
          byName.set(row.id, { name: row.id, file: row.file, path: row.path, bytes: row.bytes })
        }
      }
    }
    const items = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
    return { items, dirs }
  }

  function buildRefModCliArgs(normalized, primaryModelsDir) {
    const args = ['refmod']
    for (const ref of normalized.refs) {
      args.push('--ref', ref)
    }
    args.push('-o', normalized.output)
    if (normalized.name) args.push('--name', normalized.name)
    if (normalized.mask) args.push('--mask', normalized.mask)
    if (normalized.concept) args.push('--concept', normalized.concept)
    if (normalized.description) args.push('--description', normalized.description)
    if (normalized.retention) args.push('--retention', normalized.retention)
    if (normalized.maxSeconds !== null) args.push('--max-seconds', String(normalized.maxSeconds))
    if (normalized.frames !== null) args.push('--frames', String(normalized.frames))
    if (normalized.size) args.push('--size', normalized.size)
    if (normalized.dtype) args.push('--dtype', normalized.dtype)
    if (primaryModelsDir) args.push('--models', primaryModelsDir)
    return args
  }

  async function startRefModBake(input = {}) {
    if (bake.status === 'running') {
      const err = new Error('已有 RefMod 烘焙任务正在运行，请等待完成或先取消')
      err.statusCode = 409
      throw err
    }
    const check = validateRefModBuildRequest(input)
    if (!check.ok) {
      const err = new Error(check.errors.join('；'))
      err.statusCode = 400
      err.errors = check.errors
      throw err
    }
    const normalized = check.normalized
    const exe = (state.detection && state.detection.exe) || TELA_EXE
    if (!exe || !existsSync(exe)) {
      const err = new Error('未找到可用的 tela 可执行文件，请先完成引擎安装')
      err.statusCode = 400
      throw err
    }
    for (const refSpec of normalized.refs) {
      // Allow optional trailing :0.5mp / :WxH / :match / :max modifier when verifying file existence.
      const refPath = refSpec.replace(/:(?:\d+(?:\.\d+)?mp|\d+x\d+|match|max)$/i, '')
      let isFile = false
      try { isFile = statSync(refPath).isFile() } catch { isFile = false }
      if (!isFile) {
        const err = new Error(`参考文件不存在：${refPath}`)
        err.statusCode = 400
        throw err
      }
    }
    if (normalized.mask) {
      let maskIsFile = false
      try { maskIsFile = statSync(normalized.mask).isFile() } catch { maskIsFile = false }
      if (!maskIsFile) {
        const err = new Error(`蒙版文件不存在：${normalized.mask}`)
        err.statusCode = 400
        throw err
      }
    }

    const config = await services.configStore.readConfig().catch(() => ({}))
    const primaryModelsDir = paths.models || config.modelsDir || MODEL_ROOT || ''
    const outputDir = primaryModelsDir ? path.join(primaryModelsDir, 'refmods') : ''
    const outputPath = outputDir ? path.join(outputDir, `${normalized.output}.safetensors`) : ''
    if (outputDir) {
      await fsp.mkdir(outputDir, { recursive: true }).catch(() => undefined)
    }

    const args = buildRefModCliArgs(normalized, primaryModelsDir)
    bake.status = 'running'
    bake.output = normalized.output
    bake.outputPath = outputPath
    bake.cancelRequested = false
    bake.startedAt = Date.now()
    bake.endedAt = 0
    bake.error = ''
    bake.exitCode = null
    bake.log = []

    const child = spawn(exe, args, {
      env: services.engine.childEnv(),
      windowsHide: true,
    })
    bake.child = child
    bake.pid = child.pid || null

    const consume = (chunk) => {
      const lines = String(chunk || '').split(/\r?\n/)
      for (const line of lines) pushBakeLog(line)
    }
    child.stdout.on('data', consume)
    child.stderr.on('data', consume)
    child.on('error', (error) => {
      if (bake.child !== child) return
      bake.child = null
      bake.pid = null
      bake.endedAt = Date.now()
      bake.status = bake.cancelRequested ? 'cancelled' : 'failed'
      bake.error = error.message || String(error)
      services.telemetry.pushState?.()
    })
    child.on('close', (code) => {
      if (bake.child !== child) return
      bake.child = null
      bake.pid = null
      bake.endedAt = Date.now()
      bake.exitCode = code
      if (bake.cancelRequested) {
        bake.status = 'cancelled'
        bake.error = ''
      } else if (code === 0) {
        bake.status = 'completed'
        bake.error = ''
      } else {
        bake.status = 'failed'
        const tail = bake.log.slice(-5).join(' | ')
        const oomHint = /out of memory|oom|cuda/i.test(tail) && (engine.child || engine.adopted)
          ? '（提示：主引擎正在占用显存，请先停止引擎后再烘焙 RefMod）'
          : ''
        bake.error = (tail || `tela refmod 退出码 ${code}`) + oomHint
      }
      services.telemetry.pushState?.()
    })

    services.telemetry.pushState?.()
    return bakeSnapshot()
  }

  function cancelRefModBake() {
    if (bake.status !== 'running' || !bake.child) {
      return { ok: true, alreadyStopped: true, bake: bakeSnapshot() }
    }
    bake.cancelRequested = true
    const pid = bake.child.pid
    if (process.platform === 'win32' && pid) {
      const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true })
      killer.on('error', () => {
        try { bake.child && bake.child.kill('SIGTERM') } catch { /* process may have exited */ }
      })
    } else {
      try { bake.child.kill('SIGTERM') } catch { /* process may have exited */ }
    }
    return { ok: true, alreadyStopped: false, bake: bakeSnapshot() }
  }

  return {
    listRefMods,
    listDials,
    startRefModBake,
    cancelRefModBake,
    bakeSnapshot,
  }
}
