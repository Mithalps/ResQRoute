async def test_health_ok_without_database(client):
    r = await client.get("/api/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "service": "resqroute-backend"}
    assert r.headers["cache-control"] == "no-store"


async def test_health_db_reports_unavailable_without_leaking_details(client):
    r = await client.get("/api/health/db")
    assert r.status_code == 503
    assert r.json() == {"code": "backend_unavailable", "message": "The database is unavailable."}


async def test_unknown_route_is_404(client):
    assert (await client.get("/api/v1/dispatch/state")).status_code == 404  # Phase 2, not built yet
