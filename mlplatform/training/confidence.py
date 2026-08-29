"""Composite AAC inference confidence (ADR 005).

Defaults match env names; callers pass explicit values so tests stay deterministic.
"""

from __future__ import annotations

import math
import os
from typing import Iterable, Sequence


def env_float(name: str, default: float) -> float:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    return float(raw)


DEFAULT_HALF_LIFE_DAYS = env_float("INFERENCE_HALF_LIFE_DAYS", 90.0)
DEFAULT_MIN_SUPPORT = env_float("INFERENCE_MIN_SUPPORT", 5.0)
DEFAULT_CONFIDENCE_THRESHOLD = env_float("INFERENCE_CONFIDENCE_THRESHOLD", 0.55)
DEFAULT_CALIBRATION_BINS = int(env_float("INFERENCE_CALIBRATION_BINS", 10.0))


def time_decay(raw_count: float, age_days: float, half_life_days: float = DEFAULT_HALF_LIFE_DAYS) -> float:
    if half_life_days <= 0:
        raise ValueError("half_life_days must be > 0")
    return raw_count * (0.5 ** (age_days / half_life_days))


def normalize(weights: Sequence[float]) -> list[float]:
    total = float(sum(max(0.0, w) for w in weights))
    if total <= 0:
        n = len(weights)
        return [1.0 / n if n else 0.0] * n
    return [max(0.0, w) / total for w in weights]


def shannon_entropy(probs: Sequence[float]) -> float:
    ent = 0.0
    for p in probs:
        if p > 0:
            ent -= p * math.log(p)
    return ent


def peakedness(probs: Sequence[float]) -> float:
    n = len(probs)
    if n == 0:
        return 0.0
    if n == 1:
        return 1.0 if probs[0] >= 1.0 - 1e-12 else 0.0
    max_ent = math.log(n)
    if max_ent <= 0:
        return 0.0
    return max(0.0, min(1.0, 1.0 - shannon_entropy(probs) / max_ent))


def support_ratio(observed_support: float, min_support: float = DEFAULT_MIN_SUPPORT) -> float:
    if min_support <= 0:
        return 1.0
    return min(1.0, max(0.0, observed_support / min_support))


def coverage(signal_flags: Iterable[bool]) -> float:
    flags = list(signal_flags)
    if not flags:
        return 0.0
    return sum(1 for f in flags if f) / len(flags)


def composite_confidence(
    *,
    observed_support: float,
    weights: Sequence[float],
    candidate_has_signal: Sequence[bool],
    min_support: float = DEFAULT_MIN_SUPPORT,
) -> float:
    probs = normalize(weights)
    return min(
        support_ratio(observed_support, min_support),
        peakedness(probs),
        coverage(candidate_has_signal),
    )
