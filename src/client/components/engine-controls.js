// Engine status card, preflight modal, page navigation tab with version switcher, and start controls.
import React from 'react'
import { h, uiLang } from '../i18n/runtime.js'
import {
  c,
  mono,
  MODEL_PAGE_FOR_TAB,
  MODEL_PAGE_LABELS,
  MODEL_ROLE_LABELS,
  START_FUNCTIONS,
  FUNCTION_BY_ID,
  FUNCTION_BY_TAB,
  engineSessionText,
  pageEngineMatch,
  pageModelNeedsConfig,
  ShellMenuContext,
  computeShellMenuPos,
  call,
} from '../api.js'
import { chip, button, bar } from './primitives.js'
import { formatDownloadSpeed } from '../../server/download-speed.js'

function EngineCard({ engine, onStart, onStop, onCheck, checking, busy, onScan, scanning, onPreset, onFree, resources, onResources, vramTotalMB, onSettings, onPresetConfig, onInstallTela, installingTela, onPickTela, onCancelInstall, onInstallFfmpeg, onCancelFfmpeg, modelStatus, startControl, startDisabled, startTitle, utilityTabs, activeTab, onSetTab, updateInfo, onDismissUpdate, workRunning, mobileExpanded, onToggleMobileExpanded, mobileSysSummary, mobileModelLabel, mobileAlert, mobileNeedsConfig, onMobileConfigure }) {
  const [installDir, setInstallDir] = React.useState('')
  const [dismissedInstallErrorKey, setDismissedInstallErrorKey] = React.useState('')
  const installRoot = String(engine.exe || '').replace(/[\\/]bin[\\/]tela\.exe$/i, '')
  const relPath = (value) => {
    const text = String(value || '')
    if (!text) return ''
    if (installRoot && text.toLowerCase().startsWith(installRoot.toLowerCase() + '\\')) {
      return 'tela 安装文件夹下的 ' + text.slice(installRoot.length + 1)
    }
    return text
  }
  // `parked` = process alive, VRAM returned to the system by POST /free. It is
  // still "running", so it must not read as stopped.
  const parked = Boolean(engine.parked) && engine.status === 'ready'
  const selectStyle = {
    height: 34, fontSize: 12.5, width: 'auto', minWidth: 0,
  }
  const tone = engine.status === 'ready' ? (parked ? c.text2 : c.ok) : (engine.status === 'starting' ? c.warn : (engine.status === 'error' ? c.error : c.idle))
  const label = engine.status === 'ready'
    ? (parked ? '就绪 · 显存已释放' : '就绪')
    : (engine.status === 'starting' ? '启动中…' : (engine.status === 'error' ? '出错' : '已停止'))
  const health = engine.health
  const detected = engine.detected || null
  const effective = detected && detected.effective ? detected.effective : null
  const missing = effective && Array.isArray(effective.missing) ? effective.missing : []
  const noModels = Boolean(effective && effective.mainModels === 0)
  const mediaMissing = Boolean(effective && (effective.mediaFfmpeg === false || effective.mediaFfprobe === false))
  const envTone = !detected || !detected.exe ? c.error : (mediaMissing ? c.warn : c.ok)
  const envText = !detected
    ? '未检测'
    : (!detected.exe ? '没找到 tela.exe' : (mediaMissing ? '缺少 ffmpeg / ffprobe' : '环境就绪'))
  const installState = engine.install || null
  const installRunning = Boolean(installState && installState.running)
  const installStage = installState ? String(installState.stage || '') : ''
  const installDownloading = /^下载中/.test(installStage)
  const ffmpegDownloadState = engine.ffmpegInstall && engine.ffmpegInstall.stage === '下载 ffmpeg'
    ? engine.ffmpegInstall
    : null
  const activeDownloadState = installDownloading
    ? installState
    : (installStage === '下载并安装 ffmpeg' ? ffmpegDownloadState : null)
  const installCancelBlocked = installStage === '覆盖文件' || installStage === '验证中'
  const installStageLabel = uiLang === 'en'
    ? (installStage === '准备中' ? 'Preparing'
      : installStage === '下载中' ? 'Downloading'
        : installStage === '下载中（备用镜像）' ? 'Downloading (mirror)'
          : installStage === '解压中' ? 'Extracting'
            : installStage === '停止引擎中' ? 'Stopping engine'
              : installStage === '覆盖文件' ? 'Replacing files'
                : installStage === '验证中' ? 'Verifying'
                  : installStage === '下载并安装 ffmpeg' ? 'Installing ffmpeg'
                    : (installStage || 'Installing'))
    : (installStage || '安装中')
  const installErrorKey = installState && !installState.running && installState.error
    ? String(installState.finishedAt || '') + ':' + String(installState.error)
    : ''
  const showInstallError = Boolean(installErrorKey && installErrorKey !== dismissedInstallErrorKey)
  const hasUpdate = Boolean(updateInfo && updateInfo.hasUpdate)
  const renderInstallProgress = (fallbackHint) => {
    const hint = installStage === '解压中'
      ? (uiLang === 'en' ? 'Extracting archive (may take tens of seconds)' : '正在解压（可能要几十秒）')
      : installStage === '停止引擎中'
        ? (uiLang === 'en' ? 'Stopping the running engine before replacing binaries' : '正在停止运行中的引擎，以便安全覆盖文件')
        : installStage === '覆盖文件'
          ? (uiLang === 'en' ? 'Copying updated files into place (cannot cancel mid-copy)' : '正在覆盖更新文件（当前步骤完成前无法取消）')
          : installStage === '验证中'
            ? (uiLang === 'en' ? 'Verifying installed version' : '正在验证版本')
            : installStage === '下载并安装 ffmpeg'
              ? (uiLang === 'en' ? 'Installing ffmpeg/ffprobe' : '正在下载并安装 ffmpeg/ffprobe')
              : fallbackHint
    return h('div', { style: { display: 'grid', gap: 6 } },
      h('div', { style: { display: 'flex', gap: '4px 10px', alignItems: 'center', flexWrap: 'wrap', fontSize: 12, color: c.text2 } },
        h('span', { style: { color: c.text } }, installStageLabel + '…'),
        h('div', { style: { flex: 1 } }),
        h('span', { style: { fontFamily: mono, color: c.text, whiteSpace: 'nowrap' } },
          activeDownloadState
            ? ((activeDownloadState.percent || 0) + '% · ' + Math.round((activeDownloadState.received || 0) / 1048576) + ' / ' + Math.round((activeDownloadState.total || 0) / 1048576) + ' MB · ' + formatDownloadSpeed(activeDownloadState.speedBps))
            : '')),
      h('div', { style: { height: 6, borderRadius: 999, overflow: 'hidden', background: c.layer2 } },
        h('div', { style: { width: (activeDownloadState ? (activeDownloadState.percent || 0) : 100) + '%', height: '100%', background: c.brand, transition: 'width .3s ease' } })),
      h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
        h('span', { style: { fontSize: 11, color: c.text2 } }, hint),
        h('div', { style: { flex: 1 } }),
        onCancelInstall ? button(uiLang === 'en' ? 'Cancel' : '取消安装', onCancelInstall, {
          disabled: installCancelBlocked,
          title: installCancelBlocked
            ? (uiLang === 'en' ? 'Wait for the current step to finish' : '当前步骤完成前无法取消')
            : undefined,
          style: { height: 32, fontSize: 12 },
        }) : null))
  }
  const hasMobileAlert = Boolean(mobileAlert || engine.status === 'error' || (detected && !detected.exe) || hasUpdate || showInstallError || installRunning || mediaMissing)
  return h('section', {
    className: 'tw-card tw-engine-card' + (mobileExpanded ? ' is-open' : ''),
    style: { padding: 16 },
  },
  h('div', { className: 'tw-engine-mobile-bar' },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 } },
      h('span', { style: { width: 7, height: 7, borderRadius: 999, background: tone, flex: '0 0 auto' } }),
      h('span', { style: { fontSize: 13, fontWeight: 600, color: c.text, flex: '0 0 auto', whiteSpace: 'nowrap' } }, label),
      mobileModelLabel ? h('span', {
        title: mobileModelLabel,
        style: { flex: '1 1 auto', minWidth: 0, fontSize: 12, color: c.text2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      }, mobileModelLabel) : h('div', { style: { flex: 1 } }),
      engine.status === 'ready'
        ? button(uiLang === 'en' ? 'Stop' : '停止', onStop, { disabled: busy, style: { height: 30, padding: '0 12px', fontSize: 12, flex: '0 0 auto' } })
        : mobileNeedsConfig && onMobileConfigure
          ? button(uiLang === 'en' ? 'Configure' : '去配置', onMobileConfigure, {
              primary: true,
              disabled: Boolean(busy),
              title: uiLang === 'en' ? 'Complete model configuration first' : '请先完成模型配置',
              style: { height: 30, padding: '0 12px', fontSize: 12, flex: '0 0 auto' },
            })
          : button(engine.status === 'starting' ? (uiLang === 'en' ? 'Starting…' : '启动中…') : (uiLang === 'en' ? 'Start' : '启动'), onStart, {
              primary: true,
              disabled: Boolean(startDisabled || busy || engine.status === 'starting' || workRunning),
              title: workRunning
                ? (uiLang === 'en' ? 'Finish active jobs before starting or switching engine' : '当前有任务运行，完成后再启动或切换引擎')
                : startTitle,
              style: { height: 30, padding: '0 14px', fontSize: 12, flex: '0 0 auto' },
            })),
    h('div', { className: 'tw-engine-mobile-meta' },
      h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: mono } },
        mobileSysSummary || envText),
      h('button', {
        type: 'button',
        className: 'tw-engine-mobile-toggle',
        'aria-expanded': Boolean(mobileExpanded),
        onClick: onToggleMobileExpanded,
      },
      hasMobileAlert ? h('span', { className: 'tw-engine-mobile-dot', 'aria-hidden': true }) : null,
      h('span', null, mobileExpanded
        ? (uiLang === 'en' ? 'Hide details' : '收起详情')
        : (uiLang === 'en' ? 'Engine & stats' : '引擎与监控')),
      h('span', { 'aria-hidden': true, style: { fontSize: 10, opacity: 0.7 } }, mobileExpanded ? '▴' : '▾')))),
  h('div', { className: 'tw-engine-desktop-row' },
    h('div', { style: { fontSize: 14, fontWeight: 600, color: c.text } }, '引擎'),
    chip(label, tone),
    // Resource caps sit beside the status because they describe how the engine
    // is allowed to behave, and they only apply on the next start.
    h('select', {
      className: 'tw-select tw-select-compact',
      value: resources.vramBudget,
      onChange: (event) => onResources({ vramBudget: event.target.value }),
      title: '显存上限：限制引擎占用，给别的程序留空间（重启引擎生效）',
      style: selectStyle,
    }, (() => {
      // Offer only caps this card can actually honour; a 16G card must not be
      // offered 24G. Unknown total → show the common steps.
      const total = vramTotalMB ? vramTotalMB / 1024 : 0
      const steps = [3, 4, 6, 8, 12, 16, 24, 32, 40, 48, 64, 80]
      const usable = total ? steps.filter((size) => size < total + 0.5) : steps
      return [h('option', { key: 'auto', value: 'auto' }, '显存 自动')].concat(
        usable.map((size) => h('option', { key: size, value: size + 'gb' }, '显存 ' + size + 'G')),
      )
    })()),
    h('select', {
      className: 'tw-select tw-select-compact',
      value: String(resources.gpuLimit),
      onChange: (event) => onResources({ gpuLimit: Number(event.target.value) }),
      title: 'GPU 上限：降低占用可以边跑边用电脑，代价是变慢（重启引擎生效）',
      style: selectStyle,
    }, [[100, 'GPU 100%'], [80, 'GPU 80%'], [60, 'GPU 60%'], [40, 'GPU 40%']]
      .map(([value, text]) => h('option', { key: value, value: String(value) }, text))),
    health ? h('span', { style: { fontSize: 12, color: c.text2 } },
      '显存 ' + Math.round((health.vram_total_mb - health.vram_free_mb) / 1024 * 10) / 10 + ' / '
      + Math.round(health.vram_total_mb / 1024 * 10) / 10 + ' GB') : null,
    h('div', { style: { flex: 1 } }),
    engine.version ? h('span', {
      style: { fontSize: 12, color: c.text2, fontFamily: mono },
    },
    h('a', {
      href: 'https://github.com/sfumato-ai/tela',
      target: '_blank',
      rel: 'noreferrer noopener',
      title: '打开 tela 官方项目主页',
      style: { color: c.brand, textDecoration: 'none' },
    }, 'tela'),
    ' 版本 v' + engine.version) : null,
    h('button', {
      type: 'button', onClick: onCheck, disabled: checking, className: 'tw-btn tw-ghost',
      title: '只读检查：读取本地版本并比对 GitHub 最新发布',
      style: {
        height: 34, padding: '0 12px', borderRadius: 8, fontSize: 12.5,
        cursor: checking ? 'default' : 'pointer', opacity: checking ? 0.55 : 1,
        color: c.text,
      },
    }, checking ? '检查中…' : '检查更新'),
    onSettings ? h('button', {
      type: 'button', onClick: onSettings, className: 'tw-btn tw-ghost',
      title: uiLang === 'en'
        ? 'Configure tela.exe, model directories, port, VRAM/GPU limits, quantization, encoding, and native flags'
        : '配置 tela.exe、模型目录、端口、显存/GPU、量化、编码及 Tela 原生启动参数',
      style: { height: 34, padding: '0 12px', borderRadius: 8, fontSize: 12.5, cursor: 'pointer', color: c.text },
    }, uiLang === 'en' ? 'Engine Settings' : '引擎设置') : null,
    // Same idea as ComfyUI's "free model and node cache": give the VRAM back
    // without paying a 20–40 s reload, because the process stays warm.
    engine.status === 'ready'
      ? h('button', {
          type: 'button', onClick: onFree, disabled: busy || parked, className: 'tw-btn tw-ghost',
          title: parked
            ? '显存已释放；下次出片会自动恢复（约 0.5 秒）'
            : '释放权重占用的显存，进程保留；下次出片约 0.5 秒恢复',
          style: {
            height: 34, padding: '0 12px', borderRadius: 8, fontSize: 12.5,
            cursor: busy || parked ? 'default' : 'pointer',
            opacity: busy || parked ? 0.55 : 1,
            color: c.text,
          },
        }, parked ? '显存已释放' : '释放显存')
      : null,
    engine.status === 'ready'
      ? button('停止', onStop, { disabled: busy, style: { height: 34, padding: '0 12px', fontSize: 12.5 } })
      : null,
  ),
  (() => {
    const startAction = engine.status === 'ready'
      ? null
      : (startControl || (startDisabled
        ? button('启动引擎', onStart, { primary: true, disabled: true, title: startTitle, style: { height: 34, padding: '0 12px', fontSize: 12.5, flex: '0 0 auto' } })
        : button('启动引擎', onStart, { primary: true, disabled: busy || engine.status === 'starting', style: { height: 34, padding: '0 12px', fontSize: 12.5, flex: '0 0 auto' } })))
    if (!modelStatus && !startAction) return null
    return h('div', { className: 'tw-engine-model-wrap' },
      modelStatus || null,
      startAction ? h('div', { className: 'tw-engine-model-action' }, startAction) : null)
  })(),
  // Discovery: which binary we found, and whether the model layout it sees
  // is complete. This is the row a first-time user reads first.
  detected && !detected.exe
    ? h('div', {
        style: {
          marginTop: 10, padding: 12, borderRadius: 10, display: 'grid', gap: 10,
          border: '1px solid color-mix(in srgb, ' + c.warn + ' 40%, transparent)',
          background: 'color-mix(in srgb, ' + c.warn + ' 8%, transparent)',
        },
      },
      h('div', { style: { fontSize: 13, fontWeight: 600, color: c.warn } }, '还没安装 tela'),
      h('div', { style: { fontSize: 12, color: c.text2, lineHeight: 1.7 } },
        'tela 是底层的视频/音频生成引擎，需要先单独安装（约 500 MB）。'),
      installRunning
        ? renderInstallProgress(uiLang === 'en' ? 'If download stalls, cancel and open the release page manually' : '很慢或卡住可以取消，改用「打开发布页」手动下载')
        : h('div', { style: { display: 'grid', gap: 8 } },
            h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, flexWrap: 'wrap' } },
              h('span', { style: { color: c.text2 } }, '安装到'),
              h('input', {
                value: installDir,
                placeholder: '请选择安装目录（必须选；建议放在空间大的盘）',
                onChange: (event) => setInstallDir(event.target.value),
                style: { flex: '1 1 260px', minWidth: 0, padding: '6px 10px', borderRadius: 8, fontSize: 12,
                  fontFamily: mono, color: c.text, background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none' },
              }),
              h('button', {
                type: 'button', className: 'tw-btn tw-ghost',
                onClick: async () => {
                  const out = await call('POST', '/pick-file', { kind: 'folder' })
                  if (out && out.path) setInstallDir(out.path)
                },
                style: { padding: '6px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer', color: c.text },
              }, '选择文件夹…')),
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
            onInstallTela ? button('一键下载并安装', () => onInstallTela(installDir.trim() || undefined), {
              primary: true, disabled: Boolean(installingTela) || !String(installDir || '').trim(), style: { height: 36 },
            }) : null,
            h('a', {
              href: 'https://github.com/sfumato-ai/tela/releases/latest',
              target: '_blank', rel: 'noreferrer noopener',
              style: {
                padding: '8px 14px', borderRadius: 8, fontSize: 13, textDecoration: 'none',
                border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
              },
            }, '打开发布页'),
            onPickTela ? button('已经装好了？选 tela.exe…', onPickTela, { style: { height: 36 } }) : null)),
      engine.install && !engine.install.running && engine.install.error
        ? h('div', { style: { fontSize: 11.5, color: c.error } }, '安装失败：' + engine.install.error)
        : null,
      h('div', { style: { fontSize: 11, color: c.text2, lineHeight: 1.7 } },
        '一键安装会下载约 500 MB 的压缩包，存到安装目录旁边的 tela-install 文件夹里，再解压到你选的目录（约 1.5 GB），还会自动下载安装 ffmpeg/ffprobe（下载约 35 MB，解压后约 210 MB）。安装包用后立即自动删除；下载中断/取消保留分块断点（自首次下载起 24 小时内可续传），过期分块与残留压缩包也会自动清理。安装位置必须自己选，建议选空间大的盘。可能遇到的问题：需要能访问 GitHub，网络慢或不通时安装会失败，可以改用「打开发布页」手动下载；版本按显卡驱动自动选（CUDA 13.4 或 12.8），驱动太旧会装不上；安装完成后还需要下载模型（新用户）或配置模型（comfyui用户）。'))
    : null,
  detected && detected.exe && (installRunning || hasUpdate || showInstallError)
    ? h('div', {
        style: {
          marginTop: 10, padding: 12, borderRadius: 10, display: 'grid', gap: 8,
          border: '1px solid color-mix(in srgb, ' + (showInstallError && !installRunning ? c.error : c.brand) + ' 40%, transparent)',
          background: 'color-mix(in srgb, ' + (showInstallError && !installRunning ? c.error : c.brand) + ' 8%, transparent)',
        },
      },
      installRunning
        ? renderInstallProgress(uiLang === 'en' ? 'Verifying with SHA-256; if download stalls, cancel and update manually' : '下载经 SHA-256 校验；很慢或卡住可取消，改用「打开发布页」手动更新')
        : h('div', { style: { display: 'grid', gap: 8 } },
            hasUpdate
              ? h('div', { style: { fontSize: 13, fontWeight: 600, color: c.text } },
                  uiLang === 'en'
                    ? ('New tela version available: v' + updateInfo.latest + ' (current v' + (updateInfo.installed || engine.version || '?') + ')')
                    : ('发现 tela 新版本：v' + updateInfo.latest + '（当前 v' + (updateInfo.installed || engine.version || '?') + '）'))
              : h('div', { style: { fontSize: 13, fontWeight: 600, color: c.error } },
                  uiLang === 'en' ? 'tela update failed' : 'tela 更新失败'),
            hasUpdate
              ? h('div', { style: { fontSize: 12, color: c.text2, lineHeight: 1.6 } },
                  uiLang === 'en'
                    ? 'Updates download the SHA-256 verified archive (mirrors first, GitHub fallback), extract to staging first, then stop the engine right before replacing binaries.'
                    : '一键更新会下载经 SHA-256 校验的最新版压缩包（镜像优先、GitHub 回退），先解压校验，再在覆盖前自动停止运行中的引擎并替换到当前目录。')
              : null,
            showInstallError
              ? h('div', { style: { fontSize: 11.5, color: c.error, lineHeight: 1.6 } },
                  (uiLang === 'en' ? 'Error: ' : '更新失败：') + installState.error)
              : null,
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
              (hasUpdate || showInstallError) && onInstallTela
                ? button(
                    showInstallError
                      ? (uiLang === 'en' ? 'Retry update' : '重试更新')
                      : (uiLang === 'en' ? 'One-click update' : '一键更新'),
                    () => onInstallTela(),
                    {
                      primary: true,
                      disabled: Boolean(installingTela || workRunning),
                      title: workRunning
                        ? (uiLang === 'en' ? 'Finish active jobs before updating tela' : '请先等当前任务完成后再更新 tela')
                        : (uiLang === 'en' ? 'Download and replace the current tela installation' : '下载并覆盖更新当前 tela 安装'),
                      style: { height: 34, fontSize: 12.5 },
                    },
                  )
                : null,
              h('a', {
                href: (updateInfo && updateInfo.url) || 'https://github.com/sfumato-ai/tela/releases/latest',
                target: '_blank', rel: 'noreferrer noopener',
                style: {
                  padding: '6px 12px', borderRadius: 8, fontSize: 12.5, textDecoration: 'none',
                  border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
                },
              }, uiLang === 'en' ? 'Open releases' : '打开发布页'),
              h('button', {
                type: 'button',
                className: 'tw-btn tw-ghost',
                onClick: () => {
                  if (installErrorKey) setDismissedInstallErrorKey(installErrorKey)
                  if (onDismissUpdate) onDismissUpdate()
                },
                style: { height: 34, padding: '0 12px', borderRadius: 8, fontSize: 12.5, cursor: 'pointer', color: c.text2 },
              }, uiLang === 'en' ? 'Dismiss' : '关闭'))))
    : null,
  h('div', {
    className: 'tw-engine-env-row',
    style: {
      borderTop: '1px solid ' + c.border,
    },
  },
  h('span', { style: { color: c.text2, flex: '0 0 auto' } }, '环境'),
  h('span', { style: { color: envTone, flex: '0 0 auto' } }, envText),
  detected && detected.exe
    ? h('span', {
        title: detected.exe,
        style: {
          fontFamily: mono, color: c.text2, maxWidth: 260,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        },
      }, detected.exe)
    : null,
  false && effective && effective.modelsDir
    ? h('span', { style: { color: c.text2 } },
        '· VAE ' + effective.vaes + ' · 主模型 ' + effective.checkpoints + ' · LoRA ' + effective.loras)
    : null,
  h('div', { style: { flex: 1 } }),
  utilityTabs && utilityTabs.length
    ? h('div', {
        className: 'tw-nav-util-desktop',
      }, utilityTabs.map(([id, label]) => h('button', {
        key: id,
        type: 'button',
        className: 'tw-nav-tab' + (activeTab === id ? ' is-active' : ''),
        'aria-current': activeTab === id ? 'page' : undefined,
        title: label,
        onClick: () => onSetTab && onSetTab(id),
      }, label)))
    : null),
  false && detected && detected.exe && effective && effective.mainModels === 0
    ? h('div', {
        style: {
          marginTop: 10, padding: '10px 12px', borderRadius: 10, display: 'grid', gap: 6,
          border: '1px solid color-mix(in srgb, ' + c.warn + ' 40%, transparent)',
          background: 'color-mix(in srgb, ' + c.warn + ' 8%, transparent)', fontSize: 11.5,
          color: c.text2, lineHeight: 1.7,
        },
      },
      h('div', { style: { fontSize: 12.5, fontWeight: 600, color: c.warn } }, '还没有模型'),
      h('div', null, 'tela 本身不带模型。至少需要：'),
      h('div', null, '· 主模型（首尾帧或参考图）'),
      h('div', null, '· 文本编码器'),
      h('div', null, '· 视频 / 音频 VAE'),
      h('div', null, '下载后放到 tela 安装文件夹下的 model 里的 diffusion_models、text_encoders、vae 文件夹。'),
      h('div', null, '如果已经有 ComfyUI，在「引擎设置」填 ComfyUI 模型目录。'),
      h('div', null, '放好以后点「重新扫描」。'),
      h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
        h('a', {
          href: 'https://huggingface.co/Comfy-Org/MiniMax-H3',
          target: '_blank', rel: 'noreferrer noopener',
          style: { color: c.brand, textDecoration: 'none' },
        }, 'INT8 模型下载页'),
        h('a', {
          href: 'https://huggingface.co/sfumato-ai/MiniMax-H3-INT4',
          target: '_blank', rel: 'noreferrer noopener',
          style: { color: c.brand, textDecoration: 'none' },
        }, 'INT4 模型下载页'),
        h('span', { style: { flex: 1 } }),
        onSettings ? h('button', {
          type: 'button', onClick: onSettings, className: 'tw-btn tw-ghost',
          style: { padding: '4px 12px', borderRadius: 8, fontSize: 11.5, cursor: 'pointer', color: c.text },
        }, '引擎设置') : null,
        onScan ? h('button', {
          type: 'button', onClick: onScan, disabled: scanning, className: 'tw-btn tw-ghost',
          style: { padding: '4px 12px', borderRadius: 8, fontSize: 11.5, cursor: scanning ? 'default' : 'pointer', color: c.text },
        }, scanning ? '扫描中…' : '重新扫描') : null))
    : null,
  (() => {
    const other = []
    if (!detected || !detected.exe || !other.length) return null
    const names = { vae: 'VAE（视频/音频）', loras: 'LoRA', diffusion_models: '主模型', upscale_models: '超分模型' }
    return h('div', {
      style: {
        marginTop: 10, padding: '10px 12px', borderRadius: 10, display: 'grid', gap: 6,
        border: '1px solid color-mix(in srgb, ' + c.warn + ' 40%, transparent)',
        background: 'color-mix(in srgb, ' + c.warn + ' 8%, transparent)', fontSize: 11.5,
        color: c.text2, lineHeight: 1.7,
      },
    },
    h('div', { style: { fontSize: 12.5, fontWeight: 600, color: c.warn } },
      '缺少：' + other.map((m) => names[m] || m).join('、')),
    other.includes('vae') ? h('div', { style: { display: 'grid', gap: 2 } },
      h('div', null, '需要 MiniMax H3 的视频 VAE 和音频 VAE：'),
      h('div', null, '· 视频 VAE：如 minimax_h3_video_vae_int8_convrot.safetensors（或 minimax_h3_video_vae_fp16.safetensors）'),
      h('div', null, '· 音频 VAE：如 minimax_h3_audio_vae_fp32.safetensors'),
      h('div', null, '放到当前模型目录下的 vae 里（默认是 tela 安装文件夹下的 model\\vae；直接放进去，不要放子文件夹）。'),
      h('div', null, 'ComfyUI 用户：打开 ComfyUI 的 vae 文件夹，把里面的 minimax_h3_video_vae_*.safetensors 和 minimax_h3_audio_vae_fp32.safetensors 复制到当前模型目录下的 vae 里（默认是 tela 安装文件夹下的 model\\vae）。'),
      h('div', null, '注意：不要设置错了路径——ComfyUI 的 models 文件夹请填到「ComfyUI 模型目录」，「模型目录」留空（只有模型放在别处才填）；VAE 要平铺放在当前模型目录的 vae 里。'),
      h('div', null, '放完以后点下面「重新扫描」。')
    ) : null,
    other.filter((m) => m !== 'vae').map((m) => h('div', { key: m },
      '缺 ' + (names[m] || m) + '：把对应文件放到模型目录的 ' + m + ' 文件夹里。')),
    other.includes('vae') ? h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
      h('a', {
        href: 'https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/vae',
        target: '_blank', rel: 'noreferrer noopener',
        style: { color: c.brand, textDecoration: 'none' },
      }, 'INT8 VAE 下载页'),
      h('a', {
        href: 'https://huggingface.co/sfumato-ai/MiniMax-H3-INT4/tree/main/vae',
        target: '_blank', rel: 'noreferrer noopener',
        style: { color: c.brand, textDecoration: 'none' },
      }, 'INT4 VAE 下载页'),

      h('span', { style: { flex: 1 } }),
      onScan ? h('button', {
        type: 'button', onClick: onScan, disabled: scanning, className: 'tw-btn tw-ghost',
        style: { padding: '4px 12px', borderRadius: 8, fontSize: 11.5, cursor: scanning ? 'default' : 'pointer', color: c.text },
      }, scanning ? '扫描中…' : '重新扫描') : null) : null)
  })(),
  false && detected && detected.exe && missing.includes('text_encoders')
    && !(detected.textEncoder && detected.textEncoder.exists)
    ? h('div', {
        style: {
          marginTop: 10, padding: '10px 12px', borderRadius: 10, display: 'grid', gap: 6,
          border: '1px solid color-mix(in srgb, ' + c.warn + ' 40%, transparent)',
          background: 'color-mix(in srgb, ' + c.warn + ' 8%, transparent)', fontSize: 11.5,
          color: c.text2, lineHeight: 1.7,
        },
      },
      h('div', { style: { fontSize: 12.5, fontWeight: 600, color: c.warn } }, '缺少文本编码器（text_encoders）'),
      h('div', null, '需要 MiniMax H3 的文本编码器：'),
      h('div', null, '· INT8 主模型：qwen3vl_32b_minimax_h3_int8_convrot.safetensors（约 27 GB）'),
      h('div', null, '· INT4 主模型：qwen3vl_32b_minimax_h3_int4.safetensors（约 14.7 GB）'),
      h('div', null, '放到 tela 安装文件夹下的 model\\text_encoders 里（直接放进去）。'),
      h('div', null, 'ComfyUI 用户：在「引擎设置」填好 ComfyUI 模型目录后，插件会自动用那边的文本编码器，不用另外下载；找不到的话，也可以把文本编码器文件复制到 tela 安装文件夹下的 model\\text_encoders 里。'),
      h('div', null, '放好以后点「重新扫描」。'),
      h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
        h('a', {
          href: 'https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/text_encoders',
          target: '_blank', rel: 'noreferrer noopener',
          style: { color: c.brand, textDecoration: 'none' },
        }, 'INT8 下载页'),
        h('a', {
          href: 'https://huggingface.co/sfumato-ai/MiniMax-H3-INT4/tree/main/text_encoders',
          target: '_blank', rel: 'noreferrer noopener',
          style: { color: c.brand, textDecoration: 'none' },
        }, 'INT4 下载页'),
        h('span', { style: { flex: 1 } }),
        onSettings ? h('button', {
          type: 'button', onClick: onSettings, className: 'tw-btn tw-ghost',
          style: { padding: '4px 12px', borderRadius: 8, fontSize: 11.5, cursor: 'pointer', color: c.text },
        }, '引擎设置') : null,
        onScan ? h('button', {
          type: 'button', onClick: onScan, disabled: scanning, className: 'tw-btn tw-ghost',
          style: { padding: '4px 12px', borderRadius: 8, fontSize: 11.5, cursor: scanning ? 'default' : 'pointer', color: c.text },
        }, scanning ? '扫描中…' : '重新扫描') : null))
    : null,
  detected && detected.exe && effective
    && (effective.mediaFfmpeg === false || effective.mediaFfprobe === false)
    ? h('div', {
        style: {
          marginTop: 10, padding: '10px 12px', borderRadius: 10, display: 'grid', gap: 6,
          border: '1px solid color-mix(in srgb, ' + c.warn + ' 40%, transparent)',
          background: 'color-mix(in srgb, ' + c.warn + ' 8%, transparent)', fontSize: 11.5,
          color: c.text2, lineHeight: 1.7,
        },
      },
      h('div', { style: { fontSize: 12.5, fontWeight: 600, color: c.warn } }, '缺少 ffmpeg'),
      h('div', null, 'tela 读取视频、抽帧、转码需要 ffmpeg 和 ffprobe。'),
      engine.ffmpegInstall && engine.ffmpegInstall.running
        ? h('div', { style: { display: 'grid', gap: 6 } },
            h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 12, color: c.text2 } },
              h('span', { style: { color: c.text } }, (engine.ffmpegInstall.stage || '安装中') + '…'),
              h('div', { style: { flex: 1 } }),
              h('span', { style: { fontFamily: mono, color: c.text, whiteSpace: 'nowrap' } },
                engine.ffmpegInstall.stage === '下载 ffmpeg'
                  ? ((engine.ffmpegInstall.percent || 0) + '% · ' + Math.round((engine.ffmpegInstall.received || 0) / 1048576)
                    + ' / ' + Math.round((engine.ffmpegInstall.total || 0) / 1048576) + ' MB · ' + formatDownloadSpeed(engine.ffmpegInstall.speedBps))
                  : '')),
            h('div', { style: { height: 6, borderRadius: 999, overflow: 'hidden', background: c.layer2 } },
              h('div', { style: { width: (engine.ffmpegInstall.stage === '下载 ffmpeg' ? (engine.ffmpegInstall.percent || 0) : 100) + '%', height: '100%', background: c.brand, transition: 'width .3s ease' } })),
            h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
              h('span', { style: { fontSize: 11, color: c.text2 } },
                engine.ffmpegInstall.stage === '下载 ffmpeg' ? '下载完成后会自动解压并放到 tela 的 bin 文件夹' : '正在处理，请稍等'),
              h('div', { style: { flex: 1 } }),
              onCancelFfmpeg ? button('取消安装', onCancelFfmpeg, { style: { height: 32, fontSize: 12 } }) : null))
        : h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
            onInstallFfmpeg ? button('一键下载并安装 ffmpeg（约 35 MB）', onInstallFfmpeg, { primary: true, style: { height: 34, fontSize: 12 } }) : null,
            onScan ? h('button', {
              type: 'button', onClick: onScan, disabled: scanning, className: 'tw-btn tw-ghost',
              style: { padding: '4px 12px', borderRadius: 8, fontSize: 11.5, cursor: scanning ? 'default' : 'pointer', color: c.text },
            }, scanning ? '扫描中…' : '重新扫描') : null,
            h('a', {
              href: 'https://www.gyan.dev/ffmpeg/builds/',
              target: '_blank', rel: 'noreferrer noopener',
              style: { color: c.brand, textDecoration: 'none' },
            }, '手动下载页')),
      engine.ffmpegInstall && !engine.ffmpegInstall.running && engine.ffmpegInstall.error
        ? h('div', { style: { fontSize: 11.5, color: c.error } }, '安装失败：' + engine.ffmpegInstall.error)
        : null,
      h('div', { style: { fontSize: 11, color: c.text2, lineHeight: 1.7 } },
        '自动安装会把 ffmpeg.exe 和 ffprobe.exe 放到 tela 安装文件夹下的 bin 里；手动下载的话也放这里。'))
    : null,
  false && detected && detected.exe && engine.install && engine.install.stage === '完成'
    && (!effective || !effective.ok || missing.length > 0 || noModels)
    ? h('div', {
        style: {
          marginTop: 10, padding: '8px 12px', borderRadius: 10, display: 'flex', alignItems: 'center',
          gap: 10, flexWrap: 'wrap', fontSize: 12, color: c.ok,
          border: '1px solid color-mix(in srgb, ' + c.ok + ' 40%, transparent)',
          background: 'color-mix(in srgb, ' + c.ok + ' 8%, transparent)',
        },
      },
      h('span', null, 'tela 已装好（v' + (engine.install.version || detected.version || '?') + '）。下一步：配置模型。'),
      h('div', { style: { flex: 1 } }),
      onPresetConfig ? button('配置模型', onPresetConfig, { primary: true, style: { height: 32, fontSize: 12 } }) : null)
    : null,
  false && (onPresetConfig || (engine.presets && engine.presets.length))
    ? h('div', {
        style: {
          display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap',
          marginTop: 8, fontSize: 11.5, color: c.text2,
        },
      },
      h('span', { style: { flex: '0 0 auto' } }, '配置'),
      onPresetConfig ? h('button', {
        type: 'button', onClick: onPresetConfig, className: 'tw-btn',
        title: '配置每个功能的模型和参数',
        style: { padding: '7px 18px', borderRadius: 9, fontSize: 13, fontWeight: 600, cursor: 'pointer',
          border: '1px solid transparent', background: c.brand, color: 'var(--dsw-alias-bg-base)' },
      }, '配置模型') : null,
      h('span', { style: { flex: '1 1 auto' } }, '首次使用请先配置你的本地模型参数；修改后重新启动引擎才生效'))
    : null)
}

