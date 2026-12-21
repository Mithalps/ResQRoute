"""Async database layer (SQLAlchemy 2 + asyncpg). Replaces the former psycopg pool and SQL runner;
schema changes are Alembic migrations in `migrations/`."""

import asyncio
from collections.abc import AsyncIterator
from datetime import datetime

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from .config import Settings

DB_CHECK_TIMEOUT_SEC = 3.0


def create_engine(settings: Settings) -> AsyncEngine:
    """Lazy: no connection is opened until first use, so the app starts even when the database is down."""
    return create_async_engine(
        settings.database_url,
        echo=settings.db_echo,
        pool_size=settings.db_pool_size,
        max_overflow=5,
        pool_pre_ping=True,
        connect_args={"timeout": settings.db_connect_timeout_sec},
    )


def create_sessionmaker(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False)


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """One session per request. Callers open explicit transactions with `async with session.begin()`."""
    async with request.app.state.sessionmaker() as session:
        yield session


async def check_database(engine: AsyncEngine) -> str:
    """Returns the PostgreSQL server version string, or raises if the database cannot be reached."""

    async def _probe() -> str:
        async with engine.connect() as conn:
            return (await conn.execute(text("SHOW server_version"))).scalar_one()

    return await asyncio.wait_for(_probe(), timeout=DB_CHECK_TIMEOUT_SEC)


async def db_now(session: AsyncSession) -> datetime:
    """Authoritative server wall-clock time. Client timestamps are never used."""
    return (await session.execute(text("SELECT clock_timestamp()"))).scalar_one()


def to_ms(value: datetime | None) -> int | None:
    return None if value is None else int(value.timestamp() * 1000)
