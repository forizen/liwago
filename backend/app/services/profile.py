"""Профиль игрока и его Desert Passport: свой (/me) и друга (/friends/{id})."""

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import CurrentUser
from app.models import (
    Business,
    Challenge,
    ChallengeCompletion,
    Checkin,
    Place,
    Profile,
    Receipt,
    XpEvent,
)
from app.rules import get_rules
from app.schemas import LevelOut, MeOut, PassportOut
from app.services import progress
from app.timeutil import now_utc, xp_year, xp_year_bounds


def me_out(p: Profile, user: CurrentUser) -> MeOut:
    privacy = get_rules().privacy
    return MeOut(id=p.id, display_name=p.display_name, role=user.role, locale=p.locale, home_country=p.home_country,
                 offers_opt_in=p.offers_opt_in, is_anonymous=user.is_anonymous,
                 consent_required=p.consent_version != privacy.policy_version,
                 policy_version=privacy.policy_version, min_age=privacy.min_age,
                 avatar_url=p.avatar_url, avatar_pending=p.avatar_pending_path is not None)


async def build_passport(db: AsyncSession, user_id) -> PassportOut:
    """Паспорт игрока (свой — /me/passport, друга — /friends/{id}/passport)."""
    year = xp_year(now_utc())
    xp = await progress.get_xp(db, user_id, year)
    level, cur_min, next_min = progress.level_for(xp)

    earned: dict = {}
    rows = list((await db.execute(
        select(Place, XpEvent.created_at).join(XpEvent, XpEvent.source_id == Place.id)
        .where(XpEvent.user_id == user_id, XpEvent.reason == "place_first_visit")
    )).all()) + list((await db.execute(
        select(Place, XpEvent.created_at).join(Business, Business.place_id == Place.id)
        .join(XpEvent, XpEvent.source_id == Business.id)
        .where(XpEvent.user_id == user_id, XpEvent.reason == "business_first_purchase")
    )).all())
    for place, at in rows:
        if place.id not in earned or at < earned[place.id][1]:
            earned[place.id] = (place, at)
    stamps = [progress.place_stamp(p, at) for p, at in sorted(earned.values(), key=lambda x: x[1])]

    first_done: dict = {}
    for ch, at in (await db.execute(
        select(Challenge, ChallengeCompletion.completed_at).join(ChallengeCompletion, ChallengeCompletion.challenge_id == Challenge.id)
        .where(ChallengeCompletion.user_id == user_id)
    )).all():
        if ch.id not in first_done or at < first_done[ch.id][1]:
            first_done[ch.id] = (ch, at)
    stamps += [progress.challenge_stamp(c, at) for c, at in sorted(first_done.values(), key=lambda x: x[1])]

    count = lambda q: db.scalar(select(func.count()).select_from(q.subquery()))  # noqa: E731
    stats = {
        "places_visited": len(earned),
        "checkins": await count(select(Checkin.id).where(Checkin.user_id == user_id, Checkin.status == "accepted")),
        "businesses_supported": await count(select(Receipt.business_id).where(Receipt.user_id == user_id, Receipt.status == "verified").distinct()),
        "challenges_completed": len(first_done),
    }
    return PassportOut(
        xp=xp, xp_year=year, xp_resets_at=xp_year_bounds(year)[1],
        level=LevelOut(current=level, current_min_xp=cur_min, next_min_xp=next_min), stats=stats, stamps=stamps,
    )
