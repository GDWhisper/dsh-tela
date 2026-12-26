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
  assert.deepEqual(parseSemverParts('v0.5.20-rc.1'), { major: 0, minor: 5, patch: 20, pre: ['rc', 1] })
  assert.equal(compareVersions('0.5.20', '0.5.19'), 1)
  assert.equal(compareVersions('0.5.20-rc.2', '0.5.20-rc.10'), -1)
  assert.equal(compareVersions('0.5.20', '0.5.20-rc.1'), 1)
  assert.equal(compareVersions('0.5.20', 'v0.5.20'), 0)
})

test('prompt-profiles normalizes legacy rules and cleans image prompt output', () => {
  const def = defaultPromptProfile('fl')
  assert.equal(def.group, 'fl')
  assert.equal(def.isDefault, true)
  const cleaned = normalizePromptProfile({
    id: def.id,
    group: 'fl',
    isDefault: true,
    rules: [
      { id: 'fl-time-beats', title: 'legacy', content: 'old' },
      { id: 'custom-1', title: 'Custom', content: 'Keep crisp lighting', enabled: true },
    ],
  })
  assert.equal(cleaned.rules.length, 1)
  assert.equal(cleaned.rules[0].id, 'custom-1')
  assert.equal(cleanImagePromptOutput('```text\nA bright room\n```'), 'A bright room')
  assert.equal(normalizeImagePromptLanguage('EN'), 'en')
  assert.equal(normalizeImagePromptLanguage('other'), 'zh')
  assert.equal(normaliseImageAspectRatio('16:9'), '16:9')
  assert.equal(normaliseImageAspectRatio('bad'), '')
  const sys = expandPromptSystem(5, true, 'fl2va', cleaned)
  assert.match(sys, /Keep crisp lighting/)
})

test('media-ffmpeg validates Ref2VA reference tags and audio modes', () => {
  const items = normaliseMediaItems(['D:/a.png', { path: 'D:/b.mp4', role: 'clip' }, ''])
  assert.equal(items.length, 2)
  const refMap = {
    images: [{ tag: '@Image1' }],
    videos: [{ tag: '@Video1', hasAudio: true }],
    audios: [{ tag: '@Audio1' }],
  }
  assert.equal(resolveReferenceAudioMode('auto', refMap), 'audio')
  const okIssues = validatePromptReferenceTags('Show @Image1 moving like @Video1 with @Audio1', refMap, 'audio')
  assert.equal(okIssues.length, 0)
  const badIssues = validatePromptReferenceTags('Show @Image9', refMap, 'audio')
  assert.ok(badIssues.length > 0)
})
