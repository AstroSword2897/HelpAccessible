import { describe, expect, it } from "vitest";
import { computeLPI } from "./lpi";
import type { TrialResult } from "../types";

describe("computeLPI", () => {
  it("requires latency and integer probe fields", () => {
    expect(computeLPI([])).toMatchObject({ status: "insufficient_data" });
    expect(
      computeLPI([
        {
          trialId: "bad",
          childId: 1,
          domainId: "learning",
          subdomainId: "lrn_attend",
          plannedLevel: 3,
          selectedOptionId: "a",
          correct: true,
          startedAtMs: 0,
          firstResponseLatencyMs: 1000,
          endedAtMs: 2000,
          finalHelpLevel: "VISUAL",
          promptStepCount: 1.5 as unknown as number,
          errorCorrectionCount: 0,
          didFade: true,
          context: "game",
          themeId: "train_station",
        },
      ]),
    ).toMatchObject({ status: "insufficient_data" });
  });

  it("scores probes with latency", () => {
    const trial: TrialResult = {
      trialId: "t1",
      childId: 1,
      domainId: "learning",
      subdomainId: "lrn_attend",
      plannedLevel: 3,
      selectedOptionId: "a",
      correct: true,
      startedAtMs: 0,
      firstResponseLatencyMs: 1000,
      endedAtMs: 2000,
      finalHelpLevel: "VISUAL",
      promptStepCount: 1,
      errorCorrectionCount: 0,
      didFade: true,
      context: "game",
      themeId: "train_station",
    };
    const result = computeLPI([trial]);
    expect(result.status).toBe("ok");
    expect(result.value).not.toBeNull();
  });
});
