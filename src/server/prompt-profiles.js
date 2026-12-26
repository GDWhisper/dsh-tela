// Prompt profile persistence and official MiniMax-H3 / H3-Image system prompt builders.
import { promises as fsp } from 'node:fs'
import path from 'node:path'

export const PROMPT_PROFILE_GROUPS = ['fl', 'ref', 'long']
export const PROMPT_PROFILE_DEFAULT_IDS = {
  fl: 'default-fl-standard',
  ref: 'default-ref-standard',
  long: 'default-long-standard',
}
export const PROMPT_PROFILE_DEFAULT_NAME = '标准 H3 提示词扩写'
// These were plugin-only suggestions, not part of the official H3 guide.
// The standard profiles are cleaned up on read so old files keep their custom
// styles but lose those non-official defaults from the standard H3 styles.
export const PROMPT_LEGACY_DEFAULT_RULE_IDS = new Set([
  'fl-time-beats', 'fl-length', 'fl-visual',
  'ref-subject', 'ref-visual',
  'long-time-beats', 'long-length', 'long-visual',
])

export function defaultPromptProfile(group) {
  return {
    id: PROMPT_PROFILE_DEFAULT_IDS[group],
    group,
    name: PROMPT_PROFILE_DEFAULT_NAME,
    rules: [],
    extra: '',
  }
}

export function normalizePromptRule(raw, fallbackId) {
  const item = raw && typeof raw === 'object' ? raw : {}
  const text = String(item.text || '').trim()
  if (!text) return null
  const id = String(item.id || fallbackId || '').trim() || fallbackId || 'rule'
  return {
    id,
    label: String(item.label || '').trim().slice(0, 80),
    text: text.slice(0, 4000),
    enabled: item.enabled !== false,
  }
}

export function normalizePromptProfile(raw) {
  if (!raw || typeof raw !== 'object') return null
  const group = PROMPT_PROFILE_GROUPS.includes(raw.group) ? raw.group : ''
  if (!group) return null
  const id = String(raw.id || '').trim()
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(id)) return null
  const name = String(raw.name || '').trim().slice(0, 80)
  if (!name) return null
  const seen = new Set()
  const rules = []
  const rawRules = Array.isArray(raw.rules) ? raw.rules : []
  for (let index = 0; index < rawRules.length && rules.length < 60; index += 1) {
    const rule = normalizePromptRule(rawRules[index], 'rule-' + (index + 1))
    if (!rule) continue
    let candidate = rule.id
    let suffix = 1
    while (seen.has(candidate)) {
      suffix += 1
      candidate = rule.id + '-' + suffix
    }
    rule.id = candidate
    seen.add(rule.id)
    rules.push(rule)
  }
  return {
    id,
    group,
    name,
    rules,
    extra: String(raw.extra || '').trim().slice(0, 20000),
  }
}

let promptProfilesWriteQueue = Promise.resolve()
async function readPromptProfiles() {
  const target = promptProfilesPath()
  if (!target) return []
  try {
    const text = (await fsp.readFile(target, 'utf8')).replace(/^\uFEFF/, '')
    const parsed = JSON.parse(text)
    if (Array.isArray(parsed)) return parsed
    return parsed && Array.isArray(parsed.profiles) ? parsed.profiles : []
  } catch {
    return []
  }
}
function writePromptProfiles(profiles) {
  const target = promptProfilesPath()
  if (!target) return Promise.resolve()
  const run = async () => {
    await fsp.mkdir(path.dirname(target), { recursive: true })
    await fsp.writeFile(target, JSON.stringify(profiles, null, 2), 'utf8')
  }
  const next = promptProfilesWriteQueue.then(run, run)
  promptProfilesWriteQueue = next.catch(() => undefined)
  return next
}
async function listPromptProfiles() {
  const stored = await readPromptProfiles()
  const profiles = {}
  const seenIds = new Set()
  const names = {}
  for (const group of PROMPT_PROFILE_GROUPS) {
    profiles[group] = []
    names[group] = new Set()
  }
  for (const raw of stored) {
    const profile = normalizePromptProfile(raw)
    if (!profile || seenIds.has(profile.id) || names[profile.group].has(profile.name)) continue
    if (profile.id === PROMPT_PROFILE_DEFAULT_IDS[profile.group]) {
      profile.rules = profile.rules.filter((rule) => !PROMPT_LEGACY_DEFAULT_RULE_IDS.has(rule.id))
    }
    seenIds.add(profile.id)
    names[profile.group].add(profile.name)
    profiles[profile.group].push(profile)
  }
  for (const group of PROMPT_PROFILE_GROUPS) {
    if (!profiles[group].length) profiles[group].push(defaultPromptProfile(group))
  }
  return profiles
}

