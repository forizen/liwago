"""Время. Храним UTC; «местное» — UAE (UTC+4, без перехода на летнее время)."""

from datetime import UTC, date, datetime, timedelta, timezone

UAE_TZ = timezone(timedelta(hours=4), "Asia/Dubai")


def now_utc() -> datetime:
    return datetime.now(UTC)


def uae_date(dt: datetime) -> date:
    return dt.astimezone(UAE_TZ).date()


def uae_day_start(at: datetime | None = None) -> datetime:
    """Полночь по Дубаю для момента at (по умолчанию — сейчас). Для дневных лимитов."""
    return (at or now_utc()).astimezone(UAE_TZ).replace(hour=0, minute=0, second=0, microsecond=0)


def in_window(now: datetime, start: datetime | None, end: datetime | None) -> bool:
    """[start, end): None — граница не задана."""
    return (start is None or now >= start) and (end is None or now < end)


def _months() -> int:
    from app.rules import get_rules

    return get_rules().rankings.period_months


def ranking_period(dt: datetime) -> str:
    """Период Seasonal Top: при period_months=4 → 2026-P1 (янв–апр), P2 (май–авг), P3 (сен–дек)."""
    local = dt.astimezone(UAE_TZ)
    return f"{local.year}-P{(local.month - 1) // _months() + 1}"


def ranking_period_bounds(period: str) -> tuple[datetime, datetime]:
    """Границы периода в UTC. Неверный период (P5 при 4 месяцах) → ValueError."""
    m = _months()
    year_s, p = period.split("-P")
    year, idx = int(year_s), int(p)
    if not 1 <= idx <= 12 // m:
        raise ValueError(f"period index must be 1..{12 // m}")
    if not 2020 <= year <= 2100:  # «0001-P1» иначе падал с OverflowError (500)
        raise ValueError("period year is out of range")
    start = datetime(year, (idx - 1) * m + 1, 1, tzinfo=UAE_TZ)
    end_month = idx * m + 1
    end = datetime(year + 1, 1, 1, tzinfo=UAE_TZ) if end_month > 12 else datetime(year, end_month, 1, tzinfo=UAE_TZ)
    return start.astimezone(UTC), end.astimezone(UTC)


def _reset_month() -> int:
    from app.rules import get_rules

    return get_rules().xp_reset.start_month


def xp_year(dt: datetime) -> str:
    """XP-год, в котором лежит момент dt. При start_month=9: 2026-09-01 … 2027-08-31 → "2026"."""
    local = dt.astimezone(UAE_TZ)
    return str(local.year if local.month >= _reset_month() else local.year - 1)


def xp_year_bounds(year: str) -> tuple[datetime, datetime]:
    m, y = _reset_month(), int(year)
    start = datetime(y, m, 1, tzinfo=UAE_TZ)
    end = datetime(y + 1, m, 1, tzinfo=UAE_TZ)
    return start.astimezone(UTC), end.astimezone(UTC)
