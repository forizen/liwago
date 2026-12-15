"""Раздел «Остальное» админки, часть 2: контент — места, маршруты, челленджи, награды, бизнесы, сезоны, объявления.

Правила:
  * ничего не удаляется насовсем: status=archived / is_active=false (на это ссылаются чекины, чеки, награды);
  * создаётся черновиком (draft / is_active=false) — сначала проверить, потом опубликовать;
  * каждое изменение — запись в audit_log (что поменялось), в той же транзакции;
  * после изменения сбрасывается кэш, иначе туристы ещё 30 секунд видят старое.
"""

import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, File, Query, Response, UploadFile
from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app import cache
from app.auth import CurrentUser, require_admin
from app.db import get_db
from app.errors import ApiError
from app.models import (
    Announcement,
    Business,
    BusinessMember,
    Challenge,
    DiscountTier,
    Place,
    PlacePhoto,
    Profile,
    Reward,
    Route,
    RouteStop,
    Season,
)
from app.schemas import ItemsOut
from app.schemas_admin import (
    AdminRouteCreate,
    AdminRouteUpdate,
    AnnouncementIn,
    AnnouncementUpdate,
    BusinessCreate,
    BusinessUpdate,
    ChallengeCreate,
    ChallengeUpdate,
    PlaceCreate,
    PlacePhotoUpdate,
    PlaceUpdate,
    RewardCreate,
    RewardUpdate,
    SeasonIn,
    SeasonUpdate,
    TiersIn,
)
from app.services import audit, media, roads
from app.services.receipts import normalize_name
from app.services.security import code_hmac, grouped_code

router = APIRouter(prefix="/admin", tags=["admin: content"])
Admin = Depends(require_admin)

_HIDDEN_COLUMNS = {"qr_secret_hash"}


def _row(obj: Any, **extra) -> dict:
    """ORM-объект → dict (все колонки, кроме секретов)."""
    out = {c.key: getattr(obj, c.key) for c in obj.__table__.columns if c.key not in _HIDDEN_COLUMNS}
    if isinstance(obj, Place):
        out["has_qr_code"] = obj.qr_secret_hash is not None
    return {**out, **extra}


def _apply(obj: Any, data: dict) -> dict:
    """Применяет изменения и возвращает diff {поле: [было, стало]} для журнала."""
    diff = {}
    cols = obj.__table__.columns
    for k, v in data.items():
        if v is None and k in cols and not cols[k].nullable:
            # Явный null в обязательном поле: иначе 500 от БД или JSON null в NOT NULL JSON-колонке.
            raise ApiError(422, "VALIDATION_ERROR", f"{k} cannot be null", {"field": k})
        old = getattr(obj, k)
        if old != v:
            diff[k] = [old, v]
            setattr(obj, k, v)
    return diff


async def _get(db: AsyncSession, model, obj_id: uuid.UUID, lock: bool = False):
    """lock=True — строка блокируется до конца транзакции (Postgres): параллельные правки ждут друг друга."""
    obj = await db.get(model, obj_id, with_for_update=lock or None, populate_existing=lock)
    if obj is None:
        raise ApiError(404, "NOT_FOUND", f"{model.__name__} not found")
    return obj


async def _commit(db: AsyncSession, conflict_code: str, message: str) -> None:
    """commit, а нарушение UNIQUE (slug, code, TRN…) — понятный 409, а не 500."""
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise ApiError(409, conflict_code, message)


async def _insert(db: AsyncSession, obj: Any, conflict_code: str, message: str) -> None:
    """INSERT в savepoint: нарушение UNIQUE — 409 (а не 500), остальная транзакция цела."""
    try:
        async with db.begin_nested():
            db.add(obj)
    except IntegrityError:
        raise ApiError(409, conflict_code, message)


async def _save_image(file: UploadFile, folder: str, prefix: str) -> str:
    """Картинка проверяется по содержимому (Pillow), пересохраняется в JPEG без EXIF. Имя — случайное:
    у «секретных» мест фото не должно находиться перебором адреса."""
    media.require_type(file, "Upload a JPEG, PNG or WebP image")
    jpeg = await media.to_jpeg(await media.read_upload(file, "Image is too large"))
    return media.publish(folder, media.random_name(prefix), jpeg)


