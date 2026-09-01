/**
 * Fail-closed retention purge worker. Deletes only when purge_authorized=TRUE
 * and policy_kind is enforceable. With gate unsigned, this is a no-op for behavior domains.
 *
 * Usage: DATABASE_URL=... npx tsx scripts/retention-purge-worker.ts [--execute]
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { resolveRetentionStatus, type RetentionReportRow } from "./retention-dry-run";
import { recordBehaviorRetentionDomainBlocked } from "../server/observability/metrics";

const NEVER_PURGE = new Set(["crisis_events", "care_plan_replace_audit", "instructional_review_queue"]);

async function main(): Promise<void> {
  const execute = process.argv.includes("--execute");
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required");
    process.exit(1);
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();

  const summary: RetentionReportRow[] = [];
  let deletedTotal = 0;

  try {
    const policies = await client.query<{
      domain: string;
      privacy_class: string;
      retain_days: number | null;
      policy_kind: string;
      purge_authorized: boolean;
    }>(
      `SELECT domain, privacy_class, retain_days, policy_kind, purge_authorized
       FROM data_retention_policies
       WHERE enabled = TRUE`,
    );

    for (const policy of policies.rows) {
      const meta = DOMAIN_TABLE[policy.domain];
      if (!meta || NEVER_PURGE.has(policy.domain)) {
        summary.push({
          domain: policy.domain,
          privacyClass: policy.privacy_class,
          policyKind: policy.policy_kind,
          retainDays: policy.retain_days,
          status: "purge_blocked",
          candidates: null,
          wouldDelete: false,
          blocked: true,
          blockReason: NEVER_PURGE.has(policy.domain) ? "never_purge_set" : "no_table_mapping",
          storageBytes: null,
          insertRatePerDay: null,
          projectedBytes30d: null,
          projectedBytes90d: null,
        });
        continue;
      }

      const resolved = resolveRetentionStatus(policy.policy_kind, policy.purge_authorized, meta);
      if (resolved.blocked || policy.retain_days == null || policy.policy_kind !== "fixed_duration") {
        if (resolved.blocked) {
          recordBehaviorRetentionDomainBlocked(policy.domain, resolved.blockReason);
        }
        summary.push({
          domain: policy.domain,
          privacyClass: policy.privacy_class,
          policyKind: policy.policy_kind,
          retainDays: policy.retain_days,
          candidates: null,
          ...resolved,
          storageBytes: null,
          insertRatePerDay: null,
          projectedBytes30d: null,
          projectedBytes90d: null,
        });
        continue;
      }

      const countSql = `SELECT COUNT(*)::int AS candidates FROM ${meta.table}
                        WHERE ${meta.timeCol} < NOW() - ($1::int * INTERVAL '1 day')`;
      const countRes = await client.query<{ candidates: number }>(countSql, [policy.retain_days]);
      const candidates = countRes.rows[0]?.candidates ?? 0;

      if (execute && candidates > 0 && resolved.wouldDelete) {
        const delSql = `DELETE FROM ${meta.table}
                        WHERE ${meta.timeCol} < NOW() - ($1::int * INTERVAL '1 day')`;
        const delRes = await client.query(delSql, [policy.retain_days]);
        deletedTotal += delRes.rowCount ?? 0;
      }

      summary.push({
        domain: policy.domain,
        privacyClass: policy.privacy_class,
        policyKind: policy.policy_kind,
        retainDays: policy.retain_days,
        candidates,
        ...resolved,
        storageBytes: null,
        insertRatePerDay: null,
        projectedBytes30d: null,
        projectedBytes90d: null,
      });
    }

    console.log(
      JSON.stringify({ execute, deletedTotal, domains: summary }, null, 2),
    );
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
