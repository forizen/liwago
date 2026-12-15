import type { LevelDiscount, Place } from '../../types'

/** A partner discount placed on the level ladder. */
export interface Perk extends LevelDiscount {
  /** The level whose XP opens it. */
  level: number
  /** The partner's place, for its photo and page (matched by name: a business is named after its place). */
  place?: Place
  /** The partner's discount before this one: this perk raises it. Absent: a new partner. */
  was?: number
}

/** A level on the ladder with everything it opens. */
export interface LevelStop {
  level: number
  minXp: number
  perks: Perk[]
}

/** What a partner gives you today, and what it gives later. */
export interface Deal {
  businessId: string
  businessName: string
  place?: Place
  percent: number
  next?: Perk
}

/** Level for an amount of XP: how many thresholds it has passed (the first is always 0). */
export function levelAt(thresholds: number[], xp: number): number {
  return Math.max(1, thresholds.filter((min) => xp >= min).length)
}

/** Every discount with its level, its place, and the percent it raises (if it does). */
export function toPerks(discounts: LevelDiscount[], thresholds: number[], places: Place[]): Perk[] {
  const byName = new Map(places.map((place) => [place.name.trim().toLowerCase(), place]))
  const best = new Map<string, number>()
  return [...discounts]
    .sort((a, b) => a.minXp - b.minXp || a.percent - b.percent)
    .map((discount) => {
      const was = best.get(discount.businessId)
      best.set(discount.businessId, Math.max(was ?? 0, discount.percent))
      const place = byName.get(discount.businessName.trim().toLowerCase())
      return { ...discount, level: levelAt(thresholds, discount.minXp), ...(place && { place }), ...(was !== undefined && { was }) }
    })
}

/** The ladder: every level, each with the perks that open on it, the biggest first. */
export function toStops(thresholds: number[], perks: Perk[]): LevelStop[] {
  return thresholds.map((minXp, index) => ({
    level: index + 1,
    minXp,
    perks: perks.filter((perk) => perk.level === index + 1).sort((a, b) => b.percent - a.percent),
  }))
}

/** The partners whose discount is open to you, the biggest first, each with its next step up. */
export function toDeals(perks: Perk[], xp: number): Deal[] {
  const deals = new Map<string, Deal>()
  for (const perk of perks) {
    if (perk.minXp > xp) continue
    const deal = deals.get(perk.businessId)
    if (!deal || perk.percent > deal.percent) {
      deals.set(perk.businessId, { businessId: perk.businessId, businessName: perk.businessName, place: perk.place, percent: perk.percent })
    }
  }
  for (const deal of deals.values()) {
    deal.next = perks.find((perk) => perk.businessId === deal.businessId && perk.minXp > xp && perk.percent > deal.percent)
  }
  return [...deals.values()].sort((a, b) => b.percent - a.percent || a.businessName.localeCompare(b.businessName))
}
