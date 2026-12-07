# Rolling back a release

Plan item 3.4. Applies to every service built from this repository. Owner role: on-call (approval: release manager).

## The rule that makes rollback possible

Migrations are **expand-only**: a rollback runs the previous app on the new schema, and the database is never rolled
back by running `_down` files in production. `scripts/drill-deploy-rollback.sh` (CI `ci-deep`) proves it on every PR:
release N, upgrade to the candidate, roll back to N, with data written by both still served. Migrations run as a
separate release job before the app starts (B3, `scripts/release-migrate.sh`), so a failed migration never leaves a
new app running on a half-migrated database.

## Steps

1. **Decide.** Roll back when a release raises a critical alert that a configuration change cannot fix
   (`deploy/runbooks/alerts.md`), or a synthetic critical journey fails after the deploy.
2. **Flags first.** If the fault is in a feature behind the registry (`release/v1.0.features.json`), turn the flag off
   instead of rolling back: it is faster and keeps the schema story simple.
3. **Redeploy the previous image** (same digest as before; never rebuild it). Do not run any migration.
4. **Verify:** `curl -s https://<host>/health` reports the previous commit; `/ready` is 200; the Talk synthetic and the
   crisis synthetic pass; `TalkServerFailures` and `HighHTTPErrorRate` clear.
5. **Record** the incident: time, release ids, alert, decision, verification output.

## Forward-only migrations

Most migrations only add tables, columns, indexes or grants; the previous app ignores them and nothing needs recovering.
The ones below change, move or remove data or constraints, so they cannot be undone by redeploying. None of them is
undone in production; the table says what to do instead.

| Migration | What it does that cannot be undone | If the release that shipped it must be rolled back |
|---|---|---|
| `004_password_reset_otps_upgrade_to_pg_standards` | Changes column types and checks | Nothing: older apps work with the stricter table. |
| `029_crisis_delivery_retry` | Replaces a check constraint on crisis deliveries | Nothing: the new constraint accepts every older status. |
| `034_tablet_events_client_event_id_unique` | Deletes duplicate tablet events, then makes `client_event_id` unique | Nothing to restore: the deleted rows were duplicates of kept rows. Older apps retry with the same id and get "duplicate" (idempotent). |
| `039_auth_schema_dual_write`, `053_aac_schema_dual_write` | Backfill the `auth` and `aac` schemas and start dual writes | Keep the copies. Turning the dual-write flags off stops new copies; account deletion still deletes from both (S3-4, 077). |
| `058_behavior_retention_policy_object` | Replaces checks; seeds retention rows | Keep. Retention purge stays unauthorised until the gate doc is signed. |
| `060_assessment_schema_move` | Moves assessment tables into the `assessment` schema | An app from before 060 reads them in `public` and fails. **Never roll back across 060**; fix forward. |
| `064_assessment_item_versioning` | Versioned item bank; replaces a status check | Has a down file for development only. In production fix forward. |
| `070_playtime_allowed_list_sentinel_and_required` | Rewrites `'[]'` to `NULL` once (audited in `playtime_settings_070_audit`) | An older app reads `NULL` as "all allowed", which is what `'[]'` meant to it: same behaviour. Playtime is off in V1. |
| `072_voice_usage_events_client_event_id` | Adds a unique device event id | Nothing: older apps do not send it. |
| `074_voice_enrollments` | Moves valid enrollment ids out of the client-editable board into a server-only table and removes them from every board (invalid ids are discarded) | An app from before 074 reads the id from the board and finds none, so the child's personal voice is unavailable; Talk falls back to device speech. Do not copy ids back into boards (that reopens VERIFY-2). Prefer fixing forward. |
| `076_playtime_reset_audit_actor_no_fk` | Drops a foreign key so audit rows outlive their actor | Nothing: older apps never relied on the key. |
| `077_aac_child_rows_delete_grant` | Lets the app role delete a child's `aac` rows | Keep: an older app does not use it, and account deletion of the new release needs it. |
| `078_account_deletions` | Tombstones of deleted accounts | **Never drop**: the restore procedure depends on it ([restore-drill.md](restore-drill.md)). |
| `079_pending_voice_deletions` | Voice embeddings still to delete | **Never drop** while rows exist: they are deletions not yet confirmed by voice-service. |
| `080_rule_effectiveness`, `081_rag` | New tables only | Nothing. Their down files are for development. |

Earlier per-area notes: [behavior-deploy-rollback.md](behavior-deploy-rollback.md) (055–058),
[docs/runbooks/aac-dual-run-rollback.md](../../docs/runbooks/aac-dual-run-rollback.md),
[docs/runbooks/assessment-psychometrics-rollback.md](../../docs/runbooks/assessment-psychometrics-rollback.md),
[docs/runbooks/auth-verify-cutover.md](../../docs/runbooks/auth-verify-cutover.md).

## When the drill fails at "build prev"

Release N defaults to the merge-base of the candidate and `origin/main`, so on a PR it is the `main` commit the PR
branched from. If that commit does not build, the drill stops at `build prev`, before anything is deployed. It names
the cause: release N does not build, the candidate is not at fault, and `main` must be fixed first. Every PR's drill
stays red until the fix is on `main` and the PR is updated with it (a re-run reuses the old merge commit). On
2026-12-06 `main` (`5eef9d0`) lost the `EMPTY_RECOMMENDATION_LINEAGE` export; #296 restored it.

Do not set `PREVIOUS_REF` to some other commit to turn the drill green. Set it only to name the release that is
actually deployed. A release that cannot build was never deployed, and rolling back to it is impossible.

The self-test proves this case: `DRILL_SELFTEST_BREAK_PREV_BUILD=1` adds an import of a missing export to release N's
throwaway worktree, the way `5eef9d0` broke. The drill must then fail at `build prev` with that message, and never
reach step 1.

## Not proven yet

The drill runs on CI hosts, not on a hosting target with traffic switching. Gate G6 stays open for production until a
staging rollback is recorded (plan 3.9).
