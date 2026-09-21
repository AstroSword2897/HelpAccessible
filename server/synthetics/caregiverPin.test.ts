import { afterEach, describe, expect, it } from "vitest";
import { syntheticCaregiverPin } from "./caregiverPin";

describe("syntheticCaregiverPin", () => {
  const prev = process.env.SYNTHETICS_CAREGIVER_PIN;

  afterEach(() => {
    if (prev === undefined) delete process.env.SYNTHETICS_CAREGIVER_PIN;
    else process.env.SYNTHETICS_CAREGIVER_PIN = prev;
  });

  it("uses SYNTHETICS_CAREGIVER_PIN when set", () => {
    process.env.SYNTHETICS_CAREGIVER_PIN = "97531";
    expect(syntheticCaregiverPin()).toBe("97531");
  });

  it("rejects non-digit or wrong-length env values", () => {
    process.env.SYNTHETICS_CAREGIVER_PIN = "12";
    expect(() => syntheticCaregiverPin()).toThrow(/4–6 digits/);
  });

  it("falls back to the vitest default when env is unset", () => {
    delete process.env.SYNTHETICS_CAREGIVER_PIN;
    expect(syntheticCaregiverPin()).toBe("2468");
  });
});
