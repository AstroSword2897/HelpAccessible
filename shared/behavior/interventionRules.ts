import { z } from "zod";
import type { BehaviorPatternId } from "./patternTaxonomy";
import { interventionIdSchema, type InterventionId, INTERVENTION_CATALOG } from "./interventionCatalog";
import type { DetectedPattern } from "./patternTaxonomy";
import { defaultInstructionalSafetyFlags, evaluate } from "@shared/instructional-safety/evaluate";
import { INTERVENTION_STRATEGY_MAP } from "@shared/instructional-safety/strategyMaps";
import { interventionFeedback, type CarePlanEntry } from "./engine/outcomeCalibration";
import { toolkitPriorityOf, toolkitPriorityStatusOf, toolkitPriorityStatusSchema } from "./engine/toolkitPriority";
import { GOAL_TEXT_TEMPLATES } from "./carePlanPatch";
import { behaviorPatternSeveritySchema, type BehaviorPatternSeverity } from "./patternTaxonomy";

export const interventionRuleSchema = z.object({
  interventionId: interventionIdSchema,
  cooldownHours: z.number().int().min(0).max(24 * 30),
  contraindications: z.array(interventionIdSchema).default([]),
  /** Pattern IDs that must not be active for this rule to fire (optional guard). */
  blockedWhenPatterns: z.array(z.string()).optional(),
});

export type InterventionRule = z.infer<typeof interventionRuleSchema>;

/**
 * Deterministic pattern → intervention mapping: which interventions a pattern makes eligible, with each rule's
 * cooldown, contraindications and guards. Importance is not here: it is the intervention's toolkit priority
 * (engine/toolkitPriority.ts, blm-ruleset-10), the same whichever pattern fired.
 */
export const PATTERN_INTERVENTION_MAP: Record<BehaviorPatternId, InterventionRule[]> = {
  A_B_HIGH_CORRELATION: [
    {
      interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
      cooldownHours: 24,
      contraindications: [],
    },
    {
      interventionId: "PAIR_ESCAPE_LOOP_WITH_REQUESTING",
      cooldownHours: 12,
      contraindications: [],
    },
  ],
  A_B_HIGH_CORRELATION_ESCALATING: [
    {
      interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
      cooldownHours: 12,
      contraindications: [],
    },
    {
      interventionId: "PREPARE_QUIET_SPACE",
      cooldownHours: 12,
      contraindications: [],
    },
    {
      interventionId: "PAIR_ESCAPE_LOOP_WITH_REQUESTING",
      cooldownHours: 12,
      contraindications: [],
    },
  ],
  SEVERITY_RISING: [
    {
      interventionId: "REDUCE_TABLET_COMPLEXITY",
      cooldownHours: 24,
      contraindications: ["START_SHORT_LEARN_LESSON"],
    },
    {
      interventionId: "ENABLE_REGULATION_MODE",
      cooldownHours: 12,
      contraindications: [],
    },
    {
      interventionId: "LOG_ABC_WITH_CONTEXT_TAGS",
      cooldownHours: 6,
      contraindications: [],
    },
  ],
  SEVERITY_EASING: [
    {
      interventionId: "CELEBRATE_STEADY_COMMUNICATION",
      cooldownHours: 48,
      contraindications: [],
    },
  ],
  HIGH_CONTEXT_TAG_LOAD: [
    {
      interventionId: "REVIEW_SENSORY_ENVIRONMENT",
      cooldownHours: 24,
      contraindications: [],
    },
    {
      interventionId: "LOG_ABC_WITH_CONTEXT_TAGS",
      cooldownHours: 12,
      contraindications: [],
    },
  ],
  LOW_RECOVERY_RATE: [
    {
      interventionId: "PREPARE_QUIET_SPACE",
      cooldownHours: 24,
      contraindications: [],
    },
    {
      interventionId: "ENABLE_REGULATION_MODE",
      cooldownHours: 12,
      contraindications: [],
    },
    {
      interventionId: "PRACTICE_COMMUNICATION_PHRASES",
      cooldownHours: 12,
      contraindications: [],
    },
  ],
  HIGH_PROMPT_DEPENDENCY: [
    {
      interventionId: "START_SHORT_LEARN_LESSON",
      cooldownHours: 24,
      contraindications: ["REDUCE_TABLET_COMPLEXITY"],
      blockedWhenPatterns: ["SEVERITY_RISING"],
    },
    {
      interventionId: "REDUCE_TABLET_COMPLEXITY",
      cooldownHours: 24,
      contraindications: [],
      blockedWhenPatterns: [],
    },
  ],
  ENGAGEMENT_GAP: [],
  INTERACTION_DATA_GAP: [],
  ENGAGEMENT_STEADY: [
    {
      interventionId: "CELEBRATE_STEADY_COMMUNICATION",
      cooldownHours: 48,
      contraindications: [],
    },
  ],
  REGULATION_REQUESTS_FREQUENT: [
    {
      interventionId: "ENABLE_REGULATION_MODE",
      cooldownHours: 24,
      contraindications: [],
    },
    {
      interventionId: "REVIEW_SENSORY_ENVIRONMENT",
      cooldownHours: 24,
      contraindications: [],
    },
  ],
  // V1-18 (owner, 2026-12-23): support requests on Talk lead to practising requests.
  SUPPORT_REQUESTS_FREQUENT: [
    {
      interventionId: "PRACTICE_COMMUNICATION_PHRASES",
      cooldownHours: 24,
      contraindications: [],
    },
  ],
};

