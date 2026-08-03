import type { DomainId, SubdomainId } from "./taxonomy";
import type { ComplexityLevel } from "./types";
import type { LapThemeId } from "./interestThemeMap";

export interface ActivityOption {
  id: string;
  label: string;
  /** Optional asset under /assets/themes/{theme}/… */
  image?: string;
  audio?: string;
  correct: boolean;
}

export interface ActivityDefinition {
  domainId: DomainId;
  subdomainId: SubdomainId;
  level: ComplexityLevel;
  interaction: {
    type: "choice";
    prompt: string;
    options: ActivityOption[];
  };
}

type ThemePack = {
  prompt: string;
  options: ActivityOption[];
};

const THEME_PACKS: Record<LapThemeId, ThemePack> = {
  train_station: {
    prompt: "Choose what the train carries",
    options: [
      {
        id: "cargo",
        label: "Train",
        image: "/assets/themes/train_station/steps/1.svg",
        audio: "Train",
        correct: true,
      },
      {
        id: "cloud",
        label: "Cloud",
        image: "/assets/themes/train_station/steps/2.svg",
        audio: "Cloud",
        correct: false,
      },
      {
        id: "chair",
        label: "Chair",
        audio: "Chair",
        correct: false,
      },
    ],
  },
  dino_dig: {
    prompt: "Choose what the dig team needs",
    options: [
      {
        id: "fossil",
        label: "Fossil",
        image: "/assets/themes/dino_dig/steps/1.svg",
        audio: "Fossil",
        correct: true,
      },
      {
        id: "rock",
        label: "Rock",
        image: "/assets/themes/dino_dig/steps/2.svg",
        audio: "Rock",
        correct: false,
      },
      {
        id: "leaf",
        label: "Leaf",
        audio: "Leaf",
        correct: false,
      },
    ],
  },
  default: {
    prompt: "Pick the matching card",
    options: [
      { id: "a", label: "Star", audio: "Star", correct: true },
      { id: "b", label: "Cloud", audio: "Cloud", correct: false },
      { id: "c", label: "Chair", audio: "Chair", correct: false },
    ],
  },
};

/**
 * CCF + theme → activity template the UI renders.
 * Keeps TrialCanvas data out of ActivityPlay.
 */
export function resolveActivityDefinition(input: {
  domainId: DomainId;
  subdomainId: SubdomainId;
  level: ComplexityLevel;
  themeId: LapThemeId | string;
}): ActivityDefinition {
  const themeKey = (input.themeId in THEME_PACKS ? input.themeId : "default") as LapThemeId;
  const pack = THEME_PACKS[themeKey];

  return {
    domainId: input.domainId,
    subdomainId: input.subdomainId,
    level: input.level,
    interaction: {
      type: "choice",
      prompt: pack.prompt,
      options: pack.options,
    },
  };
}
