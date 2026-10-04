import json
from pathlib import Path

from fastapi.testclient import TestClient

from mlplatform.etl.feature_pipeline import FeaturePipeline
from mlplatform.training.baseline_model import TileBaselineModel, build_tables, snapshot_hash

TOKEN = "inference-test-token-0123"
AUTH = {"x-auxel-service-token": TOKEN}


def _write_artifact(tmp_path: Path) -> Path:
    from datetime import datetime, timezone

    now = datetime(2026, 8, 29, tzinfo=timezone.utc)
    taps = [
        {
            "child_id": 1,
            "board_id": "daily-activities",
            "tile_id": "eat",
            "occurred_at": now.isoformat(),
        }
        for _ in range(8)
    ]
    features = FeaturePipeline(hash_secret="auxel-dev-telemetry-hash").materialize_from_taps(taps, as_of=now)
    model = TileBaselineModel(
        build_tables(features),
        model_version="test-v1",
        feature_snapshot_hash=snapshot_hash(features),
        min_support=1,
    )
    path = tmp_path / "model.json"
    path.write_text(json.dumps(model.to_artifact()))
    return path


def test_predict_filters_to_candidates(tmp_path, monkeypatch):
    artifact = _write_artifact(tmp_path)
    monkeypatch.setenv("INFERENCE_MODEL_PATH", str(artifact))
    monkeypatch.setenv("INFERENCE_SERVICE_TOKEN", TOKEN)
    from main import app, store

    store.models.clear()
    store.load_path(artifact)
    client = TestClient(app, headers=AUTH)
    res = client.post(
        "/v1/predict/tiles",
        json={
            "childId": 1,
            "boardId": "daily-activities",
            "candidateTileIds": ["eat", "drink"],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert set(body["rankedTileIds"]) == {"eat", "drink"}
    assert body["rankedTileIds"][0] == "eat"
    assert "modelVersion" in body


def test_ready_fails_without_model(monkeypatch):
    monkeypatch.delenv("INFERENCE_MODEL_PATH", raising=False)
    from main import app, store

    store.models.clear()
    store.default_version = None
    client = TestClient(app)
    assert client.get("/ready").status_code == 503
    assert client.get("/health").status_code == 200


def test_warmup_idempotent(tmp_path, monkeypatch):
    artifact = _write_artifact(tmp_path)
    monkeypatch.setenv("INFERENCE_MODEL_PATH", str(artifact))
    monkeypatch.setenv("INFERENCE_SERVICE_TOKEN", TOKEN)
    from main import app, store

    store.models.clear()
    client = TestClient(app, headers=AUTH)
    assert client.post("/warmup").json()["idempotent"] is True
    assert client.post("/warmup").json()["idempotent"] is True
