"""AuXel inference-service — tile ranking (ADR 005). Port 4003."""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, HTTPException
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from cache import TtlCache
from model_store import ModelStore
from service_auth import assert_service_token_policy, configured_token, listen_host, require_service_token
from mlplatform.etl.child_hash import assert_hash_secret_policy, hash_child_id

SERVICE_VERSION = "0.1.0"
app = FastAPI(title="AuXel Inference Service", version=SERVICE_VERSION)

store = ModelStore()
_ttl = float(os.environ.get("INFERENCE_CACHE_TTL_SECONDS", "60"))
cache = TtlCache(ttl_seconds=max(30.0, min(120.0, _ttl)))
_warmed = False


class PredictTilesBody(BaseModel):
    childId: int = Field(gt=0)
    boardId: str = Field(min_length=1, max_length=40)
    prevTileId: str | None = Field(default=None, max_length=80)
    candidateTileIds: list[str] = Field(min_length=1)
    modelVersion: str | None = None


class PredictSymbolsBody(BaseModel):
    childId: int = Field(gt=0)
    contextTagIds: list[str] = Field(default_factory=list)
    candidateSymbolIds: list[str] = Field(min_length=1)
    recency: list[dict[str, Any]] | None = None
    modelVersion: str | None = None


def _feature_store_reachable() -> bool:
    return store.feature_store_ok


@app.get("/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "model_loaded": store.loaded(), "version": SERVICE_VERSION}


@app.get("/ready")
def ready() -> dict[str, Any]:
    if not store.loaded() or not _feature_store_reachable():
        raise HTTPException(
            status_code=503,
            detail={
                "status": "not_ready",
                "model_loaded": store.loaded(),
                "feature_store": _feature_store_reachable(),
            },
        )
    return {"status": "ok", "model_loaded": True, "feature_store": True}


@app.get("/metrics")
def metrics() -> PlainTextResponse:
    lines = [
        f"aac_inference_cache_hit_rate {cache.hit_rate():.4f}",
        f"aac_inference_models_loaded {len(store.models)}",
    ]
    return PlainTextResponse("\n".join(lines) + "\n")


@app.post("/warmup", dependencies=[Depends(require_service_token)])
def warmup() -> dict[str, Any]:
    global _warmed
    store.load_from_env()
    _warmed = True
    return {"status": "ok", "models": list(store.models.keys()), "idempotent": True}


@app.post("/v1/predict/tiles", dependencies=[Depends(require_service_token)])
def predict_tiles(body: PredictTilesBody) -> dict[str, Any]:
    if not store.loaded():
        store.load_from_env()
    model = store.get(body.modelVersion)
    if model is None:
        raise HTTPException(status_code=503, detail="model_not_loaded")

    candidates = list(dict.fromkeys(body.candidateTileIds))
    if not candidates:
        raise HTTPException(status_code=400, detail="candidateTileIds_required")

    child_hash = hash_child_id(body.childId)
    cache_key = f"{child_hash}|{body.boardId}|{body.prevTileId or ''}|{body.modelVersion or ''}"
    cached = cache.get(cache_key)
    if cached:
        ranked = [tid for tid in cached["rankedTileIds"] if tid in set(candidates)]
        extra = [tid for tid in candidates if tid not in ranked]
        return {**cached, "rankedTileIds": ranked + extra}

    pred = model.predict(
        child_id_hash=child_hash,
        board_id=body.boardId,
        candidate_tile_ids=candidates,
        prev_tile_id=body.prevTileId,
    )
    unknown = [tid for tid in candidates if tid not in pred.ranked_tile_ids]
    if unknown:
        raise HTTPException(status_code=400, detail="unknown_tile_ids")

    payload = {
        "rankedTileIds": pred.ranked_tile_ids,
        "confidence": pred.confidence,
        "modelVersion": pred.model_version,
        "featureSnapshotHash": pred.feature_snapshot_hash or "none",
    }
    cache.set(cache_key, payload)
    return payload


@app.post("/v1/cache/invalidate", dependencies=[Depends(require_service_token)])
def invalidate(child_id_hash: str) -> dict[str, int]:
    return {"removed": cache.invalidate_prefix(f"{child_id_hash}|")}


@app.post("/v1/predict/symbols", dependencies=[Depends(require_service_token)])
def predict_symbols(body: PredictSymbolsBody) -> dict[str, Any]:
    """Optional Phase 8 shape — identity rank until a symbol model is registered."""
    ids = list(dict.fromkeys(body.candidateSymbolIds))
    return {
        "rankedSymbolIds": ids,
        "confidence": 0.0,
        "modelVersion": body.modelVersion or "symbols-passthrough",
        "fallbackReason": "no_symbol_model",
    }


@app.on_event("startup")
def _startup() -> None:
    # Fail closed: refuse to serve without the service token (AUDIT-2 AUX-AUD-08).
    assert_service_token_policy(configured_token(), listen_host(), os.environ)
    assert_hash_secret_policy()
    store.load_from_env()


if __name__ == "__main__":
    import uvicorn

    # LISTEN_HOST is the single source for the bind address so the token policy sees the real one.
    uvicorn.run(app, host=listen_host(), port=int(os.environ.get("PORT", "4003")))
