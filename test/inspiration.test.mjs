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
  sanitizeUsedEntry,
  createInspirationService,
} from '../src/server/inspiration.js'
import { adaptInspirationPrompt } from '../src/server/inspiration-prompt.js'
import { buildInspirationFavoriteItemPayload } from '../src/client/inspiration-favorite.js'
import { createRoutes as createInspirationRoutes } from '../src/server/routes/inspiration-routes.js'
import { __handleForTest } from '../index.js'

async function invokeRoute(method, urlPath, body) {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const req = Readable.from(payload ? [Buffer.from(payload, 'utf8')] : [])
  req.method = method
  req.url = '/api/studio-workbench' + urlPath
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

function createInspirationRouteHarness(services) {
  const readJsonBody = async (req) => {
    const chunks = []
    for await (const chunk of req) chunks.push(Buffer.from(chunk))
    const raw = Buffer.concat(chunks).toString('utf8').trim()
    return raw ? JSON.parse(raw) : {}
  }
  const sendJson = (res, status, payload) => {
    res.statusCode = status
    res.end(JSON.stringify(payload))
    return true
  }
  const route = createInspirationRoutes({ sendJson, readJsonBody, services })
  return async (method, urlPath, body) => {
    const raw = body === undefined ? '' : JSON.stringify(body)
    const req = Readable.from(raw ? [Buffer.from(raw, 'utf8')] : [])
    req.method = method
    req.url = '/api/studio-workbench' + urlPath
    req.headers = { 'content-type': 'application/json' }
    const chunks = []
    const res = {
      statusCode: 0,
      writeHead(code) { this.statusCode = code },
      write(chunk) { chunks.push(Buffer.from(chunk)) },
      end(chunk) { if (chunk !== undefined) chunks.push(Buffer.from(chunk)) },
    }
    const fullUrl = new URL(req.url, 'http://127.0.0.1')
    await route(req, res, {}, fullUrl, urlPath.split('?')[0], method)
    const text = Buffer.concat(chunks).toString('utf8')
    let json = null
    try { json = JSON.parse(text) } catch { /* non-json */ }
    return { statusCode: res.statusCode, json }
  }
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
  badReq.url = '/api/studio-workbench/inspiration/search'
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

test('used index deduplicates, preserves favorites, and cleanupDownloads only removes old unused insp-* files', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-insp-used-'))
  const storeFile = path.join(tmp, 'inspiration.json')
  const inputDir = path.join(tmp, 'input')
  await fsp.mkdir(inputDir, { recursive: true })
  const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const fetchFn = async () => new Response(fakePng, { status: 200, headers: { 'content-type': 'image/png' } })

  try {
    // Pure sanitize checks
    assert.equal(sanitizeUsedEntry({ target: 'imgedit', refs: [{ type: 'character', id: 'bad', image_url: 'https://evil.example/a.png' }] }), null)
    const promptOnly = sanitizeUsedEntry({ target: 'image', prompt: 'A studio character sheet' })
    assert.ok(promptOnly)
    assert.match(promptOnly.id, /^used:prompt:/)
    assert.equal(sanitizeUsedEntry({ target: 'imgedit', prompt: 'No image' }), null)

    const svc = createInspirationService({
      state: {},
      services: {},
      fetchFn,
      getFavoritesFile: () => storeFile,
      getInputDir: () => inputDir,
    })

    // Save a favorite and ensure used writes never wipe it
    await svc.saveFavorite({
      id: 'item:character:char_001', kind: 'item', type: 'character', itemId: 'char_001',
      name: '林清禾', image_url: 'https://ai-pose-gallery.anhao.app/img/character/char_001.png',
    })
    const u1 = await svc.recordUsed({
      kind: 'item', target: 'imgedit', name: '林清禾',
      refs: [{ type: 'character', id: 'char_001', label: '林清禾', image_url: 'https://ai-pose-gallery.anhao.app/img/character/char_001.png' }],
    })
    const u2 = await svc.recordUsed({
      kind: 'item', target: 'ref', name: '林清禾',
      refs: [{ type: 'character', id: 'char_001', label: '林清禾', image_url: 'https://ai-pose-gallery.anhao.app/img/character/char_001.png' }],
    })
    assert.equal(u1.item.id, u2.item.id)
    assert.equal(u2.item.useCount, 2)
    assert.equal(u2.item.target, 'ref')
    assert.equal((await svc.listFavorites()).length, 1)

    // Create 4 files in inputDir: old unused insp, old active insp, recent unused insp, non-insp user upload
    const oldUnused = path.join(inputDir, 'insp-character-old_unused-11111111.png')
    const oldActive = path.join(inputDir, 'insp-character-old_active-22222222.png')
    const recentUnused = path.join(inputDir, 'insp-pose-recent-33333333.png')
    const userUpload = path.join(inputDir, 'paste-12345.png')
    for (const f of [oldUnused, oldActive, recentUnused, userUpload]) {
      await fsp.writeFile(f, fakePng)
    }
    const oldTime = new Date(Date.now() - 5 * 60 * 1000)
    await fsp.utimes(oldUnused, oldTime, oldTime)
    await fsp.utimes(oldActive, oldTime, oldTime)
    await fsp.utimes(userUpload, oldTime, oldTime)

    // Dry run reports exactly 1 removable file (case-insensitive active match)
    const dry = await svc.cleanupDownloads({ dryRun: true, activePaths: [oldActive.toUpperCase()] })
    assert.equal(dry.totalFiles, 3)
    assert.equal(dry.inUseFiles, 2)
    assert.equal(dry.removableFiles, 1)
    assert.equal(dry.removedFiles, 0)

    // Real cleanup deletes ONLY oldUnused
    const real = await svc.cleanupDownloads({ dryRun: false, activePaths: [oldActive.toUpperCase()] })
    assert.equal(real.removedFiles, 1)
    assert.equal(real.freedBytes, fakePng.length)
    assert.equal(await fsp.access(oldUnused).then(() => true, () => false), false)
    assert.equal(await fsp.access(oldActive).then(() => true, () => false), true)
    assert.equal(await fsp.access(recentUnused).then(() => true, () => false), true)
    assert.equal(await fsp.access(userUpload).then(() => true, () => false), true)

    // Used index and favorites remain intact after disk cleanup
    assert.equal((await svc.listUsed()).length, 1)
    assert.equal((await svc.listFavorites()).length, 1)

    // Delete & clear used index without touching favorites
    const cleared = await svc.clearUsed()
    assert.equal(cleared.removed, 1)
    assert.equal((await svc.listUsed()).length, 0)
    assert.equal((await svc.listFavorites()).length, 1)

    // Pose depth vs default variants deduplicate separately & -depth- files are cleaned cleanly
    const du1 = await svc.recordUsed({
      kind: 'item', target: 'imgedit', name: 'P001',
      refs: [{ type: 'pose', id: 'P001', label: 'P001', variant: 'default', image_url: 'https://ai-pose-gallery.anhao.app/img/P001.png' }],
    })
    const du2 = await svc.recordUsed({
      kind: 'item', target: 'imgedit', name: 'P001 Depth',
      refs: [{ type: 'pose', id: 'P001', label: 'P001', variant: 'depth', image_url: 'https://ai-pose-gallery.anhao.app/img/depth/P001.webp' }],
    })
    assert.notEqual(du1.item.id, du2.item.id)
    assert.match(du2.item.id, /:depth$/)
    const delOne = await svc.deleteUsed(du1.item.id)
    assert.equal(delOne.removed, 1)
    assert.equal((await svc.listUsed()).length, 1)

    // Long (>500 char) prompt-only entries differing only after char 500 get distinct IDs
    const basePrompt = 'A'.repeat(520)
    const pA = sanitizeUsedEntry({ target: 'image', prompt: basePrompt + '-one' })
    const pB = sanitizeUsedEntry({ target: 'image', prompt: basePrompt + '-two' })
    assert.notEqual(pA.id, pB.id)

    // Depth downloaded file matches cleanup regex (oldActive is also unreferenced here)
    const oldDepth = path.join(inputDir, 'insp-pose-P001-depth-44444444.webp')
    await fsp.writeFile(oldDepth, fakePng)
    await fsp.utimes(oldDepth, oldTime, oldTime)
    const dryDepth = await svc.cleanupDownloads({ dryRun: true, activePaths: [oldActive.toUpperCase()] })
    assert.equal(dryDepth.removableFiles, 1)

    // Corrupt non-object JSON ("null" / "123") blocks overwrite
    await fsp.writeFile(storeFile, 'null', 'utf8')
    await assert.rejects(() => svc.listUsed(), /损坏/)
    await assert.rejects(() => svc.recordUsed(pA), /损坏/)
    assert.equal(await fsp.readFile(storeFile, 'utf8'), 'null')

    // Legacy array format loads cleanly as favorites with empty used index
    await fsp.writeFile(storeFile, JSON.stringify([{
      id: 'item:character:legacy_1', kind: 'item', type: 'character', itemId: 'legacy_1',
      name: 'Legacy', image_url: 'https://ai-pose-gallery.anhao.app/img/character/legacy_1.png',
    }]), 'utf8')
    assert.equal((await svc.listFavorites()).length, 1)
    assert.equal((await svc.listUsed()).length, 0)
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true })
  }
})

