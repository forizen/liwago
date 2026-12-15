"""Прогресс: XP, уровни, штампы, челленджи. Общий сервис — его вызывают чекины и чеки.

Правило: сервис не делает commit. Транзакцию закрывает роутер, поэтому событие
(чекин/чек) и начисления фиксируются вместе или не фиксируются вовсе.

XP-год (rules.toml [xp_reset]): XP, уровень и челленджи считаются в пределах текущего XP-года.
Штампы и полученные награды — навсегда.
"""

import uuid
from datetime import datetime

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Business,
    Challenge,
    ChallengeCompletion,
    Checkin,
    Place,
    Receipt,
    Reward,
    Season,
    XpEvent,
)
from app.rules import get_rules
from app.schemas import L10n, ProgressUpdate, RefOut, StampOut
from app.timeutil import now_utc, uae_day_start, xp_year, xp_year_bounds


def level_for(xp: int) -> tuple[int, int, int | None]:
    """→ (уровень, порог текущего, порог следующего или None)."""
    th = get_rules().levels.thresholds
    level = max(1, sum(1 for t in th if xp >= t))  # XP может уйти в минус (admin_adjustment) — уровень всё равно 1
    nxt = th[level] if level < len(th) else None
    return level, th[level - 1], nxt


async def get_xp(db: AsyncSession, user_id: uuid.UUID, year: str | None = None) -> int:
    """XP за XP-год (по умолчанию — текущий)."""
    year = year or xp_year(now_utc())
    return int(await db.scalar(
        select(func.coalesce(func.sum(XpEvent.amount), 0)).where(XpEvent.user_id == user_id, XpEvent.xp_year == year)
    ))


async def award(db: AsyncSession, user_id: uuid.UUID, reason: str, source_id: uuid.UUID, amount: int) -> int:
    """Начислить XP ровно один раз за XP-год. Повтор (или гонка) упирается в UNIQUE и даёт 0."""
    if amount <= 0:
        return 0
    try:
        async with db.begin_nested():
            db.add(XpEvent(user_id=user_id, reason=reason, source_id=source_id, amount=amount, xp_year=xp_year(now_utc())))
        return amount
    except IntegrityError:
        return 0


async def current_season(db: AsyncSession, at: datetime | None = None) -> Season | None:
    at = at or now_utc()
    return await db.scalar(select(Season).where(Season.starts_at <= at, Season.ends_at > at))


async def is_after_festival(db: AsyncSession, at: datetime) -> bool:
    season = await current_season(db, at)
    return season is not None and at >= season.festival_ends_at


# ── Факты, из которых всё вычисляется ──

async def visited_place_ids(
    db: AsyncSession, user_id: uuid.UUID, since: datetime | None = None, until: datetime | None = None
) -> set[uuid.UUID]:
    """Визит = чекин в месте ИЛИ подтверждённый чек бизнеса, стоящего в этом месте."""
    q1 = select(Checkin.place_id).where(Checkin.user_id == user_id, Checkin.status == "accepted")
    q2 = (
        select(Business.place_id)
        .join(Receipt, Receipt.business_id == Business.id)
        .where(Receipt.user_id == user_id, Receipt.status == "verified")
    )
    if since:
        q1, q2 = q1.where(Checkin.created_at >= since), q2.where(Receipt.created_at >= since)
    if until:
        q1, q2 = q1.where(Checkin.created_at < until), q2.where(Receipt.created_at < until)
    return set((await db.scalars(q1)).all()) | set((await db.scalars(q2)).all())


async def _purchased_business_ids(
    db: AsyncSession, user_id: uuid.UUID, since, until, category: str | None = None, after_festival_only=False
) -> set[uuid.UUID]:
    q = (
        select(Receipt.business_id, Receipt.purchased_at)
        .join(Business, Business.id == Receipt.business_id)
        .join(Place, Place.id == Business.place_id)
        .where(Receipt.user_id == user_id, Receipt.status == "verified")
    )
    if category:
        q = q.where(Place.category == category)
    if since:
        q = q.where(Receipt.created_at >= since)
    if until:
        q = q.where(Receipt.created_at < until)
    rows = (await db.execute(q)).all()
    if not after_festival_only:
        return {r.business_id for r in rows}
    result = set()
    for r in rows:
        if r.purchased_at and await is_after_festival(db, r.purchased_at):
            result.add(r.business_id)
    return result


