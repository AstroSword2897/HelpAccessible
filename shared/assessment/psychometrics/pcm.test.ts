import { describe, expect, it } from "vitest";
import {
  categoryProbabilities,
  expectedScore,
  itemInformation,
  logLikelihood,
} from "./pcm";

const STEPS = [-0.5, 0.5] as const;
const B = 0;

describe("pcm categoryProbabilities", () => {
  it("sums to 1 and stays finite", () => {
    for (const theta of [-4, -1, 0, 1, 4]) {
      const p = categoryProbabilities(theta, B, STEPS);
      const sum = p[0] + p[1] + p[2];
      expect(sum).toBeCloseTo(1, 10);
      expect(p.every((x) => Number.isFinite(x) && x >= 0)).toBe(true);
    }
  });

  it("is deterministic", () => {
    const a = categoryProbabilities(0.25, B, STEPS);
    const b = categoryProbabilities(0.25, B, STEPS);
    expect(a).toEqual(b);
  });

  it("shifts mass toward higher categories as theta increases", () => {
    const low = categoryProbabilities(-2, B, STEPS);
    const high = categoryProbabilities(2, B, STEPS);
    expect(high[2]).toBeGreaterThan(low[2]);
    expect(low[0]).toBeGreaterThan(high[0]);
  });
});

describe("pcm expectedScore / information / likelihood", () => {
  it("expected score increases with theta", () => {
    const eNeg = expectedScore(-2, B, STEPS);
    const eZero = expectedScore(0, B, STEPS);
    const ePos = expectedScore(2, B, STEPS);
    expect(eNeg).toBeLessThan(eZero);
    expect(eZero).toBeLessThan(ePos);
  });

  it("itemInformation is non-negative and finite", () => {
    for (const theta of [-3, 0, 3]) {
      const info = itemInformation(theta, B, STEPS);
      expect(Number.isFinite(info)).toBe(true);
      expect(info).toBeGreaterThanOrEqual(0);
    }
  });

  it("logLikelihood prefers matching responses", () => {
    const itemsHigh = [{ difficultyB: B, stepThresholds: STEPS, response: 3 as const }];
    const itemsLow = [{ difficultyB: B, stepThresholds: STEPS, response: 1 as const }];
    expect(logLikelihood(3, itemsHigh)).toBeGreaterThan(logLikelihood(-3, itemsHigh));
    expect(logLikelihood(-3, itemsLow)).toBeGreaterThan(logLikelihood(3, itemsLow));
  });

  it("produces no NaN for extreme theta", () => {
    for (const theta of [-20, 20]) {
      const p = categoryProbabilities(theta, B, STEPS);
      expect(p.some((x) => Number.isNaN(x))).toBe(false);
      expect(Number.isNaN(itemInformation(theta, B, STEPS))).toBe(false);
    }
  });
});

describe("pcm known answers (computed by hand from the PCM definition)", () => {
  // At theta = 0, b = 0, steps [-0.5, 0.5] the category weights are 1 : e^0.5 : 1.
  const e = Math.exp(0.5);
  const expected = [1 / (2 + e), e / (2 + e), 1 / (2 + e)];

  it("category probabilities", () => {
    const p = categoryProbabilities(0, 0, [-0.5, 0.5]);
    p.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 12));
  });

  it("expected score is exactly 2 at the symmetric point", () => {
    expect(expectedScore(0, 0, [-0.5, 0.5])).toBeCloseTo(2, 12);
  });

  it("information equals the score variance", () => {
    const variance = 1 * expected[0] + 4 * expected[1] + 9 * expected[2] - 4;
    expect(itemInformation(0, 0, [-0.5, 0.5])).toBeCloseTo(variance, 12);
    expect(variance).toBeCloseTo(0.548137, 5);
  });
});
