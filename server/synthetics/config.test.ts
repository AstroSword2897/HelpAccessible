import { afterEach, describe, expect, it } from "vitest";
import { assertSyntheticsPolicy } from "./config";

describe("synthetics server config", () => {
  const env = { ...process.env };

  afterEach(() => {
    process.env = { ...env };
  });

  it("allows disabled synthetics without extra env", () => {
    delete process.env.SYNTHETICS_ENABLED;
    expect(() => assertSyntheticsPolicy("in-memory")).not.toThrow();
  });

  it("requires postgres when enabled", () => {
    process.env.SYNTHETICS_ENABLED = "1";
    process.env.SYNTHETICS_SHARED_SECRET = "long-enough-secret";
    expect(() => assertSyntheticsPolicy("in-memory")).toThrow(/PostgreSQL/);
  });

  it("requires a shared secret when enabled", () => {
    process.env.SYNTHETICS_ENABLED = "1";
    delete process.env.SYNTHETICS_SHARED_SECRET;
    expect(() => assertSyntheticsPolicy("connected")).toThrow(/SYNTHETICS_SHARED_SECRET/);
  });
});
