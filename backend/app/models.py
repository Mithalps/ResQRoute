"""SQLAlchemy 2 models. The authoritative DDL is the Alembic migrations (`0001_initial_schema`, then the additive `0002` and `0003`);
`tests/test_migration_structure.py` checks these models stay in step with them."""

from datetime import datetime

from sqlalchemy import (
    ARRAY, BigInteger, Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, Sequence, Text, func, text,
)
from sqlalchemy.dialects.postgresql import DOUBLE_PRECISION, JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


incident_number_seq = Sequence("incident_number_seq", start=25001, metadata=Base.metadata)
offer_number_seq = Sequence("offer_number_seq", start=1, metadata=Base.metadata)

TIMESTAMPTZ = DateTime(timezone=True)


class Hospital(Base):
    __tablename__ = "hospitals"
    __table_args__ = (
        CheckConstraint("status IN ('open', 'limited', 'diversion')"),
        CheckConstraint("ed_available >= 0"),
        CheckConstraint("ed_total >= ed_available"),
        CheckConstraint("icu_available >= 0"),
        CheckConstraint("icu_total >= icu_available"),
        CheckConstraint("response_window_sec BETWEEN 15 AND 600"),
    )

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    sort_order: Mapped[int] = mapped_column(Integer)
    name: Mapped[str] = mapped_column(Text)
    short_name: Mapped[str] = mapped_column(Text)
    address: Mapped[str] = mapped_column(Text)
    lat: Mapped[float] = mapped_column(DOUBLE_PRECISION)
    lng: Mapped[float] = mapped_column(DOUBLE_PRECISION)
    pos_x: Mapped[float] = mapped_column(DOUBLE_PRECISION)
    pos_y: Mapped[float] = mapped_column(DOUBLE_PRECISION)
    capabilities: Mapped[list[str]] = mapped_column(ARRAY(Text))
    status: Mapped[str] = mapped_column(Text)
    ed_available: Mapped[int] = mapped_column(Integer)
    ed_total: Mapped[int] = mapped_column(Integer)
    icu_available: Mapped[int] = mapped_column(Integer)
    icu_total: Mapped[int] = mapped_column(Integer)
    trauma_bay_open: Mapped[bool] = mapped_column(Boolean)
    response_window_sec: Mapped[int] = mapped_column(Integer)


class Ambulance(Base):
    __tablename__ = "ambulances"
    __table_args__ = (CheckConstraint("level IN ('ALS', 'BLS')"),)

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    sort_order: Mapped[int] = mapped_column(Integer)
    call_sign: Mapped[str] = mapped_column(Text)
    level: Mapped[str] = mapped_column(Text)
    crew: Mapped[list[str]] = mapped_column(ARRAY(Text))
    status: Mapped[str] = mapped_column(Text)
    pos_x: Mapped[float] = mapped_column(DOUBLE_PRECISION)
    pos_y: Mapped[float] = mapped_column(DOUBLE_PRECISION)
    base_name: Mapped[str] = mapped_column(Text)
    incident_id: Mapped[str | None] = mapped_column(Text)


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("email = lower(email)"),
        CheckConstraint("role IN ('dispatcher', 'supervisor', 'hospital_staff')"),
        CheckConstraint("(role = 'hospital_staff') = (hospital_id IS NOT NULL)"),
    )

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, server_default=text("gen_random_uuid()"))
    email: Mapped[str] = mapped_column(Text, unique=True)
    password_hash: Mapped[str] = mapped_column(Text)
    display_name: Mapped[str] = mapped_column(Text)
    initials: Mapped[str] = mapped_column(Text)
    role: Mapped[str] = mapped_column(Text)
    role_label: Mapped[str] = mapped_column(Text)
    hospital_id: Mapped[str | None] = mapped_column(ForeignKey("hospitals.id"))
    active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    created_at: Mapped[datetime] = mapped_column(TIMESTAMPTZ, server_default=func.now())


class Incident(Base):
    __tablename__ = "incidents"
    __table_args__ = (
        CheckConstraint("severity IN ('critical', 'serious', 'stable')"),
        CheckConstraint(
            "status IN ('reported', 'verified', 'awaiting_acceptance', 'destination_confirmed', 'ambulance_assigned', "
            "'en_route_scene', 'on_scene', 'transporting', 'arrived', 'closed')"
        ),
        CheckConstraint("patients > 0"),
        CheckConstraint("verification_status IN ('unverified', 'verified', 'disputed')"),
        CheckConstraint("citizen_notes IS NULL OR char_length(citizen_notes) <= 500", name="incidents_citizen_notes_length"),
        Index("incidents_reported_at", "reported_at"),
    )

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    title: Mapped[str] = mapped_column(Text)
    severity: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text)
    reported_at: Mapped[datetime] = mapped_column(TIMESTAMPTZ)
    source: Mapped[str] = mapped_column(Text)
    reporter_name: Mapped[str] = mapped_column(Text)
    reporter_phone: Mapped[str | None] = mapped_column(Text)
    address: Mapped[str] = mapped_column(Text)
    lat: Mapped[float] = mapped_column(DOUBLE_PRECISION)
    lng: Mapped[float] = mapped_column(DOUBLE_PRECISION)
    pos_x: Mapped[float] = mapped_column(DOUBLE_PRECISION)
    pos_y: Mapped[float] = mapped_column(DOUBLE_PRECISION)
    patients: Mapped[int] = mapped_column(Integer)
    injuries: Mapped[list] = mapped_column(JSONB)
    details: Mapped[str] = mapped_column(Text)
    verification_status: Mapped[str] = mapped_column(Text)
    verification_method: Mapped[str] = mapped_column(Text)
    verification_notes: Mapped[str] = mapped_column(Text)
    verified_at: Mapped[datetime | None] = mapped_column(TIMESTAMPTZ)
    required_capabilities: Mapped[list[str]] = mapped_column(ARRAY(Text))
    destination_hospital_id: Mapped[str | None] = mapped_column(ForeignKey("hospitals.id"))
    ambulance_id: Mapped[str | None] = mapped_column(ForeignKey("ambulances.id"))
    arrival_confirmed_at: Mapped[datetime | None] = mapped_column(TIMESTAMPTZ)
    escalated: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    report_key: Mapped[str | None] = mapped_column(Text, unique=True)
    tracking_token_hash: Mapped[str | None] = mapped_column(Text, unique=True)
    citizen_notes: Mapped[str | None] = mapped_column(Text)  # migration 0003; citizen-written, never shown to hospitals


