"""Audit action registry and writer (T4 S3).

What this module does
- `REGISTRY` holds exactly 17 audit actions (code, entity, origin, who may record it, state it expects, legacy wording,
  allowed metadata). Four codes are deliberately NOT registered yet (`DEFERRED_ACTION_CODES`).
- `record_audit` writes one `audit_events` row INSIDE the caller's open transaction. It never begins, commits or rolls back,
  so the audit row and the business change succeed or fail together.
- `record_rejection_audit` writes the audit row for a refused (HTTP 409) hospital response in its OWN short transaction,
  because the business transaction has rolled back by then. It never raises (except cancellation) and never changes the
  caller's HTTP response: on any failure it logs one ERROR line and returns False.

Trust rules
- Identity comes only from a `Principal`. Hospital, incident, entity type, display names and call signs are read from the
  database, never from the caller. A hospital principal is checked against the database row it claims to own.
- Queries select only the columns listed in `APPROVED_COLUMNS`. Nothing else (notes, phones, crew names, decline reasons) is read.
- Metadata is allowlisted per action (booleans, bounded integers and fixed enum values only; no free text). The writer injects
  `origin` plus `actor_role` (human) or `system_source` (automated); callers can never supply or override those. The audit row's
  `actor_name` for a human is the user's CURRENT `display_name` read from the database, never the principal's copy.
- Every human principal is re-verified against the database inside the audit transaction (exists, active, role matches the
  principal type, hospital matches for hospital staff) before any row is written. A Python object is never trusted by itself.
- Errors and log lines carry fixed reason codes only: no ids, SQL, parameters or free text.
"""

import asyncio
import json
import logging
import re
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from .db import db_now
from .errors import DEFAULT_MESSAGES, RejectionAudit
from .models import Ambulance, AuditEvent, Hospital, Incident, Offer
from .models import User as UserRow
from .principals import (
    SYSTEM_SOURCES, DispatcherPrincipal, HospitalStaffPrincipal, Principal, SupervisorPrincipal, SystemPrincipal,
)

logger = logging.getLogger("app.audit")

# Status values, verified against the database CHECK constraints (incidents, offers) and `lib/dispatch/types.ts`
# (ambulances have no database CHECK; the frontend union and the seed use these seven).
INCIDENT_STATUSES = frozenset({
    "reported", "verified", "awaiting_acceptance", "destination_confirmed", "ambulance_assigned",
    "en_route_scene", "on_scene", "transporting", "arrived", "closed",
})
OFFER_STATUSES = frozenset({"pending", "accepted", "declined", "expired", "withdrawn"})
AMBULANCE_STATUSES = frozenset({
    "available", "assigned", "en_route_scene", "on_scene", "transporting", "at_hospital", "out_of_service",
})

# The only columns this module ever selects. `test_audit_registry.py` and `test_audit_db.py` check the SQL it emits against this table.
APPROVED_COLUMNS: dict[str, frozenset[str]] = {
    "incidents": frozenset({"id", "status", "escalated", "destination_hospital_id", "ambulance_id"}),
    "offers": frozenset({"id", "incident_id", "hospital_id", "status"}),
    "ambulances": frozenset({"id", "status", "incident_id", "call_sign"}),
    "hospitals": frozenset({"id", "name"}),
    "users": frozenset({"id", "display_name", "role", "hospital_id", "active"}),
}

_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
# Metadata keys owned by the writer. A caller may never supply them, and no action may declare them.
RESERVED_METADATA = frozenset({"origin", "actor_role", "system_source"})
# The database role each human principal type must have in the users table.
_ROLE_FOR_KIND = {"dispatcher": "dispatcher", "supervisor": "supervisor", "hospital_staff": "hospital_staff"}
MAX_METADATA_BYTES = 2048  # same bound as the audit_events_metadata_size CHECK


