/** @vitest-environment node */
/**
 * F-24: databases built by `db:push` then `db:migrate` hold the constraints the migrations define.
 * Migration 090 restores them (docs/backlog/F-24-restore-migration-constraints.md). This reads 090's own list, so a
 * constraint added to 090 is checked here without editing this file, and asserts which constraint refuses what.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { pool } from "../../server/db";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

const MIGRATION = path.resolve(__dirname, "../../migrations/090_restore_migration_constraints.sql");
const ROW = /^\s*\('([^']+)', '([^']+)', '((?:[^']|'')+)', (?:NULL|'(?:[^']|'')+')\),?$/;

/**
 * A later migration that deliberately replaces a constraint 090 restores: the database must hold the later definition.
 * 094 (D-19) widens the crisis delivery channel check with email_reminder.
 */
const SUPERSEDED: Record<string, string> = {
  crisis_alert_deliveries_channel_check:
    "CHECK ((channel = ANY (ARRAY['in_app'::text, 'email'::text, 'email_reminder'::text])))",
};

/** (table, name, definition) for each constraint 090 restores, from the migration file. */
function restoredConstraints(): Array<{ table: string; name: string; def: string }> {
  return readFileSync(MIGRATION, "utf8")
    .split("\n")
    .map((line) => ROW.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ table: m[1], name: m[2], def: m[3].replace(/''/g, "'") }));
}

/** Runs `sql` in a transaction that is always rolled back; returns the constraint that refused it, or null. */
async function refusedBy(sql: string): Promise<string | null> {
  const client = await pool!.connect();
  try {
    await client.query("BEGIN");
    await client.query(sql);
    return null;
  } catch (err) {
    return (err as { constraint?: string }).constraint ?? String(err);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}

const ANY_CHILD = "(SELECT id FROM child_profiles ORDER BY id LIMIT 1)";

describeSystem("F-24: constraints the migrations define are on the database", () => {
  it("090 lists the 55 constraints it restores", () => {
    expect(restoredConstraints()).toHaveLength(55);
  });

  it("each restored constraint's definition is on its table and validated", async () => {
    const missing: string[] = [];
    for (const c of restoredConstraints()) {
      const { rows } = await pool!.query<{ ok: boolean }>(
        `SELECT bool_or(convalidated) AS ok FROM pg_constraint
         WHERE conrelid = to_regclass($1) AND regexp_replace(pg_get_constraintdef(oid), ' NOT VALID$', '') = $2`,
        [c.table, SUPERSEDED[c.name] ?? c.def],
      );
      if (rows[0]?.ok !== true) missing.push(`${c.table} ${c.name}`);
    }
    expect(missing).toEqual([]);
  });

  describe("which constraint refuses what", () => {
    it("a crisis raised by the child's safety signal is accepted (CHECK widened to the app's values)", async () => {
      await pool!.query("INSERT INTO users (email, password_hash, name) SELECT 'f24-guard@example.invalid', 'x', 'f24' WHERE NOT EXISTS (SELECT 1 FROM child_profiles)");
      await pool!.query("INSERT INTO child_profiles (user_id, name) SELECT id, 'f24 child' FROM users WHERE email = 'f24-guard@example.invalid' AND NOT EXISTS (SELECT 1 FROM child_profiles)");
      expect(
        await refusedBy(
          `INSERT INTO crisis_events (child_id, trigger_type, severity, status) VALUES (${ANY_CHILD}, 'child_safety_signal', 'critical', 'open')`,
        ),
      ).toBeNull();
      expect(
        await refusedBy(`INSERT INTO crisis_signal_snapshots (child_id, source) VALUES (${ANY_CHILD}, 'child_safety_signal')`),
      ).toBeNull();
    });

    it("an unknown crisis trigger is refused by crisis_events_trigger_type_check", async () => {
      expect(
        await refusedBy(
          `INSERT INTO crisis_events (child_id, trigger_type, severity, status) VALUES (${ANY_CHILD}, 'made_up', 'critical', 'open')`,
        ),
      ).toBe("crisis_events_trigger_type_check");
    });

    it("a crisis for a child that does not exist is refused by crisis_events_child_id_fkey", async () => {
      expect(
        await refusedBy(
          "INSERT INTO crisis_events (child_id, trigger_type, severity, status) VALUES (2147483647, 'caregiver_sos', 'warning', 'open')",
        ),
      ).toBe("crisis_events_child_id_fkey");
    });

    it("a second link for the same therapist and child is refused by therapist_child_links_therapist_id_child_id_key", async () => {
      expect(
        await refusedBy(`
          INSERT INTO therapist_child_links (therapist_id, child_id, caregiver_id, invite_id, status)
          VALUES (2147483000, ${ANY_CHILD}, 1, 1, 'revoked'), (2147483000, ${ANY_CHILD}, 1, 2, 'active')`),
      ).toBe("therapist_child_links_therapist_id_child_id_key");
    });

    it("a tablet event for a child that does not exist is refused by tablet_events_child_id_fkey", async () => {
      expect(
        await refusedBy(
          "INSERT INTO tablet_events (child_id, client_event_id, event_type, payload, occurred_at) VALUES (2147483647, gen_random_uuid()::text, 'communication_tap', '{}', now())",
        ),
      ).toBe("tablet_events_child_id_fkey");
    });
  });
});
