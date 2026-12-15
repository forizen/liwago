import type { OpeningHours } from './business';

export type LatLng = { lat: number; lng: number };

export type PlaceCategory = 'attraction' | 'secret' | 'business' | 'camp';

export interface Place {
  id: string;
  name: string;
  category: PlaceCategory;
  description: string;
  location: LatLng;
  photos: string[];          // URLs
  requires4x4: boolean;
  requiredXp: number;        // 0 = open to everyone; >0 only for secrets
  isLocked: boolean;         // computed for current user
  business?: BusinessInfo;   // only when category === 'business'
  stampId?: string;
  visitedByMe?: boolean;     // the user already has this place's stamp
  highlight?: MapHighlight;  // how the place stands out on the map (its illustrated icon)
  featured?: boolean;        // the team asks to show it first on the map
  rarity?: Rarity;           // common / rare / legendary: the stamp's rarity colour
  xpReward?: number;         // XP the first check-in of the XP year gives, as the server counts it
  access?: PlaceAccess;      // absent: open as usual
  areaRadiusM?: number;      // a locked secret: location is only the centre of a circle this wide
  gallery?: PlacePhoto[];    // place page only
  details?: PlaceDetails;    // place page only
  commentsCount?: number;    // place page only
}

export interface PlacePhoto {
  url: string;
  credit?: string;           // author and licence: shown under the photo, always
}

export interface PlaceAccess {
  status: 'seasonal' | 'restricted' | 'closed';
  note?: string;
}

export type Facility = 'parking' | 'toilets' | 'shade' | 'mosque' | 'fuel' | 'food' | 'water';

export interface PlaceDetails {
  visitDurationMin?: number;
  openingHours?: OpeningHours; // "09:00-13:00, 16:00-22:00", "closed", "24h"; Dubai time
  openNow: boolean | null;   // null: no hours, or they could not be read
  howToGet?: string;
  bestTime?: string;
  facilities: Facility[];
}

/** Illustrated map icon, picked by the team per place (palms is the backend's "oasis"). */
export type Miniature =
  | 'dune' | 'fort' | 'palms' | 'cafe' | 'tower' | 'beach' | 'museum' | 'mosque' | 'camels' | 'market' | 'park';

/** Colour of a partner's name on the map, picked by the business from a fixed palette. */
export type PartnerColor = 'saffron' | 'lagoon' | 'rose' | 'indigo' | 'emerald';

export interface MapHighlight {
  miniature: Miniature;
  paid: boolean;             // a partner business
  labelColor?: PartnerColor; // partners only: their name label on the map is in this colour
  photoCredit?: string;      // shown under the photo when its licence asks for it
}

export interface BusinessInfo {
  kind: 'cafe' | 'restaurant' | 'workshop' | 'shop' | 'camping' | 'other';
  priceRange: 1 | 2 | 3;     // $, $$, $$$
  phone?: string;
  offer?: Offer;
}

export interface Offer {
  id: string;
  title: string;             // "10% off for passport holders"
  validFrom?: string;
  validTo?: string;
  offSeasonOnly: boolean;
}

export interface Stamp {
  id: string;
  name: string;
  imageUrl: string;
  placeId: string;
  collectedAt?: string;      // undefined = not collected
}

export interface Challenge {
  id: string;
  title: string;
  description: string;
  progress: number;
  target: number;
  xpReward: number;
  completed: boolean;
}

export type Rarity = 'common' | 'rare' | 'legendary';

export interface Reward {
  id: string;
  title: string;
  kind: 'sticker' | 'offer';
  rarity: Rarity;
  imageUrl: string;
  state: 'locked' | 'available' | 'claimed' | 'redeemed';  // available: can be claimed now; claimed: in hand
  unlockCondition: string;   // human-readable
  minXp?: number;            // XP that opens it (0 or absent: opens by a challenge, not by level)
  offSeasonOnly: boolean;
}

