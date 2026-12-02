# Every timestamp carries its time zone (migration 089)

Status: proposed with the V1 readiness audit fixes (2026-12-02). Follows #292 (restore re-deletion).

## 1. The defect

Eleven columns are `timestamp without time zone` (twelve counting the assessment column below): `users`, `sessions`,
`password_reset_tokens`, `session_logs`, `care_plan_items` (created, updated, review date) and the auth service's
shadow `auth.users` and `auth.sessions`. What such a value means depends on who wrote it:

| Writer | Stores |
|---|---|
| Drizzle (`timestamp(...)`, mode `date`) | the UTC wall clock |
| raw `pg` with a JS `Date` | the Node process's local wall clock (the offset is dropped) |
| `DEFAULT now()` | the database session's wall clock |

and what a reader gets back depends on the reader (Drizzle reads it as UTC, raw `pg` as local time, SQL against
`now()` in the session zone). It is correct only while the database, its sessions and the app all run in UTC. #292 fixed
the one place where this let a restored, deleted account come back; `sessions.expires_at`, the synthetic-account age
check and every `created_at` comparison carry the same risk.

`assessment.skill_assessments.completed_at` is already `timestamptz` in the database, but the Drizzle schema declared
it zone-less; the schema now matches.

## 2. Intended behaviour

- Migration `089_timestamps_with_time_zone.sql` converts each listed column to `timestamptz`, reading the stored value
  as **UTC**. That is what production stored: Drizzle writes UTC, and the app and database run in UTC (managed Postgres
  defaults to UTC). It converts a column only while it is still zone-less, so re-running it (or running it after
  `db:push` created the column) changes nothing.
- The Drizzle schema declares the columns `withTimezone: true` (`shared/identityTableColumns.ts`, `shared/schema.ts`,
  `shared/assessmentSchema.ts`). Public and auth copies come from the same column factories, so the auth drift check
  still passes.
- A system test fails if any table in `public`, `auth` or `assessment` has a zone-less timestamp column, so a new
  one cannot slip in.
- Down migration: back to zone-less, written as UTC.

## 3. Governance and risk

- **A database that did not run in UTC** (for example a laptop on Postgres.app in Pacific time) had its `DEFAULT now()`
  values stored in local time; after the migration they read as UTC, hours off. Only development data is affected.
  Before running 089 on any database whose `TimeZone` is not UTC, check `SHOW TimeZone;`.
- `ALTER COLUMN … TYPE` rewrites each table and holds an exclusive lock while it does. The tables are small today;
  run it in the release's migration step, before traffic.
- The auth service shares the column factories, so it reads the new type with no code change.

## 4. Tests

- Catalog guard: no zone-less timestamp columns in `public`, `auth` or `assessment`.
- Migration: a value written as `2026-01-01 12:00` reads back as `2026-01-01T12:00:00Z`; re-running the migration
  changes nothing.
- The restore and session system tests keep passing.
