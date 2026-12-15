// Builds seed/content.json from the team's tables in this folder:
//   places.csv       — Серёга's 27 points + Артём's 9 (id,name,category,lat,lon,confidence,requires_4x4,family)
//   routes.csv       — Артём's routes (id,name,category,distance_km,driving_min,duration_min,difficulty,requires_4x4,family)
//   route_stops.csv  — route_id,place_id,stop_order,required
// Run:  node seed/source/build_content.mjs   (from backend/), then  uv run python -m scripts.seed
//
// Kept from the demo content on purpose: the secret place (onboarding and the "hidden photos" mechanic) and the two
// fictional businesses (receipts, discounts, the return coupon). Seasons, rewards and users stay as they were.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const contentFile = path.join(here, '..', 'content.json')
const content = JSON.parse(fs.readFileSync(contentFile, 'utf8'))

function csv(file) {
  const [head, ...rows] = fs.readFileSync(path.join(here, file), 'utf8').trim().split(/\r?\n/)
  const keys = head.split(',')
  return rows.filter(Boolean).map((row) => Object.fromEntries(row.split(',').map((value, i) => [keys[i], value.trim()])))
}

export const slugOf = (name) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

// The backend knows: attraction, viewpoint, camping, cafe, restaurant, workshop, shop, activity, heritage.
const categoryOf = {
  attraction: 'attraction', viewpoint: 'viewpoint', activity: 'activity', heritage: 'heritage', landmark: 'attraction',
  beach: 'attraction', mangrove: 'attraction', park: 'attraction', wildlife: 'attraction', transport: 'attraction', market: 'shop',
}
// Big open places get the wide check-in radius.
const large = new Set(['beach', 'mangrove', 'park', 'wildlife'])
// Harder to reach or one of a kind: worth more on the passport.
const rarityById = { 1: 'legendary', 2: 'rare', 17: 'rare', 25: 'rare', 27: 'rare', 30: 'rare', 31: 'rare' }
// Starter base (future "Liwa Basic" route): these three alone give level 3 (4000 XP), where the summer dates box
// unlocks. Their XP is fixed here instead of rarity + distance bonus (rules.toml [xp]).
const xpBySlug = { 'tal-moreeb': 2000, 'liwa-village': 1500, 'liwa-sign': 1500 }

const places = csv('places.csv').map((p) => {
  const category = categoryOf[p.category]
  if (!category) throw new Error(`Unknown category "${p.category}" for ${p.name}`)
  return {
    slug: slugOf(p.name),
    name_en: p.name,
    category,
    size: large.has(p.category) || p.id === '1' ? 'large' : 'small',
    lat: Number(p.lat),
    lng: Number(p.lon),
    rarity: rarityById[p.id] ?? 'common',
    // "partial" (Tal Moreeb): the hill climb itself needs a 4x4, so say so.
    requires_4x4: p.requires_4x4 === 'yes' || p.requires_4x4 === 'partial',
    status: 'published',
    ...(xpBySlug[slugOf(p.name)] != null && { xp_reward: xpBySlug[slugOf(p.name)] }),
    _id: p.id,
  }
})
const slugById = new Map(places.map((p) => [p._id, p.slug]))

const kept = ['mirage-hollow', 'oasis-date-cafe', 'sadu-weaving-workshop'].map((slug) => {
  const place = content.places.find((p) => p.slug === slug)
  if (!place) throw new Error(`Demo place ${slug} is missing from content.json`)
  return place
})

