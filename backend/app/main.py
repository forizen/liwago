"""Точка входа: uv run uvicorn app.main:app --reload"""

import asyncio
from contextlib import asynccontextmanager, suppress
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles

from app import db
from app.auth import AdminGateMiddleware
from app.config import get_settings
from app.errors import install
from app.limits import LimitsMiddleware
from app.logging_setup import setup_logging
from app.models import Base
from app.routers import (
    admin,
    admin_content,
    business,
    business_moderation,
    cards,
    catalog,
    checkins,
    comments,
    me,
    moderation,
    notifications,
    receipts,
    rewards,
    routes,
    social,
)
from app.rules import get_rules
from app.services import maintenance


@asynccontextmanager
async def lifespan(app: FastAPI):
    s = get_settings()
    engine = db.configure()
    if s.env != "prod" and s.database_url.startswith("sqlite"):
        # Локально таблицы создаются сами. В Supabase схему накатывают из db/schema.sql.
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    cleanup = asyncio.create_task(maintenance.run_forever())  # фото чеков старше N дней
    yield
    cleanup.cancel()
    with suppress(asyncio.CancelledError):
        await cleanup
    await engine.dispose()


def create_app() -> FastAPI:
    s = get_settings()
    setup_logging("" if s.env == "test" else s.log_dir, s.log_retention_days)
    get_rules()  # битый rules.toml — сервер не стартует
    app = FastAPI(
        title="LiwaGo API",
        version="1.1.0",
        lifespan=lifespan,
        docs_url="/docs" if s.public_docs else None,
        redoc_url=None,
        openapi_url="/openapi.json" if s.public_docs else None,
        redirect_slashes=False,  # /admin/x/ → 307 выдавал бы существование адреса
    )
    # Порядок важен: добавленный позже — снаружи. Лимиты внутри CORS, чтобы ответы 429/413
    # тоже несли CORS-заголовки и фронт мог прочитать ошибку.
    app.add_middleware(AdminGateMiddleware)  # внутри лимитов: перебор адресов админки тоже ограничен по частоте
    app.add_middleware(LimitsMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.cors_origins,  # явный список, без "*" — токен в заголовке Authorization
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
        expose_headers=["X-Request-ID", "Retry-After"],
    )
    app.add_middleware(GZipMiddleware, minimum_size=2000)  # список мест сжимается в ~5–10 раз
    install(app)
    for r in (catalog.router, routes.router, me.router, notifications.router, checkins.router, receipts.router,
              moderation.router, admin.router, admin_content.router,
              rewards.router, cards.router, business.router, business_moderation.router, social.router, comments.router):
        app.include_router(r, prefix="/api/v1")
    # Фото мест лежат на нашем сервере. Наружу смотрит ТОЛЬКО media/public — чеки и фото чекинов
    # остаются закрытыми (их отдают /mod/... эндпоинты с проверкой роли).
    public = Path(s.media_dir) / "public"
    public.mkdir(parents=True, exist_ok=True)
    app.mount("/media", StaticFiles(directory=public), name="media")
    if s.admin_panel and PANEL_DIR.is_dir():
        app.add_api_route("/panel", lambda: RedirectResponse("/panel/"), include_in_schema=False)
        app.mount("/panel", PanelFiles(directory=PANEL_DIR, html=True), name="panel")
    return app


PANEL_DIR = Path(__file__).resolve().parent.parent / "admin_panel"
PANEL_HEADERS = {
    # Скрипты и стили — только свои файлы; встраивать страницу в чужой iframe нельзя (кликджекинг на «Забанить»).
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data: https:; "
                               "connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    # no-store, не no-cache: Cloudflare иначе подставляет браузеру max-age=14400 и админка 4 часа живёт старой версией.
    "Cache-Control": "no-store",
}


class PanelFiles(StaticFiles):
    """Веб-админка: обычная статика с жёсткими заголовками безопасности. Сама по себе ничего не открывает —
    все данные идут через /api/v1/admin и /api/v1/mod с той же проверкой роли, MFA и IP."""

    async def get_response(self, path, scope):
        resp = await super().get_response(path, scope)
        resp.headers.update(PANEL_HEADERS)
        return resp


app = create_app()