class Offer(Base):
    __tablename__ = "offers"
    __table_args__ = (
        CheckConstraint("status IN ('pending', 'accepted', 'declined', 'expired', 'withdrawn')"),
        CheckConstraint("expires_at > sent_at"),
        Index("offers_incident", "incident_id"),
        Index("offers_pending_expiry", "expires_at", postgresql_where=text("status = 'pending'")),
        Index("offers_one_accepted_per_incident", "incident_id", unique=True, postgresql_where=text("status = 'accepted'")),
        Index("offers_one_pending_per_incident", "incident_id", unique=True, postgresql_where=text("status = 'pending'")),
    )

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    incident_id: Mapped[str] = mapped_column(ForeignKey("incidents.id"))
    hospital_id: Mapped[str] = mapped_column(ForeignKey("hospitals.id"))
    status: Mapped[str] = mapped_column(Text)
    rank: Mapped[int] = mapped_column(Integer)
    score: Mapped[int] = mapped_column(Integer)
    sent_at: Mapped[datetime] = mapped_column(TIMESTAMPTZ)
    expires_at: Mapped[datetime] = mapped_column(TIMESTAMPTZ)
    responded_at: Mapped[datetime | None] = mapped_column(TIMESTAMPTZ)
    reason: Mapped[str | None] = mapped_column(Text)
    automatic: Mapped[bool] = mapped_column(Boolean)
    responded_by_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"))


class AuditEvent(Base):
    __tablename__ = "audit_events"
    __table_args__ = (
        CheckConstraint("actor IN ('system', 'dispatcher', 'hospital', 'ambulance', 'citizen')"),
        CheckConstraint("tone IN ('emergency', 'warning', 'success', 'info', 'neutral')"),
        CheckConstraint("outcome IN ('applied', 'rejected')"),
        # Migration 0003. Rows are append-only (triggers block UPDATE, DELETE and TRUNCATE).
        CheckConstraint(
            r"char_length(action_code) <= 64 AND action_code ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$'",
            name="audit_events_action_code_format",
        ),
        CheckConstraint(
            "entity_type IN ('incident', 'offer', 'ambulance', 'hospital', 'settings')",
            name="audit_events_entity_type_allowed",
        ),
        CheckConstraint(r"entity_id ~ '^[A-Za-z0-9_-]{1,64}$'", name="audit_events_entity_id_format"),
        CheckConstraint("jsonb_typeof(metadata) = 'object'", name="audit_events_metadata_object"),
        CheckConstraint("octet_length(metadata::text) <= 2048", name="audit_events_metadata_size"),
        CheckConstraint(
            "entity_type <> 'incident' OR entity_id IS NOT DISTINCT FROM incident_id",
            name="audit_events_incident_entity_matches",
        ),
        CheckConstraint(
            "entity_type <> 'hospital' OR entity_id IS NOT DISTINCT FROM hospital_id",
            name="audit_events_hospital_entity_matches",
        ),
        Index("audit_events_incident", "incident_id", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    incident_id: Mapped[str | None] = mapped_column(ForeignKey("incidents.id"))
    hospital_id: Mapped[str | None] = mapped_column(ForeignKey("hospitals.id"))
    at: Mapped[datetime] = mapped_column(TIMESTAMPTZ)
    actor: Mapped[str] = mapped_column(Text)
    actor_name: Mapped[str] = mapped_column(Text)
    actor_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(Text)
    detail: Mapped[str | None] = mapped_column(Text)
    tone: Mapped[str] = mapped_column(Text)
    outcome: Mapped[str] = mapped_column(Text)
    action_code: Mapped[str] = mapped_column(Text)
    entity_type: Mapped[str] = mapped_column(Text)
    entity_id: Mapped[str] = mapped_column(Text)
    # `metadata` is reserved on declarative classes, so the attribute has another name; the column is "metadata".
    event_metadata: Mapped[dict] = mapped_column("metadata", JSONB, server_default=text("'{}'::jsonb"))


class Settings(Base):
    __tablename__ = "settings"
    __table_args__ = (CheckConstraint("id = 1"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    auto_fallback: Mapped[bool] = mapped_column(Boolean)


# Hospital console reads: "my offers, newest first" (migration 0002).
Index("offers_hospital_sent", Offer.__table__.c.hospital_id, Offer.__table__.c.sent_at.desc())