export const recommendationTraceStepSchema = z.object({
  ruleId: z.string(),
  patternId: z.string(),
  interventionId: interventionIdSchema,
  message: z.string(),
});

/** C-2 §3.1: feedback for one intervention, from its own records only (outcomeCalibration.ts). ADR-019: one definition. */
export { interventionFeedbackSchema } from "./feedbackContract";
import { interventionFeedbackSchema } from "./feedbackContract";

export const rankedInterventionSchema = z.object({
  interventionId: interventionIdSchema,
  rank: z.number().int().positive(),
  /** Since blm-ruleset-10: equals toolkitPriority. Never includes urgency, confidence or outcome feedback. */
  effectivePriority: z.number(),
  /** The intervention's canonical importance (lower is more important); see engine/toolkitPriority.ts. */
  toolkitPriority: z.number().optional(),
  /** "unconfirmed" values are provisional implementation defaults, not clinically validated. */
  toolkitPriorityStatus: toolkitPriorityStatusSchema.optional(),
  /** Most urgent severity among the triggering patterns. Tie-break only. */
  urgency: behaviorPatternSeveritySchema.optional(),
  /** Highest confidence among the triggering patterns (evidence quality). Tie-break only. */
  confidence: z.number().min(0).max(1).optional(),
  /** Outcome-feedback ordering weight (stalled +25, else 0; 0 with feedback off). Tie-break only. */
  feedbackAdjustment: z.number().optional(),
  title: z.string(),
  caregiverAction: z.string(),
  href: z.string(),
  triggeredByPatterns: z.array(z.string()),
  trace: z.array(recommendationTraceStepSchema),
  strategyId: z.string().nullable().optional(),
  evidenceTier: z.string().optional(),
  reviewState: z.string().optional(),
  eligible: z.boolean().optional(),
  applied: z.literal(false).optional(),
  requiresHumanReview: z.boolean().optional(),
  reason: z.string().optional(),
  feedback: interventionFeedbackSchema.optional(),
});

export const suppressionEntrySchema = z.object({
  interventionId: interventionIdSchema,
  reason: z.enum(["cooldown", "contraindication", "blocked_by_pattern"]),
  detail: z.string(),
  until: z.string().datetime().optional(),
});

export type RankedIntervention = z.infer<typeof rankedInterventionSchema>;
export type SuppressionEntry = z.infer<typeof suppressionEntrySchema>;
export type RecommendationTraceStep = z.infer<typeof recommendationTraceStepSchema>;

export type RecommendationEngineContext = {
  /** ISO timestamps of when each intervention was last completed. */
  lastCompletedAtByIntervention?: Partial<Record<InterventionId, string>>;
  /**
   * Times each intervention appeared in outcome snapshots within the rolling window. Snapshots list the
   * whole recommendation list at each apply, so this is not a per-intervention apply count; since C-2 it
   * no longer affects ranking (the Crisis Engine reads snapshots itself).
   */
  recommendationCountsSince28d?: Partial<Record<InterventionId, number>>;
  /** C-2 §3.1: each intervention's active care-plan item (goal, when added, review date). */
  carePlanByIntervention?: Partial<Record<InterventionId, CarePlanEntry>>;
  /** Completion rows within the rolling window. */
  completionCountsSince28d?: Partial<Record<InterventionId, number>>;
  now?: Date;
};

/** This intervention's own records only (C-1 F1): never another intervention's applies or completions. */
function feedbackFor(interventionId: InterventionId, context: RecommendationEngineContext | undefined, now: Date) {
  return interventionFeedback({
    carePlan: context?.carePlanByIntervention?.[interventionId],
    lastCompletedAt: context?.lastCompletedAtByIntervention?.[interventionId],
    templateGoal: GOAL_TEXT_TEMPLATES[interventionId],
    now,
  });
}

