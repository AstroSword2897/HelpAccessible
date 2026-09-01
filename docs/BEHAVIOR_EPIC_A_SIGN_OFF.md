# Epic A — Apply idempotency product / clinical sign-off

Postgres UNIQUE `(child_id, idempotency_key)` is **replay protection**, not a clinical lock. Retention is **90 days** (`APPLY_IDEMPOTENCY_RETENTION_DAYS`); cleanup is leader-elected via `pg_try_advisory_lock`.

## What the client must do

`client/src/hooks/use-behavior-phase3.ts` sends `idempotencyKey: crypto.randomUUID()` on apply. Retries of the **same** mutation reuse the same UUID and receive HTTP **409**.

## Sign-off checklist (human)

- [ ] Caregivers understand a double-click / flaky network retry will not append a second copy of the same recommendation set.
- [ ] Therapists remain **403** on care-plan replace and apply (caregiver-only).
- [ ] Duplicate 409 is acceptable UX (no silent success that hides a failed first write).
- [ ] After 90 days a key may be reused; this is not clinical retention of ABC/care-plan data.
- [ ] Schema rollback of `behavior_apply_idempotency` is **rejected** once production applies exist (see deploy runbook).

**Approver / date:** _______________________
