"""Печатает DDL PostgreSQL из ORM-моделей (для Supabase SQL Editor или миграции).

    uv run python -m scripts.dump_schema > db/schema.sql
"""

import sys

from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateIndex, CreateTable

from app.models import Base

HEADER = """-- Сгенерировано из app/models.py — не редактировать вручную.
-- Таблицы в схеме app: она не открыта в Supabase Data API (PostgREST),
-- поэтому anon-ключ из фронтенда не может читать/писать их напрямую. Доступ — только через FastAPI.
CREATE SCHEMA IF NOT EXISTS app;
SET search_path TO app;
"""


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    dialect = postgresql.dialect()
    print(HEADER)
    for table in Base.metadata.sorted_tables:
        print(str(CreateTable(table).compile(dialect=dialect)).strip() + ";\n")
        for idx in table.indexes:
            print(str(CreateIndex(idx).compile(dialect=dialect)).strip() + ";")
        # Защита в глубину: даже если схему откроют в API, RLS без политик = доступ запрещён.
        print(f"ALTER TABLE {table.name} ENABLE ROW LEVEL SECURITY;\n")


if __name__ == "__main__":
    main()
