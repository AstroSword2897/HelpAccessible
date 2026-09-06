import { describe, expect, it } from "vitest";
import {
  evaluateAcceptance,
  ENGINEERING_DEFAULT_ACCEPTANCE,
} from "./acceptance";

describe("CAT acceptance", () => {
  it("refuses ship when provisional items present", () => {
    const v = evaluateAcceptance({
      rmse: 0.1,
      absBias: 0.05,
      meanItems: 20,
      thetaCorrelation: 0.95,
      seStopRate: 0.9,
      anyProvisional: true,
    });
    expect(v.pass).toBe(false);
    expect(v.shipAllowed).toBe(false);
    expect(v.reasons.some((r) => /provisional/i.test(r))).toBe(true);
    expect(v.needsReviewerRatification).toBe(true);
    expect(v.thresholds).toEqual(ENGINEERING_DEFAULT_ACCEPTANCE);
  });

  it("passes engineering defaults without provisional", () => {
    const v = evaluateAcceptance({
      rmse: 0.1,
      absBias: 0.05,
      meanItems: 20,
      thetaCorrelation: 0.95,
      seStopRate: 0.9,
      anyProvisional: false,
    });
    expect(v.pass).toBe(true);
    expect(v.shipAllowed).toBe(true);
  });
});