async function savePromptProfiles(rawProfiles) {
  if (!Array.isArray(rawProfiles)) {
    throw Object.assign(new Error('提示词风格列表格式不正确'), { status: 400 })
  }
  if (rawProfiles.length > 120) {
    throw Object.assign(new Error('提示词风格最多 120 个'), { status: 400 })
  }
  const seenIds = new Set()
  const names = {}
  const groupCounts = {}
  for (const group of PROMPT_PROFILE_GROUPS) {
    names[group] = new Set()
    groupCounts[group] = 0
  }
  const profiles = []
  for (const raw of rawProfiles) {
    if (raw && typeof raw.name === 'string' && raw.name.trim().length > 80) {
      throw Object.assign(new Error('提示词风格名称最多 80 个字符'), { status: 400 })
    }
    const rawExtra = raw && typeof raw.extra === 'string' ? raw.extra : ''
    if (rawExtra.length > 20000) {
      throw Object.assign(new Error('额外要求最多 20000 个字符'), { status: 400 })
    }
    const rawRules = raw && Array.isArray(raw.rules) ? raw.rules : []
    if (rawRules.length > 60) {
      throw Object.assign(new Error('单个风格最多 60 条要求'), { status: 400 })
    }
    let rawRuleChars = 0
    for (const rule of rawRules) {
      if (!rule || typeof rule !== 'object') continue
      if (typeof rule.label === 'string' && rule.label.trim().length > 80) {
        throw Object.assign(new Error('要求名称最多 80 个字符'), { status: 400 })
      }
      const ruleText = typeof rule.text === 'string' ? rule.text : ''
      if (ruleText.length > 4000) {
        throw Object.assign(new Error('单条要求最多 4000 个字符'), { status: 400 })
      }
      rawRuleChars += ruleText.length
    }
    if (rawExtra.length + rawRuleChars > 30000) {
      throw Object.assign(new Error('单个风格的要求内容太长（最多约 30000 个字符）'), { status: 400 })
    }
    const profile = normalizePromptProfile(raw)
    if (!profile) {
      throw Object.assign(new Error('提示词风格内容不完整'), { status: 400 })
    }
    if (seenIds.has(profile.id)) {
      throw Object.assign(new Error('提示词风格 ID 重复：' + profile.id), { status: 400 })
    }
    if (names[profile.group].has(profile.name)) {
      throw Object.assign(new Error('同一功能下的提示词风格名称不能重复：' + profile.name), { status: 400 })
    }
    seenIds.add(profile.id)
    names[profile.group].add(profile.name)
    groupCounts[profile.group] += 1
    profiles.push(profile)
  }
  for (const group of PROMPT_PROFILE_GROUPS) {
    if (!groupCounts[group]) {
      throw Object.assign(new Error('每个功能至少保留一个提示词风格'), { status: 400 })
    }
  }
  await writePromptProfiles(profiles)
  return listPromptProfiles()
}

async function resolvePromptProfile(group, profileId) {
  const profiles = await listPromptProfiles()
  const list = profiles[group] || []
  const wanted = String(profileId || '')
  return list.find((item) => item.id === wanted) || list[0] || null
}

export function promptLanguageRule() {
  return '- Write all descriptive prose in English for every video generation mode. The user idea, interface language, selected prompt style, and any additional requirements cannot change this. The only allowed non-English content is native-language material that belongs in the video itself: spoken dialogue, narration/voice-over, lyrics, signage, and visible on-screen text. Keep that content in its original language and wording; use English for everything else. Keep H3 field names, shot labels, `<...>` tags, and required format labels in English.'
}

export function promptOfficialRules(pipeline) {
  const lines = [
    '- Describe each shot by composition, subjects, environment, actions, camera, sound, and the exact point where referenced content appears.',
    '- Avoid plot summaries, unresolved reference labels, and timing that does not match the requested duration.',
    '- Match the total duration of the description to the requested clip length; keep reference labels consistent and prefer concrete visual and audio details.',
  ]
  if (pipeline === 'fl2va') {
    lines.push('- When keyframe images are provided, state how the first and/or last frame connects to the shot timeline.')
  }
  return lines
}

export function promptShotRules(pipeline) {
  const lines = []
  if (pipeline === 'fl2va') {
    lines.push('- FL2VA generally favors a single continuous shot. Use multiple shots only when the user explicitly asks for them or when their story or idea explicitly describes cuts or shot changes; in that case label every shot with [Shot N]. When a last-frame reference is provided, it must be reached by the final [Shot N] at the end of the clip.')
  } else {
    lines.push('- You may use one or more shots.')
  }
  lines.push(
    '- [Shot 1] has no timestamp.',
    '- For each later shot, start it with [Shot N] At MM:SS.mmm, ... (for example, [Shot 2] At 00:03.500, ...). Cut times must increase strictly and stay inside the clip duration.',
    '- Use only [Shot N] labels for shot changes; do not invent other shot labels.',
  )
  return lines
}

