from mlplatform.training.confidence import composite_confidence, peakedness, time_decay
from mlplatform.training.eval_tile_baseline import (
    PromotionBars,
    evaluate_rows,
    expected_calibration_error,
    gate,
    synthetic_rows,
)


def test_time_decay_halves_at_half_life():
    assert abs(time_decay(10, 90, 90) - 5.0) < 1e-9


def test_flat_distribution_has_low_peakedness():
    assert peakedness([0.25, 0.25, 0.25, 0.25]) < 0.05


def test_peaked_distribution_has_high_peakedness():
    assert peakedness([0.97, 0.01, 0.01, 0.01]) > 0.8


def test_composite_confidence_is_min_of_three():
    conf = composite_confidence(
        observed_support=2.5,
        weights=[10, 0, 0, 0],
        candidate_has_signal=[True, False, False, False],
        min_support=5,
    )
    assert abs(conf - 0.25) < 1e-9  # support_ratio caps


def test_ece_zero_when_perfectly_calibrated():
    confidences = [0.0] * 5 + [1.0] * 5
    hits = [0.0] * 5 + [1.0] * 5
    assert expected_calibration_error(confidences, hits, bins=10) < 1e-9


def test_evaluate_and_gate_synthetic_passes():
    metrics = evaluate_rows(synthetic_rows(), threshold=0.55)
    report = gate(metrics, PromotionBars())
    assert metrics.n == 40
    assert metrics.tier_violations == 0
    assert report["passed"] is True


def test_empty_eval_fails_gate():
    report = gate(evaluate_rows([]))
    assert report["passed"] is False
    assert report["checks"]["non_empty"] is False
