import dataclasses

import httpx
import pytest
from fastapi import Request

from app.main import create_app
from app.schemas import WireCommand
from tests.conftest import make_settings

LIMIT = 1024
TOO_LARGE = {"code": "invalid_command", "message": "Request body too large."}


@pytest.fixture
async def http():
    app = create_app(dataclasses.replace(make_settings(), max_body_bytes=LIMIT))

    @app.post("/_t/echo")
    async def echo(request: Request):
        return {"n": len(await request.body())}

    @app.post("/_t/command")
    async def command(body: WireCommand):
        return {"ok": True}

    @app.get("/_t/ping")
    async def ping():
        return {"ok": True}

    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
    await app.state.engine.dispose()


def chunks(count: int, size: int, prefix: bytes = b""):
    async def generate():  # no Content-Length: sent as chunked
        if prefix:
            yield prefix
        for _ in range(count):
            yield b"x" * size

    return generate()


async def test_body_within_limit_is_accepted(http):
    assert (await http.post("/_t/echo", content=b"x" * 100)).json() == {"n": 100}


async def test_body_exactly_at_limit_is_accepted(http):
    r = await http.post("/_t/echo", content=b"x" * LIMIT)
    assert r.status_code == 200 and r.json() == {"n": LIMIT}


async def test_declared_oversize_body_gets_413_in_contract_shape(http):
    r = await http.post("/_t/echo", content=b"x" * (LIMIT + 1))
    assert r.status_code == 413
    assert r.json() == TOO_LARGE
    assert r.headers["cache-control"] == "no-store"


async def test_chunked_oversize_body_cannot_bypass_the_limit(http):
    r = await http.post("/_t/echo", content=chunks(4, 512))
    assert r.status_code == 413
    assert r.json() == TOO_LARGE


async def test_chunked_body_within_limit_is_accepted(http):
    r = await http.post("/_t/echo", content=chunks(2, 256))
    assert r.status_code == 200 and r.json() == {"n": 512}


async def test_oversize_body_on_a_validated_route_is_still_413(http):
    # FastAPI turns body-read exceptions into its own 400; the middleware must replace that with the 413.
    r = await http.post("/_t/command", content=chunks(4, 600, prefix=b'{"type":"escalate","incidentId":"'))
    assert r.status_code == 413
    assert r.json() == TOO_LARGE


async def test_requests_without_a_body_are_unaffected(http):
    assert (await http.get("/_t/ping")).json() == {"ok": True}
