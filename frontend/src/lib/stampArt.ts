import type { Miniature, Place } from '../types'

/** What is drawn in the middle of a place's passport stamp. */
export type StampMotif = 'fort' | 'dune' | 'palms' | 'cafe' | 'workshop' | 'shop' | 'mirage' | 'tent' | 'horizon'

/** The outline of the stamp: a passport page mixes several, like stamps from different offices. */
export type StampFrame = 'circle' | 'scalloped' | 'octagon' | 'square'

/** Map icons the stamp has no drawing of borrow the nearest one. */
const motifOfMiniature: Record<Miniature, StampMotif> = {
  dune: 'dune', fort: 'fort', palms: 'palms', cafe: 'cafe', tower: 'fort', museum: 'fort', mosque: 'fort',
  beach: 'horizon', park: 'palms', camels: 'tent', market: 'shop',
}

const frames: StampFrame[] = ['circle', 'scalloped', 'octagon', 'square']

// TODO(backend): no stamp design per place yet. Until there is one, the motif follows what we know
// about the place (its map miniature, its kind of business, its category).
export function stampMotif(place: Place | undefined): StampMotif {
  if (!place) return 'horizon'
  const miniature = place.highlight?.miniature
  if (miniature) return motifOfMiniature[miniature]
  switch (place.business?.kind) {
    case 'cafe':
    case 'restaurant':
      return 'cafe'
    case 'workshop':
      return 'workshop'
    case 'camping':
      return 'tent'
    case 'shop':
    case 'other':
      return 'shop'
  }
  if (place.category === 'secret') return 'mirage'
  if (place.category === 'camp') return 'tent'
  if (place.category === 'business') return 'shop'
  return 'horizon'
}

/** Stable per place: the same place always gets the same outline. */
export function stampFrame(placeId: string): StampFrame {
  let hash = 0
  for (let i = 0; i < placeId.length; i += 1) hash = (hash * 31 + placeId.charCodeAt(i)) | 0
  return frames[Math.abs(hash) % frames.length]
}
