import type { BehaviorEvent, TabletEvent } from "../../schema";
import { mergeAnalyticsConfig } from "./config";
import {
  generateInferences,
  computePromptLevelDistribution,
  enableInferenceRulesPhase4b,
  INFERENCE_RULES,
} from "../inferenceEngine";
import type { LearnerProfile } from "../journey/types";
import type { SkillStateMap } from "../journey/skillState";
import { computePatternMetrics, detectBehaviorPatterns } from "../patternDetection";
import { computeWindowBounds } from "../windowing";
import type { AnalysisResult } from "./types";

export type AnalyzeChildInput = {
  childId: number;
  behaviorEvents: BehaviorEvent[];
  tabletEvents: TabletEvent[];
  windowDays?: number;
  now?: Date;
  config?: Parameters<typeof mergeAnalyticsConfig>[0];
  learnerProfile?: LearnerProfile | null;
  skillState?: SkillStateMap;
  inferenceRulesPhase4b?: boolean;
};

export function analyzeChild(input: AnalyzeChildInput): AnalysisResult {
  const now = input.now ?? new Date();
  const config = mergeAnalyticsConfig({ windowDays: input.windowDays ?? 28, ...input.config });
  const { windowStartMs, nowMs } = computeWindowBounds(config.windowDays, now);

  const metrics = computePatternMetrics({
    behaviorEvents: input.behaviorEvents,
    tabletEvents: input.tabletEvents,
    windowDays: config.windowDays,
    now,
    config,
  });

  const insights = detectBehaviorPatterns(metrics, config);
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
      insights,
      metrics,
      config,
      learnerProfile: input.learnerProfile ?? null,
      skillState: input.skillState ?? new Map(),
      promptLevelDistribution,
    },
    rules,
  );

  return {
    childId: input.childId,
    insights,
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
}
