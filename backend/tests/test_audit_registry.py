"""Offline tests (no database) for T4 S3: the audit registry, legacy wording compatibility, metadata allowlists,
the authorization matrix and static guards on audit.py. Synthetic data only."""
import ast
import dataclasses
import re
from pathlib import Path

import pytest

from app import audit, principals
from app.audit import (
    AMBULANCE_STATUSES, APPROVED_COLUMNS, DEFERRED_ACTION_CODES, INCIDENT_STATUSES, OFFER_STATUSES, REGISTRY,
    REJECTION_CODE, AuditError, principal_kind, validate_metadata,
)
from app.errors import DEFAULT_MESSAGES, ERROR_STATUS
from app.models import Incident, Offer
from app.principals import (
    SYSTEM_SOURCES, CitizenPrincipal, DispatcherPrincipal, HospitalStaffPrincipal, PrincipalError, SupervisorPrincipal,
    SystemPrincipal, system_principal,
)

BACKEND = Path(__file__).resolve().parent.parent
ROOT = BACKEND.parent
APP_DIR = BACKEND / "app"
UID = "6f1d2c4a-8b3e-4f57-9a10-5c2e7d9b0a31"

# The registry approved for T4 S3 (code -> entity, origin). Written out here on purpose: a change must be deliberate.
APPROVED = {
    "incident.verified": ("incident", "human"),
    "incident.escalated": ("incident", "human"),
    "offer.sent": ("offer", "human"),
    "offer.auto_sent": ("offer", "automated"),
    "offer.fallback_exhausted": ("incident", "automated"),
    "offer.accepted": ("offer", "human"),
    "offer.declined": ("offer", "human"),
    "offer.withdrawn": ("offer", "human"),
    "offer.expired": ("offer", "automated"),
    "offer.window_extended": ("offer", "human"),
    "offer.response_rejected": ("offer", "human"),
    "ambulance.assigned": ("ambulance", "human"),
    "incident.unit_mobilised": ("incident", "human"),
    "incident.unit_on_scene": ("incident", "human"),
    "incident.transport_started": ("incident", "human"),
    "incident.arrival_confirmed": ("incident", "human"),
    "incident.closed": ("incident", "human"),
}
DEFERRED = {"settings.auto_fallback_changed", "incident.reported", "incident.triaged", "incident.duplicate_flagged"}
OPS = {"dispatcher", "supervisor"}
# Authorization matrix: which principal kinds may record each action.
MATRIX = {
    "incident.verified": OPS, "incident.escalated": OPS, "offer.sent": OPS, "offer.withdrawn": OPS,
    "offer.window_extended": OPS, "ambulance.assigned": OPS, "incident.unit_mobilised": OPS,
    "incident.unit_on_scene": OPS, "incident.transport_started": OPS,
    "offer.auto_sent": {"system:matching_engine"}, "offer.fallback_exhausted": {"system:matching_engine"},
    "offer.expired": {"system:offer_expiry"},
    "offer.accepted": {"hospital_staff"}, "offer.declined": {"hospital_staff"}, "offer.response_rejected": {"hospital_staff"},
    "incident.arrival_confirmed": OPS | {"hospital_staff"}, "incident.closed": OPS | {"hospital_staff"},
}


# --- registry shape -----------------------------------------------------------------------------------------------

def test_exactly_the_17_approved_actions_are_registered():
    assert len(REGISTRY) == 17
    assert {code: (a.entity_type, a.origin) for code, a in REGISTRY.items()} == APPROVED
    assert all(code == a.code for code, a in REGISTRY.items())


def test_four_deferred_actions_stay_unregistered():
    assert DEFERRED_ACTION_CODES == DEFERRED
    assert not DEFERRED & set(REGISTRY)


@pytest.mark.parametrize("code", sorted(DEFERRED))
async def test_recording_a_deferred_action_is_refused_as_unknown(code):
    with pytest.raises(AuditError) as err:
        await audit.record_audit(None, system_principal("matching_engine"), code, entity_id="inc-1")  # refused before any use
    assert err.value.reason == "unknown_action"


def test_codes_satisfy_the_database_action_code_constraint_and_entities_are_allowed():
    pattern = re.compile(r"^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$")
    for code, a in REGISTRY.items():
        assert pattern.match(code) and len(code) <= 64
        assert a.entity_type in {"incident", "offer", "ambulance"}
        assert a.tone in {"emergency", "warning", "success", "info", "neutral"}


def test_origin_matches_who_may_write():
    for a in REGISTRY.values():
        system_kinds = {k for k in a.allowed if k.startswith("system:")}
        if a.origin == "automated":
            assert a.allowed == system_kinds and system_kinds
        else:
            assert not system_kinds


