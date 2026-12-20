"""Password hashing (scrypt) and JWT authentication helpers for Andaaz Se."""

import hashlib
import hmac
import logging
import os
import secrets
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from database import User, get_db

logger = logging.getLogger("andaaz_se.auth")

JWT_ALGORITHM = "HS256"
TOKEN_EXPIRE_DAYS = 7

_ephemeral_dev_secret: str | None = None
_bearer_scheme = HTTPBearer(auto_error=False)


def get_jwt_secret() -> str:
    """Return JWT signing secret from environment, falling back to a random dev secret."""
    global _ephemeral_dev_secret
    configured = os.getenv("JWT_SECRET_KEY", "").strip()
    if configured and configured != "your_long_random_jwt_secret":
        return configured
    if _ephemeral_dev_secret is None:
        _ephemeral_dev_secret = secrets.token_urlsafe(32)
        logger.warning(
            "JWT_SECRET_KEY is not set; using an ephemeral process secret. "
            "Set JWT_SECRET_KEY in backend/.env for persistent sessions."
        )
    return _ephemeral_dev_secret


def hash_password(password: str) -> str:
    """Hash a password using stdlib scrypt with a random 16-byte salt."""
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**14,
        r=8,
        p=1,
    )
    return f"scrypt${salt.hex()}${derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Constant-time verification of a password against a stored scrypt hash."""
    try:
        algo, salt_hex, hash_hex = stored_hash.split("$", 2)
        if algo != "scrypt":
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
    except ValueError:
        return False

    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**14,
        r=8,
        p=1,
    )
    return hmac.compare_digest(derived, expected)


def create_access_token(user_id: int, email: str) -> str:
    """Issue a signed HS256 JWT access token for a user."""
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "email": email,
        "iat": now,
        "exp": now + timedelta(days=TOKEN_EXPIRE_DAYS),
    }
    return jwt.encode(payload, get_jwt_secret(), algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> dict:
    """Decode and validate a JWT access token."""
    try:
        return jwt.decode(token, get_jwt_secret(), algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=401,
            detail="Your session has expired. Please sign in again.",
        ) from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(
            status_code=401,
            detail="Invalid authentication token. Please sign in again.",
        ) from exc


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    """Require an authenticated user via Authorization: Bearer <token>."""
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=401,
            detail="Authentication required. Please sign in to continue.",
        )

    payload = decode_access_token(credentials.credentials)
    sub = payload.get("sub")
    if not sub or not str(sub).isdigit():
        raise HTTPException(status_code=401, detail="Invalid authentication token.")

    user = db.get(User, int(sub))
    if user is None:
        raise HTTPException(
            status_code=401,
            detail="Account not found. Please sign in again.",
        )
    return user


def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    db: Session = Depends(get_db),
) -> User | None:
    """Return the authenticated user if a valid Bearer token is provided, else None."""
    if not credentials or credentials.scheme.lower() != "bearer":
        return None
    try:
        payload = decode_access_token(credentials.credentials)
    except HTTPException:
        return None
    sub = payload.get("sub")
    if not sub or not str(sub).isdigit():
        return None
    return db.get(User, int(sub))
