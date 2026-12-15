import type {
  BusinessInfo, Challenge, Offer, ParsedReceipt, Place, PlaceCategory, ReceiptItem, ReceiptSubmission,
  Reward, Route, Stamp, UserProfile,
} from '../../types'

export interface LocalizedText {
  en: string
  ar: string
  ru: string
}

type LocalizedFields<T, K extends keyof T> = Omit<T, K> & { [Field in K]: LocalizedText }

type MockBusiness = Omit<BusinessInfo, 'offer'> & { offer?: LocalizedFields<Offer, 'title'> }
export type MockPlace = LocalizedFields<Omit<Place, 'business'>, 'name' | 'description'> & { business?: MockBusiness }
type MockUser = LocalizedFields<Omit<UserProfile, 'level'>, 'name'> & { level: LocalizedFields<UserProfile['level'], 'name'> }
type MockRoute = LocalizedFields<Omit<Route, 'author' | 'description'>, 'title'> & {
  author: LocalizedFields<Route['author'], 'name'>
  description?: LocalizedText
}
type MockParsedReceipt = LocalizedFields<Omit<ParsedReceipt, 'items'>, 'merchantName'> & { items: LocalizedFields<ReceiptItem, 'name'>[] }
export type MockReceipt = Omit<ReceiptSubmission, 'parsed'> & { parsed?: MockParsedReceipt }

const image = (id: string) => `https://picsum.photos/seed/${id}/600/400`

interface PlaceSeed {
  id: string
  name: LocalizedText
  category: PlaceCategory
  description: LocalizedText
  lat: number
  lng: number
  requires4x4?: boolean
  requiredXp?: number
  business?: MockBusiness
  votes: number
}

