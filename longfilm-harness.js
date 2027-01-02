import path from 'node:path'
import { promises as fsp } from 'node:fs'
import { fileURLToPath } from 'node:url'

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url))
const SKILL_DIR = path.join(PLUGIN_DIR, 'skills', 'long-video')
const FPS = 24

export const LONG_VIDEO_SECTIONS = [
  'integrated_multimodal_description',
  'overall_soundscape',
  'non_diegetic_music',
]
export const LONG_VIDEO_SEGMENT_KEYS = [
  'start_observation',
  ...LONG_VIDEO_SECTIONS,
]
export const LONG_VIDEO_MIN_SEGMENTS = 2
export const LONG_VIDEO_MAX_SEGMENTS = 12
export const LONG_VIDEO_MIN_FRAMES = 5
export const LONG_VIDEO_MAX_FRAMES = 362

function clean(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function cleanArray(value) {
  return Array.isArray(value) ? value.map(clean).filter(Boolean) : []
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function isValidLongVideoFrames(value) {
  return Number.isInteger(value)
    && value >= LONG_VIDEO_MIN_FRAMES
    && value <= LONG_VIDEO_MAX_FRAMES
    && (value - 5) % 17 === 0
}

export function longVideoFramesToSeconds(frames) {
  return Number(frames) / FPS
}

function findJsonEnd(text, start) {
  const stack = [text[start] === '{' ? '}' : ']']
  let inString = false
  let escape = false
  for (let index = start + 1; index < text.length; index += 1) {
    const character = text[index]
    if (inString) {
      if (escape) {
        escape = false
      } else if (character === '\\') {
        escape = true
      } else if (character === '"') {
        inString = false
      }
      continue
    }
    if (character === '"') {
      inString = true
    } else if (character === '{') {
      stack.push('}')
    } else if (character === '[') {
      stack.push(']')
    } else if (character === '}' || character === ']') {
      if (stack[stack.length - 1] !== character) return -1
      stack.pop()
      if (!stack.length) return index
    }
  }
  return -1
}

function findContainerJson(text, start) {
  let best = null
  for (let index = start; index < text.length; index += 1) {
    if (text[index] !== '{' && text[index] !== '[') continue
    const end = findJsonEnd(text, index)
    if (end < 0) continue
    try {
      const value = JSON.parse(text.slice(index, end + 1))
      if (value && typeof value === 'object') {
        const length = end - index + 1
        if (!best || length > best.length) best = { value, length }
        index = end
      }
    } catch { /* try the next container */ }
  }
  return best ? best.value : null
}

export function parseLongVideoJson(raw) {
  const source = String(raw || '').replace(/^\uFEFF/, '').trim()
  if (!source) return null
  const texts = []
  const fences = /```(?:json)?\s*([\s\S]*?)```/gi
  for (const match of source.matchAll(fences)) {
    const inner = match[1].trim()
    if (inner) texts.push(inner)
  }
  texts.push(source)
  for (const text of texts) {
    try {
      const value = JSON.parse(text)
      if (value && typeof value === 'object') return value
    } catch { /* try a container inside this text */ }
    const recovered = findContainerJson(text, 0)
    if (recovered) return recovered
  }
  return null
}

const LONG_VIDEO_DELIVERY_HEADING = /(?:模式路由|输出模式|输出格式|输出规范|输出双语|双语规范|双语输出|交付格式|交付规范|响应格式|响应模式|mode\s*routing|output\s+(?:mode|modes|format|formats|requirements)|response\s*(?:format|mode)|bilingual\s+(?:output|format|version)|Mode\s+[A-Z]\b)/i

// A selected style can be a complete human-facing prompt skill (for example a
// director skill with Mode A-J output routing and bilingual duplicate prompts).
// The long-video writer needs those creative principles but its response format
// is fixed to one JSON object. Omit whole Markdown sections whose heading asks
// for a different delivery format; keep all visual, cinematic and continuity
// guidance. The profile itself is never modified.
export function sanitizeLongVideoStyleExtra(extra) {
  const text = String(extra || '').replace(/\r\n?/g, '\n')
  if (!text.trim()) return ''
  const lines = text.split('\n')
  const headings = []
  let fenced = false
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (/^\s*(?:```|~~~)/.test(line)) {
      fenced = !fenced
      continue
    }
    if (fenced) continue
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (match) headings.push({ index, level: match[1].length, title: match[2] })
  }
  if (!headings.length) return text
  const ranges = []
  for (let headingIndex = 0; headingIndex < headings.length; headingIndex += 1) {
    const heading = headings[headingIndex]
    if (!LONG_VIDEO_DELIVERY_HEADING.test(heading.title)) continue
    let end = lines.length
    for (let next = headingIndex + 1; next < headings.length; next += 1) {
      if (headings[next].level <= heading.level) {
        end = headings[next].index
        break
      }
    }
    ranges.push([heading.index, end])
  }
  if (!ranges.length) return text
  ranges.sort((left, right) => left[0] - right[0])
  const merged = []
  for (const range of ranges) {
    const last = merged[merged.length - 1]
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1])
    else merged.push(range.slice())
  }
  const kept = []
  let cursor = 0
  for (const [start, end] of merged) {
    while (cursor < start) kept.push(lines[cursor++])
    cursor = Math.max(cursor, end)
  }
  while (cursor < lines.length) kept.push(lines[cursor++])
  return kept.join('\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

export async function readLongVideoSkills(kind, mode) {
  let files
  if (kind === 'plan') {
    const modeFile = mode === 'firstframe' ? 'first-frame-plan.md' : 'text-plan.md'
    files = ['plan.md', modeFile]
  } else if (kind === 'segment') {
    files = ['base.md', 'segment.md']
  } else {
    throw new Error('Unsupported long-video skill kind: ' + kind)
  }
  const sections = []
  for (const file of files) {
    const text = await fsp.readFile(path.join(SKILL_DIR, file), 'utf8')
    sections.push('--- ' + file + ' ---\n' + text.trim())
  }
  return sections.join('\n\n')
}

export function longPlanSystem({ mode, skillText }) {
  const modeLine = mode === 'firstframe'
    ? 'An actual first-frame image is attached. It is the real opening frame of the long video; inspect it before planning, and never contradict it. Treat it as the first frame condition, not as a <Picture 1> reference.'
    : 'No starting image is attached. Establish concrete, stable visual facts from the user story idea.'
  return [
    'You are the planning stage of the Creative Studio long-video prompt harness.',
    'You plan a MiniMax-H3 FL2VA (first/last-frame video) long video as a small number of separately generated clips.',
    'You do not write final H3 prompts. Return ONLY one JSON object describing the plan.',
    modeLine,
    'Rules:',
    '- You decide the number of clips. It must be between 2 and 12.',
    '- You decide each clip\'s frame count. It must be an integer of the form 5 + 17n, between 5 and 362 inclusive (24 fps; 362 frames is about 15.08 seconds). Do not output seconds.',
    '- The user may give a clip count or duration; these harness ranges still win. Choose the number of clips and lengths that fit the story.',
    '- All plan text must be English. Native-language dialogue or on-screen text belongs in the original idea and will be handled by the segment writer; do not include dialogue lines in the plan.',
    '- Establish a concrete visual world: characters, setting, lighting, camera style, audio, and a short list of exact anchors that later prompts will preserve.',
    '- Anchors are short English visual or audible terms (character, wardrobe, location, lighting, camera, or sound motif) that can be naturally repeated across clips. Use 3-8 anchors; avoid abstract words.',
    '- Every clip needs a frames value, a concrete start state, a beat, and an end state. Keep the beats in chronological order and continue the same story.',
    '- Make gaze, action, and spatial relationships explicit in the beats: who looks at or acts on what, where the target is in frame, and where the camera is. Do not leave a gaze or interaction implied.',
    '- Plans for later clips start from an intended end state, but the real previous clip\'s last frame will be authoritative when each prompt is written. Keep plan starts plausible and compatible with the story.',
    '- First-frame mode: the plan must begin from the attached image. If the user idea needs something not visible in that image, plan a visible transition from the image rather than contradicting it.',
    '- Text-only mode: there is no starting image. Make clip 1\'s start state complete enough for the segment writer, because clip 1 cannot see a real frame.',
    '- Do not use tools. Do not add unrequested major characters, locations, or plot events.',
    '',
    'JSON schema (use these exact keys):',
    '{',
    '  "characters": ["Mia — a woman in her 20s with ..."],',
    '  "setting": "specific location and time of day",',
    '  "lighting": "specific light and colour facts",',
    '  "camera": "framing, lens, movement and visual style",',
    '  "audio": "ambience, recurring sounds and music policy",',
    '  "anchors": ["Mia", "red coat", "rainy street", "sub-bass mechanical hum"],',
    '  "segments": [',
    '    {"frames": 124, "start": "concrete starting state", "beat": "what happens in this clip", "end": "concrete end state"}',
    '  ]',
    '}',
    'Return JSON only: no Markdown fences, no preamble, no trailing text.',
    '',
    'SELECTED FIXED SKILLS:',
    skillText,
  ].join('\n')
}

export function validateLongVideoPlan(raw) {
  const issues = []
  if (!isObject(raw)) {
    return { ok: false, issues: ['Plan is not a JSON object'], plan: null }
  }
  const characters = cleanArray(raw.characters)
  const setting = clean(raw.setting)
  const lighting = clean(raw.lighting)
  const camera = clean(raw.camera)
  const audio = clean(raw.audio)
  const anchors = cleanArray(raw.anchors)
  if (!characters.length) issues.push('characters must contain at least one character or subject description')
  if (!setting) issues.push('setting must be a non-empty string')
  if (!lighting) issues.push('lighting must be a non-empty string')
  if (!camera) issues.push('camera must be a non-empty string')
  if (!audio) issues.push('audio must be a non-empty string')
  if (anchors.length < 3) issues.push('anchors must contain at least three short visual anchors')
  if (anchors.length > 12) issues.push('anchors must contain no more than twelve items')
  if (new Set(anchors.map((item) => item.toLowerCase())).size !== anchors.length) {
    issues.push('anchors must not contain duplicates')
  }

  const rawSegments = Array.isArray(raw.segments) ? raw.segments : []
  if (rawSegments.length < LONG_VIDEO_MIN_SEGMENTS || rawSegments.length > LONG_VIDEO_MAX_SEGMENTS) {
    issues.push('segments must contain between ' + LONG_VIDEO_MIN_SEGMENTS + ' and ' + LONG_VIDEO_MAX_SEGMENTS + ' clips')
  }
  const segments = []
  rawSegments.forEach((item, index) => {
    const label = 'Segment ' + (index + 1)
    const frames = item && item.frames
    if (!isValidLongVideoFrames(frames)) {
      issues.push(label + ' frames must be an integer of the form 5 + 17n between 5 and 362')
    }
    const start = clean(item && item.start)
    const beat = clean(item && item.beat)
    const end = clean(item && item.end)
    if (!start) issues.push(label + ' start must be a non-empty string')
    if (!beat) issues.push(label + ' beat must be a non-empty string')
    if (!end) issues.push(label + ' end must be a non-empty string')
    segments.push({ frames, start, beat, end })
  })

  if (issues.length) return { ok: false, issues, plan: null }
  return {
    ok: true,
    issues: [],
    plan: { characters, setting, lighting, camera, audio, anchors, segments },
  }
}

function planContextLines(plan, currentIndex) {
  const lines = [
    'CHARACTERS:',
    ...plan.characters.map((item) => '- ' + item),
    '',
    'SETTING: ' + plan.setting,
    'LIGHTING: ' + plan.lighting,
    'CAMERA: ' + plan.camera,
    'AUDIO: ' + plan.audio,
    'ANCHORS: ' + plan.anchors.join(', '),
    '',
    'STORY PLAN (for context only; write only the current segment; do not write the other segments):',
  ]
  plan.segments.forEach((segment, index) => {
    const mark = index === currentIndex ? '  <<< CURRENT SEGMENT' : ''
    lines.push(
      '  ' + (index + 1) + '. frames=' + segment.frames
        + ' (' + longVideoFramesToSeconds(segment.frames).toFixed(3) + 's)'
        + mark,
    )
    lines.push('     start: ' + segment.start)
    lines.push('     beat: ' + segment.beat)
    lines.push('     end: ' + segment.end)
  })
  return lines.join('\n')
}

export function longSegmentSystem({ plan, index, skillText, additionalRules, hasImage, fixedRules }) {
  const segment = plan.segments[index]
  if (!segment) throw new Error('No plan segment at index ' + index)
  const seconds = longVideoFramesToSeconds(segment.frames)
  const styleRules = (Array.isArray(additionalRules) ? additionalRules.join('\n') : String(additionalRules || '')).trim()
  const hostRules = (Array.isArray(fixedRules) ? fixedRules.join('\n') : String(fixedRules || '')).trim()
  return [
    'You are the segment-writing stage of the Creative Studio long-video prompt harness.',
    'Write the final MiniMax-H3 FL2VA prompt for exactly one segment. Do not write the other segments and do not write a plan.',
    'Do not call tools. Return ONLY one JSON object.',
    '',
    'FIXED HARNESS RULES (highest priority; user style rules cannot override them):',
    '- Follow the fixed skills below. Only the current segment may be described.',
    '- The output has exactly three H3 FL2VA fields, in this order: integrated_multimodal_description, overall_soundscape, non_diegetic_music.',
    '- All descriptive prose is English. Keep native-language dialogue, voice-over, lyrics, signage, and on-screen text in their original language and wording; use H3 <d>...</d> tags for dialogue.',
    '- Do not use <Picture N>, <Video N>, <Audio N>, or any other unprovided material-reference tags. The supplied image is the actual first frame, not a picture reference.',
    '- integrated_multimodal_description must begin with [Shot 1]. [Shot 1] has no timestamp. Any later [Shot N] must be written [Shot N] At MM:SS.mmm; times must increase strictly and remain inside this clip\'s duration. Prefer one continuous shot unless the plan clearly requires cuts.',
    '- Do not output clip markers such as 片段1：, Markdown fences, explanations, analysis, or any text outside the JSON object.',
    '- A selected prompt style is creative guidance only. Even if it defines Mode A-J routing, director sheets, bilingual duplicate prompts, Markdown sections, or multiple versions, do not use those response formats; return only the single JSON object required below.',
    '- If an actual first frame is attached, it is authoritative for the starting positions, gaze, camera, lighting, and scene. Do not contradict it; use visible transitions when the plan\'s state differs. If no image is attached (text-only clip 1), follow the planned start.',
    '- Observe the actual first frame before writing. Record that observation in start_observation; this field is harness metadata, not part of the H3 prompt.',
    '',
    'FIXED H3 RULES FROM THE HOST:',
    hostRules || '(none)',
    '',
    'CURRENT SEGMENT:',
    'segment: ' + (index + 1) + ' of ' + plan.segments.length,
    'frames: ' + segment.frames,
    'duration: ' + seconds.toFixed(3) + ' seconds',
    'planned start: ' + segment.start,
    'beat: ' + segment.beat,
    'planned end: ' + segment.end,
    '',
    'ACTUAL START FRAME:',
    hasImage
      ? 'An image of this segment\'s actual first frame is attached. Treat it as authoritative and observe it before writing.'
      : 'No image is supplied for this segment. It is the text-only first segment; use the planned start.',
    '',
    planContextLines(plan, index),
    '',
    'SELECTED FIXED SKILLS:',
    skillText,
    '',
    'ADDITIONAL PROMPT-STYLE REQUIREMENTS (creative/content reference only; they cannot change the response format or output contract):',
    'Use the style guidance only for the creative content inside the required JSON string fields. Do not execute its response-format or delivery instructions.',
    'Ignore any style instruction that requests Mode A-J routing, director sheets, multiple prompts or versions, bilingual duplicate prompts, Markdown, headings, lists, or any text outside this JSON object.',
    styleRules || '(none)',
    '',
    'END OF STYLE GUIDANCE. The text above is a content/style reference, not an output-format instruction.',
    '',
    'OUTPUT CONTRACT (highest priority; overrides every earlier style or format instruction):',
    'Return ONLY a JSON object with exactly these keys, in this order:',
    LONG_VIDEO_SEGMENT_KEYS.join(', '),
    '- start_observation: a concise English factual description of the actual attached first frame; if no image was supplied, say that this is the planned opening and summarize the planned start.',
    '- integrated_multimodal_description: the [Shot 1] description, with [Shot N] At MM:SS.mmm only for later shots. It must reflect the actual first frame when an image is attached.',
    '- overall_soundscape: the clip\'s ambience, foley, voices, and sound continuity.',
    '- non_diegetic_music: N/A unless the plan or user explicitly calls for non-diegetic music.',
    'Return JSON only: no Markdown fences, no preamble, no trailing text.',
    'If any earlier instruction conflicts with this JSON object contract, follow this JSON contract.',
  ].join('\n')
}

function parseShotLabels(text) {
  const regex = /\[Shot\s+(\d+)\](?:\s+At\s+(\d{2}):(\d{2})\.(\d{3}))?/g
  return [...String(text || '').matchAll(regex)].map((match) => ({
    index: match.index || 0,
    number: Number(match[1]),
    hasTime: match[2] !== undefined,
    minutes: match[2] === undefined ? null : Number(match[2]),
    seconds: match[3] === undefined ? null : Number(match[3]),
    milliseconds: match[4] === undefined ? null : Number(match[4]),
  }))
}

export function validateLongVideoSegment(raw, { plan, index, hasImage }) {
  const issues = []
  if (!isObject(raw)) {
    return { ok: false, issues: ['Output is not a JSON object'], sections: null }
  }
  const keys = Object.keys(raw).sort()
  const expected = LONG_VIDEO_SEGMENT_KEYS.slice().sort()
  if (keys.length !== expected.length || keys.some((key, position) => key !== expected[position])) {
    issues.push('Output must contain exactly these keys: ' + LONG_VIDEO_SEGMENT_KEYS.join(', '))
    return { ok: false, issues, sections: null }
  }
  const sections = {}
  for (const key of LONG_VIDEO_SEGMENT_KEYS) {
    const value = raw[key]
    if (typeof value !== 'string' || !value.trim()) {
      issues.push('Field ' + key + ' must be a non-empty string')
      continue
    }
    sections[key] = value.trim()
  }
  if (issues.length) return { ok: false, issues, sections: null }

  const integrated = sections.integrated_multimodal_description
  const allText = LONG_VIDEO_SECTIONS.map((key) => sections[key]).join('\n')
  const duration = longVideoFramesToSeconds(plan.segments[index].frames)

  if (!integrated.startsWith('[Shot 1]')) {
    issues.push('integrated_multimodal_description must begin with [Shot 1]')
  }
  if (/```/.test(JSON.stringify(raw))) {
    issues.push('Output must not contain Markdown fences')
  }
  if (/(?:^|\n)\s*(?:片段|第)\s*[0-9一二三四五六七八九十]+\s*(?:段|：|\:)/.test(allText)) {
    issues.push('Do not include clip markers inside a segment prompt')
  }
  if (/<(?:Picture|Video|Audio)\s+\d+>/i.test(allText)) {
    issues.push('Do not use <Picture N>, <Video N>, or <Audio N> reference tags in a long-video segment')
  }

  const shots = parseShotLabels(integrated)
  if (!shots.length) {
    issues.push('integrated_multimodal_description has no [Shot N] label')
  } else {
    if (shots[0].index !== 0 || shots[0].number !== 1) {
      issues.push('integrated_multimodal_description must start with [Shot 1]')
    }
    let previousNumber = 0
    let previousTime = 0
    for (const shot of shots) {
      if (shot.number !== previousNumber + 1) {
        issues.push('Shot labels must be sequential, starting at [Shot 1]')
        break
      }
      if (shot.number === 1) {
        if (shot.hasTime) issues.push('[Shot 1] must not have a timestamp')
      } else {
        if (!shot.hasTime) {
          issues.push('[Shot ' + shot.number + '] needs an "At MM:SS.mmm" timestamp')
        } else {
          if (shot.seconds >= 60) issues.push('[Shot ' + shot.number + '] has an invalid timestamp')
          const time = shot.minutes * 60 + shot.seconds + shot.milliseconds / 1000
          if (time <= previousTime) issues.push('Shot timestamps must increase strictly')
          if (time >= duration) issues.push('[Shot ' + shot.number + '] timestamp is outside this clip')
          previousTime = time
        }
      }
      previousNumber = shot.number
    }
  }

  const observation = sections.start_observation
  const requiredAnchors = hasImage
    ? plan.anchors.filter((anchor) => observation.toLowerCase().includes(anchor.toLowerCase()))
    : plan.anchors
  const finalTextLower = allText.toLowerCase()
  for (const anchor of requiredAnchors) {
    if (!finalTextLower.includes(anchor.toLowerCase())) {
      issues.push('The three H3 fields are missing continuity anchor: ' + anchor)
    }
  }

  if (issues.length) return { ok: false, issues, sections: null }
  return { ok: true, issues: [], sections }
}

export function renderLongVideoSegment(sections) {
  return [
    'integrated_multimodal_description: ' + sections.integrated_multimodal_description.trim(),
    '',
    'overall_soundscape: ' + sections.overall_soundscape.trim(),
    '',
    'non_diegetic_music: ' + sections.non_diegetic_music.trim(),
  ].join('\n')
}
