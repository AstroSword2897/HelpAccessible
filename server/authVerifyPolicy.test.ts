import { afterEach, describe, expect, it } from "vitest";
import { assertAuthVerifyViaServicePolicy, isAuthVerifyViaServiceEnabled } from "./authVerifyPolicy";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
});

describe("authVerifyPolicy", () => {
  it("defaults to false", () => {
    delete process.env.AUTH_VERIFY_VIA_SERVICE;
    expect(isAuthVerifyViaServiceEnabled()).toBe(false);
    expect(() => assertAuthVerifyViaServicePolicy()).not.toThrow();
  });

  it("fails closed when enabled without AUTH_SERVICE_URL", () => {
    process.env.AUTH_VERIFY_VIA_SERVICE = "true";
    delete process.env.AUTH_SERVICE_URL;
    expect(isAuthVerifyViaServiceEnabled()).toBe(true);
    expect(() => assertAuthVerifyViaServicePolicy()).toThrow(/AUTH_SERVICE_URL/);
  });

  it("passes when enabled with AUTH_SERVICE_URL", () => {
    process.env.AUTH_VERIFY_VIA_SERVICE = "1";
    process.env.AUTH_SERVICE_URL = "http://127.0.0.1:4001";
    expect(() => assertAuthVerifyViaServicePolicy()).not.toThrow();
  });
});
