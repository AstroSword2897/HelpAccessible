/** @vitest-environment node */
/**
 * AUX-60: migration 072 (voice_usage_events client_event_id + occurred_at) on Postgres.
 *
 * Part 1 runs in an isolated scratch schema that replays the pre-072 table (migration 005; 042
 * only adds indexes), seeds rows written before 072, and applies 072 there, so nothing in
 * `public` is touched and the result does not depend on whether 072 already ran.
 * Part 2 goes through DatabaseStorage only (no raw SQL against `public`).
 */
import fs from "node:fs";
import path from "node:path";
import { randomInt, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { InsertVoiceUsageEvent } from "@shared/schema";
import { pool } from "../../server/db";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

const MIGRATIONS_DIR = path.resolve(__dirname, "../../migrations");
const MIGRATION_005 = path.join(MIGRATIONS_DIR, "005_voice_usage_events.sql");
const MIGRATION_072 = path.join(MIGRATIONS_DIR, "072_voice_usage_events_client_event_id.sql");
const UNIQUE_INDEX = "voice_usage_events_child_client_event_unique";
const LENGTH_CHECK = "voice_usage_events_client_event_id_check";

const readSql = (file: string): string => fs.readFileSync(file, "utf8");
const newChildId = (): number => randomInt(1, 2 ** 31 - 1);
const tooLongClientEventId = (): string => `${randomUUID()}${randomUUID()}`.slice(0, 65);

describeSystem("migration 072: voice_usage_events re-send dedupe (scratch schema)", () => {
  const schema = `m072_${randomUUID().replace(/-/g, "")}`;
  let client: PoolClient;
  let legacyRows: Record<string, unknown>[] = [];

  async function inScratch(): Promise<PoolClient> {
    const c = await pool!.connect();
    await c.query(`SET search_path TO ${schema}`);
    return c;
  }

  /** A pooled connection must not go back still pointing at the scratch schema (it is dropped in afterAll). */
  async function releaseScratch(c: PoolClient): Promise<void> {
    await c.query("RESET search_path");
    c.release();
  }

  const applyMigration = () => client.query(readSql(MIGRATION_072));

  /** The statement DatabaseStorage.createVoiceUsageEvent issues: conflict target = the 072 index. */
  function insertOnce(c: PoolClient, childId: number, clientEventId: string | null) {
    return c.query<{ id: number }>(
      `INSERT INTO voice_usage_events (child_id, event_type, provider, latency_ms, client_event_id, occurred_at)
       VALUES ($1, 'fallback_used', 'browser', 1500, $2, now() - interval '1 minute')
       ON CONFLICT (child_id, client_event_id) WHERE client_event_id IS NOT NULL DO NOTHING
       RETURNING id`,
      [childId, clientEventId],
    );
  }

  async function rowsFor(childId: number) {
    const { rows } = await client.query("SELECT * FROM voice_usage_events WHERE child_id = $1 ORDER BY id", [childId]);
    return rows;
  }

  async function schemaShape() {
    const columns = await client.query(
      `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_schema = $1 AND table_name = 'voice_usage_events' ORDER BY ordinal_position`,
      [schema],
    );
    const indexes = await client.query(
      "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = $1 AND tablename = 'voice_usage_events' ORDER BY indexname",
      [schema],
    );
    const constraints = await client.query(
      `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid = $1::regclass ORDER BY conname`,
      [`${schema}.voice_usage_events`],
    );
    return { columns: columns.rows, indexes: indexes.rows, constraints: constraints.rows };
  }

  beforeAll(async () => {
    expect(fs.existsSync(MIGRATION_072), `missing ${MIGRATION_072}`).toBe(true);
    client = await pool!.connect();
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);
    await client.query(readSql(MIGRATION_005));

    const legacyChild = newChildId();
    await client.query(
      `INSERT INTO voice_usage_events (child_id, event_type, provider, ui_action_id, latency_ms, failure_code)
       VALUES ($1, 'tts_requested', 'server', 'boardTileTap', NULL, NULL),
              ($1, 'tts_succeeded', 'server', 'boardTileTap', 640, NULL),
              ($1, 'fallback_used', 'server', 'messageBarSpeak', NULL, 'stream_decode_failed')`,
      [legacyChild],
    );
    legacyRows = await rowsFor(legacyChild);
    await applyMigration();
  });

  afterAll(async () => {
    if (client) {
      await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await releaseScratch(client);
    }
  });

  it("keeps every row written before 072 unchanged, with NULL client_event_id and occurred_at", async () => {
    expect(legacyRows).toHaveLength(3);
    const after = await rowsFor(legacyRows[0].child_id as number);

    expect(after).toEqual(legacyRows.map((row) => ({ ...row, client_event_id: null, occurred_at: null })));
  });

  it("adds nullable client_event_id TEXT and occurred_at TIMESTAMPTZ, the partial unique index and the length check", async () => {
    const shape = await schemaShape();

    expect(shape.columns.filter((c) => ["client_event_id", "occurred_at"].includes(c.column_name))).toEqual([
      { column_name: "client_event_id", data_type: "text", is_nullable: "YES", column_default: null },
      { column_name: "occurred_at", data_type: "timestamp with time zone", is_nullable: "YES", column_default: null },
    ]);
    expect(shape.indexes.find((i) => i.indexname === UNIQUE_INDEX)?.indexdef).toMatch(
      /^CREATE UNIQUE INDEX \S+ ON \S+ USING btree \(child_id, client_event_id\) WHERE \(client_event_id IS NOT NULL\)$/,
    );
    expect(shape.constraints.find((c) => c.conname === LENGTH_CHECK)?.def).toBe(
      "CHECK (((client_event_id IS NULL) OR (char_length(client_event_id) <= 64)))",
    );
    const comments = await client.query(
      `SELECT col_description($1::regclass, ordinal_position) AS comment, column_name
         FROM information_schema.columns
        WHERE table_schema = $2 AND table_name = 'voice_usage_events'
          AND column_name IN ('client_event_id', 'occurred_at') ORDER BY column_name`,
      [`${schema}.voice_usage_events`, schema],
    );
    expect(comments.rows.every((r) => typeof r.comment === "string" && r.comment.length > 0)).toBe(true);
  });

  it("re-running 072 changes no row, column, index or constraint (CI applies migrations twice)", async () => {
    const shapeBefore = await schemaShape();
    const { rows: rowsBefore } = await client.query("SELECT * FROM voice_usage_events ORDER BY id");

    await applyMigration();
    await applyMigration();

    expect(await schemaShape()).toEqual(shapeBefore);
    expect((await client.query("SELECT * FROM voice_usage_events ORDER BY id")).rows).toEqual(rowsBefore);
  });

  it("stores a re-sent (child_id, client_event_id) once; other children and rows without an id are unaffected", async () => {
    const child = newChildId();
    const otherChild = newChildId();
    const clientEventId = randomUUID();

    expect((await insertOnce(client, child, clientEventId)).rowCount).toBe(1);
    expect((await insertOnce(client, child, clientEventId)).rowCount).toBe(0);
    expect((await insertOnce(client, otherChild, clientEventId)).rowCount).toBe(1);
    expect((await insertOnce(client, child, null)).rowCount).toBe(1);
    expect((await insertOnce(client, child, null)).rowCount).toBe(1);

    const rows = await rowsFor(child);
    expect(rows.map((r) => r.client_event_id)).toEqual([clientEventId, null, null]);
    expect((await rowsFor(otherChild)).map((r) => r.client_event_id)).toEqual([clientEventId]);
  });

  it("stores one row when two connections insert the same event at the same moment (two replicas)", async () => {
    const child = newChildId();
    const clientEventId = randomUUID();
    const [first, second] = await Promise.all([inScratch(), inScratch()]);
    try {
      const results = await Promise.all([insertOnce(first, child, clientEventId), insertOnce(second, child, clientEventId)]);

      expect(results.map((r) => r.rowCount).sort()).toEqual([0, 1]);
      expect(await rowsFor(child)).toHaveLength(1);
    } finally {
      await Promise.all([releaseScratch(first), releaseScratch(second)]);
    }
  });

  it("refuses a duplicate that skips ON CONFLICT, and a client_event_id over 64 characters", async () => {
    const child = newChildId();
    const clientEventId = randomUUID();
    const plainInsert = (id: string) =>
      client.query(
        "INSERT INTO voice_usage_events (child_id, event_type, client_event_id) VALUES ($1, 'tts_requested', $2)",
        [child, id],
      );
    await plainInsert(clientEventId);

    await expect(plainInsert(clientEventId)).rejects.toMatchObject({ code: "23505", constraint: UNIQUE_INDEX });
    await expect(plainInsert(tooLongClientEventId())).rejects.toMatchObject({ code: "23514", constraint: LENGTH_CHECK });
  });
});

