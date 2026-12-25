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
  /** TRIG-1: the situation tag a repeated trigger was grouped by; its sampleLabels are then the newest entry. */
  situationTag: z.string().optional(),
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

/** Legacy insight categories for API consumers (ABC Log, visit packet). */
export const LEGACY_INSIGHT_CATEGORY_BY_PATTERN: Record<
  BehaviorPatternId,
  "trigger_loop" | "severity_trend" | "regulation" | "engagement" | "context" | "data_quality"
> = {
  A_B_HIGH_CORRELATION: "trigger_loop",
  A_B_HIGH_CORRELATION_ESCALATING: "trigger_loop",
  SEVERITY_RISING: "severity_trend",
  SEVERITY_EASING: "severity_trend",
  HIGH_CONTEXT_TAG_LOAD: "context",
  LOW_RECOVERY_RATE: "regulation",
  HIGH_PROMPT_DEPENDENCY: "engagement",
  ENGAGEMENT_GAP: "data_quality",
  INTERACTION_DATA_GAP: "data_quality",
  ENGAGEMENT_STEADY: "engagement",
  REGULATION_REQUESTS_FREQUENT: "regulation",
};

/** Pattern-specific evidence fields (all patterns share windowDays; others vary by patternId). */
export type PatternEvidence =
  | {
      kind: "correlation";
      count: number;
      threshold: number;
      windowDays: number;
      sampleLabels: string[];
      antecedents: string[];
      instanceKey: string;
    }
  | {
      kind: "severity_trend";
      count: number;
      windowDays: number;
      highRate?: number;
      priorHighRate?: number;
      rawHighCount?: number;
      priorRawHighCount?: number;
      totalCount?: number;
      priorTotalCount?: number;
      threshold?: number | string;
    }
  | {
      kind: "context_tag";
      count: number;
      threshold: number;
      windowDays: number;
      sampleLabels: string[];
      instanceKey: string;
    }
  | {
      kind: "recovery";
      count: number;
      threshold: number;
      windowDays: number;
      recoveryRate?: number;
      medianRecoveryMs?: number;
      unrecoveredCount?: number;
      recoveryConfidence?: "low" | "medium" | "high";
      recoveryConfidenceRuleId?: string;
      recoveryConfidenceRationale?: string;
    }
  | {
      kind: "tablet_engagement";
      count: number;
      threshold: number;
      windowDays: number;
    }
  | {
      kind: "data_gap";
      count: number;
      threshold: number;
      windowDays: number;
      nearMissLookback: boolean;
    };

export const PATTERN_TAXONOMY_META: Record<
  BehaviorPatternId,
  { category: "trigger" | "severity" | "regulation" | "engagement" | "learning" | "data_quality"; label: string }
> = {
  A_B_HIGH_CORRELATION: { category: "trigger", label: "Same before-and-behavior entry logged repeatedly" },
  A_B_HIGH_CORRELATION_ESCALATING: {
    category: "trigger",
    label: "Same before-and-behavior entry logged repeatedly, often rated high",
  },
  SEVERITY_RISING: { category: "severity", label: "Rising high-severity frequency" },
  SEVERITY_EASING: { category: "severity", label: "Easing high-severity frequency" },
  HIGH_CONTEXT_TAG_LOAD: { category: "trigger", label: "Context tag linked to intensity" },
  LOW_RECOVERY_RATE: { category: "regulation", label: "Talk use after logged hard moments" },
  HIGH_PROMPT_DEPENDENCY: { category: "learning", label: "Lessons started more than completed" },
  ENGAGEMENT_GAP: { category: "data_quality", label: "Tablet and ABC logs do not overlap in this window" },
  INTERACTION_DATA_GAP: { category: "data_quality", label: "Tablet and ABC logs do not overlap in this window" },
  ENGAGEMENT_STEADY: { category: "engagement", label: "Steady Talk use on the tablet" },
  REGULATION_REQUESTS_FREQUENT: { category: "regulation", label: "Calm break opened often" },
};

/**
 * What each pattern means, in a caregiver's words, on every caregiver screen: pattern alerts, suggestion cards and the
 * ABC Log (owner decision 2026-10-27). Never the pattern id or the clinical label above. One entry per id, so a new
 * pattern can't ship without one.
 */
