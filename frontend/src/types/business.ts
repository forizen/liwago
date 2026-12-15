// Business cabinet: what an owner or a cashier of a partner business sees. Mirrors docs/data-model.md, "Business cabinet".

import type { PartnerColor } from './domain';

export type BusinessRole = 'owner' | 'cashier';

export interface MyBusiness {
  id: string;
  placeId: string;
  slug: string;
  name: string;
  category: string;
  status: string;
  role: BusinessRole;
}

export interface MyBusinesses {
  items: MyBusiness[];
  levelThresholds: number[];  // XP to reach level 1, 2, 3…; tiers are shown as levels, not XP
}

export interface DiscountTier {
  minXp: number;
  percent: number;
}

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type OpeningHours = Partial<Record<Weekday, string>>;

export interface BusinessProfile {
  id: string;
  slug: string;
  name: string;
  description?: string;
  coverImageUrl?: string;
  category: string;
  status: string;
  role: BusinessRole;
  trn?: string;
  receiptNames: string[];
  phone?: string;
  whatsapp?: string;
  openingHours: OpeningHours;
  labelColor?: PartnerColor; // the colour of the name label on the guests' map; absent: the default label
  discountTiers: DiscountTier[];
}

export interface ContactsUpdate {
  phone: string | null;
  whatsapp: string | null;
  openingHours: OpeningHours | null;
  labelColor?: PartnerColor | null; // undefined: leave as is; null: back to the default label
}

export type DiscoverySource = 'app_map' | 'app_route' | 'app_ranking' | 'app_reward' | 'already_knew' | 'walk_in' | 'other' | 'not_answered';

/** Money is null when fewer than 3 different guests are behind it: the backend hides small groups. */
export interface StatsSummary {
  receipts: number;
  customers: number;
  returningCustomers: number;
  revenueAed: number | null;
  avgCheckAed: number | null;
  couponsRedeemed: number;
}

export interface DiscountsSummary {
  count: number;
  customers: number;
  avgPercent: number | null;
  withBill: number;
  totalAed: number | null;
}

export interface StatsDay {
  day: string;               // YYYY-MM-DD, Dubai time
  receipts: number | null;   // null: hidden, too few guests that day
  revenueAed: number | null;
}

export interface BusinessStats {
  from: string;
  to: string;
  summary: StatsSummary;
  discounts: DiscountsSummary;
  daily: StatsDay[];
  sources: { source: DiscoverySource; receipts: number }[];
  topItems: { item: string; quantity: number }[];  // item "other" merges the small ones
  delta?: { receipts: number | null; customers: number | null; revenueAed: number | null; discounts: number | null };
}

export interface BusinessCoupon {
  id: string;
  title: string;
  totalSupply: number | null;
  issued: number;
  redeemed: number;
  redeemableFrom?: string;
  redeemableUntil?: string;
  status: string;
}

export type BusinessEventKind =
  | 'coupon_redeemed' | 'discount_applied'
  | 'profile_updated' | 'tiers_updated'
  | 'member_joined' | 'member_removed' | 'member_role_changed'
  | 'content_submitted' | 'content_approved' | 'content_rejected';

export interface BusinessEvent {
  id: string;
  kind: BusinessEventKind;
  at: string;
  actor?: string;
  data: Record<string, unknown>;
}

export interface BusinessEventsPage {
  items: BusinessEvent[];
  nextBefore?: string;
}

export interface BusinessMember {
  userId: string;
  name: string;
  role: BusinessRole;
  joinedAt: string;
  isMe: boolean;
}

export interface BusinessInvite {
  code: string;              // shown once
  role: BusinessRole;
  expiresAt: string;
}

export interface ContentSubmission {
  id: string;
  kind: 'photo' | 'description';
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  descriptionEn?: string;
  descriptionAr?: string;
  hasImage: boolean;
  rejectReason?: string;
  createdAt: string;
}

export interface BusinessContent {
  current: { coverImageUrl?: string; descriptionEn?: string; descriptionAr?: string };
  items: ContentSubmission[];
}

/** The cashier tapped "Discount applied" after scanning a guest. */
export interface AppliedDiscount {
  percent: number;
  billAed: number | null;
  discountAed: number | null;
}
