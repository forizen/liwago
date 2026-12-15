// Real backend (backend/) behind the same functions as src/api/mock/api.ts.
// Maps backend DTOs onto the frontend domain types; gaps are marked with TODO(backend).

import i18n, { getContentLanguage } from '../../i18n'
import { formatNumber } from '../../i18n/format'
import type {
  AppNotification, BusinessInfo, Challenge, CheckinPosition, CheckinRejectReason, CheckinResult, ConsentState,
  Facility, NotificationKind, NotificationPage, PartnerColor, Place, PlaceCategory, PlaceDetails, Weekday, ReceiptPendingReason, ReceiptRejectReason,
  ReceiptSubmission, Reward, Route, RouteLeg, SeasonInfo, Stamp, TopEntry, UserProfile,
  CardCoupon, CardDiscount, MemberCard, ScannedCard, ScanProblem, Announcement, ReportReason,
  LevelDiscount, Miniature, XpEvent, XpReason,
} from '../../types'
import { enqueueCheckin, takeQueuedCheckins } from './checkinQueue'
import { ApiError, items, request } from './client'
import type {
  ChallengeDto, CheckinDto, L10n, NotificationDto, NotificationsDto, PassportDto, PlaceDetailDto, PlaceDto,
  ReceiptDto, ReceiptUploadDto, RewardDto, RouteDetailDto, RouteDto, UserRewardDto, MeDto, ProgressDto,
  CardCouponDto, CardDiscountDto, CardDto, ScanDto,
} from './dto'

function text(value: L10n | null | undefined): string {
  if (!value) return ''
  return value[getContentLanguage()] || value.en || ''
}

// ── Places ──

function categoryOf(place: PlaceDto): PlaceCategory {
  if (place.required_xp > 0 || place.photos_locked) return 'secret'
  if (place.is_partner) return 'business'
  if (place.category === 'camping') return 'camp'
  return 'attraction'
}

const businessKinds: Partial<Record<PlaceDto['category'], BusinessInfo['kind']>> = {
  cafe: 'cafe', restaurant: 'restaurant', workshop: 'workshop', shop: 'shop', camping: 'camping',
}

// The business picks its label colour in the cabinet (place.label_color). This fixed one is only for an API that does not send it yet; remove it once the backend has shipped the field.
const labelColorBySlug: Record<string, PartnerColor> = { 'oasis-date-cafe': 'lagoon' }

/** A partner's label colour: the one it picked (null: the default label); the fixed one only while the API sends no field. */
function labelColorOf(dto: PlaceDto): PartnerColor | undefined {
  if (!dto.is_partner) return undefined
  return (dto.label_color === undefined ? labelColorBySlug[dto.slug] : dto.label_color) ?? undefined
}

/** The map drawing for a partner that has no icon of its own yet. */
const partnerMiniature: Partial<Record<PlaceDto['category'], Miniature>> = {
  cafe: 'cafe', restaurant: 'cafe', shop: 'market', workshop: 'market', camping: 'palms',
}

const facilities = new Set<Facility>(['parking', 'toilets', 'shade', 'mosque', 'fuel', 'food', 'water'])
const weekdays = new Set<Weekday>(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])

function placeDetails(dto: PlaceDetailDto): PlaceDetails {
  const hours = Object.entries(dto.opening_hours ?? {}).filter((entry): entry is [Weekday, string] => weekdays.has(entry[0] as Weekday))
  return {
    ...(dto.visit_duration_min && { visitDurationMin: dto.visit_duration_min }),
    ...(hours.length > 0 && { openingHours: Object.fromEntries(hours) }),
    openNow: dto.open_now,
    ...(dto.how_to_get_en && { howToGet: dto.how_to_get_en }),
    ...(dto.best_time_en && { bestTime: dto.best_time_en }),
    facilities: dto.facilities.filter((facility): facility is Facility => facilities.has(facility as Facility)),
  }
}