type Candidate = {
  interventionId: InterventionId;
  toolkitPriority: number;
  urgency: BehaviorPatternSeverity;
  confidence: number;
  feedbackAdjustment: number;
  triggeredByPatterns: Set<string>;
  trace: RecommendationTraceStep[];
};

/** Most urgent first. Urgency is a tie-break, never part of importance (docs/behavior/TOOLKIT_PRIORITY.md). */
const URGENCY_RANK: Readonly<Record<BehaviorPatternSeverity, number>> = { action: 0, watch: 1, info: 2 };

/**
 * blm-ruleset-10 order: toolkit priority (importance) first; urgency, confidence, outcome feedback and id only break
 * ties, so a change in any of them can never move an intervention above a more important one.
 */
export function compareCandidates(
  a: Pick<Candidate, "interventionId" | "toolkitPriority" | "urgency" | "confidence" | "feedbackAdjustment">,
  b: Pick<Candidate, "interventionId" | "toolkitPriority" | "urgency" | "confidence" | "feedbackAdjustment">,
): number {
  return (
    a.toolkitPriority - b.toolkitPriority ||
    URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] ||
    b.confidence - a.confidence ||
    a.feedbackAdjustment - b.feedbackAdjustment ||
    a.interventionId.localeCompare(b.interventionId)
  );
}

function hoursSince(iso: string | undefined, nowMs: number): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return null;
  return (nowMs - ms) / (60 * 60 * 1000);
}

