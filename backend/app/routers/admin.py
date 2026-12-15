"""Раздел «Остальное» админки, часть 1: дашборд, пользователи, журнал действий, админы, правила.
Контент (места, маршруты, челленджи, награды, бизнесы, сезоны, объявления) — admin_content.py.

Все эндпоинты — через require_admin (см. auth.py). Все изменения пишутся в audit_log
в той же транзакции, что и само действие.
"""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query, Response
from pydantic import AwareDatetime
from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app import cache
from app.auth import CurrentUser, require_admin
from app.db import get_db
from app.errors import ApiError
from app.models import (
    AuditLog,
    Ban,
    Checkin,
    Comment,
    Profile,
    Receipt,
    ReceiptAttempt,
    Report,
    Reward,
    Route,
    StaffMember,
    UserReward,
    XpEvent,
)
from app.rules import get_rules
from app.schemas import ItemsOut
from app.schemas_admin import GrantRewardIn, XpAdjustIn
from app.services import access, accounts, audit, notify, progress
from app.services.locks import lock_user
from app.timeutil import now_utc, uae_day_start, xp_year

router = APIRouter(prefix="/admin", tags=["admin"])


def _day_start() -> datetime:
    return uae_day_start()


# ── Дашборд ──

@router.get("/dashboard")
async def dashboard(_: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """Главный экран: очереди модерации, активность за сегодня (день — по Дубаю), расходы на ИИ."""
    day = _day_start()
    count = lambda model, *where: db.scalar(select(func.count()).select_from(model).where(*where))  # noqa: E731
    receipts_today = dict((await db.execute(
        select(Receipt.status, func.count()).where(Receipt.created_at >= day).group_by(Receipt.status))).all())
    attempts = await count(ReceiptAttempt, ReceiptAttempt.created_at >= day)
    active = await db.scalar(select(func.count()).select_from(
        select(Checkin.user_id).where(Checkin.created_at >= day)
        .union(select(Receipt.user_id).where(Receipt.created_at >= day, Receipt.user_id.is_not(None))).subquery()))
    return {
        "queues": {
            "receipts_pending": await count(Receipt, Receipt.status == "pending_review"),
            "checkins_pending": await count(Checkin, Checkin.status == "pending_review"),
            "reports_open_targets": await db.scalar(select(func.count()).select_from(
                select(Report.target_type, Report.target_id).where(Report.status == "open").distinct().subquery())),
            "avatars_pending": await count(Profile, Profile.avatar_pending_path.is_not(None), access.not_banned(Profile.id)),
        },
        "today": {
            "new_users": await count(Profile, Profile.created_at >= day),
            "active_users": active,
            "checkins": await count(Checkin, Checkin.created_at >= day),
            "comments": await count(Comment, Comment.created_at >= day),
            "receipts": {s: receipts_today.get(s, 0) for s in ("verified", "pending_review", "rejected")},
            "receipt_ai_calls": attempts,  # каждая попытка загрузки = вызов Claude API
            "receipt_ai_cost_usd_estimate": round(attempts * get_rules().admin.claude_cost_per_receipt_usd, 2),
        },
        "totals": {
            "users": await count(Profile),
            "active_bans": await count(Ban, access.active_ban()),
        },
        "day_starts_at": day,
    }


# ── Журнал действий ──

@router.get("/audit", response_model=ItemsOut)
async def audit_log(
    actor_id: uuid.UUID | None = None, target_type: str | None = Query(None, max_length=20),
    target_id: str | None = Query(None, max_length=64), action: str | None = Query(None, max_length=40),
    before: AwareDatetime | None = None, limit: int = Query(100, ge=1, le=200),
    _: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db),
):
    """Кто, когда, что сделал. Журнал только для чтения: API для правки или удаления записей нет."""
    q = select(AuditLog)
    for col, v in ((AuditLog.actor_id, actor_id), (AuditLog.target_type, target_type),
                   (AuditLog.target_id, target_id), (AuditLog.action, action)):
        if v is not None:
            q = q.where(col == v)
    if before:
        q = q.where(AuditLog.created_at < before)
    rows = (await db.scalars(q.order_by(AuditLog.created_at.desc()).limit(limit))).all()
    return ItemsOut(items=[{
        "id": str(a.id), "actor_id": str(a.actor_id) if a.actor_id else None, "actor_name": a.actor_name,
        "action": a.action, "target_type": a.target_type, "target_id": a.target_id, "data": a.data, "ip": a.ip,
        "created_at": a.created_at,
    } for a in rows])


