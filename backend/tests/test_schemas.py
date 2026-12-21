"""Pure validation tests (no database, no app)."""
import pytest
from pydantic import ValidationError

from app.schemas import WIRE_COMMAND_TYPES, LoginRequest, ReportRequest, parse_wire_command

KEY = "k" * 32  # a 32-character reportKey; real keys are UUIDs (36 chars)


def report(**over):
    base = {
        "accidentType": "car_collision",
        "injured": "2",
        "observations": ["trapped"],
        "address": "MG Road, near the metro",
        "position": {"x": 40, "y": 55},
        "locationMethod": "manual",
    }
    base.update(over)
    return base


def request(**over):
    return {"reportKey": KEY, "report": report(**over)}


def rejects(fn, *args):
    with pytest.raises(ValidationError):
        fn(*args)


# --- login -------------------------------------------------------------------------------------


def test_login_normalises_email_and_keeps_password_verbatim():
    login = LoginRequest.model_validate({"email": "  Admin@Example.COM ", "password": "  pw with spaces  "})
    assert login.email == "admin@example.com"
    assert login.password == "  pw with spaces  "


def test_login_rejects_bad_input():
    bad = [
        {"email": "no-at-sign", "password": "x"},
        {"email": "a@b.test", "password": ""},
        {"email": "a@b.test", "password": "p" * 257},
        {"email": "a" * 250 + "@b.test", "password": "x"},
        {"email": "a@b.test", "password": 123},
        {"email": "a@b.test", "password": "x", "role": "supervisor"},  # unknown field
        {"email": "a@b.test"},
    ]
    for payload in bad:
        rejects(LoginRequest.model_validate, payload)


# --- report ------------------------------------------------------------------------------------


def test_report_accepts_minimal_and_full():
    minimal = ReportRequest.model_validate(request())
    assert minimal.report.gps is None and minimal.report.notes is None and minimal.report.contactPhone is None
    full = ReportRequest.model_validate(
        request(
            gps={"lat": 12.97, "lng": 77.59}, notes="Two cars", contactName="Asha", contactPhone="+91 98765-43210",
            locationMethod="device", injured="6+", accidentType="other",
        )
    )
    assert full.report.gps.lat == 12.97 and full.report.contactPhone == "+91 98765-43210"


def test_report_key_is_a_strong_credential():
    for good in (KEY, "0" * 36, "a1b2-" * 12 + "abcd", "k" * 64):
        ReportRequest.model_validate({"reportKey": good, "report": report()})
    for bad in ("k" * 31, "k" * 65, "k" * 31 + " ", "k" * 31 + "\n", "k" * 31 + "_", "k" * 31 + "é", "", 12345678901234567890123456789012):
        rejects(ReportRequest.model_validate, {"reportKey": bad, "report": report()})
    rejects(ReportRequest.model_validate, {"report": report()})


def test_report_rejects_out_of_range_and_wrong_types():
    cases = [
        {"position": {"x": 100.0001, "y": 5}},
        {"position": {"x": -0.1, "y": 5}},
        {"position": {"x": True, "y": 5}},
        {"position": {"x": "40", "y": 5}},
        {"position": {"x": None, "y": 5}},
        {"position": {"x": float("nan"), "y": 5}},
        {"position": {"x": float("inf"), "y": 5}},
        {"position": {"y": 5}},
        {"gps": {"lat": 90.1, "lng": 0}},
        {"gps": {"lat": 0, "lng": -180.1}},
        {"gps": {"lat": "12", "lng": 77}},
        {"accidentType": "meteor"},
        {"injured": "7"},
        {"locationMethod": "telepathy"},
        {"observations": ["unknown_observation"]},
        {"observations": ["trapped"] * 13},
        {"observations": "trapped"},
        {"address": ""},
        {"address": "   \x00  "},
        {"address": "a" * 201},
        {"notes": "n" * 501},
        {"contactName": "n" * 81},
        {"contactPhone": "12345"},
        {"contactPhone": "phone-number"},
        {"contactPhone": "1" * 21},
    ]
    for over in cases:
        rejects(ReportRequest.model_validate, request(**over))


def test_report_boundaries_are_inclusive():
    for over in ({"position": {"x": 0, "y": 100}}, {"gps": {"lat": -90, "lng": 180}}, {"address": "a" * 200},
                 {"notes": "n" * 500}, {"observations": ["trapped", "burns", "cannot_move", "head_injury"] * 3}):
        ReportRequest.model_validate(request(**over))


