"""Daily batch feature materialization for AAC tile unigrams/bigrams (ADR 005).

v1 is a full rematerialize from in-memory or warehouse tap rows (≤24h staleness).
Rows are keyed by child_id_hash so incremental merge later is a cheap upsert.
"""

from __future__ import annotations

import logging
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Iterable, Optional

from mlplatform.etl.child_hash import hash_child_id
from mlplatform.training.confidence import DEFAULT_HALF_LIFE_DAYS, time_decay

logger = logging.getLogger(__name__)

FEATURE_VIEW = "aac_tile_counts_daily"
BACKOFF_CHAIN = ("child_board", "child", "board", "global")


def _as_utc(ts: datetime | str) -> datetime:
    if isinstance(ts, str):
        normalized = ts.replace("Z", "+00:00") if ts.endswith("Z") else ts
        dt = datetime.fromisoformat(normalized)
    else:
        dt = ts
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class FeaturePipeline:
    """Offline feature materialization — daily batch, merge-friendly keys."""

    def __init__(
        self,
        feature_view: str = FEATURE_VIEW,
        half_life_days: float = DEFAULT_HALF_LIFE_DAYS,
        hash_secret: str | None = None,
    ):
        self.feature_view = feature_view
        self.half_life_days = half_life_days
        self.hash_secret = hash_secret

    def plan_window(
        self,
        start: datetime,
        end: Optional[datetime] = None,
    ) -> dict[str, Any]:
        end = end or datetime.now(timezone.utc)
        return {
            "feature_view": self.feature_view,
            "start": start.isoformat(),
            "end": end.isoformat(),
            "status": "planned",
            "path": "daily_batch",
            "backoff_chain": list(BACKOFF_CHAIN),
            "half_life_days": self.half_life_days,
        }

    def materialize_from_taps(
        self,
        taps: Iterable[dict[str, Any]],
        *,
        as_of: Optional[datetime] = None,
    ) -> list[dict[str, Any]]:
        """Build decayed unigram/bigram feature rows from communication_tap dicts.

        Expected tap keys: child_id, board_id, tile_id, occurred_at.
        Optional: prev_tile_id, session_position, board_switched.
        """
        as_of = as_of or datetime.now(timezone.utc)
        unigrams: dict[tuple[str, str, str], float] = defaultdict(float)
        bigrams: dict[tuple[str, str, str, str], float] = defaultdict(float)
        prev_by_child_board: dict[tuple[str, str], str] = {}

        for tap in taps:
            child_hash = tap.get("child_id_hash") or hash_child_id(
                tap["child_id"], self.hash_secret
            )
            board_id = str(tap["board_id"])
            tile_id = str(tap["tile_id"])
            occurred = _as_utc(tap["occurred_at"])
            age_days = max(0.0, (as_of - occurred).total_seconds() / 86400.0)
            weight = time_decay(1.0, age_days, self.half_life_days)
            unigrams[(child_hash, board_id, tile_id)] += weight

            prev = tap.get("prev_tile_id") or prev_by_child_board.get((child_hash, board_id))
            if prev:
                bigrams[(child_hash, board_id, str(prev), tile_id)] += weight
            prev_by_child_board[(child_hash, board_id)] = tile_id

        ts = as_of
        rows: list[dict[str, Any]] = []
        for (child_hash, board_id, tile_id), value in unigrams.items():
            rows.append(
                self._feature_row(
                    entity_id=f"{child_hash}:{board_id}",
                    name=f"unigram:{tile_id}",
                    value=value,
                    ts=ts,
                    extra={"child_id_hash": child_hash, "board_id": board_id, "tile_id": tile_id},
                )
            )
        for (child_hash, board_id, prev, nxt), value in bigrams.items():
            rows.append(
                self._feature_row(
                    entity_id=f"{child_hash}:{board_id}",
                    name=f"bigram:{prev}->{nxt}",
                    value=value,
                    ts=ts,
                    extra={
                        "child_id_hash": child_hash,
                        "board_id": board_id,
                        "prev_tile_id": prev,
                        "next_tile_id": nxt,
                    },
                )
            )
        logger.info(
            "FeaturePipeline materialized view=%s unigrams=%s bigrams=%s",
            self.feature_view,
            len(unigrams),
            len(bigrams),
        )
        return rows

    def _feature_row(
        self,
        *,
        entity_id: str,
        name: str,
        value: float,
        ts: datetime,
        extra: dict[str, Any],
    ) -> dict[str, Any]:
        return {
            "feature_view": self.feature_view,
            "entity_type": "child_board",
            "entity_id": entity_id,
            "feature_timestamp": ts,
            "feature_name": name,
            "feature_value": value,
            "feature_value_json": extra,
            "ttl_hours": 48,
            "version": 1,
        }

    async def run(self, start: datetime, end: Optional[datetime] = None) -> dict[str, Any]:
        plan = self.plan_window(start, end)
        plan["status"] = "ready"
        plan["note"] = "Call materialize_from_taps with warehouse rows; persist to feature_values_raw"
        logger.info("FeaturePipeline plan: %s", plan)
        return plan