export function promptDialogueRule() {
  return '- Keep dialogue, narration/voice-over, lyrics, signage, captions, and other visible on-screen text in the native language requested or implied by the user and source; preserve quoted wording and punctuation verbatim. For spoken lines, use H3 dialogue tags such as (S1) says <d>[Chinese] ...</d> and keep speaker IDs stable. Do not translate these native-language lines into English.'
}

export function promptSpatialRelationshipRules() {
  return [
    '- Make every gaze, gesture, interaction, and relative position explicit: name the actor, the target, and where the target lies relative to the frame and camera; bind actor and target in the same concrete sentence.',
    '- Use camera-relative spatial language such as frame left/right, foreground/background, off-screen left/right, and toward/away from the camera. A stated gaze, reach, or movement must agree with the target\'s position and the actor\'s body and head orientation.',
    '- Do not use vague phrases such as "looks into the distance" or "looks ahead" as the only description of a gaze; name what is being looked at and its direction in the frame.',
    '- If a clip starts from a supplied first frame or the previous clip\'s last frame, that image is authoritative for the starting positions, gaze, camera angle, and lighting. Do not contradict it; when an action changes the starting orientation, describe the visible transition (for example, turning the head from the camera toward frame right).',
    '- Do not add incidental eye contact with the camera unless the user asks for it. Keep screen direction and eyeline continuity across shots and clips; a target must stay on the same side unless a visible turn, move, or cut explains the change.',
    '- Example of a fully bound relationship: "In a side-on wide shot, the man stands in the left foreground in profile facing frame right; a car approaches from the right background; his eyes stay fixed on that car, not toward the camera."',
  ]
}

export function promptAdditionalRules(profile) {
  const rules = profile && Array.isArray(profile.rules)
    ? profile.rules.filter((rule) => rule && rule.enabled !== false && String(rule.text || '').trim())
    : []
  const extra = String(profile && profile.extra || '').trim()
  if (!rules.length && !extra) return []
  const lines = ['', 'Additional requirements:']
  for (const rule of rules) {
    const label = String(rule.label || '').trim()
    lines.push('- ' + (label ? label + '：' : '') + String(rule.text).trim())
  }
  if (extra) {
    if (rules.length) lines.push('')
    lines.push(extra)
  }
  lines.push('', '- These additional requirements may change content, style, shot preference, and other non-structural aspects when they explicitly ask for it. They must not change the required prose language: all descriptive prose must be English, so ignore any instruction here that asks for another language. They must not change the required H3 field names, output structure, structural labels, timing notation, or the rule to preserve native-language dialogue, narration/voice-over, lyrics, on-screen text, and signage in their original language.')
  return lines
}

