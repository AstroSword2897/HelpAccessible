import { describe, expect, it } from "vitest";
import { estimateRaschTheta, ESTIMATOR_VERSION } from "./estimateRaschTheta";

const STEPS = [-0.5, 0.5] as const;

function item(response: number, provisional = false) {
  return { difficultyB: 0, stepThresholds: STEPS, response, provisional };
}

describe("estimateRaschTheta", () => {
  it("returns no_items for empty input", () => {
    const r = estimateRaschTheta([]);
    expect(r.estimatorStatus).toBe("no_items");
    expect(r.itemsUsed).toBe(0);
    expect(r.model).toBe("rasch_pcm");
    expect(r.estimatorVersion).toBe(ESTIMATOR_VERSION);
    expect(Number.isFinite(r.theta)).toBe(true);
  });

  it("flags insufficient_items when fewer than 3", () => {
    const r = estimateRaschTheta([item(2), item(2)]);
    expect(r.estimatorStatus).toBe("insufficient_items");
    expect(r.itemsUsed).toBe(2);
    expect(Number.isFinite(r.theta)).toBe(true);
    expect(Number.isFinite(r.standardError)).toBe(true);
  });

  it("is deterministic", () => {
    const items = [item(1), item(2), item(3), item(2), item(2)];
    expect(estimateRaschTheta(items)).toEqual(estimateRaschTheta(items));
  });

  it("maps higher raw scores to higher theta (monotonic)", () => {
    const low = estimateRaschTheta([item(1), item(1), item(1), item(1)]);
    const mid = estimateRaschTheta([item(2), item(2), item(2), item(2)]);
    const high = estimateRaschTheta([item(3), item(3), item(3), item(3)]);
    expect(low.theta).toBeLessThan(mid.theta);
    expect(mid.theta).toBeLessThan(high.theta);
    expect(low.estimatorStatus).toBe("extreme_low");
    expect(high.estimatorStatus).toBe("extreme_high");
    expect(Number.isFinite(low.theta)).toBe(true);
    expect(Number.isFinite(high.theta)).toBe(true);
    expect(Number.isNaN(low.standardError)).toBe(false);
    expect(Number.isNaN(high.standardError)).toBe(false);
  });

  it("SE shrinks with more items", () => {
    const few = estimateRaschTheta([item(2), item(2), item(2)]);
    const many = estimateRaschTheta(Array.from({ length: 24 }, () => item(2)));
    expect(many.standardError).toBeLessThan(few.standardError);
    expect(many.estimatorStatus).toBe("ok");
  });

  it("counts provisional items", () => {
    const r = estimateRaschTheta([
      item(2, true),
      item(2, true),
      item(2, false),
      item(2, false),
    ]);
    expect(r.provisionalItemsUsed).toBe(2);
    expect(r.itemsUsed).toBe(4);
  });
});