class AuditError(Exception):
    """An audit write was refused. `reason` is one of a few fixed codes; the message never echoes input."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


# --- Registry -----------------------------------------------------------------------------------------------------

@dataclass(frozen=True)
class MetaField:
    kind: str  # "int" | "bool" | "enum"
    lo: int = 0
    hi: int = 0
    values: frozenset[str] = frozenset()
    required: bool = True


@dataclass(frozen=True)
class Expect:
    """State the database must be in AFTER the business change, checked inside the same transaction."""

    offer_status: frozenset[str] | None = None
    incident_status: frozenset[str] | None = None
    escalated: bool | None = None
    ambulance_status: frozenset[str] | None = None
    ambulance_linked: bool | None = None  # ambulance.incident_id == incident.id and incident.ambulance_id == ambulance.id
    ambulance_released: bool | None = None  # ambulance.incident_id IS NULL


@dataclass(frozen=True)
class AuditAction:
    code: str
    entity_type: str  # incident | offer | ambulance
    origin: str  # human | automated
    allowed: frozenset[str]  # principal kinds: dispatcher, supervisor, hospital_staff, system:<source>
    tone: str
    texts: dict[str, str]  # legacy audit wording, by variant ("default", plus "hospital" or "late" where one exists)
    detail: str | None = None
    detail_without: dict[str, str] = field(default_factory=dict)  # optional metadata key -> detail template to use when it is absent
    owner: str | None = None  # hospital staff must own: "offer_hospital" | "destination_hospital"
    expect: Expect = field(default_factory=Expect)
    metadata: dict[str, MetaField] = field(default_factory=dict)


def _s(*values: str) -> frozenset[str]:
    return frozenset(values)


OPERATORS = _s("dispatcher", "supervisor")
HOSPITAL = _s("hospital_staff")
REJECTION_CODE = "offer.response_rejected"
# Approved rejection metadata (T4 S3): only these three refusals are audited, and only for these two responses.
REJECTION_REASONS = frozenset({"already_responded", "expired", "destination_taken"})
REJECTION_RESPONSES = frozenset({"accepted", "declined"})
# A rejected ACCEPTANCE that failed because the offer expired or another hospital took the destination reads "Late acceptance ...",
# exactly as lib/dispatch/workflow.ts recordRejectedResponse decides it.
LATE_REJECTION_CODES = frozenset({"expired", "destination_taken"})

# Approved decline-reason mapping (T4 S3). The four keys are the DECLINE_REASONS constants in lib/dispatch/workflow.ts (a test
# compares them), matched EXACTLY: no trimming, no case folding, no fuzzy matching. Any other text becomes "unspecified".
DECLINE_WIRE_TO_ENUM: dict[str, str] = {
    "Trauma bay occupied": "trauma_bay_occupied",
    "At ED capacity": "ed_at_capacity",
    "Neurosurgeon unavailable": "neurosurgeon_unavailable",
    "CT scanner offline": "ct_scanner_offline",
}
DECLINE_REASONS = frozenset(DECLINE_WIRE_TO_ENUM.values()) | {"unspecified"}
AMBULANCE_LEVELS = frozenset({"ALS", "BLS"})  # the ambulances.level CHECK values; optional metadata of ambulance.assigned only


def decline_reason_from_wire(text: str | None) -> str | None:
    """The ONLY way raw decline text becomes audit data. None (no reason given) stays None: the caller then omits the key and
    nothing is invented. Anything that is not exactly one of the four constants becomes "unspecified". Non-strings fail closed."""
    if text is None:
        return None
    if type(text) is not str:
        raise AuditError("invalid_metadata")
    return DECLINE_WIRE_TO_ENUM.get(text, "unspecified")


def decline_reason_metadata(text: str | None) -> dict:
    """`{"decline_reason": <enum>}` for the offer.declined metadata, or `{}` when no reason was given. Never contains raw text."""
    mapped = decline_reason_from_wire(text)
    return {} if mapped is None else {"decline_reason": mapped}

# Approved metadata (T4 S3), exactly as specified. Bounds are inclusive. An action carries no metadata field that is not listed here.
_OFFER_META = {
    "rank": MetaField("int", 1, 99),
    "score": MetaField("int", 0, 100),
    "travel_minutes": MetaField("int", 2, 600, required=False),
    "response_window_sec": MetaField("int", 15, 600),
}
_OFFER_DETAIL = "Rank #{rank} · score {score} · {travel_minutes} min travel · {response_window_sec}s to respond"
_OFFER_DETAIL_NO_TRAVEL = {"travel_minutes": "Rank #{rank} · score {score} · {response_window_sec}s to respond"}  # travel_minutes is optional
_PENDING_OFFER = Expect(offer_status=_s("pending"), incident_status=_s("awaiting_acceptance"))


def _step(code: str, text: str, status: str, ambulance: str, tone: str = "info", detail: str | None = None) -> AuditAction:
    return AuditAction(
        code, "incident", "human", OPERATORS, tone, {"default": text}, detail=detail,
        expect=Expect(incident_status=_s(status), ambulance_status=_s(ambulance)),
    )


_ACTIONS: tuple[AuditAction, ...] = (
    AuditAction("incident.verified", "incident", "human", OPERATORS, "success", {"default": "Report verified"},
                expect=Expect(incident_status=_s("verified"))),
    AuditAction("incident.escalated", "incident", "human", OPERATORS, "emergency", {"default": "Escalated to duty manager"},
                detail="Manual placement and clinical advice requested", expect=Expect(escalated=True)),
    AuditAction("offer.sent", "offer", "human", OPERATORS, "info", {"default": "Offer sent to {hospital}"},
                detail=_OFFER_DETAIL, detail_without=_OFFER_DETAIL_NO_TRAVEL, expect=_PENDING_OFFER, metadata=dict(_OFFER_META)),
    AuditAction("offer.auto_sent", "offer", "automated", _s("system:matching_engine"), "info",
                {"default": "Automatic fallback to {hospital}"}, detail=_OFFER_DETAIL, detail_without=_OFFER_DETAIL_NO_TRAVEL, expect=_PENDING_OFFER,
                metadata=dict(_OFFER_META)),
    AuditAction("offer.fallback_exhausted", "incident", "automated", _s("system:matching_engine"), "emergency",
                {"default": "Fallback exhausted"}, detail="No remaining eligible hospital. Dispatcher escalation required.",
                expect=Expect(incident_status=_s("awaiting_acceptance"))),
    AuditAction("offer.accepted", "offer", "human", HOSPITAL, "success", {"default": "Offer accepted"},
                detail="Responded in {response_seconds}s", owner="offer_hospital",
                expect=Expect(offer_status=_s("accepted"), incident_status=_s("destination_confirmed", "ambulance_assigned")),
                metadata={"response_seconds": MetaField("int", 0, 86400)}),
    # The raw decline reason is free text. It lives in offers.reason only; it is never read or copied into the audit trail. The
    # optional `decline_reason` is the fixed enum produced by `decline_reason_from_wire`; an absent reason stays absent.
    AuditAction("offer.declined", "offer", "human", HOSPITAL, "emergency", {"default": "Offer declined"},
                owner="offer_hospital", expect=Expect(offer_status=_s("declined")),
                metadata={"decline_reason": MetaField("enum", values=DECLINE_REASONS, required=False)}),
    AuditAction("offer.withdrawn", "offer", "human", OPERATORS, "warning", {"default": "Offer to {hospital} withdrawn"},
                expect=Expect(offer_status=_s("withdrawn"))),
    AuditAction("offer.expired", "offer", "automated", _s("system:offer_expiry"), "warning",
                {"default": "Offer to {hospital} expired"}, detail="No response within window",
                expect=Expect(offer_status=_s("expired"))),
    AuditAction("offer.window_extended", "offer", "human", OPERATORS, "neutral",
                {"default": "Response window extended by {seconds}s"}, detail="{hospital}",
                expect=Expect(offer_status=_s("pending")), metadata={"seconds": MetaField("int", 1, 300)}),
    AuditAction(REJECTION_CODE, "offer", "human", HOSPITAL, "warning",
                {"default": "Response from {hospital} rejected", "late": "Late acceptance from {hospital} rejected"},
                detail="{message}", owner="offer_hospital",
                metadata={"response": MetaField("enum", values=REJECTION_RESPONSES),
                          "rejection_code": MetaField("enum", values=REJECTION_REASONS)}),
    AuditAction("ambulance.assigned", "ambulance", "human", OPERATORS, "info", {"default": "Unit {call_sign} assigned"},
                detail="{level}", detail_without={"level": ""},  # no level given: no detail, nothing invented
                expect=Expect(incident_status=_s("ambulance_assigned"), ambulance_status=_s("assigned"), ambulance_linked=True),
                metadata={"level": MetaField("enum", values=AMBULANCE_LEVELS, required=False)}),
    _step("incident.unit_mobilised", "Unit mobilised to scene", "en_route_scene", "en_route_scene"),
    _step("incident.unit_on_scene", "Unit arrived on scene", "on_scene", "on_scene"),
    _step("incident.transport_started", "Patient loaded, transport started", "transporting", "transporting", detail="{destination}"),
    AuditAction("incident.arrival_confirmed", "incident", "human", OPERATORS | HOSPITAL, "success",
                {"default": "Arrival at destination confirmed", "hospital": "Ambulance arrival confirmed by hospital"},
                detail="{destination}", owner="destination_hospital",
                expect=Expect(incident_status=_s("arrived"), ambulance_status=_s("at_hospital"))),
    AuditAction("incident.closed", "incident", "human", OPERATORS | HOSPITAL, "success",
                {"default": "Clinical handover complete, incident closed",
                 "hospital": "Patient handover confirmed, incident closed"},
                owner="destination_hospital",
                expect=Expect(incident_status=_s("closed"), ambulance_status=_s("available"), ambulance_released=True)),
)

REGISTRY: dict[str, AuditAction] = {a.code: a for a in _ACTIONS}

# Not registered in S3: recording one is refused as an unknown action until a later slice adds it on purpose.
DEFERRED_ACTION_CODES = frozenset({
    "settings.auto_fallback_changed", "incident.reported", "incident.triaged", "incident.duplicate_flagged",
})

if len(_ACTIONS) != 17 or len(REGISTRY) != 17 or DEFERRED_ACTION_CODES & REGISTRY.keys():  # pragma: no cover
    raise RuntimeError("audit registry must hold exactly 17 actions and none of the deferred ones")


_KIND_BY_TYPE: dict[type, str] = {
    DispatcherPrincipal: "dispatcher", SupervisorPrincipal: "supervisor", HospitalStaffPrincipal: "hospital_staff",
}


def principal_kind(principal: object) -> str | None:
    """The authorization key for a principal, or None for anything that may not write audit events.

    The match is on the EXACT type: a subclass or look-alike object is never accepted, and a system principal whose source is not
    one of the fixed sources (for example one built around the constructor) is refused. Citizens have no kind."""
    kind = _KIND_BY_TYPE.get(type(principal))
    if kind is not None:
        return kind
    if type(principal) is SystemPrincipal:
        source = principal.source
        return f"system:{source}" if isinstance(source, str) and source in SYSTEM_SOURCES else None
    return None


# --- Metadata validation ----------------------------------------------------------------------------------------------

def validate_metadata(action: AuditAction, metadata: object) -> dict:
    """Returns a copy of `metadata` if it matches the action's allowlist exactly; otherwise raises AuditError."""
    if not isinstance(metadata, dict):
        raise AuditError("invalid_metadata")
    if any(key in RESERVED_METADATA for key in metadata):
        raise AuditError("invalid_metadata")  # origin, actor_role and system_source belong to the writer
    if set(metadata) - set(action.metadata):
        raise AuditError("invalid_metadata")
    for name, spec in action.metadata.items():
        if name not in metadata:
            if spec.required:
                raise AuditError("invalid_metadata")
            continue
        value = metadata[name]
        if spec.kind == "bool":
            ok = type(value) is bool
        elif spec.kind == "int":
            ok = type(value) is int and spec.lo <= value <= spec.hi
        else:
            ok = type(value) is str and value in spec.values
        if not ok:
            raise AuditError("invalid_metadata")
    clean = {name: metadata[name] for name in action.metadata if name in metadata}
    check_size(clean)
    return clean


