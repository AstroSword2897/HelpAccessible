import { metrics } from "@opentelemetry/api";
import { MeterProvider, MetricReader } from "@opentelemetry/sdk-metrics";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

class CollectingReader extends MetricReader {
  protected async onForceFlush(): Promise<void> {}
  protected async onShutdown(): Promise<void> {}
}

/** Data points of one exported metric as [attributes JSON, value]. */
async function points(reader: CollectingReader, name: string): Promise<Array<[string, number]>> {
  const { resourceMetrics } = await reader.collect();
  return resourceMetrics.scopeMetrics
    .flatMap((scope) => scope.metrics)
    .filter((metric) => metric.descriptor.name === name)
    .flatMap((metric) => metric.dataPoints.map((p): [string, number] => [JSON.stringify(p.attributes), p.value as number]))
    .sort(([a], [b]) => a.localeCompare(b));
}

describe("voice metrics exported through a real MeterProvider (AUX-60)", () => {
  const reader = new CollectingReader();
  let voice: typeof import("./metrics");

  beforeAll(async () => {
    metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
    vi.resetModules();
    voice = await import("./metrics");
  });

  afterAll(() => {
    metrics.disable();
  });

  it("exports every fallback provider and enrollment outcome at 0 before any event, so the first one is counted", async () => {
    voice.recordSessionLogCreate(false); // any first use creates the instruments

    expect(await points(reader, "voice.tts_fallback_used")).toEqual([
      ['{"provider":"browser"}', 0],
      ['{"provider":"server"}', 0],
      ['{"provider":"unknown"}', 0],
    ]);
    expect((await points(reader, "voice.enrollment_requests")).map(([, value]) => value)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it("counts a browser fallback, an enrollment outcome and a device failure with its source", async () => {
    voice.recordVoiceTtsFallback("browser");
    voice.recordVoiceEnrollmentRequest("unreachable");
    voice.recordVoiceTtsFailure("speak_failed", "device");
    voice.recordVoiceTtsFailure("stream_fetch_failed", "node_proxy");

    expect(await points(reader, "voice.tts_fallback_used")).toContainEqual(['{"provider":"browser"}', 1]);
    expect(await points(reader, "voice.enrollment_requests")).toContainEqual(['{"outcome":"unreachable"}', 1]);
    expect(await points(reader, "voice.tts_failed")).toEqual([
      ['{"failure_code":"speak_failed","source":"device"}', 1],
      ['{"failure_code":"stream_fetch_failed","source":"node_proxy"}', 1],
    ]);
  });
});