function PreflightModal({ preflight, onClose, onOpenConfig }) {
  const details = (preflight && preflight.details) || {}
  const errors = Array.isArray(details.errors) ? details.errors : []
  const confirmRequired = Array.isArray(details.confirmRequired) ? details.confirmRequired : []
  const warnings = Array.isArray(details.warnings) ? details.warnings : []
  const label = (item) => MODEL_ROLE_LABELS[item.role] || item.roleLabel || item.role || ''
  return h('div', {
    className: 'tw-panel-overlay',
    style: { background: 'rgba(0,0,0,0.55)', zIndex: 10003, display: 'grid', placeItems: 'center', padding: 18 },
    onClick: (event) => { if (event.target === event.currentTarget) onClose() },
  },
  h('section', {
    className: 'tw-card tw-form',
    style: { padding: 18, display: 'grid', gap: 12, width: 'min(700px, 100%)', maxHeight: '100%', overflowY: 'auto', boxSizing: 'border-box' },
  },
  h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
    h('div', { style: { fontSize: 14, fontWeight: 600 } }, '模型配置检查未通过'),
    h('div', { style: { flex: 1 } }),
    h('button', {
      type: 'button', onClick: onClose, title: '关闭',
      style: { border: 'none', background: 'transparent', color: c.text2, fontSize: 15, cursor: 'pointer', padding: 4, lineHeight: 1 },
    }, '✕')),
  h('div', { style: { fontSize: 12, color: c.text2, lineHeight: 1.7 } },
    '当前功能还没有满足启动条件。请打开对应版本的配置，补齐、修正或确认文件后再试。'),
  details.migrationPending
    ? h('div', { style: { fontSize: 12, color: c.warn } }, '旧配置已经迁移，还需要在版本配置里确认。')
    : null,
  errors.length
    ? h('div', { style: { display: 'grid', gap: 5 } },
        errors.map((item, index) => h('div', { key: 'pf-err-' + index, style: { fontSize: 12, color: c.error, lineHeight: 1.6 } },
          '✕ ' + label(item) + '：' + (item.message || '文件不可用'))))
    : null,
  confirmRequired.length
    ? h('div', { style: { display: 'grid', gap: 5 } },
        confirmRequired.map((item, index) => h('div', { key: 'pf-confirm-' + index, style: { fontSize: 12, color: c.warn, lineHeight: 1.6 } },
          '! ' + label(item) + '：' + (item.message || '需要确认') + ' — ' + (item.path || ''))))
    : null,
  warnings.length
    ? h('div', { style: { display: 'grid', gap: 5 } },
        warnings.map((item, index) => h('div', { key: 'pf-warn-' + index, style: { fontSize: 11.5, color: c.text2, lineHeight: 1.6 } },
          '· ' + label(item) + '：' + item.message)))
    : null,
  h('div', { style: { display: 'flex', gap: 10, justifyContent: 'flex-end' } },
    button('关闭', onClose),
    onOpenConfig ? button('打开配置', () => onOpenConfig(preflight.pageId, preflight.versionId), {
      primary: true, disabled: !preflight.pageId,
    }) : null)))
}