def check_size(metadata: dict) -> None:
    """Measured the way the database measures it, octet_length(metadata::text), whose jsonb text has ", " and ": " separators."""
    if len(json.dumps(metadata, ensure_ascii=False).encode("utf-8")) > MAX_METADATA_BYTES:
        raise AuditError("invalid_metadata")


# --- Database reads (approved columns only) -----------------------------------------------------------------------------

async def _row(session: AsyncSession, *columns, where):
    return (await session.execute(select(*columns).where(where))).first()


async def _load_offer(session: AsyncSession, offer_id: str):
    return await _row(session, Offer.id, Offer.incident_id, Offer.hospital_id, Offer.status, where=Offer.id == offer_id)


async def _load_incident(session: AsyncSession, incident_id: str | None):
    if incident_id is None:
        return None
    return await _row(
        session, Incident.id, Incident.status, Incident.escalated, Incident.destination_hospital_id, Incident.ambulance_id,
        where=Incident.id == incident_id,
    )


async def _load_ambulance(session: AsyncSession, ambulance_id: str | None):
    if ambulance_id is None:
        return None
    return await _row(
        session, Ambulance.id, Ambulance.status, Ambulance.incident_id, Ambulance.call_sign,
        where=Ambulance.id == ambulance_id,
    )


async def _hospital_name(session: AsyncSession, hospital_id: str | None) -> str:
    if hospital_id is None:
        return ""
    row = await _row(session, Hospital.name, where=Hospital.id == hospital_id)
    return "" if row is None else row.name


