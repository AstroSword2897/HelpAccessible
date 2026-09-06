import { beforeEach, describe, expect, it, vi } from "vitest";
import { MismatchError, storageKeyForChild } from "@shared/learn-and-play";

const enqueueTrial = vi.fn().mockResolvedValue("accepted");

vi.mock("@/lib/learn-and-play/offlineQueue", () => ({
  enqueueTrial: (...args: unknown[]) => enqueueTrial(...args),
}));

vi.mock("@/lib/learn-and-play/analytics", () => ({
  trackLapEvent: vi.fn(),
}));

import { completeActivityTrial } from "./completeActivityTrial";
import { trialPipeline } from "./trialPipeline";

describe("trialPipeline / completeActivityTrial lifecycle", () => {
  beforeEach(() => {
    enqueueTrial.mockClear();
    localStorage.clear();
  });

  it("startTrial blocks on mismatch without override", () => {
    expect(() =>
      trialPipeline.startTrial({
        plannedLevel: 5,
        independentLevel: 1,
      }),
    ).toThrow(MismatchError);
  });

  it("startTrial allows mismatch with override", () => {
    expect(() =>
      trialPipeline.startTrial({
        plannedLevel: 5,
        independentLevel: 1,
        override: { reason: "clinician approved" },
      }),
    ).not.toThrow();
  });

  it("correct + INDEPENDENT increments independence and awards stars", async () => {
    const childId = 42;
    const result = await completeActivityTrial({
      childId,
      domainId: "communication",
      subdomainId: "comm_request",
      plannedLevel: 2,
      independentLevel: 2,
      helpLevel: "INDEPENDENT",
      promptStepCount: 0,
      themeId: "train_station",
      choice: {
        selectedOptionId: "a",
        correct: true,
        firstResponseLatencyMs: 120,
      },
    });

    expect(enqueueTrial).toHaveBeenCalledTimes(1);
    expect(result.starsAwarded).toBeGreaterThan(0);
    expect(result.finalHelp).toBe("INDEPENDENT");
    expect(result.levelUp).not.toBeNull();
    expect(Number(localStorage.getItem(storageKeyForChild(childId, "stars")))).toBe(
      result.starsTotal,
    );
    expect(localStorage.getItem(storageKeyForChild(childId, "highWater:communication"))).toBe("3");
  });

  it("incorrect steps help down and awards zero stars", async () => {
    const childId = 7;
    const result = await completeActivityTrial({
      childId,
      domainId: "social",
      subdomainId: "soc_peer",
      plannedLevel: 2,
      independentLevel: 2,
      helpLevel: "INDEPENDENT",
      promptStepCount: 0,
      themeId: "train_station",
      choice: {
        selectedOptionId: "b",
        correct: false,
        firstResponseLatencyMs: 80,
      },
    });

    expect(result.steppedDown).toBe(true);
    expect(result.finalHelp).not.toBe("INDEPENDENT");
    expect(result.starsAwarded).toBe(0);
    expect(result.levelUp).toBeNull();
    expect(Number(localStorage.getItem(storageKeyForChild(childId, "stars")) || 0)).toBe(0);
  });

  it("duplicate earn trialId does not double-count stars", async () => {
    const childId = 9;
    const first = await completeActivityTrial({
      childId,
      domainId: "communication",
      subdomainId: "comm_request",
      plannedLevel: 1,
      independentLevel: 1,
      helpLevel: "INDEPENDENT",
      promptStepCount: 0,
      themeId: "train_station",
      choice: { selectedOptionId: "a", correct: true, firstResponseLatencyMs: 50 },
    });

    const trial = enqueueTrial.mock.calls[0]?.[0] as { trialId: string };
    // Force a second completeTrial with same trialId via pipeline
    await trialPipeline.completeTrial({
      trial: {
        trialId: trial.trialId,
        childId,
        domainId: "communication",
        subdomainId: "comm_request",
        plannedLevel: 1,
        selectedOptionId: "a",
        correct: true,
        startedAtMs: 1,
        firstResponseLatencyMs: 50,
        endedAtMs: 2,
        finalHelpLevel: "INDEPENDENT",
        promptStepCount: 0,
        errorCorrectionCount: 0,
        didFade: false,
        context: "game",
        themeId: "train_station",
      },
      previousHighWater: 1,
      nextIndependent: 2,
      isLevelUp: true,
    });

    expect(Number(localStorage.getItem(storageKeyForChild(childId, "stars")))).toBe(first.starsTotal);
  });
});
