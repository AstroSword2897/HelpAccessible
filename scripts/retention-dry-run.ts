/**
 * Dry-run retention purge candidates against data_retention_policies.
 * Does not delete rows. Use for staging verification (Epic D3).
 *
 * Usage: npx tsx scripts/retention-dry-run.ts
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

export type RetentionDomainMeta = {
  table: string;
  timeCol: string;
  hasChild?: boolean;
  purgeBlocked?: boolean;
};

export const DOMAIN_TABLE: Record<string, RetentionDomainMeta> = {
  voice_usage_events: { table: "voice_usage_events", timeCol: "created_at", hasChild: true },
  voice_system_events: { table: "voice_system_events", timeCol: "created_at" },
  tablet_events: { table: "tablet_events", timeCol: "occurred_at", hasChild: true },
  session_logs: { table: "session_logs", timeCol: "COALESCE(created_at_tz, created_at)", hasChild: true },
  adaptive_events: { table: "adaptive_events", timeCol: "created_at", hasChild: true },
  crisis_events: { table: "crisis_events", timeCol: "created_at", hasChild: true, purgeBlocked: true },
  communication_messages: { table: "communication_messages", timeCol: "created_at", hasChild: true },
  functional_support_plans: { table: "functional_support_plans", timeCol: "created_at", hasChild: true },
  functional_support_events: { table: "functional_support_events", timeCol: "occurred_at", hasChild: true },
  partner_response_events: { table: "partner_response_events", timeCol: "occurred_at" },
  repair_events: { table: "repair_events", timeCol: "occurred_at", hasChild: true },
  instructional_decisions: { table: "instructional_decisions", timeCol: "created_at", hasChild: true },
  instructional_review_queue: {
    table: "instructional_review_queue",
    timeCol: "created_at",
    hasChild: true,
    purgeBlocked: true,
  },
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

      const sql = `SELECT COUNT(*)::int AS candidates
                   FROM ${meta.table}
                   WHERE ${meta.timeCol} < NOW() - ($1::int * INTERVAL '1 day')`;
      const result = await client.query<{ candidates: number }>(sql, [policy.retain_days]);
      report.push({
        domain: policy.domain,
        privacyClass: policy.privacy_class,
        retainDays: policy.retain_days,
        candidates: result.rows[0]?.candidates ?? 0,
        wouldDelete: !meta.purgeBlocked,
        note: meta.purgeBlocked
          ? policy.domain === "instructional_review_queue"
            ? "open rows never auto-delete; dry-run count only"
            : "safety audit — dry-run count only; do not purge without legal review"
          : policy.description,
      });
    }

    console.log(JSON.stringify({ dryRun: true, policies: report }, null, 2));
  } finally {
    await client.end();
  }
}

const isMain =
  process.argv[1] != null &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
