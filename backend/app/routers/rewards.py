"""Награды: каталог и получение (тираж — атомарно). Погашение — бизнес сканирует личный QR (routers/cards.py)."""

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import CurrentUser, get_current_user, get_optional_user
from app.db import get_db
from app.errors import ApiError
from app.models import Challenge, Reward, UserReward
from app.rules import get_rules
from app.schemas import ItemsOut, L10n, RefOut, RewardMe, RewardOut, UserRewardOut
from app.services import progress
from app.timeutil import in_window, now_utc

router = APIRouter(tags=["rewards"])


async def reward_out(db: AsyncSession, r: Reward, user: CurrentUser | None, xp: int | None = None, claimed: bool = False) -> RewardOut:
    ch = await db.get(Challenge, r.unlock_challenge_id) if r.unlock_challenge_id else None
    me = None
    if user is not None:
        xp = await progress.get_xp(db, user.id) if xp is None else xp
        reasons = []
        if xp < r.min_xp:
            reasons.append("not_enough_xp")
        if ch and not await progress.reward_eligible(db, user.id, Reward(min_xp=0, unlock_challenge_id=ch.id), xp):
            reasons.append("challenge_not_completed")
        if not in_window(now_utc(), r.claimable_from, r.claimable_until):
            reasons.append("not_claimable_now")
        if r.total_supply is not None and r.issued_count >= r.total_supply:
            reasons.append("sold_out")
        if r.kind != "digital" and get_rules().rewards.physical_require_verified_account and user.is_anonymous:
            reasons.append("account_not_verified")
        me = RewardMe(eligible=not reasons and not claimed, claimed=claimed, reasons=reasons)
    return RewardOut(
        id=r.id, code=r.code, kind=r.kind, title=L10n(en=r.title_en, ar=r.title_ar), description_en=r.description_en,
        image_url=r.image_url, rarity=r.rarity, business_id=r.business_id, min_xp=r.min_xp,
        unlock_challenge=RefOut(id=ch.id, title=L10n(en=ch.title_en, ar=ch.title_ar)) if ch else None,
        supply_total=r.total_supply,
        supply_remaining=None if r.total_supply is None else r.total_supply - r.issued_count,
        claimable_from=r.claimable_from, claimable_until=r.claimable_until,
        redeemable_from=r.redeemable_from, redeemable_until=r.redeemable_until, me=me,
    )


async def user_reward_out(db: AsyncSession, ur: UserReward, user: CurrentUser) -> UserRewardOut:
    r = await db.get(Reward, ur.reward_id)
    now = now_utc()
    status = ur.status
    if status == "claimed" and r.redeemable_until and now >= r.redeemable_until:
        status = "expired"
    return UserRewardOut(
        id=ur.id, reward=await reward_out(db, r, user, claimed=True), serial_no=ur.serial_no, status=status,
        redeemable_now=status == "claimed" and r.kind != "digital" and in_window(now, r.redeemable_from, r.redeemable_until),
        claimed_at=ur.claimed_at, redeemed_at=ur.redeemed_at,
    )


@router.get("/rewards", response_model=ItemsOut)
async def list_rewards(user: CurrentUser | None = Depends(get_optional_user), db: AsyncSession = Depends(get_db)):
    rewards = (await db.scalars(select(Reward).where(Reward.status == "active").order_by(Reward.min_xp, Reward.title_en))).all()
    claimed, xp = set(), None
    if user:
        xp = await progress.get_xp(db, user.id)
        claimed = set((await db.scalars(select(UserReward.reward_id).where(UserReward.user_id == user.id))).all())
    return ItemsOut(items=[await reward_out(db, r, user, xp, r.id in claimed) for r in rewards])


@router.post("/rewards/{reward_id}/claim", response_model=UserRewardOut, status_code=201)
async def claim_reward(reward_id: uuid.UUID, user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    r = await db.get(Reward, reward_id)
    if r is None or r.status != "active":
        raise ApiError(404, "NOT_FOUND", "Reward not found")
    if r.kind != "digital" and get_rules().rewards.physical_require_verified_account and user.is_anonymous:
        raise ApiError(403, "ACCOUNT_NOT_VERIFIED", "Link Google/Apple account to claim physical rewards")
    if not in_window(now_utc(), r.claimable_from, r.claimable_until):
        raise ApiError(409, "NOT_CLAIMABLE_NOW", "This reward cannot be claimed right now")
    if r.redeemable_until and now_utc() >= r.redeemable_until:  # купон уже нельзя использовать — не тратим тираж
        raise ApiError(409, "REWARD_EXPIRED", "This reward has expired")
    if await db.scalar(select(UserReward.id).where(UserReward.user_id == user.id, UserReward.reward_id == r.id)):
        raise ApiError(409, "ALREADY_CLAIMED", "You already have this reward")
    if not await progress.reward_eligible(db, user.id, r, await progress.get_xp(db, user.id)):
        raise ApiError(403, "NOT_ELIGIBLE", "Requirements for this reward are not met")

    try:
        async with db.begin_nested():
            # Тираж: условный UPDATE атомарен — две параллельные заявки не возьмут последний экземпляр дважды.
            issued = await db.scalar(
                update(Reward)
                .where(Reward.id == r.id, or_(Reward.total_supply.is_(None), Reward.issued_count < Reward.total_supply))
                .values(issued_count=Reward.issued_count + 1)
                .returning(Reward.issued_count)
            )
            if issued is None:
                raise ApiError(409, "SOLD_OUT", "This reward is sold out")
            ur = UserReward(user_id=user.id, reward_id=r.id, serial_no=issued if r.is_numbered else None)
            db.add(ur)
    except IntegrityError:  # параллельный повторный claim — откатили и счётчик
        raise ApiError(409, "ALREADY_CLAIMED", "You already have this reward")
    await db.commit()
    await db.refresh(r)
    return await user_reward_out(db, ur, user)


@router.get("/me/rewards", response_model=ItemsOut)
async def my_rewards(user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.scalars(select(UserReward).where(UserReward.user_id == user.id).order_by(UserReward.claimed_at.desc()))).all()
    return ItemsOut(items=[await user_reward_out(db, ur, user) for ur in rows])
