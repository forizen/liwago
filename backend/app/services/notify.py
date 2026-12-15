"""Уведомления: о том, что случилось, пока пользователя не было в приложении.

Создаём только для событий «извне» (решил модератор, кто-то поставил звезду, бизнес погасил купон).
То, что пользователь сделал сам, он видит сразу в ответе API — дублировать в ленту не нужно.
Сервис не коммитит: уведомление пишется в той же транзакции, что и само событие.
"""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Notification, Route
from app.timeutil import now_utc


def push(db: AsyncSession, user_id: uuid.UUID | None, kind: str, ref_id: uuid.UUID | None = None, **data) -> None:
    if user_id is None:  # аккаунт удалён — уведомлять некого
        return
    db.add(Notification(user_id=user_id, kind=kind, ref_id=ref_id, data=data, created_at=now_utc()))


async def route_starred(db: AsyncSession, route: Route, by_user: uuid.UUID) -> None:
    """Звёзды копятся в одном непрочитанном уведомлении («+5 звёзд маршруту»), а не спамят ленту."""
    if route.author_id is None or route.author_id == by_user:
        return
    n = await db.scalar(select(Notification).where(
        Notification.user_id == route.author_id, Notification.kind == "route_starred",
        Notification.ref_id == route.id, Notification.read_at.is_(None)).limit(1).with_for_update())
    if n is None:
        push(db, route.author_id, "route_starred", route.id, route_title=route.title_en, count=1)
    else:
        n.data = {**n.data, "count": int(n.data.get("count", 0)) + 1}  # новый dict — чтобы ORM увидел изменение JSON
        n.created_at = now_utc()  # поднять наверх ленты
