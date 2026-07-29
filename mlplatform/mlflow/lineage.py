"""Lineage stub: experiment/run ↔ dataset_version ↔ feature versions ↔ event window."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any, Dict, Optional


@dataclass
class LineageRecord:
    experiment_id: str
    run_id: str
    dataset_id: Optional[str] = None
    feature_versions: Dict[str, str] = field(default_factory=dict)
    event_window_start: Optional[str] = None
    event_window_end: Optional[str] = None
    notes: str = ""

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class LineageService:
    """In-memory / dict helper until wired to dataset_versions + mlflow tables."""

    def build(
        self,
        *,
        experiment_id: str,
        run_id: str,
        dataset_id: Optional[str] = None,
        feature_versions: Optional[Dict[str, str]] = None,
        event_window_start: Optional[str] = None,
        event_window_end: Optional[str] = None,
        notes: str = "",
    ) -> LineageRecord:
        return LineageRecord(
            experiment_id=experiment_id,
            run_id=run_id,
            dataset_id=dataset_id,
            feature_versions=feature_versions or {},
            event_window_start=event_window_start,
            event_window_end=event_window_end,
            notes=notes
            or "Persist via dataset_versions + mlflow_experiment_features",
        )
