#!/usr/bin/env python3
"""Held-out eval for the AAC tile baseline (ADR 005 promotion bars).

Usage:
  PYTHONPATH=. python mlplatform/training/eval_tile_baseline.py --predictions path.jsonl
  PYTHONPATH=. python mlplatform/training/eval_tile_baseline.py --synthetic

Each JSONL row:
  {
    "child_id_hash": "…",
    "actual_tile_id": "eat",
    "deterministic_tile_ids": ["eat", "drink", "help"],
    "predicted_tile_ids": ["help", "eat", "drink"],
    "confidence": 0.7,
    "observed_support": 12,
    "tier_violations": 0
  }
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Iterable, Sequence

from mlplatform.training.confidence import (
    DEFAULT_CALIBRATION_BINS,
    DEFAULT_CONFIDENCE_THRESHOLD,
    DEFAULT_MIN_SUPPORT,
)


@dataclass(frozen=True)
class PromotionBars:
    top3_lift_pp: float = 5.0
    top1_lift_pp: float = 2.0
    mrr_min: float = 0.45
    ece_max: float = 0.12
    fallback_rate_max: float = 0.40
    children_min_support_frac: float = 0.30
    tier_violations_max: int = 0


@dataclass
class EvalMetrics:
    n: int
    top1_model: float
    top1_deterministic: float
    top3_model: float
    top3_deterministic: float
    top1_lift_pp: float
    top3_lift_pp: float
    mrr: float
    ece: float
    fallback_rate: float
    pct_differ_from_deterministic: float
    children_min_support_frac: float
    tier_violations: int


def reciprocal_rank(ranked: Sequence[str], actual: str) -> float:
    try:
        return 1.0 / (ranked.index(actual) + 1)
    except ValueError:
        return 0.0


def hit_at_k(ranked: Sequence[str], actual: str, k: int) -> float:
    return 1.0 if actual in ranked[:k] else 0.0


def expected_calibration_error(
    confidences: Sequence[float],
    hits: Sequence[float],
    bins: int = DEFAULT_CALIBRATION_BINS,
) -> float:
    if not confidences:
        return 1.0
    n = len(confidences)
    ece = 0.0
    for b in range(bins):
        lo = b / bins
        hi = (b + 1) / bins
        idx = [i for i, c in enumerate(confidences) if (c >= lo and c < hi) or (b == bins - 1 and c == 1.0)]
        if not idx:
            continue
        acc = sum(hits[i] for i in idx) / len(idx)
        conf = sum(confidences[i] for i in idx) / len(idx)
        ece += (len(idx) / n) * abs(acc - conf)
    return ece


def evaluate_rows(
    rows: Iterable[dict[str, Any]],
    *,
    threshold: float = DEFAULT_CONFIDENCE_THRESHOLD,
    min_support: float = DEFAULT_MIN_SUPPORT,
    bins: int = DEFAULT_CALIBRATION_BINS,
) -> EvalMetrics:
    material = list(rows)
    if not material:
        return EvalMetrics(
            n=0,
            top1_model=0,
            top1_deterministic=0,
            top3_model=0,
            top3_deterministic=0,
            top1_lift_pp=0,
            top3_lift_pp=0,
            mrr=0,
            ece=1,
            fallback_rate=1,
            pct_differ_from_deterministic=0,
            children_min_support_frac=0,
            tier_violations=0,
        )

    top1_m = top1_d = top3_m = top3_d = mrr = differ = fallback = 0.0
    confidences: list[float] = []
    hits: list[float] = []
    support_by_child: dict[str, float] = defaultdict(float)
    tier_violations = 0

    for row in material:
        actual = str(row["actual_tile_id"])
        det = list(row["deterministic_tile_ids"])
        pred = list(row["predicted_tile_ids"])
        conf = float(row.get("confidence", 0.0))
        applied = conf >= threshold
        if not applied:
            fallback += 1
            used = det
        else:
            used = pred
        top1_m += hit_at_k(used, actual, 1)
        top3_m += hit_at_k(used, actual, 3)
        top1_d += hit_at_k(det, actual, 1)
        top3_d += hit_at_k(det, actual, 3)
        mrr += reciprocal_rank(used, actual)
        if used != det:
            differ += 1
        confidences.append(conf)
        hits.append(hit_at_k(used, actual, 1))
        support_by_child[str(row.get("child_id_hash", ""))] += float(row.get("observed_support", 0.0))
        tier_violations += int(row.get("tier_violations", 0))

    n = len(material)
    children = [c for c in support_by_child if c]
    enough = sum(1 for c in children if support_by_child[c] >= min_support)
    child_frac = (enough / len(children)) if children else 0.0

    return EvalMetrics(
        n=n,
        top1_model=top1_m / n,
        top1_deterministic=top1_d / n,
        top3_model=top3_m / n,
        top3_deterministic=top3_d / n,
        top1_lift_pp=100.0 * (top1_m / n - top1_d / n),
        top3_lift_pp=100.0 * (top3_m / n - top3_d / n),
        mrr=mrr / n,
        ece=expected_calibration_error(confidences, hits, bins),
        fallback_rate=fallback / n,
        pct_differ_from_deterministic=differ / n,
        children_min_support_frac=child_frac,
        tier_violations=tier_violations,
    )


def gate(metrics: EvalMetrics, bars: PromotionBars | None = None) -> dict[str, Any]:
    bars = bars or PromotionBars()
    checks = {
        "top3_lift": metrics.top3_lift_pp >= bars.top3_lift_pp,
        "top1_lift": metrics.top1_lift_pp >= bars.top1_lift_pp,
        "mrr": metrics.mrr >= bars.mrr_min,
        "ece": metrics.ece < bars.ece_max,
        "fallback_rate": metrics.fallback_rate < bars.fallback_rate_max,
        "children_min_support": metrics.children_min_support_frac >= bars.children_min_support_frac,
        "tier_integrity": metrics.tier_violations <= bars.tier_violations_max,
        "non_empty": metrics.n > 0,
    }
    return {
        "passed": all(checks.values()),
        "checks": checks,
        "metrics": asdict(metrics),
        "bars": asdict(bars),
    }


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with path.open() as fh:
        for line in fh:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def synthetic_rows() -> list[dict[str, Any]]:
    """Deterministic fixture: model beats catalog, calibrated, below fallback bar."""
    rows: list[dict[str, Any]] = []
    tiles = ["eat", "drink", "help", "more"]
    for i in range(40):
        child = f"child-{i % 8}"
        # Catalog leads with eat; actual is often drink so deterministic top-1 is weak.
        actual = "drink" if i % 3 != 0 else tiles[i % 4]
        pred = [actual, *[t for t in tiles if t != actual]]
        det = tiles[:]
        # High confidence when we will apply ranking and be correct.
        conf = 0.95
        rows.append(
            {
                "child_id_hash": child,
                "actual_tile_id": actual,
                "deterministic_tile_ids": det,
                "predicted_tile_ids": pred,
                "confidence": conf,
                "observed_support": 20,
                "tier_violations": 0,
            }
        )
    return rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--predictions", type=Path, default=None)
    parser.add_argument("--synthetic", action="store_true")
    parser.add_argument("--threshold", type=float, default=DEFAULT_CONFIDENCE_THRESHOLD)
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args(argv)

    if args.synthetic:
        rows = synthetic_rows()
    elif args.predictions:
        rows = load_jsonl(args.predictions)
    else:
        parser.error("pass --predictions PATH or --synthetic")
        return 2

    report = gate(evaluate_rows(rows, threshold=args.threshold))
    text = json.dumps(report, indent=2)
    if args.out:
        args.out.write_text(text + "\n")
    print(text)
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
