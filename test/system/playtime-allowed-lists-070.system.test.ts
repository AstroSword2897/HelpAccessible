/** @vitest-environment node */
/**
 * AU-PLAY-02 Epic 1b: migration 070 (allowed-list sentinel + required activities) on Postgres.
 *
 * Pre-070, '[]' in playtime_settings.allowed_world_ids / allowed_domain_ids was written by the
 * old code to mean "default / all". Under the new contract [] means NOTHING allowed, so 070
 * converts legacy '[]' to NULL (all allowed), audits each converted column, and is idempotent.
 *
 * The conversion is exercised in an isolated scratch schema that replays the pre-070 DDL
 * (066 + 068), so the test does not depend on whether 070 already ran against `public`.
 */
import fs from "node:fs";
import path from "node:path";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../../server/db";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

const MIGRATIONS_DIR = path.resolve(__dirname, "../../migrations");
const MIGRATION_070 = path.join(MIGRATIONS_DIR, "070_playtime_allowed_list_sentinel_and_required.sql");

function readSql(file: string): string {
  return fs.readFileSync(file, "utf8");
}

describeSystem("migration 070: playtime allowed-list sentinel + required activities (Postgres)", () => {
  const schema = `m070_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  let client: PoolClient;

  async function applyMigration() {
    await client.query(readSql(MIGRATION_070));
  }

  async function settingsRows() {
    const { rows } = await client.query<{
      child_id: number;
      allowed_world_ids: unknown;
      allowed_domain_ids: unknown;
    }>("SELECT child_id, allowed_world_ids, allowed_domain_ids FROM playtime_settings ORDER BY child_id");
    return rows;
  }

  async function auditRows() {
    const { rows } = await client.query<{ child_id: number; column_name: string; old_value: unknown }>(
      "SELECT child_id, column_name, old_value FROM playtime_settings_070_audit ORDER BY child_id, column_name",
    );
    return rows;
  }

  async function insertChild(): Promise<number> {
    const { rows } = await client.query<{ id: number }>("INSERT INTO child_profiles DEFAULT VALUES RETURNING id");
    return rows[0].id;
  }

  async function insertSettings(childId: number, worlds: string | null, domains: string | null) {
    await client.query(
      `INSERT INTO playtime_settings (child_id, allowed_world_ids, allowed_domain_ids, allowed_communication_modalities)
       VALUES ($1, $2::jsonb, $3::jsonb, '["aac_symbol"]'::jsonb)`,
      [childId, worlds, domains],
    );
  }

  beforeAll(async () => {
    expect(fs.existsSync(MIGRATION_070), `missing ${MIGRATION_070}`).toBe(true);
    client = await pool!.connect();
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);
    // Minimal pre-070 shape: child_profiles stub + the real 066/068 DDL.
    await client.query("CREATE TABLE child_profiles (id SERIAL PRIMARY KEY)");
    await client.query(readSql(path.join(MIGRATIONS_DIR, "066_playtime_sessions.sql")));
    await client.query(readSql(path.join(MIGRATIONS_DIR, "068_playtime_settings.sql")));
  });

  afterAll(async () => {
    if (client) {
      await client.query("SET search_path TO public");
      await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      client.release();
    }
  });

  it("070: legacy '[]' lists become NULL, explicit lists are kept, and one audit row is written per converted column", async () => {
    const bothEmpty = await insertChild();
    const worldsEmpty = await insertChild();
    const domainsEmpty = await insertChild();
    const explicit = await insertChild();
    await insertSettings(bothEmpty, "[]", "[]");
    await insertSettings(worldsEmpty, "[]", '["motor"]');
    await insertSettings(domainsEmpty, '["dino_dig"]', "[]");
    await insertSettings(explicit, '["train_station"]', '["communication","motor"]');

    await applyMigration();

    const byChild = new Map((await settingsRows()).map((r) => [r.child_id, r]));
    expect(byChild.get(bothEmpty)).toMatchObject({ allowed_world_ids: null, allowed_domain_ids: null });
    expect(byChild.get(worldsEmpty)).toMatchObject({ allowed_world_ids: null, allowed_domain_ids: ["motor"] });
    expect(byChild.get(domainsEmpty)).toMatchObject({ allowed_world_ids: ["dino_dig"], allowed_domain_ids: null });
    expect(byChild.get(explicit)).toMatchObject({
      allowed_world_ids: ["train_station"],
      allowed_domain_ids: ["communication", "motor"],
    });

    const audit = await auditRows();
    const summary = audit.map((r) => [r.child_id, r.column_name]);
    expect(summary).toEqual(
      expect.arrayContaining([
        [bothEmpty, "allowed_domain_ids"],
        [bothEmpty, "allowed_world_ids"],
        [worldsEmpty, "allowed_world_ids"],
        [domainsEmpty, "allowed_domain_ids"],
      ]),
    );
    expect(audit).toHaveLength(4);
    expect(audit.some((r) => r.child_id === explicit)).toBe(false);
    for (const row of audit) {
      // old_value records what was converted ('[]'), whether stored as jsonb or text.
      const old = typeof row.old_value === "string" ? JSON.parse(row.old_value) : row.old_value;
      expect(old).toEqual([]);
    }
  });

  it("070: allowed list columns accept NULL afterwards", async () => {
    const { rows } = await client.query<{ column_name: string; is_nullable: string }>(
      `SELECT column_name, is_nullable FROM information_schema.columns
        WHERE table_schema = $1 AND table_name = 'playtime_settings'
          AND column_name IN ('allowed_world_ids','allowed_domain_ids')
        ORDER BY column_name`,
      [schema],
    );
    expect(rows).toEqual([
      { column_name: "allowed_domain_ids", is_nullable: "YES" },
      { column_name: "allowed_world_ids", is_nullable: "YES" },
    ]);
    const child = await insertChild();
    await expect(insertSettings(child, null, null)).resolves.toBeUndefined();
  });

  it("070: playtime_sessions gains required_subdomain_ids and completed_required_subdomain_ids (jsonb NOT NULL default '[]')", async () => {
    const { rows } = await client.query<{ column_name: string; data_type: string; is_nullable: string }>(
      `SELECT column_name, data_type, is_nullable FROM information_schema.columns
        WHERE table_schema = $1 AND table_name = 'playtime_sessions'
          AND column_name IN ('required_subdomain_ids','completed_required_subdomain_ids')
        ORDER BY column_name`,
      [schema],
    );
    expect(rows).toEqual([
      { column_name: "completed_required_subdomain_ids", data_type: "jsonb", is_nullable: "NO" },
      { column_name: "required_subdomain_ids", data_type: "jsonb", is_nullable: "NO" },
    ]);
    const child = await insertChild();
    const inserted = await client.query<{ required_subdomain_ids: unknown; completed_required_subdomain_ids: unknown }>(
      `INSERT INTO playtime_sessions (child_id) VALUES ($1)
       RETURNING required_subdomain_ids, completed_required_subdomain_ids`,
      [child],
    );
    expect(inserted.rows[0]).toEqual({ required_subdomain_ids: [], completed_required_subdomain_ids: [] });
  });

  it("070: re-running the migration is a no-op (no new conversions, no new audit rows)", async () => {
    const settingsBefore = await settingsRows();
    const auditBefore = await auditRows();

    await applyMigration();
    await applyMigration();

    expect(await settingsRows()).toEqual(settingsBefore);
    expect(await auditRows()).toEqual(auditBefore);
  });

  // Review finding: the conversion must be one-shot. After 070, '[]' means "nothing allowed"; if a
  // later re-run of all migrations converted it again, a caregiver's restriction would silently
  // become "all allowed".
  it("070: re-running after a caregiver saves an intentional '[]' keeps it '[]' (conversion is one-shot)", async () => {
    const intentional = await insertChild();
    await insertSettings(intentional, "[]", '["motor"]');
    const auditBefore = (await auditRows()).length;

    await applyMigration();

    const row = (await settingsRows()).find((r) => r.child_id === intentional);
    expect(row).toMatchObject({ allowed_world_ids: [], allowed_domain_ids: ["motor"] });
    expect((await auditRows()).length).toBe(auditBefore);
  });

  it("070: applies cleanly to the real public schema and leaves it in the post-070 shape", async () => {
    const pub = await pool!.connect();
    try {
      await pub.query("SET search_path TO public");
      await pub.query(readSql(MIGRATION_070));
      await pub.query(readSql(MIGRATION_070));
      const { rows } = await pub.query<{ table_name: string; column_name: string; is_nullable: string }>(
        `SELECT table_name, column_name, is_nullable FROM information_schema.columns
          WHERE table_schema = 'public'
            AND ((table_name = 'playtime_settings' AND column_name IN ('allowed_world_ids','allowed_domain_ids'))
              OR (table_name = 'playtime_sessions'
                  AND column_name IN ('required_subdomain_ids','completed_required_subdomain_ids')))
          ORDER BY table_name, column_name`,
      );
      expect(rows).toEqual([
        { table_name: "playtime_sessions", column_name: "completed_required_subdomain_ids", is_nullable: "NO" },
        { table_name: "playtime_sessions", column_name: "required_subdomain_ids", is_nullable: "NO" },
        { table_name: "playtime_settings", column_name: "allowed_domain_ids", is_nullable: "YES" },
        { table_name: "playtime_settings", column_name: "allowed_world_ids", is_nullable: "YES" },
      ]);
      const audit = await pub.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'playtime_settings_070_audit'`,
      );
      expect(audit.rowCount).toBe(1);
    } finally {
      pub.release();
    }
  });
});
