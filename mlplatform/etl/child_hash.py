"""Keyed HMAC for child ids in mlplatform (ADR 005). Never store raw child_id.

The key comes from MLPLATFORM_HASH_SECRET, TELEMETRY_HASH_SECRET or SESSION_SECRET (16+ chars).
The public default key is only acceptable in development and test: anyone with the code could
enumerate small child ids against it (AUDIT-2 AUX-AUD-09). server/observability/telemetryIds.ts
mirrors these rules so both sides produce the same pseudonyms.
"""

from __future__ import annotations

import hashlib
import hmac
import os
from typing import Mapping

PUBLIC_DEFAULT_KEY = "auxel-dev-telemetry-hash"
MIN_SECRET_LENGTH = 16


def _is_dev_or_test(env: Mapping[str, str]) -> bool:
    auxel = (env.get("AUXEL_ENV") or "").strip().lower()
    if auxel:
        return auxel in ("development", "test")
    return env.get("NODE_ENV") in ("development", "test")


def resolve_hash_key(secret: str | None = None, env: Mapping[str, str] = os.environ) -> str:
    """An explicit `secret` is the caller's choice; environment keys are validated."""
    if secret:
        return secret
    configured = next(
        (v for v in ((env.get(k) or "").strip() for k in ("MLPLATFORM_HASH_SECRET", "TELEMETRY_HASH_SECRET", "SESSION_SECRET")) if v),
        "",
    )
    if configured:
        if configured == PUBLIC_DEFAULT_KEY:
            raise RuntimeError("TELEMETRY_HASH_SECRET must not be the public default key: child pseudonyms would be reversible.")
        if len(configured) < MIN_SECRET_LENGTH:
            raise RuntimeError(f"TELEMETRY_HASH_SECRET must be at least {MIN_SECRET_LENGTH} characters.")
        return configured
    if _is_dev_or_test(env):
        return PUBLIC_DEFAULT_KEY
    raise RuntimeError(
        "MLPLATFORM_HASH_SECRET or TELEMETRY_HASH_SECRET is required outside development/test: without it child "
        "pseudonyms use the public default key and can be reversed by enumerating child ids."
    )


def assert_hash_secret_policy(env: Mapping[str, str] = os.environ) -> None:
    """Fail-closed at startup; see resolve_hash_key."""
    resolve_hash_key(None, env)


def hash_child_id(child_id: int | str, secret: str | None = None) -> str:
    key = resolve_hash_key(secret)
    return hmac.new(key.encode("utf-8"), f"child:{child_id}".encode("utf-8"), hashlib.sha256).hexdigest()[:16]