async def requirement_progress(db: AsyncSession, user_id: uuid.UUID, req: dict, since, until) -> tuple[int, int]:
    """→ (текущее значение, цель) для одного требования челленджа."""
    kind = req.get("kind")
    if kind == "visit_places":
        ids = await visited_place_ids(db, user_id, since, until)
        if not ids:
            return 0, req["count"]
        q = select(func.count()).select_from(Place).where(Place.id.in_(ids))
        if req.get("rarity"):
            q = q.where(Place.rarity == req["rarity"])
        if req.get("category"):
            q = q.where(Place.category == req["category"])
        if req.get("place_ids"):  # «челлендж по пути маршрута»
            q = q.where(Place.id.in_([uuid.UUID(p) for p in req["place_ids"]]))
        return int(await db.scalar(q)), req["count"]
    if kind == "purchase_distinct_businesses":
        ids = await _purchased_business_ids(db, user_id, since, until, req.get("category"))
        return len(ids), req["count"]
    if kind == "return_purchases":
        ids = await _purchased_business_ids(db, user_id, since, until, after_festival_only=True)
        return len(ids), req["count"]
    if kind == "min_xp":
        return await get_xp(db, user_id), req["xp"]
    return 0, 1  # неизвестный тип — никогда не выполнен


def _challenge_window(ch: Challenge, year: str) -> tuple[datetime, datetime]:
    """Пересечение окна челленджа с текущим XP-годом: в новом году прогресс начинается заново."""
    ys, ye = xp_year_bounds(year)
    since = max(ch.starts_at, ys) if ch.starts_at else ys
    until = min(ch.ends_at, ye) if ch.ends_at else ye
    return since, until


async def challenge_requirements(db: AsyncSession, user_id: uuid.UUID, ch: Challenge, year: str) -> list[dict]:
    since, until = _challenge_window(ch, year)
    out = []
    for req in ch.requirements:
        cur, target = await requirement_progress(db, user_id, req, since, until)
        out.append({"kind": req.get("kind"), "progress": min(cur, target), "target": target})
    return out


async def challenge_met(db: AsyncSession, user_id: uuid.UUID, ch: Challenge, year: str) -> bool:
    return all(r["progress"] >= r["target"] for r in await challenge_requirements(db, user_id, ch, year))


async def completed_challenges(db: AsyncSession, user_id: uuid.UUID, year: str) -> dict[uuid.UUID, datetime]:
    rows = (await db.execute(
        select(ChallengeCompletion.challenge_id, ChallengeCompletion.completed_at)
        .where(ChallengeCompletion.user_id == user_id, ChallengeCompletion.xp_year == year)
    )).all()
    return {r.challenge_id: r.completed_at for r in rows}


def active_challenges_query(now: datetime):
    return select(Challenge).where(
        Challenge.is_active.is_(True),
        or_(Challenge.starts_at.is_(None), Challenge.starts_at <= now),
        or_(Challenge.ends_at.is_(None), Challenge.ends_at > now),
    )


async def evaluate_challenges(db: AsyncSession, user_id: uuid.UUID) -> list[Challenge]:
    """Проверить активные челленджи. Награда XP за один челлендж может выполнить другой (min_xp),
    поэтому проходов несколько."""
    now, done = now_utc(), []
    year = xp_year(now)
    for _ in range(3):
        completed = select(ChallengeCompletion.challenge_id).where(
            ChallengeCompletion.user_id == user_id, ChallengeCompletion.xp_year == year)
        candidates = (await db.scalars(active_challenges_query(now).where(Challenge.id.not_in(completed)))).all()
        newly = []
        for ch in candidates:
            if await challenge_met(db, user_id, ch, year):
                try:
                    async with db.begin_nested():
                        db.add(ChallengeCompletion(user_id=user_id, challenge_id=ch.id, xp_year=year))
                except IntegrityError:
                    continue
                await award(db, user_id, "challenge_completed", ch.id, ch.xp_reward)
                newly.append(ch)
        if not newly:
            break
        done.extend(newly)
    return done


# ── Сборка ответа ProgressUpdate ──

def place_stamp(place: Place, earned_at: datetime | None = None) -> StampOut:
    return StampOut(
        type="place", id=place.id, title=L10n(en=place.name_en, ar=place.name_ar),
        image_url=place.stamp_image_url, rarity=place.rarity, earned_at=earned_at,
    )


def challenge_stamp(ch: Challenge, earned_at: datetime | None = None) -> StampOut:
    return StampOut(
        type="challenge", id=ch.id, title=L10n(en=ch.title_en, ar=ch.title_ar),
        image_url=ch.stamp_image_url, rarity="rare", earned_at=earned_at,
    )


async def reward_eligible(db: AsyncSession, user_id: uuid.UUID, reward: Reward, xp: int) -> bool:
    """XP и челлендж — за текущий XP-год. Уже полученная награда остаётся навсегда."""
    if xp < reward.min_xp:
        return False
    if reward.unlock_challenge_id is None:
        return True
    return reward.unlock_challenge_id in await completed_challenges(db, user_id, xp_year(now_utc()))


