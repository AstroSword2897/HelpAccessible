/**
 * Write psychometric validation report with NOT_MEASURED cells by default.
 *
 * Usage: npx tsx scripts/assessment-validation-report.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cronbachAlpha } from "../shared/assessment/psychometrics/reliability";
import { summarizeTestRetest } from "../shared/assessment/psychometrics/testRetest";
import { summarizeConcurrentValidity } from "../shared/assessment/psychometrics/concurrentValidity";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(ROOT, "docs/assessment/PSYCHOMETRIC_VALIDATION_REPORT.md");

function cell(status: "MEASURED" | "NOT_MEASURED", detail: string): string {
  return status === "MEASURED" ? `MEASURED(${detail})` : `NOT_MEASURED`;
}

function main(): void {
  // No production datasets in-repo — leave reliability/retest/concurrent NOT_MEASURED
  // unless env provides tiny fixture JSON (optional future).
  const alpha = cronbachAlpha([]);
  const retest = summarizeTestRetest([], []);
  const concurrent = summarizeConcurrentValidity([], []);

  const md = `# Psychometric validation report

Generated: ${new Date().toISOString()}

**Sign-off:** _blank — awaiting human reviewer_

| Criterion | Status | Notes |
|-----------|--------|-------|
| Internal consistency (Cronbach α) | ${cell(alpha == null ? "NOT_MEASURED" : "MEASURED", `α=${alpha}`)} | Requires item×person matrix from production-like data |
| Test–retest correlation | ${cell(retest.status, `n=${retest.n}, r=${retest.correlation}`)} | Paired administrations not in repo |
| Concurrent validity | ${cell(concurrent.status, `n=${concurrent.n}, r=${concurrent.correlation}`)} | ${concurrent.note} |
| Rasch PCM fit / DIF | NOT_MEASURED | Needs calibrated sample |
| CAT efficiency (real bank) | NOT_MEASURED | Synthetic sim only; provisional bank refuses ship |
| Shadow vs deterministic agreement | NOT_MEASURED | Run \`assessment-shadow-report.ts\` on live DB |

## Gate

\`docs/assessment/GATE_VERDICT.json\` remains **NOT_VERIFIED** until human sign-off and no NOT_* blockers.

## Engineering acceptance defaults

See \`docs/assessment/ACCEPTANCE_CRITERIA.md\` — defaults need reviewer ratification.
`;

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, md, "utf8");
  console.log(`Wrote ${OUT}`);
}

main();