def test_authorization_matrix_is_exact():
    assert {code: set(a.allowed) for code, a in REGISTRY.items()} == MATRIX


# --- system principals --------------------------------------------------------------------------------------------

def test_system_sources_and_display_names():
    assert SYSTEM_SOURCES == {"matching_engine": "Matching engine", "offer_expiry": "Offer expiry", "triage_rules": "Triage rules"}
    p = system_principal("offer_expiry")
    assert (p.audit_actor, p.audit_actor_name, p.audit_actor_user_id) == ("system", "Offer expiry", None)


def test_each_system_source_is_limited_to_its_actions():
    by_source = {s: {c for c, a in REGISTRY.items() if f"system:{s}" in a.allowed} for s in SYSTEM_SOURCES}
    assert by_source == {
        "matching_engine": {"offer.auto_sent", "offer.fallback_exhausted"},
        "offer_expiry": {"offer.expired"},
        "triage_rules": set(),  # reserved; no S3 action uses it
    }


@pytest.mark.parametrize("bad", ["", "Matching engine", "matching_engine ", "MATCHING_ENGINE", None, 3, "sweeper"])
def test_unknown_system_sources_fail_closed(bad):
    with pytest.raises(PrincipalError) as err:
        system_principal(bad)
    assert "sweeper" not in str(err.value)


def test_system_principal_is_immutable_and_has_no_serialisation_or_identity_fields():
    p = system_principal("matching_engine")
    assert [f.name for f in dataclasses.fields(p)] == ["source"]
    with pytest.raises(dataclasses.FrozenInstanceError):
        p.source = "offer_expiry"  # type: ignore[misc]
    for name in ("as_dict", "asdict", "to_dict", "dict", "json", "model_dump", "__dict__", "user_id", "hospital_id"):
        assert not hasattr(p, name), name


def test_principal_kinds():
    assert principal_kind(DispatcherPrincipal(user_id=UID, display_name="D")) == "dispatcher"
    assert principal_kind(SupervisorPrincipal(user_id=UID, display_name="S")) == "supervisor"
    assert principal_kind(HospitalStaffPrincipal(user_id=UID, display_name="H", hospital_id="hsp-x")) == "hospital_staff"
    assert principal_kind(system_principal("offer_expiry")) == "system:offer_expiry"
    assert principal_kind(CitizenPrincipal(incident_id="INC-1")) is None  # citizens never write audit events in S3
    assert principal_kind("dispatcher") is None and principal_kind(None) is None


class _FakeDispatcher(DispatcherPrincipal):  # a subclass that tries to ride on an approved type
    pass


class _FakeSystem(SystemPrincipal):
    pass


class _DuckPrincipal:
    audit_actor, audit_actor_name, audit_actor_user_id, user_id = "dispatcher", "Duck", UID, UID


def test_only_the_exact_approved_principal_types_have_a_kind():
    assert principal_kind(_FakeDispatcher(user_id=UID, display_name="D")) is None
    assert principal_kind(_FakeSystem(source="matching_engine")) is None
    assert principal_kind(_DuckPrincipal()) is None
    forged = system_principal("matching_engine")
    object.__setattr__(forged, "source", "not-a-source")  # built around the validating constructor
    assert principal_kind(forged) is None


@pytest.mark.parametrize("who", [_FakeDispatcher(user_id=UID, display_name="D"), _FakeSystem(source="matching_engine"), _DuckPrincipal()])
async def test_look_alike_principals_cannot_write_audit_events(who):
    with pytest.raises(AuditError) as err:
        await audit.record_audit(_OpenTransaction(), who, "incident.verified", entity_id="inc-1")
    assert err.value.reason == "not_permitted"


@pytest.mark.parametrize("falsy", [[], "", 0, False, (), set()])
async def test_falsy_but_invalid_metadata_fails_closed_instead_of_becoming_empty(falsy):
    with pytest.raises(AuditError) as err:
        await audit.record_audit(_OpenTransaction(), DispatcherPrincipal(user_id=UID, display_name="D"), "incident.verified",
                                 entity_id="inc-1", metadata=falsy)
    assert err.value.reason == "invalid_metadata"


def test_system_principal_is_built_only_inside_principals_py():
    offenders = []
    for path in (p for p in APP_DIR.rglob("*.py") if p.name != "principals.py"):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(node, ast.Call):
                f = node.func
                called = f.id if isinstance(f, ast.Name) else f.attr if isinstance(f, ast.Attribute) else None
                if called == "SystemPrincipal":
                    offenders.append(f"{path.name}:{node.lineno}")
    assert offenders == []


# --- statuses (expected-state checks) -----------------------------------------------------------------------------

