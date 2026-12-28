// DSH chat image tools (tela_generate_image & tela_edit_image) registration and health checks.
import { existsSync, promises as fsp } from 'node:fs'
import path from 'node:path'

export function createImageToolsService(ctx) {
  const { name, paths, state, services } = ctx

  const TELA_IMAGE_TOOL_ASPECTS = ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '21:9']
  const TELA_IMAGE_TOOL_ASPECT_PARTS = {
    '1:1': [1, 1],
    '4:3': [4, 3],
    '3:4': [3, 4],
    '16:9': [16, 9],
    '9:16': [9, 16],
    '3:2': [3, 2],
    '2:3': [2, 3],
    '21:9': [21, 9],
  }
  const TELA_IMAGE_TOOL_DEFAULT_MEGAPIXELS = 4

  const TELA_IMAGE_TOOL_OUTPUT_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['images', 'summary'],
    properties: {
      images: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['path', 'name', 'width', 'height', 'seed'],
          properties: {
            attachment: { type: 'object' },
            path: { type: 'string' },
            name: { type: 'string' },
            width: { type: 'integer' },
            height: { type: 'integer' },
            seed: { type: 'integer' },
          },
        },
      },
      summary: { type: 'string' },
    },
  }

  function telaImageToolPrompt(args) {
    const prompt = args && typeof args.prompt === 'string' ? args.prompt.trim() : ''
    if (!prompt) throw new Error('请提供图片提示词')
    return prompt
  }

  function telaImageToolSeed(args) {
    if (!args || args.seed === undefined || args.seed === null) return undefined
    const seed = Number(args.seed)
    if (!Number.isInteger(seed) || seed < -1 || seed > 2147483647) {
      throw new Error('seed 必须是 -1 到 2147483647 之间的整数；-1 表示随机')
    }
    return seed
  }

  function telaImageToolExplicitPaths(args) {
    if (!args || args.images === undefined || args.images === null) return []
    if (!Array.isArray(args.images)) throw new Error('images 必须是图片路径数组')
    const paths = []
    for (const item of args.images) {
      if (typeof item !== 'string') throw new Error('images 的每一项都必须是图片路径')
      const trimmed = item.trim()
      if (trimmed) paths.push(trimmed)
    }
    if (paths.length > services.engine.IMAGE_EDIT_MAX_REFS) {
      throw new Error('最多支持 ' + services.engine.IMAGE_EDIT_MAX_REFS + ' 张参考图')
    }
    return paths
  }

  function telaImageToolCurrentUserImages(exec) {
    const session = exec && exec.agent && exec.agent.session
    if (!session || typeof session.deriveMessages !== 'function') return []
    let messages
    try {
      messages = session.deriveMessages()
    } catch {
      return []
    }
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index]
      if (!message || message.role !== 'user') continue
      if (message.source && message.source.kind && message.source.kind !== 'user') continue
      const content = Array.isArray(message.content) ? message.content : []
      return content.filter((block) => block && block.type === 'image' && block.attachment)
    }
    return []
  }

  function telaImageToolSize(args, fallbackParts) {
    const rawMegapixels = args && args.megapixels !== undefined && args.megapixels !== null
      ? args.megapixels
      : undefined
    const rawAspect = args && args.aspect_ratio !== undefined && args.aspect_ratio !== null
      ? String(args.aspect_ratio).trim()
      : ''
    let parts = fallbackParts
    if (rawAspect) {
      parts = TELA_IMAGE_TOOL_ASPECT_PARTS[rawAspect]
      if (!parts) throw new Error('不支持的画面比例：' + rawAspect)
    }
    if (!parts) {
      if (rawMegapixels !== undefined) {
        throw new Error('指定 megapixels 时还需要可确定的输出比例')
      }
      return ''
    }
    const megapixels = rawMegapixels === undefined ? TELA_IMAGE_TOOL_DEFAULT_MEGAPIXELS : Number(rawMegapixels)
    if (!Number.isFinite(megapixels) || megapixels < 0.1 || megapixels > 16) {
      throw new Error('megapixels 必须在 0.1 到 16 之间')
    }
    if (!(parts[0] > 0) || !(parts[1] > 0)) throw new Error('图片比例无效')
    const scale = Math.sqrt((megapixels * 1024 * 1024) / (parts[0] * parts[1]))
    const width = Math.max(32, Math.round((parts[0] * scale) / 32) * 32)
    const height = Math.max(32, Math.round((parts[1] * scale) / 32) * 32)
    return width + 'x' + height
  }

  async function telaImageToolEditSources(exec, args, hostCtx) {
    const explicit = telaImageToolExplicitPaths(args)
    if (explicit.length) {
      const first = await services.engine.pngFileDimensions(explicit[0])
      return {
        paths: explicit,
        fallbackParts: first ? [first.width, first.height] : null,
      }
    }
    const blocks = telaImageToolCurrentUserImages(exec)
    if (!blocks.length) {
      throw new Error('没有可用的图片：请把图片附在当前消息里，或在 images 里传图片路径')
    }
    const attachments = hostCtx.get('attachments')
    if (!attachments || typeof attachments.imageHostPath !== 'function') {
      throw new Error('当前环境没有可用的图片附件服务，无法读取消息里的图片')
    }
    const paths = []
    let fallbackParts = null
    for (const block of blocks) {
      const ref = block.attachment
      const hostPath = attachments.imageHostPath(ref)
      if (!hostPath) throw new Error('当前消息里的图片无法读取为本地文件')
      if (!fallbackParts && Number(ref.width) > 0 && Number(ref.height) > 0) {
        fallbackParts = [Number(ref.width), Number(ref.height)]
      }
      paths.push(hostPath)
    }
    if (paths.length > services.engine.IMAGE_EDIT_MAX_REFS) {
      throw new Error('最多支持 ' + services.engine.IMAGE_EDIT_MAX_REFS + ' 张参考图')
    }
    return { paths, fallbackParts }
  }

  async function telaImageToolValue(hostCtx, result) {
    const rows = Array.isArray(result && result.images) ? result.images : []
    if (!rows.length) throw new Error('图片生成接口没有返回可用的图片文件')
    const attachments = hostCtx.get('attachments')
    let embedError = ''
    const images = []
    for (const row of rows) {
      const width = Math.max(0, Math.round(Number(row.width) || 0))
      const height = Math.max(0, Math.round(Number(row.height) || 0))
      const name = String(row.name || path.basename(String(row.path || '')))
      const item = {
        path: String(row.path),
        name,
        width,
        height,
        seed: Number.isFinite(Number(row.seed)) ? Math.trunc(Number(row.seed)) : 0,
      }
      if (attachments && typeof attachments.saveImage === 'function') {
        try {
          const data = await fsp.readFile(row.path)
          item.attachment = await attachments.saveImage({
            data,
            mediaType: services.engine.imageUploadType(row.path),
            name,
          })
        } catch (error) {
          embedError = '图片已生成，但无法在聊天里嵌入显示：' + String((error && error.message) || error)
          services.telemetry.diag(`image tool attachment failed: ${String((error && error.stack) || error)}`)
        }
      } else if (!embedError) {
        embedError = '图片已生成，但当前环境没有图片附件服务，无法在聊天里嵌入显示。'
      }
      images.push(item)
    }
    const first = rows[0]
    const summary = [
      `已生成 ${rows.length} 张图片${first.width && first.height ? `（${first.width}×${first.height}）` : ''}。`,
      ...(embedError ? [embedError] : []),
      `种子：${result.seedRandom ? '随机' : String(result.seed)}`,
      `保存位置：${rows.map((row) => row.path).join('；')}`,
    ].join('\n')
    return { images, summary }
  }

  function renderTelaImageToolValue(_args, value) {
    const blocks = []
    for (const image of value.images) {
      if (image && image.attachment) blocks.push({ type: 'image', attachment: image.attachment })
    }
    blocks.push({ type: 'text', text: value.summary })
    return blocks
  }

  function presentationTelaImageToolValue(_args, value) {
    return {
      images: value.images.map((image) => ({
        path: image.path,
        name: image.name,
        width: image.width,
        height: image.height,
      })),
      summary: value.summary,
    }
  }

  const IMAGE_TOOL_PAGES = ['image', 'imgedit']

  const imageTools = {
    enabled: false,
    ready: false,
    readyPages: [],
    checking: false,
    error: '',
    errorDetail: '',
    pageId: '',
    versionName: '',
    checkedAt: 0,
  }

  let imageToolsTools = null
  let imageToolsHostCtx = null
  let imageToolsDisposers = []
  let imageToolsRegisteredKey = ''
  let imageToolsLoaded = false
  let imageToolsLock = Promise.resolve()

  function withImageToolsLock(fn) {
    const next = imageToolsLock.then(fn, fn)
    imageToolsLock = next.catch(() => undefined)
    return next
  }

  function imageToolsSnapshot() {
    const readyPages = Array.isArray(imageTools.readyPages) ? imageTools.readyPages.slice() : []
    const enabled = Boolean(imageTools.enabled)
    const ready = Boolean(imageTools.ready)
    return {
      enabled,
      ready,
      readyPages,
      partial: Boolean(enabled && ready && readyPages.length > 0 && readyPages.length < IMAGE_TOOL_PAGES.length),
      checking: Boolean(imageTools.checking),
      anomaly: Boolean(imageTools.error),
      error: imageTools.error || '',
      errorDetail: imageTools.errorDetail || '',
      pageId: imageTools.pageId || '',
      versionName: imageTools.versionName || '',
      checkedAt: imageTools.checkedAt || 0,
    }
  }

  function imageToolsConfigError(message, code, pageId = 'image') {
    const error = new Error(message)
    error.status = 400
    error.code = code || 'IMAGE_TOOLS_CONFIG_MISSING'
    error.pageId = pageId
    return error
  }

  async function checkSingleImageToolPage(config, pageId) {
    const label = services.modelConfig.PAGE_DEFS[pageId].label
    const page = services.modelConfig.pageConfigFor(config, pageId)
    if (!page) {
      return {
        ok: false,
        pageId,
        short: '未配置' + label + '模型',
        error: imageToolsConfigError(
          '「' + label + '」页还没有配置图片模型；请先在「模型配置」里配置对应模型版本。',
          'IMAGE_TOOLS_UNCONFIGURED',
          pageId,
        ),
      }
    }
    const version = services.modelConfig.pageVersionFor(config, pageId)
    if (!version) {
      return {
        ok: false,
        pageId,
        short: '未配置' + label + '模型',
        error: imageToolsConfigError(
          '「' + label + '」页还没有可用的图片模型版本；请先在「模型配置」里添加并启用模型版本。',
          'IMAGE_TOOLS_UNCONFIGURED',
          pageId,
        ),
      }
    }
    const validation = await services.modelConfig.validateVersion(pageId, version)
    if (!validation.ok) {
      return {
        ok: false,
        pageId,
        short: label + '配置检查未通过',
        error: services.modelConfig.makeConfigPreflightError(pageId, version, validation),
        versionName: version.name,
      }
    }
    return { ok: true, pageId, versionName: version.name || '' }
  }

  async function checkImageToolsConfig() {
    try {
      const config = await services.configStore.readConfig()
      const pages = {}
      const readyPages = []
      const versionNames = []
      let firstFailed = null
      for (const pageId of IMAGE_TOOL_PAGES) {
        const result = await checkSingleImageToolPage(config, pageId)
        pages[pageId] = result
        if (result.ok) {
          readyPages.push(pageId)
          if (result.versionName) versionNames.push(result.versionName)
        } else if (!firstFailed) {
          firstFailed = result
        }
      }
      const versionName = [...new Set(versionNames)].join(' / ')
      if (!readyPages.length) {
        return {
          ok: false,
          partial: false,
          readyPages: [],
          pages,
          short: firstFailed ? firstFailed.short : '图片配置检查失败',
          error: firstFailed ? firstFailed.error : new Error('图片配置检查失败'),
          versionName: firstFailed ? firstFailed.versionName : '',
        }
      }
      return {
        ok: true,
        partial: readyPages.length < IMAGE_TOOL_PAGES.length,
        readyPages,
        pages,
        versionName,
        warning: firstFailed ? {
          short: firstFailed.short,
          error: firstFailed.error,
          pageId: firstFailed.pageId,
        } : null,
      }
    } catch (error) {
      services.telemetry.diag(`image tools config check failed: ${String((error && error.stack) || error)}`)
      return {
        ok: false,
        partial: false,
        readyPages: [],
        short: '图片配置检查失败',
        error,
      }
    }
  }

  function setImageToolsIssue(short, error, versionName) {
    imageTools.error = short || '图片配置异常'
    imageTools.errorDetail = String((error && error.message) || imageTools.error)
    imageTools.pageId = error && typeof error.pageId === 'string' ? error.pageId : ''
    imageTools.versionName = versionName || imageTools.versionName || ''
    imageTools.checkedAt = Date.now()
  }

  function clearImageToolsIssue() {
    imageTools.error = ''
    imageTools.errorDetail = ''
    imageTools.pageId = ''
    imageTools.checkedAt = Date.now()
  }

  function syncImageToolsRegistration() {
    const targetPages = (imageToolsHostCtx && imageToolsTools && imageTools.enabled && imageTools.ready)
      ? (Array.isArray(imageTools.readyPages) ? imageTools.readyPages.filter((p) => IMAGE_TOOL_PAGES.includes(p)) : [])
      : []
    const targetKey = targetPages.slice().sort().join(',')
    if (targetKey === imageToolsRegisteredKey) return
    if (imageToolsDisposers.length) {
      for (const dispose of imageToolsDisposers.splice(0)) {
        try { dispose() } catch { /* already disposed */ }
      }
    }
    imageToolsRegisteredKey = ''
    if (!targetPages.length) return
    try {
      imageToolsDisposers = registerTelaImageTools(imageToolsHostCtx, imageToolsTools, targetPages)
      imageToolsRegisteredKey = targetKey
    } catch (error) {
      imageTools.ready = false
      imageTools.readyPages = []
      imageTools.error = '聊天生图/改图工具注册失败'
      imageTools.errorDetail = String((error && error.message) || error)
      imageTools.pageId = ''
      services.telemetry.diag(`image tools register failed: ${String((error && error.stack) || error)}`)
    }
  }

  async function loadImageToolsPreference() {
    await withImageToolsLock(async () => {
      const config = await services.configStore.readConfig()
      imageToolsLoaded = true
      imageTools.enabled = config.imageToolsEnabled === true
      imageTools.checking = false
      imageTools.checkedAt = Date.now()
      if (!imageTools.enabled) {
        imageTools.ready = false
        imageTools.readyPages = []
        imageTools.error = ''
        imageTools.errorDetail = ''
        imageTools.pageId = ''
        imageTools.versionName = ''
        syncImageToolsRegistration()
        services.telemetry.pushState(true)
        return
      }
      imageTools.checking = true
      imageTools.ready = false
      imageTools.readyPages = []
      syncImageToolsRegistration()
      services.telemetry.pushState(true)
      const check = await checkImageToolsConfig()
      imageTools.checking = false
      if (check.ok) {
        imageTools.ready = true
        imageTools.readyPages = check.readyPages.slice()
        imageTools.versionName = check.versionName || ''
        if (check.partial && check.warning) {
          setImageToolsIssue(check.warning.short, check.warning.error, check.versionName)
        } else {
          clearImageToolsIssue()
        }
      } else {
        imageTools.enabled = false
        imageTools.ready = false
        imageTools.readyPages = []
        imageTools.versionName = ''
        setImageToolsIssue(check.short, check.error, check.versionName)
        await services.configStore.writeConfig({ imageToolsEnabled: false }).catch((error) => {
          services.telemetry.diag(`image tools disable failed: ${String((error && error.message) || error)}`)
        })
      }
      syncImageToolsRegistration()
      services.telemetry.pushState(true)
    })
  }

  async function setImageToolsEnabled(enabled) {
    return withImageToolsLock(async () => {
      if (!enabled) {
        await services.configStore.writeConfig({ imageToolsEnabled: false })
        imageTools.enabled = false
        imageTools.ready = false
        imageTools.readyPages = []
        imageTools.checking = false
        imageTools.versionName = ''
        clearImageToolsIssue()
        syncImageToolsRegistration()
        services.telemetry.pushState(true)
        return imageToolsSnapshot()
      }
      if (imageTools.enabled && imageTools.ready && !imageToolsSnapshot().partial) return imageToolsSnapshot()

      imageTools.checking = true
      imageTools.ready = false
      imageTools.readyPages = []
      syncImageToolsRegistration()
      services.telemetry.pushState(true)
      const check = await checkImageToolsConfig()
      imageTools.checking = false
      imageTools.checkedAt = Date.now()
      if (!check.ok) {
        imageTools.enabled = false
        imageTools.ready = false
        imageTools.readyPages = []
        imageTools.versionName = ''
        clearImageToolsIssue()
        syncImageToolsRegistration()
        services.telemetry.pushState(true)
        throw check.error || new Error(check.short || '图片配置检查失败')
      }

      await services.configStore.writeConfig({ imageToolsEnabled: true })
      imageTools.enabled = true
      imageTools.ready = true
      imageTools.readyPages = check.readyPages.slice()
      imageTools.versionName = check.versionName || ''
      if (check.partial && check.warning) {
        setImageToolsIssue(check.warning.short, check.warning.error, check.versionName)
      } else {
        clearImageToolsIssue()
      }
      syncImageToolsRegistration()
      services.telemetry.pushState(true)
      return imageToolsSnapshot()
    })
  }

  async function dismissImageToolsIssue() {
    return withImageToolsLock(async () => {
      if (imageTools.enabled && !imageTools.ready) {
        imageTools.enabled = false
        imageTools.readyPages = []
        await services.configStore.writeConfig({ imageToolsEnabled: false }).catch((error) => {
          services.telemetry.diag(`image tools disable failed: ${String((error && error.message) || error)}`)
        })
        syncImageToolsRegistration()
      }
      if (!imageTools.enabled) imageTools.versionName = ''
      clearImageToolsIssue()
      services.telemetry.pushState(true)
      return imageToolsSnapshot()
    })
  }

  async function recheckImageToolsAfterConfigChange(changedPageId = '') {
    if (!imageToolsLoaded) return
    await withImageToolsLock(async () => {
      if (!imageTools.enabled && !imageTools.error) return
      const prevReadyKey = Array.isArray(imageTools.readyPages) ? imageTools.readyPages.slice().sort().join(',') : ''
      const hadError = Boolean(imageTools.error)
      imageTools.checking = true
      services.telemetry.pushState(true)
      const check = await checkImageToolsConfig()
      imageTools.checking = false
      imageTools.checkedAt = Date.now()
      if (check.ok) {
        if (imageTools.enabled) {
          const nextReadyKey = check.readyPages.slice().sort().join(',')
          imageTools.ready = true
          imageTools.readyPages = check.readyPages.slice()
          imageTools.versionName = check.versionName || ''
          if (check.partial && check.warning) {
            const missingPage = check.warning.pageId || ''
            if (hadError || changedPageId === missingPage || nextReadyKey !== prevReadyKey) {
              setImageToolsIssue(check.warning.short, check.warning.error, check.versionName)
            }
          } else {
            clearImageToolsIssue()
          }
        } else {
          imageTools.ready = false
          imageTools.readyPages = []
          imageTools.versionName = ''
          clearImageToolsIssue()
        }
      } else {
        imageTools.ready = false
        imageTools.readyPages = []
        imageTools.versionName = ''
        setImageToolsIssue(check.short, check.error, check.versionName)
        if (imageTools.enabled) {
          imageTools.enabled = false
          await services.configStore.writeConfig({ imageToolsEnabled: false }).catch((error) => {
            services.telemetry.diag(`image tools auto-disable failed: ${String((error && error.message) || error)}`)
          })
        }
      }
      syncImageToolsRegistration()
      services.telemetry.pushState(true)
    })
  }

  async function recheckImageToolsForPage(pageId) {
    if (pageId !== 'image' && pageId !== 'imgedit') return
    await recheckImageToolsAfterConfigChange(pageId).catch((error) => {
      services.telemetry.diag(`image tools recheck failed: ${String((error && error.stack) || error)}`)
    })
  }

  function telaImageToolsModelNote() {
    // Keep this text constant. A state-dependent system section would make DSH
    // emit a visible "system prompt updated" row every time the switch changes.
    // The precise state is shown inside the Tela workbench (the switch tooltip
    // and dismissible notice); the model only needs the generic rule and the
    // place to send the user.
    return 'Tela 本地生图/改图说明：`tela_generate_image`（文生图）和 `tela_edit_image`（图生图）各自以是否出现在你的工具列表为准。未出现的那个工具不要声称可用；用户提出对应请求或询问时，请说明当前该能力不可用，并请用户在 Tela 工作台顶部硬件状态行（显存 / GPU / 温度 / 内存 / 显卡名）右侧的“DSH 本地生图 / 改图能力”开关查看或打开；如果开关无法打开或提示缺少配置，请用户到对应的图片页查看配置错误。'
  }

  function registerTelaImageTools(hostCtx, tools, readyPages = IMAGE_TOOL_PAGES) {
    const allowed = new Set(Array.isArray(readyPages) ? readyPages : IMAGE_TOOL_PAGES)
    const output = {
      schema: TELA_IMAGE_TOOL_OUTPUT_SCHEMA,
      render: renderTelaImageToolValue,
      presentationMeta: presentationTelaImageToolValue,
    }
    const disposers = []
    try {
      if (allowed.has('image')) {
      disposers.push(tools.register({
      name: 'tela_generate_image',
      description: '根据提示词生成一张图片（支持 H3-Image / Ideogram 4.6）。当用户想画图、生成照片、海报、插画、表情包等静态图片时使用。请先用你自己的语言能力把用户需求写成完整、具体的提示词（主体、动作、场景、构图、光线、风格、画幅等），不要只是原样转述用户的话。生成图会直接显示在聊天里并保存到 Tela 图片库；这个工具不会生成视频。默认 1:1、约 4MP。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['prompt'],
        properties: {
          prompt: { type: 'string', description: '完整的图片提示词。根据上下文补全具体细节，而不是直接复制用户原话。' },
          aspect_ratio: {
            type: 'string',
            enum: TELA_IMAGE_TOOL_ASPECTS,
            description: '画幅比例；省略时用 1:1。',
          },
          megapixels: { type: 'number', description: '可选，约多少百万像素，有效范围 0.1 到 16，默认 4。' },
          seed: { type: 'integer', description: '可选种子，-1 表示随机；省略也随机。' },
        },
      },
      output,
      async execute(args) {
        if (!imageTools.enabled || !imageTools.ready || !imageTools.readyPages.includes('image')) {
          throw new Error('DSH 本地文生图能力当前未开启或不可用' + (imageTools.error ? '：' + imageTools.error : ''))
        }
        const prompt = telaImageToolPrompt(args)
        const size = telaImageToolSize(args, [1, 1])
        const seed = telaImageToolSeed(args)
        const result = await services.engine.executeImageWork('text', { prompt, size, seed }, { ensure: true })
        return telaImageToolValue(hostCtx, result)
      },
    }))
      }

      if (allowed.has('imgedit')) {
      disposers.push(tools.register({
      name: 'tela_edit_image',
      description: '根据文字指令修改已有图片（支持 H3-Image / Ideogram 4.6 图生图）。当用户想改图、换背景、加删元素、调整风格或对刚生成的图片继续修改时使用。请先用你自己的语言能力写出完整、具体的修改提示词。若当前用户消息附带了图片，省略 images，工具会自动使用当前消息里的图片；修改之前生成的图片时，把那张图片的保存路径填进 images。最多 16 张参考图。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['prompt'],
        properties: {
          prompt: { type: 'string', description: '完整的改图提示词。根据上下文补全具体细节。' },
          images: {
            type: 'array',
            items: { type: 'string' },
            description: '本地图片路径数组。当前消息带图时通常留空；修改之前生成的图片时传它的保存路径。',
          },
          aspect_ratio: {
            type: 'string',
            enum: TELA_IMAGE_TOOL_ASPECTS,
            description: '可选输出比例；省略时跟随第一张参考图（未知尺寸时由引擎决定）。',
          },
          megapixels: { type: 'number', description: '可选，约多少百万像素，有效范围 0.1 到 16，默认 4；省略比例时按参考图比例计算。' },
          seed: { type: 'integer', description: '可选种子，-1 表示随机；省略也随机。' },
          snapback: {
            type: 'boolean',
            description: '仅 Ideogram 4.6 生效：true（默认）锁死未改动区域的背景像素；换背景、全局换光或多图新场景合成时请传 false。',
          },
        },
      },
      output,
      async execute(args, exec) {
        if (!imageTools.enabled || !imageTools.ready || !imageTools.readyPages.includes('imgedit')) {
          throw new Error('DSH 本地图生图能力当前未开启或不可用' + (imageTools.error ? '：' + imageTools.error : ''))
        }
        const prompt = telaImageToolPrompt(args)
        const sources = await telaImageToolEditSources(exec, args, hostCtx)
        const size = telaImageToolSize(args, sources.fallbackParts)
        const seed = telaImageToolSeed(args)
        const snapback = typeof args?.snapback === 'boolean' ? args.snapback : undefined
        const result = await services.engine.executeImageWork('edit', { prompt, images: sources.paths, size, seed, snapback }, { ensure: true })
        return telaImageToolValue(hostCtx, result)
      },
    }))
      }
    } catch (error) {
      for (const dispose of disposers.splice(0)) {
        try { dispose() } catch { /* already disposed */ }
      }
      throw error
    }
    return disposers
  }

  function setHostCtx(hostCtx) {
    imageToolsHostCtx = hostCtx
  }

  function attachToolsService(toolsCtx) {
    if (imageToolsTools && imageToolsTools !== toolsCtx.tools) {
      for (const dispose of imageToolsDisposers.splice(0)) {
        try { dispose() } catch { /* already disposed */ }
      }
      imageToolsRegisteredKey = ''
    }
    imageToolsTools = toolsCtx.tools
    toolsCtx.effect(() => () => {
      if (imageToolsTools === toolsCtx.tools) {
        imageToolsTools = null
        imageToolsDisposers = []
        imageToolsRegisteredKey = ''
      }
    }, `${name}: image tools registry`)
    syncImageToolsRegistration()
  }

  return {
    imageTools,
    setHostCtx,
    attachToolsService,
    imageToolsSnapshot,
    loadImageToolsPreference,
    setImageToolsEnabled,
    dismissImageToolsIssue,
    recheckImageToolsAfterConfigChange,
    recheckImageToolsForPage,
    telaImageToolsModelNote,
  }
}
