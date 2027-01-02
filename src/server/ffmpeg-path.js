// ffmpeg/ffprobe lookup for the media toolbox. Tela release archives do not
// always bundle ffmpeg, so fall back from explicit STUDIO_FFMPEG/STUDIO_FFPROBE
// overrides to tela-adjacent folders and then system PATH. Bare command names
// like `ffmpeg.exe` must not be checked with bare existsSync(), which only looks
// in process.cwd() and misses binaries installed via WinGet or Chocolatey.
import { existsSync, statSync } from 'node:fs'
import path from 'node:path'

function isFile(target) {
  try {
    return existsSync(target) && statSync(target).isFile()
  } catch {
    return false
  }
}

function readPathEnv(env) {
  if (!env) return ''
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === 'path' && env[key]) return String(env[key])
  }
  return ''
}

export function findOnPath(command, { env = process.env, platform = process.platform } = {}) {
  const raw = String(command || '').trim().replace(/^"|"$/g, '')
  if (!raw || raw.includes('/') || raw.includes('\\')) return ''
  const names = platform === 'win32' && !/\.[a-z0-9]+$/i.test(raw) ? [raw + '.exe', raw] : [raw]
  for (const entry of readPathEnv(env).split(path.delimiter)) {
    const dir = entry.trim().replace(/^"|"$/g, '')
    if (!dir) continue
    for (const name of names) {
      const candidate = path.join(dir, name)
      if (isFile(candidate)) return candidate
    }
  }
  return ''
}

export function resolveMediaTool(tool, { explicit = '', localDirs = [], env = process.env, platform = process.platform } = {}) {
  const fallbackName = platform === 'win32' ? `${tool}.exe` : tool
  const override = String(explicit || '').trim().replace(/^"|"$/g, '')
  if (override) {
    if (/[/\\]/.test(override) || path.isAbsolute(override)) {
      if (isFile(override)) return override
      const nested = path.join(override, fallbackName)
      if (isFile(nested)) return nested
      return override
    }
    return findOnPath(override, { env, platform }) || override
  }
  for (const dir of localDirs) {
    if (!dir) continue
    const candidate = path.join(dir, fallbackName)
    if (isFile(candidate)) return candidate
  }
  return findOnPath(fallbackName, { env, platform }) || fallbackName
}

export function isMediaToolAvailable(command, { env = process.env, platform = process.platform } = {}) {
  const value = String(command || '').trim().replace(/^"|"$/g, '')
  if (!value) return false
  return isFile(value) || Boolean(findOnPath(value, { env, platform }))
}
