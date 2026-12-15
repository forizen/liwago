"""Защита от «положить сервер»: размер тела, скорость его отправки и частота запросов.

Работает до FastAPI (чистый ASGI-middleware), поэтому лишний запрос отбивается, не доходя
до БД и ИИ. Размер и таймауты проверяем сами, по реально полученным байтам, — не полагаясь
на заголовок Content-Length и на то, как его соблюдает сервер (uvicorn, hypercorn, прокси).

Счётчики частоты — в памяти процесса: запускать API одним процессом (одним воркером).
При нескольких процессах/серверах заменить на Redis (интерфейс тот же).
"""

import asyncio
import hashlib
import ipaddress
import json
import time
from functools import lru_cache

from fastapi import HTTPException

from app.config import get_settings
from app.rules import get_rules

API = "/api/v1"


class FixedWindowCounter:
    """Счётчик «N запросов в минуту» на ключ."""

    def __init__(self) -> None:
        self._hits: dict[tuple[str, str], tuple[int, int]] = {}

    def hit(self, bucket: str, key: str, limit: int, now: float | None = None, window_s: int = 60) -> int | None:
        """Засчитать запрос. None — можно; число — через сколько секунд повторить.
        window_s — длина окна (60 — «в минуту», 86400 — «в сутки»)."""
        now = time.time() if now is None else now
        window = int(now // window_s)
        k = (bucket, key)
        w, n = self._hits.get(k, (window, 0))
        if w != window:
            w, n = window, 0
        n += 1
        self._hits[k] = (w, n)
        if len(self._hits) > 100_000:  # не даём словарю расти бесконечно
            self._hits = {kk: v for kk, v in self._hits.items() if v[0] == window}
        return None if n <= limit else window_s - int(now % window_s)

    def reset(self) -> None:
        self._hits.clear()


counter = FixedWindowCounter()


def _valid_ip(v: str) -> str | None:
    try:
        return str(ipaddress.ip_address(v))
    except ValueError:
        return None


@lru_cache(maxsize=1)
def _proxy_nets(nets: tuple[str, ...]):
    return [ipaddress.ip_network(n, strict=False) for n in nets]


def client_ip(scope) -> str:
    """IP клиента. Всегда настоящий IP-адрес (или "unknown"), никакой произвольной строки из заголовка.

    X-Forwarded-For читаем только если TRUSTED_PROXY_HOPS > 0 и (если задан TRUSTED_PROXY_NETWORKS)
    запрос пришёл именно от нашего прокси: иначе обратившийся к серверу напрямую (в обход CDN)
    подставил бы в заголовок любой адрес — и обошёл ADMIN_ALLOWED_IPS и лимиты по IP."""
    s = get_settings()
    client = scope.get("client")
    peer = (client[0] if client else None) or "unknown"
    if s.trusted_proxy_hops > 0:
        nets = _proxy_nets(tuple(s.trusted_proxy_networks))
        peer_ip = _valid_ip(peer)
        from_proxy = not nets or (peer_ip is not None and any(ipaddress.ip_address(peer_ip) in n for n in nets))
        if from_proxy:
            # Заголовков может быть несколько (прокси добавил свою строку, а не дописал в чужую) — склеиваем по порядку.
            joined = ",".join(v.decode("latin-1") for n, v in scope.get("headers", []) if n == b"x-forwarded-for")
            ips = [p.strip() for p in joined.split(",") if p.strip()]
            # Левые значения клиент может подделать; доверяем только тому, что дописали наши прокси.
            if len(ips) >= s.trusted_proxy_hops:
                ip = _valid_ip(ips[-s.trusted_proxy_hops])
                if ip:
                    return ip
    return _valid_ip(peer) or peer[:45]


def _header(scope, name: bytes) -> str | None:
    for k, v in scope.get("headers", []):
        if k == name:
            return v.decode("latin-1")
    return None


async def _reject(send, status: int, code: str, message: str, headers: list | None = None) -> None:
    body = json.dumps({"error": {"code": code, "message": message, "details": {}, "request_id": None}}).encode()
    await send({
        "type": "http.response.start", "status": status,
        "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())] + (headers or []),
    })
    await send({"type": "http.response.body", "body": body})


def guard_body(receive, max_bytes: int, idle_s: float, total_s: float):
    """Обёртка над ASGI receive: считает байты тела и следит за временем.

    - больше max_bytes → 413 (даже если Content-Length соврал или его нет);
    - idle_s секунд без новых байт → 408;
    - всё тело не пришло за total_s → 408 (против «по байту раз в 14 секунд»).

    Ошибка — HTTPException: FastAPI пропускает его из чтения тела как есть, и ответ
    уходит в обычном формате {"error": ...} с request_id и CORS-заголовками.
    """
    loop = asyncio.get_running_loop()
    deadline = loop.time() + total_s
    received = 0
    finished = False

    async def guarded():
        nonlocal received, finished
        if finished:
            # Тело прочитано; дальше receive ждёт только разрыва соединения — без таймаута.
            return await receive()
        timeout = min(idle_s, deadline - loop.time())
        if timeout <= 0:
            raise HTTPException(408, "Request body was sent too slowly")
        try:
            message = await asyncio.wait_for(receive(), timeout)
        except TimeoutError:
            raise HTTPException(408, "Request body was sent too slowly")
        if message["type"] == "http.request":
            received += len(message.get("body", b""))
            if received > max_bytes:
                raise HTTPException(413, "Request body is too large")
            if not message.get("more_body", False):
                finished = True
        else:
            finished = True  # http.disconnect
        return message

    return guarded


class LimitsMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] == "OPTIONS":
            return await self.app(scope, receive, send)
        rules, path, method = get_rules(), scope["path"], scope["method"]
        lim = rules.limits
        # Загрузка фото: чек, фото визита (/checkins/{id}/photo), аватарка, фото мест в админке — свой лимит размера и времени
        is_upload = method == "POST" and (path in (f"{API}/receipts", f"{API}/me/avatar")
                                          or (path.startswith(f"{API}/checkins/") and path.endswith("/photo"))
                                          or (path.startswith(f"{API}/admin/") and path.endswith(("/image", "/photos")))
                                          or (path.startswith(f"{API}/business/") and path.endswith("/content/photo")))

        # ── Размер тела ──
        has_body = method in ("POST", "PUT", "PATCH", "DELETE")
        if has_body:
            max_bytes = rules.receipts.max_photo_bytes + 256_000 if is_upload else lim.max_json_kb * 1024
            # Маршрут с GPS-треком (до 10 000 точек) — больше обычного JSON; GPX-файл в админке — до 10 МБ
            if method in ("POST", "PATCH") and (path in (f"{API}/routes", f"{API}/admin/routes")
                                                or path.startswith((f"{API}/routes/", f"{API}/admin/routes/"))):
                max_bytes = max(max_bytes, 1_000_000)
            if method == "POST" and path.startswith(f"{API}/admin/routes/") and path.endswith("/track"):
                max_bytes = 10 * 1024 * 1024 + 64_000
            length = _header(scope, b"content-length")
            if length is None:
                if _header(scope, b"transfer-encoding"):
                    return await _reject(send, 411, "LENGTH_REQUIRED", "Content-Length header is required")
            elif not length.isdigit() or int(length) > max_bytes:
                return await _reject(send, 413, "PAYLOAD_TOO_LARGE", "Request body is too large")

        # ── Частота ──
        ip = client_ip(scope)
        auth = _header(scope, b"authorization")
        checks = [("ip", ip, lim.requests_per_minute_per_ip)]
        if auth:
            # Ключ — хеш токена (не сам токен). Чужой токен подделать нельзя, а невалидный отсечёт auth.
            checks.append(("user", hashlib.sha256(auth.encode()).hexdigest()[:24], lim.requests_per_minute))
        if is_upload:
            checks.append(("upload", auth or ip, lim.receipt_uploads_per_minute))
        if path.startswith(f"{API}/cards/"):
            checks.append(("scan", ip, lim.card_scans_per_minute))
        for bucket, key, limit in checks:
            retry = counter.hit(bucket, key, limit)
            if retry is not None:
                return await _reject(send, 429, "RATE_LIMITED", "Too many requests, slow down",
                                     [(b"retry-after", str(retry).encode())])

        if has_body:
            # Заголовок проверен выше (быстрый отказ без чтения), а здесь — реальные байты и время.
            receive = guard_body(receive, max_bytes, lim.body_idle_timeout_s,
                                 lim.upload_body_timeout_s if is_upload else lim.json_body_timeout_s)
        return await self.app(scope, receive, send)