/** The personal QR a cashier scans: level discounts and coupons ready to redeem. */
export interface MemberCard {
  name: string;
  level: number;
  xp: number;
  qrUrl: string;             // what the QR encodes: {app}/scan#t=<token>
  expiresAt: string;         // the QR is refreshed before this
  serverTime: string;        // to correct for a wrong device clock
  discounts: CardDiscount[];
  coupons: CardCoupon[];
}

export interface CardDiscount {
  businessId: string;
  businessName: string;
  percent: number;
  distanceM?: number;
}

export interface CardCoupon {
  id: string;                // user reward id, what the cashier redeems
  title: string;
  businessName?: string;
  redeemableNow: boolean;
  redeemableFrom?: string;
}

/** What the cashier sees after scanning a customer's QR. */
export interface ScannedCard {
  customerName: string;
  level: number;
  discounts: CardDiscount[];
  coupons: CardCoupon[];
  expiresAt: string;
}

export type ScanProblem = 'expired' | 'already_redeemed' | 'not_yet' | 'reward_expired' | 'not_found' | 'rate_limited' | 'other';

export interface UserProfile {
  id: string;
  name: string;
  avatarUrl?: string;        // the approved photo, the one everybody sees
  avatarPending: boolean;    // a new photo waits for a moderator (only its owner sees it)
  verified: boolean;         // signed in with Google / Apple: friends, photo and comments need it
  xp: number;
  level: { name: string; minXp: number; nextLevelXp: number | null };
  points: number;            // spendable
  stats: { placesVisited: number; receiptsAccepted: number; routesCompleted: number };
}

/** The way to a stop from the previous one, as the server measured it (absent: draw a straight line). */
export interface RouteLeg {
  km: number;
  min?: number;              // driving time
  surface: 'road' | 'sand' | 'track'; // track: the author's recorded drive, surface unknown
  requires4x4: boolean;
}

export interface Route {
  id: string;
  title: string;
  description?: string;
  duration: '3h' | '1day' | 'weekend';
  durationMin?: number;      // estimate in minutes, when the author gave one
  difficulty: 'easy' | 'medium' | 'hard';
  requires4x4?: boolean;
  author: { type: 'official' | 'user'; name: string };
  votes: number;             // stars this season
  votedByMe?: boolean;
  isMine?: boolean;          // own routes can't be starred
  stops: { order: number; placeId: string; note?: string; leg?: RouteLeg; dwellMin?: number }[];
  path?: LatLng[];           // polyline; if absent, draw straight lines between stops
  coverImageUrl?: string;    // official routes
  distanceKm?: number;
  distanceIsEstimate?: boolean; // true: straight lines between the stops ("≈ 34 km"), false: by road
}

/** The festival season and the current ranking period (stars reset when it ends). */
export interface SeasonInfo {
  name: string | null;
  phase: 'pre_festival' | 'festival' | 'post_festival' | 'off_season';
  festivalStartsAt: string | null;
  festivalEndsAt: string | null;
  rankingEndsAt: string;
}

export interface TopEntry {
  rank: number;
  place: Place;
  votes: number;
  votedByMe: boolean;
}

