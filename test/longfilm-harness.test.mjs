import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isValidLongVideoFrames,
  longVideoFramesToSeconds,
  parseLongVideoJson,
  readLongVideoSkills,
  longPlanSystem,
  longSegmentSystem,
  validateLongVideoPlan,
  validateLongVideoSegment,
  renderLongVideoSegment,
  sanitizeLongVideoStyleExtra,
} from '../longfilm-harness.js'

function samplePlan() {
  return {
    characters: ['Mia - a woman in her 20s, red coat, black umbrella'],
    setting: 'A rainy city street at night',
    lighting: 'Cool blue streetlight with warm shop reflections',
    camera: 'Side-on eye-level handheld wide shot, slow push-in',
    audio: 'Rain, distant traffic, wet footsteps; no music',
    anchors: ['Mia', 'red coat', 'rainy street'],
    segments: [
      {
        frames: 124,
        start: 'Mia stands screen left under the umbrella, facing frame right.',
        beat: 'A car approaches from frame right; Mia watches it, then raises one hand.',
        end: 'The car stops at frame right; Mia lowers her hand.',
      },
      {
        frames: 362,
        start: 'Mia stands screen left beside the stopped car, facing frame right.',
        beat: 'The driver gets out, walks toward Mia and stops two steps away.',
        end: 'They face each other in profile; rain falls between them.',
      },
    ],
  }
}

function sampleSegment(plan) {
  return {
    start_observation: 'Mia stands screen left under a black umbrella, wearing a red coat, facing frame right.',
    integrated_multimodal_description: '[Shot 1] A side-on wide shot of the rainy street; Mia, in her red coat, stands screen left holding a black umbrella and faces frame right. A car approaches from the frame-right background, its headlights crossing the wet asphalt. She keeps her eyes on the car, not the camera, and raises one hand.',
    overall_soundscape: 'Steady rain, distant traffic, a car engine approaching, wet footsteps.',
    non_diegetic_music: 'N/A',
  }
}

test('frame grid and duration', () => {
  for (const frames of [5, 22, 39, 124, 141, 362]) {
    assert.equal(isValidLongVideoFrames(frames), true, String(frames))
  }
  for (const frames of [4, 6, 123, 125, 363, 361, 1.5, null]) {
    assert.equal(isValidLongVideoFrames(frames), false, String(frames))
  }
  assert.equal(longVideoFramesToSeconds(362).toFixed(2), '15.08')
})

test('plan validation accepts a valid plan and rejects invalid frames/counts', () => {
  const checked = validateLongVideoPlan(samplePlan())
  assert.equal(checked.ok, true, checked.issues.join('; '))
  assert.equal(checked.plan.segments.length, 2)

  const badFrames = samplePlan()
  badFrames.segments[0].frames = 126
  assert.equal(validateLongVideoPlan(badFrames).ok, false)

  const tooFew = samplePlan()
  tooFew.segments = tooFew.segments.slice(0, 1)
  assert.equal(validateLongVideoPlan(tooFew).ok, false)

  const tooMany = samplePlan()
  tooMany.segments = Array.from({ length: 13 }, () => ({ ...samplePlan().segments[0] }))
  assert.equal(validateLongVideoPlan(tooMany).ok, false)

  const fewAnchors = samplePlan()
  fewAnchors.anchors = ['Mia', 'red coat']
  assert.equal(validateLongVideoPlan(fewAnchors).ok, false)
})

test('segment validation with an actual image uses the image observation as authority', () => {
  const plan = validateLongVideoPlan(samplePlan()).plan
  const segment = sampleSegment(plan)
  assert.equal(validateLongVideoSegment(segment, { plan, index: 0, hasImage: true }).ok, true)

  const missingObservedAnchor = structuredClone(segment)
  missingObservedAnchor.integrated_multimodal_description = missingObservedAnchor.integrated_multimodal_description
    .replace('her red coat', 'her coat')
  const failed = validateLongVideoSegment(missingObservedAnchor, { plan, index: 0, hasImage: true })
  assert.equal(failed.ok, false)
  assert.ok(failed.issues.some((issue) => issue.includes('red coat')))

  // An anchor absent from this clip's real start frame is not forced into the prompt.
  const withoutRainyStreet = structuredClone(segment)
  withoutRainyStreet.start_observation = 'Mia stands screen left under a black umbrella, wearing a red coat.'
  withoutRainyStreet.integrated_multimodal_description = '[Shot 1] Mia in her red coat stands screen left under a black umbrella, facing frame right; a car approaches from the right background.'
  assert.equal(validateLongVideoSegment(withoutRainyStreet, { plan, index: 0, hasImage: true }).ok, true)
})