# ── Админы (только просмотр: назначают командой на сервере) ──

@router.get("/staff", response_model=ItemsOut)
async def staff(_: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """Список админов. Добавить/убрать — только на сервере: uv run python -m scripts.admin add|remove <user_id>."""
    rows = (await db.execute(select(StaffMember, Profile.display_name).join(Profile, Profile.id == StaffMember.user_id)
                             .order_by(StaffMember.created_at))).all()
    return ItemsOut(items=[{"user_id": str(m.user_id), "name": m.name or n, "role": m.role,
                            "telegram_id": m.telegram_id, "since": m.created_at} for m, n in rows])


@router.get("/rules")
async def rules(_: CurrentUser = Depends(require_admin)):
    """Правила игры из rules.toml — только чтение. Меняются в файле с перезапуском: одна опечатка
    в кнопке могла бы сломать экономику XP, а файл проверяется при старте."""
    return get_rules().model_dump(mode="json")


# ── Пользователи ──

async def _user_summary(db: AsyncSession, p: Profile) -> dict:
    role, banned = await access.role_and_ban(db, p.id)
    xp = await progress.get_xp(db, p.id)
    return {"id": str(p.id), "display_name": p.display_name, "created_at": p.created_at, "role": role,
            "banned": banned, "xp": xp, "level": progress.level_for(xp)[0], "home_country": p.home_country}


@router.get("/users", response_model=ItemsOut)
async def search_users(
    q: str = Query(..., min_length=2, max_length=60),
    _: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db),
):
    """Поиск по имени (часть) или по точному id. Email хранится в Supabase, не у нас."""
    try:
        exact = uuid.UUID(q)
    except ValueError:
        exact = None
    if exact:
        rows = (await db.scalars(select(Profile).where(Profile.id == exact))).all()
    else:
        pattern = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        rows = (await db.scalars(select(Profile).where(func.lower(Profile.display_name).like(pattern.lower(), escape="\\"))
                                 .order_by(Profile.created_at.desc()).limit(50))).all()
    return ItemsOut(items=[await _user_summary(db, p) for p in rows])


