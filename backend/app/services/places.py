"""Подробности мест: секретные места, «открыто сейчас», длина маршрута."""

import math
import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import CurrentUser
from app.models import Place
from app.rules import get_rules
from app.services.progress import get_xp, visited_place_ids
from app.services.security import code_hmac, haversine_m
from app.timeutil import UAE_TZ, now_utc

# ── Секретные места ──


@dataclass
class Viewer:
    """Кто смотрит: от этого зависит, какие секретные места открыты."""

    user_id: uuid.UUID | None = None
    xp: int = 0
    visited: set[uuid.UUID] = field(default_factory=set)

    def unlocked(self, place: Place) -> bool:
        return place.required_xp <= 0 or place.id in self.visited or (self.user_id is not None and self.xp >= place.required_xp)


async def viewer(db: AsyncSession, user: CurrentUser | None) -> Viewer:
    if user is None:
        return Viewer()
    return Viewer(user.id, await get_xp(db, user.id), await visited_place_ids(db, user.id))


def secret_area(place: Place) -> tuple[float, float, int]:
    """Центр круга «где-то здесь» для закрытого секретного места и его радиус.
    Сдвиг от настоящей точки — из HMAC id места: одинаковый при каждом запросе (усреднением не вычислить)
    и непредсказуемый без CODE_PEPPER. Точка гарантированно внутри круга (сдвиг ≤ 70% радиуса)."""
    radius = get_rules().secrets.area_radius_m
    h = code_hmac(f"secret-area:{place.id}")
    angle = int.from_bytes(h[:4], "big") / 2**32 * 2 * math.pi
    dist = (0.25 + 0.45 * int.from_bytes(h[4:8], "big") / 2**32) * radius
    dlat = dist * math.cos(angle) / 111_320
    dlng = dist * math.sin(angle) / (111_320 * math.cos(math.radians(place.lat)))
    return round(place.lat + dlat, 4), round(place.lng + dlng, 4), radius


def public_point(place: Place, v: Viewer) -> tuple[float, float]:
    if v.unlocked(place):
        return place.lat, place.lng
    lat, lng, _ = secret_area(place)
    return lat, lng


# ── Часы работы ──
# Формат (как у businesses.opening_hours): {"mon": "09:00-18:00", "fri": "14:00-22:00, 23:00-02:00", "sat": "closed",
# "sun": "24h"}. Дня нет в словаре — неизвестно. Время — Дубай. Интервал через полночь («18:00-02:00») допустим.

DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
_RANGE = re.compile(r"^\s*(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})\s*$")


def _ranges(spec: str | None) -> list[tuple[int, int]] | None:
    """→ список (начало, конец) в минутах; [] — закрыто; None — непонятно."""
    if spec is None:
        return None
    s = spec.strip().lower()
    if s in ("closed", "закрыто"):
        return []
    if s in ("24h", "24/7", "open"):
        return [(0, 24 * 60)]
    out = []
    for part in s.split(","):
        m = _RANGE.match(part)
        if not m:
            return None
        h1, m1, h2, m2 = map(int, m.groups())
        if h1 > 24 or h2 > 24 or m1 > 59 or m2 > 59:
            return None
        out.append((h1 * 60 + m1, h2 * 60 + m2))
    return out


def valid_hours(hours: dict) -> bool:
    return all(_ranges(v) is not None for v in hours.values())


def open_now(hours: dict | None, at: datetime | None = None) -> bool | None:
    """True/False — открыто ли сейчас; None — часы не указаны или записаны непонятно."""
    if not hours:
        return None
    t = (at or now_utc()).astimezone(UAE_TZ)
    day, minute = DAYS[t.weekday()], t.hour * 60 + t.minute
    prev = DAYS[(t - timedelta(days=1)).weekday()]
    today, yesterday = _ranges(hours.get(day)), _ranges(hours.get(prev))
    for start, end in yesterday or []:  # хвост вчерашнего интервала через полночь
        if end < start and minute < end:
            return True
    if today is None:
        return None
    for start, end in today:
        if (start <= minute < end) if end > start else (minute >= start):
            return True
    return False


# ── Маршруты ──


def path_length_km(points: list[list[float]]) -> float:
    return round(sum(haversine_m(a[0], a[1], b[0], b[1]) for a, b in zip(points, points[1:])) / 1000, 1)