test('single-item favorite payload carries type and passes server sanitization', () => {
  const image = 'https://ai-pose-gallery.anhao.app/img/character/char_001.webp'
  const normalized = {
    type: 'character', id: 'char_001', image_url: image, thumbnail_url: image,
    mannequin_url: '', depth_url: '', depth_thumbnail_url: '', variant: 'default',
    source: 'Atlas', license: 'CC', is_nsfw: false,
  }
  const payload = buildInspirationFavoriteItemPayload(
    { type: 'character', title: '林清禾', name_en: 'Lin Qinghe', image_url: image },
    normalized,
    'item:character:char_001',
  )
  assert.equal(payload.type, 'character')
  const clean = sanitizeFavoriteEntry(payload)
  assert.ok(clean, 'server sanitizer must accept the client favorite payload')
  assert.equal(clean.type, 'character')
  assert.equal(clean.name_en, 'Lin Qinghe')
  // Without type the server rejects the item; this is the shape that returned 400.
  const legacy = Object.assign({}, payload)
  delete legacy.type
  assert.equal(sanitizeFavoriteEntry(legacy), null)
})

test('inspiration service enforces SFW server-side unless developer mode is verified', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-insp-gate-'))
  const storeFile = path.join(tmp, 'inspiration.json')
  const inputDir = path.join(tmp, 'input')
  const image = 'https://ai-pose-gallery.anhao.app/img/character/base.png'
  const nsfwImage = 'https://ai-pose-gallery.anhao.app/img/pose/nsfw.png'
  const safePoseImage = 'https://ai-pose-gallery.anhao.app/img/pose/safe.png'
  const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const mcpCalls = []
  const jsonRpc = (body, value) => new Response(JSON.stringify({
    jsonrpc: '2.0', id: body.id,
    result: { content: [{ type: 'text', text: JSON.stringify(value) }] },
  }), { status: 200, headers: { 'content-type': 'application/json' } })
  const fetchFn = async (url, init = {}) => {
    if (String(url).endsWith('/mcp')) {
      const body = JSON.parse(init.body)
      mcpCalls.push(body)
      if (body.params.name === 'get_item_detail') {
        return jsonRpc(body, { id: 'p-nsfw', type: 'pose', is_nsfw: true, image_url: nsfwImage })
      }
      if (body.params.name === 'search_poses') {
        if (body.params.arguments && body.params.arguments.include_nsfw === false) {
          return jsonRpc(body, { items: [{ id: 'p-safe', type: 'pose', is_nsfw: false, image_url: safePoseImage }], total_matched: 1 })
        }
        return jsonRpc(body, { items: [{ id: 'p-nsfw', type: 'pose', is_nsfw: true, image_url: nsfwImage }], total_matched: 1 })
      }
      if (body.params.name === 'compose_character_recipe') {
        const include = Boolean(body.params.arguments && body.params.arguments.include_nsfw)
        return jsonRpc(body, {
          prompt: 'recipe prompt',
          reference_images: include
            ? [{ type: 'pose', id: 'p-nsfw', is_nsfw: true, image_url: nsfwImage }]
            : [{ type: 'pose', id: 'p-safe', is_nsfw: false, image_url: safePoseImage }],
        })
      }
    }
    return new Response(fakePng, { status: 200, headers: { 'content-type': 'image/png' } })
  }
  let unlocked = false
  const svc = createInspirationService({
    state: {},
    services: {},
    fetchFn,
    getFavoritesFile: () => storeFile,
    getInputDir: () => inputDir,
  }, { isDeveloperUnlocked: () => unlocked })
  const isLocked = (err) => err.status === 403 && err.code === 'developer_mode_required'
  const nsfwFav = {
    id: 'item:portrait:nsfw', kind: 'item', type: 'portrait', itemId: 'nsfw',
    name: 'NSFW portrait', image_url: nsfwImage, is_nsfw: true,
  }
  const nsfwUsed = {
    kind: 'item', target: 'imgedit', name: 'NSFW pose', is_nsfw: true,
    refs: [{ type: 'pose', id: 'nsfw', image_url: nsfwImage, is_nsfw: true }],
  }
  try {
    // Locked by default: NSFW requests are rejected before any MCP/network call.
    await assert.rejects(() => svc.search({ kind: 'pose', includeNsfw: true }), isLocked)
    await assert.rejects(() => svc.composeRecipe({ includeNsfw: true, random: true }), isLocked)
    await assert.rejects(() => svc.saveFavorite(nsfwFav), isLocked)
    await assert.rejects(() => svc.recordUsed(nsfwUsed), isLocked)
    await assert.rejects(() => svc.downloadAssets([{ type: 'pose', id: 'nsfw', url: nsfwImage, is_nsfw: true }]), isLocked)
    assert.equal(mcpCalls.length, 0)
    // Detail metadata is fetched, then rejected and left uncached because it is 18+.
    await assert.rejects(() => svc.getItemDetail('pose', 'p-nsfw'), isLocked)
    assert.equal(mcpCalls.length, 1)
    // Once observed, an 18+ URL is denied through the image proxy and downloader
    // even if a later caller omits the is_nsfw flag.
    await assert.rejects(() => svc.proxyImage(nsfwImage), isLocked)
    await assert.rejects(() => svc.downloadAssets([{ type: 'pose', id: 'p-nsfw', url: nsfwImage }]), isLocked)

    // Safe items can still be stored while locked.
    await svc.saveFavorite({
      id: 'item:character:safe', kind: 'item', type: 'character', itemId: 'safe',
      name: 'Safe', image_url: image,
    })
    await svc.recordUsed({
      kind: 'item', target: 'imgedit', name: 'Safe',
      refs: [{ type: 'character', id: 'safe', image_url: image }],
    })

    unlocked = true
    await svc.saveFavorite(nsfwFav)
    const savedUsed = await svc.recordUsed(nsfwUsed)
    assert.equal(savedUsed.item.is_nsfw, true)

    unlocked = false
    assert.deepEqual((await svc.listFavorites()).map((item) => item.id), ['item:character:safe'])
    assert.deepEqual((await svc.listUsed()).map((item) => item.id), ['used:item:character:safe'])

    unlocked = true
    assert.equal((await svc.listFavorites()).length, 2)
    assert.equal((await svc.listUsed()).length, 2)
    const searchOut = await svc.search({ kind: 'pose', includeNsfw: true })
    assert.equal(searchOut.items[0].is_nsfw, true)
    assert.equal(mcpCalls.find((call) => call.params.name === 'search_poses').params.arguments.include_nsfw, true)
    await svc.composeRecipe({ includeNsfw: true, random: true })
    assert.equal(mcpCalls.find((call) => call.params.name === 'compose_character_recipe').params.arguments.include_nsfw, true)
    const detail = await svc.getItemDetail('pose', 'p-nsfw')
    assert.equal(detail.is_nsfw, true)
    const downloaded = await svc.downloadAssets([{ type: 'pose', id: 'nsfw', url: nsfwImage, is_nsfw: true }])
    assert.ok(downloaded.files[0].path)

    // Re-locking hides stored/cached 18+ material again.
    unlocked = false
    await assert.rejects(() => svc.getItemDetail('pose', 'p-nsfw'), isLocked)
    await assert.rejects(() => svc.proxyImage(nsfwImage), isLocked)
    await assert.rejects(() => svc.downloadAssets([{ type: 'pose', id: 'p-nsfw', url: nsfwImage }]), isLocked)
    await assert.rejects(() => svc.saveFavorite({
      id: 'item:portrait:nsfw-unflagged', kind: 'item', type: 'portrait', itemId: 'nsfw-unflagged',
      name: 'Unflagged', image_url: nsfwImage,
    }), isLocked)
    await assert.rejects(() => svc.recordUsed({
      kind: 'item', target: 'imgedit', name: 'Unflagged',
      refs: [{ type: 'pose', id: 'p-nsfw', image_url: nsfwImage }],
    }), isLocked)
    assert.equal((await svc.listFavorites()).length, 1)
    assert.equal((await svc.listUsed()).length, 1)
    const safeSearch = await svc.search({ kind: 'pose' })
    assert.equal(safeSearch.items.length, 1)
    assert.equal(safeSearch.items[0].is_nsfw, false)
    assert.equal(mcpCalls.filter((call) => call.params.name === 'search_poses').pop().params.arguments.include_nsfw, false)
    const safeRecipe = await svc.composeRecipe({ random: true, includeNsfw: false })
    assert.equal(safeRecipe.reference_images[0].is_nsfw, false)
    const safeProxy = await svc.proxyImage(safePoseImage)
    assert.ok(safeProxy.buffer.length > 0)
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true })
  }
})

