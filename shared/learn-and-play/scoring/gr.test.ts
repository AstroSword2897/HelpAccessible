import { describe, expect, it } from "vitest";
import { computeGR, exceedsMdc } from "./gr";
import { DEFAULT_SCORING_CONFIG } from "./types";

describe("computeGR", () => {
  it("returns ordinal delta", () => {
    expect(computeGR(3, 2)).toMatchObject({ value: -1, status: "ok" });
    expect(exceedsMdc(computeGR(1, 5), { ...DEFAULT_SCORING_CONFIG, mdc: 5 })).toBe(false);
    expect(exceedsMdc(computeGR(1, 5), { ...DEFAULT_SCORING_CONFIG, mdc: 4 })).toBe(true);
  });
});
