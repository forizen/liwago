"""Маршруты от пользователей: создание, правка, удаление, мои маршруты, скрытие модератором.

Чтение маршрутов и звёзды — в catalog.py. Маршрут публикуется сразу (нужен вход через Google/Apple);
от спама — лимиты из rules.toml [routes] и общий rate limit, от мусора — модератор скрывает.
"""

import uuid

from fastapi import APIRouter, Depends, Response
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import cache
from app.auth import CurrentUser, get_current_user, require_admin
from app.db import get_db
from app.errors import ApiError
from app.models import Place, Route, RouteStop
from app.rules import get_rules
from app.schemas import ItemsOut, RouteDetailOut, RouteIn, RouteUpdate
from app.services import audit, notify, roads, views
from app.services.locks import lock_user
from app.services.views import route_outs
from app.timeutil import uae_day_start

router = APIRouter(tags=["routes"])


async def author(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
    if get_rules().routes.require_verified_account and user.is_anonymous:
        raise ApiError(403, "ACCOUNT_NOT_VERIFIED", "Sign in with Google/Apple to create routes")
    return user


async def _check_stops(db: AsyncSession, stops: list[uuid.UUID]) -> None:
    rules = get_rules().routes
    if len(stops) > rules.max_stops:
        raise ApiError(422, "TOO_MANY_STOPS", f"A route can have at most {rules.max_stops} stops", {"max_stops": rules.max_stops})
    if len(set(stops)) != len(stops):
        raise ApiError(422, "DUPLICATE_STOPS", "Each place can appear in a route only once")
    found = await db.scalar(select(func.count()).select_from(Place).where(Place.id.in_(stops), Place.status == "published"))
    if found != len(stops):
        raise ApiError(422, "UNKNOWN_PLACE", "Some stops are not published places")


async def _set_stops(db: AsyncSession, route_id: uuid.UUID, stops: list[uuid.UUID]) -> None:
    await db.execute(delete(RouteStop).where(RouteStop.route_id == route_id))
    for i, pid in enumerate(stops, 1):
        db.add(RouteStop(route_id=route_id, position=i, place_id=pid))


async def _save_track(db: AsyncSession, route: Route, track: list) -> None:
    try:
        await roads.save_track(db, route, track)
    except roads.TrackError as e:
        raise ApiError(422, "BAD_TRACK", str(e), e.details)


async def _own_route(db: AsyncSession, route_id: uuid.UUID, user: CurrentUser) -> Route:
    route = await db.get(Route, route_id)
    if route is None or route.author_id != user.id or route.status == "archived":
        raise ApiError(404, "NOT_FOUND", "Route not found")  # чужой маршрут — тоже 404 (не подтверждаем, что он есть)
    return route


async def _detail(db: AsyncSession, route: Route, user: CurrentUser) -> RouteDetailOut:
    return await views.route_detail(db, route, user)


@router.post("/routes", response_model=RouteDetailOut, status_code=201)
async def create_route(body: RouteIn, user: CurrentUser = Depends(author), db: AsyncSession = Depends(get_db)):
    rules = get_rules().routes
    await lock_user(db, user.id)  # параллельные запросы не обойдут дневной лимит
    day_start = uae_day_start()
    today = await db.scalar(select(func.count()).select_from(Route).where(Route.author_id == user.id, Route.created_at >= day_start))
    if today >= rules.max_created_per_day:
        raise ApiError(429, "DAILY_LIMIT", "Daily route limit reached", {"limit": rules.max_created_per_day})
    active = await db.scalar(select(func.count()).select_from(Route).where(Route.author_id == user.id, Route.status == "published"))
    if active >= rules.max_active_per_user:
        raise ApiError(409, "TOO_MANY_ROUTES", "Delete an old route first", {"limit": rules.max_active_per_user})
    await _check_stops(db, body.stops)
    route = Route(
        author_id=user.id, is_official=False, status="published",
        title_en=body.title_en.strip(), description_en=(body.description_en or "").strip() or None,
        difficulty=body.difficulty, requires_4x4=body.requires_4x4, estimated_duration_min=body.estimated_duration_min,
    )
    db.add(route)
    await db.flush()
    await _set_stops(db, route.id, body.stops)
    if body.track:
        await _save_track(db, route, body.track)
    await db.commit()
    cache.invalidate("routes", "rankings")
    return await _detail(db, route, user)


@router.patch("/routes/{route_id}", response_model=RouteDetailOut)
async def update_route(route_id: uuid.UUID, body: RouteUpdate, user: CurrentUser = Depends(author), db: AsyncSession = Depends(get_db)):
    route = await _own_route(db, route_id, user)
    data = body.model_dump(exclude_unset=True)
    stops = data.pop("stops", None)
    track = data.pop("track", None)
    for k, v in data.items():
        if v is not None:
            setattr(route, k, v.strip() if isinstance(v, str) else v)
    if stops is not None:
        await _check_stops(db, stops)
        await _set_stops(db, route.id, stops)  # без нового трека линию пересчитает роутер
    if track:
        await _save_track(db, route, track)
    await db.commit()
    cache.invalidate("routes", "rankings")
    return await _detail(db, route, user)


@router.delete("/routes/{route_id}", status_code=204)
async def delete_route(route_id: uuid.UUID, user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """Мягкое удаление: маршрут скрывается, звёзды и история остаются."""
    route = await _own_route(db, route_id, user)
    route.status = "archived"
    await db.commit()
    cache.invalidate("routes", "rankings")
    return Response(status_code=204)


@router.get("/me/routes", response_model=ItemsOut)
async def my_routes(user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    routes = (await db.scalars(
        select(Route).where(Route.author_id == user.id, Route.status != "archived").order_by(Route.created_at.desc())
    )).all()
    return ItemsOut(items=await route_outs(db, routes, user))


@router.post("/mod/routes/{route_id}/hide", status_code=204, tags=["moderation"])
async def hide_route(route_id: uuid.UUID, mod: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    route = await db.get(Route, route_id)
    # Архивный (удалён автором или вместе с аккаунтом) и черновик не трогаем: иначе «скрыть → вернуть»
    # опубликовало бы то, что автор удалил.
    if route is None or route.status not in ("published", "pending_review", "rejected"):
        raise ApiError(404, "NOT_FOUND", "Route not found")
    if route.status != "rejected":
        route.status = "rejected"
        notify.push(db, route.author_id, "route_hidden", route.id, route_title=route.title_en)
        audit.log(db, mod, "route.hide", "route", route.id, mod.ip, title=route.title_en)
    await db.commit()
    cache.invalidate("routes", "rankings")
    return Response(status_code=204)
