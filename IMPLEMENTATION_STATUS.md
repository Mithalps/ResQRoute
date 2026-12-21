# ResQRoute backend: implementation status

## Phase 1: COMPLETE (verified locally by the project owner, Windows, PostgreSQL 16)

Results below were run and reported by the project owner on their own machine. They were not executed in the
authoring sandbox, which had no PostgreSQL, Docker, network, or Python dependencies.

| # | Acceptance criterion | Result |
|---|---|---|
| 1 | FastAPI application starts | Verified |
| 2 | PostgreSQL 16 starts and the backend connects (SQLAlchemy 2 async + asyncpg) | Verified |
| 3 | Alembic migration `0001` applies; downgrade/upgrade roundtrip | Verified |
| 4 | `/api/health` and `/api/health/db` | Verified |
| 5 | Tests that do not need PostgreSQL | Verified |
| 6 | PostgreSQL integration tests | Verified |

Full test suite: **13 passed, 0 failed.**

Not part of Phase 1 and not built: auth routes, `/api/v1/*` endpoints, seed data, command handling, SSE.

## Known warnings (non-fatal)
Two deprecation warnings appear during the test run. They do not fail any test and no code was changed for them.
Exact text: not yet recorded here (the run output was not shared with the author). Paste it and this section will be completed.

## Windows note
On Windows, `TEST_DATABASE_URL` must use `127.0.0.1`, not `localhost`, or asyncpg times out connecting:
`postgresql://resq:resq@127.0.0.1:5432/resqroute_test`
(Docker Compose already publishes Postgres on `127.0.0.1`. The `localhost` examples in the `test_db_integration.py`
docstring and in the commands below are the Linux/macOS form.)

## Files changed in Phase 1 (vs. the original `res-qr-oute-stage-c-backend.zip`)
Added:
- `.env.example`, `docker-compose.yml`, `IMPLEMENTATION_STATUS.md`
- `backend/Dockerfile`, `backend/.dockerignore`, `backend/alembic.ini`
- `backend/app/__init__.py`, `app/main.py`, `app/models.py`, `app/routers/__init__.py`, `app/routers/health.py`
- `backend/migrations/env.py`, `migrations/script.py.mako`, `migrations/versions/0001_initial_schema.py`
- `backend/tests/__init__.py`, `conftest.py`, `test_config.py`, `test_health.py`, `test_migration_structure.py`, `test_db_integration.py`

Modified:
- `.gitignore` (fixed missing newline that hid `.env.example`; added Python ignores)
- `backend/app/config.py` (URL normalisation, pool settings; JWT fail-closed check kept)
- `backend/app/db.py` (sync psycopg pool and SQL runner replaced by async SQLAlchemy/asyncpg)
- `backend/app/security.py` (only `load_user` / `current_user` made async; JWT and Argon2 logic unchanged)
- `backend/pyproject.toml` (psycopg removed; sqlalchemy, asyncpg, alembic, pytest-asyncio added)

Removed:
- `backend/migrations/001_init.sql` (converted verbatim into `0001_initial_schema.py`)

Unchanged: the entire frontend, all Next.js API routes, `lib/dispatch/*`, `backend/app/matching.py`, `triage.py`, `errors.py`.

Post-verification fix: `test_db_integration.py` line 40 now casts `server_version_num` to `int` before the PostgreSQL 16 check.

## Commands
```bash
# Docker (full stack)
cp .env.example .env            # set JWT_SECRET: openssl rand -hex 32
docker compose up --build       # runs migrations, serves http://localhost:8000
curl localhost:8000/api/health ; curl localhost:8000/api/health/db

# Tests without a database
cd backend && uv sync && uv run pytest -m "not postgres"

# Full suite with PostgreSQL 16 (throwaway DB; the test downgrades to base)
docker compose up -d db
docker compose exec db createdb -U resq resqroute_test
cd backend && TEST_DATABASE_URL=postgresql://resq:resq@127.0.0.1:5432/resqroute_test uv run pytest

# Migration only
cd backend && DATABASE_URL=postgresql://resq:resq@127.0.0.1:5432/resqroute uv run alembic upgrade head
```
If a database was previously created by the old SQL runner (`schema_migrations` table), drop it first or run `alembic stamp 0001`.

## Remaining work
- Phase 2: T1, T2 and T3 are complete (see below). T4 is in progress: S1, S2 and S3 are implemented (see "T4 / S1", "T4 / S2", "T4 / S3"); S4 to S8 await the project owner's explicit approval. T5 onward: not started.

---

# Phase 2 (in progress, delivered task by task): T1, T2 and T3 COMPLETE

