"""Аватарки и друзья.

Аватарка: игрок загружает фото — сразу видит его сам (GET /me/avatar/pending), остальные видят старую
аватарку (или стандартную), пока админ не одобрит (/mod/avatars). Одобренная лежит в media/public/avatars.

Друзья: у каждого (вошедшего через Google/Apple) свой код LIWA-XXXXXX и QR со ссылкой. Запрос по коду →
второй принимает или отклоняет. Друг видит имя, аватарку, уровень, XP и паспорт (штампы без дат визитов).
"""

import asyncio
import io
import uuid
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, File, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import Field
from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import CurrentUser, require_admin, require_verified
from app.config import get_settings
from app.db import get_db
from app.errors import ApiError
from app.limits import counter
from app.models import Friendship, Profile, XpEvent
from app.rules import get_rules
from app.schemas import In, ItemsOut, MeOut, Out, PassportOut
from app.services import access, audit, media, notify, profile, progress
from app.services.locks import lock_user
from app.services.media import prepare_photo
from app.services.security import READABLE_ALPHABET, random_code
from app.timeutil import now_utc, xp_year

router = APIRouter(tags=["social"])

# ───────────────────────────── Аватарки ─────────────────────────────


def _avatar_jpeg(data: bytes) -> bytes:
    """Проверка и очистка как у всех фото (без EXIF), затем квадрат по центру rules.avatars.max_side_px."""
    from PIL import Image, ImageOps

    img = Image.open(io.BytesIO(prepare_photo(data)))
    side = get_rules().avatars.max_side_px
    img = ImageOps.fit(img.convert("RGB"), (side, side))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=85, optimize=True)
    return out.getvalue()


