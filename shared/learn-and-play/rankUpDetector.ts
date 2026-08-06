import { calculateStars } from "./economy";
import type { ComplexityLevel, HelpLevel, LevelUpEvent } from "./types";
import type { DomainId, SubdomainId } from "./taxonomy";

/**
 * Emits a single LevelUpEvent when learner-facing high-water increases.
 * Multi-level jumps (e.g. 2→4) produce one event spanning from→to, not per-step celebrations.
 */
export function detectRankUp(input: {
  domainId: DomainId;
  subdomainId?: SubdomainId;
  previousHighWater: ComplexityLevel;
  nextIndependent: ComplexityLevel;
  finalHelp?: HelpLevel;
  didFade?: boolean;
}): LevelUpEvent | null {
  const fromLevel = input.previousHighWater;
  const toLevel =
    input.nextIndependent > input.previousHighWater
      ? input.nextIndependent
      : input.previousHighWater;
  if (toLevel <= fromLevel) return null;

  return {
    domainId: input.domainId,
    subdomainId: input.subdomainId,
    fromLevel,
    toLevel,
    starsToAward: calculateStars(
      input.finalHelp ?? "INDEPENDENT",
      input.didFade ?? false,
      true,
    ),
  };
}