function toPlace(dto: PlaceDto | PlaceDetailDto): Place {
  const detail = 'photos' in dto ? dto : undefined
  const place: Place = {
    id: dto.id,
    name: text(dto.name),
    category: categoryOf(dto),
    description: detail ? text(detail.description) : '',
    location: dto.location,
    photos: dto.cover_image_url ? [dto.cover_image_url] : [],
    requires4x4: dto.requires_4x4,
    requiredXp: dto.required_xp,
    isLocked: dto.is_locked,
    stampId: dto.id, // every place has its own stamp; stamp id = place id
    visitedByMe: dto.me?.visited ?? false,
    rarity: dto.rarity,
    ...(dto.xp_reward > 0 && { xpReward: dto.xp_reward }),
    ...(dto.is_featured && { featured: true }),
    // A partner is highlighted even when the team has not drawn a map icon for it yet: a stand-in by its kind.
    ...((dto.map_icon || dto.is_partner) && {
      highlight: {
        miniature: dto.map_icon ? (dto.map_icon === 'oasis' ? 'palms' : dto.map_icon) : partnerMiniature[dto.category] ?? 'market',
        paid: dto.is_partner,
        ...(labelColorOf(dto) && { labelColor: labelColorOf(dto) }),
      },
    }),
    ...(dto.access_status !== 'open' && {
      access: { status: dto.access_status, ...(detail?.access_note_en && { note: detail.access_note_en }) },
    }),
    ...(dto.is_locked && dto.area_radius_m && { areaRadiusM: dto.area_radius_m }),
    ...(detail && {
      gallery: detail.photos.map((photo) => ({ url: photo.url, ...(photo.credit && { credit: photo.credit }) })),
      details: placeDetails(detail),
      commentsCount: detail.comments_count,
    }),
  }

  if (dto.is_partner) {
    const tier = detail?.business?.discount_tiers[0]
    place.business = {
      kind: businessKinds[dto.category] ?? 'other',
      priceRange: Math.min(3, Math.max(1, dto.price_level ?? 1)) as BusinessInfo['priceRange'],
      ...(detail?.business?.phone && { phone: detail.business.phone }),
      ...(tier && {
        offer: {
          id: tier.id,
          title: i18n.t('place.discountFromXp', {
            percent: formatNumber(tier.percent),
            xp: formatNumber(tier.min_xp),
          }),
          offSeasonOnly: false,
        },
      }),
    }
  }

  return place
}

/**
 * One request for callers that ask at the same moment: several screens need the place list (and the
 * passport) together, and each of them asking separately doubled the requests on every screen load.
 * Shared only while the request is in flight, so nothing stale is ever served after a check-in.
 */
function inFlightShared<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null
  return () => {
    pending ??= load().finally(() => {
      pending = null
    })
    return pending
  }
}

const listPlaces = inFlightShared(() => items<PlaceDto>('/places'))

export async function getPlaces(filter?: { category?: PlaceCategory }): Promise<Place[]> {
  const places = (await listPlaces()).map(toPlace)
  return filter?.category ? places.filter((place) => place.category === filter.category) : places
}

export async function getPlace(id: string): Promise<Place> {
  return toPlace(await request<PlaceDetailDto>(`/places/${id}`))
}

// ── Me and passport ──

const getPassport = inFlightShared(() => request<PassportDto>('/me/passport'))

export async function getMe(): Promise<UserProfile> {
  const [me, passport] = await Promise.all([request<MeDto>('/me'), getPassport()])
  return {
    id: me.id,
    name: me.display_name,
    ...(me.avatar_url && { avatarUrl: me.avatar_url }),
    avatarPending: me.avatar_pending,
    verified: !me.is_anonymous,
    xp: passport.xp,
    // TODO(backend): levels are numbers only; names live in our locales.
    level: {
      name: i18n.t('passport.levelName', { level: formatNumber(passport.level.current) }),
      minXp: passport.level.current_min_xp,
      nextLevelXp: passport.level.next_min_xp,
    },
    points: 0,
    stats: {
      placesVisited: Number(passport.stats.places_visited ?? 0),
      receiptsAccepted: Number(passport.stats.businesses_supported ?? 0),
      routesCompleted: 0,
    },
  }
}

