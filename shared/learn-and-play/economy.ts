import { baseStarsForHelp } from "./mapping";
import type { HelpLevel } from "./types";

export const STAR_ECONOMY = {
  configVersion: "1.0.0",
  promptFadeBonus: 1,
  levelUpBonus: 25,
} as const;

export type StarEconomyConfig = {
  configVersion: string;
  promptFadeBonus: number;
  levelUpBonus: number;
};

export type EconomySnapshot = {
  configVersion: string;
  helpLevel: HelpLevel;
  baseStars: number;
  fadeBonusApplied: number;
  levelUpBonusApplied: number;
};

function bonusAmount(enabled: boolean, amount: number): number {
  return enabled ? amount : 0;
}

/**
 * Actual star award after a trial. Theme must never be an argument.
 * Projection preview uses `baseStarsForHelp` only via `projectGameState`.
 */
export function calculateStars(
  helpLevel: HelpLevel,
  didFade: boolean,
  isLevelUp: boolean,
  config: StarEconomyConfig = STAR_ECONOMY,
): number {
  const baseStars = baseStarsForHelp(helpLevel);
  return (
    baseStars +
    bonusAmount(didFade, config.promptFadeBonus) +
    bonusAmount(isLevelUp, config.levelUpBonus)
  );
}

export function buildEconomySnapshot(
  helpLevel: HelpLevel,
  didFade: boolean,
  isLevelUp: boolean,
  config: StarEconomyConfig = STAR_ECONOMY,
): EconomySnapshot {
  const baseStars = baseStarsForHelp(helpLevel);

  return {
    configVersion: config.configVersion,
    helpLevel,
    baseStars,
    fadeBonusApplied: bonusAmount(didFade, config.promptFadeBonus),
    levelUpBonusApplied: bonusAmount(isLevelUp, config.levelUpBonus),
  };
}