# ───────────────────────── Места ─────────────────────────

@router.get("/places", response_model=ItemsOut)
async def list_places(
    status: Literal["draft", "published", "archived"] | None = None, q: str | None = Query(None, max_length=60),
    _: CurrentUser = Admin, db: AsyncSession = Depends(get_db),
):
    query = select(Place)
    if status:
        query = query.where(Place.status == status)
    if q:
        query = query.where(or_(func.lower(Place.name_en).contains(q.lower(), autoescape=True), Place.slug.contains(q.lower(), autoescape=True)))
    return ItemsOut(items=[_row(p) for p in (await db.scalars(query.order_by(Place.name_en).limit(500))).all()])


@router.post("/places", status_code=201)
async def create_place(body: PlaceCreate, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    p = Place(**body.model_dump(exclude_none=True))
    await _insert(db, p, "SLUG_TAKEN", "This slug is already used")
    audit.log(db, admin, "place.create", "place", p.id, admin.ip, **body.model_dump())
    await _commit(db, "SLUG_TAKEN", "This slug is already used")
    cache.invalidate("places", "routes")
    return _row(p)


@router.patch("/places/{place_id}")
async def update_place(place_id: uuid.UUID, body: PlaceUpdate, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    p = await _get(db, Place, place_id)
    data = body.model_dump(exclude_unset=True)
    if data.get("required_xp") and await db.scalar(select(Business.id).where(Business.place_id == p.id)):
        raise ApiError(409, "PARTNER_CANNOT_BE_SECRET", "A partner business can't be a secret place")
    diff = _apply(p, data)
    if diff:
        audit.log(db, admin, "place.update", "place", p.id, admin.ip, changes=diff)
    await db.commit()
    cache.invalidate("places", "routes", "rankings")
    return _row(p)


@router.post("/places/{place_id}/image")
async def place_image(
    place_id: uuid.UUID, kind: Literal["cover", "stamp"] = Query("cover"), file: UploadFile = File(...),
    admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db),
):
    p = await _get(db, Place, place_id)
    url = await _save_image(file, "places", f"{p.slug}-{kind}")
    attr = "cover_image_url" if kind == "cover" else "stamp_image_url"
    old = getattr(p, attr)
    setattr(p, attr, url)
    audit.log(db, admin, "place.image", "place", p.id, admin.ip, kind=kind, url=url)
    await db.commit()
    media.drop_public(old, "places")
    cache.invalidate("places")
    return _row(p)


# ── галерея ──

def _photo(ph: PlacePhoto) -> dict:
    return {"id": str(ph.id), "place_id": str(ph.place_id), "url": ph.url, "credit": ph.credit, "position": ph.position,
            "created_at": ph.created_at}


@router.get("/places/{place_id}/photos", response_model=ItemsOut)
async def place_photos(place_id: uuid.UUID, _: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    await _get(db, Place, place_id)
    rows = (await db.scalars(select(PlacePhoto).where(PlacePhoto.place_id == place_id).order_by(PlacePhoto.position, PlacePhoto.created_at))).all()
    return ItemsOut(items=[_photo(ph) for ph in rows])


@router.post("/places/{place_id}/photos", status_code=201)
async def add_place_photo(place_id: uuid.UUID, file: UploadFile = File(...), credit: str | None = Query(None, max_length=200),
                          admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    """Фото в галерею. credit — автор и лицензия («Zamir, public domain»): для фото из Википедии обязательно."""
    p = await _get(db, Place, place_id)
    if await db.scalar(select(func.count()).select_from(PlacePhoto).where(PlacePhoto.place_id == p.id)) >= 20:
        raise ApiError(409, "TOO_MANY_PHOTOS", "At most 20 photos per place")
    url = await _save_image(file, "places", f"{p.slug}-photo")
    last = await db.scalar(select(func.max(PlacePhoto.position)).where(PlacePhoto.place_id == p.id))
    ph = PlacePhoto(place_id=p.id, url=url, credit=(credit or "").strip() or None, position=(last or 0) + 1)
    db.add(ph)
    audit.log(db, admin, "place.photo_add", "place", p.id, admin.ip, url=url, credit=ph.credit)
    await db.commit()
    cache.invalidate("places")
    return _photo(ph)


@router.patch("/place-photos/{photo_id}")
async def update_place_photo(photo_id: uuid.UUID, body: PlacePhotoUpdate, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    ph = await _get(db, PlacePhoto, photo_id)
    diff = _apply(ph, body.model_dump(exclude_unset=True))
    if diff:
        audit.log(db, admin, "place.photo_update", "place", ph.place_id, admin.ip, photo=ph.id, changes=diff)
    await db.commit()
    cache.invalidate("places")
    return _photo(ph)


@router.delete("/place-photos/{photo_id}", status_code=204)
async def delete_place_photo(photo_id: uuid.UUID, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    ph = await _get(db, PlacePhoto, photo_id)
    url = ph.url
    await db.delete(ph)
    audit.log(db, admin, "place.photo_delete", "place", ph.place_id, admin.ip, url=url)
    await db.commit()
    media.drop_public(url, "places")
    cache.invalidate("places")
    return Response(status_code=204)


@router.post("/places/{place_id}/qr-code")
async def place_qr_code(place_id: uuid.UUID, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    """Новый код для QR-таблички на месте. Код показывается ОДИН раз (в БД — только HMAC):
    напечатайте табличку сразу. Старая табличка перестаёт работать."""
    p = await _get(db, Place, place_id)
    code = grouped_code("LIWA")
    p.qr_secret_hash = code_hmac(code)
    audit.log(db, admin, "place.qr_code", "place", p.id, admin.ip)  # сам код в журнал не пишем
    await db.commit()
    cache.invalidate("places")
    return {"qr_code": code, "place_id": str(p.id), "note": "Shown once. Print the sign now."}


# ───────────────────────── Официальные маршруты ─────────────────────────

async def _check_admin_stops(db: AsyncSession, stops: list[uuid.UUID]) -> None:
    if len(set(stops)) != len(stops):
        raise ApiError(422, "DUPLICATE_STOPS", "Each place can appear in a route only once")
    found = await db.scalar(select(func.count()).select_from(Place).where(Place.id.in_(stops), Place.status != "archived"))
    if found != len(stops):
        raise ApiError(422, "UNKNOWN_PLACE", "Some stops are unknown or archived places")


async def _route_out(db: AsyncSession, r: Route) -> dict:
    stops = (await db.execute(select(RouteStop.place_id, RouteStop.note_en, RouteStop.leg_mode, RouteStop.leg_via)
                              .where(RouteStop.route_id == r.id).order_by(RouteStop.position))).all()
    out = _row(r, stops=[str(s.place_id) for s in stops], stop_notes={str(s.place_id): s.note_en for s in stops if s.note_en},
               stop_legs={str(s.place_id): {"mode": s.leg_mode, "via": s.leg_via} for s in stops if s.leg_mode})
    out.pop("road", None)
    road = r.road or {}
    out["road_status"] = "ok" if "legs" in road else "failed" if road.get("failed_at") else "pending"
    out["road_legs"] = road.get("legs")
    return out


async def _save_track(db: AsyncSession, r: Route, track: list) -> None:
    try:
        await roads.save_track(db, r, track)
    except roads.TrackError as e:
        raise ApiError(422, "BAD_TRACK", str(e), e.details)


def _check_legs(legs: dict | None, stops: list[uuid.UUID]) -> dict:
    """{id места: (mode | None, via | None)}; auto → без записи."""
    legs = legs or {}
    if set(legs) - set(stops):
        raise ApiError(422, "UNKNOWN_STOP", "stop_legs has places that are not stops of this route")
    if stops and stops[0] in legs and legs[stops[0]].mode != "auto":
        raise ApiError(422, "FIRST_STOP_HAS_NO_LEG", "The first stop has no leg before it")
    out = {}
    for pid, leg in legs.items():
        if leg.via and leg.mode != "sand":
            raise ApiError(422, "VIA_NEEDS_SAND", "Track points (via) are only for sand legs")
        if leg.mode != "auto":
            out[pid] = (leg.mode, leg.via)
    return out


def _check_notes(notes: dict | None, stops: list[uuid.UUID]) -> dict:
    notes = notes or {}
    if set(notes) - set(stops):
        raise ApiError(422, "UNKNOWN_STOP", "stop_notes has places that are not stops of this route")
    return notes


@router.get("/routes", response_model=ItemsOut)
async def list_routes(
    official: bool | None = None, status: Literal["draft", "pending_review", "published", "rejected", "archived"] | None = None,
    author_id: uuid.UUID | None = None, _: CurrentUser = Admin, db: AsyncSession = Depends(get_db),
):
    q = select(Route)
    if official is not None:
        q = q.where(Route.is_official == official)
    if status:
        q = q.where(Route.status == status)
    if author_id:
        q = q.where(Route.author_id == author_id)
    rows = (await db.scalars(q.order_by(Route.created_at.desc()).limit(500))).all()
    return ItemsOut(items=[await _route_out(db, r) for r in rows])


@router.post("/routes", status_code=201)
async def create_route(body: AdminRouteCreate, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    await _check_admin_stops(db, body.stops)
    notes = _check_notes(body.stop_notes, body.stops)
    legs = _check_legs(body.stop_legs, body.stops)
    data = body.model_dump(exclude={"stops", "stop_notes", "stop_legs", "track"})
    r = Route(**data, is_official=True, author_id=None)
    db.add(r)
    await db.flush()
    for i, pid in enumerate(body.stops, 1):
        mode, via = legs.get(pid, (None, None))
        db.add(RouteStop(route_id=r.id, position=i, place_id=pid, note_en=notes.get(pid), leg_mode=mode, leg_via=via))
    if body.track:
        await _save_track(db, r, body.track)
    audit.log(db, admin, "route.create", "route", r.id, admin.ip, **body.model_dump(mode="json", exclude={"track"}),
              track_points=len(body.track or []))
    await db.commit()
    cache.invalidate("routes", "rankings")
    return await _route_out(db, r)


@router.patch("/routes/{route_id}")
async def update_route(route_id: uuid.UUID, body: AdminRouteUpdate, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    """Только официальные маршруты. Пользовательские — скрыть/вернуть в разделе «Модерация»."""
    r = await _get(db, Route, route_id)
    if not r.is_official:
        raise ApiError(409, "NOT_OFFICIAL", "User routes are moderated, not edited (hide/restore in moderation)")
    data = body.model_dump(exclude_unset=True)
    stops = data.pop("stops", None)
    notes = data.pop("stop_notes", None)
    legs_in = data.pop("stop_legs", None)
    track = data.pop("track", None)
    diff = _apply(r, data)
    if stops is not None or notes is not None or legs_in is not None:
        current = (await db.execute(select(RouteStop.place_id, RouteStop.note_en, RouteStop.leg_mode, RouteStop.leg_via)
                                    .where(RouteStop.route_id == r.id).order_by(RouteStop.position))).all()
        new_stops = stops if stops is not None else [c.place_id for c in current]
        if stops is not None:
            await _check_admin_stops(db, stops)
        # Заметки не переданы — сохраняем прежние у тех мест, что остались в маршруте.
        new_notes = _check_notes(notes, new_stops) if notes is not None else {c.place_id: c.note_en for c in current if c.note_en and c.place_id in new_stops}
        # Режимы участков: не переданы — сохраняем у оставшихся мест (кроме первого: перед ним участка нет)
        new_legs = (_check_legs(body.stop_legs, new_stops) if legs_in is not None
                    else {c.place_id: (c.leg_mode, c.leg_via) for c in current if c.leg_mode and c.place_id in new_stops[1:]})
        await db.execute(delete(RouteStop).where(RouteStop.route_id == r.id))
        await db.flush()
        for i, pid in enumerate(new_stops, 1):
            mode, via = new_legs.get(pid, (None, None))
            db.add(RouteStop(route_id=r.id, position=i, place_id=pid, note_en=new_notes.get(pid), leg_mode=mode, leg_via=via))
        if legs_in is not None:
            diff["stop_legs"] = [None, {str(k): v for k, v in legs_in.items()}]
    if track:
        await _save_track(db, r, track)
        diff["track_points"] = [None, len(track)]
        if stops is not None:
            diff["stops"] = [None, stops]
        if notes is not None:
            diff["stop_notes"] = [None, {str(k): v for k, v in notes.items()}]
    if diff:
        audit.log(db, admin, "route.update", "route", r.id, admin.ip, changes=diff)
    await db.commit()
    cache.invalidate("routes", "rankings")
    return await _route_out(db, r)


@router.post("/routes/{route_id}/track")
async def route_track(route_id: uuid.UUID, file: UploadFile = File(...), admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    """GPX-файл поездки → линия маршрута, км и время по нему. Остановки маршрута должны быть на треке (≤ 1 км)."""
    r = await _get(db, Route, route_id)
    data = await file.read(10 * 1024 * 1024 + 1)
    if len(data) > 10 * 1024 * 1024:
        raise ApiError(413, "FILE_TOO_LARGE", "GPX file is larger than 10 MB")
    try:
        track = roads.parse_gpx(data)
    except roads.TrackError as e:
        raise ApiError(422, "BAD_TRACK", str(e), e.details)
    await _save_track(db, r, track)
    audit.log(db, admin, "route.track", "route", r.id, admin.ip, track_points=len(track))
    await db.commit()
    cache.invalidate("routes", "rankings")
    return await _route_out(db, r)


@router.post("/routes/{route_id}/image")
async def route_image(route_id: uuid.UUID, file: UploadFile = File(...), admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    """Обложка официального маршрута."""
    r = await _get(db, Route, route_id)
    if not r.is_official:
        raise ApiError(409, "NOT_OFFICIAL", "Only official routes have covers")
    url = await _save_image(file, "routes", "route")
    old, r.cover_image_url = r.cover_image_url, url
    audit.log(db, admin, "route.image", "route", r.id, admin.ip, url=url)
    await db.commit()
    media.drop_public(old, "routes")
    cache.invalidate("routes")
    return await _route_out(db, r)


# ───────────────────────── Челленджи ─────────────────────────

def _requirements(reqs) -> list[dict]:
    return [r.model_dump(mode="json", exclude_none=True) for r in reqs]


async def _check_requirement_places(db: AsyncSession, reqs: list[dict]) -> None:
    ids = {uuid.UUID(p) for r in reqs for p in r.get("place_ids", [])}
    if ids and await db.scalar(select(func.count()).select_from(Place).where(Place.id.in_(ids))) != len(ids):
        raise ApiError(422, "UNKNOWN_PLACE", "Some place_ids do not exist")


@router.get("/challenges", response_model=ItemsOut)
async def list_challenges(_: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    return ItemsOut(items=[_row(c) for c in (await db.scalars(select(Challenge).order_by(Challenge.code))).all()])


@router.post("/challenges", status_code=201)
async def create_challenge(body: ChallengeCreate, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    reqs = _requirements(body.requirements)
    await _check_requirement_places(db, reqs)
    c = Challenge(**body.model_dump(exclude={"requirements"}), requirements=reqs)
    await _insert(db, c, "CODE_TAKEN", "This code is already used")
    audit.log(db, admin, "challenge.create", "challenge", c.id, admin.ip, code=c.code, requirements=reqs, xp_reward=c.xp_reward)
    await _commit(db, "CODE_TAKEN", "This code is already used")
    return _row(c)


@router.patch("/challenges/{challenge_id}")
async def update_challenge(challenge_id: uuid.UUID, body: ChallengeUpdate, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    """Внимание: уже выполненные челленджи не пересчитываются — меняйте условия до запуска."""
    c = await _get(db, Challenge, challenge_id)
    data = body.model_dump(exclude_unset=True, exclude={"requirements"})
    if body.requirements is not None:
        data["requirements"] = _requirements(body.requirements)
        await _check_requirement_places(db, data["requirements"])
    diff = _apply(c, data)
    if c.starts_at and c.ends_at and c.starts_at >= c.ends_at:
        raise ApiError(422, "VALIDATION_ERROR", "starts_at must be before ends_at")
    if diff:
        audit.log(db, admin, "challenge.update", "challenge", c.id, admin.ip, changes=diff)
    await db.commit()
    return _row(c)


@router.post("/challenges/{challenge_id}/image")
async def challenge_image(challenge_id: uuid.UUID, file: UploadFile = File(...), admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    c = await _get(db, Challenge, challenge_id)
    url = await _save_image(file, "stamps", c.code)
    old, c.stamp_image_url = c.stamp_image_url, url
    audit.log(db, admin, "challenge.image", "challenge", c.id, admin.ip, url=url)
    await db.commit()
    media.drop_public(old, "stamps")
    return _row(c)


# ───────────────────────── Награды ─────────────────────────

async def _check_reward_refs(db: AsyncSession, business_id: uuid.UUID | None, challenge_id: uuid.UUID | None) -> None:
    if business_id and await db.get(Business, business_id) is None:
        raise ApiError(422, "UNKNOWN_BUSINESS", "Business not found")
    if challenge_id and await db.get(Challenge, challenge_id) is None:
        raise ApiError(422, "UNKNOWN_CHALLENGE", "Challenge not found")


@router.get("/rewards", response_model=ItemsOut)
async def list_rewards(_: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    return ItemsOut(items=[_row(r) for r in (await db.scalars(select(Reward).order_by(Reward.code))).all()])


@router.post("/rewards", status_code=201)
async def create_reward(body: RewardCreate, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    await _check_reward_refs(db, body.business_id, body.unlock_challenge_id)
    r = Reward(**body.model_dump())
    await _insert(db, r, "CODE_TAKEN", "This code is already used")
    audit.log(db, admin, "reward.create", "reward", r.id, admin.ip, **body.model_dump())
    await _commit(db, "CODE_TAKEN", "This code is already used")
    return _row(r)


@router.patch("/rewards/{reward_id}")
async def update_reward(reward_id: uuid.UUID, body: RewardUpdate, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    """kind, business_id и is_numbered после создания не меняются — на них завязаны выданные экземпляры."""
    r = await _get(db, Reward, reward_id, lock=True)  # issued_count свежий: параллельные выдачи ждут
    data = body.model_dump(exclude_unset=True)
    await _check_reward_refs(db, None, data.get("unlock_challenge_id"))
    if data.get("total_supply") is not None and data["total_supply"] < r.issued_count:
        raise ApiError(409, "SUPPLY_BELOW_ISSUED", f"Already issued {r.issued_count}", {"issued": r.issued_count})
    diff = _apply(r, data)
    for a, b in (("claimable_from", "claimable_until"), ("redeemable_from", "redeemable_until")):
        if getattr(r, a) and getattr(r, b) and getattr(r, a) >= getattr(r, b):
            raise ApiError(422, "VALIDATION_ERROR", f"{a} must be before {b}")
    if diff:
        audit.log(db, admin, "reward.update", "reward", r.id, admin.ip, changes=diff)
    await db.commit()
    return _row(r)


@router.post("/rewards/{reward_id}/image")
async def reward_image(reward_id: uuid.UUID, file: UploadFile = File(...), admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    r = await _get(db, Reward, reward_id)
    url = await _save_image(file, "rewards", r.code)
    old, r.image_url = r.image_url, url
    audit.log(db, admin, "reward.image", "reward", r.id, admin.ip, url=url)
    await db.commit()
    media.drop_public(old, "rewards")
    return _row(r)


# ───────────────────────── Бизнесы ─────────────────────────

async def _check_receipt_names(db: AsyncSession, names: list[str], business_id: uuid.UUID | None) -> None:
    """Название на чеке не может принадлежать двум бизнесам: иначе чеки одного засчитаются другому."""
    mine = {normalize_name(n) for n in names} - {""}
    if len(mine) != len({normalize_name(n) for n in names}):
        raise ApiError(422, "VALIDATION_ERROR", "A receipt name is empty after normalization")
    others = (await db.scalars(select(Business).where(Business.id != business_id) if business_id else select(Business))).all()
    for o in others:
        clash = mine & {normalize_name(n) for n in o.receipt_names}
        if clash:
            raise ApiError(409, "RECEIPT_NAME_TAKEN", "This receipt name belongs to another business",
                           {"names": sorted(clash), "business_id": str(o.id)})


async def _business_out(db: AsyncSession, b: Business) -> dict:
    place = await db.get(Place, b.place_id)
    tiers = (await db.scalars(select(DiscountTier).where(DiscountTier.business_id == b.id).order_by(DiscountTier.min_xp))).all()
    members = (await db.execute(select(BusinessMember.user_id, Profile.display_name).join(Profile, Profile.id == BusinessMember.user_id)
                                .where(BusinessMember.business_id == b.id))).all()
    return _row(b, place_slug=place.slug, place_name=place.name_en,
                discount_tiers=[{"id": str(t.id), "min_xp": t.min_xp, "percent": t.percent, "title_en": t.title_en} for t in tiers],
                members=[{"user_id": str(u), "display_name": n} for u, n in members])


@router.get("/businesses", response_model=ItemsOut)
async def list_businesses(_: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    rows = (await db.scalars(select(Business).order_by(Business.created_at))).all()
    return ItemsOut(items=[await _business_out(db, b) for b in rows])


@router.post("/businesses", status_code=201)
async def create_business(body: BusinessCreate, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    """Бизнес привязывается к уже созданному месту на карте (сначала POST /admin/places)."""
    if (await _get(db, Place, body.place_id)).required_xp > 0:
        raise ApiError(409, "PARTNER_CANNOT_BE_SECRET", "A secret place can't be a partner business (set required_xp to 0 first)")
    await _check_receipt_names(db, body.receipt_names, None)
    b = Business(**body.model_dump())
    await _insert(db, b, "BUSINESS_CONFLICT", "This place already has a business, or the TRN is used by another business")
    audit.log(db, admin, "business.create", "business", b.id, admin.ip, **body.model_dump())
    await _commit(db, "BUSINESS_CONFLICT", "This place already has a business, or the TRN is used by another business")
    cache.invalidate("places")
    return await _business_out(db, b)


@router.patch("/businesses/{business_id}")
async def update_business(business_id: uuid.UUID, body: BusinessUpdate, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    b = await _get(db, Business, business_id)
    data = body.model_dump(exclude_unset=True)
    if data.get("receipt_names") is not None:
        await _check_receipt_names(db, data["receipt_names"], b.id)
    diff = _apply(b, data)
    if diff:
        audit.log(db, admin, "business.update", "business", b.id, admin.ip, changes=diff)
    await _commit(db, "TRN_TAKEN", "This TRN is used by another business")
    cache.invalidate("places")
    return await _business_out(db, b)


@router.put("/businesses/{business_id}/discount-tiers")
async def set_tiers(business_id: uuid.UUID, body: TiersIn, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    b = await _get(db, Business, business_id, lock=True)  # две одновременные замены ступеней — по очереди
    await db.execute(delete(DiscountTier).where(DiscountTier.business_id == b.id))
    for t in body.tiers:
        db.add(DiscountTier(business_id=b.id, **t.model_dump()))
    audit.log(db, admin, "business.tiers", "business", b.id, admin.ip, tiers=[t.model_dump() for t in body.tiers])
    await db.commit()
    cache.invalidate("places")
    return await _business_out(db, b)


@router.put("/businesses/{business_id}/members/{user_id}", status_code=201)
async def add_member(business_id: uuid.UUID, user_id: uuid.UUID, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    """Дать человеку доступ к бизнес-кабинету этого бизнеса. Человек должен уже войти в приложение."""
    b = await _get(db, Business, business_id)
    if await db.get(Profile, user_id) is None:
        raise ApiError(404, "NOT_FOUND", "User not found (they must sign in once first)")
    if await db.get(BusinessMember, (b.id, user_id)) is None:
        db.add(BusinessMember(business_id=b.id, user_id=user_id))
        audit.log(db, admin, "business.member_add", "business", b.id, admin.ip, user_id=user_id)
        await _commit(db, "ALREADY_MEMBER", "Already a member")
    return await _business_out(db, b)


@router.delete("/businesses/{business_id}/members/{user_id}")
async def remove_member(business_id: uuid.UUID, user_id: uuid.UUID, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    b = await _get(db, Business, business_id)
    res = await db.execute(delete(BusinessMember).where(BusinessMember.business_id == b.id, BusinessMember.user_id == user_id))
    if not res.rowcount:
        raise ApiError(404, "NOT_FOUND", "Not a member")
    audit.log(db, admin, "business.member_remove", "business", b.id, admin.ip, user_id=user_id)
    await db.commit()
    return await _business_out(db, b)


# ───────────────────────── Сезоны ─────────────────────────

@router.get("/seasons", response_model=ItemsOut)
async def list_seasons(_: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    return ItemsOut(items=[_row(s) for s in (await db.scalars(select(Season).order_by(Season.starts_at))).all()])


async def _check_season_overlap(db: AsyncSession, s: Season) -> None:
    clash = await db.scalar(select(Season.code).where(Season.id != s.id, Season.starts_at < s.ends_at, Season.ends_at > s.starts_at))
    if clash:
        raise ApiError(409, "SEASON_OVERLAP", f"Overlaps season {clash}", {"season": clash})


@router.post("/seasons", status_code=201)
async def create_season(body: SeasonIn, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    s = Season(**body.model_dump())
    s.id = uuid.uuid4()
    await _check_season_overlap(db, s)
    await _insert(db, s, "CODE_TAKEN", "This season code is already used")
    audit.log(db, admin, "season.create", "season", s.id, admin.ip, **body.model_dump())
    await _commit(db, "CODE_TAKEN", "This season code is already used")
    cache.invalidate("season")
    return _row(s)


@router.patch("/seasons/{season_id}")
async def update_season(season_id: uuid.UUID, body: SeasonUpdate, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    s = await _get(db, Season, season_id)
    diff = _apply(s, body.model_dump(exclude_unset=True, exclude_none=True))
    if not (s.starts_at <= s.festival_starts_at < s.festival_ends_at < s.ends_at):
        raise ApiError(422, "VALIDATION_ERROR", "need starts_at <= festival_starts_at < festival_ends_at < ends_at")
    await _check_season_overlap(db, s)
    if diff:
        audit.log(db, admin, "season.update", "season", s.id, admin.ip, changes=diff)
    await db.commit()
    cache.invalidate("season")
    return _row(s)


# ───────────────────────── Объявления ─────────────────────────

@router.get("/announcements", response_model=ItemsOut)
async def list_announcements(_: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    return ItemsOut(items=[_row(a) for a in (await db.scalars(select(Announcement).order_by(Announcement.starts_at.desc()).limit(200))).all()])


@router.post("/announcements", status_code=201)
async def create_announcement(body: AnnouncementIn, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    a = Announcement(**body.model_dump(), created_by=admin.id)
    db.add(a)
    await db.flush()
    audit.log(db, admin, "announcement.create", "announcement", a.id, admin.ip, title=a.title_en)
    await db.commit()
    cache.invalidate("announcements")
    return _row(a)


@router.patch("/announcements/{announcement_id}")
async def update_announcement(announcement_id: uuid.UUID, body: AnnouncementUpdate, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    a = await _get(db, Announcement, announcement_id)
    diff = _apply(a, body.model_dump(exclude_unset=True))
    if a.starts_at is None or (a.ends_at and a.starts_at >= a.ends_at):
        raise ApiError(422, "VALIDATION_ERROR", "starts_at must be set and before ends_at")
    if diff:
        audit.log(db, admin, "announcement.update", "announcement", a.id, admin.ip, changes=diff)
    await db.commit()
    cache.invalidate("announcements")
    return _row(a)


@router.delete("/announcements/{announcement_id}", status_code=204)
async def delete_announcement(announcement_id: uuid.UUID, admin: CurrentUser = Admin, db: AsyncSession = Depends(get_db)):
    a = await _get(db, Announcement, announcement_id)
    await db.delete(a)
    audit.log(db, admin, "announcement.delete", "announcement", announcement_id, admin.ip, title=a.title_en)
    await db.commit()
    cache.invalidate("announcements")
    return Response(status_code=204)
