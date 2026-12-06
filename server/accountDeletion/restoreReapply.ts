/**
 * S3-4 §2.5: re-applies account deletions after a database restore (docs/backlog/S3-4-deletion-gaps.md,
 * deploy/runbooks/account-deletion-restore.md).
 *
 * A backup taken before a deletion holds the account's rows but not its tombstone. So before a restore
 * the tombstones are exported from the database being replaced, and after it they are merged back and
 * every listed account is deleted again (all stores, through deleteAccount). Run it before the restored
 * database takes traffic.
 *
 * Two guards keep a re-apply from touching an account that is not the deleted one:
 * - the users and child_profiles id sequences are moved past every tombstoned id, so a deleted id is
 *   never handed out again (a restore rolls the sequences back);
 * - an account created after the tombstone's deletion time is never deleted by it.
 *
 * Such a skipped tombstone is "stale": it names an id a newer account now holds. If that newer account is
 * deleted later, deleteAccountData replaces the stale row (its ON CONFLICT updates a row older than the
 * account itself), so the newer deletion is not lost and a later restore re-applies it.
 */
import type { Pool } from "pg";
import type { AccountDeletionRecord, IStorage } from "../storage/types";
import { deleteAccount, type AccountDeletionDeps } from "./deleteAccount";

/** skippedUnknownAge: created_at is empty, so nothing shows whether the account is the deleted one; never deleted. */
export type ReapplyResult = { merged: number; redeleted: number[]; skippedNewer: number[]; skippedUnknownAge: number[] };

export async function exportAccountDeletions(pool: Pool): Promise<AccountDeletionRecord[]> {
  const { rows } = await pool.query<{ account_id: number; child_ids: number[]; deleted_at: Date; reason: AccountDeletionRecord["reason"] }>(
    "SELECT account_id, child_ids, deleted_at, reason FROM account_deletions ORDER BY deleted_at, account_id",
  );
  return rows.map((r) => ({ accountId: r.account_id, childIds: r.child_ids, deletedAt: r.deleted_at, reason: r.reason }));
}

async function mergeTombstones(pool: Pool, records: readonly AccountDeletionRecord[]): Promise<number> {
  if (records.length === 0) return 0;
  const result = await pool.query(
    `INSERT INTO account_deletions (account_id, child_ids, deleted_at, reason)
     SELECT r.account_id, ARRAY(SELECT jsonb_array_elements_text(r.child_ids)::integer), r.deleted_at, r.reason
     FROM jsonb_to_recordset($1::jsonb) AS r(account_id integer, child_ids jsonb, deleted_at timestamptz, reason text)
     ON CONFLICT (account_id) DO NOTHING`,
    [
      JSON.stringify(
        records.map((r) => ({ account_id: r.accountId, child_ids: r.childIds, deleted_at: r.deletedAt.toISOString(), reason: r.reason })),
      ),
    ],
  );
  return result.rowCount ?? 0;
}

/** The only tables whose ids a tombstone names. Fixed SQL per table: no identifier is built from input. */
const MAX_ID_SQL = {
  users: "SELECT COALESCE(MAX(id), 0)::bigint AS max_id FROM users",
  child_profiles: "SELECT COALESCE(MAX(id), 0)::bigint AS max_id FROM child_profiles",
} as const;

/**
 * Moves `table`'s id sequence so the next id is above both the table's highest id and `floor` (the
 * highest tombstoned id). Never moves it backwards: a sequence already ahead is left alone. A sequence that
 * has never been used reports no last value (`pg_sequence_last_value` is NULL) and is treated as 0.
 */
async function advanceSequence(pool: Pool, table: keyof typeof MAX_ID_SQL, floor: number): Promise<void> {
  const { rows: seqRows } = await pool.query<{ seq: string | null }>("SELECT pg_get_serial_sequence($1, 'id') AS seq", [table]);
  const seq = seqRows[0]?.seq;
  if (!seq) throw new Error(`${table}.id has no sequence to advance`);
  const { rows } = await pool.query<{ max_id: string }>(MAX_ID_SQL[table]);
  const target = Math.max(Number(rows[0]?.max_id ?? 0), floor);
  if (target < 1) return;
  await pool.query(
    "SELECT setval($1::regclass, $2::bigint) WHERE COALESCE(pg_sequence_last_value($1::regclass), 0) < $2::bigint",
    [seq, target],
  );
}

export async function reapplyAccountDeletions(
  pool: Pool,
  storage: IStorage,
  exported: readonly AccountDeletionRecord[],
  deps?: AccountDeletionDeps,
): Promise<ReapplyResult> {
  const merged = await mergeTombstones(pool, exported);
  const all = await exportAccountDeletions(pool);

  await advanceSequence(pool, "users", Math.max(0, ...all.map((r) => r.accountId)));
  await advanceSequence(pool, "child_profiles", Math.max(0, ...all.flatMap((r) => r.childIds)));

  const redeleted: number[] = [];
  const skippedNewer: number[] = [];
  const skippedUnknownAge: number[] = [];
  for (const record of all) {
    // users.created_at has no time zone: compare it in Postgres, which reads it in the session zone it was written
    // in. Read into JavaScript, node-postgres takes it as the app's local time, so an app west of the database
    // saw an account hours newer than its own deletion and skipped it.
    // An empty created_at makes the comparison NULL; it must not fall through to the delete.
    const { rows } = await pool.query<{ newer: boolean | null }>(
      "SELECT created_at > $2::timestamptz AS newer FROM users WHERE id = $1",
      [record.accountId, record.deletedAt.toISOString()],
    );
    if (rows.length === 0) continue;
    if (rows[0].newer === null) {
      skippedUnknownAge.push(record.accountId);
      continue;
    }
    if (rows[0].newer) {
      skippedNewer.push(record.accountId);
      continue;
    }
    await deleteAccount(storage, record.accountId, deps);
    redeleted.push(record.accountId);
  }
  return { merged, redeleted, skippedNewer, skippedUnknownAge };
}
