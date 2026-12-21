import hashlib
import secrets
import time
import uuid
from dataclasses import dataclass

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import Depends, Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from .config import Settings
from .db import get_session
from .errors import ApiError

_hasher = PasswordHasher()
# Verified when the email is unknown so both paths take comparable time.
_DUMMY_HASH = _hasher.hash("resqroute-timing-equaliser")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    try:
        return _hasher.verify(password_hash or _DUMMY_HASH, password) and password_hash is not None
    except (VerificationError, InvalidHashError):
        return False


def new_tracking_token() -> tuple[str, str]:
    token = secrets.token_urlsafe(32)
    return token, hash_tracking_token(token)


def hash_tracking_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


@dataclass(frozen=True)
class User:
    id: str
    email: str
    display_name: str
    initials: str
    role: str
    role_label: str
    hospital_id: str | None

    @property
    def is_dispatcher(self) -> bool:
        return self.role in ("dispatcher", "supervisor")

    def viewer(self) -> dict:
        data = {
            "id": self.id,
            "displayName": self.display_name,
            "initials": self.initials,
            "role": self.role,
            "roleLabel": self.role_label,
        }
        if self.hospital_id:
            data["hospitalId"] = self.hospital_id
        return data


def issue_token(settings: Settings, user: User) -> str:
    now = int(time.time())
    claims = {"sub": user.id, "role": user.role, "iss": settings.jwt_issuer, "iat": now, "exp": now + settings.jwt_ttl_seconds}
    return jwt.encode(claims, settings.jwt_secret, algorithm="HS256")


def _unauthorized(message: str = "Sign in to continue.") -> ApiError:
    return ApiError(401, "unauthorized", message)


async def load_user(session: AsyncSession, user_id: str) -> User | None:
    row = (
        await session.execute(
            text(
                "SELECT CAST(id AS text) AS id, email, display_name, initials, role, role_label, hospital_id "
                "FROM users WHERE id = :id AND active"
            ),
            {"id": uuid.UUID(user_id)},
        )
    ).mappings().first()
    return User(**row) if row else None


async def current_user(request: Request, session: AsyncSession = Depends(get_session)) -> User:
    """Validates the Bearer JWT and reloads the account so revoked or reassigned users lose access immediately."""
    settings: Settings = request.app.state.settings
    header = request.headers.get("authorization", "")
    if not header.lower().startswith("bearer "):
        raise _unauthorized()
    try:
        claims = jwt.decode(
            header[7:].strip(),
            settings.jwt_secret,
            algorithms=["HS256"],
            issuer=settings.jwt_issuer,
            options={"require": ["sub", "exp", "iat", "iss"]},
        )
        user_id = str(uuid.UUID(claims["sub"]))
    except (jwt.PyJWTError, ValueError):
        raise _unauthorized("Your session has expired. Sign in again.")
    user = await load_user(session, user_id)
    if user is None:
        raise _unauthorized()
    return user


CurrentUser = Depends(current_user)