def _ts_union(name: str) -> set[str]:
    source = (ROOT / "lib/dispatch/types.ts").read_text(encoding="utf-8")
    block = re.search(rf"export type {name} =((?:\s*\|?\s*'[a-z_]+')+)", source)
    assert block, name
    return set(re.findall(r"'([a-z_]+)'", block.group(1)))


def _check_values(model, column: str) -> set[str]:
    for c in model.__table__.constraints:
        text = str(getattr(c, "sqltext", ""))
        if text.startswith(f"{column} IN"):
            return set(re.findall(r"'([a-z_]+)'", text))
    raise AssertionError(column)


def test_status_sets_match_the_database_and_the_frontend_contract():
    assert INCIDENT_STATUSES == _check_values(Incident, "status") == _ts_union("IncidentStatus")
    assert OFFER_STATUSES == _check_values(Offer, "status") == _ts_union("OfferStatus")
    assert AMBULANCE_STATUSES == _ts_union("AmbulanceStatus")  # no database CHECK on ambulances.status


def test_expected_states_only_use_real_status_values():
    for a in REGISTRY.values():
        e = a.expect
        assert (e.incident_status or set()) <= INCIDENT_STATUSES
        assert (e.offer_status or set()) <= OFFER_STATUSES
        assert (e.ambulance_status or set()) <= AMBULANCE_STATUSES


def test_every_action_except_rejection_declares_an_expected_state():
    for code, a in REGISTRY.items():
        assert (a.expect != audit.Expect()) is (code != REJECTION_CODE), code


# --- legacy wording preserved exactly -----------------------------------------------------------------------------

def _frontend(name: str) -> str:
    path = ROOT / "lib/dispatch" / name
    if not path.exists():
        pytest.skip("frontend sources not present next to backend/")
    return path.read_text(encoding="utf-8")


def _literals(source: str) -> set[str]:
    found = re.findall(r"`([^`]*)`", source) + re.findall(r"'([^'\n]*)'", source)
    return {re.sub(r"\$\{[^{}]*\}", "{}", s) for s in found}


def _norm(template: str) -> str:
    return re.sub(r"\{[a-z_]+\}", "{}", template)


def test_every_registered_action_text_is_an_exact_workflow_ts_string():
    literals = _literals(_frontend("workflow.ts"))
    for code, a in REGISTRY.items():
        for variant, text in a.texts.items():
            assert _norm(text) in literals, (code, variant)


def test_fixed_detail_strings_are_exact_workflow_ts_strings():
    literals = _literals(_frontend("workflow.ts"))
    checked = 0
    for a in REGISTRY.values():
        if a.detail and not a.detail.startswith("{") and a.code != "offer.accepted":
            assert _norm(a.detail) in literals, a.code
            checked += 1
    assert checked == 5  # escalated, offer.sent, offer.auto_sent, fallback_exhausted, expired
    # offer.accepted keeps the legacy "Responded in Ns" shape (workflow.ts builds it from a template literal), with the approved
    # `response_seconds` as N. The legacy " · <responder>" suffix is not carried: the responder is not an approved metadata field.
    assert "`Responded in ${" in _frontend("workflow.ts")
    assert REGISTRY["offer.accepted"].detail == "Responded in {response_seconds}s"
    assert set(REGISTRY["offer.accepted"].metadata) == {"response_seconds"}
    # ambulance.assigned: the level is optional metadata; with no level there is no detail at all (nothing invented).
    assert REGISTRY["ambulance.assigned"].detail == "{level}" and REGISTRY["ambulance.assigned"].detail_without == {"level": ""}
    assert not REGISTRY["offer.expired"].metadata  # offer.expired carries no metadata
    assert _norm(REGISTRY["offer.sent"].detail_without["travel_minutes"]) == "Rank #{} · score {} · {}s to respond"  # optional-field variant


def test_the_five_ambulance_step_texts_equal_the_advance_table():
    source = _frontend("workflow.ts")
    advance = re.findall(r"audit: '([^']+)'", source)
    assert advance == [
        REGISTRY["incident.unit_mobilised"].texts["default"], REGISTRY["incident.unit_on_scene"].texts["default"],
        REGISTRY["incident.transport_started"].texts["default"], REGISTRY["incident.arrival_confirmed"].texts["default"],
        REGISTRY["incident.closed"].texts["default"],
    ]


