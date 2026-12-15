"""Загрузка rules.toml — человекочитаемых правил игры. Валидируется при старте:
опечатка или нелогичное значение останавливает сервер с понятной ошибкой."""

import os
import tomllib
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

DEFAULT_PATH = Path(__file__).resolve().parent.parent / "rules.toml"


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)  # опечатка в ключе = ошибка, а не тихий дефолт


class XpRules(_Strict):
    place_common: int = Field(gt=0)
    place_rare: int = Field(gt=0)
    place_legendary: int = Field(gt=0)
    qr_bonus: int = Field(ge=0)
    business_first_purchase: int = Field(ge=0)
    return_purchase: int = Field(ge=0)
    # Чем дальше место от Ливы, тем больше XP: [[от_км, бонус], ...] по возрастанию км.
    liwa_center: tuple[float, float]
    distance_bonus: list[tuple[float, int]] = []

    @field_validator("distance_bonus")
    @classmethod
    def _bands_sorted(cls, v):
        if any(a[0] >= b[0] for a, b in zip(v, v[1:])) or any(km <= 0 or bonus < 0 for km, bonus in v):
            raise ValueError("distance_bonus: [[km, bonus], ...], km > 0 strictly increasing, bonus >= 0")
        return v

    def for_rarity(self, rarity: str) -> int:
        return getattr(self, f"place_{rarity}")

    def distance_bonus_for(self, lat: float, lng: float) -> int:
        from app.services.security import haversine_m

        km = haversine_m(self.liwa_center[0], self.liwa_center[1], lat, lng) / 1000
        return next((bonus for edge, bonus in reversed(self.distance_bonus) if km >= edge), 0)

    def for_place(self, place) -> int:
        """XP за первое в XP-году посещение: своё число места (places.xp_reward) или редкость + бонус за даль."""
        if place.xp_reward is not None:
            return place.xp_reward
        return self.for_rarity(place.rarity) + self.distance_bonus_for(place.lat, place.lng)


class XpResetRules(_Strict):
    start_month: int = Field(ge=1, le=12)


class PurchaseRules(_Strict):
    xp_per_aed: float = Field(ge=0, le=1000)
    max_xp_per_receipt: int = Field(ge=0)
    max_xp_per_day: int = Field(ge=0)
    xp_per_aed_by_category: dict[str, float] = {}

    @field_validator("xp_per_aed_by_category")
    @classmethod
    def _known(cls, v: dict[str, float]) -> dict[str, float]:
        from app.models import CATEGORIES

        unknown = set(v) - set(CATEGORIES)
        if unknown:
            raise ValueError(f"неизвестные категории: {sorted(unknown)}; допустимо: {list(CATEGORIES)}")
        if any(x < 0 for x in v.values()):
            raise ValueError("множитель не может быть отрицательным")
        return v


class LevelRules(_Strict):
    thresholds: list[int] = Field(min_length=2)

    @field_validator("thresholds")
    @classmethod
    def _ascending(cls, v: list[int]) -> list[int]:
        if v[0] != 0 or any(b <= a for a, b in zip(v, v[1:])):
            raise ValueError("должны начинаться с 0 и строго возрастать")
        return v


class CheckinRules(_Strict):
    per_day: int = Field(ge=1)
    max_gps_accuracy_m: int = Field(ge=5, le=5000)
    max_travel_kmh: float = Field(gt=0)
    min_travel_seconds: int = Field(20, ge=1, le=600)
    partners_require_purchase: bool
    radius_small_m: int = Field(ge=30, le=5000)
    radius_large_m: int = Field(ge=30, le=5000)
    offline_max_hours: int = Field(ge=0, le=720)
    photo_retention_days: int = Field(ge=1)
    exact_pin_review_m: float = Field(ge=0, le=20)


class ReceiptRules(_Strict):
    per_day: int = Field(ge=1)
    max_age_hours: int = Field(ge=1)
    future_tolerance_minutes: int = Field(ge=0)
    min_amount_aed: float = Field(gt=0)
    max_amount_aed: float = Field(gt=0)
    currencies: list[str] = Field(min_length=1)
    max_photo_mb: float = Field(gt=0, le=20)
    photo_retention_days: int = Field(ge=1)
    require_verified_account: bool
    ai_model: str
    gemini_model: str = "gemini-3.5-flash-lite"
    openai_model: str = "gpt-6-luna"
    openai_reasoning_effort: Literal["none", "low", "medium", "high"] = "low"
    anon_per_day_per_ip: int = Field(ge=1)
    review_above_aed: float = Field(gt=0)

    @property
    def max_photo_bytes(self) -> int:
        return int(self.max_photo_mb * 1_000_000)


