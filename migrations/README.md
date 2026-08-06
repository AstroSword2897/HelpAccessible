# Database migrations

- **First-time setup**: Run `npm run db:push` from the project root to create all tables (uses Drizzle schema). The script loads `.env` automatically (`DATABASE_URL` required).
- **Optional indexes**: After `db:push`, you can run `001_add_indexes.sql` against your database to add indexes for better query performance on sessions, child profiles, and logs.
- **Numbering**: There is no `027_*.sql` (historical gap). Continue from `028` onward. Apply additive SQL files in lexical order after `db:push` when upgrading an existing database.
- **`034_tablet_events_client_event_id_unique.sql`**: Deduplicates `tablet_events.client_event_id` and ensures a **UNIQUE** index (aligns Drizzle `uniqueIndex` with production idempotency).
- **`035_service_schemas_and_roles.sql`**: Reserves empty schemas (`auth`, `aac`, `voice`, `assessment`, `personalization`, `analytics`, `crisis`, `mlplatform`) and matching `auxel_<schema>` **NOLOGIN** roles. **Does not move tables.** Apply as superuser/DB owner. Role creation uses `DO $$ … pg_roles …` (not plain `IF NOT EXISTS` on roles). Safe to re-apply; CI `migration-validate` applies it twice. See [docs/SERVICE_BOUNDARIES.md](../docs/SERVICE_BOUNDARIES.md) and [docs/GOVERNANCE.md](../docs/GOVERNANCE.md) §G4.
- **`036`–`038` (mlplatform scaffold)**: Event warehouse (`event_id_registry`, `events_raw` + DEFAULT partition), `feature_values_raw`, feature/MLflow/`dataset_versions` metadata. RFC: [docs/adr/001-mlplatform-schema-objects.md](../docs/adr/001-mlplatform-schema-objects.md). Design: [docs/ML_PLATFORM.md](../docs/ML_PLATFORM.md). Apply as superuser after `035`. **Does not** grant the app role.
- **`039_auth_schema_dual_write.sql`**: Creates shadow `auth.users` / `sessions` / `therapist_invites` / `therapist_child_links`, grants temporary app DML, advisory-locked backfill + delta. RFC: [docs/adr/002-auth-schema-dual-write.md](../docs/adr/002-auth-schema-dual-write.md). Operator sequence: enable `AUTH_SCHEMA_DUAL_WRITE=true` → apply `039` → `npx tsx scripts/check-auth-dual-write-consistency.ts`. Reads stay on `public`.
- **`040_voice_schema_dual_write.sql`**: Creates shadow voice enrollment, telemetry, and pronunciation tables, grants temporary app DML, and performs an advisory-locked backfill. ADR: [docs/adr/003-voice-schema-dual-write.md](../docs/adr/003-voice-schema-dual-write.md). Enable `VOICE_SCHEMA_DUAL_WRITE=true` only after applying `040`; public reads stay authoritative during the soak.
- **`041_voice_api_service_role.sql`**: Creates the `auxel_voice_service` **LOGIN** role and grants it membership in `auxel_voice`, so it inherits exactly the voice schema's owner privileges and nothing on `public`. Apply after `035` and `040`. Sets no password — operators must `ALTER ROLE auxel_voice_service WITH PASSWORD '...'` out of band before pointing `VOICE_API_DATABASE_URL` at it.

Example with `psql`:
```bash
psql $DATABASE_URL -f migrations/001_add_indexes.sql
psql $DATABASE_URL -f migrations/035_service_schemas_and_roles.sql
psql $DATABASE_URL -f migrations/036_mlplatform_events.sql
psql $DATABASE_URL -f migrations/037_mlplatform_feature_values.sql
psql $DATABASE_URL -f migrations/038_mlplatform_metadata.sql
psql $DATABASE_URL -f migrations/039_auth_schema_dual_write.sql
psql $DATABASE_URL -f migrations/040_voice_schema_dual_write.sql
psql $DATABASE_URL -f migrations/041_voice_api_service_role.sql
```
