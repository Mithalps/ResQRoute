"""Offline tests (no database) for T4 S2: principal types and the User-to-principal mapping. Synthetic data only."""
import ast
import dataclasses
import re
import uuid
from pathlib import Path

import pytest

from app import principals
from app.models import AuditEvent
from app.principals import (
    CitizenPrincipal, DispatcherPrincipal, HospitalStaffPrincipal, OperatorPrincipal, PrincipalError,
    SupervisorPrincipal, principal_from_user,
)
from app.seed_data import HOSPITALS, USERS
from app.security import User

APP_DIR = Path(__file__).resolve().parent.parent / "app"
UID = "6f1d2c4a-8b3e-4f57-9a10-5c2e7d9b0a31"
EMAIL = "secret.person@resqroute.test"


def make_user(**overrides) -> User:
    data = dict(id=UID, email=EMAIL, display_name="A. Person", initials="ZQ9", role="dispatcher",
                role_label="Secret role label", hospital_id=None)
    data.update(overrides)
    return User(**data)


# --- mapping ----------------------------------------------------------------------------------------------------

def test_dispatcher_maps_to_dispatcher_principal():
    p = principal_from_user(make_user(role="dispatcher"))
    assert type(p) is DispatcherPrincipal
    assert (p.user_id, p.display_name) == (UID, "A. Person")


def test_supervisor_maps_to_a_distinct_supervisor_principal():
    p = principal_from_user(make_user(role="supervisor"))
    assert type(p) is SupervisorPrincipal
    assert not isinstance(p, DispatcherPrincipal)
    assert not issubclass(SupervisorPrincipal, DispatcherPrincipal) and not issubclass(DispatcherPrincipal, SupervisorPrincipal)


def test_hospital_staff_maps_with_its_hospital():
    p = principal_from_user(make_user(role="hospital_staff", hospital_id="hsp-stmary"))
    assert type(p) is HospitalStaffPrincipal
    assert p.hospital_id == "hsp-stmary"


def test_operators_share_a_base_and_hospital_staff_is_not_an_operator():
    d = principal_from_user(make_user(role="dispatcher"))
    s = principal_from_user(make_user(role="supervisor"))
    h = principal_from_user(make_user(role="hospital_staff", hospital_id="hsp-stmary"))
    assert isinstance(d, OperatorPrincipal) and isinstance(s, OperatorPrincipal)
    assert not isinstance(h, OperatorPrincipal)


def test_every_seeded_account_maps_to_the_expected_principal():
    hospital_ids = {h["id"] for h in HOSPITALS}
    kinds = []
    for row in USERS:
        p = principal_from_user(User(**row))
        kinds.append(type(p))
        if isinstance(p, HospitalStaffPrincipal):
            assert p.hospital_id in hospital_ids
    assert kinds.count(DispatcherPrincipal) == 1 and kinds.count(SupervisorPrincipal) == 1
    assert kinds.count(HospitalStaffPrincipal) == len(hospital_ids)


@pytest.mark.parametrize("role, hospital_id", [
    ("hospital_staff", None),            # hospital staff must have a hospital
    ("hospital_staff", ""),
    ("dispatcher", "hsp-stmary"),        # operators must not have one
    ("supervisor", "hsp-stmary"),
    ("dispatcher", ""),                  # '' is not None: still a hospital value, rejected
    ("supervisor", ""),
    ("admin", None), ("citizen", None), ("system", None), ("ambulance", None),
    ("Dispatcher", None), ("HOSPITAL_STAFF", "hsp-stmary"), (" dispatcher", None), ("", None), (None, None),
])
def test_invalid_role_hospital_combinations_fail_closed(role, hospital_id):
    with pytest.raises(PrincipalError):
        principal_from_user(make_user(role=role, hospital_id=hospital_id))


@pytest.mark.parametrize("hospital_id", [" hsp-x", "hsp-x ", "hsp x", "a/b", "a'b", "x" * 65, "é", "hsp-x\n", 5, ["hsp-x"]])
def test_malformed_hospital_ids_rejected(hospital_id):
    with pytest.raises(PrincipalError):
        principal_from_user(make_user(role="hospital_staff", hospital_id=hospital_id))


@pytest.mark.parametrize("user_id", ["", "not-a-uuid", UID.upper(), UID.replace("-", ""), "{" + UID + "}", UID + "\n", None, 7])
def test_malformed_user_ids_rejected(user_id):
    with pytest.raises(PrincipalError):
        principal_from_user(make_user(id=user_id))


@pytest.mark.parametrize("name", ["", "   ", "\n", None, 3])
def test_blank_or_non_string_display_names_rejected(name):
    with pytest.raises(PrincipalError):
        principal_from_user(make_user(display_name=name))


