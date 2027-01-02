// Explicit shared runtime context for dsh-creative-studio server modules.
// Centralizes mutable state and constants so domain modules never rely on
// implicit file-scoped globals or circular module imports.
import { execFile } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

export const runOnce = promisify(execFile)
export const PLUGIN_NAME = 'dsh-creative-studio'
export const ROUTE = '/api/studio-workbench'
export const LOG_LIMIT = 600
export const RELEASE_API = 'https://api.github.com/repos/sfumato-ai/tela/releases/latest'
// Tried before the official GitHub asset when the release API supplies a
// SHA-256 digest. Some networks get only a few KB/s from GitHub's asset CDN;
// every mirror still has to match the official digest before unpacking.
export const TELA_DOWNLOAD_MIRRORS = [
  'https://gh-proxy.com/',
  'https://ghproxy.net/',
]
export const TELA_DOWNLOAD_CHUNKS = 24
export const PLUGIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

export function sendJson(res, code, value) {
  const body = JSON.stringify(value)
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(body)
  return true
}

export async function readJsonBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export function createServerContext() {
  const DEFAULT_PORT = Number(process.env.STUDIO_WORKBENCH_PORT || 8765)
  const DEFAULT_IDLE_FREE_MIN = Number(process.env.STUDIO_WORKBENCH_IDLE_FREE_MIN ?? 10)
  const DEFAULT_IDLE_STOP_MIN = Number(process.env.STUDIO_WORKBENCH_IDLE_STOP_MIN ?? 60)

  const env = {
    TELA_EXE: process.env.STUDIO_WORKBENCH_EXE || '',
    MODEL_ROOT: process.env.STUDIO_WORKBENCH_MODELS || path.join(os.homedir(), '.tela', 'models'),
    PRESET_FILE: process.env.STUDIO_WORKBENCH_PRESET || '',
    TEXT_ENCODER: process.env.STUDIO_WORKBENCH_TEXT_ENCODER || '',
    DEFAULT_PORT,
    DEFAULT_IDLE_FREE_MIN,
    DEFAULT_IDLE_STOP_MIN,
  }

  // Resolved paths: user settings (profile config) override env, then discovery.
  // `childEnv()` and the preset scanner read this instead of the raw constants.
  const paths = { models: '', comfy: '', text: '' }

  const engine = {
    child: null, status: 'stopped', startedAt: 0, readyAt: 0, log: [], error: null,
    // `parked` means the process is alive but its VRAM was returned to the system
    // through POST /free; the next render restores it in under a second.
    parked: false,
    // `adopted` means the process was found already running (left by a previous
    // DSH) instead of spawned here, so it has no child handle.
    adopted: false,
    // What the running process was actually started with.
    session: {
      preset: '', checkpoint: '', pipeline: 'unknown', pageId: '', versionId: '',
      versionName: '', kind: '', fingerprint: '', startedAt: 0, served: '',
      servedModels: [], unknownFamilies: [], servedModelsAt: 0,
    },
  }

  const state = {
    SPILL_DIR: process.env.STUDIO_WORKBENCH_SPILL || '',
    CACHE_DIR: process.env.STUDIO_WORKBENCH_CACHE || '',
    OUTPUT_DIR: process.env.STUDIO_WORKBENCH_OUTPUT || '',
    INPUT_DIR: process.env.STUDIO_WORKBENCH_INPUT || '',
    PORT: DEFAULT_PORT,
    configuredPort: DEFAULT_PORT,
    DIAG_FILE: process.env.STUDIO_WORKBENCH_LOG || '',
    FFPROBE: process.env.STUDIO_FFPROBE || 'ffprobe.exe',
    FFMPEG: process.env.STUDIO_FFMPEG || 'ffmpeg.exe',
    INDEX_FILE: process.env.STUDIO_WORKBENCH_INDEX || '',
    HISTORY_FILE: process.env.STUDIO_WORKBENCH_HISTORY || '',
    INSPIRATION_FILE: process.env.STUDIO_WORKBENCH_INSPIRATION || '',
    IDLE_FREE_MIN: DEFAULT_IDLE_FREE_MIN,
    IDLE_STOP_MIN: DEFAULT_IDLE_STOP_MIN,
    lastAction: Date.now(),
    installedVersionCache: null,
    autoSaveEnabled: true,
    engineStartPending: 0,
    upscaleLaunchPending: 0,
    imageWork: 0,
    jobSubmitPending: 0,
    orphanCheckBusy: false,
    lastOrphanCheckAt: 0,
    detection: {
      exe: '', version: '', source: '',
      doctor: null,       // with the environment the engine will actually start with
      bare: null,         // what tela resolves entirely on its own
      candidates: [], checkedAt: 0, error: null,
    },
  }

  const jobs = new Map()
  const sseClients = new Set()
  const engineBase = () => `http://127.0.0.1:${state.PORT}`

  // Service registry populated during startup wiring in index.js
  const services = {}

  return {
    runOnce,
    name: PLUGIN_NAME,
    ROUTE,
    LOG_LIMIT,
    RELEASE_API,
    TELA_DOWNLOAD_MIRRORS,
    TELA_DOWNLOAD_CHUNKS,
    PLUGIN_DIR,
    env,
    paths,
    engine,
    state,
    jobs,
    sseClients,
    engineBase,
    sendJson,
    readJsonBody,
    services,
  }
}
