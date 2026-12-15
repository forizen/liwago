// TanStack hooks for the business cabinet. Every key starts with 'business' so one invalidation refreshes the cabinet.
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLanguage } from '../i18n/useLanguage'
import type { BusinessRole, ContactsUpdate, DiscountTier } from '../types'
import { ApiError } from './http/client'
import { businessApi } from './index'

export const businessKeys = {
  all: ['business'] as const,
  mine: ['business', 'mine'] as const,
  profile: (id: string) => ['business', id, 'profile'] as const,
  stats: (id: string, days: number) => ['business', id, 'stats', days] as const,
  coupons: (id: string) => ['business', id, 'coupons'] as const,
  events: (id: string) => ['business', id, 'events'] as const,
  members: (id: string) => ['business', id, 'members'] as const,
  content: (id: string) => ['business', id, 'content'] as const,
}

/** The error code from the backend, for picking a message; 'other' for network trouble. */
export function errorCode(error: unknown): string {
  return error instanceof ApiError && error.status < 500 ? error.code : 'other'
}

/** Businesses the signed-in person works at. Anonymous players get 403: treated as "none". */
export function useMyBusinesses() {
  const { lang } = useLanguage()
  return useQuery({
    queryKey: [...businessKeys.mine, lang],
    queryFn: businessApi.getMyBusinesses,
    retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
    staleTime: 5 * 60_000,
  })
}

export function useBusiness(id: string) {
  const { lang } = useLanguage()
  return useQuery({ queryKey: [...businessKeys.profile(id), lang], queryFn: () => businessApi.getBusiness(id) })
}

export function useBusinessStats(id: string, days: number, enabled = true) {
  return useQuery({ queryKey: businessKeys.stats(id, days), queryFn: () => businessApi.getBusinessStats(id, days), enabled, placeholderData: (previous) => previous })
}

export function useBusinessCoupons(id: string) {
  return useQuery({ queryKey: businessKeys.coupons(id), queryFn: () => businessApi.getBusinessCoupons(id) })
}

export function useBusinessEvents(id: string) {
  return useInfiniteQuery({
    queryKey: businessKeys.events(id),
    queryFn: ({ pageParam }) => businessApi.getBusinessEvents(id, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextBefore,
  })
}

export function useBusinessMembers(id: string, enabled = true) {
  return useQuery({ queryKey: businessKeys.members(id), queryFn: () => businessApi.getBusinessMembers(id), enabled })
}

export function useBusinessContent(id: string, enabled = true) {
  return useQuery({ queryKey: businessKeys.content(id), queryFn: () => businessApi.getBusinessContent(id), enabled })
}

function useBusinessMutation<A, R>(id: string, fn: (args: A) => Promise<R>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => client.invalidateQueries({ queryKey: [...businessKeys.all, id] }),
  })
}

export const useUpdateContacts = (id: string) => useBusinessMutation(id, (update: ContactsUpdate) => businessApi.updateContacts(id, update))

export const useSaveTiers = (id: string, levelOf: (minXp: number) => number) =>
  useBusinessMutation(id, (tiers: DiscountTier[]) => businessApi.saveDiscountTiers(id, tiers, levelOf))

export const useCreateInvite = (id: string) => useMutation({ mutationFn: (role: BusinessRole) => businessApi.createInvite(id, role) })

export const useChangeRole = (id: string) =>
  useBusinessMutation(id, ({ userId, role }: { userId: string; role: BusinessRole }) => businessApi.changeMemberRole(id, userId, role))

export const useRemoveMember = (id: string) => useBusinessMutation(id, (userId: string) => businessApi.removeMember(id, userId))

export const useSubmitDescription = (id: string) => useBusinessMutation(id, (text: { en?: string; ar?: string }) => businessApi.submitDescription(id, text))

export const useSubmitPhoto = (id: string) => useBusinessMutation(id, (file: File) => businessApi.submitPhoto(id, file))

export const useWithdrawSubmission = (id: string) => useBusinessMutation(id, (contentId: string) => businessApi.withdrawSubmission(id, contentId))

export function useJoinBusiness() {
  const client = useQueryClient()
  return useMutation({ mutationFn: businessApi.joinBusiness, onSuccess: () => client.invalidateQueries({ queryKey: businessKeys.mine }) })
}

/** Leaving a business is removing yourself; afterwards the list of my businesses changes. */
export function useLeaveBusiness(id: string) {
  const client = useQueryClient()
  return useMutation({ mutationFn: (userId: string) => businessApi.removeMember(id, userId), onSuccess: () => client.invalidateQueries({ queryKey: businessKeys.all }) })
}

export function useApplyDiscount(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ token, billAed }: { token: string; billAed?: number }) => businessApi.applyDiscount(id, token, billAed),
    onSuccess: () => client.invalidateQueries({ queryKey: [...businessKeys.all, id] }),
  })
}