class RewardRules(_Strict):
    physical_require_verified_account: bool


class StarRules(_Strict):
    require_verified_account: bool


class RouteRules(_Strict):
    require_verified_account: bool
    max_stops: int = Field(ge=2, le=30)
    max_created_per_day: int = Field(ge=1)
    max_active_per_user: int = Field(ge=1)
    dwell_default_min: int = Field(30, ge=0, le=600)
    dwell_min: dict[str, int] = Field(default_factory=dict)
    offroad_kmh: float = Field(25, gt=0, le=120)


class MemberCardRules(_Strict):
    qr_ttl_seconds: int = Field(ge=30, le=86400)


class PrivacyRules(_Strict):
    policy_version: str = Field(min_length=1, max_length=20)
    min_age: int = Field(ge=0, le=21)
    require_for_checkins: bool


class CacheRules(_Strict):
    ttl_seconds: int = Field(ge=0, le=3600)


class NotificationRules(_Strict):
    retention_days: int = Field(ge=1, le=3650)


class ReportRules(_Strict):
    max_per_day: int = Field(ge=1, le=100)


class AdminRules(_Strict):
    audit_retention_days: int = Field(ge=30, le=3650)
    max_xp_adjustment: int = Field(ge=1)
    claude_cost_per_receipt_usd: float = Field(ge=0)
    max_ban_days: int = Field(ge=1, le=3650)


class LimitRules(_Strict):
    requests_per_minute: int = Field(ge=10)
    requests_per_minute_per_ip: int = Field(ge=10)
    receipt_uploads_per_minute: int = Field(ge=1)
    card_scans_per_minute: int = Field(ge=1)
    max_json_kb: int = Field(ge=4, le=1024)
    body_idle_timeout_s: float = Field(gt=0, le=300)
    json_body_timeout_s: float = Field(gt=0, le=300)
    upload_body_timeout_s: float = Field(gt=0, le=600)


class FriendRules(_Strict):
    max_friends: int = Field(200, ge=1, le=5000)
    max_requests_per_day: int = Field(20, ge=1, le=500)
    max_pending_outgoing: int = Field(50, ge=1, le=1000)


class CommentRules(_Strict):
    max_length: int = Field(1000, ge=50, le=10000)
    max_per_day: int = Field(30, ge=1, le=1000)
    edit_window_minutes: int = Field(15, ge=0, le=1440)
    routes_enabled: bool = False  # обсуждения маршрутов — включить, когда будут живые игроки
    max_per_target: int = Field(500, ge=10, le=5000)  # сколько отдаём на одну страницу места
    blocked_words: list[str] = Field(default_factory=list, max_length=500)  # дополнительно к встроенному списку
    auto_hide_reports: int = Field(3, ge=0, le=100)  # столько жалоб от разных людей — скрыть до решения модератора; 0 — выкл.


class AvatarRules(_Strict):
    max_uploads_per_day: int = Field(5, ge=1, le=100)
    max_side_px: int = Field(512, ge=64, le=2000)


class SecretRules(_Strict):
    area_radius_m: int = Field(2000, ge=200, le=50000)


class RankingRules(_Strict):
    period_months: int
    default_size: int = Field(ge=1, le=100)

    @field_validator("period_months")
    @classmethod
    def _divides_year(cls, v: int) -> int:
        if v not in (1, 2, 3, 4, 6, 12):
            raise ValueError("допустимо 1, 2, 3, 4, 6 или 12")
        return v


class Rules(_Strict):
    xp: XpRules
    xp_reset: XpResetRules
    purchases: PurchaseRules
    levels: LevelRules
    checkins: CheckinRules
    receipts: ReceiptRules
    rewards: RewardRules
    stars: StarRules
    routes: RouteRules
    member_card: MemberCardRules
    rankings: RankingRules
    privacy: PrivacyRules
    cache: CacheRules
    limits: LimitRules
    notifications: NotificationRules
    reports: ReportRules
    admin: AdminRules
    friends: FriendRules = FriendRules()
    comments: CommentRules = CommentRules()
    avatars: AvatarRules = AvatarRules()
    secrets: SecretRules = SecretRules()


def load_rules(path: str | Path | None = None) -> Rules:
    path = Path(path or os.environ.get("RULES_FILE") or DEFAULT_PATH)
    with path.open("rb") as f:
        data = tomllib.load(f)
    r = Rules.model_validate(data)
    if r.receipts.min_amount_aed >= r.receipts.max_amount_aed:
        raise ValueError(f"{path}: receipts.min_amount_aed должен быть меньше max_amount_aed")
    return r


@lru_cache
def get_rules() -> Rules:
    return load_rules()
