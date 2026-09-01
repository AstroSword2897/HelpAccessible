# Migration 056 — `idx_behavior_events_child_occurred_id`

`migrations/056_behavior_events_window_index.sql` uses `CREATE INDEX IF NOT EXISTS` for local/CI (`drizzle-kit` / `psql -f` loops that cannot run `CONCURRENTLY` inside a transaction).

**Production:** create the index without blocking writes.

```sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_behavior_events_child_occurred_id
  ON behavior_events (child_id, occurred_at DESC, id DESC);
```

Notes:

- `CONCURRENTLY` cannot run inside a transaction block.
- Verify: `\d behavior_events` or `pg_indexes` where `indexname = 'idx_behavior_events_child_occurred_id'`.
- Safe to re-run; `IF NOT EXISTS` no-ops if the non-concurrent CI index already exists (rename is not required).
- Rollback of 056 is `DROP INDEX CONCURRENTLY IF EXISTS idx_behavior_events_child_occurred_id`. Window loader then sequential-scans; set `BEHAVIOR_WINDOW_LOADER=legacy` first.