function ModelVersionSwitcher({ tabLabel, pageId, pageInfo, busy, workRunning, onActivate, onOpenConfig, onNewVersion, panelRef }) {
  const shellMenu = React.useContext(ShellMenuContext)
  const menuIdRef = React.useRef('nav-version-switcher')
  const [open, setOpen] = React.useState(false)
  const [menuPos, setMenuPos] = React.useState(null)
  const wrapRef = React.useRef(null)
  const versionRef = React.useRef(null)
  const menuElRef = React.useRef(null)
  const menuNodeRef = React.useRef(null)
  React.useEffect(() => {
    if (!open) return undefined
    const closeOnOutside = (event) => {
      const target = event.target
      if (versionRef.current && versionRef.current.contains(target)) return
      if (menuElRef.current && menuElRef.current.contains(target)) return
      setOpen(false)
    }
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        setOpen(false)
        if (versionRef.current && typeof versionRef.current.focus === 'function') versionRef.current.focus({ preventScroll: true })
      }
    }
    const closeOnScroll = (event) => {
      const target = event.target
      if (menuElRef.current && menuElRef.current.contains(target)) return
      setOpen(false)
    }
    let observer = null
    const shellEl = panelRef && panelRef.current
    if (shellEl && typeof ResizeObserver === 'function') {
      const prevW = shellEl.clientWidth
      const prevH = shellEl.clientHeight
      observer = new ResizeObserver(() => {
        if (shellEl.clientWidth !== prevW || shellEl.clientHeight !== prevH) setOpen(false)
      })
      observer.observe(shellEl)
    }
    document.addEventListener('pointerdown', closeOnOutside, true)
    document.addEventListener('keydown', closeOnEscape)
    document.addEventListener('scroll', closeOnScroll, true)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside, true)
      document.removeEventListener('keydown', closeOnEscape)
      document.removeEventListener('scroll', closeOnScroll, true)
      if (observer) observer.disconnect()
    }
  }, [open, panelRef])
  React.useEffect(() => { setOpen(false) }, [pageId])
  React.useEffect(() => {
    if (!shellMenu) return undefined
    const mid = menuIdRef.current
    if (open && pageId && pageInfo && menuNodeRef.current) shellMenu.show(mid, menuNodeRef.current, () => setOpen(false))
    else shellMenu.hide(mid)
    return undefined
  }, [open, pageId, menuPos, busy, workRunning, pageInfo, shellMenu])
  React.useEffect(() => () => {
    if (shellMenu) shellMenu.hide(menuIdRef.current)
  }, [shellMenu])

  if (!pageId || !pageInfo) {
    menuNodeRef.current = null
    return null
  }

  const versions = (pageInfo && pageInfo.versions) || []
  const currentVersion = versions.find((item) => item.id === pageInfo.activeVersionId) || null
  const summary = (pageInfo && pageInfo.summary) || {}
  const versionName = (currentVersion && currentVersion.name) || summary.versionName || '未配置'
  const attention = summary.migrationPending || summary.visibleOk === false
  const attentionTitle = summary.migrationPending ? '旧配置已迁移，需要确认' : '当前模型配置需要检查'
  const selectVersion = (versionId) => {
    setOpen(false)
    if (versionId === pageInfo.activeVersionId) return
    onActivate(pageId, versionId)
  }
  const openConfig = (versionId) => {
    setOpen(false)
    onOpenConfig(pageId, versionId)
  }
  const addVersion = () => {
    setOpen(false)
    onNewVersion(pageId)
  }
  const toggleMenu = () => {
    if (open) {
      setOpen(false)
      return
    }
    const button = versionRef.current
    if (button) {
      const shellEl = panelRef && panelRef.current
      const narrow = Boolean(shellEl && shellEl.clientWidth > 0 && shellEl.clientWidth <= 680)
      const pos = computeShellMenuPos(button, shellEl, {
        minWidth: 180, maxWidth: 300, align: narrow ? 'left' : 'right', minFlip: 160, maxHeight: 420,
      })
      setMenuPos({
        position: 'absolute',
        top: pos.top, bottom: pos.bottom, left: pos.left, right: 'auto',
        width: pos.width, minWidth: 0, maxWidth: 'none',
        maxHeight: pos.maxHeight, overflowY: 'auto',
      })
    } else {
      setMenuPos(null)
    }
    setOpen(true)
  }

  const menuNode = open ? h('div', { ref: menuElRef, className: 'tw-menu', role: 'menu', style: menuPos || undefined },
      h('div', { className: 'tw-menu-head' }, '模型版本'),
      versions.length
        ? versions.map((version) => h('button', {
            key: version.id, type: 'button', role: 'menuitemradio',
            'aria-checked': version.id === pageInfo.activeVersionId,
            className: 'tw-menu-item' + (version.id === pageInfo.activeVersionId ? ' is-current' : ''),
            disabled: Boolean(busy || workRunning) && version.id !== pageInfo.activeVersionId,
            onClick: () => selectVersion(version.id),
            title: version.name,
          },
          h('span', { className: 'tw-menu-check' }, version.id === pageInfo.activeVersionId ? '✓' : ''),
          h('span', { className: 'tw-menu-name' }, version.name),
          version.kind === 'latent' ? h('span', { className: 'tw-cfg-pill latent' }, '二采') : null,
          version.id === pageInfo.activeVersionId ? h('span', { className: 'tw-cfg-pill ok' }, '当前') : null,
          version.migrationPending ? h('span', { className: 'tw-menu-pill' }, '待确认') : null))
        : h('div', { className: 'tw-menu-note' }, '还没有模型版本'),
      workRunning ? h('div', { className: 'tw-menu-note' }, '任务运行中，暂不能切换版本；可以继续查看或修改模型配置。') : null,
      h('div', { className: 'tw-menu-sep' }),
      h('button', {
        type: 'button', className: 'tw-menu-item', role: 'menuitem',
        onClick: () => openConfig(pageInfo.activeVersionId || ''),
      }, '修改模型配置…'),
      h('button', {
        type: 'button', className: 'tw-menu-item', role: 'menuitem',
        onClick: addVersion,
      }, '＋ 新增模型版本')) : null
  menuNodeRef.current = menuNode

  return h('div', { ref: wrapRef, className: 'tw-nav-version-wrap' },
    h('span', { className: 'tw-nav-version-label' }, '模型版本'),
    h('button', {
      ref: versionRef,
      type: 'button', className: 'tw-nav-version', onClick: toggleMenu,
      'aria-haspopup': 'menu', 'aria-expanded': open,
      'aria-label': '切换' + tabLabel + '的模型版本：' + versionName,
      title: '模型版本：' + versionName + '；点击切换或修改模型配置',
    },
    attention ? h('span', { className: 'tw-nav-warn', title: attentionTitle }) : null,
    h('span', { className: 'tw-nav-version-name' }, versionName),
    h('span', { className: 'tw-nav-chevron', 'aria-hidden': 'true' })),
    !shellMenu ? menuNode : null)
}

