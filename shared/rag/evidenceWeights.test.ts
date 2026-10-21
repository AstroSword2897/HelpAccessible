/** Plan 5.F F-3: passage weights from caregiver marks (one household once, smoothed, minimum 10, swing review). */
import { describe, expect, it } from "vitest";
import { computeEvidenceWeights, EvidenceWeighting } from "./evidenceWeights";

const mark = (householdId: number, helpful: boolean, weekStart = "2026-10-12") => ({ householdId, evidenceId: "e", interventionId: "I", helpful, weekStart });
const many = (n: number, helpful: (i: number) => boolean) => Array.from({ length: n }, (_, i) => mark(i, helpful(i)));

describe("computeEvidenceWeights (5.F F-3)", () => {
  it("emits no weight below the household minimum", () => {
    expect(computeEvidenceWeights(many(EvidenceWeighting.minHouseholds - 1, () => true), new Map(), "2026-01-01")).toEqual([]);
  });

  it("smooths: 8 helpful of 10 households scores 9/12", () => {
    expect(computeEvidenceWeights(many(10, (i) => i < 8), new Map(), "2026-01-01")[0]).toMatchObject({ score: 0.75, households: 10 });
  });

  it("counts a household once, by its latest mark", () => {
    const marks = [...many(10, () => true), mark(0, false, "2026-10-19")];
    expect(computeEvidenceWeights(marks, new Map(), "2026-01-01")[0]).toMatchObject({ score: 10 / 12, households: 10 });
  });

  it("ignores marks before the window", () => {
    expect(computeEvidenceWeights(many(10, () => true).map((m) => ({ ...m, weekStart: "2025-01-06" })), new Map(), "2026-01-01")).toEqual([]);
  });

  it("marks a swing of 0.3 or more for clinician review, and not a smaller one", () => {
    const marks = many(10, () => true); // score 11/12
    expect(computeEvidenceWeights(marks, new Map([["I\u0000e", 11 / 12 - 0.3]]), "2026-01-01")[0].swingReview).toBe(true);
    expect(computeEvidenceWeights(marks, new Map([["I\u0000e", 11 / 12 - 0.29]]), "2026-01-01")[0].swingReview).toBe(false);
  });
});