def test_citizen_tracking_still_recognises_the_backend_wording():
    """lib/dispatch/citizen.ts finds timeline steps by exact action text; the backend must keep producing those strings."""
    source = _frontend("citizen.ts")
    assert "action === 'Unit mobilised to scene'" in source and "action === 'Unit arrived on scene'" in source
    assert "action.startsWith('Unit ') && action.endsWith(' assigned')" in source
    assert REGISTRY["incident.unit_mobilised"].texts["default"] == "Unit mobilised to scene"
    assert REGISTRY["incident.unit_on_scene"].texts["default"] == "Unit arrived on scene"
    rendered = REGISTRY["ambulance.assigned"].texts["default"].format_map({"call_sign": "A-09"})
    assert rendered == "Unit A-09 assigned" and rendered.startswith("Unit ") and rendered.endswith(" assigned")


def test_rejection_variants_and_expiry_wording():
    r = REGISTRY[REJECTION_CODE].texts
    assert r == {"default": "Response from {hospital} rejected", "late": "Late acceptance from {hospital} rejected"}
    assert REGISTRY["offer.expired"].texts["default"] == "Offer to {hospital} expired"


# --- metadata allowlists ------------------------------------------------------------------------------------------

GOOD = {
    "offer.sent": {"rank": 1, "score": 88, "travel_minutes": 9, "response_window_sec": 90},
    "offer.auto_sent": {"rank": 99, "score": 0, "response_window_sec": 15},  # travel_minutes is optional
    "offer.accepted": {"response_seconds": 5},
    "offer.declined": {"decline_reason": "ed_at_capacity"},
    "offer.window_extended": {"seconds": 30},
    "offer.expired": {},
    "ambulance.assigned": {"level": "BLS"},
    REJECTION_CODE: {"response": "accepted", "rejection_code": "expired"},
    "incident.verified": {},
}


@pytest.mark.parametrize("code,meta", GOOD.items())
def test_valid_metadata_is_accepted_unchanged(code, meta):
    assert validate_metadata(REGISTRY[code], meta) == meta


def test_metadata_allowlists_contain_no_free_text_and_no_sensitive_keys():
    forbidden = ("note", "name", "crew", "phone", "address", "email", "token", "key", "password", "ip", "text")
    for code, a in REGISTRY.items():
        for key, spec in a.metadata.items():
            assert spec.kind in {"int", "bool", "enum"}, (code, key)
            assert not any(w in key.split("_") for w in forbidden), (code, key)
            assert key not in audit.RESERVED_METADATA, (code, key)  # origin / actor_role / system_source belong to the writer


@pytest.mark.parametrize("code,meta", [
    ("offer.sent", {"rank": 1, "score": 88, "travel_minutes": 9, "response_window_sec": 90, "extra": 1}),  # unknown key
    ("offer.sent", {"rank": 1, "score": 88, "travel_minutes": 9}),  # missing required
    ("offer.sent", {"rank": True, "score": 88, "travel_minutes": 9, "response_window_sec": 90}),  # bool is not an int
    ("offer.sent", {"rank": 1, "score": 88, "travel_minutes": 9, "response_window_sec": 14}),  # below hospital minimum
    ("offer.sent", {"rank": "1", "score": 88, "travel_minutes": 9, "response_window_sec": 90}),
    ("offer.declined", {"reason": "free text"}),  # raw decline text can never enter audit metadata
    ("offer.declined", {"reason_provided": True}),  # the earlier boolean was not the approved design and is gone
    ("offer.accepted", {}),  # response_seconds is required
    ("offer.accepted", {"response_seconds": -1}), ("offer.accepted", {"response_seconds": 86401}),
    ("offer.accepted", {"response_seconds": True}), ("offer.accepted", {"response_seconds": "5"}), ("offer.accepted", {"response_seconds": 5.0}),
    ("offer.accepted", {"response_seconds": None}),
    ("offer.accepted", {"response_seconds": 5, "level": "ALS"}),  # a field of another event is not accepted here
    ("offer.accepted", {"response_seconds": 5, "travel_minutes": 9}),
    ("offer.accepted", {"response_seconds": 5, "response_window_sec": 90}),
    ("ambulance.assigned", {"level": "als"}), ("ambulance.assigned", {"level": "CCT"}), ("ambulance.assigned", {"level": ""}),
    ("ambulance.assigned", {"level": None}), ("ambulance.assigned", {"level": ["ALS"]}),
    ("ambulance.assigned", {"level": "ALS", "response_seconds": 5}), ("ambulance.assigned", {"travel_minutes": 9}),
    ("offer.expired", {"response_window_sec": 90}),  # offer.expired has no metadata: the window is neither required nor stored
    ("offer.expired", {"response_seconds": 5}), ("offer.expired", {"level": "ALS"}),
    ("offer.sent", {"rank": 1, "score": 88, "travel_minutes": 9, "response_window_sec": 90, "response_seconds": 5}),
    ("offer.sent", {"rank": 1, "score": 88, "travel_minutes": 9, "response_window_sec": 90, "level": "ALS"}),
    ("offer.auto_sent", {"rank": 1, "score": 88, "response_window_sec": 90, "level": "BLS"}),
    ("offer.window_extended", {"seconds": 30, "travel_minutes": 9}),
    ("offer.declined", {"decline_reason": "unspecified", "response_seconds": 5}),
    ("offer.window_extended", {"extension_seconds": 30}),  # the approved key is `seconds`; no silent substitution
    ("offer.window_extended", {"seconds": 301}),
    (REJECTION_CODE, {"rejection_code": "unknown_offer", "response": "accepted"}),  # 404s are never audited
    (REJECTION_CODE, {"rejection_code": "not_applicable", "response": "accepted"}),  # not in the approved rejection set
    (REJECTION_CODE, {"rejection_code": "conflict", "response": "accepted"}),
    (REJECTION_CODE, {"rejection_code": "expired", "response": "withdrawn"}),
    (REJECTION_CODE, {"rejection_code": "expired"}),  # response is required
    (REJECTION_CODE, {"response": "accepted"}),  # rejection_code is required
    (REJECTION_CODE, {"rejection_code": "expired", "response": "accepted", "late": True}),  # `late` is derived, not supplied
    ("incident.verified", {"detail": "x"}),
])
def test_invalid_metadata_is_refused_with_a_fixed_reason(code, meta):
    with pytest.raises(AuditError) as err:
        validate_metadata(REGISTRY[code], meta)
    assert err.value.reason == "invalid_metadata" and str(err.value) == "invalid_metadata"


