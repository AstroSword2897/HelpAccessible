import type { TrialContext, TrialResult } from "../types";
import type { IndexResult } from "./types";

/**
 * DCS requires cross-context agreement. Game-only trials → insufficient_data.
 * TODO(CCF-redesign): paste multi-factor formula (observation consistency, inter-rater, etc.).
 */
export function computeDCS(
  trials: TrialResult[],
  caregiverAlign?: number,
): IndexResult {
  if (trials.length === 0) {
    return {
      value: null,
      status: "insufficient_data",
      reason: "no_trials",
      unit: "0-100",
    };
  }
  const contexts = new Set<TrialContext>(trials.map((t) => t.context));
  if (contexts.size < 2) {
    return {
      value: null,
      status: "insufficient_data",
      reason:
        contexts.has("game") && contexts.size === 1
          ? "single_context_game_only"
          : "insufficient_cross_context",
      unit: "0-100",
    };
  }

  const correctRate =
    trials.filter((t) => t.correct).length / Math.max(1, trials.length);
  const align = caregiverAlign == null ? 0.5 : Math.max(0, Math.min(1, caregiverAlign));
  const value = Math.round((correctRate * 0.6 + align * 0.4) * 100);
  return { value, status: "ok", unit: "0-100" };
}
