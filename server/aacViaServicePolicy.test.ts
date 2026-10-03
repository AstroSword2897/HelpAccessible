import { afterEach, describe, expect, it } from "vitest";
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
    process.env.AAC_SERVICE_TOKEN = "t";
    expect(() => assertAacViaServicePolicy()).toThrow(/AAC_SERVICE_URL/);
  });

  it("fails closed when enabled without AAC_SERVICE_TOKEN", () => {
    process.env.AAC_VIA_SERVICE = "1";
    process.env.AAC_SERVICE_URL = "http://127.0.0.1:4002";
    delete process.env.AAC_SERVICE_TOKEN;
    expect(() => assertAacViaServicePolicy()).toThrow(/AAC_SERVICE_TOKEN/);
  });

  it("passes when enabled with URL and token", () => {
    process.env.AAC_VIA_SERVICE = "on";
    process.env.AAC_SERVICE_URL = "http://127.0.0.1:4002";
    process.env.AAC_SERVICE_TOKEN = "t";
    expect(() => assertAacViaServicePolicy()).not.toThrow();
  });
});