export function evaluateInterventionRecommendations(input: {
  patterns: DetectedPattern[];
  context?: RecommendationEngineContext;
  maxRecommendations?: number;
  /** C-2 §3.1: per-intervention outcome feedback (caregiver path). Off: no adjustment, no feedback. */
  applyOutcomeFeedback?: boolean;
}): {
  recommendations: RankedIntervention[];
  suppressed: SuppressionEntry[];
  trace: RecommendationTraceStep[];
} {
  const now = input.context?.now ?? new Date();
  const nowMs = now.getTime();
  const activePatternIds = new Set(input.patterns.map((p) => p.patternId));
  const max = input.maxRecommendations ?? 6;

  const candidateMap = new Map<InterventionId, Candidate>();
  const suppressed: SuppressionEntry[] = [];
  const globalTrace: RecommendationTraceStep[] = [];

  for (const pattern of input.patterns) {
    const rules = PATTERN_INTERVENTION_MAP[pattern.patternId] ?? [];
    for (const rule of rules) {
      const ruleId = `${pattern.patternId}→${rule.interventionId}`;

      if ((rule.blockedWhenPatterns ?? []).some((id) => activePatternIds.has(id as BehaviorPatternId))) {
        suppressed.push({
          interventionId: rule.interventionId,
          reason: "blocked_by_pattern",
          detail: `Blocked while ${(rule.blockedWhenPatterns ?? []).join(", ")} is active (rule ${ruleId})`,
        });
        globalTrace.push({
          ruleId,
          patternId: pattern.patternId,
          interventionId: rule.interventionId,
          message: `Suppressed: blocked by co-active pattern guard`,
        });
        continue;
      }

      const lastCompleted = input.context?.lastCompletedAtByIntervention?.[rule.interventionId];
      const hours = hoursSince(lastCompleted, nowMs);
      if (hours != null && hours < rule.cooldownHours) {
        const until = new Date(nowMs + (rule.cooldownHours - hours) * 60 * 60 * 1000).toISOString();
        suppressed.push({
          interventionId: rule.interventionId,
          reason: "cooldown",
          detail: `Cooldown ${rule.cooldownHours}h; last completed ${hours.toFixed(1)}h ago`,
          until,
        });
        globalTrace.push({
          ruleId,
          patternId: pattern.patternId,
          interventionId: rule.interventionId,
          message: `Suppressed: cooldown (${rule.cooldownHours}h)`,
        });
        continue;
      }

      // Toolkit priority is the importance; urgency, confidence and feedback are separate attributes (tie-breaks).
      const toolkitPriority = toolkitPriorityOf(rule.interventionId);
      const feedback = input.applyOutcomeFeedback ? feedbackFor(rule.interventionId, input.context, now) : undefined;
      const feedbackAdjustment = feedback?.priorityAdjustment ?? 0;

      const stalledNote =
        feedback?.feedback.status === "stalled"
          ? ` (stalled: review date ${feedback.feedback.nextReviewAt} passed with no completion since it was added; placed after equal-priority interventions to review what is in the way)`
          : "";
      const step: RecommendationTraceStep = {
        ruleId,
        patternId: pattern.patternId,
        interventionId: rule.interventionId,
        message: `Matched pattern ${pattern.patternId} (severity=${pattern.severity}, confidence=${pattern.confidence.toFixed(2)}) → toolkit priority ${toolkitPriority} (${toolkitPriorityStatusOf(rule.interventionId)})${stalledNote}`,
      };
      globalTrace.push(step);

      const existing = candidateMap.get(rule.interventionId);
      if (existing) {
        existing.triggeredByPatterns.add(pattern.patternId);
        existing.trace.push(step);
        if (URGENCY_RANK[pattern.severity] < URGENCY_RANK[existing.urgency]) existing.urgency = pattern.severity;
        existing.confidence = Math.max(existing.confidence, pattern.confidence);
      } else {
        candidateMap.set(rule.interventionId, {
          interventionId: rule.interventionId,
          toolkitPriority,
          urgency: pattern.severity,
          confidence: pattern.confidence,
          feedbackAdjustment,
          triggeredByPatterns: new Set([pattern.patternId]),
          trace: [step],
        });
      }
    }
  }

  const candidates = Array.from(candidateMap.values());
  const selectedIds = new Set<InterventionId>();

  const recommendations: RankedIntervention[] = [];
  const sorted = candidates.sort(compareCandidates);

  for (const candidate of sorted) {
    if (recommendations.length >= max) break;

    const blockedByContra = sorted.some((other) => {
      if (other.interventionId === candidate.interventionId) return false;
      if (!selectedIds.has(other.interventionId)) return false;
      const otherRules = Object.values(PATTERN_INTERVENTION_MAP)
        .flat()
        .filter((r) => r.interventionId === other.interventionId);
      return otherRules.some((r) => r.contraindications.includes(candidate.interventionId));
    });

    const selfRules = Object.values(PATTERN_INTERVENTION_MAP)
      .flat()
      .filter((r) => r.interventionId === candidate.interventionId);
    const contraBlocked = Array.from(selectedIds).some((selectedId) =>
      selfRules.some((r) => r.contraindications.includes(selectedId)),
    );

    if (blockedByContra || contraBlocked) {
      suppressed.push({
        interventionId: candidate.interventionId,
        reason: "contraindication",
        detail: "Conflicts with a higher-priority selected intervention",
      });
      continue;
    }

    const catalog = INTERVENTION_CATALOG[candidate.interventionId];
    selectedIds.add(candidate.interventionId);
    const strategyId = INTERVENTION_STRATEGY_MAP[candidate.interventionId];
    const decision = evaluate(
      {
        source: "behavior_intervention",
        actionId: candidate.interventionId,
        strategyId: strategyId ?? undefined,
        payload: { interventionId: candidate.interventionId },
      },
      {
        childId: 0,
        flags: defaultInstructionalSafetyFlags(),
        choiceLimitCap: 4,
        learnerOptIn: false,
      },
    );
    recommendations.push({
      interventionId: candidate.interventionId,
      rank: recommendations.length + 1,
      effectivePriority: candidate.toolkitPriority,
      toolkitPriority: candidate.toolkitPriority,
      toolkitPriorityStatus: toolkitPriorityStatusOf(candidate.interventionId),
      urgency: candidate.urgency,
      confidence: candidate.confidence,
      feedbackAdjustment: candidate.feedbackAdjustment,
      title: catalog.title,
      caregiverAction: catalog.caregiverAction,
      href: catalog.href,
      triggeredByPatterns: Array.from(candidate.triggeredByPatterns),
      trace: candidate.trace,
      strategyId: decision.strategyId,
      evidenceTier: decision.evidenceTier,
      reviewState: decision.reviewState,
      eligible: decision.eligible,
      applied: false,
      requiresHumanReview: true,
      reason: decision.reason,
      ...(input.applyOutcomeFeedback
        ? { feedback: feedbackFor(candidate.interventionId, input.context, now).feedback }
        : {}),
    });
  }

  return { recommendations, suppressed: finalizeSuppressions(suppressed, selectedIds), trace: globalTrace };
}

/**
 * M12 (docs/behavior/BLM_MEASUREMENT_FIXES.md): one entry per (intervention, reason), and none for an intervention that
 * was emitted through another path. Which path wins (the shortest cooldown) is unchanged until the owner decides.
 */
function finalizeSuppressions(entries: SuppressionEntry[], emitted: ReadonlySet<InterventionId>): SuppressionEntry[] {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    if (emitted.has(entry.interventionId)) return false;
    const key = `${entry.interventionId}:${entry.reason}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
