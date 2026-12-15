"""Лента уведомлений: меню «Уведомления» и бейдж с числом непрочитанных."""

from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import CurrentUser, get_current_user
from app.db import get_db
from app.errors import ApiError
from app.models import Notification
from app.schemas import NotificationOut, NotificationsOut, ReadIn, UnreadOut
from app.timeutil import now_utc

router = APIRouter(prefix="/me/notifications", tags=["notifications"])


async def _unread(db: AsyncSession, user_id) -> int:
    return await db.scalar(select(func.count()).select_from(Notification).where(
        Notification.user_id == user_id, Notification.read_at.is_(None)))


@router.get("", response_model=NotificationsOut)
async def list_notifications(
    before: datetime | None = None,
    limit: int = Query(30, ge=1, le=100),
    unread_only: bool = False,
    user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Новые сверху. Прочитанными не помечает — для этого POST /read (фронт решает, когда «прочитано»)."""
    q = select(Notification).where(Notification.user_id == user.id)
    if before is not None:
        if before.tzinfo is None:
            raise ApiError(422, "VALIDATION_ERROR", "before must include a timezone")
        q = q.where(Notification.created_at < before)
    if unread_only:
        q = q.where(Notification.read_at.is_(None))
    rows = (await db.scalars(q.order_by(Notification.created_at.desc()).limit(limit + 1))).all()
    more = len(rows) > limit
    rows = rows[:limit]
    return NotificationsOut(
        items=[NotificationOut(id=n.id, kind=n.kind, ref_id=n.ref_id, data=n.data, created_at=n.created_at,
                               read=n.read_at is not None) for n in rows],
        unread_count=await _unread(db, user.id),
        next_before=rows[-1].created_at if more else None,
    )


@router.get("/unread-count", response_model=UnreadOut)
async def unread_count(user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """Дешёвый запрос для бейджа на иконке меню (можно опрашивать раз в минуту)."""
    return UnreadOut(unread_count=await _unread(db, user.id))


@router.post("/read", response_model=UnreadOut)
async def mark_read(body: ReadIn, user: CurrentUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """{"ids": [...]} — отметить выбранные; {"all": true} — все. Чужие id молча игнорируются."""
    if not body.all and not body.ids:
        raise ApiError(422, "VALIDATION_ERROR", "Pass ids or all: true")
    q = update(Notification).where(Notification.user_id == user.id, Notification.read_at.is_(None))
    if not body.all:
        q = q.where(Notification.id.in_(body.ids))
    await db.execute(q.values(read_at=now_utc()))
    await db.commit()
    return UnreadOut(unread_count=await _unread(db, user.id))
