"""Бизнес-кабинет: /api/v1/business/...

Доступ — только сотрудникам из business_members. Чужой бизнес и несуществующий отвечают одинаково: 404
(защита от IDOR). Ветки «админ видит всё» нет намеренно: get_current_user не проверяет MFA и список IP админки.

Роли: owner — всё; cashier — только профиль (без TRN), купоны, история кассы и «скидка применена».
Статистика (services/business_stats.py) отдаёт только агрегаты. Группы, где меньше MIN_GROUP разных клиентов, скрываются или
сливаются в «other» (PDPL). user_id, имена и номера чеков клиентов в ответ не попадают.
Фото и описание публикуются только после проверки командой (business_content → /admin/business-content).
"""

import uuid
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Literal, NamedTuple

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import AwareDatetime, Field
from sqlalchemy import and_, delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app import cache
from app.auth import CurrentUser, require_verified
from app.db import get_db
from app.errors import ApiError
from app.limits import client_ip
from app.models import (
    Business,
    BusinessContent,
    BusinessEvent,
    BusinessInvite,
    BusinessMember,
    DiscountTier,
    DiscountUse,
    Place,
    Profile,
    Reward,
    UserReward,
)
from app.rules import get_rules
from app.schemas import In, Out
from app.schemas_admin import Hours, Phone, Str, TiersIn
from app.services import audit, cards, media, progress
from app.services import business_stats as stats
from app.services.business_log import log_event
from app.services.locks import lock_user
from app.services.security import code_hmac, grouped_code
from app.timeutil import now_utc, uae_date

router = APIRouter(prefix="/business", tags=["business"])

MAX_DAYS = 366
DEFAULT_DAYS = 30
INVITE_DAYS = 7
MAX_PENDING_CONTENT = 3
DOUBLE_TAP_MIN = 10    # повторная скидка тому же гостю в этом бизнесе чаще раза в N минут — отказ
CASHIER_EVENTS = ("coupon_redeemed", "discount_applied")
Role = Literal["owner", "cashier"]


# ───────────────────────────── Схемы ─────────────────────────────

class L10nOut(Out):
    en: str | None
    ar: str | None = None


class MineItem(Out):
    business_id: uuid.UUID
    place_id: uuid.UUID
    slug: str
    name: L10nOut
    category: str
    status: str
    role: Role


class MineOut(Out):
    items: list[MineItem]
    level_thresholds: list[int]


class TierOut(Out):
    id: uuid.UUID
    min_xp: int
    percent: int
    title_en: str | None


class LocationOut(Out):
    lat: float
    lng: float


class BusinessOut(Out):
    business_id: uuid.UUID
    slug: str
    name: L10nOut
    description: L10nOut
    cover_image_url: str | None
    category: str
    location: LocationOut
    status: str
    role: Role
    trn: str | None
    receipt_names: list[str]
    phone: str | None
    whatsapp: str | None
    opening_hours: dict | None
    label_color: str | None
    allow_gps_checkin: bool
    discount_tiers: list[TierOut]


class TiersOut(Out):
    discount_tiers: list[TierOut]


class BusinessUpdateIn(In):
    """Только то, что бизнес меняет сам. trn, receipt_names, xp_per_aed, status и т.п. → 422 (extra=forbid)."""

    phone: Phone | None = None
    whatsapp: Phone | None = None
    opening_hours: Hours | None = None
    # Цвет подписи на карте; null — вернуть обычную. Другое значение → 422.
    label_color: Literal["saffron", "lagoon", "rose", "indigo", "emerald"] | None = None


class CouponOut(Out):
    reward_id: uuid.UUID
    code: str
    title: str
    total_supply: int | None
    issued: int
    redeemed: int
    redeemable_from: datetime | None
    redeemable_until: datetime | None
    status: str


class CouponsOut(Out):
    items: list[CouponOut]


class MemberOut(Out):
    user_id: uuid.UUID
    display_name: str
    role: Role
    joined_at: datetime
    is_me: bool


class MembersOut(Out):
    items: list[MemberOut]


class InviteIn(In):
    role: Role = "cashier"


class InviteOut(Out):
    code: str  # показывается один раз: в БД только HMAC
    role: Role
    expires_at: datetime


