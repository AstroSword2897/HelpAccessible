import { describe, expect, it } from "vitest";
import {
  applyOutcomeFeedbackToPattern,
  detectPossibleAdverse,
  OutcomeCalibration,
} from "./outcomeCalibration";

describe("applyOutcomeFeedbackToPattern", () => {
  it("applies +0.05 completion boost capped at 1.0", () => {
    const mid = applyOutcomeFeedbackToPattern({
      patternId: "SEVERITY_RISING",
      engineConfidence: 0.8,
      completedWithin7d: true,
    });
    expect(mid.engineConfidence).toBeCloseTo(0.85, 10);
    expect(mid.impacts).toHaveLength(1);
    expect(mid.impacts[0]).toMatchObject({
      kind: "completion_boost",
      patternId: "SEVERITY_RISING",
      evidenceCitationKey: "reinforcement_differential",
    });

    const capped = applyOutcomeFeedbackToPattern({
      patternId: "SEVERITY_RISING",
      engineConfidence: 0.98,
      completedWithin7d: true,
    });
    expect(capped.engineConfidence).toBe(1);
    expect(capped.impacts[0]?.kind).toBe("completion_boost");
  });

  it("applies neglect_cap at 0.6 when recommendations ≥3 and completions=0", () => {
    const result = applyOutcomeFeedbackToPattern({
      patternId: "ENGAGEMENT_GAP",
      engineConfidence: 0.9,
      recommendationCountsSince28d: OutcomeCalibration.neglectRecommendationThreshold,
      completionCountsSince28d: 0,
    });
    expect(result.engineConfidence).toBe(OutcomeCalibration.neglectConfidenceCap);
    expect(result.impacts).toHaveLength(1);
    expect(result.impacts[0]).toMatchObject({
      kind: "neglect_cap",
      patternId: "ENGAGEMENT_GAP",
    });
  });

  it("does not apply neglect_cap when confidence is already ≤ cap", () => {
    const result = applyOutcomeFeedbackToPattern({
      patternId: "ENGAGEMENT_GAP",
      engineConfidence: 0.5,
      recommendationCountsSince28d: 5,
      completionCountsSince28d: 0,
    });
    expect(result.engineConfidence).toBe(0.5);
    expect(result.impacts).toHaveLength(0);
  });

  it("has no impact when neither completion boost nor neglect conditions apply", () => {
    const result = applyOutcomeFeedbackToPattern({
      patternId: "LOW_RECOVERY_RATE",
      engineConfidence: 0.7,
      completedWithin7d: false,
      recommendationCountsSince28d: 2,
      completionCountsSince28d: 0,
    });
    expect(result.engineConfidence).toBe(0.7);
    expect(result.impacts).toHaveLength(0);
  });

  it("treats missing rec/completion counts as zero (no neglect)", () => {
    const result = applyOutcomeFeedbackToPattern({
      patternId: "LOW_RECOVERY_RATE",
      engineConfidence: 0.9,
    });
    expect(result.engineConfidence).toBe(0.9);
    expect(result.impacts).toHaveLength(0);
  });

  it("applies boost then neglect_cap when both conditions apply", () => {
    // 0.58 + 0.05 = 0.63, then capped to 0.6
    const result = applyOutcomeFeedbackToPattern({
      patternId: "SEVERITY_RISING",
      engineConfidence: 0.58,
      completedWithin7d: true,
      recommendationCountsSince28d: 3,
      completionCountsSince28d: 0,
    });
    expect(result.engineConfidence).toBe(OutcomeCalibration.neglectConfidenceCap);
    expect(result.impacts.map((i) => i.kind)).toEqual(["completion_boost", "neglect_cap"]);
  });

  it("skips neglect when there is at least one completion", () => {
    const result = applyOutcomeFeedbackToPattern({
      patternId: "SEVERITY_RISING",
      engineConfidence: 0.9,
      recommendationCountsSince28d: 5,
      completionCountsSince28d: 1,
    });
    expect(result.engineConfidence).toBe(0.9);
    expect(result.impacts).toHaveLength(0);
  });
});

describe("detectPossibleAdverse", () => {
  it("returns true when Δhigh ≥ 2 and hadRecentCompletion", () => {
    expect(
      detectPossibleAdverse({
        priorSnapshotHighCount: 1,
        currentHighCount: 3,
        hadRecentCompletion: true,
      }),
    ).toBe(true);

    expect(
      detectPossibleAdverse({
        priorSnapshotHighCount: 0,
        currentHighCount: OutcomeCalibration.adverseHighCountDelta,
        hadRecentCompletion: true,
      }),
    ).toBe(true);
  });

  it("returns false when there was no recent completion", () => {
    expect(
      detectPossibleAdverse({
        priorSnapshotHighCount: 1,
        currentHighCount: 10,
        hadRecentCompletion: false,
      }),
    ).toBe(false);

    expect(
      detectPossibleAdverse({
        priorSnapshotHighCount: 1,
        currentHighCount: 10,
      }),
    ).toBe(false);
  });

  it("returns false when prior or current high count is undefined", () => {
    expect(
      detectPossibleAdverse({
        currentHighCount: 5,
        hadRecentCompletion: true,
      }),
    ).toBe(false);

    expect(
      detectPossibleAdverse({
        priorSnapshotHighCount: 1,
        hadRecentCompletion: true,
      }),
    ).toBe(false);
  });

  it("returns false when high-count delta is insufficient", () => {
    expect(
      detectPossibleAdverse({
        priorSnapshotHighCount: 2,
        currentHighCount: 3,
        hadRecentCompletion: true,
      }),
    ).toBe(false);

    expect(
      detectPossibleAdverse({
        priorSnapshotHighCount: 5,
        currentHighCount: 4,
        hadRecentCompletion: true,
      }),
    ).toBe(false);
  });
});
