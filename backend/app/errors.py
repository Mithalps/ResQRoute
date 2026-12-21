from dataclasses import dataclass, field


class ApiError(Exception):
    """Error returned to the client as `{code, message}` with the given HTTP status."""

    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


@dataclass
class RejectionAudit:
    """What a refused (409) hospital response asks the audit writer to record. Approved T4 S3 shape.

    There is deliberately no actor, actor name, detail, tone or outcome here: the audit writer derives identity from the
    authenticated principal and fixes the wording itself. `incident_id` and `hospital_id` are claims, never identity: the writer
    refuses the audit if they disagree with the database (and the hospital is always the authenticated principal's)."""

    action_code: str
    entity_id: str
    incident_id: str | None
    hospital_id: str | None
    metadata: dict


@dataclass
class CommandRejected(Exception):
    """A command that was understood but refused. The audit entry is written after the main transaction rolls back."""

    status: int
    code: str
    message: str
    audit: RejectionAudit | None = field(default=None)


# --- Error-code contract (Phase 2, T1) ---------------------------------------------------------
# Mirrors CommandRejectionCode in lib/dispatch/contracts.ts and ResponseRejection in lib/dispatch/workflow.ts.
# tests/test_error_contract.py fails if the two sides drift apart.
ERROR_STATUS: dict[str, int] = {
    "invalid_command": 400,
    "unauthorized": 401,
    "forbidden": 403,
    "not_found": 404,
    "unknown_offer": 404,
    "rate_limited": 429,
    "not_applicable": 409,
    "conflict": 409,
    "already_responded": 409,
    "expired": 409,
    "destination_taken": 409,
    "backend_unavailable": 503,
}
# Part of the frontend contract but never produced by this backend:
# - wrong_hospital: a hospital touching another hospital's offer gets 404 unknown_offer (no existence oracle).
# - http_mode_disabled: raised by the Next.js BFF only.
NEVER_EMITTED = frozenset({"wrong_hospital", "http_mode_disabled"})

DEFAULT_MESSAGES: dict[str, str] = {
    "invalid_command": "The request is malformed.",
    "unauthorized": "Sign in to continue.",
    "forbidden": "You do not have access to this.",
    "not_found": "Not found.",
    "unknown_offer": "That offer does not exist.",
    "rate_limited": "Too many requests. Try again shortly.",
    "not_applicable": "That action no longer applies.",
    "conflict": "The request conflicts with the current state.",
    "already_responded": "This offer has already been answered.",
    "expired": "This offer has expired.",
    "destination_taken": "This patient has already been placed with another hospital.",
    "backend_unavailable": "The service is temporarily unavailable.",
}


def api_error(code: str, message: str | None = None, status: int | None = None) -> ApiError:
    """Builds an ApiError with the contract status for `code`. Unknown codes are a programming error."""
    return ApiError(status if status is not None else ERROR_STATUS[code], code, message or DEFAULT_MESSAGES[code])
