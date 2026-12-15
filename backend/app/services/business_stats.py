"""Статистика бизнес-кабинета: только агрегаты.

Группа, где меньше MIN_GROUP разных клиентов, скрывается или сливается в «other» (PDPL):
по маленькой группе можно узнать конкретного человека. user_id и имена клиентов наружу не выходят.
"""

from collections import defaultdict
from datetime import date, datetime, timedelta

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Business, DiscountUse, Receipt, Reward, UserReward
from app.timeutil import UAE_TZ, uae_date

MIN_GROUP = 3  # меньше разных клиентов в группе — группа не показывается отдельно
TOP_ITEMS = 10
OTHER = "other"


def day_bounds(d_from: date, d_to: date) -> tuple[datetime, datetime]:
    """Дни по Дубаю, to включительно → [start, end) в UTC."""
    start = datetime(d_from.year, d_from.month, d_from.day, tzinfo=UAE_TZ)
    end = datetime(d_to.year, d_to.month, d_to.day, tzinfo=UAE_TZ) + timedelta(days=1)
    return start, end


def _in_range(start: datetime | None, end: datetime):
    """Время покупки = purchased_at, а если его нет — created_at. start=None — без нижней границы.
    Без func.coalesce: он теряет тип UTCDateTime на SQLite."""
    def part(col):
        conds = [col < end] + ([col >= start] if start is not None else [])
        return and_(*conds)
    return or_(and_(Receipt.purchased_at.is_not(None), part(Receipt.purchased_at)),
               and_(Receipt.purchased_at.is_(None), part(Receipt.created_at)))


def money(fils: int) -> float:
    return round(fils / 100, 2)


async def load(db: AsyncSession, b: Business, start: datetime, end: datetime):
    """Подтверждённые чеки периода + сводка по ним."""
    rows = (await db.execute(
        select(Receipt.user_id, Receipt.amount_fils, Receipt.purchased_at, Receipt.created_at,
               Receipt.discovery_source, Receipt.items)
        .where(Receipt.business_id == b.id, Receipt.status == "verified", _in_range(start, end))
    )).all()
    customers = {r.user_id for r in rows if r.user_id is not None}

    # Вернувшиеся: у клиента периода ≥2 подтверждённых чека в этом бизнесе за всё время до конца периода.
    returning = 0
    if customers:
        per_user = (await db.execute(
            select(Receipt.user_id, func.count()).where(
                Receipt.business_id == b.id, Receipt.status == "verified",
                Receipt.user_id.in_(customers), _in_range(None, end))
            .group_by(Receipt.user_id))).all()
        returning = sum(1 for _, n in per_user if n >= 2)

    redeemed = (await db.scalar(
        select(func.count()).select_from(UserReward).join(Reward, Reward.id == UserReward.reward_id)
        .where(Reward.business_id == b.id, UserReward.status == "redeemed",
               UserReward.redeemed_at >= start, UserReward.redeemed_at < end))) or 0
    revenue = sum(r.amount_fils for r in rows)
    enough = len(customers) >= MIN_GROUP
    summary = {
        "receipts": len(rows), "customers": len(customers), "returning_customers": returning,
        "revenue_aed": money(revenue) if enough and rows else None,
        "avg_check_aed": money(revenue / len(rows)) if enough and rows else None,
        "coupons_redeemed": redeemed,
    }
    return rows, summary


async def discounts(db: AsyncSession, b: Business, start: datetime, end: datetime) -> dict:
    """Скидки по рангу, применённые на кассе. Проценты и суммы скрыты, если разных гостей < MIN_GROUP."""
    uses = (await db.execute(
        select(DiscountUse.customer_id, DiscountUse.percent, DiscountUse.discount_fils)
        .where(DiscountUse.business_id == b.id, DiscountUse.created_at >= start, DiscountUse.created_at < end))).all()
    guests = {u.customer_id for u in uses if u.customer_id is not None}
    enough = len(guests) >= MIN_GROUP
    priced = [u.discount_fils for u in uses if u.discount_fils]
    return {
        "count": len(uses), "customers": len(guests),
        "avg_percent": round(sum(u.percent for u in uses) / len(uses), 1) if enough and uses else None,
        "with_bill": len(priced),
        "discount_total_aed": money(sum(priced)) if enough and priced else None,
    }


def pct(cur: float | None, prev: float | None) -> float | None:
    return None if cur is None or not prev else round((cur - prev) / prev * 100, 1)


def daily(rows) -> list[dict]:
    """По дням (Дубай). День, где клиентов меньше MIN_GROUP, отдаётся без цифр (hidden)."""
    by_day: dict[date, list] = defaultdict(list)
    for r in rows:
        by_day[uae_date(r.purchased_at or r.created_at)].append(r)
    daily = []
    for day in sorted(by_day):
        rs = by_day[day]
        n_cust = len({r.user_id for r in rs if r.user_id is not None})
        if n_cust < MIN_GROUP:
            daily.append({"day": day.isoformat(), "receipts": None, "customers": None, "revenue_aed": None, "hidden": True})
        else:
            daily.append({"day": day.isoformat(), "receipts": len(rs), "customers": n_cust,
                          "revenue_aed": money(sum(r.amount_fils for r in rs))})
    return daily


def discovery_sources(rows) -> list[dict]:
    """«Как узнали о месте»: маленькие группы сливаются в other."""
    src: dict[str, dict] = defaultdict(lambda: {"receipts": 0, "users": set()})
    for r in rows:
        g = src[r.discovery_source or "not_answered"]
        g["receipts"] += 1
        if r.user_id is not None:
            g["users"].add(r.user_id)
    sources, rest = [], 0
    for name, g in src.items():
        if len(g["users"]) >= MIN_GROUP:
            sources.append({"source": name, "receipts": g["receipts"]})
        else:
            rest += g["receipts"]
    sources.sort(key=lambda x: -x["receipts"])
    if rest:
        other = next((s for s in sources if s["source"] == OTHER), None)
        if other:
            other["receipts"] += rest
        else:
            sources.append({"source": OTHER, "receipts": rest})
    return sources


def top_items(rows) -> list[dict]:
    """Популярные позиции из чеков: TOP_ITEMS самых частых, редкие — одной строкой other."""
    items: dict[str, dict] = defaultdict(lambda: {"quantity": 0.0, "receipts": 0, "users": set()})
    for r in rows:
        seen: set[str] = set()
        for it in (r.items or []):
            if not isinstance(it, dict) or not isinstance(it.get("name"), str):
                continue
            name = it["name"].lower().strip()
            if not name:
                continue
            q = it.get("quantity")
            g = items[name]
            g["quantity"] += q if isinstance(q, (int, float)) and q > 0 else 1
            if name not in seen:
                seen.add(name)
                g["receipts"] += 1
                if r.user_id is not None:
                    g["users"].add(r.user_id)
    shown = sorted(((n, g) for n, g in items.items() if len(g["users"]) >= MIN_GROUP),
                   key=lambda x: (-x[1]["quantity"], x[0]))[:TOP_ITEMS]
    top_items = [{"item": n, "quantity": _num(g["quantity"]), "receipts": g["receipts"]} for n, g in shown]
    hidden = [g for n, g in items.items() if len(g["users"]) < MIN_GROUP]
    if hidden:
        top_items.append({"item": OTHER, "quantity": _num(sum(g["quantity"] for g in hidden)),
                          "receipts": sum(g["receipts"] for g in hidden)})
    return top_items


def _num(x: float) -> int | float:
    return int(x) if float(x).is_integer() else round(x, 2)
