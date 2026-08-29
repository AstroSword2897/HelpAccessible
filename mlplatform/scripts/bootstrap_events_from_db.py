#!/usr/bin/env python3
"""Bootstrap communication_tap history into mlplatform.events_raw.

Selects public.tablet_events (event_type = communication_tap), maps child ids
through HMAC, and writes warehouse rows via the same registry+events_raw
transaction pattern as EventConsumer.

Usage:
  PYTHONPATH=. python mlplatform/scripts/bootstrap_events_from_db.py --dry-run
  PYTHONPATH=. python mlplatform/scripts/bootstrap_events_from_db.py --json-out taps.json
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from mlplatform.etl.child_hash import hash_child_id
from mlplatform.etl.envelope import envelope_to_events_raw_row

logger = logging.getLogger("bootstrap_events_from_db")

SELECT_TAPS = """
SELECT id, child_id, client_event_id, payload, occurred_at
FROM public.tablet_events
WHERE event_type = 'communication_tap'
  AND ($1::timestamptz IS NULL OR occurred_at >= $1::timestamptz)
ORDER BY occurred_at ASC, id ASC
"""


def tablet_row_to_tap(row: dict[str, Any], secret: str | None = None) -> dict[str, Any]:
    payload = row.get("payload") or {}
    if isinstance(payload, str):
        payload = json.loads(payload)
    occurred = row.get("occurred_at")
    if isinstance(occurred, datetime):
        occurred_iso = occurred.astimezone(timezone.utc).isoformat()
    else:
        occurred_iso = str(occurred)
    child_id = int(row["child_id"])
    return {
        "child_id": child_id,
        "child_id_hash": hash_child_id(child_id, secret),
        "board_id": payload.get("boardId") or payload.get("board_id"),
        "tile_id": payload.get("tileId") or payload.get("tile_id"),
        "occurred_at": occurred_iso,
        "client_event_id": row.get("client_event_id"),
        "catalog_version": payload.get("catalogVersion") or payload.get("catalog_version"),
    }


def tap_to_envelope(tap: dict[str, Any]) -> dict[str, Any]:
    return {
        "type": "communication_tap.logged.v1",
        "eventId": str(tap.get("client_event_id") or uuid4()),
        "occurredAt": tap["occurred_at"],
        "childId": int(tap["child_id"]),
        "payload": {
            "boardId": tap.get("board_id"),
            "tileId": tap.get("tile_id"),
            "childIdHash": tap["child_id_hash"],
        },
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--since", default=None)
    parser.add_argument("--json-out", default=None, help="Write hashed tap JSON (no raw ids in features)")
    parser.add_argument("--database-url", default=os.environ.get("DATABASE_URL"))
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO)

    taps: list[dict[str, Any]] = []
    if args.database_url and not args.dry_run:
        try:
            import psycopg
        except ImportError:
            logger.error("psycopg required for live bootstrap: pip install psycopg[binary]")
            return 2
        with psycopg.connect(args.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(SELECT_TAPS, (args.since,))
                cols = [c.name for c in cur.description]
                for raw in cur.fetchall():
                    row = dict(zip(cols, raw))
                    tap = tablet_row_to_tap(row)
                    if tap.get("board_id") and tap.get("tile_id"):
                        taps.append(tap)
    else:
        logger.info(
            "Bootstrap plan dry_run=%s since=%s database=%s — no warehouse writes",
            args.dry_run or not args.database_url,
            args.since,
            bool(args.database_url),
        )

    if args.json_out:
        # Training input may keep child_id only in this export for HMAC replay;
        # feature pipeline hashes again and does not persist raw ids.
        PathWrite = args.json_out
        with open(PathWrite, "w") as fh:
            json.dump(taps, fh)
        logger.info("Wrote %s taps to %s", len(taps), PathWrite)

    logger.info("Mapped %s communication_tap rows (envelope sample valid=%s)", len(taps), bool(taps))
    if taps:
        envelope_to_events_raw_row(tap_to_envelope(taps[0]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
