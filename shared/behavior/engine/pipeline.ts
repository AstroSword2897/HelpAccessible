import type { DetectedPattern } from "../patternTaxonomy";
import type { Inference } from "../analytics/types";
import type { BehaviorEngineTrace, PipelineInput, PipelineResult, ScoredPattern } from "./types";
import { computeWindowBounds } from "../windowing";
import { mergeAnalyticsConfig } from "../analytics/config";
import { computePatternMetrics } from "../patternDetection";
import { detectPatternsWithRegistry } from "./matchers/registry";
import {
  generateInferences,
  computePromptLevelDistribution,
  enableInferenceRulesPhase4b,
  INFERENCE_RULES,
} from "../inferenceEngine";
import { evaluateInterventionRecommendations } from "../interventionRules";
import { scorePatterns } from "./scorePatterns";
import { detectPossibleAdverse } from "./outcomeCalibration";
import { INTERVENTION_EVIDENCE_META, PATTERN_EVIDENCE_META } from "./evidenceMeta";
import type { BehaviorPatternId } from "../patternTaxonomy";
import type { InterventionId } from "../interventionCatalog";

function buildHumanSummary(input: {
  patternTitles: string[];
  patternCount: number;
  recommendations: PipelineResult["recommendations"];
  inferences: Inference[];
  clinicianReviewRequired: boolean;
}): string {
  const parts: string[] = [];
  if (input.patternCount === 0) {
    parts.push("No behavior patterns met thresholds in this window.");
  } else {
    parts.push(`Detected ${input.patternCount} pattern(s): ${input.patternTitles.join("; ")}.`);
  }
  if (input.recommendations.length > 0) {
    parts.push(
      `Top recommendation: ${input.recommendations[0].title} (rank ${input.recommendations[0].rank}).`,
    );
  }
  const urgent = input.inferences.filter((i) => i.priority === 0);
  if (urgent.length > 0) {
    parts.push(`Clinical review suggested: ${urgent[0].summary}`);
  }
  if (input.clinicianReviewRequired) {
    parts.push("Clinician review required before acting on high-priority items.");
  }
  return parts.join(" ");
}

function buildEngineTrace(input: {
  stageDurationsMs: BehaviorEngineTrace["stageDurationsMs"];
  scoredPatterns: ScoredPattern[];
  recommendations: PipelineResult["recommendations"];
  warnings: string[];
  outcomeImpacts: BehaviorEngineTrace["outcomeImpacts"];
  inferences: Inference[];
  possibleAdverse: boolean;
}): BehaviorEngineTrace {
  const actionPatterns = input.scoredPatterns.filter((p) => p.severity === "action");
  const priorityZero = input.inferences.some((i) => i.priority === 0);
  const clinicianReviewRequired = actionPatterns.length > 0 || priorityZero;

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
      const meta = INTERVENTION_EVIDENCE_META[rec.interventionId as InterventionId];
      return {
        stage: "B6" as const,
        ruleId: step.ruleId,
        patternIds: rec.triggeredByPatterns,
        interventionId: rec.interventionId,
        evidenceLevel: meta?.evidenceLevel ?? "emerging",
        citationKey: meta?.citationKey ?? "pending_review",
        message: step.message,
      };
    }),
  );

  return {
    stageDurationsMs: input.stageDurationsMs,
    patternSteps,
    recommendationSteps,
    humanSummary: buildHumanSummary({
      patternTitles: input.scoredPatterns.slice(0, 3).map((s) => s.title),
      patternCount: input.scoredPatterns.length,
      recommendations: input.recommendations,
      inferences: input.inferences,
      clinicianReviewRequired,
    }),
    warnings: input.warnings,
    outcomeImpacts: input.outcomeImpacts,
    clinicianReviewRequired,
    possibleAdverse: input.possibleAdverse || undefined,
  };
}

