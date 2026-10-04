"""AUD-08: inference-service requires the service token on every data route and fails closed at boot."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

TOKEN = "inference-test-token-0123"
HEADER = "x-auxel-service-token"
PROTECTED = [
    ("POST", "/warmup", None),
    ("POST", "/v1/predict/tiles", {"childId": 1, "boardId": "b", "candidateTileIds": ["a"]}),
    ("POST", "/v1/predict/symbols", {"childId": 1, "candidateSymbolIds": ["a"]}),
    ("POST", "/v1/cache/invalidate?child_id_hash=abc", None),
]


@pytest.fixture
def app(monkeypatch):
    monkeypatch.setenv("INFERENCE_SERVICE_TOKEN", TOKEN)
    monkeypatch.delenv("AUXEL_ALLOW_UNAUTHENTICATED_SERVICES", raising=False)
    from main import app as fastapi_app

    return fastapi_app


@pytest.mark.parametrize("method,path,body", PROTECTED)
@pytest.mark.parametrize("headers", [{}, {HEADER: "x" * len(TOKEN)}, {HEADER: ""}, {HEADER: "short"}])
def test_rejects_missing_or_wrong_token(app, method, path, body, headers):
    res = TestClient(app).request(method, path, json=body, headers=headers)
    assert res.status_code == 401


def test_accepts_the_configured_token(app):
    res = TestClient(app).post("/v1/predict/symbols", json={"childId": 1, "candidateSymbolIds": ["a"]}, headers={HEADER: TOKEN})
    assert res.status_code == 200


def test_probes_stay_open(app):
    client = TestClient(app)
    assert client.get("/health").status_code == 200
    assert client.get("/metrics").status_code == 200


def test_rejects_when_no_token_is_configured(monkeypatch):
    monkeypatch.delenv("INFERENCE_SERVICE_TOKEN", raising=False)
    monkeypatch.delenv("AUXEL_ALLOW_UNAUTHENTICATED_SERVICES", raising=False)
    from main import app as fastapi_app

    assert TestClient(fastapi_app).post("/warmup").status_code == 401


def test_startup_refuses_without_a_token(monkeypatch):
    monkeypatch.delenv("INFERENCE_SERVICE_TOKEN", raising=False)
    monkeypatch.delenv("AUXEL_ALLOW_UNAUTHENTICATED_SERVICES", raising=False)
    monkeypatch.setenv("LISTEN_HOST", "0.0.0.0")
    from main import app as fastapi_app

    with pytest.raises(RuntimeError, match="INFERENCE_SERVICE_TOKEN is required"):
        with TestClient(fastapi_app):
            pass


def test_policy_matrix():
    from service_auth import assert_service_token_policy

    with pytest.raises(RuntimeError, match="is required"):
        assert_service_token_policy(None, "127.0.0.1", {})
    with pytest.raises(RuntimeError, match="is required"):
        assert_service_token_policy(None, "0.0.0.0", {"NODE_ENV": "staging"})
    with pytest.raises(RuntimeError, match="at least"):
        assert_service_token_policy("short", "0.0.0.0", {})
    with pytest.raises(RuntimeError, match="loopback"):
        assert_service_token_policy(None, "0.0.0.0", {"AUXEL_ALLOW_UNAUTHENTICATED_SERVICES": "1"})
    with pytest.raises(RuntimeError, match="production"):
        assert_service_token_policy(None, "127.0.0.1", {"AUXEL_ALLOW_UNAUTHENTICATED_SERVICES": "1", "AUXEL_ENV": "production"})
    assert assert_service_token_policy(None, "127.0.0.1", {"AUXEL_ALLOW_UNAUTHENTICATED_SERVICES": "1"}) == "unauthenticated-dev"
    assert assert_service_token_policy(TOKEN, "0.0.0.0", {"AUXEL_ENV": "production"}) == "token"
