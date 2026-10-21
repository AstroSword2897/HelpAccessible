import { describe, expect, it } from "vitest";
import { normalizeSupportLevel, supportLevelUi } from "./supportLevelUi";

describe("supportLevelUi", () => {
  it("uses moderate help when no assessment level is available", () => {
    expect(normalizeSupportLevel(undefined)).toBe(2);
    expect(supportLevelUi(Number.NaN).density).toBe("comfortable");
  });

  it("progressively reduces density and increases target size", () => {
    const levels = [1, 2, 3].map((level) => supportLevelUi(level));

    expect(levels.map((level) => level.helpAmount)).toEqual(["low", "moderate", "high"]);
    expect(levels.map((level) => level.columnReduction)).toEqual([0, 1, 2]);
    expect(levels.map((level) => level.tileMinHeightRem)).toEqual([6.5, 7.5, 9]);
    expect(levels.map((level) => level.supportWordMinSizePx)).toEqual([72, 80, 88]);
    expect(levels.map((level) => level.showTalkInstruction)).toEqual([false, false, true]);
  });
});