@pytest.mark.parametrize("value", [None, [], "x", 3])
def test_metadata_must_be_a_dict(value):
    with pytest.raises(AuditError):
        validate_metadata(REGISTRY["incident.verified"], value)


@pytest.mark.parametrize("code", sorted(REGISTRY))
@pytest.mark.parametrize("key", sorted(audit.RESERVED_METADATA))
def test_callers_can_never_supply_or_override_writer_metadata(code, key):
    for value in ("human", "automated", "dispatcher", "matching_engine", 1, None):
        with pytest.raises(AuditError) as err:
            validate_metadata(REGISTRY[code], {key: value})
        assert err.value.reason == "invalid_metadata"


def test_reserved_metadata_names_are_exactly_the_three_writer_fields():
    assert audit.RESERVED_METADATA == {"origin", "actor_role", "system_source"}


def test_size_limit_is_measured_like_the_database_does():
    """octet_length(metadata::text): jsonb text has ', ' and ': ' separators and keeps multibyte characters as UTF-8 bytes."""
    audit.check_size({"k": "x" * (audit.MAX_METADATA_BYTES - len('{"k": ""}'))})  # exactly at the limit
    with pytest.raises(AuditError):
        audit.check_size({"k": "x" * (audit.MAX_METADATA_BYTES - len('{"k": ""}') + 1)})
    with pytest.raises(AuditError):
        audit.check_size({"k": "é" * 1025})  # 2050 bytes in UTF-8


def test_the_largest_valid_metadata_plus_injected_fields_always_fits():
    for code, a in REGISTRY.items():
        biggest = {}
        for name, spec in a.metadata.items():
            biggest[name] = spec.hi if spec.kind == "int" else True if spec.kind == "bool" else max(spec.values, key=len)
        audit.check_size({"origin": "automated", "system_source": "matching_engine", "actor_role": "hospital_staff", **biggest})


def test_rejection_reasons_are_exactly_the_three_approved_codes_with_fixed_messages():
    assert audit.REJECTION_REASONS == {"already_responded", "expired", "destination_taken"}
    assert not audit.REJECTION_REASONS & {"not_applicable", "conflict"}
    assert audit.REJECTION_RESPONSES == {"accepted", "declined"}
    assert audit.REJECTION_REASONS <= {c for c, s in ERROR_STATUS.items() if s == 409}
    assert audit.REJECTION_REASONS <= set(DEFAULT_MESSAGES)


# --- static guards on audit.py ------------------------------------------------------------------------------------

_SOURCE = (APP_DIR / "audit.py").read_text(encoding="utf-8")
_TREE = ast.parse(_SOURCE)
_MODEL_TABLE = {"Incident": "incidents", "Offer": "offers", "Ambulance": "ambulances", "Hospital": "hospitals", "UserRow": "users"}