@router.get("/users/{user_id}")
async def user_detail(user_id: uuid.UUID, _: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    p = await db.get(Profile, user_id)
    if p is None:
        raise ApiError(404, "NOT_FOUND", "User not found")
    receipts = dict((await db.execute(select(Receipt.status, func.count()).where(Receipt.user_id == user_id).group_by(Receipt.status))).all())
    checkins = dict((await db.execute(select(Checkin.status, func.count()).where(Checkin.user_id == user_id).group_by(Checkin.status))).all())
    xp_events = (await db.scalars(select(XpEvent).where(XpEvent.user_id == user_id).order_by(XpEvent.created_at.desc()).limit(50))).all()
    bans = (await db.scalars(select(Ban).where(Ban.user_id == user_id).order_by(Ban.created_at.desc()))).all()
    rewards = (await db.execute(select(UserReward, Reward.code, Reward.title_en).join(Reward, Reward.id == UserReward.reward_id)
                                .where(UserReward.user_id == user_id).order_by(UserReward.claimed_at.desc()))).all()
    routes = await db.scalar(select(func.count()).select_from(Route).where(Route.author_id == user_id, Route.status != "archived"))
    return {
        **await _user_summary(db, p),
        "locale": p.locale, "consent_version": p.consent_version, "consented_at": p.consented_at,
        "counts": {"receipts": receipts, "checkins": checkins, "routes": routes},
        "xp_events": [{"reason": e.reason, "amount": e.amount, "xp_year": e.xp_year, "source_id": str(e.source_id),
                       "created_at": e.created_at} for e in xp_events],
        "bans": [{"id": str(b.id), "reason": b.reason, "created_at": b.created_at, "expires_at": b.expires_at,
                  "lifted_at": b.lifted_at, "banned_by": str(b.banned_by) if b.banned_by else None} for b in bans],
        "rewards": [{"user_reward_id": str(ur.id), "code": code, "title": title, "status": ur.status, "serial_no": ur.serial_no,
                     "claimed_at": ur.claimed_at, "redeemed_at": ur.redeemed_at} for ur, code, title in rewards],
    }


async def _target_user(db: AsyncSession, user_id: uuid.UUID, admin: CurrentUser) -> Profile:
    if user_id == admin.id:
        raise ApiError(409, "CANNOT_TARGET_SELF", "You cannot do this to your own account")
    p = await db.get(Profile, user_id)
    if p is None:
        raise ApiError(404, "NOT_FOUND", "User not found")
    return p


@router.post("/users/{user_id}/xp")
async def adjust_xp(user_id: uuid.UUID, body: XpAdjustIn, admin: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """Ручная корректировка XP текущего XP-года (+ или −) с обязательной причиной. Себе — нельзя."""
    cap = get_rules().admin.max_xp_adjustment
    if abs(body.amount) > cap:
        raise ApiError(422, "VALIDATION_ERROR", f"At most {cap} XP per adjustment", {"max": cap})
    await _target_user(db, user_id, admin)
    await lock_user(db, user_id)
    event_id = uuid.uuid4()
    db.add(XpEvent(user_id=user_id, reason="admin_adjustment", source_id=event_id, amount=body.amount, xp_year=xp_year(now_utc())))
    notify.push(db, user_id, "xp_adjusted", None, amount=body.amount, reason=body.reason)
    audit.log(db, admin, "user.xp_adjust", "user", user_id, admin.ip, amount=body.amount, reason=body.reason, event_id=event_id)
    await db.flush()
    xp = await progress.get_xp(db, user_id)
    await db.commit()
    cache.invalidate("rankings")
    return {"xp": xp, "level": progress.level_for(xp)[0]}


@router.post("/users/{user_id}/rewards", status_code=201)
async def grant_reward(user_id: uuid.UUID, body: GrantRewardIn, admin: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """Выдать награду вручную (без проверки XP и челленджа), из того же тиража — атомарно. Себе — нельзя."""
    await _target_user(db, user_id, admin)
    r = await db.get(Reward, body.reward_id)
    if r is None or r.status == "archived":
        raise ApiError(404, "NOT_FOUND", "Reward not found")
    try:
        async with db.begin_nested():
            issued = await db.scalar(
                update(Reward).where(Reward.id == r.id, or_(Reward.total_supply.is_(None), Reward.issued_count < Reward.total_supply))
                .values(issued_count=Reward.issued_count + 1).returning(Reward.issued_count))
            if issued is None:
                raise ApiError(409, "SOLD_OUT", "This reward is sold out")
            ur = UserReward(user_id=user_id, reward_id=r.id, serial_no=issued if r.is_numbered else None)
            db.add(ur)
    except IntegrityError:
        raise ApiError(409, "ALREADY_CLAIMED", "User already has this reward")
    notify.push(db, user_id, "reward_granted", ur.id, reward_title=r.title_en)
    audit.log(db, admin, "user.grant_reward", "user", user_id, admin.ip, reward_id=r.id, code=r.code, note=body.note)
    await db.commit()
    return {"user_reward_id": str(ur.id), "serial_no": ur.serial_no}


@router.delete("/users/{user_id}", status_code=204)
async def delete_user(user_id: uuid.UUID, admin: CurrentUser = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    """Удалить аккаунт по запросу пользователя (закон ОАЭ о персональных данных). Необратимо.
    Админа так удалить нельзя — сначала снять права на сервере."""
    await _target_user(db, user_id, admin)
    if (await access.role_and_ban(db, user_id))[0] == "admin":
        raise ApiError(409, "CANNOT_DELETE_ADMIN", "Remove admin rights on the server first (scripts/admin.py)")
    await accounts.delete_account(db, user_id)
    audit.log(db, admin, "user.delete", "user", user_id, admin.ip)
    await db.commit()
    await accounts.delete_from_supabase(user_id)
    cache.invalidate("rankings", "routes", "places")
    return Response(status_code=204)

