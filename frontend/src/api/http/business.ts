// Business cabinet on the real backend: /api/v1/business/... (backend/FRONTEND.md, "Бизнес-кабинет").
import { getContentLanguage } from '../../i18n'
import type {
  AppliedDiscount,
  BusinessContent,
  BusinessCoupon,
  BusinessEventsPage,
  BusinessInvite,
  BusinessMember,
  BusinessProfile,
  BusinessRole,
  BusinessStats,
  ContactsUpdate,
  ContentSubmission,
  DiscountTier,
  MyBusiness,
  MyBusinesses,
  PartnerColor,
} from '../../types'
import { request, requestBlobUrl } from './client'

type L10n = { en: string | null; ar?: string | null }
const pick = (value: L10n) => (getContentLanguage() === 'ar' && value.ar) || value.en || value.ar || ''
const orUndefined = <T,>(value: T | null) => value ?? undefined

interface MineItemDto { business_id: string; place_id: string; slug: string; name: L10n; category: string; status: string; role: BusinessRole }
interface TierDto { min_xp: number; percent: number }
interface BusinessDto {
  business_id: string; slug: string; name: L10n; description: L10n; cover_image_url: string | null; category: string
  status: string; role: BusinessRole; trn: string | null; receipt_names: string[]; phone: string | null
  whatsapp: string | null; opening_hours: Record<string, string> | null; label_color?: PartnerColor | null; discount_tiers: TierDto[]
}
interface SummaryDto { receipts: number; customers: number; returning_customers: number; revenue_aed: number | null; avg_check_aed: number | null; coupons_redeemed: number }
interface DiscountsDto { count: number; customers: number; avg_percent: number | null; with_bill: number; discount_total_aed: number | null }
interface StatsDto {
  from: string; to: string; summary: SummaryDto; discounts: DiscountsDto
  daily: { day: string; receipts: number | null; revenue_aed: number | null }[]
  discovery_sources: BusinessStats['sources']
  top_items: { item: string; quantity: number }[]
  delta_pct?: { receipts: number | null; customers: number | null; revenue_aed: number | null; discounts: number | null }
}
interface CouponDto { reward_id: string; title: string; total_supply: number | null; issued: number; redeemed: number; redeemable_from: string | null; redeemable_until: string | null; status: string }
interface MemberDto { user_id: string; display_name: string; role: BusinessRole; joined_at: string; is_me: boolean }
interface ContentDto {
  id: string; kind: ContentSubmission['kind']; status: ContentSubmission['status']; description_en: string | null
  description_ar: string | null; has_image: boolean; reject_reason: string | null; created_at: string
}

const toMine = (dto: MineItemDto): MyBusiness => ({
  id: dto.business_id, placeId: dto.place_id, slug: dto.slug, name: pick(dto.name), category: dto.category, status: dto.status, role: dto.role,
})

const toTiers = (tiers: TierDto[]): DiscountTier[] => tiers.map(({ min_xp, percent }) => ({ minXp: min_xp, percent }))

const toProfile = (dto: BusinessDto): BusinessProfile => ({
  id: dto.business_id,
  slug: dto.slug,
  name: pick(dto.name),
  description: pick(dto.description) || undefined,
  coverImageUrl: orUndefined(dto.cover_image_url),
  category: dto.category,
  status: dto.status,
  role: dto.role,
  trn: orUndefined(dto.trn),
  receiptNames: dto.receipt_names,
  phone: orUndefined(dto.phone),
  whatsapp: orUndefined(dto.whatsapp),
  openingHours: dto.opening_hours ?? {},
  labelColor: orUndefined(dto.label_color ?? null),
  discountTiers: toTiers(dto.discount_tiers),
})

const toContent = (dto: ContentDto): ContentSubmission => ({
  id: dto.id,
  kind: dto.kind,
  status: dto.status,
  descriptionEn: orUndefined(dto.description_en),
  descriptionAr: orUndefined(dto.description_ar),
  hasImage: dto.has_image,
  rejectReason: orUndefined(dto.reject_reason),
  createdAt: dto.created_at,
})

const base = (id: string) => `/business/${encodeURIComponent(id)}`

export async function getMyBusinesses(): Promise<MyBusinesses> {
  const dto = await request<{ items: MineItemDto[]; level_thresholds: number[] }>('/business/mine')
  return { items: dto.items.map(toMine), levelThresholds: dto.level_thresholds }
}

export async function joinBusiness(code: string): Promise<MyBusiness> {
  return toMine(await request<MineItemDto>('/business/join', { method: 'POST', body: JSON.stringify({ code: code.trim() }) }))
}

export async function getBusiness(id: string): Promise<BusinessProfile> {
  return toProfile(await request<BusinessDto>(base(id)))
}

export async function updateContacts(id: string, update: ContactsUpdate): Promise<BusinessProfile> {
  const body = { phone: update.phone, whatsapp: update.whatsapp, opening_hours: update.openingHours, label_color: update.labelColor } // undefined is dropped by JSON.stringify
  return toProfile(await request<BusinessDto>(base(id), { method: 'PATCH', body: JSON.stringify(body) }))
}

/** Replaces the whole list. title_en is what the tourist app shows next to the business. */
export async function saveDiscountTiers(id: string, tiers: DiscountTier[], levelOf: (minXp: number) => number): Promise<DiscountTier[]> {
  const body = { tiers: tiers.map(({ minXp, percent }) => ({ min_xp: minXp, percent, title_en: `${percent}% from Level ${levelOf(minXp)}` })) }
  const dto = await request<{ discount_tiers: TierDto[] }>(`${base(id)}/discount-tiers`, { method: 'PUT', body: JSON.stringify(body) })
  return toTiers(dto.discount_tiers)
}

