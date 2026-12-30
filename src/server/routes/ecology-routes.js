// HTTP routes for RefMod (proxy GET /v1/refmods, local list, `tela refmod` CLI bake)
// and Dials (local dials/ & loras/dials/ list).
export function createRoutes(ctx) {
  const { sendJson, readJsonBody, services } = ctx

  return async function route(req, res, host, url, sub, method) {
    if (!sub.startsWith('/refmods') && sub !== '/dials') return false
    const eco = services.ecology
    if (!eco) return sendJson(res, 503, { error: '生态服务尚未就绪' })

    try {
      if (sub === '/refmods' && method === 'GET') {
        return sendJson(res, 200, await eco.listRefMods())
      }
      if (sub === '/dials' && method === 'GET') {
        return sendJson(res, 200, await eco.listDials())
      }
      if (sub === '/refmods/bake/status' && method === 'GET') {
        return sendJson(res, 200, eco.bakeSnapshot())
      }
      if (sub === '/refmods/bake' && method === 'POST') {
        const body = await readJsonBody(req)
        const snap = await eco.startRefModBake(body)
        return sendJson(res, 202, snap)
      }
      if (sub === '/refmods/bake/cancel' && method === 'POST') {
        await readJsonBody(req).catch(() => ({}))
        return sendJson(res, 200, eco.cancelRefModBake())
      }
      return sendJson(res, 404, { error: 'unknown ecology route' })
    } catch (error) {
      const code = Number(error && error.statusCode) || 500
      return sendJson(res, code, {
        error: error && error.message ? error.message : String(error),
        errors: Array.isArray(error && error.errors) ? error.errors : undefined,
      })
    }
  }
}
