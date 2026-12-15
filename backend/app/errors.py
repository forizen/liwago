"""Единый формат ошибок: {"error": {"code", "message", "details", "request_id"}}."""

import logging
import uuid
from typing import Any

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("app")

_HTTP_CODES = {
    400: "BAD_REQUEST",
    401: "UNAUTHENTICATED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "METHOD_NOT_ALLOWED",
    409: "CONFLICT",
    408: "REQUEST_TIMEOUT",
    413: "PAYLOAD_TOO_LARGE",
    429: "RATE_LIMITED",
}


_PRIVATE = ("/api/v1/admin", "/api/v1/mod", "/api/v1/me", "/api/v1/business")


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str = "", details: dict[str, Any] | None = None):
        super().__init__(code)
        self.status = status
        self.code = code
        self.message = message or code
        self.details = details or {}


def _body(request: Request, code: str, message: str, details: Any = None) -> dict:
    return {
        "error": {
            "code": code,
            "message": message,
            "details": details or {},
            "request_id": getattr(request.state, "request_id", None),
        }
    }


def install(app: FastAPI) -> None:
    @app.middleware("http")
    async def request_id_mw(request: Request, call_next):
        request.state.request_id = uuid.uuid4().hex[:12]
        response = await call_next(request)
        response.headers["X-Request-ID"] = request.state.request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        if request.url.path.startswith(_PRIVATE) and "cache-control" not in response.headers:
            # Личные и админские ответы не должны оседать в кэше браузера/прокси
            response.headers["Cache-Control"] = "private, no-store"
        return response

    @app.exception_handler(ApiError)
    async def _api_error(request: Request, exc: ApiError):
        return JSONResponse(_body(request, exc.code, exc.message, exc.details), status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError):
        errors = [{k: v for k, v in e.items() if k != "ctx" and k != "input"} for e in exc.errors()]
        return JSONResponse(
            _body(request, "VALIDATION_ERROR", "Invalid request", {"errors": jsonable_encoder(errors)}),
            status_code=422,
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, exc: StarletteHTTPException):
        code = _HTTP_CODES.get(exc.status_code, "ERROR")
        return JSONResponse(_body(request, code, str(exc.detail)), status_code=exc.status_code)

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception):
        log.exception("Unhandled error, request_id=%s", getattr(request.state, "request_id", None))
        return JSONResponse(_body(request, "INTERNAL", "Internal server error"), status_code=500)
