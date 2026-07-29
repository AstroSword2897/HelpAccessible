#!/usr/bin/env python3
"""Bootstrap historical events into mlplatform.events_raw from Postgres (stub).

Redis consumer groups created at '$' do NOT see prior stream entries.
Historical ML datasets must be loaded from the database / outbox, not Redis.

This script is a scaffold: implement SELECT from public.outbox_events (or domain
tables), map envelopes with mlplatform.etl.envelope.envelope_to_events_raw_row,
and insert via the same registry+events_raw transaction as EventConsumer.

Usage (after migrations 035–038):
  PYTHONPATH=. python mlplatform/scripts/bootstrap_events_from_db.py --dry-run
"""

from __future__ import annotations

import argparse
import logging
import sys

logger = logging.getLogger("bootstrap_events_from_db")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Log plan only; do not write (default behavior until SQL is filled in)",
    )
    parser.add_argument(
        "--since",
        default=None,
        help="ISO timestamp lower bound for outbox/domain rows (TODO)",
    )
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO)
    logger.info(
        "Bootstrap stub — dry_run=%s since=%s. "
        "Implement: SELECT unpublished/historical envelopes from public.outbox_events "
        "→ envelope_to_events_raw_row → event_id_registry + events_raw. "
        "See docs/ML_PLATFORM.md § Consumer group at $.",
        args.dry_run,
        args.since,
    )
    logger.info("No rows written (scaffold).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
