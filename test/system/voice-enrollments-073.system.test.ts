/** @vitest-environment node */
/**
 * VERIFY-2: migration 073 (server-only voice enrollment ids) on Postgres.
 *
 * Part 1 runs in an isolated scratch schema with a minimal pre-073 child_profiles table, seeds boards
 * that still carry voice.enrollmentId (valid, path-like, UUID, absent), and applies 073 twice, so
 * nothing in `public` is touched and re-runs are proven safe.
 * Part 2 goes through DatabaseStorage only (no raw SQL against `public`), plus one raw insert that the
 * table's CHECK must refuse even when application validation is bypassed.
 */
import fs from "node:fs";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../../server/db";
import { DatabaseStorage } from "../../server/storage";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

const MIGRATION_073 = path.resolve(__dirname, "../../migrations/073_voice_enrollments.sql");
const FORMAT_CHECK = "voice_enrollments_enrollment_id_format";
const hexId = (): string => randomBytes(32).toString("hex");

describeSystem("migration 073: voice enrollment ids move out of the board (scratch schema)", () => {
  const schema = `m073_${randomUUID().replace(/-/g, "")}`;
  const validId = hexId();
  let client: PoolClient;
  const ids: Record<string, number> = {};

  const applyMigration = () => client.query(fs.readFileSync(MIGRATION_073, "utf8"));

  beforeAll(async () => {
    client = await pool!.connect();
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);
    await client.query(`CREATE TABLE child_profiles (id serial PRIMARY KEY, communication_board jsonb)`);
    const boards: Record<string, unknown> = {
      valid: { icons: {}, voice: { enrollmentId: validId, enrollmentStatus: "uploaded", defaultTone: "warm" } },
      traversal: { icons: {}, voice: { enrollmentId: "../../../../tmp/evil", enrollmentStatus: "uploaded" } },
      uuid: { icons: {}, voice: { enrollmentId: randomUUID(), enrollmentStatus: "uploaded" } },
      uppercase: { icons: {}, voice: { enrollmentId: validId.toUpperCase() } },
      noId: { icons: {}, voice: { enrollmentStatus: "none" } },
      noVoice: { icons: {} },
      nullBoard: null,
    };
    for (const [key, board] of Object.entries(boards)) {
      const { rows } = await client.query<{ id: number }>(
        "INSERT INTO child_profiles (communication_board) VALUES ($1) RETURNING id",
        [board === null ? null : JSON.stringify(board)],
      );
      ids[key] = rows[0].id;
    }
    await applyMigration();
  });

  afterAll(async () => {
    if (!client) return;
    await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await client.query("RESET search_path");
    client.release();
  });

  const enrollments = async () =>
    (await client.query<{ child_id: number; enrollment_id: string }>(
      "SELECT child_id, enrollment_id FROM voice_enrollments ORDER BY child_id",
    )).rows;
  const boardOf = async (key: string) =>
    (await client.query<{ b: Record<string, unknown> | null }>(
      "SELECT communication_board AS b FROM child_profiles WHERE id = $1",
      [ids[key]],
    )).rows[0].b;

  it("copies only the valid 64-hex id; invalid ids are discarded", async () => {
    expect(await enrollments()).toEqual([{ child_id: ids.valid, enrollment_id: validId }]);
  });

  it("removes enrollmentId from every board and keeps the other voice fields", async () => {
    expect(await boardOf("valid")).toEqual({ icons: {}, voice: { enrollmentStatus: "uploaded", defaultTone: "warm" } });
    expect(await boardOf("traversal")).toEqual({ icons: {}, voice: { enrollmentStatus: "uploaded" } });
    expect(await boardOf("uuid")).toEqual({ icons: {}, voice: { enrollmentStatus: "uploaded" } });
    expect(await boardOf("uppercase")).toEqual({ icons: {}, voice: {} });
    expect(await boardOf("noId")).toEqual({ icons: {}, voice: { enrollmentStatus: "none" } });
    expect(await boardOf("noVoice")).toEqual({ icons: {} });
    expect(await boardOf("nullBoard")).toBeNull();
  });

  it("is re-runnable: a second pass changes nothing and keeps one CHECK", async () => {
    const before = await enrollments();
    await applyMigration();
    expect(await enrollments()).toEqual(before);
    const { rows } = await client.query(
      `SELECT 1 FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
       WHERE n.nspname = $1 AND c.conname = $2`,
      [schema, FORMAT_CHECK],
    );
    expect(rows).toHaveLength(1);
  });

  it("the CHECK refuses a non-hex id even from raw SQL", async () => {
    await expect(
      client.query("INSERT INTO voice_enrollments (child_id, enrollment_id) VALUES ($1, '../x')", [ids.noId]),
    ).rejects.toThrow(FORMAT_CHECK);
  });

  it("deleting the child deletes its enrollment (ON DELETE CASCADE)", async () => {
    await client.query("DELETE FROM child_profiles WHERE id = $1", [ids.valid]);
    expect(await enrollments()).toEqual([]);
  });
});

describeSystem("voice enrollment storage on Postgres (VERIFY-2)", () => {
  const storage = new DatabaseStorage();

  async function newChild() {
    const stamp = randomUUID();
    const user = await storage.createUser({ email: `${stamp}@example.com`, passwordHash: "h", name: "C", role: "caregiver" });
    return storage.createChildProfile({
      userId: user.id,
      name: `child-${stamp}`,
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
  }

  it("survives a fresh storage instance, and never appears in the child profile", async () => {
    const child = await newChild();
    const id = hexId();
    await storage.setVoiceEnrollmentId(child.id, id);

    const reopened = new DatabaseStorage();
    expect(await reopened.getVoiceEnrollmentId(child.id)).toBe(id);
    expect(JSON.stringify(await reopened.getChildProfile(child.id))).not.toContain(id);

    await reopened.clearVoiceEnrollmentId(child.id);
    expect(await storage.getVoiceEnrollmentId(child.id)).toBeNull();
  });

  it("the table CHECK holds when application validation is bypassed", async () => {
    const child = await newChild();
    await expect(
      pool!.query("INSERT INTO voice_enrollments (child_id, enrollment_id) VALUES ($1, $2)", [child.id, randomUUID()]),
    ).rejects.toThrow(FORMAT_CHECK);
  });
});
