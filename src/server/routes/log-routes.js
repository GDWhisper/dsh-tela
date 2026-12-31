// HTTP routes for the runtime log viewer: tail read with filters, rotated file
// listing, and clearing one source.
export function createRoutes(ctx) {
  const { sendJson, readJsonBody, services } = ctx

  return async function route(req, res, host, url, sub, method) {
    if (sub === '/logs' && method === 'GET') {
      const params = url.searchParams
      try {
        const result = await services.runtimeLog.read(String(params.get('source') || 'workbench'), {
          file: params.get('file') || 'active',
          limit: params.get('limit') || undefined,
          before: params.get('before') || '',
          q: params.get('q') || '',
          level: params.get('level') || '',
          hideHttp: params.get('hideHttp') === '1',
        })
        return sendJson(res, 200, Object.assign({ ok: true }, result))
      } catch (error) {
        return sendJson(res, Number(error && error.status) || 500, {
          error: String((error && error.message) || error),
        })
      }
    }

    if (sub === '/logs/clear' && method === 'POST') {
      const body = await readJsonBody(req).catch(() => ({}))
      const source = String(body && body.source || '')
      try {
        const result = await services.runtimeLog.clear(source)
        return sendJson(res, 200, Object.assign({ ok: true }, result))
      } catch (error) {
        return sendJson(res, Number(error && error.status) || 500, {
          error: String((error && error.message) || error),
        })
      }
    }
  }
}
