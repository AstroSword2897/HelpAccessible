import { describe, expect, it } from "vitest";
import { MIN_SERVICE_TOKEN_LENGTH } from "@shared/service-auth/policy";
import {
  assertAssessmentViaServicePolicy,
  getAssessmentServiceToken,
  getAssessmentServiceUrl,
  isAssessmentViaService,
} from "./assessmentServiceClient";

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

describe("assertAssessmentViaServicePolicy (AUD-11)", () => {
  const on = { ASSESSMENT_VIA_SERVICE: "1", ASSESSMENT_SERVICE_URL: "http://127.0.0.1:4004" };
  it("refuses to boot when the flag is on without a service token", () => {
    expect(() => assertAssessmentViaServicePolicy(on as NodeJS.ProcessEnv)).toThrow(/ASSESSMENT_SERVICE_TOKEN/);
  });
  it("refuses to boot when the flag is on without a URL", () => {
    expect(() => assertAssessmentViaServicePolicy({ ASSESSMENT_VIA_SERVICE: "1" } as NodeJS.ProcessEnv)).toThrow(/ASSESSMENT_SERVICE_URL/);
  });
  it("refuses a token shorter than assessment-service's minimum (it would refuse to start)", () => {
    expect(() =>
      assertAssessmentViaServicePolicy({ ...on, ASSESSMENT_SERVICE_TOKEN: "t".repeat(MIN_SERVICE_TOKEN_LENGTH - 1) } as NodeJS.ProcessEnv),
    ).toThrow(/at least/);
  });
  it("passes when the flag is off, or on with a URL and token", () => {
    expect(() => assertAssessmentViaServicePolicy({} as NodeJS.ProcessEnv)).not.toThrow();
    expect(() => assertAssessmentViaServicePolicy({ ...on, ASSESSMENT_SERVICE_TOKEN: "t".repeat(16) } as NodeJS.ProcessEnv)).not.toThrow();
    expect(getAssessmentServiceToken({ ASSESSMENT_SERVICE_TOKEN: "  abc  " } as NodeJS.ProcessEnv)).toBe("abc");
  });
});
