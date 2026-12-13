/**
 * Toolkit priority (docs/behavior/TOOLKIT_PRIORITY.md, blm-ruleset-10): the one canonical importance of each
 * intervention. Lower is more important. Patterns decide whether an intervention is eligible, never how important it
 * is; urgency, confidence and outcome feedback only break ties (interventionRules.ts).
 *
 * PROVISIONAL (owner decision 2026-12-12): every value is an implementation default seeded from the intervention's
 * lowest legacy pattern-level basePriority (blm-ruleset-9). They are not clinically validated and not
 * clinician-endorsed. An entry becomes approved only when the owner or a clinician fills approvedBy and approvedOn;
 * no script does. No source evidence (Autism Speaks or any RAG source) sets or informs these numbers (ADR-015, D6).
 *
 * The priority numbers are part of the rule-set fingerprint (test/conformance/rulesetVersion.test.ts): changing one
 * needs a new RULESET_VERSION. Approval fields are not: approving changes no behaviour.
 */
import { z } from "zod";
import type { BehaviorPatternId } from "../patternTaxonomy";
import { INTERVENTION_CATALOG, type InterventionId } from "../interventionCatalog";

export const toolkitPriorityStatusSchema = z.enum(["unconfirmed", "approved"]);
export type ToolkitPriorityStatus = z.infer<typeof toolkitPriorityStatusSchema>;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const toolkitPriorityEntrySchema = z
  .object({
    /** Lower is more important. */
    priority: z.number().int().min(0).max(1000),
    status: toolkitPriorityStatusSchema,
    /** Empty until the owner or a clinician approves. Never filled by a script. */
    approvedBy: z.string(),
    /** YYYY-MM-DD, empty until approved. */
    approvedOn: z.string(),
    /** How the value was first set: the migration record from pattern-level priorities. */
    seed: z.object({
      method: z.literal("lowest-legacy-basePriority"),
      fromRulesetVersion: z.literal("blm-ruleset-9"),
      legacyBasePriorityByPattern: z.record(z.string(), z.number().int()),
    }),
  })
  .superRefine((entry, ctx) => {
    const approved = entry.status === "approved";
    const hasApprover = entry.approvedBy.trim().length > 0;
    const hasDate = ISO_DATE.test(entry.approvedOn);
    if (approved && (!hasApprover || !hasDate)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "an approved priority needs approvedBy and approvedOn (YYYY-MM-DD)" });
    }
    if (!approved && (hasApprover || entry.approvedOn.length > 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "an unconfirmed priority must have empty approvedBy and approvedOn" });
    }
  });

export type ToolkitPriorityEntry = z.infer<typeof toolkitPriorityEntrySchema>;

type Legacy = Partial<Record<BehaviorPatternId, number>>;

function seeded(priority: number, legacyBasePriorityByPattern: Legacy): ToolkitPriorityEntry {
  return {
    priority,
    status: "unconfirmed",
    approvedBy: "",
    approvedOn: "",
    seed: { method: "lowest-legacy-basePriority", fromRulesetVersion: "blm-ruleset-9", legacyBasePriorityByPattern },
  };
}

/** One entry per intervention. Owner decision 2026-12-12: seeded, provisional, all unconfirmed. */
export const TOOLKIT_PRIORITY: Readonly<Record<InterventionId, ToolkitPriorityEntry>> = {
  REDUCE_TABLET_COMPLEXITY: seeded(40, { SEVERITY_RISING: 40, HIGH_PROMPT_DEPENDENCY: 95 }),
  PRE_TRANSITION_VISUAL_SCHEDULE: seeded(50, { A_B_HIGH_CORRELATION: 100, A_B_HIGH_CORRELATION_ESCALATING: 50 }),
  ENABLE_REGULATION_MODE: seeded(50, { SEVERITY_RISING: 50, LOW_RECOVERY_RATE: 65, REGULATION_REQUESTS_FREQUENT: 130 }),
  PREPARE_QUIET_SPACE: seeded(55, { A_B_HIGH_CORRELATION_ESCALATING: 60, LOW_RECOVERY_RATE: 55 }),
  PAIR_ESCAPE_LOOP_WITH_REQUESTING: seeded(70, { A_B_HIGH_CORRELATION: 120, A_B_HIGH_CORRELATION_ESCALATING: 70 }),
  LOG_ABC_WITH_CONTEXT_TAGS: seeded(80, { SEVERITY_RISING: 80, HIGH_CONTEXT_TAG_LOAD: 100 }),
  START_SHORT_LEARN_LESSON: seeded(85, { HIGH_PROMPT_DEPENDENCY: 85 }),
  REVIEW_SENSORY_ENVIRONMENT: seeded(90, { HIGH_CONTEXT_TAG_LOAD: 90, REGULATION_REQUESTS_FREQUENT: 140 }),
  PRACTICE_COMMUNICATION_PHRASES: seeded(110, { LOW_RECOVERY_RATE: 110 }),
  CELEBRATE_STEADY_COMMUNICATION: seeded(200, { SEVERITY_EASING: 200, ENGAGEMENT_STEADY: 220 }),
};

/** The canonical importance of an intervention (lower is more important). */
export function toolkitPriorityOf(interventionId: InterventionId): number {
  return TOOLKIT_PRIORITY[interventionId].priority;
}

export function toolkitPriorityStatusOf(interventionId: InterventionId): ToolkitPriorityStatus {
  return TOOLKIT_PRIORITY[interventionId].status;
}

/** "approved" only when every catalog intervention's priority is approved; otherwise the ordering is provisional. */
export function toolkitOrderingStatus(
  table: Readonly<Record<string, ToolkitPriorityEntry>> = TOOLKIT_PRIORITY,
): "provisional" | "approved" {
  const ids = Object.keys(INTERVENTION_CATALOG);
  return ids.every((id) => table[id]?.status === "approved") ? "approved" : "provisional";
}

/** The numbers only, for the rule-set fingerprint (approval metadata excluded on purpose). */
export function toolkitPriorityFingerprintInput(): Record<string, number> {
  return Object.fromEntries(
    Object.entries(TOOLKIT_PRIORITY)
      .map(([id, entry]) => [id, entry.priority] as const)
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}