test('revoking developer mode mid-flight blocks NSFW search/recipe replies and avoids cache poisoning', async () => {
  const nsfwImage = 'https://ai-pose-gallery.anhao.app/img/pose/race-nsfw.png'
  const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const gates = []
  const calls = []
  const jsonRpc = (body, value) => new Response(JSON.stringify({
    jsonrpc: '2.0', id: body.id,
    result: { content: [{ type: 'text', text: JSON.stringify(value) }] },
  }), { status: 200, headers: { 'content-type': 'application/json' } })
  const fetchFn = async (url, init = {}) => {
    if (!String(url).endsWith('/mcp')) {
      return new Response(fakePng, { status: 200, headers: { 'content-type': 'image/png' } })
    }
    const body = JSON.parse(init.body)
    calls.push(body.params.name)
    await new Promise((resolve) => { gates.push(resolve) })
    if (body.params.name === 'search_poses') {
      return jsonRpc(body, { items: [{ id: 'race-nsfw', type: 'pose', is_nsfw: true, image_url: nsfwImage }], total_matched: 1 })
    }
    if (body.params.name === 'compose_character_recipe') {
      return jsonRpc(body, {
        prompt: 'race prompt',
        reference_images: [{ type: 'pose', id: 'race-nsfw', is_nsfw: true, image_url: nsfwImage }],
      })
    }
    return jsonRpc(body, {})
  }
  let unlocked = true
  const svc = createInspirationService({
    state: {},
    services: {},
    fetchFn,
    getFavoritesFile: () => '',
    getInputDir: () => '',
  }, { isDeveloperUnlocked: () => unlocked })
  const isLocked = (err) => err.status === 403 && err.code === 'developer_mode_required'

  const first = svc.search({ kind: 'pose', includeNsfw: true })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(calls, ['search_poses'])
  unlocked = false
  gates.shift()()
  await assert.rejects(() => first, isLocked)

  // A new unlock must reach MCP again: the discarded response was not cached.
  unlocked = true
  const second = svc.search({ kind: 'pose', includeNsfw: true })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(calls, ['search_poses', 'search_poses'])
  gates.shift()()
  const secondResult = await second
  assert.equal(secondResult.items[0].is_nsfw, true)

  const recipe = svc.composeRecipe({ includeNsfw: true, random: true })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(calls, ['search_poses', 'search_poses', 'compose_character_recipe'])
  unlocked = false
  gates.shift()()
  await assert.rejects(() => recipe, isLocked)
})

