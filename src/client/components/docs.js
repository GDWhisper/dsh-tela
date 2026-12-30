// Built-in documentation modals: usage guide, model download links, and acknowledgements.
import React from 'react'
import { h, uiLang } from '../i18n/runtime.js'
import { c, mono } from '../api.js'
import { button } from './primitives.js'

function DocModal({ title, onClose, children }) {
  React.useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const closeClick = typeof onClose === 'function' ? onClose : undefined
  return h('div', {
    className: 'tw-panel-overlay',
    onClick: closeClick,
    style: {
      background: 'rgba(0,0,0,0.55)', zIndex: 10000,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: 24, cursor: 'default',
    },
  },
  h('section', {
    onClick: (event) => event.stopPropagation(),
    style: {
      width: 'min(760px, 100%)', maxHeight: '100%', overflow: 'auto',
      background: c.layer1, border: '1px solid ' + c.borderStrong, borderRadius: 12,
      boxShadow: '0 24px 70px rgba(0,0,0,0.35)', padding: 20, display: 'grid', gap: 10,
      boxSizing: 'border-box',
    },
  },
  h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, position: 'sticky', top: -20, zIndex: 2, background: c.layer1, padding: '4px 0 10px', borderBottom: '1px solid ' + c.border } },
    h('div', { style: { fontSize: 16, fontWeight: 600, color: c.text } }, title),
    h('div', { style: { flex: 1 } }),
    h('button', {
      type: 'button', onClick: onClose,
      style: {
        padding: '5px 14px', borderRadius: 8, fontSize: 12.5, cursor: 'pointer',
        border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
      },
    }, '关闭')),
  children))
}

const docLink = (href, label) => h('a', {
  href, target: '_blank', rel: 'noreferrer',
  style: { color: c.brand, wordBreak: 'break-all' },
}, label || href)
const docHeading = (text) => h('div', {
  style: { fontSize: 13.5, fontWeight: 600, color: c.text, marginTop: 10 },
}, text)
const docLine = (...children) => h('div', {
  style: { fontSize: 12.5, color: c.text2, lineHeight: 1.85 },
}, ...children)
const docList = (items) => h('div', {
  style: { display: 'grid', gap: 4, fontSize: 12.5, color: c.text2, lineHeight: 1.85 },
}, items.map((item, index) => h('div', { key: index }, item)))
const docLinkTable = (rows) => {
  const headStyle = {
    padding: '7px 10px', textAlign: 'left', fontSize: 11.5, fontWeight: 600,
    color: c.text2, background: c.layer1, borderBottom: '1px solid ' + c.borderStrong,
  }
  const cellStyle = {
    padding: '7px 10px', verticalAlign: 'top', fontSize: 12, lineHeight: 1.55,
    color: c.text2, borderBottom: '1px solid ' + c.border, wordBreak: 'break-word',
  }
  return h('div', {
    style: {
      marginTop: 8, border: '1px solid ' + c.borderStrong, borderRadius: 10,
      overflow: 'hidden', background: c.layer2,
    },
  },
  h('table', {
    style: { width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontSize: 12 },
  },
  h('colgroup', null,
    h('col', { style: { width: '34%' } }),
    h('col', null)),
  h('thead', null, h('tr', null,
    h('th', { style: Object.assign({}, headStyle, { borderRight: '1px solid ' + c.border }) }, '用途'),
    h('th', { style: headStyle }, '下载地址'))),
  h('tbody', null, rows.map(([label, href], index) => {
    const last = index === rows.length - 1
    return h('tr', { key: href },
      h('td', {
        style: Object.assign({}, cellStyle, {
          color: c.text, borderRight: '1px solid ' + c.border,
          borderBottom: last ? 'none' : '1px solid ' + c.border,
        }),
      }, label),
      h('td', {
        style: Object.assign({}, cellStyle, {
          fontFamily: mono, fontSize: 11.5,
          borderBottom: last ? 'none' : '1px solid ' + c.border,
        }),
      }, docLink(href)))
  }))))
}

