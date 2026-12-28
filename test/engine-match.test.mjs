import test from 'node:test'
import assert from 'node:assert/strict'
import { engineMatchState } from '../src/client/engine-match.js'

const summary = { fingerprint: 'recipe-ideogram' }

test('shared engine recipe matches across text-to-image and image-to-image pages', () => {
  const state = engineMatchState({
    session: { pageId: 'image', versionId: 'v-text', fingerprint: 'recipe-ideogram' },
    summary,
    status: 'ready',
    pageId: 'imgedit',
    activeVersionId: 'v-edit',
  })
  assert.equal(state.matches, true)
  assert.equal(state.stale, false)
  assert.equal(state.sameVersion, false)
})

test('same version with changed config is reported as stale', () => {
  const state = engineMatchState({
    session: { pageId: 'imgedit', versionId: 'v-edit', fingerprint: 'recipe-old' },
    summary,
    status: 'ready',
    pageId: 'imgedit',
    activeVersionId: 'v-edit',
  })
  assert.equal(state.matches, false)
  assert.equal(state.stale, true)
})

test('different engine recipe on another page needs a switch', () => {
  const state = engineMatchState({
    session: { pageId: 'image', versionId: 'v-text', fingerprint: 'recipe-h3' },
    summary,
    status: 'ready',
    pageId: 'imgedit',
    activeVersionId: 'v-edit',
  })
  assert.equal(state.matches, false)
  assert.equal(state.stale, false)
})

test('empty or non-ready sessions never match', () => {
  assert.equal(engineMatchState({
    session: { pageId: '', versionId: '', fingerprint: '' },
    summary: { fingerprint: '' },
    status: 'ready',
    pageId: 'image',
    activeVersionId: '',
  }).matches, false)
  assert.equal(engineMatchState({
    session: { pageId: 'image', versionId: 'v', fingerprint: 'recipe-ideogram' },
    summary,
    status: 'starting',
    pageId: 'image',
    activeVersionId: 'v',
  }).matches, false)
  // An adopted orphan has no recipe fingerprint and must never match.
  const orphan = engineMatchState({
    session: { pageId: '', versionId: '', fingerprint: '' },
    summary,
    status: 'ready',
    pageId: 'image',
    activeVersionId: 'v',
  })
  assert.equal(orphan.matches, false)
  assert.equal(orphan.stale, false)
})
