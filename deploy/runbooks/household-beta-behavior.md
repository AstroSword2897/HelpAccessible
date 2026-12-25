# Household beta — behavior module deploy checklist

Closed household beta with real families on ABC, recommendations, care-plan apply, and crisis coupling. Not authorized for school/FERPA or clinic/HIPAA deploy.

Related: [behavior-deploy-rollback.md](./behavior-deploy-rollback.md), [behavior-window-loader.md](../../docs/runbooks/behavior-window-loader.md), [BEHAVIOR_DATA_RETENTION_GATE.md](../../docs/BEHAVIOR_DATA_RETENTION_GATE.md).

## Flow

```mermaid
flowchart TD
  pre[Apply migrations 055-058]
  env[Set DATABASE_URL + REDIS_URL + production env]
  boot[Boot: assertStoragePolicy + assertRedisPolicy]
  ship[Ship with BEHAVIOR_WINDOW_LOADER=shadow]
  shadow[7d shadow soak: shadow diff metrics]
  active[Flip to active after B1 + shadow gates]
  verify[Post-deploy verification]
  pre --> env --> boot --> ship --> shadow --> active --> verify
```

## 1. Migrations (Postgres required)

| Migration | Notes |
|-----------|--------|
| `055_behavior_apply_idempotency.sql` | Apply idempotency + `behavior_data_revision` |
| `056_behavior_events_window_index.sql` | **Prod:** `CREATE INDEX CONCURRENTLY` — see [behavior-migration-056.md](./behavior-migration-056.md) |
| `057_care_plan_replace_audit.sql` | Replace audit snapshots |
| `058_behavior_retention_policy_object.sql` | Policy object; behavior domains `pending_review` — **do not authorize purge** until gate doc signed |

## 2. Required environment

| Variable | Required | Notes |
|----------|----------|--------|
| `DATABASE_URL` | **Yes** | Boot fails in production without Postgres (`assertStoragePolicy`) |
| `REDIS_URL` | **Yes** | Boot fails in production without Redis (`assertRedisPolicy`); behavior rate limits also 503 if Redis down after boot |
| `NODE_ENV` | `production` | Or `AUXEL_ENV=production` |
| `BEHAVIOR_WINDOW_LOADER` | `shadow` → `active` | See loader rollout below; default `legacy` is last-200 only for recommendations |

Suggestions a BCBA hasn't signed yet are shown, labelled "Not yet checked by a behavior specialist" (owner decision
2026-12-24). Optional: `BLM_REQUIRE_SIGNOFF=1` makes production refuse unsigned pairs again (only the exact value `1`;
logs `blm_signoff_required`). See [SIGN-1](../../docs/backlog/SIGN-1-signed-pairs.md).

Optional: `BEHAVIOR_PIPELINE_MAX_EVENTS` (default 8000, clamped 500–15000). Profile staging volumes before raising — see [BEHAVIOR_B1_PERF_BUDGET.md](../../docs/BEHAVIOR_B1_PERF_BUDGET.md).

## 3. Loader rollout (caregiver recommendations)

Crisis pattern input is **already windowed** and independent of this flag. This flag controls recommendation/journey behavior-event reads only.

1. **Initial ship:** `BEHAVIOR_WINDOW_LOADER=shadow` (serves legacy 200 to users; compares windowed path in background).
2. **Shadow soak (≥ 7 days):** Watch `behavior.loader.shadow.pattern_diff_count` and `recommendation_diff_count`. Non-zero diffs are expected for heavy children (time-window vs last-N); document explanations before flip.
3. **B1 gate:** Run `scripts/profile-behavior-event-counts.sql` on staging; load-test with `scripts/load-test-behavior-recommendations.ts`; record p95 in B1 budget doc.
4. **Flip:** `BEHAVIOR_WINDOW_LOADER=active` after shadow + B1 gates pass.
5. **Rollback:** Set `BEHAVIOR_WINDOW_LOADER=legacy` — no schema rollback needed.

## 4. Post-deploy verification

- [ ] Process starts (no `DATABASE_URL` / `REDIS_URL` boot errors)
- [ ] `GET /ready` → `postgres: ok`, `redis: ok`
- [ ] `GET /health` → 200
- [ ] Cross-child IDOR: `GET /api/behavior-events?childId=<other>` → 403 (or run `registerBehaviorRoutes.test.ts`)
- [ ] `DATABASE_URL=... npx tsx scripts/retention-dry-run.ts` → behavior domains `pending_review`, `wouldDelete: false`
- [ ] Shadow metrics visible in Grafana (`auxel-behavior` dashboard)
- [ ] `bash scripts/drill-behavior-alerts.sh` (staging) — alerts fire as documented

## 5. Human gates (not code)

- [ ] [BEHAVIOR_DATA_RETENTION_GATE.md](../../docs/BEHAVIOR_DATA_RETENTION_GATE.md) — clinical + legal reviewer (person + date) before any purge authorization
- [ ] [BEHAVIOR_EPIC_A_SIGN_OFF.md](../../docs/BEHAVIOR_EPIC_A_SIGN_OFF.md) — apply idempotency UX sign-off
- [ ] Backup restore drill — see [behavior-backup-restore.md](./behavior-backup-restore.md)

## 6. Rollback

See [behavior-deploy-rollback.md](./behavior-deploy-rollback.md). Do not drop migration 055 idempotency table if production applies exist.
