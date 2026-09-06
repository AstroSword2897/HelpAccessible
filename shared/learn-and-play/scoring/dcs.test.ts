import { describe, expect, it } from "vitest";
import { computeDCS } from "./dcs";
import type { TrialResult } from "../types";

function trial(partial: Partial<TrialResult>): TrialResult {
  return {
    trialId: "t1",
    childId: 1,
    domainId: "communication",
    subdomainId: "comm_request",
    plannedLevel: 2,
    selectedOptionId: "a",
    correct: true,
    startedAtMs: 0,
    firstResponseLatencyMs: 500,
    endedAtMs: 1000,
    finalHelpLevel: "INDEPENDENT",
    promptStepCount: 0,
    errorCorrectionCount: 0,
    didFade: false,
    context: "game",
    themeId: "train_station",
    ...partial,
  };
}

describe("computeDCS", () => {
  it("never invents a score for game-only trials", () => {
    const result = computeDCS([trial({ context: "game" }), trial({ context: "game" })]);
    expect(result.status).toBe("insufficient_data");
    expect(result.reason).toBe("single_context_game_only");
    expect(result.value).toBeNull();
  });

  it("computes when multiple contexts exist", () => {
    const result = computeDCS(
      [trial({ context: "game", correct: true }), trial({ context: "in_person", correct: true })],
      1,
    );
    expect(result.status).toBe("ok");
    expect(result.value).toBe(100);
  });
});
