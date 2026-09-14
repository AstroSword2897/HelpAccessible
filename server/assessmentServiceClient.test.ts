import { describe, expect, it } from "vitest";
import { getAssessmentServiceUrl, isAssessmentViaService } from "./assessmentServiceClient";

describe("assessmentServiceClient flags", () => {
  it("defaults ASSESSMENT_VIA_SERVICE OFF when unset", () => {
    expect(isAssessmentViaService({} as NodeJS.ProcessEnv)).toBe(false);
    expect(getAssessmentServiceUrl({} as NodeJS.ProcessEnv)).toBeUndefined();
  });

  it("enables when env is 1/true", () => {
    expect(isAssessmentViaService({ ASSESSMENT_VIA_SERVICE: "1" } as NodeJS.ProcessEnv)).toBe(true);
    expect(
      getAssessmentServiceUrl({ ASSESSMENT_SERVICE_URL: "http://127.0.0.1:4003/" } as NodeJS.ProcessEnv),
    ).toBe("http://127.0.0.1:4003");
  });
});