function GuideDoc({ onModels }) {
  return h('div', {
    style: {
      padding: '10px 12px', borderRadius: 10, border: '1px solid ' + c.borderStrong,
      background: c.layer2, fontSize: 12.5, color: c.text2, lineHeight: 1.85,
    },
  },
  docLine(h('b', { style: { color: c.text } }, 'Tela 工作台'),
    ' 把本地 tela（MiniMax-H3 的本地视频生成引擎）接进 DSH。装好后可以在面板里点鼠标完成'
    + '安装引擎、配置模型、生成视频、超分、保存和管理成片，不用敲命令。'),
  docList([
    uiLang === 'en'
      ? '· Local generation: videos are rendered by the local tela engine; long-video AI planning, AI prompt writing, person-replacement and similar chat-model features send the necessary text and first/last-frame images to the configured DSH model provider.'
      : '· 本地生成：视频由本机 tela 引擎生成；长视频 AI 规划、AI 写提示词、人物替换等对话模型功能会把必要的文字、首帧/尾帧图片发给当前 DSH 模型提供方。',
    '· 引擎常驻：模型权重只加载一次，连续生成不用反复加载。',
    '· 自动管理：tela、ffmpeg、工作目录和缓存都放在你选的安装盘。',
    '· 功能齐全：首尾帧、参考图、文生图、图生图、重绘、长视频、人物替换、场景替换、超分、图片库、视频库。',
    '· 提示词辅助：规范提示词、AI 扩写（能否读参考图取决于当前 DSH 模型）。AI 扩写旁可选择提示词风格。',
  ]),
  docHeading('怎么打开这个面板'),
  docList([
    '· 左侧边栏点「Tela」图标：在主区域打开完整面板。',
    '· 对话顶部点「Tela 工作台」按钮：在右侧边栏打开同一个工作台，可以一边看对话一边生成视频。',
    '· 右侧边栏的引导页里也有「Tela 工作台」卡片；已经打开的页签可以关掉再重新打开。',
  ]),
  docHeading('新用户怎么开始'),
  docList([
    '1. 在引擎区点「一键下载并安装」，选一个安装文件夹（建议 D 盘）。插件会自动装 tela 和 ffmpeg。',
    '2. 点顶栏「说明文档」旁的「模型下载」，按显存档位下载模型；里面每个文件都有国内（HF 镜像）和国外（Hugging Face）地址。模型可以放到「安装目录\\model」对应子文件夹，也可以选择任意已有路径。',
    '3. 点页签栏右边醒目的「修改模型配置」，打开模型配置主页；主页列出各个功能和功能下的模型版本，可以新增、修改、删除或切换当前版本。进入某个版本后填写文件路径和参数，路径可以直接输入，也可以点「选择文件」。版本名字自己起，例如 Pika H3、Pi-H3 1.5（DWD）。',
    '4. 点「保存并检查」；必填项没填完或文件检查未通过时不能保存，只能返回修改或取消。保存通过后新版本会自动设为当前版本，之后在页签旁切换版本并提交视频即可。',
    '5. 引擎区的「启动当前功能引擎」会启动当前功能选中的模型。点右边的选择框会打开「功能选择」：先选首尾帧 / 参考图 / 文生图 / 图生图 / 重绘 / 长视频 / 人物替换 / 场景替换 / 超分，再选具体模型版本；选版本只会切换当前功能和版本，不会自动启动，需要再点「启动当前功能引擎」。超分也列在这里：引擎运行时默认走 HTTP 独立超分（免停机），引擎停止时走 CLI 独占模式。模型配置未完成时，主按钮会变成「先完成模型配置」。',
  ]),
  docHeading('ComfyUI 用户怎么用'),
  docList([
    '1. 打开「修改模型配置」，顶部会扫描 Tela 模型目录、已配置的 ComfyUI 目录与本机 HuggingFace Hub 缓存（HF_HUB_CACHE / HF_HOME，可设 off 禁用）；如果模型在 ComfyUI 里，点「添加 ComfyUI 目录」选择 ComfyUI 的 models 文件夹，再点「重新扫描」。此外模型槽也支持直接填入 hf://、huggingface.co 或 civitai.com 远程 URL（启动时下载一次并缓存，HTTP 请求永不下载）。',
    '2. 主模型、LoRA、文本编码器和 VAE 都可以留在 ComfyUI 原来的目录里，不需要复制；VAE 也可以直接选嵌套子文件夹里的文件。',
    '3. 「修改模型配置」里每个文件都有地址输入框、「选择文件」按钮和候选下拉；文件选择器会从当前路径附近开始。',
    '4. 保存并检查通过后，在页签旁选择版本并提交生成。',
    '5. 生图（H3-Image）不能直接用 ComfyUI 里普通的 NVFP4 主模型；必须使用顶栏「模型下载」里列出的 Tela 支持版本（Comfy-Org H3-Image INT8 convrot、Sfumato INT4 或 Sfumato NVFP4）。',
  ]),
  docHeading('原来就用 tela 的用户'),
  docList([
    '1. 插件升级后的首次加载会读取旧配置和固定预设，生成「首尾帧 / 参考图 / 人物替换 / 场景替换 / 超分」各功能的初始版本（长视频共用首尾帧版本），并自动备份旧配置。',
    '2. 旧的模型预设文件不会被修改。迁移出来的版本会带「请确认」标记；打开「修改模型配置」，核对文件路径和参数并勾选确认，之后才能用于启动引擎。',
    '3. 如果旧预设引用的文件找不到，可以在版本配置里直接输入或选择新的文件。同一个功能可以保存多个版本（例如 Pika H3、Pi-H3 1.5（DWD）），在页签旁的下拉里切换；新增版本时可以自己填写名字和类型。',
    '4. 你的 tela 缓存、成片、输入、日志仍在安装目录下；显存释放、停止引擎等原有控制保留。',
  ]),
  docHeading('提示词风格'),
  docList([
    '· AI 扩写旁的提示词风格按钮用来选择当前使用的提示词风格；菜单底部是「管理提示词风格…」。',
    '· 管理窗口按「首尾帧 / 参考图 / 长视频」分页。每个分页是风格列表，可以新建风格、复制或删除；点风格进入详情。当前使用哪个风格仍在 AI 扩写旁的提示词风格按钮里切换。',
    '· 标准 H3 按官方视频 skill h3-prompt-writing：标准风格不预置额外的可选要求；H3 字段、结构、标签、时间格式和原文保留规则只读。可选要求由你在风格里自行添加。',
    '· 详情里的可选要求可以勾选、改名、改内容、增加或移除；额外的 skill 要求可以直接粘贴。长视频的片段标记和续帧属于插件固定约定，与 H3 官方要求分开显示。',
    '· 故事/整体想法里明确写了切镜头或镜头切换时，标准 H3 也会使用多镜头并写 [Shot N]。自定义风格可以调整内容、风格和镜头偏好；所有视频模式的扩写正文固定为英文（旁白、对白、招牌、画面文字等原文保留），风格里的要求不能把正文换成其他语言。H3 字段、结构、标签和时间格式不能改。「规范提示词」不套用这些风格。',
  ]),
  docHeading('各个功能怎么用'),
  docList([
    h('b', { style: { color: c.text } }, '首尾帧 / 参考图（含生态与视频编辑）：'),
    ' 首尾帧支持仅首帧、仅尾帧、首尾都给或纯文字，也可展开附加参考素材；参考图支持最多 16 张参考图、16 段参考视频和 16 条额外音频（含 size / window / prompt_only 修饰符与 pins 钉帧预检）。两页均支持 ControlNet-Union v2（需已预处理控制图/视频）、RefMod 预编码参考包（含在线烘焙）、Dials 转向向量，以及视频局部重绘（canvas+mask+denoise+facefix）、dub 无损配音、forced:START-END 音频窗口锁定和 extend 续写。任务运行中可即时取消、查看实时预览帧（需在引擎设置开启 previewMode），完成后支持一键 remix 重混。',
    h('b', { style: { color: c.text } }, '文生图 / 图生图 / 重绘：'),
    ' 文生图和图生图现在各有独立的模型版本。两者都使用 H3-Image 主模型 + 文本编码器 + 图片 VAE；非 Ideogram 图生图版本必须配置视频 VAE（用来编码参考素材），Ideogram 4.6 使用 Flux.2 VAE 不需要视频 VAE，LoRA 也可按两个页面分别配置。重绘使用 Ref2VA 主模型 + 文本编码器 + 图片 VAE + 视频 VAE。生图 H3-Image 必须使用 Tela 支持的模型，普通的 ComfyUI / Comfy-Org NVFP4 生图主模型不能用，详见顶栏「模型下载」。',
    h('b', { style: { color: c.text } }, '长视频：'),
    uiLang === 'en'
      ? " Supports three execution modes: AI/manual ffmpeg concat (FL2VA, default), native windowed streaming (FL2VA/Ref2VA, constant VRAM with window-frames/overlap/blend/rope), and native shots storyboard (up to 64 shots with chain carry-over on one warm engine)."
      : ' 支持三种执行模式：尾帧拼接（FL2VA 默认，含 AI 动态分镜与手动分镜）、原生窗口化（FL2VA/Ref2VA，恒定显存无缝长片，支持 window-frames/overlap/blend/rope）与 shots 故事板（单次会话最多 64 镜头，默认 chain 尾帧衔接）。',
    h('b', { style: { color: c.text } }, '人物替换 / 场景替换：'),
    ' 上传引导视频或源视频，按步骤添加参考图/目标帧、提示词；人物替换时底图和钉帧都可选（支持用视觉 RefMod 替代参考图）。放 1–4 张参考图，在「目标与参考图映射」里写清每张参考图对应哪个人，再点「AI 读图生成」：模型读取对应 skill 写官方六段式，harness 校验并最多自动修复一次。旁边的 ffmpeg 工具可以改帧率、裁剪、转码。',
    h('b', { style: { color: c.text } }, '超分：'),
    ' 源文件可来自视频库、图片库，也可拖入或选择视频/图片；支持自动/HTTP/CLI 三种模式——主引擎运行时默认走 HTTP 独立超分（免停机），停止时走 CLI 独占模式。支持 RelayVSR x2/x4、SeedVR2 3B/7B Sharp 及量化/高级修饰符，以及 5 种 H3 潜空间二采模式（含 TaoMate-RefVSR 2K），在「修改模型配置」里设置。',
    h('b', { style: { color: c.text } }, '视频库：'),
    ' 播放、在文件夹中打开、删除；勾选多条后可以「合并所选」并调整拼接顺序；每行的「续首尾帧」「续参考图」会把这条视频的最后一帧放进新镜头。',
    h('b', { style: { color: c.text } }, '顶栏：'),
    uiLang === 'en'
      ? ' The top bar has English / 中文, Documentation, Model downloads, Credits, Refresh, and Clear draft. Refresh only reloads data and does not leave the current tab; Clear draft removes what was filled in the workbench, completed upscale records, and Person replacement results, and does not touch configurations, models, or generated files.'
      : ' 顶栏有 English / 中文、说明文档、模型下载、致谢、刷新和清空草稿。刷新只重新读取数据，不会离开当前页签；清空草稿只清掉工作台里填的内容、已完成的超分任务记录和人物替换页的生成结果，不会动配置、模型和已生成的文件。',
  ]),
  docHeading('下载地址'),
  docLinkTable([
    ['tela 安装包 / 更新', 'https://github.com/sfumato-ai/tela/releases/latest'],
    ['tela 项目主页', 'https://github.com/sfumato-ai/tela'],
    ['ffmpeg（手动下载）', 'https://www.gyan.dev/ffmpeg/builds/'],
  ]),
  h('div', {
    style: { marginTop: 8, fontSize: 11.5, color: c.text2, lineHeight: 1.7, opacity: 0.85 },
  },
  '模型地址已经单独整理到顶栏「模型下载」：每个文件都有国内（HF 镜像）和国外（Hugging Face）两个直链，按功能分组。',
  h('br'),
  '生图（文生图 / 图生图）必须使用 Tela 支持的 H3-Image 模型；普通的 ComfyUI / Comfy-Org NVFP4 H3-Image 主模型不能用于 Tela。NVFP4 只支持 Blackwell 显卡。'),
  typeof onModels === 'function' ? h('button', {
    type: 'button',
    className: 'tw-btn tw-ghost',
    onClick: onModels,
    style: {
      marginTop: 10, padding: '5px 12px', borderRadius: 8, fontSize: 12,
      cursor: 'pointer', color: c.text,
    },
  }, '打开模型下载地址') : null)
}