// Real partners who agreed to join (Артём's calls, 13–14 Dec 2026). Coordinates, phone and receipt name from their
// Google Maps listings. Discounts: the owner offered 15–20 %; the levels below are our pick, confirm with him.
// Receipt names sit on one branch only: the same name on two businesses would send every receipt to a moderator.
const liwaDatesTiers = [
  { min_xp: 4000, percent: 15, title_en: '15% for Level 3+' },
  { min_xp: 15000, percent: 20, title_en: '20% for Level 5+' },
]
const partners = [
  {
    slug: 'liwa-dates-store-madinat-zayed',
    name_en: 'Liwa Dates, Madinat Zayed',
    name_ar: 'تمور ليوا، مدينة زايد',
    category: 'shop',
    size: 'small',
    lat: 23.6318125,
    lng: 53.7119375,
    rarity: 'common',
    requires_4x4: false,
    status: 'published',
    description_en: 'Liwa dates from a local date packing and trading company. A LiwaGo partner: show your level at the till for a discount.',
    business: {
      receipt_names: ['Liwa Dates Store', 'Liwa Dates for Dates Packing and Trading', 'متجر تمور ليوا'],
      phone: '+971503802601',
      label_color: 'saffron',
      discount_tiers: liwaDatesTiers,
    },
  },
  {
    slug: 'liwa-dates-store-liwa',
    name_en: 'Liwa Dates, Liwa',
    name_ar: 'تمور ليوا، ليوا',
    category: 'shop',
    size: 'small',
    lat: 23.1366813,
    lng: 53.7988381,
    rarity: 'common',
    requires_4x4: false,
    status: 'published',
    description_en: 'The Liwa branch of Liwa Dates Store. A LiwaGo partner: show your level at the till for a discount.',
    business: {
      receipt_names: [],
      label_color: 'saffron',
      discount_tiers: liwaDatesTiers,
    },
  },
  // Артём, 14 Dec. A resort with an Arabic restaurant and café; the discount is not agreed yet, so no tiers.
  {
    slug: 'alartaa-resort',
    name_en: 'Alartaa Resort',
    name_ar: 'منتجع الأرطى',
    category: 'restaurant',
    size: 'small',
    lat: 23.1282924,
    lng: 53.681424,
    rarity: 'common',
    requires_4x4: false,
    status: 'published',
    description_en: 'A resort in Liwa with an Arabic restaurant and café open to visitors. A LiwaGo partner.',
    business: {
      receipt_names: ['Alartaa Resort', 'منتجع الأرطى', 'Alartaa Restaurant and Cafe', 'مطعم وكافيه الآرطى'],
      phone: '+971501351118',
      label_color: 'saffron',
      discount_tiers: [],
    },
  },
]

const stops = csv('route_stops.csv')
const routes = csv('routes.csv').map((r) => {
  const ordered = stops.filter((s) => s.route_id === r.id).sort((a, b) => Number(a.stop_order) - Number(b.stop_order))
  const missing = ordered.filter((s) => !slugById.has(s.place_id))
  for (const s of missing) {
    if (s.required === 'true') throw new Error(`Route ${r.name}: required stop ${s.place_id} is not in places.csv`)
    console.warn(`Route ${r.name}: skipping optional stop ${s.place_id} (not in places.csv)`)
  }
  return {
    title_en: r.name,
    difficulty: r.difficulty,
    estimated_duration_min: Number(r.duration_min),
    requires_4x4: r.requires_4x4 === 'yes',
    is_official: true,
    // TODO(backend): the route has no distance_km / driving_min yet (${r.distance_km} km, ${r.driving_min} min driving).
    stops: ordered.filter((s) => slugById.has(s.place_id)).map((s) => slugById.get(s.place_id)),
  }
})

// The route challenge followed the old demo route; it now follows the Liwa Fort Trail.
const challenges = content.challenges.map((c) => {
  if (c.code !== 'oasis-loop') return c
  const trail = routes.find((r) => r.title_en === 'Liwa Fort Trail')
  return {
    ...c,
    title_en: 'Liwa Fort Trail',
    description_en: 'Visit every stop of the Liwa Fort Trail.',
    requirements: [{ kind: 'visit_places', count: trail.stops.length, route: 'Liwa Fort Trail' }],
  }
})

content._note = 'Places: the team\'s 36 real points (seed/source/places.csv). Routes: seed/source/routes.csv + route_stops.csv. '
  + 'Mirage Hollow and the two businesses are still demo content; Liwa Dates Store (two branches) is a real partner. Rebuild: node seed/source/build_content.mjs'
content.places = [...places.map(({ _id, ...p }) => p), ...kept, ...partners]
content.routes = routes
content.challenges = challenges
fs.writeFileSync(contentFile, JSON.stringify(content, null, 2) + '\n')
console.log(`content.json: ${content.places.length} places, ${routes.length} routes`)
