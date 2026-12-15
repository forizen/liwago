"""Инфраструктурные настройки (подключения, секреты, режимы). Читаются из .env.
Правила игры — в rules.toml."""

from functools import lru_cache
from typing import Literal

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    env: Literal["dev", "test", "prod"] = "dev"

    # Локально — SQLite (ничего не нужно устанавливать).
    # В Supabase — postgresql+asyncpg://...@...pooler.supabase.com:5432/postgres (Session pooler).
    database_url: str = "sqlite+aiosqlite:///./liwago.db"

    # dev: токен вида "dev:<имя>" (для фронтенда без Supabase). supabase: настоящие JWT.
    # По умолчанию — настоящие токены: забытая переменная не должна открывать вход «dev:любой».
    auth_mode: Literal["dev", "supabase"] = "supabase"
    supabase_url: str | None = None          # https://<ref>.supabase.co
    supabase_jwt_secret: str | None = None   # только если проект на старых HS256-ключах
    # Нужен только для удаления аккаунта из Supabase Auth (DELETE /me). Секрет! Только на сервере.
    supabase_service_role_key: str | None = None

    # Секрет для HMAC QR-табличек и визуального кода карты участника. В проде — длинная случайная строка.
    code_pepper: str = "dev-pepper-change-me"

    cors_origins: list[str] = ["http://localhost:5173", "http://localhost:5174", "http://localhost:3000"]

    # Роутер для линий маршрутов по дорогам (OSRM API). Пусто — не считать, маршруты рисуются прямыми.
    # Демо-сервер бесплатный, без ключа, но просит не нагружать: считаем один раз на маршрут и храним.
    routing_url: str = "https://router.project-osrm.org"

    # Адрес фронтенда: из него строится ссылка в личном QR (…/scan#t=<токен>)
    public_app_url: str = "http://localhost:5173"

    # Сколько прокси стоит перед API (Render/Fly/Cloudflare = 1). Нужно, чтобы лимиты по IP
    # видели настоящий IP клиента из X-Forwarded-For, а не IP прокси. 0 — заголовку не верим.
    trusted_proxy_hops: int = 0
    # Подсети нашего прокси/CDN (например, диапазоны Cloudflare). Если заданы — X-Forwarded-For
    # читаем только у запросов от них; прямой запрос в обход прокси заголовком IP не подменит.
    trusted_proxy_networks: list[str] = []
    # Фото: media/public — раздаётся всем (фото мест), media/receipts и media/checkins — только модераторам
    media_dir: str = "./media"

    # Логи: папка ("" — только консоль) и сколько дней хранить
    log_dir: str = "./logs"
    log_retention_days: int = 7

    # Распознавание чеков: fake — без ИИ (для разработки и тестов), claude — Claude API.
    # gemini — Gemini API: ключ Google AI Studio в GEMINI_API_KEY, модель — receipts.gemini_model в rules.toml.
    # openai — OpenAI Responses API: ключ в OPENAI_API_KEY, модель — receipts.openai_model в rules.toml.
    receipt_extractor: Literal["fake", "claude", "gemini", "openai"] = "fake"
    gemini_api_key: str = ""
    openai_api_key: str = ""

    # Админка. Второй фактор (Supabase MFA, TOTP) для входа. Решение команды (15.12.2026): на сервере выключен
    # (ADMIN_REQUIRE_MFA=false), пока в /panel нет экрана ввода кода. Админку тогда защищают вход через Google,
    # список staff_members и, по желанию, ADMIN_ALLOWED_IPS.
    admin_require_mfa: bool = True
    # Если не пусто — админка доступна только с этих адресов/подсетей (офис, VPN): ["203.0.113.7", "10.8.0.0/24"]
    admin_allowed_ips: list[str] = []
    # Демо-админ dev:moderator из seed. Только локально! На общем сервере с AUTH_MODE=dev — не включать.
    seed_demo_admin: bool = False
    # Веб-админка по адресу /panel/ (статичные файлы из admin_panel/, данные — только через /admin и /mod с проверкой).
    admin_panel: bool = True

    # Правила игры (XP, лимиты, анти-фрод) — не здесь, а в rules.toml (app/rules.py).

    @property
    def public_docs(self) -> bool:
        """/docs и /openapi.json — только для локальной разработки (dev-токены), не на сервере с настоящими пользователями."""
        return self.env != "prod" and self.auth_mode == "dev"

    @model_validator(mode="after")
    def _prod_guard(self) -> "Settings":
        # Прод не стартует с отладочными настройками — защита от забывчивости.
        if self.env == "prod":
            problems = []
            if self.auth_mode == "dev":
                problems.append("AUTH_MODE=dev")
            if self.code_pepper.startswith("dev-") or len(self.code_pepper) < 32:
                problems.append("CODE_PEPPER слабый")
            if self.receipt_extractor == "fake":
                problems.append("RECEIPT_EXTRACTOR=fake")
            if any("localhost" in o or "127.0.0.1" in o for o in self.cors_origins):
                problems.append("CORS_ORIGINS содержит localhost")
            if "localhost" in self.public_app_url:
                problems.append("PUBLIC_APP_URL = localhost (QR-ссылки будут нерабочими)")
            if self.database_url.startswith("sqlite"):
                problems.append("DATABASE_URL — SQLite")
            if problems:
                raise ValueError("Небезопасная конфигурация для prod: " + ", ".join(problems))
        # В любом окружении:
        if self.auth_mode == "supabase":
            # Настоящие пользователи = настоящий сервер, даже если ENV=prod забыли задать (по умолчанию ENV=dev).
            if not self.supabase_url:
                raise ValueError("AUTH_MODE=supabase требует SUPABASE_URL (для разработки без Supabase: AUTH_MODE=dev)")
            if self.code_pepper.startswith("dev-") or len(self.code_pepper) < 32:
                raise ValueError("AUTH_MODE=supabase требует длинный случайный CODE_PEPPER (иначе QR-коды карт можно подделать)")
        if self.receipt_extractor == "gemini" and not self.gemini_api_key:
            raise ValueError("RECEIPT_EXTRACTOR=gemini требует GEMINI_API_KEY (ключ из Google AI Studio)")
        if self.receipt_extractor == "openai" and not self.openai_api_key:
            raise ValueError("RECEIPT_EXTRACTOR=openai требует OPENAI_API_KEY")
        if self.auth_mode == "dev" and self.database_url.startswith("postgresql"):
            host = self.database_url.split("@")[-1].split("/")[0].split(":")[0]
            if host not in ("localhost", "127.0.0.1"):
                raise ValueError("AUTH_MODE=dev с удалённой базой запрещён: любой смог бы войти как dev:<имя>")
        import ipaddress

        if self.admin_allowed_ips and self.trusted_proxy_hops > 0 and not self.trusted_proxy_networks:
            # Иначе запрос в обход прокси с заголовком X-Forwarded-For: <разрешённый IP> прошёл бы список
            raise ValueError("ADMIN_ALLOWED_IPS за прокси требует TRUSTED_PROXY_NETWORKS (подсети прокси/CDN)")
        for n in self.admin_allowed_ips + self.trusted_proxy_networks:
            ipaddress.ip_network(n, strict=False)  # опечатка в адресе — ошибка при старте, а не «пускаем всех»
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
