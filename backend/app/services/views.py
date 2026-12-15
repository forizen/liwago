"""Сборка ответов API из ORM-объектов (пакетно, без N+1 запросов)."""

import uuid
from collections.abc import Sequence

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import CurrentUser
from app.models import (
    Business,
    Comment,
    DiscountTier,
    Place,
    PlacePhoto,
    PlaceStar,
    Profile,
    Route,
    RouteStar,
    RouteStop,
)
from app.rules import get_rules
from app.schemas import (
    BusinessInfo,
    DiscountTierOut,
    L10n,
    LatLng,
    PlaceDetailOut,
    PlaceMe,
    PlaceOut,
    PlacePhotoOut,
    RouteDetailOut,
    RouteOut,
    RouteStopOut,
)
from app.services import roads
from app.services.access import banned_user_ids
from app.services.places import (
    Viewer,
    open_now,
    path_length_km,
    public_point,
    secret_area,
)
from app.services.places import viewer as get_viewer
from app.timeutil import now_utc, ranking_period


def effective_radius(place: Place) -> int:
    """Свой радиус места, иначе — по размеру (rules.toml [checkins])."""
    if place.checkin_radius_m:
        return place.checkin_radius_m
    rules = get_rules().checkins
    return rules.radius_large_m if place.size == "large" else rules.radius_small_m


async def place_outs(
    db: AsyncSession, places: Sequence[Place], user: CurrentUser | None, detail: bool = False, v: Viewer | None = None
) -> list[PlaceOut]:
    ids = [p.id for p in places]
    if not ids:
        return []
    v = v or await get_viewer(db, user)
    period = ranking_period(now_utc())
    stars = dict(
        (await db.execute(
            select(PlaceStar.place_id, func.count())
            .where(PlaceStar.period == period, PlaceStar.place_id.in_(ids), PlaceStar.user_id.not_in(banned_user_ids()))
            .group_by(PlaceStar.place_id)
        )).all()
    )
    businesses = {b.place_id: b for b in (await db.scalars(select(Business).where(Business.place_id.in_(ids), Business.status == "active"))).all()}
    tiers: dict[uuid.UUID, list[DiscountTier]] = {}
    if detail and businesses:
        for t in (await db.scalars(
            select(DiscountTier).where(DiscountTier.business_id.in_([b.id for b in businesses.values()])).order_by(DiscountTier.min_xp)
        )).all():
            tiers.setdefault(t.business_id, []).append(t)
    visited, starred = v.visited, set()
    if user:
        starred = set((await db.scalars(
            select(PlaceStar.place_id).where(PlaceStar.user_id == user.id, PlaceStar.period == period, PlaceStar.place_id.in_(ids))
        )).all())

    photos: dict[uuid.UUID, list[PlacePhoto]] = {}
    comments: dict[uuid.UUID, int] = {}
    if detail:
        for ph in (await db.scalars(select(PlacePhoto).where(PlacePhoto.place_id.in_(ids)).order_by(PlacePhoto.position, PlacePhoto.created_at))).all():
            photos.setdefault(ph.place_id, []).append(ph)
        comments = dict((await db.execute(
            select(Comment.target_id, func.count()).where(Comment.target_type == "place", Comment.target_id.in_(ids),
                                                          Comment.status == "visible", Comment.author_id.not_in(banned_user_ids()))
            .group_by(Comment.target_id))).all())

    out = []
    for p in places:
        secret_locked = not v.unlocked(p)
        locked = secret_locked or (p.hide_photos_until_visit and p.id not in visited)
        lat, lng = public_point(p, v)
        base = dict(
            id=p.id, slug=p.slug, name=L10n(en=p.name_en, ar=p.name_ar), category=p.category,
            location=LatLng(lat=lat, lng=lng), rarity=p.rarity, xp_reward=get_rules().xp.for_place(p),
            has_qr_bonus=p.qr_secret_hash is not None, requires_4x4=p.requires_4x4, price_level=p.price_level,
            cover_image_url=None if locked else p.cover_image_url, photos_locked=locked,
            is_partner=p.id in businesses,
            label_color=businesses[p.id].label_color if p.id in businesses else None,
            stars_this_period=stars.get(p.id, 0),
            map_icon=p.map_icon, is_featured=p.is_featured, access_status=p.access_status,
            required_xp=p.required_xp, is_locked=secret_locked,
            area_radius_m=secret_area(p)[2] if secret_locked else None,
            me=PlaceMe(visited=p.id in visited, starred=p.id in starred) if user else None,
        )
        if not detail:
            out.append(PlaceOut(**base))
            continue
        b = businesses.get(p.id)
        hours = (b.opening_hours if b and b.opening_hours else p.opening_hours)
        hide = secret_locked  # у закрытого секретного — ни описания, ни подсказок, как туда добраться
        out.append(PlaceDetailOut(
            **base,
            description=L10n(en=None, ar=None) if hide else L10n(en=p.description_en, ar=p.description_ar),
            safety_note_en=p.safety_note_en,
            checkin_radius_m=effective_radius(p), size=p.size,
            business=BusinessInfo(
                id=b.id, phone=b.phone, whatsapp=b.whatsapp, opening_hours=b.opening_hours,
                discount_tiers=[DiscountTierOut.model_validate(t) for t in tiers.get(b.id, [])],
            ) if b else None,
            photos=[] if locked else [PlacePhotoOut(url=ph.url, credit=ph.credit) for ph in photos.get(p.id, [])],
            access_note_en=None if hide else p.access_note_en, visit_duration_min=p.visit_duration_min,
            opening_hours=None if hide else hours, open_now=None if hide else open_now(hours),
            how_to_get_en=None if hide else p.how_to_get_en, best_time_en=None if hide else p.best_time_en,
            facilities=list(p.facilities or []), comments_count=comments.get(p.id, 0),
        ))
    return out


