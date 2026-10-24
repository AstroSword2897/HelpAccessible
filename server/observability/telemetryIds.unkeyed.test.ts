/** @vitest-environment node */
/**
 * OBS-1 §2.5: startup refuses to run without a telemetry hash key outside development/test; if the key is
 * missing at runtime anyway, the crisis path still gets a value (a constant, non-reversible placeholder) and
 * the fallback is counted on telemetry.unkeyed_hash, which must stay 0.
 */
import { metrics } from "@opentelemetry/api";
import { MeterProvider, MetricReader } from "@opentelemetry/sdk-metrics";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { hashChildIdForTelemetry } from "./telemetryIds";

class CollectingReader extends MetricReader {
  protected async onForceFlush(): Promise<void> {}
  protected async onShutdown(): Promise<void> {}
}

async function unkeyedCount(reader: CollectingReader): Promise<number> {
  const { resourceMetrics } = await reader.collect();
  return resourceMetrics.scopeMetrics
    .flatMap((s) => s.metrics)
    .filter((m) => m.descriptor.name === "telemetry.unkeyed_hash")
    .flatMap((m) => m.dataPoints)
    .reduce((n, p) => n + Number(p.value), 0);
}

describe("unkeyed telemetry hash is counted (OBS-1 §2.5)", () => {
  const reader = new CollectingReader();
  beforeAll(() => metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] })));
  afterAll(() => metrics.disable());
  afterEach(() => vi.unstubAllEnvs());

  it("returns the constant placeholder and counts it when no key is configured outside dev/test", async () => {
    vi.stubEnv("AUXEL_ENV", "production");
    vi.stubEnv("TELEMETRY_HASH_SECRET", "");
    vi.stubEnv("SESSION_SECRET", "");

    expect(hashChildIdForTelemetry(7)).toBe("0".repeat(16));
    expect(hashChildIdForTelemetry(8)).toBe("0".repeat(16));
    expect(await unkeyedCount(reader)).toBe(2);
  });

  it("control: a configured key hashes and counts nothing more", async () => {
    vi.stubEnv("AUXEL_ENV", "production");
    vi.stubEnv("TELEMETRY_HASH_SECRET", "a-real-telemetry-key-0123456789");
    const before = await unkeyedCount(reader);

    expect(hashChildIdForTelemetry(7)).toMatch(/^[0-9a-f]{16}$/);
    expect(hashChildIdForTelemetry(7)).not.toBe("0".repeat(16));
    expect(await unkeyedCount(reader)).toBe(before);
  });
});
