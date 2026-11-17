import { z } from "zod";
import type { BehaviorEvent, TabletEvent } from "../schema";
import { computeBehaviorPatterns, type BehaviorPatternSummary } from "../behaviorPatterns";
import { runBehaviorPipeline } from "./engine/pipeline";
import { behaviorEngineTraceSchema } from "./engine/types";
import { measurementQualitySchema } from "./engine/measurementQuality";
import { detectedPatternSchema } from "./patternTaxonomy";
import {
  rankedInterventionSchema,
  suppressionEntrySchema,
  recommendationTraceStepSchema,
  type RecommendationEngineContext,
} from "./interventionRules";
import { evidenceSetSchema } from "../rag/evidence";

export const behaviorRecommendationsSchema = z.object({
  childId: z.number().int().positive(),
  /** C-2 F6: the BLM rule set that produced this response (shared/behavior/rulesetVersion.ts). */
  rulesetVersion: z.string().optional(),
  computedAt: z.string().datetime(),
  windowDays: z.number().int().positive(),
  patterns: z.array(detectedPatternSchema),
  recommendations: z.array(rankedInterventionSchema),
  suppressed: z.array(suppressionEntrySchema),
  trace: z.array(recommendationTraceStepSchema),
  metricsDigest: z.object({
    abcEventCount: z.number().int().nonnegative(),
    tabletEventCount: z.number().int().nonnegative(),
    patternCount: z.number().int().nonnegative(),
    severityCounts: z
      .object({
        low: z.number().int().nonnegative(),
        medium: z.number().int().nonnegative(),
        high: z.number().int().nonnegative(),
      })
      .optional(),
    eventsTruncated: z.boolean().optional(),
    eventsLoadedAbc: z.number().int().nonnegative().optional(),
    eventsInWindowAbc: z.number().int().nonnegative().optional(),
    eventsLoadedTablet: z.number().int().nonnegative().optional(),
    eventsInWindowTablet: z.number().int().nonnegative().optional(),
  }),
  clinicianReviewRequired: z.boolean(),
  measurementQuality: measurementQualitySchema,
  /** Published evidence annotates the BLM result. It never changes selection, eligibility, or order. */
  evidence: evidenceSetSchema.optional(),
  /** Present when requested via ?trace=1 or includeEngineTrace */
  engineTrace: behaviorEngineTraceSchema.optional(),
});

export type BehaviorRecommendations = z.infer<typeof behaviorRecommendationsSchema>;

export function computeBehaviorRecommendations(input: {
  childId: number;
  behaviorEvents: BehaviorEvent[];
  tabletEvents: TabletEvent[];
  windowDays?: number;
  now?: Date;
  engineContext?: RecommendationEngineContext;
  includeEngineTrace?: boolean;
  usePatternRegistry?: boolean;
  applyOutcomeFeedback?: boolean;
}): BehaviorRecommendations {
  const pipelineResult = runBehaviorPipeline({
    childId: input.childId,
    behaviorEvents: input.behaviorEvents,
    tabletEvents: input.tabletEvents,
    windowDays: input.windowDays,
    now: input.now,
    engineContext: input.engineContext,
    usePatternRegistry: input.usePatternRegistry,
    applyOutcomeFeedback: input.applyOutcomeFeedback,
  });

  return behaviorRecommendationsSchema.parse({
    childId: pipelineResult.childId,
    computedAt: pipelineResult.computedAt,
    windowDays: pipelineResult.windowDays,
    patterns: pipelineResult.patterns,
    recommendations: pipelineResult.recommendations,
    suppressed: pipelineResult.suppressed,
    trace: pipelineResult.recommendationTrace,
    metricsDigest: pipelineResult.metricsDigest,
    clinicianReviewRequired: pipelineResult.clinicianReviewRequired,
    measurementQuality: pipelineResult.measurementQuality,
    ...(input.includeEngineTrace ? { engineTrace: pipelineResult.engineTrace } : {}),
  });
}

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