class JoinIn(In):
    code: Str(40, 6)


class RoleIn(In):
    role: Role


class DiscountApplyIn(In):
    card_token: Str(600)
    bill_aed: float | None = Field(None, gt=0, le=100_000)  # сумма до скидки — по желанию, для «сколько отдали»


class DescriptionIn(In):
    description_en: Str(1000) | None = None
    description_ar: Str(1000) | None = None


class EventOut(Out):
    id: uuid.UUID
    kind: str
    at: datetime
    actor: str | None
    data: dict


class EventsOut(Out):
    items: list[EventOut]
    next_before: datetime | None


class ContentOut(Out):
    id: uuid.UUID
    kind: str
    status: str
    description_en: str | None
    description_ar: str | None
    has_image: bool
    reject_reason: str | None
    created_at: datetime
    reviewed_at: datetime | None


class ContentListOut(Out):
    current: dict
    items: list[ContentOut]


# ───────────────────────────── Доступ ─────────────────────────────

class Access(NamedTuple):
    business: Business
    place: Place
    role: str


async def _access(db: AsyncSession, business_id: uuid.UUID, user: CurrentUser) -> Access:
    row = (await db.execute(
        select(Business, Place, BusinessMember.role).join(Place, Place.id == Business.place_id)
        .join(BusinessMember, and_(BusinessMember.business_id == Business.id, BusinessMember.user_id == user.id))
        .where(Business.id == business_id))).first()
    if row is None:
        raise ApiError(404, "NOT_FOUND", "Business not found")
    return Access(row[0], row[1], row[2])


def _not_suspended(acc: Access, request: Request) -> None:
    """Приостановленный бизнес видит кабинет (и свой статус), но ничего не делает: ни скидок, ни купонов,
    ни правок, ни приглашений. Убрать сотрудника из команды можно и в этом состоянии."""
    if acc.business.status == "suspended" and request.method not in ("GET", "HEAD", "DELETE"):
        raise ApiError(403, "BUSINESS_SUSPENDED", "This business is suspended. Contact the LiwaGo team")


async def member_access(business_id: uuid.UUID, request: Request, user: CurrentUser = Depends(require_verified),
                        db: AsyncSession = Depends(get_db)) -> Access:
    """Любой сотрудник (owner или cashier)."""
    acc = await _access(db, business_id, user)
    _not_suspended(acc, request)
    return acc


async def owner_access(business_id: uuid.UUID, request: Request, user: CurrentUser = Depends(require_verified),
                       db: AsyncSession = Depends(get_db)) -> Access:
    acc = await _access(db, business_id, user)
    _not_suspended(acc, request)
    if acc.role != "owner":
        raise ApiError(403, "FORBIDDEN_ROLE", "This action is available to the business owner only")
    return acc


async def _tiers(db: AsyncSession, business_id: uuid.UUID) -> list[DiscountTier]:
    return list((await db.scalars(
        select(DiscountTier).where(DiscountTier.business_id == business_id).order_by(DiscountTier.min_xp))).all())


def _profile(acc: Access, tiers: list[DiscountTier]) -> BusinessOut:
    b, p = acc.business, acc.place
    owner = acc.role == "owner"
    return BusinessOut(
        business_id=b.id, slug=p.slug, name=L10nOut(en=p.name_en, ar=p.name_ar),
        description=L10nOut(en=p.description_en, ar=p.description_ar), cover_image_url=p.cover_image_url,
        category=p.category, location=LocationOut(lat=p.lat, lng=p.lng), status=b.status, role=acc.role,
        trn=b.trn if owner else None, receipt_names=list(b.receipt_names or []) if owner else [],
        phone=b.phone, whatsapp=b.whatsapp, opening_hours=b.opening_hours, label_color=b.label_color, allow_gps_checkin=b.allow_gps_checkin,
        discount_tiers=[TierOut.model_validate(t) for t in tiers],
    )


# ───────────────────────────── Профиль, скидки, купоны ─────────────────────────────

