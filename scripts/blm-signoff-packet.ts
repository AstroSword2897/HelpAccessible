/**
 * Plan 2.1a: the BCBA sign-off packet, one section per live BLM pattern→intervention pair, so a reviewer signs
 * exactly what the gate enforces (release/blm-signoffs.json, plan 2.1).
 *
 * Each section shows the rule as applied, what the parent is told, the evidence map's claim, the safety gate's
 * strategy, and the pair's sign-off history. It ends with a form and the record entry to copy into
 * release/blm-signoffs.json. This script never writes that file and never fills in a signature: a person does.
 * It fails (exit 1) when a live pair's pattern has no evidence-map row, so no pair can be left out of review.
 *
 * Usage: npx tsx scripts/blm-signoff-packet.ts   (writes docs/clinical/signoff-packet-<RULESET_VERSION>.md)
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PATTERN_INTERVENTION_MAP, type InterventionRule } from "../shared/behavior/interventionRules";
import { INTERVENTION_CATALOG, type InterventionId } from "../shared/behavior/interventionCatalog";
import { PATTERN_TAXONOMY_META, type BehaviorPatternId } from "../shared/behavior/patternTaxonomy";
import { GOAL_TEXT_TEMPLATES } from "../shared/behavior/carePlanPatch";
import { RULESET_VERSION } from "../shared/behavior/rulesetVersion";
import { INTERVENTION_STRATEGY_MAP } from "../shared/instructional-safety/strategyMaps";
import { lookupStrategy } from "../shared/instructional-safety/strategyRegistry";
import type { StrategyId } from "../shared/instructional-safety/strategyIds";
import { signoffSchema, type SignoffFile } from "../server/behavior/signedPairs";
import { NEEDS_LEARN_AND_PLAY } from "../server/behavior/featureAvailability";
import { parseEvidenceMap, type PatternRow } from "./check-blm-evidence";

type Pair = { patternId: BehaviorPatternId; rule: InterventionRule; row: PatternRow };

export function livePairs(evidenceMap: string): { pairs: Pair[]; missing: string[] } {
  const { patterns } = parseEvidenceMap(evidenceMap);
  const pairs: Pair[] = [];
  const missing: string[] = [];
  for (const [patternId, rules] of Object.entries(PATTERN_INTERVENTION_MAP) as [BehaviorPatternId, InterventionRule[]][]) {
    if (rules.length === 0) continue;
    const row = patterns.get(patternId);
    if (!row) {
      missing.push(patternId);
      continue;
    }
    for (const rule of rules) pairs.push({ patternId, rule, row });
  }
  return { pairs, missing };
}

function history(record: SignoffFile, patternId: string, interventionId: string): string {
  const past = record.signoffs.filter((s) => s.patternId === patternId && s.interventionId === interventionId);
  if (past.length === 0) return "Never signed.";
  return past.map((s) => `Signed for ${s.rulesetVersion} by ${s.signedBy} on ${s.signedOn} (${s.strength}).`).join(" ");
}

function ruleLines(rule: InterventionRule): string[] {
  return [
    `- Priority ${rule.basePriority} (lower runs first); not suggested again until ${rule.cooldownHours} h after the caregiver last marked it done`,
    `- Not suggested together with: ${rule.contraindications.join(", ") || "none"}`,
    `- Not suggested while these patterns are active: ${rule.blockedWhenPatterns?.join(", ") || "none"}`,
  ];
}

function gateLine(interventionId: InterventionId): string {
  const strategyId = INTERVENTION_STRATEGY_MAP[interventionId];
  if (!strategyId) return "- Safety gate: no strategy mapped (the gate refuses it as unmapped)";
  const s = lookupStrategy(strategyId as StrategyId);
  if (!s) return `- Safety gate: strategy ${strategyId} (not in the registry)`;
  return `- Safety gate: strategy \`${strategyId}\`, evidence tier ${s.evidenceTier}, registry state ${s.reviewState}, human review ${s.requiresHumanReview ? "required" : "not required"}`;
}

function section(n: number, pair: Pair, record: SignoffFile): string {
  const { patternId, rule, row } = pair;
  const id = rule.interventionId;
  const action = INTERVENTION_CATALOG[id];
  const meta = PATTERN_TAXONOMY_META[patternId];
  const entry = {
    patternId,
    interventionId: id,
    strength: "Strong | Moderate",
    signedBy: "",
    signedOn: "YYYY-MM-DD",
    rulesetVersion: RULESET_VERSION,
  };
  return [
    `## ${n}. ${patternId} → ${id}`,
    "",
    `Rule id \`${patternId}→${id}\``,
    "",
    "**When it is suggested**",
    `- Pattern: ${meta.label} (${meta.category})`,
    ...ruleLines(rule),
    "",
    "**What the parent is told**",
    `- "${action.title}": ${action.caregiverAction}`,
    `- Goal: ${GOAL_TEXT_TEMPLATES[id] ?? "(no goal template)"}`,
    ...(NEEDS_LEARN_AND_PLAY.has(id) ? ["- Not shown in V1: it needs Learn & Play, which is off (A-13)."] : []),
    "",
    "**Evidence map claim**",
    `- Strength ${row.strength}; source ${row.citation} (\`${row.citationKey}\`)`,
    `- Known risks: ${row.risks}`,
    gateLine(id),
    "",
    `**History:** ${history(record, patternId, id)}`,
    "",
    "**Sign-off** (to be completed by the reviewing BCBA)",
    "- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve",
    "- Name and credential: ______________________   Date: __________",
    "- Comments:",
    "",
    "Record entry, for the owner to add to `release/blm-signoffs.json` once signed:",
    "```json",
    JSON.stringify(entry, null, 2),
    "```",
    "",
  ].join("\n");
}

export function renderPacket(evidenceMap: string, record: SignoffFile, today: string): string {
  const { pairs, missing } = livePairs(evidenceMap);
  if (missing.length > 0) throw new Error(`live patterns with no evidence-map row: ${missing.join(", ")}`);
  const header = [
    `# BLM sign-off packet: ${RULESET_VERSION}`,
    "",
    `Generated ${today} by \`scripts/blm-signoff-packet.ts\`. ${pairs.length} live pattern→intervention pairs.`,
    "",
    "Each pair is switched on for families only after a BCBA signs it here and the owner records it in",
    "`release/blm-signoffs.json` (plan 2.1, A-12). A sign-off counts for this rule-set version only, at strength",
    "Strong or Moderate. Unsigned pairs are refused in production; nothing else changes what AuXel suggests.",
    "",
    "AuXel's rules suggest what to try from what a caregiver logged. They do not diagnose, and they do not claim a",
    "behaviour's cause.",
    "",
  ].join("\n");
  return header + pairs.map((p, i) => section(i + 1, p, record)).join("\n");
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
  const evidenceMap = readFileSync(join(root, "docs/behavior-evidence-map.md"), "utf8");
  const record = signoffSchema.parse(JSON.parse(readFileSync(join(root, "release/blm-signoffs.json"), "utf8")));
  const today = new Date().toISOString().slice(0, 10);
  const out = join(root, "docs/clinical", `signoff-packet-${RULESET_VERSION}.md`);
  try {
    const packet = renderPacket(evidenceMap, record, today);
    mkdirSync(join(root, "docs/clinical"), { recursive: true });
    writeFileSync(out, packet);
    console.log(`blm-signoff-packet: wrote ${out}`);
  } catch (err) {
    console.error(`blm-signoff-packet: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}
