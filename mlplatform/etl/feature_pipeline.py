"""Feature pipeline stub — incremental transforms into feature_values_raw.

TODO: Polars group_by_dynamic aggregations, late-event window, metrics.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Optional

logger = logging.getLogger(__name__)


class FeaturePipeline:
    """Offline feature materialization stub (not wired to prod schedulers)."""

    def __init__(self, feature_view: str = "communication_events_daily"):
        self.feature_view = feature_view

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
            "status": "not_implemented",
            "note": "Scaffold only — implement Polars aggregations against events_raw",
        }

    async def run(self, start: datetime, end: Optional[datetime] = None) -> dict[str, Any]:
        plan = self.plan_window(start, end)
        logger.info("FeaturePipeline stub run: %s", plan)
        return plan
