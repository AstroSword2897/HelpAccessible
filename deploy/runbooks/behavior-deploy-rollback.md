# Behavior production deploy / rollback (055–057)

Household beta checklist: [household-beta-behavior.md](./household-beta-behavior.md).

Migrations:

| File | Purpose | App rollback |
|------|---------|--------------|
| `055_behavior_apply_idempotency.sql` | `behavior_apply_idempotency` UNIQUE(child_id, key); `child_profiles.behavior_data_revision` | Keep table. App without claim code loses cross-instance idempotency. **Do not DROP** if applies happened. |
| `056_behavior_events_window_index.sql` | Composite list index | Drop index CONCURRENTLY after flipping loader to `legacy`. See `behavior-migration-056.md`. |
| `057_care_plan_replace_audit.sql` | Replace audit snapshots | Keep table. Older app omits insert; replace still works. |
| `058_behavior_retention_policy_object.sql` | Retention policy object + behavior domains pending review | Keep table shape. Do not authorize purge until gate doc signed. |

## Deploy order

1. Apply 055, 056 (prod: CONCURRENTLY), 057.
2. Ship app with `BEHAVIOR_WINDOW_LOADER=legacy` (default) or `shadow` for household beta soak (see [household-beta-behavior.md](./household-beta-behavior.md)).
3. **Prod must set `REDIS_URL`** — boot fails without it (`assertRedisPolicy`). Behavior writes and reads using `behaviorAbcWriteLimit` / `behaviorReadRateLimit` also fail closed (503) if Redis is unreachable after boot.
4. Hourly `cleanupExpiredApplyIdempotency` (90-day replay keys, advisory lock ns `0xbe11`).

## App rollback

1. Revert the Node release.
2. Set `BEHAVIOR_WINDOW_LOADER=legacy` if the old binary still reads the flag.
3. **Do not** roll back 055 idempotency rows — duplicate apply protection has a gap if the unique table is dropped while clients retry UUIDs.
4. Cache keys include revision + windowDays; old binaries that keyed only `maxOccurredAt` will miss. Safe (soft cache).

## Rate limits

`behaviorAbcWriteLimit` / `behaviorReadRateLimit` use Redis keyed by `userId`. Outage → 503 `rate_limit_unavailable` (no in-process fallback in production).