export function runBehaviorPipeline(input: PipelineInput): PipelineResult {
  const t0 = performance.now();
  const now = input.now ?? new Date();
  const config = mergeAnalyticsConfig({ windowDays: input.windowDays ?? 28, ...input.config });
  const { windowStartMs, nowMs, recentStartMs, priorStartMs } = computeWindowBounds(
    config.windowDays,
    now,
  );

  const t1 = performance.now();
  const metrics = computePatternMetrics({
    behaviorEvents: input.behaviorEvents,
    tabletEvents: input.tabletEvents,
    windowDays: config.windowDays,
    now,
    config,
  });
  const t2 = performance.now();

  const useRegistry = input.usePatternRegistry ?? false;
  const applyOutcomeFeedback = input.applyOutcomeFeedback ?? false;
  const patterns = detectPatternsWithRegistry(metrics, config, useRegistry);
  const t3 = performance.now();

  const matchKind = useRegistry ? ("registry" as const) : ("legacy" as const);
  const { scored: scoredPatterns, outcomeImpacts: scoringImpacts } = scorePatterns(
    patterns,
    input.engineContext,
    matchKind,
    applyOutcomeFeedback,
  );

  const patternsForRecs = (
    applyOutcomeFeedback
      ? scoredPatterns.map((s) => ({
          patternId: s.patternId as DetectedPattern["patternId"],
          severity: s.severity,
          confidence: s.engineConfidence,
          title: s.title,
          summary: s.summary,
          evidence: { ...s.evidence, windowDays: metrics.windowDays },
        }))
      : patterns
  ) as DetectedPattern[];

  const t4 = performance.now();

  const promptLevelDistribution = computePromptLevelDistribution(
    input.tabletEvents,
    windowStartMs,
    nowMs,
  );

  const warnings: string[] = [];
  if (input.learnerProfile === null || input.learnerProfile === undefined) {
    warnings.push("PROFILE_INCOMPLETE");
  }
  if (metrics.skippedEvents.length > 0) {
    warnings.push(`${metrics.skippedEvents.length} event(s) skipped due to invalid timestamps`);
  }

  const rules = input.inferenceRulesPhase4b
    ? enableInferenceRulesPhase4b(INFERENCE_RULES)
    : undefined;

  const inferences = generateInferences(
    {
      insights: patternsForRecs,
      metrics,
      config,
      learnerProfile: input.learnerProfile ?? null,
      skillState: input.skillState ?? new Map(),
      promptLevelDistribution,
    },
    rules,
  );
  const t5 = performance.now();

  const { recommendations, suppressed, trace: recommendationTrace } =
    evaluateInterventionRecommendations({
      patterns: patternsForRecs,
      context: { ...input.engineContext, now },
    });
  const t6 = performance.now();

  const hadRecentCompletion = Boolean(
    input.engineContext?.lastCompletedAtByIntervention &&
      Object.keys(input.engineContext.lastCompletedAtByIntervention).length > 0,
  );
  const possibleAdverse = detectPossibleAdverse({
    priorSnapshotHighCount: input.outcomeContext?.priorSnapshotHighCount,
    currentHighCount: input.outcomeContext?.currentHighCount,
    hadRecentCompletion,
  });

  const outcomeImpacts = [...scoringImpacts];
  if (possibleAdverse) {
    outcomeImpacts.push({
      kind: "possible_adverse",
      message:
        "High-severity count increased after recent intervention completion — review trace and clinical context.",
      evidenceCitationKey: "abc_data_collection",
    });
  }

  const stageDurationsMs = {
    b1_windowing: t2 - t1,
    b2_patternMatch: t3 - t2,
    b3_scoring: t4 - t3,
    b4_inference: t5 - t4,
    b6_recommendations: t6 - t5,
    total: t6 - t0,
  };

  const engineTrace = buildEngineTrace({
    stageDurationsMs,
    scoredPatterns,
    recommendations,
    warnings,
    outcomeImpacts,
    inferences,
    possibleAdverse,
  });

  const tabletEventCount = input.tabletEvents.filter((e) => {
    const ms = new Date(String(e.occurredAt ?? "")).getTime();
    return Number.isFinite(ms) && ms >= windowStartMs && ms <= nowMs;
  }).length;

  const analysis = {
    childId: input.childId,
    insights: patternsForRecs,
    inferences,
    skippedEvents: metrics.skippedEvents,
    meta: {
      windowDays: config.windowDays,
      windowStart: new Date(windowStartMs).toISOString(),
      windowEnd: now.toISOString(),
      totalEventsProcessed:
        input.behaviorEvents.length + input.tabletEvents.length - metrics.skippedEvents.length,
      skippedEventCount: metrics.skippedEvents.length,
      warnings,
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
    scoredPatterns,
    analysis,
    recommendations,
    suppressed,
    recommendationTrace,
    engineTrace,
    metricsDigest: {
      abcEventCount: metrics.abcEventCount,
      tabletEventCount,
      patternCount: patternsForRecs.length,
    },
  };
}

/** Strip engine-only fields for golden-master comparison (stable API surface). */
export function pipelineResultForGoldenMaster(result: PipelineResult) {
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
