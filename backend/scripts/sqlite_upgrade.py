"""Переносит SQLite-базу на текущие модели, сохраняя данные.

SQLite не умеет менять CHECK у существующей таблицы и добавлять NOT NULL-колонку без значения, а
create_all при старте добавляет только новые таблицы. Поэтому скрипт создаёт новую базу по моделям и
копирует в неё все строки старой (общие колонки; новые NOT NULL-колонки получают значение по умолчанию).

    uv run python -m scripts.sqlite_upgrade OLD.db NEW.db

Старая база не меняется. Потом сервис останавливают и кладут NEW.db на место liwago.db.
"""

import json
import sqlite3
import sys
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.schema import Column

from app.models import Base


def fill_value(column: Column):
    """Значение для новой NOT NULL-колонки без server_default (у старых строк его нет)."""
    default = column.default
    if default is not None and default.is_scalar:
        return default.arg
    if default is not None and default.is_callable:
        value = default.arg(None)  # SQLAlchemy оборачивает default=list в fn(context)
        return json.dumps(value) if isinstance(value, (list, dict)) else value
    raise SystemExit(f"{column.table.name}.{column.name}: NOT NULL без значения по умолчанию — допишите его сюда")


def main(old: Path, new: Path) -> None:
    if not old.is_file():
        raise SystemExit(f"нет файла {old}")
    if new.exists():
        raise SystemExit(f"{new} уже есть — укажите новый файл")

    Base.metadata.create_all(create_engine(f"sqlite:///{new}"))

    conn = sqlite3.connect(new)
    conn.execute("PRAGMA foreign_keys = OFF")
    conn.execute("ATTACH DATABASE ? AS old", (str(old),))
    old_tables = {row[0] for row in conn.execute("SELECT name FROM old.sqlite_master WHERE type = 'table'")}

    for table in Base.metadata.sorted_tables:
        if table.name not in old_tables:
            print(f"  {table.name}: новая таблица")
            continue
        old_cols = {row[1] for row in conn.execute(f'PRAGMA old.table_info("{table.name}")')}
        common = [c.name for c in table.columns if c.name in old_cols]
        extra = [c for c in table.columns if c.name not in old_cols and not c.nullable and c.server_default is None]
        names = common + [c.name for c in extra]
        values = [fill_value(c) for c in extra]
        cols = ", ".join(f'"{n}"' for n in names)
        select = ", ".join([f'"{n}"' for n in common] + ["?"] * len(values))
        conn.execute(f'INSERT INTO main."{table.name}" ({cols}) SELECT {select} FROM old."{table.name}"', values)
        count = conn.execute(f'SELECT count(*) FROM main."{table.name}"').fetchone()[0]
        added = [c.name for c in table.columns if c.name not in old_cols]
        print(f"  {table.name}: {count} строк" + (f", новые колонки: {', '.join(added)}" if added else ""))

    unknown = old_tables - {t.name for t in Base.metadata.sorted_tables} - {"sqlite_sequence"}
    if unknown:
        print(f"  не перенесены (нет в моделях): {', '.join(sorted(unknown))}")

    conn.commit()
    problems = conn.execute("PRAGMA main.foreign_key_check").fetchall()
    if problems:
        raise SystemExit(f"нарушены внешние ключи: {problems[:5]}")
    print(f"готово: {new}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(Path(sys.argv[1]), Path(sys.argv[2]))
