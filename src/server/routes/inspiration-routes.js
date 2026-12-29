// HTTP routes for the Inspiration tab (POSE & CHARACTER Atlas MCP bridge,
// allowlisted image proxy/downloader, recipe composer, and local favorites).
export function createRoutes(ctx) {
  const { sendJson, readJsonBody, services } = ctx

  return async function route(req, res, host, url, sub, method) {
    if (!sub.startsWith('/inspiration')) return false
    const insp = services.inspiration
    if (!insp) return sendJson(res, 503, { error: '灵感服务尚未就绪' })

    try {
      if (sub === '/inspiration/developer' && method === 'GET') {
        if (!services.developerMode) return sendJson(res, 503, { error: '开发者模式服务尚未就绪' })
        return sendJson(res, 200, services.developerMode.status())
      }

      if (sub === '/inspiration/developer/authorize' && method === 'POST') {
        if (!services.developerMode) return sendJson(res, 503, { error: '开发者模式服务尚未就绪' })
        // The request must carry the same explicit consent the modal collects;
        // malformed JSON still reaches the outer 400 handler.
        const body = await readJsonBody(req)
        if (!body || body.consent !== true) {
          return sendJson(res, 400, { error: '需要用户明确授权后才能验证 GitHub Star', code: 'consent_required' })
        }
        return sendJson(res, 200, await services.developerMode.verify())
      }

      if (sub === '/inspiration/developer/revoke' && method === 'POST') {
        if (!services.developerMode) return sendJson(res, 503, { error: '开发者模式服务尚未就绪' })
        await readJsonBody(req).catch(() => ({}))
        return sendJson(res, 200, services.developerMode.revoke())
      }

      if (sub === '/inspiration/developer/recheck' && method === 'POST') {
        if (!services.developerMode) return sendJson(res, 503, { error: '开发者模式服务尚未就绪' })
        await readJsonBody(req).catch(() => ({}))
        return sendJson(res, 200, await services.developerMode.recheck())
      }

      if (sub === '/inspiration/stats' && method === 'GET') {
        const force = url.searchParams.get('refresh') === '1'
        return sendJson(res, 200, await insp.getStats(force))
      }

      if (sub === '/inspiration/search' && method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, await insp.search(body))
      }

      if (sub === '/inspiration/item' && method === 'GET') {
        const type = url.searchParams.get('type') || ''
        const id = url.searchParams.get('id') || ''
        const useDepth = url.searchParams.get('useDepth') === '1'
        return sendJson(res, 200, await insp.getItemDetail(type, id, useDepth))
      }

      if (sub === '/inspiration/recipe' && method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, await insp.composeRecipe(body))
      }

      if (sub === '/inspiration/sheet-prompt' && method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, await insp.buildSheetPrompt(body))
      }

      if (sub === '/inspiration/favorites' && method === 'GET') {
        return sendJson(res, 200, { items: await insp.listFavorites() })
      }

      if (sub === '/inspiration/favorites' && method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, await insp.saveFavorite(body))
      }

      if (sub === '/inspiration/favorites/delete' && method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, await insp.deleteFavorite(body && body.id))
      }

      if (sub === '/inspiration/used' && method === 'GET') {
        return sendJson(res, 200, { items: await insp.listUsed() })
      }

      if (sub === '/inspiration/used' && method === 'POST') {
        const body = await readJsonBody(req)
        const out = await insp.recordUsed(body)
        return sendJson(res, 200, { item: out.item, items: out.used })
      }

      if (sub === '/inspiration/used/delete' && method === 'POST') {
        const body = await readJsonBody(req)
        const out = await insp.deleteUsed(body && body.id)
        return sendJson(res, 200, { removed: out.removed, items: out.used })
      }

      if (sub === '/inspiration/used/clear' && method === 'POST') {
        const out = await insp.clearUsed()
        return sendJson(res, 200, { removed: out.removed, items: out.used })
      }

      if (sub === '/inspiration/cache/cleanup' && method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, await insp.cleanupDownloads({
          dryRun: !(body && body.dryRun === false),
          activePaths: body && body.activePaths,
        }))
      }

      if (sub === '/inspiration/download' && method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, await insp.downloadAssets(body && body.items))
      }

      if (sub === '/inspiration/proxy' && method === 'GET') {
        const rawUrl = url.searchParams.get('url') || ''
        const { buffer, contentType } = await insp.proxyImage(rawUrl)
        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': String(buffer.length),
          'Cache-Control': 'private, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; img-src 'self'",
        })
        res.end(buffer)
        return true
      }

      return sendJson(res, 404, { error: 'unknown inspiration route' })
    } catch (error) {
      if (error instanceof SyntaxError) {
        return sendJson(res, 400, { error: '请求 JSON 格式无效' })
      }
      const msg = String((error && error.message) || error)
      const status = Number.isInteger(error && error.status) ? error.status : 502
      const code = error && typeof error.code === 'string' && /^[a-z][a-z0-9_]{1,48}$/i.test(error.code)
        ? error.code : ''
      return sendJson(res, status, code ? { error: msg, code } : { error: msg })
    }
  }
}
