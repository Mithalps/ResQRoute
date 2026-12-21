"""Idempotent synthetic seed (T3).  Usage (from `backend/`, after `alembic upgrade head`):

    $env:DATABASE_URL = "postgresql://resq:resq@127.0.0.1:5432/resqroute"
    $env:SEED_USER_PASSWORD = "<a password of at least 12 characters>"
    uv run python -m app.seed

Seeds reference data only: the settings row, hospitals, ambulances and users. Every insert is
`ON CONFLICT DO NOTHING`, so re-running never duplicates a row and never overwrites an existing row. That includes
live hospital capacity/status, ambulance status/position, and any user's password hash, role or active flag.
The whole run is one transaction: either everything is seeded or nothing is. Passwords, hashes and the database URL
are never printed or logged.
"""

import asyncio
import os
import sys
from dataclasses import dataclass, field

from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine

from . import seed_data
from .config import database_url_from_env
from .models import Ambulance, Hospital, Settings, User
from .security import hash_password

MIN_PASSWORD_LENGTH = 12
PASSWORD_ENV = "SEED_USER_PASSWORD"


class SeedError(Exception):
    """A problem the operator can fix (bad data, missing password, schema not migrated). Never carries secrets."""


@dataclass
class SeedReport:
    inserted: dict[str, int] = field(default_factory=dict)
    existing: dict[str, int] = field(default_factory=dict)

    def record(self, table: str, total: int, inserted: int) -> None:
        self.inserted[table] = inserted
        self.existing[table] = total - inserted


def validate_seed_data() -> None:
    """Static consistency checks so a bad edit to seed_data.py fails before touching the database."""
    hospital_ids = [h["id"] for h in seed_data.HOSPITALS]
    if len(set(hospital_ids)) != len(hospital_ids):
        raise SeedError("Duplicate hospital id in seed data.")
    for h in seed_data.HOSPITALS:
        unknown = set(h["capabilities"]) - seed_data.KNOWN_CAPABILITIES
        if unknown:
            raise SeedError(f"Hospital {h['id']} has unknown capabilities: {sorted(unknown)}")
        if not (0 <= h["ed_available"] <= h["ed_total"] and 0 <= h["icu_available"] <= h["icu_total"]):
            raise SeedError(f"Hospital {h['id']} has inconsistent bed counts.")
    ambulance_ids = [a["id"] for a in seed_data.AMBULANCES]
    if len(set(ambulance_ids)) != len(ambulance_ids):
        raise SeedError("Duplicate ambulance id in seed data.")
    for a in seed_data.AMBULANCES:
        if a["level"] not in ("ALS", "BLS") or a["status"] not in seed_data.AMBULANCE_STATUSES:
            raise SeedError(f"Ambulance {a['id']} has an invalid level or status.")
    emails = [u["email"] for u in seed_data.USERS]
    if len(set(emails)) != len(emails) or len({u["id"] for u in seed_data.USERS}) != len(emails):
        raise SeedError("Duplicate user email or id in seed data.")
    for u in seed_data.USERS:
        if u["email"] != u["email"].lower() or not u["email"].endswith(".test"):
            raise SeedError(f"User {u['id']} must use a lower-case reserved .test e-mail address.")
        if (u["role"] == "hospital_staff") != (u["hospital_id"] is not None):
            raise SeedError(f"User {u['id']} has a role/hospital mismatch.")
        if u["hospital_id"] is not None and u["hospital_id"] not in hospital_ids:
            raise SeedError(f"User {u['id']} references an unknown hospital.")


def read_password(environ=os.environ) -> str | None:
    value = environ.get(PASSWORD_ENV, "")
    if not value:
        return None
    if len(value) < MIN_PASSWORD_LENGTH:
        raise SeedError(f"{PASSWORD_ENV} must be at least {MIN_PASSWORD_LENGTH} characters.")
    return value


async def _insert_missing(conn: AsyncConnection, model, rows: list[dict], key) -> int:
    result = await conn.execute(pg_insert(model).values(rows).on_conflict_do_nothing().returning(key))
    return len(result.all())


async def seed(conn: AsyncConnection, password: str | None) -> SeedReport:
    """Seeds inside the caller's transaction. `password` is only required when a seed user is missing."""
    validate_seed_data()
    report = SeedReport()

    emails = [u["email"] for u in seed_data.USERS]
    present = set((await conn.execute(select(User.email).where(User.email.in_(emails)))).scalars())
    missing = [u for u in seed_data.USERS if u["email"] not in present]
    if missing and password is None:
        raise SeedError(f"{PASSWORD_ENV} is required to create the seed users (at least {MIN_PASSWORD_LENGTH} characters).")

    # The settings row is created by migration 0001; ensured here without touching its value.
    await conn.execute(pg_insert(Settings).values(id=1, auto_fallback=True).on_conflict_do_nothing())

    hospitals = [{**h, "sort_order": i} for i, h in enumerate(seed_data.HOSPITALS, start=1)]
    report.record("hospitals", len(hospitals), await _insert_missing(conn, Hospital, hospitals, Hospital.id))

    ambulances = [{**a, "sort_order": i} for i, a in enumerate(seed_data.AMBULANCES, start=1)]
    report.record("ambulances", len(ambulances), await _insert_missing(conn, Ambulance, ambulances, Ambulance.id))

    users = [{**u, "password_hash": hash_password(password)} for u in missing]
    inserted_users = await _insert_missing(conn, User, users, User.id) if users else 0
    report.record("users", len(seed_data.USERS), inserted_users)
    return report


async def run(database_url: str, password: str | None) -> SeedReport:
    engine = create_async_engine(database_url)
    try:
        async with engine.begin() as conn:
            if (await conn.execute(text("SELECT to_regclass('public.hospitals')"))).scalar_one() is None:
                raise SeedError("Database schema not found. Run `uv run alembic upgrade head` first.")
            return await seed(conn, password)
    except DBAPIError as exc:
        # Deliberately no exception text: it can echo SQL parameters.
        raise SeedError(f"Database error while seeding ({type(exc.orig).__name__ if exc.orig else 'unknown'}); nothing was changed.") from None
    except (OSError, TimeoutError):
        raise SeedError("Could not connect to the database; nothing was changed.") from None
    finally:
        await engine.dispose()


def main() -> int:
    try:
        report = asyncio.run(run(database_url_from_env(), read_password()))
    except (SeedError, RuntimeError) as exc:
        print(f"Seed failed: {exc}", file=sys.stderr)
        return 1
    for table in ("hospitals", "ambulances", "users"):
        print(f"{table}: {report.inserted[table]} inserted, {report.existing[table]} already present (left unchanged)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