test('a text-only clip requires all plan anchors', () => {
  const plan = validateLongVideoPlan(samplePlan()).plan
  const segment = sampleSegment(plan)
  segment.start_observation = 'No image supplied; planned opening.'
  segment.integrated_multimodal_description = '[Shot 1] Mia in her red coat stands on a rainy street, facing frame right, as a car approaches from the right.'
  assert.equal(validateLongVideoSegment(segment, { plan, index: 0, hasImage: false }).ok, true)

  const withoutAnchor = structuredClone(segment)
  withoutAnchor.integrated_multimodal_description = '[Shot 1] A woman stands on a wet street, facing frame right, as a car approaches from the right.'
  assert.equal(validateLongVideoSegment(withoutAnchor, { plan, index: 0, hasImage: false }).ok, false)
})

test('an audio anchor may be satisfied by the H3 sound fields', () => {
  const plan = validateLongVideoPlan({
    ...samplePlan(),
    anchors: [...samplePlan().anchors, 'sub-bass mechanical hum'],
  }).plan
  const segment = sampleSegment(plan)
  segment.start_observation = 'No image supplied; planned opening.'
  segment.integrated_multimodal_description = '[Shot 1] Mia in her red coat stands on a rainy street, facing frame right, as a car approaches from the right.'
  segment.overall_soundscape += ' A sub-bass mechanical hum rolls under the rain.'
  assert.equal(validateLongVideoSegment(segment, { plan, index: 0, hasImage: false }).ok, true)

  const missingHum = structuredClone(segment)
  missingHum.overall_soundscape = 'Steady rain, distant traffic, wet footsteps.'
  assert.equal(validateLongVideoSegment(missingHum, { plan, index: 0, hasImage: false }).ok, false)
})

test('segment validation checks structure, shots, timestamps, labels, and tags', () => {
  const plan = validateLongVideoPlan(samplePlan()).plan
  const base = sampleSegment(plan)
  const withCut = structuredClone(base)
  withCut.integrated_multimodal_description = '[Shot 1] A side-on wide shot; Mia in her red coat on a rainy street faces frame right as a car approaches. [Shot 2] At 00:03.500, closer on Mia, her eyes on the car, rain across the lens.'
  assert.equal(validateLongVideoSegment(withCut, { plan, index: 0, hasImage: true }).ok, true)

  const extraKey = { ...base, notes: 'not allowed' }
  assert.equal(validateLongVideoSegment(extraKey, { plan, index: 0, hasImage: true }).ok, false)

  const noShotOne = structuredClone(base)
  noShotOne.integrated_multimodal_description = noShotOne.integrated_multimodal_description.replace('[Shot 1] ', '')
  assert.equal(validateLongVideoSegment(noShotOne, { plan, index: 0, hasImage: true }).ok, false)

  const badTimestamp = structuredClone(withCut)
  badTimestamp.integrated_multimodal_description = badTimestamp.integrated_multimodal_description.replace('At 00:03.500', 'At 00:03.5')
  assert.equal(validateLongVideoSegment(badTimestamp, { plan, index: 0, hasImage: true }).ok, false)

  const missingTimestamp = structuredClone(withCut)
  missingTimestamp.integrated_multimodal_description = missingTimestamp.integrated_multimodal_description.replace('At 00:03.500, ', '')
  assert.equal(validateLongVideoSegment(missingTimestamp, { plan, index: 0, hasImage: true }).ok, false)

  const tooLate = structuredClone(withCut)
  tooLate.integrated_multimodal_description = tooLate.integrated_multimodal_description.replace('00:03.500', '00:16.000')
  assert.equal(validateLongVideoSegment(tooLate, { plan, index: 0, hasImage: true }).ok, false)

  const referenceTag = structuredClone(base)
  referenceTag.integrated_multimodal_description = referenceTag.integrated_multimodal_description.replace('A side-on', 'A side-on <Picture 1>')
  assert.equal(validateLongVideoSegment(referenceTag, { plan, index: 0, hasImage: true }).ok, false)

  const clipMarker = structuredClone(base)
  clipMarker.integrated_multimodal_description = '片段1：\n' + clipMarker.integrated_multimodal_description
  assert.equal(validateLongVideoSegment(clipMarker, { plan, index: 0, hasImage: true }).ok, false)
})

