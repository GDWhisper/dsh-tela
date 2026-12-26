// HTTP routes for release checks, diagnostics logging, binary rescan, native pickers, and one-click installers.
import { existsSync, promises as fsp } from 'node:fs'
import { compareVersions } from '../installer.js'

export function createRoutes(ctx) {
  const { runOnce, env, paths, engine, state, jobs, sseClients, engineBase, sendJson, readJsonBody, services } = ctx
  const { MODEL_ROOT } = env
  const { installedVersion, detectTela, detectionSummary, latestRelease } = services.configStore
  const { pushState, diag } = services.telemetry
  const { telaInstall, ffmpegInstall, pickFolder, readLastPickDir, rememberLastPickDir, installFfmpeg, installTela } = services.installer
  const { probeCache, realFrameCache } = services.mediaFfmpeg

  return async function route(req, res, host, url, sub, method) {
    if (sub === '/update' && method === 'GET') {
      if (url.searchParams.get('refresh') === '1') state.installedVersionCache = null
      const installed = await installedVersion()
      let latest = null
      let error = null
      try {
        latest = await latestRelease()
      } catch (failure) {
        error = String((failure && failure.message) || failure)
      }
      const cmp = installed && latest && latest.tag ? compareVersions(installed, latest.tag) : null
      const hasUpdate = Boolean(
        installed && latest && latest.tag
        && (cmp !== null ? cmp < 0 : installed.replace(/^v/i, '') !== latest.tag.replace(/^v/i, '')),
      )
      const upToDate = Boolean(installed && latest && latest.tag && !hasUpdate)
      diag(`update check installed=${installed} latest=${latest && latest.tag} cmp=${cmp} hasUpdate=${hasUpdate} error=${error || '-'}`)
      return sendJson(res, 200, {
        installed,
        latest: latest ? latest.tag : null,
        publishedAt: latest ? latest.publishedAt : null,
        url: latest ? latest.url : null,
        upToDate,
        hasUpdate,
        newerThanLatest: cmp !== null && cmp > 0,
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

    if (sub === '/pick-file' && method === 'POST') {
      const body = await readJsonBody(req)
      const kind = String(body.kind || 'model')
      if (kind === 'folder') {
        return sendJson(res, 200, { path: await pickFolder(body.description) })
      }
      const filter = kind === 'safetensors'
        ? '模型 (*.safetensors)|*.safetensors|所有文件 (*.*)|*.*'
        : '所有文件 (*.*)|*.*'
      let startDir = ''
      const current = String(body.current || '').trim()
      if (current) {
        try {
          const stats = await fsp.stat(current)
          startDir = stats.isDirectory() ? current : path.dirname(current)
        } catch { /* missing path: fall back to the default directory */ }
      }
      if (!startDir) startDir = await readLastPickDir()
      if (!startDir) startDir = kind === 'video' ? state.INPUT_DIR : (paths.models || MODEL_ROOT)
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
        if (picked) await rememberLastPickDir(path.dirname(picked))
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
      if (telaInstall.running && ffmpegInstall.running) ffmpegInstall.cancel = true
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

    return false
  }
}