def test_report_cleans_control_characters_and_dedupes_observations():
    parsed = ReportRequest.model_validate(
        request(
            address="  MG\x00 Road\x07\n  ",
            notes="line1\nline2\x00\x1b",
            contactName=" \x00 ",
            observations=["trapped", "burns", "trapped"],
        )
    ).report
    assert parsed.address == "MG Road"
    assert parsed.notes == "line1\nline2"
    assert parsed.contactName is None
    assert parsed.observations == ["trapped", "burns"]


def test_report_ignores_unknown_fields_and_never_stores_them():
    parsed = ReportRequest.model_validate(request(severity="critical", status="closed", id="INC-1"))
    dumped = parsed.model_dump()
    assert "severity" not in dumped["report"] and "status" not in dumped["report"] and "id" not in dumped["report"]


# --- commands ----------------------------------------------------------------------------------

INC = {"incidentId": "INC-25001"}
SAMPLES = {
    "set_auto_fallback": {"enabled": True},
    "verify_incident": INC,
    "request_hospital": INC,
    "hospital_response": {**INC, "offerId": "OFR-1", "response": "accepted"},
    "confirm_arrival": INC,
    "confirm_handover": INC,
    "trigger_fallback": INC,
    "extend_offer": {**INC, "offerId": "OFR-1", "seconds": 30},
    "escalate": INC,
    "assign_ambulance": {**INC, "ambulanceId": "AMB-1"},
    "advance_incident": INC,
}


def test_every_command_type_parses():
    assert set(SAMPLES) == set(WIRE_COMMAND_TYPES)
    for command_type, fields in SAMPLES.items():
        assert parse_wire_command({"type": command_type, **fields}).type == command_type
    assert parse_wire_command({"type": "request_hospital", **INC, "hospitalId": "hsp-1"}).hospitalId == "hsp-1"
    assert parse_wire_command({"type": "hospital_response", **SAMPLES["hospital_response"], "response": "declined", "reason": "No beds"}).reason == "No beds"


def test_commands_reject_unknown_type_and_missing_discriminator():
    rejects(parse_wire_command, {"type": "report_incident", **INC})
    rejects(parse_wire_command, {"type": "drop_database"})
    rejects(parse_wire_command, {**INC})
    rejects(parse_wire_command, "escalate")
    rejects(parse_wire_command, ["escalate"])
    rejects(parse_wire_command, None)


def test_commands_never_accept_client_supplied_identity_role_or_time():
    for command_type, fields in SAMPLES.items():
        for extra in ("actor", "actorName", "actorUserId", "role", "userId", "respondedBy", "at", "timestamp", "now", "sentAt"):
            rejects(parse_wire_command, {"type": command_type, **fields, extra: "x"})
    # hospital commands: the hospital comes from the session, never the body
    rejects(parse_wire_command, {"type": "hospital_response", **SAMPLES["hospital_response"], "hospitalId": "hsp-2"})
    rejects(parse_wire_command, {"type": "confirm_arrival", **INC, "hospitalId": "hsp-2"})
    rejects(parse_wire_command, {"type": "confirm_handover", **INC, "hospitalId": "hsp-2"})


def test_command_field_validation():
    for bad_id in ("bad id", "x" * 65, "", "abc\n", "a/b", "a;b", 5, None, ["INC-1"]):
        rejects(parse_wire_command, {"type": "verify_incident", "incidentId": bad_id})
    for bad_seconds in (0, -1, 301, 1.5, True, "5", None):
        rejects(parse_wire_command, {"type": "extend_offer", **INC, "offerId": "OFR-1", "seconds": bad_seconds})
    for ok_seconds in (1, 300):
        parse_wire_command({"type": "extend_offer", **INC, "offerId": "OFR-1", "seconds": ok_seconds})
    for bad_enabled in ("true", 1, 0, None):
        rejects(parse_wire_command, {"type": "set_auto_fallback", "enabled": bad_enabled})
    rejects(parse_wire_command, {"type": "hospital_response", **SAMPLES["hospital_response"], "response": "maybe"})
    rejects(parse_wire_command, {"type": "hospital_response", **SAMPLES["hospital_response"], "reason": "r" * 201})
    rejects(parse_wire_command, {"type": "hospital_response", **SAMPLES["hospital_response"], "reason": 7})
    rejects(parse_wire_command, {"type": "request_hospital", **INC, "hospitalId": "bad id"})
    rejects(parse_wire_command, {"type": "assign_ambulance", **INC})
