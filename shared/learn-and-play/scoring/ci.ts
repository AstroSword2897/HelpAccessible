import type { ComplexityLevel } from "../types";
import type { IndexResult } from "./types";

/**
 * Complexity Index placeholder from level samples.
 * TODO(CCF-redesign): paste authoritative CI formula.
 */
export function computeCI(levels: ComplexityLevel[]): IndexResult {
  if (levels.length === 0) {
    return {
      value: null,
      status: "insufficient_data",
      reason: "incomplete_ci_vectors",
      unit: "0-100",
    };
  }
  const mean = levels.reduce((a, b) => a + b, 0) / levels.length;
  return { value: Math.round((mean / 5) * 100), status: "ok", unit: "0-100" };
}