def test_only_approved_columns_are_referenced():
    used: dict[str, set[str]] = {t: set() for t in APPROVED_COLUMNS}
    for node in ast.walk(_TREE):
        if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id in _MODEL_TABLE:
            used[_MODEL_TABLE[node.value.id]].add(node.attr)
    assert all(used[t] <= APPROVED_COLUMNS[t] for t in used), used
    assert used["users"] and used["offers"]
    # Sensitive columns are never referenced as identifiers or attributes (docstrings and comments may name them).
    identifiers = {n.attr for n in ast.walk(_TREE) if isinstance(n, ast.Attribute)} | {n.id for n in ast.walk(_TREE) if isinstance(n, ast.Name)}
    sensitive = {"reporter_phone", "reporter_name", "citizen_notes", "password_hash", "email", "crew", "tracking_token_hash",
                 "report_key", "details", "address", "initials", "role_label"}
    assert not identifiers & sensitive


def _function(name: str) -> ast.AsyncFunctionDef:
    return next(n for n in ast.walk(_TREE) if isinstance(n, ast.AsyncFunctionDef) and n.name == name)


def test_in_transaction_writer_never_controls_the_transaction():
    for fn in ("_write", "record_audit"):
        calls = {n.func.attr for n in ast.walk(_function(fn)) if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute)}
        assert not calls & {"commit", "rollback", "begin", "begin_nested", "close", "execute_raw", "invalidate"}, fn
        assert "flush" in calls or fn == "record_audit"


def test_rejection_writer_never_swallows_cancellation_and_logs_only_a_reason_code():
    fn = _function("record_rejection_audit")
    handlers = [h for n in ast.walk(fn) if isinstance(n, ast.Try) for h in n.handlers]
    assert any(isinstance(h.type, ast.Attribute) and h.type.attr == "CancelledError" for h in handlers)
    cancelled = next(h for h in handlers if isinstance(h.type, ast.Attribute) and h.type.attr == "CancelledError")
    assert any(isinstance(s, ast.Raise) and s.exc is None for s in cancelled.body)  # bare re-raise
    # Cancellation handler comes BEFORE the broad handler.
    assert handlers.index(cancelled) < next(i for i, h in enumerate(handlers) if getattr(h.type, "id", None) == "Exception")
    logs = [n for n in ast.walk(_TREE) if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.value.__class__ is ast.Name
            and n.func.value.id == "logger"]
    assert len(logs) == 1 and logs[0].func.attr == "error"
    assert [type(a).__name__ for a in logs[0].args] == ["Constant", "Name"] and not logs[0].keywords  # no exc_info, no exception text
    assert logs[0].args[1].id == "reason"


def test_authorization_never_uses_isinstance_on_principals():
    """Exact-type checks only: isinstance would let a subclass or mock impersonate an approved principal."""
    for node in ast.walk(_TREE):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "isinstance" and len(node.args) == 2:
            second = node.args[1]
            names = {n.id for n in ast.walk(second) if isinstance(n, ast.Name)}
            assert not names & {"DispatcherPrincipal", "SupervisorPrincipal", "HospitalStaffPrincipal", "SystemPrincipal", "Principal"}, node.lineno


def test_audit_module_imports_no_framework_token_or_request_code():
    imported = set()
    for node in ast.walk(_TREE):
        if isinstance(node, ast.Import):
            imported |= {a.name.split(".")[0] for a in node.names}
        elif isinstance(node, ast.ImportFrom):
            imported.add((node.module or "").split(".")[0] if node.level == 0 else "." + (node.module or ""))
    assert imported == {"asyncio", "json", "logging", "re", "dataclasses", "sqlalchemy", ".db", ".errors", ".models", ".principals"}


def test_principals_module_still_has_the_same_imports():
    tree = ast.parse((APP_DIR / "principals.py").read_text(encoding="utf-8"))
    imported = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported |= {a.name.split(".")[0] for a in node.names}
        elif isinstance(node, ast.ImportFrom):
            imported.add((("." * node.level) + (node.module or "")))
    assert imported == {"re", "uuid", "dataclasses", "typing", ".security"}
    assert principals.SystemPrincipal is SystemPrincipal


# --- origin is enforced independently of the matrix (defence in depth) ------------------------------------------------

class _OpenTransaction:
    """Stands in for a session inside a transaction. Any database use fails, proving the refusal happens before it."""

    def in_transaction(self) -> bool:
        return True

    def __getattr__(self, name):
        raise AssertionError("the database must not be touched")


@pytest.mark.parametrize("code,wrong", [
    ("incident.verified", "matching_engine"),  # human action offered to an automated principal
    ("offer.expired", "dispatcher"),  # automated action offered to a human principal
])
async def test_origin_is_enforced_even_if_the_matrix_were_widened(monkeypatch, code, wrong):
    action = REGISTRY[code]
    widened = dataclasses.replace(action, allowed=action.allowed | {"system:matching_engine", "dispatcher"})
    monkeypatch.setitem(REGISTRY, code, widened)
    who = system_principal(wrong) if wrong == "matching_engine" else DispatcherPrincipal(user_id=UID, display_name="D")
    with pytest.raises(AuditError) as err:
        await audit.record_audit(_OpenTransaction(), who, code, entity_id="inc-1", metadata={})
    assert err.value.reason == "not_permitted"


