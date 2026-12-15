// Business cabinet without a backend: one café owned by the demo player, changes kept in memory.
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
  DiscountTier,
  MyBusiness,
  MyBusinesses,
} from '../../types'

const delay = <T,>(value: T, ms = 250) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms))
const day = 86_400_000

let profile: BusinessProfile = {
  id: 'b-oasis',
  slug: 'oasis-date-cafe',
  name: 'Oasis Date Cafe',
  description: 'Local coffee, dates and luqaimat.',
  category: 'cafe',
  status: 'active',
  role: 'owner',
  trn: '100123456700003',
  receiptNames: ['Oasis Date Cafe', 'Oasis Date Café LLC'],
  phone: '+971500000001',
  whatsapp: '+971500000001',
  openingHours: { mon: '08:00–22:00', fri: '14:00–23:00' },
  discountTiers: [{ minXp: 1500, percent: 5 }, { minXp: 8000, percent: 10 }],
}
let members: BusinessMember[] = [
  { userId: 'me', name: 'Alice', role: 'owner', joinedAt: new Date(Date.now() - 40 * day).toISOString(), isMe: true },
  { userId: 'sara', name: 'Sara', role: 'cashier', joinedAt: new Date(Date.now() - 12 * day).toISOString(), isMe: false },
]
const content: BusinessContent = { current: { descriptionEn: profile.description }, items: [] }

const mine = (): MyBusiness => ({ id: profile.id, placeId: 'oasis-date-cafe', slug: profile.slug, name: profile.name, category: profile.category, status: profile.status, role: profile.role })

export const getMyBusinesses = (): Promise<MyBusinesses> =>
  delay({ items: [mine()], levelThresholds: [0, 1500, 4000, 8000, 15000, 25000, 40000, 60000, 100000, 150000] })

export const joinBusiness = (): Promise<MyBusiness> => delay(mine())

export const getBusiness = (): Promise<BusinessProfile> => delay(profile)

export function updateContacts(_: string, update: ContactsUpdate): Promise<BusinessProfile> {
  profile = {
    ...profile,
    phone: update.phone ?? undefined,
    whatsapp: update.whatsapp ?? undefined,
    openingHours: update.openingHours ?? {},
    ...(update.labelColor !== undefined && { labelColor: update.labelColor ?? undefined }),
  }
  return delay(profile)
}

export function saveDiscountTiers(_: string, tiers: DiscountTier[]): Promise<DiscountTier[]> {
  profile = { ...profile, discountTiers: [...tiers].sort((a, b) => a.minXp - b.minXp) }
  return delay(profile.discountTiers)
}

export function getBusinessStats(_: string, days: number): Promise<BusinessStats> {
  const today = Date.now()
  const daily = Array.from({ length: days }, (_, i) => {
    const receipts = 2 + ((i * 7) % 5)
    return { day: new Date(today - (days - 1 - i) * day).toISOString().slice(0, 10), receipts: i % 6 === 2 ? null : receipts, revenueAed: i % 6 === 2 ? null : receipts * 48 }
  })
  const receipts = daily.reduce((sum, d) => sum + (d.receipts ?? 1), 0)
  return delay({
    from: daily[0].day,
    to: daily[daily.length - 1].day,
    summary: { receipts, customers: Math.round(receipts * 0.7), returningCustomers: Math.round(receipts * 0.2), revenueAed: receipts * 48, avgCheckAed: 48, couponsRedeemed: 3 },
    discounts: { count: Math.round(receipts * 0.4), customers: Math.round(receipts * 0.3), avgPercent: 7, withBill: Math.round(receipts * 0.3), totalAed: receipts * 1.4 },
    daily,
    sources: [
      { source: 'app_map', receipts: Math.round(receipts * 0.34) },
      { source: 'app_route', receipts: Math.round(receipts * 0.22) },
      { source: 'walk_in', receipts: Math.round(receipts * 0.14) },
      { source: 'app_ranking', receipts: Math.round(receipts * 0.1) },
      { source: 'not_answered', receipts: Math.round(receipts * 0.12) },
      { source: 'other', receipts: Math.round(receipts * 0.08) },
    ],
    topItems: [{ item: 'date cake', quantity: 32 }, { item: 'saffron latte', quantity: 27 }, { item: 'luqaimat', quantity: 19 }, { item: 'other', quantity: 6 }],
    delta: { receipts: 8.5, customers: 5, revenueAed: 11.2, discounts: -4 },
  })
}

export const getBusinessCoupons = (): Promise<BusinessCoupon[]> =>
  delay([{ id: 'c1', title: 'Return Coupon: free coffee at Oasis Date Cafe', totalSupply: 500, issued: 41, redeemed: 12, redeemableFrom: '2027-01-04T00:00:00Z', redeemableUntil: '2027-05-01T00:00:00Z', status: 'active' }])

export const getBusinessEvents = (): Promise<BusinessEventsPage> =>
  delay({
    items: [
      { id: 'e1', kind: 'discount_applied', at: new Date(Date.now() - 3_600_000).toISOString(), actor: 'Sara', data: { percent: 5, bill_aed: 64, discount_aed: 3.2 } },
      { id: 'e2', kind: 'coupon_redeemed', at: new Date(Date.now() - 5 * 3_600_000).toISOString(), actor: 'Sara', data: { reward_title: 'Free coffee' } },
      { id: 'e3', kind: 'tiers_updated', at: new Date(Date.now() - 2 * day).toISOString(), actor: 'Alice', data: {} },
    ],
  })

export const getBusinessMembers = (): Promise<BusinessMember[]> => delay(members)

export const createInvite = (_: string, role: BusinessRole): Promise<BusinessInvite> =>
  delay({ code: 'LIWA-7K2Q-9MXD', role, expiresAt: new Date(Date.now() + 7 * day).toISOString() })

export function changeMemberRole(_: string, userId: string, role: BusinessRole): Promise<void> {
  members = members.map((m) => (m.userId === userId ? { ...m, role } : m))
  return delay(undefined)
}

export function removeMember(_: string, userId: string): Promise<void> {
  members = members.filter((m) => m.userId !== userId)
  return delay(undefined)
}

export const getBusinessContent = (): Promise<BusinessContent> => delay(content)

export function submitDescription(_: string, text: { en?: string; ar?: string }): Promise<void> {
  content.items.unshift({ id: crypto.randomUUID(), kind: 'description', status: 'pending', descriptionEn: text.en, descriptionAr: text.ar, hasImage: false, createdAt: new Date().toISOString() })
  return delay(undefined)
}

export function submitPhoto(): Promise<void> {
  content.items.unshift({ id: crypto.randomUUID(), kind: 'photo', status: 'pending', hasImage: false, createdAt: new Date().toISOString() })
  return delay(undefined)
}

export const getSubmissionImage = (): Promise<string> => delay('')

export function withdrawSubmission(_: string, contentId: string): Promise<void> {
  const item = content.items.find((c) => c.id === contentId)
  if (item) item.status = 'withdrawn'
  return delay(undefined)
}

export const applyDiscount = (_: string, __: string, billAed?: number): Promise<AppliedDiscount> =>
  delay({ percent: 5, billAed: billAed ?? null, discountAed: billAed ? Math.round(billAed * 5) / 100 : null })