async def route_outs(db: AsyncSession, routes: Sequence[Route], user: CurrentUser | None, v: Viewer | None = None) -> list[RouteOut]:
    ids = [r.id for r in routes]
    if not ids:
        return []
    v = v or await get_viewer(db, user)
    period = ranking_period(now_utc())
    stars = dict((await db.execute(
        select(RouteStar.route_id, func.count()).join(Route, Route.id == RouteStar.route_id)
        .where(RouteStar.period == period, RouteStar.route_id.in_(ids), RouteStar.user_id.is_distinct_from(Route.author_id),
               RouteStar.user_id.not_in(banned_user_ids()))
        .group_by(RouteStar.route_id)
    )).all())
    # Координаты остановок по порядку — одним запросом на весь список, чтобы карточки рисовали линию
    # без запроса деталей каждого маршрута. Только опубликованные места (как в деталях маршрута).
    paths: dict = {}
    stop_places: dict = {}
    for rid, mode, via, place in (await db.execute(
        select(RouteStop.route_id, RouteStop.leg_mode, RouteStop.leg_via, Place).join(Place, Place.id == RouteStop.place_id)
        .where(RouteStop.route_id.in_(ids), Place.status == "published").order_by(RouteStop.route_id, RouteStop.position)
    )).all():
        lat, lng = public_point(place, v)  # закрытое секретное место — примерной точкой
        paths.setdefault(rid, []).append([round(lat, 6), round(lng, 6)])
        stop_places.setdefault(rid, []).append(roads.Stop(place, mode, via))
    road = {r.id: roads.current(r.road, stop_places.get(r.id, [])) for r in routes}
    roads.schedule([r.id for r in routes if r.status == "published" and roads.needs_refresh(r.road, stop_places.get(r.id, []))])
    author_ids = {r.author_id for r in routes if r.author_id and not r.is_official}
    authors = dict((await db.execute(select(Profile.id, Profile.display_name).where(Profile.id.in_(author_ids)))).all()) if author_ids else {}
    starred = set()
    if user:
        starred = set((await db.scalars(
            select(RouteStar.route_id).where(RouteStar.user_id == user.id, RouteStar.period == period, RouteStar.route_id.in_(ids))
        )).all())
    return [
        RouteOut(
            id=r.id, title=L10n(en=r.title_en, ar=r.title_ar), description_en=r.description_en,
            is_official=r.is_official, difficulty=r.difficulty,
            # 4x4: отметил автор, или в маршруте участок по песку / место «только на 4x4»
            requires_4x4=r.requires_4x4 or roads.needs_4x4(road[r.id], stop_places.get(r.id, [])),
            # По дорогам — считаем сами (дорога + остановки); пока расчёта нет — что ввёл автор.
            estimated_duration_min=roads.total_minutes(road[r.id], [s.place for s in stop_places[r.id]])
            if road[r.id] else r.estimated_duration_min,
            cover_image_url=r.cover_image_url,
            distance_km=_distance(r, road[r.id], paths.get(r.id, [])),
            distance_is_estimate=road[r.id] is None and r.distance_km is None,
            stops_count=len(paths.get(r.id, [])), path=paths.get(r.id, []),
            # Линия по дорогам прошла бы через настоящую точку закрытого секретного места — тогда не отдаём.
            road_path=road[r.id]["path"] if road[r.id] and all(v.unlocked(s.place) for s in stop_places[r.id]) else None,
            stars_this_period=stars.get(r.id, 0), author_name=authors.get(r.author_id), status=r.status,
            me={"starred": r.id in starred, "is_author": r.author_id == user.id} if user else None,
        )
        for r in routes
    ]


def _distance(r: Route, road: dict | None, path: list) -> float | None:
    """По дорогам → указанная админом → по прямым между остановками."""
    if road:
        return round(sum(leg["km"] for leg in road["legs"]), 1)
    if r.distance_km is not None:
        return r.distance_km
    return path_length_km(path) if len(path) > 1 else None


async def route_detail(db: AsyncSession, route: Route, user: CurrentUser | None) -> RouteDetailOut:
    v = await get_viewer(db, user)
    base = (await route_outs(db, [route], user, v))[0]
    rows = (await db.execute(
        select(RouteStop.position, RouteStop.note_en, RouteStop.leg_mode, RouteStop.leg_via, Place)
        .join(Place, Place.id == RouteStop.place_id)
        .where(RouteStop.route_id == route.id, Place.status == "published").order_by(RouteStop.position)
    )).all()
    places = await place_outs(db, [r.Place for r in rows], user, v=v)
    road = roads.current(route.road, [roads.Stop(r.Place, r.leg_mode, r.leg_via) for r in rows])
    stops = []
    for i, (r, p) in enumerate(zip(rows, places)):
        leg = road["legs"][i - 1] if road and i > 0 else None
        stops.append(RouteStopOut(
            position=r.position, note_en=r.note_en, place=p, dwell_min=roads.dwell_min(r.Place),
            leg_km=leg["km"] if leg else None, leg_min=round(leg["min"]) if leg else None,
            leg_by_road=leg["road"] if leg else None,
            leg_requires_4x4=(leg["road"] is False or r.Place.requires_4x4) if leg else None,
        ))
    return RouteDetailOut(**base.model_dump(), stops=stops)
