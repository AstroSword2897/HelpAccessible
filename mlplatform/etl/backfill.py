"""Backfill stub — tracks progress against mlplatform.feature_backfills."""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Any, Optional
from uuid import uuid4

logger = logging.getLogger(__name__)


class BackfillService:
    def __init__(self, feature_view: str, triggered_by: str = "manual"):
        self.feature_view = feature_view
        self.triggered_by = triggered_by

    def create_request(
        self,
        start_timestamp: datetime,
        end_timestamp: datetime,
    ) -> dict[str, Any]:
        return {
            "backfill_id": str(uuid4()),
            "feature_view": self.feature_view,
            "start_timestamp": start_timestamp.isoformat(),
            "end_timestamp": end_timestamp.isoformat(),
            "status": "pending",
            "rows_processed": 0,
            "rows_failed": 0,
            "triggered_by": self.triggered_by,
            "note": "Scaffold — persist to feature_backfills and drive FeaturePipeline",
        }

    async def run(
        self,
        start_timestamp: datetime,
        end_timestamp: datetime,
        session: Optional[Any] = None,
    ) -> dict[str, Any]:
        req = self.create_request(start_timestamp, end_timestamp)
        logger.info("BackfillService stub: %s (session=%s)", req["backfill_id"], bool(session))
        return req
