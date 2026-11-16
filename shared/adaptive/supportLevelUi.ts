import type { InstructionalSupport } from "@shared/instructional-safety/instructionalSupport";

export type AdaptiveSupportLevel = 1 | 2 | 3;

export type AdaptiveSupportRuntime = {
  interactionDensity: "low" | "medium" | "high";
  singleFocus: boolean;
  transitionGate: boolean;
  communicationSuccessRate: number;
  sessionLoadScore: number;
  stabilityIndex: number;
};

export type SupportLevelUi = {
  baselineLevel: AdaptiveSupportLevel;
  level: AdaptiveSupportLevel;
  adaptation: "increased" | "baseline" | "faded";
  helpAmount: "low" | "moderate" | "high";
  template: "independent" | "guided" | "step-by-step";
  promptingLevel: "minimal" | "moderate" | "high";
  density: "compact" | "comfortable" | "spacious";
  columnReduction: 0 | 1 | 2;
  tileMinHeightRem: number;
  supportWordMinSizePx: number;
  showTalkInstruction: boolean;
  talkInstruction: string | null;
};

type SupportLevelPresentation = Omit<SupportLevelUi, "baselineLevel" | "adaptation">;

const SUPPORT_LEVEL_UI: Record<AdaptiveSupportLevel, SupportLevelPresentation> = {
  1: {
    level: 1,
    helpAmount: "low",
    template: "independent",
    promptingLevel: "minimal",
    density: "compact",
    columnReduction: 0,
    tileMinHeightRem: 6.5,
    supportWordMinSizePx: 72,
    showTalkInstruction: false,
    talkInstruction: null,
  },
  2: {
    level: 2,
    helpAmount: "moderate",
    template: "guided",
    promptingLevel: "moderate",
    density: "comfortable",
    columnReduction: 1,
    tileMinHeightRem: 7.5,
    supportWordMinSizePx: 80,
    showTalkInstruction: true,
    talkInstruction: "Choose what you want to say, then tap it.",
  },
  3: {
    level: 3,
    helpAmount: "high",
    template: "step-by-step",
    promptingLevel: "high",
    density: "spacious",
    columnReduction: 2,
    tileMinHeightRem: 9,
    supportWordMinSizePx: 88,
    showTalkInstruction: true,
    talkInstruction: "First choose a board. Then tap a word or picture to speak.",
  },
};

export function normalizeSupportLevel(value: number | null | undefined): AdaptiveSupportLevel {
  const numericLevel = typeof value === "number" && Number.isFinite(value) ? value : 2;
  return Math.max(1, Math.min(3, Math.round(numericLevel))) as AdaptiveSupportLevel;
}

/** Assessment wins; before assessment, enrollment complexity supplies the inverse support baseline. */
export function baselineSupportLevel(
  assessmentLevel: number | null | undefined,
  profileComplexity: number | null | undefined,
): AdaptiveSupportLevel {
  if (assessmentLevel != null) return normalizeSupportLevel(assessmentLevel);
  return normalizeSupportLevel(4 - normalizeSupportLevel(profileComplexity));
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.max(0, Math.min(1, value));
}

function runtimeHelpAdjustment(runtime: AdaptiveSupportRuntime): -1 | 0 | 1 {
  const communicationSuccess = clampUnit(runtime.communicationSuccessRate);
  const sessionLoad = clampUnit(runtime.sessionLoadScore);
  const stability = clampUnit(runtime.stabilityIndex);
  const needsMoreHelp =
    communicationSuccess <= 0.35 ||
    sessionLoad >= 0.7 ||
    stability <= 0.35 ||
    runtime.singleFocus ||
    runtime.transitionGate ||
    runtime.interactionDensity === "low";
  const readyToFade =
    communicationSuccess >= 0.85 &&
    sessionLoad <= 0.5 &&
    stability >= 0.65 &&
    !runtime.singleFocus &&
    !runtime.transitionGate &&
    runtime.interactionDensity !== "low";

  // Move at most one step from the assessed baseline so a single event cannot
  // abruptly transform the entire communication surface.
  if (needsMoreHelp) return 1;
  if (readyToFade) return -1;
  return 0;
}

export function supportLevelUi(
  value: number | null | undefined,
  runtime?: AdaptiveSupportRuntime | null,
): SupportLevelUi {
  const baselineLevel = normalizeSupportLevel(value);
  const adjustment = runtime ? runtimeHelpAdjustment(runtime) : 0;
  const level = normalizeSupportLevel(baselineLevel + adjustment);
  return {
    ...SUPPORT_LEVEL_UI[level],
    baselineLevel,
    adaptation: level > baselineLevel ? "increased" : level < baselineLevel ? "faded" : "baseline",
  };
}

/**
 * Applies the effective assistance level without bypassing caregiver prompt limits.
 * Higher assistance starts configured prompts sooner; lower assistance allows more
 * independent wait time and uses at most one prompt per item.
 */
export function instructionalSupportForLevel(
  configured: InstructionalSupport,
  ui: Pick<SupportLevelUi, "level">,
): InstructionalSupport {
  if (ui.level === 2) return configured;
  if (ui.level === 1) {
    return {
      ...configured,
      waitTimeMsBeforePrompt: Math.min(60_000, Math.round(configured.waitTimeMsBeforePrompt * 1.5)),
      maxPromptsPerItem: Math.min(configured.maxPromptsPerItem, 1),
    };
  }
  return {
    ...configured,
    waitTimeMsBeforePrompt: Math.max(0, Math.round(configured.waitTimeMsBeforePrompt * 0.5)),
  };
}
