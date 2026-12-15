"""Модерация комментариев, общая для раздела комментариев и жалоб."""

from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import CurrentUser
from app.models import Comment
from app.services import audit, notify


async def hide(db: AsyncSession, c: Comment, mod: CurrentUser | None, note: str | None) -> None:
    """Скрыть комментарий (текст остаётся в БД — его можно вернуть). mod=None — скрыт автоматически по жалобам. Не коммитит."""
    c.status = "hidden"
    notify.push(db, c.author_id, "comment_hidden", c.id, target_type=c.target_type, target_id=str(c.target_id))
    audit.log(db, mod, "comment.hide" if mod else "comment.auto_hide", "comment", c.id, mod.ip if mod else None,
              author_id=c.author_id, body=(c.body or "")[:200], note=note)
