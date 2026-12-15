"""Слияние анонимного аккаунта с постоянным и удаление аккаунта."""

import logging
import uuid
from pathlib import Path

from sqlalchemy import and_, delete, exists, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.config import get_settings
from app.models import (
    ChallengeCompletion,
    Checkin,
    Comment,
    CommentVote,
    DeletedAccount,
    Notification,
    PlaceStar,
    Profile,
    Receipt,
    Route,
    RouteStar,
    UserReward,
    XpEvent,
)
from app.services import media

log = logging.getLogger("liwago.accounts")

# Таблица → колонка пользователя и поля, по которым запись «та же самая» (UNIQUE вместе с user_id).
_MERGE = [
    (Checkin, "user_id", ("place_id", "visit_date")),
    (XpEvent, "user_id", ("reason", "source_id", "xp_year")),
    (PlaceStar, "user_id", ("place_id", "period")),
    (RouteStar, "user_id", ("route_id", "period")),
    (ChallengeCompletion, "user_id", ("challenge_id", "xp_year")),
    (UserReward, "user_id", ("reward_id",)),
    (Receipt, "user_id", ()),
    (Route, "author_id", ()),
    (Notification, "user_id", ()),
]


async def merge_accounts(db: AsyncSession, old: uuid.UUID, new: uuid.UUID) -> dict[str, int]:
    """Переносит всё из old (анонимный) в new (постоянный). Если у new уже есть «та же» запись
    (то же место в тот же день, та же награда…) — остаётся запись new, дубль old удаляется
    (награды — отвязываются, чтобы номер тиража не пропал). Сервис не коммитит."""
    moved = {}
    for model, col, keys in _MERGE:
        user_col = getattr(model, col)
        q = update(model).where(user_col == old)
        if keys:
            other = aliased(model)
            q = q.where(~exists().where(and_(getattr(other, col) == new, *[getattr(other, k) == getattr(model, k) for k in keys])))
        res = await db.execute(q.values({col: new}).execution_options(synchronize_session=False))
        moved[model.__tablename__] = res.rowcount or 0
    # Остались только конфликтующие дубли. Их фото визитов удалятся вместе со строками — убираем и файлы.
    _unlink((await db.scalars(select(Checkin.photo_path).where(Checkin.user_id == old, Checkin.photo_path.is_not(None)))).all())
    await db.execute(update(UserReward).where(UserReward.user_id == old).values(user_id=None))
    # Аватарка анонимного: если у постоянного своей нет — переходит к нему, иначе файлы удаляются.
    o, n = await db.get(Profile, old), await db.get(Profile, new)
    if o is not None and n is not None:
        if n.avatar_url is None and n.avatar_pending_path is None and (o.avatar_url or o.avatar_pending_path):
            n.avatar_url, n.avatar_pending_path, n.avatar_pending_at = o.avatar_url, o.avatar_pending_path, o.avatar_pending_at
        else:
            _drop_avatar(o)
        o.avatar_url = o.avatar_pending_path = None
        await db.flush()
    await db.execute(delete(Profile).where(Profile.id == old))  # остальное удалит CASCADE
    return moved


async def delete_account(db: AsyncSession, user_id: uuid.UUID) -> None:
    """Удаляет персональные данные. Остаётся обезличенное: чеки (user_id = NULL) — чтобы тот же чек
    нельзя было засчитать снова и не ломалась статистика бизнеса; маршруты — скрываются."""
    _unlink((await db.scalars(select(Receipt.image_path).where(Receipt.user_id == user_id, Receipt.image_path.is_not(None)))).all())
    _unlink((await db.scalars(select(Checkin.photo_path).where(Checkin.user_id == user_id, Checkin.photo_path.is_not(None)))).all())
    await db.execute(update(Receipt).where(Receipt.user_id == user_id).values(image_path=None))
    # Запоминаем id: живой ещё токен не должен молча создать профиль заново
    if await db.get(DeletedAccount, user_id) is None:
        db.add(DeletedAccount(user_id=user_id))
    await db.execute(update(Route).where(Route.author_id == user_id).values(status="archived"))
    # Комментарии: текст стираем, ветки ответов других людей остаются под заглушкой «удалено».
    await db.execute(update(Comment).where(Comment.author_id == user_id).values(status="deleted", body=None))
    # Голоса удалятся каскадом — снимаем их и со счёта комментариев, иначе score разойдётся с upvotes − downvotes.
    for cid, value in (await db.execute(select(CommentVote.comment_id, CommentVote.value).where(CommentVote.user_id == user_id))).all():
        await db.execute(update(Comment).where(Comment.id == cid).values(score=Comment.score - value))
    p = await db.get(Profile, user_id)
    if p is not None:
        _drop_avatar(p)
    await db.execute(delete(Profile).where(Profile.id == user_id))  # checkins, xp, звёзды — CASCADE; чеки, награды — SET NULL


def _drop_avatar(p: Profile) -> None:
    if p.avatar_pending_path:
        _unlink([p.avatar_pending_path])
    media.drop_public(p.avatar_url, "avatars")


def _unlink(paths) -> None:
    for p in paths:
        try:
            Path(p).unlink(missing_ok=True)
        except OSError:
            log.warning("cannot delete %s", p)


async def delete_from_supabase(user_id: uuid.UUID) -> None:
    s = get_settings()
    if s.auth_mode != "supabase" or not (s.supabase_url and s.supabase_service_role_key):
        return
    import httpx

    key = s.supabase_service_role_key
    async with httpx.AsyncClient(timeout=10) as client:
        r = await client.delete(f"{s.supabase_url}/auth/v1/admin/users/{user_id}",
                                headers={"apikey": key, "Authorization": f"Bearer {key}"})
    if r.status_code not in (200, 204, 404):
        log.error("Supabase user delete failed: %s %s", r.status_code, r.text[:200])
