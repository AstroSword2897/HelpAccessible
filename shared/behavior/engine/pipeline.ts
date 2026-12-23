import type { Inference } from "../analytics/types";
import type { BehaviorEngineTrace, PipelineInput, PipelineResult, ScoredPattern } from "./types";
import {
  interventionEvidenceMeta,
  scoredPatternToDetected,
} from "./types";
import { computeWindowBounds } from "../windowing";
import { mergeAnalyticsConfig } from "../analytics/config";
import { computePatternMetrics } from "../patternDetection";
import { detectPatternsWithRegistryDetailed } from "./matchers/registry";
import {
  generateInferences,
  computePromptLevelDistribution,
  enableInferenceRulesPhase4b,
  INFERENCE_RULES,
} from "../inferenceEngine";
import { evaluateInterventionRecommendations } from "../interventionRules";
import { scorePatterns } from "./scorePatterns";
import { detectPossibleAdverse } from "./outcomeCalibration";
import { PATTERN_EVIDENCE_META, INTERVENTION_EVIDENCE_META } from "./evidenceMeta";
import { isLearnerProfileComplete } from "../learnerProfileSchema";
import { resolveWindowDays } from "./resolveWindowDays";
import {
  buildPipelineWarnings,
  serializePipelineWarnings,
} from "./warningCodes";
import { computeClinicianReviewRequired } from "./clinicianReview";
import { evaluateMeasurementQuality } from "./measurementQuality";
import {
  summarizeInferenceValidation,
  validateInferences,
  type InferenceValidation,
} from "./inferenceValidation";

const SEVERITY_RANK: Record<ScoredPattern["severity"], number> = {
  action: 3,
  watch: 2,
  info: 1,
};

function compareScoredPatterns(a: ScoredPattern, b: ScoredPattern): number {
  const rankDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
  if (rankDiff !== 0) return rankDiff;
  const confDiff = b.engineConfidence - a.engineConfidence;
  if (confDiff !== 0) return confDiff;
  return a.title.localeCompare(b.title, "en");
}

function pickHighestSeverityPattern(
  scoredPatterns: readonly ScoredPattern[],
): ScoredPattern | null {
  if (scoredPatterns.length === 0) return null;
  return [...scoredPatterns].sort(compareScoredPatterns)[0] ?? null;
}

function buildHumanSummary(input: {
  scoredPatterns: ScoredPattern[];
  recommendations: PipelineResult["recommendations"];
  inferences: Inference[];
  inferenceValidation: InferenceValidation[];
  clinicianReviewRequired: boolean;
  measurementStatus: "sufficient" | "abstained";
  abstentionReasons: string[];
}): string {
  const parts: string[] = [];

  if (input.measurementStatus === "abstained") {
    return `Recommendation withheld because the available observations were insufficient (${input.abstentionReasons.join(
      ", ",
    )}).`;
  }

  const urgent = input.inferences.filter((i) => i.priority === 0);
  if (urgent.length > 0) {
    // B5: a safety hold on qualified evidence still asks for review, and says why the evidence is qualified.
    const held = input.inferenceValidation.find(
      (v) => v.downstream === "safety_hold_only" && v.ruleId === (urgent[0].ruleId ?? null),
    );
    parts.push(
      held
        ? `Clinical review suggested (evidence qualified: ${held.reasonCodes.join(", ")}): ${urgent[0].summary}`
        : `Clinical review suggested: ${urgent[0].summary}`,
    );
  }

  // Bulk list: first three in scored pipeline order (not re-sorted by severity).
  const bulkTitles = input.scoredPatterns.slice(0, 3).map((s) => s.title);
  const highest = pickHighestSeverityPattern(input.scoredPatterns);

  if (input.scoredPatterns.length === 0) {
    parts.push("No behavior patterns met thresholds in this window.");
  } else {
    parts.push(
      `Detected ${input.scoredPatterns.length} pattern(s): ${bulkTitles.join("; ")}.`,
    );
    if (highest && !bulkTitles.includes(highest.title)) {
      parts.push(`Highest-severity pattern: ${highest.title}.`);
    }
  }

  if (input.recommendations.length > 0) {
    parts.push(
      `Top recommendation: ${input.recommendations[0].title} (rank ${input.recommendations[0].rank}).`,
    );
  }

  if (input.clinicianReviewRequired) {
    parts.push("Clinician review required before acting on high-priority items.");
  }

  parts.push(...summarizeInferenceValidation(input.inferenceValidation));

  const seen = new Set<string>();
  return parts
    .filter((part) => {
      if (seen.has(part)) return false;
      seen.add(part);
      return true;
    })
    .join(" ");
}

