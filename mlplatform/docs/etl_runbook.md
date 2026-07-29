# ETL runbook (scaffold)

Canonical: [docs/ML_PLATFORM.md](../../docs/ML_PLATFORM.md).

## Apply migrations (superuser)

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/035_service_schemas_and_roles.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/036_mlplatform_events.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/037_mlplatform_feature_values.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/038_mlplatform_metadata.sql
```

## Manual consumer (dev only)

```bash
cd <repo-root>
python -m venv .venv-mlplatform && source .venv-mlplatform/bin/activate
pip install -r mlplatform/requirements.txt
cp mlplatform/.env.example mlplatform/.env   # fill secrets via env, not git
export PYTHONPATH=.
python -m mlplatform.etl.event_consumer
```

Group `mlplatform-events-v1` is created at `$` — no Redis history. For history:

```bash
PYTHONPATH=. python mlplatform/scripts/bootstrap_events_from_db.py --dry-run
```

## Partition note

Out-of-range `event_timestamp` values land in `events_raw_default`. Attach new monthly partitions before relying on DEFAULT long-term.
