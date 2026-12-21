"""Audit structure, citizen notes, and append-only protection for audit_events.

incidents:     adds citizen_notes (nullable, at most 500 characters).
audit_events:  adds action_code, entity_type, entity_id and metadata (structured, allowlisted audit data),
               backfills legacy rows, then installs triggers that block UPDATE, DELETE and TRUNCATE.

Order matters: the legacy backfill runs BEFORE the mutation-blocking triggers exist.

Append-only limits (be honest about them): these triggers stop the application and ordinary roles from changing audit
history. A database superuser or the table owner can still disable or drop the triggers, or change the table. In
production the application role must receive only INSERT and SELECT on audit_events (no UPDATE, DELETE, TRUNCATE or
TRIGGER privilege) and must not own the table.

Rollback: `alembic downgrade 0002` removes the triggers and function first, then the constraints, then the new columns.
That DROPS the data held in incidents.citizen_notes and the four new audit_events columns. It is reversible only
before production data is introduced.
"""
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

ACTION_CODE_PATTERN = r"^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$"
ENTITY_ID_PATTERN = r"^[A-Za-z0-9_-]{1,64}$"

UPGRADE_STATEMENTS = [
    # --- incidents ---
    "ALTER TABLE incidents ADD COLUMN citizen_notes text",
    "ALTER TABLE incidents ADD CONSTRAINT incidents_citizen_notes_length "
    "CHECK (citizen_notes IS NULL OR char_length(citizen_notes) <= 500)",
    # --- audit_events: new columns, nullable until the legacy rows are backfilled ---
    "ALTER TABLE audit_events ADD COLUMN action_code text",
    "ALTER TABLE audit_events ADD COLUMN entity_type text",
    "ALTER TABLE audit_events ADD COLUMN entity_id text",
    "ALTER TABLE audit_events ADD COLUMN metadata jsonb NOT NULL DEFAULT '{}'::jsonb",
    # --- legacy backfill (no mutation triggers exist yet) ---
    """
UPDATE audit_events SET
  action_code = 'legacy.unclassified',
  entity_type = CASE
                  WHEN incident_id IS NOT NULL THEN 'incident'
                  WHEN hospital_id IS NOT NULL THEN 'hospital'
                  ELSE 'settings'
                END,
  entity_id   = CASE
                  WHEN incident_id IS NOT NULL THEN incident_id
                  WHEN hospital_id IS NOT NULL THEN hospital_id
                  ELSE '1'
                END
WHERE action_code IS NULL
""",
    "ALTER TABLE audit_events ALTER COLUMN action_code SET NOT NULL",
    "ALTER TABLE audit_events ALTER COLUMN entity_type SET NOT NULL",
    "ALTER TABLE audit_events ALTER COLUMN entity_id SET NOT NULL",
    # --- audit_events: constraints ---
    f"ALTER TABLE audit_events ADD CONSTRAINT audit_events_action_code_format "
    f"CHECK (char_length(action_code) <= 64 AND action_code ~ '{ACTION_CODE_PATTERN}')",
    "ALTER TABLE audit_events ADD CONSTRAINT audit_events_entity_type_allowed "
    "CHECK (entity_type IN ('incident', 'offer', 'ambulance', 'hospital', 'settings'))",
    f"ALTER TABLE audit_events ADD CONSTRAINT audit_events_entity_id_format "
    f"CHECK (entity_id ~ '{ENTITY_ID_PATTERN}')",
    "ALTER TABLE audit_events ADD CONSTRAINT audit_events_metadata_object "
    "CHECK (jsonb_typeof(metadata) = 'object')",
    "ALTER TABLE audit_events ADD CONSTRAINT audit_events_metadata_size "
    "CHECK (octet_length(metadata::text) <= 2048)",
    # IS NOT DISTINCT FROM: a NULL incident_id / hospital_id can never satisfy the match.
    "ALTER TABLE audit_events ADD CONSTRAINT audit_events_incident_entity_matches "
    "CHECK (entity_type <> 'incident' OR entity_id IS NOT DISTINCT FROM incident_id)",
    "ALTER TABLE audit_events ADD CONSTRAINT audit_events_hospital_entity_matches "
    "CHECK (entity_type <> 'hospital' OR entity_id IS NOT DISTINCT FROM hospital_id)",
    # --- append-only protection (installed last, after the backfill) ---
    """
CREATE FUNCTION audit_events_block_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only'
    USING ERRCODE = 'restrict_violation', DETAIL = TG_OP;
END;
$$
""",
    "CREATE TRIGGER audit_events_block_update_delete BEFORE UPDATE OR DELETE ON audit_events "
    "FOR EACH ROW EXECUTE FUNCTION audit_events_block_mutation()",
    "CREATE TRIGGER audit_events_block_truncate BEFORE TRUNCATE ON audit_events "
    "FOR EACH STATEMENT EXECUTE FUNCTION audit_events_block_mutation()",
]

DOWNGRADE_STATEMENTS = [
    # Triggers and function first: nothing below may be blocked by them.
    "DROP TRIGGER IF EXISTS audit_events_block_truncate ON audit_events",
    "DROP TRIGGER IF EXISTS audit_events_block_update_delete ON audit_events",
    "DROP FUNCTION IF EXISTS audit_events_block_mutation()",
    "ALTER TABLE audit_events DROP CONSTRAINT IF EXISTS audit_events_hospital_entity_matches",
    "ALTER TABLE audit_events DROP CONSTRAINT IF EXISTS audit_events_incident_entity_matches",
    "ALTER TABLE audit_events DROP CONSTRAINT IF EXISTS audit_events_metadata_size",
    "ALTER TABLE audit_events DROP CONSTRAINT IF EXISTS audit_events_metadata_object",
    "ALTER TABLE audit_events DROP CONSTRAINT IF EXISTS audit_events_entity_id_format",
    "ALTER TABLE audit_events DROP CONSTRAINT IF EXISTS audit_events_entity_type_allowed",
    "ALTER TABLE audit_events DROP CONSTRAINT IF EXISTS audit_events_action_code_format",
    "ALTER TABLE audit_events DROP COLUMN IF EXISTS metadata",
    "ALTER TABLE audit_events DROP COLUMN IF EXISTS entity_id",
    "ALTER TABLE audit_events DROP COLUMN IF EXISTS entity_type",
    "ALTER TABLE audit_events DROP COLUMN IF EXISTS action_code",
    "ALTER TABLE incidents DROP CONSTRAINT IF EXISTS incidents_citizen_notes_length",
    "ALTER TABLE incidents DROP COLUMN IF EXISTS citizen_notes",
]


def upgrade() -> None:
    for statement in UPGRADE_STATEMENTS:
        op.execute(statement)


def downgrade() -> None:
    for statement in DOWNGRADE_STATEMENTS:
        op.execute(statement)
