import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fsp } from 'node:fs'
import { Readable } from 'node:stream'
import {
  isAllowedInspirationUrl,
  parseMcpJsonResult,
  validateSearchParams,
  buildAssetFilename,
  adaptRecipePromptForTarget,
  sanitizeFavoriteEntry,
  createInspirationService,
} from '../src/server/inspiration.js'
import { adaptInspirationPrompt } from '../src/server/inspiration-prompt.js'
import { __handleForTest } from '../index.js'

async function invokeRoute(method, urlPath, body) {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const req = Readable.from(payload ? [Buffer.from(payload, 'utf8')] : [])
  req.method = method
  req.url = '/api/tela-workbench' + urlPath
  req.headers = { 'content-type': 'application/json' }
  const chunks = []
  const res = {
    statusCode: 0,
    headers: {},
    writeHead(code, headers = {}) {
      this.statusCode = code
      this.headers = headers
    },
    write(chunk) { chunks.push(Buffer.from(chunk)) },
    end(chunk) {
      if (chunk !== undefined) chunks.push(Buffer.from(chunk))
    },
  }
  await __handleForTest(req, res, { ctx: null })
  const raw = Buffer.concat(chunks).toString('utf8')
  let json = null
  try { json = JSON.parse(raw) } catch { /* non-json */ }
  return { statusCode: res.statusCode, raw, json }
}

test('isAllowedInspirationUrl enforces HTTPS and strict hostname allowlist', () => {
  assert.equal(isAllowedInspirationUrl('https://ai-pose-gallery.anhao.app/img/character/char_001.webp'), true)
  assert.equal(isAllowedInspirationUrl('https://charadb-2fi.pages.dev/img/O001.jpg'), true)
  assert.equal(isAllowedInspirationUrl('http://ai-pose-gallery.anhao.app/img/character/char_001.webp'), false)
  assert.equal(isAllowedInspirationUrl('https://ai-pose-gallery.anhao.app.evil.com/x.png'), false)
  assert.equal(isAllowedInspirationUrl('https://127.0.0.1/x.png'), false)
  assert.equal(isAllowedInspirationUrl('https://user:pass@ai-pose-gallery.anhao.app/x.png'), false)
  assert.equal(isAllowedInspirationUrl('https://ai-pose-gallery.anhao.app:8443/x.png'), false)
  assert.equal(isAllowedInspirationUrl('file:///etc/passwd'), false)
  assert.equal(isAllowedInspirationUrl(''), false)
})

test('parseMcpJsonResult handles valid JSON, MCP errors, and bad payloads', () => {
  const ok = parseMcpJsonResult({
    result: { content: [{ type: 'text', text: '{"totals":{"characters":1000}}' }] },
  })
  assert.equal(ok.totals.characters, 1000)
  assert.throws(() => parseMcpJsonResult({ error: { message: 'boom' } }), /boom/)
  assert.throws(() => parseMcpJsonResult({ result: { isError: true, content: [{ type: 'text', text: 'bad args' }] } }), /bad args/)
  assert.throws(() => parseMcpJsonResult({ result: { content: [{ type: 'text', text: 'not json' }] } }), /not json/)
})

test('validateSearchParams clamps bounds and defaults SFW safe mode on', () => {
  const c = validateSearchParams({ kind: 'character', query: '旗袍', limit: 99, offset: -5, style: '写实' })
  assert.equal(c.toolName, 'search_characters')
  assert.equal(c.args.limit, 20)
  assert.equal(c.args.offset, 0)
  assert.equal(c.args.style, '写实')

  const p = validateSearchParams({ kind: 'pose', angle: '正面', useDepth: true })
  assert.equal(p.toolName, 'search_poses')
  assert.equal(p.args.include_nsfw, false)
  assert.equal(p.args.use_depth, true)

  const co = validateSearchParams({ kind: 'costume', tier: '二次元', source: 'charadb', includeNsfw: true })
  assert.equal(co.toolName, 'search_costumes')
  assert.equal(co.args.include_nsfw, true)
  assert.equal(co.args.source, 'charadb')

  const po = validateSearchParams({ kind: 'portrait', hairLength: '短发', popularOnly: true })
  assert.equal(po.toolName, 'search_portraits')
  assert.equal(po.args.hair_length, '短发')
  assert.equal(po.args.popular_only, true)
})

