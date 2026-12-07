/**
 * S3-4 §2.5: a restore must not bring a deleted account back.
 *
 * Simulates restoring a backup taken before a deletion: the account's rows come back, its tombstone row
 * does not (the backup predates it), and the id sequences go back to the backup's values. Re-applying
 * the exported tombstones deletes the account again and moves the sequences past every deleted id, so a
 * new account can never take a deleted one's id. An account created after a tombstone's deletion time
 * is never deleted by it.
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { pool } from "../../server/db";
import { DatabaseStorage } from "../../server/storage";
import { deleteAccount, type AccountDeletionDeps } from "../../server/accountDeletion/deleteAccount";
import { exportAccountDeletions, reapplyAccountDeletions } from "../../server/accountDeletion/restoreReapply";

const describeSystem = process.env.DATABASE_URL ? describe : describe.skip;

const deps: AccountDeletionDeps = {
  aacViaService: () => false,
  revokeSessions: async () => undefined,
  voiceSampleKeys: () => [],
  forgetVoiceSample: () => undefined,
  deleteObject: async () => undefined,
  voiceEmbeddingItems: async () => [],
  deleteVoiceEmbeddings: async () => undefined,
};

type Row = Record<string, unknown>;

async function rowsOf(table: string, column: string, id: number): Promise<Row[]> {
  return (await pool!.query(`SELECT * FROM ${table} WHERE ${column} = $1`, [id])).rows;
}

async function insertRows(table: string, rows: Row[]): Promise<void> {
  for (const row of rows) {
    const cols = Object.keys(row);
    await pool!.query(
      `INSERT INTO ${table} (${cols.map((c) => `"${c}"`).join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})`,
      cols.map((c) => row[c]),
    );
  }
}

const count = async (sql: string, params: unknown[]) => Number((await pool!.query(`SELECT count(*)::int AS n FROM ${sql}`, params)).rows[0].n);
const lastValue = async (seq: string) => Number((await pool!.query(`SELECT last_value FROM ${seq}`)).rows[0].last_value);

describeSystem("a restore does not resurrect a deleted account (S3-4)", () => {
  it("re-applying the exported tombstones deletes the restored account again and its ids are never reused", async () => {
    const storage = new DatabaseStorage();
    const user = await storage.createUser({ email: `restore-${randomUUID()}@example.com`, passwordHash: "h", name: "R", role: "caregiver" });
    const child = await storage.createChildProfile({ userId: user.id, name: "kid", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    await storage.createSessionLog({ childId: child.id, eventType: "communication", details: "hello" } as never);

    // The backup: taken before the deletion.
    const backup = {
      users: await rowsOf("users", "id", user.id),
      children: await rowsOf("child_profiles", "id", child.id),
      logs: await rowsOf("session_logs", "child_id", child.id),
    };

    await deleteAccount(storage, user.id, deps);
    const exported = await exportAccountDeletions(pool!);
    expect(exported.map((r) => r.accountId)).toContain(user.id);

    // The restore: rows back, tombstone gone, sequences back to the backup's values.
    await pool!.query("DELETE FROM account_deletions WHERE account_id = $1", [user.id]);
    await insertRows("users", backup.users);
    await insertRows("child_profiles", backup.children);
    await insertRows("session_logs", backup.logs);
    // Next id = the deleted one (is_called false). setval(seq, id - 1) fails on a fresh database, where id - 1 is 0.
    await pool!.query("SELECT setval('users_id_seq', $1, false)", [user.id]);
    await pool!.query("SELECT setval('child_profiles_id_seq', $1, false)", [child.id]);
    expect(await storage.getUserById(user.id)).toBeDefined();

    const result = await reapplyAccountDeletions(pool!, storage, exported, deps);

    expect(result.redeleted).toContain(user.id);
    expect(await storage.getUserById(user.id)).toBeUndefined();
    expect(await count("child_profiles WHERE id = $1", [child.id])).toBe(0);
    expect(await count("session_logs WHERE child_id = $1", [child.id])).toBe(0);
    expect(await count("account_deletions WHERE account_id = $1", [user.id])).toBe(1);
    expect(await lastValue("users_id_seq")).toBeGreaterThanOrEqual(user.id);
    expect(await lastValue("child_profiles_id_seq")).toBeGreaterThanOrEqual(child.id);

    const next = await storage.createUser({ email: `after-${randomUUID()}@example.com`, passwordHash: "h", name: "N", role: "caregiver" });
    expect(next.id).toBeGreaterThan(user.id);
  });

  it("re-deletes an account created just before its deletion even when the app's time zone is west of the database's", async () => {
    // users.created_at has no time zone. node-postgres reads such a value as the app's local time, so with the
    // app at UTC-12 and the database session at UTC (CI) or Pacific (a laptop), the account looked hours newer
    // than its own deletion and the restore skipped it: the deleted account came back.
    const storage = new DatabaseStorage();
    const restored = await storage.createUser({ email: `tz-${randomUUID()}@example.com`, passwordHash: "h", name: "Restored", role: "caregiver" });
    const tombstone = { accountId: restored.id, childIds: [], deletedAt: new Date(Date.now() + 60_000), reason: "user_request" as const };
    const savedTz = process.env.TZ;
    process.env.TZ = "Etc/GMT+12";
    try {
      const result = await reapplyAccountDeletions(pool!, storage, [tombstone], deps);
      expect(result.skippedNewer).not.toContain(restored.id);
      expect(result.redeleted).toContain(restored.id);
    } finally {
      if (savedTz === undefined) delete process.env.TZ;
      else process.env.TZ = savedTz;
    }
    expect(await storage.getUserById(restored.id)).toBeUndefined();
  });

  it("never deletes an account created after its tombstone even when the app's time zone is east of the database's", async () => {
    // The old JavaScript comparison read created_at as app-local time: at UTC+12 an account looked 12 hours older
    // than it is, so a tombstone written shortly before the account's creation deleted the newer, innocent account.
    const storage = new DatabaseStorage();
    const innocent = await storage.createUser({ email: `tz-east-${randomUUID()}@example.com`, passwordHash: "h", name: "New", role: "caregiver" });
    const stale = { accountId: innocent.id, childIds: [], deletedAt: new Date(Date.now() - 60_000), reason: "user_request" as const };
    const savedTz = process.env.TZ;
    process.env.TZ = "Etc/GMT-12";
    try {
      const result = await reapplyAccountDeletions(pool!, storage, [stale], deps);
      expect(result.skippedNewer).toContain(innocent.id);
      expect(result.redeleted).not.toContain(innocent.id);
    } finally {
      if (savedTz === undefined) delete process.env.TZ;
      else process.env.TZ = savedTz;
    }
    expect(await storage.getUserById(innocent.id)).toBeDefined();
  });

  it("never deletes an account whose created_at is empty: it is reported for review instead", async () => {
    const storage = new DatabaseStorage();
    const unknown = await storage.createUser({ email: `null-${randomUUID()}@example.com`, passwordHash: "h", name: "Unknown", role: "caregiver" });
    await pool!.query("UPDATE users SET created_at = NULL WHERE id = $1", [unknown.id]);
    const tombstone = { accountId: unknown.id, childIds: [], deletedAt: new Date(), reason: "user_request" as const };

    const result = await reapplyAccountDeletions(pool!, storage, [tombstone], deps);

    expect(result.skippedUnknownAge).toContain(unknown.id);
    expect(result.redeleted).not.toContain(unknown.id);
    expect(result.skippedNewer).not.toContain(unknown.id);
    expect(await storage.getUserById(unknown.id)).toBeDefined();
  });

  it("never deletes an account created after the tombstone's deletion time", async () => {
    const storage = new DatabaseStorage();
    const innocent = await storage.createUser({ email: `new-${randomUUID()}@example.com`, passwordHash: "h", name: "New", role: "caregiver" });
    const stale = { accountId: innocent.id, childIds: [], deletedAt: new Date(Date.now() - 24 * 60 * 60 * 1000), reason: "user_request" as const };

    const result = await reapplyAccountDeletions(pool!, storage, [stale], deps);

    expect(result.skippedNewer).toContain(innocent.id);
    expect(result.redeleted).not.toContain(innocent.id);
    expect(await storage.getUserById(innocent.id)).toBeDefined();

    // When that account is really deleted later, its tombstone replaces the stale one; otherwise a
    // later restore would skip it as "created after its deletion" and bring it back.
    const kid = await storage.createChildProfile({ userId: innocent.id, name: "k", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    await deleteAccount(storage, innocent.id, deps);
    const { rows } = await pool!.query<{ child_ids: number[]; deleted_at: Date }>(
      "SELECT child_ids, deleted_at FROM account_deletions WHERE account_id = $1",
      [innocent.id],
    );
    expect(rows[0].child_ids).toEqual([kid.id]);
    expect(rows[0].deleted_at.getTime()).toBeGreaterThan(stale.deletedAt.getTime());
  });

  it("never moves a sequence backwards (PR #246 review)", async () => {
    const storage = new DatabaseStorage();
    const ahead = (await lastValue("users_id_seq")) + 500;
    await pool!.query("SELECT setval('users_id_seq', $1)", [ahead]);

    await reapplyAccountDeletions(pool!, storage, [], deps);

    expect(await lastValue("users_id_seq")).toBe(ahead);
  });

  it("is idempotent: a second re-apply deletes nothing more", async () => {
    const storage = new DatabaseStorage();
    const exported = await exportAccountDeletions(pool!);
    const result = await reapplyAccountDeletions(pool!, storage, exported, deps);
    expect(result.redeleted).toEqual([]);
  });
});
