"""Offline checks for the T3 seed (no database needed). Database behaviour is covered in test_seed_db.py."""
import copy
import re
import uuid
from pathlib import Path

import pytest

from app import seed, seed_data
from app.models import Ambulance, Hospital, User

BACKEND = Path(__file__).resolve().parent.parent


def test_shipped_seed_data_is_valid():
    seed.validate_seed_data()
    assert len(seed_data.HOSPITALS) == 6 and len(seed_data.AMBULANCES) == 7 and len(seed_data.USERS) == 8


def test_rows_match_table_columns():
    for model, rows, supplied_elsewhere in (
        (Hospital, seed_data.HOSPITALS, {"sort_order"}),
        (Ambulance, seed_data.AMBULANCES, {"sort_order"}),
        (User, seed_data.USERS, {"password_hash"}),
    ):
        columns = {c.name for c in model.__table__.columns}
        required = {c.name for c in model.__table__.columns if not c.nullable and c.default is None and c.server_default is None}
        for row in rows:
            assert set(row) <= columns, model.__tablename__
            assert required <= set(row) | supplied_elsewhere, model.__tablename__


def test_user_ids_are_deterministic_uuid5_of_email():
    for u in seed_data.USERS:
        assert u["id"] == str(uuid.uuid5(seed_data.USER_ID_NAMESPACE, u["email"]))


def test_roles_and_hospital_links():
    hospital_ids = {h["id"] for h in seed_data.HOSPITALS}
    staff = [u for u in seed_data.USERS if u["role"] == "hospital_staff"]
    assert {u["hospital_id"] for u in staff} == hospital_ids  # one account per hospital
    assert {u["role"] for u in seed_data.USERS if u["hospital_id"] is None} == {"dispatcher", "supervisor"}


def test_data_is_clearly_synthetic_and_holds_no_secrets():
    assert all(u["email"].endswith(".resqroute.test") or u["email"].endswith("@resqroute.test") for u in seed_data.USERS)
    source = (BACKEND / "app" / "seed_data.py").read_text(encoding="utf-8")
    assert "$argon2" not in source and "password_hash" not in source
    assert not re.search(r"\+?\d[\d ()-]{8,}\d", " ".join(h["address"] for h in seed_data.HOSPITALS))  # no phone-like text


def test_seed_is_declared_to_never_overwrite():
    source = (BACKEND / "app" / "seed.py").read_text(encoding="utf-8")
    assert "on_conflict_do_update" not in source and "on_conflict_do_nothing" in source


@pytest.mark.parametrize("mutate, message", [
    (lambda d: d["HOSPITALS"].append(dict(d["HOSPITALS"][0])), "Duplicate hospital"),
    (lambda d: d["HOSPITALS"][0].update(capabilities=["warp_drive"]), "unknown capabilities"),
    (lambda d: d["HOSPITALS"][0].update(ed_available=99), "inconsistent bed"),
    (lambda d: d["AMBULANCES"].append(dict(d["AMBULANCES"][0])), "Duplicate ambulance"),
    (lambda d: d["AMBULANCES"][0].update(level="XLS"), "invalid level or status"),
    (lambda d: d["USERS"][0].update(email="Mixed@Case.test"), "lower-case"),
    (lambda d: d["USERS"][0].update(email="real.person@gmail.com"), "reserved .test"),
    (lambda d: d["USERS"][0].update(hospital_id="hsp-stmary"), "role/hospital mismatch"),
    (lambda d: d["USERS"][2].update(hospital_id="hsp-nowhere"), "unknown hospital"),
])
def test_validation_rejects_bad_data(monkeypatch, mutate, message):
    data = {name: copy.deepcopy(getattr(seed_data, name)) for name in ("HOSPITALS", "AMBULANCES", "USERS")}
    mutate(data)
    for name, value in data.items():
        monkeypatch.setattr(seed_data, name, value)
    with pytest.raises(seed.SeedError, match=message):
        seed.validate_seed_data()


def test_read_password():
    assert seed.read_password({}) is None
    assert seed.read_password({"SEED_USER_PASSWORD": ""}) is None
    assert seed.read_password({"SEED_USER_PASSWORD": "x" * 12}) == "x" * 12
    with pytest.raises(seed.SeedError, match="at least 12"):
        seed.read_password({"SEED_USER_PASSWORD": "short"})
