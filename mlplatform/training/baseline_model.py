"""Frequency + Markov tile baseline with hierarchical backoff (ADR 005)."""

from __future__ import annotations

import hashlib
import json
from collections import defaultdict
from dataclasses import asdict, dataclass, field
from typing import Any, Iterable, Sequence

from mlplatform.training.confidence import (
    DEFAULT_CONFIDENCE_THRESHOLD,
    DEFAULT_MIN_SUPPORT,
    composite_confidence,
)

BACKOFF_CHAIN = ("child_board", "child", "board", "global")


@dataclass
class CountTables:
    unigram: dict[str, dict[str, float]] = field(default_factory=lambda: defaultdict(lambda: defaultdict(float)))
    bigram: dict[str, dict[str, dict[str, float]]] = field(
        default_factory=lambda: defaultdict(lambda: defaultdict(lambda: defaultdict(float)))
    )

    def add_unigram(self, key: str, tile_id: str, weight: float) -> None:
        self.unigram[key][tile_id] += weight

    def add_bigram(self, key: str, prev: str, nxt: str, weight: float) -> None:
        self.bigram[key][prev][nxt] += weight


def _key(level: str, child_id_hash: str, board_id: str) -> str:
    if level == "child_board":
        return f"cb:{child_id_hash}:{board_id}"
    if level == "child":
        return f"c:{child_id_hash}"
    if level == "board":
        return f"b:{board_id}"
    return "g"


def build_tables(feature_rows: Iterable[dict[str, Any]]) -> CountTables:
    tables = CountTables()
    for row in feature_rows:
        extra = row.get("feature_value_json") or {}
        child = str(extra.get("child_id_hash", ""))
        board = str(extra.get("board_id", ""))
        value = float(row.get("feature_value") or 0.0)
        name = str(row.get("feature_name", ""))
        if name.startswith("unigram:"):
            tile_id = extra.get("tile_id") or name.split(":", 1)[1]
            for level in BACKOFF_CHAIN:
                tables.add_unigram(_key(level, child, board), str(tile_id), value)
        elif name.startswith("bigram:"):
            prev = str(extra.get("prev_tile_id", ""))
            nxt = str(extra.get("next_tile_id", ""))
            if prev and nxt:
                for level in BACKOFF_CHAIN:
                    tables.add_bigram(_key(level, child, board), prev, nxt, value)
    return tables


def _support(weights: dict[str, float]) -> float:
    return float(sum(weights.values()))


def _pick_level(
    tables: CountTables,
    child_id_hash: str,
    board_id: str,
    prev_tile_id: str | None,
    min_support: float,
) -> tuple[str, dict[str, float]]:
    for level in BACKOFF_CHAIN:
        key = _key(level, child_id_hash, board_id)
        if prev_tile_id and key in tables.bigram and prev_tile_id in tables.bigram[key]:
            weights = tables.bigram[key][prev_tile_id]
            if _support(weights) >= min_support:
                return level, dict(weights)
        weights = tables.unigram.get(key, {})
        if _support(weights) >= min_support:
            return level, dict(weights)
    return "global", dict(tables.unigram.get("g", {}))


@dataclass
class PredictResult:
    ranked_tile_ids: list[str]
    confidence: float
    backoff_level: str
    observed_support: float
    model_version: str
    feature_snapshot_hash: str


class TileBaselineModel:
    def __init__(
        self,
        tables: CountTables,
        *,
        model_version: str = "tile-baseline-v1",
        feature_snapshot_hash: str = "",
        min_support: float = DEFAULT_MIN_SUPPORT,
        confidence_threshold: float = DEFAULT_CONFIDENCE_THRESHOLD,
    ):
        self.tables = tables
        self.model_version = model_version
        self.feature_snapshot_hash = feature_snapshot_hash
        self.min_support = min_support
        self.confidence_threshold = confidence_threshold

    def predict(
        self,
        *,
        child_id_hash: str,
        board_id: str,
        candidate_tile_ids: Sequence[str],
        prev_tile_id: str | None = None,
    ) -> PredictResult:
        candidates = list(dict.fromkeys(candidate_tile_ids))
        level, weights = _pick_level(
            self.tables, child_id_hash, board_id, prev_tile_id, self.min_support
        )
        filtered = {tid: weights.get(tid, 0.0) for tid in candidates}
        observed = _support(filtered)
        has_signal = [filtered[tid] > 0 for tid in candidates]
        conf = composite_confidence(
            observed_support=observed,
            weights=[filtered[tid] for tid in candidates],
            candidate_has_signal=has_signal,
            min_support=self.min_support,
        )
        ranked = sorted(candidates, key=lambda tid: (-filtered[tid], tid))
        return PredictResult(
            ranked_tile_ids=ranked,
            confidence=conf,
            backoff_level=level,
            observed_support=observed,
            model_version=self.model_version,
            feature_snapshot_hash=self.feature_snapshot_hash,
        )

    def to_artifact(self) -> dict[str, Any]:
        return {
            "modelVersion": self.model_version,
            "featureSnapshotHash": self.feature_snapshot_hash,
            "backoffChain": list(BACKOFF_CHAIN),
            "minSupport": self.min_support,
            "confidenceThreshold": self.confidence_threshold,
            "unigram": {k: dict(v) for k, v in self.tables.unigram.items()},
            "bigram": {k: {p: dict(n) for p, n in inner.items()} for k, inner in self.tables.bigram.items()},
        }

    @classmethod
    def from_artifact(cls, artifact: dict[str, Any]) -> "TileBaselineModel":
        tables = CountTables()
        for k, tiles in (artifact.get("unigram") or {}).items():
            for tid, w in tiles.items():
                tables.add_unigram(k, tid, float(w))
        for k, prevs in (artifact.get("bigram") or {}).items():
            for prev, nxts in prevs.items():
                for nxt, w in nxts.items():
                    tables.add_bigram(k, prev, nxt, float(w))
        return cls(
            tables,
            model_version=str(artifact.get("modelVersion", "tile-baseline-v1")),
            feature_snapshot_hash=str(artifact.get("featureSnapshotHash", "")),
            min_support=float(artifact.get("minSupport", DEFAULT_MIN_SUPPORT)),
            confidence_threshold=float(artifact.get("confidenceThreshold", DEFAULT_CONFIDENCE_THRESHOLD)),
        )


def snapshot_hash(rows: Sequence[dict[str, Any]]) -> str:
    payload = json.dumps(rows, sort_keys=True, default=str).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()[:16]