@router.get("/mine", response_model=MineOut)
async def my_businesses(user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(
        select(Business, Place, BusinessMember.role).join(Place, Place.id == Business.place_id)
        .join(BusinessMember, BusinessMember.business_id == Business.id)
        .where(BusinessMember.user_id == user.id).order_by(Place.name_en))).all()
    return MineOut(
        items=[MineItem(business_id=b.id, place_id=p.id, slug=p.slug, name=L10nOut(en=p.name_en, ar=p.name_ar),
                        category=p.category, status=b.status, role=role) for b, p, role in rows],
        level_thresholds=list(get_rules().levels.thresholds),
    )


@router.post("/join", response_model=MineItem, status_code=201)
async def join_business(body: JoinIn, user: CurrentUser = Depends(require_verified), db: AsyncSession = Depends(get_db)):
    """Сотрудник вводит код-приглашение от владельца. Код одноразовый, живёт 7 дней."""
    now = now_utc()
    code = body.code.upper().replace(" ", "")
    inv = await db.scalar(select(BusinessInvite).where(
        BusinessInvite.code_hash == code_hmac(code), BusinessInvite.used_at.is_(None), BusinessInvite.expires_at > now))
    if inv is None:
        raise ApiError(404, "INVITE_INVALID", "This invite code is invalid or expired")
    claimed = await db.scalar(update(BusinessInvite).where(BusinessInvite.id == inv.id, BusinessInvite.used_at.is_(None))
                              .values(used_at=now).returning(BusinessInvite.id))
    if claimed is None:  # параллельный запрос успел раньше
        raise ApiError(404, "INVITE_INVALID", "This invite code is invalid or expired")
    try:
        async with db.begin_nested():
            db.add(BusinessMember(business_id=inv.business_id, user_id=user.id, role=inv.role))
    except IntegrityError:
        await db.rollback()  # приглашение не сгорает
        raise ApiError(409, "ALREADY_MEMBER", "You already have access to this business")
    log_event(db, inv.business_id, "member_joined", user.id, role=inv.role)
    await db.commit()
    acc = await _access(db, inv.business_id, user)
    return MineItem(business_id=acc.business.id, place_id=acc.place.id, slug=acc.place.slug,
                    name=L10nOut(en=acc.place.name_en, ar=acc.place.name_ar), category=acc.place.category,
                    status=acc.business.status, role=acc.role)


@router.get("/{business_id}", response_model=BusinessOut)
async def get_business(acc: Access = Depends(member_access), db: AsyncSession = Depends(get_db)):
    return _profile(acc, await _tiers(db, acc.business.id))


@router.patch("/{business_id}", response_model=BusinessOut)
async def update_business(body: BusinessUpdateIn, request: Request, user: CurrentUser = Depends(require_verified),
                          acc: Access = Depends(owner_access), db: AsyncSession = Depends(get_db)):
    b = acc.business
    changes: dict[str, list[Any]] = {}
    for k, v in body.model_dump(exclude_unset=True).items():
        old = getattr(b, k)
        if old != v:
            changes[k] = [old, v]
            setattr(b, k, v)
    if changes:
        audit.log(db, user, "business.portal_update", "business", b.id, client_ip(request.scope), changes=changes)
        log_event(db, b.id, "profile_updated", user.id, fields=sorted(changes))
    await db.commit()
    cache.invalidate("places")
    return _profile(acc, await _tiers(db, b.id))


@router.put("/{business_id}/discount-tiers", response_model=TiersOut)
async def set_discount_tiers(body: TiersIn, request: Request, user: CurrentUser = Depends(require_verified),
                             acc: Access = Depends(owner_access), db: AsyncSession = Depends(get_db)):
    """Заменяет ВЕСЬ список скидок (идемпотентно). Пустой список — скидок нет."""
    b = await db.get(Business, acc.business.id, with_for_update=True, populate_existing=True)  # двойной клик — по очереди
    await db.execute(delete(DiscountTier).where(DiscountTier.business_id == b.id))
    for t in body.tiers:
        db.add(DiscountTier(business_id=b.id, **t.model_dump()))
    audit.log(db, user, "business.portal_tiers", "business", b.id, client_ip(request.scope),
              tiers=[t.model_dump() for t in body.tiers])
    log_event(db, b.id, "tiers_updated", user.id, tiers=len(body.tiers))
    await db.commit()
    cache.invalidate("places")
    return TiersOut(discount_tiers=[TierOut.model_validate(t) for t in await _tiers(db, b.id)])


