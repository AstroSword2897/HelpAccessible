import { describe, expect, it } from "vitest";
import { isLearnerProfileComplete } from "./learnerProfileSchema";

describe("isLearnerProfileComplete", () => {
  it("requires at least two reinforcer categories", () => {
    expect(isLearnerProfileComplete(null)).toBe(false);
    expect(isLearnerProfileComplete({ reinforcerCategories: ["social:praise"] })).toBe(false);
    expect(
      isLearnerProfileComplete({
        reinforcerCategories: ["social:praise", "tangible:tablet_time"],
      }),
    ).toBe(true);
  });
});
