"""Журнал действий в админке. Пишется в ТОЙ ЖЕ транзакции, что и действие (сервис не коммитит):
откатилось действие — откатилась и запись, прошло действие — запись есть обязательно.

Кто сделал — id и СНИМОК имени (из staff_members) на момент действия, без внешнего ключа на profiles:
ни удаление аккаунта, ни смена display_name не меняют уже записанное."""

import uuid
from typing import Any, Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditLog

# Поля, которые никогда не попадают в журнал (секреты). Коды наград/челленджей ("code") — не секрет, их пишем.
_SECRET = {"qr_code", "qr_secret_hash", "password", "token", "anon_token"}

CLI = "server-cli"  # ip и имя для действий из scripts/admin.py


class Actor(Protocol):
    id: uuid.UUID
    staff_name: str | None
    display_name: str


def _clean(v: Any) -> Any:
    if isinstance(v, dict):
        return {k: _clean(x) for k, x in v.items() if k not in _SECRET}
    if isinstance(v, (list, tuple)):
        return [_clean(x) for x in v]
    if isinstance(v, (str, int, float, bool)) or v is None:
        return v
    return str(v)  # uuid, datetime


def log(db: AsyncSession, actor: Actor | None, action: str, target_type: str,
        target_id: Any = None, ip: str | None = None, **data: Any) -> None:
    """actor=None — действие с сервера (CLI)."""
    db.add(AuditLog(
        actor_id=actor.id if actor else None,
        actor_name=((actor.staff_name or actor.display_name) if actor else CLI)[:80],
        action=action, target_type=target_type,
        target_id=None if target_id is None else str(target_id)[:64],
        data=_clean(data), ip=None if ip is None else ip[:45],
    ))