@router.get("/{business_id}/coupons", response_model=CouponsOut)
async def business_coupons(acc: Access = Depends(member_access), db: AsyncSession = Depends(get_db)):
    b = acc.business
    rewards = (await db.scalars(select(Reward).where(Reward.business_id == b.id, Reward.kind == "coupon")
                                .order_by(Reward.code))).all()
    redeemed = dict((await db.execute(
        select(UserReward.reward_id, func.count()).where(
            UserReward.status == "redeemed", UserReward.reward_id.in_([r.id for r in rewards]))
        .group_by(UserReward.reward_id))).all()) if rewards else {}
    return CouponsOut(items=[CouponOut(
        reward_id=r.id, code=r.code, title=r.title_en, total_supply=r.total_supply, issued=r.issued_count,
        redeemed=redeemed.get(r.id, 0), redeemable_from=r.redeemable_from, redeemable_until=r.redeemable_until,
        status=r.status) for r in rewards])


# ───────────────────────────── Касса: скидка применена ─────────────────────────────

@router.post("/{business_id}/discounts", status_code=201)
async def apply_discount(body: DiscountApplyIn, user: CurrentUser = Depends(require_verified),
                         acc: Access = Depends(member_access), db: AsyncSession = Depends(get_db)):
    """Кассир нажал «Скидка применена» после скана QR гостя. Процент считает сервер по XP гостя и скидкам
    ЭТОГО бизнеса — кассир его не вводит. Сумма чека необязательна: без неё считается только число скидок."""
    b = acc.business
    profile, _ = await cards.card_owner(db, body.card_token, now_utc())
    await lock_user(db, profile.id)  # два кассира/двойной клик одновременно — проверка «уже применена» по очереди
    xp = await progress.get_xp(db, profile.id)
    best = max((t for t in await _tiers(db, b.id) if t.min_xp <= xp), key=lambda t: t.percent, default=None)
    if best is None:
        raise ApiError(409, "NO_DISCOUNT", "This guest has no discount in your business")
    now = now_utc()
    if await db.scalar(select(DiscountUse.id).where(
            DiscountUse.business_id == b.id, DiscountUse.customer_id == profile.id,
            DiscountUse.created_at > now - timedelta(minutes=DOUBLE_TAP_MIN)).limit(1)):
        raise ApiError(409, "ALREADY_APPLIED", "A discount was already recorded for this guest a moment ago")
    bill = round(body.bill_aed * 100) if body.bill_aed else None
    off = round(bill * best.percent / 100) if bill else None
    db.add(DiscountUse(business_id=b.id, customer_id=profile.id, actor_id=user.id, percent=best.percent,
                       bill_fils=bill, discount_fils=off, created_at=now))
    data: dict[str, Any] = {"percent": best.percent}
    if bill:
        data.update(bill_aed=stats.money(bill), discount_aed=stats.money(off))
    log_event(db, b.id, "discount_applied", user.id, **data)
    await db.commit()
    return {"percent": best.percent, "bill_aed": stats.money(bill) if bill else None,
            "discount_aed": stats.money(off) if off is not None else None, "applied_at": now}


# ───────────────────────────── История ─────────────────────────────

@router.get("/{business_id}/events", response_model=EventsOut)
async def business_events(acc: Access = Depends(member_access), db: AsyncSession = Depends(get_db),
                          limit: int = Query(30, ge=1, le=100), before: AwareDatetime | None = Query(None),
                          kind: str | None = Query(None, max_length=24)):
    """Тихая история: что происходило в кабинете и на кассе. Новые сверху; следующая страница — before=next_before.
    Кассир видит только события кассы (купоны и скидки)."""
    q = (select(BusinessEvent, Profile.display_name).outerjoin(Profile, Profile.id == BusinessEvent.actor_id)
         .where(BusinessEvent.business_id == acc.business.id))
    if acc.role != "owner":
        q = q.where(BusinessEvent.kind.in_(CASHIER_EVENTS))
    if kind:
        q = q.where(BusinessEvent.kind == kind)
    if before:
        q = q.where(BusinessEvent.created_at < before)
    rows = (await db.execute(q.order_by(BusinessEvent.created_at.desc(), BusinessEvent.id).limit(limit + 1))).all()
    page = rows[:limit]
    return EventsOut(
        items=[EventOut(id=e.id, kind=e.kind, at=e.created_at, actor=name, data=e.data) for e, name in page],
        next_before=page[-1][0].created_at if len(rows) > limit else None)


