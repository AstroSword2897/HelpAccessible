"""Data quality check stubs (completeness / freshness / schema)."""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Literal

logger = logging.getLogger(__name__)

CheckType = Literal["completeness", "freshness", "distribution", "schema"]
CheckStatus = Literal["pass", "warn", "fail"]


class DataQualityService:
    def __init__(self, feature_view: str):
        self.feature_view = feature_view

    def evaluate(
        self,
        check_type: CheckType,
        metric_value: float,
        threshold_value: float,
    ) -> dict[str, Any]:
        if metric_value >= threshold_value:
            status: CheckStatus = "pass"
        elif metric_value >= threshold_value * 0.9:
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
