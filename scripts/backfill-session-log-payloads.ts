/**
 * Best-effort backfill of session_logs.payload from legacy details text.
 *
 * Usage:
 *   npx tsx scripts/backfill-session-log-payloads.ts [--dry-run] [--limit=N]
 */
import pg from "pg";
import { payloadFromDetails } from "../shared/sessionLogs/payload";

const dryRun = process.argv.includes("--dry-run");
const limitArg = process.argv.find((a) => a.startsWith("--limit="));
const limit = limitArg ? Number(limitArg.split("=")[1]) : 5000;

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required");
    process.exit(1);
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();

  try {
    const rows = await client.query<{
      id: number;
      event_type: string;
      details: string | null;
    }>(
      `SELECT id, event_type, details
       FROM session_logs
       WHERE payload IS NULL AND details IS NOT NULL AND details <> ''
       ORDER BY id ASC
       LIMIT $1`,
      [limit],
    );

    let ok = 0;
    let unparsed = 0;

    for (const row of rows.rows) {
      const payload = payloadFromDetails(row.event_type, row.details ?? "");
      if (payload.parseStatus === "ok") ok += 1;
      else unparsed += 1;

      if (dryRun) continue;

      await client.query(
        `UPDATE session_logs
         SET payload = $2::jsonb,
             payload_schema_version = 1,
             created_at_tz = COALESCE(created_at_tz, created_at AT TIME ZONE 'UTC')
         WHERE id = $1`,
        [row.id, JSON.stringify(payload)],
      );
    }

    const total = rows.rows.length;
    const parseRate = total > 0 ? ok / total : 1;
    console.log(
      JSON.stringify(
        {
          dryRun,
          scanned: total,
          parsedOk: ok,
          unparsed,
          parseRate,
          meets80pct: parseRate >= 0.8 || total === 0,
        },
        null,
        2,
      ),
    );
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
