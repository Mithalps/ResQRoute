"""Principal types: who is acting, as established by the server.

A principal is an immutable, in-memory value that command handlers and the audit writer receive instead of loose
strings. It is never built from a request body, a header or a JWT claim.

- Staff principals (dispatcher, supervisor, hospital staff) come only from `principal_from_user`, which accepts the
  trusted `security.User` that `current_user` has already loaded from the database.
- `CitizenPrincipal` carries an `incident_id` that a later task's trusted, server-side ownership verification will
  establish. Nothing here produces one, and a client-supplied incident id is never proof of ownership.

- `SystemPrincipal` (T4 S3) is an in-process automated actor. It is built only by `system_principal(source)` from a fixed set of
  sources and has no user id. It never comes from a request.

Deliberately out of scope here: tokens, hashing, expiry, FastAPI dependencies, routes, ambulance actors.
Error messages are fixed strings and never echo input values.
"""
import re
import uuid
from dataclasses import dataclass
from typing import ClassVar

from .security import User

_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")  # same shape as audit_events.entity_id; fullmatch, so no trailing newline


class PrincipalError(Exception):
    """A principal could not be established. Callers must fail closed (no access)."""


def _require_id(value: object, what: str) -> None:
    if not isinstance(value, str) or _ID.fullmatch(value) is None:
        raise PrincipalError(f"invalid {what}")


def _require_user_id(value: object) -> None:
    try:
        canonical = isinstance(value, str) and str(uuid.UUID(value)) == value
    except ValueError:
        canonical = False
    if not canonical:
        raise PrincipalError("invalid user id")


class Principal:
    """Common shape for audit identity. Subclasses are frozen, slotted dataclasses; there is no serialisation method
    on purpose, so a principal cannot be dropped into audit metadata or a response body by accident."""

    __slots__ = ()

    @property
    def audit_actor(self) -> str:
        """Value for audit_events.actor (the database CHECK allows system, dispatcher, hospital, ambulance, citizen)."""
        raise NotImplementedError

    @property
    def audit_actor_name(self) -> str:
        raise NotImplementedError

    @property
    def audit_actor_user_id(self) -> str | None:
        raise NotImplementedError


@dataclass(frozen=True, slots=True, kw_only=True)
class _StaffPrincipal(Principal):
    _abstract: ClassVar[bool] = True

    user_id: str
    display_name: str

    def __post_init__(self) -> None:
        if self._abstract:
            raise PrincipalError("abstract principal type")
        _require_user_id(self.user_id)
        if not isinstance(self.display_name, str) or not self.display_name.strip():
            raise PrincipalError("invalid display name")

    @property
    def audit_actor_name(self) -> str:
        return self.display_name

    @property
    def audit_actor_user_id(self) -> str | None:
        return self.user_id


@dataclass(frozen=True, slots=True, kw_only=True)
class OperatorPrincipal(_StaffPrincipal):
    """Dispatcher or supervisor. They have identical read permissions in this prototype. There is deliberately no
    hospital attribute: an operator is never scoped to one hospital."""


@dataclass(frozen=True, slots=True, kw_only=True)
class DispatcherPrincipal(OperatorPrincipal):
    _abstract: ClassVar[bool] = False

    @property
    def audit_actor(self) -> str:
        return "dispatcher"


@dataclass(frozen=True, slots=True, kw_only=True)
class SupervisorPrincipal(OperatorPrincipal):
    _abstract: ClassVar[bool] = False

    @property
    def audit_actor(self) -> str:
        # audit_events.actor has no 'supervisor' value. Supervisors are recorded as 'dispatcher' for compatibility
        # with the existing CHECK constraint; richer attribution is a later decision.
        return "dispatcher"


@dataclass(frozen=True, slots=True, kw_only=True)
class HospitalStaffPrincipal(_StaffPrincipal):
    _abstract: ClassVar[bool] = False

    hospital_id: str

    def __post_init__(self) -> None:
        _StaffPrincipal.__post_init__(self)  # explicit: zero-argument super() does not work in slotted dataclasses
        _require_id(self.hospital_id, "hospital id")

    @property
    def audit_actor(self) -> str:
        return "hospital"

    def owns_hospital(self, hospital_id: object) -> bool:
        """Exact, case-sensitive match against the caller's own hospital. Anything else, including None, is False."""
        return isinstance(hospital_id, str) and hospital_id == self.hospital_id


@dataclass(frozen=True, slots=True, kw_only=True)
class CitizenPrincipal(Principal):
    """The reporting citizen, bound to exactly one incident. The incident id must come from trusted server-side
    ownership verification (a later task); it is never taken from the client."""

    incident_id: str

    def __post_init__(self) -> None:
        _require_id(self.incident_id, "incident id")

    @property
    def audit_actor(self) -> str:
        return "citizen"

    @property
    def audit_actor_name(self) -> str:
        return "Citizen"  # constant: no reporter name or contact detail ever reaches the audit trail

    @property
    def audit_actor_user_id(self) -> str | None:
        return None

    def owns_incident(self, incident_id: object) -> bool:
        """Exact, case-sensitive match against the one incident this citizen owns. Anything else is False."""
        return isinstance(incident_id, str) and incident_id == self.incident_id


# Fixed, server-side sources of automated actions. The value is the audit display name.
SYSTEM_SOURCES: dict[str, str] = {
    "matching_engine": "Matching engine",  # automatic fallback and fallback exhaustion
    "offer_expiry": "Offer expiry",  # expired offers
    "triage_rules": "Triage rules",  # reserved for future use; no S3 action uses it
}


@dataclass(frozen=True, slots=True, kw_only=True)
class SystemPrincipal(Principal):
    """An automated actor inside this process (never a request). Build it with `system_principal`."""

    source: str

    def __post_init__(self) -> None:
        if not isinstance(self.source, str) or self.source not in SYSTEM_SOURCES:
            raise PrincipalError("unknown system source")

    @property
    def audit_actor(self) -> str:
        return "system"

    @property
    def audit_actor_name(self) -> str:
        return SYSTEM_SOURCES[self.source]

    @property
    def audit_actor_user_id(self) -> str | None:
        return None


def system_principal(source: str) -> SystemPrincipal:
    """The only supported way to obtain a system principal. Fails closed (PrincipalError) for an unknown source."""
    return SystemPrincipal(source=source)


StaffPrincipal = DispatcherPrincipal | SupervisorPrincipal | HospitalStaffPrincipal


def principal_from_user(user: User) -> StaffPrincipal:
    """Maps the trusted, database-loaded `User` to a staff principal, failing closed (PrincipalError) on any
    combination the schema forbids. Only a real `security.User` is accepted; the role is read from it, never from
    a token claim."""
    if not isinstance(user, User):
        raise PrincipalError("not a trusted user")
    role, hospital_id = user.role, user.hospital_id
    if role in ("dispatcher", "supervisor"):
        if hospital_id is not None:
            raise PrincipalError("operator accounts cannot belong to a hospital")
        cls = DispatcherPrincipal if role == "dispatcher" else SupervisorPrincipal
        return cls(user_id=user.id, display_name=user.display_name)
    if role == "hospital_staff":
        if hospital_id is None:
            raise PrincipalError("hospital staff require a hospital")
        return HospitalStaffPrincipal(user_id=user.id, display_name=user.display_name, hospital_id=hospital_id)
    raise PrincipalError("unknown role")
