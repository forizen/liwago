"""Схемы админки. Вход — In (extra="forbid": лишнее поле → 422, защита от mass assignment).
Update-схемы: все поля необязательны, применяются только переданные (exclude_unset)."""

import uuid
from datetime import datetime
from typing import Annotated, Literal, Union

from pydantic import (
    AwareDatetime,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from app.models import (
    ACCESS_STATUSES,
    CATEGORIES,
    FACILITIES,
    MAP_ICONS,
    RARITIES,
    REPORT_REASONS,
)
from app.schemas import In, Out

Str = lambda n, lo=1: Annotated[str, StringConstraints(strip_whitespace=True, min_length=lo, max_length=n)]  # noqa: E731
Slug = Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9-]{1,78}[a-z0-9]$")]
Code = Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9_-]{1,58}[a-z0-9]$")]
Phone = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^\+?[0-9 ]{7,20}$")]
HttpsUrl = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^https://[^\s<>\"']{3,500}$")]
Category = Literal[CATEGORIES]  # type: ignore[valid-type]
Rarity = Literal[RARITIES]  # type: ignore[valid-type]
Day = Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
Hours = dict[Day, Str(40)]
MapIcon = Literal[MAP_ICONS]  # type: ignore[valid-type]
Facility = Literal[FACILITIES]  # type: ignore[valid-type]
AccessStatus = Literal[ACCESS_STATUSES]  # type: ignore[valid-type]


def _check_hours(v):
    from app.services.places import valid_hours

    if v is not None and not valid_hours(v):
        raise ValueError('hours: "09:00-18:00", "09:00-13:00, 16:00-22:00", "closed" or "24h"')
    return v


def _unique(v):
    return list(dict.fromkeys(v)) if v is not None else v


class _PlaceDetails(In):
    """Подробности места — общие для создания и правки."""

    required_xp: int | None = Field(None, ge=0, le=1_000_000)  # 0 — обычное место; > 0 — секретное
    xp_reward: int | None = Field(None, ge=0, le=100_000)  # своё XP за посещение; null — по rules.toml
    map_icon: MapIcon | None = None
    is_featured: bool | None = None
    access_status: AccessStatus | None = None
    access_note_en: Str(300) | None = None
    visit_duration_min: int | None = Field(None, ge=5, le=1440)
    opening_hours: Hours | None = None
    how_to_get_en: Str(2000) | None = None
    best_time_en: Str(300) | None = None
    facilities: list[Facility] | None = Field(None, max_length=len(FACILITIES))

    _hours = field_validator("opening_hours")(classmethod(lambda cls, v: _check_hours(v)))
    _fac = field_validator("facilities")(classmethod(lambda cls, v: _unique(v)))


# ── Модерация: баны и жалобы ──

class BanIn(In):
    reason: Str(500, 3)
    days: int | None = Field(None, ge=1)  # None — бессрочно; максимум — rules.toml [admin] max_ban_days


class UnbanIn(In):
    note: Str(500) | None = None


class BanOut(Out):
    id: uuid.UUID
    user_id: uuid.UUID
    display_name: str | None = None
    reason: str
    banned_by: uuid.UUID | None
    created_at: datetime
    expires_at: datetime | None
    lifted_at: datetime | None
    lifted_by: uuid.UUID | None
    active: bool


class ReportIn(In):
    target_type: Literal["route", "place", "comment"]
    target_id: uuid.UUID
    reason: Literal[REPORT_REASONS]  # type: ignore[valid-type]
    comment: Str(500) | None = None


class ReportResolveIn(In):
    target_type: Literal["route", "place", "comment"]
    target_id: uuid.UUID
    resolution: Literal["action_taken", "dismissed"]
    hide_route: bool = False  # только для маршрута: скрыть его одним действием
    hide_comment: bool = False  # только для комментария: скрыть его (автор получит уведомление)
    note: Str(500) | None = None


# ── Пользователи ──

