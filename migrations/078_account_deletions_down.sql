-- Down migration for 078_account_deletions.sql. Dropping it forgets which accounts were deleted, so a
-- later restore would bring them back: export the table first (scripts/account-deletions-export.ts).

BEGIN;

DROP TABLE IF EXISTS account_deletions;

COMMIT;
