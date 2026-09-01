/**
 * Dry-run retention purge candidates against data_retention_policies.
 * Does not delete rows. Reports blocked domains, exposure, and storage growth.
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
  behavior_events: { table: "behavior_events", timeCol: "occurred_at", hasChild: true },
  care_plan_items: { table: "care_plan_items", timeCol: "created_at", hasChild: true },
  outcome_snapshots: { table: "outcome_snapshots", timeCol: "snapshot_at", hasChild: true },
  intervention_completions: { table: "intervention_completions", timeCol: "completed_at", hasChild: true },
  care_plan_replace_audit: {
    table: "care_plan_replace_audit",
    timeCol: "created_at",
    hasChild: true,
    purgeBlocked: true,
  },
};

export const BEHAVIOR_RETENTION_DOMAINS = [
  "behavior_events",
  "care_plan_items",
  "outcome_snapshots",
  "intervention_completions",
  "care_plan_replace_audit",
] as const;

export type RetentionReportRow = {
  domain: string;
  privacyClass: string;
  policyKind: string;
  retainDays: number | null;
  status: "authorized" | "pending_review" | "purge_blocked" | "hold" | "no_table_mapping";
  candidates: number | null;
  wouldDelete: boolean;
  blocked: boolean;
  blockReason: string;
  storageBytes: number | null;
  insertRatePerDay: number | null;
  projectedBytes30d: number | null;
  projectedBytes90d: number | null;
  note?: string;
};

export function resolveRetentionStatus(
  policyKind: string,
  purgeAuthorized: boolean,
  meta?: RetentionDomainMeta,
): Pick<RetentionReportRow, "status" | "blocked" | "blockReason" | "wouldDelete"> {
  if (meta?.purgeBlocked || policyKind === "purge_blocked") {
    return {
      status: "purge_blocked",
      blocked: true,
      blockReason: "purge_blocked_safety_audit",
      wouldDelete: false,
    };
  }
  if (policyKind === "legal_hold") {
    return { status: "hold", blocked: true, blockReason: "legal_hold", wouldDelete: false };
  }
  if (policyKind === "clinical_hold") {
    return { status: "hold", blocked: true, blockReason: "clinical_hold", wouldDelete: false };
  }
  if (policyKind === "pending_review" || !purgeAuthorized) {
    return {
      status: "pending_review",
      blocked: true,
      blockReason: purgeAuthorized ? "policy_not_enforceable" : "pending_clinical_review",
      wouldDelete: false,
    };
  }
  if (policyKind === "age_based") {
    return {
      status: "authorized",
      blocked: true,
      blockReason: "age_based_requires_dob_check",
      wouldDelete: false,
    };
  }
  if (policyKind === "fixed_duration") {
    return {
      status: "authorized",
      blocked: false,
      blockReason: "none",
      wouldDelete: true,
    };
  }
  return {
    status: "pending_review",
    blocked: true,
    blockReason: "unknown_policy_kind",
    wouldDelete: false,
  };
}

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
      retain_days: number | null;
      policy_kind: string;
      purge_authorized: boolean;
      enabled: boolean;
      description: string | null;
    }>(
      `SELECT domain, privacy_class, retain_days, policy_kind, purge_authorized, enabled, description
       FROM data_retention_policies
       WHERE enabled = TRUE
       ORDER BY domain`,
    );

    const report: RetentionReportRow[] = [];

    for (const policy of policies.rows) {
      const meta = DOMAIN_TABLE[policy.domain];
      if (!meta) {
        report.push({
          domain: policy.domain,
          privacyClass: policy.privacy_class,
          policyKind: policy.policy_kind,
          retainDays: policy.retain_days,
          status: "no_table_mapping",
          candidates: null,
          wouldDelete: false,
          blocked: true,
          blockReason: "no_table_mapping",
          storageBytes: null,
          insertRatePerDay: null,
          projectedBytes30d: null,
          projectedBytes90d: null,
          note: "no table mapping",
        });
        continue;
      }

      const resolved = resolveRetentionStatus(policy.policy_kind, policy.purge_authorized, meta);

      let candidates: number | null = null;
      if (policy.retain_days != null) {
        const sql = `SELECT COUNT(*)::int AS candidates
                     FROM ${meta.table}
                     WHERE ${meta.timeCol} < NOW() - ($1::int * INTERVAL '1 day')`;
        const result = await client.query<{ candidates: number }>(sql, [policy.retain_days]);
        candidates = result.rows[0]?.candidates ?? 0;
      }

      const sizeResult = await client.query<{ bytes: string }>(
        `SELECT pg_total_relation_size($1::regclass)::bigint AS bytes`,
        [meta.table],
      );
      const storageBytes = Number(sizeResult.rows[0]?.bytes ?? 0);

      const insertResult = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM ${meta.table}
         WHERE ${meta.timeCol} >= NOW() - INTERVAL '7 days'`,
      );
      const insertRatePerDay = (insertResult.rows[0]?.cnt ?? 0) / 7;
      const avgRowBytes = storageBytes > 0 && insertRatePerDay > 0 ? storageBytes / Math.max(1, insertRatePerDay * 7) : 0;
      const projectedBytes30d = Math.round(insertRatePerDay * 30 * avgRowBytes);
      const projectedBytes90d = Math.round(insertRatePerDay * 90 * avgRowBytes);

      report.push({
        domain: policy.domain,
        privacyClass: policy.privacy_class,
        policyKind: policy.policy_kind,
        retainDays: policy.retain_days,
        candidates,
        ...resolved,
        storageBytes,
        insertRatePerDay,
        projectedBytes30d,
        projectedBytes90d,
        note:
          resolved.blockReason === "purge_blocked_safety_audit"
            ? "safety audit — dry-run count only; do not purge without legal review"
            : policy.description ?? undefined,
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
