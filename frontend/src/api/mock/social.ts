// In-browser stand-in for src/api/http/social.ts: friends, a profile photo and comments, kept in memory.

import { SocialError } from '../http/social'
import type { CommentSort, CommentVoteResult, Friend, FriendCode, FriendPassport, FriendRequests, PlaceComment } from '../../types'
import { tally } from '../../lib/commentVotes'

export { SocialError }

const delay = (ms = 250) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const me = { id: 'user-desert-explorer', name: 'Noor' }

let code: FriendCode = { code: 'LIWA-7K2QMD', shareUrl: `${location.origin}/friends/add?code=LIWA-7K2QMD` }
const friends: Friend[] = [
  { id: 'friend-salem', name: 'Salem', level: 4, xp: 5200, placesVisited: 9, since: '2026-11-02T10:00:00Z' },
  { id: 'friend-maya', name: 'Maya', level: 2, xp: 1400, placesVisited: 3, since: '2026-11-20T10:00:00Z' },
]
const requests: FriendRequests = {
  incoming: [{ id: 'friend-omar', name: 'Omar', level: 3, xp: 2600, placesVisited: 5 }],
  outgoing: [],
}

const comments = new Map<string, PlaceComment[]>()
let nextComment = 1

function thread(placeId: string): PlaceComment[] {
  if (!comments.has(placeId)) {
    const first: PlaceComment = {
      id: `c-${placeId}-1`, parentId: null, depth: 0, removed: false, score: 4, upvotes: 5, downvotes: 1, repliesCount: 1,
      body: 'Go an hour before sunset: the sand turns orange and it is cool enough to climb.',
      author: { id: 'friend-salem', name: 'Salem', visited: true }, createdAt: '2026-12-08T15:20:00Z',
      mine: { vote: 1, isAuthor: false, canEdit: false },
    }
    const reply: PlaceComment = {
      id: `c-${placeId}-2`, parentId: first.id, depth: 1, removed: false, score: 1, upvotes: 1, downvotes: 0, repliesCount: 0,
      body: 'Agreed. Bring water, there is no shop at the top.',
      author: { id: 'friend-maya', name: 'Maya', visited: false }, createdAt: '2026-12-09T09:05:00Z',
      mine: { vote: 0, isAuthor: false, canEdit: false },
    }
    comments.set(placeId, [first, reply])
  }
  return comments.get(placeId)!
}

/** Thread order: each reply right after its parent; top-level ones by score or by date. */
function ordered(list: PlaceComment[], sort: CommentSort): PlaceComment[] {
  const children = (parentId: string | null) => list
    .filter((comment) => comment.parentId === parentId)
    .sort((a, b) => (sort === 'top' && parentId === null ? b.score - a.score : 0) || (sort === 'new' && parentId === null ? b.createdAt.localeCompare(a.createdAt) : a.createdAt.localeCompare(b.createdAt)))
  const walk = (parentId: string | null): PlaceComment[] => children(parentId).flatMap((comment) => [comment, ...walk(comment.id)])
  return walk(null)
}

export async function getComments(placeId: string, sort: CommentSort): Promise<{ items: PlaceComment[]; total: number }> {
  await delay()
  const list = thread(placeId)
  return structuredClone({ items: ordered(list, sort), total: list.filter((comment) => !comment.removed).length })
}

export async function addComment(placeId: string, body: string, parentId?: string): Promise<PlaceComment> {
  await delay()
  const list = thread(placeId)
  const parent = list.find((comment) => comment.id === parentId)
  if (parent && parent.depth >= 5) throw new SocialError('too_deep')
  if (parent) parent.repliesCount += 1
  const comment: PlaceComment = {
    id: `c-new-${nextComment++}`, parentId: parent?.id ?? null, depth: parent ? parent.depth + 1 : 0, removed: false,
    body, author: { ...me, visited: true }, score: 0, upvotes: 0, downvotes: 0, repliesCount: 0, createdAt: new Date().toISOString(),
    mine: { vote: 0, isAuthor: true, canEdit: true },
  }
  list.push(comment)
  return structuredClone(comment)
}

