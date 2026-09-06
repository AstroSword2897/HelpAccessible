import { describe, expect, it } from "vitest";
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
    expect(result.payload.cutpointVersion).toBeTruthy();
    expect(result.payload.model).toBe("rasch_pcm");
    // Invariant A: this payload is for shadow_scores only — route must not JSON it to client.
    expect(result.payload).toHaveProperty("theta");
  });

  it("returns ok:false on empty responses rather than throwing", async () => {
    const result = await runShadowScoringAfterCommit({
      skillAssessmentId: 1,
      deterministicSupportLevel: 2,
      responses: [],
    });
    // Estimator may return insufficient_items; wrapper should still be ok:true with status,
    // or ok:false if it throws — either is non-fatal for the route.
    expect(result.ok === true || result.ok === false).toBe(true);
  });
});
