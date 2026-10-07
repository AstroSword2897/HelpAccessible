# AUX-79: Move assessment tables into `assessment` schema; design item_bank table

Jira: Task · High · In Progress · labels: assessment, database, migration, phase-4.
Repository baseline: `main` @ `9167fcc`.

## Acceptance criteria vs. the repository

| Criterion | Evidence | Status | Action |
|---|---|---|---|
| (description) Move `skill_assessments` and related tables into `assessment` | `migrations/060_assessment_schema_move.sql` (`SET SCHEMA`); Drizzle reads `pgSchema("assessment")`. **Now proven on a pre-060 database:** `test/system/assessment-060-move.system.test.ts` | Satisfied | — |
| (description) Design item_bank: text, domain, b, a, c (or Rasch b) | `migrations/059_assessment_item_bank.sql`; `064` versioning and the Rasch constraint | Satisfied (design) | — |
| (AC) "item_bank schema reviewed" | ADR 009/010 accepted; no review record with reviewer and date | No evidence | A reviewer records the review (name, date) |
| (AC) "migration dual-writes with zero diffs for 3+ consecutive days" | ADR 009 chose a **single cutover** ("no dual-write window") and 060 has shipped | **Contradicted** by an accepted ADR and shipped code | DR-03 |

## What this PR does (tests and docs only; no migration or behaviour change)

- **The real move is now tested.** In CI, `drizzle-kit push` creates `assessment.*` before migrations, so
  060 was always a no-op there. The new system test creates a throwaway database with the pre-060 shape,
  seeds rows, runs 060 and checks:
  - the tables moved and the rows are unchanged;
  - all four foreign keys are kept, with `ON DELETE CASCADE`, across schemas;
  - a child's deletion still cascades;
  - the id sequences moved with their tables;
  - `auxel_assessment` owns the tables, and the app role keeps SELECT, INSERT, UPDATE and DELETE;
  - the `skill_assessments` indexes exist;
  - a re-run changes nothing.

  Mutation evidence: dropping one table's `SET SCHEMA` fails six cases; dropping its grant fails one. It
  runs in the `ci-deep` system-test job.
- **ADR 009 records the foreign-key drift.** Migrated databases have the foreign keys; databases built by
  `drizzle-kit push` don't. Today only the synthetics cleanup deletes children, and it leaves orphaned
  assessment rows on pushed databases.

## Decisions for owners (TO CONFIRM)

- **DR-03 (assessment / architecture):** accept ADR 009's single cutover and replace the dual-write AC.
  - Proposed wording: "Skill tables live in `assessment` (ADR 009 single cutover); a CI test proves 060
    moves existing rows and foreign keys intact; the item_bank schema review is recorded with reviewer
    and date."
  - Reverting 060 is not recommended: there's no evidence of each environment's current data, and `064`
    refuses to run when the tables are in `public`.
- **DR-15 (assessment / data):** align pushed and migrated databases.
  - The change: declare the references in `shared/assessmentSchema.ts`, plus an idempotent migration
    that adds the missing foreign keys.
  - That migration first needs a decision on orphaned rows already present, which is a data-deletion
    choice.

## Definition of done for the ticket

- This PR merged with the system test green in `ci-deep`.
- The item_bank review recorded (reviewer, date).
- DR-03 answered and the Jira AC updated. Nobody may claim "dual-writes for 3 days": the move is done.
