import { z } from "zod";

/** Stable pattern identifiers — never derive from free text at runtime. */
export const behaviorPatternIdSchema = z.enum([
  "A_B_HIGH_CORRELATION",
  "A_B_HIGH_CORRELATION_ESCALATING",
  "SEVERITY_RISING",
  "SEVERITY_EASING",
  "HIGH_CONTEXT_TAG_LOAD",
  "LOW_RECOVERY_RATE",
  "HIGH_PROMPT_DEPENDENCY",
  "ENGAGEMENT_GAP",
  "INTERACTION_DATA_GAP",
  "ENGAGEMENT_STEADY",
  "REGULATION_REQUESTS_FREQUENT",
]);

export type BehaviorPatternId = z.infer<typeof behaviorPatternIdSchema>;

export const behaviorPatternSeveritySchema = z.enum(["info", "watch", "action"]);
export type BehaviorPatternSeverity = z.infer<typeof behaviorPatternSeveritySchema>;

export const patternEvidenceSchema = z.object({
  count: z.number().optional(),
  threshold: z.union([z.number(), z.string()]).optional(),
  windowDays: z.number().int().positive(),
  sampleLabels: z.array(z.string()).optional(),
  instanceKey: z.string().optional(),
  antecedents: z.array(z.string()).optional(),
  highRate: z.number().optional(),
  priorHighRate: z.number().optional(),
  rawHighCount: z.number().optional(),
  priorRawHighCount: z.number().optional(),
  totalCount: z.number().optional(),
  priorTotalCount: z.number().optional(),
  recoveryRate: z.number().optional(),
  medianRecoveryMs: z.number().optional(),
  unrecoveredCount: z.number().optional(),
  recoveryConfidence: z.enum(["low", "medium", "high"]).optional(),
  recoveryConfidenceRuleId: z.string().optional(),
  recoveryConfidenceRationale: z.string().optional(),
  nearMissLookback: z.boolean().optional(),
});

export const detectedPatternSchema = z.object({
  patternId: behaviorPatternIdSchema,
  severity: behaviorPatternSeveritySchema,
  confidence: z.number().min(0).max(1),
  title: z.string(),
  summary: z.string(),
  evidence: patternEvidenceSchema,
});

export type DetectedPattern = z.infer<typeof detectedPatternSchema>;

export const PATTERN_TAXONOMY_META: Record<
  BehaviorPatternId,
  { category: "trigger" | "severity" | "regulation" | "engagement" | "learning" | "data_quality"; label: string }
> = {
  A_B_HIGH_CORRELATION: { category: "trigger", label: "Recurring antecedent → behavior correlation" },
  A_B_HIGH_CORRELATION_ESCALATING: {
    category: "trigger",
    label: "Escalating antecedent → behavior correlation",
  },
  SEVERITY_RISING: { category: "severity", label: "Rising high-severity frequency" },
  SEVERITY_EASING: { category: "severity", label: "Easing high-severity frequency" },
  HIGH_CONTEXT_TAG_LOAD: { category: "trigger", label: "Context tag linked to intensity" },
  LOW_RECOVERY_RATE: { category: "regulation", label: "Slow return to communication after intensity" },
  HIGH_PROMPT_DEPENDENCY: { category: "learning", label: "Lessons started more than completed" },
  ENGAGEMENT_GAP: { category: "data_quality", label: "Tablet and ABC logs do not overlap in this window" },
  INTERACTION_DATA_GAP: { category: "data_quality", label: "Tablet and ABC logs do not overlap in this window" },
  ENGAGEMENT_STEADY: { category: "engagement", label: "Steady tablet communication" },
  REGULATION_REQUESTS_FREQUENT: { category: "regulation", label: "Frequent regulation mode use" },
};

/** Legacy IDs stored in historical snapshots — map to current taxonomy on read. */
export const LEGACY_PATTERN_ID_ALIASES: Record<string, BehaviorPatternId> = {
  A_B_ESCAPE_LOOP: "A_B_HIGH_CORRELATION",
  A_B_ESCAPE_LOOP_ESCALATING: "A_B_HIGH_CORRELATION_ESCALATING",
};

export function normalizePatternId(id: string): BehaviorPatternId | null {
  const aliased = LEGACY_PATTERN_ID_ALIASES[id] ?? id;
  const parsed = behaviorPatternIdSchema.safeParse(aliased);
  return parsed.success ? parsed.data : null;
}
