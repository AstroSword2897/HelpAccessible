import { afterEach, describe, expect, it } from "vitest";
import { loadSyntheticsRunnerEnv } from "./env";

describe("synthetics runner env", () => {
  const saved = { ...process.env };

  afterEach(() => {
    process.env = { ...saved };
  });

  it("throws when required vars are missing", () => {
    delete process.env.SYNTHETICS_BASE_URL;
    delete process.env.SYNTHETICS_SHARED_SECRET;
    delete process.env.SYNTHETICS_PASSWORD;
    delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
    expect(() => loadSyntheticsRunnerEnv()).toThrow(/SYNTHETICS_BASE_URL/);
  });

  const complete = () => {
    process.env.SYNTHETICS_BASE_URL = "https://staging.example.com/";
    process.env.SYNTHETICS_SHARED_SECRET = "secret-value";
    process.env.SYNTHETICS_PASSWORD = "SyntheticPass12!";
    process.env.SYNTHETICS_CAREGIVER_PIN = String(10_000 + Math.floor(Math.random() * 89_999));
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT = "http://localhost:4318";
  };

  it("loads a complete runner configuration", () => {
    complete();
    process.env.SYNTHETICS_SCHEDULE = "every_15m";
    const env = loadSyntheticsRunnerEnv();
    expect(env.baseUrl).toBe("https://staging.example.com");
    expect(env.schedule).toBe("every_15m");
    expect(env.caregiverPin).toBe(process.env.SYNTHETICS_CAREGIVER_PIN);
  });

  it("requires the caregiver PIN the server provisions accounts with (SYN-1)", () => {
    complete();
    delete process.env.SYNTHETICS_CAREGIVER_PIN;
    expect(() => loadSyntheticsRunnerEnv()).toThrow(/SYNTHETICS_CAREGIVER_PIN/);
  });

  it("rejects a PIN that is not 4–6 digits", () => {
    complete();
    for (const bad of ["123", "1234567", "12a4"]) {
      process.env.SYNTHETICS_CAREGIVER_PIN = bad;
      expect(() => loadSyntheticsRunnerEnv(), bad).toThrow(/4–6 digits/);
    }
  });
});
