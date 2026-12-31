// HTTP routes for video/image generation jobs, long-film planning/runs, and super-resolution queues.
import { existsSync } from 'node:fs'
import path from 'node:path'
import { validateLongVideoPlan, longVideoFramesToSeconds } from '../../../longfilm-harness.js'
import { engineLaunchSignature } from '../../../engine-settings.js'
import { isTerminalJobStatus } from '../job-cancel.js'
import { validateWindowConfig, validateShotsArray } from '../longfilm-native.js'

export function createRoutes(ctx) {
  const { runOnce, env, paths, engine, state, jobs, sseClients, engineBase, sendJson, readJsonBody, services } = ctx
  const { readConfig } = services.configStore
  const { sysCache, pushState, diag } = services.telemetry
  const {
    health, submitJob, cancelVideoJob, executeImageWork,
    startEngine, versionFingerprint, resolveResources, resolveEngineOptions,
  } = services.engine
  const { upscales, upscaleQueue, findRelayVae, findUpscalers, upscaleVersionsPayload, startUpscale, cancelUpscale, upscaleSnapshot, clearFinishedUpscales, enqueueUpscales, pumpUpscale } = services.upscale
  const { longFilm, longFilmSnapshot, startLongFilm, cancelLongFilm } = services.longfilm
  const { pageConfigFor, pageVersionFor, validateVersion, PAGE_DEFS } = services.modelConfig
  const { resolvePromptProfile } = services.promptProfiles
  const { isSelectionBackendAvailable, resolveActiveLlm, trFor, noModelMessage, noVisionMessage, LONG_VIDEO_IMAGE_EXTS, prepareLongVideoStyleProfile, generateLongVideoPlan } = services.llmBridge
  const { telaInstall } = services.installer
  // Serialize POST /jobs session-check + engine switch + submission so two concurrent
  // requests cannot interleave startEngine(A) -> startEngine(B) -> submitA onto B's engine.
  let jobPostChain = Promise.resolve()
  const enqueueJobPost = (task) => {
    const next = jobPostChain.then(task, task)
    jobPostChain = next.catch(() => undefined)
    return next
  }

  return async function route(req, res, host, url, sub, method) {
    if (sub === '/jobs' && method === 'POST') {
      const body = await readJsonBody(req)
      return await enqueueJobPost(async () => {
      if (telaInstall.running) {
        return sendJson(res, 409, { error: '正在安装或更新 tela，请完成后再提交任务' })
      }
      const rawPage = String(body.page || '').trim()
      if (rawPage && PAGE_DEFS && !PAGE_DEFS[rawPage]) {
        return sendJson(res, 400, { error: '未知功能页签：' + rawPage })
      }
      const sessionPage = String((engine.session && engine.session.pageId) || '').trim()
      // Callers like remake/scene omit body.page after ensuring their engine; use the
      // session page then, never default an unrelated request onto 'fl' blindly.
      const targetPage = rawPage || sessionPage
      if (!targetPage) {
        return sendJson(res, 400, { error: '请指定任务所属功能 page（fl / ref / remake / scene）' })
      }
      if (!['fl', 'ref', 'remake', 'scene'].includes(targetPage)) {
        return sendJson(res, 400, {
          error: '视频任务仅支持首尾帧（fl）、参考图（ref）、人物替换（remake）或场景替换（scene），不能提交到：' + targetPage,
        })
      }
      const requestedVersionId = String(body.versionId || '').trim()
      const config = await readConfig()
      const targetVersion = pageVersionFor(config, targetPage, requestedVersionId)
      if (!targetVersion) {
        return sendJson(res, 400, {
          error: requestedVersionId
            ? '找不到指定的模型版本：' + requestedVersionId
            : '当前功能还没有模型版本，请先在「修改模型配置」中配置',
          code: 'TARGET_VERSION_NOT_FOUND',
        })
      }

      // (body already read above before acquiring the serialized submit chain)
      // An adopted engine has no child handle but is perfectly usable.
      const live = Boolean(engine.child || engine.adopted)
      const snapshot = live ? await health() : null
      if (!snapshot || !snapshot.ready) {
        diag(`jobs rejected child=${Boolean(engine.child)} adopted=${Boolean(engine.adopted)} health=${Boolean(snapshot)}`)
        return sendJson(res, 409, {
          error: live ? '引擎还在加载权重，稍等它就绪' : '引擎没有在运行，先点「启动当前功能引擎」',
        })
      }

      // Never run a request silently on a different model/session recipe. When the
      // session fingerprint or launch signature differs, switch via the serialized
      // engine supervisor (startEngine already rejects 409 while work is active).
      const session = engine.session || {}
      const targetFingerprint = versionFingerprint(targetPage, targetVersion)
      const nextResources = await resolveResources()
      const nextEngineOptions = await resolveEngineOptions()
      const nextLaunchSignature = engineLaunchSignature(nextResources, nextEngineOptions)
      const sessionMatches = session.fingerprint === targetFingerprint
        && (!session.launchSignature || session.launchSignature === nextLaunchSignature)
      if (!sessionMatches) {
        diag(`jobs session mismatch target=${targetPage}/${targetVersion.id} switching via startEngine`)
        try {
          await startEngine(targetPage, targetVersion.id)
        } catch (error) {
          diag(`jobs auto-switch rejected: ${String((error && error.message) || error)}`, 'warn')
          return sendJson(res, (error && (error.status || error.statusCode)) || 500, {
            error: String((error && error.message) || error),
            code: (error && error.code) || null,
            pageId: (error && error.pageId) || targetPage,
            versionId: (error && error.versionId) || targetVersion.id,
            details: (error && error.details) || null,
          })
        }
        const afterSwitch = await health()
        if (!afterSwitch || !afterSwitch.ready) {
          return sendJson(res, 409, { error: '切换模型后引擎尚未就绪，请稍后再试' })
        }
      }

      diag(`jobs submit page=${targetPage} first=${body.first || '-'} last=${body.last || '-'} size=${body.size} frames=${body.frames} prompt=${String(body.prompt || '').length}ch`)
      try {
        const record = await submitJob(body)
        diag(`jobs accepted id=${record.id}`)
        return sendJson(res, 200, record)
      } catch (error) {
        diag(`jobs failed: ${String(error && error.message || error)}`, 'error')
        const status = (error && (error.status || error.statusCode)) || 500
        return sendJson(res, status === 400 ? 400 : status, {
          error: String(error.message || error),
          code: (error && error.code) || null,
        })
      }
      })
    }

    if (sub === '/jobs/remix' && method === 'POST') {
      return enqueueJobPost(async () => {
        const body = await readJsonBody(req)
        const sourceId = String((body && body.id) || '').trim()
        if (!sourceId) {
          return sendJson(res, 400, { error: '缺少源任务 ID', code: 'MISSING_JOB_ID' })
        }
        if (telaInstall.running) {
          return sendJson(res, 409, { error: '正在安装或更新 tela，请完成后再提交任务' })
        }
        const live = Boolean(engine.child || engine.adopted)
        const snapshot = live ? await health() : null
        if (!snapshot || !snapshot.ready) {
          return sendJson(res, 409, {
            error: live ? '引擎还在加载权重，等它就绪' : '引擎没有在运行，先点「启动当前功能引擎」',
          })
        }
        try {
          const record = await services.engine.remixVideoJob(sourceId, body)
          return sendJson(res, 202, record)
        } catch (error) {
          const status = (error && (error.status || error.statusCode)) || 500
          return sendJson(res, status, {
            error: String((error && error.message) || error),
            code: (error && error.code) || 'REMIX_FAILED',
          })
        }
      })
    }

    if (sub === '/jobs/cancel' && method === 'POST') {
      const body = await readJsonBody(req)
      if (!body || !String(body.id || '').trim()) {
        return sendJson(res, 400, { error: '缺少任务 ID', code: 'MISSING_JOB_ID' })
      }
      try {
        const result = await cancelVideoJob(String(body.id).trim())
        pushState(true)
        return sendJson(res, 200, result)
      } catch (error) {
        const status = (error && (error.status || error.statusCode)) || 500
        diag(`jobs cancel failed ${String(body.id)}: ${String((error && error.message) || error)}`, 'warn')
        return sendJson(res, status, {
          error: String((error && error.message) || error),
          code: (error && error.code) || 'CANCEL_FAILED',
        })
      }
    }

    // Synchronous image work. Unlike a video job there is no queue id to poll:
    // the engine returns the finished bytes in this request. The three routes
    // share one lock because only one request may use the engine at a time.
    const imageRoute = sub === '/image/generate'
      ? 'text'
      : (sub === '/image/edit' ? 'edit' : (sub === '/image/redraw' ? 'redraw' : ''))
    if (imageRoute && method === 'POST') {
      try {
        const body = await readJsonBody(req).catch(() => ({}))
        const result = await executeImageWork(imageRoute, body)
        return sendJson(res, 200, result)
      } catch (error) {
        const message = String(error && error.message || error)
        diag(`image generation failed: ${message}`, 'error')
        const videoVaeHint = imageRoute !== 'text' && /video VAE encoder not found/i.test(message)
          ? '。图生图/改图需要视频 VAE：请在对应的图片模型版本里选择「视频 VAE」'
          : ''
        return sendJson(res, (error && (error.status || error.statusCode)) || 400, {
          error: message + videoVaeHint,
          code: (error && error.code) || undefined,
          details: (error && error.details) || undefined,
        })
      }
    }

    // Long-video dynamic plan: the model decides the segment count and each
    // segment's frame count before any final prompt is written. Segment prompts
    // are written later, during the long-film run, from the real first frames.
    if (sub === '/long-video/plan' && method === 'POST') {
      const body = await readJsonBody(req)
      const language = body.language === 'en' ? 'en' : 'zh'
      const mode = body.mode === 'firstframe' ? 'firstframe' : 'text'
      const idea = String(body.idea || '').trim()
      const firstFile = String(body.first || '').trim()
      const tr = (zh, en) => (language === 'en' ? en : zh)
      if (mode === 'text' && !idea) {
        return sendJson(res, 400, { error: tr('先写整体想法', 'Write the overall story idea first.') })
      }
      if (mode === 'firstframe') {
        if (!firstFile) {
          return sendJson(res, 400, { error: tr('先上传第 1 段首帧', 'Upload the first frame for the first clip first.') })
        }
        if (!existsSync(firstFile) || !LONG_VIDEO_IMAGE_EXTS.has(path.extname(firstFile).toLowerCase())) {
          return sendJson(res, 400, { error: tr('首帧图片不存在或格式不支持', 'The first-frame image is missing or not a supported image file.') })
        }
      }
      const llm = host && host.ctx ? host.ctx.get('llm') : undefined
      const selection = await resolveActiveLlm(host)
      const attachments = host && host.ctx ? host.ctx.get('attachments') : undefined
      if (!selection || !isSelectionBackendAvailable(host, selection)) {
        return sendJson(res, 503, { error: noModelMessage(selection, language) })
      }
      if (mode === 'firstframe' && selection.source !== 'ntr' && !attachments) {
        return sendJson(res, 503, { error: tr('这个 DSH 里没有可用的附件服务', 'No DSH attachment service is available.') })
      }
      try {
        const result = await generateLongVideoPlan({
          host, llm, selection, attachments, mode, idea, firstFile, language,
        })
        const totalFrames = result.plan.segments.reduce((sum, segment) => sum + segment.frames, 0)
        diag(`long-video plan ${selection.provider}${selection.model ? '/' + selection.model : ''} mode=${mode} segments=${result.plan.segments.length} frames=${totalFrames} images=${mode === 'firstframe' ? 1 : 0} repairs=${result.retries}`)
        return sendJson(res, 200, {
          plan: result.plan,
          mode,
          provider: selection.provider,
          model: selection.model,
          images: mode === 'firstframe' ? 1 : 0,
          retries: result.retries,
          totalFrames,
          totalSeconds: Number(longVideoFramesToSeconds(totalFrames).toFixed(3)),
        })
      } catch (error) {
        const issues = Array.isArray(error && error.details) ? error.details : []
        const message = issues.length
          ? tr('AI 长视频计划未通过校验：' + issues.join('；'), 'The AI long-video plan failed validation: ' + issues.join('; '))
          : tr('生成 AI 长视频计划失败：' + String((error && error.message) || error), 'Failed to generate the AI long-video plan: ' + String((error && error.message) || error))
        diag(`long-video plan failed: ${message}`, 'warn')
        return sendJson(res, Number(error && error.status) || 502, {
          error: message,
          details: issues.length ? issues : null,
        })
      }
    }

    // Long video: run the segment list in order, chaining the last frame of each
    // clip into the next shot's first frame, then merge everything at the end.
    if (sub === '/long-film/start' && method === 'POST') {
      if (telaInstall.running) {
        return sendJson(res, 409, { error: '正在安装或更新 tela，请完成后再开始长视频' })
      }
      const live = Boolean(engine.child || engine.adopted)
      const snapshot = live ? await health() : null
      if (!snapshot || !snapshot.ready) {
        return sendJson(res, 409, {
          error: live ? '引擎还在加载权重，等它就绪' : '引擎没有在运行，先点「启动当前功能引擎」',
        })
      }
      if (longFilm.running) return sendJson(res, 409, { error: '已经有一条长视频在跑' })
      const body = await readJsonBody(req)
      const execMode = ['windowed', 'shots'].includes(String(body.execMode || '').trim().toLowerCase())
        ? String(body.execMode).trim().toLowerCase()
        : 'concat'
      const targetPage = body.page === 'ref' ? 'ref' : 'fl'
      const longConfig = await readConfig()
      const longVer = pageVersionFor(longConfig, targetPage, pageConfigFor(longConfig, targetPage) && pageConfigFor(longConfig, targetPage).activeVersionId)
      if (execMode === 'concat' && ((longVer && longVer.kind === 'latent')
        || (engine.session && engine.session.kind === 'latent'))) {
        return sendJson(res, 400, { error: '长视频暂不支持二采；请先在首尾帧页切换回 Pika H3 或其他 H3。' })
      }
      if (execMode === 'windowed' || execMode === 'shots') {
        const rawWinFrames = body.windowFrames !== undefined ? body.windowFrames : 124
        const rawWinOverlap = body.windowOverlap !== undefined ? body.windowOverlap : 0
        const nativeSpec = {
          page: targetPage,
          size: String(body.size || '736x1312'),
          seed: body.seed !== undefined ? body.seed : '-1',
          audio: String(body.audio || 'generate'),
          first: String(body.first || ''),
          refs: Array.isArray(body.refs) ? body.refs : [],
          audios: Array.isArray(body.audios) ? body.audios : [],
          prompt: String(body.prompt || ''),
          windowFrames: rawWinFrames,
          windowOverlap: rawWinOverlap,
          windowBlend: String(body.windowBlend || 'auto'),
          windowRope: String(body.windowRope || 'local'),
          shots: Array.isArray(body.shots) ? body.shots : [],
        }
        if (execMode === 'windowed') {
          nativeSpec.frames = body.frames !== undefined ? Number(body.frames) : 362
          if (!nativeSpec.prompt.trim()) {
            return sendJson(res, 400, { error: '原生窗口化模式需要填写提示词（可用 " || " 分隔多段）' })
          }
          const winCheck = validateWindowConfig({
            windowFrames: nativeSpec.windowFrames,
            windowOverlap: nativeSpec.windowOverlap,
            windowBlend: nativeSpec.windowBlend,
            windowRope: nativeSpec.windowRope,
          }, {
            kind: (longVer && longVer.kind) || (engine.session && engine.session.kind) || '',
            latentActive: Boolean((longVer && longVer.kind === 'latent') || (engine.session && engine.session.kind === 'latent')),
            latentMode: longVer && longVer.kind === 'latent' ? (longVer.latentMode || 'split') : '',
          })
          if (!winCheck.ok) {
            return sendJson(res, 400, { error: winCheck.errors.join('；'), errors: winCheck.errors })
          }
        } else {
          const shotsCheck = validateShotsArray(nativeSpec.shots, {
            hasTopLevelPrompt: Boolean(String(body.prompt || '').trim()),
          })
          if (!shotsCheck.ok) {
            return sendJson(res, 400, { error: shotsCheck.errors.join('；'), errors: shotsCheck.errors })
          }
          nativeSpec.shots = shotsCheck.normalized
        }
        try {
          const fakeShots = execMode === 'shots'
            ? nativeSpec.shots
            : [{ prompt: nativeSpec.prompt, size: nativeSpec.size, frames: nativeSpec.frames }]
          const result = await startLongFilm(fakeShots, String(body.name || '').trim(), body.lang, {
            execMode,
            nativeSpec,
            idea: String(body.idea || nativeSpec.prompt || '').trim(),
          })
          return sendJson(res, 200, result)
        } catch (error) {
          return sendJson(res, (error && error.status) || 500, { error: String((error && error.message) || error) })
        }
      }
      const shots = Array.isArray(body.shots) ? body.shots : []
      const language = body.lang === 'en' ? 'en' : 'zh'
      const tr = (zh, en) => (language === 'en' ? en : zh)
      const dynamicInput = body.dynamic && typeof body.dynamic === 'object' && !Array.isArray(body.dynamic)
        ? body.dynamic
        : null
      let dynamic = null
      if (dynamicInput) {
        const checkedPlan = validateLongVideoPlan(dynamicInput.plan)
        if (!checkedPlan.ok) {
          return sendJson(res, 400, {
            error: tr(
              'AI 长视频计划无效：' + checkedPlan.issues.join('；'),
              'Invalid AI long-video plan: ' + checkedPlan.issues.join('; '),
            ),
            details: checkedPlan.issues,
          })
        }
        const plan = checkedPlan.plan
        if (shots.length !== plan.segments.length) {
          return sendJson(res, 400, {
            error: tr(
              '片段列表与 AI 计划数量不一致，请重新生成 AI 计划',
              'The shot list does not match the AI plan. Regenerate the AI plan.',
            ),
          })
        }
        const mode = dynamicInput.mode === 'firstframe' ? 'firstframe' : 'text'
        if (mode === 'firstframe') {
          const firstFrame = String(shots[0] && shots[0].first || '').trim()
          if (!firstFrame) {
            return sendJson(res, 400, {
              error: tr('先上传第 1 段首帧', 'Upload the first frame for the first clip first.'),
            })
          }
          if (!existsSync(firstFrame) || !LONG_VIDEO_IMAGE_EXTS.has(path.extname(firstFrame).toLowerCase())) {
            return sendJson(res, 400, {
              error: tr('首帧图片不存在或格式不支持', 'The first-frame image is missing or not a supported image file.'),
            })
          }
        }
        for (let i = 0; i < shots.length; i += 1) {
          if (!shots[i].size) {
            return sendJson(res, 400, {
              error: tr('第 ' + (i + 1) + ' 段缺少尺寸', 'Clip ' + (i + 1) + ' is missing its size.'),
            })
          }
          shots[i].frames = plan.segments[i].frames
          shots[i].prompt = ''
        }
        // Text-only plans promise that clip 1 has no real starting image. Never
        // let an uploaded first frame leak into that mode; first-frame plans are
        // the only dynamic mode that uses it.
        if (mode === 'text' && shots[0]) shots[0].first = ''
        const llm = host && host.ctx ? host.ctx.get('llm') : undefined
        const selection = await resolveActiveLlm(host)
        const attachments = host && host.ctx ? host.ctx.get('attachments') : undefined
        if (!selection || !isSelectionBackendAvailable(host, selection)) {
          return sendJson(res, 503, { error: noModelMessage(selection, language) })
        }
        if (selection.source !== 'ntr' && !attachments) {
          return sendJson(res, 503, { error: tr('这个 DSH 里没有可用的附件服务', 'No DSH attachment service is available.') })
        }
        const profile = prepareLongVideoStyleProfile(
          await resolvePromptProfile('long', dynamicInput.promptProfileId),
        )
        dynamic = {
          plan,
          mode,
          idea: String(dynamicInput.idea || body.idea || '').trim(),
          profile,
          host,
          llm,
          selection,
          attachments,
        }
      } else {
        if (shots.length < 2) return sendJson(res, 400, { error: '至少需要 2 个片段，每段都要有提示词' })
        for (let i = 0; i < shots.length; i += 1) {
          if (!String(shots[i].prompt || '').trim()) {
            return sendJson(res, 400, { error: '第 ' + (i + 1) + ' 段没有提示词' })
          }
          if (!shots[i].size || !shots[i].frames) {
            return sendJson(res, 400, { error: '第 ' + (i + 1) + ' 段缺少尺寸或帧数' })
          }
        }
      }
      try {
        const result = await startLongFilm(shots, String(body.name || '').trim(), body.lang, dynamic)
        return sendJson(res, 200, result)
      } catch (error) {
        return sendJson(res, (error && error.status) || 500, { error: String((error && error.message) || error) })
      }
    }

    if (sub === '/long-film/cancel' && method === 'POST') {
      try {
        const result = await cancelLongFilm()
        return sendJson(res, 200, result)
      } catch (error) {
        return sendJson(res, (error && (error.status || error.statusCode)) || 500, {
          error: String((error && error.message) || error),
          code: (error && error.code) || undefined,
        })
      }
    }


    if (sub === '/upscalers' && method === 'GET') {
      const config = await readConfig().catch(() => ({}))
      const upscalePage = pageConfigFor(config, 'upscale')
      const active = pageVersionFor(config, 'upscale', upscalePage && upscalePage.activeVersionId)
      const vaePath = (active && active.files && active.files.upscalerVae) || findRelayVae(2) || ''
      const versions = typeof upscaleVersionsPayload === 'function'
        ? await upscaleVersionsPayload(config)
        : []
      return sendJson(res, 200, {
        items: await findUpscalers(),
        versions,
        vae: {
          path: vaePath,
          expected: vaePath,
        },
        configured: {
          model: (active && active.files && active.files.upscaler) || config.upscaleModel || '',
          modelsDir: paths.models || '',
        },
        vramTotalMB: sysCache.value ? sysCache.value.vramTotalMB : null,
      })
    }

    if (sub === '/upscale' && method === 'POST') {
      const body = await readJsonBody(req)
      try {
        const started = await enqueueUpscales({
          sources: body.sources || body.source,
          modelId: body.modelId || body.versionId || '',
          scale: body.scale,
          modifiers: body.modifiers || body.options || null,
          mode: body.mode || 'auto',
        })
        return sendJson(res, 200, started)
      } catch (error) {
        return sendJson(res, error.status || 500, {
          error: String((error && error.message) || error),
          code: error.code || null,
          pageId: error.pageId || null,
          versionId: error.versionId || null,
          details: error.details || null,
        })
      }
    }

    if (sub === '/upscale/clear' && method === 'POST') {
      const removed = clearFinishedUpscales()
      if (removed) pushState(true)
      return sendJson(res, 200, { removed })
    }

    // "Clear draft" clears finished/cancelled Person replacement results. Active
    // jobs are left alone (cancel them via /jobs/cancel first). Hidden terminal
    // jobs are omitted from state lists.
    if (sub === '/jobs/clear' && method === 'POST') {
      const body = await readJsonBody(req)
      if (String(body.kind || '') !== 'remake') {
        return sendJson(res, 400, { error: 'Unsupported result kind.' })
      }
      let cleared = 0
      for (const job of jobs.values()) {
        if (job.hidden) continue
        if (!/^(?:人物替换|换人|person-replacement-|person-swap-)/i.test(job.name || '')) continue
        const status = (job.snapshot && job.snapshot.status) || 'queued'
        if (!isTerminalJobStatus(status)) continue
        job.hidden = true
        cleared += 1
      }
      if (cleared) pushState(true)
      return sendJson(res, 200, { kind: 'remake', cleared })
    }

    if (sub === '/upscale/cancel' && method === 'POST') {
      const body = await readJsonBody(req)
      try {
        const result = await cancelUpscale(String(body.id || ''))
        if (!result) return sendJson(res, 404, { error: '没有这条超分任务' })
        return sendJson(res, 200, result)
      } catch (error) {
        return sendJson(res, error.status || 500, { error: String((error && error.message) || error) })
      }
    }

    return false
  }
}
