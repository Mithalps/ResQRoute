"""Initial schema: hospitals, ambulances, users, incidents, offers, audit_events, settings.

Converted verbatim from the former backend/migrations/001_init.sql (all constraints, indexes,
sequences, foreign keys and the settings seed row preserved). Statements are executed one by one
because asyncpg cannot run several commands in a single call.
"""
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

STATEMENTS = [
    """
CREATE TABLE hospitals (
  id                  text PRIMARY KEY,
  sort_order          int NOT NULL,
  name                text NOT NULL,
  short_name          text NOT NULL,
  address             text NOT NULL,
  lat                 double precision NOT NULL,
  lng                 double precision NOT NULL,
  pos_x               double precision NOT NULL,
  pos_y               double precision NOT NULL,
  capabilities        text[] NOT NULL,
  status              text NOT NULL CHECK (status IN ('open', 'limited', 'diversion')),
  ed_available        int NOT NULL CHECK (ed_available >= 0),
  ed_total            int NOT NULL CHECK (ed_total >= ed_available),
  icu_available       int NOT NULL CHECK (icu_available >= 0),
  icu_total           int NOT NULL CHECK (icu_total >= icu_available),
  trauma_bay_open     boolean NOT NULL,
  response_window_sec int NOT NULL CHECK (response_window_sec BETWEEN 15 AND 600)
)
""",
    """
CREATE TABLE ambulances (
  id          text PRIMARY KEY,
  sort_order  int NOT NULL,
  call_sign   text NOT NULL,
  level       text NOT NULL CHECK (level IN ('ALS', 'BLS')),
  crew        text[] NOT NULL,
  status      text NOT NULL,
  pos_x       double precision NOT NULL,
  pos_y       double precision NOT NULL,
  base_name   text NOT NULL,
  incident_id text
)
""",
    """
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text NOT NULL,
  display_name  text NOT NULL,
  initials      text NOT NULL,
  role          text NOT NULL CHECK (role IN ('dispatcher', 'supervisor', 'hospital_staff')),
  role_label    text NOT NULL,
  hospital_id   text REFERENCES hospitals (id),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK ((role = 'hospital_staff') = (hospital_id IS NOT NULL))
)
""",
    """
CREATE SEQUENCE incident_number_seq START 25001
""",
    """
CREATE SEQUENCE offer_number_seq START 1
""",
    """
CREATE TABLE incidents (
  id                     text PRIMARY KEY,
  title                  text NOT NULL,
  severity               text NOT NULL CHECK (severity IN ('critical', 'serious', 'stable')),
  status                 text NOT NULL CHECK (status IN (
                           'reported', 'verified', 'awaiting_acceptance', 'destination_confirmed', 'ambulance_assigned',
                           'en_route_scene', 'on_scene', 'transporting', 'arrived', 'closed')),
  reported_at            timestamptz NOT NULL,
  source                 text NOT NULL,
  reporter_name          text NOT NULL,
  reporter_phone         text,
  address                text NOT NULL,
  lat                    double precision NOT NULL,
  lng                    double precision NOT NULL,
  pos_x                  double precision NOT NULL,
  pos_y                  double precision NOT NULL,
  patients               int NOT NULL CHECK (patients > 0),
  injuries               jsonb NOT NULL,
  details                text NOT NULL,
  verification_status    text NOT NULL CHECK (verification_status IN ('unverified', 'verified', 'disputed')),
  verification_method    text NOT NULL,
  verification_notes     text NOT NULL,
  verified_at            timestamptz,
  required_capabilities  text[] NOT NULL,
  destination_hospital_id text REFERENCES hospitals (id),
  ambulance_id           text REFERENCES ambulances (id),
  arrival_confirmed_at   timestamptz,
  escalated              boolean NOT NULL DEFAULT false,
  report_key             text UNIQUE,
  tracking_token_hash    text UNIQUE
)
""",
    """
CREATE INDEX incidents_reported_at ON incidents (reported_at)
""",
    """
CREATE TABLE offers (
  id                   text PRIMARY KEY,
  incident_id          text NOT NULL REFERENCES incidents (id),
  hospital_id          text NOT NULL REFERENCES hospitals (id),
  status               text NOT NULL CHECK (status IN ('pending', 'accepted', 'declined', 'expired', 'withdrawn')),
  rank                 int NOT NULL,
  score                int NOT NULL,
  sent_at              timestamptz NOT NULL,
  expires_at           timestamptz NOT NULL,
  responded_at         timestamptz,
  reason               text,
  automatic            boolean NOT NULL,
  responded_by_user_id uuid REFERENCES users (id),
  CHECK (expires_at > sent_at)
)
""",
    """
CREATE INDEX offers_incident ON offers (incident_id)
""",
    """
CREATE INDEX offers_pending_expiry ON offers (expires_at) WHERE status = 'pending'
""",
    """
CREATE UNIQUE INDEX offers_one_accepted_per_incident ON offers (incident_id) WHERE status = 'accepted'
""",
    """
CREATE UNIQUE INDEX offers_one_pending_per_incident ON offers (incident_id) WHERE status = 'pending'
""",
    """
CREATE TABLE audit_events (
  id            bigserial PRIMARY KEY,
  incident_id   text REFERENCES incidents (id),
  hospital_id   text REFERENCES hospitals (id),
  at            timestamptz NOT NULL,
  actor         text NOT NULL CHECK (actor IN ('system', 'dispatcher', 'hospital', 'ambulance', 'citizen')),
  actor_name    text NOT NULL,
  actor_user_id uuid REFERENCES users (id),
  action        text NOT NULL,
  detail        text,
  tone          text NOT NULL CHECK (tone IN ('emergency', 'warning', 'success', 'info', 'neutral')),
  outcome       text NOT NULL CHECK (outcome IN ('applied', 'rejected'))
)
""",
    """
CREATE INDEX audit_events_incident ON audit_events (incident_id, id)
""",
    """
CREATE TABLE settings (
  id            int PRIMARY KEY CHECK (id = 1),
  auto_fallback boolean NOT NULL
)
""",
    """
INSERT INTO settings (id, auto_fallback) VALUES (1, true)
""",
]


def upgrade() -> None:
    for statement in STATEMENTS:
        op.execute(statement)


def downgrade() -> None:
    for table in ("audit_events", "offers", "incidents", "users", "ambulances", "hospitals", "settings"):
        op.execute(f"DROP TABLE IF EXISTS {table}")
    op.execute("DROP SEQUENCE IF EXISTS offer_number_seq")
    op.execute("DROP SEQUENCE IF EXISTS incident_number_seq")
