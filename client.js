window.__ModuleLoader__.load({
  id: 'dsh-tela',
  factory(require) {
    const React = require('react')
    const rawH = React.createElement
    const LANG_KEY = 'tela-workbench.lang.v1'
    let uiLang = 'zh'
    try {
      const savedLang = window.localStorage.getItem(LANG_KEY)
      if (savedLang === 'en' || savedLang === 'zh') uiLang = savedLang
    } catch { /* storage blocked */ }
    const langListeners = new Set()
    function setUiLang(next) {
      if (next !== 'zh' && next !== 'en') return
      const changed = next !== uiLang
      uiLang = next
      try { window.localStorage.setItem(LANG_KEY, next) } catch { /* storage blocked */ }
      if (changed) {
        for (const listener of Array.from(langListeners)) {
          try { listener() } catch { /* ignore */ }
        }
      }
    }
    function useUiLang() {
      const [, setTick] = React.useState(0)
      React.useEffect(() => {
        const listener = () => setTick((value) => value + 1)
        langListeners.add(listener)
        return () => { langListeners.delete(listener) }
      }, [])
      return uiLang
    }
    const brandTitle = () => (uiLang === 'en' ? 'Tela Workbench' : 'Tela 工作台')
    const brandDescription = () => (uiLang === 'en'
      ? 'Install and configure the engine; generate long videos / first-last frame / reference / remake / upscale and manage clips'
      : '安装、配置引擎，生成长视频 / 首尾帧 / 参考图 / 换人 / 超分并管理成片')

    // Filled in below by the translation build; kept as one flat exact-match
    // dictionary, with a phrase fallback for runtime-composed messages.
    const EN_DICT = {"ComfyUI 用户：打开 ComfyUI 的 vae 文件夹，把里面的 minimax_h3_video_vae_*.safetensors 和 minimax_h3_audio_vae_fp32.safetensors 复制到 tela 安装文件夹下的 model\\vae 里。":"ComfyUI users: open ComfyUI's vae folder and copy minimax_h3_video_vae_*.safetensors and minimax_h3_audio_vae_fp32.safetensors into model\\vae in the tela installation folder.","ComfyUI 用户填好 ComfyUI 模型目录后会自动使用那边的，不用下载；找不到的话，也可以把文本编码器文件复制到 tela 安装文件夹下的 model\\text_encoders 里。":"Once ComfyUI users set the ComfyUI model directory, those models are used automatically and don't need to be downloaded; if you can't find them there, you can also copy the text encoder files into model\\text_encoders in the tela installation folder."," 开发了本地 MiniMax-H3 视频生成引擎。Tela 工作台只是把它包装成 DSH 里更易用的面板；真正的推理、模型、预设和视频生成能力都来自 tela。":" developed the local MiniMax-H3 video generation engine. Tela Workbench just wraps it as an easier-to-use panel in DSH; the actual inference, models, presets, and video generation all come from tela."," 放参考图（最多 9 张）、参考视频、参考音频，写六段式提示词；参考图会按顺序对应 <Picture 1>、<Picture 2> 等标签。":" add reference images (up to 9), reference videos, and reference audio, then write a six-part prompt; reference images correspond in order to <Picture 1>, <Picture 2>, etc.","· INT8 主模型：qwen3vl_32b_minimax_h3_int8_convrot.safetensors（约 27 GB）":"· INT8 main model: qwen3vl_32b_minimax_h3_int8_convrot.safetensors (about 27 GB)","模型放在别的位置（既不在 tela 安装文件夹下的 model 里，也不在 ComfyUI 里）？那就填「模型目录」那一格。":"Models stored elsewhere (neither in model under the tela installation folder nor in ComfyUI)? Then fill in the \"Model directory\" field.","1. 打开「路径设置」，在「ComfyUI 模型目录」填 ComfyUI 的 models 文件夹，保存后会自动扫描。":"1. Open \"Path settings\" and enter ComfyUI's models folder in \"ComfyUI model directory\"; it will scan automatically after saving.","1. 在引擎区点「一键下载并安装」，选一个安装文件夹（建议 D 盘）。插件会自动装 tela 和 ffmpeg。":"1. In the engine section, click \"One-click download and install\" and choose an installation folder (drive D recommended). The plugin will automatically install tela and ffmpeg."," 里 agent-default-model 的 provider / model 两行，然后重启 DSH。":" and set the agent-default-model provider / model lines, then restart DSH."," 把本地 tela（MiniMax-H3 的本地视频生成引擎）接进 DSH。装好后可以在面板里点鼠标完成":" connects the local tela (the local video generation engine for MiniMax-H3) to DSH. After installation, you can do the following in the panel with just mouse clicks: ","· 音频 VAE：如 minimax_h3_audio_vae_fp32.safetensors":"· Audio VAE: e.g. minimax_h3_audio_vae_fp32.safetensors","采样步数表（默认用 pika 版 H3 的 6 步采样，留空用默认；要改必须递减并以 0 结尾）":"Sampling steps table (defaults to 6-step sampling for the pika H3 build; leave empty to use the default; any custom values must decrease and end with 0)","画面比例 / 清晰度 / 音频 是全片共用的；每一段的时长在下面的片段卡片里单独设置。":"Aspect ratio / resolution / audio are shared across the whole video; each segment's duration is set separately in the segment cards below.","「钉帧」把这张固定到某一帧；留空表示不固定。参考帧必须是画过的角色，不是原视频的截图。":"\"Pin frame\" holds this image at a specific frame; leave empty for no pin. Reference frames must be drawn characters, not screenshots from the original video.","2. 主模型、LoRA、文本编码器可以直接复用 ComfyUI 里的；不需要复制。":"2. The main model, LoRA, and text encoder can be reused directly from ComfyUI; no need to copy them.","（宽高取最近 32 倍数，同 ComfyUI；帧数取 17n+5，H3 模型要求）":"(Width and height are rounded to the nearest multiple of 32, same as ComfyUI; frame count follows 17n+5 as required by the H3 model)","提示词里用 <Audio 1> 指定说话人；有音频时提交会自动切到「生成音频」":"Use <Audio 1> in the prompt to specify the speaker; when audio is present, submitting automatically switches to \"Generate audio\"","tela 是底层的视频/音频生成引擎，需要先单独安装（约 500 MB）。":"tela is the underlying video/audio generation engine and must be installed separately first (about 500 MB).","4. 点「启动引擎」，等它显示就绪，去首尾帧页或参考图页提交第一条视频。":"4. Click \"Start engine\", wait until it shows ready, then go to the First/Last Frames tab or Reference Images tab to submit your first video.","新用户（没用过 ComfyUI，本机也没安装 MiniMax 相关模型）":"New users (never used ComfyUI and no MiniMax models installed locally)","后面还有填了提示词的片段；先在片段列表里清空或删除，再减少片段数量":"Later segments still have prompts; clear or delete them in the segment list first, then reduce the number of segments","重新查找 tela.exe 并读取 tela doctor 报告":"Find tela.exe again and read the tela doctor report","六段式提示词：说明人物保留、背景按 <Picture 1> 替换":"Six-part prompt: explain that the person is kept and the background is replaced with <Picture 1>","需要 MiniMax H3 的视频 VAE 和音频 VAE：":"Requires the MiniMax H3 video VAE and audio VAE:","上次会话遗留的超分进程，仍在运行（结束后文件会出现在视频库）":"An upscale process left over from the previous session is still running (the file will appear in the video library when it finishes)","显存上限：限制引擎占用，给别的程序留空间（重启引擎生效）":"VRAM limit: cap engine usage to leave room for other programs (takes effect after restarting the engine)","取一段做新的引导视频（Viggle 建议 3–12 秒）":"Take a segment as the new guide video (Viggle recommends 3–12 s)","2. 如果模型放在别处，把实际路径填进「模型目录」。":"2. If the models are stored elsewhere, enter the actual path in \"Model directory\".","$d.Description = '选择安装文件夹'":"$d.Description = 'Select installation folder'","清空页面里填写的草稿（不会动配置和已生成的文件）":"Clear the draft entered on this page (configuration and generated files are not affected)","很慢或卡住可以取消，改用「打开发布页」手动下载":"If it's very slow or stuck, you can cancel and use \"Open release page\" to download manually","分段长文（每段以「片段1：」「片段2：」开头）":"Segmented script (each clip starts with 片段1： or 片段2：)","_fp32.safetensors）：请放到 ":"_fp32.safetensors): please place it in ","还没有安装 tela：先点「一键下载并安装」":"tela isn't installed yet: click \"One-click download and install\" first","把长文拆成片段，检查后一次性生成整条长视频":"Split the script into segments, review them, then generate the whole long video in one go","关闭之后这些修改（包括文本编码器）会丢掉。":"Closing will discard these changes (including the text encoder).","点一下，自动拆成片段并填到下面的提示词框":"Click to automatically split into segments and fill them into the prompt boxes below","第 0 步：先切到「换场景」并启动引擎":"Step 0: first switch to \"Scene swap\" and start the engine","模型（INT4，16G 显存推荐）：":"Models (INT4, recommended for 16G VRAM):","第 0 步：先切到「换人」并启动引擎":"Step 0: first switch to \"Person swap\" and start the engine","# 由插件的预设配置生成，可直接修改":"# Generated from the plugin's preset configuration; you can edit it directly"," · 已请求停止（当前段跑完后停）":" · Stop requested (will stop after the current segment finishes)","还没有配置模型，先去点「配置模型」":"No models configured yet; click \"Configure models\" first"," 帧），请在第 ② 步点「裁到 ":" frames); in Step ②, click \"Trim to ","还没选择（列表里能找到就不用选）":"Not selected yet (no need if you can find it in the list)","整体想法（你写一句或一段故事）":"Overall idea (write a sentence or a short story)","视频库是空的，先出片或拖入文件":"The video library is empty; generate a video or drag files in first","当前模型不支持读图，只用了文字":"The current model doesn't support image input, so only text was used","打开 tela 官方项目主页":"Open the official tela project page","根据第 1 段首帧画面，写 ":"Using the first frame of segment 1, write "," 秒；提示词时间范围要写到 ":" s; the prompt's time range must reach ","所有文件 (*.*)|*.*":"All files (*.*)|*.*","原来就用 tela 的用户":"Existing tela users","长视频至少需要 2 个片段":"Long videos need at least 2 segments","正在生成 / 已完成的视频":"Videos generating / completed","下载 ffmpeg 失败：":"Failed to download ffmpeg: ","至少需要 2 个存在的视频":"At least 2 existing videos are required","INT4 VAE 下载页":"INT4 VAE download page","首帧：不用（纯文字开头）":"First frame: none (text-only start)","· 视频库：勾选状态\n\n":"· Video library: selection state\n\n","没有附件服务，只用了文字":"No attachment service available; only text was used","结束时间必须大于开始时间":"End time must be later than start time","至少要拆出 2 个片段":"Must split into at least 2 segments","第 1 段首帧（可选）":"Segment 1 first frame (optional)","只能拖入 mp4 文件":"Only mp4 files can be dropped here","先做第 ④ 步的提示词":"Complete the prompt in Step ④ first","加速开关（spark）":"Acceleration switch (spark)","只能合并视频库里的视频":"Only videos from the video library can be merged","INT4 模型下载页":"INT4 model download page","已上传第 1 段首帧":"Segment 1 first frame uploaded","环境就绪：tela ":"Environment ready: tela ","纯文字 AI 写长文":"Text-only AI long script","拖入 mp4 也可以":"You can also drop an mp4 here"," 秒（跟随引导视频）":" s (follows guide video)","cfg（一般不用改）":"cfg (usually no need to change)","GitHub 返回 ":"GitHub returned ","引擎没有返回这个视频":"The engine did not return this video","tela 项目地址":"tela project URL","（已读取首帧图片）":" (first frame image read)","。更换方法：编辑 ":". To change this, edit ","已转成 24fps":"Converted to 24fps","（dsh 工作台）":" (dsh Workbench)","现在没有在跑长视频":"No long video is running right now","怎么打开这个面板":"How to open this panel","INT4 下载页":"INT4 download page","没有找到放大模型":"No upscale models found","源文件（视频库）":"Source file (video library)","已保存到视频库：":"Saved to video library: ","或把视频拖到这里":"or drag a video here","不支持的显存上限":"Unsupported VRAM limit","上传图片/视频":"Upload image/video","已粘贴为目标帧":"Pasted as target frame","已刷新当前数据":"Current data refreshed","拆分长文到片段":"Split script into clips","已完成的长视频":"Completed long videos","⚠ 这块显卡（":"⚠ This GPU (","先做第 ① 步":"Complete Step ① first"," 页 · 共 ":" page · total ","（引擎未启动）":" (engine not started)","引擎没有在运行":"The engine is not running","收到 0 字节":"Received 0 bytes","正在验证版本":"Verifying version","选择文件夹…":"Choose folder…","，点右边按钮":", click the button on the right","名称（可选）":"Name (optional)","跟随引导视频":"Match guide video","先选引导视频":"Select a guide video first","没有种子记录":"No seed recorded","不保存，关闭":"Close without saving","太大（上限 ":" too large (limit ","路径不存在：":"Path does not exist: "," 版本 v":" version v","草稿里有 ":"The draft has ","时长（秒）":"Duration (s)","停止长视频":"Stop long video"," 帧 · ":" frames · ","可以提交了":"Ready to submit","打开文件夹":"Open folder","下一页 ›":"Next page ›","文本编码器":"Text encoder","合并失败：":"Merge failed: ","文件不存在":"File not found","上传超时":"Upload timed out","放大查看":"View larger","启动中…":"Starting…","环境就绪":"Environment ready","取消安装":"Cancel installation","扫描中…":"Scanning…","未知类型":"unknown type","，但缺 ":", but missing ","已完成 ":"Completed ","参考图-":"Reference image-","引擎日志":"Engine logs","已加入 ":"Added "," 帧）：":"):","参考帧 ":"Reference frame ","已生成：":"Generated: ","换场景-":"Scene swap-","取消选中":"Deselect","保存时间":"Saved at","长视频-":"Long video-","  片段":"  片段","未检测":"Not detected","显存 ":"VRAM ","缺少：":"Missing: ","渲染中":"Rendering","失败：":"Failed: ","文件夹":"Folder","已选 ":"Selected ","预计 ":"Est. ","（第 ":" (frame "," 帧）":")","清除":"Clear","移除":"Remove","下移":"Move down","停止":"Stop","失败":"Failed","播放":"Play","图片":"Image","准备":"Preparing","换人":"Person swap","钉帧":"Pin frame","帧数":"Frames","像素":"px","可选":"Optional","温度":"Temp","强度":"Strength","从":"From","Return ONLY the segmented text, no preamble and no markdown fences. Start each clip with a line exactly like \"片段1：\" (Chinese label + full-width colon).":"Return ONLY the segmented text, no preamble and no markdown fences. Start each clip with a line exactly like \"片段1：\" (Chinese label + full-width colon).","把 VAE（relayvsr_flash_vae_x2_fp32.safetensors）放到 tela 安装文件夹下的 model\\vae 里（直接放进去，不要子文件夹），然后重新扫描。":"Put the VAE (relayvsr_flash_vae_x2_fp32.safetensors) into model\\vae under the tela installation folder (place it directly there, not in a subfolder), then rescan.","[reference generation] 把 <Video 1> 的背景和场景替换成 <Picture 1> 里的样子，人物、动作、镜头和原声保持不变。":"[reference generation] Replace the background and setting of <Video 1> with those in <Picture 1>, keeping the people, motion, camera, and original audio unchanged."," 播放、在文件夹中打开、删除；勾选多条后可以「合并所选」并调整拼接顺序；每行的「续首尾帧」「续参考图」会把这条视频的最后一帧放进新镜头。":" Play, open in folder, delete; select multiple to \"Merge selected\" and adjust the order; each row's \"Continue from first/last frame\" and \"Continue with reference image\" puts this video's last frame into a new shot.","[reference generation] 把 <Video 1> 里的人换成 <Subject 1>，动作、镜头和节奏原样保留。":"[reference generation] Replace the person in <Video 1> with <Subject 1>, keeping the motion, camera, and timing unchanged.","· INT4 主模型：qwen3vl_32b_minimax_h3_int4.safetensors（约 14.7 GB）":"· INT4 main model: qwen3vl_32b_minimax_h3_int4.safetensors (approx. 14.7 GB)","在下面「ComfyUI 模型目录」填 ComfyUI 的 models 文件夹，其他都不用填，点保存；模型不用复制。":"Under \"ComfyUI model directory\" below, enter ComfyUI's models folder; nothing else needs to be filled in. Click Save; you don't need to copy the models."," 秒；每段 0.2–60 秒（建议 5–15 秒）；AI 会按这里的段数和时长写，整体想法里不用再写段数或总时长":" s; each clip 0.2–60 s (5–15 s recommended); the AI writes according to the number of clips and durations set here, so don't repeat the clip count or total duration in the overall idea","做法：从视频里抽一帧 → 把背景 PS 成目标场景（人保持原样）→ 上传；钉帧填这张图取自第几帧，留空也行。":"How to: extract a frame from the video → Photoshop the background into the target setting (keep the people as they are) → upload; for the pinned frame, enter which frame this image was taken from, or leave it blank.","可选：不传图就是纯文字生成。拖入、点击上传、Ctrl+V 粘贴都可以；后面的片段自动接上一段最后一帧。":"Optional: no image means text-only generation. Drag and drop, click to upload, or paste with Ctrl+V; later clips automatically continue from the previous clip's last frame.","<Video 1> (throughout [Shot 1]): 表演、运镜、剪辑与音轨逐帧保留。":"<Video 1> (throughout [Shot 1]): preserve the performance, camera movement, editing, and audio track frame by frame.","模型 (*.safetensors)|*.safetensors|所有文件 (*.*)|*.*":"Models (*.safetensors)|*.safetensors|All Files (*.*)|*.*","· 右侧边栏的引导页里也有「Tela 工作台」卡片；已经打开的页签可以关掉再重新打开。":"· The guide page in the right sidebar also has a \"Tela Workbench\" card; close and reopen the tab if it's already open.","· 提示词辅助：转 H3 格式、AI 扩写（能否读参考图取决于当前 DSH 模型）。":"· Prompt helpers: convert to H3 format and AI expand (whether reference images can be read depends on the current DSH model).","新用户：不用填。ComfyUI 用户：填 ComfyUI 的 models 文件夹。":"New users: leave blank. ComfyUI users: enter ComfyUI's models folder.","留空 = 自动在模型目录和 ComfyUI 的 text_encoders 里查找":"Leave blank = search the model directory and ComfyUI's text_encoders automatically","第 1 段可以只用文字，也可以用一张图当开头；后面的片段自动接上一段的最后一帧":"Clip 1 can be text only or start from an image; later clips automatically continue from the previous clip's last frame","标准 H3 三段式提示词；可用上面的 AI 写成长文再拆分，也可以直接粘贴":"Standard H3 three-part prompt; use the AI above to write a long version and split it, or paste it directly","· 自动管理：tela、ffmpeg、工作目录和缓存都放在你选的安装盘。":"· Managed automatically: tela, ffmpeg, the working directory, and cache are all stored on the drive you choose for installation.","tela 读取视频、抽帧、转码需要 ffmpeg 和 ffprobe。":"tela needs ffmpeg and ffprobe to read videos, extract frames, and transcode.","GPU 上限：降低占用可以边跑边用电脑，代价是变慢（重启引擎生效）":"GPU limit: lowering usage lets you use the computer while jobs run, at the cost of speed (takes effect after restarting the engine)","下载包里没有找到 ffmpeg.exe / ffprobe.exe":"ffmpeg.exe / ffprobe.exe not found in the download package","比如：一个女生在雨夜街头等人，看到男生走来，两人一起转身离开。":"For example: a girl waits on a rainy street at night, sees a boy walk toward her, and the two turn and walk away together.","没找到换人的模型配置，去启动引擎下方选择功能和模型，并启动引擎":"No face-swap model configuration found. Choose a feature and model under Start Engine, then start the engine","种子（留空或 -1 = 每次随机；填数字 = 固定可复现）":"Seed (blank or -1 = random each time; enter a number = fixed and reproducible)","六段式，用 <Picture 1> / <Video 1>":"Six-part format, using <Picture 1> / <Video 1>","新用户留空；ComfyUI 用户填 models 文件夹":"New users leave blank; ComfyUI users enter the models folder","重新读取引擎状态、视频库和超分列表（不会离开当前页签）":"Reload engine status, video library, and upscaling list (without leaving the current tab)","开启后，任务完成会自动下载到视频库，不用手动点保存":"When on, finished jobs are automatically downloaded to the video library; no need to click Save manually","超分需要先关闭生成模型（引擎正在运行，占着显存）":"Upscaling requires stopping the generation model first (the engine is running and using VRAM)"," 个文件已不在（目录变了或被删了），已自动去掉":" files are no longer there (the folder changed or they were deleted) and have been removed automatically","没有找到 tela.exe，请先安装 tela":"tela.exe not found. Please install tela first.","请选择安装目录（必须选；建议放在空间大的盘）":"Choose an install directory (required; a drive with plenty of free space is recommended)","重新编码成更小的文件；高度留空则保持原分辨率":"Re-encode to a smaller file; leave height blank to keep the original resolution","knots 格式不对：必须递减并以 0 结尾":"Invalid knots format: must be decreasing and end with 0","· 换人：引导视频、参考帧、底图、提示词\n":"· Face swap: guide video, reference frames, base image, prompt\n","。第一次用的话，先点上面的「配置模型」。":". First time? Click \"Configure Models\" above first.","硬性要求：24 fps、17n+5 帧":"Requirements: 24 fps, 17n+5 frames","至少需要 2 个片段，每段都要有提示词":"At least 2 clips are required, each with a prompt","目标帧（painted frame）":"Target frame (painted frame)","tela 本身不带模型。至少需要：":"tela doesn't include models. You need at least:","先在「整体想法」里写一句或一段故事":"Write a sentence or paragraph in \"Overall idea\" first","这个 DSH 里没有可用的对话模型":"No chat model is available in this DSH","$d.Title = '选择文件'":"$d.Title = 'Select File'","超分模型（RelayVSR）：":"Upscaling model (RelayVSR):","在右侧栏打开 Tela 工作台":"Open Tela Workbench in the right sidebar","MiniMax-H3 本地引擎":"MiniMax-H3 local engine","· 超分：勾选和拖入的源文件\n":"· Upscaling: checked and dragged-in source files\n","放完以后点下面「重新扫描」。":"After placing them, click \"Rescan\" below.","：把对应文件放到模型目录的 ":": put the corresponding file in the model directory's ","引擎已停止，现在可以开始超分":"Engine stopped. You can start upscaling now.","把 mp4 拖到这里加入列表":"Drag mp4 files here to add them to the list","请选择要启动的功能和模型：":"Choose the feature and model to start:","· 视频 / 音频 VAE":"· Video / Audio VAE","要换人的那段，3–12 秒":"The segment to face-swap, 3–12 s","至少 1 张，最多 4 张":"At least 1, up to 4 images","这个功能还没有配置过模型":"No models have been configured for this feature yet","正在解压（可能要几十秒）":"Extracting (this may take several dozen seconds)","已转成 H3 格式 · ":"Converted to H3 format · ","：要用换场景，点右边按钮":": to use scene replacement, click the button on the right","下载并安装 ffmpeg":"Download and install ffmpeg"," 要填文件夹，不是文件：":" must be a folder, not a file: ","已粘贴为第 1 段首帧":"Pasted as the first frame of clip 1","没有可以放置图片的位置":"No place to put the image","提示词（H3 三段式）":"Prompt (H3 three-part)","超分（把已有片子放大）":"Upscale (enlarge an existing video)","已保存，重启引擎后生效":"Saved. Takes effect after restarting the engine.","首帧图片没能发给模型：":"Could not send the first-frame image to the model: ","INT8 模型下载页":"INT8 model download page","VAE（视频/音频）":"VAE (video/audio)"," · 未读取任何图片":" · No images read","至少需要 2 个片段":"At least 2 clips are required","开始超分（先停引擎）":"Start upscaling (stop engine first)","已转成 24fps：":"Converted to 24 fps: ","启动或重启引擎后生效":"Takes effect after starting or restarting the engine","只有模型放在别处才填":"Only fill in if the models are kept elsewhere"," 指向的路径不存在：":" path does not exist: ","上传失败：网络错误":"Upload failed: network error","没有需要保存的改动":"No changes to save","只支持图片或视频：":"Only images or videos are supported: ","超分模型和 VAE":"Upscaling model and VAE","引擎正在用别的模型":"Engine is using a different model"," 段缺少尺寸或帧数":" clip is missing size or frame count","这个预设文件不存在":"This preset file does not exist"," 段还没有提示词":" clip has no prompt yet","找到 tela ":"Found tela ","至少放一张参考帧":"Add at least one reference frame","转成 24fps":"Convert to 24 fps","找不到模型文件：":"Model file not found: ","第 1 段首帧：":"Clip 1 first frame: ","模型配置文件：":"Model config file: "," · 主模型 ":" · Main model ","发现新版本 v":"New version v","AI 正在写…":"AI is writing…","转 H3 格式":"Convert to H3 format","打开输出文件夹":"Open output folder","已保存到视频库":"Saved to video library","目标帧（必填）":"Target frame (required)","找不到视频文件":"Video file not found","等待前面的任务":"Waiting for previous jobs","不认识的操作：":"Unknown action: ","一些下载地址":"Download links","（无损拼接）":" (lossless join)"," · 读取 ":" · Read ","尾帧（可选）":"Last frame (optional)"," · 约需 ":" · needs about ","抽一帧当底图":"Extract a frame as base image","保存到视频库":"Save to video library","任务已被移除":"The job was removed","下载大小不对":"Download size mismatch","路径读不到":"Cannot read path","版本发布：":"Releases: ","安装失败：":"Installation failed: ","检查失败：":"Check failed: ","先启动引擎":"Start the engine first","点击或拖入":"Click or drop files","分辨率未知":"Resolution unknown","正在上传 ":"Uploading ","先上传视频":"Upload a video first","」的模型。":"\" model.","\n…还有 ":"\n…and ","请选择模型":"Please select a model","抽帧失败：":"Frame extraction failed: ","更换素材":"Change media","长视频：":"Long video: ","检查更新":"Check for updates","模型目录":"Model directory","超分模型":"Upscaling model","已合并：":"Merged: ","切换中…":"Switching…","添加片段":"Add clip","参考图 ":"Reference image ","手动指定":"Specify manually","读取中…":"Loading…","已截取：":"Trimmed: ","截取片段":"Trim clip","渲染中…":"Rendering…","跟随视频":"Follow video","视频库（":"Video library (","采样方式":"Sampling method","生成第 ":"Generating ","> 第 ":"> #","感谢 ":"Thanks to ","未设置":"Not set","安装到":"Install to","种子 ":"Seed ","片段 ":"Clip ","实际：":"Actual: ","已选择":"Selected ","超分中":"Upscaling","裁到 ":"Trim to ","秒 到":"s to ","尾帧-":"last-frame-","关闭":"Close","缺 ":"Missing ","环境":"Environment","保存":"Save"," 秒":" s","音频":"Audio"," 张":" images","倍率":"Scale","帧率":"Frame rate","底图":"Base image","保持":"Keep","刷新":"Refresh","种子":"Seed","尾帧":"Last frame","把 RelayVSR 2x 模型放到 tela 安装文件夹下的 model\\upscale_models 里（或 ComfyUI 的 upscale_models 里，如果你填了 ComfyUI 目录）；也可以点「选择模型文件」指定。":"Put the RelayVSR 2x model in model\\upscale_models under the tela install folder (or ComfyUI's upscale_models if you set a ComfyUI folder); you can also click “Select model file” to choose it.","· 视频 VAE：如 minimax_h3_video_vae_int8_convrot.safetensors（或 minimax_h3_video_vae_fp16.safetensors）":"· Video VAE: e.g. minimax_h3_video_vae_int8_convrot.safetensors (or minimax_h3_video_vae_fp16.safetensors)","把 seedvr2 / relayvsr 权重放进 tela 模型根的 upscale_models\\ 目录，或 ComfyUI 的 models\\upscale_models\\ 下":"Put seedvr2 / relayvsr weights in the upscale_models\\ folder under tela's model root, or under ComfyUI's models\\upscale_models\\","只有模型放在别的位置时才需要填（既不在 tela 安装文件夹下的 model 里，也不在 ComfyUI 目录里）。新用户和 ComfyUI 用户都不用填。":"Only needed when models are somewhere else (neither in the model folder under the tela install folder nor in the ComfyUI folder). New users and ComfyUI users don't need to fill this in.","自己下载模型，放到 tela 安装文件夹下的 model 文件夹（例如 D:\\Tela\\model），然后下面的输入框都不用填，点保存。":"Download the models yourself and put them in the model folder under the tela install folder (e.g. D:\\Tela\\model), then leave the fields below blank and click Save.","自动安装会把 ffmpeg.exe 和 ffprobe.exe 放到 tela 安装文件夹下的 bin 里；手动下载的话也放这里。":"Auto-install puts ffmpeg.exe and ffprobe.exe in the bin folder under the tela install folder; put them there too if you download them manually.","实测 · RTX 5060 Ti 16G + DDR5 32G · 15 秒 736×1312 · 耗时约 10 分钟":"Measured · RTX 5060 Ti 16G + DDR5 32G · 15 s at 736×1312 · about 10 minutes","2. 按页面提示下载模型，放到「安装目录\\model」对应的子文件夹（也提供 HuggingFace 下载链接）。":"2. Download the models as prompted on the page and put them in the matching subfolders under “Install folder\\model” (HuggingFace download links are also provided).","3. VAE 需要复制到「安装目录\\model\\vae」里，并且平铺不要放子文件夹；超分 VAE 也一样。":"3. VAE files must be copied into “Install folder\\model\\vae” flat, with no subfolders; same for the upscale VAE."," 源文件来自视频库；在列表里选视频、选超分模型和倍率，开始超分。超分 VAE 要放在「模型目录\\vae」。":" Source files come from the video library; select a video in the list, choose the upscale model and scale, then start upscaling. Put the upscale VAE in “Model folder\\vae”.","<Subject 1>: 你在 <Picture 1> 里画的人物（保持长相、发型、服装不变）。":"<Subject 1>: The person you drew in <Picture 1> (keep their face, hairstyle, and clothing unchanged).","模型来自 tela 的模型目录和（设置了的话）ComfyUI 的模型目录；找不到就手动填路径。":"Models come from tela's model folder and, if set, ComfyUI's model folder; if not found, enter the path manually.","放到 tela 安装文件夹下的 model\\vae 里（直接放进去，不要放子文件夹）。":"Put it in model\\vae under the tela install folder (directly inside, no subfolders).","换人 / 换场景只需要选模型，其他参数（采样、步数、音频等）都是官方固定值，不需要改。":"For person swap / scene swap you only choose a model; the other settings (sampler, steps, audio, etc.) are the official fixed values and don't need changing.","），用于指定说话人的音色。请在有对白的段落里用 <Audio N> 标注是谁在说话；":"), used to specify the speaker's voice. In dialogue segments, use <Audio N> to mark who is speaking;","上次会话的超分进程仍在运行，等它结束再开始（或到任务管理器结束 tela.exe）":"An upscale process from the last session is still running; wait for it to finish before starting (or end tela.exe in Task Manager)","它会自动生成每一段，把上一段最后一帧当作下一段首帧，最后自动合成一条长视频。":"It generates each clip automatically, uses the last frame of the previous clip as the first frame of the next, and finally combines them into one long video.","如果你也喜欢 tela，欢迎去项目主页点个 Star、反馈问题或参与贡献。":"If you like tela, feel free to Star the project page, report issues, or contribute.","如果已经有 ComfyUI，在「路径设置」填 ComfyUI 模型目录。":"If you already have ComfyUI, enter the ComfyUI model folder in “Path settings”.","引擎首次启动要读约 19 GB 权重，通常 20–30 秒，请勿重复点击":"The engine loads about 19 GB of weights on its first start; it usually takes 20–30 s, so don't click repeatedly","底图只是拿去画：画好后上传到第 ③ 步，并在那张图的「钉帧」里填 ":"The base image is only for painting: once painted, upload it to step ③ and fill in that image's “pin frame” with ","安装引擎、配置模型、生成视频、超分、保存和管理成片，不用敲命令。":"Install the engine, configure models, generate videos, upscale, and save and manage finished clips without using the command line.","· 左侧边栏点「Tela 工作台」图标：在主区域打开完整面板。":"· Click the “Tela Workbench” icon in the left sidebar to open the full panel in the main area.","放人物 / 场景 / 道具图或参考视频，走 Ref2VA 管线":"Add character / scene / prop images or reference videos to use the Ref2VA pipeline","把第 1 段首帧发给 AI，让第 1 段提示词与这张图一致":"Send the first frame of clip 1 to the AI so clip 1's prompt matches this image","没有找到放大模型（upscale_models 目录为空）":"No upscale models found (the upscale_models folder is empty)","提取这条视频的最后一帧，在首尾帧页新建一个镜头并填成首帧":"Extract the last frame of this video, then create a new shot on the First/Last frame page and set it as the first frame","ComfyUI 用户（模型已经在 ComfyUI 里）":"ComfyUI users (models already in ComfyUI)","先在提示词框里写一句话，比如「两个人在夕阳下接吻」":"First write a sentence in the prompt box, e.g. “two people kissing at sunset”","建议 3–12 秒，当前偏短或偏长（不影响提交）":"Recommended 3–12 s; current length is too short or too long (won't block submission)","一键下载并安装 ffmpeg（约 35 MB）":"Download and install ffmpeg in one click (about 35 MB)","先检查或手动修改长文，再设置全片共用的画面参数":"Review or edit the long text first, then set the visual settings shared by the whole film","4. 「配置模型」里选好模型后启动引擎即可。":"4. Pick the models in “Configure models”, then start the engine.","1–2 张：源视频某帧，背景已换成你要的样子":"1–2 images: a frame from the source video with the background changed to the look you want","引擎正在运行，超分需要独占显存：请先停止引擎":"The engine is running; upscaling needs exclusive GPU memory, so stop the engine first","发布页里没有找到 Windows 的压缩包":"No Windows archive found on the release page","模型（sfumato-ai INT4）：":"Model (sfumato-ai INT4):","放好以后关闭这个窗口，点「重新扫描」。":"Once it's in place, close this window and click “Rescan”.","不会动：\n· 模型配置 / 路径设置\n":"Unaffected:\n· Model configuration / path settings\n","留空 = 自动查找 tela.exe":"Leave blank = find tela.exe automatically","已经装好了？选 tela.exe…":"Already installed? Select tela.exe…","换过去，引擎会重启（约 30 秒）":" to switch; the engine will restart (about 30 s)","压缩包里没有找到 tela.exe":"tela.exe not found in the archive","tela 与模型目录（本机路径）":"tela and model folders (local paths)","引擎没有在运行，先点「启动引擎」":"The engine isn't running; click “Start engine” first","已请求停止：当前这段跑完后会停":"Stop requested: it will stop after the current clip finishes","先做第 ③ 步（放一张目标帧）":"Do step ③ first (add a target frame)","· 已安装的 tela 和模型":"· Installed tela and models","· 主模型（首尾帧或参考图）":"· Main model (First/Last frame or Reference)","tela 面板渲染失败：\n\n":"Failed to render the tela panel:\n\n","只提交本片段任务，可重复提交":"Submits only this clip's job; you can submit again","必须是 17n+5（最接近 ":"Must be 17n+5 (closest ","tela 安装文件夹下的 ":"in the tela install folder: ","草稿已清空，配置和文件没动":"Draft cleared; configuration and files are untouched","（未选视频，按 9:16）":"(No video selected, using 9:16)","（可能不是这个功能的模型）":"(may not be a model for this feature)","没找到 tela.exe":"tela.exe not found","放好以后点「重新扫描」。":"Once it's in place, click “Rescan”.","先上传「第 1 段首帧」":"Upload the “first frame of clip 1” first","换好人的成片，或原始视频":"A finished video with the person swapped, or the original video","找不到 LoRA 文件：":"LoRA file not found: "," 要填文件，不是文件夹：":" must be a file, not a folder: ","）。下一步：配置模型。":"). Next: configure models.","没有可以放置音频的位置":"No place to put the audio","完成后自动保存到视频库":"Save to the video library automatically when done","先在下面选择或拖入视频":"Select or drag in a video below first","先写第 ④ 步的提示词":"Write the prompt for step ④ first","不支持的 GPU 上限":"Unsupported GPU limit","（改完重启引擎生效）":"(restart the engine to apply changes)","tela 已装好（v":"tela installed (v","音频已存入输入文件夹":"Audio saved to the input folder","启动（约 30 秒）":" to start (about 30 s)","首尾帧（FL2VA）":"First/Last frame (FL2VA)","读不到引导视频的帧数":"Couldn't read the guide video's frame count","感谢 tela 团队":"Thanks to the tela team","还有没保存的模型配置":"Unsaved model configuration","已经有一条长视频在跑":"A long video is already running","临时预览（未保存）":"Temporary preview (not saved)","下载 ffmpeg":"Downloading ffmpeg","分段长文与画面设置":"Segmented long text and visual settings","先选择要超分的视频":"Select a video to upscale first","已提交换场景任务：":"Scene swap job submitted: ","安装 ffmpeg":"Installing ffmpeg","图片没能发给模型：":"Couldn't send the image to the model: ","文本编码器已更新":"Text encoder updated","首帧图与整体想法":"First frame and overall idea","底图已生成（第 ":"Base image generated (#","太大可以重新压缩":"Too large? You can recompress","手动选择模型文件":"Select model file manually","模型没有返回内容":"The model returned no content","各个功能怎么用":"How each feature works","· 文本编码器":"· Text encoder","已写好分段长文":"Segmented long text written","清晰度（MP）":"Resolution (MP)","已关闭自动保存":"Auto-save disabled","选择模型文件…":"Select model file…","压缩 / 转码":"Compress / transcode","上传要改的视频":"Upload the video to modify","文本编码器文件":"Text encoder file","引擎连接中断：":"Engine connection lost: ","读不到这个文件":"Couldn't read this file","文本编码器：":"Text encoder:","引擎启动成功":"Engine started","已是最新 v":"Up to date, v","首帧（可选）":"First frame (optional)","×2（固定）":"×2 (fixed)","上传引导视频":"Upload guide video","已选好模型。":"Model selected. ","没有生成文件":"No output file was generated","模型调用失败":"Model call failed","图片到这里":"Drop image here","还没有模型":"No models yet","打开发布页":"Open release page","（当前 v":"(current v","引擎加载中":"Engine loading","AI 扩写":"Expand with AI","输出文件夹":"Output folder","未选择视频":"No video selected","，最接近 ":", closest ","本页选中 ":"Selected on this page: "," 条成片？":" clips?","释放失败：":"Release failed: ","处理失败：":"Processing failed: ","上传图片":"Upload image","参考图：":"Reference:","路径设置":"Path settings","自定义：":"Custom: ","配置模型":"Configure models","已保存：":"Saved: ","各段不同":"Varies per clip","片段列表":"Clip list","（可选）":"(optional)","未知模型":"Unknown model","停止引擎":"Stop engine","遗留进程":"Orphaned process","生成模板":"Generate template","渲染失败":"Render failed","已删除 ":"Deleted ","已选好「":"Selected “","清空草稿":"Clear draft"," 段尾帧":" end frame","删不掉：":"Couldn't delete: ","顶栏：":"Top bar:","安装中":"Installing","验证中":"Verifying"," 分钟":" min","无音频":"No audio","首尾帧":"First/Last frame","视频库":"Video library","已取消":"Canceled"," 帧」":" frames”","：要用":": to use ","删除 ":"Delete ","取消":"Cancel","出错":"Error","完成":"Done","预览":"Preview","第 ":"#","共 ":"Total "," 个":" items","约 ":"about ","时长":"Duration","抽帧":"Extract frame","开始":"Start","致谢":"Credits","大小":"Size","首帧":"First frame","一键安装会下载约 500 MB 的压缩包，存到安装目录旁边的 tela-install 文件夹里，再解压到你选的目录（约 1.5 GB），还会自动下载安装 ffmpeg/ffprobe（下载约 35 MB，解压后约 210 MB）。压缩包不会自动删除，不需要的话可以自己删。安装位置必须自己选，建议选空间大的盘。可能遇到的问题：需要能访问 GitHub，网络慢或不通时安装会失败，可以改用「打开发布页」手动下载；版本按显卡驱动自动选（CUDA 13.4 或 12.8），驱动太旧会装不上；安装完成后还需要下载模型（新用户）或配置模型（comfyui用户）。":"One-click install downloads a ~500 MB archive into the tela-install folder next to the install directory, then extracts it to the folder you choose (~1.5 GB). It also downloads and installs ffmpeg/ffprobe automatically (~35 MB download, ~210 MB extracted). The archive is not deleted automatically; delete it yourself if you don't need it. You must choose the install location — pick a drive with plenty of free space. Possible issues: GitHub access is required, and a slow or blocked connection will make the install fail; you can use \"Open release page\" to download manually instead. The version is chosen automatically based on your GPU driver (CUDA 13.4 or 12.8), and drivers that are too old won't install. After installation, you still need to download models (new users) or configure models (ComfyUI users).","AI 写完后会出现在这里，也可以自己写 / 修改：\n片段1：\nintegrated_multimodal_description: ...\n\n片段2：\n...":"AI output will appear here when it's done; you can also write or edit it yourself:\nClip 1:\nintegrated_multimodal_description: ...\n\nClip 2:\n...","具体文件名、放哪个文件夹，见 docs/INSTALL.md；国内下载慢可以设置 HF_ENDPOINT=https://hf-mirror.com。":"For exact filenames and where to put them, see docs/INSTALL.md; if downloads are slow in China, set HF_ENDPOINT=https://hf-mirror.com.","缺少 SeedVR2 的 VAE（seedvr2_ema_vae_fp16.safetensors）：请放到模型根的 vae\\ 目录":"Missing SeedVR2 VAE (seedvr2_ema_vae_fp16.safetensors): put it in the vae\\ folder at the model root"," 填提示词，可以只给首帧、只给尾帧、首尾都给或纯文字；点「转 H3 格式」可整理提示词；提交后自动保存，可在视频库播放。":" Enter a prompt: you can give only a start frame, only an end frame, both, or text only; click \"Convert to H3 format\" to organize the prompt; submissions are saved automatically and can be played from the video library.","<Picture 1> (throughout [Shot 1]): 背景结构、家具、光线方向和色调来自这张目标帧。":"<Picture 1> (throughout [Shot 1]): The background structure, furniture, lighting direction, and color tone come from this target frame.","只支持 图片 / mp4 / mov / webm / wav / mp3 / flac / ogg / m4a":"Only supports images / mp4 / mov / webm / wav / mp3 / flac / ogg / m4a","<Subject 1> (throughout [Shot 1]): 外观完全来自 <Picture 1>。":"<Subject 1> (throughout [Shot 1]): The appearance comes entirely from <Picture 1>.","顺序就是拼接顺序；每段时长可单独改。尺寸、比例、音频全体共用，尺寸或编码不一致时会自动重新编码合并。":"The order is the merge order; each clip's duration can be changed individually. Resolution, aspect ratio, and audio are shared by all clips; clips are automatically re-encoded when resolution or codec settings differ.","<Subject 1>: 你在 <Picture 1> 里画的角色 —— 描述发型、脸、服装、体型。":"<Subject 1>: The character you drew in <Picture 1> — describe the hairstyle, face, clothing, and body type.","RelayVSR 2x：一步式关键帧 + Flash 解码器，速度比 SeedVR2 快很多":"RelayVSR 2x: one-step keyframe + Flash decoder, much faster than SeedVR2","<Video 1> (throughout [Shot 1]): 动作、构图与运镜逐帧保留。":"<Video 1> (throughout [Shot 1]): Motion, composition, and camera movement are preserved frame by frame."," s: 逐帧跟随 <Video 1> 的动作，把人物替换为 <Subject 1>。":" s: Follow the motion in <Video 1> frame by frame and replace the person with <Subject 1>.","4. 你的 tela 缓存、成片、输入、日志都在安装目录下，不占 C 盘用户目录。":"4. Your tela cache, finished videos, inputs, and logs all stay in the install directory, so nothing goes in the C: drive user folder.","当前使用的 tela.exe。换了安装位置后可以直接选新的，保存后会自动重新扫描。":"The tela.exe currently in use. If you change the install location, you can pick the new one directly; it rescans automatically after saving.","放到 tela 安装文件夹下的 model\\text_encoders 里。":"Place it in model\\text_encoders under the tela install folder.","缺少 RelayVSR 的 VAE（relayvsr_flash_vae_x":"Missing RelayVSR VAE (relayvsr_flash_vae_x","多段自动串行生成，最后拼成一条；需要引擎使用首尾帧 / FL2VA 预设":"Clips are generated automatically one after another and merged into one video at the end; the engine must use the First/Last frame / FL2VA preset","视频库是空的。任务跑完后在「素材队列」里点「保存」，文件会出现在这里。":"The video library is empty. After a job finishes, click \"Save\" in the \"Asset queue\" and the file will appear here.","已新建首尾帧镜头（在最上面）：首帧 = 上段尾帧，填好提示词再生成":"New First/Last frame shot created (at the top): start frame = previous clip's end frame. Enter a prompt, then generate.","只支持 wav / mp3 / flac / ogg / m4a":"Only supports wav / mp3 / flac / ogg / m4a","没找到换场景的模型配置，去启动引擎下方选择功能和模型，并启动引擎":"No model configuration found for scene change. Go to the Start engine section below, select the feature and model, and start the engine.","硬性要求：24 fps、17n+5 帧；3–12 秒只是建议":"Hard requirements: 24 fps, 17n+5 frames; 3–12 s is only a suggestion","整个工作台共用。保存后会自动重新扫描；启动或重启引擎后生效。":"Shared across the whole workbench. Saving triggers an automatic rescan; changes take effect after starting or restarting the engine.","释放权重占用的显存，进程保留；下次出片约 0.5 秒恢复":"Frees the VRAM used by model weights while keeping the process running; the next render resumes in about 0.5 s","（DSH 全局默认模型，更换需改 profile 配置）":"(DSH global default model; change it in the profile configuration)","只读检查：读取本地版本并比对 GitHub 最新发布":"Read-only check: reads the local version and compares it with the latest GitHub release","的模型配置，去启动引擎下方选择功能和模型，并启动引擎":" model configuration. Go to the Start engine section below, select the feature and model, and start the engine.","显存已释放，进程保留；下次出片约 0.5 秒恢复":"VRAM released; the process stays running, and the next render resumes in about 0.5 s","· 已经生成的视频和上传到 input 的素材\n":"· Videos already generated and assets uploaded to input\n","输出到 tela 安装文件夹下的 output":"Output goes to the output folder in the tela install folder","这个位置只收图片，参考视频请放到「参考图」槽":"This slot only accepts images; put reference videos in the \"Reference\" slot","· 长视频：整体想法、分段长文、片段提示词\n":"· Long video: overall idea, segmented long script, clip prompts\n","帧数必须是 17n+5，去第 ② 步裁一下":"Frame count must be 17n+5 — trim it in step ②","支持仅首帧、仅尾帧、首尾都给，或纯文本生成":"Supports start frame only, end frame only, both, or text-only generation","点「生成模板」，然后按你的角色改一下描述":"Click \"Generate template\", then adjust the description for your character","tela 团队（sfumato-ai）":"tela team (sfumato-ai)","已停止；已经完成的段落保留在视频库。":"Stopped; clips that already finished remain in the video library.","尺寸（写成 宽x高，只能是字母 x）":"Size (write as widthxheight, using the letter x only)","你听不到音频内容，不要描述声音本身。":"You can't hear the audio content; do not describe the sound itself.","比如：雨夜街头；留空自动用时间命名":"e.g. rainy night street; leave empty to use the time as the name","doctor 没有返回可解析的结果":"doctor returned no parseable result","G）可能装不下，建议换更小的模型":"G) may not fit; a smaller model is recommended","\n\n文件会从磁盘删除，不能撤销。":"\n\nFiles will be deleted from disk; this cannot be undone.","，检查后点下面的「拆分到片段」":", then review and click \"Split into clips\" below","帧数必须是 17n+5（当前 ":"Frame count must be 17n+5 (current ","正在安装 ffmpeg，请稍等":"Installing ffmpeg, please wait","现在跑的不是这四个功能的模型":"The engine is currently running a model that isn't for any of these four features","正在取消安装 ffmpeg…":"Cancelling ffmpeg installation…","参考音频（可选） · 已放 ":"Reference audio (optional) · added ","引擎还在加载权重，稍等它就绪":"The engine is still loading weights; wait for it to be ready","ffmpeg（手动下载）：":"ffmpeg (manual download):","（参数不一致，已重新编码）":"(parameters differed, re-encoded)","已放弃这条，临时文件已删除":"Discarded this entry; temporary files deleted","没有找到 tela.exe":"tela.exe not found","tela 安装包/更新：":"tela installer/update:","INT8 VAE 下载页":"INT8 VAE download page","已选择 tela.exe":"tela.exe selected","ComfyUI 模型目录":"ComfyUI models directory","没有找到 ffmpeg：":"ffmpeg not found: ","只能删除输出目录里的文件":"Only files in the output directory can be deleted","路径设置（可指定文件）":"Path settings (files can be specified)","引擎现在跑的是别的功能":"The engine is currently running another feature","已开启：完成后自动保存":"Enabled: auto-save when done","第 0 步：先启动引擎":"Step 0: Start the engine first","放参考帧（你画的角色）":"Add reference frames (your drawn character)","先在提示词框里写一句话":"Write a sentence in the prompt box first","就绪 · 显存已释放":"Ready · VRAM released","tela 已安装：v":"tela installed: v","至少要有 2 个片段":"At least 2 clips are required","片段数量（2–12）":"Number of clips (2–12)","AI 根据首帧写长文":"AI long script from first frame","钉帧必须是整数帧号：":"Pin frame must be an integer frame number: ","提交后这里会显示结果":"Results will appear here after submitting","至少需要 2 个视频":"At least 2 videos are required","下载失败：HTTP ":"Download failed: HTTP ","合并视频（按顺序）":"Merge videos (in order)","缺少 ffmpeg":"ffmpeg missing","还没有完成的长视频":"No finished long videos yet","+ 添加下一个片段":"+ Add next clip","清空页面里的草稿？":"Clear the drafts on this page?","解压 ffmpeg":"Extracting ffmpeg","不是支持的图片格式":"Unsupported image format","正在处理，请稍等":"Processing, please wait","已加入超分队列：":"Added to upscale queue: ","已转成 mp4：":"Converted to mp4: ","帧数跟随引导视频":"Frame count follows the guide video","还缺少文本编码器":"Text encoder is still missing","没有这条超分任务":"No such upscale job","新用户怎么开始":"Getting started for new users","已粘贴为参考帧":"Pasted as reference frame","长视频开始生成":"Long video generation started","拆分并编辑片段":"Split and edit clips"," · 已提交「":" · Submitted \"","正在重新扫描…":"Rescanning…","先做第 ③ 步":"Do step ③ first","提交换场景任务":"Submit scene change job","（当前正在用）":"(currently in use)"," 段没有提示词":" has no prompt","不在输出目录里":"Not in the output directory","（还没配置）":"(not configured yet)"," 文件夹里。":" folder.","引擎还没启动":"The engine hasn't started yet","首帧：已上传":"Start frame: uploaded"," · 合计 ":" · Total ","提示词是空的":"Prompt is empty","删除本页选中":"Delete selected on this page","没有生成图片":"No image was generated","没有要改的项":"No changes to apply","拖入或粘贴":"Drag in or paste","显存 自动":"VRAM Auto","显存已释放":"VRAM released","切换并重启":"Switch and restart"," 帧 / ":" frames / ","当前使用 ":"Currently using ","已保存到 ":"Saved to ","已截取片段":"Clip trimmed","引擎未启动":"Engine not started","选择文件…":"Choose file…","一般不用填":"Usually leave blank","未知页签：":"Unknown tab: ","读不到帧数":"Couldn't read frame count","开始合并":"Start merge","首尾帧：":"First/Last frame:","释放显存":"Release VRAM","启动引擎":"Start engine","续首尾帧":"Continue from last frame","续参考图":"Continue reference","画面比例":"Aspect ratio","生成音频":"Generate audio","转换中…":"Converting…","扩写中…":"Expanding…","开始超分":"Start upscale","超分任务":"Upscale jobs","生成结果":"Generated result","渲染中 ":"Rendering ","，失败 ":", failed ","说明文档":"Documentation","退出码 ":"Exit code ","提取第 ":"Extracting clip ","帧数无效":"Invalid frame count","超分：":"Upscale:","下载中":"Downloading","解压中":"Extracting","长视频":"Long video","没找到":"Missing ","参考图":"Reference","换场景":"Scene change","钉帧 ":"Pin frame ","换人-":"Remake-","文件名":"Filename","分辨率":"Resolution","上移":"Move up","就绪":"Ready","配置":"Config","排队":"Queued","视频":"Video","模型":"Model","撤销":"Undo","超分":"Upscale","体积":"Size","帧号":"Frame","留空":"Leave empty"," 条":" items","操作":"Actions","默认":"Default","ComfyUI 用户：在「路径设置」填好 ComfyUI 模型目录后，插件会自动用那边的文本编码器，不用另外下载；找不到的话，也可以把文本编码器文件复制到 tela 安装文件夹下的 model\\text_encoders 里。":"ComfyUI users: after you set the ComfyUI models folder under “Path Settings,” the plugin will automatically use the text encoder from there, so no extra download is needed. If it cannot find it, you can also copy the text encoder file into model\\text_encoders under the tela install folder."," 自己管理片段。选第 1 段首帧（可不选）→ 写整体想法 → 设置片段数量和每段时长 → 点「纯文字 AI 写长文」或「AI 根据首帧写长文」→ 检查长文后点「拆分长文到片段」→ 逐段检查 → 点「开始生成长视频」。":" Manage the clips yourself. Pick the first frame for clip 1 (optional) → describe your overall idea → set the number of clips and duration per clip → click “Write long script with text-only AI” or “Write long script with AI from first frame” → review the script, then click “Split script into clips” → review each clip → click “Start long video generation”.","更换方法：编辑 DSH profile 的 cordis.patch.yml 里 agent-default-model 的 provider / model，然后重启 DSH。":"To change it: edit the provider / model of agent-default-model in cordis.patch.yml in the DSH profile, then restart DSH.","只有当 tela 找不到文本编码器时才填（默认它会自己找 tela 安装文件夹下的 model\\text_encoders 和 ComfyUI 目录）。":"Only fill this in if tela cannot find the text encoder (by default it looks in model\\text_encoders under the tela install folder and in the ComfyUI folder).","下载后放到 tela 安装文件夹下的 model 里的 diffusion_models、text_encoders、vae 文件夹。":"After downloading, put them in the diffusion_models, text_encoders, and vae folders under model in the tela install folder.","没有 tela 团队的工作，就没有这个插件。也感谢 MiniMax H3 以及 Comfy-Org 等社区提供的模型与工作流。":"This plugin would not exist without the work of the tela team. Thanks also to the MiniMax H3 and Comfy-Org communities for their models and workflows."," 上传引导视频，按页面步骤添加参考帧、底图、提示词，选好模型后提交。旁边的 ffmpeg 工具可以改帧率、裁剪、转码。":" Upload a guide video, add reference frames, a base image, and a prompt by following the steps on the page, then choose a model and submit. The ffmpeg tools alongside can change frame rate, trim, and transcode.","1. 在「路径设置」的 tela.exe 一格直接选你现有的 tela.exe；插件会自动找到它旁边的模型和预设。":"1. In the tela.exe field under “Path Settings,” select your existing tela.exe; the plugin will automatically find the models and presets next to it.","下载后放到 tela 安装文件夹下的 model 里；或填好 ComfyUI 模型目录后自动使用那边的模型。":"After downloading, put them in model under the tela install folder; or set the ComfyUI models folder and the models there will be used automatically."," 刷新只重新读取数据，不会离开当前页签；清空草稿只清掉页面里填的内容，不会动配置、模型和已生成的文件。":" Refresh only reloads the data and does not leave the current tab; Clear draft only clears what you entered on the page, without touching settings, models, or already generated files.","· 对话顶部点「Tela 工作台」按钮：在右侧边栏打开同一个工作台，可以一边看对话一边生成视频。":"· Click the “Tela Workbench” button at the top of the conversation: it opens the same workbench in the right sidebar, so you can chat and generate videos side by side."," s: 背景换成 <Picture 1> 的场景，人物与动作照 <Video 1> 保持不变。":" s: Replace the background with the scene in <Picture 1>, and keep the character and motion unchanged as in <Video 1>.","放到 tela 安装文件夹下的 model\\text_encoders 里（直接放进去）。":"Put it in model\\text_encoders under the tela install folder (place it directly inside).","3. 在「配置模型」里选择首尾帧/参考图/换人/换场景的模型配置文件，然后启动引擎。":"3. Under “Configure Models,” select the model config file for first/last frame, reference image, face swap, or scene change, then start the engine.","参考素材只支持图片 / 视频 / 音频（wav、mp3、flac、ogg、m4a）：":"Reference assets only support images / videos / audio (wav, mp3, flac, ogg, m4a):","按下面的顺序拼接。分辨率/编码一致时无损拼接；不一致会自动重新编码，时间会更久。":"Merge in the order below. If resolution and codec match, the merge is lossless; otherwise it will re-encode automatically and take longer.","安装、配置引擎，生成长视频 / 首尾帧 / 参考图 / 换人 / 超分并管理成片":"Install and configure the engine, generate long videos / first/last frame / reference image / face swap / upscale, and manage finished videos","这是上次会话遗留的进程，面板无法取消：请在任务管理器结束 tela.exe":"This process is left over from a previous session, and the panel cannot cancel it: please end tela.exe in Task Manager.","已新建参考图镜头（在最上面）：参考图 1 = 上段尾帧，填好提示词再生成":"Created a new reference-image shot (at the top): reference image 1 = last frame of the previous clip. Fill in the prompt, then generate.","· 功能齐全：首尾帧、参考图、长视频、换人、换场景、超分、视频库。":"· Full-featured: first/last frame, reference image, long video, face swap, scene change, upscale, and video library.","3. 点「配置模型」选主模型；文本编码器可以自动查找，也可以手填。":"3. Click “Configure Models” to choose the main model; the text encoder can be found automatically or entered manually.","会清掉：\n· 首尾帧 / 参考图：镜头、图片/视频、音频、提示词\n":"This will clear:\n· First/last frame / reference image: shots, images/videos, audio, prompts\n","六段式，必须出现 <Picture 1> / <Video 1>":"Six-part format; <Picture 1> / <Video 1> must appear","提取这条视频的最后一帧，在参考图页新建一个镜头并填成参考图 1":"Extract the last frame of this video, create a new shot on the Reference Image tab, and fill it in as reference image 1","首次使用请先配置你的本地模型参数；修改后重新启动引擎才生效":"On first use, configure your local model settings first; changes take effect only after you restart the engine.","· 引擎常驻：模型权重只加载一次，连续生成不用反复加载。":"· Persistent engine: model weights are loaded only once, so you can generate repeatedly without reloading them.","下载完成后会自动解压并放到 tela 的 bin 文件夹":"After downloading, it will be extracted automatically into tela's bin folder"," sections labelled 片段1 .. 片段":" sections labelled 片段1 .. 片段","请先选择安装目录（建议选空间大的盘，比如 D 盘）":"Please choose an install directory first (we recommend a drive with plenty of free space, such as D:).","显存已释放；下次出片会自动恢复（约 0.5 秒）":"VRAM released; it will be restored automatically on the next generation (about 0.5 s).","没有找到「片段1：」「片段2：」这样的分段标记":"No clip markers such as \"片段1：\" or \"片段2：\" were found","视频只能放在「参考图」槽，切到参考图页签再粘贴":"Videos can only go in the “Reference Image” slot; switch to the Reference Image tab before pasting.","缺少文本编码器（text_encoders）":"Text encoder (text_encoders) is missing"," 帧，Viggle 只接受 17n+5（如 ":" frames; Viggle only accepts 17n+5 (e.g. ","需要 MiniMax H3 的文本编码器：":"A MiniMax H3 text encoder is required:","查看 Tela 工作台的简单说明和下载地址":"View the quick guide and download links for Tela Workbench","模型（INT8/ComfyUI 格式）：":"Models (INT8/ComfyUI format):","· 本地运行：视频和提示词不离开本机。":"· Runs locally: videos and prompts never leave your machine.","放完以后关闭这个窗口，点「重新扫描」。":"When done, close this window and click “Rescan”.","帧数必须是 17n+5，先点「裁到 ":"Frame count must be 17n+5; click “Trim to ","· 换场景：源视频、目标帧、提示词\n":"· Scene change: source video, target frame, prompt\n","参考图（Ref2VA） · 已放 ":"Reference image (Ref2VA) · added ","沿用 <Video 1> 的原声。":"Keep the original audio from <Video 1>.","点击上传，或把 mp4 拖到这里":"Click to upload, or drag an mp4 here","现在跑的不是换场景，去引擎卡切换":"You are not running scene change right now; switch to it in the Engine card.","下面的列表会随生成进度自动更新":"The list below updates automatically as generation progresses","请输入名称（默认用提示词开头）":"Enter a name (defaults to the start of the prompt)","帧数必须是 17n+5，例如 ":"Frame count must be 17n+5, for example ","模型（Comfy-Org）：":"Models (Comfy-Org):"," 段，填进下面的片段提示词框":" clips, placed in the clip prompt boxes below","先把要转换的文字写进提示词框":"First enter the text you want to convert in the prompt box","至少选择 2 个视频才能合并":"Select at least 2 videos to merge","ComfyUI 用户怎么用":"How to use with ComfyUI","读不到本地 tela 版本":"Could not read the local tela version"," 段的 H3 三段式提示词":" clips' H3 three-part prompt","引擎还在加载权重，等它就绪":"The engine is still loading weights; wait until it is ready","附加信息：本次提交还带有 ":"Additional info: this submission also includes ","配置每个功能的模型和参数":"Configure the model and parameters for each feature","台词保留原文语言，不翻译":"Keep dialogue in its original language; do not translate","· 自动保存、显存设置\n":"· Auto-save, VRAM settings\n","片段太多，最多 12 段":"Too many clips; the maximum is 12","不是支持的视频或音频格式":"Unsupported video or audio format","路径已保存，已重新扫描":"Path saved and rescanned","首帧：自动接上一段尾帧":"First frame: automatically continues from the previous clip's last frame","（引擎不支持中断渲染）":"(The engine does not support interrupting rendering)","需要转成 24 fps":"Needs to be converted to 24 fps","暂不配置（速度会很慢）":"Skip for now (will be very slow)","上传失败 HTTP ":"Upload failed: HTTP ","tela 项目主页：":"tela project page:","ffmpeg 已安装":"ffmpeg installed"," 个连续片段的故事。":" connected clips telling one continuous story."," 段 · 总时长约 ":" clips · total duration about ","先上传第 1 段首帧":"Upload the first frame of clip 1 first"," 超出范围（总帧数 ":" is out of range (total frames ","要用换人，点右边按钮":"To use face swap, click the button on the right","没有选择要超分的文件":"No files selected for upscaling","已经在安装了，请稍等":"Installation is already in progress, please wait","换人 / 换场景：":"Face swap / scene change:","还没安装 tela":"tela is not installed yet","这一段还没有提示词":"This clip has no prompt yet","帧数（17n+5）":"Frame count (17n+5)","[长视频] 完成 ":"[Long video] Completed ","请先安装 tela":"Please install tela first","Tela 工作台":"Tela Workbench","INT8 下载页":"INT8 download page","已存入输入文件夹":"Saved to the input folder"," 个，按顺序处理":" items, processed in order","已提交换人任务：":"Face swap task submitted:","至少放一张目标帧":"Add at least one target frame","没有可用的下载源":"No download source available","在文件夹中查看":"View in folder","一键下载并安装":"Download and install in one click","正在取消安装…":"Cancelling installation…","每段时长（秒）":"Duration per clip (s)","开始生成长视频":"Start generating long video","像素量（MP）":"Megapixels (MP)","在文件夹中显示":"Show in folder","已放弃这次结果":"This result was discarded","在文件夹中打开":"Open in folder","找不到源文件：":"Source file not found:"," 个参考音频（":" reference audio files (","提取尾帧失败：":"Failed to extract the last frame:","没有读到文件":"No file was read","已扩写 · ":"Expanded · ","本片段的任务":"Task for this clip","，已重新扫描":", rescanned","提示词与提交":"Prompt and submit","提交换人任务":"Submit face swap task"," 段生成失败":" generation failed","分块下载失败":"Chunked download failed","播放 · ":"Play · ","项目主页：":"Project page:","手动下载页":"Manual download page"," 张图/帧":" images/frames","当前任务 ":"Current task ","播放长视频":"Play long video","已超分 ×":"Upscaled ×","引导视频 ":"Guide video ","‹ 上一页":"‹ Previous","清空草稿…":"Clear draft…","引擎已停止":"Engine stopped","合并长视频":"Merging long video","音频不存在":"Audio not found","▶ 播放":"▶ Play","视频库：":"Video library:","检查中…":"Checking…","当前功能":"Current feature","重新扫描":"Rescan","已拆分 ":"Split into ","：要用 ":": to use ","正在跑：":"Running:","首尾帧-":"first-last-frame-","提交任务":"Submit task"," 个文件":" files","已压缩：":"Compressed:","检查规格":"Check specs","先选视频":"Select a video first","选择视频":"Choose video","合并所选":"Merge selected","模型文件":"Model file","保存第 ":"Saving ","未知页签":"Unknown tab","已停止":"Stopped","未选择":"Not selected","主模型":"Main model","已保存":"Saved","实际 ":"Actual ","音频 ":"Audio ","模型：":"Model:","排队中":"Queued","已压缩":"Compressed","已放 ":"Added "," 目录":" directory","下载":"Download","引擎":"Engine","端口":"Port","放弃":"Discard"," 帧":" frames","删除":"Delete"," 段":" clips","等待":"Waiting","更换":"Replace","比例":"Aspect ratio","高度":"Height","显存":"VRAM","内存":"RAM","分":"m","秒":"s"," 最左边 English / 中文 切换界面语言；刷新只重新读取数据，不会离开当前页签；清空草稿只清掉页面里填的内容，不会动配置、模型和已生成的文件。":" The English / 中文 button at the far left switches the interface language; Refresh reloads data without leaving the current tab; Clear draft only clears what is filled in the page and never touches configuration, models, or generated files.","· 左侧边栏点「Tela」图标：在主区域打开完整面板。":"· Click the \"Tela\" icon in the left sidebar to open the full panel in the main area.","目前仅接入RelayVSR 2x，后续会接入其他超分模型":"Currently only RelayVSR 2x is integrated; other upscaling models will be added later","模型目录看起来是 ComfyUI 的文件夹":"Model directory looks like a ComfyUI folder","「模型目录」填的是 ComfyUI 的 models 文件夹。\n\n如果要用 ComfyUI 的模型，请把它填到「ComfyUI 模型目录」，并清空「模型目录」；否则 tela 只会识别这个目录 vae 根文件夹里的 VAE，不会识别 ComfyUI 子文件夹里的 VAE，可能会一直提示缺 vae。\n\n你可以让插件自动改填并保存，也可以按当前设置继续保存。":"The \"Model directory\" currently points to ComfyUI's models folder.\n\nIf you want to use ComfyUI's models, enter that path under \"ComfyUI model directory\" and clear \"Model directory\". Otherwise tela only reads VAEs directly inside the model root's vae folder and will not see VAEs in ComfyUI subfolders, so it may keep reporting missing vae.\n\nYou can let the plugin move the path and save, or continue saving with the current settings.","自动改填并保存":"Move it and save","仍然保存":"Save anyway","放到当前模型目录下的 vae 里（默认是 tela 安装文件夹下的 model\\vae；直接放进去，不要放子文件夹）。":"Place them in the vae folder of the active model directory (by default model\\vae under the tela installation folder; put the files directly in it, not in subfolders).","ComfyUI 用户：打开 ComfyUI 的 vae 文件夹，把里面的 minimax_h3_video_vae_*.safetensors 和 minimax_h3_audio_vae_fp32.safetensors 复制到当前模型目录下的 vae 里（默认是 tela 安装文件夹下的 model\\vae）。":"ComfyUI users: open ComfyUI's vae folder and copy minimax_h3_video_vae_*.safetensors and minimax_h3_audio_vae_fp32.safetensors into the vae folder of the active model directory (by default model\\vae under the tela installation folder).","注意：不要设置错了路径——ComfyUI 的 models 文件夹请填到「ComfyUI 模型目录」，「模型目录」留空（只有模型放在别处才填）；VAE 要平铺放在当前模型目录的 vae 里。":"Note: don't use the wrong path field — enter ComfyUI's models folder under \"ComfyUI model directory\" and leave \"Model directory\" empty (fill it only when your models live elsewhere); keep VAE files flat in the vae folder of the active model directory.","3. VAE 需要复制到「模型目录\\vae」里（默认是「安装目录\\model\\vae」），并且平铺不要放子文件夹；超分 VAE 也一样。注意：不要设置错了路径——ComfyUI 的 models 文件夹请填到「ComfyUI 模型目录」，「模型目录」留空。":"3. Copy the VAE files into \"model directory\\vae\" (default: \"install folder\\model\\vae\") and keep them flat, not in subfolders; the same applies to the upscaling VAE. Note: don't use the wrong path field — enter ComfyUI's models folder under \"ComfyUI model directory\" and leave \"Model directory\" empty."}
    const translationCache = new Map()
    let phraseRegex = null
    let phraseKeys = []
    const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const DYNAMIC_RULES = [
      [/^生成第 (\d+) 段$/, (match) => 'Generating clip ' + match[1]],
      [/^保存第 (\d+) 段$/, (match) => 'Saving clip ' + match[1]],
      [/^提取第 (\d+) 段尾帧$/, (match) => 'Extracting the last frame of clip ' + match[1]],
      [/^第 (\d+) 段生成失败$/, (match) => 'Clip ' + match[1] + ' failed to generate'],
      [/^第 (\d+) 段还没有提示词$/, (match) => 'Clip ' + match[1] + ' has no prompt yet'],
      [/^第 (\d+) 段没有提示词$/, (match) => 'Clip ' + match[1] + ' has no prompt'],
      [/^第 (\d+) 段缺少尺寸或帧数$/, (match) => 'Clip ' + match[1] + ' is missing size or frame count'],
      [/^已合并：(.+?)（无损拼接）$/, (match) => 'Merged: ' + match[1] + ' (lossless join)'],
      [/^已合并：(.+?)（参数不一致，已重新编码）$/, (match) => 'Merged: ' + match[1] + ' (re-encoded because parameters differed)'],
      [/^已完成 (\d+) 段$/, (match) => 'Completed ' + match[1] + ' clips'],
      [/^正在上传 (.+)$/, (match) => 'Uploading ' + match[1]],
      [/^正在跑：(.*?)（(\d+) \/ (\d+)）$/, (match) => 'Running: '
        + translateString(match[1], false) + ' (' + match[2] + ' / ' + match[3] + ')'],
      [/^正在跑：(.*)$/, (match) => 'Running: ' + translateString(match[1], false)],
      [/^第 (\d+) \/ (\d+) 页 · 共 (\d+) 条$/, (match) => 'Page ' + match[1] + ' / ' + match[2] + ' · ' + match[3] + ' items'],
      [/^本页选中 (\d+) 条$/, (match) => match[1] + ' selected on this page'],
      [/^删除 (\d+) 条成片？$/, (match) => 'Delete ' + match[1] + ' clips?'],
      [/^删除 (\d+) 条$/, (match) => 'Delete ' + match[1]],
      [/^已拆分 (\d+) 段，填进下面的片段提示词框$/, (match) => 'Split into ' + match[1] + ' clips and filled into the clip prompt boxes below'],
    ]
    const protectText = (text) => {
      const saved = []
      const masked = text.replace(
        /(?:[A-Za-z]:[\\/]|\\\\)[^\s，。；;：:（）()"'<>|]*|(?:[\w\u4e00-\u9fff][\w\u4e00-\u9fff ._()[\]-]*)\.(?:mp4|mov|mkv|avi|webm|m4v|wmv|flv|ts|png|jpe?g|webp|wav|mp3|flac|ogg|m4a|safetensors|json|log)/gi,
        (match) => {
          saved.push(match)
          return '\u0000' + (saved.length - 1) + '\u0000'
        },
      )
      return { masked, saved }
    }
    const restoreText = (text, saved) => text.replace(/\u0000(\d+)\u0000/g,
      (match, index) => saved[Number(index)] ?? match)
    function buildPhraseRegex() {
      if (phraseRegex) return phraseRegex
      phraseKeys = Object.keys(EN_DICT)
        .filter((key) => key.length >= 2)
        .sort((a, b) => b.length - a.length)
      phraseRegex = phraseKeys.length
        ? new RegExp(phraseKeys.map(escapeRegex).join('|'), 'g')
        : /(?!)/g
      return phraseRegex
    }
    function translateString(input, exactOnly) {
      if (uiLang !== 'en' || typeof input !== 'string') return input
      if (!/[\u4e00-\u9fff]/.test(input)) return input
      const cacheKey = (exactOnly ? 'e:' : 'l:') + input
      const cached = translationCache.get(cacheKey)
      if (cached !== undefined) return cached
      let result = EN_DICT[input]
      if (result === undefined && !exactOnly) {
        for (const [pattern, replace] of DYNAMIC_RULES) {
          const matched = pattern.exec(input)
          if (matched) {
            result = replace(matched)
            break
          }
        }
      }
      if (result === undefined && !exactOnly) {
        const regex = buildPhraseRegex()
        if (phraseKeys.length) {
          const { masked, saved } = protectText(input)
          result = restoreText(masked.replace(regex, (match) => (EN_DICT[match] ?? match)), saved)
        }
      }
      if (result === undefined) result = input
      translationCache.set(cacheKey, result)
      return result
    }
    function translateChild(child, exactOnly) {
      if (typeof child === 'string') return translateString(child, exactOnly)
      if (Array.isArray(child)) return child.map((item) => translateChild(item, exactOnly))
      return child
    }
    const h = (type, props, ...children) => {
      let nextProps = props
      if (uiLang === 'en' && props && typeof props === 'object') {
        for (const key of ['placeholder', 'title', 'aria-label']) {
          const value = props[key]
          if (typeof value === 'string' && /[\u4e00-\u9fff]/.test(value)) {
            const translated = translateString(value, false)
            if (translated !== value) {
              if (nextProps === props) nextProps = Object.assign({}, props)
              nextProps[key] = translated
            }
          }
        }
      }
      if (uiLang !== 'en') return rawH(type, nextProps, ...children)
      const exactOnly = type === 'pre'
      return rawH(type, nextProps, ...children.map((child) => translateChild(child, exactOnly)))
    }

    const PANEL_ID = 'dsh-tela-workbench'
    const API = '/api/tela-workbench'
    const DRAFT_KEY = 'tela-workbench.draft.v1'
const REMAKE_KEY = 'tela-workbench.remake.v1'
const readRemakeDraft = () => {
  try { return JSON.parse(window.localStorage.getItem(REMAKE_KEY)) || {} } catch { return {} }
}
const SCENE_KEY = 'tela-workbench.scene.v1'
const LONG_KEY = 'tela-workbench.long.v1'
const readSceneDraft = () => {
  try { return JSON.parse(window.localStorage.getItem(SCENE_KEY)) || {} } catch { return {} }
}
    const TAB_KEY = 'tela-workbench.tab.v1'
    const WORKBENCH_TAB_ID = 'dsh-tela-workbench/workbench'
    const WORKBENCH_KIND = 'tela-workbench'
    let clientCtx = null

    const c = {
      base: 'var(--dsw-alias-bg-base)',
      layer1: 'var(--dsw-alias-bg-layer-1)',
      layer2: 'var(--dsw-alias-bg-layer-2)',
      border: 'var(--dsw-alias-border-l1)',
      borderStrong: 'var(--dsw-alias-border-l2)',
      brand: 'var(--dsw-alias-brand-primary)',
      text: 'var(--dsw-alias-label-primary)',
      text2: 'var(--dsw-alias-label-secondary)',
      error: 'var(--dsw-alias-state-error-primary)',
      ok: 'var(--dsw-alias-state-success-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      idle: 'var(--dsw-alias-state-idle-primary)',
    }

    const mono = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
    const BOX = 180
    const isVideoPath = (value) => /\.(mp4|mov|webm)$/i.test(String(value || ''))
    const pathName = (value) => String(value || '').split(/[\\/]/).pop()
    const shortStamp = () => {
      const d = new Date()
      const pad = (n) => String(n).padStart(2, '0')
      return pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes())
    }
    const defaultNamePrefix = (kind) => {
      const en = uiLang === 'en'
      if (kind === 'fl') return en ? 'first-last-frame-' : '首尾帧-'
      if (kind === 'ref') return en ? 'reference-' : '参考图-'
      if (kind === 'remake') return en ? 'person-swap-' : '换人-'
      if (kind === 'scene') return en ? 'scene-change-' : '换场景-'
      if (kind === 'long') return en ? 'long-video-' : '长视频-'
      if (kind === 'lastFrame') return en ? 'last-frame-' : '尾帧-'
      return ''
    }

    // Depth + hover feedback need real CSS (:hover, transitions, keyframes), which
    // inline styles cannot express. One idempotent stylesheet, theme-aware via the
    // same --dsw-alias variables the rest of the panel uses.
    const STYLE_ID = 'tela-workbench-style'
    function ensureStyles() {
      if (typeof document === 'undefined') return
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = [
        '.tw-card{background:var(--dsw-alias-bg-layer-1);border-radius:14px;border:1px solid rgba(0,0,0,.06);',
        'box-shadow:0 1px 2px rgba(0,0,0,.14),0 14px 32px -22px rgba(0,0,0,.55);',
        'transition:box-shadow .18s ease,transform .18s ease,border-color .18s ease}',
        // Outer surfaces carry depth only: no hover reaction, so they never read
        // like a button and never steal attention from the controls inside.
        '.tw-lift:hover{transform:translateY(-1px)}',
        '.tw-inset{background:var(--dsw-alias-bg-layer-2);border-radius:12px;',
        'box-shadow:inset 0 1px 0 rgba(255,255,255,.05),inset 0 -1px 0 rgba(0,0,0,.08)}',
        '.tw-btn{transition:border-color .15s ease,filter .15s ease,transform .08s ease}',
        '.tw-btn:hover:not(:disabled){filter:brightness(1.06)}',
        '.tw-btn:active:not(:disabled){transform:translateY(1px);filter:brightness(.97)}',
        // A thin pale outline was the real problem; hover then brightens that
        // outline the same quiet way the cards do, instead of flashing.
        '.tw-ghost{background:var(--dsw-alias-bg-layer-2);border:1px solid color-mix(in srgb,currentColor 55%,transparent)!important;',
        'box-shadow:0 1px 2px rgba(0,0,0,.08)}',
        '.tw-ghost:hover:not(:disabled){border-color:color-mix(in srgb,currentColor 80%,transparent)!important}',
        '.tw-tab{transition:background-color .15s ease,color .15s ease}',
        // Inside the header card now, so it carries no surface of its own.
        '.tw-tabs{padding:0}',
        '.tw-tab:hover{background:var(--dsw-alias-bg-layer-2)}',
        // The active tab is a raised pill, so the bar reads as a container rather
        // than a groove with a line under it.
        '.tw-tab-on{background:var(--dsw-alias-bg-layer-2)!important;',
        'box-shadow:0 1px 2px rgba(0,0,0,.16),inset 0 1px 0 rgba(255,255,255,.06)}',
        '.tw-row{transition:background-color .14s ease}',
        '.tw-row:hover{background:var(--dsw-alias-bg-layer-2)}',
        '.tw-slot{transition:transform .16s ease,box-shadow .16s ease,filter .16s ease}',
        '.tw-slot:hover{filter:brightness(1.08)}',
        '.tw-add{transition:filter .16s ease,transform .16s ease,box-shadow .16s ease}',
        '.tw-add:hover{filter:brightness(1.07);transform:translateY(-1px);box-shadow:0 12px 28px -16px rgba(0,0,0,.6)}',
        '.tw-strip{background:var(--dsw-alias-bg-layer-1);border-radius:10px}',
        // Form controls get their own contrast rules: the alias borders are very
        // light in the light theme, which made every input and select invisible.
        '.tw-panel input:not([type=checkbox]):not([type=file]),',
        '.tw-panel select,.tw-panel textarea{',
        'border:1px solid color-mix(in srgb,currentColor 42%,transparent)!important;',
        'background:var(--dsw-alias-bg-base)!important;',
        'box-shadow:inset 0 1px 2px rgba(0,0,0,.06);',
        'transition:border-color .15s ease,box-shadow .15s ease}',
        '.tw-panel input:not([type=checkbox]):not([type=file]):hover,',
        '.tw-panel select:hover,.tw-panel textarea:hover{',
        'border-color:color-mix(in srgb,currentColor 60%,transparent)!important}',
        '.tw-panel input:not([type=checkbox]):not([type=file]):focus,',
        '.tw-panel select:focus,.tw-panel textarea:focus{',
        'border-color:color-mix(in srgb,currentColor 80%,transparent)!important;',
        'box-shadow:0 0 0 3px color-mix(in srgb,currentColor 14%,transparent)!important}',
        // Proper dropdown: no native arrow, same 36px height as a button, chevron.
        '.tw-panel select.tw-select{appearance:none;-webkit-appearance:none;height:36px;',
        'line-height:34px;padding:0 30px 0 12px!important;box-sizing:border-box;cursor:pointer;width:100%;min-width:0;',
        'background-image:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'12\' viewBox=\'0 0 12 12\'%3E%3Cpath d=\'M2.5 4.5 6 8l3.5-3.5\' fill=\'none\' stroke=\'%238a8f98\' stroke-width=\'1.6\' stroke-linecap=\'round\' stroke-linejoin=\'round\'/%3E%3C/svg%3E")!important;',
        'background-repeat:no-repeat!important;background-position:right 10px center!important;',
        'background-size:12px!important}',
        // Dialogs: the default 42%-alpha border is invisible on light themes, so
        // form fields inside a .tw-form card get a solid outline and a contrasting
        // surface.
        '.tw-panel .tw-form input:not([type=checkbox]):not([type=file]),',
        '.tw-panel .tw-form select,.tw-panel .tw-form textarea{',
        'border:1px solid color-mix(in srgb,currentColor 68%,transparent)!important;',
        'background:var(--dsw-alias-bg-base)!important;border-radius:9px!important;',
        'box-shadow:inset 0 1px 2px rgba(0,0,0,.08)}',
        '.tw-panel .tw-form input:focus,.tw-panel .tw-form select:focus{',
        'border-color:color-mix(in srgb,currentColor 90%,transparent)!important;',
        'box-shadow:0 0 0 3px color-mix(in srgb,currentColor 18%,transparent)!important}',
        '.tw-panel .tw-form>*{min-width:0;box-sizing:border-box}',
        '.tw-panel .tw-form label{min-width:0}',
        '.tw-panel .tw-form select{max-width:100%}',
        // Indeterminate stripe: tela gives no percentage when stderr is a pipe.
        '.tw-indet{position:relative;overflow:hidden;background:var(--dsw-alias-bg-layer-2);border-radius:999px}',
        '.tw-indet::after{content:"";position:absolute;top:0;bottom:0;width:38%;border-radius:999px;',
        'background:linear-gradient(90deg,transparent,rgba(140,170,255,.85),transparent);',
        'animation:tw-slide 1.3s linear infinite}',
        '@keyframes tw-slide{0%{transform:translateX(-110%)}100%{transform:translateX(320%)}}',
        // Tinted controls: inner buttons were reading as flat grey next to the
        // elevated cards, so they get a colour wash keyed to their accent.
        '.tw-soft{background:var(--dsw-alias-bg-layer-2);',
        'border:1px solid color-mix(in srgb,currentColor 50%,transparent)!important;',
        'box-shadow:0 1px 2px rgba(0,0,0,.08)}',
        '.tw-soft:hover:not(:disabled){border-color:color-mix(in srgb,currentColor 75%,transparent)!important}',
        '.tw-badge{background:color-mix(in srgb,var(--tw-accent,var(--dsw-alias-brand-primary)) 18%,transparent);',
        'border:1px solid color-mix(in srgb,var(--tw-accent,var(--dsw-alias-brand-primary)) 40%,transparent);',
        'color:var(--tw-accent,var(--dsw-alias-brand-primary))}',
        '.tw-dot{position:relative}',
        '.tw-dot::after{content:"";position:absolute;inset:-3px;border-radius:999px;border:1px solid currentColor;opacity:0;',
        'animation:tw-breathe 2.6s ease-in-out infinite}',
        '@keyframes tw-breathe{0%,100%{opacity:0;transform:scale(.9)}50%{opacity:.45;transform:scale(1.15)}}',
      ].join('')
      // Hot reload keeps the old <style> around; refresh it in place instead of
      // bailing out, otherwise CSS edits never reach a live page.
      const previous = document.getElementById(STYLE_ID)
      if (previous) {
        previous.textContent = style.textContent
        return
      }
      document.head.appendChild(style)
    }
    let shotCounter = 0
    // Stable across reloads: the id is persisted with the draft and sent to the
    // Host, so a clip keeps its task list after a refresh.
    const freshShotId = () => 's' + (++shotCounter) + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
    const newShot = () => ({
      id: freshShotId(), name: '', first: '', last: '', prompt: '', seconds: 15, seed: '-1',
      ratio: '9:16', mp: 1, audio: 'generate', manual: false, sizeText: '', framesText: '',
      ref1: '', ref2: '', ref3: '', ref4: '', ref5: '', ref6: '', ref7: '', ref8: '', ref9: '',
      audio1: '', audio2: '', audio3: '', audio4: '',
    })
    // A restored draft keeps its contents but never its ids: those must stay unique
    // against the shots added after the reload.
    const reviveShot = (shot) => Object.assign(
      {
        ref1: '', ref2: '', ref3: '', ref4: '', ref5: '', ref6: '', ref7: '', ref8: '', ref9: '',
        audio1: '', audio2: '', audio3: '', audio4: '',
      },
      shot,
      { id: shot && shot.id ? shot.id : freshShotId() },
    )
    // Long video has its own segment list; it no longer borrows the 首尾帧 queue.
    const newLongSegment = (seconds) => ({
      id: freshShotId(), prompt: '', seconds: seconds === undefined ? 5 : seconds,
    })
    const freshLongForm = () => ({
      name: '', idea: '', master: '', first: '', ratio: '9:16', mp: 1, audio: 'generate',
      segments: [newLongSegment(5), newLongSegment(5)],
    })
    // Split "片段1：... 片段2：..." (also tolerates 片段 1 / 第1段 / markdown
    // headings and bold labels) into individual H3 prompts.
    const parseLongSegments = (input) => {
      const text = String(input || '').replace(/\r\n/g, '\n').replace(/^```[^\n]*$/gm, '')
      const marker = /(?:^|\n)[ \t]*(?:#{1,6}[ \t]*)?(?:\*\*)?[ \t]*(?:片段|第)[ \t]*([0-9]+|[一二三四五六七八九十]+)?[ \t]*(?:段)?[ \t]*(?:\*\*)?[ \t]*(?:[：:]|、|\.|—|-)?[ \t]*(?:\*\*)?[ \t]*/g
      const found = []
      let match
      while ((match = marker.exec(text)) !== null) {
        const label = String(match[1] || '')
        // Only numeric or short Chinese ordinal labels; a story line starting
        // with 第... would be too long to look like a label.
        if (!/^([0-9]+|[一二三四五六七八九十]+)$/.test(label)) continue
        found.push({ start: match.index, end: marker.lastIndex, index: match.index })
      }
      const parts = []
      for (let i = 0; i < found.length; i += 1) {
        const bodyStart = found[i].end
        const bodyEnd = i + 1 < found.length ? found[i + 1].index : text.length
        const body = text.slice(bodyStart, bodyEnd)
          .replace(/^\s*(?:```[^\n]*)?\s*/, '')
          .replace(/\s*```\s*$/, '')
          .trim()
        if (body) parts.push(body)
      }
      return parts
    }
    const FPS = 24
    const RATIOS = [['9:16', [9, 16]], ['16:9', [16, 9]], ['1:1', [1, 1]], ['4:3', [4, 3]], ['3:4', [3, 4]], ['21:9', [21, 9]], ['3:2', [3, 2]], ['2:3', [2, 3]]]
    const RATIO_MAP = Object.fromEntries(RATIOS)

    // Verbatim port of ComfyUI's own ResolutionSelector
    // (comfy_extras/nodes_resolution.py). Two details that matter:
    //   - the area unit is 1024*1024, not 1e6
    //   - each axis is snapped to its own multiple; tela needs 32, ComfyUI's
    //     default is 8, which is why the same "0.92 MP" gives 736x1312 here.
    function solveSize(parts, megapixels) {
      const wr = parts[0]
      const hr = parts[1]
      const mp = Math.max(0.1, Math.min(16, Number(megapixels) || 1))
      const scale = Math.sqrt((mp * 1024 * 1024) / (wr * hr))
      const w = Math.max(32, Math.round((wr * scale) / 32) * 32)
      const h = Math.max(32, Math.round((hr * scale) / 32) * 32)
      return { w, h }
    }

    // Frame count must satisfy 17n+5; seconds is what a human actually thinks in.
    function framesForSeconds(seconds) {
      const target = Math.max(5, Math.round((Number(seconds) || 15) * FPS))
      const n = Math.max(0, Math.round((target - 5) / 17))
      return 17 * n + 5
    }

    function normalizeSize(text) {
      const raw = String(text || '').replace(/[×✕✖＊*]/g, 'x').replace(/\s+/g, '')
      return /^\d+x\d+$/i.test(raw) ? raw.toLowerCase() : ''
    }

    function Icon(owner) {
      const size = (owner && owner.size) || 18
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': true,
        style: { display: 'block', color: 'currentColor' },
      },
      h('rect', { x: 2.5, y: 5, width: 19, height: 14, rx: 2.5, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 }),
      h('path', { d: 'M10 9.2 L15 12 L10 14.8 Z', fill: 'currentColor' }),
      h('path', { d: 'M2.5 9 H21.5 M2.5 15 H21.5', stroke: 'currentColor', strokeWidth: 1.1, opacity: 0.55 }))
    }

    async function call(method, url, body) {
      const res = await fetch(API + url, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(payload.error || ('HTTP ' + res.status))
      return payload
    }

    // Upload with progress: `fetch` cannot report upload bytes, so videos (which
    // can be hundreds of MB) use XHR and drive a progress bar.
    function uploadWithProgress(file, onProgress) {
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open('POST', API + '/upload?name=' + encodeURIComponent(file.name))
        if (xhr.upload) {
          xhr.upload.onprogress = (event) => {
            if (!event.lengthComputable || !onProgress) return
            onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)))
          }
        }
        xhr.onload = () => {
          let payload = {}
          try { payload = JSON.parse(xhr.responseText || '{}') } catch { payload = {} }
          if (xhr.status >= 200 && xhr.status < 300) resolve(payload)
          else reject(new Error(payload.error || ('上传失败 HTTP ' + xhr.status)))
        }
        xhr.onerror = () => reject(new Error('上传失败：网络错误'))
        xhr.ontimeout = () => reject(new Error('上传超时'))
        xhr.send(file)
      })
    }

    const chip = (label, tone) => h('span', {
      style: {
        display: 'inline-flex', alignItems: 'center', gap: 6, padding: '2px 9px',
        borderRadius: 999, fontSize: 12, lineHeight: '18px',
        border: '1px solid ' + c.border, color: tone || c.text2, background: c.layer2,
      },
    }, h('span', { style: { width: 6, height: 6, borderRadius: 999, background: tone || c.idle } }), label)

    const button = (label, onClick, opts) => h('button', {
      type: 'button',
      className: 'tw-btn',
      onClick,
      disabled: opts && opts.disabled,
      style: {
        padding: '6px 14px', borderRadius: 8, fontSize: 13, cursor: (opts && opts.disabled) ? 'default' : 'pointer',
        border: '1px solid ' + ((opts && opts.primary) ? 'transparent' : c.borderStrong),
        background: (opts && opts.primary) ? c.brand : c.layer2,
        color: (opts && opts.primary) ? 'var(--dsw-alias-bg-base)' : c.text,
        opacity: (opts && opts.disabled) ? 0.5 : 1,
        boxSizing: 'border-box',
        ...((opts && opts.style) || {}),
      },
    }, label)

    const field = (label, input) => h('label', {
      style: { display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: c.text2, minWidth: 0, wordBreak: 'break-word' },
    }, label, input)

    const input = (props) => h('input', Object.assign({
      style: {
        padding: '7px 10px', borderRadius: 8, fontSize: 13, color: c.text,
        background: c.layer2, border: '1px solid ' + c.borderStrong, outline: 'none', width: '100%',
        boxSizing: 'border-box',
      },
    }, props))

    // A number field that lets people clear and retype freely; the value is
    // clamped and applied only on blur / Enter, so typing "5" after "2" does
    // not jump to 12 mid-keystroke.
    function NumberBox({ value, min, max, step, onCommit, placeholder, title, style }) {
      const shown = value === undefined || value === null ? '' : String(value)
      const [text, setText] = React.useState(shown)
      const [focused, setFocused] = React.useState(false)
      React.useEffect(() => {
        if (!focused) setText(shown)
      }, [shown, focused])
      const commit = () => {
        const raw = String(text).trim()
        if (raw === '') { setText(shown); return }
        let number = Number(raw)
        if (!Number.isFinite(number)) { setText(shown); return }
        number = Math.max(min, Math.min(max, number))
        if (step === 1 || Number(step) === 1) number = Math.round(number)
        setText(String(number))
        onCommit(number)
      }
      return input({
        type: 'number', value: text, min, max, step, placeholder, title,
        onChange: (event) => setText(event.target.value),
        onFocus: () => setFocused(true),
        onBlur: () => { setFocused(false); commit() },
        onKeyDown: (event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
            event.currentTarget.blur()
          }
        },
        style,
      })
    }

    function bar(progress, tone) {
      return h('div', {
        style: { height: 5, borderRadius: 999, background: c.layer2, overflow: 'hidden' },
      }, h('div', {
        style: {
          width: Math.max(0, Math.min(100, progress || 0)) + '%', height: '100%',
          background: 'linear-gradient(90deg, ' + (tone || c.brand) + ', color-mix(in srgb, ' + (tone || c.brand) + ' 55%, #ffffff))',
          transition: 'width 300ms linear',
        },
      }))
    }
    // ComfyUI's LoadImage shape: one square, a plus when empty, the picture when
    // filled. The path is never shown; the file lives in the input folder.
    function ImageBox({ file, active, onFile, onOpen, onMeta, onClear, accept }) {
      const [broken, setBroken] = React.useState(false)
      const [over, setOver] = React.useState(false)
      const [hovered, setHovered] = React.useState(false)
      React.useEffect(() => { setBroken(false) }, [file])
      const showImage = Boolean(file) && !broken

      return h('div', {
        className: 'tw-slot',
        onDragOver: (event) => { event.preventDefault(); setOver(true) },
        onDragLeave: () => setOver(false),
        onMouseEnter: () => setHovered(true),
        onMouseLeave: () => setHovered(false),
        onDrop: (event) => {
          event.preventDefault()
          event.stopPropagation()
          setOver(false)
          const dropped = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
          if (dropped) onFile(dropped)
        },
        style: {
          position: 'relative', width: BOX, height: BOX, flex: '0 0 auto',
          borderRadius: 12, overflow: 'hidden', background: over ? c.layer1 : c.layer2,
          border: '1px ' + (showImage ? 'solid' : 'dashed') + ' '
            + (over || active ? c.brand : c.borderStrong),
          boxShadow: active ? 'inset 0 0 0 1px ' + c.brand : 'none',
        },
      },
      showImage
        ? h('img', {
            src: API + '/image?path=' + encodeURIComponent(file),
            alt: '', draggable: false,
            onError: () => setBroken(true),
            onLoad: (event) => { if (onMeta) onMeta(event.target.naturalWidth, event.target.naturalHeight) },
            style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
          })
        : h('div', {
            // No click here on purpose: picking a file is the button's job, so this
            // square stays a drop target and a preview.
            style: {
              width: '100%', height: '100%', padding: 8, boxSizing: 'border-box',
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
              gap: 4, color: c.text2, textAlign: 'center',
            },
          },
          h('div', { style: { fontSize: 34, lineHeight: 1, fontWeight: 200 } }, '+'),
          h('div', { style: { fontSize: 11, lineHeight: 1.5 } }, '拖入或粘贴',
            h('br'),
            '图片到这里')),
      broken ? h('div', {
        style: {
          position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 11, color: c.error, background: c.layer2, padding: 8, textAlign: 'center',
        },
      }, '路径读不到') : null,
      showImage && hovered ? h('button', {
        type: 'button', title: '放大查看',
        onClick: onOpen,
        style: {
          position: 'absolute', inset: 0, padding: 0, border: 'none', cursor: 'zoom-in',
          background: 'rgba(0,0,0,0.38)', color: '#fff',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        },
      }, h('svg', {
        viewBox: '0 0 24 24', width: 36, height: 36, 'aria-hidden': true,
        fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round',
      },
      h('circle', { cx: 10.5, cy: 10.5, r: 6.5 }),
      h('path', { d: 'M15.6 15.6 L21 21' }),
      h('path', { d: 'M8 10.5 H13 M10.5 8 V13' }))) : null,
      showImage ? h('button', {
        type: 'button', title: '清除',
        onClick: (event) => { event.stopPropagation(); onClear() },
        style: {
          position: 'absolute', top: 5, right: 5, width: 20, height: 20, padding: 0,
          borderRadius: 999, border: 'none', background: 'rgba(0,0,0,0.55)', color: '#fff',
          fontSize: 13, lineHeight: '20px', cursor: 'pointer',
        },
      }, '×') : null,
      )
    }

    // One keyframe slot: caption, the square, and its own "choose file" control,
    // so selecting a paste target never has to open the file dialog.
    // A reference slot can hold a clip as well as a still, so it needs its own
    // tile instead of an <img> that would just fail to load.
    function VideoSlot({ label, file, onPlay, onClear }) {
      return h('div', { style: { display: 'grid', gap: 6, width: BOX } },
        h('div', { style: { fontSize: 11.5, color: c.text2 } }, label),
        h('div', {
          style: {
            width: BOX, height: BOX, borderRadius: 10, background: c.layer2,
            border: '1px solid ' + c.borderStrong, display: 'grid', placeItems: 'center',
            gap: 8, padding: 12, boxSizing: 'border-box', alignContent: 'center',
          },
        },
        h('button', {
          type: 'button', onClick: onPlay,
          style: {
            padding: '6px 16px', borderRadius: 999, fontSize: 12, cursor: 'pointer',
            border: '1px solid ' + c.borderStrong, background: c.layer1, color: c.text,
          },
        }, '▶ 播放'),
        h('span', {
          title: file,
          style: {
            fontSize: 11, color: c.text2, fontFamily: mono, maxWidth: BOX - 24,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          },
        }, String(file).split(/[\\/]/).pop()),
        h('button', {
          type: 'button', onClick: onClear,
          style: {
            padding: '3px 10px', borderRadius: 999, fontSize: 11, cursor: 'pointer',
            border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
          },
        }, '移除')))
    }

    // Completed results open the same floating player as the keyframe queue:
    // one control bar everywhere, seekable, with a download link.
    function PlayBox({ name, url, saved, path, onOpen }) {
      return h('div', {
        style: {
          display: 'grid', placeItems: 'center', gap: 10, padding: 24, minHeight: 160,
          borderRadius: 10, background: c.layer2, border: '1px solid ' + c.borderStrong,
        },
      },
      h('button', {
        type: 'button', onClick: () => onOpen({ name, url, saved, path }),
        style: {
          padding: '7px 20px', borderRadius: 999, fontSize: 13, cursor: 'pointer',
          border: '1px solid transparent', background: c.brand, color: 'var(--dsw-alias-bg-base)', fontWeight: 600,
        },
      }, '▶ 播放'),
      h('span', {
        title: name,
        style: {
          fontSize: 11, color: c.text2, fontFamily: mono, maxWidth: '100%',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        },
      }, name))
    }

    // The one player used by every page: native seeking is replaced by an
    // explicit timeline so dragging always works, plus audio and folder access.
    function VideoModal({ playing, onClose, onReveal }) {
      const toneButton = {
        padding: '4px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
        border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
      }
      return h('div', {
        style: {
          position: 'fixed', top: 92, left: '50%', transform: 'translateX(-50%)', zIndex: 9000,
          width: 'min(760px, 86vw)', background: c.layer1, border: '1px solid ' + c.borderStrong,
          borderRadius: 12, boxShadow: '0 20px 60px rgba(0,0,0,0.30)', padding: 12,
        },
      },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
        h('div', {
          style: {
            fontSize: 13, fontWeight: 600, color: c.text, minWidth: 0,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          },
        }, '播放 · ' + playing.name),
        h('div', { style: { flex: 1 } }),
        playing.path && onReveal ? h('button', {
          type: 'button', onClick: () => onReveal(playing.path), style: toneButton,
        }, '在文件夹中查看') : null,
        playing.saved ? h('a', {
          href: playing.url, download: playing.name,
          style: { fontSize: 12, color: c.brand, whiteSpace: 'nowrap' },
        }, '下载') : h('span', { style: { fontSize: 11.5, color: c.text2 } }, '临时预览（未保存）'),
        h('button', { type: 'button', onClick: onClose, style: toneButton }, '关闭')),
      playing.audio
        ? h('audio', {
            key: playing.url, src: playing.url, controls: true, autoPlay: true, preload: 'metadata',
            style: { width: '100%', marginTop: 10, display: 'block' },
          })
        : h('video', {
            key: playing.url, src: playing.url, controls: true, autoPlay: true, preload: 'metadata',
            style: {
              width: '100%', marginTop: 10, borderRadius: 8, background: '#000',
              display: 'block', maxHeight: '52vh',
            },
          }))
    }
    function ImageSlot({ label, file, dims, active, onSelect, onFile, onOpen, onMeta, onClear, accept }) {
      const inputRef = React.useRef(null)
      const pick = (event) => {
        event.stopPropagation()
        onSelect()
        if (inputRef.current) inputRef.current.click()
      }
      return h('div', {
        // Focusable so Ctrl+V lands here instead of the chat composer, and the
        // click itself is the selection gesture.
        tabIndex: 0,
        onClick: (event) => { event.currentTarget.focus(); onSelect() },
        onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(event); } },
        style: {
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
          width: BOX, fontSize: 12, outline: 'none', cursor: 'default',
          color: active ? c.brand : c.text2,
        },
      },
        h('div', {
          style: {
            display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: '0 6px',
            flexWrap: 'wrap', textAlign: 'center', lineHeight: 1.5,
          },
        },
          label,
          dims ? h('span', { style: { fontSize: 11, opacity: 0.8 } }, dims) : null),
        h(ImageBox, { file, active, onFile, onOpen, onMeta, onClear, accept }),
        h('div', { style: { display: 'flex', gap: 6, marginTop: 2, flexWrap: 'wrap', justifyContent: 'center' } },
          h('button', {
            type: 'button', onClick: pick,
            style: {
              padding: '5px 14px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
              border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
              whiteSpace: 'nowrap',
            },
          }, file ? '更换素材' : (accept && accept.includes('video') ? '上传图片/视频' : '上传图片')),
        ),
        h('input', {
          ref: inputRef, type: 'file',
          accept: accept || 'image/png,image/jpeg,image/webp',
          style: { display: 'none' },
          onChange: (event) => {
            const picked = event.target.files && event.target.files[0]
            event.target.value = ''
            if (picked) onFile(picked)
          },
        }),
      )
    }

    function ConfirmDialog({ title, detail, confirmLabel, onConfirm, onCancel, extraLabel, onExtra }) {
      React.useEffect(() => {
        const onKey = (event) => { if (event.key === 'Escape') onCancel() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [onCancel])
      return h('div', {
        onClick: onCancel,
        style: {
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 10000,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, cursor: 'default',
        },
      },
      h('div', {
        onClick: (event) => event.stopPropagation(),
        style: {
          width: 'min(460px, 92vw)', background: c.layer1, border: '1px solid ' + c.borderStrong,
          borderRadius: 12, boxShadow: '0 24px 70px rgba(0,0,0,0.35)', padding: 18, display: 'grid', gap: 12,
        },
      },
      h('div', { style: { fontSize: 14, fontWeight: 600, color: c.text } }, title),
      detail ? h('div', { style: { fontSize: 12, color: c.text2, lineHeight: 1.7, whiteSpace: 'pre-wrap' } }, detail) : null,
      h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 } },
        h('button', {
          type: 'button', onClick: onCancel,
          style: {
            padding: '7px 16px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
            border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
          },
        }, '取消'),
        h('button', {
          type: 'button', onClick: onConfirm,
          style: {
            padding: '7px 16px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
            border: '1px solid ' + (extraLabel ? c.borderStrong : 'transparent'),
            background: extraLabel ? c.layer2 : c.error, color: extraLabel ? c.text : 'var(--dsw-alias-bg-base)',
          },
      }, confirmLabel),
        extraLabel ? h('button', {
          type: 'button', onClick: onExtra,
          style: {
            padding: '7px 16px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
            border: '1px solid transparent', background: c.brand, color: 'var(--dsw-alias-bg-base)',
          },
        }, extraLabel) : null)))
    }

    function MergeDialog({ paths, onMove, onRemove, onConfirm, onCancel }) {
      React.useEffect(() => {
        const onKey = (event) => { if (event.key === 'Escape') onCancel() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [onCancel])
      const tone = {
        padding: '4px 9px', borderRadius: 7, fontSize: 11.5, cursor: 'pointer',
        border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
      }
      return h('div', {
        onClick: onCancel,
        style: {
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 10000,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, cursor: 'default',
        },
      },
      h('div', {
        onClick: (event) => event.stopPropagation(),
        style: {
          width: 'min(540px, 92vw)', background: c.layer1, border: '1px solid ' + c.borderStrong,
          borderRadius: 12, boxShadow: '0 24px 70px rgba(0,0,0,0.35)', padding: 18, display: 'grid', gap: 12,
        },
      },
      h('div', { style: { fontSize: 14, fontWeight: 600, color: c.text } }, '合并视频（按顺序）'),
      h('div', { style: { fontSize: 12, color: c.text2, lineHeight: 1.7 } },
        '按下面的顺序拼接。分辨率/编码一致时无损拼接；不一致会自动重新编码，时间会更久。'),
      h('div', { style: { display: 'grid', gap: 6, maxHeight: '46vh', overflow: 'auto' } },
        paths.map((file, index) => h('div', {
          key: file + '-' + index,
          style: {
            display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', borderRadius: 8,
            border: '1px solid ' + c.border, background: c.layer2, fontSize: 12, color: c.text,
          },
        },
        h('span', { style: { width: 22, fontFamily: mono, color: c.text2 } }, String(index + 1)),
        h('span', {
          title: file,
          style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        }, String(file).split(/[\\/]/).pop()),
        h('button', {
          type: 'button', disabled: index === 0, onClick: () => onMove(index, -1),
          style: Object.assign({}, tone, { opacity: index === 0 ? 0.4 : 1, cursor: index === 0 ? 'default' : 'pointer' }),
        }, '上移'),
        h('button', {
          type: 'button', disabled: index === paths.length - 1, onClick: () => onMove(index, 1),
          style: Object.assign({}, tone, {
            opacity: index === paths.length - 1 ? 0.4 : 1,
            cursor: index === paths.length - 1 ? 'default' : 'pointer',
          }),
        }, '下移'),
        h('button', { type: 'button', onClick: () => onRemove(index), style: tone }, '移除')))),
      h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 } },
        h('button', {
          type: 'button', onClick: onCancel,
          style: {
            padding: '7px 16px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
            border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
          },
        }, '取消'),
        h('button', {
          type: 'button', onClick: onConfirm, disabled: paths.length < 2,
          style: {
            padding: '7px 16px', borderRadius: 8, fontSize: 13,
            cursor: paths.length < 2 ? 'default' : 'pointer', opacity: paths.length < 2 ? 0.45 : 1,
            border: '1px solid transparent', background: c.brand, color: 'var(--dsw-alias-bg-base)',
          },
        }, '开始合并'))))
    }

    function DocModal({ title, onClose, children }) {
      React.useEffect(() => {
        const onKey = (event) => { if (event.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [onClose])
      return h('div', {
        onClick: onClose,
        style: {
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 10000,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, cursor: 'default',
        },
      },
      h('section', {
        onClick: (event) => event.stopPropagation(),
        style: {
          width: 'min(760px, 94vw)', maxHeight: '86vh', overflow: 'auto',
          background: c.layer1, border: '1px solid ' + c.borderStrong, borderRadius: 12,
          boxShadow: '0 24px 70px rgba(0,0,0,0.35)', padding: 20, display: 'grid', gap: 10,
        },
      },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, position: 'sticky', top: -20, background: c.layer1, padding: '4px 0 10px', borderBottom: '1px solid ' + c.border } },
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

    function GuideDoc() {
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
        '· 本地运行：视频和提示词不离开本机。',
        '· 引擎常驻：模型权重只加载一次，连续生成不用反复加载。',
        '· 自动管理：tela、ffmpeg、工作目录和缓存都放在你选的安装盘。',
        '· 功能齐全：首尾帧、参考图、长视频、换人、换场景、超分、视频库。',
        '· 提示词辅助：转 H3 格式、AI 扩写（能否读参考图取决于当前 DSH 模型）。',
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
        '2. 按页面提示下载模型，放到「安装目录\\model」对应的子文件夹（也提供 HuggingFace 下载链接）。',
        '3. 点「配置模型」选主模型；文本编码器可以自动查找，也可以手填。',
        '4. 点「启动引擎」，等它显示就绪，去首尾帧页或参考图页提交第一条视频。',
      ]),
      docHeading('ComfyUI 用户怎么用'),
      docList([
        '1. 打开「路径设置」，在「ComfyUI 模型目录」填 ComfyUI 的 models 文件夹，保存后会自动扫描。',
        '2. 主模型、LoRA、文本编码器可以直接复用 ComfyUI 里的；不需要复制。',
        '3. VAE 需要复制到「模型目录\\vae」里（默认是「安装目录\\model\\vae」），并且平铺不要放子文件夹；超分 VAE 也一样。注意：不要设置错了路径——ComfyUI 的 models 文件夹请填到「ComfyUI 模型目录」，「模型目录」留空。',
        '4. 「配置模型」里选好模型后启动引擎即可。',
      ]),
      docHeading('原来就用 tela 的用户'),
      docList([
        '1. 在「路径设置」的 tela.exe 一格直接选你现有的 tela.exe；插件会自动找到它旁边的模型和预设。',
        '2. 如果模型放在别处，把实际路径填进「模型目录」。',
        '3. 在「配置模型」里选择首尾帧/参考图/换人/换场景的模型配置文件，然后启动引擎。',
        '4. 你的 tela 缓存、成片、输入、日志都在安装目录下，不占 C 盘用户目录。',
      ]),
      docHeading('各个功能怎么用'),
      docList([
        h('b', { style: { color: c.text } }, '首尾帧：'),
        ' 填提示词，可以只给首帧、只给尾帧、首尾都给或纯文字；点「转 H3 格式」可整理提示词；提交后自动保存，可在视频库播放。',
        h('b', { style: { color: c.text } }, '参考图：'),
        ' 放参考图（最多 9 张）、参考视频、参考音频，写六段式提示词；参考图会按顺序对应 <Picture 1>、<Picture 2> 等标签。',
        h('b', { style: { color: c.text } }, '长视频：'),
        ' 自己管理片段。选第 1 段首帧（可不选）→ 写整体想法 → 设置片段数量和每段时长 → 点「纯文字 AI 写长文」或「AI 根据首帧写长文」→ 检查长文后点「拆分长文到片段」→ 逐段检查 → 点「开始生成长视频」。'
        + '它会自动生成每一段，把上一段最后一帧当作下一段首帧，最后自动合成一条长视频。',
        h('b', { style: { color: c.text } }, '换人 / 换场景：'),
        ' 上传引导视频，按页面步骤添加参考帧、底图、提示词，选好模型后提交。旁边的 ffmpeg 工具可以改帧率、裁剪、转码。',
        h('b', { style: { color: c.text } }, '超分：'),
        ' 源文件来自视频库；在列表里选视频、选超分模型和倍率，开始超分。超分 VAE 要放在「模型目录\\vae」。',
        h('b', { style: { color: c.text } }, '视频库：'),
        ' 播放、在文件夹中打开、删除；勾选多条后可以「合并所选」并调整拼接顺序；每行的「续首尾帧」「续参考图」会把这条视频的最后一帧放进新镜头。',
        h('b', { style: { color: c.text } }, '顶栏：'),
        ' 最左边 English / 中文 切换界面语言；刷新只重新读取数据，不会离开当前页签；清空草稿只清掉页面里填的内容，不会动配置、模型和已生成的文件。',
      ]),
      docHeading('一些下载地址'),
      docList([
        'tela 安装包/更新：', docLink('https://github.com/sfumato-ai/tela/releases/latest'),
        'tela 项目主页：', docLink('https://github.com/sfumato-ai/tela'),
        'ffmpeg（手动下载）：', docLink('https://www.gyan.dev/ffmpeg/builds/'),
        '模型（INT8/ComfyUI 格式）：', docLink('https://huggingface.co/Comfy-Org/MiniMax-H3'),
        '模型（INT4，16G 显存推荐）：', docLink('https://huggingface.co/sfumato-ai/MiniMax-H3-INT4'),
        'VAE：', docLink('https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/vae'),
        '文本编码器：', docLink('https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/text_encoders'),
        '超分模型（RelayVSR）：', docLink('https://huggingface.co/Comfy-Org/RelayVSR'),
        h('span', { style: { opacity: 0.8 } }, '具体文件名、放哪个文件夹，见 docs/INSTALL.md；国内下载慢可以设置 HF_ENDPOINT=https://hf-mirror.com。'),
      ]))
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

    function Lightbox({ file, onClose }) {
      React.useEffect(() => {
        const onKey = (event) => { if (event.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [onClose])
      return h('div', {
        onClick: onClose,
        style: {
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)', zIndex: 9999,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, cursor: 'zoom-out',
        },
      },
      h('img', {
        src: API + '/image?path=' + encodeURIComponent(file), alt: '',
        onClick: (event) => event.stopPropagation(),
        style: { maxWidth: '92vw', maxHeight: '86vh', borderRadius: 10, boxShadow: '0 16px 60px rgba(0,0,0,0.55)' },
      }),
      h('div', {
        style: {
          position: 'absolute', bottom: 18, left: 0, right: 0, textAlign: 'center',
          color: '#fff', fontSize: 12, opacity: 0.85, fontFamily: mono, padding: '0 24px', wordBreak: 'break-all',
        },
      }, file))
    }

    function EngineCard({ engine, onStart, onStop, onCheck, checking, busy, onScan, scanning, onPreset, onFree, resources, onResources, vramTotalMB, onSettings, onPresetConfig, onInstallTela, installingTela, onPickTela, onCancelInstall, onInstallFfmpeg, onCancelFfmpeg }) {
      const [installDir, setInstallDir] = React.useState('')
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
        padding: '3px 8px', borderRadius: 8, fontSize: 11.5,
        color: c.text, background: c.layer2, border: '1px solid ' + c.border,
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
      const activeTarget = (engine.targets || []).find((item) => item.preset
        && String(item.preset).toLowerCase() === String(engine.preset || '').toLowerCase())
      const envTone = !detected || !detected.exe ? c.error : ((missing.length || noModels) ? c.warn : c.ok)
      const envText = !detected
        ? '未检测'
        : (!detected.exe
          ? '没找到 tela.exe'
          : (missing.length ? '缺 ' + missing.join('、') : (noModels ? '还没有模型' : '环境就绪')))
      return h('section', {
        className: 'tw-card',
        style: { padding: 16 },
      },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
        h('div', { style: { fontSize: 14, fontWeight: 600, color: c.text } }, '引擎'),
        chip(label, tone),
        // Resource caps sit beside the status because they describe how the engine
        // is allowed to behave, and they only apply on the next start.
        h('select', {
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
            padding: '4px 10px', borderRadius: 8, fontSize: 12,
            cursor: checking ? 'default' : 'pointer', opacity: checking ? 0.6 : 1,
            color: c.text,
          },
        }, checking ? '检查中…' : '检查更新'),
        onSettings ? h('button', {
          type: 'button', onClick: onSettings, className: 'tw-btn tw-ghost',
          title: 'tela 与模型目录（本机路径）',
          style: { padding: '4px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer', color: c.text },
        }, '路径设置') : null,
        // Same idea as ComfyUI's "free model and node cache": give the VRAM back
        // without paying a 20–40 s reload, because the process stays warm.
        engine.status === 'ready'
          ? h('button', {
              type: 'button', onClick: onFree, disabled: busy || parked, className: 'tw-btn tw-ghost',
              title: parked
                ? '显存已释放；下次出片会自动恢复（约 0.5 秒）'
                : '释放权重占用的显存，进程保留；下次出片约 0.5 秒恢复',
              style: {
                padding: '4px 10px', borderRadius: 8, fontSize: 12,
                cursor: busy || parked ? 'default' : 'pointer',
                opacity: busy || parked ? 0.5 : 1,
                color: c.text,
              },
            }, parked ? '显存已释放' : '释放显存')
          : null,
        engine.status === 'ready'
          ? button('停止', onStop, { disabled: busy, style: { height: 36 } })
          : button('启动引擎', onStart, { primary: true, disabled: busy || engine.status === 'starting', style: { height: 36 } }),
      ),
      // Which feature we are starting for: picking a target selects its fixed
      // preset file, so 首尾帧/参考图/换人/换场景 cannot drift apart.
      engine.targets && engine.targets.length
        ? h('div', {
            style: {
              display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
              justifyContent: 'space-between', marginTop: 6, fontSize: 13,
            },
          },
          h('span', { style: { fontSize: 11, color: c.text2 } },
            (() => {
              const picked = engine.targets.find((item) => item.id ===
                ((engine.targets.find((x) => x.preset
                  && String(x.preset).toLowerCase() === String(engine.preset || '').toLowerCase()) || {}).id || ''))
              if (!picked) return '现在跑的不是这四个功能的模型'
              return picked.exists
                ? '模型配置文件：' + String(picked.preset).split(/[\\/]/).pop() + '（改完重启引擎生效）'
                : '这个功能还没有配置过模型'
            })()),
          h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 8 } },
            h('span', { style: { color: c.text2, fontSize: 13 } }, '请选择要启动的功能和模型：'),
            h('select', {
              className: 'tw-select',
              value: (engine.targets.find((item) => item.preset
                  && String(item.preset).toLowerCase() === String(engine.preset || '').toLowerCase()) || {}).id || '',
              onChange: (event) => {
                const picked = engine.targets.find((item) => item.id === event.target.value)
                if (picked && picked.preset) onPreset(picked.preset, picked.label)
              },
              style: {
                padding: '0 30px 0 12px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
                border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
              },
            },
            (() => {
              const active = engine.targets.find((item) => item.preset
                && String(item.preset).toLowerCase() === String(engine.preset || '').toLowerCase())
              const options = engine.targets.map((item) => h('option', {
                key: item.id, value: item.id, disabled: !item.exists,
              }, item.label + (item.exists ? '' : '（还没配置）')))
              if (!active) {
                options.unshift(h('option', { key: 'custom', value: '' },
                  '自定义：' + (String(engine.preset || '').split(/[\\/]/).pop() || '未选择')))
              }
              return options
            })())))
        : null,
      h('div', {
        style: {
          marginTop: 8, borderRadius: 10, border: '1px solid ' + c.borderStrong,
          background: c.layer2, overflow: 'hidden', display: 'grid', gridTemplateColumns: '1fr 1fr',
          width: '100%', fontSize: 13,
        },
      },
      [
        ['端口', String(engine.port), String(engine.port)],
        ['引擎', engine.exe ? String(engine.exe).split(/[\\/]/).pop() : '', engine.exe],
        ['模型目录', engine.models ? relPath(engine.models) : '未设置', engine.models],
        ['当前功能', activeTarget ? activeTarget.label : (String(engine.preset || '').split(/[\\/]/).pop() || '未设置'), engine.preset],
      ].map(([label, shown, full], index) => h('div', {
        key: label,
        title: full,
        style: {
          display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0, padding: '10px 14px',
          borderTop: index >= 2 ? '1px solid ' + c.border : 'none',
          borderLeft: index % 2 === 1 ? '1px solid ' + c.border : 'none',
        },
      },
      h('span', { style: { fontSize: 12, color: c.text2, flex: '0 0 54px' } }, label),
      h('span', {
        style: {
          fontSize: 13, fontFamily: mono, color: c.text,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        },
      }, shown))),
      ),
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
          engine.install && engine.install.running
            ? h('div', { style: { display: 'grid', gap: 6 } },
                h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', fontSize: 12, color: c.text2 } },
                  h('span', { style: { color: c.text } }, (engine.install.stage || '安装中') + '…'),
                  h('div', { style: { flex: 1 } }),
                  h('span', { style: { fontFamily: mono, color: c.text } },
                    engine.install.stage === '下载中'
                      ? ((engine.install.percent || 0) + '% · ' + Math.round((engine.install.received || 0) / 1048576) + ' / ' + Math.round((engine.install.total || 0) / 1048576) + ' MB')
                      : '')),
                h('div', { style: { height: 6, borderRadius: 999, overflow: 'hidden', background: c.layer2 } },
                  h('div', { style: { width: (engine.install.stage === '下载中' ? (engine.install.percent || 0) : 100) + '%', height: '100%', background: c.brand, transition: 'width .3s ease' } })),
                h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
                  h('span', { style: { fontSize: 11, color: c.text2 } },
                    engine.install.stage === '解压中' ? '正在解压（可能要几十秒）' : (engine.install.stage === '验证中' ? '正在验证版本' : '很慢或卡住可以取消，改用「打开发布页」手动下载')),
                  h('div', { style: { flex: 1 } }),
                  onCancelInstall ? button('取消安装', onCancelInstall, { style: { height: 32, fontSize: 12 } }) : null))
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
            '一键安装会下载约 500 MB 的压缩包，存到安装目录旁边的 tela-install 文件夹里，再解压到你选的目录（约 1.5 GB），还会自动下载安装 ffmpeg/ffprobe（下载约 35 MB，解压后约 210 MB）。压缩包不会自动删除，不需要的话可以自己删。安装位置必须自己选，建议选空间大的盘。可能遇到的问题：需要能访问 GitHub，网络慢或不通时安装会失败，可以改用「打开发布页」手动下载；版本按显卡驱动自动选（CUDA 13.4 或 12.8），驱动太旧会装不上；安装完成后还需要下载模型（新用户）或配置模型（comfyui用户）。'))
        : null,
      h('div', {
        style: {
          display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap',
          marginTop: 10, paddingTop: 10, borderTop: '1px solid ' + c.border, fontSize: 11.5,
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
      effective && effective.modelsDir
        ? h('span', { style: { color: c.text2 } },
            '· VAE ' + effective.vaes + ' · 主模型 ' + effective.checkpoints + ' · LoRA ' + effective.loras)
        : null,
      h('div', { style: { flex: 1 } }),
      h('button', {
        type: 'button', onClick: onScan, disabled: scanning, className: 'tw-btn tw-ghost',
        title: '重新查找 tela.exe 并读取 tela doctor 报告',
        style: {
          padding: '4px 10px', borderRadius: 8, fontSize: 12,
          cursor: scanning ? 'default' : 'pointer', opacity: scanning ? 0.6 : 1,
          color: c.text,
        },
      }, scanning ? '扫描中…' : '重新扫描')),
      detected && detected.exe && effective && effective.mainModels === 0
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
          h('div', null, '如果已经有 ComfyUI，在「路径设置」填 ComfyUI 模型目录。'),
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
            }, '路径设置') : null,
            onScan ? h('button', {
              type: 'button', onClick: onScan, disabled: scanning, className: 'tw-btn tw-ghost',
              style: { padding: '4px 12px', borderRadius: 8, fontSize: 11.5, cursor: scanning ? 'default' : 'pointer', color: c.text },
            }, scanning ? '扫描中…' : '重新扫描') : null))
        : null,
      (() => {
        const other = (missing || []).filter((m) => m !== 'text_encoders')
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
      detected && detected.exe && missing.includes('text_encoders')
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
          h('div', null, 'ComfyUI 用户：在「路径设置」填好 ComfyUI 模型目录后，插件会自动用那边的文本编码器，不用另外下载；找不到的话，也可以把文本编码器文件复制到 tela 安装文件夹下的 model\\text_encoders 里。'),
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
            }, '路径设置（可指定文件）') : null,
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
                h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', fontSize: 12, color: c.text2 } },
                  h('span', { style: { color: c.text } }, (engine.ffmpegInstall.stage || '安装中') + '…'),
                  h('div', { style: { flex: 1 } }),
                  h('span', { style: { fontFamily: mono, color: c.text } },
                    engine.ffmpegInstall.stage === '下载 ffmpeg'
                      ? ((engine.ffmpegInstall.percent || 0) + '% · ' + Math.round((engine.ffmpegInstall.received || 0) / 1048576)
                        + ' / ' + Math.round((engine.ffmpegInstall.total || 0) / 1048576) + ' MB')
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
      detected && detected.exe && engine.install && engine.install.stage === '完成'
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
      onPresetConfig || (engine.presets && engine.presets.length)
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

    function JobRow({ job, onSave, onPreview, onDiscard, onReveal, onContinue }) {
      const done = job.status === 'completed'
      const failed = job.status === 'failed'
      const tone = done ? c.ok : (failed ? c.error : c.brand)
      const clock = (ms) => {
        if (!ms) return '—'
        const d = new Date(ms)
        return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
          + ':' + String(d.getSeconds()).padStart(2, '0')
      }
      const elapsed = Math.round(job.elapsed || 0)
      const took = elapsed >= 60 ? Math.floor(elapsed / 60) + '分' + String(elapsed % 60).padStart(2, '0') + '秒' : elapsed + '秒'
      const actionButton = (label, onClick, tone) => h('button', {
        type: 'button', onClick, className: 'tw-btn tw-soft',
        style: {
          padding: '6px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
          whiteSpace: 'nowrap',
          border: '1px solid ' + (tone === 'primary' ? 'transparent' : 'transparent'),
          background: tone === 'primary' ? c.brand : undefined,
          color: tone === 'primary' ? 'var(--dsw-alias-bg-base)' : (tone === 'danger' ? c.error : c.text),
          fontWeight: tone === 'primary' ? 600 : 500,
        },
      }, label)
      // Two full-width lines: nothing is left floating in an empty middle column.
      return h('div', {
        className: 'tw-row',
        style: {
          display: 'grid', gap: 7, padding: '10px 12px',
          borderTop: '1px solid ' + c.border, borderRadius: 8,
        },
      },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 } },
        h('div', {
          style: {
            flex: '1 1 auto', minWidth: 0,
            fontSize: 13, fontWeight: 500, color: c.text,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          },
        }, job.name || job.promptHead || job.id),
        h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: tone, flex: '0 0 auto' } },
          h('span', { style: { width: 6, height: 6, borderRadius: 999, background: tone, flex: '0 0 auto' } }),
          job.status === 'in_progress' ? '渲染中' : (done ? '完成' : (failed ? '失败' : '排队'))),
        job.status === 'queued' ? actionButton('取消', () => onDiscard(job.id), 'danger') : null,
        done && !job.savedTo ? actionButton('预览', () => onPreview(job), 'neutral') : null,
        done && !job.savedTo ? actionButton('保存', () => onSave(job.id), 'primary') : null,
        done && !job.savedTo ? actionButton('放弃', () => onDiscard(job.id), 'danger') : null,
        job.savedTo ? h('span', {
          style: {
            fontSize: 11, color: c.ok, whiteSpace: 'nowrap', flex: '0 0 auto',
            padding: '2px 8px', borderRadius: 999,
            background: 'color-mix(in srgb, ' + c.ok + ' 15%, transparent)',
            border: '1px solid color-mix(in srgb, ' + c.ok + ' 35%, transparent)',
          },
        }, '已保存') : null,
        job.savedTo ? actionButton('播放', () => onPreview(job), 'neutral') : null,
        job.savedTo ? actionButton('在文件夹中查看', () => onReveal(job), 'neutral') : null,
        job.savedTo ? actionButton('续首尾帧', () => onContinue(job.savedTo, 'fl'), 'neutral') : null,
        job.savedTo ? actionButton('续参考图', () => onContinue(job.savedTo, 'ref'), 'neutral') : null,
        failed ? actionButton('放弃', () => onDiscard(job.id), 'danger') : null),
      // Second line: facts on the left, the bar fills the rest, timings on the right.
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 } },
        // The facts line gets the flexible width so a long seed is never cut for
        // the sake of the bar; the bar itself stays a fixed, short block.
        h('div', {
          title: job.id,
          style: {
            flex: '1 1 auto', minWidth: 0,
            fontSize: 11, color: c.text2, fontFamily: mono,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          },
        }, [
          job.id.slice(0, 18),
          job.size,
          job.frames + ' 帧',
          job.seed ? '种子 ' + job.seed : null,
        ].filter(Boolean).join('  ·  ')),
        h('div', { style: { flex: '0 0 132px', display: 'grid', gap: 3 } },
          bar(job.progress, tone)),
        h('div', { style: { flex: '0 0 auto', fontSize: 10.5, color: c.text2, fontFamily: mono, whiteSpace: 'nowrap' } },
          Math.round(job.progress || 0) + '% · ' + took),
        h('div', { style: { flex: '0 0 auto', fontSize: 10.5, color: c.text2, fontFamily: mono, whiteSpace: 'nowrap' } },
          clock(job.createdAt) + (done && job.completedAt ? ' → ' + clock(job.completedAt) : '')),
        failed && job.error ? h('span', {
          title: job.error,
          style: { flex: '0 1 auto', maxWidth: 200, fontSize: 10.5, color: c.error, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
        }, job.error) : null),
      )
    }

    // Lives in the conversation header: one click puts the workbench beside the
    // conversation, where a page tab is allowed to open.
    function OpenInSidebar() {
      useUiLang()
      const open = () => {
        try {
          const right = clientCtx && (clientCtx.sidebarRight || clientCtx.get('sidebarRight'))
          if (!right || typeof right.openTab !== 'function') return
          right.openTab(WORKBENCH_KIND)
        } catch (error) {
          console.error('[tela-workbench] open failed:', error && error.message)
        }
      }
      return h('button', {
          type: 'button', onClick: open, title: '在右侧栏打开 Tela 工作台',
        style: {
          display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px',
          borderRadius: 8, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap',
          border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
        },
      }, h(Icon, { size: 14 }), brandTitle())
    }

    // A render crash used to leave a blank panel with no clue. Show the stack and
    // report it, so the cause is visible without a browser console.
    class PanelBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }
      static getDerivedStateFromError(error) {
        return { error }
      }
      componentDidCatch(error) {
        try {
          fetch(API + '/diag', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: 'render crash: ' + String((error && error.stack) || error).slice(0, 900) }),
          }).catch(() => undefined)
        } catch { /* diagnostics never throw */ }
      }
      render() {
        if (this.state.error) {
          return h('div', {
            style: {
              padding: 20, fontFamily: mono, fontSize: 12, lineHeight: 1.6,
              color: c.error, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
            },
          }, 'tela 面板渲染失败：\n\n' + String((this.state.error && this.state.error.stack) || this.state.error))
        }
        return this.props.children
      }
    }

    function PanelSafe() {
      return h(PanelBoundary, null, h(Panel))
    }

    function Panel() {
      useUiLang()
      // The tab survives unmounting: leaving the panel and coming back used to
      // drop the user on the first tab every time.
      const [tab, setTab] = React.useState(() => {
        try {
          const saved = window.localStorage.getItem(TAB_KEY) || 'fl'
          return saved === 'jobs' ? 'fl' : saved
        } catch { return 'fl' }
      })
      React.useEffect(() => {
        try { window.localStorage.setItem(TAB_KEY, tab) } catch { /* storage blocked */ }
      }, [tab])
      const [playing, setPlaying] = React.useState(null)
      const [zoom, setZoom] = React.useState(null)
      const [dims, setDims] = React.useState({})
      const [toast, setToast] = React.useState(null)
      // Super-resolution tab: sources to process, chosen model, factor.
      const [upscaleSel, setUpscaleSel] = React.useState({})
      const [upscaleModel, setUpscaleModel] = React.useState('')
      const [upscaleScale, setUpscaleScale] = React.useState(2)
      const [upscalers, setUpscalers] = React.useState(null)
      const [upscaleInfo, setUpscaleInfo] = React.useState(null)
      const [upscaleExtra, setUpscaleExtra] = React.useState([])
      // Viggle Remake: one guide clip, up to four painted reference frames.
      // Restored from localStorage so switching panels does not wipe the draft.
      const [remakeGuide, setRemakeGuide] = React.useState(() => readRemakeDraft().guide || '')
      const [remakeGuideFrames, setRemakeGuideFrames] = React.useState(() => readRemakeDraft().frames || 0)
      const [remakeGuideFps, setRemakeGuideFps] = React.useState(() => readRemakeDraft().fps || 0)
      const [remakeGuideSeconds, setRemakeGuideSeconds] = React.useState(() => readRemakeDraft().seconds || 0)
      const [remakeGuideW, setRemakeGuideW] = React.useState(() => readRemakeDraft().width || 0)
      const [remakeGuideH, setRemakeGuideH] = React.useState(() => readRemakeDraft().height || 0)
      const [remakeRefs, setRemakeRefs] = React.useState(() => readRemakeDraft().refs || [])
      const [remakePrompt, setRemakePrompt] = React.useState(() => readRemakeDraft().prompt || '')
      // Output = aspect × megapixels; the concrete WxH is computed from both.
      const [remakeAspect, setRemakeAspect] = React.useState(() => readRemakeDraft().aspect || 'auto')
      const [remakeMP, setRemakeMP] = React.useState(() => readRemakeDraft().mp || '0.38')
      // Base frame extracted for painting; never submitted as a reference by itself.
      const [remakeBase, setRemakeBase] = React.useState(() => readRemakeDraft().base || '')
      const [remakeBaseAt, setRemakeBaseAt] = React.useState('0')
      const [remakeBaseFrame, setRemakeBaseFrame] = React.useState(() => readRemakeDraft().baseFrame || 0)
      // Modal for the ffmpeg tools (trim / transcode).
      const [remakeTool, setRemakeTool] = React.useState(null)
      // 预设配置 / 路径设置 弹窗
      const [presetForm, setPresetForm] = React.useState(null)
      const [presetCloseOpen, setPresetCloseOpen] = React.useState(false)
      const [presetTextEncoder, setPresetTextEncoder] = React.useState('')
      const presetTextEncoderBase = React.useRef('')
      // Unsaved edits per tab, so switching 首尾帧/参考图/换人/换场景 keeps them.
      const presetDrafts = React.useRef({})
      const [settingsForm, setSettingsForm] = React.useState(null)
      const [comfyDirHint, setComfyDirHint] = React.useState(null)
      const [installingTela, setInstallingTela] = React.useState(false)
      // Persist the remake draft whenever anything in it changes.
      React.useEffect(() => {
        try {
          window.localStorage.setItem(REMAKE_KEY, JSON.stringify({
            guide: remakeGuide,
            frames: remakeGuideFrames,
            fps: remakeGuideFps,
            seconds: remakeGuideSeconds,
            width: remakeGuideW,
            height: remakeGuideH,
            refs: remakeRefs,
            prompt: remakePrompt,
            aspect: remakeAspect,
            mp: remakeMP,
            base: remakeBase,
            baseFrame: remakeBaseFrame,
          }))
        } catch { /* storage blocked */ }
      }, [remakeGuide, remakeGuideFrames, remakeGuideFps, remakeGuideSeconds, remakeGuideW, remakeGuideH, remakeRefs, remakePrompt, remakeAspect, remakeMP, remakeBase, remakeBaseFrame])
      // Viggle Edit (换场景): same engine family, edit LoRA checkpoint.
      const [sceneGuide, setSceneGuide] = React.useState(() => readSceneDraft().guide || '')
      const [sceneFrames, setSceneFrames] = React.useState(() => readSceneDraft().frames || 0)
      const [sceneFps, setSceneFps] = React.useState(() => readSceneDraft().fps || 0)
      const [sceneSeconds, setSceneSeconds] = React.useState(() => readSceneDraft().seconds || 0)
      const [scenePxW, setScenePxW] = React.useState(() => readSceneDraft().width || 0)
      const [scenePxH, setScenePxH] = React.useState(() => readSceneDraft().height || 0)
      const [sceneRefs, setSceneRefs] = React.useState(() => readSceneDraft().refs || [])
      const [scenePrompt, setScenePrompt] = React.useState(() => readSceneDraft().prompt || '')
      const [sceneAspect, setSceneAspect] = React.useState(() => readSceneDraft().aspect || 'auto')
      const [sceneMP, setSceneMP] = React.useState(() => readSceneDraft().mp || '0.38')
      const [sceneUpload, setSceneUpload] = React.useState(null)
      const [longForm, setLongForm] = React.useState(() => {
        const fallback = freshLongForm()
        try {
          const raw = window.localStorage.getItem(LONG_KEY)
          if (!raw) return fallback
          const saved = JSON.parse(raw) || {}
          const segments = Array.isArray(saved.segments) && saved.segments.length
            ? saved.segments.map((seg) => ({
                id: seg && seg.id ? seg.id : freshShotId(),
                prompt: String(seg && seg.prompt || ''),
                seconds: seg && seg.seconds !== undefined && seg.seconds !== '' ? seg.seconds : 5,
              }))
            : fallback.segments
          return {
            name: String(saved.name || ''),
            idea: String(saved.idea || ''), master: String(saved.master || ''),
            first: String(saved.first || ''), ratio: saved.ratio || fallback.ratio,
            mp: saved.mp === undefined || saved.mp === '' ? fallback.mp : saved.mp,
            audio: saved.audio || fallback.audio, segments,
          }
        } catch { return fallback }
      })
      const [longPromptBusy, setLongPromptBusy] = React.useState(false)
      React.useEffect(() => {
        try {
          window.localStorage.setItem(LONG_KEY, JSON.stringify({
            name: longForm.name, idea: longForm.idea, master: longForm.master, first: longForm.first,
            ratio: longForm.ratio, mp: longForm.mp, audio: longForm.audio,
            segments: longForm.segments,
          }))
        } catch { /* storage blocked */ }
      }, [longForm])
      React.useEffect(() => {
        try {
          window.localStorage.setItem(SCENE_KEY, JSON.stringify({
            guide: sceneGuide, frames: sceneFrames, fps: sceneFps, seconds: sceneSeconds,
            width: scenePxW, height: scenePxH, refs: sceneRefs, prompt: scenePrompt,
            aspect: sceneAspect, mp: sceneMP,
          }))
        } catch { /* storage blocked */ }
      }, [sceneGuide, sceneFrames, sceneFps, sceneSeconds, scenePxW, scenePxH, sceneRefs, scenePrompt, sceneAspect, sceneMP])
      // Result of the last ffmpeg tool, shown in place so it is not just a toast.
      const [remakeToolResult, setRemakeToolResult] = React.useState(null)
      // Live upload progress for the (possibly large) guide video.
      const [remakeUpload, setRemakeUpload] = React.useState(null)
      const columnRef = React.useRef(null)
      const [columnCenter, setColumnCenter] = React.useState(null)

      // The banner belongs to this panel's content column, not the whole window,
      // so its horizontal centre comes from the column's real position.
      React.useEffect(() => {
        const measure = () => {
          const el = columnRef.current
          if (!el) return
          const box = el.getBoundingClientRect()
          if (box.width > 0) setColumnCenter(box.left + box.width / 2)
        }
        measure()
        window.addEventListener('resize', measure)
        let observer = null
        if (typeof ResizeObserver === 'function' && columnRef.current) {
          observer = new ResizeObserver(measure)
          observer.observe(columnRef.current)
        }
        return () => {
          window.removeEventListener('resize', measure)
          if (observer) observer.disconnect()
        }
      }, [])
      const [promptBusy, setPromptBusy] = React.useState(null)
      const [undoMap, setUndoMap] = React.useState({})
      const [checkingUpdate, setCheckingUpdate] = React.useState(false)
      const [scanning, setScanning] = React.useState(false)
      const [clips, setClips] = React.useState(null)
      const [selected, setSelected] = React.useState({})
      const [pendingDelete, setPendingDelete] = React.useState(null)
      const [clearOpen, setClearOpen] = React.useState(false)
      const [helpModal, setHelpModal] = React.useState('')
      const [mergeList, setMergeList] = React.useState(null)
      const [page, setPage] = React.useState(1)
      const [pageInfo, setPageInfo] = React.useState({ page: 1, pages: 1, total: 0 })

      // One transient surface for every message, so nothing shifts the page.
      const flash = (text, tone) => {
        setToast({ text, tone: tone || c.ok })
        // Errors also go to the Host log: the toast is transient and a screenshot
        // is a poor debugging channel.
        if (tone === c.error) {
          fetch(API + '/diag', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: 'client error: ' + String(text).slice(0, 600) }),
          }).catch(() => undefined)
        }
      }

      React.useEffect(() => {
        if (!toast) return undefined
        const timer = setTimeout(() => setToast(null), toast.tone === c.error ? 6000 : 2600)
        return () => clearTimeout(timer)
      }, [toast])
      const [state, setState] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      // Two pipelines, two independent drafts: keyframes never leak into
      // references. `form` always points at the active queue tab.
      const [drafts, setDrafts] = React.useState(() => {
        const fresh = () => ({ version: 2, shots: [newShot()] })
        try {
          const raw = window.localStorage.getItem(DRAFT_KEY)
          if (!raw) return { fl: fresh(), ref: fresh() }
          const saved = JSON.parse(raw)
          // Drafts written before the seed default changed hold an empty seed,
          // which reads as "fixed 0". Fold those into the new random default once.
          const migrating = saved.version !== 2
          // Drafts written before every clip carried its own settings keep those
          // values on the first clip only.
          const carried = {
            ratio: saved.ratio || '9:16',
            mp: saved.mp === undefined || saved.mp === '' ? 1 : saved.mp,
            audio: saved.audio || 'generate',
            manual: Boolean(saved.manual),
            sizeText: saved.sizeText || '',
            framesText: saved.framesText || '',
          }
          const reviveWith = (shot) => {
            const merged = Object.assign(newShot(), carried, shot)
            merged.id = shot && shot.id ? shot.id : freshShotId()
            if (migrating && !merged.seed) merged.seed = '-1'
            return merged
          }
          const reviveForm = (bucket) => {
            if (!bucket) return null
            if (Array.isArray(bucket.shots) && bucket.shots.length) {
              return { version: 2, shots: bucket.shots.map(reviveWith) }
            }
            if (bucket.first || bucket.last || bucket.prompt) {
              return {
                version: 2,
                shots: [reviveWith({
                  first: bucket.first, last: bucket.last, prompt: bucket.prompt,
                  seconds: bucket.seconds, seed: bucket.seed,
                })],
              }
            }
            return null
          }
          if (saved.version === 3 && saved.tabs) {
            return { fl: reviveForm(saved.tabs.fl) || fresh(), ref: reviveForm(saved.tabs.ref) || fresh() }
          }
          return { fl: reviveForm(saved) || fresh(), ref: fresh() }
        } catch { /* first run, or storage blocked */ }
        return { fl: fresh(), ref: fresh() }
      })
      const bucket = tab === 'ref' ? 'ref' : 'fl'
      const form = drafts[bucket]
      const setForm = React.useCallback((updater) => {
        setDrafts((prev) => {
          const current = prev[bucket]
          const next = typeof updater === 'function' ? updater(current) : updater
          return Object.assign({}, prev, { [bucket]: next })
        })
      }, [bucket])
      const [slot, setSlot] = React.useState(null)
      const [longSlot, setLongSlot] = React.useState(false)
      // Drop draft file references that no longer exist (old install folder,
      // cleaned input dir, ...) so stale previews don't pile up forever.
      React.useEffect(() => {
        const candidates = new Set()
        const add = (value) => {
          if (typeof value === 'string' && /^([A-Za-z]:[\\/]|\\\\)/.test(value)) candidates.add(value)
        }
        add(remakeGuide)
        add(remakeBase)
        for (const row of remakeRefs || []) add(row && row.path)
        add(sceneGuide)
        for (const row of sceneRefs || []) add(row && row.path)
        for (const bucketName of ['fl', 'ref']) {
          for (const shot of (drafts[bucketName] && drafts[bucketName].shots) || []) {
            add(shot.first)
            add(shot.last)
            for (let n = 1; n <= 9; n += 1) add(shot['ref' + n])
            for (let n = 1; n <= 4; n += 1) add(shot['audio' + n])
          }
        }
        const list = [...candidates]
        if (!list.length) return undefined
        let alive = true
        call('POST', '/check-paths', { paths: list }).then((out) => {
          if (!alive) return
          const map = (out && out.exists) || {}
          const ok = (value) => !value || map[value] !== false
          const missing = list.filter((item) => map[item] === false)
          if (!missing.length) return
          flash('草稿里有 ' + missing.length + ' 个文件已不在（目录变了或被删了），已自动去掉', c.warn)
          if (remakeGuide && !ok(remakeGuide)) {
            setRemakeGuide('')
            setRemakeGuideFrames(0)
            setRemakeGuideFps(0)
            setRemakeGuideSeconds(0)
            setRemakeGuideW(0)
            setRemakeGuideH(0)
          }
          if (remakeBase && !ok(remakeBase)) {
            setRemakeBase('')
            setRemakeBaseFrame(0)
          }
          setRemakeRefs((prev) => (prev || []).filter((row) => ok(row && row.path)))
          if (sceneGuide && !ok(sceneGuide)) {
            setSceneGuide('')
            setSceneFrames(0)
            setSceneFps(0)
            setSceneSeconds(0)
            setScenePxW(0)
            setScenePxH(0)
          }
          setSceneRefs((prev) => (prev || []).filter((row) => ok(row && row.path)))
          setDrafts((prev) => {
            let changed = false
            const fixBucket = (bucketName) => {
              if (!prev[bucketName]) return prev[bucketName]
              let bucketChanged = false
              const shots = (prev[bucketName].shots || []).map((shot) => {
                const copy = Object.assign({}, shot)
                for (const key of ['first', 'last']) {
                  if (copy[key] && !ok(copy[key])) { copy[key] = ''; bucketChanged = true }
                }
                for (let n = 1; n <= 9; n += 1) {
                  const key = 'ref' + n
                  if (copy[key] && !ok(copy[key])) { copy[key] = ''; bucketChanged = true }
                }
                for (let n = 1; n <= 4; n += 1) {
                  const key = 'audio' + n
                  if (copy[key] && !ok(copy[key])) { copy[key] = ''; bucketChanged = true }
                }
                return copy
              })
              if (!bucketChanged) return prev[bucketName]
              changed = true
              return Object.assign({}, prev[bucketName], { shots })
            }
            const next = Object.assign({}, prev, { fl: fixBucket('fl'), ref: fixBucket('ref') })
            return changed ? next : prev
          })
        }).catch(() => undefined)
        return () => { alive = false }
      }, [])
      const patch = (part) => setForm((prev) => Object.assign({}, prev, part))
      const patchShot = (id, part) => setForm((prev) => Object.assign({}, prev, {
        shots: prev.shots.map((shot) => (shot.id === id ? Object.assign({}, shot, part) : shot)),
      }))
      const addShot = () => setForm((prev) => {
        const last = prev.shots[prev.shots.length - 1]
        return Object.assign({}, prev, {
          shots: prev.shots.concat([Object.assign(newShot(), {
            seconds: last ? last.seconds : 15,
            seed: last ? last.seed : '',
            ratio: last ? last.ratio : '9:16',
            mp: last ? last.mp : 1,
            audio: last ? last.audio : 'generate',
          })]),
        })
      })
      const removeShot = (id) => setForm((prev) => (prev.shots.length <= 1
        ? prev
        : Object.assign({}, prev, { shots: prev.shots.filter((shot) => shot.id !== id) })))

      const framesFor = (shot) => (shot.manual
        ? Math.max(5, Math.round(Number(shot.framesText) || framesForSeconds(shot.seconds)))
        : framesForSeconds(shot.seconds))
      const sizeFor = (shot) => {
        if (shot.manual) {
          const manual = normalizeSize(shot.sizeText)
          if (manual) return manual
        }
        const solved = solveSize(RATIO_MAP[shot.ratio] || RATIOS[0][1], shot.mp)
        return solved.w + 'x' + solved.h
      }
      const mpFor = (shot) => {
        const [w, hh] = sizeFor(shot).split('x').map(Number)
        return ((w * hh) / 1048576).toFixed(2)
      }
      // One measured point: 362 frames at 736x1312 took 606 s on this machine.
      // Scaled by frame count and pixel area, with a floor for fixed overheads.
      const estimate = (shot) => {
        const [w, hh] = sizeFor(shot).split('x').map(Number)
        const mp = (w * hh) / 1048576
        const seconds = Math.max(20, Math.round(framesFor(shot) * 1.674 * (mp / 0.9216)))
        return seconds < 120 ? seconds + ' 秒' : (Math.round(seconds / 30) / 2).toFixed(1) + ' 分钟'
      }

      // Selecting another sidebar entry unmounts this panel, so the draft has to
      // live outside React or the image paths vanish on every round trip.
      React.useEffect(() => {
        try {
          window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ version: 3, tab, tabs: drafts }))
        } catch { /* quota */ }
      }, [drafts, tab])

      // Ctrl+V on the remake tab drops a screenshot straight into the next free
      // reference slot, matching how the keyframe slots behave.
      React.useEffect(() => {
        if (tab !== 'remake') return undefined
        const onPaste = (event) => {
          const items = event.clipboardData && event.clipboardData.items
            ? Array.from(event.clipboardData.items)
            : []
          const image = items.find((entry) => entry.type && entry.type.indexOf('image/') === 0)
          if (!image) return
          const file = image.getAsFile()
          if (!file) return
          const name = file.name || ('paste-' + Date.now() + '.png')
          fetch(API + '/upload?name=' + encodeURIComponent(name), {
            method: 'POST',
            headers: { 'Content-Type': file.type || 'image/png' },
            body: file,
          })
            .then((response) => response.json())
            .then((payload) => {
              if (!payload || !payload.path) return
              setRemakeRefs((prev) => prev.concat([{ path: payload.path, pin: '' }]).slice(0, 4))
              flash('已粘贴为参考帧')
            })
            .catch(() => undefined)
        }
        window.addEventListener('paste', onPaste)
        return () => window.removeEventListener('paste', onPaste)
      }, [tab])

      // Same paste affordance on the scene tab: a screenshot lands in the next
      // free target-frame slot (up to two).
      React.useEffect(() => {
        if (tab !== 'scene') return undefined
        const onPaste = (event) => {
          const items = event.clipboardData && event.clipboardData.items
            ? Array.from(event.clipboardData.items)
            : []
          const image = items.find((entry) => entry.type && entry.type.indexOf('image/') === 0)
          if (!image) return
          const file = image.getAsFile()
          if (!file) return
          const name = file.name || ('paste-' + Date.now() + '.png')
          fetch(API + '/upload?name=' + encodeURIComponent(name), {
            method: 'POST',
            headers: { 'Content-Type': file.type || 'image/png' },
            body: file,
          })
            .then((response) => response.json())
            .then((payload) => {
              if (!payload || !payload.path) return
              setSceneRefs((prev) => prev.concat([{ path: payload.path, pin: '' }]).slice(0, 2))
              flash('已粘贴为目标帧')
            })
            .catch(() => undefined)
        }
        window.addEventListener('paste', onPaste)
        return () => window.removeEventListener('paste', onPaste)
      }, [tab])

      // Ctrl+V on the long-video tab drops a screenshot into segment 1's first
      // frame (the same affordance the keyframe/remake/scene slots have).
      React.useEffect(() => {
        if (tab !== 'feature') return undefined
        const onPaste = (event) => {
          const items = event.clipboardData && event.clipboardData.items
            ? Array.from(event.clipboardData.items)
            : []
          const image = items.find((entry) => entry.type && entry.type.indexOf('image/') === 0)
          if (!image) return
          const file = image.getAsFile()
          if (!file) return
          const name = file.name || ('paste-' + Date.now() + '.png')
          fetch(API + '/upload?name=' + encodeURIComponent(name), {
            method: 'POST',
            headers: { 'Content-Type': file.type || 'image/png' },
            body: file,
          })
            .then((response) => response.json())
            .then((payload) => {
              if (!payload || !payload.path) return
              setLongForm((prev) => Object.assign({}, prev, { first: payload.path }))
              flash('已粘贴为第 1 段首帧', c.ok)
            })
            .catch(() => undefined)
        }
        window.addEventListener('paste', onPaste)
        return () => window.removeEventListener('paste', onPaste)
      }, [tab])

      const refresh = React.useCallback(async () => {
        try {
          const next = await call('GET', '/state')
          setState(next)
        } catch (error) {
          flash(String(error.message || error), c.error)
        }
      }, [])

      const upscaleDoneCount = state && Array.isArray(state.upscales)
        ? state.upscales.filter((row) => row && row.status === 'done').length
        : 0
      React.useEffect(() => {
        // The SSE frame only carries engine/job progress, not the output list;
        // refresh when entering the tab and whenever a new upscale finishes.
        if (tab !== 'upscale') return undefined
        refresh()
        return undefined
      }, [tab, upscaleDoneCount, refresh])

      const stateRef = React.useRef(null)
      React.useEffect(() => { stateRef.current = state }, [state])

React.useEffect(() => {
        if (tab !== 'upscale' || upscalers) return undefined
        let alive = true
        call('GET', '/upscalers').then((data) => {
          if (!alive) return
          setUpscaleInfo(data)
          const items = Array.isArray(data.items) ? data.items : []
          setUpscalers(items)
          if (items.length) setUpscaleModel((prev) => prev || items[0].id)
        }).catch(() => { if (alive) setUpscalers([]) })
        return () => { alive = false }
      }, [tab, upscalers])

      React.useEffect(() => {
        // One fetch for the full picture, then a single event stream. Nothing here
        // polls: the Host pushes when engine status or job progress changes.
        refresh()
        let stream = null
        let fallback = null
        if (typeof window.EventSource !== 'function') {
          fallback = setInterval(refresh, 10000)
          return () => clearInterval(fallback)
        }
        stream = new window.EventSource(API + '/events')
        stream.onmessage = (event) => {
          let frame = null
          try { frame = JSON.parse(event.data) } catch { return }
          if (!frame) return
          setState((prev) => {
            if (!prev) return prev
            const known = new Map((prev.jobs || []).map((job) => [job.id, job]))
            const jobs = (frame.jobs || []).map((job) => Object.assign({}, known.get(job.id) || {}, job))
            return Object.assign({}, prev, {
              engine: Object.assign({}, prev.engine, frame.engine || {}),
              jobs,
              sys: frame.sys || prev.sys,
              // Without this the upscale list only refreshed on a full /state,
              // so a running job looked frozen at "排队中".
              upscales: Array.isArray(frame.upscales) ? frame.upscales : prev.upscales,
              longFilm: frame.longFilm || prev.longFilm,
            })
          })
        }
        // EventSource reconnects on its own; a long outage falls back to polling.
        stream.onerror = () => {
          if (!fallback) fallback = setInterval(refresh, 15000)
        }
        stream.onopen = () => {
          if (fallback) { clearInterval(fallback); fallback = null }
        }
        return () => {
          if (stream) stream.close()
          if (fallback) clearInterval(fallback)
        }
      }, [refresh])

      const run = async (fn) => {
        setBusy(true)
        try { await fn() } catch (error) {
          const at = new Date().toLocaleTimeString()
          flash(at + ' · ' + String(error.message || error), c.error)
        } finally { setBusy(false); refresh() }
      }

      // Switching the pipeline means switching the checkpoint, which only a
      // restart can do; one call does both.
      const [switching, setSwitching] = React.useState(false)
      const switchPipeline = (presetPath) => run(async () => {
        setSwitching(true)
        try {
          const out = await call('POST', '/switch', { preset: presetPath })
          if (out && out.error) throw new Error(out.error)
          flash('引擎启动成功', c.ok)
        } finally {
          setSwitching(false)
        }
      })

      // 预设配置：读取固定预设 → 表单 → 写回。
      const closePresetForm = () => {
        const dirty = Boolean(presetForm && presetForm.dirty)
          || String(presetTextEncoder).trim() !== String(presetTextEncoderBase.current).trim()
          || Object.values(presetDrafts.current).some((draft) => draft && draft.dirty
            && (!presetForm || draft.target !== presetForm.target))
        if (dirty) setPresetCloseOpen(true)
        else setPresetForm(null)
      }

      const openPresetForm = (target) => run(async () => {
        const opening = !presetForm
        if (presetForm) {
          if (presetForm.target && presetForm.target !== target) {
            presetDrafts.current[presetForm.target] = Object.assign({}, presetForm, { saving: false, error: '' })
          }
        } else {
          presetDrafts.current = {}
        }
        const cached = presetDrafts.current[target]
        if (cached) {
          setPresetForm(Object.assign({}, cached, { saving: false, error: '' }))
          return
        }
        const data = await call('GET', '/preset-config?target=' + encodeURIComponent(target))
        if (opening) {
          const encoder = String(data.textEncoder || '')
          presetTextEncoderBase.current = encoder
          setPresetTextEncoder(encoder)
        }
        const keys = data.keys || {}
        const form = {
          target: data.target, label: data.label, file: data.file, exists: data.exists,
          fixed: data.fixed, models: data.models || [], loras: data.loras || [],
          checkpoint: keys.checkpoint || '', manualPath: '',
          lora: data.loraFile || 'none',
          loraStrength: data.loraStrength || '1.0', sampler: keys.sampler || '',
          cfg: keys.cfg || '', knots: keys.knots || '', spark: (keys.spark || 'on') !== 'off',
          saving: false, error: '', dirty: false,
        }
        presetDrafts.current[target] = form
        setPresetForm(form)
      })

      const savePresetForm = () => {
        const form = presetForm
        if (!form) return
        const encoderValue = String(presetTextEncoder).trim()
        const encoderChanged = encoderValue !== String(presetTextEncoderBase.current).trim()
        const valid = (item) => Boolean(item && (item.checkpoint || String(item.manualPath || '').trim()))
        // One "保存" saves every tab that was edited in this session, not just
        // the one currently on screen.
        const pending = new Map()
        for (const [key, draft] of Object.entries(presetDrafts.current)) {
          if (draft && draft.dirty) pending.set(draft.target || key, Object.assign({}, draft, { target: draft.target || key }))
        }
        if (form.dirty || valid(form)) pending.set(form.target, form)
        const order = ['fl', 'ref', 'remake', 'scene']
        const forms = [...pending.values()].sort((a, b) => {
          const ia = order.indexOf(a.target)
          const ib = order.indexOf(b.target)
          return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
        })
        if (!forms.length && !encoderChanged) {
          flash('没有需要保存的改动', c.warn)
          return
        }
        run(async () => {
          setPresetForm(Object.assign({}, form, { saving: true, error: '' }))
          try {
            const saved = []
            for (const item of forms) {
              const body = {
                target: item.target,
                checkpoint: String(item.manualPath || '').trim() || item.checkpoint,
              }
              if (!item.fixed) {
                body.lora = item.lora
                body.loraStrength = Number(item.loraStrength)
                body.sampler = item.sampler
                body.cfg = item.cfg
                body.knots = item.knots
                body.spark = item.spark
              }
              try {
                const out = await call('POST', '/preset-save', body)
                saved.push(String(out.file || '').split(/[\\/]/).pop())
              } catch (error) {
                throw new Error((item.label || item.target) + '：' + String(error.message || error))
              }
            }
            if (encoderChanged) {
              await call('POST', '/settings', { textEncoder: encoderValue })
              presetTextEncoderBase.current = encoderValue
              setPresetTextEncoder(encoderValue)
            }
            const bits = []
            if (saved.length) bits.push('已保存：' + saved.join('、'))
            if (encoderChanged) bits.push('文本编码器已更新')
            flash(bits.join('；'), c.ok)
            presetDrafts.current = {}
            setPresetForm(null)
          } catch (error) {
            setPresetForm(Object.assign({}, form, { saving: false, error: String(error.message || error) }))
          }
        })
      }

      const openSettings = () => run(async () => {
        const info = await call('GET', '/settings')
        setSettingsForm({
          exe: info.settings.exe || '',
          modelsDir: info.settings.modelsDir || '',
          comfyDir: info.settings.comfyDir || '',
          textEncoder: info.settings.textEncoder || '',
          effective: info.effective || {}, detected: info.detected || {},
          saving: false, error: '',
        })
      })

      const persistSettings = (form) => {
        run(async () => {
          setSettingsForm(Object.assign({}, form, { saving: true, error: '' }))
          try {
            await call('POST', '/settings', {
              exe: form.exe, modelsDir: form.modelsDir, comfyDir: form.comfyDir, textEncoder: form.textEncoder,
            })
            flash('路径已保存，已重新扫描', c.ok)
            setSettingsForm(null)
          } catch (error) {
            setSettingsForm(Object.assign({}, form, { saving: false, error: String(error.message || error) }))
          }
        })
      }
      const saveSettings = () => {
        const form = settingsForm
        if (!form) return
        const models = String(form.modelsDir || '').trim()
        const comfy = String(form.comfyDir || '').trim()
        // A common first-run mistake: putting ComfyUI's models folder in the
        // general "Model directory" field. Tela only scans the given root's
        // flat vae/ folder, while ComfyUI keeps the VAEs in subfolders.
        if (models && !comfy && /comfy/i.test(models)) {
          setComfyDirHint(form)
          return
        }
        persistSettings(form)
      }

      const installTela = (dir) => run(async () => {
        setInstallingTela(true)
        try {
          const out = await call('POST', '/install-tela', dir ? { dir } : {})
          flash('tela 已安装：v' + (out.version || '?'), c.ok)
        } finally {
          setInstallingTela(false)
        }
      })

      const pickTela = () => run(async () => {
        const out = await call('POST', '/pick-file', { kind: 'all' })
        if (out && out.path) {
          await call('POST', '/settings', { exe: out.path })
          flash('已选择 tela.exe', c.ok)
        }
      })

      const cancelInstall = () => run(async () => {
        await call('POST', '/install-tela/cancel', {})
        flash('正在取消安装…', c.warn)
      })

      const installFfmpeg = () => run(async () => {
        await call('POST', '/install-ffmpeg', {})
        flash('ffmpeg 已安装', c.ok)
      })

      const cancelFfmpeg = () => run(async () => {
        await call('POST', '/install-ffmpeg/cancel', {})
        flash('正在取消安装 ffmpeg…', c.warn)
      })

      const clearDraftsNow = () => {
        try {
          window.localStorage.removeItem(DRAFT_KEY)
          window.localStorage.removeItem(REMAKE_KEY)
          window.localStorage.removeItem(SCENE_KEY)
          window.localStorage.removeItem(LONG_KEY)
        } catch { /* storage blocked */ }
        const blank = () => ({ version: 2, shots: [newShot()] })
        setDrafts({ fl: blank(), ref: blank() })
        setSlot(null)
        setRemakeGuide('')
        setRemakeGuideFrames(0)
        setRemakeGuideFps(0)
        setRemakeGuideSeconds(0)
        setRemakeGuideW(0)
        setRemakeGuideH(0)
        setRemakeRefs([])
        setRemakePrompt('')
        setRemakeAspect('auto')
        setRemakeMP('0.38')
        setRemakeBase('')
        setRemakeBaseAt('0')
        setRemakeBaseFrame(0)
        setRemakeTool(null)
        setRemakeToolResult(null)
        setRemakeUpload(null)
        setSceneGuide('')
        setSceneFrames(0)
        setSceneFps(0)
        setSceneSeconds(0)
        setScenePxW(0)
        setScenePxH(0)
        setSceneRefs([])
        setScenePrompt('')
        setSceneAspect('auto')
        setSceneMP('0.38')
        setSceneUpload(null)
        setUpscaleSel({})
        setUpscaleExtra([])
        setSelected({})
        setLongForm(freshLongForm())
        setZoom(null)
        setClearOpen(false)
        flash('草稿已清空，配置和文件没动', c.ok)
      }

      const softRefresh = () => run(async () => {
        await refresh()
        if (tab === 'upscale') setUpscalers(null)
        if (tab === 'outputs') {
          const info = await call('GET', '/outputs?page=' + page + '&size=50')
          setClips(info.outputs || [])
          setPageInfo({ page: info.page || 1, pages: info.pages || 1, total: info.total || 0 })
          if (info.page !== page) setPage(info.page)
        }
        flash('已刷新当前数据', c.ok)
      })

      // Pull the last frame of a finished clip and start the next shot with it:
      // as the first frame (首尾帧) or as reference image 1 (参考图).
      const continueFromFrame = (sourcePath, target) => run(async () => {
        const out = await call('POST', '/extract-last-frame', { path: sourcePath, lang: uiLang })
        setDrafts((prev) => {
          const bucket = prev[target] || { version: 2, shots: [] }
          const shots = Array.isArray(bucket.shots) ? bucket.shots : []
          const previous = shots[shots.length - 1]
          const fresh = newShot()
          if (previous) {
            for (const key of ['ratio', 'mp', 'seconds', 'audio', 'manual', 'sizeText', 'framesText']) {
              if (previous[key] !== undefined) fresh[key] = previous[key]
            }
          }
          fresh.seed = '-1'
          fresh.name = ''
          if (target === 'ref') fresh.ref1 = out.path
          else fresh.first = out.path
          return Object.assign({}, prev, {
            [target]: Object.assign({}, bucket, { shots: [fresh].concat(shots) }),
          })
        })
        setTab(target)
        window.setTimeout(() => {
          let node = columnRef.current
          while (node) {
            if (node.scrollHeight > node.clientHeight + 4) { node.scrollTop = 0; break }
            node = node.parentElement
          }
        }, 60)
        flash(target === 'ref'
          ? '已新建参考图镜头（在最上面）：参考图 1 = 上段尾帧，填好提示词再生成'
          : '已新建首尾帧镜头（在最上面）：首帧 = 上段尾帧，填好提示词再生成', c.ok)
      })

      const moveMerge = (index, delta) => setMergeList((prev) => {
        if (!prev) return prev
        const next = prev.slice()
        const to = index + delta
        if (to < 0 || to >= next.length) return prev
        const item = next.splice(index, 1)[0]
        next.splice(to, 0, item)
        return next
      })

      const removeMerge = (index) => setMergeList((prev) => (prev ? prev.filter((_, at) => at !== index) : prev))

      const confirmMerge = () => {
        const paths = mergeList
        if (!paths || paths.length < 2) return
        run(async () => {
          const out = await call('POST', '/concat', {
            paths, name: defaultNamePrefix('long') + shortStamp(),
          })
          setMergeList(null)
          setSelected({})
          const info = await call('GET', '/outputs?page=' + page + '&size=50')
          setClips(info.outputs || [])
          setPageInfo({ page: info.page || 1, pages: info.pages || 1, total: info.total || 0 })
          if (info.page !== page) setPage(info.page)
          flash('已合并：' + out.name + (out.mode === 'reencode' ? '（参数不一致，已重新编码）' : '（无损拼接）'), c.ok)
        })
      }

      const startLongFilm = () => run(async () => {
        const segments = longForm.segments || []
        if (segments.length < 2) throw new Error('长视频至少需要 2 个片段')
        for (let i = 0; i < segments.length; i += 1) {
          if (!String(segments[i].prompt || '').trim()) throw new Error('第 ' + (i + 1) + ' 段还没有提示词')
        }
        const shots = segments.map((segment, index) => {
          const shot = Object.assign({}, segment, {
            ratio: longForm.ratio, mp: longForm.mp, audio: longForm.audio,
            manual: false, sizeText: '', framesText: '',
          })
          return {
            source: segment.id, name: '',
            prompt: shot.prompt,
            first: index === 0 ? String(longForm.first || '') : '',
            last: '',
            size: sizeFor(shot), frames: framesFor(shot), seed: '-1', audio: longForm.audio || 'generate',
          }
        })
        await call('POST', '/long-film/start', {
          shots,
          name: longForm.name || (uiLang === 'en' ? defaultNamePrefix('long') + shortStamp() : ''),
          lang: uiLang,
        })
        flash('长视频开始生成', c.ok)
      })

      const cancelLongFilm = () => run(async () => {
        await call('POST', '/long-film/cancel', {})
        flash('已请求停止：当前这段跑完后会停', c.warn)
      })

      const uploadLongFirst = (file) => run(async () => {
        if (!file) throw new Error('没有读到文件')
        const payload = await uploadWithProgress(file, () => undefined)
        setLongForm((prev) => Object.assign({}, prev, { first: payload.path || payload.name || '' }))
        flash('已上传第 1 段首帧', c.ok)
      })

      const longWriteSegments = (withFirst) => run(async () => {
        const idea = String(longForm.idea || '').trim()
          || (withFirst ? '根据第 1 段首帧画面，写 ' + longForm.segments.length + ' 个连续片段的故事。' : '')
        if (!idea) throw new Error('先在「整体想法」里写一句或一段故事')
        if (withFirst && !longForm.first) throw new Error('先上传「第 1 段首帧」')
        if (longForm.segments.length < 2) throw new Error('至少要有 2 个片段')
        setLongPromptBusy(true)
        try {
          const out = await call('POST', '/long-video/prompt', {
            idea,
            durations: longForm.segments.map((seg) => Number(seg.seconds) || 5),
            first: withFirst ? longForm.first : '',
          })
          setLongForm((prev) => Object.assign({}, prev, { master: out.text || '' }))
          flash('已写好分段长文'
            + (out.note ? '（' + out.note + '）' : (withFirst && out.images ? '（已读取首帧图片）' : ''))
            + '，检查后点下面的「拆分到片段」', out.note ? c.warn : c.ok)
        } finally {
          setLongPromptBusy(false)
        }
      })

      const splitLongMaster = () => {
        try {
          const parts = parseLongSegments(longForm.master)
          if (!parts.length) throw new Error('没有找到「片段1：」「片段2：」这样的分段标记')
          if (parts.length < 2) throw new Error('至少要拆出 2 个片段')
          setLongForm((prev) => {
            const old = prev.segments || []
            const fallbackSeconds = old[0] && Number(old[0].seconds) ? old[0].seconds : 5
            const segments = parts.map((prompt, index) => {
              const previous = old[index]
              return {
                id: previous ? previous.id : freshShotId(),
                prompt,
                seconds: previous && previous.seconds !== undefined ? previous.seconds : fallbackSeconds,
              }
            })
            return Object.assign({}, prev, { segments })
          })
          flash('已拆分 ' + parts.length + ' 段，填进下面的片段提示词框', c.ok)
        } catch (error) {
          flash(String((error && error.message) || error), c.error)
        }
      }

      const patchLongSegment = (id, patch) => setLongForm((prev) => Object.assign({}, prev, {
        segments: prev.segments.map((seg) => (seg.id === id ? Object.assign({}, seg, patch) : seg)),
      }))

      const addLongSegment = () => setLongForm((prev) => {
        const last = prev.segments[prev.segments.length - 1]
        return Object.assign({}, prev, {
          segments: prev.segments.concat([newLongSegment(last ? last.seconds : 5)]),
        })
      })

      const setLongSegmentCount = (value) => {
        const raw = Math.max(2, Math.min(12, Math.round(Number(value) || longForm.segments.length)))
        const current = longForm.segments
        if (raw === current.length) return
        if (raw > current.length) {
          const last = current[current.length - 1]
          const extra = []
          for (let i = current.length; i < raw; i += 1) extra.push(newLongSegment(last ? last.seconds : 5))
          setLongForm((prev) => Object.assign({}, prev, { segments: prev.segments.concat(extra) }))
          return
        }
        const removed = current.slice(raw)
        if (removed.some((seg) => String(seg.prompt || '').trim())) {
          flash('后面还有填了提示词的片段；先在片段列表里清空或删除，再减少片段数量', c.warn)
          return
        }
        setLongForm((prev) => Object.assign({}, prev, { segments: prev.segments.slice(0, raw) }))
      }

      const setAllLongSeconds = (value) => {
        const raw = String(value || '').trim()
        if (!raw) return
        setLongForm((prev) => Object.assign({}, prev, {
          segments: prev.segments.map((seg) => Object.assign({}, seg, { seconds: raw })),
        }))
      }

      const removeLongSegment = (id) => setLongForm((prev) => (prev.segments.length <= 1
        ? prev
        : Object.assign({}, prev, { segments: prev.segments.filter((seg) => seg.id !== id) })))

      const moveLongSegment = (id, delta) => setLongForm((prev) => {
        const index = prev.segments.findIndex((seg) => seg.id === id)
        const to = index + delta
        if (index < 0 || to < 0 || to >= prev.segments.length) return prev
        const segments = prev.segments.slice()
        const item = segments.splice(index, 1)[0]
        segments.splice(to, 0, item)
        return Object.assign({}, prev, { segments })
      })

      // A pasted or dropped image is uploaded to the Host, saved under
      // D:\tela\input, and its path lands in the armed shot field.
      const acceptImage = (file, target, allowVideo) => run(async () => {
        if (!file) throw new Error('没有读到文件')
        const video = /^video\//.test(file.type || '') || isVideoPath(file.name)
        if (video && !allowVideo) throw new Error('这个位置只收图片，参考视频请放到「参考图」槽')
        if (!video && file.type && !/^image\//.test(file.type)) {
          throw new Error('只支持图片或视频：' + (file.type || '未知类型'))
        }
        const name = file.name || ('paste-' + Date.now() + '.png')
        const res = await fetch(API + '/upload?name=' + encodeURIComponent(name), {
          method: 'POST',
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file,
        })
        const payload = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(payload.error || ('上传失败 HTTP ' + res.status))
        const dest = target || pasteSlot()
        if (!dest) throw new Error('没有可以放置图片的位置')
        patchShot(dest.shotId, { [dest.field]: payload.path })
        flash((isVideoPath(payload.path) ? '视频' : '图片') + '已存入输入文件夹')
      })

      // The field you clicked takes the paste; with nothing selected yet, fill the
      // first empty field of the first shot that still has room.
      // Voice references travel the same upload path as images; the Host stores
      // them under D:\tela\input and returns the absolute path the draft keeps.
      const acceptAudio = (file, target) => run(async () => {
        if (!file) throw new Error('没有读到文件')
        if (!/\.(wav|mp3|flac|ogg|m4a)$/i.test(file.name || '')) {
          throw new Error('只支持 wav / mp3 / flac / ogg / m4a')
        }
        const name = file.name || ('audio-' + Date.now() + '.wav')
        const response = await fetch(API + '/upload?name=' + encodeURIComponent(name), {
          method: 'POST',
          headers: { 'Content-Type': file.type || 'audio/wav' },
          body: file,
        })
        const payload = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(payload.error || ('上传失败 HTTP ' + response.status))
        if (!target) throw new Error('没有可以放置音频的位置')
        patchShot(target.shotId, { [target.field]: payload.path })
        flash('音频已存入输入文件夹')
      })

      const emptyRefField = (shot) => {
        for (let index = 1; index <= 9; index += 1) {
          if (!shot['ref' + index]) return 'ref' + index
        }
        return 'ref9'
      }
      const pasteSlot = () => {
        if (slot) return slot
        // In the reference tab the visible slots are the ref ones; filling an
        // invisible `first` field would swallow the file silently.
        if (tab === 'ref') {
          const shot = form.shots[0]
          return shot ? { shotId: shot.id, field: emptyRefField(shot) } : null
        }
        for (const shot of form.shots) {
          if (!shot.first) return { shotId: shot.id, field: 'first' }
          if (!shot.last) return { shotId: shot.id, field: 'last' }
        }
        return form.shots[0] ? { shotId: form.shots[0].id, field: 'first' } : null
      }

      const onPaste = (event) => {
        const items = event.clipboardData && event.clipboardData.items
        if (!items) return
        for (const item of items) {
          if (item.kind !== 'file') continue
          const file = item.getAsFile()
          if (!file) continue
          const video = /^video\//.test(file.type || '') || isVideoPath(file.name)
          if (!video && !/^image\//.test(file.type || '')) continue
          const dest = slot || pasteSlot()
          if (video && !(dest && String(dest.field).startsWith('ref'))) {
            flash('视频只能放在「参考图」槽，切到参考图页签再粘贴', c.warn)
            return
          }
          event.preventDefault()
          acceptImage(file, dest, video)
          return
        }
      }

      const onDrop = (event) => {
        event.preventDefault()
        const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
        if (!file) return
        const dest = slot || pasteSlot()
        const allowVideo = Boolean(dest && String(dest.field).startsWith('ref'))
        acceptImage(file, dest, allowVideo)
      }

      const imageField = (shot, field, label) => {
        const key = shot.id + ':' + field
        const allowVideo = field.startsWith('ref')
        if (allowVideo && isVideoPath(shot[field])) {
          return h(VideoSlot, {
            label,
            file: shot[field],
            onPlay: () => setPlaying({
              name: String(shot[field]).split(/[\\/]/).pop(),
              url: API + '/clip?path=' + encodeURIComponent(shot[field]),
              saved: false,
              path: shot[field],
            }),
            onClear: () => patchShot(shot.id, { [field]: '' }),
          })
        }
        return h(ImageSlot, {
          label,
          file: shot[field],
          dims: dims[key],
          active: Boolean(slot && slot.shotId === shot.id && slot.field === field),
          onSelect: () => setSlot({ shotId: shot.id, field }),
          onFile: (file) => acceptImage(file, { shotId: shot.id, field }, allowVideo),
          onOpen: () => setZoom({ path: shot[field] }),
          onMeta: (w, hh) => setDims((prev) => Object.assign({}, prev, { [key]: w + '×' + hh })),
          onClear: () => patchShot(shot.id, { [field]: '' }),
          accept: allowVideo ? 'image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm' : undefined,
        })
      }

      // Two different jobs on the same box: `format` only restructures and
      // translates what is already written; `expand` invents the missing detail.
      const runPrompt = (shot, mode, pipeline) => run(async () => {
        const idea = shot.prompt.trim()
        if (!idea) {
          throw new Error(mode === 'format'
            ? '先把要转换的文字写进提示词框'
            : '先在提示词框里写一句话，比如「两个人在夕阳下接吻」')
        }
        setPromptBusy({ shotId: shot.id, mode })
        try {
          const out = await call('POST', '/prompt', {
            idea, seconds: framesFor(shot) / FPS, mode,
            first: shot.first || '', last: shot.last || '',
            // The tab id is 'ref'; the Host wants the pipeline name.
            pipeline: (pipeline === 'ref' || pipeline === 'ref2va') ? 'ref2va' : 'fl2va',
            refs: (pipeline === 'ref' || pipeline === 'ref2va')
              ? ['ref1', 'ref2', 'ref3', 'ref4', 'ref5', 'ref6', 'ref7', 'ref8', 'ref9'].map((key) => shot[key]).filter(Boolean)
              : [],
            audios: (pipeline === 'ref' || pipeline === 'ref2va')
              ? ['audio1', 'audio2', 'audio3', 'audio4'].map((key) => shot[key]).filter(Boolean)
              : [],
          })
          setUndoMap((prev) => Object.assign({}, prev, { [shot.id]: shot.prompt }))
          patchShot(shot.id, { prompt: out.text })
          flash(
            (mode === 'format' ? '已转成 H3 格式 · ' : '已扩写 · ') + (out.model || '模型')
              + (out.images ? ' · 读取 ' + out.images + ' 张图/帧' : ' · 未读取任何图片')
              + (out.note ? ' · ' + out.note : ''),
            (out.note || !out.images) ? c.warn : c.ok,
          )
        } finally {
          setPromptBusy(null)
        }
      })

      // Read-only: never replaces the binary, just compares versions.
      const checkUpdate = () => run(async () => {
        setCheckingUpdate(true)
        try {
          const info = await call('GET', '/update')
          if (info.error) throw new Error('检查失败：' + info.error)
          if (!info.installed) throw new Error('读不到本地 tela 版本')
          flash(info.upToDate
            ? '已是最新 v' + info.installed
            : '发现新版本 v' + info.latest + '（当前 v' + info.installed + '）')
        } finally {
          setCheckingUpdate(false)
        }
      })

      const scanTela = async () => {
        setScanning(true)
        try {
          const result = await call('POST', '/scan')
          const detected = result.detected || {}
          if (!detected.exe) {
            flash('没有找到 tela.exe，请先安装 tela', c.error)
            return
          }
          const missing = (detected.effective && detected.effective.missing) || []
          flash(missing.length
            ? '找到 tela ' + detected.version + '，但缺 ' + missing.join('、')
            : '环境就绪：tela ' + detected.version, missing.length ? c.warn : c.ok)
        } finally {
          setScanning(false)
          refresh()
        }
      }

      const engine = state ? state.engine : { status: 'stopped', canSubmit: false, healthOnline: false, version: '', port: 0, exe: '', preset: '', models: '', health: null }
      const jobs = state ? state.jobs : []
      const outputs = state ? state.outputs : []
      const log = state ? state.log : []

      const longFilmInfo = (state && state.longFilm) || {
        running: false, stage: '', index: 0, total: 0, clips: [], error: '',
        output: '', outputName: '', currentJobId: '', cancelRequested: false, cancelled: false, mode: '',
      }
      const longFilmJob = longFilmInfo.currentJobId
        ? jobs.find((job) => job.id === longFilmInfo.currentJobId)
        : null
      const longFilmFinishedAt = longFilmInfo.finishedAt || 0
      React.useEffect(() => {
        if (!longFilmFinishedAt) return undefined
        // quickState does not carry the output list; refresh once the run ends
        // so the finished long video shows up in the record area.
        refresh()
        return undefined
      }, [longFilmFinishedAt, refresh])
      const longShotOf = (segment) => Object.assign({}, segment, {
        ratio: longForm.ratio, mp: longForm.mp, audio: longForm.audio,
        manual: false, sizeText: '', framesText: '',
      })
      const longPromptMissing = longForm.segments.findIndex((seg) => !String(seg.prompt || '').trim())
      const longProblems = []
      if (longForm.segments.length < 2) longProblems.push('至少需要 2 个片段')
      if (longPromptMissing >= 0) longProblems.push('第 ' + (longPromptMissing + 1) + ' 段还没有提示词')
      const longStartBlocked = Boolean(longFilmInfo.running) || longProblems.length > 0 || !engine.canSubmit
      const smallAction = {
        padding: '5px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
        border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
      }
      const longTextArea = {
        width: '100%', minHeight: 130, padding: '8px 10px', borderRadius: 8, fontSize: 13,
        fontFamily: mono, color: c.text, background: c.layer1,
        border: '1px solid ' + c.borderStrong, resize: 'vertical', boxSizing: 'border-box',
      }
      const segmentAction = {
        padding: '4px 10px', borderRadius: 7, fontSize: 11.5, cursor: 'pointer',
        border: '1px solid ' + c.borderStrong, background: c.layer1, color: c.text,
      }
      const longSectionStyle = {
        border: '1px solid ' + c.borderStrong, borderRadius: 12, background: c.layer1,
        boxShadow: '0 1px 3px rgba(0,0,0,0.07)', padding: 14, display: 'grid', gap: 10,
      }
      const longPrimary = {
        padding: '8px 18px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
        border: '1px solid transparent', background: c.brand, color: 'var(--dsw-alias-bg-base)',
        fontWeight: 600,
      }
      const longSectionTitle = (number, title, hint) => h('div', {
        style: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' },
      },
      h('span', { style: { fontSize: 13, fontWeight: 600, color: c.text } }, number + '. ' + title),
      hint ? h('span', { style: { fontSize: 11.5, color: c.text2 } }, hint) : null)
      const longSecondValues = longForm.segments.map((seg) => String(seg.seconds))
      const longUniformSeconds = longSecondValues.every((value) => value === longSecondValues[0])
        ? longSecondValues[0] : ''
      const longTotalSeconds = longForm.segments
        .reduce((sum, seg) => sum + framesFor(longShotOf(seg)) / 24, 0)
      const finishedLongVideos = (outputs || [])
        .filter((file) => (file.meta && file.meta.source === 'long-video')
          || /^(?:长视频|long-video)-\d{4}-\d{4}(?:_\d+)?\.mp4$/i.test(String(file.name || '')))
        .slice(0, 1)
      const longVideoView = () => h('div', { style: { display: 'grid', gap: 14 } },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' } },
          h('div', { style: { fontSize: 14, fontWeight: 600, color: c.text } }, '长视频'),
          h('div', { style: { fontSize: 11.5, color: c.text2 } }, '多段自动串行生成，最后拼成一条；需要引擎使用首尾帧 / FL2VA 预设')),
        pipelineMismatch ? h('div', {
          style: {
            display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap',
            padding: '10px 14px', borderRadius: 10,
            border: '1px solid ' + c.warn, background: c.layer1,
          },
        },
        h('span', { style: { fontSize: 12.5, color: c.warn, lineHeight: 1.7 } },
          (engine.status === 'ready' ? '引擎现在跑的是别的功能' : '引擎还没启动')
          + '：要用 ' + wantLabel + '，点右边按钮'
          + (engine.status === 'ready' ? '换过去，引擎会重启（约 30 秒）' : '启动（约 30 秒）')
          + '。第一次用的话，先点上面的「配置模型」。'),
        h('div', { style: { flex: 1 } }),
        presetForPipeline ? button(switching ? '切换中…' : '切换并重启',
          () => switchPipeline(presetForPipeline), { primary: true, disabled: switching || busy })
          : h('span', { style: { fontSize: 11.5, color: c.text2 } },
              '没找到' + wantLabel + '的模型配置，去启动引擎下方选择功能和模型，并启动引擎')) : null,
        h('section', { style: longSectionStyle },
          longSectionTitle(1, '首帧图与整体想法', '第 1 段可以只用文字，也可以用一张图当开头；后面的片段自动接上一段的最后一帧'),
          h('div', { style: { display: 'flex', gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' } },
            h('div', { style: { flex: '0 0 auto', display: 'grid', gap: 6 } },
              h(ImageSlot, {
              label: '第 1 段首帧（可选）',
              file: longForm.first,
              active: longSlot,
              onSelect: () => setLongSlot(true),
                onFile: uploadLongFirst,
                onOpen: () => { if (longForm.first) setZoom({ path: longForm.first }) },
                onMeta: () => undefined,
                onClear: () => setLongForm((prev) => Object.assign({}, prev, { first: '' })),
              }),
              h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.7, maxWidth: 190 } },
                '可选：不传图就是纯文字生成。拖入、点击上传、Ctrl+V 粘贴都可以；后面的片段自动接上一段最后一帧。')),
            h('div', { style: { flex: '1 1 340px', minWidth: 280, display: 'grid', gap: 8 } },
              field('名称（可选）', input({
                value: longForm.name,
                placeholder: '比如：雨夜街头；留空自动用时间命名',
                onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { name: event.target.value })),
              })),
              h('div', { style: { display: 'grid', gap: 6 } },
                h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '整体想法（你写一句或一段故事）'),
                h('textarea', {
                  value: longForm.idea,
                  placeholder: '比如：一个女生在雨夜街头等人，看到男生走来，两人一起转身离开。',
                  onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { idea: event.target.value })),
                  style: Object.assign({}, longTextArea, { minHeight: 76 }),
                })),
              h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 } },
                field('片段数量（2–12）', h(NumberBox, {
                  min: 2, max: 12, step: 1, value: longForm.segments.length, onCommit: setLongSegmentCount,
                })),
                field('每段时长（秒）', h(NumberBox, {
                  min: 0.2, max: 60, step: 0.1, value: longUniformSeconds,
                  placeholder: longUniformSeconds === '' ? '各段不同' : '',
                  onCommit: setAllLongSeconds,
                }))),
              h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.7 } },
                '共 ' + longForm.segments.length + ' 段 · 总时长约 ' + longTotalSeconds.toFixed(2)
                  + ' 秒；每段 0.2–60 秒（建议 5–15 秒）；AI 会按这里的段数和时长写，整体想法里不用再写段数或总时长'),
              h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
                h('button', {
                  type: 'button',
                  disabled: longPromptBusy || !String(longForm.idea || '').trim() || longForm.segments.length < 2,
                  onClick: () => longWriteSegments(false),
                  style: Object.assign({}, longPrimary, {
                    opacity: longPromptBusy || !String(longForm.idea || '').trim() || longForm.segments.length < 2 ? 0.45 : 1,
                    cursor: longPromptBusy || !String(longForm.idea || '').trim() || longForm.segments.length < 2 ? 'default' : 'pointer',
                  }),
              }, longPromptBusy ? 'AI 正在写…' : '纯文字 AI 写长文'),
                h('button', {
                  type: 'button',
                  disabled: longPromptBusy || !longForm.first || longForm.segments.length < 2,
                  onClick: () => longWriteSegments(true),
                  title: longForm.first ? '把第 1 段首帧发给 AI，让第 1 段提示词与这张图一致' : '先上传第 1 段首帧',
                  style: Object.assign({}, longPrimary, {
                    opacity: longPromptBusy || !longForm.first || longForm.segments.length < 2 ? 0.45 : 1,
                    cursor: longPromptBusy || !longForm.first || longForm.segments.length < 2 ? 'default' : 'pointer',
                  }),
                }, longPromptBusy ? 'AI 正在写…' : 'AI 根据首帧写长文'),
                h('span', { style: { fontSize: 11.5, color: c.text2 } },
                  '台词保留原文语言，不翻译'))),
            )),
        h('section', { style: longSectionStyle },
          longSectionTitle(2, '分段长文与画面设置', '先检查或手动修改长文，再设置全片共用的画面参数'),
          h('div', { style: { display: 'grid', gap: 6 } },
            h('span', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '分段长文（每段以「片段1：」「片段2：」开头）'),
            h('textarea', {
              value: longForm.master,
              placeholder: 'AI 写完后会出现在这里，也可以自己写 / 修改：\n片段1：\nintegrated_multimodal_description: ...\n\n片段2：\n...',
              onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { master: event.target.value })),
              style: Object.assign({}, longTextArea, { minHeight: 190 }),
            })),
          h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12, alignItems: 'end' } },
            field('画面比例', h('select', {
              value: longForm.ratio,
              onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { ratio: event.target.value })),
              style: {
                padding: '7px 10px', borderRadius: 8, fontSize: 13, color: c.text,
                background: c.layer1, border: '1px solid ' + c.borderStrong, boxSizing: 'border-box',
              },
            }, RATIOS.map(([label]) => h('option', { key: label, value: label }, label)))),
            field('清晰度（MP）', input({
              type: 'number', step: '0.1', min: '0.1', value: longForm.mp,
              onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { mp: event.target.value })),
            })),
            field('音频', h('select', {
              value: longForm.audio,
              onChange: (event) => setLongForm((prev) => Object.assign({}, prev, { audio: event.target.value })),
              style: {
                padding: '7px 10px', borderRadius: 8, fontSize: 13, color: c.text,
                background: c.layer1, border: '1px solid ' + c.borderStrong, boxSizing: 'border-box',
              },
            }, [['generate', '生成音频'], ['none', '无音频']].map(([value, label]) => h('option', { key: value, value }, label))))),
          h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.7 } },
            '画面比例 / 清晰度 / 音频 是全片共用的；每一段的时长在下面的片段卡片里单独设置。')),
        h('section', { style: longSectionStyle },
          longSectionTitle(3, '拆分并编辑片段', '把长文拆成片段，检查后一次性生成整条长视频'),
          h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' } },
            h('button', {
              type: 'button', disabled: !String(longForm.master || '').trim(), onClick: splitLongMaster,
              style: Object.assign({}, longPrimary, {
                padding: '9px 22px', fontSize: 14,
                opacity: !String(longForm.master || '').trim() ? 0.45 : 1,
                cursor: !String(longForm.master || '').trim() ? 'default' : 'pointer',
              }),
            }, '拆分长文到片段'),
            h('span', { style: { fontSize: 11.5, color: c.text2 } },
              '点一下，自动拆成片段并填到下面的提示词框')),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('div', { style: { fontSize: 12.5, fontWeight: 600, color: c.text } }, '片段列表'),
            h('div', { style: { fontSize: 11.5, color: c.text2, flex: 1 } }, '共 ' + longForm.segments.length + ' 段的 H3 三段式提示词'),
            h('button', { type: 'button', onClick: addLongSegment, style: smallAction }, '添加片段')),
          h('div', { style: { display: 'grid', gap: 10 } },
            longForm.segments.map((segment, index) => {
              const shot = longShotOf(segment)
              const frames = framesFor(shot)
              return h('div', {
                key: segment.id,
                style: {
                  border: '1px solid ' + c.border, borderRadius: 10, background: c.layer1,
                  padding: 10, display: 'grid', gap: 8,
                },
              },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                h('span', { style: { fontSize: 12.5, fontWeight: 600, color: c.text } }, '片段 ' + (index + 1)),
                index === 0
                  ? h('span', { style: { fontSize: 11, color: c.text2 } },
                    longForm.first ? '首帧：已上传' : '首帧：不用（纯文字开头）')
                  : h('span', { style: { fontSize: 11, color: c.text2 } }, '首帧：自动接上一段尾帧'),
                h('div', { style: { flex: 1 } }),
                h('button', {
                  type: 'button', disabled: index === 0, onClick: () => moveLongSegment(segment.id, -1),
                  style: Object.assign({}, segmentAction, {
                    opacity: index === 0 ? 0.4 : 1, cursor: index === 0 ? 'default' : 'pointer',
                  }),
                }, '上移'),
                h('button', {
                  type: 'button', disabled: index === longForm.segments.length - 1,
                  onClick: () => moveLongSegment(segment.id, 1),
                  style: Object.assign({}, segmentAction, {
                    opacity: index === longForm.segments.length - 1 ? 0.4 : 1,
                    cursor: index === longForm.segments.length - 1 ? 'default' : 'pointer',
                  }),
                }, '下移'),
                h('button', { type: 'button', onClick: () => removeLongSegment(segment.id), style: segmentAction }, '删除')),
              h('div', { style: { display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' } },
                field('时长（秒）', h(NumberBox, {
                  min: 0.2, max: 60, step: 0.1, value: segment.seconds,
                  onCommit: (number) => patchLongSegment(segment.id, { seconds: number }),
                })),
                h('span', { style: { fontSize: 11.5, color: c.text2, paddingBottom: 8 } },
                  '实际 ' + frames + ' 帧 / ' + (frames / 24).toFixed(2) + ' 秒；提示词时间范围要写到 '
                    + (frames / 24).toFixed(2) + ' s')),
              h('textarea', {
                value: segment.prompt,
                placeholder: '标准 H3 三段式提示词；可用上面的 AI 写成长文再拆分，也可以直接粘贴',
                onChange: (event) => patchLongSegment(segment.id, { prompt: event.target.value }),
                style: Object.assign({}, longTextArea, { minHeight: 140 }),
              }))
            })),
          h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.7 } },
            '顺序就是拼接顺序；每段时长可单独改。尺寸、比例、音频全体共用，尺寸或编码不一致时会自动重新编码合并。')),
        h('section', { style: longSectionStyle },
          longSectionTitle(4, '正在生成 / 已完成的视频', '下面的列表会随生成进度自动更新'),
          !longFilmInfo.running ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            h('button', {
              type: 'button', disabled: longStartBlocked, onClick: startLongFilm,
              style: Object.assign({}, longPrimary, {
                opacity: longStartBlocked ? 0.45 : 1,
                cursor: longStartBlocked ? 'default' : 'pointer',
              }),
            }, '开始生成长视频'),
            longProblems.length ? h('span', { style: { fontSize: 11.5, color: c.text2 } }, longProblems.join('；')) : null,
        !engine.canSubmit ? h('span', { style: { fontSize: 11.5, color: c.text2 } },
          engine.status === 'starting' ? '引擎加载中' : '先启动引擎') : null) : null,
          longFilmInfo.running ? h('div', {
            style: {
              padding: '10px 12px', borderRadius: 10, border: '1px solid ' + c.borderStrong,
              background: c.layer2, display: 'grid', gap: 8,
            },
          },
          h('div', { style: { fontSize: 12.5, fontWeight: 600, color: c.text } },
            '正在跑：' + (longFilmInfo.stage || '准备') + '（'
              + Math.min(longFilmInfo.index + 1, longFilmInfo.total || 1) + ' / ' + (longFilmInfo.total || 0) + '）'),
          longFilmJob ? h('div', { style: { fontSize: 11.5, color: c.text2, fontFamily: mono } },
            '当前任务 ' + (longFilmJob.status || '') + ' · ' + Math.round(longFilmJob.progress || 0) + '%'
              + (longFilmJob.error ? ' · ' + longFilmJob.error : '')) : null,
          h('div', { style: { fontSize: 11.5, color: c.text2 } },
            '已完成 ' + (longFilmInfo.clips || []).length + ' 段'
              + (longFilmInfo.cancelRequested ? ' · 已请求停止（当前段跑完后停）' : '')),
          h('div', { style: { display: 'flex', gap: 8 } },
            h('button', {
              type: 'button', disabled: Boolean(longFilmInfo.cancelRequested), onClick: cancelLongFilm,
              style: Object.assign({}, smallAction, {
                opacity: longFilmInfo.cancelRequested ? 0.45 : 1,
                cursor: longFilmInfo.cancelRequested ? 'default' : 'pointer',
              }),
            }, '停止长视频'))) : null,
          !longFilmInfo.running && (longFilmInfo.stage || longFilmInfo.error || longFilmInfo.output)
            ? h('div', {
              style: {
                padding: '10px 12px', borderRadius: 10, border: '1px solid ' + c.borderStrong,
                background: c.layer2, display: 'grid', gap: 8,
              },
            },
            longFilmInfo.error ? h('div', { style: { fontSize: 12, color: c.error } }, '失败：' + longFilmInfo.error) : null,
            longFilmInfo.cancelled ? h('div', { style: { fontSize: 12, color: c.warn } },
              '已停止；已经完成的段落保留在视频库。') : null,
            longFilmInfo.output ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
              h('span', { style: { fontSize: 12, color: c.text } },
                '已合并：' + (longFilmInfo.outputName || String(longFilmInfo.output).split(/[\\/]/).pop())
                  + (longFilmInfo.mode === 'reencode' ? '（参数不一致，已重新编码）' : (longFilmInfo.mode === 'copy' ? '（无损拼接）' : ''))),
              h('button', {
                type: 'button',
                onClick: () => setPlaying({
                  name: longFilmInfo.outputName || '长视频',
                  url: API + '/clip?path=' + encodeURIComponent(longFilmInfo.output),
                  saved: true, path: longFilmInfo.output,
                }),
                style: longPrimary,
              }, '播放长视频'),
              h('button', {
                type: 'button',
                onClick: () => run(async () => { await call('POST', '/reveal', { path: longFilmInfo.output }) }),
                style: smallAction,
              }, '在文件夹中查看')) : null) : null,
          h('div', { style: { display: 'grid', gap: 6 } },
            h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '已完成的长视频'),
            finishedLongVideos.length
              ? finishedLongVideos.map((file) => h('div', {
                key: file.path,
                style: {
                  display: 'flex', alignItems: 'center', gap: 8, padding: '5px 8px', borderRadius: 8,
                  border: '1px solid ' + c.border, background: c.layer2, fontSize: 12,
                },
              },
              h('span', {
                title: file.path,
                style: {
                  flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap', fontFamily: mono, color: c.text,
                },
              }, file.name),
              h('span', { style: { fontSize: 11, color: c.text2, whiteSpace: 'nowrap' } },
                file.at ? new Date(file.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''),
              h('button', {
                type: 'button',
                onClick: () => setPlaying({
                  name: file.name, url: API + '/clip?path=' + encodeURIComponent(file.path),
                  saved: true, path: file.path,
                }),
                style: segmentAction,
              }, '播放'),
              h('button', {
                type: 'button',
                onClick: () => run(async () => { await call('POST', '/reveal', { path: file.path }) }),
                style: segmentAction,
              }, '文件夹')))
              : h('div', { style: { fontSize: 11.5, color: c.text2 } }, '还没有完成的长视频'))
        )
      )

      // One click, one clip: the segment owns its own submission.
      const submitShot = (shot) => run(async () => {
        if (!shot.prompt.trim()) throw new Error('这一段还没有提示词')
        const refs = ['ref1', 'ref2', 'ref3', 'ref4', 'ref5', 'ref6', 'ref7', 'ref8', 'ref9'].map((key) => shot[key]).filter(Boolean)
        const audios = ['audio1', 'audio2', 'audio3', 'audio4'].map((key) => shot[key]).filter(Boolean)
        await call('POST', '/jobs', {
          name: shot.name || (defaultNamePrefix(tab === 'ref' ? 'ref' : 'fl') + shortStamp()),
          source: shot.id,
          first: shot.first, last: shot.last, prompt: shot.prompt,
          size: sizeFor(shot), frames: framesFor(shot), seed: shot.seed, audio: shot.audio,
          refs, audios,
        })
        flash(new Date().toLocaleTimeString() + ' · 已提交「' + (shot.name || ('片段 ' + (form.shots.indexOf(shot) + 1))) + '」')
      })

      // Reference audio: tela reads a voice clip as `--ref file.wav` and labels it
      // <Audio N> in the prompt, so it needs the same drop affordances as images.
      function AudioSlot({ file, index, onFile, onClear, onPlay }) {
        const [over, setOver] = React.useState(false)
        const [meta, setMeta] = React.useState(null)
        React.useEffect(() => {
          if (!file) { setMeta(null); return undefined }
          let alive = true
          fetch(API + '/audio-meta?path=' + encodeURIComponent(file))
            .then((response) => (response.ok ? response.json() : null))
            .then((info) => { if (alive) setMeta(info) })
            .catch(() => undefined)
          return () => { alive = false }
        }, [file])
        const pick = (input) => {
          const chosen = input && input.files && input.files[0]
          if (chosen) onFile(chosen)
          if (input) input.value = ''
        }
        return h('div', {
          className: 'tw-slot',
          onDragOver: (event) => { event.preventDefault(); setOver(true) },
          onDragLeave: () => setOver(false),
          onDrop: (event) => {
            event.preventDefault()
            event.stopPropagation()
            setOver(false)
            const dropped = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
            if (dropped) onFile(dropped)
          },
          style: {
            display: 'grid', gap: 6, padding: '8px 10px', borderRadius: 10,
            minHeight: 74, alignContent: 'center',
            background: over ? c.layer1 : c.layer2,
            border: '1px ' + (file ? 'solid' : 'dashed') + ' ' + (file ? c.borderStrong : c.border),
          },
        },
        file
          ? h('div', { style: { display: 'grid', gap: 4 } },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                h('span', {
                  title: file,
                  style: {
                    flex: '1 1 auto', minWidth: 0, fontSize: 12,
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  },
                }, pathName(file)),
                h('button', {
                  type: 'button', className: 'tw-btn tw-soft', onClick: onPlay,
                  style: { padding: '2px 8px', borderRadius: 7, fontSize: 11, cursor: 'pointer', color: c.text },
                }, '▶'),
                h('button', {
                  type: 'button', className: 'tw-btn tw-soft', onClick: onClear,
                  style: { padding: '2px 8px', borderRadius: 7, fontSize: 11, cursor: 'pointer', color: c.error },
                }, '✕')),
              h('div', { style: { fontSize: 10.5, color: c.text2, fontFamily: mono } },
                '<Audio ' + (index + 1) + '>'
                + (meta && meta.duration ? ' · ' + meta.duration.toFixed(2) + ' 秒' : '')))
          : h('label', { style: { display: 'grid', gap: 3, justifyItems: 'center', cursor: 'pointer' } },
              h('input', {
                type: 'file', accept: 'audio/wav,audio/mpeg,audio/flac,audio/ogg,audio/mp4,.wav,.mp3,.flac,.ogg,.m4a',
                style: { display: 'none' },
                onChange: (event) => pick(event.target),
              }),
              h('span', { style: { fontSize: 16, color: c.text2 } }, '＋'),
              h('span', { style: { fontSize: 11.5, color: c.text2 } }, '音频 ' + (index + 1)),
              h('span', { style: { fontSize: 10.5, color: c.text2 } }, '点击或拖入')))
      }

      // Global auto-save switch, reused by every tab that creates jobs.
      const autoSaveToggle = (text) => h('label', {
        style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, color: c.text2, cursor: 'pointer' },
        title: '开启后，任务完成会自动下载到视频库，不用手动点保存',
      },
      h('input', {
        type: 'checkbox',
        checked: Boolean(state && state.autoSave),
        onChange: (event) => run(async () => {
          await call('POST', '/autosave', { enabled: event.target.checked })
          flash(event.target.checked ? '已开启：完成后自动保存' : '已关闭自动保存', c.ok)
        }),
      }),
      text || '完成后自动保存到视频库')
      // One card per clip: its own keyframes, prompt, duration and seed. Ratio and
      // pixel budget stay global because a batch is normally delivered in one format.
      const shotCard = (shot, index, mode) => {
        const frames = framesFor(shot)
        const busyMode = promptBusy && promptBusy.shotId === shot.id ? promptBusy.mode : null
        const stored = undoMap[shot.id]
        const canUndo = typeof stored === 'string'
        const refKeys = ['ref1', 'ref2', 'ref3', 'ref4', 'ref5', 'ref6', 'ref7', 'ref8', 'ref9']
        const audioKeys = ['audio1', 'audio2', 'audio3', 'audio4']
        const refUsed = refKeys.filter((key) => shot[key]).length
        const audioUsed = audioKeys.filter((key) => shot[key]).length
        // All eight slots are always on screen: what you can see is what the
        // panel can do, and nothing appears or disappears while filling them.
        const refFields = refKeys.map((key, i) => h('div', { key },
          imageField(shot, key, '参考图 ' + (i + 1) + '（可选）')))
        const smallButton = (label, onClick, disabled, primary) => h('button', {
          type: 'button', onClick, disabled,
          className: 'tw-btn tw-soft',
          style: {
            padding: '4px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap',
            cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1,
            border: '1px solid transparent',
            // Tinted text was unreadable on the dark theme; keep them plain.
            color: c.text,
            fontWeight: primary ? 600 : 500,
          },
        }, label)

        const accent = mode === 'fl' ? '#4f8cff' : '#a855f7'
        return h('div', {
          key: shot.id,
          className: 'tw-card',
          style: {
            padding: '14px 16px 14px 18px', display: 'grid', gap: 12,
            '--tw-accent': accent,
          },
        },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
          // Sequence badge stays, but quietly: it is only a position hint and it
          // shifts when a clip is deleted, so the name is what identifies a clip.
          h('span', {
            className: 'tw-badge',
            style: {
              display: 'inline-flex', alignItems: 'center', flex: '0 0 auto',
              padding: '2px 10px', borderRadius: 999, fontSize: 11,
            },
          }, '片段 ' + (index + 1)),
          h('input', {
            value: shot.name,
            placeholder: '请输入名称（默认用提示词开头）',
            onChange: (e) => patchShot(shot.id, { name: e.target.value }),
            style: {
              flex: '0 1 340px', minWidth: 180, padding: '7px 12px', borderRadius: 8,
              fontSize: 13, color: c.text, background: c.layer1, boxSizing: 'border-box',
              border: '1px solid ' + c.borderStrong, outline: 'none',
              boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
            },
          }),
          h('div', { style: { flex: 1 } }),
          form.shots.length > 1 ? h('button', {
            type: 'button', onClick: () => removeShot(shot.id),
            style: {
              padding: '6px 16px', borderRadius: 8, fontSize: 12.5, cursor: 'pointer',
              border: '1px solid ' + c.border, background: c.layer1, color: c.text2,
            },
          }, '删除') : null),
        h('div', { style: { display: 'flex', gap: 18, alignItems: 'stretch', flexWrap: 'wrap' } },
          // Two separate material columns: keyframes belong to FL2VA, references
          // to Ref2VA. Keeping them apart stops the two pipelines from looking
          // like one pool of ten pictures.
          h('div', { style: { display: 'grid', gap: 12, flex: '0 0 auto', alignContent: 'start' } },
            h('div', {
              className: 'tw-inset',
              style: { display: 'grid', gap: 8, padding: 10 },
            },
            mode === 'fl'
              ? h('div', { style: { fontSize: 12, color: accent, fontWeight: 600 } }, '首尾帧（FL2VA）')
              : h('div', { style: { fontSize: 12, color: accent, fontWeight: 600 } },
                  '参考图（Ref2VA） · 已放 ' + refUsed + ' 张'),
            // Nine references read as a 3×3 block; one long row looked wrong.
            h('div', {
              style: mode === 'ref'
                ? { display: 'grid', gridTemplateColumns: 'repeat(3, ' + BOX + 'px)', gap: 14 }
                : { display: 'flex', gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' },
            },
              mode === 'fl'
                ? [imageField(shot, 'first', '首帧（可选）'), imageField(shot, 'last', '尾帧（可选）')]
                : refFields)),
            mode === 'ref' ? h('div', {
              className: 'tw-inset',
              style: { display: 'grid', gap: 8, padding: 10 },
            },
            h('div', { style: { fontSize: 12, color: accent, fontWeight: 600 } },
              '参考音频（可选） · 已放 ' + audioUsed + ' 个'),
            h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(200px, 1fr))', gap: 10 } },
              audioKeys.map((key, i) => h(AudioSlot, {
                key,
                file: shot[key],
                index: i,
                onFile: (picked) => acceptAudio(picked, { shotId: shot.id, field: key }),
                onClear: () => patchShot(shot.id, { [key]: '' }),
                onPlay: () => setPlaying({
                  name: pathName(shot[key]),
                  url: API + '/clip?path=' + encodeURIComponent(shot[key]),
                  audio: true,
                  saved: true,
                  path: shot[key],
                }),
              }))),
            h('div', { style: { fontSize: 10.5, color: c.text2 } },
              '提示词里用 <Audio 1> 指定说话人；有音频时提交会自动切到「生成音频」')) : null),
          h('div', { style: { flex: 1, minWidth: 240, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, color: c.text2 } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h('span', null, '提示词（H3 三段式）'),
              h('button', {
                type: 'button',
                onClick: () => {
                  patchShot(shot.id, { prompt: stored })
                  setUndoMap((prev) => {
                    const next = Object.assign({}, prev)
                    delete next[shot.id]
                    return next
                  })
                },
                disabled: !canUndo,
                style: {
                  padding: '3px 10px', borderRadius: 999, fontSize: 11.5, whiteSpace: 'nowrap',
                  cursor: canUndo ? 'pointer' : 'default', opacity: canUndo ? 1 : 0.45,
                  border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
                },
              }, '撤销'),
              smallButton(busyMode === 'format' ? '转换中…' : '转 H3 格式', () => runPrompt(shot, 'format', mode), promptBusy !== null),
              smallButton(busyMode === 'expand' ? '扩写中…' : 'AI 扩写', () => runPrompt(shot, 'expand', mode), promptBusy !== null, true),
              h('span', {
                title: engine.configFile
                  ? '当前使用 ' + (engine.model ? engine.model.provider + '/' + engine.model.model : '未知模型')
                    + '。更换方法：编辑 ' + engine.configFile
                    + ' 里 agent-default-model 的 provider / model 两行，然后重启 DSH。'
                  : '更换方法：编辑 DSH profile 的 cordis.patch.yml 里 agent-default-model 的 provider / model，然后重启 DSH。',
                style: {
                  fontSize: 11.5, color: c.text2, whiteSpace: 'nowrap',
                  borderBottom: '1px dotted ' + c.border, cursor: 'help',
                },
              }, '（DSH 全局默认模型，更换需改 profile 配置）')),
            h('textarea', {
              value: shot.prompt,
              placeholder: 'integrated_multimodal_description: [Shot 1] ...\n  0.00-3.00 s: ...\n\noverall_soundscape: ...\n\nnon_diegetic_music: N/A',
              onChange: (e) => patchShot(shot.id, { prompt: e.target.value }),
              style: {
                flex: 1, minHeight: 224, padding: '8px 10px', borderRadius: 8, fontSize: 13,
                fontFamily: mono, color: c.text, background: c.layer1,
                border: '1px solid ' + c.borderStrong, resize: 'vertical', boxSizing: 'border-box',
              },
            })),
        ),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 12, alignItems: 'end' } },
          field('画面比例', h('select', {
            value: shot.ratio,
            onChange: (e) => patchShot(shot.id, { ratio: e.target.value }),
            style: {
              padding: '7px 10px', borderRadius: 8, fontSize: 13, color: c.text,
            background: c.layer1, border: '1px solid ' + c.borderStrong, boxSizing: 'border-box',
            },
          }, RATIOS.map(([label]) => h('option', { key: label, value: label }, label)))),
          field('像素量（MP）', input({
            type: 'number', step: '0.1', min: '0.1', value: shot.mp,
            onChange: (e) => patchShot(shot.id, { mp: e.target.value }),
          })),
          field('时长（秒）', input({
            type: 'number', step: '0.1', min: '0.2', value: shot.seconds,
            onChange: (e) => patchShot(shot.id, { seconds: e.target.value }),
          })),
          field('种子（留空或 -1 = 每次随机；填数字 = 固定可复现）', input({
            value: shot.seed,
            onChange: (e) => patchShot(shot.id, { seed: e.target.value }),
          })),
          field('音频', h('select', {
            value: shot.audio,
            onChange: (e) => patchShot(shot.id, { audio: e.target.value }),
            style: {
              padding: '7px 10px', borderRadius: 8, fontSize: 13, color: c.text,
            background: c.layer1, border: '1px solid ' + c.borderStrong, boxSizing: 'border-box',
            },
          }, [
            ['generate', '生成音频'],
            ['none', '无音频'],
          ].map(([value, label]) => h('option', { key: value, value }, label)))),
        ),
        h('div', {
          style: {
            display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
            fontSize: 11.5, color: c.text2, background: c.layer1,
            border: '1px solid ' + c.borderStrong, borderRadius: 8, padding: '6px 10px',
          },
        },
          h('span', null, '实际：'),
          h('b', { style: { color: c.text, fontFamily: mono } },
            sizeFor(shot).replace('x', '×') + ' · ' + mpFor(shot) + ' MP · '
            + frames + ' 帧 · ' + (frames / FPS).toFixed(1) + ' 秒'),
          h('span', { style: { color: c.brand, fontFamily: mono } }, '≈ ' + estimate(shot)),
          h('span', null, '（宽高取最近 32 倍数，同 ComfyUI；帧数取 17n+5，H3 模型要求）'),
          h('div', { style: { flex: 1 } }),
          h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' } },
            h('input', {
              type: 'checkbox', checked: shot.manual,
              onChange: (e) => patchShot(shot.id, { manual: e.target.checked }),
            }),
            '手动指定'),
        ),
        shot.manual ? h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 } },
          field('尺寸（写成 宽x高，只能是字母 x）', input({
            value: shot.sizeText, placeholder: sizeFor(shot),
            onChange: (e) => patchShot(shot.id, { sizeText: e.target.value }),
          })),
          field('帧数（17n+5）', input({
            value: shot.framesText, placeholder: String(frames),
            onChange: (e) => patchShot(shot.id, { framesText: e.target.value }),
          })),
        ) : null,
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
          button('提交任务', () => submitShot(shot), { primary: true, disabled: busy || !engine.canSubmit }),
          h('span', { style: { fontSize: 11.5, color: c.text2 } },
            engine.canSubmit ? '只提交本片段任务，可重复提交' : (engine.status === 'starting' ? '引擎加载中' : '先启动引擎')),
          h('div', { style: { flex: 1 } }),
          autoSaveToggle(),
          null))
      }

      // Tasks belong to the clip that produced them, so each card carries its own
      // list instead of one global table.
      const shotTasks = (shot) => {
        const rows = (state ? state.jobs || [] : []).filter((job) => job.source === shot.id)
        if (!rows.length) return null
        return h('div', {
          style: {
            border: '1px solid ' + c.borderStrong, borderRadius: 10, background: c.layer1,
            boxShadow: '0 1px 3px rgba(0,0,0,0.07)', padding: '2px 12px 8px',
          },
        },
        h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text2, padding: '8px 0 2px' } },
          '本片段的任务',
          h('span', { style: { fontWeight: 400, marginLeft: 6 } }, '（引擎不支持中断渲染）')),
        rows.map((job) => h(JobRow, {
          key: job.id, job,
          onContinue: (source, target) => continueFromFrame(source, target),
          onReveal: (target) => run(async () => {
            await call('POST', '/reveal', { path: target.savedTo })
          }),
          onPreview: (target) => setPlaying({
            name: target.savedTo ? target.savedTo.split(/[\\/]/).pop() : (target.name || target.id),
            url: target.savedTo
              ? API + '/clip?path=' + encodeURIComponent(target.savedTo)
              : API + '/preview?id=' + encodeURIComponent(target.id),
            saved: Boolean(target.savedTo),
            path: target.savedTo || '',
          }),
          onSave: (id) => run(async () => {
            const saved = await call('POST', '/save', { id, name: shot.name || '' })
            flash('已保存到 ' + saved.path)
          }),
          onDiscard: (id) => run(async () => {
            await call('POST', '/discard', { id })
            flash('已放弃这条，临时文件已删除')
          }),
        })))
      }

      const addBlock = () => h('section', {
        key: 'add',
        className: 'tw-add',
        style: {
          border: '1px dashed ' + c.borderStrong, borderRadius: 12,
          background: c.layer1, padding: 10,
        },
      },
      h('button', {
        type: 'button', onClick: addShot,
        style: {
          width: '100%', padding: '20px 24px', borderRadius: 10, fontSize: 16, fontWeight: 600,
          letterSpacing: 0.3, cursor: 'pointer', border: '1px dashed ' + c.borderStrong,
          background: c.layer2, color: c.text, whiteSpace: 'nowrap',
        },
      }, '+ 添加下一个片段'))

      // 首尾帧 and 参考图 are separate queues: different checkpoint, different
      // material, and a preset that only applies after a restart.
      const tabs = [['fl', '首尾帧'], ['ref', '参考图'], ['feature', '长视频'], ['remake', '换人'], ['scene', '换场景'], ['upscale', '超分'], ['outputs', '视频库'], ['logs', '引擎日志']]

      // --- super-resolution tab -------------------------------------------------
      // Upscaling is a separate model, so it can only run with the engine stopped.
      const upscaleRuns = () => (state && Array.isArray(state.upscales) ? state.upscales : [])
      const upscaleFiles = () => {
        const base = state && Array.isArray(state.outputs) ? state.outputs : []
        const rows = base.map((row) => ({ path: row.path, name: row.name, probe: row.probe }))
        for (const extra of upscaleExtra) {
          if (!rows.some((row) => row.path === extra.path)) rows.unshift(extra)
        }
        return rows
      }
      const pickedSources = () => upscaleFiles().filter((row) => upscaleSel[row.path]).map((row) => row.path)

      const submitUpscale = (sources) => run(async () => {
        if (!sources.length) throw new Error('先选择要超分的视频')
        const model = (upscalers && upscalers.length)
          ? (upscaleModel || upscalers[0].id)
          : ''
        const out = await call('POST', '/upscale', { sources, modelId: model, scale: upscaleScale })
        flash('已加入超分队列：' + (out.queued || sources.length) + ' 个', c.ok)
        setUpscaleSel({})
        setUpscaleExtra([])
      })

      const pickUpscaleFile = (key, label) => run(async () => {
        const out = await call('POST', '/pick-file', { kind: 'safetensors' })
        if (!out || !out.path) {
          if (out && out.error) throw new Error(out.error)
          return
        }
        await call('POST', '/settings', { [key]: out.path })
        setUpscalers(null)
        flash('已选择' + label + '，已重新扫描', c.ok)
      })

      const dropUpscale = (event) => {
        event.preventDefault()
        event.stopPropagation()
        const files = Array.from((event.dataTransfer && event.dataTransfer.files) || [])
          .filter((file) => /\.mp4$/i.test(file.name || ''))
        if (!files.length) { flash('只能拖入 mp4 文件', c.warn); return }
        run(async () => {
          const added = []
          for (const file of files) {
            const res = await fetch(API + '/upload?name=' + encodeURIComponent(file.name), {
              method: 'POST',
              headers: { 'Content-Type': file.type || 'video/mp4' },
              body: file,
            })
            const payload = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(payload.error || ('上传失败 HTTP ' + res.status))
            added.push({
              path: payload.path,
              name: pathName(payload.path),
              bytes: payload.bytes,
              probe: payload.probe || null,
              at: Date.now(),
            })
          }
          setUpscaleExtra((prev) => prev.concat(added))
          setUpscaleSel((prev) => {
            const next = Object.assign({}, prev)
            for (const row of added) next[row.path] = true
            return next
          })
          flash('已加入 ' + added.length + ' 个文件')
        })
      }

      const upscaleView = () => {
        const selectStyle = {
          padding: '4px 10px', borderRadius: 8, fontSize: 12,
          color: c.text, background: c.layer2, border: '1px solid ' + c.border,
        }
        // RelayVSR is a one-step keyframe pass plus a flash decoder, so it costs a
        // fraction of what SeedVR2 needed per frame.
        const SECONDS_PER_FRAME = 0.12
        const estimate = (file) => {
          const probe = file.probe || {}
          const frames = probe.frames || (probe.duration && probe.fps ? Math.round(probe.duration * probe.fps) : 0)
          if (!frames) return 0
          return Math.round(frames * SECONDS_PER_FRAME)
        }
        const pace = (seconds) => seconds >= 90
          ? '约 ' + Math.round(seconds / 60) + ' 分钟'
          : '约 ' + Math.max(1, Math.round(seconds)) + ' 秒'
        const models = upscalers || []
        const model = models.find((item) => item.id === upscaleModel) || models[0] || null
        const vramMB = state && state.sys ? state.sys.vramTotalMB : null
        const needMB = model ? model.needMB : 0
        const tight = Boolean(vramMB && needMB && needMB > vramMB * 0.92)
        const busy = engine.status === 'ready' || engine.status === 'starting'
        const files = upscaleFiles()
        const picked = pickedSources()
        const runs = upscaleRuns()
        const startNow = () => submitUpscale(picked)
        // Stop only. Starting the upscale is the user's next, separate action.
        const stopOnly = () => run(async () => {
          await call('POST', '/engine/stop')
          flash('引擎已停止，现在可以开始超分', c.ok)
        })
        const toggle = (file) => setUpscaleSel((prev) => {
          const next = Object.assign({}, prev)
          if (next[file]) delete next[file]
          else next[file] = true
          return next
        })
        return h('div', { style: { display: 'grid', gap: 12 } },
          h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 10 } },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
              h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' } },
                h('div', { style: { fontSize: 13, fontWeight: 600 } }, '超分（把已有片子放大）'),
                h('div', { style: { fontSize: 11.5, color: c.warn } },
                  '目前仅接入RelayVSR 2x，后续会接入其他超分模型')),
              h('div', { style: { display: 'flex', gap: 10, alignItems: 'center' } },
                h('span', {
                  style: { fontSize: 11, color: c.text2, fontFamily: mono, maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                  title: '输出文件夹',
                }, state && state.outputDir ? '输出到 tela 安装文件夹下的 output' : ''),
                h('button', {
                  type: 'button',
                  className: 'tw-btn tw-ghost',
                  onClick: () => run(async () => {
                    if (!(state && state.outputDir)) return
                    await call('POST', '/reveal', { path: state.outputDir })
                  }),
                  style: { padding: '3px 10px', borderRadius: 8, fontSize: 11.5, cursor: 'pointer', color: c.text },
                }, '打开输出文件夹'))),
            h('div', {
              style: {
                display: 'grid', gap: 6, padding: '10px 12px', borderRadius: 10,
                background: c.layer2, fontSize: 11.5, color: c.text2, lineHeight: 1.7,
              },
            },
            h('div', { style: { fontSize: 12, fontWeight: 600, color: c.text } }, '超分模型和 VAE'),
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
              h('span', null, '模型：'),
              h('span', { style: { fontFamily: mono, color: model ? c.text : c.warn, wordBreak: 'break-all' } },
                model ? model.name : '没找到')),
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
              h('span', null, 'VAE：'),
              h('span', {
                style: {
                  fontFamily: mono, wordBreak: 'break-all',
                  color: upscaleInfo && upscaleInfo.vae && upscaleInfo.vae.path ? c.text : c.warn,
                },
              }, upscaleInfo && upscaleInfo.vae && upscaleInfo.vae.path
                ? 'model\\vae\\relayvsr_flash_vae_x2_fp32.safetensors'
                : '没找到')),
            model ? null : h('div', null,
              '把 RelayVSR 2x 模型放到 tela 安装文件夹下的 model\\upscale_models 里（或 ComfyUI 的 upscale_models 里，如果你填了 ComfyUI 目录）；也可以点「选择模型文件」指定。'),
            upscaleInfo && upscaleInfo.vae && upscaleInfo.vae.path ? null : h('div', null,
              '把 VAE（relayvsr_flash_vae_x2_fp32.safetensors）放到 tela 安装文件夹下的 model\\vae 里（直接放进去，不要子文件夹），然后重新扫描。'),
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
              h('button', {
                type: 'button', className: 'tw-btn tw-ghost',
                onClick: () => pickUpscaleFile('upscaleModel', '超分模型'),
                style: { padding: '4px 12px', borderRadius: 8, fontSize: 11.5, cursor: 'pointer', color: c.text },
              }, '选择模型文件…'),

              h('button', {
                type: 'button', className: 'tw-btn tw-ghost',
                onClick: () => { setUpscalers(null); flash('正在重新扫描…', c.warn) },
                style: { padding: '4px 12px', borderRadius: 8, fontSize: 11.5, cursor: 'pointer', color: c.text },
              }, '重新扫描'))),
            h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 12 } },
              h('span', { style: { color: c.text2 } }, '模型'),
              h('select', {
                value: model ? model.id : '',
                onChange: (event) => setUpscaleModel(event.target.value),
                disabled: !models.length,
                style: selectStyle,
              }, models.length
                ? models.map((item) => h('option', { key: item.id, value: item.id },
                    item.label + ' · 约需 ' + (item.needMB / 1024).toFixed(1) + 'G'))
                : h('option', { value: '' }, upscalers ? '没有找到放大模型' : '读取中…')),
              h('span', { style: { color: c.text2 } }, '倍率'),
              h('span', { style: { fontFamily: mono, color: c.text } }, '×2（固定）'),
              tight ? h('span', { style: { color: c.warn, fontSize: 11.5 } },
                '⚠ 这块显卡（' + (vramMB / 1024).toFixed(0) + 'G）可能装不下，建议换更小的模型') : null),
            !models.length && upscalers
              ? h('div', { style: { fontSize: 11.5, color: c.text2 } },
                  '把 seedvr2 / relayvsr 权重放进 tela 模型根的 upscale_models\\ 目录，或 ComfyUI 的 models\\upscale_models\\ 下')
              : null,
            busy
              ? h('div', {
                  style: {
                    display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap',
                    padding: '8px 10px', borderRadius: 9,
                    background: 'color-mix(in srgb, ' + c.warn + ' 12%, transparent)',
                    border: '1px solid color-mix(in srgb, ' + c.warn + ' 35%, transparent)',
                  },
                },
                h('span', { style: { fontSize: 12, color: c.warn } },
                  '超分需要先关闭生成模型（引擎正在运行，占着显存）'),
                h('div', { style: { flex: 1 } }),
                button('停止引擎', stopOnly, { primary: true }))
              : null,
            (() => {
              const chosen = files.filter((file) => upscaleSel[file.path])
              const totalSeconds = chosen.reduce((sum, file) => sum + estimate(file), 0)
              return h('div', { style: { display: 'flex', gap: 10, alignItems: 'center' } },
                button(busy ? '开始超分（先停引擎）' : '开始超分', startNow, { primary: true, disabled: busy || !chosen.length }),
                h('span', { style: { fontSize: 11.5, color: c.text2 } },
                  chosen.length
                    ? '已选 ' + chosen.length + ' 个，按顺序处理' + (totalSeconds ? ' · 合计 ' + pace(totalSeconds) : '')
                    : '先在下面选择或拖入视频'))
            })()),
          h('section', {
            className: 'tw-card',
            style: { padding: 12, display: 'grid', gap: 8 },
            onDragOver: (event) => event.preventDefault(),
            onDrop: dropUpscale,
          },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
            h('div', { style: { fontSize: 12.5, fontWeight: 600 } }, '源文件（视频库）'),
            h('div', { style: { fontSize: 11, color: c.text2 } }, '拖入 mp4 也可以')),
          h('div', {
            style: { display: 'grid', gap: 4, maxHeight: 260, overflowY: 'auto' },
          },
          files.length
            ? files.map((file) => {
                const probe = file.probe || {}
                const meta = file.meta || {}
                const facts = [
                  probe.width ? probe.width + '×' + probe.height : '分辨率未知',
                  probe.duration ? probe.duration.toFixed(1) + ' 秒' : null,
                  estimate(file) ? '预计 ' + pace(estimate(file)) : null,
                  typeof file.bytes === 'number' && file.bytes
                    ? (file.bytes / 1048576).toFixed(1) + ' MB'
                    : null,
                  file.at
                    ? new Date(file.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
                    : null,
                ].filter(Boolean).join(' · ')
                return h('label', {
                  key: file.path,
                  className: 'tw-row',
                  style: {
                    display: 'flex', gap: 10, alignItems: 'center', padding: '7px 8px',
                    borderRadius: 8, cursor: 'pointer', fontSize: 12,
                  },
                },
                h('input', {
                  type: 'checkbox', checked: Boolean(upscaleSel[file.path]),
                  onChange: () => toggle(file.path),
                }),
                h('div', { style: { flex: '1 1 auto', minWidth: 0, display: 'grid', gap: 2 } },
                  h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 } },
                    h('span', {
                      style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                      title: file.path,
                    }, file.name),
                    meta.scale
                      ? h('span', {
                          style: {
                            flex: '0 0 auto', fontSize: 10, padding: '0 6px', borderRadius: 999,
                            color: c.ok, background: 'color-mix(in srgb, ' + c.ok + ' 15%, transparent)',
                            border: '1px solid color-mix(in srgb, ' + c.ok + ' 35%, transparent)',
                          },
                        }, '已超分 ×' + meta.scale)
                      : null),
                  h('div', {
                    style: { color: c.text2, fontFamily: mono, fontSize: 10.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
                  }, facts)),
                h('button', {
                  type: 'button', className: 'tw-btn tw-soft',
                  onClick: (event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    setPlaying({
                      name: file.name,
                      url: API + '/clip?path=' + encodeURIComponent(file.path),
                      saved: true,
                      path: file.path,
                    })
                  },
                  style: {
                    flex: '0 0 auto', padding: '4px 10px', borderRadius: 8, fontSize: 11.5,
                    cursor: 'pointer', color: c.text,
                  },
                }, '▶ 播放'))
              })
            : h('div', { style: { fontSize: 12, color: c.text2 } }, '视频库是空的，先出片或拖入文件')),
          h('div', {
            onDragOver: (event) => event.preventDefault(),
            onDrop: dropUpscale,
            style: {
              padding: '14px 10px', borderRadius: 10, textAlign: 'center',
              border: '1px dashed ' + c.borderStrong, fontSize: 12, color: c.text2,
            },
          }, '把 mp4 拖到这里加入列表')),
          runs.length
            ? h('section', { className: 'tw-card', style: { padding: 12, display: 'grid', gap: 6 } },
                h('div', { style: { fontSize: 12.5, fontWeight: 600, marginBottom: 2 } }, '超分任务'),
                runs.map((runRow) => h('div', {
                  key: runRow.id,
                  className: 'tw-row',
                  style: { display: 'grid', gap: 4, padding: '7px 8px', borderRadius: 8 },
                },
                h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', fontSize: 12 } },
                  h('span', { style: { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                    runRow.source + (runRow.output ? ' → ' + runRow.output : '')),
                  h('span', {
                    style: {
                      color: runRow.status === 'failed' ? c.error : (runRow.status === 'done' ? c.ok : c.brand),
                      fontSize: 11.5, whiteSpace: 'nowrap',
                    },
                  }, runRow.status === 'done'
                    ? '完成'
                    : (runRow.status === 'failed'
                      ? '失败'
                      : (runRow.status === 'queued'
                        ? '排队中'
                        : (runRow.status === 'orphan' ? '遗留进程' : '超分中'))))),
                h('div', { style: { display: 'flex', gap: 10, alignItems: 'center' } },
                  // tela prints no percentage under a pipe, so a running job shows a
                  // moving stripe plus elapsed time instead of a frozen 0% bar.
                  h('div', { style: { flex: '1 1 auto', minWidth: 60 } },
                    (runRow.status === 'running' || runRow.status === 'orphan') && !runRow.progress
                      ? h('div', { className: 'tw-indet', style: { height: 5 } })
                      : bar(runRow.progress, runRow.status === 'failed' ? c.error : (runRow.status === 'done' ? c.ok : c.brand))),
                  h('span', { style: { fontSize: 10.5, color: c.text2, fontFamily: mono, whiteSpace: 'nowrap' } },
                    runRow.status === 'queued'
                      ? '等待'
                      : (runRow.progress ? Math.round(runRow.progress) + '% · ' : '') + runRow.elapsed + '秒')),
                runRow.stage ? h('div', {
                  style: { fontSize: 10.5, color: c.text2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: 0.85 },
                  title: runRow.stage,
                }, runRow.stage) : null,
                runRow.error ? h('div', {
                  style: { fontSize: 10.5, color: c.error, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                  title: runRow.error,
                }, runRow.error) : null,
                runRow.status === 'done' ? h('div', { style: { display: 'flex', gap: 6, marginTop: 2 } },
                  h('button', {
                    type: 'button', className: 'tw-btn tw-soft',
                    onClick: () => setPlaying({
                      name: runRow.output,
                      url: API + '/clip?path=' + encodeURIComponent(runRow.path || ((state.outputDir || '') + '\\' + runRow.output)),
                      saved: true,
                      path: runRow.path || ((state.outputDir || '') + '\\' + runRow.output),
                    }),
                    style: { padding: '3px 10px', borderRadius: 8, fontSize: 11, cursor: 'pointer', color: c.text },
                  }, '播放'),
                  h('button', {
                    type: 'button', className: 'tw-btn tw-soft',
                    onClick: () => run(async () => {
                      await call('POST', '/reveal', { path: runRow.path || ((state.outputDir || '') + '\\' + runRow.output) })
                    }),
                    style: { padding: '3px 10px', borderRadius: 8, fontSize: 11, cursor: 'pointer', color: c.text },
                  }, '在文件夹中显示')) : null,
                runRow.status === 'running' ? h('button', {
                  type: 'button',
                  className: 'tw-btn tw-soft',
                  onClick: () => run(async () => {
                    await call('POST', '/upscale/cancel', { id: runRow.id })
                    flash('已取消', c.warn)
                  }),
                  style: { justifySelf: 'start', padding: '3px 10px', borderRadius: 8, fontSize: 11, color: c.error, cursor: 'pointer' },
                }, '取消') : null)))
            : null)
      }
      // --- Viggle Remake tab ----------------------------------------------------
      // Recasting an existing clip: 1 guide video + up to 4 painted reference frames.
      // The frame count MUST equal the guide's, so it is read from the file.
      const remakeView = () => {
        const smallBtn = (text, onClick, opts) => button(text, onClick, opts)
        const inputStyle = {
          width: 78, padding: '5px 10px', borderRadius: 8, fontSize: 12,
          color: c.text, background: 'var(--dsw-alias-bg-layer-1)',
          border: '1px solid ' + c.border, outline: 'none', boxSizing: 'border-box',
        }
        const clips = (state && Array.isArray(state.outputs)) ? state.outputs : []
        const guideRow = clips.find((row) => row.path === remakeGuide)
        const guideFrames = remakeGuideFrames || (guideRow && guideRow.probe ? guideRow.probe.frames : 0) || 0
        // Uploaded files live in the input folder, so the tracked values are the only
        // source for fps/duration; the library lookup is just a fallback.
        const guideFps = remakeGuideFps || (guideRow && guideRow.probe && guideRow.probe.fps ? guideRow.probe.fps : 0)
        const guideSeconds = remakeGuideSeconds || (guideRow && guideRow.probe && guideRow.probe.duration ? guideRow.probe.duration : 0)
        // Duration comes from the probe; dividing frames by 24 only matches clips
        // that are already 24 fps (a 30 fps clip would look 25% longer).
        const seconds = (guideSeconds > 0
          ? guideSeconds
          : (guideFrames && guideFps > 0 ? guideFrames / guideFps : (guideFrames ? guideFrames / FPS : 0))
        ).toFixed(2)
        // Output size = aspect ratio x megapixels, aligned to multiples of 32.
        // uto takes the guide's own ratio; the MP default (0.38) matches the
        // viggle-remake preset, but the user can pick any value.
        const aspectRatio = (() => {
          if (remakeAspect !== 'auto') {
            const parts = String(remakeAspect).split(':').map(Number)
            if (parts.length === 2 && parts[0] > 0 && parts[1] > 0) return parts[0] / parts[1]
          }
          if (remakeGuideW > 0 && remakeGuideH > 0) return remakeGuideW / remakeGuideH
          return 9 / 16
        })()
        const aspectLabel = remakeAspect === 'auto'
          ? '跟随引导视频' + (remakeGuideW > 0 && remakeGuideH > 0
              ? '（' + remakeGuideW + ':' + remakeGuideH + '）'
              : '（未选视频，按 9:16）')
          : remakeAspect
        const mpValue = Math.min(4, Math.max(0.05, Number(remakeMP) || 0.38))
        const sizeValue = (() => {
          const area = mpValue * 1e6
          const align = (value) => Math.max(32, Math.round(value / 32) * 32)
          const width = align(Math.sqrt(area * aspectRatio))
          const height = align(Math.sqrt(area / aspectRatio))
          return width + 'x' + height
        })()
        const fpsOk = guideFps > 0 && Math.abs(guideFps - 24) < 0.02
        const durationOk = guideSeconds > 0 && guideSeconds >= 3 && guideSeconds <= 12
        const presetName = engine.session && engine.session.preset ? pathName(engine.session.preset) : ''
        const vigglePreset = (engine.presets || []).find((row) => /viggle-swap\.txt$/i.test(row.name || row.path || ''))
        const onViggle = /viggle-swap\.txt$/i.test(presetName)
        const engineUp = engine.status === 'ready'
        const remakeJobs = (state && Array.isArray(state.jobs) ? state.jobs : []).filter((job) => /^(?:换人|person-swap-)/i.test(job.name || ''))
        const lastJob = remakeJobs.length ? remakeJobs[remakeJobs.length - 1] : null
        const refsDone = remakeRefs.length > 0
        const promptDone = Boolean(remakePrompt.trim())
        // Viggle only accepts 17n+5 frame counts and wants the guide to match exactly.
        const legalFrames = (value) => (value >= 5 ? 5 + 17 * Math.floor((value - 5) / 17) : 0)
        const framesLegal = Boolean(guideFrames && legalFrames(guideFrames) === guideFrames)
        const ready = Boolean(engineUp && onViggle && remakeGuide && framesLegal && refsDone && promptDone)
        const blockReason = ready
          ? '可以提交了'
          : (!engineUp
            ? '第 0 步：先启动引擎'
            : (!onViggle
              ? '第 0 步：先切到「换人」并启动引擎'
              : (!remakeGuide
                ? '先做第 ① 步'
                : (!framesLegal
                  ? '帧数必须是 17n+5，去第 ② 步裁一下'
                  : (!refsDone
                  ? '先做第 ③ 步'
                  : '先做第 ④ 步的提示词')))))
        const upload = (file, done) => run(async () => {
          if (!file) throw new Error('没有读到文件')
          setRemakeUpload({ name: file.name, pct: 0 })
          try {
            const payload = await uploadWithProgress(file, (pct) => {
              setRemakeUpload({ name: file.name, pct })
            })
            await done(payload)
          } finally {
            setRemakeUpload(null)
          }
        })
        const applyClip = (payload) => {
          setRemakeGuide(payload.path)
          setRemakeGuideFrames(payload.probe && payload.probe.frames ? payload.probe.frames : 0)
          setRemakeGuideFps(payload.probe && payload.probe.fps ? payload.probe.fps : 0)
          setRemakeGuideSeconds(payload.probe && payload.probe.duration ? payload.probe.duration : 0)
          setRemakeGuideW(payload.probe && payload.probe.width ? payload.probe.width : 0)
          setRemakeGuideH(payload.probe && payload.probe.height ? payload.probe.height : 0)
          // Container metadata can be off; ask the Host for the decoded count.
          call('GET', '/frame-count?path=' + encodeURIComponent(payload.path))
            .then((info) => { if (info && info.frames) setRemakeGuideFrames(info.frames) })
            .catch(() => undefined)
        }
        // Any container is accepted: non-mp4 files are re-encoded once so the
        // engine and the browser player always see a plain mp4.
        const ingestGuide = (file) => {
          if (!file) return
          upload(file, async (payload) => {
            if (/\.mp4$/i.test(payload.path)) { applyClip(payload); return }
            const out = await call('POST', '/video-tool', { path: payload.path, action: 'normalize' })
            applyClip({ path: out.path, probe: out.probe })
            flash('已转成 mp4：' + out.name)
          })
        }
        const pickGuide = (event) => {
          const file = event.target.files && event.target.files[0]
          event.target.value = ''
          ingestGuide(file)
        }
        const addRef = (event) => {
          const file = event.target.files && event.target.files[0]
          event.target.value = ''
          if (!file) return
          upload(file, (payload) => {
            setRemakeRefs((prev) => prev.concat([{ path: payload.path, pin: '' }]).slice(0, 4))
          })
        }
        // Same affordances as the keyframe slots: drop a file straight onto a slot.
        const dropRef = (event) => {
          event.preventDefault()
          event.stopPropagation()
          const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
          if (!file) return
          upload(file, (payload) => {
            setRemakeRefs((prev) => prev.concat([{ path: payload.path, pin: '' }]).slice(0, 4))
          })
        }
        const runTool = (payload) => run(async () => {
          if (!remakeGuide) throw new Error('先选引导视频')
          const out = await call('POST', '/video-tool', Object.assign({ path: remakeGuide }, payload))
          applyClip(out)
          setRemakeTool(null)
          setRemakeToolResult({ name: out.name, path: out.path, action: payload.action })
          flash((payload.action === 'fps' ? '已转成 24fps：' : (payload.action === 'trim' ? '已截取：' : '已压缩：')) + out.name)
        })
        const extractBase = () => run(async () => {
          if (!remakeGuide) throw new Error('先选引导视频')
          const out = await call('POST', '/extract-frame', {
            path: remakeGuide, frame: Number(remakeBaseAt) || 0,
          })
          setRemakeBase(out.path)
          setRemakeBaseFrame(out.frame || 0)
          flash('底图已生成（第 ' + (out.frame || 0) + ' 帧）：' + out.name)
        })
        const template = () => {
          setRemakePrompt([
            'subject_definitions:',
            '<Subject 1>: 你在 <Picture 1> 里画的角色 —— 描述发型、脸、服装、体型。',
            '',
            'summary:',
            '[reference generation] 把 <Video 1> 里的人换成 <Subject 1>，动作、镜头和节奏原样保留。',
            '',
            'retention_analysis:',
            '<Subject 1> (throughout [Shot 1]): 外观完全来自 <Picture 1>。',
            '<Video 1> (throughout [Shot 1]): 动作、构图与运镜逐帧保留。',
            '',
            'detailed_description:',
            '[Shot 1] One continuous shot, 0.00–' + seconds + ' s: 逐帧跟随 <Video 1> 的动作，把人物替换为 <Subject 1>。',
            '',
            'overall_soundscape:',
            '沿用 <Video 1> 的原声。',
            '',
            'non_diegetic_music: N/A',
          ].join('\n'))
        }
        const submit = () => run(async () => {
          if (!remakeGuide) throw new Error('先选引导视频')
          if (!remakeRefs.length) throw new Error('至少放一张参考帧')
          if (!remakePrompt.trim()) throw new Error('提示词是空的')
          if (!guideFrames) throw new Error('读不到引导视频的帧数')
          // Re-read the decoded frame count right before submitting: the engine
          // rejects the job when this number does not match the clip exactly.
          let exact = guideFrames
          try {
            const info = await call('GET', '/frame-count?path=' + encodeURIComponent(remakeGuide))
            if (info && info.frames) exact = info.frames
          } catch { /* fall back to the probed count */ }
          // All-blank means "no pins at all": tela rejects `--pins none,none...`,
          // the option has to be omitted instead.
          const rawPins = remakeRefs.map((row) => String(row.pin || '').trim())
          const pinned = rawPins.filter(Boolean).length > 0
          const pins = pinned
            ? rawPins.map((raw) => {
                if (!raw) return 'none'
                const frame = Number(raw)
                if (!Number.isInteger(frame) || frame < 0) throw new Error('钉帧必须是整数帧号：' + raw)
                if (frame >= exact) throw new Error('钉帧 ' + frame + ' 超出范围（总帧数 ' + exact + '）')
                return String(frame)
              }).join(',')
            : ''
          const post = (frames) => call('POST', '/jobs', {
            name: defaultNamePrefix('remake') + shortStamp(),
            prompt: remakePrompt,
            size: sizeValue,
            frames,
            seed: '-1',
            audio: 'forced',
            pins: pins || undefined,
            refs: remakeRefs.map((row) => row.path).concat([remakeGuide]),
          })
          if (legalFrames(exact) !== exact) {
            throw new Error('引导视频 ' + exact + ' 帧，Viggle 只接受 17n+5（如 '
              + legalFrames(exact) + ' 帧），请在第 ② 步点「裁到 ' + legalFrames(exact) + ' 帧」')
          }
          await post(exact)
          setRemakeGuideFrames(exact)
          flash('已提交换人任务：' + exact + ' 帧')
        })
        // Numbered step header: the flow is linear, so say where you are.
        const stepHead = (number, title, done, hint) => h('div', {
          style: { display: 'flex', alignItems: 'center', gap: 10 },
        },
        h('span', {
          style: {
            width: 22, height: 22, borderRadius: 999, display: 'grid', placeItems: 'center',
            fontSize: 11.5, fontWeight: 600, flex: '0 0 auto',
            color: done ? 'var(--dsw-alias-bg-base)' : c.text2,
            background: done ? c.ok : 'var(--dsw-alias-bg-layer-2)',
            border: '1px solid ' + (done ? 'transparent' : c.border),
          },
        }, done ? '✓' : String(number)),
        h('span', { style: { fontSize: 12.5, fontWeight: 600 } }, title),
        h('div', { style: { flex: 1 } }),
        hint ? h('span', { style: { fontSize: 11, color: c.text2 } }, hint) : null)
        const slot = (row, index) => h('div', {
          key: row ? row.path + index : 'slot' + index,
          className: 'tw-slot',
          onDragOver: (event) => { event.preventDefault() },
          onDrop: dropRef,
          style: {
            position: 'relative', width: '100%', aspectRatio: '1', borderRadius: 12, overflow: 'hidden',
            background: 'var(--dsw-alias-bg-layer-2)', display: 'grid', placeItems: 'center',
            border: '1px ' + (row ? 'solid' : 'dashed') + ' ' + (row ? c.borderStrong : c.border),
          },
        },
        row
          ? [
              h('img', {
                key: 'img', alt: pathName(row.path),
                src: API + '/image?path=' + encodeURIComponent(row.path),
                style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
              }),
              h('div', {
                key: 'bar',
                style: {
                  position: 'absolute', left: 0, right: 0, bottom: 0,
                  display: 'flex', alignItems: 'center', gap: 6, padding: '4px 8px',
                  background: 'rgba(0,0,0,0.6)', fontSize: 10.5, color: '#fff',
                },
              },
              h('span', { style: { fontFamily: mono } }, '<Picture ' + (index + 1) + '>'),
              h('input', {
                value: row.pin, placeholder: '钉帧',
                onChange: (event) => setRemakeRefs((prev) => prev.map((item, i) =>
                  (i === index ? Object.assign({}, item, { pin: event.target.value }) : item))),
                style: {
                  width: 52, padding: '1px 5px', borderRadius: 5, fontSize: 10,
                  color: c.text, background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none',
                },
              }),
              h('div', { style: { flex: 1 } }),
              h('button', {
                type: 'button',
                onClick: () => setRemakeRefs((prev) => prev.filter((_, i) => i !== index)),
                style: { padding: '0 4px', borderRadius: 5, fontSize: 12, cursor: 'pointer', background: 'transparent', border: 'none', color: '#fff' },
              }, '✕')),
            ]
          : h('label', { style: { display: 'grid', gap: 4, justifyItems: 'center', cursor: 'pointer' } },
              h('input', { type: 'file', accept: 'image/*', style: { display: 'none' }, onChange: addRef }),
              h('span', { style: { fontSize: 20, color: c.text2, lineHeight: 1 } }, '＋'),
              h('span', { style: { fontSize: 11, color: c.text2 } }, '参考帧 ' + (index + 1))))
        const stepOne = h('section', { className: 'tw-card', style: { padding: 14, display: 'flex', flexDirection: 'column', gap: 10 } },
          stepHead(1, '上传引导视频', Boolean(remakeGuide), remakeGuide ? pathName(remakeGuide) : '要换人的那段，3–12 秒'),
          // Large clips take a while: show real byte progress instead of a silent wait.
          remakeUpload
            ? h('div', { style: { display: 'grid', gap: 6 } },
                h('div', {
                  style: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 11.5, color: c.text2 },
                },
                h('span', {
                  style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                }, '正在上传 ' + remakeUpload.name),
                h('div', { style: { flex: 1 } }),
                h('span', { style: { fontFamily: mono, color: c.text } }, remakeUpload.pct + '%')),
                h('div', {
                  style: {
                    height: 4, borderRadius: 999, overflow: 'hidden',
                    background: 'var(--dsw-alias-bg-layer-2)',
                  },
                },
                h('div', {
                  style: {
                    width: remakeUpload.pct + '%', height: '100%', background: c.brand,
                    transition: 'width .2s ease',
                  },
                })))
            : null,
          h('div', {
            onDragOver: (event) => event.preventDefault(),
            onDrop: (event) => {
              event.preventDefault()
              const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
              ingestGuide(file)
            },
            style: {
              flex: '1 1 auto', minHeight: remakeGuide ? 150 : 190, display: 'grid', placeItems: 'center', borderRadius: 12,
              background: 'var(--dsw-alias-bg-layer-2)',
              border: '1px ' + (remakeGuide ? 'solid' : 'dashed') + ' ' + (remakeGuide ? c.borderStrong : c.border),
            },
          },
          remakeGuide
            ? h('div', { style: { display: 'grid', gap: 8, justifyItems: 'center', padding: 12 } },
                h('div', { style: { fontSize: 12.5, fontFamily: mono } }, pathName(remakeGuide)),
                h('div', { style: { fontSize: 11.5, color: c.text2, fontFamily: mono } },
                  guideFrames + ' 帧 · ' + seconds + ' 秒' + (guideFps ? ' · ' + guideFps.toFixed(2) + ' fps' : '')),
                h('div', { style: { display: 'flex', gap: 8 } },
                  smallBtn('播放', () => setPlaying({
                    name: pathName(remakeGuide),
                    url: API + '/clip?path=' + encodeURIComponent(remakeGuide),
                    saved: true,
                    path: remakeGuide,
                  })),
                  h('label', {
                    className: 'tw-btn tw-ghost',
                    style: { padding: '6px 14px', borderRadius: 8, fontSize: 13, cursor: 'pointer', color: c.text },
                  },
                  h('input', { type: 'file', accept: 'video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v', style: { display: 'none' }, onChange: pickGuide }),
                  '更换'),
                  smallBtn('清除', () => {
                    setRemakeGuide('')
                    setRemakeGuideFrames(0)
                  })))
            : h('label', { style: { display: 'grid', gap: 8, justifyItems: 'center', cursor: 'pointer', padding: 30 } },
                h('input', { type: 'file', accept: 'video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v', style: { display: 'none' }, onChange: pickGuide }),
                h('span', { style: { fontSize: 26, color: c.text2, lineHeight: 1 } }, '＋'),
                h('span', { style: { fontSize: 13, color: c.text2 } }, '点击上传，或把 mp4 拖到这里'))))
        const stepTwo = h('section', { className: 'tw-card', style: { padding: 14, display: 'flex', flexDirection: 'column', gap: 10 } },
          stepHead(2, '检查规格', Boolean(remakeGuide && fpsOk && framesLegal), '硬性要求：24 fps、17n+5 帧；3–12 秒只是建议'),
          h('div', { style: { display: 'grid', gap: 6, fontSize: 12 } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
              h('span', { style: { width: 64, color: c.text2 } }, '帧率'),
              h('span', { style: { fontFamily: mono, color: guideFps ? (fpsOk ? c.ok : c.warn) : c.text2 } },
                guideFps ? guideFps.toFixed(2) + ' fps' : '未选择视频'),
              fpsOk ? h('span', { style: { color: c.ok } }, '✔') : null,
              fpsOk || !remakeGuide ? null : h('span', { style: { color: c.warn } }, '需要转成 24 fps'),
              h('div', { style: { flex: 1 } }),
              remakeGuide && !fpsOk ? smallBtn('转成 24fps', () => runTool({ action: 'fps', fps: 24 }), { primary: true }) : null),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
              h('span', { style: { width: 64, color: c.text2 } }, '时长'),
              h('span', { style: { fontFamily: mono, color: guideSeconds ? (durationOk ? c.ok : c.warn) : c.text2 } },
                guideSeconds ? guideSeconds.toFixed(2) + ' 秒' : '未选择视频'),
              durationOk ? h('span', { style: { color: c.ok } }, '✔') : null,
              guideSeconds && !durationOk ? h('span', { style: { color: c.warn } }, '建议 3–12 秒，当前偏短或偏长（不影响提交）') : null,
              h('div', { style: { flex: 1 } }),
              remakeGuide ? smallBtn('截取片段', () => setRemakeTool({ type: 'trim', start: '0', end: seconds })) : null),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
              h('span', { style: { width: 64, color: c.text2 } }, '体积'),
              h('span', { style: { color: c.text2 } }, '太大可以重新压缩'),
              h('div', { style: { flex: 1 } }),
              remakeGuide ? smallBtn('压缩 / 转码', () => setRemakeTool({ type: 'transcode', crf: '20', height: '' })) : null)),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
              h('span', { style: { width: 64, color: c.text2 } }, '帧数'),
              h('span', {
                style: { fontFamily: mono, color: guideFrames ? (framesLegal ? c.ok : c.warn) : c.text2 },
              }, guideFrames ? guideFrames + ' 帧' : '未选择视频'),
              framesLegal ? h('span', { style: { color: c.ok } }, '✔ 17n+5') : null,
              guideFrames && !framesLegal
                ? h('span', { style: { color: c.warn } },
                    '必须是 17n+5（最接近 ' + legalFrames(guideFrames) + '）')
                : null,
              h('div', { style: { flex: 1 } }),
              remakeGuide && !framesLegal
                ? smallBtn('裁到 ' + legalFrames(guideFrames) + ' 帧',
                    () => runTool({ action: 'frames', frames: legalFrames(guideFrames) }), { primary: true })
                : null),
          // Tool output stays visible: where it is, and a way to open the folder.
          remakeToolResult
            ? h('div', {
                style: {
                  display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 11.5,
                  padding: '6px 10px', borderRadius: 9, color: c.text2,
                  background: 'color-mix(in srgb, ' + c.ok + ' 10%, transparent)',
                  border: '1px solid color-mix(in srgb, ' + c.ok + ' 32%, transparent)',
                },
              },
              h('span', { style: { color: c.ok } },
                remakeToolResult.action === 'fps' ? '已转成 24fps' : (remakeToolResult.action === 'trim' ? '已截取片段' : '已压缩')),
              h('span', { style: { fontFamily: mono, color: c.text, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                remakeToolResult.name),
              h('div', { style: { flex: 1 } }),
              smallBtn('打开文件夹', () => run(async () => {
                await call('POST', '/reveal', { path: remakeToolResult.path })
              })))
            : null,
          h('div', {
            style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 11.5, color: c.text2, borderTop: '1px solid ' + c.border, paddingTop: 8 },
          },
          h('span', { style: { width: 96, color: c.text2 } }, '抽一帧当底图'),
          h('input', {
            value: remakeBaseAt, inputMode: 'numeric', placeholder: '0',
            onChange: (event) => setRemakeBaseAt(event.target.value),
            style: Object.assign({}, inputStyle, { width: 62 }),
          }),
          h('span', null, '帧号'),
          smallBtn('抽帧', extractBase, { disabled: !remakeGuide })),
          // Result lives on its own row: a changing filename must not resize the
          // row above it.
          remakeBase
            ? h('div', {
                style: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 11.5, color: c.text2 },
              },
              h('span', { style: { width: 96, color: c.text2 } }, '底图'),
              h('span', {
                title: remakeBase,
                style: {
                  flex: '1 1 auto', minWidth: 0, fontFamily: mono, color: c.text,
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                },
              }, pathName(remakeBase) + '（第 ' + remakeBaseFrame + ' 帧）'),
              smallBtn('打开文件夹', () => run(async () => {
                await call('POST', '/reveal', { path: remakeBase })
              })))
            : null,
          remakeBase
            ? h('div', { style: { fontSize: 10.5, color: c.warn } },
                '底图只是拿去画：画好后上传到第 ③ 步，并在那张图的「钉帧」里填 ' + remakeBaseFrame)
            : null)
        const stepThree = h('section', { className: 'tw-card', style: { padding: 14, display: 'flex', flexDirection: 'column', gap: 14 } },
          stepHead(3, '放参考帧（你画的角色）', refsDone, refsDone ? '已放 ' + remakeRefs.length + ' 张' : '至少 1 张，最多 4 张'),
          h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 } },
            [0, 1, 2, 3].map((index) => slot(remakeRefs[index], index))),
          h('div', { style: { fontSize: 10.5, color: c.text2 } },
            '「钉帧」把这张固定到某一帧；留空表示不固定。参考帧必须是画过的角色，不是原视频的截图。'))
        const stepFour = h('section', { className: 'tw-card', style: { padding: 14, display: 'flex', flexDirection: 'column', gap: 10 } },
          stepHead(4, '提示词与提交', Boolean(promptDone && ready), '六段式，必须出现 <Picture 1> / <Video 1>'),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 12 } },
            h('span', { style: { color: c.text2 } }, '比例'),
            h('select', {
              value: remakeAspect,
              onChange: (event) => setRemakeAspect(event.target.value),
              style: {
                padding: '5px 10px', borderRadius: 8, fontSize: 12, color: c.text,
                background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border, outline: 'none',
              },
            }, [
              ['auto', '跟随引导视频'],
              ['9:16', '9:16'],
              ['16:9', '16:9'],
              ['1:1', '1:1'],
              ['3:4', '3:4'],
              ['4:3', '4:3'],
              ['3:2', '3:2'],
              ['2:3', '2:3'],
            ].map(([value, text]) => h('option', { key: value, value }, text))),
            h('span', { style: { color: c.text2 } }, '像素'),
            h('input', {
              value: remakeMP, inputMode: 'decimal', placeholder: '0.38',
              onChange: (event) => setRemakeMP(event.target.value),
              style: Object.assign({}, inputStyle, { width: 66 }),
            }),
            h('span', { style: { color: c.text2 } }, 'MP'),
            h('span', { style: { color: c.text2, fontFamily: mono } }, sizeValue),
            h('span', { style: { color: c.text2, fontFamily: mono } },
              guideFrames ? guideFrames + ' 帧 · ' + seconds + ' 秒（跟随引导视频）' : '帧数跟随引导视频'),
            h('div', { style: { flex: 1 } }),
            smallBtn('生成模板', template)),
          h('textarea', {
            value: remakePrompt,
            onChange: (event) => setRemakePrompt(event.target.value),
            spellCheck: false,
            placeholder: '点「生成模板」，然后按你的角色改一下描述',
            style: {
              width: '100%', flex: '1 1 auto', minHeight: 200, padding: '10px 12px', borderRadius: 10, outline: 'none',
              fontSize: 12.5, lineHeight: 1.7, color: c.text,
              background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border,
              fontFamily: mono, boxSizing: 'border-box', resize: 'vertical',
            },
          }),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
            smallBtn('提交换人任务', submit, { primary: true, disabled: !ready }),
            h('span', {
              style: { fontSize: 11.5, color: ready ? c.ok : c.text2 },
            }, blockReason),
            h('div', { style: { flex: 1 } }),
            autoSaveToggle()))
        const presetBanner = (engine.status === 'ready' && onViggle) ? null : h('div', {
          style: {
            display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
            padding: '8px 12px', borderRadius: 10, fontSize: 12, color: c.warn,
            background: 'color-mix(in srgb, ' + c.warn + ' 12%, transparent)',
            border: '1px solid color-mix(in srgb, ' + c.warn + ' 35%, transparent)',
          },
        },
        h('span', null, engineUp ? '引擎正在用别的模型' : '引擎未启动'),
        h('span', { style: { color: c.text2 } }, '要用换人，点右边按钮' + (engineUp ? '换过去，引擎会重启（约 30 秒）' : '启动（约 30 秒）') + '。第一次用的话，先点上面的「配置模型」。'),
        h('div', { style: { flex: 1 } }),
        vigglePreset
          ? smallBtn('切换并重启', () => run(async () => {
              const out = await call('POST', '/switch', { preset: vigglePreset.path })
              if (out && out.error) throw new Error(out.error)
              flash('引擎启动成功', c.ok)
            }), { primary: true })
          : h('span', null, '没找到换人的模型配置，去启动引擎下方选择功能和模型，并启动引擎'))
        const statusTone = lastJob
          ? (lastJob.status === 'failed' ? c.error : (lastJob.status === 'completed' ? c.ok : c.brand))
          : c.text2
        const resultCard = h('section', {
          className: 'tw-card',
          style: { padding: 14, display: 'grid', gap: 10, alignContent: 'start', minHeight: 260 },
        },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
          h('div', { style: { fontSize: 12.5, fontWeight: 600 } }, '生成结果'),
          h('div', { style: { flex: 1 } }),
          lastJob ? h('span', {
            style: {
              fontSize: 11, padding: '1px 8px', borderRadius: 999, color: statusTone,
              background: 'color-mix(in srgb, ' + statusTone + ' 14%, transparent)',
              border: '1px solid color-mix(in srgb, ' + statusTone + ' 32%, transparent)',
            },
          }, lastJob.status === 'completed' ? '完成' : (lastJob.status === 'failed' ? '失败' : '渲染中 ' + Math.round(lastJob.progress || 0) + '%')) : null),
        lastJob
          ? (lastJob.status === 'completed'
            ? h(PlayBox, {
                name: lastJob.savedTo ? lastJob.savedTo.split(/[\\/]/).pop() : (lastJob.name || lastJob.id),
                url: lastJob.savedTo
                  ? API + '/clip?path=' + encodeURIComponent(lastJob.savedTo)
                  : API + '/preview?id=' + encodeURIComponent(lastJob.id),
                saved: Boolean(lastJob.savedTo),
                path: lastJob.savedTo || '',
                onOpen: (info) => setPlaying(info),
              })
            : h('div', {
                style: {
                  display: 'grid', gap: 8, placeItems: 'center', minHeight: 220,
                  fontSize: 12, color: lastJob.status === 'failed' ? c.error : c.text2,
                },
              },
              h('div', null, lastJob.status === 'failed' ? '渲染失败' : '渲染中…'),
              lastJob.status === 'failed' && lastJob.error
                ? h('div', { style: { fontSize: 11, maxWidth: 460, textAlign: 'center' } }, String(lastJob.error).slice(0, 220))
                : null))
          : h('div', {
              style: { display: 'grid', placeItems: 'center', minHeight: 220, fontSize: 12, color: c.text2 },
            }, '提交后这里会显示结果'),
        // Saving is what makes the result survive: the engine only keeps a temp file.
        lastJob && lastJob.status === 'completed'
          ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
              lastJob.savedTo
                ? h('span', {
                    style: {
                      fontSize: 11, padding: '1px 8px', borderRadius: 999, color: c.ok,
                      background: 'color-mix(in srgb, ' + c.ok + ' 14%, transparent)',
                      border: '1px solid color-mix(in srgb, ' + c.ok + ' 32%, transparent)',
                    },
                  }, '已保存到视频库')
                : smallBtn('保存到视频库', () => run(async () => {
                    const saved = await call('POST', '/save', {
                      id: lastJob.id,
                      name: lastJob.name || (defaultNamePrefix('remake') + shortStamp()),
                    })
                    flash('已保存到视频库：' + pathName(saved.path || ''), c.ok)
                  }), { primary: true }),
              lastJob.savedTo
                ? smallBtn('打开文件夹', () => run(async () => {
                    await call('POST', '/reveal', { path: lastJob.savedTo })
                  }))
                : smallBtn('放弃', () => run(async () => {
                    await call('POST', '/discard', { id: lastJob.id })
                    flash('已放弃这次结果', c.warn)
                  }), { danger: true }),
              h('div', { style: { flex: 1 } }),
              lastJob.elapsed
                ? h('span', { style: { fontSize: 11, color: c.text2, fontFamily: mono } },
                    Math.round(lastJob.elapsed) + ' 秒')
                : null)
          : null)
        const toolModal = remakeTool
          ? h('div', {
              key: 'tool-modal',
              style: {
                position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 10000,
                display: 'grid', placeItems: 'center',
              },
            },
            h('section', {
              className: 'tw-card',
              style: { padding: 16, display: 'grid', gap: 12, width: 400, maxWidth: '92vw' },
            },
            h('div', { style: { fontSize: 13, fontWeight: 600 } },
              remakeTool.type === 'trim' ? '截取片段' : '压缩 / 转码'),
            h('div', { style: { fontSize: 11.5, color: c.text2 } },
              remakeTool.type === 'trim'
                ? '取一段做新的引导视频（Viggle 建议 3–12 秒）'
                : '重新编码成更小的文件；高度留空则保持原分辨率'),
            remakeTool.type === 'trim'
              ? h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', fontSize: 12 } },
                  h('span', { style: { color: c.text2 } }, '从'),
                  h('input', {
                    value: remakeTool.start, inputMode: 'decimal',
                    onChange: (event) => setRemakeTool((prev) => Object.assign({}, prev, { start: event.target.value })),
                    style: inputStyle,
                  }),
                  h('span', { style: { color: c.text2 } }, '秒 到'),
                  h('input', {
                    value: remakeTool.end, inputMode: 'decimal',
                    onChange: (event) => setRemakeTool((prev) => Object.assign({}, prev, { end: event.target.value })),
                    style: inputStyle,
                  }),
                  h('span', { style: { color: c.text2 } }, '秒'))
              : h('div', { style: { display: 'flex', gap: 10, alignItems: 'center', fontSize: 12 } },
                  h('span', { style: { color: c.text2 } }, 'CRF'),
                  h('input', {
                    value: remakeTool.crf, inputMode: 'numeric',
                    onChange: (event) => setRemakeTool((prev) => Object.assign({}, prev, { crf: event.target.value })),
                    style: inputStyle,
                  }),
                  h('span', { style: { color: c.text2 } }, '高度'),
                  h('input', {
                    value: remakeTool.height, inputMode: 'numeric', placeholder: '保持',
                    onChange: (event) => setRemakeTool((prev) => Object.assign({}, prev, { height: event.target.value })),
                    style: inputStyle,
                  })),
            h('div', { style: { display: 'flex', gap: 10, justifyContent: 'flex-end' } },
              smallBtn('取消', () => setRemakeTool(null)),
              smallBtn('开始', () => {
                if (remakeTool.type === 'trim') {
                  runTool({ action: 'trim', start: Number(remakeTool.start) || 0, end: Number(remakeTool.end) || 0 })
                } else {
                  runTool({ action: 'transcode', crf: Number(remakeTool.crf) || 20, height: Number(remakeTool.height) || 0 })
                }
              }, { primary: true }))))
          : null
        const main = h('div', { key: 'remake-main', style: { display: 'grid', gap: 12 } },
          presetBanner,
          // 2×2 steps: ① ② on the first row, ③ ④ on the second, result below.
          h('div', {
            style: { display: 'grid', gap: 12, gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', alignItems: 'stretch' },
          }, stepOne, stepTwo, stepThree, stepFour),
          resultCard)
        return toolModal ? [main, toolModal] : main
      }
      // --- Viggle Edit tab (场景/背景替换) ------------------------------------
      // Same engine family as 换人, but the edit LoRA: the prompt plus painted
      // frames describe what changes, while motion, camera and audio stay.
      const sceneView = () => {
        const tiny = (text, onClick, opts) => button(text, onClick, opts)
        const inputStyle = {
          width: 78, padding: '5px 10px', borderRadius: 8, fontSize: 12,
          color: c.text, background: 'var(--dsw-alias-bg-layer-1)',
          border: '1px solid ' + c.border, outline: 'none', boxSizing: 'border-box',
        }
        const legalFrames = (value) => (value >= 5 ? 5 + 17 * Math.floor((value - 5) / 17) : 0)
        const fpsOk = sceneFps > 0 && Math.abs(sceneFps - 24) < 0.02
        const framesLegal = Boolean(sceneFrames && legalFrames(sceneFrames) === sceneFrames)
        const secondsText = (sceneSeconds > 0
          ? sceneSeconds
          : (sceneFrames && sceneFps > 0 ? sceneFrames / sceneFps : 0)).toFixed(2)
        const aspectRatio = (() => {
          if (sceneAspect !== 'auto') {
            const parts = String(sceneAspect).split(':').map(Number)
            if (parts.length === 2 && parts[0] > 0 && parts[1] > 0) return parts[0] / parts[1]
          }
          if (scenePxW > 0 && scenePxH > 0) return scenePxW / scenePxH
          return 9 / 16
        })()
        const mpValue = Math.min(4, Math.max(0.05, Number(sceneMP) || 0.38))
        const sizeValue = (() => {
          const area = mpValue * 1e6
          const align = (value) => Math.max(32, Math.round(value / 32) * 32)
          return align(Math.sqrt(area * aspectRatio)) + 'x' + align(Math.sqrt(area / aspectRatio))
        })()
        const presetName = engine.session && engine.session.preset ? pathName(engine.session.preset) : ''
        const onEdit = /viggle-edit\.txt$/i.test(presetName)
        const editPreset = (engine.presets || []).find((row) => /viggle-edit\.txt$/i.test(row.name || row.path || ''))
        const engineUp = engine.status === 'ready'
        const refsDone = sceneRefs.length > 0
        const promptDone = Boolean(scenePrompt.trim())
        const ready = Boolean(engineUp && onEdit && sceneGuide && framesLegal && refsDone && promptDone)
        const blockReason = ready
          ? '可以提交了'
          : (!engineUp
            ? '第 0 步：先启动引擎'
            : (!onEdit
              ? '第 0 步：先切到「换场景」并启动引擎'
              : (!sceneGuide
                ? '先做第 ① 步'
                : (!framesLegal
                  ? '帧数必须是 17n+5（当前 ' + sceneFrames + '，最接近 ' + legalFrames(sceneFrames) + '）'
                  : (!refsDone ? '先做第 ③ 步（放一张目标帧）' : '先写第 ④ 步的提示词')))))
        const applyClip = (payload) => {
          setSceneGuide(payload.path)
          setSceneFrames(payload.probe && payload.probe.frames ? payload.probe.frames : 0)
          setSceneFps(payload.probe && payload.probe.fps ? payload.probe.fps : 0)
          setSceneSeconds(payload.probe && payload.probe.duration ? payload.probe.duration : 0)
          setScenePxW(payload.probe && payload.probe.width ? payload.probe.width : 0)
          setScenePxH(payload.probe && payload.probe.height ? payload.probe.height : 0)
          call('GET', '/frame-count?path=' + encodeURIComponent(payload.path))
            .then((info) => { if (info && info.frames) setSceneFrames(info.frames) })
            .catch(() => undefined)
        }
        const ingest = (file) => {
          if (!file) return
          run(async () => {
            setSceneUpload({ name: file.name, pct: 0 })
            try {
              const payload = await uploadWithProgress(file, (pct) => setSceneUpload({ name: file.name, pct }))
              if (/\.mp4$/i.test(payload.path)) {
                applyClip(payload)
              } else {
                const out = await call('POST', '/video-tool', { path: payload.path, action: 'normalize' })
                applyClip({ path: out.path, probe: out.probe })
                flash('已转成 mp4：' + out.name)
              }
            } finally {
              setSceneUpload(null)
            }
          })
        }
        const pickScene = (event) => {
          const file = event.target.files && event.target.files[0]
          event.target.value = ''
          ingest(file)
        }
        const dropScene = (event) => {
          event.preventDefault()
          const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
          ingest(file)
        }
        const runTool = (payload) => run(async () => {
          if (!sceneGuide) throw new Error('先选视频')
          const out = await call('POST', '/video-tool', Object.assign({ path: sceneGuide }, payload))
          applyClip({ path: out.path, probe: out.probe })
          flash('已生成：' + out.name)
        })
        const addRef = (event) => {
          const file = event.target.files && event.target.files[0]
          event.target.value = ''
          if (!file) return
          run(async () => {
            const payload = await uploadWithProgress(file, () => undefined)
            setSceneRefs((prev) => prev.concat([{ path: payload.path, pin: '' }]).slice(0, 2))
          })
        }
        const dropRef = (event) => {
          event.preventDefault()
          event.stopPropagation()
          const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
          if (!file) return
          run(async () => {
            const payload = await uploadWithProgress(file, () => undefined)
            setSceneRefs((prev) => prev.concat([{ path: payload.path, pin: '' }]).slice(0, 2))
          })
        }
        const slot = (row, index) => h('div', {
          key: row ? row.path + index : 'scene' + index,
          onDragOver: (event) => { event.preventDefault() },
          onDrop: dropRef,
          style: {
            position: 'relative', width: '100%', aspectRatio: '1', borderRadius: 12, overflow: 'hidden',
            background: 'var(--dsw-alias-bg-layer-2)', display: 'grid', placeItems: 'center',
            border: '1px ' + (row ? 'solid' : 'dashed') + ' ' + (row ? c.borderStrong : c.border),
          },
        },
        row
          ? [
              h('img', {
                key: 'img', alt: pathName(row.path), src: API + '/image?path=' + encodeURIComponent(row.path),
                style: { width: '100%', height: '100%', objectFit: 'cover' },
              }),
              h('button', {
                key: 'x', type: 'button', className: 'tw-btn tw-ghost', title: '移除',
                onClick: () => setSceneRefs((prev) => prev.filter((_, i) => i !== index)),
                style: {
                  position: 'absolute', top: 6, right: 6, width: 22, height: 22, padding: 0,
                  borderRadius: 999, fontSize: 12, lineHeight: '20px', color: c.text,
                  background: 'color-mix(in srgb, var(--dsw-alias-bg-base) 80%, transparent)',
                },
              }, '×'),
              h('div', {
                key: 'pin',
                style: {
                  position: 'absolute', left: 6, right: 6, bottom: 6, display: 'flex', alignItems: 'center', gap: 6,
                  padding: '4px 6px', borderRadius: 8, fontSize: 10.5,
                  background: 'color-mix(in srgb, var(--dsw-alias-bg-base) 82%, transparent)',
                },
              },
              h('span', { style: { color: c.text2 } }, '钉帧'),
              h('input', {
                value: row.pin, inputMode: 'numeric', placeholder: '留空',
                onChange: (event) => {
                  const value = event.target.value
                  setSceneRefs((prev) => prev.map((item, i) => (i === index ? Object.assign({}, item, { pin: value }) : item)))
                },
                style: { width: 56, padding: '2px 6px', borderRadius: 6, fontSize: 10.5, color: c.text,
                  background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border, outline: 'none' },
              }))
            ]
          : h('label', {
              style: { display: 'grid', placeItems: 'center', gap: 4, cursor: 'pointer', width: '100%', height: '100%' },
            },
            h('input', { type: 'file', accept: 'image/*', style: { display: 'none' }, onChange: addRef }),
            h('span', { style: { fontSize: 20, color: c.text2 } }, '+'),
            h('span', { style: { fontSize: 11, color: c.text2 } }, index === 0 ? '目标帧（必填）' : '可选'))
        )
        const template = () => setScenePrompt([
          'subject_definitions:',
          '<Subject 1>: 你在 <Picture 1> 里画的人物（保持长相、发型、服装不变）。',
          '',
          'summary:',
          '[reference generation] 把 <Video 1> 的背景和场景替换成 <Picture 1> 里的样子，人物、动作、镜头和原声保持不变。',
          '',
          'retention_analysis:',
          '<Video 1> (throughout [Shot 1]): 表演、运镜、剪辑与音轨逐帧保留。',
          '<Picture 1> (throughout [Shot 1]): 背景结构、家具、光线方向和色调来自这张目标帧。',
          '',
          'detailed_description:',
          '[Shot 1] One continuous shot, 0.00–' + secondsText + ' s: 背景换成 <Picture 1> 的场景，人物与动作照 <Video 1> 保持不变。',
          '',
          'overall_soundscape:',
          '沿用 <Video 1> 的原声。',
          '',
          'non_diegetic_music: N/A',
        ].join('\n'))
        const submit = () => run(async () => {
          if (!onEdit) throw new Error('现在跑的不是换场景，去引擎卡切换')
          if (!sceneGuide) throw new Error('先上传视频')
          if (!framesLegal) throw new Error('帧数必须是 17n+5，先点「裁到 ' + legalFrames(sceneFrames) + ' 帧」')
          if (!sceneRefs.length) throw new Error('至少放一张目标帧')
          if (!scenePrompt.trim()) throw new Error('提示词是空的')
          const rawPins = sceneRefs.map((row) => String(row.pin || '').trim())
          const pinned = rawPins.filter(Boolean).length > 0
          const pins = pinned
            ? rawPins.map((raw) => {
                if (!raw) return 'none'
                const frame = Number(raw)
                if (!Number.isInteger(frame) || frame < 0) throw new Error('钉帧必须是整数帧号：' + raw)
                if (frame >= sceneFrames) throw new Error('钉帧 ' + frame + ' 超出范围（总帧数 ' + sceneFrames + '）')
                return String(frame)
              }).join(',')
            : ''
          await call('POST', '/jobs', {
            name: defaultNamePrefix('scene') + shortStamp(),
            prompt: scenePrompt,
            size: sizeValue,
            frames: sceneFrames,
            seed: '-1',
            audio: 'forced',
            pins: pins || undefined,
            refs: sceneRefs.map((row) => row.path).concat([sceneGuide]),
          })
          flash('已提交换场景任务：' + sceneFrames + ' 帧')
        })
        const sceneJobs = (state && Array.isArray(state.jobs) ? state.jobs : []).filter((job) => /^(?:换场景|scene-change-)/i.test(job.name || ''))
        const last = sceneJobs.length ? sceneJobs[sceneJobs.length - 1] : null
        const stepHead = (number, title, done, hint) => h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
          h('span', {
            style: {
              width: 22, height: 22, borderRadius: 999, display: 'grid', placeItems: 'center',
              fontSize: 11.5, fontWeight: 600, flex: '0 0 auto',
              color: done ? 'var(--dsw-alias-bg-base)' : c.text2,
              background: done ? c.ok : 'var(--dsw-alias-bg-layer-2)',
              border: '1px solid ' + (done ? 'transparent' : c.border),
            },
          }, done ? '✓' : String(number)),
          h('span', { style: { fontSize: 12.5, fontWeight: 600 } }, title),
          h('div', { style: { flex: 1 } }),
          hint ? h('span', { style: { fontSize: 11, color: c.text2 } }, hint) : null)
        const banner = (engine.status === 'ready' && onEdit) ? null : h('div', {
          style: {
            display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 11.5,
            padding: '8px 12px', borderRadius: 10, color: c.warn,
            background: 'color-mix(in srgb, ' + c.warn + ' 12%, transparent)',
            border: '1px solid color-mix(in srgb, ' + c.warn + ' 34%, transparent)',
          },
        },
        h('span', null, (engine.status === 'ready' ? '引擎正在用别的模型' : '引擎未启动')
          + '：要用换场景，点右边按钮' + (engine.status === 'ready' ? '换过去，引擎会重启（约 30 秒）' : '启动（约 30 秒）') + '。第一次用的话，先点上面的「配置模型」。'),
        h('div', { style: { flex: 1 } }),
        editPreset ? tiny('切换并重启', () => run(async () => {
          const out = await call('POST', '/switch', { preset: editPreset.path })
          if (out && out.error) throw new Error(out.error)
          flash('引擎启动成功', c.ok)
        }), { primary: true }) : h('span', null, '没找到换场景的模型配置，去启动引擎下方选择功能和模型，并启动引擎'))
        const stepOne = h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 12 } },
          stepHead(1, '上传要改的视频', Boolean(sceneGuide), sceneGuide ? pathName(sceneGuide) : '换好人的成片，或原始视频'),
          sceneUpload
            ? h('div', { style: { display: 'grid', gap: 6 } },
                h('div', { style: { display: 'flex', gap: 10, fontSize: 11.5, color: c.text2 } },
                  h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, '正在上传 ' + sceneUpload.name),
                  h('div', { style: { flex: 1 } }),
                  h('span', { style: { fontFamily: mono, color: c.text } }, sceneUpload.pct + '%')),
                h('div', { style: { height: 4, borderRadius: 999, overflow: 'hidden', background: 'var(--dsw-alias-bg-layer-2)' } },
                  h('div', { style: { width: sceneUpload.pct + '%', height: '100%', background: c.brand, transition: 'width .2s ease' } })))
            : null,
          h('div', {
            onDragOver: (event) => event.preventDefault(),
            onDrop: dropScene,
            style: {
              display: 'grid', placeItems: 'center', gap: 8, minHeight: 120, padding: 16,
              borderRadius: 12, border: '1px dashed ' + c.border, background: 'var(--dsw-alias-bg-layer-1)',
            },
          },
          h('input', { type: 'file', accept: 'video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v', style: { display: 'none' }, onChange: pickScene }),
          h('label', {
            style: {
              display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 14px', borderRadius: 9,
              fontSize: 12, cursor: 'pointer', color: c.text, border: '1px solid ' + c.borderStrong,
              background: 'var(--dsw-alias-bg-layer-2)',
            },
          }, '选择视频', h('input', { type: 'file', accept: 'video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v', style: { display: 'none' }, onChange: pickScene })),
          h('span', { style: { fontSize: 12, color: c.text2 } }, sceneGuide ? pathName(sceneGuide) : '或把视频拖到这里'),
          sceneGuide
            ? h('div', { style: { display: 'flex', gap: 8 } },
                tiny('播放', () => setPlaying({
                  name: pathName(sceneGuide),
                  url: API + '/clip?path=' + encodeURIComponent(sceneGuide),
                  saved: true,
                  path: sceneGuide,
                })),
                tiny('清除', () => { setSceneGuide(''); setSceneFrames(0); setSceneFps(0); setSceneSeconds(0); setScenePxW(0); setScenePxH(0) }))
            : null))
        const stepTwo = h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 8 } },
          stepHead(2, '检查规格', Boolean(sceneGuide && fpsOk && framesLegal), '硬性要求：24 fps、17n+5 帧'),
          h('div', { style: { display: 'grid', gap: 6, fontSize: 12 } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
              h('span', { style: { width: 56, color: c.text2 } }, '帧率'),
              h('span', { style: { fontFamily: mono, color: sceneFps ? (fpsOk ? c.ok : c.warn) : c.text2 } },
                sceneFps ? sceneFps.toFixed(2) + ' fps' : '未选择视频'),
              fpsOk ? h('span', { style: { color: c.ok } }, '✓') : null,
              h('div', { style: { flex: 1 } }),
              sceneGuide && !fpsOk ? tiny('转成 24fps', () => runTool({ action: 'fps', fps: 24 }), { primary: true }) : null),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
              h('span', { style: { width: 56, color: c.text2 } }, '时长'),
              h('span', { style: { fontFamily: mono, color: c.text } }, sceneGuide ? secondsText + ' 秒' : '未选择视频')),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
              h('span', { style: { width: 56, color: c.text2 } }, '帧数'),
              h('span', { style: { fontFamily: mono, color: sceneFrames ? (framesLegal ? c.ok : c.warn) : c.text2 } },
                sceneFrames ? sceneFrames + ' 帧' : '未选择视频'),
              framesLegal ? h('span', { style: { color: c.ok } }, '✓ 17n+5') : null,
              h('div', { style: { flex: 1 } }),
              sceneGuide && !framesLegal
                ? tiny('裁到 ' + legalFrames(sceneFrames) + ' 帧', () => runTool({ action: 'frames', frames: legalFrames(sceneFrames) }), { primary: true })
                : null)))
        const stepThree = h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 12 } },
          stepHead(3, '目标帧（painted frame）', refsDone, '1–2 张：源视频某帧，背景已换成你要的样子'),
          h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 } },
            [0, 1].map((index) => slot(sceneRefs[index], index))),
          h('div', { style: { fontSize: 10.5, color: c.text2 } },
            '做法：从视频里抽一帧 → 把背景 PS 成目标场景（人保持原样）→ 上传；钉帧填这张图取自第几帧，留空也行。'))
        const stepFour = h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 10 } },
          stepHead(4, '提示词与提交', Boolean(promptDone && ready), '六段式，用 <Picture 1> / <Video 1>'),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 12 } },
            h('span', { style: { color: c.text2 } }, '比例'),
            h('select', {
              value: sceneAspect,
              onChange: (event) => setSceneAspect(event.target.value),
              style: {
                padding: '5px 10px', borderRadius: 8, fontSize: 12, color: c.text,
                background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border, outline: 'none',
              },
            }, [
              ['auto', '跟随视频'],
              ['9:16', '9:16'],
              ['16:9', '16:9'],
              ['1:1', '1:1'],
              ['3:4', '3:4'],
              ['4:3', '4:3'],
            ].map(([value, text]) => h('option', { key: value, value }, text))),
            h('span', { style: { color: c.text2 } }, '像素'),
            h('input', {
              value: sceneMP, inputMode: 'decimal', placeholder: '0.38',
              onChange: (event) => setSceneMP(event.target.value),
              style: Object.assign({}, inputStyle, { width: 66 }),
            }),
            h('span', { style: { color: c.text2 } }, 'MP'),
            h('span', { style: { fontFamily: mono } }, sizeValue),
            h('div', { style: { flex: 1 } }),
            tiny('生成模板', template)),
          h('textarea', {
            value: scenePrompt,
            placeholder: '六段式提示词：说明人物保留、背景按 <Picture 1> 替换',
            onChange: (event) => setScenePrompt(event.target.value),
            style: {
              width: '100%', minHeight: 150, padding: 10, borderRadius: 10, fontSize: 12, lineHeight: 1.5,
              color: c.text, background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid ' + c.border,
              fontFamily: mono, boxSizing: 'border-box', resize: 'vertical',
            },
          }),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
            tiny('提交换场景任务', submit, { primary: true, disabled: !ready }),
            h('span', { style: { fontSize: 11.5, color: ready ? c.ok : c.text2 } }, blockReason),
            h('div', { style: { flex: 1 } }),
            autoSaveToggle()))
        const resultCard = h('section', { className: 'tw-card', style: { padding: 14, display: 'grid', gap: 10, minHeight: 200 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('div', { style: { fontSize: 12.5, fontWeight: 600 } }, '生成结果'),
            h('div', { style: { flex: 1 } }),
            last ? h('span', { style: { fontSize: 11, color: c.text2 } },
              last.status === 'completed' ? '完成' : (last.status === 'failed' ? '失败' : '渲染中 ' + Math.round(last.progress || 0) + '%')) : null),
          last
            ? (last.status === 'completed'
              ? h(PlayBox, {
                  name: last.savedTo ? last.savedTo.split(/[\\/]/).pop() : (last.name || last.id),
                  url: last.savedTo
                    ? API + '/clip?path=' + encodeURIComponent(last.savedTo)
                    : API + '/preview?id=' + encodeURIComponent(last.id),
                  saved: Boolean(last.savedTo),
                  path: last.savedTo || '',
                  onOpen: (info) => setPlaying(info),
                })
              : h('div', { style: { display: 'grid', gap: 8, placeItems: 'center', minHeight: 160, fontSize: 12, color: last.status === 'failed' ? c.error : c.text2 } },
                  h('div', null, last.status === 'failed' ? '渲染失败' : '渲染中…'),
                  last.status === 'failed' && last.error
                    ? h('div', { style: { fontSize: 11, maxWidth: 460, textAlign: 'center' } }, String(last.error).slice(0, 220))
                    : null))
            : h('div', { style: { display: 'grid', placeItems: 'center', minHeight: 160, fontSize: 12, color: c.text2 } }, '提交后这里会显示结果'),
          last && last.status === 'completed'
            ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
                last.savedTo
                  ? h('span', { style: { fontSize: 11, color: c.ok } }, '已保存到视频库')
                  : tiny('保存到视频库', () => run(async () => {
                      const saved = await call('POST', '/save', { id: last.id, name: last.name || (defaultNamePrefix('scene') + shortStamp()) })
                      flash('已保存到视频库：' + pathName(saved.path || ''), c.ok)
                    }), { primary: true }),
                last.savedTo
                  ? tiny('打开文件夹', () => run(async () => { await call('POST', '/reveal', { path: last.savedTo }) }))
                  : tiny('放弃', () => run(async () => { await call('POST', '/discard', { id: last.id }) })),
                h('div', { style: { flex: 1 } }),
                last.elapsed ? h('span', { style: { fontSize: 11, color: c.text2, fontFamily: mono } }, Math.round(last.elapsed) + ' 秒') : null)
            : null)
        return h('div', { key: 'scene-main', style: { display: 'grid', gap: 12 } },
          banner,
          h('div', { style: { display: 'grid', gap: 12, gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', alignItems: 'stretch' } },
            stepOne, stepTwo, stepThree, stepFour),
          resultCard)
      }
      // What the engine is actually serving, versus what this tab needs. Only a
      // filename with an explicit marker lets us claim anything; otherwise stay
      // quiet instead of guessing wrong.
      const session = engine.session || {}
      const runningPipeline = session.pipeline || 'unknown'
      const wantPipeline = tab === 'ref' ? 'ref2va' : 'fl2va'
      const wantLabel = tab === 'ref' ? '参考图' : '首尾帧'
      const targetForTab = (engine.targets || []).find((item) => item.id === (tab === 'ref' ? 'ref' : 'fl'))
      const pipelineMismatch = !(engine.status === 'ready' && runningPipeline === wantPipeline)
      const presetForPipeline = (targetForTab && targetForTab.preset)
        || ((engine.presets || []).find((item) => item.pipeline === wantPipeline && item.source === 'custom') || {}).path
        || ((engine.presets || []).find((item) => item.pipeline === wantPipeline) || {}).path
        || ''
      // Selection is page-local, like a mail list: turning the page forgets it,
      // so an accidental tick on page 3 can never delete something on page 1.
      const pageSelected = (clips || []).filter((row) => selected[row.path]).length
      const pager = h('div', {
        style: {
          display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'center',
          marginTop: 12, fontSize: 12, color: c.text2, flexWrap: 'wrap',
        },
      },
      h('button', {
        type: 'button', disabled: pageInfo.page <= 1,
        onClick: () => setPage(Math.max(1, pageInfo.page - 1)),
        style: {
          padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap',
          cursor: pageInfo.page <= 1 ? 'default' : 'pointer', opacity: pageInfo.page <= 1 ? 0.45 : 1,
          border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
        },
      }, '‹ 上一页'),
      h('span', null, '第 ' + pageInfo.page + ' / ' + pageInfo.pages + ' 页 · 共 ' + pageInfo.total + ' 条'),
      h('button', {
        type: 'button', disabled: pageInfo.page >= pageInfo.pages,
        onClick: () => setPage(Math.min(pageInfo.pages, pageInfo.page + 1)),
        style: {
          padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap',
          cursor: pageInfo.page >= pageInfo.pages ? 'default' : 'pointer',
          opacity: pageInfo.page >= pageInfo.pages ? 0.45 : 1,
          border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
        },
      }, '下一页 ›'))
      // Deletion always goes through one dialog, whether it is one clip or many.
      const askDelete = (paths) => { if (paths && paths.length) setPendingDelete(paths) }

      const confirmDeleteNow = () => run(async () => {
        const paths = pendingDelete || []
        setPendingDelete(null)
        if (!paths.length) return
        const result = await call('POST', '/delete-files', { paths })
        setSelected({})
        const info = await call('GET', '/outputs?page=' + page + '&size=50')
        setClips(info.outputs || [])
        setPageInfo({ page: info.page || 1, pages: info.pages || 1, total: info.total || 0 })
        setPage(info.page || 1)
        const failed = (result.failed || []).length
        flash('已删除 ' + (result.deleted || []).length + ' 条' + (failed ? '，失败 ' + failed + ' 条' : ''))
      })

      const toggleSelected = (target) => setSelected((prev) => {
        const next = Object.assign({}, prev)
        if (next[target]) delete next[target]
        else next[target] = true
        return next
      })

      React.useEffect(() => {
        setSelected({})
      }, [page])

      // Auto-save changes job.savedTo over SSE; refetch the library right away
      // instead of waiting for the 5 s poll, so a freshly generated clip is
      // already the first row when the user reaches for Play.
      const savedJobsKey = state && Array.isArray(state.jobs)
        ? state.jobs.map((job) => String(job.id) + ':' + String(job.savedTo || '')).join('|')
        : ''
      React.useEffect(() => {
        if (tab !== 'outputs') return undefined
        let alive = true
        const load = async () => {
          try {
            const info = await call('GET', '/outputs?page=' + page + '&size=50')
            if (!alive) return
            setClips(info.outputs || [])
            setPageInfo({ page: info.page || 1, pages: info.pages || 1, total: info.total || 0 })
            if (info.page !== page) setPage(info.page)
          } catch { /* keep the previous list */ }
        }
        load()
        const timer = setInterval(load, 5000)
        return () => { alive = false; clearInterval(timer) }
      }, [tab, page, savedJobsKey])
      return h('div', { style: { height: '100%', overflow: 'auto', background: c.base, color: c.text, padding: '20px 24px 40px' } },
        // One fixed stack for every message, so nothing ever pushes the page.
        toast || engine.status === 'starting' ? h('div', {
          style: {
            position: 'fixed', top: 20,
            left: columnCenter === null ? '50%' : columnCenter,
            transform: 'translateX(-50%)', zIndex: 9998,
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10,
            pointerEvents: 'none', maxWidth: 'min(760px, 86vw)',
          },
        },
        engine.status === 'starting' ? h('div', {
          style: {
            display: 'flex', alignItems: 'center', gap: 10, padding: '14px 26px', borderRadius: 12,
            fontSize: 14, color: c.warn, background: c.layer1, border: '1px solid ' + c.warn,
            boxShadow: '0 12px 36px rgba(0,0,0,0.22)',
          },
        },
        h('span', { style: { width: 8, height: 8, borderRadius: 999, background: c.warn, flex: '0 0 auto' } }),
        h('span', null, '引擎首次启动要读约 19 GB 权重，通常 20–30 秒，请勿重复点击')) : null,
        toast ? h('div', {
          style: {
            display: 'flex', alignItems: 'center', gap: 10, padding: '14px 26px',
            borderRadius: toast.tone === c.error ? 12 : 999,
            fontSize: 14, color: toast.tone, background: c.layer1, border: '1px solid ' + toast.tone,
            boxShadow: '0 12px 36px rgba(0,0,0,0.22)', maxWidth: 'min(760px, 86vw)',
            pointerEvents: 'auto', userSelect: 'text', cursor: 'text',
          },
        },
        h('span', {
          style: { width: 8, height: 8, borderRadius: 999, background: toast.tone, flex: '0 0 auto' },
        }),
        h('span', {
          style: {
            overflow: 'hidden', whiteSpace: toast.tone === c.error ? 'normal' : 'nowrap',
            textOverflow: 'ellipsis', wordBreak: 'break-word',
          },
        }, toast.text)) : null,
        ) : null,
        // The player floats above the page so scrolling the queue never hides it.
        playing ? h(VideoModal, {
          playing,
          onClose: () => setPlaying(null),
          onReveal: (target) => run(async () => { await call('POST', '/reveal', { path: target }) }),
        }) : null,
        h('div', { ref: columnRef, className: 'tw-panel', style: { maxWidth: 1080, margin: '0 auto', display: 'grid', gap: 16 } },
          h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' } },
            h('h1', { style: { margin: 0, fontSize: 18, fontWeight: 600 } }, 'Tela 工作台'),
            h('span', { style: { fontSize: 12, color: c.text2 } }, 'MiniMax-H3 本地引擎'),
            h('div', { style: { flex: 1 } }),
            h('button', {
              type: 'button',
              title: uiLang === 'zh' ? '切换到英文 / Switch to English' : '切换到中文 / Switch to Chinese',
              onClick: () => setUiLang(uiLang === 'zh' ? 'en' : 'zh'),
              style: {
                padding: '5px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
              },
            }, uiLang === 'zh' ? 'English' : '中文'),
            h('button', {
              type: 'button',
              title: '查看 Tela 工作台的简单说明和下载地址',
              onClick: () => setHelpModal('guide'),
              style: {
                padding: '5px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
              },
            }, '说明文档'),
            h('button', {
              type: 'button',
              title: '感谢 tela 团队',
              onClick: () => setHelpModal('thanks'),
              style: {
                padding: '5px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
              },
            }, '致谢'),
            h('button', {
              type: 'button',
              title: '重新读取引擎状态、视频库和超分列表（不会离开当前页签）',
              onClick: softRefresh,
              style: {
                padding: '5px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
              },
            }, '刷新'),
            h('button', {
              type: 'button',
              title: '清空页面里填写的草稿（不会动配置和已生成的文件）',
              onClick: () => setClearOpen(true),
              style: {
                padding: '5px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
              },
            }, '清空草稿…'),
          ),
          // Machine telemetry, the way ComfyUI shows it: one compact line.
          (() => {
            const sys = state && state.sys
            if (!sys) return null
            const gb = (mb) => (mb === null || mb === undefined ? '—' : (mb / 1024).toFixed(1) + 'G')
            const vramRatio = sys.vramUsedMB && sys.vramTotalMB ? sys.vramUsedMB / sys.vramTotalMB : 0
            const ramRatio = sys.ramTotalMB ? (sys.ramTotalMB - sys.ramFreeMB) / sys.ramTotalMB : 0
            const vramTone = vramRatio >= 0.9 ? c.error : vramRatio >= 0.7 ? c.warn : (vramRatio >= 0.15 ? c.brand : c.text)
            const gpuTone = sys.gpuUtil === null ? c.text : sys.gpuUtil >= 90 ? c.error : sys.gpuUtil >= 60 ? c.warn : sys.gpuUtil >= 10 ? c.brand : c.text
            const tempTone = sys.gpuTempC === null ? c.text : sys.gpuTempC >= 85 ? c.error : sys.gpuTempC >= 72 ? c.warn : c.text
            const ramTone = ramRatio >= 0.9 ? c.error : ramRatio >= 0.75 ? c.warn : c.text
            const cell = (label, value, tone) => h('span', { style: { whiteSpace: 'nowrap' } },
              h('span', { style: { color: c.text2 } }, label + ' '),
              h('span', { style: { color: tone || c.text, fontFamily: mono, fontWeight: 600 } }, value))
            return h('div', {
              className: 'tw-strip',
              style: {
                display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap',
                fontSize: 11.5, padding: '6px 10px',
              },
            },
            cell('显存', gb(sys.vramUsedMB) + ' / ' + gb(sys.vramTotalMB), vramTone),
            cell('GPU', sys.gpuUtil === null ? '—' : sys.gpuUtil + '%', gpuTone),
            cell('温度', sys.gpuTempC === null ? '—' : sys.gpuTempC + '°C', tempTone),
            cell('内存', gb(sys.ramTotalMB - sys.ramFreeMB) + ' / ' + gb(sys.ramTotalMB), ramTone),
            h('span', { style: { color: c.text2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, sys.gpuName || ''))
          })(),
          h(EngineCard, {
            engine, busy, checking: checkingUpdate, onCheck: checkUpdate,
            onSettings: openSettings,
            onPresetConfig: () => openPresetForm('fl'),
            onInstallTela: installTela,
            installingTela,
            onPickTela: pickTela,
            onCancelInstall: cancelInstall,
            onInstallFfmpeg: installFfmpeg,
            onCancelFfmpeg: cancelFfmpeg,
            onStart: () => run(async () => {
              await call('POST', '/engine/start')
              flash('引擎启动成功', c.ok)
            }),
            onStop: () => run(() => call('POST', '/engine/stop')),
            onScan: scanTela, scanning,
            onFree: () => run(async () => {
              await call('POST', '/free')
              flash('显存已释放，进程保留；下次出片约 0.5 秒恢复')
            }),
            resources: engine.resources || { vramBudget: 'auto', gpuLimit: 100 },
            vramTotalMB: state && state.sys ? state.sys.vramTotalMB : null,
            onResources: (patch) => run(async () => {
              await call('POST', '/resources', patch)
              flash('已保存，重启引擎后生效', c.warn)
            }),
            onPreset: (path, label) => run(async () => {
              await call('POST', '/preset', { path })
              flash((label ? '已选好「' + label + '」的模型。' : '已选好模型。') + '启动或重启引擎后生效', c.warn)
            }),
          }),
          // Tabs and their hint live on ONE card, so the caption belongs to the
          // navigation instead of floating on the page background below it.
          h('div', {
            className: 'tw-card',
            // Pulled up so the navigation hugs the queue below it (6px instead of
            // the 16px column rhythm), which reads as "tab bar + its panel".
            style: { padding: '10px 12px', display: 'grid', gap: 8 },
          },
          h('div', { className: 'tw-tabs', style: { display: 'flex', gap: 4, flexWrap: 'wrap' } },
            tabs.map(([id, label]) => h('button', {
              key: id, type: 'button', onClick: () => setTab(id),
              className: 'tw-tab' + (tab === id ? ' tw-tab-on' : ''),
              style: {
                padding: '7px 16px', fontSize: 13, cursor: 'pointer', borderRadius: 9,
                background: 'transparent', border: 'none',
                color: tab === id ? c.text : c.text2,
                fontWeight: tab === id ? 600 : 500,
              },
            }, label))),
          tab === 'fl' || tab === 'ref'
            ? h('div', {
                style: { display: 'grid', gap: 2, fontSize: 11.5, color: c.text2, lineHeight: 1.6 },
              },
              h('span', null, tab === 'fl'
                ? '支持仅首帧、仅尾帧、首尾都给，或纯文本生成'
                : '放人物 / 场景 / 道具图或参考视频，走 Ref2VA 管线'),
              h('span', { style: { opacity: 0.7 } },
                '实测 · RTX 5060 Ti 16G + DDR5 32G · 15 秒 736×1312 · 耗时约 10 分钟'))
            : null),
          tab === 'fl' || tab === 'ref' ? h('div', { style: { display: 'grid', gap: 16 } },
            pipelineMismatch ? h('div', {
              style: {
                display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap',
                padding: '10px 14px', borderRadius: 10,
                border: '1px solid ' + c.warn, background: c.layer1,
              },
            },
            h('span', { style: { fontSize: 12.5, color: c.warn, lineHeight: 1.7 } },
              (engine.status === 'ready' ? '引擎现在跑的是别的功能' : '引擎还没启动')
              + '：要用' + wantLabel + '，点右边按钮'
              + (engine.status === 'ready' ? '换过去，引擎会重启（约 30 秒）' : '启动（约 30 秒）')
              + '。第一次用的话，先点上面的「配置模型」。'),
            h('div', { style: { flex: 1 } }),
            presetForPipeline ? button(switching ? '切换中…' : '切换并重启',
              () => switchPipeline(presetForPipeline), { primary: true, disabled: switching || busy })
              : h('span', { style: { fontSize: 11.5, color: c.text2 } },
                  '没找到' + wantLabel + '的模型配置，去启动引擎下方选择功能和模型，并启动引擎')) : null,
            h('div', {
              onPaste, onDrop,
              onDragOver: (event) => event.preventDefault(),
              style: { display: 'grid', gap: 12 },
            },
              form.shots.map((shot, index) => h('div', {
                key: shot.id + '-block',
                style: { display: 'grid', gap: 10 },
              },
              shotCard(shot, index, tab),
              shotTasks(shot))),
              // One add button, at the bottom of the queue: repeating it under
              // every clip made the list look like it grew another one each time.
              addBlock(),
            ),
          ) : null,
          tab === 'outputs' ? h('section', {
            style: {
              border: '1px solid ' + c.borderStrong, borderRadius: 12, background: c.layer1,
              boxShadow: '0 1px 3px rgba(0,0,0,0.07)', padding: 16,
            },
          },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 4 } },
            h('div', { style: { fontSize: 13, fontWeight: 600, color: c.text } },
              '视频库（' + pageInfo.total + '）'),
            h('div', { style: { flex: 1 } }),
            h('button', {
              type: 'button',
              onClick: () => run(async () => { await call('POST', '/reveal', { path: engine.output }) }),
              style: {
                padding: '5px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
              },
            }, '打开文件夹')),
          h('div', { style: { fontSize: 11.5, color: c.text2, marginBottom: 10, fontFamily: mono, wordBreak: 'break-all' } },
            state && state.outputDir ? '输出到 tela 安装文件夹下的 output' : ''),
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'nowrap', marginBottom: 10 } },
            h('button', {
              type: 'button', disabled: pageSelected < 2,
              onClick: () => setMergeList(clips.filter((row) => selected[row.path]).map((row) => row.path)),
              style: {
                padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap', flex: '0 0 auto',
                cursor: pageSelected < 2 ? 'default' : 'pointer',
                opacity: pageSelected < 2 ? 0.45 : 1,
                border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
              },
            }, '合并所选'),
            h('button', {
              type: 'button', disabled: pageSelected === 0,
              onClick: () => askDelete(Object.keys(selected)),
              style: {
                padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap', flex: '0 0 auto',
                cursor: pageSelected === 0 ? 'default' : 'pointer',
                opacity: pageSelected === 0 ? 0.45 : 1,
                border: '1px solid ' + c.error, background: 'transparent', color: c.error,
              },
            }, '删除本页选中'),
            h('button', {
              type: 'button', disabled: pageSelected === 0,
              onClick: () => setSelected({}),
              style: {
                padding: '5px 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap', flex: '0 0 auto',
                cursor: pageSelected ? 'pointer' : 'default',
                opacity: pageSelected ? 1 : 0.45,
                border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
              },
            }, '取消选中'),
            h('div', {
              style: { marginLeft: 6, fontSize: 11.5, color: c.text2, whiteSpace: 'nowrap', flex: '0 0 auto' },
            }, '本页选中 ' + pageSelected + ' 条')),
          clips === null
            ? h('div', { style: { fontSize: 12, color: c.text2 } }, '读取中…')
            : clips.length
              ? h('div', null,
                h('div', { style: { overflowX: 'auto' } },
                  h('div', {
                    style: {
                      minWidth: 1030, display: 'grid', gridTemplateColumns: '26px 1fr 60px 92px 86px 72px 104px 470px',
                      gap: 10, padding: '6px 0', borderBottom: '1px solid ' + c.borderStrong,
                      fontSize: 11, color: c.text2, fontWeight: 600,
                    },
                  },
                  h('input', {
                    type: 'checkbox',
                    checked: clips.length > 0 && clips.every((row) => selected[row.path]),
                    onChange: (event) => {
                      if (!event.target.checked) { setSelected({}); return }
                      const next = {}
                      for (const row of clips) next[row.path] = true
                      setSelected(next)
                    },
                  }),
                  h('span', null, '文件名'),
                  h('span', { style: { textAlign: 'right' } }, '时长'),
                  h('span', { style: { textAlign: 'right' } }, '分辨率'),
                  h('span', { style: { textAlign: 'right' } }, '种子'),
                  h('span', { style: { textAlign: 'right' } }, '大小'),
                  h('span', { style: { textAlign: 'right' } }, '保存时间'),
                  h('span', { style: { textAlign: 'right' } }, '操作')),
                  clips.map((file) => h('div', {
                    key: file.path,
                    style: {
                      minWidth: 1030, display: 'grid', gridTemplateColumns: '26px 1fr 60px 92px 86px 72px 104px 470px',
                      gap: 10, alignItems: 'center', padding: '5px 0',
                      borderTop: '1px solid ' + c.border, fontSize: 12, color: c.text2,
                    },
                  },
                  h('input', {
                    type: 'checkbox',
                    checked: Boolean(selected[file.path]),
                    onChange: () => toggleSelected(file.path),
                  }),
                  h('span', {
                    title: file.path,
                    style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: mono, color: c.text },
                  }, file.name),
                  h('span', { style: { textAlign: 'right', whiteSpace: 'nowrap', fontFamily: mono } },
                    file.probe && file.probe.duration ? file.probe.duration.toFixed(1) + 's' : '—'),
                  h('span', { style: { textAlign: 'right', whiteSpace: 'nowrap', fontFamily: mono } },
                    file.probe && file.probe.width ? file.probe.width + '×' + file.probe.height : '—'),
                  // Seed comes from the library index: it is what makes a clip
                  // reproducible, so it belongs in the table.
                  h('span', {
                    title: file.meta && file.meta.seed ? '种子 ' + file.meta.seed : '没有种子记录',
                    style: { textAlign: 'right', whiteSpace: 'nowrap', fontFamily: mono },
                  }, file.meta && file.meta.seed ? file.meta.seed : '—'),
                  h('span', { style: { textAlign: 'right', whiteSpace: 'nowrap' } },
                    (Math.round(file.bytes / 1024 / 102.4) / 10) + ' MB'),
                  h('span', { style: { textAlign: 'right', whiteSpace: 'nowrap', fontSize: 11 } },
                    new Date(file.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })),
                  h('div', { style: { display: 'flex', gap: 6, justifyContent: 'flex-end' } },
                    h('button', {
                      type: 'button',
                      onClick: () => setPlaying({
                        name: file.name,
                        url: API + '/clip?path=' + encodeURIComponent(file.path),
                        saved: true,
                        path: file.path,
                      }),
                      style: {
                        padding: '6px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                        border: '1px solid ' + c.borderStrong, background: c.layer1, color: c.text,
                      },
                    }, '播放'),
                    h('button', {
                      type: 'button',
                      onClick: () => run(async () => { await call('POST', '/reveal', { path: file.path }) }),
                      style: {
                        padding: '6px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                        border: '1px solid ' + c.border, background: 'transparent', color: c.text2,
                        whiteSpace: 'nowrap',
                      },
                    }, '在文件夹中打开'),
                    h('button', {
                      type: 'button',
                      onClick: () => continueFromFrame(file.path, 'fl'),
                      title: '提取这条视频的最后一帧，在首尾帧页新建一个镜头并填成首帧',
                      style: {
                        padding: '5px 8px', borderRadius: 8, fontSize: 11.5, cursor: 'pointer',
                        border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
                        whiteSpace: 'nowrap',
                      },
                    }, '续首尾帧'),
                    h('button', {
                      type: 'button',
                      onClick: () => continueFromFrame(file.path, 'ref'),
                      title: '提取这条视频的最后一帧，在参考图页新建一个镜头并填成参考图 1',
                      style: {
                        padding: '5px 8px', borderRadius: 8, fontSize: 11.5, cursor: 'pointer',
                        border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text,
                        whiteSpace: 'nowrap',
                      },
                    }, '续参考图'),
                    h('button', {
                      type: 'button',
                      onClick: () => askDelete([file.path]),
                      style: {
                        padding: '6px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
                        border: '1px solid ' + c.error, background: 'transparent', color: c.error,
                        whiteSpace: 'nowrap',
                      },
                    }, '删除'))))),
                pager)
              : h('div', { style: { fontSize: 12, color: c.text2 } },
                '视频库是空的。任务跑完后在「素材队列」里点「保存」，文件会出现在这里。')) : null,
      tab === 'feature' ? longVideoView() : null,
      tab === 'upscale' ? upscaleView() : null,
      tab === 'scene' ? sceneView() : null,
          tab === 'remake' ? remakeView() : null,
          tab === 'logs' ? h('pre', {
            style: {
              margin: 0, padding: 16, borderRadius: 12, fontSize: 11.5, lineHeight: 1.5,
              background: c.layer1, border: '1px solid ' + c.border, color: c.text2,
              fontFamily: mono, whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 520, overflow: 'auto',
            },
          }, log.length ? log.join('\n') : '（引擎未启动）') : null,
        ),
        presetForm ? h('div', {
          key: 'preset-modal',
          style: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 10000, display: 'grid', placeItems: 'center' },
          onClick: (event) => { if (event.target === event.currentTarget) closePresetForm() },
        },
        h('section', {
          className: 'tw-card tw-form',
          style: { padding: 18, display: 'grid', gap: 12, width: 'min(720px, 94vw)', maxWidth: '94vw', maxHeight: '88vh', overflowY: 'auto', overflowX: 'hidden', boxSizing: 'border-box', alignContent: 'start', wordBreak: 'break-word' },
        },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
          h('div', { style: { fontSize: 14, fontWeight: 600 } }, '配置模型'),
          h('span', { style: { fontSize: 11.5, color: c.text2, fontFamily: mono } },
            String(presetForm.file || '').split(/[\\/]/).pop()),
          h('div', { style: { flex: 1 } }),
          h('button', {
            type: 'button', onClick: closePresetForm, title: '关闭',
            style: { border: 'none', background: 'transparent', color: c.text2, fontSize: 15, cursor: 'pointer', padding: 4, lineHeight: 1 },
          }, '✕')),
        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
          [['fl', '首尾帧'], ['ref', '参考图'], ['remake', '换人'], ['scene', '换场景']].map(([id, label]) =>
            h('button', {
              key: id, type: 'button', onClick: () => openPresetForm(id),
              style: {
                padding: '6px 14px', borderRadius: 8, fontSize: 12.5, cursor: 'pointer',
                border: '1px solid ' + (presetForm.target === id ? c.brand : c.border),
                background: presetForm.target === id ? c.layer2 : 'transparent',
                fontWeight: presetForm.target === id ? 600 : 400,
                color: c.text,
              },
            }, label))),
        (() => {
          const det = state && state.engine && state.engine.detected
          const eff = det && det.effective
          if (!det || !det.exe || !eff || eff.mainModels !== 0) return null
          return h('div', {
            style: {
              padding: '8px 10px', borderRadius: 8, fontSize: 11.5, lineHeight: 1.7, color: c.text2,
              border: '1px solid color-mix(in srgb, ' + c.warn + ' 40%, transparent)',
              background: 'color-mix(in srgb, ' + c.warn + ' 8%, transparent)',
            },
          },
          h('div', { style: { color: c.warn, fontWeight: 600 } }, '还没有模型'),
          h('div', null, 'tela 本身不带模型。至少需要：'),
          h('div', null, '· 主模型（首尾帧或参考图）'),
          h('div', null, '· 文本编码器'),
          h('div', null, '· 视频 / 音频 VAE'),
          h('div', null, '下载后放到 tela 安装文件夹下的 model 里；或填好 ComfyUI 模型目录后自动使用那边的模型。'),
          h('div', null, '放好以后关闭这个窗口，点「重新扫描」。'))
        })(),
        (() => {
          const det = state && state.engine && state.engine.detected
          const missing2 = det && det.effective && Array.isArray(det.effective.missing) ? det.effective.missing : []
          if (!missing2.includes('vae')) return null
          return h('div', {
            style: {
              padding: '8px 10px', borderRadius: 8, fontSize: 11.5, lineHeight: 1.7, color: c.text2,
              border: '1px solid color-mix(in srgb, ' + c.warn + ' 40%, transparent)',
              background: 'color-mix(in srgb, ' + c.warn + ' 8%, transparent)',
            },
          },
          h('div', null,
            '需要 MiniMax H3 的视频 VAE 和音频 VAE：',
            h('br', null),
            '· 视频 VAE：如 minimax_h3_video_vae_int8_convrot.safetensors（或 minimax_h3_video_vae_fp16.safetensors）',
            h('br', null),
            '· 音频 VAE：如 minimax_h3_audio_vae_fp32.safetensors',
            h('br', null),
            '放到当前模型目录下的 vae 里（默认是 tela 安装文件夹下的 model\\vae；直接放进去，不要放子文件夹）。',
            h('br', null),
            'ComfyUI 用户：打开 ComfyUI 的 vae 文件夹，把里面的 minimax_h3_video_vae_*.safetensors 和 minimax_h3_audio_vae_fp32.safetensors 复制到当前模型目录下的 vae 里（默认是 tela 安装文件夹下的 model\\vae）。',
            h('br', null),
            '注意：不要设置错了路径——ComfyUI 的 models 文件夹请填到「ComfyUI 模型目录」，「模型目录」留空（只有模型放在别处才填）；VAE 要平铺放在当前模型目录的 vae 里。',
            h('br', null),
            '放完以后关闭这个窗口，点「重新扫描」。'))
        })(),
        (() => {
          const det = state && state.engine && state.engine.detected
          const enc = det && det.textEncoder
          const miss = det && det.effective && Array.isArray(det.effective.missing)
            && det.effective.missing.includes('text_encoders')
          if (!miss || (enc && enc.exists)) return null
          return h('div', {
            style: {
              padding: '8px 10px', borderRadius: 8, fontSize: 11.5, lineHeight: 1.7, color: c.text2,
              border: '1px solid color-mix(in srgb, ' + c.warn + ' 40%, transparent)',
              background: 'color-mix(in srgb, ' + c.warn + ' 8%, transparent)',
            },
          },
          h('div', { style: { color: c.warn, fontWeight: 600 } }, '还缺少文本编码器'),
          h('div', null, '需要 MiniMax H3 的文本编码器：'),
          h('div', null, '· INT8 主模型：qwen3vl_32b_minimax_h3_int8_convrot.safetensors（约 27 GB）'),
          h('div', null, '· INT4 主模型：qwen3vl_32b_minimax_h3_int4.safetensors（约 14.7 GB）'),
          h('div', null, '放到 tela 安装文件夹下的 model\\text_encoders 里。'),
          h('div', null, 'ComfyUI 用户填好 ComfyUI 模型目录后会自动使用那边的，不用下载；找不到的话，也可以把文本编码器文件复制到 tela 安装文件夹下的 model\\text_encoders 里。'),
          h('div', null, '放好以后关闭这个窗口，点「重新扫描」。'))
        })(),
        field('模型文件',
          h('select', {
            className: 'tw-select',
            value: presetForm.checkpoint,
            onChange: (event) => setPresetForm(Object.assign({}, presetForm, { checkpoint: event.target.value, dirty: true })),
            style: { padding: '0 30px 0 12px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
              border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text },
          },
          (() => {
            const rows = presetForm.models.slice()
            if (presetForm.checkpoint && !rows.some((row) => row.path.toLowerCase() === String(presetForm.checkpoint).toLowerCase() || row.name.toLowerCase() === String(presetForm.checkpoint).toLowerCase())) {
              rows.unshift({ name: String(presetForm.checkpoint), path: presetForm.checkpoint, root: 'x', missing: true })
            }
            return rows.map((row) => h('option', { key: row.path, value: row.path },
              row.name + (row.looksLike === false ? '（可能不是这个功能的模型）' : '') + (row.missing ? '（当前正在用）' : '')))
          })())),
        h('div', { style: { fontSize: 11, color: c.text2 } },
          '模型来自 tela 的模型目录和（设置了的话）ComfyUI 的模型目录；找不到就手动填路径。'),
        field('手动选择模型文件',
          h('div', { style: { display: 'flex', gap: 8 } },
            h('input', {
              value: presetForm.manualPath || '', readOnly: true, placeholder: '还没选择（列表里能找到就不用选）',
              title: presetForm.manualPath || '',
              style: { flex: 1, minWidth: 0, padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text, fontFamily: mono,
                background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none' },
            }),
            h('button', {
              type: 'button', className: 'tw-btn tw-ghost',
              onClick: () => run(async () => {
                const out = await call('POST', '/pick-file', { kind: 'safetensors' })
                if (out && out.path) {
                  setPresetForm((prev) => prev && Object.assign({}, prev, { manualPath: out.path, dirty: true }))
                } else if (out && out.error) {
                  flash(out.error, c.error)
                }
              }),
              style: { padding: '7px 14px', borderRadius: 8, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', color: c.text },
            }, '选择文件…'))),
        presetForm.fixed
          ? h('div', { style: { fontSize: 11.5, color: c.text2, lineHeight: 1.7, padding: '8px 10px', borderRadius: 8, background: c.layer2 } },
              '换人 / 换场景只需要选模型，其他参数（采样、步数、音频等）都是官方固定值，不需要改。')
          : h('div', { style: { display: 'grid', gap: 10 } },
              h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 130px', gap: 10 } },
                field('LoRA',
                  h('select', {
                    className: 'tw-select',
                    value: presetForm.lora,
                    onChange: (event) => setPresetForm(Object.assign({}, presetForm, { lora: event.target.value, dirty: true })),
                    style: { padding: '0 30px 0 12px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
                      border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text },
                  }, [h('option', { key: 'none', value: 'none' }, '暂不配置（速度会很慢）')].concat(
                    presetForm.loras.map((row) => h('option', { key: row.path, value: row.path }, row.name))))),
                field('强度', h('input', {
                  value: presetForm.loraStrength, inputMode: 'decimal',
                  onChange: (event) => setPresetForm(Object.assign({}, presetForm, { loraStrength: event.target.value, dirty: true })),
                  style: { width: '100%', boxSizing: 'border-box', padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text,
                    background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none' },
                }))),
              h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 130px', gap: 10 } },
                field('采样方式',
                  h('select', {
                    className: 'tw-select',
                    value: presetForm.sampler,
                    onChange: (event) => setPresetForm(Object.assign({}, presetForm, { sampler: event.target.value, dirty: true })),
                    style: { padding: '0 30px 0 12px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
                      border: '1px solid ' + c.borderStrong, background: c.layer2, color: c.text },
                  }, ['', 'euler', 'lcm', 'piflow', 'res_multistep', 'res_2s', 'er_sde', 'dpmpp_2m'].map((name) =>
                    h('option', { key: name, value: name }, name || '默认')))),
                field('cfg（一般不用改）', h('input', {
                  value: presetForm.cfg, inputMode: 'decimal', placeholder: '默认',
                  onChange: (event) => setPresetForm(Object.assign({}, presetForm, { cfg: event.target.value, dirty: true })),
                  style: { width: '100%', boxSizing: 'border-box', padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text,
                    background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none' },
                }))),
              field('采样步数表（默认用 pika 版 H3 的 6 步采样，留空用默认；要改必须递减并以 0 结尾）', h('input', {
                value: presetForm.knots, placeholder: '1.0,0.972...,0.0',
                onChange: (event) => setPresetForm(Object.assign({}, presetForm, { knots: event.target.value, dirty: true })),
                style: { padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text,
                  background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none' },
              })),
              h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, color: c.text2, cursor: 'pointer' } },
                h('input', {
                  type: 'checkbox', checked: Boolean(presetForm.spark),
                  onChange: (event) => setPresetForm(Object.assign({}, presetForm, { spark: event.target.checked, dirty: true })),
                }),
                '加速开关（spark）')),
        h('div', { style: { display: 'grid', gap: 5, fontSize: 12, color: c.text2 } },
          h('span', { style: { color: c.text, fontWeight: 600 } }, '文本编码器'),
          h('div', { style: { display: 'flex', gap: 8 } },
            h('input', {
              value: presetTextEncoder,
              placeholder: '留空 = 自动在模型目录和 ComfyUI 的 text_encoders 里查找',
              onChange: (event) => setPresetTextEncoder(event.target.value),
              style: {
                flex: 1, minWidth: 0, padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text,
                fontFamily: mono, background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none',
              },
            }),
            h('button', {
              type: 'button', className: 'tw-btn tw-ghost',
              onClick: () => run(async () => {
                const out = await call('POST', '/pick-file', { kind: 'safetensors' })
                if (out && out.path) setPresetTextEncoder(out.path)
                else if (out && out.error) flash(out.error, c.error)
              }),
              style: { padding: '7px 14px', borderRadius: 8, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', color: c.text },
            }, '选择文件…')),
          h('span', { style: { fontSize: 11, color: c.text2 } },
            '整个工作台共用。保存后会自动重新扫描；启动或重启引擎后生效。')),
        presetForm.error ? h('div', { style: { fontSize: 11.5, color: c.error } }, presetForm.error) : null,
        h('div', { style: { display: 'flex', gap: 10, justifyContent: 'flex-end', borderTop: '1px solid ' + c.border, paddingTop: 12, paddingBottom: 2, position: 'sticky', bottom: 0, background: c.layer1, zIndex: 2, marginTop: 2 } },
          button('取消', closePresetForm, { disabled: presetForm.saving }),
          button('保存', savePresetForm, { primary: true, disabled: presetForm.saving || !(Boolean(presetForm.checkpoint || String(presetForm.manualPath || '').trim()) || Object.values(presetDrafts.current).some((d) => d && d.dirty && d.target !== presetForm.target && (d.checkpoint || String(d.manualPath || '').trim()))) })))) : null,
        settingsForm ? h('div', {
          key: 'settings-modal',
          style: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 10000, display: 'grid', placeItems: 'center' },
          onClick: (event) => { if (event.target === event.currentTarget) setSettingsForm(null) },
        },
        h('section', {
          className: 'tw-card tw-form',
          style: { padding: 18, display: 'grid', gap: 12, width: 'min(720px, 94vw)', maxWidth: '94vw', maxHeight: '88vh', overflowY: 'auto', overflowX: 'hidden', boxSizing: 'border-box', alignContent: 'start', wordBreak: 'break-word' },
        },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
          h('div', { style: { fontSize: 14, fontWeight: 600 } }, '路径设置'),
          h('div', { style: { flex: 1 } }),
          h('button', {
            type: 'button', onClick: () => setSettingsForm(null), title: '关闭',
            style: { border: 'none', background: 'transparent', color: c.text2, fontSize: 15, cursor: 'pointer', padding: 4, lineHeight: 1 },
          }, '✕')),
        h('div', { style: { display: 'grid', gap: 8 } },
          h('div', {
            style: { padding: '8px 10px', borderRadius: 8, background: c.layer2, fontSize: 12, color: c.text2, lineHeight: 1.8 },
          },
          h('div', { style: { color: c.text, fontWeight: 600 } }, '新用户（没用过 ComfyUI，本机也没安装 MiniMax 相关模型）'),
          h('div', null, '自己下载模型，放到 tela 安装文件夹下的 model 文件夹（例如 D:\\Tela\\model），然后下面的输入框都不用填，点保存。')),
          h('div', {
            style: { padding: '8px 10px', borderRadius: 8, background: c.layer2, fontSize: 12, color: c.text2, lineHeight: 1.8 },
          },
          h('div', { style: { color: c.text, fontWeight: 600 } }, 'ComfyUI 用户（模型已经在 ComfyUI 里）'),
          h('div', null, '在下面「ComfyUI 模型目录」填 ComfyUI 的 models 文件夹，其他都不用填，点保存；模型不用复制。'))),
        h('div', { style: { fontSize: 12, color: c.text2, lineHeight: 1.7 } }, '模型放在别的位置（既不在 tela 安装文件夹下的 model 里，也不在 ComfyUI 里）？那就填「模型目录」那一格。'),
        h('div', { style: { display: 'grid', gap: 5, fontSize: 12, color: c.text2 } },
          h('span', { style: { color: c.text, fontWeight: 600 } }, 'tela.exe'),
          h('div', { style: { display: 'flex', gap: 8 } },
            h('input', {
              value: settingsForm.exe || '',
              placeholder: '留空 = 自动查找 tela.exe',
              onChange: (event) => setSettingsForm(Object.assign({}, settingsForm, { exe: event.target.value })),
              style: {
                flex: 1, minWidth: 0, padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text,
                fontFamily: mono, background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none',
              },
            }),
            h('button', {
              type: 'button', className: 'tw-btn tw-ghost',
              onClick: () => run(async () => {
                const out = await call('POST', '/pick-file', { kind: 'all' })
                if (out && out.path) {
                  setSettingsForm((prev) => prev && Object.assign({}, prev, { exe: out.path }))
                }
              }),
              style: { padding: '7px 14px', borderRadius: 8, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', color: c.text },
            }, '选择文件…')),
          h('span', { style: { fontSize: 11, color: c.text2 } }, '当前使用的 tela.exe。换了安装位置后可以直接选新的，保存后会自动重新扫描。')),
        [
          ['modelsDir', '模型目录', '只有模型放在别的位置时才需要填（既不在 tela 安装文件夹下的 model 里，也不在 ComfyUI 目录里）。新用户和 ComfyUI 用户都不用填。', '只有模型放在别处才填'],
          ['comfyDir', 'ComfyUI 模型目录', '新用户：不用填。ComfyUI 用户：填 ComfyUI 的 models 文件夹。', '新用户留空；ComfyUI 用户填 models 文件夹'],
          ['textEncoder', '文本编码器文件', '只有当 tela 找不到文本编码器时才填（默认它会自己找 tela 安装文件夹下的 model\\text_encoders 和 ComfyUI 目录）。', '一般不用填'],
        ].map(([key, label, help, placeholder]) =>
          h('label', { key, style: { display: 'grid', gap: 5, fontSize: 12, color: c.text2 } },
            h('span', { style: { color: c.text, fontWeight: 600 } }, label),
            h('input', {
              value: settingsForm[key],
              placeholder,
              onChange: (event) => setSettingsForm(Object.assign({}, settingsForm, { [key]: event.target.value })),
              style: { padding: '7px 10px', borderRadius: 8, fontSize: 12, color: c.text, fontFamily: mono,
                background: c.layer1, border: '1px solid ' + c.borderStrong, outline: 'none' },
            }),
            h('span', { style: { fontSize: 11, color: c.text2 } }, help))),
        settingsForm.error ? h('div', { style: { fontSize: 11.5, color: c.error } }, settingsForm.error) : null,
        h('div', { style: { display: 'flex', gap: 10, justifyContent: 'flex-end', borderTop: '1px solid ' + c.border, paddingTop: 12, paddingBottom: 2, position: 'sticky', bottom: 0, background: c.layer1, zIndex: 2, marginTop: 2 } },
          button('取消', () => setSettingsForm(null), { disabled: settingsForm.saving }),
          button('保存', saveSettings, { primary: true, disabled: settingsForm.saving })))) : null,
        comfyDirHint ? h(ConfirmDialog, {
          title: '模型目录看起来是 ComfyUI 的文件夹',
          detail: '「模型目录」填的是 ComfyUI 的 models 文件夹。\n\n如果要用 ComfyUI 的模型，请把它填到「ComfyUI 模型目录」，并清空「模型目录」；否则 tela 只会识别这个目录 vae 根文件夹里的 VAE，不会识别 ComfyUI 子文件夹里的 VAE，可能会一直提示缺 vae。\n\n你可以让插件自动改填并保存，也可以按当前设置继续保存。',
          extraLabel: '自动改填并保存',
          onExtra: () => {
            const form = comfyDirHint
            setComfyDirHint(null)
            persistSettings(Object.assign({}, form, {
              comfyDir: form.modelsDir,
              modelsDir: '',
              saving: false,
              error: '',
            }))
          },
          confirmLabel: '仍然保存',
          onConfirm: () => {
            const form = comfyDirHint
            setComfyDirHint(null)
            persistSettings(Object.assign({}, form, { saving: false, error: '' }))
          },
          onCancel: () => setComfyDirHint(null),
        }) : null,
        zoom ? h(Lightbox, { file: zoom.path, onClose: () => setZoom(null) }) : null,
        helpModal ? h(DocModal, {
          title: helpModal === 'guide' ? '说明文档' : '致谢',
          onClose: () => setHelpModal(''),
        }, helpModal === 'guide' ? h(GuideDoc) : h(ThanksDoc)) : null,
        mergeList ? h(MergeDialog, {
          paths: mergeList,
          onMove: moveMerge,
          onRemove: removeMerge,
          onConfirm: confirmMerge,
          onCancel: () => setMergeList(null),
        }) : null,
        presetCloseOpen ? h(ConfirmDialog, {
          title: '还有没保存的模型配置',
          detail: '关闭之后这些修改（包括文本编码器）会丢掉。',
          confirmLabel: '不保存，关闭',
          onConfirm: () => {
            presetDrafts.current = {}
            setPresetCloseOpen(false)
            setPresetForm(null)
          },
          onCancel: () => setPresetCloseOpen(false),
        }) : null,
        clearOpen ? h(ConfirmDialog, {
          title: '清空页面里的草稿？',
          detail: '会清掉：\n· 首尾帧 / 参考图：镜头、图片/视频、音频、提示词\n'
            + '· 换人：引导视频、参考帧、底图、提示词\n'
            + '· 换场景：源视频、目标帧、提示词\n'
            + '· 长视频：整体想法、分段长文、片段提示词\n'
            + '· 超分：勾选和拖入的源文件\n'
            + '· 视频库：勾选状态\n\n'
            + '不会动：\n· 模型配置 / 路径设置\n'
            + '· 自动保存、显存设置\n'
            + '· 已经生成的视频和上传到 input 的素材\n'
            + '· 已安装的 tela 和模型',
          confirmLabel: '清空草稿',
          onConfirm: clearDraftsNow,
          onCancel: () => setClearOpen(false),
        }) : null,
        pendingDelete ? h(ConfirmDialog, {
          title: '删除 ' + pendingDelete.length + ' 条成片？',
          detail: pendingDelete.slice(0, 6).map((target) => '· ' + target.split(/[\\/]/).pop()).join('\n')
            + (pendingDelete.length > 6 ? '\n…还有 ' + (pendingDelete.length - 6) + ' 条' : '')
            + '\n\n文件会从磁盘删除，不能撤销。',
          confirmLabel: '删除 ' + pendingDelete.length + ' 条',
          onConfirm: confirmDeleteNow,
          onCancel: () => setPendingDelete(null),
        }) : null,
      )
    }

    return {
      inject: ['slots', 'sidebarRight', 'sidebarRightTabs'],
      apply(ctx) {
        clientCtx = ctx
        ensureStyles()

        // The workbench also lives in the right sidebar, so it can sit beside the
        // conversation where the script is being written. A page tab needs a
        // mounted Session, which is exactly what this arrangement provides.
        const rightTabs = ctx.sidebarRightTabs || ctx.get('sidebarRightTabs')
        if (rightTabs && typeof rightTabs.register === 'function') {
          ctx.effect(() => {
            const offs = []
            try {
              offs.push(rightTabs.register({
                id: WORKBENCH_TAB_ID,
                kind: WORKBENCH_KIND,
                title: brandTitle,
                keepMounted: true,
                guide: [{
                  order: 30,
                  title: brandTitle,
                  description: brandDescription,
                }],
              }))
            } catch (error) {
              console.error('[tela-workbench] sidebar type failed:', error && error.message)
            }
            try {
              offs.push(ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
                name: 'sidebar.right.pane.tab', key: WORKBENCH_TAB_ID,
              }, PanelSafe)))
            } catch (error) {
              console.error('[tela-workbench] sidebar body failed:', error && error.message)
            }
            return () => {
              for (const off of offs) {
                try { off() } catch { /* already disposed */ }
              }
            }
          }, 'tela-workbench: sidebar workbench tab')
        }

        // A one-click entry in the conversation header, so the workbench can be
        // opened beside the script without hunting through the guide.
        try {
          ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
            name: 'conversation.session.header.utilities',
            id: 'tela-workbench-open',
            order: 60,
            label: brandTitle,
          }, OpenInSidebar))
        } catch (error) {
          console.error('[tela-workbench] header entry failed:', error && error.message)
        }


        // `main` and `sidebar.panellist` are declared lazily by the layout
        // owner, so a bare register() at apply time is silently dropped;
        // ctx.slots.inject(name, () => register(...)) is the supported form.
        ctx.effect(() => {
          const offs = []
          try {
            offs.push(ctx.slots.inject('main', () => ctx.slots.register({
              name: 'main', key: PANEL_ID,
            }, PanelSafe)))
          } catch (error) {
            console.error('[tela-workbench] main panel registration failed:', error && error.message)
          }
          try {
            offs.push(ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
              name: 'sidebar.panellist', id: PANEL_ID, order: 6, label: 'Tela',
            }, Icon)))
          } catch (error) {
            console.error('[tela-workbench] sidebar row registration failed:', error && error.message)
          }
          return () => {
            for (const off of offs) {
              if (typeof off !== 'function') continue
              try { off() } catch { /* already disposed */ }
            }
          }
        }, 'tela-workbench: panel + sidebar row')
      },
    }
  },
})
