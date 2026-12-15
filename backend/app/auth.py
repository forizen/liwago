"""Аутентификация и авторизация.

AUTH_MODE=supabase — проверяем подпись JWT Supabase (JWKS или legacy HS256).
AUTH_MODE=dev      — токен "dev:<имя>" (или "dev-anon:<имя>" для анонимного аккаунта,
                     "dev-nomfa:<имя>" — вход без второго фактора), чтобы фронтенд работал без Supabase.
                     В prod запрещено (см. config.py).

Права и роли берём ТОЛЬКО из БД (staff_members, bans), а не из токена: claim `role` в JWT Supabase —
это роль Postgres ("authenticated"), а `user_metadata` пользователь может менять сам.

Вход в админку (require_admin) — несколько независимых замков, см. docstring функции.
"""

import asyncio
import ipaddress
import logging
import uuid
from dataclasses import dataclass, replace
from functools import lru_cache

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import get_db
from app.errors import ApiError
from app.limits import client_ip
from app.models import DeletedAccount, Profile, StaffMember
from app.services import access

log = logging.getLogger("liwago.auth")
_bearer = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class Claims:
    user_id: uuid.UUID
    is_anonymous: bool
    aal: str  # "aal2" — вход подтверждён вторым фактором (Supabase MFA, TOTP), "aal1" — только пароль/OAuth


@dataclass(frozen=True)
class CurrentUser:
    id: uuid.UUID
    role: str
    is_anonymous: bool
    display_name: str
    aal: str = "aal1"
    ip: str | None = None          # заполняются только для админа (для журнала действий)
    staff_name: str | None = None


@lru_cache
def _jwks_client() -> jwt.PyJWKClient:
    s = get_settings()
    # Неизвестный kid не вызывает похода за ключами на каждый запрос: не чаще раза в cooldown_duration
    # (поток токенов со случайным kid не превратится в поток запросов к Supabase).
    return jwt.PyJWKClient(f"{s.supabase_url}/auth/v1/.well-known/jwks.json", timeout=5, cooldown_duration=60)


def _decode_supabase(token: str) -> dict:
    s = get_settings()
    if not s.supabase_url:
        raise ApiError(500, "INTERNAL", "SUPABASE_URL is not configured")
    common = dict(
        audience="authenticated",
        issuer=f"{s.supabase_url}/auth/v1",
        options={"require": ["exp", "sub", "aud", "iss"]},
        leeway=30,
    )
    if s.supabase_jwt_secret:  # legacy-проект на общем секрете
        return jwt.decode(token, s.supabase_jwt_secret, algorithms=["HS256"], **common)
    key = _jwks_client().get_signing_key_from_jwt(token).key
    # Список алгоритмов фиксирован: алгоритм из заголовка токена не берём (algorithm confusion).
    return jwt.decode(token, key, algorithms=["ES256", "RS256"], **common)


async def claims(token: str) -> Claims:
    """Проверка JWT может сходить в сеть за ключами (JWKS) — это синхронный
    HTTP, поэтому в отдельном потоке: медленный Supabase не должен останавливать все запросы сервера."""
    if get_settings().auth_mode == "dev":
        return _claims(token)
    return await asyncio.to_thread(_claims, token)


def _claims(token: str) -> Claims:
    s = get_settings()
    if s.auth_mode == "dev":
        for prefix, anon, aal in (("dev:", False, "aal2"), ("dev-anon:", True, "aal1"), ("dev-nomfa:", False, "aal1")):
            if token.startswith(prefix) and len(token) > len(prefix):
                return Claims(uuid.uuid5(uuid.NAMESPACE_URL, "liwago-dev/" + token[len(prefix):]), anon, aal)
        raise ApiError(401, "UNAUTHENTICATED", "Dev mode expects 'Bearer dev:<name>'")
    try:
        c = _decode_supabase(token)
        return Claims(uuid.UUID(c["sub"]), bool(c.get("is_anonymous", False)), str(c.get("aal") or "aal1"))
    except (jwt.PyJWTError, ValueError, KeyError):
        raise ApiError(401, "UNAUTHENTICATED", "Invalid or expired token")


async def _ensure_profile(db: AsyncSession, user_id: uuid.UUID) -> Profile:
    profile = await db.get(Profile, user_id)
    if profile:
        return profile
    # Аккаунт удалили, а токен ещё жив (до часа) — не создаём профиль заново
    if await db.get(DeletedAccount, user_id):
        raise ApiError(401, "ACCOUNT_DELETED", "This account was deleted")
    profile = Profile(id=user_id, display_name=f"Explorer-{user_id.hex[:4].upper()}")
    try:
        async with db.begin_nested():
            db.add(profile)
        await db.commit()
    except IntegrityError:  # параллельный первый запрос того же пользователя
        await db.rollback()
        profile = await db.get(Profile, user_id)
    assert profile is not None
    return profile


