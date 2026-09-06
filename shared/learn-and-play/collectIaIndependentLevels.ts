import type { TrialResult } from "./types";

/**
 * Independent levels for Interests & Affinities from LAP trials.
 * Same rule as snapshotsFromTrials: correct + INDEPENDENT → max plannedLevel.
 * Returns [] when no IA independent successes (resolver treats as no affinity).
 */
export function collectIaIndependentLevels(trials: TrialResult[]): number[] {
  let maxIndependent = 0;
  for (const trial of trials) {
    if (trial.domainId !== "interests_affinities") continue;
    if (!trial.correct) continue;
    if (trial.finalHelpLevel !== "INDEPENDENT") continue;
    maxIndependent = Math.max(maxIndependent, trial.plannedLevel);
  }
  return maxIndependent > 0 ? [maxIndependent] : [];
}