# ───────────────────────────── Команда ─────────────────────────────

@router.get("/{business_id}/members", response_model=MembersOut)
async def list_members(user: CurrentUser = Depends(require_verified), acc: Access = Depends(owner_access),
                       db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(
        select(BusinessMember, Profile.display_name).join(Profile, Profile.id == BusinessMember.user_id)
        .where(BusinessMember.business_id == acc.business.id).order_by(BusinessMember.created_at, BusinessMember.user_id))).all()
    return MembersOut(items=[MemberOut(user_id=m.user_id, display_name=n, role=m.role, joined_at=m.created_at,
                                       is_me=m.user_id == user.id) for m, n in rows])


@router.post("/{business_id}/invites", response_model=InviteOut, status_code=201)
async def create_invite(body: InviteIn, request: Request, user: CurrentUser = Depends(require_verified),
                        acc: Access = Depends(owner_access), db: AsyncSession = Depends(get_db)):
    """Одноразовый код для нового сотрудника. Показывается один раз — передайте его человеку сразу."""
    now = now_utc()
    active = await db.scalar(select(func.count()).select_from(BusinessInvite).where(
        BusinessInvite.business_id == acc.business.id, BusinessInvite.used_at.is_(None), BusinessInvite.expires_at > now))
    if (active or 0) >= 10:
        raise ApiError(409, "TOO_MANY_INVITES", "Too many unused invites. Wait for them to expire")
    code = grouped_code("LWB")
    expires = now + timedelta(days=INVITE_DAYS)
    db.add(BusinessInvite(business_id=acc.business.id, code_hash=code_hmac(code.replace(" ", "")), role=body.role,
                          created_by=user.id, expires_at=expires))
    audit.log(db, user, "business.invite", "business", acc.business.id, client_ip(request.scope), role=body.role)  # код не пишем
    await db.commit()
    return InviteOut(code=code, role=body.role, expires_at=expires)


async def _lock_business(db: AsyncSession, business_id: uuid.UUID) -> None:
    """Два владельца одновременно понижают/удаляют друг друга: без общей блокировки оба увидели бы
    «владельцев двое» и бизнес остался бы без владельца. Postgres; в SQLite запись и так по одной."""
    await db.execute(select(Business.id).where(Business.id == business_id).with_for_update())


async def _owners(db: AsyncSession, business_id: uuid.UUID) -> int:
    return (await db.scalar(select(func.count()).select_from(BusinessMember).where(
        BusinessMember.business_id == business_id, BusinessMember.role == "owner"))) or 0


@router.patch("/{business_id}/members/{user_id}", response_model=MembersOut)
async def change_role(user_id: uuid.UUID, body: RoleIn, request: Request, user: CurrentUser = Depends(require_verified),
                      acc: Access = Depends(owner_access), db: AsyncSession = Depends(get_db)):
    await _lock_business(db, acc.business.id)
    m = await db.get(BusinessMember, (acc.business.id, user_id), with_for_update=True)
    if m is None:
        raise ApiError(404, "NOT_FOUND", "Member not found")
    if m.role != body.role:
        if m.role == "owner" and await _owners(db, acc.business.id) <= 1:
            raise ApiError(409, "LAST_OWNER", "The business needs at least one owner")
        old, m.role = m.role, body.role
        audit.log(db, user, "business.member_role", "business", acc.business.id, client_ip(request.scope),
                  member=user_id, old=old, new=body.role)
        log_event(db, acc.business.id, "member_role_changed", user.id, role=body.role)
        await db.commit()
    return await list_members(user, acc, db)


