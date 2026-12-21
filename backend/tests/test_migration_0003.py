"""Offline checks for migration 0003 (no database needed): ordering, downgrade safety, and model/migration agreement."""
import io
import re

from alembic import command

from app.models import AuditEvent, Base, Incident
from tests.test_migration_structure import _config, _offline_sql

NEW_CONSTRAINTS = {
    "incidents": ["incidents_citizen_notes_length"],
    "audit_events": [
        "audit_events_action_code_format", "audit_events_entity_type_allowed", "audit_events_entity_id_format",
        "audit_events_metadata_object", "audit_events_metadata_size", "audit_events_incident_entity_matches",
        "audit_events_hospital_entity_matches",
    ],
}


def _squash(sql: str) -> str:
    return " ".join(sql.split())


def _sql_between(monkeypatch, spec: str, direction: str) -> str:
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@localhost/x")
    cfg = _config()
    cfg.output_buffer = io.StringIO()
    (command.upgrade if direction == "up" else command.downgrade)(cfg, spec, sql=True)
    return cfg.output_buffer.getvalue()


def test_0003_upgrade_backfills_before_installing_triggers(monkeypatch):
    sql = _sql_between(monkeypatch, "0002:0003", "up")
    backfill = sql.index("legacy.unclassified")
    assert backfill < sql.index("CREATE FUNCTION audit_events_block_mutation")
    assert backfill < sql.index("CREATE TRIGGER audit_events_block_update_delete")
    assert backfill < sql.index("CREATE TRIGGER audit_events_block_truncate")
    # The NOT NULL flips come after the backfill; the triggers come after the NOT NULL flips.
    assert backfill < sql.index("ALTER COLUMN action_code SET NOT NULL") < sql.index("CREATE FUNCTION")


def test_0003_upgrade_installs_row_and_statement_triggers(monkeypatch):
    sql = _squash(_sql_between(monkeypatch, "0002:0003", "up"))
    assert ("CREATE TRIGGER audit_events_block_update_delete BEFORE UPDATE OR DELETE ON audit_events "
            "FOR EACH ROW EXECUTE FUNCTION audit_events_block_mutation()") in sql
    assert ("CREATE TRIGGER audit_events_block_truncate BEFORE TRUNCATE ON audit_events "
            "FOR EACH STATEMENT EXECUTE FUNCTION audit_events_block_mutation()") in sql


def test_0003_upgrade_changes_nothing_destructive(monkeypatch):
    sql = _sql_between(monkeypatch, "0002:0003", "up")
    assert "DROP TABLE" not in sql and "TRUNCATE TABLE" not in sql and "DELETE FROM" not in sql


def test_0003_downgrade_removes_triggers_and_function_before_columns(monkeypatch):
    sql = _sql_between(monkeypatch, "0003:0002", "down")
    first_column_drop = sql.index("DROP COLUMN")
    for needle in ("DROP TRIGGER IF EXISTS audit_events_block_truncate",
                   "DROP TRIGGER IF EXISTS audit_events_block_update_delete",
                   "DROP FUNCTION IF EXISTS audit_events_block_mutation()"):
        assert sql.index(needle) < first_column_drop, needle
    assert "DROP TABLE" not in sql and "DELETE FROM" not in sql and "TRUNCATE TABLE" not in sql


def test_0003_downgrade_drops_every_constraint_it_added(monkeypatch):
    sql = _sql_between(monkeypatch, "0003:0002", "down")
    for names in NEW_CONSTRAINTS.values():
        for name in names:
            assert f"DROP CONSTRAINT IF EXISTS {name}" in sql, name


def test_models_declare_exactly_the_0003_constraints_and_they_match_the_migration_text(monkeypatch):
    from sqlalchemy import CheckConstraint

    sql = _squash(_sql_between(monkeypatch, "0002:0003", "up"))
    for table_name, names in NEW_CONSTRAINTS.items():
        table = Base.metadata.tables[table_name]
        named = {c.name: c for c in table.constraints if isinstance(c, CheckConstraint) and c.name in names}
        assert sorted(named) == sorted(names), table_name
        for name, constraint in named.items():
            expected = f"ADD CONSTRAINT {name} CHECK ({_squash(str(constraint.sqltext))})"
            assert expected in sql, name


def test_models_expose_the_new_columns():
    assert "citizen_notes" in Incident.__table__.c
    for column in ("action_code", "entity_type", "entity_id", "metadata"):
        assert column in AuditEvent.__table__.c
        assert AuditEvent.__table__.c[column].nullable is False
    assert Incident.__table__.c.citizen_notes.nullable is True
    # `metadata` is reserved on declarative classes, so the attribute is renamed while the column keeps its name.
    assert AuditEvent.event_metadata.property.columns[0].name == "metadata"


def test_combined_offline_sql_still_matches_models(monkeypatch):
    sql = _offline_sql(monkeypatch)
    assert re.findall(r"ALTER TABLE incidents ADD COLUMN (\w+)\s", sql) == ["citizen_notes"]
    assert re.findall(r"ALTER TABLE audit_events ADD COLUMN (\w+)\s", sql) == [
        "action_code", "entity_type", "entity_id", "metadata"]