const placeSeeds: PlaceSeed[] = [
  { id: 'place-moreeb', name: { en: 'Moreeb Dune', ar: 'تل مرعب', ru: 'Дюна Мориб' }, category: 'attraction', description: { en: 'A landmark dune south of Mezairaa.', ar: 'كثيب رملي بارز جنوب مزيرعة.', ru: 'Знаменитая дюна к югу от Мезайраа.' }, lat: 22.980, lng: 53.784, requires4x4: true, votes: 168 },
  { id: 'place-fort', name: { en: 'Liwa Fort', ar: 'حصن ليوا', ru: 'Форт Ливы' }, category: 'attraction', description: { en: 'A traditional desert fort near the oasis settlements.', ar: 'حصن صحراوي تقليدي قرب قرى الواحة.', ru: 'Традиционный пустынный форт рядом с поселениями оазиса.' }, lat: 23.130, lng: 53.797, votes: 103 },
  { id: 'place-oasis', name: { en: 'Liwa Date Palm Oasis', ar: 'واحة نخيل ليوا', ru: 'Финиковый оазис Ливы' }, category: 'attraction', description: { en: 'Date palm groves along the Liwa crescent.', ar: 'بساتين نخيل التمر على امتداد هلال ليوا.', ru: 'Рощи финиковых пальм вдоль полумесяца Ливы.' }, lat: 23.113, lng: 53.758, votes: 91 },
  { id: 'place-mezairaa', name: { en: 'Mezairaa Village', ar: 'قرية مزيرعة', ru: 'Деревня Мезайраа' }, category: 'attraction', description: { en: 'An oasis town at the center of the crescent.', ar: 'بلدة في واحة وسط هلال ليوا.', ru: 'Поселение в оазисе в центре полумесяца Ливы.' }, lat: 23.143, lng: 53.787, votes: 72 },
  { id: 'place-sunset-ridge', name: { en: 'Sunset Ridge', ar: 'حافة الغروب', ru: 'Гребень заката' }, category: 'secret', description: { en: 'A sandy ridge overlooking the western dunes.', ar: 'حافة رملية تطل على الكثبان الغربية.', ru: 'Песчаный гребень с видом на западные дюны.' }, lat: 23.018, lng: 53.720, requires4x4: true, requiredXp: 1000, votes: 44 },
  { id: 'place-palm-trail', name: { en: 'Hidden Palm Trail', ar: 'درب النخيل الخفي', ru: 'Тайная пальмовая тропа' }, category: 'secret', description: { en: 'A quiet trail between date palm groves.', ar: 'درب هادئ بين بساتين نخيل التمر.', ru: 'Тихая тропа между финиковыми рощами.' }, lat: 23.137, lng: 53.870, requiredXp: 2500, votes: 32 },
  { id: 'place-star-basin', name: { en: 'Starlight Basin', ar: 'منخفض النجوم', ru: 'Звёздная котловина' }, category: 'secret', description: { en: 'A remote hollow surrounded by dunes.', ar: 'منخفض بعيد تحيط به الكثبان.', ru: 'Уединённая впадина среди дюн.' }, lat: 22.960, lng: 53.903, requires4x4: true, requiredXp: 5000, votes: 18 },
  {
    id: 'place-palm-cafe', name: { en: 'Palm Shade Café', ar: 'مقهى ظل النخيل', ru: 'Кафе «В тени пальм»' }, category: 'business',
    description: { en: 'Arabic coffee, dates, and light snacks in Mezairaa.', ar: 'قهوة عربية وتمور ووجبات خفيفة في مزيرعة.', ru: 'Арабский кофе, финики и лёгкие закуски в Мезайраа.' }, lat: 23.141, lng: 53.785, votes: 81,
    business: { kind: 'cafe', priceRange: 1, offer: { id: 'offer-palm-cafe', title: { en: '10% off coffee for passport holders', ar: 'خصم 10٪ على القهوة لحاملي الجواز', ru: 'Скидка 10% на кофе по паспорту LiwaGo' }, offSeasonOnly: false } },
  },
  {
    id: 'place-liwa-kitchen', name: { en: 'Liwa Kitchen', ar: 'مطبخ ليوا', ru: 'Кухня Ливы' }, category: 'business',
    description: { en: 'A neighborhood restaurant serving Emirati dishes.', ar: 'مطعم محلي يقدم أطباقاً إماراتية.', ru: 'Местный ресторан эмиратской кухни.' }, lat: 23.145, lng: 53.792, votes: 64,
    business: { kind: 'restaurant', priceRange: 2, offer: { id: 'offer-liwa-kitchen', title: { en: 'Complimentary dates with a main course', ar: 'تمور مجانية مع الطبق الرئيسي', ru: 'Финики в подарок к основному блюду' }, offSeasonOnly: false } },
  },
  {
    id: 'place-dune-workshop', name: { en: 'Dune Line Workshop', ar: 'ورشة خط الكثبان', ru: 'Мастерская «Линия дюн»' }, category: 'business',
    description: { en: 'A local workshop for off-road vehicle checks.', ar: 'ورشة محلية لفحص مركبات الدفع الرباعي.', ru: 'Местная мастерская по диагностике внедорожников.' }, lat: 23.151, lng: 53.789, votes: 28,
    business: { kind: 'workshop', priceRange: 3, offer: { id: 'offer-dune-workshop', title: { en: '15% off an off-road inspection after the festival', ar: 'خصم 15٪ على فحص مركبة دفع رباعي بعد المهرجان', ru: 'Скидка 15% на диагностику внедорожника после фестиваля' }, offSeasonOnly: true } },
  },
  {
    id: 'place-camp-shop', name: { en: 'Crescent Camp Supply', ar: 'متجر لوازم تخييم الهلال', ru: 'Турмагазин «Полумесяц»' }, category: 'business',
    description: { en: 'A camping shop stocking supplies for overnight trips.', ar: 'متجر لمستلزمات التخييم والمبيت في الصحراء.', ru: 'Магазин снаряжения для походов с ночёвкой.' }, lat: 23.147, lng: 53.802, votes: 37,
    business: { kind: 'shop', priceRange: 2, offer: { id: 'offer-camp-shop', title: { en: '10% off camping lanterns', ar: 'خصم 10٪ على فوانيس التخييم', ru: 'Скидка 10% на туристические фонари' }, offSeasonOnly: false } },
  },
  { id: 'place-crescent-camp', name: { en: 'Crescent Dunes Camp', ar: 'مخيم كثبان الهلال', ru: 'Лагерь «Дюны Полумесяца»' }, category: 'camp', description: { en: 'An overnight camp on the edge of the dunes.', ar: 'مخيم للمبيت عند أطراف الكثبان.', ru: 'Лагерь для ночёвки на краю дюн.' }, lat: 23.046, lng: 53.821, votes: 52 },
]

