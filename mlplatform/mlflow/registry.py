"""Model registry — Staging only when eval bars pass (ADR 005)."""

from __future__ import annotations

import logging
from typing import Optional

logger = logging.getLogger(__name__)


class MLflowRegistryService:
    def register_if_eval_passes(
        self,
        model_name: str,
        version: str,
        eval_passed: bool,
        stage: str = "Staging",
    ) -> dict:
        if not eval_passed:
            logger.warning("Eval bars failed — %s v%s stays disabled", model_name, version)
            return {
                "model_name": model_name,
                "version": version,
                "stage": "disabled",
                "status": "rejected_eval",
            }
        if stage == "Production":
            logger.warning("Production promotion is blocked until inference soak (PR #6)")
            return {
                "model_name": model_name,
                "version": version,
                "stage": "Staging",
                "status": "production_blocked",
            }
        return self.promote(model_name, version, stage)

    def promote(self, model_name: str, version: str, stage: str = "Staging") -> dict:
        logger.info("Registry: promote %s v%s → %s", model_name, version, stage)
        try:
            import mlflow
            from mlflow import MlflowClient

            client = MlflowClient()
            client.transition_model_version_stage(name=model_name, version=version, stage=stage)
            return {
                "model_name": model_name,
                "version": version,
                "stage": stage,
                "status": "promoted",
            }
        except Exception as exc:  # mlflow optional in local CI
            logger.info("MLflow unavailable (%s); recorded local Staging intent", exc)
            return {
                "model_name": model_name,
                "version": version,
                "stage": stage,
                "status": "local_staging",
            }

    def get_production_version(self, model_name: str) -> Optional[str]:
        try:
            from mlflow import MlflowClient

            versions = MlflowClient().get_latest_versions(model_name, stages=["Production"])
            return versions[0].version if versions else None
        except Exception:
            return None