export async function getBusinessStats(id: string, days: number): Promise<BusinessStats> {
  const to = new Date()
  const from = new Date(to.getTime() - (days - 1) * 86_400_000)
  const iso = (date: Date) => date.toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' })
  const dto = await request<StatsDto>(`${base(id)}/stats?from=${iso(from)}&to=${iso(to)}&compare=true`)
  const summary = (s: SummaryDto) => ({
    receipts: s.receipts, customers: s.customers, returningCustomers: s.returning_customers,
    revenueAed: s.revenue_aed, avgCheckAed: s.avg_check_aed, couponsRedeemed: s.coupons_redeemed,
  })
  return {
    from: dto.from,
    to: dto.to,
    summary: summary(dto.summary),
    discounts: {
      count: dto.discounts.count, customers: dto.discounts.customers, avgPercent: dto.discounts.avg_percent,
      withBill: dto.discounts.with_bill, totalAed: dto.discounts.discount_total_aed,
    },
    daily: dto.daily.map((d) => ({ day: d.day, receipts: d.receipts, revenueAed: d.revenue_aed })),
    sources: dto.discovery_sources,
    topItems: dto.top_items.map(({ item, quantity }) => ({ item, quantity })),
    delta: dto.delta_pct && {
      receipts: dto.delta_pct.receipts, customers: dto.delta_pct.customers,
      revenueAed: dto.delta_pct.revenue_aed, discounts: dto.delta_pct.discounts,
    },
  }
}

export async function getBusinessCoupons(id: string): Promise<BusinessCoupon[]> {
  const dto = await request<{ items: CouponDto[] }>(`${base(id)}/coupons`)
  return dto.items.map((c) => ({
    id: c.reward_id, title: c.title, totalSupply: c.total_supply, issued: c.issued, redeemed: c.redeemed,
    redeemableFrom: orUndefined(c.redeemable_from), redeemableUntil: orUndefined(c.redeemable_until), status: c.status,
  }))
}

export async function getBusinessEvents(id: string, before?: string): Promise<BusinessEventsPage> {
  const query = new URLSearchParams({ limit: '20' })
  if (before) query.set('before', before)
  const dto = await request<{ items: (Omit<BusinessEventsPage['items'][number], 'actor'> & { actor: string | null })[]; next_before: string | null }>(
    `${base(id)}/events?${query}`,
  )
  return { items: dto.items.map((e) => ({ ...e, actor: orUndefined(e.actor) })), nextBefore: orUndefined(dto.next_before) }
}

export async function getBusinessMembers(id: string): Promise<BusinessMember[]> {
  const dto = await request<{ items: MemberDto[] }>(`${base(id)}/members`)
  return dto.items.map((m) => ({ userId: m.user_id, name: m.display_name, role: m.role, joinedAt: m.joined_at, isMe: m.is_me }))
}

export async function createInvite(id: string, role: BusinessRole): Promise<BusinessInvite> {
  const dto = await request<{ code: string; role: BusinessRole; expires_at: string }>(`${base(id)}/invites`, { method: 'POST', body: JSON.stringify({ role }) })
  return { code: dto.code, role: dto.role, expiresAt: dto.expires_at }
}

export async function changeMemberRole(id: string, userId: string, role: BusinessRole): Promise<void> {
  await request(`${base(id)}/members/${encodeURIComponent(userId)}`, { method: 'PATCH', body: JSON.stringify({ role }) })
}

export async function removeMember(id: string, userId: string): Promise<void> {
  await request(`${base(id)}/members/${encodeURIComponent(userId)}`, { method: 'DELETE' })
}

export async function getBusinessContent(id: string): Promise<BusinessContent> {
  const dto = await request<{ current: { cover_image_url?: string | null; description_en?: string | null; description_ar?: string | null }; items: ContentDto[] }>(`${base(id)}/content`)
  return {
    current: {
      coverImageUrl: dto.current.cover_image_url ?? undefined,
      descriptionEn: dto.current.description_en ?? undefined,
      descriptionAr: dto.current.description_ar ?? undefined,
    },
    items: dto.items.map(toContent),
  }
}

export async function submitDescription(id: string, text: { en?: string; ar?: string }): Promise<void> {
  const body = { ...(text.en && { description_en: text.en }), ...(text.ar && { description_ar: text.ar }) }
  await request(`${base(id)}/content/description`, { method: 'POST', body: JSON.stringify(body) })
}

export async function submitPhoto(id: string, file: File): Promise<void> {
  const form = new FormData()
  form.append('file', file)
  await request(`${base(id)}/content/photo`, { method: 'POST', body: form })
}

export function getSubmissionImage(id: string, contentId: string): Promise<string> {
  return requestBlobUrl(`${base(id)}/content/${encodeURIComponent(contentId)}/image`)
}

export async function withdrawSubmission(id: string, contentId: string): Promise<void> {
  await request(`${base(id)}/content/${encodeURIComponent(contentId)}`, { method: 'DELETE' })
}

export async function applyDiscount(id: string, cardToken: string, billAed?: number): Promise<AppliedDiscount> {
  const dto = await request<{ percent: number; bill_aed: number | null; discount_aed: number | null }>(`${base(id)}/discounts`, {
    method: 'POST',
    body: JSON.stringify({ card_token: cardToken, ...(billAed && { bill_aed: billAed }) }),
  })
  return { percent: dto.percent, billAed: dto.bill_aed, discountAed: dto.discount_aed }
}
