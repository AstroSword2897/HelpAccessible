import { describe, expect, it } from "vitest";
import {
  RUBRIC_CELLS,
  RUBRIC_CRITERION_IDS,
  rubricCell,
} from "./rubric";
import { COMPLEXITY_LEVELS } from "./mapping";

describe("rubric", () => {
  it("has 8 criteria × 5 levels", () => {
    expect(RUBRIC_CRITERION_IDS).toHaveLength(8);
    for (const criterion of RUBRIC_CRITERION_IDS) {
      for (const level of COMPLEXITY_LEVELS) {
        const cell = rubricCell(criterion, level);
        expect(cell.pass.length).toBeGreaterThan(0);
        expect(cell.fail.length).toBeGreaterThan(0);
        expect(RUBRIC_CELLS[criterion][level]).toEqual(cell);
      }
    }
  });
});
