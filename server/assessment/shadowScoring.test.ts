import { describe, expect, it } from "vitest";
import { CUTPOINT_VERSION } from "@shared/assessment/psychometrics/shadowClassification";
import { runShadowScoringAfterCommit } from "./shadowScoring";

describe("runShadowScoringAfterCommit", () => {
  it("returns ok payload without throwing on valid responses", async () => {
    const result = await runShadowScoringAfterCommit({
      skillAssessmentId: 42,
      deterministicSupportLevel: 2,
      responses: [
        {
          itemCode: "communication.01",
          response: 2,
          difficultyB: 0,
          stepThresholds: [-0.5, 0.5],
          provisional: true,
        },
        {
          itemCode: "social.01",
          response: 1,
          difficultyB: 0.2,
          stepThresholds: [-0.5, 0.5],
          provisional: true,
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payload.skillAssessmentId).toBe(42);
    expect(result.payload.cutpointVersion).toBe(CUTPOINT_VERSION);
    expect(result.payload.model).toBe("rasch_pcm");
    // This payload goes to shadow_scores only; the route never returns it (Invariant A, route level).
    // One lowest-category response puts the estimate below the bank's centre.
    expect(Number.isFinite(result.payload.theta)).toBe(true);
    expect(result.payload.theta as number).toBeLessThan(0);
  });

  it("returns ok:true with a no_items estimate on empty responses rather than throwing", async () => {
    const result = await runShadowScoringAfterCommit({
      skillAssessmentId: 1,
      deterministicSupportLevel: 2,
      responses: [],
    });
    expect(result).toMatchObject({
      ok: true,
      payload: {
        estimatorStatus: "no_items",
        itemsUsed: 0,
        shadowSupportLevel: null,
        standardError: null,
        // TO CONFIRM (docs/backlog/TEST-weak-tests-assessment.md): theta is reported as 0 with no answers.
        theta: 0,
      },
    });
  });
});
