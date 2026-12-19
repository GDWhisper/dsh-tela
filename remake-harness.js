import path from 'node:path'
import { promises as fsp } from 'node:fs'
import { fileURLToPath } from 'node:url'

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url))
const SKILL_DIR = path.join(PLUGIN_DIR, 'skills', 'person-swap')

export const REMAKE_SECTION_KEYS = [
  'subject_definitions',
  'summary',
  'retention_analysis',
  'detailed_description',
  'overall_soundscape',
  'non_diegetic_music',
]

const SCENARIO_SKILLS = {
  'one-target': 'one-target-alone.md',
  'one-target-of-two': 'one-target-of-two.md',
  'two-targets': 'two-targets.md',
}

function clean(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function cleanArray(value) {
  return Array.isArray(value) ? value.map(clean).filter(Boolean) : []
}

function parseReferenceGroups(refCount) {
  if (refCount !== 2 && refCount !== 4) return []
  const groups = []
  for (let index = 0; index < refCount / 2; index += 1) {
    const faceIndex = index * 2 + 1
    const viewsIndex = faceIndex + 1
    groups.push({
      id: String.fromCharCode(65 + index),
      faceIndex,
      viewsIndex,
      face: `<Picture ${faceIndex}>`,
      views: `<Picture ${viewsIndex}>`,
    })
  }
  return groups
}

export function remakeReferenceGroups(refCount) {
  return parseReferenceGroups(refCount)
}

export function parseRemakeJson(raw) {
  const source = String(raw || '').trim()
  if (!source) return null
  const candidates = []
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(source)
  if (fenced) candidates.push(fenced[1].trim())
  candidates.push(source)
  const start = source.indexOf('{')
  const end = source.lastIndexOf('}')
  if (start >= 0 && end > start) candidates.push(source.slice(start, end + 1))
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate)
      if (value && typeof value === 'object' && !Array.isArray(value)) return value
    } catch { /* try the next possible JSON boundary */ }
  }
  return null
}

export async function readRemakeSkills(scenario) {
  const scenarioFile = SCENARIO_SKILLS[scenario]
  if (!scenarioFile) throw new Error('Unsupported remake scenario: ' + scenario)
  const sections = []
  for (const file of ['base.md', scenarioFile]) {
    const text = await fsp.readFile(path.join(SKILL_DIR, file), 'utf8')
    sections.push('--- ' + file + ' ---\n' + text.trim())
  }
  return sections.join('\n\n')
}

export function remakePlanSystem(refCount) {
  const groups = parseReferenceGroups(refCount)
  const groupText = groups.length
    ? groups.map((group) => group.id + ': ' + group.face + ' is a face close-up, ' + group.views + ' is a three-view body/outfit reference').join('; ')
    : 'unsupported reference count'
  return [
    'You are the planning stage of the Tela Workbench person-replacement prompt harness.',
    'You inspect the user reference images, the guide-video frames, and the user target/mapping instruction.',
    'You do not write the final prompt. Return ONLY one JSON object with the keys described below.',
    'Reference groups: ' + groupText + '.',
    'Rules:',
    '- The user instruction is authoritative for which video person is replaced and which reference group maps to which target. Never assign targets by default, by left/right, by order, or by your own preference.',
    '- mainPeople are the principal people in the guide video who are targets or are explicitly relevant preserved main people. Remote or incidental bystanders belong in backgroundPeople.',
    '- For one reference group and one principal person, that person is the target. For one reference group and two principal people, exactly one must be target and one preserve. For two reference groups, exactly two principal people must both be targets.',
    '- Each reference group must be mapped once, and each target must be mapped once. The A/B labels come from the image order: A = <Picture 1>/<Picture 2>; when four references exist, B = <Picture 3>/<Picture 4>.',
    '- If the user instruction does not explicitly state the replacement mapping and either (a) multiple principal people exist or (b) multiple reference groups exist, set mappingExplicit to false, explain why in problems, and do not guess.',
    '- Only one or two target main people are supported in this version. For more principal people, fail with problems.',
    '- Do not describe the original target\'s facial features, hairstyle, or clothing in detail; use a short position/role identifier only.',
    'JSON schema:',
    '{',
    '  "mainPeople": [{"id": "p1", "position": "left|right|center|...", "description": "short identifiable role/position", "role": "target|preserve"}],',
    '  "backgroundPeople": ["short description"],',
    '  "mappings": [{"referenceGroup": "A", "targetId": "p1"}],',
    '  "mappingExplicit": true,',
    '  "problems": []',
    '}',
    'Set problems to [] only when the plan is clear and supported. Return JSON only, no Markdown fences, no preamble.',
  ].join('\n')
}

