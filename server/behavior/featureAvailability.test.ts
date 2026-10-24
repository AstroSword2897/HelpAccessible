/** @vitest-environment node */
/** A-13: no V1 suggestion may need Learn; a Learn lesson is refused while Learn & Play is off. */
import { describe, expect, it } from "vitest";
import type { InstructionalSafetyDecision } from "@shared/instructional-safety";
import { withFeatureAvailable } from "./featureAvailability";

const approved = { actionId: "x", eligible: true, applied: false, reason: "approved" } as InstructionalSafetyDecision;

describe("withFeatureAvailable (A-13)", () => {
  it("refuses a Learn lesson with reason feature_off while Learn & Play is off", () => {
    expect(withFeatureAvailable(approved, "START_SHORT_LEARN_LESSON", false)).toMatchObject({
      eligible: false,
      applied: false,
      reason: "feature_off",
    });
  });

  it("leaves a Learn lesson unchanged while Learn & Play is on", () => {
    expect(withFeatureAvailable(approved, "START_SHORT_LEARN_LESSON", true)).toEqual(approved);
  });

  it("never touches an intervention that needs no switched-off feature", () => {
    expect(withFeatureAvailable(approved, "PRACTICE_COMMUNICATION_PHRASES", false)).toEqual(approved);
  });
});
