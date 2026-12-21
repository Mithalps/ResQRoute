"""Index for hospital-scoped offer reads.

Adds `offers (hospital_id, sent_at DESC)`. Pure index: no table, column or data change.
Rollback: `alembic downgrade 0001` drops the index and touches nothing else.
"""
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE INDEX offers_hospital_sent ON offers (hospital_id, sent_at DESC)")


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS offers_hospital_sent")
