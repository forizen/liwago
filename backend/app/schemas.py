"""Pydantic-схемы API. Входные схемы запрещают лишние поля (защита от mass assignment)."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints


class In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class L10n(Out):
    en: str | None
    ar: str | None = None


# ── Профиль ──
class MeOut(Out):
    id: uuid.UUID
    display_name: str
    role: str
    locale: str
    home_country: str | None
    offers_opt_in: bool
    is_anonymous: bool
    consent_required: bool  # true — показать политику конфиденциальности и POST /me/consent
    policy_version: str
    min_age: int
    avatar_url: str | None  # одобренная аватарка (её видят все)
    # Своё ещё не одобренное фото: видно только самому игроку — GET /me/avatar/pending с токеном.
    avatar_pending: bool


class ConsentIn(In):
    policy_version: str = Field(max_length=20)
    age_confirmed: Literal[True]  # «мне есть {min_age} лет» — без галочки нельзя


class MergeIn(In):
    anon_token: str = Field(min_length=8, max_length=4096)  # токен анонимной сессии, сохранённый до входа через Google/Apple


class MergeOut(Out):
    moved: dict[str, int]
    xp: int


class MeUpdate(In):
    display_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=40)] | None = None
    locale: Literal["en", "ar"] | None = None
    home_country: str | None = Field(None, pattern=r"^[A-Z]{2}$")
    offers_opt_in: bool | None = None


# ── Места ──
class LatLng(Out):
    lat: float
    lng: float


class PlaceMe(Out):
    visited: bool
    starred: bool


class BusinessInfo(Out):
    id: uuid.UUID
    phone: str | None
    whatsapp: str | None
    opening_hours: dict | None
    discount_tiers: list["DiscountTierOut"]


class PlaceOut(Out):
    id: uuid.UUID
    slug: str
    name: L10n
    category: str
    location: LatLng  # у закрытого секретного места — центр круга «где-то здесь», а не сама точка
    rarity: str
    xp_reward: int
    has_qr_bonus: bool
    requires_4x4: bool
    price_level: int | None
    cover_image_url: str | None  # null, если photos_locked или is_locked
    photos_locked: bool
    is_partner: bool
    label_color: str | None = None  # saffron | lagoon | rose | indigo | emerald; только у партнёра, иначе null
    stars_this_period: int
    map_icon: str | None  # fort | tower | dune | oasis | beach | museum | mosque | camels | cafe | market | park; null — по категории
    is_featured: bool     # показать на карте крупнее
    access_status: str    # open | seasonal | restricted | closed
    # Секретное место: required_xp > 0. is_locked — у игрока меньше XP и он тут не был: координаты примерные
    # (круг area_radius_m вокруг location), описания и фото нет, отметиться нельзя.
    required_xp: int
    is_locked: bool
    area_radius_m: int | None  # только у закрытых
    me: PlaceMe | None


class PlacePhotoOut(Out):
    url: str
    credit: str | None


class PlaceDetailOut(PlaceOut):
    description: L10n
    safety_note_en: str | None
    checkin_radius_m: int
    size: str  # small | large
    business: BusinessInfo | None
    photos: list[PlacePhotoOut]  # галерея (без обложки); [] — если фото закрыты
    access_note_en: str | None
    visit_duration_min: int | None
    opening_hours: dict | None  # места или бизнеса: {"mon": "09:00-18:00", "sat": "closed", "sun": "24h"}
    open_now: bool | None       # null — часы неизвестны
    how_to_get_en: str | None
    best_time_en: str | None
    facilities: list[str]       # parking | toilets | shade | mosque | fuel | food | water
    comments_count: int


class ItemsOut(BaseModel):
    items: list


# ── Прогресс ──
class StampOut(Out):
    type: Literal["place", "challenge"]
    id: uuid.UUID
    title: L10n
    image_url: str | None
    rarity: str
    earned_at: datetime | None = None


class RefOut(Out):
    id: uuid.UUID
    title: L10n


class ProgressUpdate(Out):
    xp_awarded: int
    xp_total: int
    level: int
    level_up: bool
    new_stamps: list[StampOut]
    completed_challenges: list[RefOut]
    unlocked_rewards: list[RefOut]


class LevelOut(Out):
    current: int
    current_min_xp: int
    next_min_xp: int | None


class PassportOut(Out):
    xp: int  # за текущий XP-год
    xp_year: str
    xp_resets_at: datetime
    level: LevelOut
    stats: dict[str, int | bool]
    stamps: list[StampOut]


class XpEventOut(Out):
    reason: str
    amount: int
    created_at: datetime


# ── Чекины ──
class CheckinIn(In):
    place_id: uuid.UUID
    lat: float = Field(ge=22, le=27)
    lng: float = Field(ge=51, le=57)
    accuracy_m: int = Field(ge=0, le=5000)
    qr_code: str | None = Field(None, min_length=6, max_length=64)  # код с QR-таблички, если сканировали
    # Когда человек был на месте — для офлайн-чекина, отправленного позже. Не указано — «сейчас».
    recorded_at: datetime | None = None


class CheckinOut(Out):
    checkin_id: uuid.UUID
    method: str
    distance_m: int
    status: Literal["accepted", "pending_review"] = "accepted"
    progress: ProgressUpdate | None  # null, пока чекин на модерации


class NotificationOut(Out):
    id: uuid.UUID
    kind: str          # receipt_approved | receipt_rejected | checkin_approved | checkin_rejected | route_starred | route_hidden | coupon_redeemed
    ref_id: uuid.UUID | None
    data: dict         # зависит от kind: xp_awarded, level_up, place_name, reason, count…
    created_at: datetime
    read: bool


class NotificationsOut(Out):
    items: list[NotificationOut]
    unread_count: int
    next_before: datetime | None  # для «загрузить ещё»: передать как ?before=


class UnreadOut(Out):
    unread_count: int


class ReadIn(In):
    ids: list[uuid.UUID] | None = Field(None, max_length=200)
    all: bool = False


class MyCheckinOut(Out):
    id: uuid.UUID
    place_id: uuid.UUID
    place_name: str
    status: str
    xp_awarded: int
    review_reason: str | None
    reviewed_at: datetime | None
    recorded_at: datetime


class CheckinReviewIn(In):
    approve: bool
    reason: Literal["fake_gps", "fraud", "other"] | None = None  # обязательно при отказе


class ModCheckinOut(Out):
    id: uuid.UUID
    user_id: uuid.UUID
    place_id: uuid.UUID
    place_name: str
    method: str
    lat: float
    lng: float
    accuracy_m: int
    distance_m: int
    recorded_at: datetime
    created_at: datetime
    flags: list[str]
    has_photo: bool
    status: str = "accepted"


# ── Чеки ──
class ReceiptItemOut(Out):
    name: str
    quantity: float | None = None
    total: float | None = None


class ReceiptOut(Out):
    """Номер чека пользователю не показываем."""

    id: uuid.UUID
    status: str
    business_id: uuid.UUID | None  # null — продавца не узнали, чек у модератора
    business_name: str | None
    merchant_name: str | None
    amount_fils: int
    purchased_at: datetime | None
    items: list[ReceiptItemOut]
    discovery_source: str | None
    xp_awarded: int  # 0, пока чек на проверке
    # pending_review: unknown_merchant | no_receipt_number | no_date; rejected: unreadable | not_partner | duplicate | fraud | other
    review_reason: str | None
    reviewed_at: datetime | None  # когда модератор принял решение (null — проверялся автоматически или ещё ждёт)
    created_at: datetime


class ReceiptUploadOut(Out):
    receipt: ReceiptOut
    progress: ProgressUpdate | None
    survey_pending: bool


class SurveyIn(In):
    discovery_source: Literal["app_map", "app_route", "app_ranking", "app_reward", "already_knew", "walk_in", "other"]


class ReviewIn(In):
    approve: bool
    reason: Literal["unreadable", "not_partner", "duplicate", "fraud", "other"] | None = None  # обязательно при отказе
    business_id: uuid.UUID | None = None  # при одобрении чека с нераспознанным продавцом — какой это бизнес


# ── Награды, скидки, коды ──
class RewardMe(Out):
    eligible: bool
    claimed: bool
    reasons: list[str]


class RewardOut(Out):
    id: uuid.UUID
    code: str
    kind: str
    title: L10n
    description_en: str | None
    image_url: str | None
    rarity: str
    business_id: uuid.UUID | None
    min_xp: int
    unlock_challenge: RefOut | None
    supply_total: int | None
    supply_remaining: int | None
    claimable_from: datetime | None
    claimable_until: datetime | None
    redeemable_from: datetime | None
    redeemable_until: datetime | None
    me: RewardMe | None


class UserRewardOut(Out):
    id: uuid.UUID
    reward: RewardOut
    serial_no: int | None
    status: Literal["claimed", "redeemed", "expired"]
    redeemable_now: bool
    claimed_at: datetime
    redeemed_at: datetime | None


class DiscountTierOut(Out):
    id: uuid.UUID
    min_xp: int
    percent: int
    title_en: str | None


class MyDiscountOut(Out):
    business_id: uuid.UUID
    business_name: str
    tier: DiscountTierOut
    unlocked: bool


class CardDiscount(Out):
    business_id: uuid.UUID
    business_name: str
    percent: int
    distance_m: int | None  # если передали lat/lng — список отсортирован от ближайшего


class CardCoupon(Out):
    user_reward_id: uuid.UUID
    title: str
    kind: str
    business_id: uuid.UUID | None
    business_name: str | None
    redeemable_now: bool
    redeemable_from: datetime | None


class CardOut(Out):
    """Личный QR пользователя. Фронт рисует qr_url как QR и обновляет его до qr_expires_at."""

    display_name: str
    level: int
    xp: int
    qr_token: str
    qr_url: str
    qr_expires_at: datetime
    server_time: datetime
    discounts: list[CardDiscount]
    coupons: list[CardCoupon]


class ScanOut(Out):
    """Что видит бизнес, отсканировав личный QR (без входа в аккаунт)."""

    customer_name: str
    level: int
    discounts: list[CardDiscount]
    coupons: list[CardCoupon]  # только те, что можно погасить сейчас
    expires_at: datetime


class ScanRedeemIn(In):
    user_reward_id: uuid.UUID


class ScanRedeemOut(Out):
    customer_name: str
    reward_title: str
    business_name: str | None
    redeemed_at: datetime


class ChallengeRequirementOut(Out):
    kind: str
    progress: int
    target: int


class ChallengeOut(Out):
    id: uuid.UUID
    code: str
    title: L10n
    description_en: str | None
    stamp_image_url: str | None
    xp_reward: int
    starts_at: datetime | None
    ends_at: datetime | None
    completed: bool
    completed_at: datetime | None
    requirements: list[ChallengeRequirementOut]


# ── Маршруты и рейтинги ──
class RouteOut(Out):
    id: uuid.UUID
    title: L10n
    description_en: str | None
    is_official: bool
    difficulty: str
    requires_4x4: bool
    estimated_duration_min: int | None
    cover_image_url: str | None
    distance_km: float | None
    distance_is_estimate: bool  # true — длина по прямым между остановками (дорожный расчёт ещё не готов или не удался)
    stops_count: int
    path: list[list[float]] = []  # [[lat, lng], …] остановок по порядку
    # Линия по дорогам [[lat, lng], …] через все остановки. null — рисовать прямыми по path
    # (ещё считается, роутер не ответил, или в маршруте закрытое для вас секретное место).
    road_path: list[list[float]] | None = None
    stars_this_period: int
    author_name: str | None  # null у официальных маршрутов
    status: str
    me: dict | None


class RouteStopOut(Out):
    position: int
    note_en: str | None = None
    place: PlaceOut
    # Участок от предыдущей остановки (у первой — null; null и когда дорожного расчёта нет).
    leg_km: float | None = None
    leg_min: int | None = None      # в пути, без времени на остановке
    leg_by_road: bool | None = None  # true — по дорогам, false — по песку, null — неизвестно (трек автора)
    leg_requires_4x4: bool | None = None
    dwell_min: int | None = None     # сколько заложено времени на этой остановке


class RouteDetailOut(RouteOut):
    stops: list[RouteStopOut]


class RankingItem(Out):
    rank: int
    id: uuid.UUID
    title: L10n
    stars: int


class RankingOut(Out):
    period: str
    period_starts_at: datetime
    period_ends_at: datetime
    items: list[RankingItem]


class SeasonOut(Out):
    code: str | None
    name_en: str | None
    phase: Literal["pre_festival", "festival", "post_festival", "off_season"]
    festival_starts_at: datetime | None
    festival_ends_at: datetime | None
    ranking_period: str


BusinessInfo.model_rebuild()


class RouteIn(In):
    title_en: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=120)]
    description_en: str | None = Field(None, max_length=2000)
    difficulty: Literal["easy", "moderate", "hard", "expert"] = "easy"
    requires_4x4: bool = False
    estimated_duration_min: int | None = Field(None, ge=10, le=2880)
    stops: list[uuid.UUID] = Field(min_length=2, max_length=30)  # id мест по порядку
    # Записанная поездка: [[lat, lng], …] или [[lat, lng, unix_сек], …]. Станет линией маршрута;
    # км и время — по ней. Должна пройти не дальше 1 км от каждой остановки, по порядку.
    track: list[Annotated[list[float], Field(min_length=2, max_length=3)]] | None = Field(None, max_length=10_000)


class RouteUpdate(In):
    title_en: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=120)] | None = None
    description_en: str | None = Field(None, max_length=2000)
    difficulty: Literal["easy", "moderate", "hard", "expert"] | None = None
    requires_4x4: bool | None = None
    estimated_duration_min: int | None = Field(None, ge=10, le=2880)
    stops: list[uuid.UUID] | None = Field(None, min_length=2, max_length=30)
    # Записанная поездка: [[lat, lng], …] или [[lat, lng, unix_сек], …]. Станет линией маршрута;
    # км и время — по ней. Должна пройти не дальше 1 км от каждой остановки, по порядку.
    track: list[Annotated[list[float], Field(min_length=2, max_length=3)]] | None = Field(None, max_length=10_000)