@pytest.mark.parametrize("not_a_user", [
    {"id": UID, "role": "dispatcher", "display_name": "X", "hospital_id": None},  # a client-style payload
    None, "dispatcher", object(),
])
def test_only_a_real_trusted_user_object_is_accepted(not_a_user):
    with pytest.raises(PrincipalError):
        principal_from_user(not_a_user)


def test_error_messages_never_echo_input_values():
    secret = "SENTINEL-hospital-value-123"
    for kwargs in ({"role": "hospital_staff", "hospital_id": secret + " bad"}, {"role": secret}, {"id": secret}):
        with pytest.raises(PrincipalError) as err:
            principal_from_user(make_user(**kwargs))
        assert secret not in str(err.value) and EMAIL not in str(err.value)


def test_abstract_types_cannot_be_instantiated():
    with pytest.raises(PrincipalError):
        OperatorPrincipal(user_id=UID, display_name="X")
    with pytest.raises(PrincipalError):
        principals._StaffPrincipal(user_id=UID, display_name="X")


# --- immutability and field restrictions ------------------------------------------------------------------------

ALL = [
    DispatcherPrincipal(user_id=UID, display_name="D"),
    SupervisorPrincipal(user_id=UID, display_name="S"),
    HospitalStaffPrincipal(user_id=UID, display_name="H", hospital_id="hsp-stmary"),
    CitizenPrincipal(incident_id="INC-25001"),
]


@pytest.mark.parametrize("p", ALL, ids=lambda p: type(p).__name__)
def test_principals_are_frozen_and_slotted(p):
    field = dataclasses.fields(p)[0].name
    with pytest.raises(dataclasses.FrozenInstanceError):
        setattr(p, field, "changed")
    with pytest.raises((dataclasses.FrozenInstanceError, AttributeError, TypeError)):
        p.injected = "x"
    assert not hasattr(p, "__dict__")
    with pytest.raises(dataclasses.FrozenInstanceError):
        delattr(p, field)


@pytest.mark.parametrize("p", ALL, ids=lambda p: type(p).__name__)
def test_principals_cannot_be_forged_by_replace_with_invalid_values(p):
    field = dataclasses.fields(p)[-1].name
    with pytest.raises(PrincipalError):
        dataclasses.replace(p, **{field: "bad value with spaces" if field != "display_name" else "  "})


EXPECTED_FIELDS = {
    DispatcherPrincipal: {"user_id", "display_name"},
    SupervisorPrincipal: {"user_id", "display_name"},
    HospitalStaffPrincipal: {"user_id", "display_name", "hospital_id"},
    CitizenPrincipal: {"incident_id"},
}
FORBIDDEN_FIELD_WORDS = ("email", "password", "hash", "phone", "contact", "notes", "address", "report_key", "reportkey",
                         "token", "ip", "initials", "role_label", "reporter", "secret")


@pytest.mark.parametrize("cls", EXPECTED_FIELDS, ids=lambda c: c.__name__)
def test_field_allowlist_is_exact_and_free_of_sensitive_names(cls):
    names = {f.name for f in dataclasses.fields(cls)}
    assert names == EXPECTED_FIELDS[cls]
    for name in names:
        assert not any(re.search(rf"(^|_){word}($|_)", name) for word in FORBIDDEN_FIELD_WORDS), name


def test_operators_have_no_hospital_attribute_and_citizens_have_no_user_attribute():
    for p in ALL[:2]:
        assert not hasattr(p, "hospital_id") and not hasattr(p, "owns_hospital") and not hasattr(p, "owns_incident")
    assert not hasattr(ALL[3], "user_id") and not hasattr(ALL[3], "hospital_id")
    assert not hasattr(ALL[2], "owns_incident")


def test_principals_expose_no_serialisation_helpers():
    for p in ALL:
        for name in ("as_dict", "asdict", "to_dict", "dict", "json", "model_dump", "__json__", "__dict__"):
            assert not hasattr(p, name), name


# --- repr leakage -----------------------------------------------------------------------------------------------

def test_repr_and_str_contain_only_allowlisted_fields():
    for role, hospital in (("dispatcher", None), ("supervisor", None), ("hospital_staff", "hsp-stmary")):
        p = principal_from_user(make_user(role=role, hospital_id=hospital))
        for text in (repr(p), str(p), f"{p}", f"{p!r}"):
            assert EMAIL not in text and "Secret role label" not in text and "ZQ9" not in text
            assert "email" not in text and "password" not in text and "initials" not in text and "role_label" not in text
            assert "A. Person" in text  # the display name is the one deliberately visible human identifier
    assert repr(CitizenPrincipal(incident_id="INC-25001")) == "CitizenPrincipal(incident_id='INC-25001')"


