import { getContentLanguage } from '../../i18n'
import type { LevelDiscount, XpEvent } from '../../types'
import type {
  AppNotification, Challenge, CheckinPosition, CheckinResult, ConsentState, NotificationPage, Place, PlaceCategory,
  ReceiptSubmission, Reward, Route, SeasonInfo, Stamp, TopEntry, UserProfile,
  MemberCard, ScannedCard, ScanProblem, Announcement, ReportReason,
} from '../../types'
import { cafe, challenges, places, placeVotes, receipts, rewards, routes, stamps, tasteChallengeId, user } from './data'

import type { LocalizedText, MockPlace, MockReceipt } from './data'

const delay = (ms = 300) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const myVotes = new Set<string>()
let nextReceiptNumber = 1

function findById<T extends { id: string }>(items: T[], id: string, kind: string): T {
  const item = items.find((entry) => entry.id === id)
  if (!item) throw new Error(`${kind} not found: ${id}`)
  return item
}

type ContentLanguage = ReturnType<typeof getContentLanguage>

function text(value: LocalizedText, language: ContentLanguage): string {
  return value[language] ?? value.en
}

/** The server's rules.toml [xp] numbers, by the place's rarity. */
const xpByRarity = { common: 500, rare: 1000, legendary: 2000 } as const

function localizePlace(place: MockPlace, language: ContentLanguage): Place {
  const { business, ...fields } = place
  const localized: Place = {
    ...fields,
    name: text(place.name, language),
    description: text(place.description, language),
    xpReward: xpByRarity[place.rarity ?? 'common'],
    isLocked: place.category === 'secret' && user.xp < place.requiredXp,
    ...(place.category === 'secret' && user.xp < place.requiredXp && { areaRadiusM: 2000 }),
    visitedByMe: stamps.some((stamp) => stamp.placeId === place.id && stamp.collectedAt),
  }

  if (business) {
    const { offer, ...businessFields } = business
    localized.business = {
      ...businessFields,
      ...(offer && { offer: { ...offer, title: text(offer.title, language) } }),
    }
  }

  return localized
}

function localizeRoute({ description, ...route }: (typeof routes)[number], language: ContentLanguage): Route {
  return {
    ...route,
    ...(description && { description: text(description, language) }),
    title: text(route.title, language),
    author: { ...route.author, name: text(route.author.name, language) },
    votedByMe: myRouteStars.has(route.id),
  }
}

function localizeReceipt(receipt: MockReceipt, language: ContentLanguage): ReceiptSubmission {
  const { parsed, ...fields } = receipt
  return {
    ...fields,
    ...(parsed && {
      parsed: {
        ...parsed,
        merchantName: text(parsed.merchantName, language),
        items: parsed.items.map((item) => ({ ...item, name: text(item.name, language) })),
      },
    }),
  }
}

function selectPlaces(filter?: { category?: PlaceCategory }): MockPlace[] {
  const category = filter?.category
  return places.filter((place) => !category || place.category === category)
}

export async function getPlaces(filter?: { category?: PlaceCategory }): Promise<Place[]> {
  const language = getContentLanguage()
  await delay()
  return structuredClone(selectPlaces(filter).map((place) => localizePlace(place, language)))
}

export async function getPlace(id: string): Promise<Place> {
  const language = getContentLanguage()
  await delay()
  const place = localizePlace(findById(places, id, 'Place'), language)
  return structuredClone({
    ...place,
    gallery: place.isLocked ? [] : place.photos.map((url) => ({ url, ...(place.highlight?.photoCredit && { credit: place.highlight.photoCredit }) })),
    details: { openNow: null, facilities: place.category === 'business' ? ['parking', 'food'] : ['parking'] },
    commentsCount: 0,
  } satisfies Place)
}

export async function getMe(): Promise<UserProfile> {
  const language = getContentLanguage()
  await delay()
  return structuredClone({
    ...user,
    name: text(user.name, language),
    level: { ...user.level, name: text(user.level.name, language) },
  })
}

export async function getStamps(): Promise<Stamp[]> {
  const language = getContentLanguage()
  await delay()
  return structuredClone(stamps.map((stamp) => ({ ...stamp, name: text(stamp.name, language) })))
}

export async function getChallenges(): Promise<Challenge[]> {
  const language = getContentLanguage()
  await delay()
  return structuredClone(challenges.map((challenge) => ({
    ...challenge,
    title: text(challenge.title, language),
    description: text(challenge.description, language),
  })))
}

