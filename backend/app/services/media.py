"""Картинки от пользователей и админов: проверка, очистка от EXIF, хранение на диске.

media/public — раздаётся всем по /media/... (обложки, аватарки). Остальные папки (receipts, checkins,
pending) закрыты: их отдают только эндпоинты с проверкой роли или владельца.
"""

import asyncio
import io
import secrets
from pathlib import Path

from fastapi import UploadFile

from app.config import get_settings
from app.errors import ApiError
from app.rules import get_rules

IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}
PUBLIC = "public"


def media_root() -> Path:
    return Path(get_settings().media_dir)


def upload_type(file: UploadFile) -> str:
    """Content-Type без параметров: «image/jpeg; charset=…» → «image/jpeg»."""
    return (file.content_type or "").split(";")[0].strip().lower()


def require_type(file: UploadFile, message: str, allowed: set[str] = IMAGE_TYPES) -> str:
    media_type = upload_type(file)
    if media_type not in allowed:
        raise ApiError(415, "UNSUPPORTED_MEDIA_TYPE", message)
    return media_type


async def read_upload(file: UploadFile, message: str, details: dict | None = None, allow_empty: bool = False) -> bytes:
    """Читает не больше лимита фото (+1 байт, чтобы отличить «ровно лимит» от «больше»)."""
    limit = get_rules().receipts.max_photo_bytes
    data = await file.read(limit + 1)
    if len(data) > limit or (not data and not allow_empty):
        raise ApiError(413, "FILE_TOO_LARGE", message, details)
    return data


async def to_jpeg(data: bytes) -> bytes:
    """prepare_photo в отдельном потоке: Pillow грузит процессор и не должен держать цикл событий."""
    return await asyncio.to_thread(prepare_photo, data)


def write(folder: Path, name: str, data: bytes) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / name
    path.write_bytes(data)
    return path


def publish(folder: str, name: str, data: bytes) -> str:
    """Кладёт файл в media/public/<folder> и возвращает его публичный адрес."""
    write(media_root() / PUBLIC / folder, name, data)
    return f"/media/{folder}/{name}"


def random_name(prefix: str = "", nbytes: int = 12) -> str:
    """Случайное имя: адреса фото «секретных» мест и аватарок не подбираются перебором."""
    token = secrets.token_urlsafe(nbytes)
    return f"{prefix}-{token}.jpg" if prefix else f"{token}.jpg"


def drop_public(url: str | None, folder: str) -> None:
    """Удаляет публичный файл по его адресу. Чужие адреса и попытки выйти из папки игнорируются."""
    base = f"/media/{folder}/"
    if url and url.startswith(base) and "/" not in url[len(base):]:
        (media_root() / PUBLIC / folder / url[len(base):]).unlink(missing_ok=True)


def unlink(path: str | Path | None) -> None:
    if path:
        Path(path).unlink(missing_ok=True)


MAX_SIDE_PX = 2000            # длинная сторона после уменьшения: текст чека читается, токенов ИИ меньше
MAX_SOURCE_PIXELS = 50_000_000  # защита от «декомпрессионной бомбы» (маленький файл → гигантская картинка)
_PIL_FORMATS = {"JPEG", "PNG", "WEBP", "GIF", "MPO"}  # MPO — так iPhone иногда сохраняет JPEG


def prepare_photo(data: bytes) -> bytes:
    """Проверяет, что это действительно картинка (по содержимому, а не по Content-Type), поворачивает
    по EXIF, уменьшает до MAX_SIDE_PX и сохраняет как JPEG без метаданных (EXIF с GPS и моделью
    телефона не храним). Результат всегда < 5 МБ — лимит Claude API на картинку."""
    from PIL import Image, ImageOps

    Image.MAX_IMAGE_PIXELS = MAX_SOURCE_PIXELS
    try:
        img = Image.open(io.BytesIO(data))
        if img.format not in _PIL_FORMATS:
            raise ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Upload a JPEG, PNG or WebP photo")
        # Размер — из заголовка, ДО распаковки. Сам Pillow бросает ошибку только выше 2×MAX_IMAGE_PIXELS,
        # а между 1× и 2× лишь предупреждает — такую картинку он бы распаковал целиком.
        if img.width * img.height > MAX_SOURCE_PIXELS:
            raise ApiError(413, "FILE_TOO_LARGE", "Image resolution is too large")
        img.load()
    except ApiError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise ApiError(413, "FILE_TOO_LARGE", "Image resolution is too large")
    except Exception:  # битый файл, не картинка, подменённый Content-Type
        raise ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "This file is not a valid image")
    img = ImageOps.exif_transpose(img).convert("RGB")
    img.thumbnail((MAX_SIDE_PX, MAX_SIDE_PX))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=85, optimize=True)
    return out.getvalue()
