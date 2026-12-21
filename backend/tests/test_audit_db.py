"""Needs a real PostgreSQL 16 (TEST_DATABASE_URL, throwaway database). T4 S3: the audit writer against the real schema.
The module migrates and seeds once, then every test uses its own unique ids (audit rows are append-only and cannot be cleaned up)."""
import asyncio
import itertools
import logging
import os
import re
import uuid
from urllib.parse import urlparse

import httpx
import pytest
from sqlalchemy import event, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app import seed
from app.audit import (
    APPROVED_COLUMNS, REGISTRY, REJECTION_CODE, AuditError, decline_reason_from_wire, decline_reason_metadata, record_audit,
    record_rejection_audit,
)
from app.config import to_async_url
from app.errors import DEFAULT_MESSAGES, CommandRejected, RejectionAudit
from app.main import create_app
from app.principals import (
    CitizenPrincipal, DispatcherPrincipal, HospitalStaffPrincipal, SupervisorPrincipal, principal_from_user, system_principal,
)
from app.security import User
from tests.conftest import make_settings
from tests.test_db_integration import alembic

URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = [pytest.mark.postgres, pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL not set")]
PASSWORD = "synthetic-test-password-1"
H1, H2 = "hsp-stmary", "hsp-riverside"
EMAILS = {
    "dispatcher": "d.okafor@resqroute.test", "supervisor": "s.lindqvist@resqroute.test",
    "hospital1": "a.rahman@stmary.resqroute.test", "hospital2": "j.moreau@riverside.resqroute.test",
}
SENTINEL = "SENTINEL-free-text-decline-reason"
_counter = itertools.count(1)


def nid(prefix: str) -> str:
    return f"{prefix}-t{next(_counter)}"


@pytest.fixture(scope="module", autouse=True)
def migrated():
    # This fixture DOWNGRADES TO BASE and re-migrates: it destroys every table. Refuse anything that is not clearly a throwaway test database.
    dbname = urlparse(URL).path.rsplit("/", 1)[-1].lower()
    if "test" not in dbname:
        pytest.exit(f"refusing destructive audit fixtures: TEST_DATABASE_URL database {dbname!r} does not look like a test database", returncode=2)
    alembic("downgrade", "base")
    alembic("upgrade", "head")
    asyncio.run(seed.run(to_async_url(URL), PASSWORD))


@pytest.fixture
async def engine(migrated):
    eng = create_async_engine(to_async_url(URL))
    yield eng
    await eng.dispose()


@pytest.fixture
def sm(engine):
    return async_sessionmaker(engine, expire_on_commit=False)


async def scalar(engine, sql, **params):
    async with engine.connect() as c:
        return (await c.execute(text(sql), params)).scalar_one()


async def run(engine, sql, **params):
    async with engine.begin() as c:
        await c.execute(text(sql), params)


async def principal(engine, key):
    async with engine.connect() as c:
        row = (await c.execute(text(
            "SELECT CAST(id AS text) AS id, email, display_name, initials, role, role_label, hospital_id FROM users WHERE email = :e"
        ), {"e": EMAILS[key]})).mappings().one()
    return principal_from_user(User(**row))


async def hospital_name(engine, hid):
    return await scalar(engine, "SELECT name FROM hospitals WHERE id = :h", h=hid)


async def mk_ambulance(engine, status, incident_id=None):
    aid = nid("amb")
    await run(engine,
              "INSERT INTO ambulances (id, sort_order, call_sign, level, crew, status, pos_x, pos_y, base_name, incident_id) "
              "VALUES (:id, 99, :cs, 'ALS', ARRAY['Crew Member One'], :st, 1, 1, 'Test base', :inc)",
              id=aid, cs=aid.upper(), st=status, inc=incident_id)
    return aid


async def mk_incident(engine, iid, status, destination=None, ambulance=None, escalated=False):
    await run(engine,
              "INSERT INTO incidents (id, title, severity, status, reported_at, source, reporter_name, address, lat, lng, pos_x, pos_y, "
              "patients, injuries, details, verification_status, verification_method, verification_notes, required_capabilities, "
              "destination_hospital_id, ambulance_id, escalated) VALUES (:id, 'Synthetic', 'serious', :st, now(), 'citizen', 'Test Reporter', "
              "'1 Test Street', 51.5, -0.1, 50, 50, 1, '[]'::jsonb, 'Synthetic', 'unverified', 'Test', 'Test', ARRAY[]::text[], :dest, :amb, :esc)",
              id=iid, st=status, dest=destination, amb=ambulance, esc=escalated)


async def mk_offer(engine, oid, iid, hospital, status, reason=None):
    await run(engine,
              "INSERT INTO offers (id, incident_id, hospital_id, status, rank, score, sent_at, expires_at, reason, automatic) "
              "VALUES (:id, :inc, :h, :st, 1, 88, now() - interval '1 minute', now() + interval '1 minute', :r, false)",
              id=oid, inc=iid, h=hospital, st=status, r=reason)


OFFER_META = {"rank": 1, "score": 88, "travel_minutes": 9, "response_window_sec": 90}
OFFER_DETAIL = "Rank #1 · score 88 · 9 min travel · 90s to respond"


async def offer_case(engine, offer_status, incident_status, who, code, meta=None, destination=None, reason=None):
    iid, oid = nid("INC"), nid("off")
    await mk_incident(engine, iid, incident_status, destination=destination)
    await mk_offer(engine, oid, iid, H1, offer_status, reason)
    hn = await hospital_name(engine, H1)
    return dict(code=code, entity=oid, incident=iid, hospital=H1, who=who, meta=meta or {}, hn=hn)


async def build(engine, key):
    """Returns the scenario for one registry action: the state AFTER the business change, who acts, and the expected audit text.
    `break_sql` makes the database disagree with the action (for the state-mismatch tests)."""
    hn = await hospital_name(engine, H1)
    if key == "incident.verified":
        iid = nid("INC"); await mk_incident(engine, iid, "verified")
        return dict(entity=iid, incident=iid, who="dispatcher", meta={}, text="Report verified", detail=None,
                    break_sql="UPDATE incidents SET status='reported' WHERE id=:e")
    if key == "incident.escalated":
        iid = nid("INC"); await mk_incident(engine, iid, "verified", escalated=True)
        return dict(entity=iid, incident=iid, who="dispatcher", meta={}, text="Escalated to duty manager",
                    detail="Manual placement and clinical advice requested", break_sql="UPDATE incidents SET escalated=false WHERE id=:e")
    if key in ("offer.sent", "offer.auto_sent"):
        c = await offer_case(engine, "pending", "awaiting_acceptance", "dispatcher" if key == "offer.sent" else "matching_engine", key, OFFER_META)
        text_ = f"Offer sent to {hn}" if key == "offer.sent" else f"Automatic fallback to {hn}"
        return dict(c, text=text_, detail=OFFER_DETAIL, break_sql="UPDATE offers SET status='expired' WHERE id=:e")
    if key == "offer.fallback_exhausted":
        iid = nid("INC"); await mk_incident(engine, iid, "awaiting_acceptance")
        return dict(entity=iid, incident=iid, who="matching_engine", meta={}, text="Fallback exhausted",
                    detail="No remaining eligible hospital. Dispatcher escalation required.",
                    break_sql="UPDATE incidents SET status='verified' WHERE id=:e")
    if key == "offer.accepted":
        c = await offer_case(engine, "accepted", "destination_confirmed", "hospital1", key, {"response_seconds": 42}, destination=H1)
        return dict(c, text="Offer accepted", detail="Responded in 42s", break_sql="UPDATE offers SET status='pending' WHERE id=:e")
    if key == "offer.declined":
        c = await offer_case(engine, "declined", "awaiting_acceptance", "hospital1", key, decline_reason_metadata(SENTINEL), reason=SENTINEL)
        return dict(c, text="Offer declined", detail=None, break_sql="UPDATE offers SET status='pending' WHERE id=:e")
    if key == "offer.withdrawn":
        c = await offer_case(engine, "withdrawn", "awaiting_acceptance", "supervisor", key)
        return dict(c, text=f"Offer to {hn} withdrawn", detail=None, break_sql="UPDATE offers SET status='pending' WHERE id=:e")
    if key == "offer.expired":
        c = await offer_case(engine, "expired", "awaiting_acceptance", "offer_expiry", key)  # offer.expired carries no metadata
        return dict(c, text=f"Offer to {hn} expired", detail="No response within window", break_sql="UPDATE offers SET status='pending' WHERE id=:e")
    if key == "offer.window_extended":
        c = await offer_case(engine, "pending", "awaiting_acceptance", "dispatcher", key, {"seconds": 30})
        return dict(c, text="Response window extended by 30s", detail=hn, break_sql="UPDATE offers SET status='expired' WHERE id=:e")
    iid = nid("INC")
    amb_status = {"ambulance.assigned": "assigned", "incident.unit_mobilised": "en_route_scene", "incident.unit_on_scene": "on_scene",
                  "incident.transport_started": "transporting", "incident.arrival_confirmed": "at_hospital", "incident.closed": "available"}[key]
    inc_status = {"ambulance.assigned": "ambulance_assigned", "incident.unit_mobilised": "en_route_scene", "incident.unit_on_scene": "on_scene",
                  "incident.transport_started": "transporting", "incident.arrival_confirmed": "arrived", "incident.closed": "closed"}[key]
    aid = await mk_ambulance(engine, amb_status, None if key == "incident.closed" else iid)
    dest = None if key in ("ambulance.assigned", "incident.unit_mobilised", "incident.unit_on_scene") else H1
    await mk_incident(engine, iid, inc_status, destination=dest, ambulance=aid)
    base = dict(incident=iid, who="dispatcher", meta={}, detail=None, break_sql="UPDATE ambulances SET status='out_of_service' WHERE id=:a", aid=aid)
    if key == "ambulance.assigned":
        return dict(base, entity=aid, meta={"level": "ALS"}, text=f"Unit {aid.upper()} assigned", detail="ALS")  # level is approved optional metadata
    texts = {"incident.unit_mobilised": "Unit mobilised to scene", "incident.unit_on_scene": "Unit arrived on scene",
             "incident.transport_started": "Patient loaded, transport started",
             "incident.arrival_confirmed": "Arrival at destination confirmed", "incident.closed": "Clinical handover complete, incident closed"}
    detail = hn if key in ("incident.transport_started", "incident.arrival_confirmed") else None
    brk = "UPDATE incidents SET status='transporting' WHERE id=:e" if key == "incident.arrival_confirmed" else base["break_sql"]
    if key == "incident.closed":
        brk = "UPDATE ambulances SET status='at_hospital' WHERE id=:a"
    return dict(base, entity=iid, text=texts[key], detail=detail, break_sql=brk)


NON_REJECTION = [c for c in REGISTRY if c != REJECTION_CODE]
SOURCES = {"matching_engine", "offer_expiry", "triage_rules"}


async def who_is(engine, key):
    return system_principal(key) if key in SOURCES else await principal(engine, key)


# What the WRITER must inject, written out independently of the implementation: (origin, actor_role, system_source).
INJECTED = {
    "dispatcher": {"origin": "human", "actor_role": "dispatcher"},
    "supervisor": {"origin": "human", "actor_role": "supervisor"},
    "hospital1": {"origin": "human", "actor_role": "hospital_staff"},
    "matching_engine": {"origin": "automated", "system_source": "matching_engine"},
    "offer_expiry": {"origin": "automated", "system_source": "offer_expiry"},
}


async def audit_rows(engine, entity_id):
    async with engine.connect() as c:
        return (await c.execute(text("SELECT * FROM audit_events WHERE entity_id = :e ORDER BY id"), {"e": entity_id})).mappings().all()


@pytest.mark.parametrize("code", NON_REJECTION)
async def test_each_action_writes_one_row_with_the_exact_legacy_wording(engine, sm, code):
    s = await build(engine, code)
    p = await who_is(engine, s["who"])
    async with sm() as session, session.begin():
        event_id = await record_audit(session, p, code, entity_id=s["entity"], metadata=s["meta"])
    (row,) = await audit_rows(engine, s["entity"])
    a = REGISTRY[code]
    assert row["id"] == event_id and row["action_code"] == code and row["entity_type"] == a.entity_type
    assert row["action"] == s["text"] and row["detail"] == s["detail"]
    assert (row["actor"], row["actor_name"], row["actor_user_id"] is None) == (
        p.audit_actor, p.audit_actor_name, p.audit_actor_user_id is None)
    assert row["tone"] == a.tone and row["outcome"] == "applied"
    assert row["metadata"] == {**INJECTED[s["who"]], **s["meta"]}  # writer-injected fields plus exactly the caller's allowlisted ones
    assert row["incident_id"] == s["incident"]
    assert row["hospital_id"] == (H1 if a.entity_type == "offer" else None)


async def test_automated_actors_are_named_as_approved(engine, sm):
    s = await build(engine, "offer.expired")
    async with sm() as session, session.begin():
        await record_audit(session, system_principal("offer_expiry"), "offer.expired", entity_id=s["entity"], metadata=s["meta"])
    (row,) = await audit_rows(engine, s["entity"])
    assert (row["actor"], row["actor_name"]) == ("system", "Offer expiry")
    s = await build(engine, "offer.auto_sent")
    async with sm() as session, session.begin():
        await record_audit(session, system_principal("matching_engine"), "offer.auto_sent", entity_id=s["entity"], metadata=s["meta"])
    assert (await audit_rows(engine, s["entity"]))[0]["actor_name"] == "Matching engine"


@pytest.mark.parametrize("code,expected", [("incident.arrival_confirmed", "Ambulance arrival confirmed by hospital"),
                                            ("incident.closed", "Patient handover confirmed, incident closed")])
async def test_destination_hospital_staff_get_the_hospital_wording(engine, sm, code, expected):
    s = await build(engine, code)
    p = await principal(engine, "hospital1")
    async with sm() as session, session.begin():
        await record_audit(session, p, code, entity_id=s["entity"])
    (row,) = await audit_rows(engine, s["entity"])
    assert (row["action"], row["actor"]) == (expected, "hospital")
    assert row["hospital_id"] == H1  # derived from the authenticated principal, verified against the incident's destination
    assert row["metadata"] == {"origin": "human", "actor_role": "hospital_staff"}


@pytest.mark.parametrize("code", ["incident.arrival_confirmed", "incident.closed"])
async def test_operators_acting_on_incident_level_actions_get_no_hospital_attribution(engine, sm, code):
    s = await build(engine, code)
    async with sm() as session, session.begin():
        await record_audit(session, await principal(engine, "dispatcher"), code, entity_id=s["entity"])
    assert (await audit_rows(engine, s["entity"]))[0]["hospital_id"] is None


@pytest.mark.parametrize("code", ["incident.arrival_confirmed", "incident.closed"])
async def test_hospital_attribution_is_the_database_destination_not_anything_the_caller_can_say(engine, sm, code):
    """The writer has no hospital parameter; the stored hospital is the verified destination. A hospital that is not the
    destination is refused, so no audit row can attribute an incident-level action to the wrong hospital."""
    s = await build(engine, code)
    async with sm() as session, session.begin():
        with pytest.raises(TypeError):
            await record_audit(session, await principal(engine, "hospital1"), code, entity_id=s["entity"], hospital_id=H2)  # type: ignore[call-arg]
    await run(engine, "UPDATE incidents SET destination_hospital_id=:h WHERE id=:i", h=H2, i=s["incident"])  # destination is now H2
    async with sm() as session, session.begin():
        with pytest.raises(AuditError) as err:
            await record_audit(session, await principal(engine, "hospital1"), code, entity_id=s["entity"])
    assert err.value.reason == "not_permitted" and await audit_rows(engine, s["entity"]) == []


# --- atomicity -----------------------------------------------------------------------------------------------------

async def test_audit_row_and_business_change_commit_together(engine, sm):
    iid = nid("INC"); await mk_incident(engine, iid, "reported")
    async with sm() as session, session.begin():
        await session.execute(text("UPDATE incidents SET status='verified' WHERE id=:i"), {"i": iid})
        await record_audit(session, await principal(engine, "dispatcher"), "incident.verified", entity_id=iid)
    assert await scalar(engine, "SELECT status FROM incidents WHERE id=:i", i=iid) == "verified"
    assert len(await audit_rows(engine, iid)) == 1


async def test_a_later_failure_rolls_back_the_change_and_the_audit_row(engine, sm):
    iid = nid("INC"); await mk_incident(engine, iid, "reported")
    with pytest.raises(RuntimeError):
        async with sm() as session, session.begin():
            await session.execute(text("UPDATE incidents SET status='verified' WHERE id=:i"), {"i": iid})
            await record_audit(session, await principal(engine, "dispatcher"), "incident.verified", entity_id=iid)
            raise RuntimeError("something after the audit write fails")
    assert await scalar(engine, "SELECT status FROM incidents WHERE id=:i", i=iid) == "reported"
    assert await audit_rows(engine, iid) == []


async def test_a_refused_audit_aborts_the_business_change(engine, sm):
    iid = nid("INC"); await mk_incident(engine, iid, "reported")
    with pytest.raises(AuditError):
        async with sm() as session, session.begin():
            await session.execute(text("UPDATE incidents SET status='closed' WHERE id=:i"), {"i": iid})  # not what the action implies
            await record_audit(session, await principal(engine, "dispatcher"), "incident.verified", entity_id=iid)
    assert await scalar(engine, "SELECT status FROM incidents WHERE id=:i", i=iid) == "reported"
    assert await audit_rows(engine, iid) == []


async def test_the_writer_refuses_to_run_without_an_open_transaction(engine, sm):
    s = await build(engine, "incident.verified")
    async with sm() as session:
        with pytest.raises(AuditError) as err:
            await record_audit(session, await principal(engine, "dispatcher"), "incident.verified", entity_id=s["entity"])
    assert err.value.reason == "no_transaction" and await audit_rows(engine, s["entity"]) == []


# --- expected-state checks (kept) ----------------------------------------------------------------------------------

async def test_closing_requires_the_ambulance_to_be_released_from_the_incident(engine, sm):
    s = await build(engine, "incident.closed")
    await run(engine, "UPDATE ambulances SET incident_id=:i WHERE id=:a", i=s["incident"], a=s["aid"])  # status is right, link is not
    async with sm() as session:
        with pytest.raises(AuditError) as err:
            async with session.begin():
                await record_audit(session, await principal(engine, "dispatcher"), "incident.closed", entity_id=s["entity"])
    assert err.value.reason == "state_mismatch"


async def test_assignment_requires_both_sides_of_the_ambulance_link(engine, sm):
    s = await build(engine, "ambulance.assigned")
    await run(engine, "UPDATE incidents SET ambulance_id=NULL WHERE id=:i", i=s["incident"])  # ambulance points at incident, not vice versa
    async with sm() as session:
        with pytest.raises(AuditError) as err:
            async with session.begin():
                await record_audit(session, await principal(engine, "dispatcher"), "ambulance.assigned", entity_id=s["entity"], metadata=s["meta"])
    assert err.value.reason == "state_mismatch"


@pytest.mark.parametrize("code", NON_REJECTION)
async def test_audit_is_refused_when_the_database_does_not_show_the_expected_state(engine, sm, code):
    s = await build(engine, code)
    await run(engine, s["break_sql"], e=s["entity"], a=s.get("aid"))
    async with sm() as session:
        with pytest.raises(AuditError) as err:
            async with session.begin():
                await record_audit(session, await who_is(engine, s["who"]), code, entity_id=s["entity"], metadata=s["meta"])
    assert err.value.reason == "state_mismatch"
    assert await audit_rows(engine, s["entity"]) == []


@pytest.mark.parametrize("code", ["incident.verified", "offer.accepted", "incident.closed"])
async def test_unknown_entities_are_refused(engine, sm, code):
    async with sm() as session, session.begin():
        with pytest.raises(AuditError) as err:
            await record_audit(session, await who_is(engine, "hospital1" if code == "offer.accepted" else "dispatcher"), code,
                               entity_id="does-not-exist", metadata={"response_seconds": 5} if code == "offer.accepted" else {})
    assert err.value.reason == "unknown_entity"


@pytest.mark.parametrize("bad", ["", "has space", "x" * 65, "a/b", "id\n", None, 5])
async def test_malformed_entity_ids_are_refused_before_any_query(engine, sm, bad):
    async with sm() as session, session.begin():
        with pytest.raises(AuditError) as err:
            await record_audit(session, await principal(engine, "dispatcher"), "incident.verified", entity_id=bad)
    assert err.value.reason == "unknown_entity"


# --- authorization --------------------------------------------------------------------------------------------------

async def test_every_unauthorised_principal_is_refused_for_every_action(engine, sm):
    from tests.test_audit_registry import MATRIX

    keys = ["dispatcher", "supervisor", "hospital1", "hospital2", "matching_engine", "offer_expiry", "triage_rules"]
    kind_of = {"hospital1": "hospital_staff", "hospital2": "hospital_staff", "matching_engine": "system:matching_engine",
               "offer_expiry": "system:offer_expiry", "triage_rules": "system:triage_rules"}
    async with sm() as session, session.begin():
        for code in NON_REJECTION + [REJECTION_CODE]:
            for key in keys + ["citizen"]:
                kind = kind_of.get(key, key)
                if key != "citizen" and kind in MATRIX[code]:
                    continue
                p = CitizenPrincipal(incident_id="INC-1") if key == "citizen" else await who_is(engine, key)
                with pytest.raises(AuditError) as err:
                    await record_audit(session, p, code, entity_id="x-none")
                assert err.value.reason in {"not_permitted", "use_rejection_writer"}, (code, key)


@pytest.mark.parametrize("code", ["offer.accepted", "offer.declined"])
async def test_hospital_staff_cannot_record_for_another_hospitals_offer(engine, sm, code):
    s = await build(engine, code)  # s["meta"] is valid for the action, so the refusal below is about ownership, not metadata
    async with sm() as session, session.begin():
        with pytest.raises(AuditError) as err:
            await record_audit(session, await principal(engine, "hospital2"), code, entity_id=s["entity"], metadata=s["meta"])
    assert err.value.reason == "not_permitted" and await audit_rows(engine, s["entity"]) == []


@pytest.mark.parametrize("code", ["incident.arrival_confirmed", "incident.closed"])
async def test_hospital_staff_must_own_the_destination_hospital(engine, sm, code):
    s = await build(engine, code)
    async with sm() as session, session.begin():
        with pytest.raises(AuditError) as err:
            await record_audit(session, await principal(engine, "hospital2"), code, entity_id=s["entity"])
    assert err.value.reason == "not_permitted"


async def test_rejection_action_cannot_go_through_the_in_transaction_writer(engine, sm):
    async with sm() as session, session.begin():
        with pytest.raises(AuditError) as err:
            await record_audit(session, await principal(engine, "hospital1"), REJECTION_CODE, entity_id="x", metadata={})
    assert err.value.reason == "use_rejection_writer"


async def test_invalid_metadata_aborts_before_anything_is_written(engine, sm):
    s = await build(engine, "offer.declined")
    async with sm() as session, session.begin():
        with pytest.raises(AuditError) as err:
            await record_audit(session, await principal(engine, "hospital1"), "offer.declined", entity_id=s["entity"],
                               metadata={"reason_provided": True, "reason": SENTINEL})
    assert err.value.reason == "invalid_metadata" and await audit_rows(engine, s["entity"]) == []


# --- privacy ---------------------------------------------------------------------------------------------------------

async def test_decline_reason_and_crew_names_never_reach_the_audit_row_or_the_logs(engine, sm, caplog):
    caplog.set_level(logging.DEBUG)
    s = await build(engine, "offer.declined")
    async with sm() as session, session.begin():
        await record_audit(session, await principal(engine, "hospital1"), "offer.declined", entity_id=s["entity"], metadata=s["meta"])
    for attempt in ({"reason": SENTINEL}, {"decline_reason": SENTINEL}, {"decline_reason": "Trauma bay occupied"},  # raw text, even a known wire string
                    {"reason_provided": True}):
        async with sm() as session, session.begin():
            with pytest.raises(AuditError) as err:
                await record_audit(session, await principal(engine, "hospital1"), "offer.declined", entity_id=s["entity"], metadata=attempt)
        assert err.value.reason == "invalid_metadata" and SENTINEL not in str(err.value)
    assert SENTINEL not in caplog.text
    assert await scalar(engine, "SELECT reason FROM offers WHERE id=:e", e=s["entity"]) == SENTINEL  # still stored on the offer
    dumped = await scalar(engine, "SELECT row_to_json(a)::text FROM audit_events a WHERE entity_id=:e", e=s["entity"])
    assert SENTINEL not in dumped
    a = await build(engine, "ambulance.assigned")
    async with sm() as session, session.begin():
        await record_audit(session, await principal(engine, "dispatcher"), "ambulance.assigned", entity_id=a["entity"], metadata=a["meta"])
    assert "Crew Member One" not in await scalar(engine, "SELECT row_to_json(a)::text FROM audit_events a WHERE entity_id=:e", e=a["entity"])


async def test_only_approved_columns_are_selected(engine, sm):
    statements: list[str] = []

    @event.listens_for(engine.sync_engine, "before_cursor_execute")
    def capture(conn, cursor, statement, parameters, context, executemany):
        statements.append(statement)

    try:
        for code in ("offer.sent", "ambulance.assigned", "incident.closed", "offer.accepted"):
            s = await build(engine, code)
            who = await who_is(engine, "hospital1" if code in ("offer.accepted", "incident.closed") else "dispatcher")
            statements.clear()  # only the writer's own statements are inspected, not this test's helper queries
            async with sm() as session, session.begin():
                await record_audit(session, who, code, entity_id=s["entity"], metadata=s["meta"])
            flat = [re.sub(r"\s+", " ", q).strip() for q in statements]
            selects = [q for q in flat if q.upper().startswith("SELECT") and " FROM " in q.upper()]
            assert selects, (code, statements)
            assert any("FROM users" in q for q in selects)  # the human principal really was re-verified in the database
            for q in selects:
                match = re.match(r"SELECT (.*?) FROM (\w+)", q, re.I)
                table = match.group(2)
                cols = set(re.findall(rf"{table}\.(\w+)", match.group(1)))
                assert cols and cols <= APPROVED_COLUMNS[table], (table, cols)
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", capture)


# --- human principals are verified against the database --------------------------------------------------------------

HUMAN_ACTIONS = [c for c in NON_REJECTION if REGISTRY[c].origin == "human"]


async def user_id_of(engine, key):
    return await scalar(engine, "SELECT CAST(id AS text) FROM users WHERE email=:e", e=EMAILS[key])


async def forged(engine, kind, user_id, hospital=None):
    """Principals built directly, the way a stale cache, a bug or an attacker could, bypassing principal_from_user."""
    if kind == "dispatcher":
        return DispatcherPrincipal(user_id=user_id, display_name="Forged")
    if kind == "supervisor":
        return SupervisorPrincipal(user_id=user_id, display_name="Forged")
    return HospitalStaffPrincipal(user_id=user_id, display_name="Forged", hospital_id=hospital or H1)


def kind_for(who):
    return {"dispatcher": "dispatcher", "supervisor": "supervisor", "hospital1": "hospital_staff"}[who]


async def refused_as_invalid_principal(engine, sm, code, s, who_obj):
    async with sm() as session:
        with pytest.raises(AuditError) as err:
            async with session.begin():
                await record_audit(session, who_obj, code, entity_id=s["entity"], metadata=s["meta"])
    assert err.value.reason == "invalid_principal"
    assert await audit_rows(engine, s["entity"]) == []


@pytest.mark.parametrize("code", HUMAN_ACTIONS)
async def test_a_principal_for_a_user_that_does_not_exist_is_refused(engine, sm, code):
    s = await build(engine, code)
    ghost = await forged(engine, kind_for(s["who"]), str(uuid.uuid4()))
    await refused_as_invalid_principal(engine, sm, code, s, ghost)


@pytest.mark.parametrize("code", HUMAN_ACTIONS)
async def test_an_inactive_user_cannot_write_an_audit_row(engine, sm, code):
    s = await build(engine, code)
    p = await principal(engine, s["who"])  # a perfectly valid principal ... for a user deactivated since it was built
    await run(engine, "UPDATE users SET active=false WHERE email=:e", e=EMAILS[s["who"]])
    try:
        await refused_as_invalid_principal(engine, sm, code, s, p)
    finally:
        await run(engine, "UPDATE users SET active=true WHERE email=:e", e=EMAILS[s["who"]])


@pytest.mark.parametrize("claimed,real", [
    ("dispatcher", "supervisor"), ("supervisor", "dispatcher"), ("dispatcher", "hospital1"), ("supervisor", "hospital1"),
    ("hospital_staff", "dispatcher"), ("hospital_staff", "supervisor"),
])
async def test_the_database_role_must_match_the_principal_type(engine, sm, claimed, real):
    # incident.closed accepts operators and hospital staff, so the only thing that can refuse these principals is the role check.
    s = await build(engine, "incident.closed")
    who_obj = await forged(engine, claimed, await user_id_of(engine, real), hospital=H1)
    await refused_as_invalid_principal(engine, sm, "incident.closed", s, who_obj)


async def test_hospital_staff_must_belong_to_the_hospital_the_principal_claims(engine, sm):
    s = await build(engine, "incident.closed")  # destination is H1
    h2_user = await user_id_of(engine, "hospital2")
    await refused_as_invalid_principal(engine, sm, "incident.closed", s, await forged(engine, "hospital_staff", h2_user, hospital=H1))


async def test_stale_principals_are_refused_after_a_role_or_hospital_change(engine, sm):
    s = await build(engine, "incident.closed")
    hospital_user = await principal(engine, "hospital1")  # built while the user belonged to H1
    operator = await principal(engine, "dispatcher")  # built while the user was a dispatcher
    try:
        await run(engine, "UPDATE users SET hospital_id=:h WHERE email=:e", h=H2, e=EMAILS["hospital1"])  # reassigned since
        await refused_as_invalid_principal(engine, sm, "incident.closed", s, hospital_user)
        await run(engine, "UPDATE users SET role='supervisor' WHERE email=:e", e=EMAILS["dispatcher"])  # demoted/promoted since
        await refused_as_invalid_principal(engine, sm, "incident.closed", s, operator)
    finally:
        await run(engine, "UPDATE users SET hospital_id=:h WHERE email=:e", h=H1, e=EMAILS["hospital1"])
        await run(engine, "UPDATE users SET role='dispatcher' WHERE email=:e", e=EMAILS["dispatcher"])


async def test_a_valid_principal_still_succeeds_after_the_restores_above(engine, sm):
    s = await build(engine, "incident.closed")
    async with sm() as session, session.begin():
        await record_audit(session, await principal(engine, "hospital1"), "incident.closed", entity_id=s["entity"])
    assert len(await audit_rows(engine, s["entity"])) == 1


# --- writer-injected metadata, falsy metadata ------------------------------------------------------------------------

@pytest.mark.parametrize("override", [{"origin": "automated"}, {"actor_role": "supervisor"}, {"system_source": "matching_engine"},
                                      {"origin": "human", "actor_role": "dispatcher"}])
@pytest.mark.parametrize("code", ["incident.verified", "offer.sent", "offer.expired"])
async def test_callers_cannot_supply_or_override_writer_metadata(engine, sm, code, override):
    s = await build(engine, code)
    async with sm() as session:
        with pytest.raises(AuditError) as err:
            async with session.begin():
                await record_audit(session, await who_is(engine, s["who"]), code, entity_id=s["entity"], metadata={**s["meta"], **override})
    assert err.value.reason == "invalid_metadata" and await audit_rows(engine, s["entity"]) == []


@pytest.mark.parametrize("falsy", [[], "", 0, False, ()])
@pytest.mark.parametrize("code", ["incident.verified", "offer.accepted"])
async def test_invalid_falsy_metadata_is_rejected_not_turned_into_an_empty_dict(engine, sm, code, falsy):
    s = await build(engine, code)
    async with sm() as session:
        with pytest.raises(AuditError) as err:
            async with session.begin():
                await record_audit(session, await who_is(engine, s["who"]), code, entity_id=s["entity"], metadata=falsy)
    assert err.value.reason == "invalid_metadata" and await audit_rows(engine, s["entity"]) == []


async def test_omitting_metadata_entirely_means_none_and_only_the_injected_fields_are_stored(engine, sm):
    s = await build(engine, "incident.verified")
    async with sm() as session, session.begin():
        await record_audit(session, await principal(engine, "supervisor"), "incident.verified", entity_id=s["entity"])  # metadata=None
    (row,) = await audit_rows(engine, s["entity"])
    assert row["metadata"] == {"origin": "human", "actor_role": "supervisor"}
    assert row["actor"] == "dispatcher"  # the audit_events.actor CHECK has no 'supervisor'; actor_role is where the difference now lives


async def test_final_metadata_with_injected_fields_satisfies_the_database_size_constraint(engine, sm):
    s = await build(engine, "offer.sent")
    big = {"rank": 99, "score": 100, "travel_minutes": 600, "response_window_sec": 600}  # approved maxima
    async with sm() as session, session.begin():
        await record_audit(session, await principal(engine, "dispatcher"), "offer.sent", entity_id=s["entity"], metadata=big)
    size = await scalar(engine, "SELECT octet_length(metadata::text) FROM audit_events WHERE entity_id=:e", e=s["entity"])
    assert size <= 2048


# --- rejection audits -----------------------------------------------------------------------------------------------

def errors(caplog):
    return [r for r in caplog.records if r.name == "app.audit" and r.levelno == logging.ERROR]


def rej(offer_id, incident_id=None, hospital_id=None, code="expired", response="accepted", **over):
    """The approved RejectionAudit shape. incident_id and hospital_id are claims; None means the caller claims nothing."""
    fields = dict(action_code=REJECTION_CODE, entity_id=offer_id, incident_id=incident_id, hospital_id=hospital_id,
                  metadata={"response": response, "rejection_code": code})
    fields.update(over)
    return RejectionAudit(**fields)


async def rejected_case(engine, offer_status="expired"):
    iid, oid = nid("INC"), nid("off")
    await mk_incident(engine, iid, "awaiting_acceptance")
    await mk_offer(engine, oid, iid, H1, offer_status, reason=SENTINEL)
    return iid, oid


@pytest.mark.parametrize("response,code,expected", [
    ("accepted", "expired", "Late acceptance from {} rejected"),
    ("accepted", "destination_taken", "Late acceptance from {} rejected"),
    ("accepted", "already_responded", "Response from {} rejected"),
    ("declined", "expired", "Response from {} rejected"),
    ("declined", "destination_taken", "Response from {} rejected"),
    ("declined", "already_responded", "Response from {} rejected"),
])
async def test_rejection_audit_is_written_in_its_own_transaction_after_the_business_rollback(engine, sm, response, code, expected):
    iid, oid = await rejected_case(engine)
    p = await principal(engine, "hospital1")
    with pytest.raises(CommandRejected):
        async with sm() as session, session.begin():
            await session.execute(text("UPDATE incidents SET status='destination_confirmed' WHERE id=:i"), {"i": iid})
            raise CommandRejected(409, code, DEFAULT_MESSAGES[code])
    assert await scalar(engine, "SELECT status FROM incidents WHERE id=:i", i=iid) == "awaiting_acceptance"  # business change rolled back
    assert await record_rejection_audit(sm, p, rej(oid, iid, H1, code, response)) is True
    (row,) = await audit_rows(engine, oid)
    hn = await hospital_name(engine, H1)
    assert row["action"] == expected.format(hn) and row["action_code"] == REJECTION_CODE
    assert (row["outcome"], row["tone"], row["actor"], row["actor_name"]) == ("rejected", "warning", "hospital", "A. Rahman")
    assert (row["hospital_id"], row["incident_id"], row["entity_type"]) == (H1, iid, "offer")
    assert row["detail"] == DEFAULT_MESSAGES[code]
    assert row["metadata"] == {"origin": "human", "actor_role": "hospital_staff", "response": response, "rejection_code": code}
    assert SENTINEL not in await scalar(engine, "SELECT row_to_json(a)::text FROM audit_events a WHERE entity_id=:e", e=oid)


async def test_rejection_claims_are_never_identity_they_must_match_the_database(engine, sm, caplog):
    caplog.set_level(logging.ERROR, logger="app.audit")
    iid, oid = await rejected_case(engine)
    p = await principal(engine, "hospital1")
    assert await record_rejection_audit(sm, p, rej(oid, iid, H2)) is False  # claims another hospital than the authenticated one
    assert await record_rejection_audit(sm, p, rej(oid, "INC-not-this-one", H1)) is False  # claims another incident than the offer's
    assert await audit_rows(engine, oid) == []
    assert [r.getMessage().split("reason=")[1] for r in errors(caplog)] == ["not_permitted", "unknown_entity"]
    assert await record_rejection_audit(sm, p, rej(oid)) is True  # no claims at all is fine: everything is derived
    assert (await audit_rows(engine, oid))[0]["hospital_id"] == H1


@pytest.mark.parametrize("bad", [
    rej("x", code="not_applicable"), rej("x", code="conflict"), rej("x", code="unknown_offer"), rej("x", response="withdrawn"),
    rej("x", metadata={"rejection_code": "expired"}), rej("x", metadata={"response": "accepted", "rejection_code": "expired", "late": True}),
    rej("x", metadata=[]), rej("x", metadata=None), rej("x", action_code="offer.accepted"), {"entity_id": "x"}, None,
], ids=lambda b: type(b).__name__)
async def test_malformed_or_unapproved_rejection_audits_are_refused_and_logged(engine, sm, caplog, bad):
    caplog.set_level(logging.ERROR, logger="app.audit")
    iid, oid = await rejected_case(engine)
    if isinstance(bad, RejectionAudit):
        bad.entity_id = oid
    assert await record_rejection_audit(sm, await principal(engine, "hospital1"), bad) is False
    assert await audit_rows(engine, oid) == [] and len(errors(caplog)) == 1


async def test_rejection_hospital_comes_from_the_principal_and_is_verified_against_the_database(engine, sm, caplog):
    caplog.set_level(logging.ERROR, logger="app.audit")
    iid, oid = await rejected_case(engine)
    # Another hospital's staff member touching this offer: no audit, no oracle, ERROR logged.
    other = await principal(engine, "hospital2")
    assert await record_rejection_audit(sm, other, rej(oid, code="expired")) is False
    # A principal that CLAIMS H1 but whose database user belongs to H2 (forged claim): refused.
    forged = HospitalStaffPrincipal(user_id=other.user_id, display_name=other.display_name, hospital_id=H1)
    assert await record_rejection_audit(sm, forged, rej(oid, code="expired")) is False
    assert await audit_rows(engine, oid) == []
    assert [r.getMessage() for r in errors(caplog)] == [
        "rejection audit not written: reason=not_permitted",  # a real H2 user, but not the owner of this offer
        "rejection audit not written: reason=invalid_principal",  # claims H1, database says H2
    ]


async def test_rejection_refused_for_inactive_user_unknown_offer_and_non_hospital_principals(engine, sm, caplog):
    caplog.set_level(logging.ERROR, logger="app.audit")
    iid, oid = await rejected_case(engine)
    p = await principal(engine, "hospital1")
    await run(engine, "UPDATE users SET active=false WHERE email=:e", e=EMAILS["hospital1"])
    try:
        assert await record_rejection_audit(sm, p, rej(oid)) is False
    finally:
        await run(engine, "UPDATE users SET active=true WHERE email=:e", e=EMAILS["hospital1"])
    assert await record_rejection_audit(sm, p, rej("no-such-offer")) is False
    assert await record_rejection_audit(sm, await principal(engine, "dispatcher"), rej(oid)) is False
    assert await record_rejection_audit(sm, system_principal("matching_engine"), rej(oid)) is False
    assert await audit_rows(engine, oid) == []
    assert [r.getMessage().split("reason=")[1] for r in errors(caplog)] == [
        "invalid_principal", "unknown_entity", "not_permitted", "not_permitted"]


async def test_rejection_audit_survives_and_is_visible_while_the_callers_transaction_is_still_open_then_rolled_back(engine, sm):
    iid, oid = await rejected_case(engine)
    p = await principal(engine, "hospital1")
    with pytest.raises(CommandRejected):
        async with sm() as caller, caller.begin():
            await caller.execute(text("UPDATE incidents SET status='destination_confirmed' WHERE id=:i"), {"i": iid})
            # The caller's transaction is still open here. The rejection audit must NOT join it.
            assert await record_rejection_audit(sm, p, rej(oid, code="already_responded")) is True
            assert len(await audit_rows(engine, oid)) == 1  # already committed and visible to other connections
            raise CommandRejected(409, "already_responded", DEFAULT_MESSAGES["already_responded"])
    assert await scalar(engine, "SELECT status FROM incidents WHERE id=:i", i=iid) == "awaiting_acceptance"  # business work rolled back
    assert len(await audit_rows(engine, oid)) == 1  # the rejection audit did not roll back with it


class _Broken:
    def __init__(self, exc):
        self.exc = exc

    def __call__(self):
        raise self.exc


async def test_failures_are_logged_as_error_without_sensitive_data_and_return_false(engine, sm, caplog):
    caplog.set_level(logging.DEBUG)
    iid, oid = await rejected_case(engine)
    p = await principal(engine, "hospital1")
    boom = OperationalError("INSERT INTO audit_events VALUES (:p)", {"p": SENTINEL}, Exception(f"password={SENTINEL}"))
    assert await record_rejection_audit(_Broken(boom), p, rej(oid, code="expired")) is False
    assert await record_rejection_audit(_Broken(RuntimeError(SENTINEL)), p, rej(oid, code="expired")) is False
    assert [r.getMessage() for r in errors(caplog)] == ["rejection audit not written: reason=write_failed"] * 2
    assert all(r.exc_info is None for r in caplog.records if r.name == "app.audit")
    assert SENTINEL not in caplog.text and oid not in caplog.text and p.user_id not in caplog.text


async def test_cancellation_is_never_swallowed(engine, sm, caplog):
    iid, oid = await rejected_case(engine)
    p = await principal(engine, "hospital1")
    with pytest.raises(asyncio.CancelledError):
        await record_rejection_audit(_Broken(asyncio.CancelledError()), p, rej(oid, code="expired"))
    assert errors(caplog) == []

    async def slow_write():
        started.set()
        await record_rejection_audit(_Gate(sm, release), p, rej(oid, code="expired"))

    started, release = asyncio.Event(), asyncio.Event()
    task = asyncio.create_task(slow_write())
    await started.wait()
    await asyncio.sleep(0)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert await audit_rows(engine, oid) == []  # cancelled mid-write: the separate transaction rolled back


class _Gate:
    """A sessionmaker whose session waits (so the task can be cancelled mid-flight)."""

    def __init__(self, real, release):
        self.real, self.release = real, release

    def __call__(self):
        outer = self

        class Ctx:
            async def __aenter__(self_inner):
                self_inner.inner = outer.real()
                self_inner.session = await self_inner.inner.__aenter__()
                await outer.release.wait()  # never set: blocks until cancelled
                return self_inner.session

            async def __aexit__(self_inner, *exc):
                return await self_inner.inner.__aexit__(*exc)

        return Ctx()


@pytest.mark.parametrize("audit_works", [True, False])
async def test_original_http_409_is_preserved_whether_or_not_the_rejection_audit_succeeds(engine, sm, audit_works, caplog):
    caplog.set_level(logging.ERROR, logger="app.audit")
    iid, oid = await rejected_case(engine)
    p = await principal(engine, "hospital1")
    app = create_app(make_settings(to_async_url(URL)))
    audit_sm = app.state.sessionmaker if audit_works else _Broken(OperationalError("x", {}, Exception("SENTINEL-db-down")))

    @app.post("/test/respond")
    async def respond():
        try:
            async with app.state.sessionmaker() as session, session.begin():
                raise CommandRejected(409, "expired", DEFAULT_MESSAGES["expired"])
        except CommandRejected:
            await record_rejection_audit(audit_sm, p, rej(oid, code="expired"))
            raise  # the original rejection, unchanged

    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
            r = await c.post("/test/respond")
    finally:
        await app.state.engine.dispose()
    assert r.status_code == 409 and r.json() == {"code": "expired", "message": DEFAULT_MESSAGES["expired"]}
    assert len(await audit_rows(engine, oid)) == (1 if audit_works else 0)
    assert len(errors(caplog)) == (0 if audit_works else 1)


# --- actor_name comes from the database's current display_name -----------------------------------------------------------

DB_NAMES = {"dispatcher": "D. Okafor", "supervisor": "S. Lindqvist", "hospital1": "A. Rahman"}


@pytest.mark.parametrize("who,code", [("dispatcher", "incident.verified"), ("supervisor", "offer.withdrawn"), ("hospital1", "offer.accepted")])
async def test_actor_name_is_the_users_current_database_name_not_the_principals_copy(engine, sm, who, code):
    s = await build(engine, code)
    assert s["who"] == who
    stale = await principal(engine, who)  # built before the rename below, so it still carries the old name
    assert stale.display_name == DB_NAMES[who]
    await run(engine, "UPDATE users SET display_name='Renamed Person' WHERE email=:e", e=EMAILS[who])
    try:
        async with sm() as session, session.begin():
            await record_audit(session, stale, code, entity_id=s["entity"], metadata=s["meta"])
    finally:
        await run(engine, "UPDATE users SET display_name=:n WHERE email=:e", n=DB_NAMES[who], e=EMAILS[who])
    assert (await audit_rows(engine, s["entity"]))[0]["actor_name"] == "Renamed Person"


async def test_a_spoofed_display_name_on_a_principal_never_reaches_the_audit_row(engine, sm):
    s = await build(engine, "incident.verified")
    real = await principal(engine, "dispatcher")
    spoof = DispatcherPrincipal(user_id=real.user_id, display_name="Someone Else Entirely")  # right user id, invented name
    async with sm() as session, session.begin():
        await record_audit(session, spoof, "incident.verified", entity_id=s["entity"])
    assert (await audit_rows(engine, s["entity"]))[0]["actor_name"] == "D. Okafor"


async def test_rejection_audit_also_uses_the_database_name(engine, sm):
    iid, oid = await rejected_case(engine)
    real = await principal(engine, "hospital1")
    spoof = HospitalStaffPrincipal(user_id=real.user_id, display_name="Spoofed Name", hospital_id=H1)
    assert await record_rejection_audit(sm, spoof, rej(oid)) is True
    assert (await audit_rows(engine, oid))[0]["actor_name"] == "A. Rahman"


# --- decline reasons end to end ---------------------------------------------------------------------------------------------

@pytest.mark.parametrize("wire,expected", [
    ("Trauma bay occupied", "trauma_bay_occupied"), ("At ED capacity", "ed_at_capacity"),
    ("Neurosurgeon unavailable", "neurosurgeon_unavailable"), ("CT scanner offline", "ct_scanner_offline"),
    ("trauma bay occupied", "unspecified"), ("Something the hospital typed", "unspecified"), (SENTINEL, "unspecified"),
])
async def test_decline_reason_is_stored_only_as_the_mapped_enum(engine, sm, wire, expected):
    c = await offer_case(engine, "declined", "awaiting_acceptance", "hospital1", "offer.declined", reason=wire)
    async with sm() as session, session.begin():
        await record_audit(session, await principal(engine, "hospital1"), "offer.declined", entity_id=c["entity"],
                           metadata=decline_reason_metadata(wire))
    (row,) = await audit_rows(engine, c["entity"])
    assert row["metadata"] == {"origin": "human", "actor_role": "hospital_staff", "decline_reason": expected}
    assert await scalar(engine, "SELECT reason FROM offers WHERE id=:e", e=c["entity"]) == wire  # the offer keeps its own copy
    dumped = await scalar(engine, "SELECT row_to_json(a)::text FROM audit_events a WHERE entity_id=:e", e=c["entity"])
    assert wire not in dumped.replace(expected, "")  # the raw text is nowhere in the audit row (the enum value is not the raw text)


async def test_an_absent_decline_reason_stays_absent(engine, sm):
    c = await offer_case(engine, "declined", "awaiting_acceptance", "hospital1", "offer.declined")
    assert decline_reason_from_wire(None) is None
    async with sm() as session, session.begin():
        await record_audit(session, await principal(engine, "hospital1"), "offer.declined", entity_id=c["entity"],
                           metadata=decline_reason_metadata(None))
    assert (await audit_rows(engine, c["entity"]))[0]["metadata"] == {"origin": "human", "actor_role": "hospital_staff"}  # no decline_reason key


# --- optional travel_minutes ---------------------------------------------------------------------------------------------------

async def test_offer_without_travel_minutes_is_recorded_without_inventing_it(engine, sm):
    s = await build(engine, "offer.sent")
    meta = {"rank": 3, "score": 0, "response_window_sec": 15}
    async with sm() as session, session.begin():
        await record_audit(session, await principal(engine, "dispatcher"), "offer.sent", entity_id=s["entity"], metadata=meta)
    (row,) = await audit_rows(engine, s["entity"])
    assert row["metadata"] == {"origin": "human", "actor_role": "dispatcher", **meta}
    assert row["detail"] == "Rank #3 · score 0 · 15s to respond" and row["action"] == s["text"]


# --- response_seconds, level, offer.expired: the approved metadata, end to end -----------------------------------------------

@pytest.mark.parametrize("seconds", [0, 1, 86400])
async def test_offer_accepted_records_response_seconds_inside_the_bounds(engine, sm, seconds):
    s = await build(engine, "offer.accepted")
    async with sm() as session, session.begin():
        await record_audit(session, await principal(engine, "hospital1"), "offer.accepted", entity_id=s["entity"], metadata={"response_seconds": seconds})
    (row,) = await audit_rows(engine, s["entity"])
    assert row["metadata"] == {"origin": "human", "actor_role": "hospital_staff", "response_seconds": seconds}
    assert row["action"] == "Offer accepted" and row["detail"] == f"Responded in {seconds}s"


@pytest.mark.parametrize("meta", [{}, {"response_seconds": -1}, {"response_seconds": 86401}, {"response_seconds": True},
                                  {"response_seconds": "5"}, {"response_seconds": 5, "level": "ALS"},
                                  {"response_seconds": 5, "travel_minutes": 9}, {"response_seconds": 5, "response_window_sec": 90}])
async def test_offer_accepted_refuses_missing_out_of_range_or_foreign_metadata(engine, sm, meta):
    s = await build(engine, "offer.accepted")
    async with sm() as session:
        with pytest.raises(AuditError) as err:
            async with session.begin():
                await record_audit(session, await principal(engine, "hospital1"), "offer.accepted", entity_id=s["entity"], metadata=meta)
    assert err.value.reason == "invalid_metadata" and await audit_rows(engine, s["entity"]) == []


async def test_offer_expired_has_no_metadata_and_refuses_the_response_window(engine, sm):
    s = await build(engine, "offer.expired")
    async with sm() as session:
        with pytest.raises(AuditError) as err:
            async with session.begin():
                await record_audit(session, system_principal("offer_expiry"), "offer.expired", entity_id=s["entity"], metadata={"response_window_sec": 90})
    assert err.value.reason == "invalid_metadata" and await audit_rows(engine, s["entity"]) == []
    async with sm() as session, session.begin():
        await record_audit(session, system_principal("offer_expiry"), "offer.expired", entity_id=s["entity"])
    (row,) = await audit_rows(engine, s["entity"])
    assert row["metadata"] == {"origin": "automated", "system_source": "offer_expiry"}
    assert row["detail"] == "No response within window"


@pytest.mark.parametrize("level", ["ALS", "BLS"])
async def test_ambulance_assigned_records_the_optional_level_from_metadata(engine, sm, level):
    s = await build(engine, "ambulance.assigned")  # the database unit is ALS; the detail still follows the approved metadata
    async with sm() as session, session.begin():
        await record_audit(session, await principal(engine, "dispatcher"), "ambulance.assigned", entity_id=s["entity"], metadata={"level": level})
    (row,) = await audit_rows(engine, s["entity"])
    assert row["metadata"] == {"origin": "human", "actor_role": "dispatcher", "level": level} and row["detail"] == level


async def test_ambulance_assigned_without_a_level_has_no_level_and_no_detail(engine, sm):
    s = await build(engine, "ambulance.assigned")
    async with sm() as session, session.begin():
        await record_audit(session, await principal(engine, "dispatcher"), "ambulance.assigned", entity_id=s["entity"])
    (row,) = await audit_rows(engine, s["entity"])
    assert row["metadata"] == {"origin": "human", "actor_role": "dispatcher"}  # nothing read from the database or invented
    assert row["detail"] is None and row["action"] == s["text"]


@pytest.mark.parametrize("meta", [{"level": "als"}, {"level": "CCT"}, {"level": ""}, {"level": None}, {"travel_minutes": 9}, {"response_seconds": 5}])
async def test_ambulance_assigned_refuses_other_levels_and_foreign_fields(engine, sm, meta):
    s = await build(engine, "ambulance.assigned")
    async with sm() as session:
        with pytest.raises(AuditError) as err:
            async with session.begin():
                await record_audit(session, await principal(engine, "dispatcher"), "ambulance.assigned", entity_id=s["entity"], metadata=meta)
    assert err.value.reason == "invalid_metadata" and await audit_rows(engine, s["entity"]) == []


@pytest.mark.parametrize("code", ["offer.sent", "offer.auto_sent"])
async def test_travel_minutes_is_accepted_only_where_approved_and_omitted_when_absent(engine, sm, code):
    s = await build(engine, code)
    who = await who_is(engine, s["who"])
    meta = {"rank": 2, "score": 55, "response_window_sec": 60}
    async with sm() as session, session.begin():
        await record_audit(session, who, code, entity_id=s["entity"], metadata=meta)
    (row,) = await audit_rows(engine, s["entity"])
    assert "travel_minutes" not in row["metadata"] and "min travel" not in row["detail"]
    for other in ("offer.accepted", "offer.window_extended", "offer.declined"):
        o = await build(engine, other)
        async with sm() as session:
            with pytest.raises(AuditError) as err:
                async with session.begin():
                    await record_audit(session, await who_is(engine, o["who"]), other, entity_id=o["entity"], metadata={**o["meta"], "travel_minutes": 9})
        assert err.value.reason == "invalid_metadata" and await audit_rows(engine, o["entity"]) == []
