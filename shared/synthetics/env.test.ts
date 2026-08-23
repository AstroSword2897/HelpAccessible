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

  it("loads a complete runner configuration", () => {
    process.env.SYNTHETICS_BASE_URL = "https://staging.example.com/";
    process.env.SYNTHETICS_SHARED_SECRET = "secret-value";
    process.env.SYNTHETICS_PASSWORD = "SyntheticPass12!";
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT = "http://localhost:4318";
    process.env.SYNTHETICS_SCHEDULE = "every_15m";
    const env = loadSyntheticsRunnerEnv();
    expect(env.baseUrl).toBe("https://staging.example.com");
    expect(env.schedule).toBe("every_15m");
  });
});
