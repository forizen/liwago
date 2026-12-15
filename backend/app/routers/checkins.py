"""Чекин в месте: GPS (всегда) + QR-табличка (на ценных местах, даёт бонус).

Офлайн: в пустыне нет связи — приложение запоминает чекин (координаты + recorded_at) и отправляет,
когда появится сеть. Все проверки (радиус, «телепортация», лимит в день) идут по recorded_at.
Фото места — необязательное доказательство: чекин засчитан сразу, фото смотрит модератор при подозрениях.
"""

import hmac
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, File, Query, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import String, cast, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import CurrentUser, get_current_user, require_admin
from app.db import get_db
from app.errors import ApiError
from app.models import Business, Checkin, Place, Profile
from app.rules import get_rules
from app.schemas import (
    CheckinIn,
    CheckinOut,
    CheckinReviewIn,
    ItemsOut,
    ModCheckinOut,
    MyCheckinOut,
)
from app.services import audit, media, notify, progress
from app.services.locks import lock_user
from app.services.places import viewer
from app.services.security import code_hmac, haversine_m
from app.services.views import effective_radius
from app.timeutil import now_utc, uae_date

router = APIRouter(tags=["checkins"])



async def _check_travel(db: AsyncSession, user_id: uuid.UUID, lat: float, lng: float, at) -> None:
    """«Телепортация» относительно соседних по времени чекинов — до и после (офлайн-чекины
    могут прийти не по порядку)."""
    rules = get_rules().checkins
    max_kmh, min_s = rules.max_travel_kmh, rules.min_travel_seconds
    mine = (Checkin.user_id == user_id, Checkin.status != "rejected")
    prev = await db.scalar(select(Checkin).where(*mine, Checkin.recorded_at <= at)
                           .order_by(Checkin.recorded_at.desc()).limit(1))
    nxt = await db.scalar(select(Checkin).where(*mine, Checkin.recorded_at > at)
                          .order_by(Checkin.recorded_at).limit(1))
    for other in (prev, nxt):
        if other is None:
            continue
        hours = max(abs((at - other.recorded_at).total_seconds()), min_s) / 3600
        if haversine_m(other.lat, other.lng, lat, lng) / 1000 / hours > max_kmh:
            raise ApiError(409, "IMPOSSIBLE_TRAVEL", "Check-in rejected: movement speed is not realistic")


