"""История бизнеса (business_events): тихая лента вместо уведомлений. Пишется в транзакции действия —
как audit.log, сервис не коммитит. В data нельзя класть id, имена и номера клиентов."""

import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import BusinessEvent


def log_event(db: AsyncSession, business_id: uuid.UUID, kind: str, actor_id: uuid.UUID | None = None, /, **data: Any) -> None:
    """Аргументы до / — только позиционные: так в data можно класть ключ kind (вид заявки) без конфликта."""
    db.add(BusinessEvent(business_id=business_id, kind=kind, actor_id=actor_id, data=data))
