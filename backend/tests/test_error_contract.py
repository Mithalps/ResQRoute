"""Keeps the backend in step with the frontend contract and checks every error leaves as {code, message}."""
import re
import typing
from pathlib import Path

import httpx
import pytest

from app.errors import DEFAULT_MESSAGES, ERROR_STATUS, NEVER_EMITTED, ApiError, CommandRejected, api_error
from app.main import create_app
from app.schemas import (
    WIRE_COMMAND_TYPES, AccidentType, InjuredEstimate, InjuryObservation, LocationMethod, ReportRequest, WireCommand,
)
from tests.conftest import make_settings

ROOT = Path(__file__).resolve().parents[2]
CONTRACTS = ROOT / "lib" / "dispatch" / "contracts.ts"
WORKFLOW = ROOT / "lib" / "dispatch" / "workflow.ts"
TYPES = ROOT / "lib" / "dispatch" / "types.ts"
needs_frontend = pytest.mark.skipif(not CONTRACTS.exists(), reason="frontend sources not next to backend/")


def quoted_union(text: str, name: str) -> set[str]:
    block = re.search(rf"export type {name}\s*=\s*(.*?)(?:\n\n|\nexport )", text, re.S)
    assert block, f"{name} not found"
    return set(re.findall(r"'([^']+)'", block.group(1)))


# --- contract sync -----------------------------------------------------------------------------


@needs_frontend
def test_error_codes_match_frontend_contract():
    frontend = quoted_union(CONTRACTS.read_text(), "CommandRejectionCode") | quoted_union(WORKFLOW.read_text(), "ResponseRejection")
    assert frontend == set(ERROR_STATUS) | set(NEVER_EMITTED)
    assert "rate_limited" in frontend


@needs_frontend
def test_command_types_and_enums_match_frontend_contract():
    listing = re.search(r"WIRE_COMMAND_TYPES = \[(.*?)\]", CONTRACTS.read_text(), re.S).group(1)
    assert set(re.findall(r"'([^']+)'", listing)) == set(WIRE_COMMAND_TYPES)
    types_ts = TYPES.read_text()
    assert quoted_union(types_ts, "AccidentType") == set(typing.get_args(AccidentType))
    assert quoted_union(types_ts, "InjuredEstimate") == set(typing.get_args(InjuredEstimate))
    assert quoted_union(types_ts, "InjuryObservation") == set(typing.get_args(InjuryObservation))
    method = re.search(r"locationMethod: ((?:'[^']+'\s*\|?\s*)+)", types_ts).group(1)
    assert set(re.findall(r"'([^']+)'", method)) == set(typing.get_args(LocationMethod))


def test_status_table_is_consistent():
    assert set(ERROR_STATUS) == set(DEFAULT_MESSAGES)
    assert not set(ERROR_STATUS) & NEVER_EMITTED
    assert ERROR_STATUS["rate_limited"] == 429 and ERROR_STATUS["unknown_offer"] == 404
    assert {ERROR_STATUS[c] for c in ("already_responded", "expired", "destination_taken", "not_applicable", "conflict")} == {409}
    error = api_error("forbidden")
    assert (error.status, error.code) == (403, "forbidden") and error.message == DEFAULT_MESSAGES["forbidden"]
    assert api_error("conflict", "custom", status=418).status == 418
    with pytest.raises(KeyError):
        api_error("not_a_code")


# --- error shapes through the real app ---------------------------------------------------------


@pytest.fixture
async def http():
    app = create_app(make_settings())

    @app.post("/_t/command")
    async def command(body: WireCommand):
        return {"ok": True, "type": body.type}

    @app.post("/_t/report")
    async def report_route(body: ReportRequest):
        return {"ok": True}

    @app.get("/_t/api-error")
    async def raise_api_error():
        raise api_error("forbidden")

    @app.get("/_t/rejected")
    async def raise_rejected():
        raise CommandRejected(409, "already_responded", "This offer has already been answered.")

    @app.get("/_t/boom")
    async def boom():
        raise RuntimeError("secret internal detail")

    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
    await app.state.engine.dispose()


async def test_unknown_route_uses_contract_shape(http):
    r = await http.get("/nope")
    assert r.status_code == 404
    assert r.json() == {"code": "not_found", "message": "Not found."}
    assert r.headers["cache-control"] == "no-store"


async def test_wrong_method_uses_contract_shape(http):
    r = await http.get("/_t/command")
    assert r.status_code == 405
    assert r.json()["code"] == "invalid_command" and set(r.json()) == {"code", "message"}


async def test_validation_failure_is_generic_and_never_echoes_input(http):
    r = await http.post("/_t/command", json={"type": "extend_offer", "incidentId": "INC-1", "offerId": "OFR-1", "seconds": 999})
    assert r.status_code == 400
    assert r.json() == {"code": "invalid_command", "message": "The request is malformed."}
    assert "999" not in r.text


async def test_report_key_is_never_echoed_in_errors(http):
    secret = "SECRET-bearer-credential!"  # invalid on purpose (contains '!')
    r = await http.post("/_t/report", json={"reportKey": secret, "report": {}})
    assert r.status_code == 400
    assert "SECRET" not in r.text and "bearer" not in r.text


async def test_valid_command_passes_validation(http):
    r = await http.post("/_t/command", json={"type": "escalate", "incidentId": "INC-25001"})
    assert r.status_code == 200 and r.json() == {"ok": True, "type": "escalate"}


async def test_api_error_and_command_rejected_use_contract_shape(http):
    r = await http.get("/_t/api-error")
    assert (r.status_code, r.json()["code"]) == (403, "forbidden")
    r = await http.get("/_t/rejected")
    assert r.status_code == 409
    assert r.json() == {"code": "already_responded", "message": "This offer has already been answered."}


async def test_unexpected_exception_is_generic_500_without_details(http):
    r = await http.get("/_t/boom")
    assert r.status_code == 500
    assert r.json() == {"code": "backend_unavailable", "message": "The service is temporarily unavailable."}
    assert "secret internal detail" not in r.text and "Traceback" not in r.text
