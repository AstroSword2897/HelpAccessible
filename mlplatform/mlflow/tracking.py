"""MLflow tracking stub — safe to import without mlflow installed."""

from __future__ import annotations

import logging
from typing import Any, Dict, Optional

from mlplatform.mlflow.config import MLflowConfig, get_mlflow_config

logger = logging.getLogger(__name__)


class MLflowTrackingService:
    def __init__(self, config: Optional[MLflowConfig] = None):
        self.config = config or get_mlflow_config()
        self._client = None

    def _ensure_mlflow(self):
        try:
            import mlflow
            from mlflow import MlflowClient
        except ImportError as exc:
            raise RuntimeError(
                "mlflow is optional; pip install 'auxel-mlplatform[mlflow]'"
            ) from exc
        mlflow.set_tracking_uri(self.config.tracking_uri)
        mlflow.set_registry_uri(self.config.registry_uri)
        return mlflow, MlflowClient(self.config.tracking_uri)

    def experiment_name(self, name: str, parent: Optional[str] = None) -> str:
        prefix = self.config.default_experiment_prefix
        if parent:
            return f"{prefix}.{parent}.{name}"
        return f"{prefix}.{name}"

    def create_experiment(
        self,
        name: str,
        description: Optional[str] = None,
        parent_experiment: Optional[str] = None,
        tags: Optional[Dict[str, str]] = None,
    ) -> Any:
        mlflow, client = self._ensure_mlflow()
        full_name = self.experiment_name(name, parent_experiment)
        existing = client.get_experiment_by_name(full_name)
        if existing:
            return existing
        experiment_id = client.create_experiment(
            name=full_name,
            artifact_location=f"{self.config.artifact_root}/{full_name}",
            tags=tags or {},
        )
        if description:
            client.set_experiment_tag(experiment_id, "description", description)
        logger.info("Created MLflow experiment %s", full_name)
        return client.get_experiment(experiment_id)