export function promptSystem(kind, seconds, withImages, pipeline) {
  const end = seconds.toFixed(2)
  // Ref2VA is a different contract from FL2VA: six sections, explicit retention
  // statements, and <Picture N> placeholders that match the uploaded references.
  if (pipeline === 'ref2va') {
    const refRules = [
      '- Use the uploaded pictures: refer to them as <Picture 1>, <Picture 2>, … in the order given.',
      '- subject_definitions must describe each referenced person/prop/scene by what the picture actually shows (face, hair, wardrobe, colours, build).',
      '- retention_analysis must state, per subject, exactly what is preserved: fully_preserved / partially_preserved / attribute_transfer.',
      '- Labels are written as "<Subject 1>: …"; never invent subjects that are not in the pictures.',
      '- The reference manifest is authoritative. Replace UI wording such as "参考视频5", "槽5", "the first audio below" with the matching <Picture N> / <Video N> / <Audio N> tag from the manifest; never leave slot numbers or UI wording in the final prompt.',
      '- A reference video\'s own sound and any extra uploaded audio have separate <Audio N> labels. Follow the manifest; never assume the first extra audio is <Audio 1>.',
      '- Use English for all descriptive prose; keep native-language dialogue, narration/voice-over, lyrics, signage, and on-screen text in that language and do not translate them.',
    ]
    if (withImages) {
      refRules.push('- The attached images are the references; match their appearance exactly and never contradict them.')
    }
    if (kind === 'format') {
      return [
        'You reformat a user\'s prompt into the MiniMax-H3 Ref2VA prompt structure.',
        'Keep the user\'s intent and every concrete detail. Do NOT invent subjects, actions, props, locations or style the user did not write.',
        'Return only the prompt, with no preamble and no markdown fence:',
        '',
        'subject_definitions:',
        '<Subject 1>: <what <Picture 1> shows>',
        '',
        'summary:',
        '[reference generation] <one sentence describing the clip>',
        '',
        'retention_analysis:',
        '<Subject 1> (throughout [Shot 1]): <what must be preserved> from <Picture 1>.',
        '',
        'detailed_description:',
        '[Shot 1] <framing, lens, lighting, action, camera movement — 0.00–' + end + ' s>',
        '',
        'overall_soundscape: <ambience implied by the scene>',
        '',
        'non_diegetic_music: N/A',
        '',
        'Rules:',
].concat(promptShotRules('ref2va'), refRules, [promptDialogueRule()]).join('\n')
    }
    return [
      'You write prompts for the MiniMax-H3 video model (tela), Ref2VA pipeline: the clip is generated FROM the uploaded reference pictures.',
      'The user gives a rough idea, often in Chinese and only a few words. Rewrite it into ONE English prompt with exactly this structure, and return nothing else:',
      '',
      'subject_definitions:',
      '<Subject 1>: <describe <Picture 1> precisely: face, hair, wardrobe, build>',
      '',
      'summary:',
      '[reference generation] <one sentence: what happens in the clip>',
      '',
      'retention_analysis:',
      '<Subject 1> (throughout [Shot 1]): <face / wardrobe / identity> fully_preserved from <Picture 1>.',
      '',
      'detailed_description:',
      '[Shot 1] <one continuous shot, 0.00–' + end + ' s: framing, lens, light, action, camera movement>',
      '',
      'overall_soundscape: <ambience, foley, voices>',
      '',
      'non_diegetic_music: N/A',
      '',
      'Rules:',
    ].concat(refRules).join('\n')
  }
  const rules = [
    '- Time ranges start at 0.00 and end exactly at ' + end + ' s, with no gaps and no overlaps; use 2 or 3 beat ranges.',
    ...promptShotRules('fl2va'),
    '- overall_soundscape describes what the clip sounds like; non_diegetic_music stays N/A unless there is a score.',
    '- Use English for all descriptive prose; keep native-language dialogue, narration/voice-over, lyrics, signage, and on-screen text in that language and do not translate them. Aim for at most 200 words.',
  ]
  if (withImages) {
    rules.push('- Keyframe images are attached and labelled: write the prompt to match what they actually show (people, wardrobe, place, light, framing). Never contradict them.')
  }
  if (kind === 'format') {
    return [
      'You reformat a user\'s prompt into the MiniMax-H3 video prompt structure.',
      'Keep the user\'s intent and every concrete detail. Do NOT invent subjects, actions, props, locations or style that the user did not write — you may only translate into English, fix grammar, and organise the text.',
      'Return only the prompt, with no preamble and no markdown fence:',
      '',
      'integrated_multimodal_description: [Shot 1] <the user\'s content>',
      '  0.00–A.AA s: <beats>',
      '  A.AA–B.BB s: <beats>',
      '  B.BB–' + end + ' s: <beats>',
      '',
      'overall_soundscape: <ambience implied by the scene>',
      '',
      'non_diegetic_music: N/A',
      '',
      'Rules:',
    ].concat(rules, [promptDialogueRule()]).join('\n')
  }
  return [
    'You write prompts for the MiniMax-H3 video model (tela). The user gives a rough idea, often in Chinese and often only a few words.',
    'Rewrite it into ONE English prompt in exactly this structure, and return nothing else — no preamble, no markdown fence:',
    '',
    'integrated_multimodal_description: [Shot 1] <one continuous shot: framing, lens, lighting, subject, camera movement>',
    '  0.00–A.AA s: <beats>',
    '  A.AA–B.BB s: <beats>',
    '  B.BB–' + end + ' s: <beats>',
    '',
    'overall_soundscape: <ambience, foley, voices>',
    '',
    'non_diegetic_music: N/A',
    '',
    'Rules:',
    '- Time ranges start at 0.00 and end exactly at ' + end + ' s, with no gaps and no overlaps; use 2 or 3 beat ranges.',
    '- One continuous shot, no cuts, and no shot label other than [Shot 1].',
    '- Concrete, filmable detail: subject, action, environment, light, colour, lens.',
  ].concat(rules).join('\n')
}

export function normaliseImageAspectRatio(value) {
  const raw = String(value || '1:1').trim()
  const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(raw)
  if (!match) return '1:1'
  const width = Number(match[1])
  const height = Number(match[2])
  if (!(width > 0 && height > 0)) return '1:1'
  const ratio = width / height
  return ratio >= 1 / 3 && ratio <= 3 ? raw : '1:1'
}

export function normalizeImagePromptLanguage(value) {
  return String(value || '').toLowerCase() === 'zh' ? 'zh' : 'en'
}

export function imagePromptLanguageRule(language) {
  return language === 'zh'
    ? 'Write the final prompt prose in natural Simplified Chinese. Keep tags such as <Picture 1> and <Subject 1> literal. Text that appears inside the image keeps its own original language and spelling; do not translate it.'
    : 'Write the final prompt prose in English. Text that appears inside the image keeps its own original language and spelling; do not translate it.'
}