export async function getStamps(): Promise<Stamp[]> {
  // The backend lists earned stamps only; uncollected ones come from the place list.
  const [places, passport] = await Promise.all([listPlaces(), getPassport()])
  const earned = new Map(passport.stamps.filter((stamp) => stamp.type === 'place').map((stamp) => [stamp.id, stamp]))
  return places.map((place) => {
    const stamp = earned.get(place.id)
    return {
      id: place.id,
      name: text(place.name),
      imageUrl: stamp?.image_url ?? '',
      placeId: place.id,
      ...(stamp?.earned_at && { collectedAt: stamp.earned_at }),
    }
  })
}

export async function getChallenges(): Promise<Challenge[]> {
  return (await items<ChallengeDto>('/me/challenges')).map((dto) => {
    // Most challenges have one condition; with several, progress is the sum of all of them.
    const progress = dto.requirements.reduce((sum, requirement) => sum + Math.min(requirement.progress, requirement.target), 0)
    const target = dto.requirements.reduce((sum, requirement) => sum + requirement.target, 0) || 1
    return {
      id: dto.id,
      title: text(dto.title),
      description: dto.description_en ?? '', // TODO(backend): description has no Arabic/Russian yet
      progress: dto.completed ? target : progress,
      target,
      xpReward: dto.xp_reward,
      completed: dto.completed,
    }
  })
}

// ── Rewards ──

function toReward(dto: RewardDto, mine: Map<string, UserRewardDto['status']>): Reward {
  const unlockCondition = dto.unlock_challenge
    ? i18n.t('passport.unlockChallenge', { title: text(dto.unlock_challenge.title) })
    : i18n.t('passport.unlockXp', { xp: formatNumber(dto.min_xp) })
  const status = mine.get(dto.id)
  return {
    id: dto.id,
    title: text(dto.title),
    kind: dto.kind === 'coupon' ? 'offer' : 'sticker',
    rarity: dto.rarity,
    imageUrl: dto.image_url ?? '',
    state: status === 'redeemed' ? 'redeemed' : status === 'claimed' || dto.me?.claimed ? 'claimed' : dto.me?.eligible ? 'available' : 'locked',
    unlockCondition,
    minXp: dto.min_xp,
    offSeasonOnly: dto.redeemable_from !== null && new Date(dto.redeemable_from) > new Date(),
  }
}

export async function getRewards(): Promise<Reward[]> {
  const [rewards, mine] = await Promise.all([items<RewardDto>('/rewards'), items<UserRewardDto>('/me/rewards')])
  const statuses = new Map(mine.map((entry) => [entry.reward.id, entry.status]))
  return rewards.map((reward) => toReward(reward, statuses))
}

/** Take a reward into the passport. Rejections come back as codes (sold out, not eligible…). */
export async function claimReward(id: string): Promise<{ ok: true } | { ok: false; code: string }> {
  try {
    await request(`/rewards/${id}/claim`, { method: 'POST' })
    return { ok: true }
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) return { ok: false, code: error.code }
    throw error
  }
}

// ── XP ──

const xpReasons: XpReason[] = [
  'place_first_visit', 'place_qr_bonus', 'business_first_purchase', 'return_purchase', 'purchase', 'challenge_completed', 'admin_adjustment',
]

