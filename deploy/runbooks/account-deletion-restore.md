# Restore without bringing deleted accounts back (S3-4)

A backup holds whatever existed when it was taken. Restore one from before an account was deleted, and
that account, its children and all their records come back. They come back without their tombstone row in
`account_deletions`, because the backup predates it. These steps are part of **every** restore (PITR or
logical), and the restored database must not take traffic until step 4 has passed.

Ticket: `docs/backlog/S3-4-deletion-gaps.md` §2.5. Gate: REL-5 in `release/test-gates.json`.

## Steps

1. **Before restoring, export the tombstones from the database being replaced**, while it is still
   readable:

   ```bash
   DATABASE_URL=<current database> npx tsx scripts/account-deletions-export.ts --out deletions-<date>.json
   ```

   The file holds integer ids and timestamps only, is written owner-only (0600), and is never overwritten.
   Keep it with the incident record. If the current database is lost, use the newest export you have, and
   record in the incident that deletions after it may come back.
2. **Restore** the backup into the target database, as the provider documents. Do not start the app on it
   yet.
3. **Apply migrations** to the restored database (release job / `scripts/migrate.sh`), so
   `account_deletions` and `pending_voice_deletions` exist.
4. **Re-apply the deletions**, with the app's normal production environment so every store is reached.
   **The object store, voice service and session store credentials must work**: the re-apply deletes each
   account from every store, and a store it cannot reach is left pending for the sweepers, not skipped.

   ```bash
   DATABASE_URL=<restored database> npx tsx scripts/account-deletions-reapply.ts --in deletions-<date>.json
   ```

   It merges the tombstones back, moves the `users` and `child_profiles` id sequences past every deleted
   id (a restore rolls sequences back, and a reused id would point a tombstone at a new account), and
   deletes every listed account again in all stores. It is safe to run twice. A non-zero exit means it did
   not finish: fix the cause and run it again.
5. **Check** the output line. `skipped N` lists accounts created after their tombstone's deletion time;
   those are never deleted. In a correct restore N is 0, so investigate any skip before going live.
   The "created after" test runs inside Postgres: `users.created_at` has no time zone, and read into the
   app it was taken as the app server's local time, so an app server west of the database (Pacific app,
   UTC database) skipped accounts it should have deleted. The time zone that counts is the reapply
   session's `TimeZone`. It must match the one the app wrote with. Check all three places it can be set:
   - the server default (managed Postgres defaults to UTC);
   - a per-role setting (`ALTER ROLE … SET TimeZone`);
   - a per-connection option in the connection string (`options=-c TimeZone=…`).

   A per-role or per-connection setting overrides the server default. Run the script as the app's own role,
   with no TimeZone option.

   `unknown age N` lists accounts whose `created_at` is empty. Nothing shows whether such an account is the
   deleted one or a newer one holding the same id, so it is never deleted automatically. Investigate each one
   by hand before going live.
6. Start the app. The hourly sweepers delete any object or voice embedding still pending, and the daily
   stream job removes the deleted children's event-stream entries.

## What this does not cover

- Backups and logs held by the provider, outside the database: their retention is the provider's (see
  `docs/V1_DATA_GOVERNANCE.md` §2).
- A restore from before migration 078 exists: there is no tombstone table to export, so deletions made
  before 078 cannot be re-applied.

## Proof

`test/system/account-deletion-restore.system.test.ts` deletes an account, simulates restoring a
pre-deletion backup (rows back, tombstone gone, sequences rolled back), re-applies, and checks that the
account and its rows are gone, that ids are not reused, and that an account created after a tombstone is
never touched, including when the app's time zone is west of the database's. A restore drill in staging against a real backup is still needed for gate REL-5.
