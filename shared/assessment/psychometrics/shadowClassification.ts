/**
 * Shadow classification via Test Characteristic Curve (TCC) inversion.
 * Cutpoints: θ where expected mean item score equals 1.5 and 2.5.
 * Direction matches deterministic scoring: higher ability → lower support need.
 */
import { expectedScore, type PcmItemParams, type StepThresholds } from "./pcm";
import { buildThetaGrid, THETA_GRID_MAX, THETA_GRID_MIN, THETA_GRID_STEP } from "./estimateRaschTheta";

export const CUTPOINT_VERSION = "tcc-invert-v1" as const;

export type Cutpoints = {
  cutLow: number;
  cutHigh: number;
  cutpointVersion: typeof CUTPOINT_VERSION;
};

/** Mean expected item score (1..3) across the bank at θ. */
export function expectedMeanScore(theta: number, items: readonly PcmItemParams[]): number {
  if (items.length === 0) return 2;
  let sum = 0;
  for (const it of items) {
    sum += expectedScore(theta, it.difficultyB, it.stepThresholds);
  }
  return sum / items.length;
}

/**
 * Invert TCC: find θ on the fixed grid where expected mean score crosses target.
 * Monotone increasing TCC → linear interpolate between bracketing nodes.
 */
export function invertTccMeanScore(
  targetMean: number,
  items: readonly PcmItemParams[],
  grid: readonly number[] = buildThetaGrid(),
): number {
  if (items.length === 0) return 0;
  let prevTheta = grid[0]!;
  let prevMean = expectedMeanScore(prevTheta, items);
  if (targetMean <= prevMean) return prevTheta;

  for (let i = 1; i < grid.length; i++) {
    const th = grid[i]!;
    const mean = expectedMeanScore(th, items);
    if (mean >= targetMean) {
      const span = mean - prevMean;
      if (span <= 1e-12) return th;
      const t = (targetMean - prevMean) / span;
      return prevTheta + t * (th - prevTheta);
    }
    prevTheta = th;
    prevMean = mean;
  }
  return grid[grid.length - 1]!;
}

/** Cut Low @ mean=1.5, Cut High @ mean=2.5 over the item bank. */
export function computeTccCutpoints(items: readonly PcmItemParams[]): Cutpoints {
  const cutLow = invertTccMeanScore(1.5, items);
  const cutHigh = invertTccMeanScore(2.5, items);
  return { cutLow, cutHigh, cutpointVersion: CUTPOINT_VERSION };
}

/**
 * Map θ to support level 1|2|3.
 * Low θ (below cutLow) → support 3; high θ (above cutHigh) → support 1.
 */
export function classifyShadowSupportLevel(
  theta: number,
  cutLow: number,
  cutHigh: number,
): 1 | 2 | 3 {
  if (!Number.isFinite(theta)) return 2;
  if (theta <= cutLow) return 3;
  if (theta <= cutHigh) return 2;
  return 1;
}

/** Convenience: cutpoints + classification for a bank. */
export function classifyWithBank(
  theta: number,
  items: readonly PcmItemParams[],
): { supportLevel: 1 | 2 | 3; cutLow: number; cutHigh: number; cutpointVersion: typeof CUTPOINT_VERSION } {
  const { cutLow, cutHigh, cutpointVersion } = computeTccCutpoints(items);
  return {
    supportLevel: classifyShadowSupportLevel(theta, cutLow, cutHigh),
    cutLow,
    cutHigh,
    cutpointVersion,
  };
}

/** Default provisional bank params (difficulty 0, symmetric steps) for fixture reports. */
export function defaultProvisionalParams(): { difficultyB: number; stepThresholds: StepThresholds } {
  return { difficultyB: 0, stepThresholds: [-0.5, 0.5] };
}

export { THETA_GRID_MIN, THETA_GRID_MAX, THETA_GRID_STEP };
