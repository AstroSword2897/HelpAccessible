# AuXel ML platform (offline foundations)

Canonical design for the **`mlplatform`** schema and the optional Python package under [`mlplatform/`](../mlplatform/). This is **not** AuXel product “Phase 3” (care-plan closed loop). It is the offline ML / warehouse foundation that can later support model-backed engines without rewriting the outbox.

RFC: [ADR 001](./adr/001-mlplatform-schema-objects.md). Events bus: [EVENTS.md](./EVENTS.md).

## Architecture

```text
Express + outbox_events (public)
        │
        ▼
OutboxRelay ──XADD──► auxel:events  (field: json only)
        │                    │
        │                    ▼
        │         mlplatform EventConsumer (dev/manual)
        │                    │
        │                    ▼
        │         mlplatform.event_id_registry  (TEXT PK — correctness)
        │         mlplatform.events_raw         (partitioned warehouse)
        │                    │
        │                    ▼
        │         feature_values_raw → Feast offline stub
        │                    │
        │                    ▼
        │         dataset_versions → MLflow + lineage stubs
        │
        └── bootstrap_events_from_db.py (stub): DB history → events_raw
            (Redis is a forward bus, not an event store)
```

## Ingest semantics

### Effectively-once

1. `BEGIN`
2. `INSERT INTO mlplatform.event_id_registry (event_id, event_timestamp) … ON CONFLICT (event_id) DO NOTHING RETURNING …`
3. If a row was inserted: `INSERT INTO mlplatform.events_raw …`
4. Optional best-effort `event_dedup_log` audit bump
5. `COMMIT`
6. Redis `XACK`

Crash after commit before ACK → replay → registry conflict → skip warehouse insert → ACK.  
`event_dedup_log` is **audit only**, not the uniqueness mechanism.

**Why a registry?** Postgres requires partition-key columns in unique constraints on partitioned tables, so `events_raw` cannot use `PRIMARY KEY (event_id)` alone. See ADR 001.

### Consumer group at `$`

```text
XGROUP CREATE auxel:events mlplatform-events-v1 $ MKSTREAM
```

Forward-only: **first deployment does not** load historical Redis entries. Historical ML data requires the DB bootstrap path (stub: `mlplatform/scripts/bootstrap_events_from_db.py`).

### Envelope → row mapping

Source of truth: [`shared/events/schemas.ts`](../shared/events/schemas.ts).

| Auxel envelope | `events_raw` / registry |
|----------------|-------------------------|
| `eventId` | `event_id` TEXT |
| `type` | `event_type` |
| `childId` | `entity_type='child'`, `entity_id=str(childId)` |
| `occurredAt` | `event_timestamp` |
| `payload` | `payload` JSONB |
| Redis message id | `source_offset` TEXT |

Unknown `type`: log warning + ACK (do not throw out of the loop).

## Table catalog

| Table | Role |
|-------|------|
| `event_id_registry` | Effectively-once gate (`event_id` TEXT PK) |
| `events_raw` | Immutable warehouse; RANGE(`event_timestamp`) + monthly + **DEFAULT** partition |
| `event_dedup_log` | Audit / occurrence counts |
| `feature_values_raw` | Point-in-time feature values; partitioned + DEFAULT |
| `feature_metadata`, `feature_versions`, `feature_statistics`, `feature_lineage`, `feature_quality`, `feature_backfills` | Feature ops metadata |
| `mlflow_experiment_features` | Run ↔ feature view linkage |
| `dataset_versions` | Dataset identity: feature versions + event window |

Retention (targets): events ~7 years; feature values ~2 years active then archive; dedup audit ~90 days.

### Partition maintenance

Scaffold ships one monthly partition plus `…_default`. Out-of-range timestamps land in DEFAULT. Follow-up: `pg_partman` or a monthly job to attach new partitions and drain DEFAULT.

## Lineage and datasets

Flow: **Data (`events_raw`) → Features (`feature_values_raw`) → Dataset (`dataset_versions`) → Model (MLflow run)**.

`mlplatform/mlflow/lineage.py` stubs the join; `dataset_versions` stores name, feature version map, event window, and opaque metadata JSON.

## Security and classification

| Column / artifact | Classification |
|-------------------|----------------|
| `event_id`, `event_type` | Internal metadata |
| `entity_id` | Sensitive identifier |
| `payload` | Potentially PII / PHI |
| Feature values | Derived sensitive (behavioral health), even when not raw PII |

Credentials via env / secret manager only. Role `auxel_mlplatform` NOLOGIN; no app grants on `mlplatform`. Prefer TLS to Postgres/Redis. Do not export unlabeled payloads into samples or MLflow artifacts.

## Migration path

1. Schema + registry + `events_raw` (this scaffold).
2. Manual consumer + one feature view stub (Feast offline).
3. Quality checks + metrics stubs.
4. MLflow tracking + dataset versions + lineage stubs.
5. Online store when inference is required (Feast config change).
6. Orchestration (Airflow/Prefect) and horizontal consumers.

## Non-goals

- Not replacing care-plan Phase 3 or in-process adaptive/crisis engines (Phase 6 cutover is separate).
- Not a live prod consumer in CI or default `docker compose`.
- Not moving `public` tables into `mlplatform`.
- Not full Polars ETL, MLflow server deploy, or complete historical backfill SQL (stub + runbook only).

## Package layout

See [`mlplatform/README.md`](../mlplatform/README.md). Apply SQL as superuser after `035`:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/035_service_schemas_and_roles.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/036_mlplatform_events.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/037_mlplatform_feature_values.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/038_mlplatform_metadata.sql
```
