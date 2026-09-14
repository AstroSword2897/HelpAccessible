import { describe, expect, it } from "vitest";
import { isAssessmentViaService } from "./viaService";

describe("VITE_ASSESSMENT_VIA_SERVICE", () => {
  it("defaults OFF when unset (vitest env)", () => {
    expect(isAssessmentViaService()).toBe(false);
  });
});
