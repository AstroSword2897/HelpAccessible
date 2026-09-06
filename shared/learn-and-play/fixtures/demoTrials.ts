import type { ComplexityLevel, TrialResult } from "@shared/learn-and-play";

/** Named demo fixture — game-only context so DCS returns insufficient_data. */
export function demoGameOnlyTrial(childId: number): TrialResult {
  return {
    trialId: "demo-game-only",
    childId,
    domainId: "communication",
    subdomainId: "comm_request",
    plannedLevel: 2,
    selectedOptionId: "a",
    correct: true,
    startedAtMs: 0,
    firstResponseLatencyMs: 400,
    endedAtMs: 800,
    finalHelpLevel: "INDEPENDENT",
    promptStepCount: 0,
    errorCorrectionCount: 0,
    didFade: false,
    context: "game",
    themeId: "train_station",
  };
}

export function asComplexityLevel(value: number): ComplexityLevel {
  const n = Math.max(1, Math.min(5, Math.round(value)));
  return n as ComplexityLevel;
}