Approved decisions: D1 BFF cookie clearing only (no backend revocation; JWT lifetime set to 1 hour in T5), D2 background expiry
sweeper plus lazy checks, D3 hospital isolation (own full record; identity-only for other destination hospitals; citizen
free-text notes hidden; another hospital's offer returns 404 `unknown_offer`), D4 BFF client-IP forwarding with trusted-proxy
rules and `rate_limited` / HTTP 429, D5 polling only (3 s), D6 server constants for dispatcher console/sector,
D7 `rate_limited` in the shared contract, D8 ambulance position changes only at status transitions (labelled simulated),
D9 dispatcher and supervisor may change auto-fallback, D10 deterministic report-replay token (below).

| Task | State |
|---|---|
| T1 Wire schemas, error mapping, body-size limit | **Complete.** Verified locally by the developer (see "Recorded verification results") |
| T2 Migration `0002` + model update | **Complete.** Verified locally by the developer (see "Recorded verification results") |
| T3 Synthetic database seed data | **Complete.** Approved for T3 only. Verified locally by the developer (Windows, PostgreSQL 16); see "T3" below |
| T4 Projection and audit foundation | **In progress.** S1 (migration `0003`) complete and developer-verified on Windows. S2 (principal types) implemented, awaiting developer verification. S3 (audit registry and writer) implemented per the approved specification, awaiting developer verification. S4 to S8 not started. See "T4 / S1" to "T4 / S3" below |
| T5 onward | Not started. Waiting for explicit approval |

## T1 / T2 changes
- New: `backend/app/schemas.py`, `backend/app/middleware.py`, `backend/migrations/versions/0002_offers_hospital_index.py`,
  `backend/tests/{test_schemas,test_error_contract,test_body_limit}.py`.
- Edited (additive): `backend/app/errors.py` (code to status table, `api_error`), `backend/app/config.py`
  (`max_body_bytes`, env `MAX_BODY_BYTES`, default 32768, clamped 1 KiB to 1 MiB), `backend/app/main.py`
  (contract-shaped handlers for ApiError, CommandRejected, validation, HTTP and unexpected errors; body-limit middleware),
  `backend/app/models.py` (index `offers_hospital_sent`), `lib/dispatch/contracts.ts` (`'rate_limited'` added to
  `CommandRejectionCode`; type-only), `backend/tests/test_migration_structure.py` (head is now `0002`; +2 tests),
  `backend/tests/test_db_integration.py` (+1 test).
- Not touched: migration `0001`, `db.py`, `security.py`, `matching.py`, `triage.py`, health router, Dockerfile, compose,
  demo mode (`workflow.ts`, `store.ts`, `demo-data.ts`, `simulation.ts`), all other frontend files.

## Migration 0002
Adds `offers (hospital_id, sent_at DESC)`; no table, column or data change.
Rollback: `alembic downgrade 0001` drops that index only. PostgreSQL DDL is transactional, so a failed upgrade leaves the
version at `0001`. On a large production table use `CREATE INDEX CONCURRENTLY` instead (not needed for this prototype).

## Error contract
Every error is `{code, message}`. Statuses: 400 `invalid_command`, 401 `unauthorized`, 403 `forbidden`, 404 `not_found` /
`unknown_offer`, 413 `invalid_command` (body too large), 429 `rate_limited`, 409 `not_applicable` / `conflict` /
`already_responded` / `expired` / `destination_taken`, 500/503 `backend_unavailable`. `wrong_hospital` and
`http_mode_disabled` are in the frontend contract but never emitted by the backend. Validation errors are generic and never
echo submitted values.

## Designed for T9 (report replay). Not implemented yet
- `token = base64url(HMAC-SHA256(TRACKING_TOKEN_KEY, "resqroute:tracking:v1:" + reportKey))`; `tracking_token_hash` stores
  `sha256(token)`. The hash is written once at creation and never overwritten, so retries and concurrent duplicates cannot
  invalidate an existing token. Create uses `INSERT ... ON CONFLICT (report_key) DO NOTHING RETURNING`.
- `reportKey` is a secret bearer credential: 32 to 64 characters from a CSPRNG (enforced already in `schemas.py`), never in
  URLs, logs, analytics or error messages, returned only to its owner. The frontend fallback key in `report-form.tsx`
  (`rk-<Date.now()>-<Math.random()>`) is too weak and is replaced in T9.
- `TRACKING_TOKEN_KEY`: validated at startup (at least 32 characters, fail closed), independent of `JWT_SECRET`, never logged.
- Use `hmac.new(..., hashlib.sha256)` for derivation and `hmac.compare_digest` for every token or hash comparison.
- **Rotating `TRACKING_TOKEN_KEY` breaks report replay for previously created reports** (the recomputed token no longer
  matches the stored hash, so replay returns 409). Tokens already issued stay valid because their hash is unchanged.
- Replay with a different payload returns the original incident unchanged; replay after the 24 h tracking window returns 409.

## Recorded verification results (T1 / T2)

Source: results supplied by the developer from their own local runs. They were not executed in the authoring sandbox
and have not been independently reproduced by the author of this document.

### Locally verified (developer-reported)
| # | Check | Result |
|---|---|---|
| 1 | `uv run pytest -m "not postgres" -vv` | 40 passed, 5 deselected |
| 2 | Full test suite with PostgreSQL 16 | 45 passed |
| 3 | Alembic: upgrade, downgrade to `0001`, re-upgrade to head | Successful |
| 4 | Index `offers_hospital_sent` on `(hospital_id, sent_at DESC)` verified using PostgreSQL | Verified |
| 5 | Frontend TypeScript contract check, TypeScript 5.7.3 | Passed, no errors |

Result 2 (45) equals result 1 (40) plus the 5 PostgreSQL-marked tests that were deselected in result 1.

### Not performed / not reported (do not treat as verified)
- Any check not listed above, including: linting or formatting (e.g. ruff), static type-checking of the Python code (e.g. mypy),
  a full frontend build or lint (only the contract type-check in item 5 was run), a Docker image build or
  `docker compose up --build` run of the full stack, requests against a running server to observe the error contract and the
  413 body-limit response over HTTP, and Linux/macOS runs (the operating system of the run is not stated beyond PostgreSQL 16).
- Query-plan evidence (`EXPLAIN`) that the planner uses `offers_hospital_sent`: not reported. Item 4 is recorded as the developer stated it.
- `CREATE INDEX CONCURRENTLY` on a large production table: not applicable to this prototype and not tested.
- Date and commit of the verification run: not supplied.
- Known deprecation warnings: still unrecorded (see "Known warnings" above).
- T3 (see its own section): the results above do not cover it. T4 onward: not started.

## Verification commands (reference; Windows PowerShell)
These are the commands behind the checks above, kept for re-running.
```powershell
cd <project>\backend
uv sync

# 1. Tests that need no database (expected: 40 passed, 5 deselected)
uv run pytest -m "not postgres"

# 2. PostgreSQL 16
cd <project>
docker compose up -d db
docker compose exec db createdb -U resq resqroute_test   # ignore "already exists"
cd backend
$env:TEST_DATABASE_URL = "postgresql://resq:resq@127.0.0.1:5432/resqroute_test"
uv run pytest                                            # expected: 45 passed

# 3. Migration upgrade / rollback by hand
$env:DATABASE_URL = "postgresql://resq:resq@127.0.0.1:5432/resqroute_test"
uv run alembic upgrade head        # -> 0002
uv run alembic current             # 0002 (head)
uv run alembic downgrade 0001      # drops offers_hospital_sent only
uv run alembic current             # 0001
uv run alembic upgrade head        # back to 0002
docker compose exec db psql -U resq -d resqroute_test -c "\d offers"   # index offers_hospital_sent present

# 4. Frontend type-check of the touched contract (from the project root)
npx tsc --noEmit --ignoreConfig --strict --skipLibCheck --target es2022 --moduleResolution bundler --module esnext lib/dispatch/contracts.ts lib/dispatch/workflow.ts lib/dispatch/types.ts
```

---

## T3: Synthetic database seed data (COMPLETE)

Scope note: the Phase 2 implementation plan was not in the files supplied for T3, so scope was derived from the approved
T3 brief, the schema, and the front-end demo dataset (`lib/dispatch/demo-data.ts`). **If the plan requires more than the
records below (for example demo incidents, offers or audit events), say so; they are not seeded.**

### What is seeded (reference data only)
| Table | Rows | Notes |
|---|---|---|
| `settings` | 1 | Row `id = 1` is created by migration `0001`; the seed only ensures it exists and never changes `auto_fallback`. |
| `hospitals` | 6 | Same ids, names, addresses, capabilities, beds, status as the front-end demo (`hsp-stmary`, `hsp-riverside`, `hsp-northgate`, `hsp-harbourside`, `hsp-westfield`, `hsp-eastbrook`). |
| `ambulances` | 7 | Same ids and crews as the demo (`amb-09` ... `amb-17`). All start `available` at their station with `incident_id` NULL, except `amb-17` (`out_of_service`). |
| `users` | 8 | 1 dispatcher, 1 supervisor, 6 hospital staff (one per hospital, `hospital_id` set; the other roles have none). |

Not seeded: incidents, offers, audit events (operational records; also avoids ambulances pointing at incidents that do not exist).
Hospitals keep the demo's beds/status mix (one `limited`, one `diversion`), so the matching engine has realistic variety.

### Behaviour and safety
- **Idempotent, never overwrites:** every insert is `ON CONFLICT DO NOTHING` (no update path exists). Re-running adds nothing and
  leaves live hospital capacity, ambulance state, `settings.auto_fallback`, and any user's password hash, role or `active` flag as they are.
  Consequence: editing `seed_data.py` later does not change rows already in a database; delete the row (or reset the database) to re-seed it.
- **Deterministic keys:** hospital and ambulance ids are fixed text ids; user ids are `uuid5(namespace, email)`.
- **One transaction:** any failure rolls back the whole run. A user whose e-mail already exists is left untouched even if its id differs.
- **No secrets in source or output:** passwords come from `SEED_USER_PASSWORD` (at least 12 characters) and are hashed with Argon2, a separate
  salt per user. The variable is only required when a seed user is missing. Passwords, hashes and the database URL are never printed;
  database errors are reported by exception class only.
- **Clearly synthetic:** account e-mails use the reserved `.test` domain; no phone numbers or patient data. Seed validation rejects
  non-`.test` e-mails, unknown capabilities, inconsistent bed counts and role/hospital mismatches before touching the database.
- **Caveat on locations:** hospital names are fictional, but latitude/longitude are the demo's central-London coordinates (kept so HTTP mode matches demo mode).
  Replace them in `seed_data.py` if you want coordinates that map to no real place.
- Every seed account shares the one password you supply. Use a throwaway value; do not reuse a real password.

### Run locally (Windows PowerShell)
```powershell
cd <project>
docker compose up -d db
cd backend
$env:DATABASE_URL = "postgresql://resq:resq@127.0.0.1:5432/resqroute"
uv run alembic upgrade head
$env:SEED_USER_PASSWORD = "<throwaway password, 12+ characters>"
uv run python -m app.seed          # prints "<table>: N inserted, M already present (left unchanged)"
uv run python -m app.seed          # second run: 0 inserted for every table
Remove-Item Env:SEED_USER_PASSWORD
```
Sign-in accounts (password = the value you set): `d.okafor@resqroute.test` (dispatcher), `s.lindqvist@resqroute.test` (supervisor), and
hospital staff such as `a.rahman@stmary.resqroute.test`. The full list is in `backend/app/seed_data.py`. Login routes arrive in a later task; the accounts exist now.

### Verification

#### Developer-reported local verification (Windows, PostgreSQL 16)
Reported by the developer from their own machine. Claude did not run these Windows tests and has not independently reproduced them.

| # | Check | Result |
|---|---|---|
| 1 | Full backend test suite: `uv run pytest -vv` | 72 passed, 3 warnings, 0 failures |
| 2 | Seed, first run | hospitals 6 inserted, 0 already present; ambulances 7 inserted, 0 already present; users 8 inserted, 0 already present |
| 3 | Seed, second run | hospitals 0 inserted, 6 already present; ambulances 0 inserted, 7 already present; users 0 inserted, 8 already present |
| 4 | Environment cleanup | `SEED_USER_PASSWORD` and `DATABASE_URL` removed from the PowerShell session |

- The 3 warnings in item 1 are Alembic `DeprecationWarning` messages about the missing `path_separator` configuration. They are warnings, not test failures.
- Item 3 confirms idempotency on the developer's database: a repeat run created no duplicate records.
- The 72 includes the earlier suite (45 from T1/T2) plus the 27 T3 tests.

#### Executed by Claude in the authoring sandbox (Linux, Python 3.13, PostgreSQL 16 from distro packages, throwaway database)
- `uv run pytest -m "not postgres"`: 56 passed, 16 deselected.
- `uv run pytest` with `TEST_DATABASE_URL` set: 72 passed. The same 3 Alembic `DeprecationWarning` messages appeared.
- Mutation check: temporarily switching the inserts to update-on-conflict made 3 overwrite/idempotency tests fail; reverted, all 11 database tests pass.

#### Not performed / not reported (do not treat as verified)
- Docker Compose and `docker compose up --build` with the seed.
- Running the seed against a database that already holds real operational data.
- Lint, formatting, or mypy.
- Any front-end check (no front-end code changed in T3).
- Separate developer-reported result for `uv run pytest -m "not postgres"` (only the full-suite run was reported).
- Date and commit of the developer's run.
- Fixing the Alembic `path_separator` warnings: not done (configuration was out of scope).
- T4 onward: not started.

### T3 files
New: `backend/app/seed_data.py`, `backend/app/seed.py`, `backend/tests/test_seed.py`, `backend/tests/test_seed_db.py`.
Edited: `IMPLEMENTATION_STATUS.md`, `.env.example` (comment lines only). Not touched: migrations, models, T1/T2 code, `pyproject.toml`, front end.

---

## T4 / S1: Migration 0003, model updates, migration tests (COMPLETE and developer-verified; T4 is NOT complete)

Scope: only S1 of T4 (Projection and Audit Foundation). No HTTP routes, no frontend change. (S2 is documented in its own section below.)

### Migration `0003_audit_structure_and_citizen_notes` (`down_revision = "0002"`)
- `incidents.citizen_notes text NULL`, constraint `incidents_citizen_notes_length` (NULL or at most 500 characters).
- `audit_events` gains `action_code`, `entity_type`, `entity_id` (all NOT NULL) and `metadata jsonb NOT NULL DEFAULT '{}'`, with named constraints:
  `audit_events_action_code_format` (pattern `^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$`, at most 64 characters),
  `audit_events_entity_type_allowed` (incident, offer, ambulance, hospital, settings),
  `audit_events_entity_id_format` (`^[A-Za-z0-9_-]{1,64}$`),
  `audit_events_metadata_object` (JSON object only), `audit_events_metadata_size` (`octet_length(metadata::text) <= 2048`, bytes),
  `audit_events_incident_entity_matches` and `audit_events_hospital_entity_matches` (`entity_id IS NOT DISTINCT FROM` the column, so a NULL
  `incident_id` / `hospital_id` can never satisfy the match).
- Legacy backfill runs BEFORE the triggers exist: `action_code = 'legacy.unclassified'`; entity is the incident if `incident_id` is set, else the hospital,
  else `settings` with id `1`. Columns are added nullable, backfilled, then set NOT NULL.
- Append-only: function `audit_events_block_mutation()` (raises SQLSTATE `23001` `restrict_violation`, message "audit_events is append-only"),
  row trigger `audit_events_block_update_delete` (BEFORE UPDATE OR DELETE) and statement trigger `audit_events_block_truncate` (BEFORE TRUNCATE).
  `TRUNCATE incidents CASCADE` is also blocked by the truncate trigger (tested).
- Downgrade (`alembic downgrade 0002`): triggers and function first, then constraints, then columns. It DROPS the data in `incidents.citizen_notes` and the
  four new `audit_events` columns (rows survive; a later re-upgrade labels them `legacy.unclassified`). Reversible only before production data exists.
  `downgrade base` works with audit rows present (DROP TABLE does not fire the triggers).
- **Honest limitation:** a database superuser or the table owner can still disable or drop the triggers or alter the table. In production the application role
  must be granted only `INSERT` and `SELECT` on `audit_events`, must not own it, and must not hold `TRIGGER`. Nothing in this repository enforces that grant yet.
- The model attribute for the `metadata` column is `AuditEvent.event_metadata`, because `metadata` is reserved on SQLAlchemy declarative classes.
  The database column keeps the name `metadata`.

### Files changed in S1
New: `backend/migrations/versions/0003_audit_structure_and_citizen_notes.py`, `backend/tests/test_migration_0003.py` (8 offline tests),
`backend/tests/test_migration_0003_db.py` (60 PostgreSQL tests).
Edited: `backend/app/models.py` (new column, constraints, docstring), `backend/tests/test_migration_structure.py` (head is `0003`; `0003` follows `0002`;
column parity also counts `ALTER TABLE ... ADD COLUMN`; no assertion weakened), `backend/tests/test_db_integration.py` (final version `"0002"` to `"0003"` in one assertion),
`IMPLEMENTATION_STATUS.md`.
Not touched: migrations `0001` and `0002`, `schemas.py`, `errors.py`, `security.py`, `config.py`, seed code, `pyproject.toml`, any frontend file.

### Verification
Executed by Claude in the authoring sandbox (Linux, Python 3.12.3, PostgreSQL 16 from distro packages, UTF8 cluster, throwaway databases).
These are NOT the developer's Windows results. The developer subsequently reported (not reproduced by Claude) that S1 passed on Windows with PostgreSQL 16:
`uv run pytest` 140 passed; `uv run pytest -m "not postgres"` 64 passed; downgrade `0003` to `0002` and re-upgrade passed; 10 existing Alembic deprecation warnings.

| # | Check | Result |
|---|---|---|
| 1 | Baseline before any change: full suite | 72 passed, 3 warnings (matches the handoff) |
| 2 | `uv run pytest -m "not postgres"` after S1 | 64 passed, 76 deselected |
| 3 | Full suite with `TEST_DATABASE_URL` after S1 | 140 passed (72 existing + 8 new offline + 60 new PostgreSQL), 0 failed |
| 4 | Manual `alembic upgrade head`, `downgrade 0002`, `upgrade head`, `downgrade base`, `upgrade head` | All succeeded; `current` showed `0003 (head)` / `0002` / base as expected |
| 5 | Mutation check: removed the truncate trigger and made the entity match NULL-unsafe | 5 tests failed as intended; migration restored and diffed identical |

Covered by the new PostgreSQL tests: upgrade, downgrade, re-upgrade, legacy backfill (four legacy shapes), INSERT allowed, UPDATE / DELETE / TRUNCATE blocked
with rows unchanged, invalid action codes (14 cases), invalid entity types, invalid entity ids, entity mismatches (including NULL), non-object metadata,
metadata at 2048 bytes allowed and 2049 rejected, multibyte metadata counted in bytes, `citizen_notes` of 500 characters allowed and 501 rejected.

Warnings: the same Alembic `path_separator` `DeprecationWarning` as before (now 10 occurrences because more tests build the Alembic config). No new warning type.

Not performed (do not treat as verified): Docker Compose, lint / mypy, any frontend check, and running the migration against a database that holds
real operational audit data. The multibyte tests assume a UTF8 database (the Docker `postgres:16` default); on a `SQL_ASCII` cluster they fail.

Reference commands for Windows (PowerShell), with the throwaway test database (the S1 counts; see the S2 section for the current totals):
```powershell
cd <project>\backend
$env:TEST_DATABASE_URL = "postgresql://resq:resq@127.0.0.1:5432/resqroute_test"
uv run pytest -m "not postgres"     # expected: 64 passed, 76 deselected
uv run pytest                       # expected: 140 passed
```

---

## T4 / S2: Principal types (IMPLEMENTED; T4 is NOT complete)

Scope: only S2 of T4. Approved with corrections: no tracking-token work, no FastAPI dependencies, no routes, no authentication change, no system or
ambulance principals, no migration. S3 (audit registry and writer) is documented below.

### What exists (`backend/app/principals.py`)
| Type | Fields | Audit identity (`audit_actor` / `audit_actor_name` / `audit_actor_user_id`) |
|---|---|---|
| `DispatcherPrincipal` | `user_id`, `display_name` | `dispatcher` / display name / user id |
| `SupervisorPrincipal` (distinct type) | `user_id`, `display_name` | `dispatcher` (compatibility with the existing CHECK; no `actor_role` metadata, no migration) / display name / user id |
| `HospitalStaffPrincipal` | `user_id`, `display_name`, `hospital_id` (required) | `hospital` / display name / user id |
| `CitizenPrincipal` | `incident_id` | `citizen` / constant `"Citizen"` / `None` |

- All four are frozen, slotted, keyword-only dataclasses with a validating `__post_init__`; `dataclasses.replace` re-validates. Dispatcher and supervisor share the
  `OperatorPrincipal` base (identical read permissions); the abstract bases cannot be instantiated.
- `principal_from_user(user)` is a pure mapping that accepts only a real `security.User` (the database-loaded object `current_user` already produces). It never reads a
  token claim. It fails closed with `PrincipalError` (fixed messages that never echo values) for an unknown role, hospital staff without a hospital, an operator with
  a hospital (including an empty string), a malformed hospital id, a non-canonical user id, or a blank display name.
- Operators have no `hospital_id` attribute at all. `HospitalStaffPrincipal.owns_hospital()` and `CitizenPrincipal.owns_incident()` are exact, case-sensitive boolean matches
  (False for None, other types, whitespace or case variants). Principals expose no serialisation helper, and carry no email, initials, role label, phone, notes, address,
  report key, token, hash or IP.
- `CitizenPrincipal` holds an `incident_id` that a LATER task's trusted server-side ownership verification must establish. A client-supplied incident id is never proof of
  ownership. Nothing in S2 produces a citizen principal.
- A static test requires that principals are constructed only inside `principals.py`; a later task that legitimately builds `CitizenPrincipal` must extend that allowlist on purpose.
  Another static test pins the module's imports to `re, uuid, dataclasses, typing, .security`, which keeps token, hashing, time and framework code out of it.

### Files changed in S2
New: `backend/app/principals.py`, `backend/tests/test_principals.py` (101 offline tests).
Edited: `IMPLEMENTATION_STATUS.md`.
Not touched: `security.py`, `errors.py`, `main.py`, `models.py`, `schemas.py`, `config.py`, all migrations, seed code, `pyproject.toml`, every frontend file, token issuance and hashing.

### Verification (executed by Claude in the authoring sandbox: Linux, Python 3.12.3, PostgreSQL 16 UTF8, throwaway databases; NOT developer-run)
| # | Check | Result |
|---|---|---|
| 1 | `uv run pytest tests/test_principals.py` | 101 passed |
| 2 | `uv run pytest -m "not postgres"` | 165 passed, 76 deselected (64 existing + 101 new), 10 warnings |
| 3 | Full suite with `TEST_DATABASE_URL` | **241 passed**, 0 failed (140 existing + 101 new), 10 warnings (same Alembic `path_separator` warning as before) |
| 4 | Alembic: `heads`, fresh `upgrade head`, `downgrade 0002`, `upgrade head` | Head is `0003`; all steps succeeded; no migration added in S2 |
| 5 | Mutation check (7 deliberate defects: supervisor actor value, operator allowed a hospital, case-insensitive ownership, an added `email` field, non-`User` accepted, citizen name leaking the incident id, newline allowed in ids) | Every mutant made at least one test fail; the file was restored and diffed identical |

S2 adds no PostgreSQL-dependent test: it is pure in-memory logic, as approved. The PostgreSQL run above confirms the existing suite and migrations are unaffected.

Not performed (do not treat as verified): a Windows run of S2, Docker Compose, lint or mypy, any frontend check, and any HTTP-level behaviour (there is none yet).

### Known limitations
- Nothing consumes the principals yet; they have no effect on running behaviour until S3 and later tasks use them.
- Supervisor and dispatcher are indistinguishable in `audit_events.actor` (both `dispatcher`); the display name is the only difference in the audit row. Richer attribution is an S3 decision.
- Citizen identity is not authenticated anywhere yet; the ownership-verification and tracking-token work is deferred to a later task (see the T9 design above).
- `User.is_dispatcher` in `security.py` is unchanged and unused by the new code.
- Reference command (Windows PowerShell), expected totals after S2: `uv run pytest -m "not postgres"` gives 165 passed, 76 deselected; `uv run pytest` gives 241 passed.

---

## T4 / S3: Audit action registry and writer (IMPLEMENTED per the approved specification; T4 is NOT complete)

Scope: only S3 of T4. No migration (Alembic head stays `0003`), no model change, no routes, no command handlers, no frontend change, no S4 or T5 work.
**Nothing calls the writer yet**; it has no effect on running behaviour until a later slice uses it.

### What exists
- `backend/app/audit.py` (new): `REGISTRY` (exactly the 17 approved actions), `DEFERRED_ACTION_CODES` (`settings.auto_fallback_changed`, `incident.reported`, `incident.triaged`, `incident.duplicate_flagged`; unregistered, refused as `unknown_action`),
  `record_audit` (inside the caller's open transaction), `record_rejection_audit` (own transaction), `decline_reason_from_wire` / `decline_reason_metadata`, `validate_metadata`, `AuditError` (fixed reason codes), `APPROVED_COLUMNS`.
- `backend/app/errors.py` (edited): `RejectionAudit` now has the approved shape `{action_code, entity_id, incident_id, hospital_id, metadata}`. The caller-controlled `actor`, `actor_name`, `actor_user_id`, `action`, `detail` and `tone` fields are gone. Nothing else in the module changed; `CommandRejected` is unchanged.
- `backend/app/principals.py` (additive): `SystemPrincipal`, `SYSTEM_SOURCES` (`matching_engine` "Matching engine", `offer_expiry` "Offer expiry", `triage_rules` "Triage rules", reserved: no action uses it), `system_principal(source)`. No new imports; the S2 tests pass unchanged.

### Approved metadata (exactly as specified; bounds inclusive; an action carries no field that is not listed)
| Field | Type | Values / bounds | Required | Carried by |
|---|---|---|---|---|
| `rank` | int | 1-99 | yes | `offer.sent`, `offer.auto_sent` |
| `score` | int | 0-100 | yes | same |
| `travel_minutes` | int | 2-600 | no | same (`offer.sent`, `offer.auto_sent` only) |
| `response_window_sec` | int | 15-600 | yes | same (`offer.sent`, `offer.auto_sent` only; NOT `offer.expired`) |
| `response_seconds` | int | 0-86400 | yes | `offer.accepted` only |
| `level` | enum | `ALS`, `BLS` | no | `ambulance.assigned` only |
| `seconds` | int | 1-300 | yes | `offer.window_extended` |
| `decline_reason` | enum | `trauma_bay_occupied`, `ed_at_capacity`, `neurosurgeon_unavailable`, `ct_scanner_offline`, `unspecified` | no | `offer.declined` |
| `response` | enum | `accepted`, `declined` | yes | `offer.response_rejected` only |
| `rejection_code` | enum | `already_responded`, `expired`, `destination_taken` | yes | `offer.response_rejected` only |
Every other action carries no caller metadata; in particular `offer.expired` has none. `not_applicable` and `conflict` are not rejection-audit codes. The rejection schema is separate from ordinary offer metadata (no shared field names; tested). `extension_seconds` is not accepted; the key is `seconds`.
The writer adds `origin` (`human` / `automated`) and `actor_role` (verified database role: `dispatcher`, `supervisor`, `hospital_staff`) or `system_source`; callers cannot supply them. The 2048-byte limit is checked on the final metadata, measured like the database does.

### Decline reasons (D)
`decline_reason_from_wire(text)` is the only conversion. The four keys are the `DECLINE_REASONS` constants in `lib/dispatch/workflow.ts`, matched EXACTLY (no trimming, case folding or fuzzy matching; a test compares them with the TypeScript source):
`Trauma bay occupied` -> `trauma_bay_occupied`, `At ED capacity` -> `ed_at_capacity`, `Neurosurgeon unavailable` -> `neurosurgeon_unavailable`, `CT scanner offline` -> `ct_scanner_offline`. Any other string (including empty, different case or extra whitespace) -> `unspecified`.
`None` stays `None`: `decline_reason_metadata(None)` is `{}`, so the key is omitted and nothing is invented. A non-string fails closed. The writer's validator accepts only the five enum values, so raw text, including the four known wire strings, is refused if passed as metadata.
Raw decline text never reaches an audit row, detail, error message or log line (tested, including a sentinel string).

### Rejection audits (H)
`record_rejection_audit(sessionmaker, principal, audit: RejectionAudit)`: the hospital is the authenticated principal's, verified against the database (active hospital-staff user of that hospital, then the offer's hospital). `audit.hospital_id` and `audit.incident_id` are claims only: if present they must equal the verified values or nothing is written.
Own fresh transaction. On any failure it logs one ERROR line (`rejection audit not written: reason=<code>`, no traceback or data), returns `False`, and the caller's original 409 is untouched. `CancelledError` is always re-raised. The "Late acceptance from ... rejected" wording is chosen from the metadata exactly like `recordRejectedResponse` in `workflow.ts`:
response `accepted` with code `expired` or `destination_taken`; every other combination reads "Response from ... rejected". The detail is the fixed contract message for the code.

### Corrections kept from the earlier S3 review
Human principals re-verified in the database on every human write (exists, active, role matches the principal type, hospital matches); exact principal types only; writer-injected metadata; hospital attribution from the verified destination for hospital-staff incident-level actions; falsy metadata fails closed (only `None` means none);
legacy wording and `citizen.ts` predicates preserved; expected-state checks against the real status values; atomic with the business change; `test_audit_db.py` refuses to run unless the database name contains "test".
`actor_name` for a human is the user's CURRENT `display_name` read from the database in the same verification query (`users.display_name` was added to the approved column list by decision; no database column was added). The principal's own name is never written. System actors use the fixed source name.

### Approved decisions (confirmed by the project owner; implemented as specified)
1. `response_seconds` is REQUIRED metadata of `offer.accepted` only (integer 0-86400, inclusive). The detail reads `Responded in {response_seconds}s` (the legacy `workflow.ts` wording; its " · <responder>" suffix is not carried because the responder is not approved metadata). It is in no other allowlist.
2. `level` is OPTIONAL metadata of `ambulance.assigned` only (enum `ALS`, `BLS`). The detail is the level when given and empty when absent; nothing is defaulted. The writer no longer reads `ambulances.level` from the database (it was removed from `APPROVED_COLUMNS`), so the value is the caller's validated enum and is not cross-checked against the unit row. It is in no other allowlist.
3. `offer.expired` has NO metadata. `response_window_sec` is neither required nor stored for it, and any supplied metadata is refused. Its detail stays the fixed text `No response within window`.
4. `travel_minutes` is optional for `offer.sent` and `offer.auto_sent` only (integer 2-600). When absent the key is omitted from the metadata and no value is invented; the offer detail then simply leaves out that segment (`Rank #N · score S · Ws to respond`). The action text is unchanged and exact.
5. `late` is not metadata; it is derived from `response` and `rejection_code`.

### Files
Changed relative to the S2 project: `backend/app/audit.py` (new), `backend/app/errors.py`, `backend/app/principals.py`, `backend/tests/test_audit_registry.py` (new), `backend/tests/test_audit_db.py` (new), `IMPLEMENTATION_STATUS.md`.
`backend/app/errors.py` is outside the five files first listed for S3 but is required by approved item H (the `RejectionAudit` shape lives there). Its only change is that dataclass; nothing in the S2 project used the removed fields.
Identical to the S2 project: `test_principals.py`, all migrations, `models.py`, `security.py`, `db.py`, `schemas.py`, `config.py`, every other test, and every frontend file.

### Verification (Linux sandbox, Python 3.12.3, PostgreSQL 16.16, throwaway database `resqroute_test`; NOT developer-run)
Re-run independently in handoff sessions from the S2 archive plus the v3 changed files, then re-run again after the approved metadata corrections of this revision (v5); every count in the table below was produced on a freshly created local cluster with the v5 files. The S2 baseline was reproduced first on an untouched copy: 165 passed / 76 deselected offline, 241 passed full, Alembic head `0003`.
`cd backend`; `TEST_DATABASE_URL=postgresql://resq:resq@127.0.0.1:5432/resqroute_test`:
| Command | Result |
|---|---|
| `uv run pytest -o addopts="" tests/test_principals.py` | 101 passed |
| `uv run pytest -o addopts="" tests/test_audit_registry.py` | 226 passed |
| `uv run pytest -o addopts="" tests/test_audit_db.py` | 185 passed |
| `uv run pytest -o addopts="" -m "not postgres"` | 391 passed, 261 deselected, 10 warnings (S2 baseline 165 + 226) |
| `uv run pytest -o addopts=""` (full, PostgreSQL) | 652 passed, 10 warnings (S2 baseline 241 + 226 + 185) |
| `alembic heads` / `alembic current` | `0003 (head)` / `0003 (head)` |
The 10 warnings are the existing Alembic `path_separator` and pytest-asyncio loop-scope deprecations. No failures.
Mutation checks: the earlier session recorded 30 deliberate defects (decline mapping trimming/case-folding/leaking/defaulting, one wrong enum value, every approved bound moved, optional/required flips, rejection set and response enum widened, late-rule changes, `actor_name` from the principal, claims unchecked, detail fallback ignored, `display_name` dropped from the approved columns, principal verification skipped, state checks off, cancellation swallowed, failure returning True, `RejectionAudit` regaining an actor field, and others), all caught. **That harness was not included in the handoff archives, so the 30-check result was NOT reproduced and is carried forward as a recorded, unverified figure.**
Independent spot check in the handoff session: 20 separate defects were applied one at a time to `audit.py` and the two audit test files re-run; all 20 were caught (decline whitespace trimming, wrong enum value, `travel_minutes` made required, `rank` / `score` / `seconds` / `response_window_sec` (offer and expiry) bounds moved, `actor_name` taken from the principal, falsy metadata coerced, rejection codes widened with `conflict`, inactive user accepted, role mismatch accepted, hospital taken from the caller, rejection failure returning True, cancellation swallowed, hospital membership unchecked, subclass principals accepted, claimed incident unchecked, pending-state check off).
Spot check on the v5 code: the earlier set above was re-run against it (19 caught; the 20th, the `offer.expired` window bound, no longer exists because that event has no metadata), plus new defects for this revision, all caught: `response_seconds` bound moved (upper 86401, lower 1) or made optional, accepted detail dropped, `level` made required or widened with `CCT`, an invented `level` detail when absent, `offer.expired` regaining `response_window_sec`, `response_seconds` added to `offer.sent`, `travel_minutes` added to `offer.window_extended`, `level` added to `offer.declined`, and a default `travel_minutes` / `level` injected into the metadata. One further mutant survived because it was an equivalent no-op (it changed a variable after its last use); it was replaced by the two real injection mutants above.

### Known limitations
- Nothing calls the writer yet. Callers must call `record_audit` after the change and before commit, and `record_rejection_audit` only after the business transaction has rolled back, with a principal from `principal_from_user`, and must convert decline text with `decline_reason_metadata`.
- `offer.withdrawn` is registered as human-only; the demo's automatic withdrawal on acceptance writes no audit line and none is added here.
- The compatibility tests read `lib/dispatch/*.ts` next to `backend/` and skip if absent.
- Callers must supply `response_seconds` for `offer.accepted` and may supply `level` for `ambulance.assigned`; the writer validates them against the approved bounds but does not recompute them from the database.
- Not run: Windows, Docker Compose, lint or mypy, any frontend check.
- S4 and T5 were not started.
