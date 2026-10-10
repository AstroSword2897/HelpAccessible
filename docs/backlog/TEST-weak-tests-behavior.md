# TEST-5 (behaviour routes and leftovers): apply-recommendations counts, and two removals for owners

Part of the 2026-10-08 test upgrade (plan Step 2a). No Jira key; TO CONFIRM with the backlog owner.
Repository baseline: `origin/main` @ `92dfcad`.

## 1. Intended behaviour

| Test | Today | After |
|---|---|---|
| `registerBehaviorRoutes.test.ts` "applies recommendations and returns inserted items" | `carePlanItemCount >= 0`, which is always true; `inserted` is never checked | At least one item is inserted, and `inserted.length`, `carePlanItemCount` and the stored care-plan rows are all equal (6 for this fixture today; not pinned, because it depends on pattern thresholds) |

## 2. Governance: not changed, decisions for the test owner (TO CONFIRM)

- **`server/storage/db/authDualWrite.integration.test.ts:144-145`:**
  - `if (!hasDb) expect(true)…; else expect(hasDb).toBe(true)` can't fail;
  - the suite's `describe.skipIf` already reports the skip.
  - Removing it deletes a test, so per the no-deletion rule it waits for your approval.
- **`test/stress/communication-board.*.test.ts`:**
  - `expect(true).toBe(true)` placeholders;
  - no workflow runs `test:stress`, so these never run in CI anyway.
  - Two options: give them real invariants (as `stress.test.ts:53-65` does) and add a scheduled
    workflow, or remove them. Either is the owner's call.

## 3. Responsibilities

Test file only: `server/routes/registerBehaviorRoutes.test.ts`.

## 4. Evidence

- **Real code:** all 25 tests in `registerBehaviorRoutes.test.ts` pass.
- **Mutation:** if the apply service reports `inserted: []` while still storing the items
  (`behaviorAuditService.ts:54`), the strengthened test fails. The old `>= 0` check passed it.

## Review round (2026-10-10, PR #198)

**Finding (valid):** the strengthened apply-recommendations test compared counts only. A route
that repeated one item, or returned the wrong ids with the right length, still passed.

**Intended behaviour of the test:** the response's `inserted` list is exactly the care-plan items
that were stored. It checks the same ids with the same intervention ids, order-independent, plus
the existing count checks.

**Evidence:**
- Real code: the test passes.
- Mutation: the route returns its first inserted item repeated
  (`inserted.map((_r, _i, all) => all[0]!)`), so the count is unchanged but ids are repeated.
  The new assertion fails; the old length-only assertions passed it.
