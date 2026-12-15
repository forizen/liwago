import type { PlaceComment } from '../types'

/** A comment's counts after the viewer's vote changes to `value` (their old vote is taken back first). */
export function tally(comment: PlaceComment, value: -1 | 0 | 1): Pick<PlaceComment, 'score' | 'upvotes' | 'downvotes'> {
  const before = comment.mine?.vote ?? 0
  const next = { score: comment.score + value - before }
  if (comment.upvotes === undefined || comment.downvotes === undefined) return next
  return {
    ...next,
    upvotes: Math.max(0, comment.upvotes - (before === 1 ? 1 : 0) + (value === 1 ? 1 : 0)),
    downvotes: Math.max(0, comment.downvotes - (before === -1 ? 1 : 0) + (value === -1 ? 1 : 0)),
  }
}
