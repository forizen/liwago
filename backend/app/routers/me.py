"""Профиль, Desert Passport, история XP, челленджи с прогрессом, скидки по рангу."""

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import CurrentUser, claims, get_current_user
from app.db import get_db
from app.errors import ApiError
from app.limits import client_ip
from app.models import (
    Business,
    Challenge,
    DiscountTier,
    Place,
    Profile,
    XpEvent,
)
from app.rules import get_rules
from app.schemas import (
    ChallengeOut,
    ChallengeRequirementOut,
    ConsentIn,
    DiscountTierOut,
    ItemsOut,
    L10n,
    MeOut,
    MergeIn,
    MergeOut,
    MeUpdate,
    MyDiscountOut,
    PassportOut,
    XpEventOut,
)
from app.services import access, accounts, audit, profile, progress
from app.timeutil import now_utc, xp_year

router = APIRouter(prefix="/me", tags=["me"])


@router.get("", response_model=MeOut)
async def get_me(user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    return profile.me_out(await db.get(Profile, user.id), user)


@router.patch("", response_model=MeOut)
async def update_me(body: MeUpdate, user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    p = await db.get(Profile, user.id)
    for k, v in body.model_dump(exclude_unset=True).items():  # только поля из MeUpdate (extra=forbid)
        if v is not None:
            setattr(p, k, v.strip() if isinstance(v, str) else v)
    await db.commit()
    return profile.me_out(p, user)


@router.post("/consent", response_model=MeOut)
async def give_consent(body: ConsentIn, user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """Пользователь принял текущую политику конфиденциальности и подтвердил возраст."""
    current = get_rules().privacy.policy_version
    if body.policy_version != current:
        raise ApiError(409, "POLICY_OUTDATED", "Policy was updated, show the new version", {"policy_version": current})
    p = await db.get(Profile, user.id)
    p.consent_version, p.consented_at = current, now_utc()
    await db.commit()
    return profile.me_out(p, user)


@router.post("/merge", response_model=MergeOut)
async def merge_anonymous(body: MergeIn, request: Request, user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """Человек играл анонимно, потом вошёл через Google/Apple, а этот Google уже привязан к другому
    (старому) аккаунту. Фронт сохраняет токен анонимной сессии ДО входа и присылает его сюда —
    это доказывает, что анонимный аккаунт его. Весь прогресс анонимного переносится в текущий."""
    if user.is_anonymous:
        raise ApiError(403, "ACCOUNT_NOT_VERIFIED", "Sign in with Google/Apple first, then merge")
    if user.role == "admin":
        # Иначе запрет «себе XP/награду» обходится: начислить анонимному «двойнику» и влить его в себя.
        raise ApiError(403, "STAFF_CANNOT_MERGE", "Admin accounts cannot merge other accounts")
    try:
        c = await claims(body.anon_token)
        old_id, old_is_anon = c.user_id, c.is_anonymous
    except ApiError:
        raise ApiError(422, "INVALID_ANON_TOKEN", "Anonymous session token is invalid or expired")
    if not old_is_anon:
        raise ApiError(422, "INVALID_ANON_TOKEN", "Only an anonymous account can be merged")
    if old_id == user.id:
        raise ApiError(409, "SAME_ACCOUNT", "Nothing to merge")
    if await db.get(Profile, old_id) is None:
        raise ApiError(404, "NOT_FOUND", "Anonymous account not found (already merged?)")
    if await access.is_banned(db, old_id):  # иначе прогресс можно «вынести» из забаненного аккаунта
        raise ApiError(403, "ACCOUNT_BANNED", "The anonymous account is banned")
    moved = await accounts.merge_accounts(db, old_id, user.id)
    audit.log(db, user, "user.merge", "user", user.id, client_ip(request.scope), from_user_id=old_id, moved=moved)
    await progress.evaluate_challenges(db, user.id)  # вместе прогресса может хватить на новые челленджи
    await db.commit()
    return MergeOut(moved=moved, xp=await progress.get_xp(db, user.id))


@router.delete("", status_code=204)
async def delete_me(user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """Удалить аккаунт и персональные данные (требование App Store / Google Play и закона ОАЭ о ПДн)."""
    if user.role == "admin":
        raise ApiError(409, "STAFF_CANNOT_DELETE", "Remove admin rights on the server first (scripts/admin.py)")
    await accounts.delete_account(db, user.id)
    await db.commit()
    await accounts.delete_from_supabase(user.id)
    return Response(status_code=204)


@router.get("/passport", response_model=PassportOut)
async def passport(user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """XP и уровень — за текущий XP-год; штампы — за всё время (самая ранняя дата)."""
    return await profile.build_passport(db, user.id)


@router.get("/xp-events", response_model=ItemsOut)
async def xp_events(user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.scalars(select(XpEvent).where(XpEvent.user_id == user.id).order_by(XpEvent.created_at.desc()).limit(200))).all()
    return ItemsOut(items=[XpEventOut.model_validate(r) for r in rows])


@router.get("/challenges", response_model=ItemsOut)
async def my_challenges(user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """Активные челленджи с прогрессом по каждому условию (за текущий XP-год).
    Выполненные идут первыми; дальше — по близости к выполнению."""
    now = now_utc()
    year = xp_year(now)
    done = await progress.completed_challenges(db, user.id, year)
    items = []
    for ch in (await db.scalars(progress.active_challenges_query(now).order_by(Challenge.code))).all():
        reqs = await progress.challenge_requirements(db, user.id, ch, year)
        completed = ch.id in done
        if completed:  # выполненный показываем заполненным, даже если условия потом «уехали» (например, min_xp)
            reqs = [{**r, "progress": r["target"]} for r in reqs]
        items.append(ChallengeOut(
            id=ch.id, code=ch.code, title=L10n(en=ch.title_en, ar=ch.title_ar), description_en=ch.description_en,
            stamp_image_url=ch.stamp_image_url, xp_reward=ch.xp_reward, starts_at=ch.starts_at, ends_at=ch.ends_at,
            completed=completed, completed_at=done.get(ch.id),
            requirements=[ChallengeRequirementOut(**r) for r in reqs],
        ))
    ratio = lambda c: sum(r.progress / r.target for r in c.requirements) / max(len(c.requirements), 1)  # noqa: E731
    items.sort(key=lambda c: (not c.completed, -ratio(c)))
    return ItemsOut(items=items)


@router.get("/discounts", response_model=ItemsOut)
async def my_discounts(user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """Все скидки по рангу: открытые и те, до которых ещё копить XP."""
    xp = await progress.get_xp(db, user.id)
    rows = (await db.execute(
        select(DiscountTier, Place.name_en).join(Business, Business.id == DiscountTier.business_id)
        .join(Place, Place.id == Business.place_id)
        .where(Business.status == "active", Place.status == "published").order_by(Place.name_en, DiscountTier.min_xp)
    )).all()
    return ItemsOut(items=[
        MyDiscountOut(business_id=t.business_id, business_name=name, tier=DiscountTierOut.model_validate(t), unlocked=xp >= t.min_xp)
        for t, name in rows
    ])