@router.post("/me/avatar", response_model=MeOut, tags=["me"])
async def upload_avatar(file: UploadFile = File(...), user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    """Новое фото профиля. Сразу видно самому игроку (avatar_pending=true, картинка — GET /me/avatar/pending),
    остальным — после одобрения админом. Повторная загрузка до проверки заменяет прежнюю."""
    media.require_type(file, "Upload a JPEG, PNG or WebP image")
    limit = get_rules().avatars.max_uploads_per_day
    if counter.hit("avatar", str(user.id), limit, window_s=86400) is not None:
        raise ApiError(429, "DAILY_LIMIT", "Too many avatar uploads today", {"limit": limit})
    data = await media.read_upload(file, "Image is too large")
    jpeg = await asyncio.to_thread(_avatar_jpeg, data)
    path = media.write(media.media_root() / "pending" / "avatars", media.random_name(str(user.id), 8), jpeg)
    p = await db.get(Profile, user.id, with_for_update=True, populate_existing=True)
    old = p.avatar_pending_path
    p.avatar_pending_path, p.avatar_pending_at = str(path), now_utc()
    try:
        await db.commit()
    except Exception:
        path.unlink(missing_ok=True)
        raise
    media.unlink(old)
    return profile.me_out(p, user)


@router.get("/me/avatar/pending", tags=["me"])
async def my_pending_avatar(user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    """Своё ещё не одобренное фото (только с токеном владельца)."""
    p = await db.get(Profile, user.id)
    if not p.avatar_pending_path or not Path(p.avatar_pending_path).exists():
        raise ApiError(404, "NOT_FOUND", "No avatar under review")
    return FileResponse(p.avatar_pending_path, media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})


@router.delete("/me/avatar", response_model=MeOut, tags=["me"])
async def delete_avatar(user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    """Убрать своё фото (и одобренное, и на проверке) — вернуть стандартную аватарку."""
    p = await db.get(Profile, user.id, with_for_update=True, populate_existing=True)
    pending, url = p.avatar_pending_path, p.avatar_url
    p.avatar_pending_path = p.avatar_pending_at = p.avatar_url = None
    await db.commit()
    media.unlink(pending)
    media.drop_public(url, "avatars")
    return profile.me_out(p, user)


# ── модерация аватарок ──


class AvatarRejectIn(In):
    reason: str | None = Field(None, max_length=200)  # увидит игрок в уведомлении


@router.get("/mod/avatars", response_model=ItemsOut, tags=["moderation"])
async def mod_avatars(_: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """Аватарки, ждущие проверки (старые — первыми)."""
    rows = (await db.scalars(select(Profile).where(Profile.avatar_pending_path.is_not(None), access.not_banned(Profile.id))
                             .order_by(Profile.avatar_pending_at).limit(200))).all()
    return ItemsOut(items=[{
        "user_id": str(p.id), "display_name": p.display_name, "submitted_at": p.avatar_pending_at,
        "image_url": f"/api/v1/mod/avatars/{p.id}/image", "current_avatar_url": p.avatar_url,
    } for p in rows])


async def _pending(db: AsyncSession, user_id: uuid.UUID, lock: bool = False) -> Profile:
    p = await db.get(Profile, user_id, with_for_update=lock or None, populate_existing=lock)
    if p is None or not p.avatar_pending_path:
        raise ApiError(404, "NOT_FOUND", "No avatar under review")
    return p


@router.get("/mod/avatars/{user_id}/image", tags=["moderation"])
async def mod_avatar_image(user_id: uuid.UUID, _: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    p = await _pending(db, user_id)
    if not Path(p.avatar_pending_path).exists():
        raise ApiError(404, "NOT_FOUND", "Image not found")
    return FileResponse(p.avatar_pending_path, media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})


@router.post("/mod/avatars/{user_id}/approve", tags=["moderation"])
async def approve_avatar(user_id: uuid.UUID, mod: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    p = await _pending(db, user_id, lock=True)
    src = Path(p.avatar_pending_path)
    if not src.exists():
        raise ApiError(409, "IMAGE_MISSING", "The image file is gone — reject it")
    url = media.publish("avatars", media.random_name(nbytes=16), src.read_bytes())  # без id игрока в адресе
    old = p.avatar_url
    p.avatar_url, p.avatar_pending_path, p.avatar_pending_at = url, None, None
    notify.push(db, p.id, "avatar_approved")
    audit.log(db, mod, "avatar.approve", "user", p.id, mod.ip)
    await db.commit()
    src.unlink(missing_ok=True)
    media.drop_public(old, "avatars")
    return {"user_id": str(p.id), "avatar_url": p.avatar_url}


@router.post("/mod/avatars/{user_id}/reject", tags=["moderation"])
async def reject_avatar(user_id: uuid.UUID, body: AvatarRejectIn, mod: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    p = await _pending(db, user_id, lock=True)
    path = p.avatar_pending_path
    p.avatar_pending_path = p.avatar_pending_at = None
    notify.push(db, p.id, "avatar_rejected", reason=body.reason)
    audit.log(db, mod, "avatar.reject", "user", p.id, mod.ip, reason=body.reason)
    await db.commit()
    media.unlink(path)
    return {"user_id": str(p.id), "status": "rejected"}


# ───────────────────────────── Друзья ─────────────────────────────

PREFIX = "LIWA-"


def _show(code: str) -> str:
    return PREFIX + code


def parse_code(raw: str) -> str | None:
    """«liwa-7k3q9p», «LIWA 7K3Q9P», «7K3Q9P» → «7K3Q9P»; мусор → None."""
    s = "".join(ch for ch in raw.upper() if ch.isalnum())
    if len(s) == 10 and s.startswith("LIWA"):
        s = s[4:]
    return s if len(s) == 6 and all(ch in READABLE_ALPHABET for ch in s) else None


def _pair(a: uuid.UUID, b: uuid.UUID) -> tuple[uuid.UUID, uuid.UUID]:
    return (a, b) if a < b else (b, a)


def _other(f: Friendship, me: uuid.UUID) -> uuid.UUID:
    return f.user_b if f.user_a == me else f.user_a


class FriendCodeOut(Out):
    code: str       # LIWA-XXXXXX — показать крупно и дать скопировать
    share_url: str  # закодировать в QR; открывает приложение с готовым кодом


class FriendRequestIn(In):
    code: str = Field(min_length=6, max_length=20)


class FriendOut(Out):
    user_id: uuid.UUID
    display_name: str
    avatar_url: str | None
    level: int
    xp: int            # за текущий XP-год
    places_visited: int
    since: datetime | None  # с какого момента друзья (у запросов — когда отправлен)


class FriendRequestsOut(Out):
    incoming: list[FriendOut]
    outgoing: list[FriendOut]


class FriendRequestResult(Out):
    status: str  # pending — ждём ответа; accepted — уже друзья (вторая сторона сама звала вас)
    friend: FriendOut


async def _new_code(db: AsyncSession) -> str:
    for _ in range(20):
        code = random_code(6)
        if not await db.scalar(select(Profile.id).where(Profile.friend_code == code)):
            return code
    raise ApiError(503, "TRY_AGAIN", "Could not create a code, try again")


async def _code_out(db: AsyncSession, p: Profile, regenerate: bool = False) -> FriendCodeOut:
    if p.friend_code is None or regenerate:
        for _ in range(3):  # гонка двух запросов за один код — упрётся в UNIQUE, берём другой
            p.friend_code = await _new_code(db)
            try:
                await db.commit()
                break
            except IntegrityError:
                await db.rollback()
                p = await db.get(Profile, p.id, populate_existing=True)
        else:
            raise ApiError(503, "TRY_AGAIN", "Could not create a code, try again")
    code = _show(p.friend_code)
    return FriendCodeOut(code=code, share_url=f"{get_settings().public_app_url.rstrip('/')}/friends/add?code={code}")


@router.get("/me/friend-code", response_model=FriendCodeOut, tags=["friends"])
async def my_friend_code(user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    return await _code_out(db, await db.get(Profile, user.id))


@router.post("/me/friend-code/regenerate", response_model=FriendCodeOut, tags=["friends"])
async def regenerate_friend_code(user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    """Новый код (старый перестаёт работать). Друзья и запросы остаются."""
    return await _code_out(db, await db.get(Profile, user.id), regenerate=True)


async def _friend_outs(db: AsyncSession, ids_since: list[tuple[uuid.UUID, datetime | None]]) -> list[FriendOut]:
    """Карточки игроков одним набором запросов. Забаненные не показываются."""
    ids = [i for i, _ in ids_since]
    if not ids:
        return []
    profiles = {p.id: p for p in (await db.scalars(select(Profile).where(Profile.id.in_(ids), access.not_banned(Profile.id)))).all()}
    year = xp_year(now_utc())
    xp = dict((await db.execute(select(XpEvent.user_id, func.coalesce(func.sum(XpEvent.amount), 0))
                                .where(XpEvent.user_id.in_(ids), XpEvent.xp_year == year).group_by(XpEvent.user_id))).all())
    places = dict((await db.execute(
        select(XpEvent.user_id, func.count(func.distinct(XpEvent.source_id)))
        .where(XpEvent.user_id.in_(ids), XpEvent.reason.in_(("place_first_visit", "business_first_purchase")))
        .group_by(XpEvent.user_id))).all())
    out = []
    for uid, since in ids_since:
        p = profiles.get(uid)
        if p is None:
            continue
        x = int(xp.get(uid, 0))
        out.append(FriendOut(user_id=uid, display_name=p.display_name, avatar_url=p.avatar_url, level=progress.level_for(x)[0],
                             xp=x, places_visited=int(places.get(uid, 0)), since=since))
    return out


def _mine(me: uuid.UUID):
    return or_(Friendship.user_a == me, Friendship.user_b == me)


@router.get("/me/friends", response_model=ItemsOut, tags=["friends"])
async def my_friends(user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    """Друзья, по XP за текущий год (для «рейтинга среди друзей» добавьте себя из /me/passport)."""
    rows = (await db.scalars(select(Friendship).where(_mine(user.id), Friendship.status == "accepted"))).all()
    items = await _friend_outs(db, [(_other(f, user.id), f.accepted_at) for f in rows])
    items.sort(key=lambda f: (-f.xp, f.display_name.lower()))
    return ItemsOut(items=items)


@router.get("/me/friends/requests", response_model=FriendRequestsOut, tags=["friends"])
async def my_requests(user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    rows = (await db.scalars(select(Friendship).where(_mine(user.id), Friendship.status == "pending")
                             .order_by(Friendship.created_at.desc()))).all()
    incoming = [(_other(f, user.id), f.created_at) for f in rows if f.requested_by != user.id]
    outgoing = [(_other(f, user.id), f.created_at) for f in rows if f.requested_by == user.id]
    return FriendRequestsOut(incoming=await _friend_outs(db, incoming), outgoing=await _friend_outs(db, outgoing))


async def _friends_count(db: AsyncSession, uid: uuid.UUID) -> int:
    return await db.scalar(select(func.count()).select_from(Friendship).where(_mine(uid), Friendship.status == "accepted"))


@router.post("/me/friends/requests", response_model=FriendRequestResult, status_code=201, tags=["friends"])
async def send_request(body: FriendRequestIn, user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    """Запрос в друзья по коду. Если этот человек уже звал вас — вы сразу друзья (status=accepted)."""
    rules = get_rules().friends
    code = parse_code(body.code)
    target = await db.scalar(select(Profile).where(Profile.friend_code == code)) if code else None
    if target is None or await access.is_banned(db, target.id):
        raise ApiError(404, "FRIEND_CODE_NOT_FOUND", "No player with this code")
    if target.id == user.id:
        raise ApiError(409, "CANNOT_ADD_SELF", "This is your own code")
    await lock_user(db, user.id)
    a, b = _pair(user.id, target.id)
    f = await db.get(Friendship, (a, b), with_for_update=True, populate_existing=True)
    if f is not None and f.status == "accepted":
        raise ApiError(409, "ALREADY_FRIENDS", "You are already friends")
    if f is not None and f.requested_by == user.id:
        raise ApiError(409, "ALREADY_REQUESTED", "Request already sent")
    if await _friends_count(db, user.id) >= rules.max_friends or await _friends_count(db, target.id) >= rules.max_friends:
        raise ApiError(409, "FRIEND_LIMIT", "Friend list is full", {"limit": rules.max_friends})
    me = await db.get(Profile, user.id)
    if f is not None:  # встречный запрос — принимаем
        f.status, f.accepted_at = "accepted", now_utc()
        notify.push(db, target.id, "friend_accepted", user.id, name=me.display_name)
        await db.commit()
        return FriendRequestResult(status="accepted", friend=(await _friend_outs(db, [(target.id, f.accepted_at)]))[0])
    pending = await db.scalar(select(func.count()).select_from(Friendship).where(
        Friendship.requested_by == user.id, Friendship.status == "pending"))
    if pending >= rules.max_pending_outgoing:
        raise ApiError(409, "TOO_MANY_PENDING", "Too many requests waiting for an answer", {"limit": rules.max_pending_outgoing})
    if counter.hit("friend_request", str(user.id), rules.max_requests_per_day, window_s=86400) is not None:
        raise ApiError(429, "DAILY_LIMIT", "Daily friend request limit reached", {"limit": rules.max_requests_per_day})
    f = Friendship(user_a=a, user_b=b, requested_by=user.id, status="pending", created_at=now_utc())
    try:
        async with db.begin_nested():
            db.add(f)
    except IntegrityError:
        raise ApiError(409, "ALREADY_REQUESTED", "Request already sent")
    notify.push(db, target.id, "friend_request", user.id, name=me.display_name)
    await db.commit()
    return FriendRequestResult(status="pending", friend=(await _friend_outs(db, [(target.id, f.created_at)]))[0])


async def _incoming(db: AsyncSession, me: uuid.UUID, other: uuid.UUID) -> Friendship:
    f = await db.get(Friendship, _pair(me, other), with_for_update=True, populate_existing=True)
    if f is None or f.status != "pending" or f.requested_by == me:
        raise ApiError(404, "NOT_FOUND", "No request from this player")
    return f


@router.post("/me/friends/requests/{user_id}/accept", response_model=FriendOut, tags=["friends"])
async def accept_request(user_id: uuid.UUID, user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    await lock_user(db, user.id)
    f = await _incoming(db, user.id, user_id)
    limit = get_rules().friends.max_friends
    if await _friends_count(db, user.id) >= limit or await _friends_count(db, user_id) >= limit:
        raise ApiError(409, "FRIEND_LIMIT", "Friend list is full", {"limit": limit})
    f.status, f.accepted_at = "accepted", now_utc()
    me = await db.get(Profile, user.id)
    notify.push(db, user_id, "friend_accepted", user.id, name=me.display_name)
    await db.commit()
    out = await _friend_outs(db, [(user_id, f.accepted_at)])
    if not out:
        raise ApiError(404, "NOT_FOUND", "Player not found")
    return out[0]


@router.post("/me/friends/requests/{user_id}/decline", status_code=204, tags=["friends"])
async def decline_request(user_id: uuid.UUID, user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    """Отклонить молча: отправитель об этом не узнаёт (запрос просто пропадает)."""
    f = await _incoming(db, user.id, user_id)
    await db.delete(f)
    await db.commit()
    return Response(status_code=204)


@router.delete("/me/friends/requests/{user_id}", status_code=204, tags=["friends"])
async def cancel_request(user_id: uuid.UUID, user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    """Отозвать свой запрос."""
    res = await db.execute(delete(Friendship).where(
        Friendship.user_a == _pair(user.id, user_id)[0], Friendship.user_b == _pair(user.id, user_id)[1],
        Friendship.status == "pending", Friendship.requested_by == user.id))
    if not res.rowcount:
        raise ApiError(404, "NOT_FOUND", "No request to this player")
    await db.commit()
    return Response(status_code=204)


@router.delete("/me/friends/{user_id}", status_code=204, tags=["friends"])
async def remove_friend(user_id: uuid.UUID, user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    a, b = _pair(user.id, user_id)
    res = await db.execute(delete(Friendship).where(Friendship.user_a == a, Friendship.user_b == b, Friendship.status == "accepted"))
    if not res.rowcount:
        raise ApiError(404, "NOT_FOUND", "Not in your friends")
    await db.commit()
    return Response(status_code=204)


class FriendPassportOut(PassportOut):
    user_id: uuid.UUID
    display_name: str
    avatar_url: str | None


@router.get("/friends/{user_id}/passport", response_model=FriendPassportOut, tags=["friends"])
async def friend_passport(user_id: uuid.UUID, user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    """Паспорт друга: уровень, XP, статистика и штампы — без дат визитов (по ним видно, где человек бывает)."""
    a, b = _pair(user.id, user_id)
    f = await db.get(Friendship, (a, b))
    if f is None or f.status != "accepted" or await access.is_banned(db, user_id):
        raise ApiError(404, "NOT_FOUND", "Not in your friends")
    p = await db.get(Profile, user_id)
    pp = await profile.build_passport(db, user_id)
    for s in pp.stamps:
        s.earned_at = None
    return FriendPassportOut(**pp.model_dump(), user_id=user_id, display_name=p.display_name, avatar_url=p.avatar_url)