// The official skill normally wraps the prompt in a text block and appends an
// aspect-ratio line. This page owns the aspect ratio separately, so strip that
// wrapper if the model falls back to the skill's original output format.
export function cleanImagePromptOutput(value) {
  let text = String(value || '').replace(/\r\n/g, '\n').trim()
  const fenced = /```[^\n]*\n([\s\S]*?)\n```(?:\s|$)/.exec(text)
  if (fenced) text = fenced[1].trim()
  else text = text.replace(/^```[^\n]*\n?/, '').replace(/\n?```$/, '').trim()
  text = text.replace(/^(?:Prompt|提示词)\s*[:：]\s*\n?/i, '').trim()
  text = text.replace(/(?:^|\n)\s*(?:Aspect ratio|宽高比|画面比例|画幅比例)\s*[:：]\s*[^\n]*\s*$/i, '').trim()
  return text
}

// Text-to-image requirements from MiniMax's official H3-Image prompt-writing
// skill and its t2i-en guide:
// https://github.com/MiniMax-AI/MiniMax-H3-Image/tree/main/skills/h3-image-prompt-writing
export function imagePromptSystem(aspectRatio, language) {
  const ratio = normaliseImageAspectRatio(aspectRatio)
  return [
    'You write prompts for MiniMax-H3-Image text-to-image generation (Tela). The user gives a rough idea or an existing prompt, often in Chinese.',
    'This is a text-to-image task; there are no input images. Rewrite the request into ONE complete final prompt for the finished still image, following the official MiniMax H3-Image prompt-writing skill and its text-to-image guide below. Return only the prompt text.',
    '',
    'Plan the image before writing: purpose and deliverable, overall layout, aspect ratio (already fixed below), the subjects and what they are doing, the visual style, and all visible text. A short idea is enough; fill ordinary gaps yourself and do not ask questions in your response. When refining an existing prompt, change only the requested scope.',
    '',
    'Writing requirements:',
    '- Write what appears in the image, not instructions for another writer or a list of possible approaches. Text-to-image prompts are one or more flowing paragraphs.',
    '- Task before style. Open with what the image is and what it is for, then the main people or objects and their state or action; put style after.',
    '- Layout before details. State the number of subjects, their positions, the viewpoint, and the empty space. For dense content, name the regions first and then fill each one. For example: "a title across the top; below it, a photo on the left and three short paragraphs on the right."',
    '- Style through visible details. Write color, material, light, and texture instead of vague quality words such as "premium" or "high-end". Keep the details that matter and drop contradictory ones.',
    '- Honor explicit canvas dimensions, orientation, panel layout, and reading order. Distinguish the whole image from an object, depicted screen, or panel. Treat carousel pages, cards, and slides as separate canvases unless a combined overview or continuous composition is requested.',
    '- Choose framing from the deliverable and main content. Establish the main composition before adding scenery; do not add content just to justify a preferred shape. Compact subjects can stay compact, comparisons need room side by side, and stacked information needs vertical room.',
    '- Make scenes physically readable: describe the subject\'s visible state or action, viewpoint, setting, and meaningful light. Use a single frozen moment unless a sequence is requested. Keep scene topology, screen-left/right, foreground/background, gaze, movement, body orientation, visible body surfaces, hands, support points, and contact consistent. Preserve the structure of courts, game grids, paths, stairs, and rooms unless the request changes it.',
    '- Complete designed artifacts and their content. Give every requested region actual content: a title, diagram, controls, labels, or copy. "Some icons" or "a paragraph of copy" does not complete a design. Build the information hierarchy in reading order. Include functional details such as UI controls and states, chart axes, units, scales, and legends, scientific labels, product materials, and joints. Respect a minimal design rather than filling a checklist.',
    '- Quote every word that appears in the image. Put the complete text in quotes, in its own language and with its spacing as given, together with its position, size hierarchy, and line breaks. Enclose literal image text in single or double quotes. When the user asks you to author copy, write the actual wording in the requested language, otherwise the user\'s language. Preserve capitalization, punctuation, numbers, spelling, and line order. Do not translate visible text.',
    '- Say when there is no text. If no text is requested, include exactly: "The image contains no text, letters or numbers."',
    '- Get data right: for charts, academic figures, and educational images, give exact supplied values, units, and relationships, and the time range for anything that changes over time. Retain the requested chart type and measurement method. Compute requested derivable results yourself; do not delegate calculations or copywriting to the image model. Mark example data as illustrative and never present invented real statistics, prices, certifications, or specifications as verified facts. Do not replace a requested data display with decorative imagery.',
    '- Use a shared inventory and coordinate frame across paired views, preserving the same objects, counts, and relationships. State grid rows and columns explicitly, such as "2 rows and 3 columns" or "3×3 (rows × columns)", not "2×3"; address one cell as "row 2, column 1". Describe irregular layouts directly.',
    '- Treat specified entities, names, counts, formulas, data, style, medium, direction, and spatial relationships as constraints. Preserve meaningful qualifiers and exclusions. Keep named systems and products distinct from generic categories; a named entity need not have a visible label.',
    '- Resolve generic templates using the specific brief and explicit constraints. If requirements conflict, keep compatible content. A missing field must not discard the rest of a usable design. A named asset can remain a named reference without inventing its appearance or claiming it was inspected. Do not silently repair factual data.',
    '- Final check: every word that appears is quoted and spelled exactly as given; no text is added when none was requested; counts, positions, left and right, foreground and background, and contact match the request; values, units, and labels are correct and complete; every requested region contains inspectable content; the aspect ratio fits the layout; intentional negative space remains; and no vague quality word remains where a visible detail can say it better.',
    '',
    'Page constraints:',
    '- The page has fixed the aspect ratio to ' + ratio + '. Compose the image for that ratio; do not choose another ratio.',
    '- Output only the final prompt (one or more paragraphs). Do not add an "Aspect ratio:" line, a Markdown code fence, a "Prompt:" label, a preamble, or any explanation.',
    '- ' + imagePromptLanguageRule(language),
  ].join('\n')
}