@router.delete("/{business_id}/members/{user_id}", response_model=MembersOut)
async def remove_member(user_id: uuid.UUID, request: Request, user: CurrentUser = Depends(require_verified),
                        acc: Access = Depends(member_access), db: AsyncSession = Depends(get_db)):
    """Владелец убирает сотрудника; любой сотрудник может уйти сам. Последнего владельца убрать нельзя."""
    if acc.role != "owner" and user_id != user.id:
        raise ApiError(403, "FORBIDDEN_ROLE", "This action is available to the business owner only")
    await _lock_business(db, acc.business.id)
    m = await db.get(BusinessMember, (acc.business.id, user_id), with_for_update=True)
    if m is None:
        raise ApiError(404, "NOT_FOUND", "Member not found")
    if m.role == "owner" and await _owners(db, acc.business.id) <= 1:
        raise ApiError(409, "LAST_OWNER", "The business needs at least one owner")
    await db.delete(m)
    audit.log(db, user, "business.member_remove", "business", acc.business.id, client_ip(request.scope), member=user_id)
    log_event(db, acc.business.id, "member_removed", user.id, left=user_id == user.id)
    await db.commit()
    if user_id == user.id:
        return MembersOut(items=[])
    return await list_members(user, acc, db)


# ───────────────────────────── Фото и описание (через модерацию) ─────────────────────────────

def _content_out(c: BusinessContent) -> ContentOut:
    return ContentOut(id=c.id, kind=c.kind, status=c.status, description_en=c.description_en,
                      description_ar=c.description_ar, has_image=bool(c.image_path), reject_reason=c.reject_reason,
                      created_at=c.created_at, reviewed_at=c.reviewed_at)


async def _check_pending(db: AsyncSession, business_id: uuid.UUID) -> None:
    n = await db.scalar(select(func.count()).select_from(BusinessContent).where(
        BusinessContent.business_id == business_id, BusinessContent.status == "pending"))
    if (n or 0) >= MAX_PENDING_CONTENT:
        raise ApiError(409, "TOO_MANY_PENDING", "Wait for the team to review your earlier submissions")


@router.get("/{business_id}/content", response_model=ContentListOut)
async def list_content(acc: Access = Depends(owner_access), db: AsyncSession = Depends(get_db)):
    rows = (await db.scalars(select(BusinessContent).where(BusinessContent.business_id == acc.business.id)
                             .order_by(BusinessContent.created_at.desc()).limit(30))).all()
    return ContentListOut(
        current={"cover_image_url": acc.place.cover_image_url, "description_en": acc.place.description_en,
                 "description_ar": acc.place.description_ar},
        items=[_content_out(c) for c in rows])


@router.post("/{business_id}/content/description", response_model=ContentOut, status_code=201)
async def submit_description(body: DescriptionIn, request: Request, user: CurrentUser = Depends(require_verified),
                             acc: Access = Depends(owner_access), db: AsyncSession = Depends(get_db)):
    if body.description_en is None and body.description_ar is None:
        raise ApiError(422, "VALIDATION_ERROR", "Provide description_en or description_ar", {"field": "description_en"})
    await _check_pending(db, acc.business.id)
    c = BusinessContent(business_id=acc.business.id, kind="description", description_en=body.description_en,
                        description_ar=body.description_ar, submitted_by=user.id)
    db.add(c)
    log_event(db, acc.business.id, "content_submitted", user.id, kind="description")
    audit.log(db, user, "business.content_submit", "business", acc.business.id, client_ip(request.scope), kind="description")
    await db.commit()
    return _content_out(c)


@router.post("/{business_id}/content/photo", response_model=ContentOut, status_code=201)
async def submit_photo(request: Request, file: UploadFile = File(...), user: CurrentUser = Depends(require_verified),
                       acc: Access = Depends(owner_access), db: AsyncSession = Depends(get_db)):
    """Новая обложка. Лежит в закрытой папке, пока команда не одобрит: публичной ссылки у неё нет."""
    media.require_type(file, "Upload a JPEG, PNG or WebP image")
    await _check_pending(db, acc.business.id)
    jpeg = await media.to_jpeg(await media.read_upload(file, "Image is too large"))  # по содержимому, без EXIF
    c = BusinessContent(id=uuid.uuid4(), business_id=acc.business.id, kind="photo", submitted_by=user.id)
    path = media.write(media.media_root() / "pending" / "business", f"{c.id}.jpg", jpeg)
    c.image_path = str(path)
    db.add(c)
    log_event(db, acc.business.id, "content_submitted", user.id, kind="photo")
    audit.log(db, user, "business.content_submit", "business", acc.business.id, client_ip(request.scope), kind="photo")
    try:
        await db.commit()
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return _content_out(c)