def _meets(expect: Expect, offer, incident, ambulance) -> bool:
    if expect.offer_status is not None and (offer is None or offer.status not in expect.offer_status):
        return False
    if expect.incident_status is not None and (incident is None or incident.status not in expect.incident_status):
        return False
    if expect.escalated is not None and (incident is None or incident.escalated is not expect.escalated):
        return False
    if expect.ambulance_status is not None and (ambulance is None or ambulance.status not in expect.ambulance_status):
        return False
    if expect.ambulance_linked is not None:
        if incident is None or ambulance is None:
            return False
        linked = ambulance.incident_id == incident.id and incident.ambulance_id == ambulance.id
        if linked is not expect.ambulance_linked:
            return False
    if expect.ambulance_released is not None:
        if ambulance is None or (ambulance.incident_id is None) is not expect.ambulance_released:
            return False
    return True


async def _verify_human(session: AsyncSession, principal: Principal, kind: str) -> tuple[str, str]:
    """Re-checks a human principal against the database, inside the audit transaction, and returns the DATABASE role and the
    user's CURRENT display name (the principal's own copy of the name may be stale and is never written to the audit row).

    The user must exist and be active, its role must match the principal type, and hospital staff must belong to the very hospital
    the principal claims (operators must belong to none). A stale, forged, mismatched or deactivated principal is refused with
    `invalid_principal` before any audit row is inserted. Only approved users columns are read (id, display_name, role, hospital_id, active)."""
    user_id = principal.user_id
    if not isinstance(user_id, str) or _UUID.fullmatch(user_id) is None:
        raise AuditError("invalid_principal")
    row = await _row(
        session, UserRow.id, UserRow.display_name, UserRow.role, UserRow.hospital_id, UserRow.active, where=UserRow.id == user_id,
    )
    if row is None or row.active is not True or row.role != _ROLE_FOR_KIND[kind]:
        raise AuditError("invalid_principal")
    if kind == "hospital_staff":
        if not principal.owns_hospital(row.hospital_id):
            raise AuditError("invalid_principal")
    elif row.hospital_id is not None:
        raise AuditError("invalid_principal")
    return row.role, row.display_name


