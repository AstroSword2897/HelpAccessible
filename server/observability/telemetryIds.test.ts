import { afterEach, describe, expect, it } from "vitest";
import { crisisChildSpanAttrs, hashChildIdForTelemetry } from "./telemetryIds";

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
    process.env.TELEMETRY_HASH_SECRET = "test-secret";
    const a = hashChildIdForTelemetry(42);
    const b = hashChildIdForTelemetry(42);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
  });

  it("differs across child ids and is not the raw id string", () => {
    process.env.TELEMETRY_HASH_SECRET = "test-secret";
    const h1 = hashChildIdForTelemetry(1);
    const h2 = hashChildIdForTelemetry(2);
    expect(h1).not.toBe(h2);
    expect(h1).not.toBe("1");
    expect(h2).not.toBe("2");
  });

  it("crisisChildSpanAttrs exposes only child.id_hash", () => {
    process.env.TELEMETRY_HASH_SECRET = "test-secret";
    const attrs = crisisChildSpanAttrs(99);
    expect(attrs).toEqual({ "child.id_hash": hashChildIdForTelemetry(99) });
    expect(attrs).not.toHaveProperty("child.id");
  });
});
