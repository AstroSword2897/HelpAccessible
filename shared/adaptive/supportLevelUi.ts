export type AdaptiveSupportLevel = 1 | 2 | 3;

export type AdaptiveSupportRuntime = {
  interactionDensity: "low" | "medium" | "high";
  singleFocus: boolean;
  transitionGate: boolean;
  communicationSuccessRate: number;
  sessionLoadScore: number;
};

export type SupportLevelUi = {
  baselineLevel: AdaptiveSupportLevel;
  level: AdaptiveSupportLevel;
  adaptation: "increased" | "baseline" | "faded";
  helpAmount: "low" | "moderate" | "high";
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

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.max(0, Math.min(1, value));
}

function runtimeHelpAdjustment(runtime: AdaptiveSupportRuntime): -1 | 0 | 1 {
  const communicationNeed = 1 - clampUnit(runtime.communicationSuccessRate);
  const densityNeed =
    runtime.interactionDensity === "low" ? 1 : runtime.interactionDensity === "high" ? 0 : 0.5;
  const helpNeedScore =
    communicationNeed * 0.55 +
    clampUnit(runtime.sessionLoadScore) * 0.25 +
    (runtime.singleFocus ? 0.1 : 0) +
    (runtime.transitionGate ? 0.05 : 0) +
    densityNeed * 0.05;

  // Move at most one step from the assessed baseline so a single event cannot
  // abruptly transform the entire communication surface.
  if (helpNeedScore >= 0.65) return 1;
  if (helpNeedScore <= 0.3) return -1;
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
