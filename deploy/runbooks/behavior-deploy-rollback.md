# Behavior production deploy / rollback (055–057)

## Automated deploy/rollback drill (every PR and nightly)

`scripts/drill-deploy-rollback.sh` (CI: `ci-deep` → `deploy-rollback-drill`) deploys release N (merge-base with `main`), upgrades to the candidate, and rolls back to N. Each release is a real production build of its own commit (`npm run build` stamps the commit into the bundle; `GET /health` returns `{ status, release }`), run as `node dist/index.cjs` under the production boot policies. At every start the drill checks the release `/health` reports, then a synthetic `power_user` from the pool logs in and writes or reads tablet events: data written by N survives the upgrade, and after the rollback N serves what N+1 wrote and keeps writing. Each release installs its own locked dependencies (`npm ci`) in its own worktree. Initial setup of an empty database may use a schema push; the **upgrade never does**: it uses the release's ledger runner (`scripts/migrate.sh`), first adopting the old release's database with `--baseline-through <its last migration>` when no ledger exists yet (no replay), exactly as an operator would. A release that never answers `/ready` within `DRILL_READY_TIMEOUT_SEC` (default 120) fails the drill; `drill-deploy-rollback.test.sh` checks that with a 1-second timeout.

- **Rule it enforces:** migrations must be **expand-only** — a rollback runs the old app on the new schema. `scripts/drill-deploy-rollback.test.sh` ships a contract migration on purpose and requires the rollback to fail.
- **Verify a live deploy or rollback:** `curl -s https://<host>/health` must report the commit you meant to run. Docker builds exclude `.git`, so pass the commit in: `AUXEL_BUILD_SHA=$(git rev-parse HEAD) docker compose --profile app build app` (or `--build-arg AUXEL_BUILD_SHA=…`); without it `/health` reports `"unknown"`.
- **Not proven:** a real hosting target, traffic switching, or a staging run (gate G6 stays open for production until a target environment exists).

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
