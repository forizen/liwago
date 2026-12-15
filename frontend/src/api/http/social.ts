// Friends, profile photos and comments (backend v1.1, backend/FRONTEND.md). Actions need a verified
// account; refusals come back as a SocialProblem the screens can put into words.

import type { CommentRejection, CommentSort, CommentVoteResult, Friend, FriendCode, FriendPassport, FriendRequests, PlaceComment, SocialProblem } from '../../types'
import { ApiError, request, requestBlobUrl } from './client'
import type { CommentDto, FriendDto, FriendPassportDto } from './dto'

const problems: Record<string, SocialProblem> = {
  ACCOUNT_NOT_VERIFIED: 'not_verified',
  PLACE_LOCKED: 'locked',
  DAILY_LIMIT: 'daily_limit',
  RATE_LIMITED: 'rate_limited',
  COMMENT_TOO_LONG: 'too_long',
  TOO_DEEP: 'too_deep',
  EDIT_WINDOW_CLOSED: 'edit_closed',
  CANNOT_VOTE_OWN: 'own_vote',
  FRIEND_CODE_NOT_FOUND: 'code_not_found',
  CANNOT_ADD_SELF: 'self',
  ALREADY_FRIENDS: 'already_friends',
  ALREADY_REQUESTED: 'already_requested',
  FRIEND_LIMIT: 'friend_limit',
  TOO_MANY_PENDING: 'too_many_pending',
  UNSUPPORTED_MEDIA_TYPE: 'not_image',
  FILE_TOO_LARGE: 'too_large',
  PAYLOAD_TOO_LARGE: 'too_large',
}

const rejections: Record<string, CommentRejection> = {
  link: 'rejected_link',
  contact: 'rejected_contact',
  abuse: 'rejected_abuse',
  spam: 'rejected_spam',
  caps: 'rejected_caps',
  repeat: 'rejected_repeat',
}

/** The backend's error code (and, for the comment filter, its reason) as a problem the screens know. */
function problemOf(error: ApiError): SocialProblem {
  if (error.code === 'COMMENT_REJECTED') {
    const reason = typeof error.details.reason === 'string' ? error.details.reason.toLowerCase() : ''
    return rejections[reason] ?? 'rejected'
  }
  return problems[error.code] ?? 'other'
}

/** An action the backend refused, with the reason in words the screen knows. */
export class SocialError extends Error {
  readonly problem: SocialProblem
  constructor(problem: SocialProblem) {
    super(problem)
    this.name = 'SocialError'
    this.problem = problem
  }
}

async function act<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) throw new SocialError(problemOf(error))
    throw error
  }
}

const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body !== undefined && { body: JSON.stringify(body) }) })

// ── Comments ──

function toComment(dto: CommentDto): PlaceComment {
  const removed = dto.status !== 'visible'
  return {
    id: dto.id,
    parentId: dto.parent_id,
    depth: Math.min(5, Math.max(0, dto.depth)),
    removed,
    body: removed ? '' : dto.body ?? '',
    ...(!removed && dto.author && {
      author: {
        id: dto.author.id,
        name: dto.author.display_name,
        visited: dto.author.visited,
        ...(dto.author.avatar_url && { avatarUrl: dto.author.avatar_url }),
      },
    }),
    score: dto.score,
    ...(dto.upvotes !== undefined && dto.downvotes !== undefined && { upvotes: dto.upvotes, downvotes: dto.downvotes }),
    repliesCount: dto.replies_count,
    createdAt: dto.created_at,
    ...(dto.edited_at && { editedAt: dto.edited_at }),
    ...(dto.me && { mine: { vote: dto.me.vote, isAuthor: dto.me.is_author, canEdit: dto.me.can_edit } }),
  }
}

export async function getComments(placeId: string, sort: CommentSort): Promise<{ items: PlaceComment[]; total: number }> {
  const page = await request<{ items: CommentDto[]; total: number }>(`/places/${placeId}/comments?sort=${sort}`)
  return { items: page.items.map(toComment), total: page.total }
}

export function addComment(placeId: string, body: string, parentId?: string): Promise<PlaceComment> {
  return act(async () => toComment(await request<CommentDto>(`/places/${placeId}/comments`, json('POST', { body, parent_id: parentId ?? null }))))
}