function find(id: string): PlaceComment {
  for (const list of comments.values()) {
    const comment = list.find((entry) => entry.id === id)
    if (comment) return comment
  }
  throw new SocialError('other')
}

export async function editComment(id: string, body: string): Promise<void> {
  await delay()
  Object.assign(find(id), { body, editedAt: new Date().toISOString() })
}

export async function deleteComment(id: string): Promise<void> {
  await delay()
  const comment = find(id)
  Object.assign(comment, { removed: true, body: '', author: undefined, mine: undefined })
}

export async function voteComment(id: string, value: -1 | 0 | 1): Promise<CommentVoteResult> {
  await delay(150)
  const comment = find(id)
  if (comment.mine?.isAuthor) throw new SocialError('own_vote')
  Object.assign(comment, tally(comment, value))
  comment.mine = { vote: value, isAuthor: false, canEdit: false }
  return { score: comment.score, vote: value, upvotes: comment.upvotes, downvotes: comment.downvotes }
}

export async function getFriends(): Promise<Friend[]> {
  await delay()
  return structuredClone([...friends].sort((a, b) => b.xp - a.xp))
}

export async function getFriendRequests(): Promise<FriendRequests> {
  await delay()
  return structuredClone(requests)
}

export async function getFriendCode(): Promise<FriendCode> {
  await delay()
  return { ...code }
}

export async function regenerateFriendCode(): Promise<FriendCode> {
  await delay()
  const next = `LIWA-${Math.random().toString(36).slice(2, 8).toUpperCase()}`
  code = { code: next, shareUrl: `${location.origin}/friends/add?code=${next}` }
  return { ...code }
}

export async function sendFriendRequest(value: string): Promise<{ status: 'accepted' | 'pending'; friend: Friend }> {
  await delay()
  const normalized = value.replace(/\s+/g, '').toUpperCase().replace(/^LIWA-?/, '')
  if (`LIWA-${normalized}` === code.code) throw new SocialError('self')
  if (normalized.length !== 6) throw new SocialError('code_not_found')
  const friend: Friend = { id: `friend-${normalized}`, name: `Explorer-${normalized.slice(0, 4)}`, level: 1, xp: 300, placesVisited: 1 }
  requests.outgoing.push(friend)
  return { status: 'pending', friend }
}

export async function acceptFriend(userId: string): Promise<void> {
  await delay()
  const friend = requests.incoming.find((entry) => entry.id === userId)
  requests.incoming = requests.incoming.filter((entry) => entry.id !== userId)
  if (friend) friends.push({ ...friend, since: new Date().toISOString() })
}

export async function declineFriend(userId: string): Promise<void> {
  await delay()
  requests.incoming = requests.incoming.filter((entry) => entry.id !== userId)
}

export async function withdrawFriendRequest(userId: string): Promise<void> {
  await delay()
  requests.outgoing = requests.outgoing.filter((entry) => entry.id !== userId)
}

export async function removeFriend(userId: string): Promise<void> {
  await delay()
  const index = friends.findIndex((entry) => entry.id === userId)
  if (index >= 0) friends.splice(index, 1)
}

export async function getFriendPassport(userId: string): Promise<FriendPassport> {
  await delay()
  const friend = friends.find((entry) => entry.id === userId)
  if (!friend) throw new SocialError('other')
  return { id: friend.id, name: friend.name, xp: friend.xp, level: friend.level, placesVisited: friend.placesVisited, stampPlaceIds: ['place-moreeb', 'place-fort'] }
}

export async function uploadAvatar(): Promise<void> {
  await delay(600)
}

export async function deleteAvatar(): Promise<void> {
  await delay()
}

export async function getPendingAvatarUrl(): Promise<string> {
  return ''
}