export const user: MockUser = {
  id: 'user-desert-explorer',
  name: { en: 'Noor Al Mansoori', ar: 'نور المنصوري', ru: 'Нур Аль-Мансури' },
  xp: 3500,
  level: { name: { en: 'Desert Explorer', ar: 'مستكشف الصحراء', ru: 'Исследователь пустыни' }, minXp: 1500, nextLevelXp: 5000 },
  points: 180,
  stats: { placesVisited: 4, receiptsAccepted: 1, routesCompleted: 1 },
  avatarPending: false,
  verified: true,
}

// Map miniatures: landmarks by us, one paid business to show the paid tier.
// Prototype landmark photos from Wikimedia Commons (free licences, credited in the place card).
const commons = (path: string, file: string) => `https://upload.wikimedia.org/wikipedia/commons/thumb/${path}/${file}/330px-${file}`  // Wikimedia serves only standard thumb widths (250, 330, 500…)
const highlights: Record<string, Place['highlight']> = {
  'place-moreeb': { miniature: 'dune', paid: false, photoCredit: 'Zamir, public domain' },
  'place-fort': { miniature: 'fort', paid: false, photoCredit: 'Abu Isa, CC0' },
  'place-oasis': { miniature: 'palms', paid: false, photoCredit: 'Josephyousry, CC BY-SA 4.0' },
  'place-palm-cafe': { miniature: 'cafe', paid: true, labelColor: 'lagoon' },
}
const landmarkPhotos: Record<string, string> = {
  'place-moreeb': commons('7/75', 'Moreeb_dunes.jpg'),
  'place-fort': commons('4/4d', 'Liwa_Fort_1.jpg'),
  'place-oasis': commons('d/de', 'Liwa_Oasis_palm_trees_with_the_desert_view.jpg'),
}

export const places: MockPlace[] = placeSeeds.map((seed) => {
  const { id, name, category, description, lat, lng, requires4x4 = false, requiredXp = 0, business } = seed
  return {
    id,
    name,
    category,
    description,
    location: { lat, lng },
    photos: [landmarkPhotos[id] ?? image(id)],
    requires4x4,
    requiredXp,
    isLocked: category === 'secret' && user.xp < requiredXp,
    ...(business && { business }),
    ...((category === 'attraction' || category === 'business') && { stampId: id.replace('place-', 'stamp-') }),
    ...(highlights[id] && { highlight: highlights[id] }),
  }
})

export const placeVotes = new Map(placeSeeds.map(({ id, votes }) => [id, votes]))
export const cafe = places.find(({ business }) => business?.kind === 'cafe')!

const collectedAt = new Map([
  ['place-moreeb', '2026-12-03T08:10:00Z'],
  ['place-fort', '2026-12-04T07:15:00Z'],
  ['place-oasis', '2026-12-04T09:00:00Z'],
  ['place-liwa-kitchen', '2026-12-05T12:15:00Z'],
])

export const stamps: LocalizedFields<Stamp, 'name'>[] = places.flatMap(({ id, name, stampId }) => {
  if (!stampId) return []
  const date = collectedAt.get(id)
  return [{ id: stampId, name, imageUrl: image(stampId), placeId: id, ...(date && { collectedAt: date }) }]
})