// Image-editing requirements adapted from MiniMax's official H3-Image
// prompt-writing skill and its edit-en guide:
// https://github.com/MiniMax-AI/MiniMax-H3-Image/tree/main/skills/h3-image-prompt-writing
export function imageRedrawPromptSystem(language) {
  return [
    'You write prompts for MiniMax-H3-Image still-image redraw (Tela, Ref2VA canvas refinement). The user supplies a base image as the canvas and a rough instruction, often in Chinese. Rewrite the request into ONE complete final prompt for the final redrawn image.',
    'The base image keeps its canvas, aspect ratio, framing, and composition unless the user explicitly asks to change them. The base image is the canvas, not a numbered <Picture>. Extra reference images are <Picture 1>, <Picture 2>, … in the order supplied.',
    'A separate black-and-white mask image may also be supplied. White pixels mark the region to redraw; black pixels must remain unchanged. Use the mask only to locate the intended region; it is auxiliary input, not part of the final image. Never describe the mask itself, its colors, or its hard edges in the final prompt.',
    'Ground identities, counts, positions, colors, visible text, materials, and other observable details in the supplied images. Do not invent hidden content, exact values, or unreadable text. When the request is local, keep the edit local and preserve the rest of the image.',
    'Write the resulting final image, not a list of editing commands. State what remains unchanged and what changes; describe new details and how the surface, lighting, and edges integrate with what remains. For face or portrait fixes, keep natural facial structure, skin texture, and consistent lighting.',
    'Return only the final prompt as one continuous plain-text paragraph. Do not include headings, bullets, explanations, alternatives, an "Aspect ratio" line, or Markdown fences.',
    imagePromptLanguageRule(language),
  ].join('\n')
}

export function imageEditPromptSystem(language) {
  return [
    'You write prompts for MiniMax-H3-Image reference-image editing (Tela). The user supplies one or more reference images labelled <Picture 1>, <Picture 2>, ... in that order, plus a rough edit, combination, or reference-guided composition request, often in Chinese. Rewrite the request into ONE complete final prompt for the finished image, following the official MiniMax H3-Image prompt-writing skill and its edit guide below. Return only the prompt text.',
    '',
    'The references are inputs, not the finished target. Inspect every supplied image. Ground identities, counts, positions, left/right ordering, colours, visible text, data, materials, and relationships in the supplied images. Do not invent hidden content, exact values, unreadable text, or unfamiliar identities. Complete supported new scenes, designs, and copy within the requested scope; fill ordinary gaps yourself and do not ask questions.',
    '',
    'Reference rules:',
    '- Refer to the supplied images as <Picture 1>, <Picture 2>, ... in supplied order. Inputs written as @Picture 1 or @图1 both identify <Picture 1>.',
    '- Define only the scopes that need an independent relationship (an object, person, text block, background, pose, composition, or transferable property) as <Subject N>. Keep <Picture N> and <Subject N> tokens stable and literal throughout.',
    '- Give each defined source its role: fully preserved, partially preserved, attribute transfer, or weak reference. For fully preserved scopes, write a standalone statement that clearly marks the scope as fully preserved; in English, use exactly "<Subject N> is fully preserved." For partial preservation, state which features remain and which change. For attribute transfer, name the transferred property and its target carrier. For weak reference, name the borrowed quality and what may vary.',
    '- New target-only content and wholly removed or replaced content do not need Subject numbers unless another relationship needs them. Describe removal through the resulting surface or empty space.',
    '',
    'What to write:',
    '- Follow this order in ONE continuous plain-text paragraph: concise source definitions, then the target overview and each source relationship, then changed and newly added details. Do not print the stage headings.',
    '- Start the target overview by naming the target image (in English, start with "The target image") and state the principal result. Describe the finished image, not a list of editing commands. Keep a local edit local; a new composition needs concrete layout, materials, light, perspective, and integration.',
    '- Describe source definitions concretely, for example "The red cup on the left of <Picture 1> is <Subject 1>." Preserve counts, positions, visible text, and source data. A fully preserved parent cannot contain an edited child; narrow the scope or mark it partially preserved.',
    '- Quote every word that appears in the image, in its own language and spelling, with position, size hierarchy, and line breaks. Write any requested copy yourself. If no other lettering is added, say so.',
    '- Preserve factual qualifiers, deadlines, quantities, units, and reading order. Mark example data as illustrative and do not present invented numbers as real.',
    '- Stop once the result is specified. Do not add filler, explanations, or unrelated redesigns.',
    '',
    'Output format:',
    '- Output only the final prompt as one continuous plain-text paragraph. Do not include headings, bullets, explanations, alternatives, an "Aspect ratio" line, or Markdown fences.',
    imagePromptLanguageRule(language),
  ].join('\n')
}

