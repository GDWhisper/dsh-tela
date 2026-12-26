import test from 'node:test'
import assert from 'node:assert/strict'
import { compareVersions, parseSemverParts } from '../src/server/installer.js'
import {
  defaultPromptProfile,
  normalizePromptProfile,
  cleanImagePromptOutput,
  normalizeImagePromptLanguage,
  normaliseImageAspectRatio,
  expandPromptSystem,
} from '../src/server/prompt-profiles.js'
import {
  normaliseMediaItems,
  resolveReferenceAudioMode,
  validatePromptReferenceTags,
} from '../src/server/media-ffmpeg.js'

test('installer semver parser & comparator handles stable and prerelease versions', () => {
  assert.deepEqual(parseSemverParts('v0.5.20-rc.1'), { major: 0, minor: 5, patch: 20, pre: 'rc.1' })
  assert.equal(compareVersions('0.5.20', '0.5.19'), 1)
  assert.equal(compareVersions('0.5.20-rc.2', '0.5.20-rc.10'), -1)
  assert.equal(compareVersions('0.5.20', '0.5.20-rc.1'), 1)
  assert.equal(compareVersions('0.5.20', 'v0.5.20'), 0)
})

test('prompt-profiles normalizes rules and cleans image prompt output', () => {
  const def = defaultPromptProfile('fl')
  assert.equal(def.group, 'fl')
  assert.equal(def.id, 'default-fl-standard')
  const normalized = normalizePromptProfile({
    id: 'custom-style-1',
    group: 'fl',
    name: 'Cinema',
    rules: [
      { id: 'r1', label: 'Empty', text: '   ' },
      { id: 'r2', label: 'Lighting', text: 'Keep crisp lighting', enabled: true },
      { id: 'r2', label: 'Duplicate id', text: 'Keep stable camera', enabled: true },
    ],
  })
  assert.equal(normalized.rules.length, 2)
  assert.equal(normalized.rules[0].id, 'r2')
  assert.equal(normalized.rules[1].id, 'r2-2')
  assert.equal(cleanImagePromptOutput('```text\nA bright room\n```'), 'A bright room')
  assert.equal(normalizeImagePromptLanguage('ZH'), 'zh')
  assert.equal(normalizeImagePromptLanguage('other'), 'en')
  assert.equal(normaliseImageAspectRatio('16:9'), '16:9')
  assert.equal(normaliseImageAspectRatio('bad'), '1:1')
  const sys = expandPromptSystem(5, true, 'fl2va', normalized)
  assert.match(sys, /Keep crisp lighting/)
})

test('media-ffmpeg validates Ref2VA reference tags and audio modes', () => {
  const items = normaliseMediaItems(['D:/a.png', { path: 'D:/b.mp4', slot: 'ref2', slotIndex: 2 }, ''])
  assert.equal(items.length, 2)
  assert.equal(items[1].slot, 'ref2')
  const refMap = {
    autoAudioMode: 'forced',
    forcedAllowed: true,
    counts: { images: 1, videos: 1, audios: 1 },
  }
  assert.equal(resolveReferenceAudioMode('auto', refMap), 'forced')
  assert.equal(resolveReferenceAudioMode('generate', refMap), 'generate')
  const okIssues = validatePromptReferenceTags('Show <Picture 1> moving like <Video 1> with <Audio 1>', refMap, 'generate')
  assert.equal(okIssues.length, 0)
  const badIssues = validatePromptReferenceTags('Show <Picture 9> from 参考视频1 (S1)', refMap, 'forced')
  assert.equal(badIssues.length, 3)
})
