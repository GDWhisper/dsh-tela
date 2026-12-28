// Pure engine-session matching for the status bar and submit hints.
// Engine identity is the recipe fingerprint computed by the server from the
// actual serve arguments and runtime preset. The page that opened the engine
// is irrelevant when another page selects the same recipe.
export function engineMatchState({ session, summary, status, pageId, activeVersionId }) {
  const ready = status === 'ready'
  const sessionFingerprint = session ? String(session.fingerprint || '') : ''
  const summaryFingerprint = summary ? String(summary.fingerprint || '') : ''
  const matches = ready && Boolean(sessionFingerprint) && sessionFingerprint === summaryFingerprint
  const sameVersion = Boolean(session
    && session.pageId === pageId
    && session.versionId === activeVersionId)
  return {
    ready,
    sameVersion,
    matches,
    stale: ready && sameVersion && !matches,
  }
}
