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

/**
 * V1-10 (docs/backlog/V1-10-tile-icons-scale.md): a size relative to the Talk tile, as a share of its width (CSS
 * container units), kept between a minimum and a maximum in rem.
 */
export type TileRelativeSize = { shareCqi: number; minRem: number; maxRem: number };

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
  /** Icon or caregiver picture inside a Talk tile; more help means bigger. */
  tileIcon: TileRelativeSize;
  /** Talk tile label text; more help means bigger. */
  tileLabel: TileRelativeSize;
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
    tileIcon: { shareCqi: 30, minRem: 2.25, maxRem: 3.5 },
    tileLabel: { shareCqi: 7, minRem: 0.875, maxRem: 1 },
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
    tileIcon: { shareCqi: 34, minRem: 2.5, maxRem: 4.25 },
    tileLabel: { shareCqi: 7.5, minRem: 0.9375, maxRem: 1.125 },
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
    tileIcon: { shareCqi: 40, minRem: 3, maxRem: 5.5 },
    tileLabel: { shareCqi: 8, minRem: 1, maxRem: 1.375 },
    showTalkInstruction: true,
    talkInstruction: "First choose a board. Then tap a word or picture to speak.",
  },
};

export function normalizeSupportLevel(value: number | null | undefined): AdaptiveSupportLevel {
  const numericLevel = typeof value === "number" && Number.isFinite(value) ? value : 2;
  return Math.max(1, Math.min(3, Math.round(numericLevel))) as AdaptiveSupportLevel;
}

/**
 * The baseline before live adaptation: the server's level (adaptive UI contract), then the latest assessment's, then
 * Level 2. Owner decision (2026-11-21): with no assessment the tablet uses Level 2, as before; enrolment complexity is
 * not an input unless the owner approves that mapping later.
 */
export function baselineSupportLevel(
  contractLevel: number | null | undefined,
  assessmentLevel: number | null | undefined,
): AdaptiveSupportLevel {
  return normalizeSupportLevel(contractLevel ?? assessmentLevel ?? 2);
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

/** The schema maximum for a caregiver's wait (instructionalSupportSchema). */
const MAX_WAIT_MS_BEFORE_PROMPT = 60_000;

/**
 * Applies the effective assistance level inside the caregiver's settings, which are hard limits: the wait before a
 * prompt is never shorter than configured and prompts per item never exceed the configured maximum (Gate 3 owner
 * review). Levels 2 and 3 use the settings unchanged; showing prompts sooner than the caregiver chose would need
 * their approval. Level 1 (less help) may wait longer, up to the schema maximum, and uses at most one prompt.
 * Depends only on the target level and the settings, so an abrupt level change has no carry-over.
 */
export function instructionalSupportForLevel(
  configured: InstructionalSupport,
  ui: Pick<SupportLevelUi, "level">,
): InstructionalSupport {
  if (ui.level !== 1) return configured;
  const longerWait = Math.min(MAX_WAIT_MS_BEFORE_PROMPT, Math.round(configured.waitTimeMsBeforePrompt * 1.5));
  return {
    ...configured,
    waitTimeMsBeforePrompt: Math.max(configured.waitTimeMsBeforePrompt, longerWait),
    maxPromptsPerItem: Math.min(configured.maxPromptsPerItem, 1),
  };
}
