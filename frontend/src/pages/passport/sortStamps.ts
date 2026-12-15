import type { Stamp } from '../../types'

/** Collected first, newest on top; then the ones still to find. */
export function sortStamps(stamps: Stamp[]) {
  const owned = stamps.filter((stamp) => stamp.collectedAt).sort((a, b) => (b.collectedAt ?? '').localeCompare(a.collectedAt ?? ''))
  const missing = stamps.filter((stamp) => !stamp.collectedAt)
  return { owned, missing }
}
