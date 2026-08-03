import { DEFAULT_SCORING_CONFIG, type ScoringConfig } from "./types";

export function getScoringConfig(overrides?: Partial<ScoringConfig>): ScoringConfig {
  return { ...DEFAULT_SCORING_CONFIG, ...overrides };
}

export { DEFAULT_SCORING_CONFIG };