test('buildAssetFilename sanitizes IDs and marks depth variant', () => {
  const f1 = buildAssetFilename('pose', '../P001 front', 'depth', 'https://ai-pose-gallery.anhao.app/img/depth/full_single_P001_front.webp', 'image/webp')
  assert.match(f1, /^insp-pose-___P001_front-depth-[0-9a-f]{8}\.webp$/)
  const f2 = buildAssetFilename('character', 'char_001', 'default', 'https://ai-pose-gallery.anhao.app/img/character/char_001.webp', 'image/png')
  assert.match(f2, /^insp-character-char_001-[0-9a-f]{8}\.png$/)
})

test('server and client prompt adapters stay aligned across targets', () => {
  const zh = '图1是角色，按照图 2 摆姿势'
  const en = 'Subject (Image 1) in pose from Image 2'
  assert.equal(adaptRecipePromptForTarget(zh, 'imgedit', 2), zh)
  assert.equal(adaptInspirationPrompt(zh, 'imgedit', 2), zh)
  assert.equal(adaptRecipePromptForTarget(zh, 'ref', 2), '<Picture 1>是角色，按照<Picture 2> 摆姿势')
  assert.equal(adaptInspirationPrompt(zh, 'ref', 2), '<Picture 1>是角色，按照<Picture 2> 摆姿势')
  assert.equal(adaptInspirationPrompt(en, 'ref', 2), 'Subject (<Picture 1>) in pose from <Picture 2>')
  assert.equal(adaptInspirationPrompt('Standing portrait', 'ref', 2), '<Picture 1>, <Picture 2>\nStanding portrait')
  assert.equal(adaptRecipePromptForTarget(zh, 'fl', 1), '参考画面是角色，按照参考画面 摆姿势')
  assert.equal(adaptInspirationPrompt(zh, 'fl-first', 1), '参考画面是角色，按照参考画面 摆姿势')
})

test('sanitizeFavoriteEntry rejects disallowed hosts and rolls up recipe NSFW flag', () => {
  assert.equal(sanitizeFavoriteEntry({
    id: 'item:character:bad',
    kind: 'item',
    type: 'character',
    itemId: 'bad',
    image_url: 'https://evil.example/a.png',
  }), null)

  const recipe = sanitizeFavoriteEntry({
    id: 'recipe:1',
    kind: 'recipe',
    name: 'Test mix',
    mode: 'mix',
    refs: [
      { type: 'portrait', id: 'p1', label: 'P1', image_url: 'https://ai-pose-gallery.anhao.app/img/portrait/p1.webp' },
      { type: 'pose', id: 's1', label: 'S1', image_url: 'https://ai-pose-gallery.anhao.app/img/s1.png', is_nsfw: true },
    ],
  })
  assert.ok(recipe)
  assert.equal(recipe.is_nsfw, true)
  assert.equal(recipe.refs.length, 2)
})

