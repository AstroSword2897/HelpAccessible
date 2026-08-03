import { describe, expect, it } from "vitest";
import { isMismatch, mismatchDetail } from "./guards";

describe("isMismatch", () => {
  it("flags planned more than one above independent", () => {
    expect(isMismatch(3, 1)).toBe(true);
    expect(isMismatch(4, 2)).toBe(true);
    expect(isMismatch(5, 3)).toBe(true);
    expect(isMismatch(2, 1)).toBe(false);
    expect(isMismatch(1, 1)).toBe(false);
    expect(isMismatch(5, 4)).toBe(false);
  });

  it("mismatchDetail carries criterion ids", () => {
    const detail = mismatchDetail(4, 2, ["C4"]);
    expect(detail.isMismatch).toBe(true);
    expect(detail.criterionIds).toEqual(["C4"]);
  });
});
