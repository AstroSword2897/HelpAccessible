import { describe, expect, it, afterEach } from "vitest";
import { isSyntheticsEnabled, syntheticRequestBypassesCaptcha } from "./guard";
import type { Request } from "express";

describe("synthetics guard", () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  it("is off unless SYNTHETICS_ENABLED is set", () => {
    delete process.env.SYNTHETICS_ENABLED;
    expect(isSyntheticsEnabled()).toBe(false);
  });

  it("bypasses captcha only with matching secret", () => {
    process.env.SYNTHETICS_ENABLED = "1";
    process.env.SYNTHETICS_SHARED_SECRET = "s3cret-value";
    const req = {
      get: (name: string) => (name.toLowerCase() === "x-synthetic-secret" ? "s3cret-value" : undefined),
    } as Request;
    expect(syntheticRequestBypassesCaptcha(req)).toBe(true);
    const bad = { get: () => "nope" } as unknown as Request;
    expect(syntheticRequestBypassesCaptcha(bad)).toBe(false);
  });
});