export async function getRewards(): Promise<Reward[]> {
  const language = getContentLanguage()
  await delay()
  return structuredClone(rewards.map((reward) => ({
    ...reward,
    title: text(reward.title, language),
    unlockCondition: text(reward.unlockCondition, language),
  })))
}

export async function getRoutes(): Promise<Route[]> {
  const language = getContentLanguage()
  await delay()
  return structuredClone(routes.map((route) => localizeRoute(route, language)))
}

export async function getRoute(id: string): Promise<Route> {
  const language = getContentLanguage()
  await delay()
  return structuredClone(localizeRoute(findById(routes, id, 'Route'), language))
}

function votesFor(placeId: string): number {
  return (placeVotes.get(placeId) ?? 0) + Number(myVotes.has(placeId))
}

export async function getTop(filter?: { category?: PlaceCategory }): Promise<TopEntry[]> {
  const language = getContentLanguage()
  await delay()
  const ranked = selectPlaces(filter)
    .map((place) => ({
      place: localizePlace(place, language),
      votes: votesFor(place.id),
      votedByMe: myVotes.has(place.id),
    }))
    .sort((left, right) => right.votes - left.votes)
    .map((entry, index) => ({ ...entry, rank: index + 1 }))
  return structuredClone(ranked)
}

export async function votePlace(placeId: string): Promise<{ votes: number }> {
  await delay()
  findById(places, placeId, 'Place')
  myVotes.add(placeId)
  return { votes: votesFor(placeId) }
}

export async function unvotePlace(placeId: string): Promise<{ votes: number }> {
  await delay()
  findById(places, placeId, 'Place')
  myVotes.delete(placeId)
  return { votes: votesFor(placeId) }
}

export async function submitReceipt(photo: File): Promise<ReceiptSubmission> {
  // The mock uses the same parsed purchase for every photo.
  void photo
  const language = getContentLanguage()
  await delay(2000)

  const submittedAt = new Date().toISOString()
  const earnedXp = 500
  const stamp = stamps.find(({ id }) => id === cafe.stampId)
  const challenge = findById(challenges, tasteChallengeId, 'Challenge')
  const challengeIds: string[] = []

  if (stamp && !stamp.collectedAt) {
    stamp.collectedAt = submittedAt
    if (!challenge.completed) {
      challenge.progress += 1
      challenge.completed = challenge.progress >= challenge.target
      challengeIds.push(challenge.id)
    }
  }

  const receipt: MockReceipt = {
    id: `receipt-palm-cafe-${nextReceiptNumber++}`,
    status: 'accepted',
    submittedAt,
    matchedPlaceId: cafe.id,
    parsed: {
      receiptId: null,
      merchantName: cafe.name,
      date: submittedAt,
      currency: 'AED',
      total: 39,
      items: [
        { name: { en: 'Arabic coffee', ar: 'قهوة عربية', ru: 'Арабский кофе' }, quantity: 2, unitPrice: 12, total: 24 },
        { name: { en: 'Date plate', ar: 'طبق تمر', ru: 'Порция фиников' }, quantity: 1, unitPrice: 15, total: 15 },
      ],
      confidence: 0.92,
    },
    earned: { xp: earnedXp, stampId: cafe.stampId, challengeIds },
  }

  user.xp += earnedXp
  user.stats.receiptsAccepted += 1
  receipts.unshift(receipt)
  return structuredClone(localizeReceipt(receipt, language))
}

export async function getReceipts(): Promise<ReceiptSubmission[]> {
  const language = getContentLanguage()
  await delay()
  return structuredClone(receipts.map((receipt) => localizeReceipt(receipt, language)))
}

// ── Consent ──

const consent: ConsentState = { required: true, policyVersion: '2026-12-07', minAge: 14 }

export async function getConsent(): Promise<ConsentState> {
  await delay()
  return { ...consent }
}

export async function giveConsent(policyVersion: string): Promise<void> {
  await delay()
  consent.required = consent.policyVersion !== policyVersion
}

// ── Check-ins ──

