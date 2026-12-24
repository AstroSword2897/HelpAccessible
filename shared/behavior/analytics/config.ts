import type { BehaviorEventSeverity } from "../../schema";

/** ~0.85 confidence at 20 events above threshold — typical 4-week ABC logging volume. */
export const CONFIDENCE_REFERENCE_SCALE = 20;

/** High-severity rate delta for SEVERITY_RISING (placeholder — clinical review). */
export const SEVERITY_RATE_DELTA = 0.05;

/** Fraction of loop events at high severity required for ESCALATING suffix. */
export const ESCALATING_HIGH_SEVERITY_FRACTION = 0.3;

/** Minimum co-occurring A→B pairs before a non-escalating correlation pattern fires. */
export const CORRELATION_LOOP_MIN_COUNT = 2;

/** Minimum co-occurring A→B pairs before an escalating correlation pattern can fire. */
export const CORRELATION_ESCALATING_MIN_COUNT = 3;

/** Completion rate below this (starts vs completions) → HIGH_PROMPT_DEPENDENCY. */
export const PROMPT_COMPLETION_RATIO_MAX = 0.5;

/** Minimum Learn starts before HIGH_PROMPT_DEPENDENCY can fire. */
export const PROMPT_STARTS_MIN_COUNT = 3;

/** Minimum regulation enter/exit requests → REGULATION_REQUESTS_FREQUENT. */
export const REGULATION_REQUESTS_MIN_COUNT = 2;

/** V1-18: minimum Help, Break, More time and Stop requests → SUPPORT_REQUESTS_FREQUENT (implementation default, not clinically set). */
export const SUPPORT_REQUESTS_MIN_COUNT = 3;

/** Cap on days used as avg-communication denominator (short data spans). */
export const AVG_COMM_DENOMINATOR_CAP_DAYS = 7;

/** Minimum avg communication taps/day → ENGAGEMENT_STEADY. */
export const STEADY_COMMUNICATION_PER_DAY_MIN = 2;

/** Minimum ABC entries with zero in-window comm taps → INTERACTION_DATA_GAP. */
export const INTERACTION_GAP_MIN_ABC_COUNT = 3;

export type AnalyticsConfig = {
  windowDays: number;
  maxRecoveryWindowMs: number;
  minCorrelationSeverity: BehaviorEventSeverity;
  confidenceReferenceScale: number;
  severityRateDelta: number;
  escalatingHighSeverityFraction: number;
  correlationLoopMinCount: number;
  correlationEscalatingMinCount: number;
  promptCompletionRatioMax: number;
  promptStartsMinCount: number;
  regulationRequestsMinCount: number;
  supportRequestsMinCount: number;
  avgCommDenominatorCapDays: number;
  steadyCommunicationPerDayMin: number;
  interactionGapMinAbcCount: number;
  interactionGapNearMissConfidence: number;
  interactionGapFullConfidence: number;
  recoveryConfidenceScaleLow: number;
  recoveryConfidenceScaleMedium: number;
  recoveryConfidenceScaleHigh: number;
  engagementSteadyConfidence: number;
  severityEasingConfidence: number;
  contextTagIntensityMinCount: number;
  contextTagWatchIntensityMinCount: number;
  recoveryRateThreshold: number;
  recoveryMedianMinutesThreshold: number;
  /** Median gap below this (ms) → high recovery confidence when sample is adequate. */
  recoveryFastThresholdMs: number;
  /** Median gap above fast and up to this (ms) → medium confidence. */
  recoverySlowThresholdMs: number;
  /** Minimum intensity episodes before timing confidence can exceed low. */
  recoveryMinIntensitySample: number;
  /** M3: prior-half high-severity entries needed before SEVERITY_EASING can describe a drop. */
  severityEasingMinPriorHighCount: number;
  engagementGapNearMissLookbackMultiplier: number;
  reinforcerSatiationCommDeclineThreshold: number;
  reinforcerSatiationAbcDeclineRatio: number;
  functionHypothesisRules?: import("../journey/functionHypothesis").FunctionHypothesisRule[];
};

export const DEFAULT_ANALYTICS_CONFIG: AnalyticsConfig = {
  windowDays: 28,
  maxRecoveryWindowMs: 24 * 60 * 60 * 1000,
  minCorrelationSeverity: "medium",
  confidenceReferenceScale: CONFIDENCE_REFERENCE_SCALE,
  severityRateDelta: SEVERITY_RATE_DELTA,
  escalatingHighSeverityFraction: ESCALATING_HIGH_SEVERITY_FRACTION,
  correlationLoopMinCount: CORRELATION_LOOP_MIN_COUNT,
  correlationEscalatingMinCount: CORRELATION_ESCALATING_MIN_COUNT,
  promptCompletionRatioMax: PROMPT_COMPLETION_RATIO_MAX,
  promptStartsMinCount: PROMPT_STARTS_MIN_COUNT,
  regulationRequestsMinCount: REGULATION_REQUESTS_MIN_COUNT,
  supportRequestsMinCount: SUPPORT_REQUESTS_MIN_COUNT,
  avgCommDenominatorCapDays: AVG_COMM_DENOMINATOR_CAP_DAYS,
  steadyCommunicationPerDayMin: STEADY_COMMUNICATION_PER_DAY_MIN,
  interactionGapMinAbcCount: INTERACTION_GAP_MIN_ABC_COUNT,
  interactionGapNearMissConfidence: 0.375,
  interactionGapFullConfidence: 0.75,
  recoveryConfidenceScaleLow: 0.75,
  recoveryConfidenceScaleMedium: 0.9,
  recoveryConfidenceScaleHigh: 1,
  engagementSteadyConfidence: 0.8,
  severityEasingConfidence: 0.7,
  contextTagIntensityMinCount: 2,
  contextTagWatchIntensityMinCount: 3,
  recoveryRateThreshold: 0.5,
  recoveryMedianMinutesThreshold: 60,
  recoveryFastThresholdMs: 60 * 60 * 1000,
  recoverySlowThresholdMs: 4 * 60 * 60 * 1000,
  recoveryMinIntensitySample: 2,
  severityEasingMinPriorHighCount: 2,
  engagementGapNearMissLookbackMultiplier: 2,
  reinforcerSatiationCommDeclineThreshold: 0.3,
  reinforcerSatiationAbcDeclineRatio: 0.7,
};

export function recoveryConfidenceMultiplier(
  confidence: "low" | "medium" | "high" | null | undefined,
  config: AnalyticsConfig = DEFAULT_ANALYTICS_CONFIG,
): number {
  if (confidence === "low") return config.recoveryConfidenceScaleLow;
  if (confidence === "medium") return config.recoveryConfidenceScaleMedium;
  return config.recoveryConfidenceScaleHigh;
}

export function mergeAnalyticsConfig(partial?: Partial<AnalyticsConfig>): AnalyticsConfig {
  return { ...DEFAULT_ANALYTICS_CONFIG, ...partial };
}
