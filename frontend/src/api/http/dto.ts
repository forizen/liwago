// Response shapes of backend/app/schemas.py — only the fields the frontend reads.

export interface L10n { en: string | null; ar?: string | null }

export type BackendCategory =
  | 'attraction' | 'viewpoint' | 'camping' | 'cafe' | 'restaurant' | 'workshop' | 'shop' | 'activity' | 'heritage'

export interface PlaceDto {
  id: string
  slug: string
  name: L10n
  category: BackendCategory
  location: { lat: number; lng: number }
  rarity: 'common' | 'rare' | 'legendary'
  xp_reward: number
  requires_4x4: boolean
  price_level: number | null
  cover_image_url: string | null
  photos_locked: boolean
  is_partner: boolean
  label_color?: 'saffron' | 'lagoon' | 'rose' | 'indigo' | 'emerald' | null
  stars_this_period: number
  map_icon: 'fort' | 'tower' | 'dune' | 'oasis' | 'beach' | 'museum' | 'mosque' | 'camels' | 'cafe' | 'market' | 'park' | null
  is_featured: boolean
  access_status: 'open' | 'seasonal' | 'restricted' | 'closed'
  required_xp: number
  /** Locked secret: location is the centre of a circle area_radius_m wide, not the place itself. */
  is_locked: boolean
  area_radius_m: number | null
  me: { visited: boolean; starred: boolean } | null
}

export interface DiscountTierDto { id: string; min_xp: number; percent: number; title_en: string | null }

export interface PlaceDetailDto extends PlaceDto {
  description: L10n
  business: {
    id: string
    phone: string | null
    whatsapp: string | null
    discount_tiers: DiscountTierDto[]
  } | null
  photos: { url: string; credit: string | null }[]
  access_note_en: string | null
  visit_duration_min: number | null
  opening_hours: Record<string, string> | null
  open_now: boolean | null
  how_to_get_en: string | null
  best_time_en: string | null
  facilities: string[]
  comments_count: number
}

export interface StampDto {
  type: 'place' | 'challenge'
  id: string
  title: L10n
  image_url: string | null
  rarity: string
  earned_at: string | null
}

export interface RefDto { id: string; title: L10n }

export interface ProgressDto {
  xp_awarded: number
  xp_total: number
  level: number
  level_up: boolean
  new_stamps: StampDto[]
  completed_challenges: RefDto[]
  unlocked_rewards: RefDto[]
}

export interface MeDto {
  id: string
  display_name: string
  locale: string
  is_anonymous: boolean
  avatar_url: string | null
  avatar_pending: boolean
  consent_required: boolean
  policy_version: string
  min_age: number
}

export interface PassportDto {
  xp: number
  level: { current: number; current_min_xp: number; next_min_xp: number | null }
  stats: Record<string, number | boolean>
  stamps: StampDto[]
}

export interface RewardDto {
  id: string
  kind: 'sticker' | 'coupon' | 'digital'
  title: L10n
  image_url: string | null
  rarity: 'common' | 'rare' | 'legendary'
  min_xp: number
  unlock_challenge: RefDto | null
  redeemable_from: string | null
  me: { eligible: boolean; claimed: boolean; reasons: string[] } | null
}

export interface UserRewardDto { reward: RewardDto; status: 'claimed' | 'redeemed' | 'expired' }

export interface RouteDto {
  id: string
  title: L10n
  description_en: string | null
  is_official: boolean
  difficulty: 'easy' | 'moderate' | 'hard' | 'expert'
  requires_4x4: boolean
  estimated_duration_min: number | null
  cover_image_url?: string | null
  distance_km?: number | null
  distance_is_estimate?: boolean
  stops_count: number
  /** [[lat, lng], …] of the stops in order. */
  path?: [number, number][]
  /** [[lat, lng], …] along the roads through all stops; null while not computed (draw straight lines). */
  road_path?: [number, number][] | null
  stars_this_period: number
  author_name: string | null
  me: { starred: boolean; is_author: boolean } | null
}

export interface RouteDetailDto extends RouteDto {
  stops: {
    position: number
    note_en?: string | null
    place: PlaceDto
    /** Leg from the previous stop along the roads (null on the first stop or without road data). */
    leg_km?: number | null
    leg_min?: number | null
    leg_by_road?: boolean | null
    leg_requires_4x4?: boolean | null
    dwell_min?: number | null
  }[]
}

export interface RankingDto {
  period: string
  items: { rank: number; id: string; title: L10n; stars: number }[]
}

export interface ReceiptDto {
  id: string
  status: 'verified' | 'pending_review' | 'rejected'
  business_name: string | null  // null: merchant not recognised, a moderator decides
  merchant_name: string | null
  amount_fils: number
  purchased_at: string | null
  items: { name: string; quantity: number | null; total: number | null }[]
  created_at: string
  xp_awarded: number
  review_reason: string | null
}

export interface ReceiptUploadDto {
  receipt: ReceiptDto
  progress: ProgressDto | null
  survey_pending: boolean
}

export interface ChallengeDto {
  id: string
  code: string
  title: L10n
  description_en: string | null
  xp_reward: number
  completed: boolean
  requirements: { kind: string; progress: number; target: number }[]
}

export interface CheckinDto {
  checkin_id: string
  method: 'gps' | 'qr'
  distance_m: number
  status: 'accepted' | 'pending_review'
  progress: ProgressDto | null  // null while a moderator checks it
}

export interface NotificationDto {
  id: string
  kind: string
  ref_id: string | null
  data: Record<string, unknown>
  created_at: string
  read: boolean
}

export interface NotificationsDto {
  items: NotificationDto[]
  unread_count: number
  next_before: string | null
}

export interface CardDiscountDto { business_id: string; business_name: string; percent: number; distance_m: number | null }

export interface CardCouponDto {
  user_reward_id: string
  title: string
  kind: string
  business_id: string | null
  business_name: string | null
  redeemable_now: boolean
  redeemable_from: string | null
}

export interface CardDto {
  display_name: string
  level: number
  xp: number
  qr_url: string
  qr_expires_at: string
  server_time: string
  discounts: CardDiscountDto[]
  coupons: CardCouponDto[]
}

export interface ScanDto {
  customer_name: string
  level: number
  discounts: CardDiscountDto[]
  coupons: CardCouponDto[]
  expires_at: string
}

// ── Social (backend v1.1) ──

export interface FriendDto {
  user_id: string
  display_name: string
  avatar_url: string | null
  level: number
  xp: number
  places_visited: number
  since: string | null
}

export interface FriendPassportDto extends PassportDto {
  user_id: string
  display_name: string
  avatar_url: string | null
}

export interface CommentDto {
  id: string
  parent_id: string | null
  depth: number
  status: 'visible' | 'deleted' | 'removed'
  body: string | null
  author: { id: string; display_name: string; avatar_url: string | null; visited: boolean } | null
  score: number
  upvotes?: number   // separate counts, when the server sends them
  downvotes?: number
  replies_count: number
  created_at: string
  edited_at: string | null
  me: { vote: -1 | 0 | 1; is_author: boolean; can_edit: boolean } | null
}