async def _own_content(db: AsyncSession, acc: Access, content_id: uuid.UUID) -> BusinessContent:
    c = await db.get(BusinessContent, content_id)
    if c is None or c.business_id != acc.business.id:
        raise ApiError(404, "NOT_FOUND", "Submission not found")
    return c


@router.get("/{business_id}/content/{content_id}/image")
async def content_image(content_id: uuid.UUID, acc: Access = Depends(owner_access), db: AsyncSession = Depends(get_db)):
    """Предпросмотр своей ещё не одобренной фотографии (с токеном владельца)."""
    c = await _own_content(db, acc, content_id)
    if not c.image_path or not Path(c.image_path).exists():
        raise ApiError(404, "NOT_FOUND", "Image not found")
    return FileResponse(c.image_path, media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})


@router.delete("/{business_id}/content/{content_id}", status_code=204)
async def withdraw_content(content_id: uuid.UUID, acc: Access = Depends(owner_access), db: AsyncSession = Depends(get_db)):
    c = await _own_content(db, acc, content_id)
    if c.status != "pending":
        raise ApiError(409, "NOT_PENDING", "Only submissions under review can be withdrawn")
    c.status = "withdrawn"
    path, c.image_path = c.image_path, None
    await db.commit()
    media.unlink(path)


# ───────────────────────────── Статистика ─────────────────────────────

@router.get("/{business_id}/stats")
async def business_stats(
    acc: Access = Depends(owner_access), db: AsyncSession = Depends(get_db),
    from_: date | None = Query(None, alias="from"), to: date | None = Query(None),
    compare: bool = Query(False, description="добавить прошлый период такой же длины и разницу в процентах"),
):
    b = acc.business
    d_to = to or uae_date(now_utc())
    d_from = from_ or d_to - timedelta(days=DEFAULT_DAYS - 1)
    if d_from > d_to:
        raise ApiError(422, "VALIDATION_ERROR", "from must not be after to", {"field": "from"})
    n_days = (d_to - d_from).days + 1
    if n_days > MAX_DAYS:
        raise ApiError(422, "VALIDATION_ERROR", f"Period is limited to {MAX_DAYS} days", {"field": "from"})
    start, end = stats.day_bounds(d_from, d_to)
    rows, summary = await stats.load(db, b, start, end)
    discounts = await stats.discounts(db, b, start, end)

    daily = stats.daily(rows)
    sources = stats.discovery_sources(rows)
    top_items = stats.top_items(rows)

    out = {"from": d_from.isoformat(), "to": d_to.isoformat(), "summary": summary, "discounts": discounts,
           "daily": daily, "discovery_sources": sources, "top_items": top_items}

    if compare:  # предыдущие n_days дней подряд перед началом периода
        p_to = d_from - timedelta(days=1)
        p_from = p_to - timedelta(days=n_days - 1)
        p_start, p_end = stats.day_bounds(p_from, p_to)
        _, p_summary = await stats.load(db, b, p_start, p_end)
        p_disc = await stats.discounts(db, b, p_start, p_end)
        out["previous"] = {"from": p_from.isoformat(), "to": p_to.isoformat(), "summary": p_summary, "discounts": p_disc}
        out["delta_pct"] = {  # null — нечего сравнивать (в прошлом периоде 0 или данные скрыты)
            "receipts": stats.pct(summary["receipts"], p_summary["receipts"]),
            "customers": stats.pct(summary["customers"], p_summary["customers"]),
            "revenue_aed": stats.pct(summary["revenue_aed"], p_summary["revenue_aed"]),
            "discounts": stats.pct(discounts["count"], p_disc["count"]),
        }
    return out