# --- approved metadata contract (T4 S3), written out from the specification, not read from the implementation --------------

DECLINE_ENUM = {"trauma_bay_occupied", "ed_at_capacity", "neurosurgeon_unavailable", "ct_scanner_offline", "unspecified"}
OFFER_FIELDS = {
    "rank": ("int", 1, 99, True), "score": ("int", 0, 100, True), "travel_minutes": ("int", 2, 600, False),
    "response_window_sec": ("int", 15, 600, True),
}
APPROVED_METADATA = {
    "offer.sent": OFFER_FIELDS,
    "offer.auto_sent": OFFER_FIELDS,
    "offer.accepted": {"response_seconds": ("int", 0, 86400, True)},
    "offer.declined": {"decline_reason": ("enum", DECLINE_ENUM, False)},
    "ambulance.assigned": {"level": ("enum", {"ALS", "BLS"}, False)},
    "offer.window_extended": {"seconds": ("int", 1, 300, True)},
    REJECTION_CODE: {"response": ("enum", {"accepted", "declined"}, True),
                     "rejection_code": ("enum", {"already_responded", "expired", "destination_taken"}, True)},
}


def _shape(spec: audit.MetaField):
    if spec.kind == "int":
        return ("int", spec.lo, spec.hi, spec.required)
    return (spec.kind, set(spec.values), spec.required)


def test_every_metadata_allowlist_is_exactly_the_approved_one():
    for code, action in REGISTRY.items():
        assert {name: _shape(spec) for name, spec in action.metadata.items()} == APPROVED_METADATA.get(code, {}), code


def test_rejection_metadata_schema_is_separate_from_ordinary_offer_metadata():
    rejection = set(REGISTRY[REJECTION_CODE].metadata)
    ordinary = set().union(*(set(a.metadata) for c, a in REGISTRY.items() if c != REJECTION_CODE))
    assert rejection == {"response", "rejection_code"} and not rejection & ordinary


def test_each_field_exists_only_on_the_events_it_is_approved_for():
    carriers = {}
    for code, action in REGISTRY.items():
        for name in action.metadata:
            carriers.setdefault(name, set()).add(code)
    assert carriers["response_seconds"] == {"offer.accepted"}
    assert carriers["level"] == {"ambulance.assigned"}
    assert carriers["travel_minutes"] == {"offer.sent", "offer.auto_sent"}
    assert carriers["response_window_sec"] == {"offer.sent", "offer.auto_sent"}  # not offer.expired
    assert carriers["seconds"] == {"offer.window_extended"}
    assert carriers["decline_reason"] == {"offer.declined"}
    assert REGISTRY["offer.expired"].metadata == {}


def test_travel_minutes_is_optional_and_never_defaulted():
    meta = {"rank": 2, "score": 70, "response_window_sec": 60}
    for code in ("offer.sent", "offer.auto_sent"):
        assert validate_metadata(REGISTRY[code], meta) == meta  # no travel_minutes key appears, no fallback value is invented


def test_ambulance_level_is_optional_and_never_defaulted():
    assert validate_metadata(REGISTRY["ambulance.assigned"], {}) == {}
    for value in ("ALS", "BLS"):
        assert validate_metadata(REGISTRY["ambulance.assigned"], {"level": value}) == {"level": value}


INT_FIELDS = [(code, name, spec) for code, fields in APPROVED_METADATA.items() for name, spec in fields.items() if spec[0] == "int"]


def _valid_for(code: str) -> dict:
    return {name: (spec[1] if spec[0] == "int" else sorted(spec[1])[0]) for name, spec in APPROVED_METADATA.get(code, {}).items() if spec[-1]}


@pytest.mark.parametrize("code,name,spec", INT_FIELDS, ids=lambda v: v if isinstance(v, str) else "")
def test_integer_bounds_are_inclusive_and_exact(code, name, spec):
    _, lo, hi, _ = spec
    action = REGISTRY[code]
    for ok in (lo, hi):
        assert validate_metadata(action, {**_valid_for(code), name: ok})[name] == ok
    for bad in (lo - 1, hi + 1, -1, 10**9, True, False, "1", 1.0, None):
        if bad in (lo, hi) and type(bad) is int:
            continue
        with pytest.raises(AuditError):
            validate_metadata(action, {**_valid_for(code), name: bad})


