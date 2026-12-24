import { z } from "zod";
import type { BehaviorEvent, TabletEvent } from "../../schema";
import type { DetectedPattern, BehaviorPatternId } from "../patternTaxonomy";
import type { RecommendationEngineContext } from "../interventionRules";
import type { RankedIntervention, SuppressionEntry, RecommendationTraceStep } from "../interventionRules";
import type { AnalysisResult } from "../analytics/types";
import type { PatternDetectionMetrics } from "../patternDetection";
import type { AnalyticsConfig } from "../analytics/config";
import type { LearnerProfile } from "../journey/types";
import type { SkillStateMap } from "../journey/skillState";
import { PATTERN_EVIDENCE_META, INTERVENTION_EVIDENCE_META } from "./evidenceMeta";
import type { InterventionId } from "../interventionCatalog";
import { inferenceValidationSchema, type InferenceValidation } from "./inferenceValidation";
import {
  measurementQualitySchema,
  type MeasurementQuality,
} from "./measurementQuality";

export const evidenceLevelSchema = z.enum(["strong", "moderate", "emerging"]);
export type EvidenceLevel = z.infer<typeof evidenceLevelSchema>;

export const eventWindowSchema = z.object({
  windowDays: z.number().int().positive(),
  windowStartMs: z.number(),
  windowEndMs: z.number(),
  recentStartMs: z.number(),
  priorStartMs: z.number(),
});

export type EventWindow = z.infer<typeof eventWindowSchema>;

export const patternInstanceSchema = z.object({
  patternId: z.string(),
  severity: z.enum(["info", "watch", "action"]),
  confidence: z.number().min(0).max(1),
  engineConfidence: z.number().min(0).max(1),
  title: z.string(),
  summary: z.string(),
  evidence: z.record(z.string(), z.unknown()),
  instanceKey: z.string().optional(),
  matchKind: z.enum(["registry", "legacy"]).optional(),
  evidenceLevel: evidenceLevelSchema,
  citationKey: z.string(),
});

export type PatternInstance = z.infer<typeof patternInstanceSchema>;

export const scoredPatternSchema = patternInstanceSchema.extend({
  instanceKey: z.string(),
});

export type ScoredPattern = z.infer<typeof scoredPatternSchema>;

export const patternTraceStepSchema = z.object({
  stage: z.literal("B2"),
  patternId: z.string(),
  instanceKey: z.string(),
  severity: z.enum(["info", "watch", "action"]),
  engineConfidence: z.number(),
  evidenceLevel: evidenceLevelSchema,
  citationKey: z.string(),
  message: z.string(),
});

export const recommendationEngineTraceStepSchema = z.object({
  stage: z.literal("B6"),
  ruleId: z.string(),
  patternIds: z.array(z.string()),
  interventionId: z.string(),
  evidenceLevel: evidenceLevelSchema,
  citationKey: z.string(),
  message: z.string(),
});

export const outcomeImpactSchema = z.object({
  kind: z.enum(["completion_boost", "neglect_cap", "possible_adverse"]),
  interventionId: z.string().optional(),
  patternId: z.string().optional(),
  message: z.string(),
  evidenceCitationKey: z.string().optional(),
});

export type OutcomeImpact = z.infer<typeof outcomeImpactSchema>;

export const behaviorEngineTraceSchema = z.object({
  stageDurationsMs: z.object({
    b1_metrics: z.number().nonnegative(),
    /** @deprecated Use b1_metrics — dual-written for one release window */
    b1_windowing: z.number().nonnegative(),
    b2_patternMatch: z.number().nonnegative(),
    b3_scoring: z.number().nonnegative(),
    b4_inference: z.number().nonnegative(),
    b6_recommendations: z.number().nonnegative(),
    total: z.number().nonnegative(),
  }),
  patternSteps: z.array(patternTraceStepSchema),
  recommendationSteps: z.array(recommendationEngineTraceStepSchema),
  humanSummary: z.string(),
  warnings: z.array(z.string()),
  outcomeImpacts: z.array(outcomeImpactSchema),
  clinicianReviewRequired: z.boolean(),
  possibleAdverse: z.boolean().optional(),
  measurementQuality: measurementQualitySchema,
  /** B5: one result per generated inference (docs/behavior/INFERENCE_STATE_VALIDATION.md). */
  inferenceValidation: z.array(inferenceValidationSchema).optional(),
});

export type BehaviorEngineTrace = z.infer<typeof behaviorEngineTraceSchema>;

export type OutcomeContext = {
  /** Prior snapshot severity high count vs current — for possibleAdverse detection */
  priorSnapshotHighCount?: number;
  currentHighCount?: number;
  /** Interventions completed within 7d mapped to pattern IDs they triggered */
  recentCompletionsByIntervention?: Partial<Record<string, string[]>>;
};

