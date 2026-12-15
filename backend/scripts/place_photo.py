"""Загрузить фото места на наш сервер: uv run python -m scripts.place_photo <slug> <файл.jpg> [--stamp]

Файл копируется в media/public/places/ под случайным именем и прописывается месту.
Имя случайное специально: у секретных мест (hide_photos_until_visit) фото не должно
находиться перебором адреса — API отдаёт ссылку только тем, кто уже побывал на месте.
"""

import argparse
import asyncio
import secrets
import shutil
from pathlib import Path

from sqlalchemy import select

from app import db
from app.config import get_settings
from app.models import Place

ALLOWED = {".jpg": "jpg", ".jpeg": "jpg", ".png": "png", ".webp": "webp"}
MAX_MB = 5


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("slug")
    ap.add_argument("file", type=Path)
    ap.add_argument("--stamp", action="store_true", help="это картинка штампа, а не обложка")
    a = ap.parse_args()

    ext = ALLOWED.get(a.file.suffix.lower())
    if ext is None:
        raise SystemExit("Нужен JPG, PNG или WebP")
    if a.file.stat().st_size > MAX_MB * 1024 * 1024:
        raise SystemExit(f"Файл больше {MAX_MB} МБ — сожмите его (для телефона хватит 1600 px по длинной стороне)")

    engine = db.configure()
    async with db.sessionmaker()() as s:
        place = await s.scalar(select(Place).where(Place.slug == a.slug))
        if place is None:
            raise SystemExit(f"Место {a.slug!r} не найдено")
        folder = Path(get_settings().media_dir) / "public" / "places"
        folder.mkdir(parents=True, exist_ok=True)
        name = f"{a.slug}-{'stamp' if a.stamp else 'cover'}-{secrets.token_urlsafe(12)}.{ext}"
        shutil.copyfile(a.file, folder / name)
        url = f"/media/places/{name}"  # фронт добавляет адрес API; на проде можно отдать через CDN
        old = place.stamp_image_url if a.stamp else place.cover_image_url
        if a.stamp:
            place.stamp_image_url = url
        else:
            place.cover_image_url = url
        await s.commit()
        if old and old.startswith("/media/places/"):
            (folder / old.rsplit("/", 1)[1]).unlink(missing_ok=True)  # старое фото больше не нужно
    await engine.dispose()
    print(f"{a.slug}: {url}")


if __name__ == "__main__":
    asyncio.run(main())
