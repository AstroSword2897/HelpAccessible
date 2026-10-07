/** @vitest-environment node */
/**
 * AUX-79: migration 060 moves the skill tables from `public` into `assessment` with their data.
 *
 * In CI, `drizzle-kit push` creates `assessment.*` before migrations run, so 060's SET SCHEMA is a
 * no-op there and the real move was never exercised. 060 names its schemas explicitly, so it can't be
 * redirected into a scratch schema: this test creates its own throwaway database, builds the pre-060
 * shape (035 roles and schemas, a child_profiles stub, the Drizzle-era skill_assessments with its
 * foreign key, 023, 024), seeds rows, runs 060 and checks what moved. The database is dropped after.
 */
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

const MIGRATIONS = path.resolve(__dirname, "../../migrations");
const readMigration = (name: string) => fs.readFileSync(path.join(MIGRATIONS, name), "utf8");
const TABLES = ["skill_assessments", "skill_targets", "skill_session_logs"] as const;

/** skill_assessments as it existed in public before 060 (Drizzle-created, foreign key per ADR 009). */
const PRE_060_SKILL_ASSESSMENTS = `
  CREATE TABLE public.skill_assessments (
    id SERIAL PRIMARY KEY,
    child_id INTEGER NOT NULL REFERENCES public.child_profiles(id) ON DELETE CASCADE,
    domain_scores JSONB NOT NULL,
    support_level INTEGER NOT NULL,
    recommended_complexity INTEGER NOT NULL DEFAULT 1,
    free_response_data JSONB,
    ai_summary TEXT,
    completed_at TIMESTAMPTZ DEFAULT NOW()
  );`;