# --- Writer ------------------------------------------------------------------------------------------------------------

async def _write(
    session: AsyncSession,
    principal: Principal,
    action: AuditAction,
    entity_id: str,
    metadata: dict,
    *,
    outcome: str,
    check_state: bool,
    claimed_incident_id: str | None = None,
    claimed_hospital_id: str | None = None,
) -> int:
    if not session.in_transaction():
        raise AuditError("no_transaction")  # audit rows are written inside the caller's transaction, never on their own
    kind = principal_kind(principal)
    if kind is None or kind not in action.allowed:
        raise AuditError("not_permitted")
    automated = kind.startswith("system:")
    if (action.origin == "automated") != automated:
        raise AuditError("not_permitted")
    if not isinstance(entity_id, str) or _ID.fullmatch(entity_id) is None:
        raise AuditError("unknown_entity")
    clean = validate_metadata(action, metadata)
    # Writer-controlled metadata. Caller keys were validated above and cannot collide with these.
    if automated:
        injected = {"origin": "automated", "system_source": principal.source}
        actor_name = principal.audit_actor_name
    else:
        role, actor_name = await _verify_human(session, principal, kind)  # name from the database, not from the principal
        injected = {"origin": "human", "actor_role": role}
    final_metadata = {**injected, **clean}
    check_size(final_metadata)

    offer = incident = ambulance = None
    hospital_column: str | None = None
    if action.entity_type == "offer":
        offer = await _load_offer(session, entity_id)
        if offer is None:
            raise AuditError("unknown_entity")
        incident = await _load_incident(session, offer.incident_id)
        incident_id, hospital_column = offer.incident_id, offer.hospital_id
    elif action.entity_type == "incident":
        incident = await _load_incident(session, entity_id)
        if incident is None:
            raise AuditError("unknown_entity")
        incident_id = incident.id
        ambulance = await _load_ambulance(session, incident.ambulance_id)
    else:
        ambulance = await _load_ambulance(session, entity_id)
        if ambulance is None:
            raise AuditError("unknown_entity")
        incident_id = ambulance.incident_id
        incident = await _load_incident(session, incident_id)

    if kind == "hospital_staff":
        owned = offer.hospital_id if action.owner == "offer_hospital" and offer else (
            incident.destination_hospital_id if action.owner == "destination_hospital" and incident else None)
        if not principal.owns_hospital(owned):
            raise AuditError("not_permitted")
        hospital_column = owned  # from the database row, verified equal to the authenticated hospital; never from the caller
    if claimed_hospital_id is not None and claimed_hospital_id != hospital_column:
        raise AuditError("not_permitted")  # a claimed hospital must equal the verified one; it is never used as identity
    if claimed_incident_id is not None and claimed_incident_id != incident_id:
        raise AuditError("unknown_entity")
    if check_state and not _meets(action.expect, offer, incident, ambulance):
        raise AuditError("state_mismatch")

    # Display values come from the database, never from the caller.
    if offer is not None:
        hospital = await _hospital_name(session, offer.hospital_id)
    else:
        hospital = ""
    destination = await _hospital_name(session, incident.destination_hospital_id) if incident is not None else ""
    values = {
        **clean, "hospital": hospital, "destination": destination,
        "call_sign": ambulance.call_sign if ambulance is not None else "",
        "message": DEFAULT_MESSAGES.get(clean.get("rejection_code", ""), ""),
    }
    variant = "default"
    if "hospital" in action.texts and kind == "hospital_staff":
        variant = "hospital"
    if "late" in action.texts and clean["response"] == "accepted" and clean["rejection_code"] in LATE_REJECTION_CODES:
        variant = "late"
    text = action.texts[variant].format_map(values)
    template = action.detail
    for optional_key, alternative in action.detail_without.items():
        if optional_key not in clean:
            template = alternative
    detail = (template.format_map(values) if template else "") or None

    event = AuditEvent(
        incident_id=incident_id, hospital_id=hospital_column, at=await db_now(session),
        actor=principal.audit_actor, actor_name=actor_name, actor_user_id=principal.audit_actor_user_id,
        action=text, detail=detail, tone=action.tone, outcome=outcome, action_code=action.code,
        entity_type=action.entity_type, entity_id=entity_id, event_metadata=final_metadata,
    )
    session.add(event)
    await session.flush()  # constraints fire now, inside the caller's transaction
    return event.id


