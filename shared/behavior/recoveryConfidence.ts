import type { AnalyticsConfig } from "./analytics/config";

export type RecoveryConfidence = "low" | "medium" | "high";

export type RecoveryConfidenceContext = {
  totalIntensityEpisodes: number;
  matchedCount: number;
  unrecoveredCount: number;
  medianRecoveryMs: number | null;
  communicationTapsInWindow: number;
  nearMissCommunicationTaps: number;
  windowDays: number;
  config: AnalyticsConfig;
};

export type RecoveryConfidenceRule = {
  id: string;
  when: (ctx: RecoveryConfidenceContext) => boolean;
  result: RecoveryConfidence;
  /** Human-readable reason — surfaced in pattern evidence and inference rationale. */
  rationale: string;
};

/**
 * Context-scoped recovery confidence — evaluated in order; first match wins.
 * Aligns with inference exposure guards (R5) and engagement-gap uncertainty (R3).
 * Not a single metric threshold; combines channel availability, sample depth, and timing.
 */
export const RECOVERY_CONFIDENCE_RULES: RecoveryConfidenceRule[] = [
  {
    id: "no_communication_channel",
    when: (c) => c.communicationTapsInWindow === 0 && c.nearMissCommunicationTaps === 0,
    result: "low",
    rationale: "No Talk use on the tablet in this window — Talk use after hard moments cannot be assessed.",
  },
  {
    id: "near_miss_exposure_uncertainty",
    when: (c) => c.communicationTapsInWindow === 0 && c.nearMissCommunicationTaps > 0,
    result: "low",
    rationale:
      "Communication taps exist only outside the analysis window — reduced exposure, not satiation (CF-6).",
  },
  {
    id: "insufficient_intensity_sample",
    when: (c) => c.totalIntensityEpisodes < c.config.recoveryMinIntensitySample,
    result: "low",
    rationale: "Fewer than two logged hard moments — too few to describe Talk use after them.",
  },
  {
    id: "zero_matched_recoveries",
    when: (c) => c.matchedCount === 0,
    result: "low",
    rationale: "No Talk use followed a logged hard moment — a count only, not timing.",
  },
  {
    id: "single_match_timing",
    when: (c) => c.matchedCount === 1 && c.medianRecoveryMs != null,
    result: "medium",
    rationale: "Talk followed one logged hard moment — timing not yet stable.",
  },
  {
    id: "fast_median_recovery",
    when: (c) =>
      c.medianRecoveryMs != null && c.medianRecoveryMs < c.config.recoveryFastThresholdMs,
    result: "high",
    rationale: "Several matches; median gap under the fast threshold.",
  },
  {
    id: "moderate_median_recovery",
    when: (c) =>
      c.medianRecoveryMs != null && c.medianRecoveryMs <= c.config.recoverySlowThresholdMs,
    result: "medium",
    rationale: "Several matches; median gap in the moderate range.",
  },
  {
    id: "slow_median_recovery",
    when: (c) => c.medianRecoveryMs != null,
    result: "low",
    rationale: "Several matches; median gap over the slow threshold.",
  },
];

/**
 * M4 (docs/behavior/BLM_MEASUREMENT_FIXES.md): with no Talk channel in the window there is nothing to observe, so
 * LOW_RECOVERY_RATE abstains instead of counting every logged moment as "no Talk after".
 */
export const RECOVERY_ABSTAIN_RULE_IDS: ReadonlySet<string> = new Set([
  "no_communication_channel",
  "near_miss_exposure_uncertainty",
]);

export type DerivedRecoveryConfidence = {
  confidence: RecoveryConfidence | null;
  ruleId: string | null;
  rationale: string | null;
};

export function deriveRecoveryConfidence(ctx: RecoveryConfidenceContext): DerivedRecoveryConfidence {
  for (const rule of RECOVERY_CONFIDENCE_RULES) {
    if (rule.when(ctx)) {
      return { confidence: rule.result, ruleId: rule.id, rationale: rule.rationale };
    }
  }
  return { confidence: null, ruleId: null, rationale: null };
}