describeSystem("DatabaseStorage.createVoiceUsageEvent re-sends (Postgres, AUX-60)", () => {
  let childA: number;
  let childB: number;

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    setStorageForTests(new DatabaseStorage());
    const stamp = randomUUID();
    const user = await storage.createUser({ email: `v72-${stamp}@example.com`, passwordHash: "h", name: "C", role: "caregiver" });
    const child = (name: string) =>
      storage.createChildProfile({ userId: user.id, name, avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    childA = (await child(`v72a-${stamp}`)).id;
    childB = (await child(`v72b-${stamp}`)).id;
  });
  afterAll(() => resetStorageForTests());

  const browserFallback = (childId: number, clientEventId?: string): InsertVoiceUsageEvent => ({
    childId,
    privacyClass: "behavioral",
    eventType: "fallback_used",
    provider: "browser",
    uiActionId: "boardTileTap",
    latencyMs: 1500,
    failureCode: "speak_failed",
    clientEventId,
    occurredAt: new Date(Date.now() - 60_000),
  });

  it("returns the full stored row, then null for the re-send, and lists the event once", async () => {
    const event = browserFallback(childA, randomUUID());

    const stored = await storage.createVoiceUsageEvent(event);
    const resent = await storage.createVoiceUsageEvent(event);

    expect(stored).toEqual({
      ...event,
      id: expect.any(Number),
      createdAt: expect.any(Date),
    });
    expect(stored!.createdAt.getTime()).toBeGreaterThan(event.occurredAt!.getTime());
    expect(resent).toBeNull();
    const listed = await storage.listVoiceUsageEvents(childA, { limit: 200 });
    expect(listed.filter((row) => row.clientEventId === event.clientEventId)).toEqual([stored]);
  });

  it("stores the same clientEventId for another child, and every event without an id", async () => {
    const clientEventId = randomUUID();

    await storage.createVoiceUsageEvent(browserFallback(childA, clientEventId));
    const otherChild = await storage.createVoiceUsageEvent(browserFallback(childB, clientEventId));
    const withoutId = await Promise.all([
      storage.createVoiceUsageEvent(browserFallback(childB)),
      storage.createVoiceUsageEvent(browserFallback(childB)),
    ]);

    expect(otherChild).toMatchObject({ childId: childB, clientEventId });
    expect(withoutId.every((row) => row !== null && row.clientEventId === null)).toBe(true);
  });

  it("stores one row when the same event is written concurrently", async () => {
    const event = browserFallback(childA, randomUUID());

    const results = await Promise.all([storage.createVoiceUsageEvent(event), storage.createVoiceUsageEvent(event)]);

    expect(results.filter((row) => row !== null)).toHaveLength(1);
    const listed = await storage.listVoiceUsageEvents(childA, { limit: 200 });
    expect(listed.filter((row) => row.clientEventId === event.clientEventId)).toHaveLength(1);
  });
});
