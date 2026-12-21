import logging

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from ..db import check_database

router = APIRouter(prefix="/api/health", tags=["health"])
log = logging.getLogger("resqroute.health")
NO_STORE = {"Cache-Control": "no-store"}


@router.get("")
async def health() -> JSONResponse:
    """Liveness only. Never touches the database."""
    return JSONResponse({"status": "ok", "service": "resqroute-backend"}, headers=NO_STORE)


@router.get("/db")
async def health_db(request: Request) -> JSONResponse:
    """Readiness: 200 with the server version when PostgreSQL answers, 503 `backend_unavailable` otherwise."""
    try:
        version = await check_database(request.app.state.engine)
    except Exception:  # connection refused, timeout, auth failure, ...: never leak details to the client
        log.exception("database health check failed")
        return JSONResponse(
            {"code": "backend_unavailable", "message": "The database is unavailable."}, status_code=503, headers=NO_STORE
        )
    return JSONResponse({"status": "ok", "database": "postgresql", "serverVersion": version}, headers=NO_STORE)
