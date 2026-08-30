"""Load one or more tile-baseline artifacts and pick by modelVersion."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from mlplatform.training.baseline_model import TileBaselineModel


class ModelStore:
    def __init__(self) -> None:
        self.models: dict[str, TileBaselineModel] = {}
        self.default_version: str | None = None
        self.feature_store_ok = True

    def load_path(self, path: str | Path) -> TileBaselineModel:
        artifact = json.loads(Path(path).read_text())
        model = TileBaselineModel.from_artifact(artifact)
        self.models[model.model_version] = model
        self.default_version = model.model_version
        return model

    def load_from_env(self) -> None:
        raw = os.environ.get("INFERENCE_MODEL_PATHS", "").strip()
        if not raw:
            single = os.environ.get("INFERENCE_MODEL_PATH", "").strip()
            raw = single
        if not raw:
            return
        for part in raw.split(","):
            p = part.strip()
            if p and Path(p).is_file():
                self.load_path(p)

    def get(self, version: str | None) -> TileBaselineModel | None:
        if version and version in self.models:
            return self.models[version]
        if self.default_version:
            return self.models.get(self.default_version)
        return None

    def loaded(self) -> bool:
        return bool(self.models)
