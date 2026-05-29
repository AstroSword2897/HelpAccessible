import { z } from "zod";
import type { BehaviorEvent, TabletEvent } from "../schema";
import { computeBehaviorPatterns, type BehaviorPatternSummary } from "../behaviorPatterns";
import { detectBehaviorPatterns, computePatternMetrics } from "./patternDetection";
import { detectedPatternSchema } from "./patternTaxonomy";
import {
  evaluateInterventionRecommendations,
  rankedInterventionSchema,
  suppressionEntrySchema,
  recommendationTraceStepSchema,
  type RecommendationEngineContext,
} from "./interventionRules";

export const behaviorRecommendationsSchema = z.object({
  childId: z.number().int().positive(),
  computedAt: z.string().datetime(),
  windowDays: z.number().int().positive(),
  patterns: z.array(detectedPatternSchema),
  recommendations: z.array(rankedInterventionSchema),
  suppressed: z.array(suppressionEntrySchema),
  trace: z.array(recommendationTraceStepSchema),
  /** Snapshot metrics used for deterministic replay/debug. */
  metricsDigest: z.object({
    abcEventCount: z.number().int().nonnegative(),
    tabletEventCount: z.number().int().nonnegative(),
    patternCount: z.number().int().nonnegative(),
  }),
});

export type BehaviorRecommendations = z.infer<typeof behaviorRecommendationsSchema>;

export function computeBehaviorRecommendations(input: {
  childId: number;
  behaviorEvents: BehaviorEvent[];
  tabletEvents: TabletEvent[];
  windowDays?: number;
  now?: Date;
  engineContext?: RecommendationEngineContext;
}): BehaviorRecommendations {
  const windowDays = input.windowDays ?? 28;
  const now = input.now ?? new Date();

  const metrics = computePatternMetrics({
    behaviorEvents: input.behaviorEvents,
    tabletEvents: input.tabletEvents,
    windowDays,
    now,
  });
  const patterns = detectBehaviorPatterns(metrics);
  const { recommendations, suppressed, trace } = evaluateInterventionRecommendations({
    patterns,
    context: { ...input.engineContext, now },
  });

  return behaviorRecommendationsSchema.parse({
    childId: input.childId,
    computedAt: now.toISOString(),
    windowDays,
    patterns,
    recommendations,
    suppressed,
    trace,
    metricsDigest: {
      abcEventCount: metrics.abcEventCount,
      tabletEventCount:
        input.tabletEvents.filter((e) => {
          const ms = new Date(String(e.occurredAt ?? "")).getTime();
          const start = now.getTime() - windowDays * 24 * 60 * 60 * 1000;
          return Number.isFinite(ms) && ms >= start && ms <= now.getTime();
        }).length,
      patternCount: patterns.length,
    },
  });
}

/** Compose full pattern summary (analytics) + recommendations (action layer). */
export function computeBehaviorActionModel(input: {
  childId: number;
  behaviorEvents: BehaviorEvent[];
  tabletEvents: TabletEvent[];
  windowDays?: number;
  now?: Date;
  engineContext?: RecommendationEngineContext;
}): {
  patterns: BehaviorPatternSummary;
  recommendations: BehaviorRecommendations;
} {
  const patterns = computeBehaviorPatterns(input);
  const recommendations = computeBehaviorRecommendations(input);
  return { patterns, recommendations };
}
