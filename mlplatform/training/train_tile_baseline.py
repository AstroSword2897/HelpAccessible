#!/usr/bin/env python3
"""Train the AAC tile baseline and gate MLflow Staging on held-out eval (ADR 005)."""

from __future__ import annotations

import argparse
import json
import logging
import sys
from datetime import datetime, timezone
from pathlib import Path

from mlplatform.etl.feature_pipeline import FeaturePipeline
from mlplatform.mlflow.registry import MLflowRegistryService
from mlplatform.training.baseline_model import TileBaselineModel, build_tables, snapshot_hash
from mlplatform.training.confidence import DEFAULT_CONFIDENCE_THRESHOLD, DEFAULT_MIN_SUPPORT
from mlplatform.training.eval_tile_baseline import evaluate_rows, gate

logger = logging.getLogger("train_tile_baseline")


def taps_to_eval_rows(taps: list[dict], model: TileBaselineModel, threshold: float) -> list[dict]:
    prev: dict[tuple[str, str], str] = {}
    rows: list[dict] = []
    for tap in taps:
        child = str(tap.get("child_id_hash") or tap.get("child_id"))
        board = str(tap["board_id"])
        actual = str(tap["tile_id"])
        candidates = list(tap.get("candidate_tile_ids") or [actual])
        if actual not in candidates:
            candidates.append(actual)
        pred = model.predict(
            child_id_hash=str(tap.get("child_id_hash") or child),
            board_id=board,
            candidate_tile_ids=candidates,
            prev_tile_id=prev.get((child, board)),
        )
        rows.append(
            {
                "child_id_hash": tap.get("child_id_hash") or child,
                "actual_tile_id": actual,
                "deterministic_tile_ids": candidates,
                "predicted_tile_ids": pred.ranked_tile_ids,
                "confidence": pred.confidence,
                "observed_support": pred.observed_support,
                "tier_violations": 0,
            }
        )
        prev[(child, board)] = actual
    return rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--taps", type=Path, help="JSON array of communication taps")
    parser.add_argument("--artifact-out", type=Path, default=Path("mlplatform/.artifacts/tile-baseline.json"))
    parser.add_argument("--eval-out", type=Path, default=Path("mlplatform/.artifacts/tile-baseline-eval.json"))
    parser.add_argument("--holdout-frac", type=float, default=0.2)
    parser.add_argument("--min-support", type=float, default=DEFAULT_MIN_SUPPORT)
    parser.add_argument("--threshold", type=float, default=DEFAULT_CONFIDENCE_THRESHOLD)
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO)
    if not args.taps:
        logger.error("Provide --taps JSON (bootstrap output). Refusing to register without data.")
        return 2

    taps = json.loads(args.taps.read_text())
    if not isinstance(taps, list) or not taps:
        logger.error("Empty tap list — model stays disabled")
        return 1

    taps_sorted = sorted(taps, key=lambda t: t.get("occurred_at", ""))
    cut = max(1, int(len(taps_sorted) * (1 - args.holdout_frac)))
    train_taps, holdout = taps_sorted[:cut], taps_sorted[cut:]
    if not holdout:
        holdout = taps_sorted[-1:]

    pipeline = FeaturePipeline()
    features = pipeline.materialize_from_taps(train_taps)
    snap = snapshot_hash(features)
    model = TileBaselineModel(
        build_tables(features),
        model_version=f"tile-baseline-{datetime.now(timezone.utc).strftime('%Y%m%d')}",
        feature_snapshot_hash=snap,
        min_support=args.min_support,
        confidence_threshold=args.threshold,
    )
    report = gate(evaluate_rows(taps_to_eval_rows(holdout, model, args.threshold), threshold=args.threshold))

    args.artifact_out.parent.mkdir(parents=True, exist_ok=True)
    args.artifact_out.write_text(json.dumps(model.to_artifact(), indent=2) + "\n")
    args.eval_out.write_text(json.dumps(report, indent=2) + "\n")

    registry = MLflowRegistryService()
    result = registry.register_if_eval_passes(
        model_name="aac-tile-baseline",
        version=model.model_version,
        eval_passed=bool(report["passed"]),
        stage="Staging",
    )
    logger.info("Registry: %s", result)
    print(json.dumps({"registry": result, "eval": report["passed"]}, indent=2))
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
