import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { toast } from 'sonner'
import i18n from '../i18n'
import type { CommentSort, PlaceComment, SocialProblem } from '../types'
import { queryKeys } from './hooks'
import { SocialError, socialApi } from './index'
import { tally } from '../lib/commentVotes'

export const socialKeys = {
  comments: (placeId: string) => ['comments', placeId] as const,
  commentList: (placeId: string, sort: CommentSort) => ['comments', placeId, sort] as const,
  friends: ['friends'] as const,
  friendList: ['friends', 'list'] as const,
  friendRequests: ['friends', 'requests'] as const,
  friendCode: ['friends', 'code'] as const,
  friendPassport: (id: string) => ['friends', 'passport', id] as const,
  pendingAvatar: ['me', 'avatar', 'pending'] as const,
}

/** What went wrong, in words: the backend's refusal, or "something went wrong" for anything else. */
export function problemOf(error: unknown): SocialProblem {
  return error instanceof SocialError ? error.problem : 'other'
}

export function problemText(error: unknown): string {
  return i18n.t(`social.problem.${problemOf(error)}`)
}

const toastProblem = (error: unknown) => toast.error(problemText(error))

// ── Comments ──

export function useComments(placeId: string, sort: CommentSort) {
  return useQuery({ queryKey: socialKeys.commentList(placeId, sort), queryFn: () => socialApi.getComments(placeId, sort) })
}

function useCommentsChanged(placeId: string) {
  const queryClient = useQueryClient()
  return () => Promise.all([
    queryClient.invalidateQueries({ queryKey: socialKeys.comments(placeId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.place(placeId) }), // comments_count
  ])
}

export function useAddComment(placeId: string) {
  const changed = useCommentsChanged(placeId)
  return useMutation({
    mutationFn: ({ body, parentId }: { body: string; parentId?: string }) => socialApi.addComment(placeId, body, parentId),
    onSuccess: changed,
  })
}

export function useEditComment(placeId: string) {
  const changed = useCommentsChanged(placeId)
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) => socialApi.editComment(id, body),
    onSuccess: changed,
  })
}

export function useDeleteComment(placeId: string) {
  const changed = useCommentsChanged(placeId)
  return useMutation({ mutationFn: socialApi.deleteComment, onSuccess: changed, onError: toastProblem })
}

/** A vote shows at once; the server's count replaces it when it answers, and an error puts it back. */
export function useVoteComment(placeId: string) {
  const queryClient = useQueryClient()
  const patch = (id: string, change: (comment: PlaceComment) => PlaceComment) =>
    queryClient.setQueriesData<{ items: PlaceComment[]; total: number }>({ queryKey: socialKeys.comments(placeId) }, (page) =>
      page && { ...page, items: page.items.map((comment) => (comment.id === id ? change(comment) : comment)) })
  return useMutation({
    mutationFn: ({ id, value }: { id: string; value: -1 | 0 | 1 }) => socialApi.voteComment(id, value),
    onMutate: ({ id, value }) => patch(id, (comment) => ({
      ...comment,
      ...tally(comment, value),
      mine: { isAuthor: false, canEdit: false, ...comment.mine, vote: value },
    })),
    onSuccess: (result, { id }) => patch(id, (comment) => ({
      ...comment,
      score: result.score,
      ...(result.upvotes !== undefined && result.downvotes !== undefined && { upvotes: result.upvotes, downvotes: result.downvotes }),
      ...(comment.mine && { mine: { ...comment.mine, vote: result.vote } }),
    })),
    onError: (error) => {
      toastProblem(error)
      return queryClient.invalidateQueries({ queryKey: socialKeys.comments(placeId) })
    },
  })
}

// ── Friends ──

export function useFriends(enabled: boolean) {
  return useQuery({ queryKey: socialKeys.friendList, queryFn: socialApi.getFriends, enabled })
}

export function useFriendRequests(enabled: boolean) {
  return useQuery({ queryKey: socialKeys.friendRequests, queryFn: socialApi.getFriendRequests, enabled, refetchInterval: 30_000 })
}

export function useFriendCode(enabled: boolean) {
  return useQuery({ queryKey: socialKeys.friendCode, queryFn: socialApi.getFriendCode, enabled, staleTime: Infinity })
}

export function useFriendPassport(id: string) {
  return useQuery({ queryKey: socialKeys.friendPassport(id), queryFn: () => socialApi.getFriendPassport(id), retry: false })
}

function useFriendsChanged() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: socialKeys.friends })
}

export function useRegenerateFriendCode() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: socialApi.regenerateFriendCode,
    onSuccess: (code) => queryClient.setQueryData(socialKeys.friendCode, code),
    onError: toastProblem,
  })
}

export function useSendFriendRequest() {
  return useMutation({ mutationFn: socialApi.sendFriendRequest, onSuccess: useFriendsChanged() })
}

export function useAnswerFriend() {
  return useMutation({
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) => (accept ? socialApi.acceptFriend(id) : socialApi.declineFriend(id)),
    onSuccess: useFriendsChanged(),
    onError: toastProblem,
  })
}

export function useWithdrawFriendRequest() {
  return useMutation({ mutationFn: socialApi.withdrawFriendRequest, onSuccess: useFriendsChanged(), onError: toastProblem })
}

export function useRemoveFriend() {
  return useMutation({ mutationFn: socialApi.removeFriend, onSuccess: useFriendsChanged(), onError: toastProblem })
}

// ── Profile photo ──

function useMeChanged() {
  const queryClient = useQueryClient()
  return () => Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.me }),
    queryClient.invalidateQueries({ queryKey: socialKeys.pendingAvatar }),
  ])
}

export function useUploadAvatar() {
  return useMutation({ mutationFn: socialApi.uploadAvatar, onSuccess: useMeChanged(), onError: toastProblem })
}

export function useDeleteAvatar() {
  return useMutation({ mutationFn: socialApi.deleteAvatar, onSuccess: useMeChanged(), onError: toastProblem })
}

/** The photo waiting for a moderator, which only its owner sees: loaded with the token into a blob URL. */
export function usePendingAvatar(enabled: boolean): string | undefined {
  const { data } = useQuery({ queryKey: socialKeys.pendingAvatar, queryFn: socialApi.getPendingAvatarUrl, enabled, staleTime: Infinity, gcTime: 0 })
  useEffect(() => () => {
    if (data?.startsWith('blob:')) URL.revokeObjectURL(data)
  }, [data])
  return enabled && data ? data : undefined
}
