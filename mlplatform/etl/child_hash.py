"""Keyed HMAC for child ids in mlplatform (ADR 005). Never store raw child_id."""

from __future__ import annotations

import hashlib
import hmac
import os


def hash_child_id(child_id: int | str, secret: str | None = None) -> str:
    key = (
        secret
        or os.environ.get("MLPLATFORM_HASH_SECRET", "").strip()
        or os.environ.get("TELEMETRY_HASH_SECRET", "").strip()
        or os.environ.get("SESSION_SECRET", "").strip()
        or "auxel-dev-telemetry-hash"
    )
    return hmac.new(key.encode("utf-8"), f"child:{child_id}".encode("utf-8"), hashlib.sha256).hexdigest()[:16]
