import { promptOrdinalForHelp } from "../mapping";
import type { TrialResult } from "../types";
import type { IndexResult } from "./types";

/** SDI: mean prompt ordinal scaled to 0–100 (higher = more prompt dependent). */
export function computeSDI(trials: TrialResult[]): IndexResult {
  if (trials.length === 0) {
    return {
      value: null,
      status: "insufficient_data",
      reason: "no_trials",
      unit: "0-100",
    };
  }
  const meanOrdinal =
    trials.reduce((sum, t) => sum + promptOrdinalForHelp(t.finalHelpLevel), 0) /
    trials.length;
  const value = Math.round((meanOrdinal / 4) * 100);
  return { value, status: "ok", unit: "0-100" };
}