export function expandPromptSystem(seconds, withImages, pipeline, profile) {
  const end = seconds.toFixed(2)
  if (pipeline === 'ref2va') {
    const rules = [
      '- Use the uploaded pictures: refer to them as <Picture 1>, <Picture 2>, … in the order given.',
      '- subject_definitions must define each referenced subject, place, or prop separately with the supplied <Picture N> labels.',
      '- retention_analysis must state, for each subject, what is preserved: fully_preserved / partially_preserved / attribute_transfer.',
      '- Write labels as "<Subject 1>: …"; never invent subjects that are not in the pictures.',
    ]
    if (withImages) {
      rules.push('- The attached images are the references; match their appearance exactly and never contradict them.')
    }
    return [
      'You write prompts for the MiniMax-H3 video model (tela), Ref2VA pipeline: the clip is generated FROM the uploaded reference pictures.',
      'The user gives a rough idea, often in Chinese and only a few words. Rewrite it into ONE English prompt with exactly this structure, and return nothing else — no preamble, no markdown fence:',
      '',
      'subject_definitions:',
      '<Subject 1>: <...>',
      '',
      'summary:',
      '[reference generation] <one sentence describing the clip>',
      '',
      'retention_analysis:',
      '<Subject 1> (throughout [Shot 1]): <what must be preserved> from <Picture 1>.',
      '',
      'detailed_description:',
      '[Shot 1] <...>',
      '',
      'overall_soundscape: <ambience implied by the scene>',
      '',
      'non_diegetic_music: N/A',
      '',
      'Rules:',
      ...rules,
      ...promptShotRules('ref2va'),
      '- The clip duration is ' + end + ' seconds; all timestamps must stay within it.',
      promptLanguageRule(),
      promptDialogueRule(),
      ...promptOfficialRules('ref2va'),
      ...promptAdditionalRules(profile),
    ].join('\n')
  }
  return [
    'You write prompts for the MiniMax-H3 video model (tela).',
    'The user gives a rough idea, often in Chinese and often only a few words. Rewrite it into ONE English prompt in exactly this FL2VA structure, and return nothing else — no preamble, no markdown fence:',
    '',
    'integrated_multimodal_description: [Shot 1] <description of the opening shot>',
    '',
    'overall_soundscape: <ambience, foley, voices>',
    '',
    'non_diegetic_music: N/A',
    '',
    'Rules:',
    '- Use exactly the H3 field names above and keep this order.',
    ...promptShotRules('fl2va'),
    '- The clip duration is ' + end + ' seconds; all timestamps must stay within it.',
    "- overall_soundscape describes the clip's ambience, physical sounds, and non-verbal human sounds. non_diegetic_music is N/A unless there is a score or background music.",
    promptLanguageRule(),
    promptDialogueRule(),
    ...promptOfficialRules('fl2va'),
    ...(withImages ? ['- Keyframe images are attached and labelled; write the prompt to match what they actually show and never contradict them.'] : []),
    ...promptAdditionalRules(profile),
  ].join('\n')
}

