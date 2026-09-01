# Retention purge — live execution

**Prerequisite:** signed gate in [`docs/PHASE3_LEGAL_SIGNOFF_TEMPLATE.md`](../../docs/PHASE3_LEGAL_SIGNOFF_TEMPLATE.md) and [`docs/BEHAVIOR_DATA_RETENTION_GATE.md`](../../docs/BEHAVIOR_DATA_RETENTION_GATE.md).

## Schedule

Use [`scripts/schedule-retention-purge.sh`](../../scripts/schedule-retention-purge.sh) as a CronJob template (weekly, off-peak).

## Verification

1. `npx tsx scripts/retention-dry-run.ts` — store JSON artifact
2. `npx tsx scripts/retention-purge-worker.ts --execute`
3. `npx tsx scripts/retention-dry-run.ts` — confirm eligible rows decreased
4. Alert on `behavior.retention.domain_blocked_total`

## Rollback

Point-in-time restore per [`behavior-backup-restore.md`](behavior-backup-restore.md).