@router.post("/checkins", response_model=CheckinOut, status_code=201)
async def create_checkin(body: CheckinIn, user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rules, privacy, now = get_rules().checkins, get_rules().privacy, now_utc()
    if privacy.require_for_checkins:
        consent = await db.scalar(select(Profile.consent_version).where(Profile.id == user.id))
        if consent != privacy.policy_version:
            raise ApiError(403, "CONSENT_REQUIRED", "Accept the privacy policy to check in", {"policy_version": privacy.policy_version})

    at = body.recorded_at or now
    if at.tzinfo is None:
        raise ApiError(422, "VALIDATION_ERROR", "recorded_at must include a timezone, e.g. 2026-12-07T10:00:00Z")
    if at > now + timedelta(minutes=2):
        raise ApiError(422, "CHECKIN_IN_FUTURE", "recorded_at is in the future — check the device clock")
    if now - at > timedelta(hours=rules.offline_max_hours):
        raise ApiError(422, "CHECKIN_TOO_OLD", "Offline check-in is too old", {"max_hours": rules.offline_max_hours})

    await lock_user(db, user.id)  # параллельные чекины одного пользователя — по очереди (лимиты, телепортация)
    place = await db.get(Place, body.place_id)
    if place is None or place.status != "published":
        raise ApiError(404, "NOT_FOUND", "Place not found")
    # Секретное место откроется по XP. Отказываем ДО расчёта расстояния: иначе по distance_m в ответе
    # TOO_FAR можно было бы вычислить точку, которую сервер прячет.
    if place.required_xp > 0 and not (await viewer(db, user)).unlocked(place):
        raise ApiError(403, "PLACE_LOCKED", "This secret place opens at a higher XP", {"required_xp": place.required_xp})

    # У партнёров визит засчитывается по чеку, иначе любой прохожий получит штамп кафе.
    if rules.partners_require_purchase and await db.scalar(select(Business.id).where(
        Business.place_id == place.id, Business.status == "active", Business.allow_gps_checkin.is_(False))):
        raise ApiError(409, "PLACE_REQUIRES_PURCHASE", "Upload a receipt from this place to get its stamp")

    if body.accuracy_m > rules.max_gps_accuracy_m:
        raise ApiError(422, "LOW_GPS_ACCURACY", "GPS accuracy is too low, try again in the open",
                       {"max_accuracy_m": rules.max_gps_accuracy_m})

    radius = effective_radius(place)
    distance = haversine_m(body.lat, body.lng, place.lat, place.lng)
    # Погрешность GPS прощаем, но не больше самого радиуса.
    if distance > radius + min(body.accuracy_m, radius):
        raise ApiError(409, "TOO_FAR", "You are too far from this place", {"distance_m": round(distance), "radius_m": radius})

    method = "gps"
    if body.qr_code is not None:
        if place.qr_secret_hash is None or not hmac.compare_digest(code_hmac(body.qr_code), place.qr_secret_hash):
            raise ApiError(422, "INVALID_QR", "This QR code does not belong to this place")
        method = "qr"

    visit_date = uae_date(at)
    today = await db.scalar(select(func.count()).select_from(Checkin).where(Checkin.user_id == user.id, Checkin.visit_date == visit_date))
    if today >= rules.per_day:
        raise ApiError(429, "DAILY_LIMIT", "Daily check-in limit reached", {"limit": rules.per_day})

    await _check_travel(db, user.id, body.lat, body.lng, at)

    # Признаки подделки GPS — не блокируем (ложные срабатывания), а помечаем для модератора.
    # Признаки подделки GPS. exact_pin — не засчитываем, пока не посмотрит модератор;
    # остальные только помечаем (у них много ложных срабатываний).
    flags = []
    exact_pin = distance <= rules.exact_pin_review_m
    if exact_pin:
        flags.append("exact_pin")       # стоит ровно в точке метки — типично для фейкового GPS
    if body.accuracy_m == 0:
        flags.append("zero_accuracy")   # реальный GPS не бывает с погрешностью 0
    if now - at > timedelta(minutes=10):
        flags.append("offline")

    xp_before = await progress.get_xp(db, user.id)
    checkin = Checkin(
        user_id=user.id, place_id=place.id, method=method, lat=body.lat, lng=body.lng,
        accuracy_m=body.accuracy_m, distance_m=round(distance), visit_date=visit_date,
        recorded_at=at, flags=flags, created_at=now, status="pending_review" if exact_pin else "accepted",
    )
    try:
        async with db.begin_nested():
            db.add(checkin)
    except IntegrityError:
        raise ApiError(409, "ALREADY_CHECKED_IN_TODAY", "You already checked in here today")

    if exact_pin:
        await db.commit()
        return CheckinOut(checkin_id=checkin.id, method=method, distance_m=round(distance), status="pending_review", progress=None)
    update = await progress.on_place_visit(db, user.id, place, method == "qr", xp_before)
    checkin.xp_awarded = update.xp_awarded
    await db.commit()
    return CheckinOut(checkin_id=checkin.id, method=method, distance_m=round(distance), progress=update)


@router.get("/me/checkins", response_model=ItemsOut)
async def my_checkins(
    reviewed_since: datetime | None = None,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Мои чекины. ?reviewed_since= — только решённые модератором после этого момента (для тостов
    «чекин подтверждён, +N XP» / «отклонён»), как у /me/receipts."""
    q = select(Checkin, Place.name_en).join(Place, Place.id == Checkin.place_id).where(Checkin.user_id == user.id)
    if reviewed_since is not None:
        if reviewed_since.tzinfo is None:
            raise ApiError(422, "VALIDATION_ERROR", "reviewed_since must include a timezone")
        q = q.where(Checkin.reviewed_at > reviewed_since).order_by(Checkin.reviewed_at)
    else:
        q = q.order_by(Checkin.recorded_at.desc())
    rows = (await db.execute(q.limit(200))).all()
    return ItemsOut(items=[
        MyCheckinOut(id=c.id, place_id=c.place_id, place_name=name, status=c.status, xp_awarded=c.xp_awarded,
                     review_reason=c.review_reason, reviewed_at=c.reviewed_at, recorded_at=c.recorded_at)
        for c, name in rows
    ])


@router.post("/checkins/{checkin_id}/photo", status_code=204)
async def attach_photo(
    checkin_id: uuid.UUID, file: UploadFile = File(...),
    user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db),
):
    """Фото места к своему чекину — одно, в течение offline_max_hours. Одобряется сразу."""
    rules = get_rules()
    c = await db.get(Checkin, checkin_id)
    if c is None or c.user_id != user.id:
        raise ApiError(404, "NOT_FOUND", "Check-in not found")
    if c.photo_path:
        raise ApiError(409, "PHOTO_ALREADY_ATTACHED", "This check-in already has a photo")
    if now_utc() - c.created_at > timedelta(hours=max(rules.checkins.offline_max_hours, 1)):
        raise ApiError(409, "TOO_LATE", "Photo can be attached only soon after the check-in")
    media.require_type(file, "Upload a JPEG, PNG or WebP photo")
    data = await media.read_upload(file, "Photo is too large", {"max_mb": rules.receipts.max_photo_mb})
    # Как у чеков: проверка по содержимому, без EXIF (GPS и модель телефона не храним), всегда JPEG
    jpeg = await media.to_jpeg(data)
    c.photo_path = str(media.write(media.media_root() / "checkins", f"{c.id}.jpg", jpeg))
    await db.commit()
    return Response(status_code=204)


# ── Модерация ──

@router.get("/mod/checkins", response_model=ItemsOut, tags=["moderation"])
async def mod_checkins(
    user_id: uuid.UUID | None = None,
    only: Literal["all", "flagged", "pending"] = Query("flagged"),
    _: CurrentUser = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Чекины для проверки: по умолчанию — с подозрениями; pending — ждут решения (exact_pin);
    ?user_id= — вся история пользователя."""
    q = select(Checkin, Place.name_en).join(Place, Place.id == Checkin.place_id)
    if only == "pending":
        q = q.where(Checkin.status == "pending_review")
    elif only == "flagged":  # фильтр в SQL, а не в Python после LIMIT — иначе старые подозрительные терялись
        q = q.where(cast(Checkin.flags, String) != "[]")
    if user_id:
        q = q.where(Checkin.user_id == user_id)
    rows = (await db.execute(q.order_by(Checkin.created_at.desc()).limit(200))).all()
    items = [
        ModCheckinOut(id=c.id, user_id=c.user_id, place_id=c.place_id, place_name=name, method=c.method, lat=c.lat, lng=c.lng,
                      accuracy_m=c.accuracy_m, distance_m=c.distance_m, recorded_at=c.recorded_at, created_at=c.created_at,
                      flags=c.flags, has_photo=bool(c.photo_path), status=c.status)
        for c, name in rows
    ]
    return ItemsOut(items=items)


@router.get("/mod/checkins/{checkin_id}/photo", tags=["moderation"])
async def mod_checkin_photo(checkin_id: uuid.UUID, _: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    c = await db.get(Checkin, checkin_id)
    if c is None or not c.photo_path or not Path(c.photo_path).exists():
        raise ApiError(404, "NOT_FOUND", "Photo not found")
    return FileResponse(c.photo_path, headers={"Cache-Control": "private, no-store"})


@router.post("/mod/checkins/{checkin_id}/review", response_model=MyCheckinOut, tags=["moderation"])
async def review_checkin(
    checkin_id: uuid.UUID,
    body: CheckinReviewIn,
    mod: CurrentUser = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Решение по чекину «ровно в точке»: одобрить (XP и штамп начисляются сейчас) или отклонить с причиной."""
    if not body.approve and body.reason is None:
        raise ApiError(422, "REASON_REQUIRED", "Give a reason when rejecting")
    owner = await db.scalar(select(Checkin.user_id).where(Checkin.id == checkin_id))
    if owner == mod.id:
        raise ApiError(403, "FORBIDDEN", "You cannot review your own check-in")
    now = now_utc()
    # Условный UPDATE: два модератора одновременно не начислят XP дважды.
    claimed = await db.scalar(
        update(Checkin).where(Checkin.id == checkin_id, Checkin.status == "pending_review")
        .values(status="accepted" if body.approve else "rejected", reviewed_at=now,
                review_reason=None if body.approve else body.reason)
        .returning(Checkin.id)
    )
    if claimed is None:
        if await db.get(Checkin, checkin_id) is None:
            raise ApiError(404, "NOT_FOUND", "Check-in not found")
        raise ApiError(409, "ALREADY_REVIEWED", "This check-in was already reviewed")
    c = await db.get(Checkin, checkin_id, populate_existing=True)
    place = await db.get(Place, c.place_id)
    if body.approve:
        xp_before = await progress.get_xp(db, c.user_id)
        upd = await progress.on_place_visit(db, c.user_id, place, c.method == "qr", xp_before)
        c.xp_awarded = upd.xp_awarded
        notify.push(db, c.user_id, "checkin_approved", c.id, place_id=str(place.id), place_name=place.name_en,
                    xp_awarded=upd.xp_awarded, level_up=upd.level_up, level=upd.level)
    else:
        notify.push(db, c.user_id, "checkin_rejected", c.id, place_id=str(place.id), place_name=place.name_en,
                    reason=c.review_reason)
    audit.log(db, mod, "checkin.review", "checkin", c.id, mod.ip, approve=body.approve, reason=c.review_reason)
    await db.commit()
    return MyCheckinOut(id=c.id, place_id=c.place_id, place_name=place.name_en, status=c.status, xp_awarded=c.xp_awarded,
                        review_reason=c.review_reason, reviewed_at=c.reviewed_at, recorded_at=c.recorded_at)
