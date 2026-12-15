"""Подключение к БД. Одна сессия = один HTTP-запрос = одна транзакция."""

from collections.abc import AsyncIterator

from sqlalchemy import event
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.config import get_settings

_engine: AsyncEngine | None = None
_sessionmaker: async_sessionmaker[AsyncSession] | None = None


def configure(url: str | None = None) -> AsyncEngine:
    """Создаёт движок. Вызывается при старте приложения и в тестах (с другим URL)."""
    global _engine, _sessionmaker
    url = url or get_settings().database_url
    kwargs: dict = {"pool_pre_ping": True}
    if url.startswith("postgresql"):
        # Все таблицы живут в схеме app (см. backend-design/security.md §7).
        kwargs["connect_args"] = {"server_settings": {"search_path": "app,public"}}
    _engine = create_async_engine(url, **kwargs)

    if url.startswith("sqlite"):
        @event.listens_for(_engine.sync_engine, "connect")
        def _sqlite_fk(dbapi_conn, _):  # в SQLite внешние ключи по умолчанию выключены
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA foreign_keys=ON")
            cur.close()

    _sessionmaker = async_sessionmaker(_engine, expire_on_commit=False)
    return _engine


def engine() -> AsyncEngine:
    if _engine is None:
        configure()
    assert _engine is not None
    return _engine


def sessionmaker() -> async_sessionmaker[AsyncSession]:
    if _sessionmaker is None:
        configure()
    assert _sessionmaker is not None
    return _sessionmaker


async def get_db() -> AsyncIterator[AsyncSession]:
    """FastAPI-зависимость. Роутер сам вызывает commit; при исключении всё откатывается."""
    async with sessionmaker()() as session:
        yield session
