# F-1: new migrations must ship a down migration

Audit: `docs/architecture/V1_PRELIMINARY_AUDIT.md` F-1 (and F-2, which turned out to be already guarded).

## What is wrong

- 69 of the 88 up migrations have no `_down.sql`. Each one from `075` on has one, but no rule or check requires
  it, so the next migration can ship without one.
- The V1 CI/CD scenario (plan AVAS-6) requires "the down migration works" for each schema change. A missing down
  means the only rollback is restoring a backup.
- F-2 (two files numbered `069`) is already covered by `scripts/ci-migration-numbers.sh`. It forbids reuse,
  allows only the historical pair by exact file name, and runs in `ci.yml`. The audit row is corrected; no code
  change is needed for F-2.

## Intended behaviour

- `scripts/ci-migration-numbers.sh` (the existing gate, `npm run check:migration-numbers`, run in CI) also fails
  when an up migration numbered **`075` or higher** has no matching `NNN_name_down.sql`.
- **`001` to `074` are grandfathered.** They are applied on every deployed database. Writing downs for them is a
  separate decision: a down for an old migration is code that has never run against real data. This change only
  stops the gap growing.
- The cut-off is one named constant in the script, `DOWN_REQUIRED_FROM`. It can be lowered when downs are
  backfilled, and never raised.
- `migrations/README.md` states the rule.

## Not in this change

- **Running the downs in CI.** `ci.yml` exercises one down (`064`). A round-trip job (up, down, up, schema
  unchanged) for every down from `075` on is the next step (SP-11c). This change records a local round-trip run of
  `075` to `088` as evidence, but adds no job.
- No migration file is added, changed or removed. Applied migrations are immutable (`migrations/README.md`).

## Tests (in `scripts/ci-migration-numbers.test.sh`, each fails before the change)

- An up migration `075_x.sql` with no `_down` fails the gate.
- The same file with `075_x_down.sql` passes.
- An up migration `074_x.sql` with no `_down` still passes (grandfathered).
- A number above the cut-off (`120_x.sql`) with no `_down` fails, so the check is not tied to one number.
- The real tree passes.

## Mutation check

- Gate made to skip the down-required loop: the `075` and `120` cases go red.
- Comparison changed from `>=` to `>`: the `075` case goes red (the boundary is tested).

## Evidence: round trip of 075 to 088 (L1, 2026-12-21)

On a throwaway Postgres 17 (port 55432, its own database, never the app `.env`):
1. `drizzle-kit push`, then `scripts/migrate.sh` (all 88 up migrations).
2. All 14 downs, `088` back to `075`: each ran with `ON_ERROR_STOP=1`.
3. All 14 ups, `075` to `088`: each ran.
4. Steps 2 and 3 again. The `pg_dump -s` schema after the second round trip is byte-identical to the first.

The first round trip does not return to the push-built schema. The ups re-create the tables with the constraints
the SQL migrations define, which the Drizzle schema lacks. That is a separate finding (audit F-24), not a fault in
the downs.