@pytest.mark.parametrize("code", sorted(APPROVED_METADATA))
def test_required_fields_are_required_and_optional_fields_are_optional(code):
    action = REGISTRY[code]
    for name, spec in APPROVED_METADATA[code].items():
        without = {k: v for k, v in _valid_for(code).items() if k != name}
        if spec[-1]:
            with pytest.raises(AuditError):
                validate_metadata(action, without)
        else:
            assert validate_metadata(action, without) == without


@pytest.mark.parametrize("value", sorted(DECLINE_ENUM))
def test_each_approved_decline_reason_value_is_accepted(value):
    assert validate_metadata(REGISTRY["offer.declined"], {"decline_reason": value}) == {"decline_reason": value}


def test_decline_reason_is_optional_and_never_defaulted():
    assert validate_metadata(REGISTRY["offer.declined"], {}) == {}
    assert audit.decline_reason_metadata(None) == {}  # absent stays absent: no automatic "unspecified"


@pytest.mark.parametrize("bad", ["Trauma bay occupied", "trauma bay occupied", "At ED capacity", "other", "", " unspecified", "UNSPECIFIED",
                                 "free text from a hospital", None, 5, ["unspecified"]])
def test_only_the_five_enum_values_are_valid_decline_reasons_raw_text_never_is(bad):
    with pytest.raises(AuditError) as err:
        validate_metadata(REGISTRY["offer.declined"], {"decline_reason": bad})
    assert str(err.value) == "invalid_metadata"


# --- decline-reason mapping: exact, from the four constants in lib/dispatch/workflow.ts -----------------------------------

def test_the_four_wire_strings_are_exactly_the_decline_reasons_in_workflow_ts():
    source = _frontend("workflow.ts")
    block = re.search(r"export const DECLINE_REASONS = \[(.*?)\]", source, re.S)
    assert block
    constants = re.findall(r"'([^'\n]*)'", block.group(1))
    assert constants == ["Trauma bay occupied", "At ED capacity", "Neurosurgeon unavailable", "CT scanner offline"]
    assert list(audit.DECLINE_WIRE_TO_ENUM) == constants  # same four, same order, nothing added


@pytest.mark.parametrize("wire,enum", [
    ("Trauma bay occupied", "trauma_bay_occupied"), ("At ED capacity", "ed_at_capacity"),
    ("Neurosurgeon unavailable", "neurosurgeon_unavailable"), ("CT scanner offline", "ct_scanner_offline"),
])
def test_exact_wire_text_maps_to_its_enum_value(wire, enum):
    assert audit.decline_reason_from_wire(wire) == enum
    assert audit.decline_reason_metadata(wire) == {"decline_reason": enum}


@pytest.mark.parametrize("text", [
    "trauma bay occupied", "TRAUMA BAY OCCUPIED", " Trauma bay occupied", "Trauma bay occupied ", "Trauma bay occupied.",
    "Trauma  bay occupied", "At ED capacity (full)", "CT scanner", "", " ", "Other reason", "unspecified", "ed_at_capacity",
    "SENTINEL-free-text-decline-reason", "Trauma bay occupied\n", "Trauma bay occupied\u200b",
])
def test_any_other_text_maps_to_unspecified_with_no_fuzzy_matching(text):
    assert audit.decline_reason_from_wire(text) == "unspecified"
    assert audit.decline_reason_metadata(text) == {"decline_reason": "unspecified"}  # and the text itself is gone


@pytest.mark.parametrize("not_text", [5, 1.5, b"Trauma bay occupied", ["At ED capacity"], {"a": 1}, True])
def test_non_string_decline_values_fail_closed(not_text):
    with pytest.raises(AuditError):
        audit.decline_reason_from_wire(not_text)


def test_mapped_output_never_contains_the_raw_text():
    raw = "SENTINEL-free-text-decline-reason"
    assert raw not in repr(audit.decline_reason_metadata(raw))
    assert audit.DECLINE_REASONS == DECLINE_ENUM


# --- RejectionAudit: approved shape ---------------------------------------------------------------------------------------

def test_rejection_audit_has_exactly_the_approved_fields():
    from app.errors import CommandRejected, RejectionAudit

    assert [f.name for f in dataclasses.fields(RejectionAudit)] == ["action_code", "entity_id", "incident_id", "hospital_id", "metadata"]
    for gone in ("actor", "actor_name", "actor_user_id", "action", "detail", "tone"):
        assert gone not in {f.name for f in dataclasses.fields(RejectionAudit)}
    assert [f.name for f in dataclasses.fields(CommandRejected)] == ["status", "code", "message", "audit"]  # S1/S2 contract unchanged