// Receipt — result of AI parsing, returned by backend
export interface ReceiptItem {
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface ParsedReceipt {
  receiptId: string | null;  // id printed on receipt, may be missing
  merchantName: string;
  date: string;
  currency: 'AED' | string;
  total: number;
  items: ReceiptItem[];
  confidence: number;        // 0..1
}

export type ReceiptStatus = 'pending' | 'accepted' | 'rejected';

export interface ReceiptSubmission {
  id: string;
  status: ReceiptStatus;
  submittedAt: string;
  parsed?: ParsedReceipt;
  matchedPlaceId?: string;
  rejectReason?: ReceiptRejectReason;
  pendingReason?: ReceiptPendingReason;   // why it waits for a moderator
  earned?: { xp: number; stampId?: string; challengeIds: string[] };
}

export type ReceiptRejectReason =
  | 'unreadable' | 'duplicate' | 'not_partner' | 'too_old' | 'fraud'
  | 'daily_limit'   // too many uploads today (failed ones count too)
  | 'rate_limited'  // too many uploads this minute
  | 'not_image' | 'too_large'
  | 'unavailable'   // receipt reading is down for a while, try later
  | 'other';

export type ReceiptPendingReason =
  | 'unknown_merchant' | 'no_receipt_number' | 'no_date' | 'possible_duplicate' | 'large_amount';

// Check-in at a place by GPS. Business stamps come from receipts; every other place gives its stamp
// for being there. Without network the check-in waits on the device and goes out later.

export interface CheckinPosition {
  lat: number;
  lng: number;
  accuracyM: number;
  recordedAt: string;        // ISO time with offset, when the user was there
}

export type CheckinResult =
  | { status: 'accepted'; earned: { xp: number; stampId?: string; challengeIds: string[]; levelUp: boolean } }
  | { status: 'pending' }    // a moderator looks first (e.g. the position is exactly on the pin)
  | { status: 'queued' }     // no network; sent automatically later
  | { status: 'rejected'; reason: CheckinRejectReason; distanceM?: number; radiusM?: number };

export type CheckinRejectReason =
  | 'consent_required' | 'too_far' | 'low_accuracy' | 'already_today' | 'requires_purchase'
  | 'impossible_travel' | 'daily_limit' | 'too_old' | 'clock_wrong' | 'other';

/** Privacy policy the user must accept before the first check-in. */
export interface ConsentState {
  required: boolean;
  policyVersion: string;
  minAge: number;
}

export type NotificationKind =
  | 'receipt_approved' | 'receipt_rejected' | 'checkin_approved' | 'checkin_rejected'
  | 'route_starred' | 'route_hidden' | 'coupon_redeemed'
  | 'xp_adjusted' | 'reward_granted'  // the team changed XP or gave a reward
  | 'friend_request' | 'friend_accepted' | 'avatar_approved' | 'avatar_rejected' | 'comment_reply' | 'comment_hidden';

/** Something that happened while the user was away. Text is written by the app from kind + data. */
export interface AppNotification {
  id: string;
  kind: NotificationKind;
  refId: string | null;      // receipt, check-in, place or route it is about
  data: {
    businessName?: string;
    placeName?: string;
    placeId?: string;
    routeTitle?: string;
    rewardTitle?: string;
    xp?: number;
    levelUp?: boolean;
    level?: number;
    reason?: string;
    count?: number;
    amount?: number;         // xp_adjusted: can be negative
    name?: string;           // friend_*, comment_reply: who it was
    targetId?: string;       // comment_reply: the place the discussion is about
  };
  createdAt: string;
  read: boolean;
}

export interface NotificationPage {
  items: AppNotification[];
  unreadCount: number;
  nextBefore: string | null;  // pass back to load older ones
}

export type ReportReason = 'spam' | 'inappropriate' | 'wrong_location' | 'closed' | 'unsafe' | 'other';

/** A message from the team shown as a banner (festival news, closures). */
export interface Announcement {
  id: string;
  title: string;
  body?: string;
  linkUrl?: string;
}

/** Why XP was given (GET /me/xp-events). Reasons the app doesn't know yet show as "other". */
export type XpReason =
  | 'place_first_visit' | 'place_qr_bonus' | 'business_first_purchase' | 'return_purchase' | 'purchase'
  | 'challenge_completed' | 'admin_adjustment' | 'other';

export interface XpEvent {
  reason: XpReason;
  amount: number;
  createdAt: string;
}

/** A partner's discount that opens at an XP mark (GET /me/discounts). */
export interface LevelDiscount {
  id: string;
  businessId: string;
  businessName: string;
  percent: number;
  minXp: number;
  unlocked: boolean;
}
