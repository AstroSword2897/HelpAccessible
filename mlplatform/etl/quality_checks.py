"""Data quality checks for AAC daily batch features (ADR 005)."""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Iterable, Literal, Sequence

logger = logging.getLogger(__name__)

CheckType = Literal["completeness", "freshness", "distribution", "schema", "volume", "cardinality"]
CheckStatus = Literal["pass", "warn", "fail"]


class DataQualityService:
    def __init__(self, feature_view: str):
        self.feature_view = feature_view

    def evaluate(
        self,
        check_type: CheckType,
        metric_value: float,
        threshold_value: float,
        *,
        higher_is_better: bool = True,
    ) -> dict[str, Any]:
        if higher_is_better:
            if metric_value >= threshold_value:
                status: CheckStatus = "pass"
            elif metric_value >= threshold_value * 0.9:
                status = "warn"
            else:
                status = "fail"
        else:
            if metric_value <= threshold_value:
                status = "pass"
            elif metric_value <= threshold_value * 1.1:
                status = "warn"
            else:
                status = "fail"
        result = {
            "feature_view": self.feature_view,
            "check_timestamp": datetime.now(timezone.utc).isoformat(),
            "check_type": check_type,
            "status": status,
            "metric_value": metric_value,
            "threshold_value": threshold_value,
            "deviation": metric_value - threshold_value,
            "alert_sent": False,
        }
        logger.info("Quality check %s/%s → %s", self.feature_view, check_type, status)
        return result

    def evaluate_feature_batch(self, rows: Sequence[dict[str, Any]], *, prior_count: int | None = None) -> list[dict[str, Any]]:
        if not rows:
            return [self.evaluate("volume", 0, 1)]
        null_rate = sum(1 for r in rows if r.get("feature_value") is None) / len(rows)
        hashes = {((r.get("feature_value_json") or {}).get("child_id_hash")) for r in rows}
        hashes.discard(None)
        checks = [
            self.evaluate("completeness", 1.0 - null_rate, 0.99),
            self.evaluate("cardinality", float(len(hashes)), 1),
            self.evaluate("volume", float(len(rows)), 1),
        ]
        if prior_count is not None and prior_count > 0:
            drop = 1.0 - (len(rows) / prior_count)
            checks.append(self.evaluate("volume", drop, 0.5, higher_is_better=False))
        return checks
