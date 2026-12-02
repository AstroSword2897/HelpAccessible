/**
 * docs/TIMESTAMPS_WITH_TIME_ZONE.md: a zone-less timestamp means different things to different writers (Drizzle: UTC,
 * raw pg: the app's local time, DEFAULT now(): the session's zone). Every timestamp column carries its zone.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pool } from "../../server/db";

const describeSystem = process.env.DATABASE_URL ? describe : describe.skip;
const MIGRATION = readFileSync(join(__dirname, "../../migrations/089_timestamps_with_time_zone.sql"), "utf8");

describeSystem("timestamps carry their time zone (migration 089)", () => {
  it("no table in public, auth or assessment has a timestamp without time zone", async () => {
    const { rows } = await pool!.query<{ col: string }>(
      `SELECT n.nspname || '.' || c.relname || '.' || a.attname AS col
       FROM pg_catalog.pg_attribute a
       JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       WHERE a.atttypid = 'timestamp'::regtype AND a.attnum > 0 AND NOT a.attisdropped
         AND c.relkind IN ('r', 'p') AND n.nspname IN ('public', 'auth', 'assessment')
       ORDER BY 1`,
    );
    expect(rows.map((r) => r.col)).toEqual([]);
  });

  it("reads a stored zone-less value as UTC, and re-running the migration changes nothing", async () => {
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      // A session zone far from UTC: the conversion must not depend on it.
      await client.query("SET LOCAL TimeZone = 'America/Los_Angeles'");
      await client.query("CREATE TEMP TABLE tz_probe (id int PRIMARY KEY, at timestamp) ON COMMIT DROP");
      await client.query("INSERT INTO tz_probe VALUES (1, '2026-01-01 12:00:00')");
      // The real migration: its columns are already converted here, so it only defines the helper (a no-op otherwise).
      await client.query(MIGRATION);
      await client.query("SELECT pg_temp.timestamp_to_utc_tz('pg_temp', 'tz_probe', 'at')");
      await client.query("SELECT pg_temp.timestamp_to_utc_tz('pg_temp', 'tz_probe', 'at')");
      const { rows } = await client.query<{ at: Date; type: string }>(
        "SELECT at, pg_typeof(at)::text AS type FROM tz_probe WHERE id = 1",
      );
      expect(rows[0]!.type).toBe("timestamp with time zone");
      expect(rows[0]!.at.toISOString()).toBe("2026-01-01T12:00:00.000Z");
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });
});
