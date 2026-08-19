import { ADAPTIVE_POLICY_RULES } from "../shared/adaptive/policies";
import { INTERVENTION_CATALOG } from "../shared/behavior/interventionCatalog";
import { POLICY_STRATEGY_MAP, INTERVENTION_STRATEGY_MAP } from "../shared/instructional-safety/strategyMaps";
import { STRATEGY_REGISTRY } from "../shared/instructional-safety/strategyRegistry";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const rosterPath = resolve("docs/INSTRUCTIONAL_SAFETY_REGISTRY.md");
const roster = readFileSync(rosterPath, "utf8");
const rosterLines = roster
  .split("\n")
  .map((line) => line.trim())
  .filter((line) => line.startsWith("- "));

const errors: string[] = [];

for (const rule of ADAPTIVE_POLICY_RULES) {
  if (!POLICY_STRATEGY_MAP[rule.id]) {
    errors.push(`Unmapped adaptive policy: ${rule.id}`);
  }
}

for (const id of Object.keys(INTERVENTION_CATALOG)) {
  if (!(id in INTERVENTION_STRATEGY_MAP)) {
    errors.push(`Unmapped intervention: ${id}`);
  }
}

for (const row of STRATEGY_REGISTRY) {
  if (row.reviewState === "approved") {
    if (rosterLines.length === 0) {
      errors.push(`${row.strategyId} is approved but the reviewer roster is empty`);
    }
    if (!row.clinicalReviewer || !row.productReviewer) {
      errors.push(`${row.strategyId} approved without dual reviewers`);
    }
    if (row.clinicalReviewer === row.productReviewer) {
      errors.push(`${row.strategyId} reviewers are not distinct`);
    }
    if (row.clinicalReviewer && !roster.includes(row.clinicalReviewer)) {
      errors.push(`${row.strategyId} clinicalReviewer is not on the roster`);
    }
    if (!row.approvedAt || !row.reviewDueAt) {
      errors.push(`${row.strategyId} approved without approvedAt/reviewDueAt`);
    }
    if (row.reviewDueAt && new Date(row.reviewDueAt).getTime() <= Date.now()) {
      errors.push(`${row.strategyId} reviewDueAt is in the past`);
    }
    if (row.evidenceTier === "insufficient" && row.requiresHumanReview === false) {
      errors.push(`${row.strategyId} insufficient must require human review`);
    }
  }
}

if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}