export function validateRemakePlan(raw, refCount) {
  const groups = parseReferenceGroups(refCount)
  const issues = []
  let reason = ''
  if (!groups.length) issues.push('Unsupported reference count')
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, issues: ['Plan is not a JSON object'], reason: 'plan', plan: null }
  }
  const reportedProblems = Array.isArray(raw.problems) ? cleanArray(raw.problems) : []
  if (reportedProblems.length) issues.push(...reportedProblems)

  const mainsRaw = Array.isArray(raw.mainPeople) ? raw.mainPeople : []
  const mainPeople = []
  const seenIds = new Set()
  for (const item of mainsRaw) {
    const id = clean(item && item.id)
    const position = clean(item && item.position)
    const description = clean(item && item.description)
    const role = clean(item && item.role)
    if (!id) issues.push('A main person is missing an id')
    if (id && seenIds.has(id)) issues.push('Duplicate main-person id: ' + id)
    if (id) seenIds.add(id)
    if (role !== 'target' && role !== 'preserve') issues.push('Invalid main-person role for ' + (id || '?'))
    if (!position) issues.push('A main person is missing a position')
    mainPeople.push({ id, position, description, role })
  }
  if (mainPeople.length < 1 || mainPeople.length > 2) {
    issues.push('This version supports one or two principal people only')
  }
  const targetPeople = mainPeople.filter((person) => person.role === 'target')
  if (groups.length === 1) {
    if (targetPeople.length !== 1) issues.push('One reference group needs exactly one target')
    if (mainPeople.length === 2) {
      if (mainPeople.filter((person) => person.role === 'preserve').length !== 1) {
        issues.push('A two-person scene with one target needs exactly one preserved main person')
      }
    }
  } else if (groups.length === 2) {
    if (mainPeople.length !== 2) issues.push('Two reference groups need exactly two principal people')
    if (mainPeople.length === 2 && targetPeople.length !== 2) {
      issues.push('Two reference groups need two target people')
    }
  }

  const needsExplicitMapping = groups.length > 1 || mainPeople.length > 1
  if (needsExplicitMapping && raw.mappingExplicit !== true) {
    issues.push('The user target mapping is not explicit')
    reason = 'mapping'
  }

  const mappingsRaw = Array.isArray(raw.mappings) ? raw.mappings : []
  const mapsByGroup = new Map()
  const mappedTargetIds = new Set()
  for (const mapping of mappingsRaw) {
    const referenceGroup = clean(mapping && mapping.referenceGroup).toUpperCase()
    const targetId = clean(mapping && mapping.targetId)
    if (!groups.some((group) => group.id === referenceGroup)) {
      issues.push('Unknown reference group in mapping: ' + (referenceGroup || '?'))
      continue
    }
    if (mapsByGroup.has(referenceGroup)) issues.push('Duplicate mapping for reference group ' + referenceGroup)
    const targetPerson = mainPeople.find((person) => person.id === targetId)
    if (!targetPerson) {
      issues.push('Mapping points at an unknown main person: ' + (targetId || '?'))
      continue
    }
    if (targetPerson.role !== 'target') {
      issues.push('Mapping points at a preserved person, not a target: ' + targetId)
    }
    if (mappedTargetIds.has(targetId)) issues.push('The same target is mapped more than once: ' + targetId)
    mappedTargetIds.add(targetId)
    mapsByGroup.set(referenceGroup, targetPerson)
  }
  for (const group of groups) {
    if (!mapsByGroup.has(group.id)) {
      issues.push('Reference group ' + group.id + ' has no target mapping')
      if (!reason) reason = 'mapping'
    }
  }
  for (const target of targetPeople) {
    if (!mappedTargetIds.has(target.id)) issues.push('Target ' + target.id + ' is not mapped to a reference group')
  }

  if (issues.length) {
    return { ok: false, issues, reason: reason || 'plan', plan: null }
  }

  const targets = groups.map((group, index) => {
    const person = mapsByGroup.get(group.id)
    return {
      subject: '<Subject ' + (index + 1) + '>',
      referenceGroup: group.id,
      targetId: person.id,
      position: person.position,
      face: group.face,
      views: group.views,
    }
  })
  const scenario = groups.length === 1
    ? (mainPeople.length === 1 ? 'one-target' : 'one-target-of-two')
    : 'two-targets'
  const preservedMain = scenario === 'one-target-of-two'
    ? mainPeople.filter((person) => person.role === 'preserve').map((person) => ({
      subject: '<Subject 2>',
      targetId: person.id,
      position: person.position,
      description: person.description,
    }))
    : []
  const backgroundPeople = Array.isArray(raw.backgroundPeople)
    ? raw.backgroundPeople.map((item) => (typeof item === 'string' ? item.trim() : clean(item && item.description))).filter(Boolean)
    : []
  return {
    ok: true,
    issues: [],
    reason: '',
    plan: {
      scenario,
      refsCount: refCount,
      referenceGroups: groups,
      targets,
      preservedMain,
      backgroundPeople,
      mappingExplicit: raw.mappingExplicit === true,
      requiredSubjects: targets.map((target) => target.subject).concat(preservedMain.map((person) => person.subject)),
    },
  }
}

