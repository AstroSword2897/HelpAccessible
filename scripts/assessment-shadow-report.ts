/**
 * Assessment shadow scoring report.
 * Prints honest N=0 NO DATA when DB unavailable / empty; always writes a fixture report.
 *
 * Usage: npx tsx scripts/assessment-shadow-report.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  classifyShadowSupportLevel,
  computeTccCutpoints,
  CUTPOINT_VERSION,
  estimateRaschTheta,
  type StepThresholds,
} from "../shared/assessment/psychometrics";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPORT_DIR = resolve(ROOT, "docs/assessment/reports");
const FIXTURE_PATH = resolve(REPORT_DIR, "SHADOW_REPORT_fixture.md");

const STEPS: StepThresholds = [-0.5, 0.5];

type DbShadowRow = {
  skill_assessment_id: number;
  theta: number | null;
  shadow_support_level: number | null;
  deterministic_support_level: number | null;
  provisional_items_used: number;
  estimator_status: string;
};

async function tryLoadFromDb(): Promise<DbShadowRow[] | null> {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;
  try {
    const pg = await import("pg");
    const client = new pg.default.Client({ connectionString: url });
    await client.connect();
    try {
      const res = await client.query<DbShadowRow>(
        `SELECT skill_assessment_id, theta, shadow_support_level, deterministic_support_level,
                provisional_items_used, estimator_status
         FROM assessment.shadow_scores
         ORDER BY id DESC
         LIMIT 500`,
      );
      return res.rows;
    } finally {
      await client.end();
    }
  } catch {
    return null;
  }
}

function fixtureResponses(pattern: "low" | "mid" | "high") {
  const response = pattern === "low" ? 1 : pattern === "high" ? 3 : 2;
  return Array.from({ length: 12 }, (_, i) => ({
    difficultyB: 0,
    stepThresholds: STEPS,
    response,
    provisional: true,
    itemCode: `fixture.${String(i + 1).padStart(2, "0")}`,
  }));
}

function renderFixtureReport(): string {
  const bank = fixtureResponses("mid").map((r) => ({
    difficultyB: r.difficultyB,
    stepThresholds: r.stepThresholds,
  }));
  const { cutLow, cutHigh } = computeTccCutpoints(bank);
  const cases = (["low", "mid", "high"] as const).map((pattern) => {
    const items = fixtureResponses(pattern);
    const est = estimateRaschTheta(items);
    const support = classifyShadowSupportLevel(est.theta, cutLow, cutHigh);
    return { pattern, est, support };
  });

  const lines = [
    "# Shadow scoring report (fixture)",
    "",
    `Generated: ${new Date().toISOString()}`,
    `cutpoint_version: \`${CUTPOINT_VERSION}\``,
    `cutLow=${cutLow.toFixed(4)} cutHigh=${cutHigh.toFixed(4)}`,
    "",
    "> **PROVISIONAL ITEM BANNER:** fixture bank uses provisional params (difficulty_b=0, uninformative prior).",
    "",
    "| pattern | theta | SE | status | shadow_support | provisional_used |",
    "|---------|-------|----|--------|----------------|------------------|",
  ];
  for (const c of cases) {
    lines.push(
      `| ${c.pattern} | ${c.est.theta.toFixed(4)} | ${c.est.standardError.toFixed(4)} | ${c.est.estimatorStatus} | ${c.support} | ${c.est.provisionalItemsUsed} |`,
    );
  }
  lines.push("", "Real DB comparison cycles: **NOT_VERIFIED**.", "");
  return lines.join("\n");
}

async function main(): Promise<void> {
  mkdirSync(REPORT_DIR, { recursive: true });
  const fixtureMd = renderFixtureReport();
  writeFileSync(FIXTURE_PATH, fixtureMd, "utf8");
  console.log(`Wrote ${FIXTURE_PATH}`);

  const rows = await tryLoadFromDb();
  if (rows == null) {
    console.log("N=0 NO DATA (no DATABASE_URL or DB unreachable)");
    return;
  }
  if (rows.length === 0) {
    console.log("N=0 NO DATA (assessment.shadow_scores empty)");
    return;
  }
  const provisionalAny = rows.some((r) => (r.provisional_items_used ?? 0) > 0);
  if (provisionalAny) {
    console.log("PROVISIONAL ITEM BANNER: at least one row used provisional items");
  }
  console.log(`N=${rows.length} shadow_scores rows (latest 500)`);
  const diffs = rows.filter(
    (r) =>
      r.shadow_support_level != null &&
      r.deterministic_support_level != null &&
      r.shadow_support_level !== r.deterministic_support_level,
  );
  console.log(`support mismatches: ${diffs.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
