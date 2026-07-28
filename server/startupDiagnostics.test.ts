import { describe, expect, it, afterEach } from "vitest";
import {
  describeMailgunStatus,
  describeRedisStatus,
  describeVoiceStatus,
  describeObjectStoreStatus,
  describeObservabilityStatus,
} from "./startupDiagnostics";

describe("startup diagnostics helpers", () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  it("reports missing EMAIL_FROM", () => {
    delete process.env.EMAIL_FROM;
    process.env.MAILGUN_API_KEY = "key-test";
    process.env.MAILGUN_DOMAIN = "mg.example.com";
    expect(describeMailgunStatus()).toBe("missing EMAIL_FROM");
  });

  it("reports configured when Mailgun vars present", () => {
    process.env.EMAIL_FROM = "AuXel <noreply@example.com>";
    process.env.MAILGUN_API_KEY = "key-test";
    process.env.MAILGUN_DOMAIN = "mg.example.com";
    expect(describeMailgunStatus()).toBe("configured");
  });

  it("reports Redis off when REDIS_URL unset", () => {
    delete process.env.REDIS_URL;
    expect(describeRedisStatus()).toMatch(/^off/);
  });

  it("reports Redis on when REDIS_URL set", () => {
    process.env.REDIS_URL = "redis://localhost:6379";
    expect(describeRedisStatus()).toMatch(/^on/);
  });

  it("reports voice URL when set", () => {
    process.env.VOICE_TTS_SERVICE_URL = "http://127.0.0.1:8080";
    expect(describeVoiceStatus()).toContain("http://127.0.0.1:8080");
  });

  it("reports local object store when bucket unset", () => {
    delete process.env.OBJECT_STORE_BUCKET;
    expect(describeObjectStoreStatus()).toMatch(/local filesystem/);
  });

  it("reports observability off when endpoint unset", () => {
    delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
    delete process.env.OTEL_SDK_DISABLED;
    expect(describeObservabilityStatus()).toMatch(/^off/);
  });

  it("reports observability on when endpoint set", () => {
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT = "http://localhost:4318";
    delete process.env.OTEL_SDK_DISABLED;
    expect(describeObservabilityStatus()).toMatch(/^on/);
  });
});
