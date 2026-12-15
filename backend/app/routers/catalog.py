"""Публичный каталог: места, маршруты, звёзды, Seasonal Top, сезон."""

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app import cache
from app.auth import CurrentUser, get_current_user, get_optional_user
from app.db import get_db
from app.errors import ApiError
from app.models import (
    CATEGORIES,
    RARITIES,
    Place,
    PlaceStar,
    Route,
    RouteStar,
)
from app.rules import get_rules
from app.schemas import (
    ItemsOut,
    L10n,
    PlaceDetailOut,
    RankingItem,
    RankingOut,
    RouteDetailOut,
    SeasonOut,
)
from app.services import access, notify, views
from app.services.access import banned_user_ids, not_banned
from app.services.progress import current_season
from app.services.views import place_outs, route_outs
from app.timeutil import now_utc, ranking_period, ranking_period_bounds

router = APIRouter(tags=["catalog"])


@router.get("/health", tags=["meta"])
async def health():
    return {"status": "ok"}


@router.get("/seasons/current", response_model=SeasonOut, tags=["meta"])
async def season_current(db: AsyncSession = Depends(get_db)):
    return await cache.get_or_set("season", lambda: _season(db))


async def _season(db: AsyncSession) -> SeasonOut:
    now = now_utc()
    s = await current_season(db, now)
    if s is None:
        return SeasonOut(code=None, name_en=None, phase="off_season", festival_starts_at=None,
                         festival_ends_at=None, ranking_period=ranking_period(now))
    phase = "pre_festival" if now < s.festival_starts_at else "festival" if now < s.festival_ends_at else "post_festival"
    return SeasonOut(code=s.code, name_en=s.name_en, phase=phase, festival_starts_at=s.festival_starts_at,
                     festival_ends_at=s.festival_ends_at, ranking_period=ranking_period(now))


