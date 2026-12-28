// Pure payload builder for saving a single gallery asset to the local
// inspiration favorites, kept separate from the React view so its shape can be
// checked against the server sanitizer in tests.
export function buildInspirationFavoriteItemPayload(item, normalized, fid) {
  const source = item && typeof item === 'object' ? item : {}
  return {
    id: fid,
    kind: 'item',
    itemId: normalized.id,
    // The server rejects item favorites without a recognized type.
    type: normalized.type,
    name: source.name || source.title || source.name_en || normalized.id || '',
    name_en: source.name_en || source.title_en || '',
    category: source.category || '',
    angle: source.angle || '',
    tier: source.tier || '',
    style: source.style || '',
    image_url: normalized.image_url,
    thumbnail_url: normalized.thumbnail_url,
    mannequin_url: normalized.mannequin_url,
    depth_url: normalized.depth_url,
    depth_thumbnail_url: normalized.depth_thumbnail_url,
    variant: normalized.variant,
    source: normalized.source,
    license: normalized.license,
    is_nsfw: normalized.is_nsfw,
  }
}
