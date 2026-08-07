import type { ComplexityLevel } from "./types";

function asComplexityLevel(value: number): ComplexityLevel {
  const clamped = Math.max(1, Math.min(5, Math.round(value)));
  return clamped as ComplexityLevel;
}

/**
 * Learner-facing badge never regresses.
 * Caregivers/therapists should display true `currentIndependent` separately.
 *
 * @param currentIndependent - latest clinical independent level
 * @param highWaterIndependent - highest independent level ever recorded for this domain
 */
export function learnerFacingRankLevel(
  currentIndependent: ComplexityLevel,
  highWaterIndependent: ComplexityLevel,
): ComplexityLevel {
  return asComplexityLevel(Math.max(currentIndependent, highWaterIndependent));
}

/**
 * Persist path: new high-water after a trial outcome.
 * @param previousHighWater - stored high-water before this trial
 * @param nextIndependent - independent level after this trial
 */
export function mergeHighWater(
  previousHighWater: ComplexityLevel,
  nextIndependent: ComplexityLevel,
): ComplexityLevel {
  return learnerFacingRankLevel(nextIndependent, previousHighWater);
}
