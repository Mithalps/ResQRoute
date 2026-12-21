import pytest

from app.config import database_url_from_env, load_settings, to_async_url


def test_url_normalisation():
    assert to_async_url("postgresql://u:p@h/db") == "postgresql+asyncpg://u:p@h/db"
    assert to_async_url("postgres://u:p@h/db") == "postgresql+asyncpg://u:p@h/db"
    assert to_async_url("postgresql+asyncpg://u:p@h/db") == "postgresql+asyncpg://u:p@h/db"


def test_rejects_non_postgres_url():
    with pytest.raises(RuntimeError):
        to_async_url("sqlite+aiosqlite:///x.db")


def test_requires_database_url(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with pytest.raises(RuntimeError):
        database_url_from_env()


def test_jwt_secret_fails_closed(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@h/db")
    monkeypatch.setenv("JWT_SECRET", "too-short")
    with pytest.raises(RuntimeError):
        load_settings()
    monkeypatch.setenv("JWT_SECRET", "x" * 32)
    assert load_settings().database_url.startswith("postgresql+asyncpg://")