class XpAdjustIn(In):
    amount: int  # + или −, не 0; модуль — не больше rules.toml [admin] max_xp_adjustment
    reason: Str(200, 3)

    @field_validator("amount")
    @classmethod
    def _non_zero(cls, v: int) -> int:
        if v == 0:
            raise ValueError("amount must not be 0")
        return v


class GrantRewardIn(In):
    reward_id: uuid.UUID
    note: Str(200) | None = None


# ── Контент ──

class PlaceCreate(_PlaceDetails):
    slug: Slug
    name_en: Str(120)
    name_ar: Str(120) | None = None
    description_en: Str(4000) | None = None
    description_ar: Str(4000) | None = None
    category: Category
    lat: float = Field(ge=22, le=27)
    lng: float = Field(ge=51, le=57)
    rarity: Rarity = "common"
    size: Literal["small", "large"] = "small"
    checkin_radius_m: int | None = Field(None, ge=30, le=5000)
    requires_4x4: bool = False
    safety_note_en: Str(1000) | None = None
    price_level: int | None = Field(None, ge=1, le=4)
    hide_photos_until_visit: bool = False
    status: Literal["draft", "published", "archived"] = "draft"


class PlaceUpdate(_PlaceDetails):
    name_en: Str(120) | None = None
    name_ar: Str(120) | None = None
    description_en: Str(4000) | None = None
    description_ar: Str(4000) | None = None
    category: Category | None = None
    lat: float | None = Field(None, ge=22, le=27)
    lng: float | None = Field(None, ge=51, le=57)
    rarity: Rarity | None = None
    size: Literal["small", "large"] | None = None
    checkin_radius_m: int | None = Field(None, ge=30, le=5000)
    requires_4x4: bool | None = None
    safety_note_en: Str(1000) | None = None
    price_level: int | None = Field(None, ge=1, le=4)
    hide_photos_until_visit: bool | None = None
    status: Literal["draft", "published", "archived"] | None = None


class LegIn(In):
    mode: Literal["auto", "road", "sand"] = "auto"
    via: list[Annotated[list[float], Field(min_length=2, max_length=2)]] | None = Field(None, max_length=200)


class AdminRouteCreate(In):
    title_en: Str(120)
    title_ar: Str(120) | None = None
    description_en: Str(4000) | None = None
    difficulty: Literal["easy", "moderate", "hard", "expert"] = "easy"
    requires_4x4: bool = False
    estimated_duration_min: int | None = Field(None, ge=10, le=7 * 24 * 60)
    distance_km: float | None = Field(None, gt=0, le=2000)  # по дорогам; не указано — API посчитает по прямым
    stops: list[uuid.UUID] = Field(min_length=2, max_length=30)
    # Заметки к остановкам: {"<id места>": "Заправьтесь здесь"}. Место должно быть среди stops.
    stop_notes: dict[uuid.UUID, Str(500)] | None = None
    # Как ехать к остановке от предыдущей: {"<id места>": {"mode": "sand", "via": [[lat, lng], …]}}.
    # mode: auto (по дорогам; дюны — по песку сами), road, sand (по песку: прямая или через точки via).
    stop_legs: dict[uuid.UUID, "LegIn"] | None = None
    # Записанная поездка: [[lat, lng], …] или [[lat, lng, unix_сек], …] — станет линией маршрута (км и время по ней).
    # GPX-файлом — POST /admin/routes/{id}/track.
    track: list[Annotated[list[float], Field(min_length=2, max_length=3)]] | None = Field(None, max_length=10_000)
    status: Literal["draft", "published", "archived"] = "draft"