function EngineModelBar({ tab, pages, engine, busy, workRunning, onSwitch }) {
  const pageId = tab === 'feature' ? 'fl' : MODEL_PAGE_FOR_TAB[tab]
  const functionInfo = FUNCTION_BY_TAB[tab] || null
  const status = (engine && engine.status) || 'stopped'
  const starting = status === 'starting'
  const ready = status === 'ready'
  const renderBar = (label, currentLabel, stateText, tone, switchButton, currentTitle) => h('div', {
    className: 'tw-engine-model',
  },
  h('span', { className: 'tw-engine-model-label' }, label),
  h('strong', {
    className: 'tw-engine-model-current',
    title: currentTitle || currentLabel,
  }, currentLabel),
  h('span', { className: 'tw-engine-model-session', title: stateText },
    h('span', { className: 'tw-engine-model-state', style: { background: tone } }),
    h('span', { className: 'tw-engine-model-status' }, stateText)),
  switchButton || null)

  const isModelPage = Boolean(pageId && pageId !== 'upscale')
  if (!isModelPage) {
  const tabLabel = tab === 'outputs' ? '视频库'
    : (tab === 'images' ? '图片库' : (tab === 'history' ? '生成历史' : (tab === 'logs' ? '引擎日志' : (MODEL_PAGE_LABELS[pageId] || '当前功能'))))
    const viewLabel = pageId ? '当前功能' : '当前页签'
    let tone = c.idle
    let stateText = tab === 'upscale' ? '引擎未启动（可走 CLI 独占超分）' : '引擎未启动'
    if (starting) {
      tone = c.warn
      stateText = '引擎启动中…'
    } else if (ready) {
      if (tab === 'upscale') {
        tone = c.ok
        stateText = '引擎就绪（默认走 HTTP 独立超分，免停机）'
      } else {
        tone = c.ok
        const sessionInfo = engineSessionText(pages, engine)
        stateText = sessionInfo.text
          ? '引擎正在使用：' + sessionInfo.text + (engine && engine.parked ? ' · 显存已释放' : '')
          : (engine && engine.parked ? '引擎就绪 · 显存已释放' : '引擎就绪')
      }
    } else if (status === 'error' && tab !== 'upscale') {
      tone = c.error
      stateText = '引擎出错'
    }
    return renderBar(viewLabel, tabLabel, stateText, tone, null, viewLabel + '：' + tabLabel)
  }

  const info = pageEngineMatch(pageId, pages, engine)
  if (!info) {
    const pageLabel = (functionInfo && functionInfo.label) || MODEL_PAGE_LABELS[pageId] || pageId
    let tone = c.idle
    let stateText = '正在读取模型配置…'
    if (status === 'error') { tone = c.error; stateText = '引擎出错' }
    else if (ready) { tone = c.ok; stateText = '引擎就绪' }
    else if (starting) { tone = c.warn; stateText = '引擎启动中…' }
    return renderBar('当前模型', pageLabel + ' · 正在读取…', stateText, tone, null)
  }

  const needsConfig = pageModelNeedsConfig(info.page)
  const migrationPending = Boolean(info.summary.migrationPending)
  let tone = needsConfig ? (migrationPending ? c.warn : c.error) : c.idle
  let stateText = needsConfig
    ? (migrationPending ? '旧配置待确认 · 请修改并确认' : '模型配置未完成 · 请先完成配置')
    : '引擎未启动 · 提交时自动启动'
  if (starting) {
    tone = c.warn
    stateText = '引擎启动中…'
  } else if (needsConfig) {
    tone = migrationPending ? c.warn : c.error
    stateText = migrationPending ? '旧配置待确认 · 请修改并确认' : '模型配置未完成 · 请先完成配置'
  } else if (info.ready) {
    if (info.matches) {
      tone = c.ok
      stateText = '引擎已加载此模型'
    } else if (info.stale) {
      tone = c.warn
      stateText = '引擎加载的是这个版本的旧配置'
    } else {
      tone = c.warn
      stateText = info.engineModel ? '引擎正在使用：' + info.engineModel : '引擎正在使用未知模型'
    }
  } else if (status === 'error') {
    tone = c.error
    stateText = '引擎出错'
  }
  const showSwitch = info.ready && !info.matches && !info.starting && !needsConfig
  const currentLabel = functionInfo
    ? functionInfo.label + ' · ' + info.versionName : info.currentLabel
  return renderBar('当前模型', currentLabel, stateText, tone,
    showSwitch && onSwitch
      ? h('button', {
          type: 'button', className: 'tw-file-btn', disabled: Boolean(busy || workRunning),
          title: workRunning ? '当前有任务运行，完成后再切换引擎' : '切换到当前功能的模型',
          onClick: () => onSwitch(pageId),
          style: { padding: '4px 9px', fontSize: 11.5 },
        }, '切换并重启')
      : null)
}

