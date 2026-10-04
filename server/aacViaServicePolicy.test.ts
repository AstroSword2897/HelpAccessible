import { afterEach, describe, expect, it } from "vitest";
import { MIN_SERVICE_TOKEN_LENGTH } from "@shared/service-auth/policy";
import { assertAacViaServicePolicy } from "./aacServiceClient";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
});

describe("assertAacViaServicePolicy", () => {
  it("is a no-op when AAC_VIA_SERVICE is off", () => {
    delete process.env.AAC_VIA_SERVICE;
    delete process.env.AAC_SERVICE_URL;
    delete process.env.AAC_SERVICE_TOKEN;
    expect(() => assertAacViaServicePolicy()).not.toThrow();
  });

  it("fails closed when enabled without AAC_SERVICE_URL", () => {
    process.env.AAC_VIA_SERVICE = "true";
    delete process.env.AAC_SERVICE_URL;
    process.env.AAC_SERVICE_TOKEN = "t".repeat(MIN_SERVICE_TOKEN_LENGTH);
    expect(() => assertAacViaServicePolicy()).toThrow(/AAC_SERVICE_URL/);
  });

  it("fails closed when enabled without AAC_SERVICE_TOKEN", () => {
    process.env.AAC_VIA_SERVICE = "1";
    process.env.AAC_SERVICE_URL = "http://127.0.0.1:4002";
    delete process.env.AAC_SERVICE_TOKEN;
    expect(() => assertAacViaServicePolicy()).toThrow(/AAC_SERVICE_TOKEN/);
  });

  it("fails closed on a token shorter than aac-service's minimum (it would refuse to start)", () => {
    process.env.AAC_VIA_SERVICE = "1";
    process.env.AAC_SERVICE_URL = "http://127.0.0.1:4002";
    process.env.AAC_SERVICE_TOKEN = "t".repeat(MIN_SERVICE_TOKEN_LENGTH - 1);
    expect(() => assertAacViaServicePolicy()).toThrow(/at least/);
  });

  it("passes when enabled with URL and token", () => {
    process.env.AAC_VIA_SERVICE = "on";
    process.env.AAC_SERVICE_URL = "http://127.0.0.1:4002";
    process.env.AAC_SERVICE_TOKEN = "t".repeat(MIN_SERVICE_TOKEN_LENGTH);
    expect(() => assertAacViaServicePolicy()).not.toThrow();
  });
});
