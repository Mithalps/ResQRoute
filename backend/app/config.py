import os
from dataclasses import dataclass


def to_async_url(url: str) -> str:
    """Accepts postgresql:// or postgres:// and returns the asyncpg SQLAlchemy URL. Only PostgreSQL is supported."""
    url = url.strip()
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+asyncpg://" + url[len(prefix):]
    if url.startswith("postgresql+asyncpg://"):
        return url
    raise RuntimeError("DATABASE_URL must be a PostgreSQL URL (postgresql://... or postgresql+asyncpg://...).")


def database_url_from_env() -> str:
    """Used by Alembic, which needs the database but not the JWT secret."""
    value = os.environ.get("DATABASE_URL", "").strip()
    if not value:
        raise RuntimeError("DATABASE_URL is required.")
    return to_async_url(value)


@dataclass(frozen=True)
class Settings:
    database_url: str
    jwt_secret: str
    jwt_ttl_seconds: int
    jwt_issuer: str = "resqroute"
    db_pool_size: int = 10
    db_connect_timeout_sec: float = 5.0
    db_echo: bool = False
    max_body_bytes: int = 32 * 1024


def load_settings() -> Settings:
    database_url = database_url_from_env()
    secret = os.environ.get("JWT_SECRET", "").strip()
    # Fail closed: never fall back to a default signing key.
    if len(secret) < 32:
        raise RuntimeError("JWT_SECRET must be set and at least 32 characters long.")
    ttl = int(os.environ.get("JWT_TTL_SECONDS", "28800"))
    return Settings(
        database_url=database_url,
        jwt_secret=secret,
        jwt_ttl_seconds=max(300, min(ttl, 43200)),
        db_pool_size=max(1, min(int(os.environ.get("DB_POOL_SIZE", "10")), 50)),
        db_connect_timeout_sec=float(os.environ.get("DB_CONNECT_TIMEOUT_SEC", "5")),
        db_echo=os.environ.get("DB_ECHO", "").lower() in ("1", "true", "yes"),
        max_body_bytes=max(1024, min(int(os.environ.get("MAX_BODY_BYTES", str(32 * 1024))), 1024 * 1024)),
    )
