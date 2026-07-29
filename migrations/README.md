# Database migrations

- **First-time setup**: Run `npm run db:push` from the project root to create all tables (uses Drizzle schema). The script loads `.env` automatically (`DATABASE_URL` required).
- **Optional indexes**: After `db:push`, you can run `001_add_indexes.sql` against your database to add indexes for better query performance on sessions, child profiles, and logs.
- **Numbering**: There is no `027_*.sql` (historical gap). Continue from `028` onward. Apply additive SQL files in lexical order after `db:push` when upgrading an existing database.
- **`034_tablet_events_client_event_id_unique.sql`**: Deduplicates `tablet_events.client_event_id` and ensures a **UNIQUE** index (aligns Drizzle `uniqueIndex` with production idempotency).
- **`035_service_schemas_and_roles.sql`**: Reserves empty schemas (`auth`, `aac`, `voice`, `assessment`, `personalization`, `analytics`, `crisis`, `mlplatform`) and matching `auxel_<schema>` **NOLOGIN** roles. **Does not move tables.** Apply as superuser/DB owner. Role creation uses `DO $$ … pg_roles …` (not plain `IF NOT EXISTS` on roles). Safe to re-apply; CI `migration-validate` applies it twice. See [docs/SERVICE_BOUNDARIES.md](../docs/SERVICE_BOUNDARIES.md) and [docs/GOVERNANCE.md](../docs/GOVERNANCE.md) §G4.

Example with `psql`:
```bash
psql $DATABASE_URL -f migrations/001_add_indexes.sql
psql $DATABASE_URL -f migrations/035_service_schemas_and_roles.sql
```
