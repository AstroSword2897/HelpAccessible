#!/usr/bin/env npx tsx
/**
 * Export sanitized behavioral-learning sample aggregates.
 * 
 * Without DATABASE_URL: prints paths to committed fixtures under
 * docs/samples/behavioral-learning/.
 * 
 * With DATABASE_URL: prints count aggregates only (no ABC free text).
 * 
 * Usage: npx tsx scripts/export-behavior-samples.ts [childId]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(__dirname, "../docs/samples/behavioral-learning");

function listFixtures(): string[] {
  if (!fs.existsSync(samplesDir)) return [];
  return fs
    .readdirSync(samplesDir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => path.join(samplesDir, f));
}

async function exportFromDb(childId: number): Promise<void> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });

  try {
    // Execute all queries concurrently to maximize script performance
    const [abc, tablet, completions, crisis] = await Promise.all([
      pool.query<{ severity: string; n: number }>(
        `SELECT severity, count(*)::int AS n FROM behavior_events WHERE child_id = $1 GROUP BY severity ORDER BY severity`,
        [childId],
      ),
      pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM tablet_events WHERE child_id = $1`,
        [childId],
      ),
      pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM intervention_completions WHERE child_id = $1`,
        [childId],
      ),
      pool.query<{ status: string; n: number }>(
        `SELECT status, count(*)::int AS n FROM crisis_events WHERE child_id = $1 GROUP BY status ORDER BY status`,
        [childId],
      ),
    ]);

    const aggregate = {
      childId,
      exportedAt: new Date().toISOString(),
      note: "Aggregates only — no antecedents/behaviors/free text (GOVERNANCE G6).",
      behaviorEventsBySeverity: Object.fromEntries(
        abc.rows.map((r) => [r.severity, r.n]),
      ),
      tabletEventCount: tablet.rows[0]?.n ?? 0,
      interventionCompletionCount: completions.rows[0]?.n ?? 0,
      crisisEventsByStatus: Object.fromEntries(
        crisis.rows.map((r) => [r.status, r.n]),
      ),
    };

    console.log(JSON.stringify(aggregate, null, 2));
  } finally {
    // Guarantees pool cleanup even if queries crash
    await pool.end();
  }
}

async function main() {
  const fixtures = listFixtures();
  console.log("Committed fixtures:");
  for (const f of fixtures) {
    console.log(`  ${path.relative(path.join(__dirname, ".."), f)}`);
  }

  if (!process.env.DATABASE_URL) {
    console.log("\nDATABASE_URL unset — fixture paths only. Set DATABASE_URL for live aggregates.");
    return;
  }

  const childId = Number(process.argv[2] ?? 1);
  if (!Number.isFinite(childId) || childId < 1) {
    console.error("childId must be a positive integer");
    process.exit(1);
  }

  console.log(`\nLive aggregates for childId=${childId}:`);
  await exportFromDb(childId);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
