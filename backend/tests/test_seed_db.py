"""Needs a real PostgreSQL 16 (TEST_DATABASE_URL, throwaway database: each test downgrades to base and re-migrates)."""
import os
import subprocess
import sys
from pathlib import Path

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app import seed, seed_data
from app.config import to_async_url
from app.security import load_user, verify_password
from tests.test_db_integration import alembic

URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = [pytest.mark.postgres, pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL not set")]
BACKEND = Path(__file__).resolve().parent.parent
PASSWORD = "synthetic-test-password-1"


@pytest.fixture
async def engine():
    alembic("downgrade", "base")
    alembic("upgrade", "head")
    eng = create_async_engine(to_async_url(URL))
    yield eng
    await eng.dispose()


async def count(engine, table):
    async with engine.connect() as c:
        return (await c.execute(text(f"SELECT count(*) FROM {table}"))).scalar_one()


async def run_seed(password=PASSWORD):
    return await seed.run(to_async_url(URL), password)


async def test_seeds_expected_records(engine):
    report = await run_seed()
    assert report.inserted == {"hospitals": 6, "ambulances": 7, "users": 8}
    assert report.existing == {"hospitals": 0, "ambulances": 0, "users": 0}
    assert [await count(engine, t) for t in ("hospitals", "ambulances", "users")] == [6, 7, 8]
    # Operational records are not seeded.
    assert [await count(engine, t) for t in ("incidents", "offers", "audit_events")] == [0, 0, 0]
    async with engine.connect() as c:
        assert (await c.execute(text("SELECT auto_fallback FROM settings WHERE id = 1"))).scalar_one() is True
        idle = (await c.execute(text("SELECT count(*) FROM ambulances WHERE incident_id IS NOT NULL"))).scalar_one()
        assert idle == 0


async def test_relationships_roles_and_credentials(engine):
    await run_seed()
    async with engine.connect() as c:
        orphan = (await c.execute(text(
            "SELECT count(*) FROM users u LEFT JOIN hospitals h ON h.id = u.hospital_id "
            "WHERE u.role = 'hospital_staff' AND h.id IS NULL"))).scalar_one()
        assert orphan == 0
        per_hospital = (await c.execute(text(
            "SELECT count(DISTINCT hospital_id) FROM users WHERE role = 'hospital_staff'"))).scalar_one()
        assert per_hospital == 6
        roles = dict((await c.execute(text("SELECT email, role FROM users"))).all())
        assert roles["d.okafor@resqroute.test"] == "dispatcher" and roles["s.lindqvist@resqroute.test"] == "supervisor"
        hashes = dict((await c.execute(text("SELECT email, password_hash FROM users"))).all())
        ids = dict((await c.execute(text("SELECT email, CAST(id AS text) FROM users"))).all())
    assert all(PASSWORD not in h and verify_password(h, PASSWORD) for h in hashes.values())
    assert len(set(hashes.values())) == len(hashes)  # per-user salts
    assert ids == {u["email"]: u["id"] for u in seed_data.USERS}
    async with engine.connect() as c:
        from sqlalchemy.ext.asyncio import AsyncSession
        async with AsyncSession(c) as session:
            nurse = await load_user(session, ids["a.rahman@stmary.resqroute.test"])
            boss = await load_user(session, ids["d.okafor@resqroute.test"])
    assert nurse and nurse.role == "hospital_staff" and nurse.hospital_id == "hsp-stmary" and not nurse.is_dispatcher
    assert boss and boss.is_dispatcher and boss.hospital_id is None


async def test_repeat_execution_adds_nothing(engine):
    await run_seed()
    async with engine.connect() as c:
        before = (await c.execute(text("SELECT CAST(id AS text), password_hash FROM users ORDER BY email"))).all()
    again = await run_seed()
    assert again.inserted == {"hospitals": 0, "ambulances": 0, "users": 0}
    assert again.existing == {"hospitals": 6, "ambulances": 7, "users": 8}
    assert [await count(engine, t) for t in ("hospitals", "ambulances", "users")] == [6, 7, 8]
    async with engine.connect() as c:
        assert (await c.execute(text("SELECT CAST(id AS text), password_hash FROM users ORDER BY email"))).all() == before
    await run_seed(password=None)  # nothing missing, so no password is needed


async def test_existing_records_are_never_overwritten(engine):
    await run_seed()
    async with engine.begin() as c:
        await c.execute(text("UPDATE hospitals SET status = 'diversion', ed_available = 0, name = 'Edited' WHERE id = 'hsp-riverside'"))
        await c.execute(text("UPDATE ambulances SET status = 'transporting', incident_id = 'INC-1', pos_x = 1 WHERE id = 'amb-22'"))
        await c.execute(text("UPDATE users SET password_hash = 'changed-hash', active = false, role_label = 'Edited' WHERE email = 'd.okafor@resqroute.test'"))
        await c.execute(text("UPDATE settings SET auto_fallback = false WHERE id = 1"))
    await run_seed("a-different-password-9")
    async with engine.connect() as c:
        assert (await c.execute(text("SELECT status, ed_available, name FROM hospitals WHERE id = 'hsp-riverside'"))).one() == ("diversion", 0, "Edited")
        assert (await c.execute(text("SELECT status, incident_id, pos_x FROM ambulances WHERE id = 'amb-22'"))).one() == ("transporting", "INC-1", 1)
        assert (await c.execute(text("SELECT password_hash, active, role_label FROM users WHERE email = 'd.okafor@resqroute.test'"))).one() == ("changed-hash", False, "Edited")
        assert (await c.execute(text("SELECT auto_fallback FROM settings WHERE id = 1"))).scalar_one() is False


async def test_restores_only_missing_rows(engine):
    await run_seed()
    async with engine.begin() as c:
        await c.execute(text("DELETE FROM users WHERE email = 's.lindqvist@resqroute.test'"))
    report = await run_seed()
    assert report.inserted == {"hospitals": 0, "ambulances": 0, "users": 1}
    assert await count(engine, "users") == 8


async def test_existing_email_with_other_id_is_left_alone(engine):
    async with engine.begin() as c:
        await c.execute(text(
            "INSERT INTO users (email, password_hash, display_name, initials, role, role_label) "
            "VALUES ('d.okafor@resqroute.test', 'pre-existing', 'Someone Else', 'SE', 'supervisor', 'Existing')"))
    report = await run_seed()
    assert report.inserted["users"] == 7 and await count(engine, "users") == 8
    async with engine.connect() as c:
        assert (await c.execute(text("SELECT password_hash, role FROM users WHERE email = 'd.okafor@resqroute.test'"))).one() == ("pre-existing", "supervisor")


async def test_missing_password_fails_without_writing(engine):
    with pytest.raises(seed.SeedError, match="SEED_USER_PASSWORD is required"):
        await run_seed(password=None)
    assert [await count(engine, t) for t in ("hospitals", "ambulances", "users")] == [0, 0, 0]


async def test_failure_midway_rolls_everything_back(engine, monkeypatch):
    def boom(_password):
        raise RuntimeError("hashing failed")
    monkeypatch.setattr(seed, "hash_password", boom)
    with pytest.raises(RuntimeError):
        await run_seed()
    assert [await count(engine, t) for t in ("hospitals", "ambulances", "users")] == [0, 0, 0]


async def test_unmigrated_database_gives_clear_error(engine):
    alembic("downgrade", "base")
    with pytest.raises(seed.SeedError, match="alembic upgrade head"):
        await run_seed()


async def test_unreachable_database_gives_clear_error():
    with pytest.raises(seed.SeedError, match="Could not connect"):
        await seed.run("postgresql+asyncpg://resq:secret-pw@127.0.0.1:1/resqroute", PASSWORD)


async def test_cli_runs_twice_and_never_prints_secrets(engine):
    env = {**os.environ, "DATABASE_URL": URL, "SEED_USER_PASSWORD": PASSWORD}
    first = subprocess.run([sys.executable, "-m", "app.seed"], cwd=BACKEND, env=env, capture_output=True, text=True)
    second = subprocess.run([sys.executable, "-m", "app.seed"], cwd=BACKEND, env=env, capture_output=True, text=True)
    assert first.returncode == 0 and "users: 8 inserted" in first.stdout
    assert second.returncode == 0 and "users: 0 inserted, 8 already present" in second.stdout
    combined = first.stdout + first.stderr + second.stdout + second.stderr
    assert PASSWORD not in combined and "$argon2" not in combined and "resq:resq" not in combined
    bad = subprocess.run([sys.executable, "-m", "app.seed"], cwd=BACKEND, env={**env, "SEED_USER_PASSWORD": "short"}, capture_output=True, text=True)
    assert bad.returncode == 1 and "at least 12" in bad.stderr and "short" not in bad.stderr.replace("at least", "")
