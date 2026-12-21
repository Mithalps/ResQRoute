"""Needs a real PostgreSQL 16 (never SQLite). Run:  TEST_DATABASE_URL=postgresql://resq:resq@localhost:5432/resqroute_test pytest -m postgres
Use a throwaway database: the test downgrades to base and upgrades again."""
import os
import subprocess
import sys
from pathlib import Path

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import create_async_engine

from app.config import to_async_url
from app.main import create_app
from tests.conftest import make_settings

URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = [pytest.mark.postgres, pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL not set")]
BACKEND = Path(__file__).resolve().parent.parent
TABLES = {"hospitals", "ambulances", "users", "incidents", "offers", "audit_events", "settings"}


def alembic(*args: str) -> None:
    env = {**os.environ, "DATABASE_URL": URL}
    subprocess.run([sys.executable, "-m", "alembic", *args], cwd=BACKEND, env=env, check=True)


@pytest.fixture
async def engine():
    alembic("downgrade", "base")
    alembic("upgrade", "head")
    eng = create_async_engine(to_async_url(URL))
    yield eng
    await eng.dispose()


async def test_server_is_postgres_16_and_tables_exist(engine):
    async with engine.connect() as c:
        assert int((await c.execute(text("SHOW server_version_num"))).scalar_one()) // 10000 == 16
        names = {r[0] for r in await c.execute(text("SELECT tablename FROM pg_tables WHERE schemaname='public'"))}
        assert TABLES <= names
        assert (await c.execute(text("SELECT auto_fallback FROM settings WHERE id = 1"))).scalar_one() is True


async def test_downgrade_upgrade_roundtrip(engine):
    alembic("downgrade", "base")
    alembic("upgrade", "head")


async def test_constraints_enforced(engine):
    async with engine.connect() as c:
        with pytest.raises(IntegrityError):  # hospital staff must have a hospital
            await c.execute(text(
                "INSERT INTO users (email, password_hash, display_name, initials, role, role_label) "
                "VALUES ('a@x.test','h','A','A','hospital_staff','Nurse')"))
    async with engine.connect() as c:
        with pytest.raises(IntegrityError):  # emails stored lower-case
            await c.execute(text(
                "INSERT INTO users (email, password_hash, display_name, initials, role, role_label) "
                "VALUES ('A@X.test','h','A','A','dispatcher','D')"))


async def test_health_db_ok_against_postgres(engine):
    app = create_app(make_settings(to_async_url(URL)))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c:
        r = await c.get("/api/health/db")
    await app.state.engine.dispose()
    assert r.status_code == 200 and r.json()["serverVersion"].startswith("16")


async def test_0002_adds_index_and_downgrade_keeps_data(engine):
    async def index_definition():
        async with engine.connect() as c:
            return (await c.execute(text(
                "SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'offers_hospital_sent'"
            ))).scalar_one_or_none()

    async with engine.begin() as c:
        await c.execute(text(
            "INSERT INTO hospitals (id, sort_order, name, short_name, address, lat, lng, pos_x, pos_y, capabilities, "
            "status, ed_available, ed_total, icu_available, icu_total, trauma_bay_open, response_window_sec) "
            "VALUES ('t-h1', 1, 'Test Hospital', 'Test', 'Synthetic address', 0, 0, 0, 0, ARRAY['trauma'], "
            "'open', 1, 2, 1, 2, true, 60)"
        ))
    assert "sent_at DESC" in await index_definition()

    alembic("downgrade", "0001")
    assert await index_definition() is None
    async with engine.connect() as c:
        assert (await c.execute(text("SELECT count(*) FROM hospitals WHERE id = 't-h1'"))).scalar_one() == 1
        assert (await c.execute(text("SELECT version_num FROM alembic_version"))).scalar_one() == "0001"

    alembic("upgrade", "head")
    assert "sent_at DESC" in await index_definition()
    async with engine.connect() as c:
        assert (await c.execute(text("SELECT version_num FROM alembic_version"))).scalar_one() == "0003"
        assert (await c.execute(text("SELECT count(*) FROM hospitals WHERE id = 't-h1'"))).scalar_one() == 1
