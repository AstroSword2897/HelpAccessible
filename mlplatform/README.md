# AuXel ML platform package (scaffold)

Offline event warehouse consumer + Feast/MLflow stubs. **Not** started by the Node app or default Docker Compose.

| Doc | Path |
|-----|------|
| Design | [docs/ML_PLATFORM.md](../docs/ML_PLATFORM.md) |
| RFC | [docs/adr/001-mlplatform-schema-objects.md](../docs/adr/001-mlplatform-schema-objects.md) |
| Events bus | [docs/EVENTS.md](../docs/EVENTS.md) |
| Runbook | [docs/etl_runbook.md](docs/etl_runbook.md) |

## What this package contains

- `etl/envelope.py` — Auxel `json` stream field → `events_raw` row (TEXT `event_id`)
- `etl/event_consumer.py` — Redis `XREADGROUP` on `{REDIS_PREFIX}:events`, registry `ON CONFLICT`, then ACK
- `etl/feature_pipeline.py` — daily batch time-decayed AAC unigrams/bigrams (ADR 005)
- `training/eval_tile_baseline.py` — held-out eval + promotion bars
- `training/train_tile_baseline.py` — baseline train; Staging only if eval passes
- `mlflow/` — tracking, registry (eval-gated), lineage
- `feast_repo/` — offline Postgres source on `feature_values_raw` (`aac_tile_counts_daily`)
- `scripts/bootstrap_events_from_db.py` — `communication_tap` → hashed taps / warehouse
- `tests/` — envelope mapping, features, eval (no live DB/Redis required for unit tests)

## Setup

```bash
# from repository root
python -m venv .venv-mlplatform && source .venv-mlplatform/bin/activate
pip install -r mlplatform/requirements.txt
export PYTHONPATH=.
pytest mlplatform/tests -q
```

## Migrations

Apply `036`–`038` as superuser after `035`. See runbook.