test('createInspirationService caches MCP calls, guards redirects, downloads once, and persists favorites atomically', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-insp-test-'))
  const favFile = path.join(tmp, 'inspiration.json')
  const inputDir = path.join(tmp, 'input')
  let statsCalls = 0
  let searchCalls = 0
  let imageCalls = 0

  const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const fetchFn = async (url, init = {}) => {
    const u = String(url)
    if (u.endsWith('/mcp')) {
      const body = JSON.parse(init.body)
      if (body.params.name === 'get_gallery_stats') {
        statsCalls += 1
        return new Response(JSON.stringify({
          jsonrpc: '2.0', id: body.id,
          result: { content: [{ type: 'text', text: JSON.stringify({ totals: { characters: 1000 } }) }] },
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (body.params.name === 'search_characters') {
        searchCalls += 1
        return new Response(JSON.stringify({
          jsonrpc: '2.0', id: body.id,
          result: { content: [{ type: 'text', text: JSON.stringify({ total_matched: 1, items: [{ id: 'char_001', type: 'character' }] }) }] },
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
    }
    if (u.includes('redirect-evil')) {
      return new Response('', { status: 302, headers: { location: 'https://evil.example/secret' } })
    }
    if (u.includes('not-image')) {
      return new Response('<html>oops</html>', { status: 200, headers: { 'content-type': 'text/html' } })
    }
    imageCalls += 1
    return new Response(fakePng, { status: 200, headers: { 'content-type': 'image/png' } })
  }

  try {
    const svc = createInspirationService({
      state: {},
      services: {},
      fetchFn,
      getFavoritesFile: () => favFile,
      getInputDir: () => inputDir,
    })

    // In-flight deduplication + TTL cache on stats
    const [s1, s2] = await Promise.all([svc.getStats(), svc.getStats()])
    assert.equal(s1.totals.characters, 1000)
    assert.equal(s2.totals.characters, 1000)
    assert.equal(statsCalls, 1)

    // Search cached for non-random, bypassed for random
    await svc.search({ kind: 'character', query: '旗袍' })
    await svc.search({ kind: 'character', query: '旗袍' })
    assert.equal(searchCalls, 1)
    await svc.search({ kind: 'character', query: '旗袍', random: true })
    assert.equal(searchCalls, 2)

    // SSRF redirect & content-type checks
    await assert.rejects(() => svc.proxyImage('https://ai-pose-gallery.anhao.app/redirect-evil.png'), /不支持/)
    await assert.rejects(() => svc.proxyImage('https://ai-pose-gallery.anhao.app/not-image.png'), /位图图片/)

    // Download once, reuse cached file on second call
    const imgUrl = 'https://ai-pose-gallery.anhao.app/img/character/char_001.png'
    const d1 = await svc.downloadAssets([{ type: 'character', id: 'char_001', url: imgUrl }])
    const d2 = await svc.downloadAssets([{ type: 'character', id: 'char_001', url: imgUrl }])
    assert.equal(d1.files[0].cached, false)
    assert.equal(d2.files[0].cached, true)
    assert.equal(d1.files[0].path, d2.files[0].path)
    assert.equal(imageCalls, 1)

    // Concurrent favorites writes stay intact
    await Promise.all([
      svc.saveFavorite({
        id: 'item:character:char_001', kind: 'item', type: 'character', itemId: 'char_001',
        name: '林清禾', image_url: imgUrl,
      }),
      svc.saveFavorite({
        id: 'item:character:char_002', kind: 'item', type: 'character', itemId: 'char_002',
        name: '苏晚宁', image_url: 'https://ai-pose-gallery.anhao.app/img/character/char_002.png',
      }),
    ])
    const listed = await svc.listFavorites()
    assert.equal(listed.length, 2)
    const del = await svc.deleteFavorite('item:character:char_001')
    assert.equal(del.removed, 1)
    assert.equal(del.items.length, 1)
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true })
  }
})

test('inspiration HTTP proxy rejects disallowed hosts with 400 and invalid JSON returns 400', async () => {
  const res = await invokeRoute('GET', '/inspiration/proxy?url=' + encodeURIComponent('https://127.0.0.1/secret.png'))
  assert.equal(res.statusCode, 400)
  assert.match(res.json.error, /不支持/)

  const badReq = Readable.from([Buffer.from('{broken', 'utf8')])
  badReq.method = 'POST'
  badReq.url = '/api/tela-workbench/inspiration/search'
  badReq.headers = { 'content-type': 'application/json' }
  const chunks = []
  let statusCode = 0
  await __handleForTest(badReq, {
    writeHead(code) { statusCode = code },
    write(c) { chunks.push(Buffer.from(c)) },
    end(c) { if (c !== undefined) chunks.push(Buffer.from(c)) },
  }, { ctx: null })
  assert.equal(statusCode, 400)
})

test('sanitizeFavoriteEntry preserves pose variant URLs on recipes', () => {
  const recipe = sanitizeFavoriteEntry({
    id: 'recipe:pose-variants',
    kind: 'recipe',
    name: 'Depth toggle test',
    mode: 'character',
    refs: [{
      type: 'pose',
      id: 'p1',
      label: 'P1',
      name_en: 'Pose 1',
      image_url: 'https://ai-pose-gallery.anhao.app/img/p1.png',
      mannequin_url: 'https://ai-pose-gallery.anhao.app/img/p1.png',
      depth_url: 'https://ai-pose-gallery.anhao.app/img/depth/p1.webp',
      depth_thumbnail_url: 'https://ai-pose-gallery.anhao.app/thumbs/depth/p1.webp',
    }],
  })
  assert.equal(recipe.refs[0].mannequin_url, 'https://ai-pose-gallery.anhao.app/img/p1.png')
  assert.equal(recipe.refs[0].depth_url, 'https://ai-pose-gallery.anhao.app/img/depth/p1.webp')
  assert.equal(recipe.refs[0].depth_thumbnail_url, 'https://ai-pose-gallery.anhao.app/thumbs/depth/p1.webp')
  assert.equal(recipe.refs[0].name_en, 'Pose 1')
})

test('proxyImage rejects SVG and oversized streams, downloadAssets deduplicates concurrently, and corrupt favorites are preserved', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-insp-hardening-'))
  const favFile = path.join(tmp, 'inspiration.json')
  const inputDir = path.join(tmp, 'input')
  let imageCalls = 0
  const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

  const fetchFn = async (url) => {
    const u = String(url)
    if (u.includes('evil.svg')) {
      return new Response('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', {
        status: 200,
        headers: { 'content-type': 'image/svg+xml' },
      })
    }
    if (u.includes('huge.png')) {
      const bigStream = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(11 * 1024 * 1024))
          controller.enqueue(new Uint8Array(11 * 1024 * 1024))
          controller.close()
        },
      })
      return new Response(bigStream, { status: 200, headers: { 'content-type': 'image/png' } })
    }
    imageCalls += 1
    await new Promise((r) => setTimeout(r, 20))
    return new Response(fakePng, { status: 200, headers: { 'content-type': 'image/png' } })
  }

  try {
    const svc = createInspirationService({
      state: {},
      services: {},
      fetchFn,
      getFavoritesFile: () => favFile,
      getInputDir: () => inputDir,
    })

    await assert.rejects(() => svc.proxyImage('https://ai-pose-gallery.anhao.app/evil.svg'), /位图图片/)
    await assert.rejects(() => svc.proxyImage('https://ai-pose-gallery.anhao.app/huge.png'), /20 MB/)

    const concurrentUrl = 'https://ai-pose-gallery.anhao.app/img/character/concurrent.png'
    const [r1, r2] = await Promise.all([
      svc.downloadAssets([{ type: 'character', id: 'concurrent', url: concurrentUrl }]),
      svc.downloadAssets([{ type: 'character', id: 'concurrent', url: concurrentUrl }]),
    ])
    assert.equal(r1.files[0].path, r2.files[0].path)
    assert.equal(imageCalls, 1)

    await fsp.writeFile(favFile, '{corrupt json', 'utf8')
    await assert.rejects(() => svc.listFavorites(), /损坏/)
    await assert.rejects(() => svc.saveFavorite({
      id: 'item:character:x1', kind: 'item', type: 'character', itemId: 'x1',
      name: 'X1', image_url: concurrentUrl,
    }), /损坏/)
    assert.equal(await fsp.readFile(favFile, 'utf8'), '{corrupt json')
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true })
  }
})
