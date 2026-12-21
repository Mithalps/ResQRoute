import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from .config import Settings, load_settings
from .db import create_engine, create_sessionmaker
from .errors import DEFAULT_MESSAGES, ApiError, CommandRejected
from .middleware import BodySizeLimitMiddleware
from .routers import health

log = logging.getLogger("resqroute.api")

_HTTP_STATUS_CODE = {400: "invalid_command", 401: "unauthorized", 403: "forbidden", 404: "not_found", 429: "rate_limited"}


def error_response(status: int, code: str, message: str | None = None) -> JSONResponse:
    """Every error leaves the API as `{code, message}` (ApiError in lib/dispatch/contracts.ts)."""
    return JSONResponse(
        {"code": code, "message": message or DEFAULT_MESSAGES[code]}, status_code=status, headers={"Cache-Control": "no-store"}
    )


def create_app(settings: Settings | None = None) -> FastAPI:
    """Run with: uvicorn app.main:create_app --factory"""
    settings = settings or load_settings()
    engine = create_engine(settings)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        yield
        await engine.dispose()

    app = FastAPI(title="ResQRoute backend", version="0.1.0", lifespan=lifespan)
    app.state.settings = settings
    app.state.engine = engine
    app.state.sessionmaker = create_sessionmaker(engine)
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_body_bytes)

    @app.exception_handler(ApiError)
    async def api_error_handler(_: Request, exc: ApiError) -> JSONResponse:
        return error_response(exc.status, exc.code, exc.message)

    @app.exception_handler(CommandRejected)
    async def command_rejected_handler(_: Request, exc: CommandRejected) -> JSONResponse:
        # The rejected-command audit row is written by the command layer, not here.
        return error_response(exc.status, exc.code, exc.message)

    @app.exception_handler(RequestValidationError)
    async def validation_handler(_: Request, __: RequestValidationError) -> JSONResponse:
        # Deliberately generic: never echo submitted values (they may contain passwords or a reportKey).
        return error_response(400, "invalid_command")

    @app.exception_handler(StarletteHTTPException)
    async def http_exception_handler(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = _HTTP_STATUS_CODE.get(exc.status_code, "invalid_command" if exc.status_code < 500 else "backend_unavailable")
        return error_response(exc.status_code, code)  # exc.detail is not forwarded

    @app.exception_handler(Exception)
    async def unexpected_error_handler(_: Request, exc: Exception) -> JSONResponse:
        log.error("unhandled exception", exc_info=(type(exc), exc, exc.__traceback__))
        return error_response(500, "backend_unavailable")

    app.include_router(health.router)
    return app
