import { z } from "zod";
import type { BehaviorPatternId } from "./patternTaxonomy";
import { interventionIdSchema, type InterventionId, INTERVENTION_CATALOG } from "./interventionCatalog";
import type { DetectedPattern } from "./patternTaxonomy";
import { defaultInstructionalSafetyFlags, evaluate } from "@shared/instructional-safety/evaluate";
import { INTERVENTION_STRATEGY_MAP } from "@shared/instructional-safety/strategyMaps";

export const interventionRuleSchema = z.object({
  interventionId: interventionIdSchema,
  /** Lower number = higher priority when merging duplicates. */
  basePriority: z.number().int().min(0).max(1000),
  cooldownHours: z.number().int().min(0).max(24 * 30),
  contraindications: z.array(interventionIdSchema).default([]),
  /** Pattern IDs that must not be active for this rule to fire (optional guard). */
  blockedWhenPatterns: z.array(z.string()).optional(),
});

export type InterventionRule = z.infer<typeof interventionRuleSchema>;

/** Deterministic pattern → intervention mapping. */
export const PATTERN_INTERVENTION_MAP: Record<BehaviorPatternId, InterventionRule[]> = {
  A_B_HIGH_CORRELATION: [
    {
      interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
      basePriority: 100,
      cooldownHours: 24,
      contraindications: [],
    },
    {
      interventionId: "PAIR_ESCAPE_LOOP_WITH_REQUESTING",
      basePriority: 120,
      cooldownHours: 12,
      contraindications: [],
    },
  ],
  A_B_HIGH_CORRELATION_ESCALATING: [
    {
      interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
      basePriority: 50,
      cooldownHours: 12,
      contraindications: [],
    },
    {
      interventionId: "PREPARE_QUIET_SPACE",
      basePriority: 60,
      cooldownHours: 12,
      contraindications: [],
    },
    {
      interventionId: "PAIR_ESCAPE_LOOP_WITH_REQUESTING",
      basePriority: 70,
      cooldownHours: 12,
      contraindications: [],
    },
  ],
  SEVERITY_RISING: [
    {
      interventionId: "REDUCE_TABLET_COMPLEXITY",
      basePriority: 40,
      cooldownHours: 24,
      contraindications: ["START_SHORT_LEARN_LESSON"],
    },
    {
      interventionId: "ENABLE_REGULATION_MODE",
      basePriority: 50,
      cooldownHours: 12,
      contraindications: [],
    },
    {
      interventionId: "LOG_ABC_WITH_CONTEXT_TAGS",
      basePriority: 80,
      cooldownHours: 6,
      contraindications: [],
    },
  ],
  SEVERITY_EASING: [
    {
      interventionId: "CELEBRATE_STEADY_COMMUNICATION",
      basePriority: 200,
      cooldownHours: 48,
      contraindications: [],
    },
  ],
  HIGH_CONTEXT_TAG_LOAD: [
    {
      interventionId: "REVIEW_SENSORY_ENVIRONMENT",
      basePriority: 90,
      cooldownHours: 24,
      contraindications: [],
    },
    {
      interventionId: "LOG_ABC_WITH_CONTEXT_TAGS",
      basePriority: 100,
      cooldownHours: 12,
      contraindications: [],
    },
  ],
  LOW_RECOVERY_RATE: [
    {
      interventionId: "PREPARE_QUIET_SPACE",
      basePriority: 55,
      cooldownHours: 24,
      contraindications: [],
    },
    {
      interventionId: "ENABLE_REGULATION_MODE",
      basePriority: 65,
      cooldownHours: 12,
      contraindications: [],
    },
    {
      interventionId: "PRACTICE_COMMUNICATION_PHRASES",
      basePriority: 110,
      cooldownHours: 12,
      contraindications: [],
    },
  ],
  HIGH_PROMPT_DEPENDENCY: [
    {
      interventionId: "START_SHORT_LEARN_LESSON",
      basePriority: 85,
      cooldownHours: 24,
      contraindications: ["REDUCE_TABLET_COMPLEXITY"],
      blockedWhenPatterns: ["SEVERITY_RISING"],
    },
    {
      interventionId: "REDUCE_TABLET_COMPLEXITY",
      basePriority: 95,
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
      basePriority: 220,
      cooldownHours: 48,
      contraindications: [],
    },
  ],
  REGULATION_REQUESTS_FREQUENT: [
    {
      interventionId: "ENABLE_REGULATION_MODE",
      basePriority: 130,
      cooldownHours: 24,
      contraindications: [],
    },
    {
      interventionId: "REVIEW_SENSORY_ENVIRONMENT",
      basePriority: 140,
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

export const rankedInterventionSchema = z.object({
  interventionId: interventionIdSchema,
  rank: z.number().int().positive(),
  effectivePriority: z.number(),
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
  /** Times each intervention appeared in outcome snapshots within the rolling window. */
  recommendationCountsSince28d?: Partial<Record<InterventionId, number>>;
  /** Completion rows within the rolling window. */
  completionCountsSince28d?: Partial<Record<InterventionId, number>>;
  now?: Date;
};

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
}): {
  recommendations: RankedIntervention[];
  suppressed: SuppressionEntry[];
  trace: RecommendationTraceStep[];
} {
  const now = input.context?.now ?? new Date();
  const nowMs = now.getTime();
  const activePatternIds = new Set(input.patterns.map((p) => p.patternId));
  const max = input.maxRecommendations ?? 6;

  const candidateMap = new Map<
    InterventionId,
    {
      interventionId: InterventionId;
      effectivePriority: number;
      triggeredByPatterns: Set<string>;
      trace: RecommendationTraceStep[];
    }
  >();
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

      const severityBoost =
        pattern.severity === "action" ? 0 : pattern.severity === "watch" ? 15 : 30;
      const confidenceBoost = Math.round((1 - pattern.confidence) * 10);
      const timesRecommended =
        input.context?.recommendationCountsSince28d?.[rule.interventionId] ?? 0;
      const timesCompleted =
        input.context?.completionCountsSince28d?.[rule.interventionId] ?? 0;
      const escalationBoost =
        timesRecommended >= 3 && timesCompleted === 0 ? -25 : 0;
      const effectivePriority =
        rule.basePriority + severityBoost + confidenceBoost + escalationBoost;

      const step: RecommendationTraceStep = {
        ruleId,
        patternId: pattern.patternId,
        interventionId: rule.interventionId,
        message: `Matched pattern ${pattern.patternId} (severity=${pattern.severity}, confidence=${pattern.confidence.toFixed(2)}) → priority ${effectivePriority}`,
      };
      globalTrace.push(step);

      const existing = candidateMap.get(rule.interventionId);
      if (existing) {
        existing.triggeredByPatterns.add(pattern.patternId);
        existing.trace.push(step);
        existing.effectivePriority = Math.min(existing.effectivePriority, effectivePriority);
      } else {
        candidateMap.set(rule.interventionId, {
          interventionId: rule.interventionId,
          effectivePriority,
          triggeredByPatterns: new Set([pattern.patternId]),
          trace: [step],
        });
      }
    }
  }

  const candidates = Array.from(candidateMap.values());
  const selectedIds = new Set<InterventionId>();

  const recommendations: RankedIntervention[] = [];
  const sorted = candidates.sort((a, b) => a.effectivePriority - b.effectivePriority);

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
      effectivePriority: candidate.effectivePriority,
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
    });
  }

  return { recommendations, suppressed, trace: globalTrace };
}
