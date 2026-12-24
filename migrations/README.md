# Database migrations

## Runner and ledger (use this to deploy)

`scripts/migrate.sh` (`npm run db:migrate`) applies pending up-migrations in lexical order and records each one in `public.schema_migrations` (filename, sha256, applied_at), so a database can answer **which schema version is deployed** (`npm run db:migrate:status`).

- **New database:** `npm run db:push`, then `npm run db:migrate`. Export `DATABASE_URL` first: unlike `db:push`, the runner does not read `.env`.
- **Existing database migrated by hand** (the old `psql -f` loop) — adopt the ledger **without replaying anything**:
  1. Decide the last migration file that database has really applied (e.g. `070_playtime_allowed_list_sentinel_and_required.sql`). Do not guess: a file recorded as applied is never run.
  2. `scripts/migrate.sh --baseline-through 070` records every file up to and including it as applied **without running it**. Use the number only when exactly one file has it; two files share `069`, so there the runner refuses the number and you must pass the full filename of the last one that really ran (`--baseline-through 069_screen_time_override.sql`). Files after it are applied normally.
  3. `npm run db:migrate` then applies only what comes after (here `071`, the app-role grants). Check first with `npm run db:migrate:status`.

  Do not replay old migrations to "catch up": some touch data (e.g. `058` sets retention policies) and replays are for fresh databases, not for ones that have since been changed by people.
- **Concurrent deploys are safe:** the runner holds a Postgres advisory lock for the whole run, taken before it reads the ledger, so a second runner waits and then finds nothing pending.
- **Strict about its inputs:** a missing or empty `MIGRATIONS_DIR`, or an applied ledger entry whose file is gone (deleted or renamed), is an error, never "0 applied".
- **Applied migrations are immutable:** the runner refuses to run if an applied file's checksum changed. Fix forward with a new numbered migration.
- Each file runs through `psql -v ON_ERROR_STOP=1 -f` (some cannot run in a transaction, e.g. 049 `CREATE INDEX CONCURRENTLY`) and is recorded only after it succeeds.
- Every migration must stay **re-runnable**: CI applies the full set twice and fails if the second pass errors or changes the schema.

- **First-time setup**: Run `npm run db:push` from the project root to create all tables (uses Drizzle schema). The script loads `.env` automatically (`DATABASE_URL` required).
- **Optional indexes**: After `db:push`, you can run `001_add_indexes.sql` against your database to add indexes for better query performance on sessions, child profiles, and logs.
- **Numbering**: There is no `027_*.sql` (historical gap). Continue from `028` onward. Apply additive SQL files in lexical order after `db:push` when upgrading an existing database.
- **Unique numbers**: each up-migration takes the next free number; `npm run check:migration-numbers` (run in CI) prints it and fails on reuse, misnamed files, or a `_down` file without its up migration. `069` is used twice for historical reasons (`069_playtime_world_activity_ledger.sql`, `069_screen_time_override.sql`; both additive and idempotent) and is the only allowlisted exception.
- **Down migrations**: from `075` on, every up-migration ships its `NNN_name_down.sql`, which undoes it so that up, down, up leaves the schema unchanged. `npm run check:migration-numbers` fails a new up-migration without one. `001` to `074` are grandfathered: they are applied everywhere, and writing their downs is a separate decision (docs/backlog/F-1-down-migrations-required.md).
- **`034_tablet_events_client_event_id_unique.sql`**: Deduplicates `tablet_events.client_event_id` and ensures a **UNIQUE** index (aligns Drizzle `uniqueIndex` with production idempotency).
- **`035_service_schemas_and_roles.sql`**: Reserves empty schemas (`auth`, `aac`, `voice`, `assessment`, `personalization`, `analytics`, `crisis`, `mlplatform`) and matching `auxel_<schema>` **NOLOGIN** roles. **Does not move tables.** Apply as superuser/DB owner. Role creation uses `DO $$ … pg_roles …` (not plain `IF NOT EXISTS` on roles). Safe to re-apply; CI `migration-validate` applies it twice. See [docs/SERVICE_BOUNDARIES.md](../docs/SERVICE_BOUNDARIES.md) and [docs/GOVERNANCE.md](../docs/GOVERNANCE.md) §G4.
- **`036`–`038` (mlplatform scaffold)**: Event warehouse (`event_id_registry`, `events_raw` + DEFAULT partition), `feature_values_raw`, feature/MLflow/`dataset_versions` metadata. RFC: [docs/adr/001-mlplatform-schema-objects.md](../docs/adr/001-mlplatform-schema-objects.md). Design: [docs/ML_PLATFORM.md](../docs/ML_PLATFORM.md). Apply as superuser after `035`. **Does not** grant the app role.
- **`050_auth_service_verify_reader.sql`**: LOGIN role `auxel_auth_svc` with SELECT-only on `auth.users` / `auth.sessions`. RFC: [docs/adr/003-auth-service-verify-reader.md](../docs/adr/003-auth-service-verify-reader.md). No password in git.

Example with `psql`:
```bash
psql $DATABASE_URL -f migrations/001_add_indexes.sql
psql $DATABASE_URL -f migrations/035_service_schemas_and_roles.sql
psql $DATABASE_URL -f migrations/036_mlplatform_events.sql
psql $DATABASE_URL -f migrations/037_mlplatform_feature_values.sql
psql $DATABASE_URL -f migrations/038_mlplatform_metadata.sql
psql $DATABASE_URL -f migrations/039_auth_schema_dual_write.sql
```