test('on-demand recheck gates 18+ operations and lists while keeping access on inconclusive checks', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'tela-insp-recheck-'))
  const storeFile = path.join(tmp, 'inspiration.json')
  const inputDir = path.join(tmp, 'input')
  const nsfwImage = 'https://ai-pose-gallery.anhao.app/img/pose/recheck-nsfw.png'
  const safePoseImage = 'https://ai-pose-gallery.anhao.app/img/pose/recheck-safe.png'
  const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const mcpCalls = []
  let imageFetches = 0
  let unlocked = true
  let mode = 'allow' // allow | lock | throw
  let ensureCalls = 0
  const jsonRpc = (body, value) => new Response(JSON.stringify({
    jsonrpc: '2.0', id: body.id,
    result: { content: [{ type: 'text', text: JSON.stringify(value) }] },
  }), { status: 200, headers: { 'content-type': 'application/json' } })
  const fetchFn = async (url, init = {}) => {
    if (String(url).endsWith('/mcp')) {
      const body = JSON.parse(init.body)
      mcpCalls.push(body.params.name)
      if (body.params.name === 'get_item_detail') {
        return jsonRpc(body, { id: 'recheck-detail', type: 'pose', is_nsfw: true, image_url: nsfwImage })
      }
      if (body.params.name === 'search_poses') {
        if (body.params.arguments && body.params.arguments.include_nsfw === false) {
          return jsonRpc(body, { items: [{ id: 'recheck-safe', type: 'pose', is_nsfw: false, image_url: safePoseImage }], total_matched: 1 })
        }
        return jsonRpc(body, { items: [{ id: 'recheck-nsfw', type: 'pose', is_nsfw: true, image_url: nsfwImage }], total_matched: 1 })
      }
      if (body.params.name === 'compose_character_recipe') {
        return jsonRpc(body, {
          prompt: 'recheck recipe',
          reference_images: [{ type: 'pose', id: 'recheck-nsfw', is_nsfw: true, image_url: nsfwImage }],
        })
      }
    }
    imageFetches += 1
    return new Response(fakePng, { status: 200, headers: { 'content-type': 'image/png' } })
  }
  const svc = createInspirationService({
    state: {},
    services: {},
    fetchFn,
    getFavoritesFile: () => storeFile,
    getInputDir: () => inputDir,
  }, {
    isDeveloperUnlocked: () => unlocked,
    ensureDeveloperFresh: async () => {
      ensureCalls += 1
      if (mode === 'lock') unlocked = false
      else if (mode === 'throw') throw new Error('network down')
    },
  })
  const isLocked = (err) => err.status === 403 && err.code === 'developer_mode_required'
  try {
    // Safe browsing never triggers the 18+ recheck path.
    const safeSearch = await svc.search({ kind: 'pose' })
    assert.equal(safeSearch.items[0].is_nsfw, false)
    assert.equal(ensureCalls, 0)

    // A stale check that confirms "not starred" blocks 18+ search before MCP.
    const beforeSearch = mcpCalls.length
    mode = 'lock'
    await assert.rejects(() => svc.search({ kind: 'pose', includeNsfw: true }), isLocked)
    assert.equal(ensureCalls, 1)
    assert.equal(mcpCalls.length, beforeSearch)

    // An inconclusive check (thrown/network error) keeps the verified session usable.
    unlocked = true
    mode = 'throw'
    const nsfwOut = await svc.search({ kind: 'pose', includeNsfw: true })
    assert.equal(nsfwOut.items[0].is_nsfw, true)
    assert.equal(ensureCalls, 2)
    assert.equal(unlocked, true)

    // 18+ recipe is gated before touching MCP when the recheck locks.
    unlocked = true
    mode = 'lock'
    const beforeRecipe = mcpCalls.length
    await assert.rejects(() => svc.composeRecipe({ includeNsfw: true, random: true }), isLocked)
    assert.equal(mcpCalls.length, beforeRecipe)

    // Seed safe and 18+ favorites while allowed; a stale listing rechecks and
    // hides the 18+ entry when the star is gone.
    mode = 'allow'
    unlocked = true
    await svc.saveFavorite({
      id: 'item:character:recheck-safe', kind: 'item', type: 'character', itemId: 'recheck-safe',
      name: 'Safe', image_url: safePoseImage,
    })
    await svc.saveFavorite({
      id: 'item:portrait:recheck-nsfw', kind: 'item', type: 'portrait', itemId: 'recheck-nsfw',
      name: 'NSFW', image_url: nsfwImage, is_nsfw: true,
    })
    mode = 'lock'
    unlocked = true
    const favs = await svc.listFavorites()
    assert.deepEqual(favs.map((item) => item.id), ['item:character:recheck-safe'])
    assert.equal(unlocked, false)

    // Saving or recording 18+ entries while locked rejects after the fresh check.
    unlocked = true
    mode = 'lock'
    await assert.rejects(() => svc.saveFavorite({
      id: 'item:portrait:recheck-nsfw-2', kind: 'item', type: 'portrait', itemId: 'recheck-nsfw-2',
      name: 'NSFW 2', image_url: nsfwImage, is_nsfw: true,
    }), isLocked)
    unlocked = true
    mode = 'lock'
    await assert.rejects(() => svc.recordUsed({
      kind: 'item', target: 'imgedit', name: 'NSFW used', is_nsfw: true,
      refs: [{ type: 'pose', id: 'recheck-nsfw', image_url: nsfwImage, is_nsfw: true }],
    }), isLocked)

    // Detail metadata is fetched, then the fresh check rejects before caching.
    unlocked = true
    mode = 'lock'
    const beforeDetail = mcpCalls.length
    await assert.rejects(() => svc.getItemDetail('pose', 'recheck-detail'), isLocked)
    assert.equal(mcpCalls.length, beforeDetail + 1)

    // A known 18+ URL is denied before any image fetch when the recheck locks;
    // safe images never trigger a recheck.
    unlocked = true
    mode = 'lock'
    const beforeProxy = imageFetches
    await assert.rejects(() => svc.proxyImage(nsfwImage), isLocked)
    assert.equal(imageFetches, beforeProxy)
    unlocked = true
    mode = 'allow'
    const beforeSafeProxy = ensureCalls
    const safeProxy = await svc.proxyImage(safePoseImage)
    assert.ok(safeProxy.buffer.length > 0)
    assert.equal(ensureCalls, beforeSafeProxy)
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true })
  }
})

