import { describe, expect, it } from "vitest";
import { MOTION, criticalSpring, pressVariants } from "./limits";

describe("motion limits (docs/UI_REFRESH.md)", () => {
  it("feedback stays within 80-250 ms and rewards within 700 ms", () => {
    expect(MOTION.pressDownMs).toBeGreaterThanOrEqual(80);
    expect(MOTION.pressUpMs).toBeLessThanOrEqual(MOTION.feedbackMaxMs);
    expect(MOTION.feedbackMaxMs).toBeLessThanOrEqual(250);
    expect(MOTION.rewardMaxMs).toBeLessThanOrEqual(700);
  });

  it("the spring is at least critically damped: no overshoot", () => {
    const mass = criticalSpring.mass ?? 1;
    expect(criticalSpring.damping).toBeGreaterThanOrEqual(2 * Math.sqrt(criticalSpring.stiffness * mass));
  });

  it("Calm press has no movement; other tiers travel at most the feedback limit", () => {
    expect(pressVariants.calm.press).toEqual({});
    for (const t of ["standard", "lively"] as const) {
      const y = (pressVariants[t].press as { y: number }).y;
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThanOrEqual(MOTION.feedbackTravelPx);
    }
  });
});
