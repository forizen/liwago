"""Роли, баны и сотрудники бизнесов — всё из БД (раньше было в staff.json).

Роль определяется ТОЛЬКО по таблице staff_members, никогда по токену: claim `role` в JWT Supabase —
это роль Postgres, а `user_metadata` пользователь меняет сам.
"""

import uuid
from datetime import datetime

from sqlalchemy import ColumnElement, and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Ban, BusinessMember, StaffMember
from app.timeutil import now_utc


def active_ban(now: datetime | None = None) -> ColumnElement[bool]:
    now = now or now_utc()
    return and_(Ban.lifted_at.is_(None), or_(Ban.expires_at.is_(None), Ban.expires_at > now))


def banned_user_ids(now: datetime | None = None):
    """Подзапрос: id забаненных сейчас. Для фильтров вида col.not_in(banned_user_ids())."""
    return select(Ban.user_id).where(active_ban(now))


def not_banned(col) -> ColumnElement[bool]:
    """Колонка-автор не забанена. NULL (официальный маршрут) — проходит: `NULL NOT IN (…)` дал бы NULL."""
    return or_(col.is_(None), col.not_in(banned_user_ids()))


async def role_and_ban(db: AsyncSession, user_id: uuid.UUID) -> tuple[str, bool]:
    """→ (роль, забанен ли). Один запрос на каждый HTTP-запрос: обе проверки по индексам."""
    row = (await db.execute(select(
        select(StaffMember.role).where(StaffMember.user_id == user_id).scalar_subquery(),
        select(Ban.id).where(Ban.user_id == user_id, active_ban()).limit(1).scalar_subquery(),
    ))).one()
    return row[0] or "user", row[1] is not None


async def is_banned(db: AsyncSession, user_id: uuid.UUID) -> bool:
    return (await role_and_ban(db, user_id))[1]


async def business_ids(db: AsyncSession, user_id: uuid.UUID) -> set[uuid.UUID]:
    """Бизнесы, которыми управляет пользователь (для бизнес-кабинета)."""
    return set((await db.scalars(select(BusinessMember.business_id).where(BusinessMember.user_id == user_id))).all())