class AdminRouteUpdate(In):
    title_en: Str(120) | None = None
    title_ar: Str(120) | None = None
    description_en: Str(4000) | None = None
    difficulty: Literal["easy", "moderate", "hard", "expert"] | None = None
    requires_4x4: bool | None = None
    estimated_duration_min: int | None = Field(None, ge=10, le=7 * 24 * 60)
    distance_km: float | None = Field(None, gt=0, le=2000)
    stops: list[uuid.UUID] | None = Field(None, min_length=2, max_length=30)
    stop_notes: dict[uuid.UUID, Str(500)] | None = None  # заменяет все заметки; {} — стереть
    # Как ехать к остановке от предыдущей: {"<id места>": {"mode": "sand", "via": [[lat, lng], …]}}.
    # mode: auto (по дорогам; дюны — по песку сами), road, sand (по песку: прямая или через точки via).
    stop_legs: dict[uuid.UUID, "LegIn"] | None = None  # заменяет все; {} — всё auto
    # Записанная поездка: [[lat, lng], …] или [[lat, lng, unix_сек], …] — станет линией маршрута (км и время по ней).
    # GPX-файлом — POST /admin/routes/{id}/track.
    track: list[Annotated[list[float], Field(min_length=2, max_length=3)]] | None = Field(None, max_length=10_000)
    status: Literal["draft", "published", "archived"] | None = None


class ReqVisitPlaces(In):
    kind: Literal["visit_places"]
    count: int = Field(ge=1, le=100)
    rarity: Rarity | None = None
    category: Category | None = None
    place_ids: list[uuid.UUID] | None = Field(None, min_length=1, max_length=30)


class ReqPurchases(In):
    kind: Literal["purchase_distinct_businesses"]
    count: int = Field(ge=1, le=100)
    category: Category | None = None


class ReqReturnPurchases(In):
    kind: Literal["return_purchases"]
    count: int = Field(ge=1, le=100)


class ReqMinXp(In):
    kind: Literal["min_xp"]
    xp: int = Field(ge=1, le=10_000_000)


Requirement = Annotated[Union[ReqVisitPlaces, ReqPurchases, ReqReturnPurchases, ReqMinXp], Field(discriminator="kind")]


class _Window(In):
    @model_validator(mode="after")
    def _order(self):
        for a, b in (("starts_at", "ends_at"), ("claimable_from", "claimable_until"), ("redeemable_from", "redeemable_until")):
            x, y = getattr(self, a, None), getattr(self, b, None)
            if x and y and x >= y:
                raise ValueError(f"{a} must be before {b}")
        return self


class ChallengeCreate(_Window):
    code: Code
    title_en: Str(120)
    title_ar: Str(120) | None = None
    description_en: Str(2000) | None = None
    requirements: list[Requirement] = Field(min_length=1, max_length=5)
    xp_reward: int = Field(0, ge=0, le=100_000)
    starts_at: AwareDatetime | None = None
    ends_at: AwareDatetime | None = None
    is_active: bool = False  # создаётся выключенным: сначала проверить, потом включить


class ChallengeUpdate(_Window):
    title_en: Str(120) | None = None
    title_ar: Str(120) | None = None
    description_en: Str(2000) | None = None
    requirements: list[Requirement] | None = Field(None, min_length=1, max_length=5)
    xp_reward: int | None = Field(None, ge=0, le=100_000)
    starts_at: AwareDatetime | None = None
    ends_at: AwareDatetime | None = None
    is_active: bool | None = None


class RewardCreate(_Window):
    code: Code
    kind: Literal["sticker", "coupon", "digital"]
    title_en: Str(120)
    title_ar: Str(120) | None = None
    description_en: Str(2000) | None = None
    rarity: Rarity = "common"
    business_id: uuid.UUID | None = None
    unlock_challenge_id: uuid.UUID | None = None
    min_xp: int = Field(0, ge=0, le=10_000_000)
    total_supply: int | None = Field(None, ge=1, le=1_000_000)
    is_numbered: bool = False
    claimable_from: AwareDatetime | None = None
    claimable_until: AwareDatetime | None = None
    redeemable_from: AwareDatetime | None = None
    redeemable_until: AwareDatetime | None = None
    status: Literal["draft", "active", "archived"] = "draft"

    @model_validator(mode="after")
    def _coupon_business(self):
        if self.kind == "coupon" and self.business_id is None:
            raise ValueError("a coupon needs business_id")
        return self