export const tasteChallengeId = 'challenge-taste'
export const challenges: LocalizedFields<Challenge, 'title' | 'description'>[] = [
  { id: tasteChallengeId, title: { en: 'Taste of Liwa', ar: 'نكهات ليوا', ru: 'Вкус Ливы' }, description: { en: 'Try three local food and drink stops.', ar: 'جرّب المأكولات والمشروبات في ثلاثة أماكن محلية.', ru: 'Попробуй еду и напитки в трёх местных заведениях.' }, progress: 2, target: 3, xpReward: 500, completed: false },
  { id: 'challenge-heritage', title: { en: 'Oasis Heritage', ar: 'تراث الواحة', ru: 'Наследие оазиса' }, description: { en: 'Visit three heritage places.', ar: 'زُر ثلاثة مواقع تراثية.', ru: 'Посети три исторических места.' }, progress: 2, target: 3, xpReward: 750, completed: false },
  { id: 'challenge-dunes', title: { en: 'Into the Dunes', ar: 'إلى الكثبان', ru: 'Навстречу дюнам' }, description: { en: 'Visit Moreeb Dune.', ar: 'زُر تل مرعب.', ru: 'Посети дюну Мориб.' }, progress: 1, target: 1, xpReward: 500, completed: true },
  { id: 'challenge-camp', title: { en: 'Under the Stars', ar: 'تحت النجوم', ru: 'Под звёздами' }, description: { en: 'Visit a desert camp.', ar: 'زُر مخيماً في الصحراء.', ru: 'Посети лагерь в пустыне.' }, progress: 0, target: 1, xpReward: 1000, completed: false },
]

const rewardSeeds: LocalizedFields<Omit<Reward, 'imageUrl'>, 'title' | 'unlockCondition'>[] = [
  { id: 'reward-dune', title: { en: 'Moreeb Dune Sticker', ar: 'ملصق تل مرعب', ru: 'Наклейка «Дюна Мориб»' }, kind: 'sticker', rarity: 'common', state: 'redeemed', unlockCondition: { en: 'Visit Moreeb Dune', ar: 'زيارة تل مرعب', ru: 'Посети дюну Мориб' }, offSeasonOnly: false },
  { id: 'reward-coffee', title: { en: 'Arabic Coffee Tasting', ar: 'تذوق القهوة العربية', ru: 'Дегустация арабского кофе' }, kind: 'offer', rarity: 'common', state: 'available', unlockCondition: { en: 'Reach 100 XP', ar: 'اجمع 100 نقطة خبرة', ru: 'Набери 100 XP' }, offSeasonOnly: false },
  { id: 'reward-oasis', title: { en: 'Liwa Oasis Sticker', ar: 'ملصق واحة ليوا', ru: 'Наклейка «Оазис Ливы»' }, kind: 'sticker', rarity: 'rare', state: 'available', unlockCondition: { en: 'Collect four stamps', ar: 'اجمع أربعة أختام', ru: 'Собери четыре штампа' }, offSeasonOnly: false },
  { id: 'reward-weekend-meal', title: { en: 'Oasis Weekend Meal Offer', ar: 'عرض وجبة نهاية الأسبوع في الواحة', ru: 'Предложение на обед в оазисе' }, kind: 'offer', rarity: 'rare', state: 'locked', unlockCondition: { en: 'Reach 500 XP', ar: 'اجمع 500 نقطة خبرة', ru: 'Набери 500 XP' }, offSeasonOnly: true },
  { id: 'reward-starlight', title: { en: 'Starlight Basin Sticker', ar: 'ملصق منخفض النجوم', ru: 'Наклейка «Звёздная котловина»' }, kind: 'sticker', rarity: 'legendary', state: 'locked', unlockCondition: { en: 'Visit Starlight Basin', ar: 'زيارة منخفض النجوم', ru: 'Посети Звёздную котловину' }, offSeasonOnly: false },
  { id: 'reward-camp-night', title: { en: 'Desert Camp Night Offer', ar: 'عرض مبيت في مخيم صحراوي', ru: 'Предложение на ночь в пустынном лагере' }, kind: 'offer', rarity: 'legendary', state: 'locked', unlockCondition: { en: 'Reach 750 XP', ar: 'اجمع 750 نقطة خبرة', ru: 'Набери 750 XP' }, offSeasonOnly: true },
]

export const rewards: LocalizedFields<Reward, 'title' | 'unlockCondition'>[] = rewardSeeds.map((reward) => ({ ...reward, imageUrl: image(reward.id) }))