function buildEngineTrace(input: {
  stageDurationsMs: BehaviorEngineTrace["stageDurationsMs"];
  scoredPatterns: ScoredPattern[];
  recommendations: PipelineResult["recommendations"];
  warningCodes: string[];
  outcomeImpacts: BehaviorEngineTrace["outcomeImpacts"];
  inferences: Inference[];
  inferenceValidation: InferenceValidation[];
  possibleAdverse: boolean;
  clinicianReviewRequired: boolean;
  measurementQuality: PipelineResult["measurementQuality"];
}): BehaviorEngineTrace {
  const patternSteps = input.scoredPatterns.map((p) => ({
    stage: "B2" as const,
    patternId: p.patternId,
    instanceKey: p.instanceKey,
    severity: p.severity,
    engineConfidence: p.engineConfidence,
    evidenceLevel: p.evidenceLevel,
    citationKey: p.citationKey,
    message: `${p.title}: ${p.summary}`,
  }));

  const recommendationSteps = input.recommendations.flatMap((rec) =>
    rec.trace.map((step) => {
      const meta = interventionEvidenceMeta(rec.interventionId);
      return {
        stage: "B6" as const,
        ruleId: step.ruleId,
        patternIds: rec.triggeredByPatterns,
        interventionId: rec.interventionId,
        evidenceLevel: meta.evidenceLevel,
        citationKey: meta.citationKey,
        message: step.message,
      };
    }),
  );

  return {
    stageDurationsMs: input.stageDurationsMs,
    patternSteps,
    recommendationSteps,
    humanSummary: buildHumanSummary({
      scoredPatterns: input.scoredPatterns,
      recommendations: input.recommendations,
      inferences: input.inferences,
      inferenceValidation: input.inferenceValidation,
      clinicianReviewRequired: input.clinicianReviewRequired,
      measurementStatus: input.measurementQuality.status,
      abstentionReasons: input.measurementQuality.abstentionReasons,
    }),
    warnings: input.warningCodes,
    outcomeImpacts: input.outcomeImpacts,
    clinicianReviewRequired: input.clinicianReviewRequired,
    possibleAdverse: input.possibleAdverse || undefined,
    measurementQuality: input.measurementQuality,
    inferenceValidation: input.inferenceValidation,
  };
}

