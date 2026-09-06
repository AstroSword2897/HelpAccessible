import { describe, expect, it } from "vitest";
import { computeSDI } from "./sdi";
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

describe("computeSDI", () => {
  it("returns insufficient_data for empty trials", () => {
    expect(computeSDI([])).toMatchObject({
      status: "insufficient_data",
      value: null,
    });
  });

  it("scales mean ordinal to 0–100", () => {
    const result = computeSDI([
      trial({ finalHelpLevel: "INDEPENDENT" }),
      trial({ finalHelpLevel: "PHYSICAL" }),
    ]);
    expect(result.status).toBe("ok");
    expect(result.value).toBe(50);
  });
});