/** The mock trusts any position (testers are rarely in Liwa) and gives the stamp straight away. */
export async function checkIn(placeId: string, position: CheckinPosition): Promise<CheckinResult> {
  void position
  await delay(900)
  if (consent.required) return { status: 'rejected', reason: 'consent_required' }
  const place = findById(places, placeId, 'Place')
  if (place.business) return { status: 'rejected', reason: 'requires_purchase' }
  const stamp = stamps.find((entry) => entry.placeId === placeId)
  if (stamp?.collectedAt) return { status: 'rejected', reason: 'already_today' }
  const earnedXp = xpByRarity[place.rarity ?? 'common']
  if (stamp) stamp.collectedAt = new Date().toISOString()
  user.xp += earnedXp
  user.stats.placesVisited += 1
  return { status: 'accepted', earned: { xp: earnedXp, ...(stamp && { stampId: stamp.id }), challengeIds: [], levelUp: false } }
}

export async function flushQueuedCheckins(): Promise<number> {
  return 0
}

// ── Notifications ──

const notifications: (Omit<AppNotification, 'data'> & { data: AppNotification['data'] & { placeKey?: string; routeKey?: string } })[] = [
  { id: 'n-1', kind: 'receipt_approved', refId: 'receipt-palm-cafe-0', data: { placeKey: 'place-palm-cafe', xp: 500 }, createdAt: '2026-12-07T16:40:00Z', read: false },
  { id: 'n-2', kind: 'route_starred', refId: 'route-oasis-morning', data: { routeKey: 'route-oasis-morning', count: 3 }, createdAt: '2026-12-07T11:05:00Z', read: false },
  { id: 'n-3', kind: 'checkin_approved', refId: 'place-fort', data: { placeKey: 'place-fort', placeId: 'place-fort', xp: 500 }, createdAt: '2026-12-04T07:30:00Z', read: true },
]

export async function getNotifications(before?: string): Promise<NotificationPage> {
  void before
  const language = getContentLanguage()
  await delay()
  return {
    items: notifications.map(({ data: { placeKey, routeKey, ...data }, ...entry }) => {
      const name = placeKey ? text(findById(places, placeKey, 'Place').name, language) : undefined
      const route = routeKey ? text(findById(routes, routeKey, 'Route').title, language) : undefined
      return { ...entry, data: { ...data, ...(name && { placeName: name, businessName: name }), ...(route && { routeTitle: route }) } }
    }),
    unreadCount: notifications.filter((entry) => !entry.read).length,
    nextBefore: null,
  }
}

export async function getUnreadCount(): Promise<number> {
  await delay()
  return notifications.filter((entry) => !entry.read).length
}

export async function markNotificationsRead(ids: string[] | 'all'): Promise<number> {
  await delay()
  for (const entry of notifications) if (ids === 'all' || ids.includes(entry.id)) entry.read = true
  return notifications.filter((entry) => !entry.read).length
}

// ── Route stars ──

const myRouteStars = new Set<string>()

export async function starRoute(id: string): Promise<{ votes: number }> {
  await delay()
  const route = findById(routes, id, 'Route')
  if (!myRouteStars.has(id)) {
    myRouteStars.add(id)
    route.votes += 1
  }
  return { votes: route.votes }
}

export async function unstarRoute(id: string): Promise<{ votes: number }> {
  await delay()
  const route = findById(routes, id, 'Route')
  if (myRouteStars.delete(id)) route.votes -= 1
  return { votes: route.votes }
}

// ── Season ──

export async function getSeason(): Promise<SeasonInfo> {
  await delay()
  return {
    name: 'Liwa Winter Season 2026/27',
    phase: 'pre_festival',
    festivalStartsAt: '2026-12-14T20:00:00Z',
    festivalEndsAt: '2027-01-03T20:00:00Z',
    rankingEndsAt: '2026-12-31T20:00:00Z',
  }
}

// ── Account ──

export async function updateMyName(name: string): Promise<void> {
  await delay()
  user.name = { en: name, ar: name, ru: name }
}

export async function deleteAccount(): Promise<void> {
  await delay()
}

// ── Rewards, personal QR and the cashier's scan ──

export async function claimReward(id: string): Promise<{ ok: true } | { ok: false; code: string }> {
  await delay()
  const reward = findById(rewards, id, 'Reward')
  if (reward.state !== 'available') return { ok: false, code: reward.state === 'locked' ? 'NOT_ELIGIBLE' : 'ALREADY_CLAIMED' }
  reward.state = 'claimed'
  return { ok: true }
}

// Like the real card: a new code every time, valid for two minutes (rules.toml, member_card.qr_ttl_seconds).
const CARD_TTL_MS = 120_000
const TOKEN_PREFIX = 'mock-card.'

