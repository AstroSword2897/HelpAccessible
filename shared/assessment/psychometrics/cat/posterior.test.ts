import { describe, expect, it } from "vitest";
import { createPriorPosterior, posteriorMoments, updatePosterior } from "./posterior";

/** P(X = 3) from the PCM definition (responses 1..3), written out here rather than imported. */
function topCategoryProbability(theta: number, b: number, d1: number, d2: number): number {
  const z2 = theta - b - d1;
  const z3 = z2 + (theta - b - d2);
  return Math.exp(z3) / (1 + Math.exp(z2) + Math.exp(z3));
}

describe("grid posterior (TEST-6)", () => {
  it("starts from a normalised N(0,1) prior", () => {
    const prior = createPriorPosterior();
    expect(prior.weights.reduce((a, w) => a + w, 0)).toBeCloseTo(1, 12);
    expect(prior.theta).toBeCloseTo(0, 10);
    expect(prior.standardError).toBeGreaterThan(0.95);
    expect(prior.standardError).toBeLessThanOrEqual(1);
  });

  it("updates by the PCM likelihood (known answer on a two-point grid)", () => {
    const prior = createPriorPosterior([-1, 1]);
    expect(prior.weights).toEqual([0.5, 0.5]);

    const post = updatePosterior(prior, { difficultyB: 0, stepThresholds: [-0.5, 0.5], response: 3 });

    const high = topCategoryProbability(1, 0, -0.5, 0.5);
    const low = topCategoryProbability(-1, 0, -0.5, 0.5);
    expect(post.weights[1]).toBeCloseTo(high / (high + low), 12);
    expect(post.weights[1]).toBeCloseTo(0.8808, 4);
    expect(post.theta).toBeCloseTo(post.weights[1] - post.weights[0], 12);
  });

  it("computes moments exactly", () => {
    const { theta, standardError } = posteriorMoments([-1, 0, 1], [0.25, 0.5, 0.25]);
    expect(theta).toBe(0);
    expect(standardError).toBeCloseTo(Math.SQRT1_2, 12);
  });

  it("resets to uniform weights when every log-weight is non-finite (current behaviour, TO CONFIRM)", () => {
    // Evidence so far is discarded with no status change: docs/backlog/TEST-psychometrics-coverage.md.
    const informed = updatePosterior(createPriorPosterior([-1, 1]), {
      difficultyB: 0,
      stepThresholds: [-0.5, 0.5],
      response: 3,
    });
    const reset = updatePosterior(informed, { difficultyB: Number.NaN, stepThresholds: [-0.5, 0.5], response: 2 });
    expect(reset.weights).toEqual([0.5, 0.5]);
  });
});