test('locked inspiration responses filter unexpected NSFW fields from search and recipes', async () => {
  const nsfwImage = 'https://ai-pose-gallery.anhao.app/img/pose/rogue-nsfw.png'
  const jsonRpc = (body, value) => new Response(JSON.stringify({
    jsonrpc: '2.0', id: body.id,
    result: { content: [{ type: 'text', text: JSON.stringify(value) }] },
  }), { status: 200, headers: { 'content-type': 'application/json' } })
  const fetchFn = async (url, init = {}) => {
    const body = JSON.parse(init.body)
    if (body.params.name === 'search_poses') {
      return jsonRpc(body, { items: [{ id: 'rogue-nsfw', type: 'pose', is_nsfw: true, image_url: nsfwImage }], total_matched: 2 })
    }
    if (body.params.name === 'compose_character_recipe') {
      return jsonRpc(body, {
        prompt: 'kept prompt',
        reference_images: [{ type: 'pose', id: 'rogue-nsfw', is_nsfw: true, image_url: nsfwImage }],
        refs: [{ type: 'pose', id: 'rogue-nsfw', is_nsfw: true, image_url: nsfwImage }],
      })
    }
    return jsonRpc(body, {})
  }
  const svc = createInspirationService({
    state: {},
    services: {},
    fetchFn,
    getFavoritesFile: () => '',
    getInputDir: () => '',
  }, { isDeveloperUnlocked: () => false })
  const isLocked = (err) => err.status === 403 && err.code === 'developer_mode_required'

  const out = await svc.search({ kind: 'pose' })
  assert.deepEqual(out.items, [])
  assert.equal(out.total_matched, 1)
  const recipe = await svc.composeRecipe({ random: true, includeNsfw: false })
  assert.deepEqual(recipe.reference_images, [])
  assert.deepEqual(recipe.refs, [])
  assert.equal(recipe.prompt, 'kept prompt')
  await assert.rejects(() => svc.proxyImage(nsfwImage), isLocked)
})

