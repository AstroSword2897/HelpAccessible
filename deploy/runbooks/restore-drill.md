# Restore drill

Plan item 3.4. A drill is run, timed and recorded; a runbook alone is not evidence (plan R.6 step 6). Owner role:
on-call; the privacy owner signs off the deletion step.

Run it in staging against a real provider backup at least once before the release candidate and after any change to
backups, migrations or account deletion. CI already runs a logical version on every PR
(`scripts/drill-backup-restore.sh`, `ci-deep` → `backup-restore-drill`).

## Steps

| # | Step | Pass when |
|---|---|---|
| 1 | Note the time and the newest backup (or the PITR target time) | Recorded |
| 2 | **Export the tombstones** from the live database: `npx tsx scripts/account-deletions-export.ts --out deletions-<date>.json` | File written, 0600 |
| 3 | Restore the backup into a **new** database (never over the live one) | Provider reports success |
| 4 | Apply migrations with the release job (`scripts/release-migrate.sh`) | Exit 0, nothing pending |
| 5 | **account-deletions-reapply**: `npx tsx scripts/account-deletions-reapply.ts --in deletions-<date>.json` with production credentials for the object store and voice-service ([account-deletion-restore.md](account-deletion-restore.md)) | Exit 0; `skipped 0` (investigate any skip) |
| 6 | Compare: row counts of critical tables against the source at the backup time; every exported tombstone has no `users` row | Counts match; no tombstoned user present |
| 7 | Start the app on the restored database (not taking traffic) | `/ready` 200; `/health` names the expected commit |
| 8 | Run the synthetic journeys: Talk, ABC → recommendation, crisis SOS (synthetic household), account deletion | All PASS (BLOCKED is not PASS) |
| 9 | Record the result below and in `docs/release/v1-evidence-ledger.md` | Ledger row updated |

The restored database never takes traffic before step 5 passes: until then it holds accounts that were deleted.

## Record

| Date | Environment | Backup / PITR time | Duration (steps 3–8) | Skipped in step 5 | Synthetics | Result | Operator |
|---|---|---|---|---|---|---|---|
| | | | | | | | |

## Measured targets (proposed; owner confirms)

- Recovery point: at most 24 h of data (daily backups) or 5 min with PITR.
- Recovery time: restore plus steps 4–8 under 2 h.

## Not covered

Backups and logs held by the provider outside the database (`docs/V1_DATA_GOVERNANCE.md` §2), and restores from before
migration 078 (no tombstones to export).
