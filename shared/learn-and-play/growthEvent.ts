import type { DomainId, SubdomainId } from "./taxonomy";
import type { ComplexityLevel, HelpLevel, LevelUpEvent } from "./types";
import { unlockedAbilityName } from "./quest";

export type RewardEventType =
  | "independent_success"
  | "prompted_success"
  | "faded_success"
  | "incorrect";

export interface RewardEvent {
  type: RewardEventType;
  stars: number;
  message: string;
  /** Short learner-facing reason, e.g. "Independent Choice". */
  reasonLabel: string;
}

export interface CapabilityUpdate {
  previousLevel: `L${ComplexityLevel}`;
  newLevel: `L${ComplexityLevel}`;
  unlockedAbility: string;
  domainId: DomainId;
}

export interface Achievement {
  title: string;
}

/**
 * Standardized growth payload for ActivityPlay / future API.
 * Themes never influence reward math — only presentation.
 */
export interface GrowthEvent {
  starsTotal: number;
  starsAwarded: number;
  rewardEvent: RewardEvent;
  capabilityUpdate: CapabilityUpdate | null;
  achievement: Achievement | null;
  levelUp: LevelUpEvent | null;
}

export function formatLevelLabel(level: ComplexityLevel): `L${ComplexityLevel}` {
  return `L${level}`;
}

export function buildRewardEvent(input: {
  correct: boolean;
  helpLevel: HelpLevel;
  didFade: boolean;
  starsAwarded: number;
}): RewardEvent {
  if (!input.correct) {
    return {
      type: "incorrect",
      stars: 0,
      message: "Almost! Try again with a hint if you need one.",
      reasonLabel: "Keep Going",
    };
  }

  if (input.helpLevel === "INDEPENDENT" && !input.didFade) {
    return {
      type: "independent_success",
      stars: input.starsAwarded,
      message: "You completed the challenge by yourself!",
      reasonLabel: "Independent Choice",
    };
  }

  if (input.didFade) {
    return {
      type: "faded_success",
      stars: input.starsAwarded,
      message: "You finished after using less help — nice fade!",
      reasonLabel: "Prompt Fade",
    };
  }

  return {
    type: "prompted_success",
    stars: input.starsAwarded,
    message: "You completed the challenge with help.",
    reasonLabel: "Supported Success",
  };
}

export function buildCapabilityUpdate(input: {
  domainId: DomainId;
  subdomainId: SubdomainId;
  fromLevel: ComplexityLevel;
  toLevel: ComplexityLevel;
}): CapabilityUpdate {
  return {
    previousLevel: formatLevelLabel(input.fromLevel),
    newLevel: formatLevelLabel(input.toLevel),
    unlockedAbility: unlockedAbilityName(input.subdomainId, input.toLevel),
    domainId: input.domainId,
  };
}

export function buildAchievement(input: {
  correct: boolean;
  helpLevel: HelpLevel;
  isLevelUp: boolean;
}): Achievement | null {
  if (!input.correct) return null;
  if (input.isLevelUp) return { title: "Rank Climber" };
  if (input.helpLevel === "INDEPENDENT") return { title: "Choice Champion" };
  return { title: "Quest Cleared" };
}

export function buildGrowthEvent(input: {
  starsTotal: number;
  starsAwarded: number;
  correct: boolean;
  helpLevel: HelpLevel;
  didFade: boolean;
  levelUp: LevelUpEvent | null;
  domainId: DomainId;
  subdomainId: SubdomainId;
}): GrowthEvent {
  const isLevelUp = !!input.levelUp;
  return {
    starsTotal: input.starsTotal,
    starsAwarded: input.starsAwarded,
    rewardEvent: buildRewardEvent({
      correct: input.correct,
      helpLevel: input.helpLevel,
      didFade: input.didFade,
      starsAwarded: input.starsAwarded,
    }),
    capabilityUpdate: input.levelUp
      ? buildCapabilityUpdate({
          domainId: input.domainId,
          subdomainId: input.subdomainId,
          fromLevel: input.levelUp.fromLevel,
          toLevel: input.levelUp.toLevel,
        })
      : null,
    achievement: buildAchievement({
      correct: input.correct,
      helpLevel: input.helpLevel,
      isLevelUp,
    }),
    levelUp: input.levelUp,
  };
}