async def record_audit(
    session: AsyncSession, principal: Principal, action_code: str, *, entity_id: str, metadata: dict | None = None,
) -> int:
    """Writes one `applied` audit row inside the caller's open transaction and returns its id.

    Call it AFTER making the business change and BEFORE the transaction commits. It checks that the database already
    shows the state the action implies (so an audit row can never describe a change that did not happen), then inserts.
    It does not commit, roll back or open a transaction: if anything later raises, the row goes with the change.
    Raises AuditError (fixed reason codes) when the action, principal, entity, metadata or state is not acceptable."""
    action = REGISTRY.get(action_code) if isinstance(action_code, str) else None
    if action is None:
        raise AuditError("unknown_action")  # includes the four deferred codes
    if action.code == REJECTION_CODE:
        raise AuditError("use_rejection_writer")
    # Only None means "no metadata". Falsy-but-wrong values ([], "", 0, False) are NOT coerced: they fail validation.
    return await _write(session, principal, action, entity_id, {} if metadata is None else metadata, outcome="applied", check_state=True)


async def record_rejection_audit(
    sessionmaker: async_sessionmaker[AsyncSession],
    principal: Principal,
    audit: RejectionAudit,
) -> bool:
    """Records that a hospital's response was refused (HTTP 409). Call it after the business transaction has rolled back.

    `audit` has the approved shape (action_code, entity_id, incident_id, hospital_id, metadata); it carries no actor, detail or tone.
    - The hospital is the PRINCIPAL's hospital, verified against the database twice inside the same fresh transaction: the user row
      must be an active hospital-staff user of that hospital (`_verify_human`, the same check every human audit write gets), and
      the offer must belong to that hospital. `audit.hospital_id` and `audit.incident_id` are only claims: if present they must
      equal the verified values, otherwise nothing is written.
    - It runs in its own transaction on a new session, so it does not depend on the rolled-back one.
    - It never raises, except that task cancellation is always re-raised. On any failure it logs one ERROR line with a fixed
      reason code (no ids, SQL, parameters or decline text) and returns False. The caller keeps and returns its original 409.
    """
    reason = "write_failed"
    try:
        if type(principal) is not HospitalStaffPrincipal:
            reason = "not_permitted"
            raise AuditError(reason)
        if type(audit) is not RejectionAudit or audit.action_code != REJECTION_CODE:
            reason = "unknown_action"
            raise AuditError(reason)
        async with sessionmaker() as session:
            async with session.begin():
                reason = "write_failed"
                await _write(
                    session, principal, REGISTRY[REJECTION_CODE], audit.entity_id, audit.metadata, outcome="rejected",
                    check_state=False, claimed_incident_id=audit.incident_id, claimed_hospital_id=audit.hospital_id,
                )
        return True
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        if isinstance(exc, AuditError):
            reason = exc.reason
        logger.error("rejection audit not written: reason=%s", reason)
        return False