function ModelDownloadDoc() {
  const mirrorBase = 'https://hf-mirror.com'
  const hfBase = 'https://huggingface.co'
  const groups = [
    {
      category: '公共模型',
      title: '文本编码器',
      folder: 'model\\text_encoders\\',
      rows: [
        { name: 'INT8 · 默认', repo: 'Comfy-Org/MiniMax-H3', path: 'text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors', note: '27.14 GB；配 INT8 主模型。' },
        { name: 'INT4 · 低内存', repo: 'sfumato-ai/MiniMax-H3-INT4', path: 'text_encoders/qwen3vl_32b_minimax_h3_int4.safetensors', note: '14.73 GB；配 INT4/W4A8 主模型。' },
        { name: 'NVFP4-AWQ · 仅 Blackwell', repo: 'Comfy-Org/MiniMax-H3', path: 'text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors', note: '15.69 GB；配 NVFP4 主模型。' },
      ],
    },
    {
      category: '公共模型',
      title: 'VAE',
      folder: 'model\\vae\\',
      rows: [
        { name: '视频 VAE', repo: 'Comfy-Org/MiniMax-H3', path: 'vae/minimax_h3_video_vae_int8_convrot.safetensors' },
        { name: '音频 VAE', repo: 'Comfy-Org/MiniMax-H3', path: 'vae/minimax_h3_audio_vae_fp32.safetensors' },
        { name: '图片 VAE · 推荐（2D）', repo: 'ostris/ostris_h3_image_vae', path: 'ostris_h3_image_vae_fp16.safetensors' },
        { name: '图片 VAE · 官方备用（2D）', repo: 'Comfy-Org/MiniMax-H3-Image', path: 'vae/minimax_h3_image_vae_fp16.safetensors' },
      ],
    },
    {
      category: '主模型',
      title: '首尾帧 / 长视频（FL2VA）',
      folder: 'model\\diffusion_models\\',
      rows: [
        { name: 'INT8', repo: 'Comfy-Org/MiniMax-H3', path: 'diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors', note: '21 GB。' },
        { name: 'INT4/W4A8', repo: 'sfumato-ai/MiniMax-H3-INT4', path: 'dit/minimax-h3-fl2va-int4.safetensors', note: '11.78 GB。' },
        { name: 'NVFP4 · 仅 Blackwell', repo: 'sfumato-ai/MiniMax-H3-NVFP4', path: 'dit/minimax-h3-fl2va-nvfp4.safetensors', note: '12.83 GB。' },
      ],
    },
    {
      category: '主模型',
      title: '参考图 / 重绘（Ref2VA）',
      folder: 'model\\diffusion_models\\',
      rows: [
        { name: 'INT8 · 官方基础版', repo: 'Comfy-Org/MiniMax-H3', path: 'diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors', note: '21 GB。' },
        { name: 'INT8 · Singularity 社区版（二选一）', repo: 'WarmBloodAban/Minimax-h3_Singularity', path: 'Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors', note: '21 GB；旧安装说明沿用这个版本。' },
        { name: 'INT4/W4A8', repo: 'sfumato-ai/MiniMax-H3-INT4', path: 'dit/minimax-h3-ref2va-int4.safetensors', note: '11.77 GB。' },
        { name: 'NVFP4 · 仅 Blackwell', repo: 'sfumato-ai/MiniMax-H3-NVFP4', path: 'dit/minimax-h3-ref2va-nvfp4.safetensors', note: '12.83 GB。' },
      ],
    },
    {
      category: '主模型',
      title: '文生图 / 图生图（H3-Image）',
      folder: 'model\\diffusion_models\\',
      rows: [
        { name: 'INT8 · Comfy-Org', repo: 'Comfy-Org/MiniMax-H3-Image', path: 'diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors', note: '21 GB；Tela 支持的 Comfy-Org 版本。' },
        { name: 'INT4/W4A8 · Sfumato', repo: 'sfumato-ai/MiniMax-H3-INT4', path: 'dit/minimax-h3-image-int4.safetensors', note: '11.78 GB；Tela 校准版。' },
        { name: 'NVFP4 · Sfumato · 仅 Blackwell', repo: 'sfumato-ai/MiniMax-H3-NVFP4', path: 'dit/minimax-h3-image-nvfp4.safetensors', note: '12.83 GB；Tela 校准版。' },
      ],
    },
    {
      category: '主模型',
      title: '文生图 / 图生图 / 重绘（Ideogram 4.6 dev，需先在 HF 同意协议）',
      folder: 'model\\diffusion_models\\ + text_encoders\\ + vae\\',
      rows: [
        { name: '主模型 · INT8（推荐）', repo: 'ideogram-ai/Ideogram-4.6-dev-Comfy', path: 'diffusion_models/ideogram_4.6_int8_convrot.safetensors', note: '9.0 GB；放 model\\diffusion_models\\；默认 12 步 Euler。' },
        { name: '主模型 · BF16（可选）', repo: 'ideogram-ai/Ideogram-4.6-dev-Comfy', path: 'diffusion_models/ideogram_4.6_bf16.safetensors', note: '18.0 GB；放 model\\diffusion_models\\。' },
        { name: '文本编码器 · Qwen3-VL 8B INT8', repo: 'ideogram-ai/Ideogram-4.6-dev-Comfy', path: 'text_encoders/qwen3vl_8b_int8_convrot.safetensors', note: '8.8 GB；放 model\\text_encoders\\（无需 Plato Key）。' },
        { name: '文本编码器 · Qwen3-VL 8B BF16', repo: 'ideogram-ai/Ideogram-4.6-dev-Comfy', path: 'text_encoders/qwen3vl_8b_bf16.safetensors', note: '16.4 GB；放 model\\text_encoders\\。' },
        { name: 'VAE · Flux.2 32-ch', repo: 'ideogram-ai/Ideogram-4.6-dev-Comfy', path: 'vae/flux2-vae.safetensors', note: '321 MB；放 model\\vae\\；Ideogram 4.6 专用，不需要视频 VAE。' },
      ],
    },
    {
      category: '主模型',
      title: '人物替换 / 场景替换（Viggle Remake）',
      folder: 'model\\diffusion_models\\',
      rows: [
        { name: '人物替换 · INT8（推荐）', repo: 'Viggle/Viggle-Remake', path: 'int8/viggle_remake_swap_pruned_int8_convrot.safetensors' },
        { name: '场景替换 · INT8（推荐）', repo: 'Viggle/Viggle-Remake', path: 'int8/viggle_remake_edit_pruned_int8_convrot.safetensors' },
        { name: '人物替换 · INT4/W4A8', repo: 'sfumato-ai/Viggle-Remake-INT4', path: 'dit/viggle-remake-swap-int4.safetensors' },
        { name: '场景替换 · INT4/W4A8', repo: 'sfumato-ai/Viggle-Remake-INT4', path: 'dit/viggle-remake-edit-int4.safetensors' },
        { name: '人物替换 · NVFP4 · 仅 Blackwell', repo: 'sfumato-ai/Viggle-Remake-NVFP4', path: 'dit/viggle-remake-swap-nvfp4.safetensors' },
        { name: '场景替换 · NVFP4 · 仅 Blackwell', repo: 'sfumato-ai/Viggle-Remake-NVFP4', path: 'dit/viggle-remake-edit-nvfp4.safetensors' },
      ],
    },
    {
      category: '超分',
      title: 'RelayVSR 2x（可选）',
      folder: 'model\\upscale_models\\ + model\\vae\\',
      rows: [
        { name: '超分模型', repo: 'Comfy-Org/RelayVSR', path: 'diffusion_models/relayvsr_x2_lightx2v_int8_convrot.safetensors', note: '放 model\\upscale_models\\。' },
        { name: '超分 VAE', repo: 'Comfy-Org/RelayVSR', path: 'vae/relayvsr_flash_vae_x2_fp32.safetensors', note: '放 model\\vae\\；必须与 2x 模型匹配。' },
      ],
    },
    {
      category: '可选组件',
      title: 'LoRA 与 DWD 适配器',
      folder: 'model\\loras\\',
      rows: [
        { name: '首尾帧 6 步 LoRA', repo: 'Comfy-Org/MiniMax-H3', path: 'loras/pika_h3_flex_fl2va_v1_bf16.safetensors' },
        { name: '参考图 6 步 LoRA', repo: 'Comfy-Org/MiniMax-H3', path: 'loras/pika_h3_flex_ref2va_v1_bf16.safetensors' },
        { name: 'Pi-H3 1.5 DWD 适配器（4 步）', repo: 'Lakonik/pi-H3', path: 'pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors' },
        { name: 'Pi-H3 1.5 DWD 适配器（2 步）', repo: 'Lakonik/pi-H3', path: 'pi_h3_1_5_2step_dwd_adapter_int8_convrot.safetensors' },
        { name: 'CodecOPSD 参考行 LoRA（:ref）', repo: 'HikariDawn/CodecOPSD-H3-Ref2VA', path: 'codecopsd_minimax_h3_ref2va.safetensors', note: '选 V1.0 原版权重（非 v1.5）；应用方式选 :ref，并设置 ref-tokens=codec。' },
      ],
    },
    {
      category: '扩展与低显存',
      title: 'v0.6.1 其它已适配模型（详见 docs/MODELS.md）',
      folder: 'model\\diffusion_models\\ + loras\\ + plato_keys\\ + upscale_models\\',
      rows: [
        { name: 'FastH3 Omni（8 步 PDD）', repo: '参考上游文档', docUrl: 'https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md', path: 'fasth3_omniref_8step_pruned_int8_convrot.safetensors', note: '自动模式不写 steps/knots，直接启用权重自带 32-bin pdd_sigmas。' },
        { name: 'AnyFlow 2.0（4 步 basis 头）', repo: '参考上游文档', docUrl: 'https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md', path: 'anyflow2_h3_t2va_33b_4step_bf16.safetensors', note: '上游 .pt 需先用 scripts/convert_anyflow2.py 转为 .safetensors；INT4/NVFP4 主模型用 :branch。' },
        { name: 'LightX2V 8 步 LoRA', repo: '参考上游文档', docUrl: 'https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md', path: 'minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors', note: 'FL2VA 8 步加速，固定 euler / shift 6/3 与官方 9 值 knots。' },
        { name: 'pi-H3 1.5 LoRA overlay', repo: '参考上游文档', docUrl: 'https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md', path: 'pi_h3_1_5_4step_adapter/diffusion_pytorch_model.safetensors', note: '保留父目录名；强制 :fold 并保留 Video VAE（仅 INT8/BF16 pruned FL2VA）。' },
        { name: 'RelayVSR x4 / SeedVR2 3B/7B Sharp', repo: '参考上游文档', docUrl: 'https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md', path: 'seedvr2_ema_vae_fp16.safetensors', note: 'RelayVSR 权重 upscale_factor 须与倍率严格一致；SeedVR2 配套 EMA VAE。' },
        { name: 'Plato Key + 2B/4B/8B 编码器', repo: '参考上游文档', docUrl: 'https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md', path: 'plato_keys/<name>.safetensors', note: '仅非 Ideogram H3 支持，可用 tools/calibrate_plato_key.py 校准；text=w4a16 在线重打包 INT8，int4/w4a8 需预烘焙 W4A8 文件。' },
        { name: 'TaoMate-RefVSR 2K（潜空间放大）', repo: '参考上游文档', docUrl: 'https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md', path: 'latent_upscale_models/<upsampler>.safetensors', note: '按 spatial_residual 张量自动识别，步数仅 1/2，严禁 S1+S2。' },
        { name: 'ControlNet-Union v2.0', repo: '参考上游文档', docUrl: 'https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md', path: 'model_patches/minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors', note: '仅 pruned H3 INT8/BF16 音视频主模型；须提供已预处理好的控制图/视频。' },
        { name: 'RefMod / Dials（参考包与转向向量）', repo: '参考上游文档', docUrl: 'https://github.com/sfumato-ai/tela/blob/v0.6.1/docs/cli.md', path: 'refmods/ 或 dials/（或 loras/dials/）', note: 'RefMod 可在插件内在线烘焙；Dials 仅 H3 音视频模型支持（H3-Image 与 Ideogram 不支持）。' },
      ],
    },
  ]
  const warningStyle = {
    padding: '8px 10px', borderRadius: 8,
    border: '1px solid color-mix(in srgb, ' + c.warn + ' 45%, transparent)',
    background: 'color-mix(in srgb, ' + c.warn + ' 8%, transparent)',
    color: c.text, fontSize: 11.5, lineHeight: 1.65, marginTop: 8,
  }
  const tableHeadStyle = {
    padding: '7px 9px', textAlign: 'left', verticalAlign: 'bottom',
    fontSize: 10.5, fontWeight: 600, color: c.text2, background: c.layer2,
    borderBottom: '1px solid ' + c.borderStrong, whiteSpace: 'normal',
  }
  const tableCellStyle = {
    padding: '7px 9px', verticalAlign: 'top', fontSize: 11.5, color: c.text2,
    borderBottom: '1px solid ' + c.border, wordBreak: 'break-word',
  }
  const choiceCards = [
    {
      title: 'INT8 · 画质优先',
      desc: 'RTX 30 / 40 / 50 系\n24GB 显存左右最舒服',
    },
    {
      title: 'INT4/W4A8 · 省显存',
      desc: 'RTX 30 / 40 / 50 系\n16GB 或更低优先',
    },
    {
      title: 'NVFP4 · Blackwell 专用',
      desc: 'RTX 50 系 / RTX PRO 6000 / GB10\n必须用 Sfumato Tela 校准版',
    },
  ]
  return h('div', {
    style: {
      padding: '10px 12px', borderRadius: 10, border: '1px solid ' + c.borderStrong,
      background: c.layer2, fontSize: 12.5, color: c.text2, lineHeight: 1.8,
    },
  },
  docLine('模型文件由上游发布，插件不附带。每个模型都同时列出国内（hf-mirror.com 镜像）和国外（Hugging Face）直链，两边是同一个文件。文件名不要改。也可以去魔搭上自行下载。'),
  h('div', { style: { marginTop: 8, fontSize: 13.5, fontWeight: 600, color: c.text } }, '先选一套'),
  h('div', {
    style: {
      display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
      gap: 8, marginTop: 6,
    },
  },
  choiceCards.map((card, index) => h('div', {
    key: index,
    style: {
      padding: '8px 10px', borderRadius: 9, border: '1px solid ' + c.borderStrong,
      background: c.layer1, display: 'grid', gap: 3,
    },
  },
  h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, card.title),
  h('div', {
    style: { fontSize: 10.5, lineHeight: 1.55, color: c.text2, whiteSpace: 'pre-wrap' },
  }, card.desc)))),
  h('div', { style: { marginTop: 6, fontSize: 11, lineHeight: 1.6, color: c.text2 } },
    '主模型和文本编码器要按同档配套：INT8 配 INT8、INT4 配 INT4、NVFP4 配 NVFP4-AWQ；VAE 三套通用；LoRA 可选。人物替换 / 场景替换还需要文本编码器、视频 VAE、音频 VAE。'),
  h('div', { style: warningStyle },
    h('div', { style: { fontWeight: 600, color: c.text } }, '⚠ 生图 H3-Image 特别注意'),
    h('div', null,
      '普通的 ComfyUI / Comfy-Org NVFP4 H3-Image 主模型不能用于 Tela。例如 ',
      h('span', { style: { fontFamily: mono, fontSize: 11 } }, 'Comfy-Org/MiniMax-H3-Image'),
      ' 的 ',
      h('span', { style: { fontFamily: mono, fontSize: 11 } }, 'diffusion_models/minimax_h3_image_pruned_nvfp4.safetensors'),
      '。'),
    h('div', null,
      '文生图 / 图生图只能用：Comfy-Org 的 H3-Image INT8 convrot、Sfumato 的 INT4/W4A8，或 Sfumato 的 NVFP4（仅 Blackwell）。重绘使用 Ref2VA + 图片 VAE，不要选成 H3-Image。'),
    h('div', null,
      'Comfy-Org 的 NVFP4-AWQ 文本编码器在 Tela 支持清单里，可以用；不能用的是普通 ComfyUI 的 NVFP4 生图主模型。')),
  groups.map((group, groupIndex) => h('div', {
    key: groupIndex, style: { display: 'grid', gap: 4, marginTop: 6 },
  },
  h('div', {
    style: {
      display: 'flex', alignItems: 'baseline', justifyContent: 'space-between',
      gap: 8, flexWrap: 'wrap',
    },
  },
  h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 7, flexWrap: 'wrap', minWidth: 0 } },
    h('span', {
      style: {
        padding: '1px 6px', borderRadius: 999,
        background: 'color-mix(in srgb, ' + c.text2 + ' 9%, transparent)',
        fontSize: 10, fontWeight: 600, color: c.text2, whiteSpace: 'nowrap',
      },
    }, group.category),
    h('span', { style: { fontSize: 13.5, fontWeight: 600, color: c.text } }, group.title)),
  group.folder ? h('span', {
    style: { fontFamily: mono, fontSize: 10, color: c.text2, wordBreak: 'break-all' },
  }, group.folder) : null),
  h('div', {
    style: {
      border: '1px solid ' + c.borderStrong, borderRadius: 10,
      overflowX: 'auto', overflowY: 'hidden', background: c.layer1,
    },
  },
  h('table', {
    style: {
      width: '100%', minWidth: 620, borderCollapse: 'collapse',
      tableLayout: 'fixed', fontSize: 11.5,
    },
  },
  h('colgroup', null,
    h('col', { style: { width: '25%' } }),
    h('col', { style: { width: '41%' } }),
    h('col', { style: { width: '17%' } }),
    h('col', { style: { width: '17%' } })),
  h('thead', null, h('tr', null,
    h('th', { style: tableHeadStyle, scope: 'col' }, '版本 / 来源'),
    h('th', { style: tableHeadStyle, scope: 'col' }, '文件'),
    h('th', { style: tableHeadStyle, scope: 'col' }, '国内（hf-mirror）'),
    h('th', { style: tableHeadStyle, scope: 'col' }, '国外（Hugging Face）'))),
  h('tbody', null, group.rows.map((item, index) => {
    const mirrorUrl = mirrorBase + '/' + item.repo + '/resolve/main/' + item.path
    const hfUrl = hfBase + '/' + item.repo + '/resolve/main/' + item.path
    const last = index === group.rows.length - 1
    const cellStyle = Object.assign({}, tableCellStyle, {
      borderBottom: last ? 'none' : tableCellStyle.borderBottom,
    })
    return h('tr', {
      key: index,
      style: {
        background: index % 2 === 1
          ? 'color-mix(in srgb, ' + c.text2 + ' 4%, transparent)'
          : 'transparent',
      },
    },
    h('td', { style: cellStyle },
      h('div', { style: { fontSize: 11.5, fontWeight: 600, color: c.text } }, item.name),
      h('div', {
        style: { marginTop: 2, fontSize: 10.5, lineHeight: 1.45, color: c.text2, wordBreak: 'break-all' },
      }, item.repo)),
    h('td', { style: cellStyle },
      h('div', {
        style: { fontFamily: mono, fontSize: 10.5, lineHeight: 1.45, color: c.text, wordBreak: 'break-all' },
      }, item.path.split('/').pop()),
      item.note ? h('div', {
        style: { marginTop: 2, fontSize: 10.5, lineHeight: 1.45, color: c.text2 },
      }, item.note) : null),
    item.docUrl
      ? h('td', { style: cellStyle, colSpan: 2 }, docLink(item.docUrl, uiLang === 'en' ? 'Upstream docs (v0.6.1)' : '上游清单（v0.6.1）'))
      : h('td', { style: cellStyle }, docLink(mirrorUrl, '下载')),
    item.docUrl ? null : h('td', { style: cellStyle }, docLink(hfUrl, '下载')))
  })))))),
  docLine('更详细的模型说明见项目里的 docs/MODELS.md；Tela 官方支持清单：',
    docLink('https://github.com/sfumato-ai/tela/blob/main/docs/cli.md', 'tela CLI 文档')))
}

