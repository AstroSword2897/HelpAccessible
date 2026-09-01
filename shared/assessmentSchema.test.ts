import { describe, expect, it } from "vitest";
import { threePlProbability } from "./assessmentSchema";

describe("threePlProbability", () => {
  it("returns c + (1-c)/2 at difficulty when theta equals b", () => {
    const p = threePlProbability(0, 1.2, 0, 0.2);
    expect(p).toBeCloseTo(0.6, 5);
  });

  it("approaches 1 for high theta", () => {
    const p = threePlProbability(5, 1.5, 0, 0.15);
    expect(p).toBeGreaterThan(0.99);
  });
});
