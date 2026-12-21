"""Request (wire) schemas for the /api/v1 endpoints, mirroring lib/dispatch/contracts.ts and lib/dispatch/types.ts.

Rules applied everywhere:
- Commands and login reject unknown fields (`extra="forbid"`), so a client can never smuggle in identity,
  role, hospital or timestamp fields: those always come from the session or the database clock.
- Free text has control characters stripped; numbers must be real JSON numbers (never booleans or strings).
- Validation failures never echo the submitted values (see the handler in main.py), which keeps secrets such as
  `reportKey` and passwords out of error bodies and logs.

Response models are added with the endpoints that need them.
"""

import math
import re
from typing import Annotated, Literal, Union

from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field, StrictBool, TypeAdapter

# --- primitives ------------------------------------------------------------------------------

_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
_REPORT_KEY = re.compile(r"[A-Za-z0-9-]{32,64}")
_PHONE = re.compile(r"[+\d][\d\s-]{6,19}")
_CONTROL_ALL = re.compile(r"[\x00-\x1f\x7f]")
_CONTROL_KEEP_NEWLINE = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")


def _id(value: str) -> str:
    if not _ID.fullmatch(value):
        raise ValueError("invalid id")
    return value


def _number(value: object) -> object:
    # JSON booleans and strings must not be coerced to numbers.
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError("must be a number")
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError("must be finite")
    return value


Id = Annotated[str, AfterValidator(_id)]
# reportKey is a secret bearer credential (it can be replayed to obtain the tracking token). It must be a
# CSPRNG value of at least 32 characters (a UUID is 36). It is never logged, put in a URL or echoed in an error.
ReportKey = Annotated[str, Field(max_length=64), AfterValidator(lambda v: v if _REPORT_KEY.fullmatch(v) else _bad())]
Percent = Annotated[float, BeforeValidator(_number), Field(ge=0, le=100, allow_inf_nan=False)]
Latitude = Annotated[float, BeforeValidator(_number), Field(ge=-90, le=90, allow_inf_nan=False)]
Longitude = Annotated[float, BeforeValidator(_number), Field(ge=-180, le=180, allow_inf_nan=False)]


def _bad() -> str:
    raise ValueError("invalid value")


def _single_line(value: str) -> str:
    return _CONTROL_ALL.sub("", value).strip()


def _multi_line(value: str) -> str:
    return _CONTROL_KEEP_NEWLINE.sub("", value).strip()


def _non_empty(value: str) -> str:
    if not value:
        raise ValueError("must not be empty")
    return value


def _empty_to_none(value: str) -> str | None:
    return value or None


def _unique(values: list[str]) -> list[str]:
    return list(dict.fromkeys(values))


Address = Annotated[str, Field(max_length=200), AfterValidator(_single_line), AfterValidator(_non_empty)]
ContactName = Annotated[str, Field(max_length=80), AfterValidator(_single_line), AfterValidator(_empty_to_none)]
Notes = Annotated[str, Field(max_length=500), AfterValidator(_multi_line), AfterValidator(_empty_to_none)]
Phone = Annotated[str, Field(max_length=20), AfterValidator(lambda v: v if _PHONE.fullmatch(v) else _bad())]
Reason = Annotated[str, Field(max_length=200), AfterValidator(_single_line), AfterValidator(_empty_to_none)]

# --- enums (must match lib/dispatch/types.ts; tests/test_error_contract.py checks) ---------------

AccidentType = Literal["two_wheeler", "car_collision", "pedestrian", "heavy_vehicle", "single_vehicle", "other"]
InjuredEstimate = Literal["1", "2", "3-5", "6+", "unknown"]
InjuryObservation = Literal[
    "not_responding", "breathing_difficulty", "heavy_bleeding", "trapped", "head_injury", "cannot_move", "burns",
    "child_involved", "walking_talking",
]
LocationMethod = Literal["device", "landmark", "manual"]

# --- login -----------------------------------------------------------------------------------


def _email(value: str) -> str:
    value = value.strip().lower()
    if "@" not in value or len(value) < 3 or _CONTROL_ALL.search(value):
        raise ValueError("invalid email")
    return value


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    email: Annotated[str, Field(max_length=254), AfterValidator(_email)]
    password: Annotated[str, Field(min_length=1, max_length=256)]  # kept verbatim, never trimmed or logged


# --- citizen report ----------------------------------------------------------------------------


class MapPoint(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    x: Percent
    y: Percent


class Gps(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    lat: Latitude
    lng: Longitude


class CitizenReport(BaseModel):
    # Unknown fields are ignored, never stored. Severity, status, ids and timestamps are always server-derived.
    model_config = ConfigDict(extra="ignore", frozen=True)

    accidentType: AccidentType
    injured: InjuredEstimate
    observations: Annotated[list[InjuryObservation], Field(max_length=12), AfterValidator(_unique)]
    address: Address
    position: MapPoint
    gps: Gps | None = None
    locationMethod: LocationMethod
    notes: Notes | None = None
    contactName: ContactName | None = None
    contactPhone: Phone | None = None


class ReportRequest(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    reportKey: ReportKey
    report: CitizenReport


# --- commands ----------------------------------------------------------------------------------
# Identity (actor, role, hospitalId for hospital commands) and time are never accepted from the client.


class _Command(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class SetAutoFallback(_Command):
    type: Literal["set_auto_fallback"]
    enabled: StrictBool


class VerifyIncident(_Command):
    type: Literal["verify_incident"]
    incidentId: Id


class RequestHospital(_Command):
    type: Literal["request_hospital"]
    incidentId: Id
    hospitalId: Id | None = None  # the hospital a dispatcher chooses to target, not the caller's identity


class HospitalResponse(_Command):
    type: Literal["hospital_response"]
    incidentId: Id
    offerId: Id
    response: Literal["accepted", "declined"]
    reason: Reason | None = None


class ConfirmArrival(_Command):
    type: Literal["confirm_arrival"]
    incidentId: Id


class ConfirmHandover(_Command):
    type: Literal["confirm_handover"]
    incidentId: Id


class TriggerFallback(_Command):
    type: Literal["trigger_fallback"]
    incidentId: Id


class ExtendOffer(_Command):
    type: Literal["extend_offer"]
    incidentId: Id
    offerId: Id
    seconds: Annotated[int, Field(strict=True, ge=1, le=300)]


class Escalate(_Command):
    type: Literal["escalate"]
    incidentId: Id


class AssignAmbulance(_Command):
    type: Literal["assign_ambulance"]
    incidentId: Id
    ambulanceId: Id


class AdvanceIncident(_Command):
    type: Literal["advance_incident"]
    incidentId: Id


WireCommand = Annotated[
    Union[
        SetAutoFallback, VerifyIncident, RequestHospital, HospitalResponse, ConfirmArrival, ConfirmHandover,
        TriggerFallback, ExtendOffer, Escalate, AssignAmbulance, AdvanceIncident,
    ],
    Field(discriminator="type"),
]

WIRE_COMMAND_TYPES = frozenset(
    {
        "set_auto_fallback", "verify_incident", "request_hospital", "hospital_response", "confirm_arrival",
        "confirm_handover", "trigger_fallback", "extend_offer", "escalate", "assign_ambulance", "advance_incident",
    }
)

_command_adapter: TypeAdapter = TypeAdapter(WireCommand)


def parse_wire_command(raw: object):
    """Validates a raw JSON value into a typed command. Raises pydantic.ValidationError on any problem."""
    return _command_adapter.validate_python(raw)