function SubmitEngineHint({ pageId, taskLabel, pages, engine, workRunning }) {
  const info = pageId ? pageEngineMatch(pageId, pages, engine) : null
  const taskName = taskLabel || (info && info.pageLabel)
    || (pageId ? (MODEL_PAGE_LABELS[pageId] || pageId) : '')
  let tone = 'idle'
  let headline = '正在读取模型配置…'
  let meta = '请稍候'
  if (info) {
    const inUse = info.engineModel || '其他模型'
    const taskMeta = '当前任务：' + taskName
    if (pageModelNeedsConfig(info.page)) {
      const migration = Boolean(info.summary.migrationPending)
      tone = migration ? 'warn' : 'error'
      headline = migration ? '旧配置待确认，暂时不能提交' : '模型配置未通过，暂时不能提交'
      meta = taskMeta + ' · 请先点上方「修改模型配置」' + (migration ? '并确认' : '')
    } else if (info.status === 'error') {
      tone = 'error'
      headline = '引擎出错，请先查看「引擎日志」再提交'
      meta = taskMeta
    } else if (info.starting) {
      tone = 'warn'
      headline = '引擎正在启动，提交后会继续等待'
      meta = taskMeta + ' · 引擎启动中'
    } else if (workRunning && !(info.ready && info.matches)) {
      tone = 'warn'
      headline = info.ready
        ? '当前有任务正在运行，完成后再切换引擎'
        : '当前有任务正在运行，完成后再启动或切换引擎'
      meta = taskMeta + ' · 引擎' + (info.ready ? '正在使用：' + inUse : '未启动')
    } else if (info.ready) {
      if (info.matches) {
        tone = 'ok'
        headline = '引擎已加载此配置，可直接提交'
        meta = taskMeta + ' · 引擎正在使用：' + (info.engineModel || inUse)
      } else if (info.stale) {
        tone = 'warn'
        headline = '提交任务将重启引擎加载最新配置，需要等待几秒'
        meta = taskMeta + ' · 引擎加载的是该版本的旧配置'
      } else {
        tone = 'warn'
        headline = '提交任务将切换并重启引擎，需要等待几秒'
        meta = taskMeta + ' · 引擎正在使用：' + inUse
      }
    } else {
      headline = '提交任务将启动引擎，需要等待几秒'
      meta = taskMeta + ' · 引擎未启动'
    }
  }
  const fullText = meta ? headline + '。' + meta : headline
  return h('div', {
    className: 'tw-submit-hint' + (tone === 'idle' ? '' : ' is-' + tone),
    title: fullText,
    'aria-label': fullText,
  },
  h('span', { className: 'tw-submit-hint-dot' }),
  h('span', { className: 'tw-submit-hint-text' },
    h('span', { className: 'tw-submit-hint-main' }, headline),
    h('span', { className: 'tw-submit-hint-meta' }, meta)))
}

