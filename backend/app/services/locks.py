"""Сериализация действий одного пользователя.

Проверки вида «посчитать → решить → вставить» (дневной лимит чекинов, «телепортация», лимит маршрутов,
«скидка уже применена») ломаются, если тот же пользователь шлёт запросы параллельно: оба читают старое
состояние и оба проходят. Блокируем строку профиля до конца транзакции — второй запрос того же пользователя
подождёт первого (Postgres) или получит отказ (SQLite). Другие пользователи в Postgres не ждут.
"""

import uuid

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Profile


async def lock_user(db: AsyncSession, user_id: uuid.UUID) -> None:
    if db.bind.dialect.name == "postgresql":
        await db.execute(select(Profile.id).where(Profile.id == user_id).with_for_update())
    else:
        # SQLite читает параллельно и блокирует только запись. Пустая запись в профиль берёт блокировку
        # на запись до конца транзакции: параллельный запрос не проскочит между проверкой и вставкой.
        await db.execute(update(Profile).where(Profile.id == user_id).values(display_name=Profile.display_name))