async def _resolve(creds: HTTPAuthorizationCredentials | None, db: AsyncSession) -> CurrentUser | None:
    if creds is None:
        return None
    c = await claims(creds.credentials)
    profile = await _ensure_profile(db, c.user_id)
    role, banned = await access.role_and_ban(db, profile.id)
    if banned:
        raise ApiError(403, "ACCOUNT_BANNED", "Account is banned")
    return CurrentUser(profile.id, role, c.is_anonymous, profile.display_name, c.aal)


async def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
) -> CurrentUser:
    user = await _resolve(creds, db)
    if user is None:
        raise ApiError(401, "UNAUTHENTICATED", "Missing bearer token")
    return user


async def get_optional_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
) -> CurrentUser | None:
    """Для публичных эндпоинтов. Невалидный токен — всё равно 401, а не «молча аноним»."""
    return await _resolve(creds, db)


async def require_verified(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
    if user.is_anonymous:
        raise ApiError(403, "ACCOUNT_NOT_VERIFIED", "Link Google/Apple account first")
    return user


def _ip_allowed(ip: str, allowed: list[str]) -> bool:
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return any(addr in ipaddress.ip_network(n, strict=False) for n in allowed)


# Тот же текст, что у несуществующего адреса (Starlette), — ответ админки неотличим от «здесь ничего нет».
_HIDDEN = ApiError(404, "NOT_FOUND", "Not Found")
ADMIN_PREFIXES = ("/api/v1/admin", "/api/v1/mod")


def is_admin_path(path: str) -> bool:
    return any(path == p or path.startswith(p + "/") for p in ADMIN_PREFIXES)


def _bearer_from_scope(scope) -> HTTPAuthorizationCredentials | None:
    for k, v in scope.get("headers", []):
        if k == b"authorization":
            scheme, _, token = v.decode("latin-1").partition(" ")
            if scheme.lower() == "bearer" and token.strip():
                return HTTPAuthorizationCredentials(scheme="Bearer", credentials=token.strip())
            return None
    return None


async def _admin_or_none(scope, creds: HTTPAuthorizationCredentials | None, db: AsyncSession) -> tuple[CurrentUser | None, str]:
    """Замки 1, 2 и 4 (см. require_admin). → (админ или None, ip)."""
    s = get_settings()
    ip = client_ip(scope)
    path = scope.get("path", "")[:200]
    if s.admin_allowed_ips and not _ip_allowed(ip, s.admin_allowed_ips):
        log.warning("admin denied (ip not allowed): ip=%s path=%r", ip, path)
        return None, ip
    try:
        user = await _resolve(creds, db)
    except ApiError:
        user = None  # битый/чужой токен, бан — для админки всё одно: 404
    if user is None or user.role != "admin" or user.is_anonymous:
        log.warning("admin denied: user=%s ip=%s path=%r", user.id if user else None, ip, path)
        return None, ip
    return user, ip


class AdminGateMiddleware:
    """Первый рубеж: для /api/v1/admin/... и /api/v1/mod/... проверка ДО маршрутизации и чтения тела.
    Кто не прошёл — запрос уходит на заведомо несуществующий адрес, и ответ ровно тот же, что у любого
    неизвестного пути: 404 на любой метод, слэш в конце, кривой JSON. Иначе 405/422/307 выдавали бы,
    какие адреса админки существуют. Второй рубеж — require_admin в каждом эндпоинте."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and is_admin_path(scope["path"]):
            from app import db as _db

            async with _db.sessionmaker()() as session:
                user, _ = await _admin_or_none(scope, _bearer_from_scope(scope), session)
            if user is None:
                scope = {**scope, "path": "/__not_found__", "raw_path": b"/__not_found__"}
        return await self.app(scope, receive, send)


async def require_admin(
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
) -> CurrentUser:
    """Вход в админку (оба раздела: /mod/... и /admin/...). Замки, все должны открыться:

    1. Настоящий токен Supabase (подпись, срок, issuer) — как везде.
    2. Аккаунт не анонимный и есть в staff_members (роль из БД, не из токена).
       Назначить админа можно только командой на сервере (scripts/admin.py), API для этого нет.
    3. Второй фактор: в токене aal2 (Supabase MFA, приложение-аутентификатор). Украденного пароля
       от Google недостаточно. Выключается ADMIN_REQUIRE_MFA=false (config.py).
    4. Если задан ADMIN_ALLOWED_IPS — запрос только с этих адресов (офис, VPN).

    Для всех, кто не прошёл 1–2 или 4, админки «не существует»: 404, как у несуществующего адреса —
    не подсказываем, что здесь что-то есть (то же делает AdminGateMiddleware ещё до разбора запроса).
    Попытка пишется в лог. Админ без второго фактора получает 403 ADMIN_MFA_REQUIRED — фронт покажет ввод кода.
    """
    user, ip = await _admin_or_none(request.scope, creds, db)
    if user is None:
        raise _HIDDEN
    if get_settings().admin_require_mfa and user.aal != "aal2":
        raise ApiError(403, "ADMIN_MFA_REQUIRED", "Confirm sign-in with your authenticator app (MFA)")
    staff = await db.get(StaffMember, user.id)
    return replace(user, ip=ip, staff_name=(staff.name if staff and staff.name else user.display_name))