function planSummary(plan) {
  const lines = []
  for (const target of plan.targets) {
    lines.push('- ' + target.subject + ' replaces the target person at position "' + target.position + '" (id ' + target.targetId + ') in <Video 1>.')
    lines.push('  Reference group ' + target.referenceGroup + ': ' + target.face + ' is the ONLY face/identity reference; ' + target.views + ' supplies body proportions, outfit, and shoes.')
    lines.push('  Do not use the video person\'s original face, hair, or clothing as this person\'s appearance.')
  }
  for (const person of plan.preservedMain) {
    lines.push('- ' + person.subject + ' is the OTHER main person at "' + person.position + '" and is NOT replaced. Preserve that person\'s original face, hair, body, clothing, pose, and actions; never apply any reference character features to this person.')
  }
  if (plan.backgroundPeople.length) {
    lines.push('- Preserve all background people and objects; do not replace them or apply reference features to them.')
    for (const person of plan.backgroundPeople) lines.push('  - ' + person)
  } else {
    lines.push('- Preserve all other people and objects in <Video 1>.')
  }
  return lines.join('\n')
}

export function remakeWriterSystem({ plan, refCount, skillText, customSkill }) {
  const groups = parseReferenceGroups(refCount)
  const groupLines = groups.map((group) => '- Reference group ' + group.id + ': ' + group.face + ' is the face close-up; ' + group.views + ' is the three-view. These two pictures describe the same person.')
  return [
    'You are the prompt-writing stage of the Tela Workbench person-replacement harness.',
    'Write the final MiniMax-H3 Ref2VA prompt yourself, following the fixed harness rules and selected skills below. Do not call tools.',
    'Do not return a plan, analysis, or commentary. Return only the six MiniMax-H3 section bodies as JSON.',
    '',
    'USER-AUTHORITATIVE REPLACEMENT MAP (from the validated plan; do not remap):',
    planSummary(plan),
    '',
    'REFERENCE GROUPS:',
    ...groupLines,
    '',
    'REFERENCE ROLES:',
    '- A face close-up defines facial identity, hairstyle, makeup, and accessories.',
    '- A three-view defines body proportions, outfit, and shoes. A visible face in a three-view is not an identity reference.',
    '- The people in <Video 1> are never appearance references for the replacement characters.',
    '',
    'HARNESS HARD RULES (highest priority; these cannot be changed by user notes):',
    '- Final section bodies must be English. Use only the supplied labels: <Video 1>, <Picture 1>...<Picture ' + refCount + '>, and <Subject N> subject labels.',
    '- Use the exact subject assignments above. Do not invent new picture references.',
    '- Replace only the mapped targets. Preserve every other main person, background person, and object.',
    '- Do not describe the old target face, hair, or clothing as the new character appearance; do not write that the original face is retained.',
    '- Use the face close-up for identity and the three-view for body/outfit/shoes. Do not mix reference groups or identity features between replacement characters.',
    '- Motion, poses, gaze, facial expressions, mouth movement, timing, camera, and framing follow <Video 1>. Keep facial identity consistent while expressions change naturally with <Video 1>. Never write "keep face unchanged across every frame".',
    '- Include a clear identity/expression rule such as "Use <Picture N> for facial identity and <Video 1> for all expression changes" for each target, with N set to that target\'s face reference label.',
    '- Unless the user adds a compatible requirement, keep the original background, lighting, and source audio; do not add dialogue, captions, extra people, or extra shots.',
    '- Use only details visible in the supplied references and guide frames. Do not invent details.',
    '- retention_analysis is obeyed literally: state clearly what is replaced and what is preserved. Never write a sentence that asks to retain the original target\'s face, hair, or clothing.',
    '- Use the official MiniMax retention vocabulary where accurate: fully_preserved, partially_preserved, attribute_transfer, reference. State preservation per subject and mark the shot as (appears in [Shot 1]).',
    '- Use only [Shot N] labels: [Shot 1] has no timestamp; any later shot starts with [Shot N] At MM:SS.mmm. Times must increase strictly and stay within the source duration.',
    '',
    'SELECTED FIXED SKILLS:',
    skillText,
    '',
    'USER-EDITABLE EXPERIENCE (subordinate to the fixed rules and skills above):',
    customSkill || '(none)',
    '',
    'OUTPUT CONTRACT:',
    'Return ONLY a JSON object with exactly these six keys, in this order:',
    REMAKE_SECTION_KEYS.join(', '),
    'Each value must be a non-empty English string containing only that section\'s body, without the section heading.',
    '- subject_definitions: define <Video 1>, the supplied <Picture N> references, target <Subject 1>, any target <Subject 2>, and any preserved subjects required above.',
    '- summary: one concise paragraph describing the target video and the replacement.',
    '- retention_analysis: the retention/replacement relationships, using the official terms; state clearly that replaced targets do not retain their old appearance.',
    '- detailed_description: a concrete description of the target video with [Shot N] labels; use [Shot 1] for the opening shot, include the new subject(s), their assigned reference roles, interactions, preserved people, background, camera, and expressions following Video 1.',
    '- overall_soundscape: the source audio behavior.',
    '- non_diegetic_music: N/A or a concise description if requested. Do not add unrequested music.',
    'Return JSON only: no Markdown fences, no preamble, no trailing text.',
  ].join('\n')
}

