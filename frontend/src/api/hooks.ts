import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import i18n from '../i18n'
import { useLanguage } from '../i18n/useLanguage'
import { useMemo } from 'react'
import { denseRanks, SEASON_TOP_SIZE } from '../lib/ranking'
import type { CheckinPosition, PlaceCategory } from '../types'
import { api } from './index'

export const queryKeys = {
  places: ['places'] as const,
  placeList: (category?: PlaceCategory) => ['places', 'list', category ?? null] as const,
  place: (id: string) => ['places', 'detail', id] as const,
  me: ['me'] as const,
  stamps: ['stamps'] as const,
  challenges: ['challenges'] as const,
  rewards: ['rewards'] as const,
  routes: ['routes'] as const,
  route: (id: string) => ['routes', 'detail', id] as const,
  top: ['top'] as const,
  topList: (category?: PlaceCategory) => ['top', category ?? null] as const,
  receipts: ['receipts'] as const,
  notifications: ['notifications'] as const,
  season: ['season'] as const,
  card: ['card'] as const,
  unreadCount: ['notifications', 'unread'] as const,
  xpEvents: ['me', 'xp-events'] as const,
  discounts: ['me', 'discounts'] as const,
}

function useLocalizedQuery<T>(queryKey: readonly unknown[], queryFn: () => Promise<T>) {
  const { lang } = useLanguage()
  return useQuery({ queryKey: [...queryKey, lang], queryFn })
}

export function usePlaces(filter?: { category?: PlaceCategory }) {
  return useLocalizedQuery(queryKeys.placeList(filter?.category), () => api.getPlaces(filter))
}

export function usePlace(id: string) {
  return useLocalizedQuery(queryKeys.place(id), () => api.getPlace(id))
}

export function useMe() {
  return useLocalizedQuery(queryKeys.me, api.getMe)
}

export function useStamps() {
  return useLocalizedQuery(queryKeys.stamps, api.getStamps)
}

export function useChallenges() {
  return useLocalizedQuery(queryKeys.challenges, api.getChallenges)
}

export function useRewards() {
  return useLocalizedQuery(queryKeys.rewards, api.getRewards)
}

/** The latest XP the user got (newest first). */
export function useXpEvents() {
  return useQuery({ queryKey: queryKeys.xpEvents, queryFn: api.getXpEvents })
}

/** Partner discounts that open with XP, reached or not. */
export function useMyDiscounts() {
  return useQuery({ queryKey: queryKeys.discounts, queryFn: api.getMyDiscounts })
}

export function useRoutes() {
  return useLocalizedQuery(queryKeys.routes, api.getRoutes)
}

export function useRoute(id: string) {
  return useLocalizedQuery(queryKeys.route(id), () => api.getRoute(id))
}

export function useTop(filter?: { category?: PlaceCategory }) {
  return useLocalizedQuery(queryKeys.topList(filter?.category), () => api.getTop(filter))
}

export function useReceipts() {
  return useLocalizedQuery(queryKeys.receipts, api.getReceipts)
}

export function useVotePlace() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: api.votePlace,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.top }),
    onError: () => toast.error(i18n.t('top.starError')),
  })
}

export function useUnvotePlace() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: api.unvotePlace,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.top }),
    onError: () => toast.error(i18n.t('top.starError')),
  })
}

/** Everything that changes when the user earns XP or a stamp. */
export function invalidateProgress(queryClient: QueryClient) {
  return Promise.all([
    queryKeys.receipts,
    queryKeys.me,
    queryKeys.stamps,
    queryKeys.challenges,
    // Place and ranking results include XP-dependent lock status and "visited".
    queryKeys.places,
    queryKeys.top,
  ].map((queryKey) => queryClient.invalidateQueries({ queryKey })))
}

export function useSubmitReceipt() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: api.submitReceipt,
    onSuccess: () => invalidateProgress(queryClient),
  })
}

export function useCheckIn() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ placeId, position }: { placeId: string; position: CheckinPosition }) => api.checkIn(placeId, position),
    onSuccess: (result) => (result.status === 'accepted' ? invalidateProgress(queryClient) : undefined),
  })
}

export function useNotifications() {
  const { lang } = useLanguage()
  return useInfiniteQuery({
    queryKey: [...queryKeys.notifications, 'list', lang],
    queryFn: ({ pageParam }) => api.getNotifications(pageParam ?? undefined),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextBefore,
  })
}

/**
 * Badge on the bell, and the app's pulse: a cheap request, polled every 15 s while the app is open
 * (paused in the background, refetched on return). When a new notification arrives, the notification list
 * and the friend lists reload at once, so a friend request or an acceptance shows up without waiting.
 */
export function useUnreadCount() {
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: queryKeys.unreadCount,
    queryFn: async () => {
      const before = queryClient.getQueryData<number>(queryKeys.unreadCount)
      const unread = await api.getUnreadCount()
      if (before !== undefined && unread > before) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.notifications })
        void queryClient.invalidateQueries({ queryKey: ['friends'] }) // socialKeys.friends
      }
      return unread
    },
    refetchInterval: 15_000,
  })
}

export function useMarkNotificationsRead() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: api.markNotificationsRead,
    onSuccess: (unread) => {
      queryClient.setQueryData(queryKeys.unreadCount, unread)
      return queryClient.invalidateQueries({ queryKey: queryKeys.notifications })
    },
  })
}

/** Star or unstar a route; the list and the detail both carry the count. */
export function useToggleRouteStar() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, starred }: { id: string; starred: boolean }) => (starred ? api.unstarRoute(id) : api.starRoute(id)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.routes }),
    onError: () => toast.error(i18n.t('top.starError')),
  })
}

export function useSeason() {
  return useQuery({ queryKey: queryKeys.season, queryFn: api.getSeason, staleTime: 10 * 60_000 })
}

/**
 * Season-top rank of businesses that made the top: placeId → rank. Ranks come from the whole
 * ranking (all places), so "№2" here is the same "2" as on the Top screen.
 * TODO(backend): a season_rank field in /places would save this extra request.
 */
export function useSeasonTopBusinesses(): Map<string, number> {
  const { data: entries } = useTop()
  return useMemo(() => {
    const result = new Map<string, number>()
    if (!entries) return result
    const ranks = denseRanks(entries.map((entry) => entry.votes))
    entries.forEach((entry, index) => {
      const rank = ranks[index]
      if (rank !== null && rank <= SEASON_TOP_SIZE && entry.place.category === 'business') result.set(entry.place.id, rank)
    })
    return result
  }, [entries])
}

export function useUpdateMyName() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: api.updateMyName,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.me }),
  })
}

export function useClaimReward() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: api.claimReward,
    onSuccess: () => Promise.all([queryKeys.rewards, queryKeys.card].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  })
}

/** The personal QR. Refetched a little before it expires so the code on screen is always fresh. */
export function useMyCard() {
  const { lang } = useLanguage()
  return useQuery({
    queryKey: [...queryKeys.card, lang],
    queryFn: api.getMyCard,
    refetchInterval: (query) => {
      const card = query.state.data
      if (!card) return false
      const skew = Date.now() - new Date(card.serverTime).getTime()
      const left = new Date(card.expiresAt).getTime() - (Date.now() - skew)
      return Math.max(5_000, left - 20_000)
    },
    refetchIntervalInBackground: false,
  })
}

export function useAnnouncements() {
  return useLocalizedQuery(['announcements'], api.getAnnouncements)
}