test('developer gate routes default to locked, require consent, and reject unauthorized NSFW requests', async () => {
  const status = await invokeRoute('GET', '/inspiration/developer')
  assert.equal(status.statusCode, 200)
  assert.equal(status.json.verified, false)
  assert.equal(status.json.repo, 'GDWhisper/dsh-creative-studio')
  assert.equal(status.json.sessionOnly, true)

  const search = await invokeRoute('POST', '/inspiration/search', { kind: 'pose', includeNsfw: true })
  assert.equal(search.statusCode, 403)
  assert.equal(search.json.code, 'developer_mode_required')

  const recipe = await invokeRoute('POST', '/inspiration/recipe', { includeNsfw: true, random: true })
  assert.equal(recipe.statusCode, 403)
  assert.equal(recipe.json.code, 'developer_mode_required')

  const favorite = await invokeRoute('POST', '/inspiration/favorites', {
    id: 'item:pose:gate-lock', kind: 'item', type: 'pose', itemId: 'gate-lock', name: 'Gate',
    image_url: 'https://ai-pose-gallery.anhao.app/img/pose/gate-lock.png', is_nsfw: true,
  })
  assert.equal(favorite.statusCode, 403)
  assert.equal(favorite.json.code, 'developer_mode_required')

  const used = await invokeRoute('POST', '/inspiration/used', {
    kind: 'item', target: 'imgedit', name: 'Gate',
    refs: [{ type: 'pose', id: 'gate-lock', image_url: 'https://ai-pose-gallery.anhao.app/img/pose/gate-lock.png', is_nsfw: true }],
  })
  assert.equal(used.statusCode, 403)
  assert.equal(used.json.code, 'developer_mode_required')

  const download = await invokeRoute('POST', '/inspiration/download', {
    items: [{ type: 'pose', id: 'gate-lock', url: 'https://ai-pose-gallery.anhao.app/img/pose/gate-lock.png', is_nsfw: true }],
  })
  assert.equal(download.statusCode, 403)
  assert.equal(download.json.code, 'developer_mode_required')

  const noConsent = await invokeRoute('POST', '/inspiration/developer/authorize', {})
  assert.equal(noConsent.statusCode, 400)
  assert.equal(noConsent.json.code, 'consent_required')
  const falseConsent = await invokeRoute('POST', '/inspiration/developer/authorize', { consent: false })
  assert.equal(falseConsent.statusCode, 400)
  assert.equal(falseConsent.json.code, 'consent_required')

  // Malformed JSON is rejected before any gh invocation.
  const badReq = Readable.from([Buffer.from('{broken', 'utf8')])
  badReq.method = 'POST'
  badReq.url = '/api/studio-workbench/inspiration/developer/authorize'
  badReq.headers = { 'content-type': 'application/json' }
  const chunks = []
  let badStatus = 0
  await __handleForTest(badReq, {
    writeHead(code) { badStatus = code },
    write(chunk) { chunks.push(Buffer.from(chunk)) },
    end(chunk) { if (chunk !== undefined) chunks.push(Buffer.from(chunk)) },
  }, { ctx: null })
  assert.equal(badStatus, 400)

  // Use a local stubbed service instead of global __handleForTest so revoke
  // never triggers the real telemetry diag writer (studio-workbench.log).
  const localCalls = []
  const localRoute = createInspirationRouteHarness({
    inspiration: {},
    developerMode: {
      revoke: () => { localCalls.push('revoke'); return { verified: false } },
      recheck: async () => { localCalls.push('recheck'); return { verified: false, recheck: 'locked' } },
    },
  })
  const revoke = await localRoute('POST', '/inspiration/developer/revoke', {})
  assert.equal(revoke.statusCode, 200)
  assert.equal(revoke.json.verified, false)

  const recheck = await localRoute('POST', '/inspiration/developer/recheck', {})
  assert.equal(recheck.statusCode, 200)
  assert.equal(recheck.json.verified, false)
  assert.equal(recheck.json.recheck, 'locked')
  assert.deepEqual(localCalls, ['revoke', 'recheck'])
})

