"""HMAC, расстояние и личный QR-токен пользователя."""

import base64
import binascii
import hashlib
import hmac
import math
import secrets
import uuid
from datetime import UTC, datetime

from app.config import get_settings

# Коды, которые человек читает и вводит руками (приглашения, таблички, коды друзей): без 0/O и 1/I.
READABLE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def random_code(length: int) -> str:
    return "".join(secrets.choice(READABLE_ALPHABET) for _ in range(length))


def grouped_code(prefix: str) -> str:
    """«<prefix>-XXXX-XXXX»: одноразовые коды табличек и приглашений."""
    return f"{prefix}-{random_code(4)}-{random_code(4)}"


def normalize_code(code: str) -> str:
    return "".join(ch for ch in code.upper() if ch.isalnum())


def code_hmac(code: str) -> bytes:
    """HMAC с секретом сервера: по утёкшей таблице хешей коды QR-табличек не восстановить."""
    key = get_settings().code_pepper.encode()
    return hmac.new(key, normalize_code(code).encode(), hashlib.sha256).digest()


def _card_mac(payload: bytes) -> bytes:
    return hmac.new(get_settings().code_pepper.encode(), b"card:" + payload, hashlib.sha256).digest()[:12]


def make_card_token(user_id: uuid.UUID, now: datetime) -> tuple[str, datetime]:
    """Личный QR: подписанный токен «кто + до какого момента». В БД ничего не пишем.
    Подделать нельзя (HMAC), скриншот протухает через qr_ttl_seconds."""
    from app.rules import get_rules

    exp = int(now.timestamp()) + get_rules().member_card.qr_ttl_seconds
    payload = user_id.bytes + exp.to_bytes(4, "big")
    token = base64.urlsafe_b64encode(payload + _card_mac(payload)).rstrip(b"=").decode()
    return token, datetime.fromtimestamp(exp, UTC)


def read_card_token(token: str, now: datetime) -> tuple[uuid.UUID, datetime] | None:
    """→ (user_id, истекает_в), если токен подлинный и не истёк; иначе None."""
    if len(token) != 43:
        return None
    try:
        raw = base64.urlsafe_b64decode(token + "=")
    except (ValueError, binascii.Error):
        return None
    payload, mac = raw[:20], raw[20:]
    if len(raw) != 32 or not hmac.compare_digest(mac, _card_mac(payload)):
        return None
    exp = int.from_bytes(payload[16:], "big")
    if exp < now.timestamp():
        return None
    return uuid.UUID(bytes=payload[:16]), datetime.fromtimestamp(exp, UTC)


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Расстояние по поверхности Земли в метрах. Для сотен мест PostGIS не нужен."""
    r = 6_371_000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))
