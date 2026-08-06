import type { ComplexityLevel } from "../types";
import type { IndexResult, ScoringConfig } from "./types";
import { DEFAULT_SCORING_CONFIG } from "./types";

/**
 * Growth Rate from before/after independent levels (can be negative).
 * UI should suppress "biggest win" when abs(delta) < config.mdc.
 */
export function computeGR(
  before: ComplexityLevel | null | undefined,
  after: ComplexityLevel | null | undefined,
): IndexResult {
  if (before == null || after == null) {
    return {
      value: null,
      status: "insufficient_data",
      reason: "missing_before_or_after",
      unit: "ordinal",
    };
  }
  return { value: after - before, status: "ok", unit: "ordinal" };
}

export function exceedsMdc(
  gr: IndexResult,
  config: ScoringConfig = DEFAULT_SCORING_CONFIG,
): boolean {
  if (gr.status !== "ok" || gr.value == null) return false;
  return Math.abs(gr.value) >= config.mdc;
}