export function runBehaviorPipeline(input: PipelineInput): PipelineResult {
  const t0 = performance.now();
  const now = input.now ?? new Date();
  const resolvedWindowDays = resolveWindowDays({
    explicit: input.windowDays,
    config: input.config?.windowDays,
    fallback: 28,
  });
  const config = mergeAnalyticsConfig({
    ...input.config,
    windowDays: resolvedWindowDays,
  });
  const { windowStartMs, nowMs, recentStartMs, priorStartMs } = computeWindowBounds(
    config.windowDays,
    now,
  );
  const promptLevelDistribution = computePromptLevelDistribution(
    input.tabletEvents,
    windowStartMs,
    nowMs,
  );
  const { interventionEvents, quality: measurementQuality } =
    evaluateMeasurementQuality({
      behaviorEvents: input.behaviorEvents,
      loadMeta: input.loadMeta,
      windowStartMs,
      windowEndMs: nowMs,
      promptLevelObservations: promptLevelDistribution,
    });
  // Crisis (safety) evaluation never abstains and counts every logged event (review of #278).
  const shouldAbstain = !input.safetyEvaluation && measurementQuality.status === "abstained";
  const analysedBehaviorEvents = input.safetyEvaluation ? input.behaviorEvents : interventionEvents;

  const t1 = performance.now();
  const metrics = computePatternMetrics({
    behaviorEvents: analysedBehaviorEvents,
    tabletEvents: input.tabletEvents,
    windowDays: config.windowDays,
    now,
    config,
  });
  const t2 = performance.now();

  const useRegistry = input.usePatternRegistry ?? false;
  const applyOutcomeFeedback = input.applyOutcomeFeedback ?? false;
  const { patterns: detectedPatterns, heldBack } = detectPatternsWithRegistryDetailed(metrics, config, useRegistry);
  const t3 = performance.now();

  const matchKind = useRegistry ? ("registry" as const) : ("legacy" as const);
  const { scored: scoredPatterns, outcomeImpacts: scoringImpacts } = scorePatterns(
    detectedPatterns,
    input.engineContext,
    matchKind,
  );

  const scoredPatternsForDecision = shouldAbstain ? [] : scoredPatterns;
  const patternsForRecs = applyOutcomeFeedback
    ? scoredPatternsForDecision.map((s) => scoredPatternToDetected(s, metrics.windowDays))
    : shouldAbstain
      ? []
      : detectedPatterns;

  const t4 = performance.now();

  const structuredWarnings = buildPipelineWarnings({
    profileIncomplete: !isLearnerProfileComplete(input.learnerProfile),
    eventsSkipped: metrics.skippedEventCount,
    eventsTruncated: Boolean(input.loadMeta?.eventsTruncated),
    insufficientSample: heldBack.length,
    noInterventionObservations: measurementQuality.interventionObservationCount === 0,
    tabletEventsTruncated: Boolean(input.loadMeta?.eventsTruncated && !input.loadMeta?.abcEventsTruncated),
  });
  const warningCodes = serializePipelineWarnings(structuredWarnings);

  const rules = input.inferenceRulesPhase4b
    ? enableInferenceRulesPhase4b(INFERENCE_RULES)
    : undefined;

  const learnerProfile = input.learnerProfile ?? null;
  const skillState = input.skillState ?? new Map();
  const generatedInferences = generateInferences(
    { insights: patternsForRecs, metrics, config, learnerProfile, skillState, promptLevelDistribution },
    rules,
  );
  // B5: every generated inference is checked against current state; only permitted ones reach any consumer.
  // Abstention withholds them all, as before, but they are now recorded with the reason (ADR-020).
  const inferenceValidation = validateInferences(generatedInferences, {
    insights: patternsForRecs,
    metrics,
    config,
    learnerProfile,
    skillState,
    promptLevelDistribution,
    measurementQuality,
    measurementAbstained: shouldAbstain,
    loadMeta: input.loadMeta,
    window: { windowStartMs, windowEndMs: nowMs },
    now,
    rules: rules ?? INFERENCE_RULES,
  });
  const inferences = generatedInferences.filter((_, i) => inferenceValidation[i]?.permittedDownstream === true);
  const t5 = performance.now();

  const recommendationResult = evaluateInterventionRecommendations({
      patterns: patternsForRecs,
      context: { ...input.engineContext, now },
      // C-2 §3.1: outcome feedback is per intervention, applied in B6 only.
      applyOutcomeFeedback,
    });
  const recommendations = shouldAbstain ? [] : recommendationResult.recommendations;
  const suppressed = shouldAbstain ? [] : recommendationResult.suppressed;
  const recommendationTrace = shouldAbstain ? [] : recommendationResult.trace;
  const t6 = performance.now();

  const hadRecentCompletion = Boolean(
    input.engineContext?.lastCompletedAtByIntervention &&
      Object.keys(input.engineContext.lastCompletedAtByIntervention).length > 0,
  );
  // Observational only — does not alter scoring, ranking, or suppression (see detectPossibleAdverse JSDoc).
  const possibleAdverse = shouldAbstain
    ? false
    : detectPossibleAdverse({
        priorSnapshotHighCount: input.outcomeContext?.priorSnapshotHighCount,
        currentHighCount: input.outcomeContext?.currentHighCount,
        hadRecentCompletion,
      });

  const outcomeImpacts = shouldAbstain ? [] : [...scoringImpacts];
  if (possibleAdverse) {
    outcomeImpacts.push({
      kind: "possible_adverse",
      message:
        "High-severity count increased after recent intervention completion — review trace and clinical context.",
      evidenceCitationKey: "abc_data_collection",
    });
  }

  const metricsDurationMs = t2 - t1;
  const stageDurationsMs = {
    b1_metrics: metricsDurationMs,
    b1_windowing: metricsDurationMs,
    b2_patternMatch: t3 - t2,
    b3_scoring: t4 - t3,
    b4_inference: t5 - t4,
    b6_recommendations: t6 - t5,
    total: t6 - t0,
  };

  const clinicianReviewRequired = computeClinicianReviewRequired(
    scoredPatternsForDecision,
    inferences,
  );

  const engineTrace = buildEngineTrace({
    stageDurationsMs,
    scoredPatterns: scoredPatternsForDecision,
    recommendations,
    warningCodes,
    outcomeImpacts,
    inferences,
    inferenceValidation,
    possibleAdverse,
    clinicianReviewRequired,
    measurementQuality,
  });

  const analysis = {
    childId: input.childId,
    insights: patternsForRecs,
    inferences,
    inferenceValidation,
    skippedEvents: metrics.skippedEvents,
    meta: {
      windowDays: config.windowDays,
      windowStart: new Date(windowStartMs).toISOString(),
      windowEnd: now.toISOString(),
      totalEventsProcessed:
        analysedBehaviorEvents.length + input.tabletEvents.length - metrics.skippedEvents.length,
      skippedEventCount: metrics.skippedEventCount,
      warnings: warningCodes,
    },
    metrics,
  };

  return {
    childId: input.childId,
    computedAt: now.toISOString(),
    windowDays: config.windowDays,
    eventWindow: {
      windowDays: config.windowDays,
      windowStartMs,
      windowEndMs: nowMs,
      recentStartMs,
      priorStartMs,
    },
    metrics,
    patterns: patternsForRecs,
    scoredPatterns: scoredPatternsForDecision,
    analysis,
    recommendations,
    suppressed,
    recommendationTrace,
    engineTrace,
    clinicianReviewRequired,
    measurementQuality,
    inferenceValidation,
    metricsDigest: {
      abcEventCount: metrics.abcEventCount,
      tabletEventCount: metrics.tabletEventCountInWindow,
      patternCount: patternsForRecs.length,
      severityCounts: metrics.severityCounts,
      ...(input.loadMeta
        ? {
            eventsTruncated: input.loadMeta.eventsTruncated,
            eventsLoadedAbc: input.loadMeta.eventsLoadedAbc,
            eventsInWindowAbc: input.loadMeta.eventsInWindowAbc,
            eventsLoadedTablet: input.loadMeta.eventsLoadedTablet,
            eventsInWindowTablet: input.loadMeta.eventsInWindowTablet,
          }
        : {}),
    },
  };
}

/** Caregiver-visible stable surface for golden-master comparison. */
export type CaregiverPipelineSurface = Pick<
  PipelineResult,
  | "childId"
  | "computedAt"
  | "windowDays"
  | "patterns"
  | "recommendations"
  | "suppressed"
  | "recommendationTrace"
  | "metricsDigest"
>;

/**
 * Golden-master projection — caregiver-facing fields only.
 * Intentionally omits scoredPatterns, engineTrace, analysis, inferences, clinicianReviewRequired.
 */
export function pipelineResultForGoldenMaster(result: PipelineResult): CaregiverPipelineSurface {
  return {
    childId: result.childId,
    computedAt: result.computedAt,
    windowDays: result.windowDays,
    patterns: result.patterns,
    recommendations: result.recommendations,
    suppressed: result.suppressed,
    recommendationTrace: result.recommendationTrace,
    metricsDigest: result.metricsDigest,
  };
}

export { PATTERN_EVIDENCE_META, INTERVENTION_EVIDENCE_META };