export type PipelineLoadMeta = {
  /** Any input was cut off by the loader's cap (ABC or tablet): a data-quality flag. */
  eventsTruncated: boolean;
  /**
   * The ABC history itself was cut off. Only this makes the BLM abstain (owner review of #278, 2026-11-21): a tablet
   * cap alone is a warning, because every Talk tap is an event and an active Talk user reaches it quickly.
   */
  abcEventsTruncated: boolean;
  eventsLoadedAbc: number;
  eventsInWindowAbc: number;
  eventsLoadedTablet: number;
  eventsInWindowTablet: number;
  /**
   * When true, ABC input includes blm-verify tagged events (verifier-only).
   * Participates in pipeline cache dimensions so ordinary vs verification loads do not collide.
   */
  includeBlmVerification?: boolean;
};

export type PipelineInput = {
  childId: number;
  behaviorEvents: BehaviorEvent[];
  tabletEvents: TabletEvent[];
  windowDays?: number;
  now?: Date;
  config?: Partial<AnalyticsConfig>;
  engineContext?: RecommendationEngineContext;
  outcomeContext?: OutcomeContext;
  learnerProfile?: LearnerProfile | null;
  skillState?: SkillStateMap;
  inferenceRulesPhase4b?: boolean;
  /** Phase B: use matcher registry for registered patterns (default false — legacy path) */
  usePatternRegistry?: boolean;
  /** Phase C: apply outcome feedback to confidence (default false — zero change in Phase A) */
  applyOutcomeFeedback?: boolean;
  /** Per-child revision from child_profiles.behavior_data_revision (cache key). */
  behaviorDataRevision?: number;
  /** Loader truncation metadata; does not change ranking/confidence formulas. */
  loadMeta?: PipelineLoadMeta;
  /**
   * Crisis (safety) evaluation: never abstain and count every logged event, whatever its analysis period. A cut-off
   * ABC history or a baseline tag must not silence crisis detection (review of #278). Measurement quality is still
   * computed and returned. Caregiver recommendations never set this.
   */
  safetyEvaluation?: boolean;
};

export type PipelineResult = {
  childId: number;
  computedAt: string;
  windowDays: number;
  eventWindow: EventWindow;
  metrics: PatternDetectionMetrics;
  patterns: DetectedPattern[];
  scoredPatterns: ScoredPattern[];
  analysis: AnalysisResult;
  recommendations: RankedIntervention[];
  suppressed: SuppressionEntry[];
  recommendationTrace: RecommendationTraceStep[];
  engineTrace: BehaviorEngineTrace;
  clinicianReviewRequired: boolean;
  measurementQuality: MeasurementQuality;
  /** B5: every generated inference with its validation; only permitted ones are in analysis.inferences. */
  inferenceValidation: InferenceValidation[];
  metricsDigest: {
    abcEventCount: number;
    tabletEventCount: number;
    patternCount: number;
    severityCounts?: { low: number; medium: number; high: number };
    eventsTruncated?: boolean;
    eventsLoadedAbc?: number;
    eventsInWindowAbc?: number;
    eventsLoadedTablet?: number;
    eventsInWindowTablet?: number;
  };
};

export function detectedPatternToInstance(
  pattern: DetectedPattern,
  matchKind: "registry" | "legacy" = "legacy",
): PatternInstance {
  const meta = PATTERN_EVIDENCE_META[pattern.patternId as BehaviorPatternId];
  return {
    patternId: pattern.patternId,
    severity: pattern.severity,
    confidence: pattern.confidence,
    engineConfidence: pattern.confidence,
    title: pattern.title,
    summary: pattern.summary,
    evidence: pattern.evidence as Record<string, unknown>,
    instanceKey: pattern.evidence.instanceKey ?? pattern.patternId,
    matchKind,
    evidenceLevel: meta?.evidenceLevel ?? "emerging",
    citationKey: meta?.citationKey ?? "pending_review",
  };
}

/** Map scored pipeline output back to recommendation-layer DetectedPattern. */
export function scoredPatternToDetected(
  scored: ScoredPattern,
  windowDays: number,
): DetectedPattern {
  const evidence = {
    ...(scored.evidence as Record<string, unknown>),
    windowDays,
  };
  return {
    patternId: scored.patternId as BehaviorPatternId,
    severity: scored.severity,
    confidence: scored.engineConfidence,
    title: scored.title,
    summary: scored.summary,
    evidence: evidence as DetectedPattern["evidence"],
  };
}

const DEFAULT_INTERVENTION_META = {
  evidenceLevel: "emerging" as const,
  citationKey: "pending_review",
};

export function interventionEvidenceMeta(interventionId: string) {
  const meta = INTERVENTION_EVIDENCE_META[interventionId as InterventionId];
  return meta ?? DEFAULT_INTERVENTION_META;
}