const stops = (...ids: string[]): Route['stops'] => ids.map((placeId, index) => ({ order: index + 1, placeId }))

export const routes: MockRoute[] = [
  {
    id: 'route-oasis-morning', title: { en: 'Oasis Morning', ar: 'صباح الواحة', ru: 'Утро в оазисе' }, duration: '3h', durationMin: 180, difficulty: 'easy',
    description: { en: 'Village lanes, coffee in the palm shade and a walk through the date groves. An easy start.', ar: 'أزقة القرية وقهوة في ظل النخيل ونزهة بين بساتين التمر. بداية سهلة.', ru: 'Улочки деревни, кофе в тени пальм и прогулка по финиковым рощам. Лёгкое начало.' },
    author: { type: 'official', name: { en: 'LiwaGo', ar: 'LiwaGo', ru: 'LiwaGo' } }, votes: 32,
    stops: stops('place-mezairaa', 'place-palm-cafe', 'place-oasis'),
  },
  {
    id: 'route-crescent-day', title: { en: 'Liwa Crescent Day', ar: 'يوم في هلال ليوا', ru: 'День в полумесяце Ливы' }, duration: '1day', durationMin: 480, difficulty: 'medium', requires4x4: true,
    description: { en: 'From the fort to the tallest dune, lunch on the way and sunset from the ridge.', ar: 'من الحصن إلى أعلى كثيب، غداء في الطريق وغروب من الحافة.', ru: 'От форта к самой высокой дюне, обед по пути и закат с гребня.' },
    author: { type: 'official', name: { en: 'LiwaGo', ar: 'LiwaGo', ru: 'LiwaGo' } }, votes: 25,
    stops: stops('place-fort', 'place-liwa-kitchen', 'place-moreeb', 'place-sunset-ridge'),
  },
  {
    id: 'route-dune-weekend', title: { en: 'Dunes After Dark', ar: 'الكثبان بعد حلول الظلام', ru: 'Дюны после заката' }, duration: 'weekend', durationMin: 1800, difficulty: 'hard', requires4x4: true,
    description: { en: 'Two days deep in the sand: gear up, camp under the stars and find the hidden basin.', ar: 'يومان في عمق الرمال: جهّز عدتك وخيّم تحت النجوم وابحث عن المنخفض الخفي.', ru: 'Два дня в глубине песков: снаряжение, ночёвка под звёздами и поиск скрытой котловины.' },
    author: { type: 'user', name: { en: 'Mariam Al Dhaheri', ar: 'مريم الظاهري', ru: 'Марьям Аль-Дахери' } }, votes: 18,
    stops: stops('place-dune-workshop', 'place-camp-shop', 'place-moreeb', 'place-crescent-camp', 'place-star-basin'),
  },
]

const acceptedAt = '2026-12-05T12:15:00Z'

export const receipts: MockReceipt[] = [
  {
    id: 'receipt-liwa-kitchen', status: 'accepted', submittedAt: acceptedAt,
    matchedPlaceId: 'place-liwa-kitchen',
    parsed: {
      receiptId: 'LK-105', merchantName: { en: 'Liwa Kitchen', ar: 'مطبخ ليوا', ru: 'Кухня Ливы' }, date: acceptedAt, currency: 'AED',
      total: 55, confidence: 0.96,
      items: [
        { name: { en: 'Chicken machboos', ar: 'مجبوس الدجاج', ru: 'Мачбус с курицей' }, quantity: 1, unitPrice: 45, total: 45 },
        { name: { en: 'Karak', ar: 'كرك', ru: 'Чай карак' }, quantity: 2, unitPrice: 5, total: 10 },
      ],
    },
    earned: { xp: 500, stampId: 'stamp-liwa-kitchen', challengeIds: [tasteChallengeId] },
  },
  {
    id: 'receipt-liwa-kitchen-duplicate', status: 'rejected',
    submittedAt: '2026-12-05T12:30:00Z', matchedPlaceId: 'place-liwa-kitchen', rejectReason: 'duplicate',
  },
]
