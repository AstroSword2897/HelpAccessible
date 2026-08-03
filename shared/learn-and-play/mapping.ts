import type { ComplexityLevel, HelpLevel, PromptOrdinal, RankLabel } from "./types";
import { PROMPT_LEVEL_MAX } from "./types";

export const LEVEL_TO_RANK: Record<ComplexityLevel, RankLabel> = {
  1: "Explorer",
  2: "Builder",
  3: "Problem Solver",
  4: "Hero",
  5: "Master",
};

// Components for the mapping
export const HELP_ENERGY_PERCENT: Record<HelpLevel, 100 | 80 | 60 | 40 | 20> = {
  INDEPENDENT: 100,
  VISUAL: 80,
  VERBAL: 60,
  MODEL: 40,
  PHYSICAL: 20,
};

export const HELP_BASE_STARS: Record<HelpLevel, number> = {
  INDEPENDENT: 5,
  VISUAL: 4,
  VERBAL: 3,
  MODEL: 2,
  PHYSICAL: 1,
};

export const HELP_TO_ORDINAL: Record<HelpLevel, PromptOrdinal> = {
  INDEPENDENT: 0,
  VISUAL: 1,
  VERBAL: 2,
  MODEL: 3,
  PHYSICAL: 4,
};

export const ORDINAL_TO_HELP: Record<PromptOrdinal, HelpLevel> = {
  0: "INDEPENDENT",
  1: "VISUAL",
  2: "VERBAL",
  3: "MODEL",
  4: "PHYSICAL",
};

export const HELP_STEP_DOWN: Record<HelpLevel, HelpLevel> = {
  INDEPENDENT: "VISUAL",
  VISUAL: "VERBAL",
  VERBAL: "MODEL",
  MODEL: "PHYSICAL",
  PHYSICAL: "PHYSICAL",
};

export const HELP_LEVELS: HelpLevel[] = [
  "INDEPENDENT",
  "VISUAL",
  "VERBAL",
  "MODEL",
  "PHYSICAL",
];

// Wrapping the mapping
export const COMPLEXITY_LEVELS: ComplexityLevel[] = [1, 2, 3, 4, 5];

export function rankLabelForLevel(level: ComplexityLevel): RankLabel {
  return LEVEL_TO_RANK[level];
}

export function energyPercentForHelp(help: HelpLevel): 100 | 80 | 60 | 40 | 20 {
  return HELP_ENERGY_PERCENT[help];
}

export function baseStarsForHelp(help: HelpLevel): number {
  return HELP_BASE_STARS[help];
}

export function promptOrdinalForHelp(help: HelpLevel): PromptOrdinal {
  return HELP_TO_ORDINAL[help];
}

export function helpForOrdinal(ordinal: PromptOrdinal): HelpLevel {
  if (ordinal < 0 || ordinal > PROMPT_LEVEL_MAX) {
    throw new Error(`Prompt ordinal out of range: ${ordinal}`);
  }
  return ORDINAL_TO_HELP[ordinal];
}

export function stepDownHelp(help: HelpLevel): HelpLevel {
  return HELP_STEP_DOWN[help];
}