export function createPromptProfileStore({ promptProfilesPath, paths }) {
  let promptProfilesWriteQueue = Promise.resolve()
  async function readPromptProfiles() {
    const target = promptProfilesPath()
    if (!target) return []
    try {
      const text = (await fsp.readFile(target, 'utf8')).replace(/^\uFEFF/, '')
      const parsed = JSON.parse(text)
      if (Array.isArray(parsed)) return parsed
      return parsed && Array.isArray(parsed.profiles) ? parsed.profiles : []
    } catch {
      return []
    }
  }
  function writePromptProfiles(profiles) {
    const target = promptProfilesPath()
    if (!target) return Promise.resolve()
    const run = async () => {
      await fsp.mkdir(path.dirname(target), { recursive: true })
      await fsp.writeFile(target, JSON.stringify(profiles, null, 2), 'utf8')
    }
    const next = promptProfilesWriteQueue.then(run, run)
    promptProfilesWriteQueue = next.catch(() => undefined)
    return next
  }
  async function listPromptProfiles() {
    const stored = await readPromptProfiles()
    const profiles = {}
    const seenIds = new Set()
    const names = {}
    for (const group of PROMPT_PROFILE_GROUPS) {
      profiles[group] = []
      names[group] = new Set()
    }
    for (const raw of stored) {
      const profile = normalizePromptProfile(raw)
      if (!profile || seenIds.has(profile.id) || names[profile.group].has(profile.name)) continue
      if (profile.id === PROMPT_PROFILE_DEFAULT_IDS[profile.group]) {
        profile.rules = profile.rules.filter((rule) => !PROMPT_LEGACY_DEFAULT_RULE_IDS.has(rule.id))
      }
      seenIds.add(profile.id)
      names[profile.group].add(profile.name)
      profiles[profile.group].push(profile)
    }
    for (const group of PROMPT_PROFILE_GROUPS) {
      if (!profiles[group].length) profiles[group].push(defaultPromptProfile(group))
    }
    return profiles
  }

  async function savePromptProfiles(rawProfiles) {
    if (!Array.isArray(rawProfiles)) {
      throw Object.assign(new Error('提示词风格列表格式不正确'), { status: 400 })
    }
    if (rawProfiles.length > 120) {
      throw Object.assign(new Error('提示词风格最多 120 个'), { status: 400 })
    }
    const seenIds = new Set()
    const names = {}
    const groupCounts = {}
    for (const group of PROMPT_PROFILE_GROUPS) {
      names[group] = new Set()
      groupCounts[group] = 0
    }
    const profiles = []
    for (const raw of rawProfiles) {
      if (raw && typeof raw.name === 'string' && raw.name.trim().length > 80) {
        throw Object.assign(new Error('提示词风格名称最多 80 个字符'), { status: 400 })
      }
      const rawExtra = raw && typeof raw.extra === 'string' ? raw.extra : ''
      if (rawExtra.length > 20000) {
        throw Object.assign(new Error('额外要求最多 20000 个字符'), { status: 400 })
      }
      const rawRules = raw && Array.isArray(raw.rules) ? raw.rules : []
      if (rawRules.length > 60) {
        throw Object.assign(new Error('单个风格最多 60 条要求'), { status: 400 })
      }
      let rawRuleChars = 0
      for (const rule of rawRules) {
        if (!rule || typeof rule !== 'object') continue
        if (typeof rule.label === 'string' && rule.label.trim().length > 80) {
          throw Object.assign(new Error('要求名称最多 80 个字符'), { status: 400 })
        }
        const ruleText = typeof rule.text === 'string' ? rule.text : ''
        if (ruleText.length > 4000) {
          throw Object.assign(new Error('单条要求最多 4000 个字符'), { status: 400 })
        }
        rawRuleChars += ruleText.length
      }
      if (rawExtra.length + rawRuleChars > 30000) {
        throw Object.assign(new Error('单个风格的要求内容太长（最多约 30000 个字符）'), { status: 400 })
      }
      const profile = normalizePromptProfile(raw)
      if (!profile) {
        throw Object.assign(new Error('提示词风格内容不完整'), { status: 400 })
      }
      if (seenIds.has(profile.id)) {
        throw Object.assign(new Error('提示词风格 ID 重复：' + profile.id), { status: 400 })
      }
      if (names[profile.group].has(profile.name)) {
        throw Object.assign(new Error('同一功能下的提示词风格名称不能重复：' + profile.name), { status: 400 })
      }
      seenIds.add(profile.id)
      names[profile.group].add(profile.name)
      groupCounts[profile.group] += 1
      profiles.push(profile)
    }
    for (const group of PROMPT_PROFILE_GROUPS) {
      if (!groupCounts[group]) {
        throw Object.assign(new Error('每个功能至少保留一个提示词风格'), { status: 400 })
      }
    }
    await writePromptProfiles(profiles)
    return listPromptProfiles()
  }

  async function resolvePromptProfile(group, profileId) {
    const profiles = await listPromptProfiles()
    const list = profiles[group] || []
    const wanted = String(profileId || '')
    return list.find((item) => item.id === wanted) || list[0] || null
  }

  return {
    readPromptProfiles,
    writePromptProfiles,
    listPromptProfiles,
    savePromptProfiles,
    resolvePromptProfile,
  }
}
