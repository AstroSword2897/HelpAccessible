/** @vitest-environment node */
/**
 * VOICE-1 §5: a voice stream's time to first byte, duration and size are metrics with one bounded label
 * (`outcome`), never text, audio or ids.
 */
import { metrics } from "@opentelemetry/api";
import { MeterProvider, MetricReader } from "@opentelemetry/sdk-metrics";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

class CollectingReader extends MetricReader {
  protected async onForceFlush(): Promise<void> {}
  protected async onShutdown(): Promise<void> {}
}

type HistogramPoint = { attributes: Record<string, unknown>; value: { count: number; sum?: number } };

async function histogram(reader: CollectingReader, name: string): Promise<HistogramPoint[]> {
  const { resourceMetrics } = await reader.collect();
  return resourceMetrics.scopeMetrics
    .flatMap((scope) => scope.metrics)
    .filter((metric) => metric.descriptor.name === name)
    .flatMap((metric) => metric.dataPoints as unknown as HistogramPoint[]);
}

describe("voice stream metrics (VOICE-1)", () => {
  const reader = new CollectingReader();
  let recordVoiceStream: typeof import("./voiceStreamMetrics").recordVoiceStream;

  beforeAll(async () => {
    metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
    ({ recordVoiceStream } = await import("./voiceStreamMetrics"));
  });
  afterAll(() => metrics.disable());

  it("records first byte, duration and bytes per stream, labelled only by outcome", async () => {
    recordVoiceStream({ outcome: "completed", firstByteMs: 120, durationMs: 900, bytes: 48_000 });
    recordVoiceStream({ outcome: "failed", firstByteMs: 80, durationMs: 15_000, bytes: 512 });
    recordVoiceStream({ outcome: "client_closed", firstByteMs: 95, durationMs: 300, bytes: 2_048 });

    for (const name of ["voice.stream.first_byte", "voice.stream.duration", "voice.stream.bytes"]) {
      const points = await histogram(reader, name);
      expect(points.map((p) => Object.keys(p.attributes))).toEqual([["outcome"], ["outcome"], ["outcome"]]);
      expect(points.map((p) => p.attributes.outcome).sort()).toEqual(["client_closed", "completed", "failed"]);
    }
    const bytes = await histogram(reader, "voice.stream.bytes");
    expect(bytes.find((p) => p.attributes.outcome === "completed")?.value).toMatchObject({ count: 1, sum: 48_000 });
  });
});
