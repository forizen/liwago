"""Переносит контент тестового сервера (SQLite) в пустую базу Postgres — при переходе на вход через Google.

Переносится то, что команда и бизнесы наполнили руками: сезоны, места и их фото, бизнесы, скидки по уровням,
челленджи, награды, официальные маршруты, объявления, материалы бизнесов и неиспользованные приглашения.

НЕ переносятся тестовые игроки (dev:player-…) и всё, что к ним привязано: профили, отметки, чеки, XP, звёзды,
комментарии, друзья, выданные награды, участники бизнесов, админы, журнал. Их id получены из тестового имени,
а после входа через Google id выдаёт Supabase — связать одно с другим нельзя. Поэтому:
  - маршруты, которые создали игроки, не переносятся (только официальные и без автора);
  - у наград счётчик выданных обнуляется (ни у кого их больше нет);
  - владельцев и кассиров бизнесов приглашают заново, админов назначают заново (scripts.admin add).

    # Postgres уже создан и размечен: DATABASE_URL=postgresql+asyncpg://… uv run alembic upgrade head
    uv run python -m scripts.sqlite_to_postgres OLD.db postgresql+asyncpg://user:pass@host:5432/db

Без второго аргумента берётся DATABASE_URL из окружения или .env. Старая база не меняется. Если в Postgres
уже есть места, скрипт ничего не делает: он только для первого заполнения.
"""

import asyncio
import sys
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import create_engine, func, insert, select, text
from sqlalchemy.ext.asyncio import create_async_engine

from app.config import get_settings
from app.models import Base

# Родительские таблицы раньше дочерних (внешние ключи).
CONTENT = [
    "seasons", "places", "place_photos", "businesses", "discount_tiers", "challenges", "rewards",
    "routes", "route_stops", "announcements", "business_content", "business_invites",
]
# Ссылки на профили тестовых игроков: в новой базе их нет.
DROP_PEOPLE = {"announcements": ("created_by",), "business_content": ("submitted_by", "reviewed_by"),
               "business_invites": ("created_by",)}


def read(old: Path) -> dict[str, list[dict]]:
    # Читаем через модели: их типы сами превращают строки SQLite в UUID, даты с таймзоной, JSON и bool.
    engine = create_engine(f"sqlite:///file:{old.resolve().as_posix()}?mode=ro&uri=true")
    now = datetime.now(UTC)
    data: dict[str, list[dict]] = {}
    with engine.connect() as conn:
        for name in CONTENT:
            table = Base.metadata.tables[name]
            have = {row[1] for row in conn.exec_driver_sql(f'PRAGMA table_info("{name}")')}
            cols = [c for c in table.columns if c.name in have]  # колонки, которых в старой базе нет, получат значения по умолчанию
            data[name] = [dict(row._mapping) for row in conn.execute(select(*cols))] if cols else []
    engine.dispose()

    # Маршруты игроков уходят вместе с игроками.
    data["routes"] = [r for r in data["routes"] if r.get("author_id") is None or r.get("is_official")]
    for r in data["routes"]:
        r["author_id"] = None
    kept = {r["id"] for r in data["routes"]}
    data["route_stops"] = [s for s in data["route_stops"] if s["route_id"] in kept]
    for r in data["rewards"]:
        r["issued_count"] = 0
    for name, cols in DROP_PEOPLE.items():
        for row in data[name]:
            for col in cols:
                if col in row:
                    row[col] = None

    def alive(invite: dict) -> bool:
        expires = invite.get("expires_at")
        return invite.get("used_at") is None and (expires is None or expires > now)

    data["business_invites"] = [i for i in data["business_invites"] if alive(i)]
    return data


async def write(url: str, data: dict[str, list[dict]]) -> None:
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": "app,public"}})
    try:
        async with engine.begin() as conn:
            migrated = await conn.scalar(text("SELECT to_regclass('app.alembic_version') IS NOT NULL"))
            if not migrated:
                sys.exit("В Postgres нет схемы app: сначала `uv run alembic upgrade head` с этим DATABASE_URL.")
            places = Base.metadata.tables["places"]
            if await conn.scalar(select(func.count()).select_from(places)):
                sys.exit("В Postgres уже есть места — перенос только в пустую базу. Ничего не изменено.")
            for name in CONTENT:
                rows = data[name]
                if rows:
                    table = Base.metadata.tables[name]
                    for start in range(0, len(rows), 500):
                        await conn.execute(insert(table), rows[start:start + 500])
                print(f"  {name:18} {len(rows)}")
    finally:
        await engine.dispose()


def main() -> None:
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    old = Path(sys.argv[1])
    if not old.is_file():
        sys.exit(f"Нет файла {old}")
    url = sys.argv[2] if len(sys.argv) == 3 else get_settings().database_url
    if not url.startswith("postgresql"):
        sys.exit("Нужен адрес Postgres: postgresql+asyncpg://…")
    data = read(old)
    print(f"Из {old} в Postgres:")
    asyncio.run(write(url, data))
    print("Готово. Игроков, админов и участников бизнесов нет: см. docs/deploy.md, «Переход на Google и Postgres».")


if __name__ == "__main__":
    main()