class RewardUpdate(_Window):
    title_en: Str(120) | None = None
    title_ar: Str(120) | None = None
    description_en: Str(2000) | None = None
    rarity: Rarity | None = None
    unlock_challenge_id: uuid.UUID | None = None
    min_xp: int | None = Field(None, ge=0, le=10_000_000)
    total_supply: int | None = Field(None, ge=1, le=1_000_000)
    claimable_from: AwareDatetime | None = None
    claimable_until: AwareDatetime | None = None
    redeemable_from: AwareDatetime | None = None
    redeemable_until: AwareDatetime | None = None
    status: Literal["draft", "active", "archived"] | None = None


class TierIn(In):
    min_xp: int = Field(ge=1, le=10_000_000)
    percent: int = Field(ge=1, le=50)
    title_en: Str(120) | None = None


class TiersIn(In):
    tiers: list[TierIn] = Field(max_length=5)

    @field_validator("tiers")
    @classmethod
    def _unique(cls, v: list[TierIn]) -> list[TierIn]:
        if len({t.min_xp for t in v}) != len(v):
            raise ValueError("min_xp values must be unique")
        return sorted(v, key=lambda t: t.min_xp)


class BusinessCreate(In):
    place_id: uuid.UUID
    trn: Annotated[str, StringConstraints(pattern=r"^[0-9]{15}$")] | None = None
    receipt_names: list[Str(120, 2)] = Field(default_factory=list, max_length=30)
    phone: Phone | None = None
    whatsapp: Phone | None = None
    opening_hours: Hours | None = None
    is_pickup_point: bool = False
    allow_gps_checkin: bool = False
    xp_per_aed: float | None = Field(None, ge=0, le=100)
    status: Literal["active", "suspended"] = "active"


class BusinessUpdate(In):
    trn: Annotated[str, StringConstraints(pattern=r"^[0-9]{15}$")] | None = None
    receipt_names: list[Str(120, 2)] | None = Field(None, max_length=30)
    phone: Phone | None = None
    whatsapp: Phone | None = None
    opening_hours: Hours | None = None
    is_pickup_point: bool | None = None
    allow_gps_checkin: bool | None = None
    xp_per_aed: float | None = Field(None, ge=0, le=100)
    status: Literal["active", "suspended"] | None = None


class SeasonIn(In):
    code: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{2,20}$")]
    name_en: Str(80)
    starts_at: AwareDatetime
    festival_starts_at: AwareDatetime
    festival_ends_at: AwareDatetime
    ends_at: AwareDatetime

    @model_validator(mode="after")
    def _order(self):
        if not (self.starts_at <= self.festival_starts_at < self.festival_ends_at < self.ends_at):
            raise ValueError("need starts_at <= festival_starts_at < festival_ends_at < ends_at")
        return self


class SeasonUpdate(In):
    name_en: Str(80) | None = None
    starts_at: AwareDatetime | None = None
    festival_starts_at: AwareDatetime | None = None
    festival_ends_at: AwareDatetime | None = None
    ends_at: AwareDatetime | None = None


class AnnouncementIn(_Window):
    title_en: Str(120)
    title_ar: Str(120) | None = None
    body_en: Str(2000) | None = None
    body_ar: Str(2000) | None = None
    link_url: HttpsUrl | None = None
    starts_at: AwareDatetime
    ends_at: AwareDatetime | None = None


class AnnouncementUpdate(_Window):
    title_en: Str(120) | None = None
    title_ar: Str(120) | None = None
    body_en: Str(2000) | None = None
    body_ar: Str(2000) | None = None
    link_url: HttpsUrl | None = None
    starts_at: AwareDatetime | None = None
    ends_at: AwareDatetime | None = None


class AnnouncementOut(Out):
    id: uuid.UUID
    title_en: str
    title_ar: str | None
    body_en: str | None
    body_ar: str | None
    link_url: str | None
    starts_at: datetime
    ends_at: datetime | None


class PlacePhotoUpdate(In):
    credit: Str(200) | None = None
    position: int | None = Field(None, ge=0, le=100)
