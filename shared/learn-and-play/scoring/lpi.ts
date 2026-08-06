import type { TrialResult } from "../types";
import type { IndexResult } from "./types";

/** Latency at or below this yields a full latency sub-score of 100. */
const LATENCY_FULL_SCORE_MS = 0;
/** Latency at or above this yields a latency sub-score of 0 (linear between). */
const LATENCY_ZERO_SCORE_MS = 10_000;
const PROMPT_STEP_PENALTY = 15;
const ERROR_CORRECTION_PENALTY = 10;
/** Fixed bonus when the learner faded prompts within the trial. */
const FADE_BONUS = 10;

function scoreProbeTrial(t: TrialResult): number {
  const span = LATENCY_ZERO_SCORE_MS - LATENCY_FULL_SCORE_MS;
  const latencyRatio = Math.min(1, Math.max(0, (t.firstResponseLatencyMs - LATENCY_FULL_SCORE_MS) / span));
  const latencyScore = 100 * (1 - latencyRatio);
  const promptPenalty = t.promptStepCount * PROMPT_STEP_PENALTY;
  const errorPenalty = t.errorCorrectionCount * ERROR_CORRECTION_PENALTY;
  const fadeBonus = t.didFade ? FADE_BONUS : 0;
  // Clamp each trial before averaging so outlier trials cannot dominate the mean.
  return Math.max(0, Math.min(100, latencyScore - promptPenalty - errorPenalty + fadeBonus));
}

function isProbeShaped(t: TrialResult): boolean {
  return (
    Number.isFinite(t.firstResponseLatencyMs) &&
    t.firstResponseLatencyMs >= 0 &&
    Number.isInteger(t.promptStepCount) &&
    t.promptStepCount >= 0 &&
    Number.isInteger(t.errorCorrectionCount) &&
    t.errorCorrectionCount >= 0
  );
}

/**
 * LPI probe score. Infers probe-shaped trials from required measurement fields
 * (latency + integer prompt/error counts). Prefer an explicit `isProbe` flag later.
 * TODO(CCF-redesign): replace heuristic weights with full 7-variable continuous formula.
 */
export function computeLPI(trials: TrialResult[]): IndexResult {
  const probes = trials.filter(isProbeShaped);

  if (probes.length === 0) {
    return {
      value: null,
      status: "insufficient_data",
      reason: "missing_latency_or_probe_fields",
      unit: "0-100",
    };
  }

  const scores = probes.map(scoreProbeTrial);
  const value = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  return { value, status: "ok", unit: "0-100" };
}