function EngineStartControl({ pageId, functionId, pages, engine, busy, workRunning, onStart, onChooseVersion, onConfigure, panelRef }) {
  const [open, setOpen] = React.useState(false)
  const shellMenu = React.useContext(ShellMenuContext)
  const menuIdRef = React.useRef('engine-start')
  const menuElRef = React.useRef(null)
  const menuNodeRef = React.useRef(null)
  const [groupFunction, setGroupFunction] = React.useState(functionId || 'fl')
  const [menuPos, setMenuPos] = React.useState(null)
  const wrapRef = React.useRef(null)
  React.useEffect(() => {
    if (!open) return undefined
    const onPointer = (event) => {
      const target = event.target
      if (wrapRef.current && wrapRef.current.contains(target)) return
      if (menuElRef.current && menuElRef.current.contains(target)) return
      setOpen(false)
    }
    const onKey = (event) => { if (event.key === 'Escape') setOpen(false) }
    const onScroll = (event) => {
      const target = event.target
      if (menuElRef.current && menuElRef.current.contains(target)) return
      setOpen(false)
    }
    let observer = null
    const panel = panelRef && panelRef.current
    if (panel && typeof ResizeObserver === 'function') {
      const panelWidth = panel.clientWidth
      const panelHeight = panel.clientHeight
      observer = new ResizeObserver(() => {
        const current = panelRef && panelRef.current
        if (!current) return
        if (current.clientWidth !== panelWidth || current.clientHeight !== panelHeight) setOpen(false)
      })
      observer.observe(panel)
    }
    document.addEventListener('pointerdown', onPointer, true)
    document.addEventListener('keydown', onKey)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer, true)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('scroll', onScroll, true)
      if (observer) observer.disconnect()
    }
  }, [open, panelRef])
  React.useEffect(() => () => {
    if (shellMenu) shellMenu.hide(menuIdRef.current)
  }, [shellMenu])

  const page = pages && pages[pageId]
  const currentFunction = FUNCTION_BY_ID[functionId] || null
  const pageLabel = (currentFunction && currentFunction.label)
    || (page && page.label) || MODEL_PAGE_LABELS[pageId] || pageId || '当前功能'
  const versionName = page && page.summary && page.summary.versionName
    ? page.summary.versionName : '未配置'
  const currentLabel = pageLabel + ' · ' + versionName
  const starting = Boolean(engine && engine.status === 'starting')
  const blocked = Boolean(busy || starting || workRunning)
  const needsConfig = pageModelNeedsConfig(page)
  const blockReason = starting ? '引擎正在启动'
    : (busy ? '正在处理其他操作'
      : (workRunning ? '当前有任务在运行，完成后再启动或切换引擎' : ''))
  const mainTitle = blockReason || (needsConfig
    ? '打开模型配置，补全当前功能的模型文件'
    : '使用当前功能选中的模型版本启动引擎')
  const pickerTitle = blockReason || '选择要启动的功能和模型版本（当前：' + currentLabel + '）'
  const positionMenu = () => {
    const trigger = wrapRef.current
    if (!trigger) return null
    return computeShellMenuPos(trigger, panelRef && panelRef.current, {
      minWidth: 160, maxWidth: 320, align: 'right', minFlip: 220, maxHeight: 520,
    })
  }
  const toggleMenu = () => {
    if (!open) {
      setGroupFunction(functionId || 'fl')
      setMenuPos(positionMenu())
    }
    setOpen((value) => !value)
  }
  const menuStyle = menuPos ? {
    position: 'absolute', left: menuPos.left, width: menuPos.width,
    maxWidth: menuPos.width, minWidth: 0, right: 'auto',
    top: menuPos.top, bottom: menuPos.bottom,
  } : undefined
  const submenuFunction = FUNCTION_BY_ID[groupFunction] || START_FUNCTIONS[0]
  const submenuPageId = submenuFunction.pageId
  const submenuMeta = pages && pages[submenuPageId]
  const submenuUpscale = submenuFunction.id === 'upscale'
  const submenuFeature = submenuFunction.id === 'feature'
  const submenuPageLabel = submenuFunction.label
  const submenuHead = submenuUpscale
    ? '超分 · 模型配置'
    : (submenuFeature ? '长视频 · 共用首尾帧版本' : submenuPageLabel + ' · 模型版本')
  const submenuVersions = submenuMeta && Array.isArray(submenuMeta.versions)
    ? submenuMeta.versions : []
  const versionRow = (version) => h('button', {
    key: submenuFunction.id + ':' + version.id,
    type: 'button', role: 'menuitem',
    className: 'tw-menu-item'
      + (submenuMeta && submenuMeta.activeVersionId === version.id ? ' is-current' : ''),
    disabled: blocked,
    'aria-label': submenuPageLabel + ' · ' + version.name
      + (submenuMeta && submenuMeta.activeVersionId === version.id ? '，当前版本' : '')
      + (version.migrationPending ? '，待确认' : ''),
    title: submenuUpscale
      ? '选择超分功能 · ' + version.name + '（不需要启动引擎）'
      : '选择 ' + submenuPageLabel + ' · ' + version.name + '（不会自动启动）',
    onClick: () => {
      if (blocked) return
      setOpen(false)
      onChooseVersion(submenuFunction.id, version.id)
    },
  },
  h('span', { className: 'tw-menu-check' },
    submenuMeta && submenuMeta.activeVersionId === version.id ? '✓' : ''),
  h('span', { className: 'tw-menu-name' }, version.name),
  version.kind === 'latent' ? h('span', { className: 'tw-cfg-pill latent' }, '二采') : null,
  version.migrationPending
    ? h('span', { className: 'tw-menu-pill' }, '待确认') : null);
  const menuNode = open ? h('div', {
      ref: menuElRef,
      className: 'tw-menu tw-menu-cascade', role: 'menu', style: menuStyle,
    },
      h('div', {
        className: 'tw-menu-pane tw-menu-pages',
        style: menuPos ? { maxHeight: menuPos.paneHeight + 'px' } : undefined,
      },
        h('div', { className: 'tw-menu-head' }, '功能选择'),
        START_FUNCTIONS.map((item) => h('button', {
          key: item.id, type: 'button', role: 'menuitem',
          className: 'tw-menu-item' + (item.id === groupFunction ? ' is-open' : ''),
          'aria-haspopup': 'menu',
          'aria-expanded': item.id === groupFunction,
          title: '查看 ' + item.label + ' 的模型版本',
          onClick: () => setGroupFunction(item.id),
        },
        h('span', { className: 'tw-menu-name' }, item.label),
        h('span', { className: 'tw-menu-arrow', 'aria-hidden': 'true' }, '›')))
      ),
      h('div', {
        className: 'tw-menu-pane tw-menu-versions',
        style: menuPos ? { maxHeight: menuPos.paneHeight + 'px' } : undefined,
      },
        h('div', { className: 'tw-menu-head' }, submenuHead),
        submenuVersions.length
          ? submenuVersions.map((version) => versionRow(version))
          : h('div', { className: 'tw-menu-note' }, '还没有模型版本'),
        submenuUpscale ? h('button', {
          type: 'button', role: 'menuitem', className: 'tw-menu-item', disabled: blocked,
          title: '打开超分模型配置',
          onClick: () => {
            if (blocked) return
            setOpen(false)
            if (onConfigure) onConfigure('upscale', true)
          },
        },
        h('span', { className: 'tw-menu-check' }, ''),
        h('span', { className: 'tw-menu-name' }, '修改超分模型配置…')) : null,
        h('div', { className: 'tw-menu-note' }, submenuUpscale
          ? '无需启动引擎；选版本只切功能。'
          : '选版本不启动，选好后点启动按钮。'),
        workRunning ? h('div', { className: 'tw-menu-note' },
          '任务运行中，暂不能切换。') : null
      )
    ) : null
  React.useEffect(() => {
    if (!shellMenu) return undefined
    const mid = menuIdRef.current
    if (open && menuNode) shellMenu.show(mid, menuNode, () => setOpen(false))
    else shellMenu.hide(mid)
    return undefined
  }, [open, menuPos, groupFunction, pages, engine, busy, workRunning, functionId, shellMenu])
  return h('div', { ref: wrapRef, className: 'tw-start-pair' },
    h('button', {
      type: 'button', className: 'tw-start-main', disabled: blocked,
      title: mainTitle,
      onClick: () => {
        if (blocked) return
        setOpen(false)
        if (needsConfig) {
          if (onConfigure) onConfigure(pageId)
          return
        }
        onStart(pageId, false)
      },
    }, starting ? '引擎启动中…' : (needsConfig ? '先完成模型配置' : '启动当前功能引擎')),
    h('button', {
      type: 'button', className: 'tw-start-pick', disabled: blocked,
      'aria-haspopup': 'menu', 'aria-expanded': open,
      'aria-label': '选择功能和模型版本',
      title: pickerTitle,
      onClick: toggleMenu,
    },
    h('span', { className: 'tw-start-pick-label' }, currentLabel),
    h('span', { className: 'tw-nav-chevron', 'aria-hidden': 'true' })),
    !shellMenu ? menuNode : null)
}

export {
  EngineCard,
  PreflightModal,
  ModelVersionSwitcher,
  EngineModelBar,
  SubmitEngineHint,
  EngineStartControl,
}