function isFreshToken(token: string): boolean {
  if (!token.startsWith(TOKEN_PREFIX)) return false
  const issuedAt = Number(token.slice(TOKEN_PREFIX.length))
  return Number.isFinite(issuedAt) && Date.now() - issuedAt <= CARD_TTL_MS
}

function mockCoupons(language: ContentLanguage) {
  return rewards
    .filter((reward) => reward.kind === 'offer' && reward.state === 'claimed')
    .map((reward) => ({ id: reward.id, title: text(reward.title, language), businessName: text(cafe.name, language), redeemableNow: true }))
}

function mockDiscounts(language: ContentLanguage) {
  return [{ businessId: cafe.id, businessName: text(cafe.name, language), percent: 5 }]
}

export async function getMyCard(): Promise<MemberCard> {
  const language = getContentLanguage()
  await delay()
  const now = Date.now()
  return {
    name: text(user.name, language),
    level: 2,
    xp: user.xp,
    qrUrl: `${window.location.origin}/scan#t=${TOKEN_PREFIX}${now}`,
    expiresAt: new Date(now + CARD_TTL_MS).toISOString(),
    serverTime: new Date(now).toISOString(),
    discounts: mockDiscounts(language),
    coupons: mockCoupons(language),
  }
}

export async function scanCard(token: string): Promise<{ ok: true; card: ScannedCard } | { ok: false; problem: ScanProblem }> {
  const language = getContentLanguage()
  await delay()
  if (!isFreshToken(token)) return { ok: false, problem: 'expired' }
  return {
    ok: true,
    card: {
      customerName: text(user.name, language),
      level: 2,
      discounts: mockDiscounts(language),
      coupons: mockCoupons(language),
      expiresAt: new Date(Number(token.slice(TOKEN_PREFIX.length)) + CARD_TTL_MS).toISOString(),
    },
  }
}

export async function redeemCoupon(token: string, couponId: string): Promise<{ ok: true } | { ok: false; problem: ScanProblem }> {
  await delay()
  if (!isFreshToken(token)) return { ok: false, problem: 'expired' }
  const reward = rewards.find((entry) => entry.id === couponId)
  if (!reward) return { ok: false, problem: 'not_found' }
  if (reward.state === 'redeemed') return { ok: false, problem: 'already_redeemed' }
  reward.state = 'redeemed'
  return { ok: true }
}

// ── Reports and announcements ──

const reported = new Set<string>()

export async function reportContent(target: { type: 'route' | 'place' | 'comment'; id: string }, reason: ReportReason, comment?: string): Promise<{ ok: true } | { ok: false; code: string }> {
  void reason
  void comment
  await delay()
  if (reported.has(target.id)) return { ok: false, code: 'ALREADY_REPORTED' }
  reported.add(target.id)
  return { ok: true }
}

export async function getAnnouncements(): Promise<Announcement[]> {
  const language = getContentLanguage()
  await delay()
  return [{
    id: 'mock-festival',
    title: text({ en: 'Liwa Festival opens on 15 December', ar: 'مهرجان ليوا يفتتح في 15 ديسمبر', ru: 'Фестиваль в Ливе открывается 15 декабря' }, language),
    body: text({ en: 'Stamps collected during the festival unlock coupons for after it.', ar: 'الأختام التي تجمعها خلال المهرجان تفتح قسائم لما بعده.', ru: 'Штампы, собранные на фестивале, открывают купоны на время после него.' }, language),
  }]
}

export async function getXpEvents(): Promise<XpEvent[]> {
  await delay()
  const day = 24 * 60 * 60 * 1000
  const at = (daysAgo: number) => new Date(Date.now() - daysAgo * day).toISOString()
  return [
    { reason: 'place_first_visit', amount: 150, createdAt: at(0.2) },
    { reason: 'purchase', amount: 40, createdAt: at(1) },
    { reason: 'place_qr_bonus', amount: 50, createdAt: at(1.1) },
    { reason: 'challenge_completed', amount: 300, createdAt: at(3) },
  ]
}

export async function getMyDiscounts(): Promise<LevelDiscount[]> {
  await delay()
  return [
    { id: 'tier-cafe-5', businessId: cafe.id, businessName: cafe.name.en, percent: 5, minXp: 4000, unlocked: user.xp >= 4000 },
    { id: 'tier-cafe-10', businessId: cafe.id, businessName: cafe.name.en, percent: 10, minXp: 15000, unlocked: user.xp >= 15000 },
  ]
}