async def finalize(
    db: AsyncSession, user_id: uuid.UUID, xp_before: int, new_place: Place | None
) -> ProgressUpdate:
    """Вызывается после начисления за событие: проверяет челленджи и собирает ответ для фронта."""
    completed = await evaluate_challenges(db, user_id)
    xp_after = await get_xp(db, user_id)
    lvl_before, lvl_after = level_for(xp_before)[0], level_for(xp_after)[0]

    completed_ids = [c.id for c in completed]
    cond = Reward.min_xp.between(xp_before + 1, xp_after)
    if completed_ids:
        cond = or_(cond, Reward.unlock_challenge_id.in_(completed_ids))
    candidates = (await db.scalars(select(Reward).where(Reward.status == "active", cond))).all()
    unlocked = [r for r in candidates if await reward_eligible(db, user_id, r, xp_after)]

    stamps = ([place_stamp(new_place)] if new_place else []) + [challenge_stamp(c) for c in completed]
    return ProgressUpdate(
        xp_awarded=xp_after - xp_before,
        xp_total=xp_after,
        level=lvl_after,
        level_up=lvl_after > lvl_before,
        new_stamps=stamps,
        completed_challenges=[RefOut(id=c.id, title=L10n(en=c.title_en, ar=c.title_ar)) for c in completed],
        unlocked_rewards=[RefOut(id=r.id, title=L10n(en=r.title_en, ar=r.title_ar)) for r in unlocked],
    )


async def _is_first_visit_ever(db: AsyncSession, user_id: uuid.UUID, place_id: uuid.UUID) -> bool:
    """Штамп места — навсегда: «новый» только при самом первом визите (чекин или чек), текущий уже записан."""
    checkins = await db.scalar(select(func.count()).select_from(Checkin).where(
        Checkin.user_id == user_id, Checkin.place_id == place_id, Checkin.status == "accepted"))
    receipts = await db.scalar(
        select(func.count()).select_from(Receipt).join(Business, Business.id == Receipt.business_id)
        .where(Receipt.user_id == user_id, Receipt.status == "verified", Business.place_id == place_id))
    return checkins + receipts == 1


async def on_place_visit(
    db: AsyncSession, user_id: uuid.UUID, place: Place, qr_scanned: bool, xp_before: int
) -> ProgressUpdate:
    xp = get_rules().xp
    await award(db, user_id, "place_first_visit", place.id, xp.for_place(place))
    if qr_scanned:
        await award(db, user_id, "place_qr_bonus", place.id, xp.qr_bonus)
    new = await _is_first_visit_ever(db, user_id, place.id)
    return await finalize(db, user_id, xp_before, place if new else None)


def purchase_xp(amount_fils: int, business: Business, place: Place) -> int:
    """XP за чек = AED × множитель (бизнеса → категории → общий), не больше потолка."""
    p = get_rules().purchases
    rate = business.xp_per_aed if business.xp_per_aed is not None else p.xp_per_aed_by_category.get(place.category, p.xp_per_aed)
    return min(round(amount_fils / 100 * rate), p.max_xp_per_receipt)


async def _cap_daily_purchase_xp(db: AsyncSession, user_id: uuid.UUID, amount: int) -> int:
    """Не больше purchases.max_xp_per_day XP за покупки в день (ОАЭ) — потолок ущерба от поддельных чеков."""
    start = uae_day_start()
    today = await db.scalar(select(func.coalesce(func.sum(XpEvent.amount), 0)).where(
        XpEvent.user_id == user_id, XpEvent.reason == "purchase", XpEvent.created_at >= start))
    return max(0, min(amount, get_rules().purchases.max_xp_per_day - today))


async def on_verified_purchase(db: AsyncSession, user_id: uuid.UUID, receipt: Receipt, xp_before: int) -> ProgressUpdate:
    """Каждая подтверждённая покупка даёт XP за сумму; первая у бизнеса в XP-году — ещё и бонус."""
    xp = get_rules().xp
    business = await db.get(Business, receipt.business_id)
    place = await db.get(Place, business.place_id)
    await award(db, user_id, "purchase", receipt.id, await _cap_daily_purchase_xp(db, user_id, purchase_xp(receipt.amount_fils, business, place)))
    await award(db, user_id, "business_first_purchase", business.id, xp.business_first_purchase)
    if receipt.purchased_at and await is_after_festival(db, receipt.purchased_at):
        await award(db, user_id, "return_purchase", business.id, xp.return_purchase)
    new = await _is_first_visit_ever(db, user_id, place.id)
    update = await finalize(db, user_id, xp_before, place if new else None)
    receipt.xp_awarded = update.xp_awarded
    return update
