# Database migrations

- **First-time setup**: Run `npm run db:push` from the project root to create all tables (uses Drizzle schema). The script loads `.env` automatically (`DATABASE_URL` required).
- **Optional indexes**: After `db:push`, you can run `001_add_indexes.sql` against your database to add indexes for better query performance on sessions, child profiles, and logs.

Example with `psql`:
```bash
psql $DATABASE_URL -f migrations/001_add_indexes.sql
```
