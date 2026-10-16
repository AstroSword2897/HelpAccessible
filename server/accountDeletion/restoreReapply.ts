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
 */
import type { Pool } from "pg";
import type { AccountDeletionRecord, IStorage } from "../storage/types";
import { deleteAccount, type AccountDeletionDeps } from "./deleteAccount";

export type ReapplyResult = { merged: number; redeleted: number[]; skippedNewer: number[] };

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

/** Moves a sequence to at least `floor`, never backwards. */
async function advanceSequence(pool: Pool, table: string, floor: number): Promise<void> {
  await pool.query(
    `SELECT setval(pg_get_serial_sequence($1, 'id'),
                   GREATEST((SELECT last_value FROM ${table}_id_seq), (SELECT COALESCE(MAX(id), 0) FROM ${table}), $2::bigint))`,
    [table, floor],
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
  for (const record of all) {
    const { rows } = await pool.query<{ created_at: Date }>("SELECT created_at FROM users WHERE id = $1", [record.accountId]);
    if (rows.length === 0) continue;
    if (rows[0].created_at.getTime() > record.deletedAt.getTime()) {
      skippedNewer.push(record.accountId);
      continue;
    }
    await deleteAccount(storage, record.accountId, deps);
    redeleted.push(record.accountId);
  }
  return { merged, redeleted, skippedNewer };
}
