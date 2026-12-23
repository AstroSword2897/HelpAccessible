# F-7: a lost crisis insert race must not skip the child's other triggers

Status: in progress on `fix/crisis-trigger-race`. Source: `docs/architecture/V1_PRELIMINARY_AUDIT.md` (F-7).

## What is wrong

`persistNewCrisisTriggers` (`server/crisisEngine.ts`) checks for an open event, then inserts one, for each fired
trigger in turn.

When two evaluations for one child run at the same time, both can pass the check. That happens with two web
processes, or with a tap-time evaluation and the sweep together. The unique index `idx_ce_one_open_per_trigger`
(`migrations/018_crisis_events.sql:21-23`, `status IN ('open','acknowledged')`) makes the second insert fail, so no
duplicate event or alert is created. That part is correct.

The failure, though, is thrown out of the loop:
- every trigger after the duplicate goes unrecorded until the next evaluation, up to 6 hours for the sweep;
- a tap-time evaluation reports an error for a state that is in fact handled.

The memory store doesn't enforce the index at all. So the default test lane can't show this, and it would create
duplicate open events in a concurrent memory run (audit F-23).

## Intended behaviour

1. **A duplicate open event is skipped, not thrown.** The insert raises Postgres `unique_violation` (`23505`, read
   through `pgErrorCode`, which follows drizzle's `cause` chain). For that trigger:
   - it counts as already open;
   - it is not counted as fired;
   - no alert hook runs for it.

   The loop goes on to the next trigger.
2. **Any other insert error still throws**, unchanged. A real failure is never hidden.
3. **The memory store enforces the same rule as the index.** Inserting an event while one with status `open` or
   `acknowledged` exists for the same child and trigger throws an error with code `23505`. `escalated` and
   `resolved` events don't block it, matching the index's `WHERE` clause.

## Governance

- `server/crisisEngine.ts` is behind the BLM wall (`scripts/ci-playtime-blm-untouched.sh`). This change needs an
  owner-approved exception at the current rule set (`blm-ruleset-9`). The entry is added with `approvedBy` empty;
  only the owner fills it.
- No trigger, threshold, severity or alert-copy change. Which triggers fire is unchanged. Only how a duplicate
  insert is handled changes.

## Tests (each fails before the change)

- **Unit (`server/crisisEngine.duplicateInsert.test.ts`):**
  - the first trigger's insert raises `23505` and the second succeeds: no throw, `fired = 1`, the hook runs once,
    for the second;
  - a non-`23505` error still throws.
- **Memory parity:**
  - a second open or acknowledged event for the same child and trigger throws `23505`;
  - an escalated or resolved one doesn't block.
- **Postgres system:** two evaluations at once for one child and trigger both resolve, giving exactly one open event
  and one fired count.
- **Mutation:** catching every error, or catching none, must turn a test red.
