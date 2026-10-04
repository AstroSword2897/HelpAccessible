"""Pytest path setup so `from main import app` resolves in inference-service/."""
from __future__ import annotations

import sys
from pathlib import Path

SERVICE_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = SERVICE_ROOT.parent

for path in (str(SERVICE_ROOT), str(REPO_ROOT)):
    if path not in sys.path:
        sys.path.insert(0, path)

# Child-id hashing refuses the public default key outside development/test (AUDIT-2 AUX-AUD-09).
# Tests run as "test" unless a test deliberately clears it.
import os  # noqa: E402

os.environ.setdefault("AUXEL_ENV", "test")
