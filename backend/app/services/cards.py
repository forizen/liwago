"""Личный QR гостя: кому принадлежит отсканированный токен (касса бизнеса, погашение купона)."""

from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import ApiError
from app.models import Profile
from app.services import access
from app.services.security import read_card_token


async def card_owner(db: AsyncSession, token: str, now: datetime) -> tuple[Profile, datetime]:
    """→ (владелец, когда истекает токен). Время — от вызывающего: роутер держит одно «сейчас» на запрос."""
    parsed = read_card_token(token, now)
    profile = await db.get(Profile, parsed[0]) if parsed else None
    if profile is None or await access.is_banned(db, profile.id):
        # Одинаковый ответ для поддельного и истёкшего — не помогаем подбирать.
        raise ApiError(410, "CARD_EXPIRED", "This QR code is expired or invalid. Ask the customer to refresh it")
    return profile, parsed[1]
