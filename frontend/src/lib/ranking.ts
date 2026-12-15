/**
 * Dense ranking over entries sorted by stars: equal stars share a rank and the next one follows on
 * (1, 2, 2, 3), so there is always a third place. No stars, no rank.
 */
export function denseRanks(votes: number[]): (number | null)[] {
  const levels = [...new Set(votes.filter((value) => value > 0))].sort((a, b) => b - a)
  return votes.map((value) => (value > 0 ? levels.indexOf(value) + 1 : null))
}

/** A business in the first places of the season ranking gets a star on the map: organic, never paid. */
export const SEASON_TOP_SIZE = 10
