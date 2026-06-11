import type { BehaviorEventSeverity } from "../../schema";

/** ~0.85 confidence at 20 events above threshold — typical 4-week ABC logging volume. */
export const CONFIDENCE_REFERENCE_SCALE = 20;

/** High-severity rate delta for SEVERITY_RISING (placeholder — clinical review). */
export const SEVERITY_RATE_DELTA = 0.05;

/** Fraction of loop events at high severity required for ESCALATING suffix. */
export const ESCALATING_HIGH_SEVERITY_FRACTION = 0.3;

export type AnalyticsConfig = {
  windowDays: number;
  maxRecoveryWindowMs: number;
  minCorrelationSeverity: BehaviorEventSeverity;
  confidenceReferenceScale: number;
  severityRateDelta: number;
  escalatingHighSeverityFraction: number;
  recoveryRateThreshold: number;
  recoveryMedianMinutesThreshold: number;
  /** Median gap below this (ms) → high recovery confidence when sample is adequate. */
  recoveryFastThresholdMs: number;
  /** Median gap above fast and up to this (ms) → medium confidence. */
  recoverySlowThresholdMs: number;
  /** Minimum intensity episodes before timing confidence can exceed low. */
  recoveryMinIntensitySample: number;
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
  recoveryRateThreshold: 0.5,
  recoveryMedianMinutesThreshold: 60,
  recoveryFastThresholdMs: 60 * 60 * 1000,
  recoverySlowThresholdMs: 4 * 60 * 60 * 1000,
  recoveryMinIntensitySample: 2,
  engagementGapNearMissLookbackMultiplier: 2,
  reinforcerSatiationCommDeclineThreshold: 0.3,
  reinforcerSatiationAbcDeclineRatio: 0.7,
};

export function mergeAnalyticsConfig(partial?: Partial<AnalyticsConfig>): AnalyticsConfig {
  return { ...DEFAULT_ANALYTICS_CONFIG, ...partial };
}
