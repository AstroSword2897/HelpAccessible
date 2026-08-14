/**
 * Dry-run retention purge candidates against data_retention_policies.
 * Does not delete rows. Use for staging verification (Epic D3).
 *
 * Usage: npx tsx scripts/retention-dry-run.ts
 */
import pg from "pg";

const DOMAIN_TABLE: Record<string, { table: string; timeCol: string; hasChild?: boolean }> = {
  voice_usage_events: { table: "voice_usage_events", timeCol: "created_at", hasChild: true },
  voice_system_events: { table: "voice_system_events", timeCol: "created_at" },
  tablet_events: { table: "tablet_events", timeCol: "occurred_at", hasChild: true },
  session_logs: { table: "session_logs", timeCol: "COALESCE(created_at_tz, created_at)", hasChild: true },
  adaptive_events: { table: "adaptive_events", timeCol: "created_at", hasChild: true },
  crisis_events: { table: "crisis_events", timeCol: "created_at", hasChild: true },
};

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required");
    process.exit(1);
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();

  try {
    const policies = await client.query<{
      domain: string;
      privacy_class: string;
      retain_days: number;
      enabled: boolean;
      description: string | null;
    }>(
      `SELECT domain, privacy_class, retain_days, enabled, description
       FROM data_retention_policies
       WHERE enabled = TRUE
       ORDER BY domain`,
    );

    const report: Array<Record<string, unknown>> = [];

    for (const policy of policies.rows) {
      const meta = DOMAIN_TABLE[policy.domain];
      if (!meta) {
        report.push({
          domain: policy.domain,
          privacyClass: policy.privacy_class,
          retainDays: policy.retain_days,
          skipped: true,
          reason: "no table mapping",
        });
        continue;
      }

      // crisis_events: report only — never auto-purge without legal review
      const purgeBlocked = policy.domain === "crisis_events";
      const sql = `SELECT COUNT(*)::int AS candidates
                   FROM ${meta.table}
                   WHERE ${meta.timeCol} < NOW() - ($1::int * INTERVAL '1 day')`;
      const result = await client.query<{ candidates: number }>(sql, [policy.retain_days]);
      report.push({
        domain: policy.domain,
        privacyClass: policy.privacy_class,
        retainDays: policy.retain_days,
        candidates: result.rows[0]?.candidates ?? 0,
        wouldDelete: !purgeBlocked,
        note: purgeBlocked
          ? "safety audit — dry-run count only; do not purge without legal review"
          : policy.description,
      });
    }

    console.log(JSON.stringify({ dryRun: true, policies: report }, null, 2));
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
