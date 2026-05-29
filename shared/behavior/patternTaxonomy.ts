import { z } from "zod";

/** Stable pattern identifiers — never derive from free text at runtime. */
export const behaviorPatternIdSchema = z.enum([
  "A_B_ESCAPE_LOOP",
  "A_B_ESCAPE_LOOP_ESCALATING",
  "SEVERITY_RISING",
  "SEVERITY_EASING",
  "HIGH_CONTEXT_TAG_LOAD",
  "LOW_RECOVERY_RATE",
  "HIGH_PROMPT_DEPENDENCY",
  "ENGAGEMENT_GAP",
  "ENGAGEMENT_STEADY",
  "REGULATION_REQUESTS_FREQUENT",
]);

export type BehaviorPatternId = z.infer<typeof behaviorPatternIdSchema>;

export const behaviorPatternSeveritySchema = z.enum(["info", "watch", "action"]);
export type BehaviorPatternSeverity = z.infer<typeof behaviorPatternSeveritySchema>;

export const detectedPatternSchema = z.object({
  patternId: behaviorPatternIdSchema,
  severity: behaviorPatternSeveritySchema,
  confidence: z.number().min(0).max(1),
  title: z.string(),
  summary: z.string(),
  evidence: z.object({
    count: z.number().optional(),
    threshold: z.union([z.number(), z.string()]).optional(),
    windowDays: z.number().int().positive(),
    sampleLabels: z.array(z.string()).optional(),
    /** Stable sub-key for parameterized patterns (e.g. loop rank). */
    instanceKey: z.string().optional(),
  }),
});

export type DetectedPattern = z.infer<typeof detectedPatternSchema>;

export const PATTERN_TAXONOMY_META: Record<
  BehaviorPatternId,
  { category: "trigger" | "severity" | "regulation" | "engagement" | "learning"; label: string }
> = {
  A_B_ESCAPE_LOOP: { category: "trigger", label: "Recurring antecedent → behavior loop" },
  A_B_ESCAPE_LOOP_ESCALATING: { category: "trigger", label: "Escalating antecedent → behavior loop" },
  SEVERITY_RISING: { category: "severity", label: "Rising high-severity frequency" },
  SEVERITY_EASING: { category: "severity", label: "Easing high-severity frequency" },
  HIGH_CONTEXT_TAG_LOAD: { category: "trigger", label: "Context tag linked to intensity" },
  LOW_RECOVERY_RATE: { category: "regulation", label: "Slow return to communication after intensity" },
  HIGH_PROMPT_DEPENDENCY: { category: "learning", label: "Lessons started more than completed" },
  ENGAGEMENT_GAP: { category: "engagement", label: "ABC logged without tablet communication" },
  ENGAGEMENT_STEADY: { category: "engagement", label: "Steady tablet communication" },
  REGULATION_REQUESTS_FREQUENT: { category: "regulation", label: "Frequent regulation mode use" },
};