test('rendering and JSON parsing', () => {
  const plan = validateLongVideoPlan(samplePlan()).plan
  const checked = validateLongVideoSegment(sampleSegment(plan), { plan, index: 0, hasImage: true })
  const rendered = renderLongVideoSegment(checked.sections)
  assert.match(rendered, /^integrated_multimodal_description: \[Shot 1\]/)
  assert.equal(rendered.includes('start_observation'), false)
  assert.match(rendered, /overall_soundscape: [\s\S]+non_diegetic_music: N\/A/)

  const parsed = parseLongVideoJson('```json\n' + JSON.stringify(samplePlan()) + '\n```')
  assert.ok(parsed && Array.isArray(parsed.segments))
  const fromProse = parseLongVideoJson('Here is the plan:\n' + JSON.stringify(samplePlan()) + '\nThat is all.')
  assert.ok(fromProse && Array.isArray(fromProse.segments))
})

test('long-video style delivery sections are removed while visual guidance is kept', () => {
  const extra = [
    '# Director Ultra',
    '## 一、 智能模式路由（按需输出）',
    '* Mode A — 导演阐述',
    '* Mode E — 关键帧提示词',
    '## 二、 强制去 AI 味实拍滤镜',
    '- wet metal, heavy mechanical inertia, real lens texture',
    '## 五、 提示词输出双语规范',
    '1. 中文实拍指令',
    '2. English prompt',
  ].join('\n')
  const cleaned = sanitizeLongVideoStyleExtra(extra)
  assert.match(cleaned, /强制去 AI 味实拍滤镜/)
  assert.match(cleaned, /wet metal, heavy mechanical inertia/)
  assert.doesNotMatch(cleaned, /智能模式路由|Mode A|Mode E|双语规范|中文实拍指令/)
  assert.equal(sanitizeLongVideoStyleExtra('Plain style guidance without headings.'), 'Plain style guidance without headings.')
})

test('fixed skills and system prompts stay wired together', async () => {
  const planSkills = await readLongVideoSkills('plan', 'text')
  const firstFrameSkills = await readLongVideoSkills('plan', 'firstframe')
  const segmentSkills = await readLongVideoSkills('segment')
  assert.match(planSkills, /纯文字规划模式/)
  assert.match(firstFrameSkills, /首帧规划模式/)
  assert.match(segmentSkills, /视线、动作与空间关系/)
  assert.match(segmentSkills, /单段提示词写作/)

  const planSystem = longPlanSystem({ mode: 'firstframe', skillText: firstFrameSkills })
  assert.match(planSystem, /actual first-frame image/)
  assert.match(planSystem, /5 \+ 17n/)
  assert.match(planSystem, /"segments"/)

  const plan = validateLongVideoPlan(samplePlan()).plan
  const system = longSegmentSystem({
    plan,
    index: 0,
    skillText: segmentSkills,
    additionalRules: ['Use warm cinematic colour.'],
    hasImage: true,
    fixedRules: ['Use the host H3 rules.'],
  })
  assert.match(system, /Use warm cinematic colour/)
  assert.match(system, /Use the host H3 rules/)
  assert.match(system, /Return ONLY a JSON object/)
  assert.match(system, /ignore any style instruction/i)
  assert.match(system, /CURRENT SEGMENT/)
  assert.match(system, /124/)
})
