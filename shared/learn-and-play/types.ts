import type { DomainId, SubdomainId } from "./taxonomy";

export type ComplexityLevel = 1 | 2 | 3 | 4 | 5;
export type HelpLevel = "INDEPENDENT" | "VISUAL" | "VERBAL" | "MODEL" | "PHYSICAL";
export type PromptOrdinal = 0 | 1 | 2 | 3 | 4;
export type RankLabel = "Explorer" | "Builder" | "Problem Solver" | "Hero" | "Master";
export type TrialContext = "game" | "in_person" | "caregiver_report";

export const PROMPT_LEVEL_MAX = 4 as const;

export interface CCFSnapshot {
  domainId: DomainId;
  subdomainId?: SubdomainId;
  independentLevel: ComplexityLevel;
  supportedLevel: ComplexityLevel;
  currentPromptLevel: HelpLevel;
  lpi?: number;
  sdi?: number;
  dcs?: number;
}

export interface GameStateProjection {
  rank: RankLabel;
  rankLevel: ComplexityLevel;
  maxPotentialRank: ComplexityLevel;
  helpEnergyPercent: 100 | 80 | 60 | 40 | 20;
  helpLevel: HelpLevel;
  /**
   * Base stars preview from current help level only — NOT the final award.
   * Final awards use `calculateStars(helpLevel, didFade, isLevelUp)` after a trial.
   */
  starsEligible: number;
  meta: { clampedSupported: boolean };
}

export interface TrialResult {
  trialId: string;
  childId: number;
  domainId: DomainId;
  subdomainId: SubdomainId;
  plannedLevel: ComplexityLevel;
  selectedOptionId: string;
  correct: boolean;
  startedAtMs: number;
  firstResponseLatencyMs: number;
  endedAtMs: number;
  finalHelpLevel: HelpLevel;
  promptStepCount: number;
  errorCorrectionCount: number;
  didFade: boolean;
  context: TrialContext;
  generalizationFlag?: boolean;
  retentionFlag?: boolean;
  /** Analytics / skin only — never passed into calculateStars. */
  themeId: string;
  routineSessionId?: string;
}

export interface StarEarnRecord {
  earnId: string;
  childId: number;
  trialId: string;
  starsAwarded: number;
  awardedAtIso: string;
  economySnapshot: {
    configVersion: string;
    helpLevel: HelpLevel;
    baseStars: number;
    fadeBonusApplied: number;
    levelUpBonusApplied: number;
  };
}

export interface LevelUpEvent {
  domainId: DomainId;
  subdomainId?: SubdomainId;
  fromLevel: ComplexityLevel;
  toLevel: ComplexityLevel;
  starsToAward: number;
}
