import type { IndexResult } from "./types";

/**
 * Consistency Score from paired observations.
 * TODO(CCF-redesign): paste authoritative CS formula.
 */
export function computeCS(pairedScores: Array<{ a: number; b: number }>): IndexResult {
  if (pairedScores.length === 0) {
    return {
      value: null,
      status: "insufficient_data",
      reason: "incomplete_cs_vectors",
      unit: "0-100",
    };
  }
  const agreements = pairedScores.map(({ a, b }) => 100 - Math.min(100, Math.abs(a - b)));
  const value = Math.round(agreements.reduce((x, y) => x + y, 0) / agreements.length);
  return { value, status: "ok", unit: "0-100" };
}
