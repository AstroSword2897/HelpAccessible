from datetime import datetime, timezone, timedelta

from mlplatform.etl.child_hash import hash_child_id
from mlplatform.etl.feature_pipeline import FeaturePipeline
from mlplatform.etl.quality_checks import DataQualityService
from mlplatform.training.baseline_model import TileBaselineModel, build_tables, snapshot_hash


def test_hash_is_stable_and_not_raw_id():
    a = hash_child_id(42, "secret")
    b = hash_child_id(42, "secret")
    assert a == b
    assert a != "42"
    assert len(a) == 16


def test_pipeline_emits_decayed_unigrams_and_bigrams():
    now = datetime(2026, 8, 29, tzinfo=timezone.utc)
    taps = [
        {
            "child_id": 1,
            "board_id": "daily-activities",
            "tile_id": "eat",
            "occurred_at": now - timedelta(days=0),
        },
        {
            "child_id": 1,
            "board_id": "daily-activities",
            "tile_id": "drink",
            "occurred_at": now - timedelta(days=0),
        },
    ]
    rows = FeaturePipeline(hash_secret="s").materialize_from_taps(taps, as_of=now)
    names = {r["feature_name"] for r in rows}
    assert "unigram:eat" in names
    assert "unigram:drink" in names
    assert any(n.startswith("bigram:eat->") for n in names)
    assert all("child_id" not in (r.get("feature_value_json") or {}) for r in rows)


def test_baseline_backoff_and_candidate_filter():
    now = datetime(2026, 8, 29, tzinfo=timezone.utc)
    taps = [
        {
            "child_id": 7,
            "board_id": "daily-activities",
            "tile_id": "eat",
            "occurred_at": now.isoformat(),
        }
        for _ in range(8)
    ]
    features = FeaturePipeline(hash_secret="s").materialize_from_taps(taps, as_of=now)
    model = TileBaselineModel(build_tables(features), feature_snapshot_hash=snapshot_hash(features), min_support=5)
    child_hash = features[0]["feature_value_json"]["child_id_hash"]
    pred = model.predict(
        child_id_hash=child_hash,
        board_id="daily-activities",
        candidate_tile_ids=["eat", "drink", "help"],
    )
    assert pred.ranked_tile_ids[0] == "eat"
    assert "off-board" not in pred.ranked_tile_ids
    assert pred.confidence > 0


def test_quality_checks_flag_empty_batch():
    checks = DataQualityService("aac_tile_counts_daily").evaluate_feature_batch([])
    assert any(c["status"] == "fail" for c in checks)
