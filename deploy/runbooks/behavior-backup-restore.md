# Behavior tables — backup restore checklist

After PITR or logical restore, verify behavior module integrity before serving traffic.

## Tables

- `behavior_events`
- `care_plan_items`
- `outcome_snapshots`
- `intervention_completions`
- `behavior_apply_idempotency`
- `care_plan_replace_audit`
- `crisis_events` / `crisis_signal_snapshots` (safety audit — do not purge)

## Post-restore SQL

```sql
SELECT 'behavior_events' AS tbl, COUNT(*)::bigint FROM behavior_events
UNION ALL SELECT 'care_plan_items', COUNT(*) FROM care_plan_items
UNION ALL SELECT 'outcome_snapshots', COUNT(*) FROM outcome_snapshots
UNION ALL SELECT 'intervention_completions', COUNT(*) FROM intervention_completions
UNION ALL SELECT 'behavior_apply_idempotency', COUNT(*) FROM behavior_apply_idempotency
UNION ALL SELECT 'care_plan_replace_audit', COUNT(*) FROM care_plan_replace_audit;
```

Compare counts to pre-incident baseline (weekly table-size check in `docs/DATA_RETENTION.md`).

## Functional smoke

1. `GET /api/behavior/recommendations?childId=` for a known child — 200, non-empty or empty patterns.
2. `GET /api/behavior/export?childId=` — caregiver auth, bundle shape.
3. Duplicate apply idempotency: second `POST /api/care-plan/apply-recommendations` with same key → 409.

## Redis

Pipeline cache is soft; safe to `FLUSHDB` on behavior cache keys only if revision keys are inconsistent after restore.

## Retention

Do **not** run `retention-purge-worker.ts --execute` until `docs/BEHAVIOR_DATA_RETENTION_GATE.md` is signed.
