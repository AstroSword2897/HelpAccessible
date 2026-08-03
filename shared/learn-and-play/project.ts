import {
  baseStarsForHelp,
  energyPercentForHelp,
  rankLabelForLevel,
} from "./mapping";
import type { CCFSnapshot, ComplexityLevel, GameStateProjection } from "./types";

function asComplexityLevel(value: number): ComplexityLevel {
  const clamped = Math.max(1, Math.min(5, Math.round(value)));
  return clamped as ComplexityLevel;
}

/** Conservative domain rollup: galaxy rank never above weakest subdomain. */
export function rollupDomainIndependentLevel(levels: ComplexityLevel[]): ComplexityLevel {
  if (levels.length === 0) {
    throw new Error("rollupDomainIndependentLevel requires at least one level");
  }
  return asComplexityLevel(Math.min(...levels));
}

export function rollupDomainSupportedLevel(levels: ComplexityLevel[]): ComplexityLevel {
  if (levels.length === 0) {
    throw new Error("rollupDomainSupportedLevel requires at least one level");
  }
  return asComplexityLevel(Math.min(...levels));
}

/** Growth target: one step above independent, bounded by supported and L5. */
export function nextTargetLevel(
  independentLevel: ComplexityLevel,
  supportedLevel: ComplexityLevel,
): ComplexityLevel {
  const cappedSupported = Math.max(independentLevel, supportedLevel);
  return asComplexityLevel(Math.min(independentLevel + 1, cappedSupported, 5));
}

export function projectGameState(snapshot: CCFSnapshot): GameStateProjection {
  const clampedSupported =
    snapshot.supportedLevel < snapshot.independentLevel
      ? snapshot.independentLevel
      : snapshot.supportedLevel;
  const didClamp = clampedSupported !== snapshot.supportedLevel;

  return {
    rank: rankLabelForLevel(snapshot.independentLevel),
    rankLevel: snapshot.independentLevel,
    maxPotentialRank: clampedSupported,
    helpEnergyPercent: energyPercentForHelp(snapshot.currentPromptLevel),
    helpLevel: snapshot.currentPromptLevel,
    starsEligible: baseStarsForHelp(snapshot.currentPromptLevel),
    meta: { clampedSupported: didClamp },
  };
}