/** The latest XP the user got, newest first. */
export async function getXpEvents(): Promise<XpEvent[]> {
  const list = await items<{ reason: string; amount: number; created_at: string }>('/me/xp-events')
  return list
    .map((event) => ({
      reason: (xpReasons as string[]).includes(event.reason) ? (event.reason as XpReason) : 'other',
      amount: event.amount,
      createdAt: event.created_at,
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/** Every partner discount tied to XP, and whether the user has reached it. */
export async function getMyDiscounts(): Promise<LevelDiscount[]> {
  const list = await items<{ business_id: string; business_name: string; tier: { id: string; min_xp: number; percent: number }; unlocked: boolean }>('/me/discounts')
  return list.map((entry) => ({
    id: entry.tier.id,
    businessId: entry.business_id,
    businessName: entry.business_name,
    percent: entry.tier.percent,
    minXp: entry.tier.min_xp,
    unlocked: entry.unlocked,
  }))
}

// ── Routes ──

/**
 * The list gives each route's path (its stops' coordinates, in order) but not the stops' ids. Every stop
 * is a place, so the place at that point is the stop. Places not in the list (hidden) are skipped.
 */
function stopsFromPath(path: [number, number][], places: PlaceDto[]): Route['stops'] {
  const stops: Route['stops'] = []
  for (const [lat, lng] of path) {
    const place = places.find(({ location }) => Math.abs(location.lat - lat) < 2e-5 && Math.abs(location.lng - lng) < 2e-5)
    if (place) stops.push({ order: stops.length + 1, placeId: place.id })
  }
  return stops
}

/** A stop's leg from the previous one: by road, on sand, or along the author's track (`leg_by_road` null). */
function toLeg(km: number, stop: RouteDetailDto['stops'][number]): RouteLeg {
  return {
    km,
    ...(stop.leg_min != null && { min: stop.leg_min }),
    surface: stop.leg_by_road === true ? 'road' : stop.leg_by_road === false ? 'sand' : 'track',
    requires4x4: stop.leg_requires_4x4 ?? false,
  }
}

function toRoute(dto: RouteDto | RouteDetailDto, places: PlaceDto[] = []): Route {
  const minutes = dto.estimated_duration_min ?? 480
  return {
    id: dto.id,
    title: text(dto.title),
    ...(dto.description_en && { description: dto.description_en }), // TODO(backend): description only in English
    duration: minutes <= 240 ? '3h' : minutes <= 720 ? '1day' : 'weekend',
    ...(dto.estimated_duration_min && { durationMin: dto.estimated_duration_min }),
    difficulty: dto.difficulty === 'moderate' ? 'medium' : dto.difficulty === 'expert' ? 'hard' : dto.difficulty,
    requires4x4: dto.requires_4x4,
    author: { type: dto.is_official ? 'official' : 'user', name: dto.is_official ? i18n.t('routes.official') : dto.author_name ?? '' },
    votes: dto.stars_this_period,
    votedByMe: dto.me?.starred ?? false,
    isMine: dto.me?.is_author ?? false,
    stops: 'stops' in dto
      ? dto.stops.map((stop) => ({
        order: stop.position,
        placeId: stop.place.id,
        ...(stop.note_en && { note: stop.note_en }),
        ...(stop.leg_km != null && { leg: toLeg(stop.leg_km, stop) }),
        ...(stop.dwell_min != null && { dwellMin: stop.dwell_min }),
      }))
      : stopsFromPath(dto.path ?? [], places),
    ...(dto.road_path && dto.road_path.length > 1 && { path: dto.road_path.map(([lat, lng]) => ({ lat, lng })) }),
    ...(dto.cover_image_url && { coverImageUrl: dto.cover_image_url }),
    ...(dto.distance_km != null && { distanceKm: dto.distance_km, distanceIsEstimate: dto.distance_is_estimate ?? true }),
  }
}

export async function getRoutes(): Promise<Route[]> {
  // Two requests side by side (the place list is shared with the map and the passport), not one per
  // route after the list: that waterfall kept the Routes screen empty for seconds.
  const [list, places] = await Promise.all([items<RouteDto>('/routes'), listPlaces()])
  return list.map((route) => toRoute(route, places))
}

export async function getRoute(id: string): Promise<Route> {
  return toRoute(await request<RouteDetailDto>(`/routes/${id}`))
}

export async function starRoute(id: string): Promise<{ votes: number }> {
  await request<void>(`/routes/${id}/star`, { method: 'PUT' })
  return { votes: (await request<RouteDetailDto>(`/routes/${id}`)).stars_this_period }
}

export async function unstarRoute(id: string): Promise<{ votes: number }> {
  await request<void>(`/routes/${id}/star`, { method: 'DELETE' })
  return { votes: (await request<RouteDetailDto>(`/routes/${id}`)).stars_this_period }
}

// ── Seasonal top (stars for the current period) ──

export async function getTop(filter?: { category?: PlaceCategory }): Promise<TopEntry[]> {
  // /places already carries this period's stars and my star, and also lists places with zero stars.
  const places = await listPlaces()
  return places
    .map((dto) => ({ place: toPlace(dto), votes: dto.stars_this_period, votedByMe: dto.me?.starred ?? false }))
    .filter((entry) => !filter?.category || entry.place.category === filter.category)
    .sort((left, right) => right.votes - left.votes)
    .map((entry, index) => ({ ...entry, rank: index + 1 }))
}

export async function getSeason(): Promise<SeasonInfo> {
  const [season, ranking] = await Promise.all([
    request<{ name_en: string | null; phase: SeasonInfo['phase']; festival_starts_at: string | null; festival_ends_at: string | null }>('/seasons/current'),
    request<{ period_ends_at: string }>('/rankings/places?limit=1'),
  ])
  return {
    name: season.name_en, // TODO(backend): season name only in English
    phase: season.phase,
    festivalStartsAt: season.festival_starts_at,
    festivalEndsAt: season.festival_ends_at,
    rankingEndsAt: ranking.period_ends_at,
  }
}

async function starCount(placeId: string) {
  return { votes: (await request<PlaceDetailDto>(`/places/${placeId}`)).stars_this_period }
}

export async function votePlace(placeId: string): Promise<{ votes: number }> {
  await request<void>(`/places/${placeId}/star`, { method: 'PUT' })
  return starCount(placeId)
}

export async function unvotePlace(placeId: string): Promise<{ votes: number }> {
  await request<void>(`/places/${placeId}/star`, { method: 'DELETE' })
  return starCount(placeId)
}

// ── Receipts ──

// Error codes of POST /receipts that the screen shows as a rejected receipt.
const rejectByCode: Record<string, ReceiptRejectReason> = {
  RECEIPT_UNREADABLE: 'unreadable',
  RECEIPT_DUPLICATE: 'duplicate',
  RECEIPT_TOO_OLD: 'too_old',
  DAILY_LIMIT: 'daily_limit',
  RATE_LIMITED: 'rate_limited',
  UNSUPPORTED_MEDIA_TYPE: 'not_image',
  FILE_TOO_LARGE: 'too_large',
  PAYLOAD_TOO_LARGE: 'too_large',
  EXTRACTOR_UNAVAILABLE: 'unavailable',
}

// review_reason of a receipt a moderator rejected later.
const rejectByReview: Record<string, ReceiptRejectReason> = {
  unreadable: 'unreadable', not_partner: 'not_partner', duplicate: 'duplicate', fraud: 'fraud', other: 'other',
}

const pendingReasons = new Set<ReceiptPendingReason>([
  'unknown_merchant', 'no_receipt_number', 'no_date', 'possible_duplicate', 'large_amount',
])

const receiptStatus = { verified: 'accepted', pending_review: 'pending', rejected: 'rejected' } as const

function toReceipt(dto: ReceiptDto, progress?: ProgressDto | null): ReceiptSubmission {
  const placeStamp = progress?.new_stamps.find((stamp) => stamp.type === 'place')
  return {
    id: dto.id,
    status: receiptStatus[dto.status],
    submittedAt: dto.created_at,
    parsed: {
      receiptId: null, // the backend never shows the printed receipt number
      merchantName: dto.business_name ?? dto.merchant_name ?? '',
      date: dto.purchased_at ?? dto.created_at,
      currency: 'AED',
      total: dto.amount_fils / 100,
      items: dto.items.map((item) => {
        const quantity = item.quantity ?? 1
        const total = item.total ?? 0
        return { name: item.name, quantity, unitPrice: total / quantity, total }
      }),
      confidence: 1,
    },
    ...(placeStamp && { matchedPlaceId: placeStamp.id }),
    ...(dto.status === 'pending_review' && pendingReasons.has(dto.review_reason as ReceiptPendingReason) && {
      pendingReason: dto.review_reason as ReceiptPendingReason,
    }),
    ...(dto.status === 'rejected' && { rejectReason: rejectByReview[dto.review_reason ?? ''] ?? 'other' }),
    ...(!progress && dto.status === 'verified' && dto.xp_awarded > 0 && {
      earned: { xp: dto.xp_awarded, challengeIds: [] },
    }),
    ...(progress && {
      earned: {
        xp: progress.xp_awarded,
        ...(placeStamp && { stampId: placeStamp.id }),
        challengeIds: progress.completed_challenges.map((challenge) => challenge.id),
      },
    }),
  }
}

export async function submitReceipt(photo: File): Promise<ReceiptSubmission> {
  const body = new FormData()
  body.append('file', photo)
  try {
    const result = await request<ReceiptUploadDto>('/receipts', { method: 'POST', body })
    return toReceipt(result.receipt, result.progress)
  } catch (error) {
    if (!(error instanceof ApiError)) throw error
    const reason = rejectByCode[error.code]
    if (!reason && error.status >= 500) throw error
    // Business rejections come back as error codes; the screen shows them as a rejected receipt.
    return {
      id: `rejected-${Date.now()}`,
      status: 'rejected',
      submittedAt: new Date().toISOString(),
      rejectReason: reason ?? 'other',
    }
  }
}

export async function getReceipts(): Promise<ReceiptSubmission[]> {
  return (await items<ReceiptDto>('/me/receipts')).map((receipt) => toReceipt(receipt))
}

// ── Consent ──

export async function getConsent(): Promise<ConsentState> {
  const me = await request<MeDto>('/me')
  return { required: me.consent_required, policyVersion: me.policy_version, minAge: me.min_age }
}

export async function giveConsent(policyVersion: string): Promise<void> {
  await request<MeDto>('/me/consent', { method: 'POST', body: JSON.stringify({ policy_version: policyVersion, age_confirmed: true }) })
}

// ── Check-ins ──

const checkinRejects: Record<string, CheckinRejectReason> = {
  CONSENT_REQUIRED: 'consent_required',
  POLICY_OUTDATED: 'consent_required',
  TOO_FAR: 'too_far',
  LOW_GPS_ACCURACY: 'low_accuracy',
  ALREADY_CHECKED_IN_TODAY: 'already_today',
  PLACE_REQUIRES_PURCHASE: 'requires_purchase',
  IMPOSSIBLE_TRAVEL: 'impossible_travel',
  DAILY_LIMIT: 'daily_limit',
  CHECKIN_TOO_OLD: 'too_old',
  CHECKIN_IN_FUTURE: 'clock_wrong',
}

function sendCheckin(placeId: string, position: CheckinPosition) {
  return request<CheckinDto>('/checkins', {
    method: 'POST',
    body: JSON.stringify({
      place_id: placeId,
      lat: position.lat,
      lng: position.lng,
      accuracy_m: Math.round(position.accuracyM),
      recorded_at: position.recordedAt,
    }),
  })
}

function toCheckinResult(dto: CheckinDto): CheckinResult {
  if (dto.status === 'pending_review' || !dto.progress) return { status: 'pending' }
  const placeStamp = dto.progress.new_stamps.find((stamp) => stamp.type === 'place')
  return {
    status: 'accepted',
    earned: {
      xp: dto.progress.xp_awarded,
      ...(placeStamp && { stampId: placeStamp.id }),
      challengeIds: dto.progress.completed_challenges.map((challenge) => challenge.id),
      levelUp: dto.progress.level_up,
    },
  }
}

function checkinRejection(error: ApiError): CheckinResult {
  const details = error.details as { distance_m?: number; radius_m?: number }
  return {
    status: 'rejected',
    reason: checkinRejects[error.code] ?? 'other',
    ...(details.distance_m !== undefined && { distanceM: details.distance_m }),
    ...(details.radius_m !== undefined && { radiusM: details.radius_m }),
  }
}

export async function checkIn(placeId: string, position: CheckinPosition): Promise<CheckinResult> {
  try {
    return toCheckinResult(await sendCheckin(placeId, position))
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) return checkinRejection(error)
    // No network in the desert: keep it on the device and send it when the connection is back.
    if (!(error instanceof ApiError) || error.status === 408 || error.status >= 500) {
      enqueueCheckin({ placeId, position })
      return { status: 'queued' }
    }
    throw error
  }
}

/** Sends check-ins saved offline. Returns how many went through (accepted or sent for review). */
export async function flushQueuedCheckins(): Promise<number> {
  let sent = 0
  for (const entry of takeQueuedCheckins()) {
    try {
      await sendCheckin(entry.placeId, entry.position)
      sent += 1
    } catch (error) {
      // Still offline: keep it. Rejected (too far, too old…): drop it, a retry cannot change that.
      // Too many requests is temporary too.
      if (!(error instanceof ApiError) || error.status === 408 || error.status >= 500 || error.code === 'RATE_LIMITED') enqueueCheckin(entry)
    }
  }
  return sent
}

// ── Notifications ──

const notificationKinds = new Set<NotificationKind>([
  'receipt_approved', 'receipt_rejected', 'checkin_approved', 'checkin_rejected', 'route_starred', 'route_hidden', 'coupon_redeemed',
  'xp_adjusted', 'reward_granted', 'friend_request', 'friend_accepted', 'avatar_approved', 'avatar_rejected', 'comment_reply', 'comment_hidden',
])

function toNotification(dto: NotificationDto): AppNotification | null {
  if (!notificationKinds.has(dto.kind as NotificationKind)) return null // a kind this version does not know yet
  const data = dto.data
  const str = (key: string) => (typeof data[key] === 'string' ? (data[key] as string) : undefined)
  const num = (key: string) => (typeof data[key] === 'number' ? (data[key] as number) : undefined)
  const fields: AppNotification['data'] = {
    businessName: str('business_name'),
    placeName: str('place_name'),
    placeId: str('place_id'),
    routeTitle: str('route_title'),
    rewardTitle: str('reward_title'),
    xp: num('xp_awarded'),
    levelUp: data.level_up === true,
    level: num('level'),
    reason: str('reason'),
    count: num('count'),
    amount: num('amount'),
    name: str('name'),
    targetId: str('target_id'),
  }
  return { id: dto.id, kind: dto.kind as NotificationKind, refId: dto.ref_id, data: fields, createdAt: dto.created_at, read: dto.read }
}

export async function getNotifications(before?: string): Promise<NotificationPage> {
  const query = new URLSearchParams({ limit: '30' })
  if (before) query.set('before', before)
  const page = await request<NotificationsDto>(`/me/notifications?${query}`)
  return {
    items: page.items.map(toNotification).filter((item): item is AppNotification => item !== null),
    unreadCount: page.unread_count,
    nextBefore: page.next_before,
  }
}

export async function getUnreadCount(): Promise<number> {
  return (await request<{ unread_count: number }>('/me/notifications/unread-count')).unread_count
}

export async function markNotificationsRead(ids: string[] | 'all'): Promise<number> {
  const body = ids === 'all' ? { all: true } : { ids }
  return (await request<{ unread_count: number }>('/me/notifications/read', { method: 'POST', body: JSON.stringify(body) })).unread_count
}

// ── Account ──

export async function updateMyName(name: string): Promise<void> {
  await request<MeDto>('/me', { method: 'PATCH', body: JSON.stringify({ display_name: name }) })
}

export async function deleteAccount(): Promise<void> {
  await request<void>('/me', { method: 'DELETE' })
}

// ── Personal QR and the cashier's scan ──

const toDiscount = (dto: CardDiscountDto): CardDiscount => ({
  businessId: dto.business_id,
  businessName: dto.business_name, // TODO(backend): business names only in English here
  percent: dto.percent,
  ...(dto.distance_m !== null && { distanceM: dto.distance_m }),
})

const toCoupon = (dto: CardCouponDto): CardCoupon => ({
  id: dto.user_reward_id,
  title: dto.title,
  ...(dto.business_name && { businessName: dto.business_name }),
  redeemableNow: dto.redeemable_now,
  ...(dto.redeemable_from && { redeemableFrom: dto.redeemable_from }),
})

export async function getMyCard(): Promise<MemberCard> {
  const dto = await request<CardDto>('/me/card')
  return {
    name: dto.display_name,
    level: dto.level,
    xp: dto.xp,
    qrUrl: dto.qr_url,
    expiresAt: dto.qr_expires_at,
    serverTime: dto.server_time,
    discounts: dto.discounts.map(toDiscount),
    coupons: dto.coupons.map(toCoupon),
  }
}

const scanProblems: Record<string, ScanProblem> = {
  CARD_EXPIRED: 'expired',
  ALREADY_REDEEMED: 'already_redeemed',
  NOT_REDEEMABLE_YET: 'not_yet',
  REWARD_EXPIRED: 'reward_expired',
  NOT_FOUND: 'not_found',
  RATE_LIMITED: 'rate_limited',
}

const scanProblem = (error: unknown): ScanProblem =>
  error instanceof ApiError ? scanProblems[error.code] ?? 'other' : 'other'

/** Public: the cashier needs no account. */
export async function scanCard(token: string): Promise<{ ok: true; card: ScannedCard } | { ok: false; problem: ScanProblem }> {
  try {
    const dto = await request<ScanDto>(`/cards/${encodeURIComponent(token)}`)
    return {
      ok: true,
      card: {
        customerName: dto.customer_name,
        level: dto.level,
        discounts: dto.discounts.map(toDiscount),
        coupons: dto.coupons.map(toCoupon),
        expiresAt: dto.expires_at,
      },
    }
  } catch (error) {
    return { ok: false, problem: scanProblem(error) }
  }
}

export async function redeemCoupon(token: string, couponId: string): Promise<{ ok: true } | { ok: false; problem: ScanProblem }> {
  try {
    await request(`/cards/${encodeURIComponent(token)}/redeem`, { method: 'POST', body: JSON.stringify({ user_reward_id: couponId }) })
    return { ok: true }
  } catch (error) {
    return { ok: false, problem: scanProblem(error) }
  }
}

// ── Reports and announcements ──

/** Report a route or a place (spam, wrong location, closed…). Needs a signed-in account. */
export async function reportContent(target: { type: 'route' | 'place' | 'comment'; id: string }, reason: ReportReason, comment?: string): Promise<{ ok: true } | { ok: false; code: string }> {
  try {
    await request('/reports', {
      method: 'POST',
      body: JSON.stringify({ target_type: target.type, target_id: target.id, reason, ...(comment && { comment }) }),
    })
    return { ok: true }
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) return { ok: false, code: error.code }
    throw error
  }
}

interface AnnouncementDto { id: string; title_en: string; title_ar: string | null; body_en: string | null; body_ar: string | null; link_url: string | null }

export async function getAnnouncements(): Promise<Announcement[]> {
  const arabic = getContentLanguage() === 'ar'
  return (await items<AnnouncementDto>('/announcements')).map((dto) => {
    const body = (arabic && dto.body_ar) || dto.body_en
    return {
      id: dto.id,
      title: (arabic && dto.title_ar) || dto.title_en,
      ...(body && { body }),
      ...(dto.link_url && { linkUrl: dto.link_url }),
    }
  })
}