test('developer authorize route forwards explicit consent and preserves gh error codes', async () => {
  const calls = []
  const services = {
    inspiration: {},
    developerMode: {
      status: () => ({ verified: false }),
      verify: async () => { calls.push('verify'); return { verified: true, login: 'octocat' } },
      recheck: async () => ({ verified: true, recheck: 'verified', login: 'octocat' }),
      revoke: () => { calls.push('revoke'); return { verified: false } },
    },
  }
  const routeCall = createInspirationRouteHarness(services)

  const ok = await routeCall('POST', '/inspiration/developer/authorize', { consent: true })
  assert.equal(ok.statusCode, 200)
  assert.equal(ok.json.verified, true)
  assert.deepEqual(calls, ['verify'])

  const rechecked = await routeCall('POST', '/inspiration/developer/recheck', {})
  assert.equal(rechecked.statusCode, 200)
  assert.equal(rechecked.json.recheck, 'verified')

  // Inconclusive rechecks come back as a normal 200 body, so the client can
  // keep the session verified and surface only a warning.
  services.developerMode.recheck = async () => ({
    verified: true, recheck: 'error', recheckError: 'gh_timeout', login: 'octocat',
  })
  const inconclusive = await routeCall('POST', '/inspiration/developer/recheck', {})
  assert.equal(inconclusive.statusCode, 200)
  assert.equal(inconclusive.json.verified, true)
  assert.equal(inconclusive.json.recheck, 'error')
  assert.equal(inconclusive.json.recheckError, 'gh_timeout')

  const expected = [
    ['gh_missing', 503],
    ['gh_unauthenticated', 400],
    ['gh_timeout', 504],
    ['gh_failed', 502],
    ['invalid_response', 502],
    ['gh_aborted', 499],
  ]
  for (const [code, status] of expected) {
    services.developerMode.verify = async () => {
      const err = new Error('failed ' + code)
      err.code = code
      err.status = status
      throw err
    }
    const out = await routeCall('POST', '/inspiration/developer/authorize', { consent: true })
    assert.equal(out.statusCode, status, code)
    assert.equal(out.json.code, code)
  }
})
