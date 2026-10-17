/**
 * C-2 F3, release gate BLM-1: BLM approval. (Source evidence, Autism Speaks first, reaches caregivers
 * through RAG E1-E3, not through this check.)
 *
 * docs/behavior-evidence-map.md is the authoritative approval record (its own policy: every live row
 * BCBA-signed with strength at least Moderate before production). The safety-gate registry may not claim
 * more than the map: a strategy marked `approved` there while a live map row using it is unsigned is a
 * problem. This is a release check, not a PR check: development continues while rows await sign-off.
 *
 * Usage: npx tsx scripts/check-blm-evidence.ts   (exit 1 when there is any problem)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PATTERN_INTERVENTION_MAP } from "../shared/behavior/interventionRules";
import { INTERVENTION_STRATEGY_MAP } from "../shared/instructional-safety/strategyMaps";
import { lookupStrategy } from "../shared/instructional-safety/strategyRegistry";
import type { StrategyId } from "../shared/instructional-safety/strategyIds";

export type EvidenceProblem = {
  kind: "unsigned" | "below_moderate" | "registry_ahead_of_map";
  subject: string;
  detail: string;
};

type PatternRow = { interventions: string; strength: string; signOff: string; lastReviewed: string };
type InterventionRow = { strength: string };

const BELOW_MODERATE = new Set(["Emerging", "Weak", "Insufficient"]);
const UNSIGNED = new Set(["", "draft", "_Pending_", "pending"]);

function rows(table: string): string[][] {
  return table
    .split("\n")
    .filter((line) => /^\|\s*[A-Z_]+\s*\|/.test(line))
    .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
}

export function parseEvidenceMap(doc: string): { patterns: Map<string, PatternRow>; interventions: Map<string, InterventionRow> } {
  const [patternPart, rest = ""] = doc.split("## Intervention catalog cross-reference");
  const interventionPart = rest.split("\n## ")[0];
  const patterns = new Map(
    rows(patternPart).map(([id, interventions, , , strength, , signOff, lastReviewed]) => [
      id,
      { interventions, strength, signOff, lastReviewed },
    ]),
  );
  const interventions = new Map(
    rows(interventionPart).map(([id, , , strength]) => [id, { strength }]),
  );
  return { patterns, interventions };
}

const isSigned = (row: PatternRow) => !UNSIGNED.has(row.signOff) && /^\d{4}-\d{2}-\d{2}$/.test(row.lastReviewed);

export function blmEvidenceProblems(doc: string): EvidenceProblem[] {
  const { patterns, interventions } = parseEvidenceMap(doc);
  const problems: EvidenceProblem[] = [];
  const unsignedInterventions = new Set<string>();

  for (const [patternId, rules] of Object.entries(PATTERN_INTERVENTION_MAP)) {
    if (rules.length === 0) continue;
    const row = patterns.get(patternId);
    if (!row || !isSigned(row)) {
      problems.push({ kind: "unsigned", subject: patternId, detail: "live pattern row has no BCBA sign-off with a review date" });
      for (const rule of rules) unsignedInterventions.add(rule.interventionId);
    }
    if (row && BELOW_MODERATE.has(row.strength)) {
      problems.push({ kind: "below_moderate", subject: patternId, detail: `strength ${row.strength} is below Moderate` });
    }
  }

  const live = new Set(Object.values(PATTERN_INTERVENTION_MAP).flatMap((rules) => rules.map((r) => r.interventionId)));
  for (const id of live) {
    const strength = interventions.get(id)?.strength;
    if (strength && BELOW_MODERATE.has(strength)) {
      problems.push({ kind: "below_moderate", subject: id, detail: `intervention strength ${strength} is below Moderate` });
    }
    const strategyId = INTERVENTION_STRATEGY_MAP[id];
    if (strategyId && unsignedInterventions.has(id) && lookupStrategy(strategyId as StrategyId)?.reviewState === "approved") {
      problems.push({
        kind: "registry_ahead_of_map",
        subject: id,
        detail: `gate registry marks ${strategyId} approved, but a live evidence-map row using ${id} is unsigned`,
      });
    }
  }
  return problems;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
  const problems = blmEvidenceProblems(readFileSync(join(root, "docs/behavior-evidence-map.md"), "utf8"));
  for (const p of problems) console.error(`check:blm-evidence: ${p.kind} ${p.subject}: ${p.detail}`);
  console.log(problems.length === 0 ? "check:blm-evidence: OK" : `check:blm-evidence: ${problems.length} problem(s)`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}
