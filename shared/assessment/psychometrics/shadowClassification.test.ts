import { describe, expect, it } from "vitest";
import {
  CUTPOINT_VERSION,
  classifyShadowSupportLevel,
  computeTccCutpoints,
  expectedMeanScore,
} from "./shadowClassification";
import type { PcmItemParams } from "./pcm";

const bank: PcmItemParams[] = Array.from({ length: 12 }, () => ({
  difficultyB: 0,
  stepThresholds: [-0.5, 0.5] as const,
}));

describe("shadowClassification", () => {
  it("exports cutpoint version", () => {
    expect(CUTPOINT_VERSION).toBe("tcc-invert-v1");
  });

  it("expectedMeanScore rises with theta", () => {
    const a = expectedMeanScore(-2, bank);
    const b = expectedMeanScore(0, bank);
    const c = expectedMeanScore(2, bank);
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
    expect(Number.isNaN(a)).toBe(false);
  });

  it("computes cutLow < cutHigh for symmetric bank", () => {
    const { cutLow, cutHigh, cutpointVersion } = computeTccCutpoints(bank);
    expect(cutpointVersion).toBe(CUTPOINT_VERSION);
    expect(cutLow).toBeLessThan(cutHigh);
    expect(expectedMeanScore(cutLow, bank)).toBeCloseTo(1.5, 1);
    expect(expectedMeanScore(cutHigh, bank)).toBeCloseTo(2.5, 1);
  });

  it("maps high theta → support 1 and low → 3", () => {
    const { cutLow, cutHigh } = computeTccCutpoints(bank);
    expect(classifyShadowSupportLevel(cutLow - 1, cutLow, cutHigh)).toBe(3);
    expect(classifyShadowSupportLevel((cutLow + cutHigh) / 2, cutLow, cutHigh)).toBe(2);
    expect(classifyShadowSupportLevel(cutHigh + 1, cutLow, cutHigh)).toBe(1);
  });

  it("is deterministic", () => {
    expect(computeTccCutpoints(bank)).toEqual(computeTccCutpoints(bank));
  });
});
