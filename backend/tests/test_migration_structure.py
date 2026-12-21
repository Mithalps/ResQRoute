"""Offline checks: no database needed. Renders the migration to SQL and compares it with the models."""
import io
import re
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory

from app.models import Base

BACKEND = Path(__file__).resolve().parent.parent


def _config() -> Config:
    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "migrations"))
    return cfg


def _offline_sql(monkeypatch, target: str = "head") -> str:
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@localhost/x")
    cfg = _config()
    cfg.output_buffer = io.StringIO()
    command.upgrade(cfg, target, sql=True)
    return cfg.output_buffer.getvalue()


def test_single_linear_head():
    script = ScriptDirectory.from_config(_config())
    assert script.get_heads() == ["0003"]
    assert script.get_revision("0003").down_revision == "0002"
    assert script.get_revision("0002").down_revision == "0001"
    assert script.get_revision("0001").down_revision is None


def test_offline_sql_matches_models(monkeypatch):
    sql = _offline_sql(monkeypatch)
    for table in Base.metadata.sorted_tables:
        block = re.search(rf"CREATE TABLE {table.name} \((.*?)\n\)", sql, re.S)
        assert block, f"{table.name} missing from migration"
        columns = [m.group(1) for line in block.group(1).splitlines() if (m := re.match(r"\s{2}(\w+)\s", line))
                   and m.group(1) not in ("CHECK", "PRIMARY", "UNIQUE", "FOREIGN")]
        # Columns added by later migrations (ALTER TABLE ... ADD COLUMN), in the order the migrations add them.
        columns += re.findall(rf"ALTER TABLE {table.name} ADD COLUMN (\w+)\s", sql)
        assert columns == [c.name for c in table.columns], table.name
    for index in ("offers_one_accepted_per_incident", "offers_one_pending_per_incident", "offers_pending_expiry"):
        assert f"INDEX {index}" in sql
    assert "CREATE SEQUENCE incident_number_seq START 25001" in sql
    assert "CREATE INDEX offers_hospital_sent ON offers (hospital_id, sent_at DESC)" in sql


def test_models_declare_the_0002_index():
    from sqlalchemy.dialects import postgresql
    from sqlalchemy.schema import CreateIndex

    index = next(i for i in Base.metadata.tables["offers"].indexes if i.name == "offers_hospital_sent")
    ddl = " ".join(str(CreateIndex(index).compile(dialect=postgresql.dialect())).split())
    assert "CREATE INDEX offers_hospital_sent ON offers (hospital_id, sent_at DESC)" in ddl


def test_0002_downgrade_only_drops_the_index(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@localhost/x")
    cfg = _config()
    cfg.output_buffer = io.StringIO()
    command.downgrade(cfg, "0002:0001", sql=True)
    sql = cfg.output_buffer.getvalue()
    assert "DROP INDEX IF EXISTS offers_hospital_sent" in sql
    assert "DROP TABLE" not in sql and "DELETE" not in sql and "TRUNCATE" not in sql
