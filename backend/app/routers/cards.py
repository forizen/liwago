"""Личный QR пользователя: скидки по рангу и погашение наград.

Поток:
  1. Пользователь открывает «Мой QR» → GET /me/card → QR со ссылкой {PUBLIC_APP_URL}/scan#t=<токен>.
  2. Сотрудник бизнеса сканирует его камерой телефона (входить никуда не нужно) →
     страница фронта вызывает GET /cards/<токен> → видит имя, уровень, скидки и купоны.
  3. Нажимает «Подтвердить» у купона → POST /cards/<токен>/redeem → купон погашен один раз.

Защита: токен подписан (HMAC) и живёт qr_ttl_seconds — скриншот быстро протухает;
погашение атомарное (условный UPDATE), второй раз не пройдёт; сканирование — лимит на IP.
Подтвердить может любой, у кого в руках свежий QR, — сознательный компромисс (решение продукта).
"""

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import CurrentUser, get_current_user
from app.config import get_settings
from app.db import get_db
from app.errors import ApiError
from app.models import Business, DiscountTier, Place, Reward, UserReward
from app.schemas import (
    CardCoupon,
    CardDiscount,
    CardOut,
    ScanOut,
    ScanRedeemIn,
    ScanRedeemOut,
)
from app.services import cards, notify, progress
from app.services.business_log import log_event
from app.services.security import haversine_m, make_card_token
from app.timeutil import in_window, now_utc

router = APIRouter(tags=["card"])

Lat = Query(None, ge=22, le=27)
Lng = Query(None, ge=51, le=57)


async def _discounts(db: AsyncSession, xp: int, lat: float | None, lng: float | None) -> list[CardDiscount]:
    """Лучшая открытая скидка в каждом бизнесе; при наличии координат — от ближайшего."""
    rows = (await db.execute(
        select(DiscountTier, Place).join(Business, Business.id == DiscountTier.business_id)
        .join(Place, Place.id == Business.place_id)
        .where(Business.status == "active", Place.status == "published", DiscountTier.min_xp <= xp)
    )).all()
    best: dict = {}
    for t, place in rows:
        if t.percent > best.get(t.business_id, (0, None))[0]:
            best[t.business_id] = (t.percent, place)
    out = [
        CardDiscount(
            business_id=bid, business_name=place.name_en, percent=pct,
            distance_m=round(haversine_m(lat, lng, place.lat, place.lng)) if lat is not None and lng is not None else None,
        )
        for bid, (pct, place) in best.items()
    ]
    out.sort(key=lambda d: (d.distance_m if d.distance_m is not None else 0, d.business_name))
    return out


async def _coupons(db: AsyncSession, user_id: uuid.UUID, only_redeemable: bool) -> list[CardCoupon]:
    now = now_utc()
    rows = (await db.execute(
        select(UserReward, Reward).join(Reward, Reward.id == UserReward.reward_id)
        .where(UserReward.user_id == user_id, UserReward.status == "claimed", Reward.kind != "digital")
        .order_by(UserReward.claimed_at)
    )).all()
    names = dict((await db.execute(
        select(Business.id, Place.name_en).join(Place, Place.id == Business.place_id)
        .where(Business.id.in_({r.business_id for _, r in rows if r.business_id}))
    )).all()) if rows else {}
    out = []
    for ur, r in rows:
        if r.redeemable_until and now >= r.redeemable_until:
            continue  # истёкшие не показываем
        ok = in_window(now, r.redeemable_from, r.redeemable_until)
        if only_redeemable and not ok:
            continue
        out.append(CardCoupon(
            user_reward_id=ur.id, title=r.title_en, kind=r.kind, business_id=r.business_id,
            business_name=names.get(r.business_id), redeemable_now=ok, redeemable_from=r.redeemable_from,
        ))
    return out


@router.get("/me/card", response_model=CardOut)
async def my_card(
    lat: float | None = Lat, lng: float | None = Lng,
    user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db),
):
    """Личный QR. Фронт показывает QR из qr_url и запрашивает новый к qr_expires_at."""
    now = now_utc()
    xp = await progress.get_xp(db, user.id)
    token, expires = make_card_token(user.id, now)
    return CardOut(
        display_name=user.display_name, level=progress.level_for(xp)[0], xp=xp,
        qr_token=token, qr_url=f"{get_settings().public_app_url.rstrip('/')}/scan#t={token}",
        qr_expires_at=expires, server_time=now,
        discounts=await _discounts(db, xp, lat, lng), coupons=await _coupons(db, user.id, only_redeemable=False),
    )


@router.get("/cards/{token}", response_model=ScanOut)
async def scan_card(token: str, lat: float | None = Lat, lng: float | None = Lng, db: AsyncSession = Depends(get_db)):
    """Публичный: открывает сотрудник бизнеса, сканируя QR клиента. lat/lng — геолокация сотрудника,
    чтобы скидка «его» бизнеса оказалась первой."""
    profile, expires = await cards.card_owner(db, token, now_utc())
    xp = await progress.get_xp(db, profile.id)
    return ScanOut(
        customer_name=profile.display_name, level=progress.level_for(xp)[0],
        discounts=await _discounts(db, xp, lat, lng), coupons=await _coupons(db, profile.id, only_redeemable=True),
        expires_at=expires,
    )


@router.post("/cards/{token}/redeem", response_model=ScanRedeemOut)
async def redeem_by_scan(token: str, body: ScanRedeemIn, db: AsyncSession = Depends(get_db)):
    """Сотрудник подтверждает купон клиента. Один купон — одно погашение (атомарно)."""
    profile, _ = await cards.card_owner(db, token, now_utc())
    ur = await db.get(UserReward, body.user_reward_id)
    if ur is None or ur.user_id != profile.id:
        raise ApiError(404, "NOT_FOUND", "Reward not found")
    r = await db.get(Reward, ur.reward_id)
    now = now_utc()
    if r.kind == "digital":
        raise ApiError(409, "NOT_REDEEMABLE", "Digital rewards do not need redemption")
    if r.redeemable_from and now < r.redeemable_from:
        raise ApiError(409, "NOT_REDEEMABLE_YET", "This reward can be used later", {"redeemable_from": r.redeemable_from.isoformat()})
    if r.redeemable_until and now >= r.redeemable_until:
        raise ApiError(409, "REWARD_EXPIRED", "This reward has expired")
    done = await db.scalar(
        update(UserReward).where(UserReward.id == ur.id, UserReward.status == "claimed")
        .values(status="redeemed", redeemed_at=now).returning(UserReward.id)
    )
    if done is None:
        raise ApiError(409, "ALREADY_REDEEMED", "This reward was already used")
    business_name = None
    if r.business_id:
        business_name = await db.scalar(select(Place.name_en).join(Business, Business.place_id == Place.id).where(Business.id == r.business_id))
        log_event(db, r.business_id, "coupon_redeemed", reward_title=r.title_en)  # история в бизнес-кабинете
    notify.push(db, profile.id, "coupon_redeemed", ur.id, reward_title=r.title_en, business_name=business_name)
    await db.commit()
    return ScanRedeemOut(customer_name=profile.display_name, reward_title=r.title_en, business_name=business_name, redeemed_at=now)
