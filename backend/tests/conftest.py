import httpx
import pytest

from app.config import Settings
from app.main import create_app

# Nothing listens on port 1: used to prove the app starts and degrades cleanly without PostgreSQL.
UNREACHABLE_DB = "postgresql+asyncpg://resq:resq@127.0.0.1:1/resqroute"


def make_settings(database_url: str = UNREACHABLE_DB) -> Settings:
    return Settings(database_url=database_url, jwt_secret="t" * 32, jwt_ttl_seconds=3600, db_connect_timeout_sec=5.0)


@pytest.fixture
async def client():
    app = create_app(make_settings())
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
        yield c
    await app.state.engine.dispose()
