import { baseStarsForHelp } from "./mapping";
import { DOMAINS, SUBDOMAINS, type DomainId, type SubdomainId } from "./taxonomy";
import type { ComplexityLevel, HelpLevel } from "./types";
import {
  coerceLapThemeId,
  themeLabel,
  type LapThemeId,
} from "./themeRegistry";

export interface QuestMetadata {
  title: string;
  objective: string;
  ability: string;
  difficulty: ComplexityLevel;
  /** Preview reward at current help (not final award). */
  reward: number;
  domainLabel: string;
  themeLabel: string;
  themeEmoji: string;
}

/** Labels come from themeRegistry so every surface says the same words. */
const THEME_EMOJI: Record<LapThemeId, string> = {
  train_station: "🚂",
  dino_dig: "🦕",
};

const THEME_OBJECTIVES: Record<LapThemeId, string> = {
  train_station: "Help the train load cargo!",
  dino_dig: "Help the dig team find the fossil!",
};

/**
 * Learner-facing quest card built from CCF domain/subdomain + theme + planned level.
 * ActivityPlay should render this — not invent copy inline.
 */
export function buildQuestMetadata(input: {
  domainId: DomainId;
  subdomainId: SubdomainId;
  plannedLevel: ComplexityLevel;
  helpLevel: HelpLevel;
  themeId: LapThemeId | string;
}): QuestMetadata {
  const themeKey = coerceLapThemeId(input.themeId);
  const ability = SUBDOMAINS[input.subdomainId].label;
  const domainLabel = DOMAINS[input.domainId].label;

  return {
    title: `${themeLabel(themeKey)} Challenge`,
    objective: THEME_OBJECTIVES[themeKey],
    ability,
    difficulty: input.plannedLevel,
    reward: baseStarsForHelp(input.helpLevel),
    domainLabel,
    themeLabel: themeLabel(themeKey),
    themeEmoji: THEME_EMOJI[themeKey],
  };
}

/** Power / ability unlock copy when high-water advances. */
export function unlockedAbilityName(
  subdomainId: SubdomainId,
  toLevel: ComplexityLevel,
): string {
  const ability = SUBDOMAINS[subdomainId].label;
  const powers: Partial<Record<SubdomainId, Partial<Record<ComplexityLevel, string>>>> = {
    comm_request: {
      2: "Ask for Help",
      3: "Ask for What I Want",
      4: "Tell Others What I Need",
      5: "Advocate Across Settings",
    },
  };
  return powers[subdomainId]?.[toLevel] ?? `${ability} Level ${toLevel}`;
}