function ThanksDoc() {
  return h('div', {
    style: {
      padding: '10px 12px', borderRadius: 10, border: '1px solid ' + c.borderStrong,
      background: c.layer2, fontSize: 12.5, color: c.text2, lineHeight: 1.9,
    },
  },
  docLine('感谢 ',
    h('b', { style: { color: c.text } }, 'tela 团队（sfumato-ai）'),
    ' 开发了本地 MiniMax-H3 视频生成引擎。Tela 工作台只是把它包装成 DSH 里更易用的面板；真正的推理、模型、预设和视频生成能力都来自 tela。'),
  docLine('没有 tela 团队的工作，就没有这个插件。也感谢 MiniMax H3 以及 Comfy-Org 等社区提供的模型与工作流。'),
  docHeading('tela 项目地址'),
  docList([
    h('div', null, '项目主页：', docLink('https://github.com/sfumato-ai/tela')),
    h('div', null, '版本发布：', docLink('https://github.com/sfumato-ai/tela/releases/latest')),
    h('div', null, '模型（Comfy-Org）：', docLink('https://huggingface.co/Comfy-Org/MiniMax-H3')),
    h('div', null, '模型（sfumato-ai INT4）：', docLink('https://huggingface.co/sfumato-ai/MiniMax-H3-INT4')),
  ]),
  docLine(h('span', { style: { fontSize: 11.5, opacity: 0.8 } },
    '如果你也喜欢 tela，欢迎去项目主页点个 Star、反馈问题或参与贡献。')))
}

export {
  DocModal,
  GuideDoc,
  ModelDownloadDoc,
  ThanksDoc,
}
