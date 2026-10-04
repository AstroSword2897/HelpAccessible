"""AUD-09: child pseudonyms must not fall back to the public default key outside development/test."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from mlplatform.etl.child_hash import PUBLIC_DEFAULT_KEY, assert_hash_secret_policy, hash_child_id

STRONG = "h" * 32


@pytest.fixture
def clean_env(monkeypatch):
    for k in ("MLPLATFORM_HASH_SECRET", "TELEMETRY_HASH_SECRET", "SESSION_SECRET", "AUXEL_ENV", "NODE_ENV"):
        monkeypatch.delenv(k, raising=False)
    return monkeypatch


def test_refuses_public_default_outside_dev_and_test(clean_env):
    with pytest.raises(RuntimeError, match="TELEMETRY_HASH_SECRET"):
        hash_child_id(1)
    clean_env.setenv("AUXEL_ENV", "production")
    with pytest.raises(RuntimeError, match="TELEMETRY_HASH_SECRET"):
        assert_hash_secret_policy()


def test_allows_default_only_in_development_or_test(clean_env):
    clean_env.setenv("AUXEL_ENV", "test")
    assert len(hash_child_id(1)) == 16
    clean_env.setenv("AUXEL_ENV", "development")
    assert_hash_secret_policy()


def test_rejects_weak_or_public_env_secrets(clean_env):
    clean_env.setenv("TELEMETRY_HASH_SECRET", PUBLIC_DEFAULT_KEY)
    with pytest.raises(RuntimeError, match="public default"):
        hash_child_id(1)
    clean_env.setenv("TELEMETRY_HASH_SECRET", "short")
    with pytest.raises(RuntimeError, match="at least 16"):
        hash_child_id(1)


def test_configured_secret_changes_the_pseudonym(clean_env):
    clean_env.setenv("TELEMETRY_HASH_SECRET", STRONG)
    assert hash_child_id(1) != hash_child_id(1, PUBLIC_DEFAULT_KEY)
    assert hash_child_id(1) == hash_child_id(1, STRONG)


def test_explicit_secret_argument_is_the_callers_choice(clean_env):
    assert hash_child_id(42, "secret") == hash_child_id(42, "secret")


def test_inference_startup_refuses_without_hash_secret(clean_env):
    clean_env.setenv("INFERENCE_SERVICE_TOKEN", "inference-test-token-0123")
    clean_env.setenv("LISTEN_HOST", "0.0.0.0")
    from main import app

    with pytest.raises(RuntimeError, match="TELEMETRY_HASH_SECRET"):
        with TestClient(app):
            pass