export function remakeWriterTaskText(idea, seconds) {
  return [
    'User target and mapping instruction (authoritative):',
    idea,
    seconds > 0 ? 'Source guide duration: ' + Number(seconds).toFixed(3) + ' seconds.' : '',
    'Use the supplied images and the harness plan above. Write the six section bodies now and return JSON only.',
  ].filter(Boolean).join('\n')
}

export function validateRemakeSections(raw, plan, refCount) {
  const issues = []
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, issues: ['Output is not a JSON object'], sections: null }
  }
  const keys = Object.keys(raw).sort()
  const expected = REMAKE_SECTION_KEYS.slice().sort()
  if (keys.length !== expected.length || keys.some((key, index) => key !== expected[index])) {
    issues.push('Output must contain exactly these keys: ' + REMAKE_SECTION_KEYS.join(', '))
    return { ok: false, issues, sections: null }
  }
  const sections = {}
  for (const key of REMAKE_SECTION_KEYS) {
    const value = raw[key]
    if (typeof value !== 'string' || !value.trim()) {
      issues.push('Section ' + key + ' must be a non-empty string')
      continue
    }
    sections[key] = value.trim()
  }
  if (issues.length) return { ok: false, issues, sections: null }

  const subjectDefinitions = sections.subject_definitions
  const retention = sections.retention_analysis
  const referenceTags = parseReferenceGroups(refCount).flatMap((group) => [group.face, group.views])
  if (!referenceTags.every((tag) => subjectDefinitions.includes(tag))) {
    issues.push('subject_definitions must define every supplied <Picture N> reference')
  }
  if (!subjectDefinitions.includes('<Video 1>')) {
    issues.push('subject_definitions must define <Video 1>')
  }
  for (const label of plan.requiredSubjects) {
    if (!subjectDefinitions.includes(label)) issues.push('subject_definitions is missing ' + label)
    if (!retention.includes(label)) issues.push('retention_analysis is missing ' + label)
  }

  const allText = REMAKE_SECTION_KEYS.map((key) => sections[key]).join('\n')
  const tagPattern = /<([^<>]+)>/g
  const usedSubjects = new Set()
  for (const match of allText.matchAll(tagPattern)) {
    const tag = match[1].trim()
    if (/^Picture\s+\d+$/i.test(tag)) {
      const number = Number(tag.split(/\s+/)[1])
      if (!Number.isInteger(number) || number < 1 || number > refCount) {
        issues.push('Undefined picture reference: <' + tag + '>')
      }
    } else if (/^Subject\s+\d+$/i.test(tag)) {
      const number = Number(tag.split(/\s+/)[1])
      if (!Number.isInteger(number) || number < 1 || number > 30) {
        issues.push('Invalid subject reference: <' + tag + '>')
      } else {
        usedSubjects.add(number)
      }
    } else if (tag === 'Video 1') {
      continue
    } else {
      issues.push('Unsupported reference tag: <' + tag + '>')
    }
  }
  for (const number of usedSubjects) {
    const label = '<Subject ' + number + '>'
    if (!subjectDefinitions.includes(label)) issues.push('Undefined subject reference: ' + label)
  }
  const banned = /keep[^.\n]{0,80}face[^.\n]{0,80}unchanged/i.test(allText)
    || /face\s+unchanged\s+across\s+every\s+frame/i.test(allText)
  if (banned) issues.push('Do not use "keep face unchanged" style instructions')
  if (/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(allText)) {
    issues.push('Section bodies must be in English')
  }
  if (/targetTraits/i.test(allText)) {
    issues.push('Do not use the internal targetTraits construct')
  }
  if (issues.length) return { ok: false, issues, sections: null }
  return { ok: true, issues: [], sections }
}

export function renderRemakeSections(sections) {
  return REMAKE_SECTION_KEYS.map((key) => key + ':\n' + sections[key].trim()).join('\n\n')
}
