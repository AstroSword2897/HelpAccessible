import { afterEach, describe, expect, it } from "vitest";
import { assertTelemetryHashPolicy, crisisChildSpanAttrs, hashChildIdForTelemetry } from "./telemetryIds";

describe("hashChildIdForTelemetry", () => {
  const prevTelemetry = process.env.TELEMETRY_HASH_SECRET;
  const prevSession = process.env.SESSION_SECRET;

  afterEach(() => {
    if (prevTelemetry === undefined) delete process.env.TELEMETRY_HASH_SECRET;
    else process.env.TELEMETRY_HASH_SECRET = prevTelemetry;
    if (prevSession === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSession;
  });

  it("returns a stable short hex hash for the same child id", () => {
    process.env.TELEMETRY_HASH_SECRET = "test-secret-0123456789";
    const a = hashChildIdForTelemetry(42);
    const b = hashChildIdForTelemetry(42);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
  });

  it("differs across child ids and is not the raw id string", () => {
    process.env.TELEMETRY_HASH_SECRET = "test-secret-0123456789";
    const h1 = hashChildIdForTelemetry(1);
    const h2 = hashChildIdForTelemetry(2);
    expect(h1).not.toBe(h2);
    expect(h1).not.toBe("1");
    expect(h2).not.toBe("2");
  });

  it("crisisChildSpanAttrs exposes only child.id_hash", () => {
    process.env.TELEMETRY_HASH_SECRET = "test-secret-0123456789";
    const attrs = crisisChildSpanAttrs(99);
    expect(attrs).toEqual({ "child.id_hash": hashChildIdForTelemetry(99) });
    expect(attrs).not.toHaveProperty("child.id");
  });
});

describe("assertTelemetryHashPolicy (AUDIT-2 AUX-AUD-09)", () => {
  const strong = "s".repeat(32);
  it("refuses to boot without a hash secret outside development/test", () => {
    for (const env of [{ NODE_ENV: "production" }, { NODE_ENV: "staging" }, {}, { AUXEL_ENV: "production", NODE_ENV: "test" }]) {
      expect(() => assertTelemetryHashPolicy(env)).toThrow(/TELEMETRY_HASH_SECRET/);
    }
  });
  it("rejects the public default key and short secrets from the environment", () => {
    expect(() => assertTelemetryHashPolicy({ NODE_ENV: "production", TELEMETRY_HASH_SECRET: "auxel-dev-telemetry-hash" })).toThrow(/public default/);
    expect(() => assertTelemetryHashPolicy({ NODE_ENV: "production", TELEMETRY_HASH_SECRET: "short" })).toThrow(/at least 16/);
  });
  it("accepts TELEMETRY_HASH_SECRET or SESSION_SECRET of 16+ characters", () => {
    expect(() => assertTelemetryHashPolicy({ NODE_ENV: "production", TELEMETRY_HASH_SECRET: strong })).not.toThrow();
    expect(() => assertTelemetryHashPolicy({ NODE_ENV: "production", SESSION_SECRET: strong })).not.toThrow();
  });
  it("allows the dev default only in development or test", () => {
    expect(() => assertTelemetryHashPolicy({ NODE_ENV: "development" })).not.toThrow();
    expect(() => assertTelemetryHashPolicy({ NODE_ENV: "test" })).not.toThrow();
    expect(() => assertTelemetryHashPolicy({ AUXEL_ENV: "test" })).not.toThrow();
  });
  it("never throws on the crisis path: without a valid key it emits a non-reversible placeholder", () => {
    const prevNode = process.env.NODE_ENV;
    delete process.env.TELEMETRY_HASH_SECRET;
    delete process.env.SESSION_SECRET;
    process.env.NODE_ENV = "production";
    try {
      expect(() => hashChildIdForTelemetry(1)).not.toThrow();
      expect(hashChildIdForTelemetry(1)).toBe(hashChildIdForTelemetry(2));
      expect(hashChildIdForTelemetry(1)).not.toBe("2bdf63f76e02a3d2");
    } finally {
      process.env.NODE_ENV = prevNode;
    }
  });
});
