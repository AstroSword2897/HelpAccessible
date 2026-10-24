# Behavior tables — backup restore checklist

After PITR or logical restore, verify behavior module integrity before serving traffic.

**First, every restore re-applies account deletions** (S3-4): export the tombstones before restoring and
re-apply them after, before the app starts. See [account-deletion-restore.md](./account-deletion-restore.md).

## Automated restore drill

`scripts/drill-backup-restore.sh` (CI: `ci-deep` → `backup-restore-drill`, every PR and nightly) proves a logical backup brings the system back: it seeds a fresh, fully migrated database through the synthetic-user pool and the real API (provision, lease a `power_user`, log in, ingest a tablet event for its child, release), takes a `pg_dump -Fc` backup, **drops the source database**, restores into a new one, checks the schema and row-count + content-hash fingerprints of the critical tables (`users`, `child_profiles`, `tablet_events`, `session_logs`, `parental_controls`, `behavior_events`, `crisis_events`, `synthetic_accounts`, `aac.tablet_events` (the AAC dual-write shadow, written with `AAC_SCHEMA_DUAL_WRITE` on), `auth.users`, `assessment.item_bank`), then starts the app on the restore: the same synthetic user logs in and sees the child and the tablet event, and the pool still leases. `scripts/drill-backup-restore.test.sh` also runs it with a deliberately corrupted restore, which must fail, as must one that loses only the AAC shadow row.

Run locally: `ADMIN_DATABASE_URL=postgres://localhost:5432/postgres REDIS_URL=redis://127.0.0.1:6379 bash scripts/drill-backup-restore.test.sh`. Never point it at production.

What it does **not** prove: that production backups exist or are scheduled, PITR, encryption or retention of backups, or a production RPO/RTO. Those need the hosting provider's backup configuration and a restore exercised in staging (gate G4 stays open for production until then).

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