async def star_user(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
    """Звёзды двигают Seasonal Top — анонимные аккаунты бесплатны, поэтому по умолчанию только зарегистрированные."""
    if get_rules().stars.require_verified_account and user.is_anonymous:
        raise ApiError(403, "ACCOUNT_NOT_VERIFIED", "Sign in with Google/Apple to give stars")
    return user


# ── Места ──

async def _published_place(db: AsyncSession, place_id: uuid.UUID) -> Place:
    place = await db.get(Place, place_id)
    if place is None or place.status != "published":
        raise ApiError(404, "NOT_FOUND", "Place not found")
    return place


@router.get("/places", response_model=ItemsOut)
async def list_places(
    category: Literal[CATEGORIES] | None = None,  # type: ignore[valid-type]
    rarity: Literal[RARITIES] | None = None,  # type: ignore[valid-type]
    user: CurrentUser | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """Все опубликованные места одним списком: сотни мест ≈ 100–300 КБ JSON (gzip ~30 КБ). При тысячах — добавить bbox."""
    async def build() -> ItemsOut:
        q = select(Place).where(Place.status == "published").order_by(Place.name_en)
        if category:
            q = q.where(Place.category == category)
        if rarity:
            q = q.where(Place.rarity == rarity)
        return ItemsOut(items=await place_outs(db, (await db.scalars(q)).all(), user))

    if user is None:  # анонимный ответ одинаков для всех — кэшируем
        return await cache.get_or_set(f"places:{category}:{rarity}", build)
    return await build()


@router.get("/places/{place_id}", response_model=PlaceDetailOut)
async def get_place(place_id: uuid.UUID, user: CurrentUser | None = Depends(get_optional_user), db: AsyncSession = Depends(get_db)):
    place = await _published_place(db, place_id)
    return (await place_outs(db, [place], user, detail=True))[0]


@router.put("/places/{place_id}/star", status_code=204)
async def star_place(place_id: uuid.UUID, user: CurrentUser = Depends(star_user), db: AsyncSession = Depends(get_db)):
    """Звезда в текущем 4-месячном периоде. Идемпотентно: повтор — тоже 204."""
    await _published_place(db, place_id)
    try:
        async with db.begin_nested():
            db.add(PlaceStar(user_id=user.id, place_id=place_id, period=ranking_period(now_utc())))
    except IntegrityError:
        pass
    await db.commit()
    cache.invalidate("rankings", "places", "routes")
    return Response(status_code=204)


@router.delete("/places/{place_id}/star", status_code=204)
async def unstar_place(place_id: uuid.UUID, user: CurrentUser = Depends(star_user), db: AsyncSession = Depends(get_db)):
    star = await db.get(PlaceStar, (user.id, place_id, ranking_period(now_utc())))
    if star:
        await db.delete(star)
        await db.commit()
    cache.invalidate("rankings", "places", "routes")
    return Response(status_code=204)


# ── Маршруты ──

async def _published_route(db: AsyncSession, route_id: uuid.UUID) -> Route:
    route = await db.get(Route, route_id)
    if route is None or route.status != "published" or (route.author_id and await access.is_banned(db, route.author_id)):
        raise ApiError(404, "NOT_FOUND", "Route not found")  # маршруты забаненного автора скрыты, пока бан действует
    return route


@router.get("/routes", response_model=ItemsOut)
async def list_routes(user: CurrentUser | None = Depends(get_optional_user), db: AsyncSession = Depends(get_db)):
    async def build() -> ItemsOut:
        routes = (await db.scalars(select(Route).where(Route.status == "published", not_banned(Route.author_id)).order_by(Route.is_official.desc(), Route.title_en))).all()
        return ItemsOut(items=await route_outs(db, routes, user))

    return await cache.get_or_set("routes:list", build) if user is None else await build()


@router.get("/routes/{route_id}", response_model=RouteDetailOut)
async def get_route(route_id: uuid.UUID, user: CurrentUser | None = Depends(get_optional_user), db: AsyncSession = Depends(get_db)):
    return await views.route_detail(db, await _published_route(db, route_id), user)


@router.put("/routes/{route_id}/star", status_code=204)
async def star_route(route_id: uuid.UUID, user: CurrentUser = Depends(star_user), db: AsyncSession = Depends(get_db)):
    route = await _published_route(db, route_id)
    if route.author_id == user.id:
        raise ApiError(403, "CANNOT_STAR_OWN_ROUTE", "You can't star your own route")
    try:
        async with db.begin_nested():
            db.add(RouteStar(user_id=user.id, route_id=route_id, period=ranking_period(now_utc())))
        await notify.route_starred(db, route, user.id)  # только за новую звезду, не за повтор PUT
    except IntegrityError:
        pass
    await db.commit()
    cache.invalidate("rankings", "places", "routes")
    return Response(status_code=204)


@router.delete("/routes/{route_id}/star", status_code=204)
async def unstar_route(route_id: uuid.UUID, user: CurrentUser = Depends(star_user), db: AsyncSession = Depends(get_db)):
    star = await db.get(RouteStar, (user.id, route_id, ranking_period(now_utc())))
    if star:
        await db.delete(star)
        await db.commit()
    cache.invalidate("rankings", "places", "routes")
    return Response(status_code=204)


# ── Seasonal Top (длина периода — rankings.period_months в rules.toml) ──

PERIOD_RE = r"^\d{4}-P(1[0-2]|[1-9])$"


def _period(period: str | None) -> tuple[str, object, object]:
    p = period or ranking_period(now_utc())
    try:
        start, end = ranking_period_bounds(p)
    except ValueError as e:
        raise ApiError(422, "VALIDATION_ERROR", str(e))
    return p, start, end


@router.get("/rankings/places", response_model=RankingOut)
async def ranking_places(
    period: str | None = Query(None, pattern=PERIOD_RE),
    limit: int | None = Query(None, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
):
    return await cache.get_or_set(f"rankings:places:{period}:{limit}", lambda: _ranking_places(db, period, limit))


async def _ranking_places(db: AsyncSession, period: str | None, limit: int | None) -> RankingOut:
    p, start, end = _period(period)
    limit = limit or get_rules().rankings.default_size
    cnt = func.count().label("stars")
    rows = (await db.execute(
        select(Place, cnt).join(PlaceStar, PlaceStar.place_id == Place.id)
        .where(PlaceStar.period == p, Place.status == "published", PlaceStar.user_id.not_in(banned_user_ids()))
        .group_by(Place.id).order_by(cnt.desc(), Place.name_en).limit(limit)
    )).all()
    items = [RankingItem(rank=i + 1, id=pl.id, title=L10n(en=pl.name_en, ar=pl.name_ar), stars=s) for i, (pl, s) in enumerate(rows)]
    return RankingOut(period=p, period_starts_at=start, period_ends_at=end, items=items)


@router.get("/rankings/routes", response_model=RankingOut)
async def ranking_routes(
    period: str | None = Query(None, pattern=PERIOD_RE),
    limit: int | None = Query(None, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
):
    return await cache.get_or_set(f"rankings:routes:{period}:{limit}", lambda: _ranking_routes(db, period, limit))


async def _ranking_routes(db: AsyncSession, period: str | None, limit: int | None) -> RankingOut:
    p, start, end = _period(period)
    limit = limit or get_rules().rankings.default_size
    cnt = func.count().label("stars")
    rows = (await db.execute(
        select(Route, cnt).join(RouteStar, RouteStar.route_id == Route.id)
        .where(RouteStar.period == p, Route.status == "published", not_banned(Route.author_id),
               RouteStar.user_id.not_in(banned_user_ids()),
               RouteStar.user_id.is_distinct_from(Route.author_id))  # звёзды автора (напр. после слияния) не считаются
        .group_by(Route.id).order_by(cnt.desc(), Route.title_en).limit(limit)
    )).all()
    items = [RankingItem(rank=i + 1, id=r.id, title=L10n(en=r.title_en, ar=r.title_ar), stars=s) for i, (r, s) in enumerate(rows)]
    return RankingOut(period=p, period_starts_at=start, period_ends_at=end, items=items)
