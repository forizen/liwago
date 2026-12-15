"""Alembic для async SQLAlchemy. Таблицы живут в схеме app (её не видит Supabase Data API)."""

import asyncio
from logging.config import fileConfig

from alembic import context
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.config import get_settings
from app.models import Base

config = context.config
if config.config_file_name:
    fileConfig(config.config_file_name)

SCHEMA = "app"


def _include(obj, name, type_, reflected, compare_to):
    # Служебная таблица Alembic лежит в той же схеме — не считать её «лишней»
    return not (type_ == "table" and name == "alembic_version")


def _render_item(type_, obj, autogen_context):
    # Свой тип UTCDateTime (app.models) в миграции пишем как обычный timestamptz:
    # миграции не должны зависеть от кода моделей, который потом меняется.
    if type_ == "type" and type(obj).__name__ == "UTCDateTime":
        return "sa.DateTime(timezone=True)"
    return False


def _configure(connection=None, url=None):
    context.configure(
        connection=connection, url=url, target_metadata=Base.metadata, include_object=_include, render_item=_render_item,
        version_table_schema=SCHEMA, compare_type=True, render_as_batch=False,
        literal_binds=url is not None,
    )


def run_offline() -> None:
    """uv run alembic upgrade head --sql > migration.sql — SQL для ручного запуска в Supabase SQL Editor."""
    _configure(url=get_settings().database_url.replace("+asyncpg", ""))
    with context.begin_transaction():
        context.execute(f"CREATE SCHEMA IF NOT EXISTS {SCHEMA}")
        context.execute(f"SET search_path TO {SCHEMA}")
        context.run_migrations()


def _run_sync(connection) -> None:
    _configure(connection=connection)
    with context.begin_transaction():
        context.run_migrations()


async def run_online() -> None:
    url = get_settings().database_url
    if not url.startswith("postgresql"):
        raise SystemExit("Миграции — только для Postgres. Локальная SQLite создаёт таблицы сама при старте.")
    engine = create_async_engine(url)
    async with engine.connect() as conn:
        await conn.execute(text(f"CREATE SCHEMA IF NOT EXISTS {SCHEMA}"))
        await conn.execute(text(f"SET search_path TO {SCHEMA}"))
        await conn.commit()
        await conn.run_sync(_run_sync)
        await conn.commit()
    await engine.dispose()


if context.is_offline_mode():
    run_offline()
else:
    asyncio.run(run_online())