export const PATTERN_PLAIN_NAMES: Record<BehaviorPatternId, string> = {
  A_B_HIGH_CORRELATION: "you have logged the same thing happening before a hard moment several times",
  A_B_HIGH_CORRELATION_ESCALATING: "you have logged the same thing happening before a hard moment several times, and you rated many of those moments high",
  SEVERITY_RISING: "more of the moments you logged were high intensity",
  SEVERITY_EASING: "fewer of the moments you logged were high intensity",
  HIGH_CONTEXT_TAG_LOAD: "one of your context tags often comes with high-intensity moments",
  LOW_RECOVERY_RATE: "after hard moments you logged, Talk on the tablet often was not used again within a day",
  HIGH_PROMPT_DEPENDENCY: "lessons are often started but not finished",
  ENGAGEMENT_GAP: "the moments you logged and the tablet use happened at different times",
  INTERACTION_DATA_GAP: "the moments you logged and the tablet use happened at different times",
  ENGAGEMENT_STEADY: "Talk on the tablet was used steadily",
  REGULATION_REQUESTS_FREQUENT: "the calm break on the tablet was opened several times",
};

const UNKNOWN_PATTERN_NAME = "a pattern in the moments you logged";

/** The plain name for a pattern id; an unknown or missing id gets a neutral phrase, never the id itself. */
export function patternPlainName(id: unknown): string {
  return typeof id === "string" && Object.hasOwn(PATTERN_PLAIN_NAMES, id)
    ? PATTERN_PLAIN_NAMES[id as BehaviorPatternId]
    : UNKNOWN_PATTERN_NAME;
}

/** Legacy IDs stored in historical snapshots — map to current taxonomy on read. */
export const LEGACY_PATTERN_ID_ALIASES: Record<string, BehaviorPatternId> = {
  A_B_ESCAPE_LOOP: "A_B_HIGH_CORRELATION",
  A_B_ESCAPE_LOOP_ESCALATING: "A_B_HIGH_CORRELATION_ESCALATING",
  ENGAGEMENT_GAP: "INTERACTION_DATA_GAP",
};

export function normalizePatternId(id: string): BehaviorPatternId | null {
  const aliased = LEGACY_PATTERN_ID_ALIASES[id] ?? id;
  const parsed = behaviorPatternIdSchema.safeParse(aliased);
  return parsed.success ? parsed.data : null;
}

/**
 * M7 (docs/behavior/BLM_MEASUREMENT_FIXES.md): what an A→B entry pattern measured. The caregiver recorded the
 * antecedent as what happened before; the pipeline counts repeated entries and checks neither order nor consequence.
 */
export function antecedentBehaviorSummary(input: {
  antecedent: string;
  behavior: string;
  count: number;
  windowDays: number;
  highPercent?: number;
  situationTag?: string;
}): string {
  const high = input.highPercent != null ? `; ${input.highPercent}% rated high` : "";
  if (input.situationTag) {
    // TRIG-1: the entries share a tag, not their wording, so name the tag and give the newest entry as the example.
    return `Logged ${input.count} times in ${input.windowDays} days, each tagged "${input.situationTag}", before a hard moment (most recently "${input.antecedent}" before "${input.behavior}")${high}. This counts entries; it does not show why it happens.`;
  }
  return `Logged ${input.count} times in ${input.windowDays} days with "${input.antecedent}" noted as what happened before "${input.behavior}"${high}. This counts entries; it does not show why it happens.`;
}

/** M5 (docs/behavior/BLM_MEASUREMENT_FIXES.md): what LOW_RECOVERY_RATE measured: Talk taps after logged high-intensity moments, nothing about how the child felt. */
export function talkAfterHardMomentsSummary(input: {
  matchedCount: number;
  totalHighEvents: number;
  unmatchedCount: number;
  medianGapMinutes: number | null;
  windowHours: number;
  note?: string | null;
}): string {
  const median = input.medianGapMinutes != null ? `; median gap ~${input.medianGapMinutes} min when Talk was used` : "";
  const note = input.note ? ` (${input.note})` : "";
  return `${input.matchedCount} of ${input.totalHighEvents} logged hard moments were followed by Talk use within ${input.windowHours} hours; ${input.unmatchedCount} were not${median}${note}. This does not show how your child felt or when they calmed down.`;
}