/** The server answers 204 with no body: the list is fetched again after an edit. */
export function editComment(id: string, body: string): Promise<void> {
  return act(() => request<void>(`/comments/${id}`, json('PATCH', { body })))
}

export function deleteComment(id: string): Promise<void> {
  return act(() => request<void>(`/comments/${id}`, json('DELETE')))
}

export function voteComment(id: string, value: -1 | 0 | 1): Promise<CommentVoteResult> {
  return act(() => request<CommentVoteResult>(`/comments/${id}/vote`, json('PUT', { value })))
}

// ── Friends ──

const toFriend = (dto: FriendDto): Friend => ({
  id: dto.user_id,
  name: dto.display_name,
  ...(dto.avatar_url && { avatarUrl: dto.avatar_url }),
  level: dto.level,
  xp: dto.xp,
  placesVisited: dto.places_visited,
  ...(dto.since && { since: dto.since }),
})

export async function getFriends(): Promise<Friend[]> {
  return act(async () => (await request<{ items: FriendDto[] }>('/me/friends')).items.map(toFriend))
}

export async function getFriendRequests(): Promise<FriendRequests> {
  return act(async () => {
    const dto = await request<{ incoming: FriendDto[]; outgoing: FriendDto[] }>('/me/friends/requests')
    return { incoming: dto.incoming.map(toFriend), outgoing: dto.outgoing.map(toFriend) }
  })
}

export function getFriendCode(): Promise<FriendCode> {
  return act(async () => {
    const dto = await request<{ code: string; share_url: string }>('/me/friend-code')
    return { code: dto.code, shareUrl: dto.share_url }
  })
}

export function regenerateFriendCode(): Promise<FriendCode> {
  return act(async () => {
    const dto = await request<{ code: string; share_url: string }>('/me/friend-code/regenerate', json('POST'))
    return { code: dto.code, shareUrl: dto.share_url }
  })
}

/** accepted: they had already asked you, you are friends now; pending: they have to say yes. */
export function sendFriendRequest(code: string): Promise<{ status: 'accepted' | 'pending'; friend: Friend }> {
  return act(async () => {
    const dto = await request<{ status: 'accepted' | 'pending'; friend: FriendDto }>('/me/friends/requests', json('POST', { code }))
    return { status: dto.status, friend: toFriend(dto.friend) }
  })
}

export function acceptFriend(userId: string): Promise<void> {
  return act(() => request<void>(`/me/friends/requests/${userId}/accept`, json('POST')))
}

export function declineFriend(userId: string): Promise<void> {
  return act(() => request<void>(`/me/friends/requests/${userId}/decline`, json('POST')))
}

export function withdrawFriendRequest(userId: string): Promise<void> {
  return act(() => request<void>(`/me/friends/requests/${userId}`, json('DELETE')))
}

export function removeFriend(userId: string): Promise<void> {
  return act(() => request<void>(`/me/friends/${userId}`, json('DELETE')))
}

export async function getFriendPassport(userId: string): Promise<FriendPassport> {
  const dto = await request<FriendPassportDto>(`/friends/${userId}/passport`)
  return {
    id: dto.user_id,
    name: dto.display_name,
    ...(dto.avatar_url && { avatarUrl: dto.avatar_url }),
    xp: dto.xp,
    level: dto.level.current,
    placesVisited: Number(dto.stats.places_visited ?? 0),
    stampPlaceIds: dto.stamps.filter((stamp) => stamp.type === 'place').map((stamp) => stamp.id),
  }
}

// ── Profile photo ──

export function uploadAvatar(file: File): Promise<void> {
  const body = new FormData()
  body.append('file', file)
  return act(async () => {
    await request('/me/avatar', { method: 'POST', body })
  })
}

export function deleteAvatar(): Promise<void> {
  return act(() => request<void>('/me/avatar', json('DELETE')))
}

/** The new photo while a moderator looks at it: only its owner may load it (with the token). */
export function getPendingAvatarUrl(): Promise<string> {
  return requestBlobUrl('/me/avatar/pending')
}
