/** @vitest-environment node */
/**
 * MI-3: cleanupExpiredApplyIdempotency must take and release its advisory lock on one connection.
 * With the lock and unlock as separate pool calls, a busy pool routes them to different connections,
 * the lock leaks on an idle connection, and later runs silently delete nothing.
 *
 * Seeds rows dated in 2000 and cleans with a cutoff in 2000, so rows written by other tests are never
 * in range.
 */
import { randomInt, randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { pool } from "../../server/db";
import { BEHAVIOR_MAINTENANCE_ADVISORY_NS } from "../../server/behaviorSafetyFlags";
import { DatabaseStorage } from "../../server/storage";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

const ANCIENT = new Date("2000-01-01T00:00:00Z");
const CUTOFF = new Date("2000-06-01T00:00:00Z");
const ROUNDS = 4;

const storage = new DatabaseStorage();

/** Inserts `count` expired rows (applied in 2000) plus one fresh row; returns the child id used. */
async function seedRows(count: number): Promise<number> {
  const childId = randomInt(1, 2 ** 31 - 1);
  for (let i = 0; i < count; i += 1) {
    await pool!.query(
      "INSERT INTO behavior_apply_idempotency (child_id, idempotency_key, applied_at) VALUES ($1, $2, $3)",
      [childId, randomUUID(), ANCIENT],
    );
  }
  await pool!.query("INSERT INTO behavior_apply_idempotency (child_id, idempotency_key) VALUES ($1, $2)", [
    childId,
    `fresh-${randomUUID()}`,
  ]);
  return childId;
}

async function rowsFor(childId: number): Promise<{ expired: number; fresh: number }> {
  const { rows } = await pool!.query<{ expired: number; fresh: number }>(
    `SELECT count(*) FILTER (WHERE applied_at < $2)::int AS expired,
            count(*) FILTER (WHERE applied_at >= $2)::int AS fresh
     FROM behavior_apply_idempotency WHERE child_id = $1`,
    [childId, CUTOFF],
  );
  return rows[0];
}

/** Advisory locks still held on the maintenance key by any session. */
async function heldMaintenanceLocks(): Promise<number> {
  const { rows } = await pool!.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM pg_locks
     WHERE locktype = 'advisory' AND granted AND classid = $1 AND objid = 1 AND objsubid = 2`,
    [BEHAVIOR_MAINTENANCE_ADVISORY_NS],
  );
  return rows[0].n;
}

/**
 * Runs the cleanup the way a busy server does: right after its lock statement returns its connection
 * to the pool, another request checks that connection out, so the cleanup's next statements must run
 * on other connections. pg-pool hands out the most recently released connection first, so the
 * `connect()` below takes exactly the one the lock statement used.
 */
async function cleanupWhileAnotherRequestTakesTheLockConnection(): Promise<{ deleted: number; heldAfter: number }> {
  const db = pool!;
  const originalQuery = db.query.bind(db) as (...args: unknown[]) => Promise<unknown>;
  let other: import("pg").PoolClient | undefined;
  const spy = vi.spyOn(db, "query").mockImplementation((async (...args: unknown[]) => {
    const result = await originalQuery(...args);
    const text = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string } | undefined)?.text ?? "";
    if (!other && text.includes("advisory")) other = await db.connect();
    return result;
  }) as never);
  try {
    const deleted = await storage.cleanupExpiredApplyIdempotency(CUTOFF);
    spy.mockRestore();
    return { deleted, heldAfter: await heldMaintenanceLocks() };
  } finally {
    spy.mockRestore();
    if (other) {
      // Never hand a connection that still holds a leaked lock back to the shared pool.
      await other.query("SELECT pg_advisory_unlock_all()");
      other.release();
    }
  }
}

describeSystem("cleanupExpiredApplyIdempotency advisory lock (MI-3)", () => {
  it("holds no lock afterwards even when another request takes the lock's connection mid-run", async () => {
    const childId = await seedRows(3);

    const { deleted, heldAfter } = await cleanupWhileAnotherRequestTakesTheLockConnection();

    expect(heldAfter).toBe(0);
    expect(deleted).toBe(3);
    expect(await rowsFor(childId)).toEqual({ expired: 0, fresh: 1 });
  });

  it("keeps deleting expired rows on every later run", async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const childId = await seedRows(2);
      const { deleted, heldAfter } = await cleanupWhileAnotherRequestTakesTheLockConnection();
      expect({ round, deleted, heldAfter, rows: await rowsFor(childId) }).toEqual({
        round,
        deleted: 2,
        heldAfter: 0,
        rows: { expired: 0, fresh: 1 },
      });
    }
  });

  it("does nothing while another session holds the maintenance lock", async () => {
    const childId = await seedRows(2);
    const holder = await pool!.connect();
    try {
      await holder.query("SELECT pg_advisory_lock($1, 1)", [BEHAVIOR_MAINTENANCE_ADVISORY_NS]);

      expect(await storage.cleanupExpiredApplyIdempotency(CUTOFF)).toBe(0);
      expect(await rowsFor(childId)).toEqual({ expired: 2, fresh: 1 });
    } finally {
      await holder.query("SELECT pg_advisory_unlock($1, 1)", [BEHAVIOR_MAINTENANCE_ADVISORY_NS]);
      holder.release();
    }

    expect(await storage.cleanupExpiredApplyIdempotency(CUTOFF)).toBeGreaterThanOrEqual(2);
    expect(await rowsFor(childId)).toEqual({ expired: 0, fresh: 1 });
  });
});