# --- audit identity ---------------------------------------------------------------------------------------------

def _allowed_audit_actors() -> set[str]:
    sqltext = next(str(c.sqltext) for c in AuditEvent.__table__.constraints if str(getattr(c, "sqltext", "")).startswith("actor IN"))
    return set(re.findall(r"'(\w+)'", sqltext))


def test_audit_identity_per_principal_type():
    d, s, h, c = ALL
    assert (d.audit_actor, d.audit_actor_name, d.audit_actor_user_id) == ("dispatcher", "D", UID)
    assert (s.audit_actor, s.audit_actor_name, s.audit_actor_user_id) == ("dispatcher", "S", UID)  # compatibility mapping
    assert (h.audit_actor, h.audit_actor_name, h.audit_actor_user_id) == ("hospital", "H", UID)
    assert (c.audit_actor, c.audit_actor_name, c.audit_actor_user_id) == ("citizen", "Citizen", None)


def test_audit_actor_values_satisfy_the_database_check_constraint():
    allowed = _allowed_audit_actors()
    assert {"dispatcher", "hospital", "citizen"} <= allowed and "supervisor" not in allowed
    assert {p.audit_actor for p in ALL} <= allowed


def test_citizen_audit_identity_carries_no_reporter_detail():
    c = CitizenPrincipal(incident_id="INC-25001")
    assert c.audit_actor_name == "Citizen" and c.audit_actor_user_id is None


# --- ownership --------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("other", ["hsp-riverside", "HSP-STMARY", "hsp-stmary ", " hsp-stmary", "hsp-stmar", "", None, 5, b"hsp-stmary", ["hsp-stmary"]])
def test_hospital_staff_do_not_own_other_hospitals(other):
    assert ALL[2].owns_hospital(other) is False


def test_hospital_staff_own_exactly_their_hospital():
    assert ALL[2].owns_hospital("hsp-stmary") is True


@pytest.mark.parametrize("other", ["INC-25002", "inc-25001", "INC-25001 ", "INC-2500", "", None, 25001, b"INC-25001"])
def test_citizen_does_not_own_other_incidents(other):
    assert ALL[3].owns_incident(other) is False


def test_citizen_owns_exactly_its_incident():
    assert ALL[3].owns_incident("INC-25001") is True


@pytest.mark.parametrize("incident_id", ["", " ", "a b", "x" * 65, "é", "INC-1\n", "a/b", None, 7, ["INC-1"]])
def test_citizen_principal_rejects_malformed_incident_ids(incident_id):
    with pytest.raises(PrincipalError):
        CitizenPrincipal(incident_id=incident_id)


def test_ownership_helpers_do_not_leak_values_in_errors():
    with pytest.raises(PrincipalError) as err:
        CitizenPrincipal(incident_id="SENTINEL id with spaces")
    assert "SENTINEL" not in str(err.value)


# --- scope guards (S2 stays small) ------------------------------------------------------------------------------

def _python_files_outside_principals():
    return [p for p in APP_DIR.rglob("*.py") if p.name != "principals.py"]


def test_principals_are_constructed_only_inside_principals_py():
    """Trusted construction only. A later task that legitimately builds CitizenPrincipal (ownership verification)
    must extend this allowlist deliberately."""
    names = {"DispatcherPrincipal", "SupervisorPrincipal", "HospitalStaffPrincipal", "CitizenPrincipal",
             "OperatorPrincipal", "_StaffPrincipal"}
    offenders = []
    for path in _python_files_outside_principals():
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(node, ast.Call):
                func = node.func
                called = func.id if isinstance(func, ast.Name) else func.attr if isinstance(func, ast.Attribute) else None
                if called in names:
                    offenders.append(f"{path.name}:{node.lineno}")
    assert offenders == []


def test_principals_module_has_no_token_hashing_time_or_framework_dependencies():
    tree = ast.parse((APP_DIR / "principals.py").read_text(encoding="utf-8"))
    imported = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported |= {a.name.split(".")[0] for a in node.names}
        elif isinstance(node, ast.ImportFrom):
            imported.add(("." * node.level) + (node.module or ""))
    assert imported == {"re", "uuid", "dataclasses", "typing", ".security"}


def test_user_dataclass_shape_relied_on_by_the_mapping():
    # principal_from_user reads exactly these trusted fields of security.User; a change here must be a conscious one.
    assert [f.name for f in dataclasses.fields(User)] == ["id", "email", "display_name", "initials", "role", "role_label", "hospital_id"]
    assert uuid.UUID(UID)  # the fixture id is a valid canonical UUID
