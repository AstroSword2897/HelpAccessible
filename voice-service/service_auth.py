"""Service-token boundary for the voice service (VERIFY-2).

Port of inference-service/service_auth.py, itself a mirror of shared/service-auth/policy.ts: a
missing token is a startup failure. The only exception is local development that sets
AUXEL_ALLOW_UNAUTHENTICATED_SERVICES=1 with an explicit loopback LISTEN_HOST outside production.
Only the monolith proxy (which has already authenticated the user and authorized the child) may
call the voice data routes.
"""
from __future__ import annotations

import hmac
import os
import re
from typing import Mapping

from fastapi import Header, HTTPException

DEV_UNAUTHENTICATED_FLAG = "AUXEL_ALLOW_UNAUTHENTICATED_SERVICES"
MIN_SERVICE_TOKEN_LENGTH = 16
TOKEN_ENV = "VOICE_SERVICE_TOKEN"
SERVICE_NAME = "voice-service"


def listen_host(env: Mapping[str, str] = os.environ) -> str:
    """Bind address; loopback unless LISTEN_HOST says otherwise (the image binds 0.0.0.0)."""
    return (env.get("LISTEN_HOST") or "").strip() or "127.0.0.1"


def is_loopback_host(host: str) -> bool:
    h = host.strip().lower()
    return h in ("localhost", "::1") or re.fullmatch(r"127(\.\d{1,3}){3}", h) is not None


def is_production_env(env: Mapping[str, str]) -> bool:
    return (env.get("AUXEL_ENV") or "").strip().lower() == "production" or env.get("NODE_ENV") == "production"


def configured_token(env: Mapping[str, str] = os.environ) -> str | None:
    return (env.get(TOKEN_ENV) or "").strip() or None


def assert_service_token_policy(token: str | None, host: str, env: Mapping[str, str]) -> str:
    """Return "token" or "unauthenticated-dev"; raise RuntimeError when the service must not start."""
    token = (token or "").strip()
    if token:
        if len(token) < MIN_SERVICE_TOKEN_LENGTH:
            raise RuntimeError(f"{TOKEN_ENV} must be at least {MIN_SERVICE_TOKEN_LENGTH} characters.")
        return "token"
    if env.get(DEV_UNAUTHENTICATED_FLAG) == "1":
        if is_production_env(env):
            raise RuntimeError(f"{TOKEN_ENV} is required in production; {DEV_UNAUTHENTICATED_FLAG} is ignored there.")
        # `uvicorn main:app --host 0.0.0.0` bypasses __main__, so the real bind address is invisible
        # here. Only an explicit LISTEN_HOST counts.
        if not (env.get("LISTEN_HOST") or "").strip():
            raise RuntimeError(
                f"{TOKEN_ENV} is required: {DEV_UNAUTHENTICATED_FLAG}=1 also needs LISTEN_HOST set explicitly to a "
                "loopback address (e.g. 127.0.0.1)."
            )
        if not is_loopback_host(host):
            raise RuntimeError(
                f"{TOKEN_ENV} is required: {DEV_UNAUTHENTICATED_FLAG}=1 only applies to a loopback bind, "
                f"and {SERVICE_NAME} would listen on {host}."
            )
        return "unauthenticated-dev"
    raise RuntimeError(
        f"{TOKEN_ENV} is required: {SERVICE_NAME} refuses to start without a service token. "
        f"For local development on a loopback bind only, set {DEV_UNAUTHENTICATED_FLAG}=1."
    )


def require_service_token(x_auxel_service_token: str | None = Header(default=None)) -> None:
    """FastAPI dependency: only callers holding the shared token (the monolith) may use data routes."""
    expected = configured_token()
    if not expected:
        try:
            if assert_service_token_policy(None, listen_host(), os.environ) == "unauthenticated-dev":
                return
        except RuntimeError:
            pass
        raise HTTPException(status_code=401, detail="service token required")
    provided = (x_auxel_service_token or "").strip()
    if not provided or not hmac.compare_digest(provided.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="service token required")
