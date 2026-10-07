import { metrics } from "@opentelemetry/api";
import { MeterProvider, MetricReader, type HistogramMetricData } from "@opentelemetry/sdk-metrics";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

class CollectingReader extends MetricReader {
  protected async onForceFlush(): Promise<void> {}
  protected async onShutdown(): Promise<void> {}
}

describe("Playtime time-to-interactive histogram (AUX-146)", () => {
  const reader = new CollectingReader();
  let lap: typeof import("./metrics");

  beforeAll(async () => {
    metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
    vi.resetModules();
    lap = await import("./metrics");
  });

  afterAll(() => {
    metrics.disable();
  });

  it("has bucket edges at the 2500 ms and 4000 ms targets, so samples either side of 4000 land apart", async () => {
    lap.recordLapActivityInteractiveMs(3900, "household");
    lap.recordLapActivityInteractiveMs(4100, "household");

    const { resourceMetrics } = await reader.collect();
    const histogram = resourceMetrics.scopeMetrics
      .flatMap((scope) => scope.metrics)
      .find((metric) => metric.descriptor.name === "lap.activity_interactive_ms") as HistogramMetricData;
    const { buckets } = histogram.dataPoints[0].value;

    expect(buckets.boundaries).toEqual(lap.LAP_INTERACTIVE_BUCKETS_MS);
    expect(buckets.boundaries).toEqual(expect.arrayContaining([2500, 4000]));
    const le4000 = buckets.boundaries.indexOf(4000);
    expect(buckets.counts[le4000]).toBe(1); // 3900: (3500, 4000]
    expect(buckets.counts[le4000 + 1]).toBe(1); // 4100: (4000, 4500]
  });

  it("labels a sample with where its resources came from, so cached and cold loads read apart", async () => {
    lap.recordLapActivityInteractiveMs(1800, "household", "cached");
    lap.recordLapActivityInteractiveMs(3600, "household", "cold");

    const points = await histogramPoints("lap.activity_interactive_ms");

    expect(points.map((p) => p.attributes.load_cache).filter(Boolean).sort()).toEqual(["cached", "cold"]);
  });

  it("records trial-result transitions with their own buckets, labelled by transition and status", async () => {
    lap.recordLapActivityTransitionMs(640, { transition: "trial_result", status: "ok", trafficType: "household" });
    lap.recordLapActivityTransitionMs(5200, { transition: "trial_result", status: "error", trafficType: "household" });

    const points = await histogramPoints("lap.activity_transition_ms");

    expect(points[0].value.buckets.boundaries).toEqual(lap.LAP_TRANSITION_BUCKETS_MS);
    expect(points.map((p) => p.attributes).sort((a, b) => String(a.status).localeCompare(String(b.status)))).toEqual([
      { transition: "trial_result", status: "error", traffic_type: "household" },
      { transition: "trial_result", status: "ok", traffic_type: "household" },
    ]);
  });

  async function histogramPoints(name: string) {
    const { resourceMetrics } = await reader.collect();
    const metric = resourceMetrics.scopeMetrics
      .flatMap((scope) => scope.metrics)
      .find((m) => m.descriptor.name === name) as HistogramMetricData;
    return metric.dataPoints;
  }
});
