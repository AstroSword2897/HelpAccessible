"""Model registry stub."""

from __future__ import annotations

import logging
from typing import Optional

logger = logging.getLogger(__name__)


class MLflowRegistryService:
    def promote(self, model_name: str, version: str, stage: str = "Staging") -> dict:
        logger.info("Registry stub: promote %s v%s → %s", model_name, version, stage)
        return {
            "model_name": model_name,
            "version": version,
            "stage": stage,
            "status": "not_implemented",
        }

    def get_production_version(self, model_name: str) -> Optional[str]:
        logger.info("Registry stub: get production for %s", model_name)
        return None
