import { describe, expect, it } from "vitest";
import { computeCS } from "./cs";
import { computeGR, exceedsMdc } from "./gr";
import { DEFAULT_SCORING_CONFIG } from "./types";

describe("computeCS", () => {
  it("is covered in ci.test companion", () => {
    expect(computeCS([{ a: 50, b: 60 }]).value).toBe(90);
  });
});

describe("computeGR file", () => {
  it("exports exceedsMdc", () => {
    expect(exceedsMdc(computeGR(1, 1), DEFAULT_SCORING_CONFIG)).toBe(false);
  });
});
