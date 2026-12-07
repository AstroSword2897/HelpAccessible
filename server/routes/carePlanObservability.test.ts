/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { carePlanChangeCounts, presentedRecommendationCount } from "./registerBehaviorRoutes";

const date = new Date("2026-12-01T12:00:00.000Z");
const item = (goalText: string) => ({ goalText, reviewDate: date, notes: null, status: "active" });

describe("carePlanChangeCounts", () => {
  it("does not report unchanged items as updates", () => {
    expect(carePlanChangeCounts([item("Keep this")], [item("Keep this")])).toEqual({
      created: 0,
      updated: 0,
      removed: 0,
    });
  });

  it("separates updates, creations and removals for a full-list replacement", () => {
    expect(
      carePlanChangeCounts(
        [item("Unchanged"), item("Edit me"), item("Remove me")],
        [item("Unchanged"), item("Edited"), item("New item"), item("Another new item")],
      ),
    ).toEqual({ created: 1, updated: 2, removed: 0 });

    expect(carePlanChangeCounts([item("One"), item("Two")], [])).toEqual({
      created: 0,
      updated: 0,
      removed: 2,
    });
  });

  it("handles duplicate-looking rows by count rather than collapsing them", () => {
    expect(carePlanChangeCounts([item("Same"), item("Same")], [item("Same")])).toEqual({
      created: 0,
      updated: 0,
      removed: 1,
    });
  });
});

describe("presentedRecommendationCount", () => {
  it("excludes only the gate states the caregiver UI hides", () => {
    expect(
      presentedRecommendationCount([
        { eligible: true },
        { eligible: false, reason: "unsigned_rule" },
        { eligible: false, reason: "feature_off" },
        { eligible: false, reason: "age_out_of_range" },
      ]),
    ).toBe(2);
  });
});
