"""Needs a real PostgreSQL 16 (TEST_DATABASE_URL, throwaway database: each test downgrades to base and re-migrates).
Synthetic data only. Covers migration 0003: upgrade, downgrade, re-upgrade, legacy backfill, append-only triggers, constraints."""
import json
import os

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import create_async_engine

from app.config import to_async_url
from tests.test_db_integration import alembic

URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = [pytest.mark.postgres, pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL not set")]

HOSPITAL = "t-h1"
INCIDENT = "t-inc1"


@pytest.fixture
async def engine():
    alembic("downgrade", "base")
    alembic("upgrade", "head")
    eng = create_async_engine(to_async_url(URL))
    yield eng
    await eng.dispose()


async def insert_hospital(c, hospital_id=HOSPITAL):
    await c.execute(text(
        "INSERT INTO hospitals (id, sort_order, name, short_name, address, lat, lng, pos_x, pos_y, capabilities, "
        "status, ed_available, ed_total, icu_available, icu_total, trauma_bay_open, response_window_sec) "
        "VALUES (:id, 1, 'Test Hospital', 'Test', 'Synthetic address', 0, 0, 0, 0, ARRAY['trauma'], "
        "'open', 1, 2, 1, 2, true, 60)"), {"id": hospital_id})


async def insert_incident(c, incident_id=INCIDENT, notes_column=True, citizen_notes=None):
    columns = ("id, title, severity, status, reported_at, source, reporter_name, address, lat, lng, pos_x, pos_y, "
               "patients, injuries, details, verification_status, verification_method, verification_notes, "
               "required_capabilities")
    values = ("(:id, 'Synthetic incident', 'serious', 'reported', now(), 'citizen', 'Synthetic Reporter', "
              "'Synthetic address', 0, 0, 0, 0, 1, '[]'::jsonb, 'Synthetic details', 'unverified', 'none', '', "
              "ARRAY['trauma'])")
    params = {"id": incident_id}
    if notes_column:
        columns += ", citizen_notes"
        values = values[:-1] + ", :notes)"
        params["notes"] = citizen_notes
    await c.execute(text(f"INSERT INTO incidents ({columns}) VALUES {values}"), params)


async def insert_audit(c, **overrides):
    row = {
        "incident_id": INCIDENT, "hospital_id": None, "actor": "system", "actor_name": "System",
        "action": "Synthetic event", "tone": "info", "outcome": "applied", "action_code": "incident.reported",
        "entity_type": "incident", "entity_id": INCIDENT, "metadata": "{}",
    }
    row.update(overrides)
    await c.execute(text(
        "INSERT INTO audit_events (incident_id, hospital_id, at, actor, actor_name, action, tone, outcome, "
        "action_code, entity_type, entity_id, metadata) "
        "VALUES (:incident_id, :hospital_id, now(), :actor, :actor_name, :action, :tone, :outcome, "
        ":action_code, :entity_type, :entity_id, CAST(:metadata AS jsonb))"), row)


@pytest.fixture
async def seeded(engine):
    async with engine.begin() as c:
        await insert_hospital(c)
        await insert_incident(c)
    return engine


async def audit_count(engine):
    async with engine.connect() as c:
        return (await c.execute(text("SELECT count(*) FROM audit_events"))).scalar_one()


async def version(engine):
    async with engine.connect() as c:
        return (await c.execute(text("SELECT version_num FROM alembic_version"))).scalar_one()


async def columns_of(engine, table):
    async with engine.connect() as c:
        return {r[0] for r in await c.execute(text(
            "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=:t"),
            {"t": table})}


async def trigger_names(engine):
    async with engine.connect() as c:
        return {r[0] for r in await c.execute(text(
            "SELECT tgname FROM pg_trigger WHERE tgrelid = 'audit_events'::regclass AND NOT tgisinternal"))}


async def function_exists(engine):
    async with engine.connect() as c:
        return (await c.execute(text(
            "SELECT count(*) FROM pg_proc WHERE proname = 'audit_events_block_mutation'"))).scalar_one() == 1


# --- upgrade / downgrade / re-upgrade ---------------------------------------------------------------------------

async def test_upgrade_reaches_0003_with_columns_and_triggers(engine):
    assert await version(engine) == "0003"
    assert "citizen_notes" in await columns_of(engine, "incidents")
    assert {"action_code", "entity_type", "entity_id", "metadata"} <= await columns_of(engine, "audit_events")
    assert await trigger_names(engine) == {"audit_events_block_update_delete", "audit_events_block_truncate"}
    assert await function_exists(engine)


async def test_downgrade_to_0002_removes_triggers_function_and_columns_then_reupgrades(engine):
    alembic("downgrade", "0002")
    assert await version(engine) == "0002"
    assert await trigger_names(engine) == set()
    assert not await function_exists(engine)
    assert "citizen_notes" not in await columns_of(engine, "incidents")
    assert not ({"action_code", "entity_type", "entity_id", "metadata"} & await columns_of(engine, "audit_events"))
    async with engine.connect() as c:  # 0002's own index survives a downgrade to 0002
        assert (await c.execute(text("SELECT count(*) FROM pg_indexes WHERE indexname = 'offers_hospital_sent'"))).scalar_one() == 1
    alembic("upgrade", "head")
    assert await version(engine) == "0003"
    assert await trigger_names(engine) == {"audit_events_block_update_delete", "audit_events_block_truncate"}


async def test_downgrade_with_rows_present_keeps_rows_and_lifts_protection(seeded):
    async with seeded.begin() as c:
        await insert_audit(c)
    alembic("downgrade", "0002")
    assert await audit_count(seeded) == 1
    async with seeded.begin() as c:  # protection is gone at 0002 (that schema never had it)
        await c.execute(text("UPDATE audit_events SET detail = 'edited at 0002'"))
        await c.execute(text("UPDATE incidents SET title = 'edited at 0002'"))
    alembic("upgrade", "head")  # re-upgrade backfills the surviving row as legacy
    async with seeded.connect() as c:
        row = (await c.execute(text("SELECT action_code, entity_type, entity_id FROM audit_events"))).one()
    assert tuple(row) == ("legacy.unclassified", "incident", INCIDENT)


async def test_downgrade_to_base_works_with_audit_rows_and_triggers_present(seeded):
    async with seeded.begin() as c:
        await insert_audit(c)
    alembic("downgrade", "base")  # DROP TABLE is not blocked by the row/statement triggers
    alembic("upgrade", "head")
    assert await version(seeded) == "0003"
    assert await audit_count(seeded) == 0


# --- legacy backfill --------------------------------------------------------------------------------------------

async def test_legacy_rows_are_backfilled_before_triggers_are_installed(engine):
    alembic("downgrade", "0002")
    legacy = ("INSERT INTO audit_events (incident_id, hospital_id, at, actor, actor_name, action, tone, outcome) "
              "VALUES (:i, :h, now(), 'system', 'System', 'Legacy event', 'info', 'applied')")
    async with engine.begin() as c:
        await insert_hospital(c, "t-h1")
        await insert_hospital(c, "t-h2")
        await insert_incident(c, "t-inc1", notes_column=False)
        await c.execute(text(legacy), {"i": "t-inc1", "h": None})        # incident only
        await c.execute(text(legacy), {"i": "t-inc1", "h": "t-h1"})      # incident wins over hospital
        await c.execute(text(legacy), {"i": None, "h": "t-h2"})          # hospital only
        await c.execute(text(legacy), {"i": None, "h": None})            # neither: settings
    alembic("upgrade", "head")
    async with engine.connect() as c:
        rows = (await c.execute(text(
            "SELECT incident_id, hospital_id, action_code, entity_type, entity_id, metadata FROM audit_events ORDER BY id"
        ))).all()
    assert [tuple(r) for r in rows] == [
        ("t-inc1", None, "legacy.unclassified", "incident", "t-inc1", {}),
        ("t-inc1", "t-h1", "legacy.unclassified", "incident", "t-inc1", {}),
        (None, "t-h2", "legacy.unclassified", "hospital", "t-h2", {}),
        (None, None, "legacy.unclassified", "settings", "1", {}),
    ]
    # Backfilled rows are protected the moment the migration finishes.
    with pytest.raises(DBAPIError, match="append-only"):
        async with engine.begin() as c:
            await c.execute(text("UPDATE audit_events SET detail = 'tampered' WHERE id = (SELECT min(id) FROM audit_events)"))


# --- append-only behaviour --------------------------------------------------------------------------------------

async def test_insert_is_allowed(seeded):
    async with seeded.begin() as c:
        await insert_audit(c)
        await insert_audit(c, incident_id=None, hospital_id=HOSPITAL, action_code="hospital.capacity_changed",
                           entity_type="hospital", entity_id=HOSPITAL, metadata='{"field": "ed_available", "to": 3}')
        await insert_audit(c, incident_id=None, action_code="settings.auto_fallback_changed",
                           entity_type="settings", entity_id="1")
        await insert_audit(c, action_code="offer.sent", entity_type="offer", entity_id="off-1")
        await insert_audit(c, action_code="ambulance.assigned", entity_type="ambulance", entity_id="amb-09")
    assert await audit_count(seeded) == 5


async def test_update_is_blocked_and_row_unchanged(seeded):
    async with seeded.begin() as c:
        await insert_audit(c)
    with pytest.raises(IntegrityError, match="append-only"):
        async with seeded.begin() as c:
            await c.execute(text("UPDATE audit_events SET action_code = 'incident.changed'"))
    async with seeded.connect() as c:
        assert (await c.execute(text("SELECT action_code FROM audit_events"))).scalar_one() == "incident.reported"


async def test_delete_is_blocked_and_row_remains(seeded):
    async with seeded.begin() as c:
        await insert_audit(c)
    with pytest.raises(IntegrityError, match="append-only"):
        async with seeded.begin() as c:
            await c.execute(text("DELETE FROM audit_events"))
    assert await audit_count(seeded) == 1


async def test_truncate_is_blocked_and_row_remains(seeded):
    async with seeded.begin() as c:
        await insert_audit(c)
    with pytest.raises(IntegrityError, match="append-only"):
        async with seeded.begin() as c:
            await c.execute(text("TRUNCATE audit_events"))
    assert await audit_count(seeded) == 1


async def test_truncate_of_incidents_cascade_cannot_wipe_audit_history(seeded):
    async with seeded.begin() as c:
        await insert_audit(c)
    with pytest.raises(IntegrityError, match="append-only"):
        async with seeded.begin() as c:
            await c.execute(text("TRUNCATE incidents CASCADE"))
    assert await audit_count(seeded) == 1


async def test_the_block_uses_restrict_violation_sqlstate(seeded):
    async with seeded.begin() as c:
        await insert_audit(c)
    with pytest.raises(DBAPIError) as err:
        async with seeded.begin() as c:
            await c.execute(text("DELETE FROM audit_events"))
    assert getattr(err.value.orig, "sqlstate", None) == "23001"


# --- audit_events constraints -----------------------------------------------------------------------------------

@pytest.mark.parametrize("code", ["offer.sent", "a", "incident.destination_confirmed", "x1.y2_z3", "a" * 64])
async def test_valid_action_codes_accepted(seeded, code):
    async with seeded.begin() as c:
        await insert_audit(c, action_code=code)


@pytest.mark.parametrize("code", [
    "", "Offer.sent", "1offer", "offer.", ".offer", "offer..sent", "offer-sent", "offer sent", "_offer",
    "offer.Sent", "offer.1x", "offer\n", "a" * 65, "a." + "b" * 63,
])
async def test_invalid_action_codes_rejected(seeded, code):
    with pytest.raises(IntegrityError, match="audit_events_action_code_format"):
        async with seeded.begin() as c:
            await insert_audit(c, action_code=code)


async def test_action_code_cannot_be_null(seeded):
    with pytest.raises(IntegrityError, match="action_code"):
        async with seeded.begin() as c:
            await insert_audit(c, action_code=None)


@pytest.mark.parametrize("entity_type", ["patient", "user", "Incident", "", "incidents"])
async def test_invalid_entity_types_rejected(seeded, entity_type):
    with pytest.raises(IntegrityError, match="audit_events_entity_type_allowed"):
        async with seeded.begin() as c:
            await insert_audit(c, entity_type=entity_type)


@pytest.mark.parametrize("entity_id", ["", "has space", "a/b", "a'b", "a" * 65, "x;y", "é"])
async def test_invalid_entity_ids_rejected(seeded, entity_id):
    with pytest.raises(IntegrityError, match="audit_events_entity_id_format"):
        async with seeded.begin() as c:
            await insert_audit(c, entity_type="offer", entity_id=entity_id)


async def test_entity_id_boundary_64_allowed(seeded):
    async with seeded.begin() as c:
        await insert_audit(c, entity_type="offer", entity_id="a" * 64)


async def test_incident_entity_must_match_incident_id(seeded):
    async with seeded.begin() as c:
        await insert_incident(c, "t-inc2")
    with pytest.raises(IntegrityError, match="audit_events_incident_entity_matches"):
        async with seeded.begin() as c:
            await insert_audit(c, incident_id=INCIDENT, entity_type="incident", entity_id="t-inc2")


async def test_incident_entity_requires_an_incident_id(seeded):
    with pytest.raises(IntegrityError, match="audit_events_incident_entity_matches"):
        async with seeded.begin() as c:
            await insert_audit(c, incident_id=None, entity_type="incident", entity_id=INCIDENT)


async def test_hospital_entity_must_match_hospital_id(seeded):
    async with seeded.begin() as c:
        await insert_hospital(c, "t-h2")
    with pytest.raises(IntegrityError, match="audit_events_hospital_entity_matches"):
        async with seeded.begin() as c:
            await insert_audit(c, incident_id=None, hospital_id=HOSPITAL, entity_type="hospital", entity_id="t-h2")


async def test_hospital_entity_requires_a_hospital_id(seeded):
    with pytest.raises(IntegrityError, match="audit_events_hospital_entity_matches"):
        async with seeded.begin() as c:
            await insert_audit(c, incident_id=None, hospital_id=None, entity_type="hospital", entity_id=HOSPITAL)


@pytest.mark.parametrize("payload", ["[]", "[1]", '"text"', "1", "true", "null"])
async def test_non_object_metadata_rejected(seeded, payload):
    with pytest.raises(IntegrityError, match="audit_events_metadata_object"):
        async with seeded.begin() as c:
            await insert_audit(c, metadata=payload)


def _object_of_serialized_size(size: int, filler: str = "x") -> str:
    """JSON whose jsonb text form ({"k": "..."}) is exactly `size` bytes; `filler` must be 1 byte."""
    return json.dumps({"k": filler * (size - len('{"k": ""}'))})


async def test_metadata_boundary_2048_bytes_allowed_and_2049_rejected(seeded):
    async with seeded.begin() as c:
        await insert_audit(c, metadata=_object_of_serialized_size(2048))
        stored = (await c.execute(text("SELECT max(octet_length(metadata::text)) FROM audit_events"))).scalar_one()
    assert stored == 2048
    with pytest.raises(IntegrityError, match="audit_events_metadata_size"):
        async with seeded.begin() as c:
            await insert_audit(c, metadata=_object_of_serialized_size(2049))


async def test_oversized_metadata_rejected(seeded):
    with pytest.raises(IntegrityError, match="audit_events_metadata_size"):
        async with seeded.begin() as c:
            await insert_audit(c, metadata=json.dumps({"k": "x" * 5000}))


async def test_metadata_size_counts_bytes_not_characters(seeded):
    multibyte = json.dumps({"k": "é" * 1100}, ensure_ascii=False)  # 1100 characters, about 2200 bytes
    with pytest.raises(IntegrityError, match="audit_events_metadata_size"):
        async with seeded.begin() as c:
            await insert_audit(c, metadata=multibyte)


async def test_metadata_defaults_to_empty_object(seeded):
    async with seeded.begin() as c:
        await c.execute(text(
            "INSERT INTO audit_events (incident_id, at, actor, actor_name, action, tone, outcome, action_code, "
            "entity_type, entity_id) VALUES (:i, now(), 'system', 'System', 'x', 'info', 'applied', "
            "'incident.reported', 'incident', :i)"), {"i": INCIDENT})
        assert (await c.execute(text("SELECT metadata FROM audit_events"))).scalar_one() == {}


# --- incidents.citizen_notes ------------------------------------------------------------------------------------

async def test_citizen_notes_null_500_allowed_and_501_rejected(engine):
    async with engine.begin() as c:
        await insert_incident(c, "t-null", citizen_notes=None)
        await insert_incident(c, "t-500", citizen_notes="n" * 500)
        await insert_incident(c, "t-500mb", citizen_notes="é" * 500)  # limit counts characters, not bytes
    with pytest.raises(IntegrityError, match="incidents_citizen_notes_length"):
        async with engine.begin() as c:
            await insert_incident(c, "t-501", citizen_notes="n" * 501)
    with pytest.raises(IntegrityError, match="incidents_citizen_notes_length"):
        async with engine.begin() as c:
            await c.execute(text("UPDATE incidents SET citizen_notes = repeat('n', 501) WHERE id = 't-null'"))


async def test_citizen_notes_is_separate_from_reporter_and_details_columns(engine):
    async with engine.begin() as c:
        await insert_incident(c, "t-sep", citizen_notes="citizen free text")
    async with engine.connect() as c:
        row = (await c.execute(text("SELECT details, verification_notes, citizen_notes FROM incidents"))).one()
    assert tuple(row) == ("Synthetic details", "", "citizen free text")