describeSystem("migration 060: skill tables move into the assessment schema with their data (AUX-79)", () => {
  const dbName = `auxel_m060_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  let db: pg.Client;
  const before: Record<string, unknown[]> = {};
  type ForeignKey = { table: string; conname: string; references: string; onDelete: string };
  let constraintsBefore: ForeignKey[] = [];

  const rows = async (schema: string, table: string) =>
    (await db.query(`SELECT * FROM ${schema}.${table} ORDER BY id`)).rows;
  const schemaOf = async (table: string) =>
    (await db.query<{ schemaname: string }>("SELECT schemaname FROM pg_tables WHERE tablename = $1", [table])).rows.map((r) => r.schemaname);
  /** Foreign keys of the skill tables, with schema-qualified table names (regclass text omits schemas on the search path). */
  const constraints = async () =>
    (
      await db.query<ForeignKey>(
        `SELECT tn.nspname || '.' || t.relname AS "table", c.conname,
                rn.nspname || '.' || r.relname AS "references", c.confdeltype AS "onDelete"
           FROM pg_constraint c
           JOIN pg_class t ON t.oid = c.conrelid JOIN pg_namespace tn ON tn.oid = t.relnamespace
           JOIN pg_class r ON r.oid = c.confrelid JOIN pg_namespace rn ON rn.oid = r.relnamespace
          WHERE t.relname = ANY($1) AND c.contype = 'f' ORDER BY c.conname`,
        [TABLES],
      )
    ).rows;

  beforeAll(async () => {
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
    const url = new URL(process.env.DATABASE_URL!);
    url.pathname = `/${dbName}`;
    db = new pg.Client({ connectionString: url.toString() });
    await db.connect();

    await db.query(readMigration("035_service_schemas_and_roles.sql"));
    await db.query("CREATE TABLE public.child_profiles (id SERIAL PRIMARY KEY)");
    await db.query(PRE_060_SKILL_ASSESSMENTS);
    await db.query(readMigration("023_skill_targets.sql"));
    await db.query(readMigration("024_skill_session_logs.sql"));

    const children = (await db.query<{ id: number }>("INSERT INTO public.child_profiles (id) VALUES (DEFAULT), (DEFAULT), (DEFAULT) RETURNING id")).rows.map((r) => r.id);
    await db.query(
      `INSERT INTO public.skill_assessments (child_id, domain_scores, support_level, ai_summary)
       VALUES ($1, '{"communication": 2}', 2, 'baseline'), ($2, '{"motor": 3}', 1, NULL)`,
      [children[0], children[1]],
    );
    const targets = (
      await db.query<{ id: number }>(
        `INSERT INTO public.skill_targets (child_id, domain, label)
         VALUES ($1, 'communication', 'request help'), ($1, 'motor', 'stack blocks'), ($2, 'social', 'take turns')
         RETURNING id`,
        [children[0], children[1]],
      )
    ).rows.map((r) => r.id);
    await db.query(
      `INSERT INTO public.skill_session_logs (child_id, skill_target_id, occurred_at, response_correct)
       VALUES ($1, $2, now(), true), ($1, $2, now(), false), ($1, $3, now(), true), ($4, $5, now(), true)`,
      [children[0], targets[0], targets[1], children[1], targets[2]],
    );
    for (const t of TABLES) before[t] = await rows("public", t);
    constraintsBefore = await constraints();

    await db.query(readMigration("060_assessment_schema_move.sql"));
  });

  afterAll(async () => {
    await db?.end();
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.end();
  });

  it("moves all three tables into assessment and leaves none in public", async () => {
    for (const t of TABLES) expect(await schemaOf(t)).toEqual(["assessment"]);
  });

  it("keeps every row, unchanged", async () => {
    expect(before.skill_assessments).toHaveLength(2);
    expect(before.skill_targets).toHaveLength(3);
    expect(before.skill_session_logs).toHaveLength(4);
    for (const t of TABLES) expect(await rows("assessment", t)).toEqual(before[t]);
  });

  it("keeps the foreign keys, now pointing across schemas to public.child_profiles", async () => {
    const after = await constraints();

    expect(constraintsBefore.map((c) => [c.conname, c.references])).toEqual([
      ["skill_assessments_child_id_fkey", "public.child_profiles"],
      ["skill_session_logs_child_id_fkey", "public.child_profiles"],
      ["skill_session_logs_skill_target_id_fkey", "public.skill_targets"],
      ["skill_targets_child_id_fkey", "public.child_profiles"],
    ]);
    expect(after.map((c) => [c.conname, c.table, c.references, c.onDelete])).toEqual([
      ["skill_assessments_child_id_fkey", "assessment.skill_assessments", "public.child_profiles", "c"],
      ["skill_session_logs_child_id_fkey", "assessment.skill_session_logs", "public.child_profiles", "c"],
      ["skill_session_logs_skill_target_id_fkey", "assessment.skill_session_logs", "assessment.skill_targets", "c"],
      ["skill_targets_child_id_fkey", "assessment.skill_targets", "public.child_profiles", "c"],
    ]);
  });

  it("still cascades a child's deletion into the moved tables", async () => {
    const child = (before.skill_targets[0] as { child_id: number }).child_id;

    await db.query("DELETE FROM public.child_profiles WHERE id = $1", [child]);

    for (const t of TABLES) {
      const left = await db.query(`SELECT count(*)::int AS n FROM assessment.${t} WHERE child_id = $1`, [child]);
      expect(left.rows[0].n).toBe(0);
    }
  });

  it("moves each table's id sequence with it, so new rows continue the ids", async () => {
    const lastId = Math.max(...(before.skill_targets as { id: number }[]).map((r) => r.id));
    const child = (before.skill_targets[2] as { child_id: number }).child_id;

    const inserted = await db.query<{ id: number }>(
      "INSERT INTO assessment.skill_targets (child_id, domain, label) VALUES ($1, 'motor', 'new target') RETURNING id",
      [child],
    );

    expect(inserted.rows[0].id).toBe(lastId + 1);
    const seq = await db.query<{ seq: string }>("SELECT pg_get_serial_sequence('assessment.skill_targets', 'id') AS seq");
    expect(seq.rows[0].seq).toMatch(/^assessment\./);
  });

  it("hands ownership to auxel_assessment, grants the app role DML, and creates the skill_assessments indexes", async () => {
    const owners = await db.query<{ tablename: string; tableowner: string }>(
      "SELECT tablename, tableowner FROM pg_tables WHERE schemaname = 'assessment' AND tablename = ANY($1)",
      [TABLES],
    );
    expect(owners.rows.every((r) => r.tableowner === "auxel_assessment")).toBe(true);

    const grants = await db.query<{ table_name: string; privilege_type: string }>(
      `SELECT table_name, privilege_type FROM information_schema.role_table_grants
        WHERE table_schema = 'assessment' AND grantee = current_user AND table_name = ANY($1)`,
      [TABLES],
    );
    for (const t of TABLES) {
      expect(grants.rows.filter((g) => g.table_name === t).map((g) => g.privilege_type).sort()).toEqual(
        expect.arrayContaining(["DELETE", "INSERT", "SELECT", "UPDATE"]),
      );
    }

    const indexes = await db.query<{ indexname: string }>(
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'assessment' AND tablename = 'skill_assessments'",
    );
    expect(indexes.rows.map((r) => r.indexname)).toEqual(
      expect.arrayContaining(["idx_skill_assessments_child_id", "idx_skill_assessments_completed_at"]),
    );
  });

  it("re-running 060 changes nothing (CI applies migrations twice)", async () => {
    const snapshot = async () => ({
      rows: Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await rows("assessment", t)]))),
      constraints: await constraints(),
      schemas: await Promise.all(TABLES.map(schemaOf)),
    });
    const first = await snapshot();

    await db.query(readMigration("060_assessment_schema_move.sql"));

    expect(await snapshot()).toEqual(first);
  });
});
