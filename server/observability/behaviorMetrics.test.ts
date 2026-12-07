/** @vitest-environment node */
import { metrics } from "@opentelemetry/api";
import { MeterProvider, MetricReader } from "@opentelemetry/sdk-metrics";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PipelineInput, PipelineResult } from "@shared/behavior/engine/types";

class CollectingReader extends MetricReader {
  protected async onForceFlush(): Promise<void> {}
  protected async onShutdown(): Promise<void> {}
}

async function points(reader: CollectingReader, name: string) {
  const { resourceMetrics } = await reader.collect();
  return resourceMetrics.scopeMetrics
    .flatMap((scope) => scope.metrics)
    .filter((metric) => metric.descriptor.name === name)
    .flatMap((metric) => metric.dataPoints.map((point) => ({ attributes: point.attributes, value: point.value })));
}

function valueFor(
  samples: Awaited<ReturnType<typeof points>>,
  attributes: Record<string, string>,
): number {
  const point = samples.find((sample) =>
    Object.entries(attributes).every(([key, value]) => sample.attributes[key] === value),
  );
  if (!point || typeof point.value !== "number") throw new Error(`Metric point not found: ${JSON.stringify(attributes)}`);
  return point.value;
}

describe("behavior observability through a real MeterProvider", () => {
  const reader = new CollectingReader();
  let observed: typeof import("./metrics");
  let pipeline: typeof import("../behaviorPipelineCache");
  let validResult: PipelineResult;
  const input: PipelineInput = {
    childId: 42,
    behaviorEvents: [],
    tabletEvents: [],
    now: new Date("2026-12-01T12:00:00.000Z"),
    windowDays: 28,
  };

  beforeAll(async () => {
    metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
    vi.resetModules();
    observed = await import("./metrics");
    pipeline = await import("../behaviorPipelineCache");
    validResult = (await import("@shared/behavior/engine/pipeline")).runBehaviorPipeline(input);
  });

  afterAll(() => metrics.disable());

  it("exports recommendation and care-plan lifecycle stages without mixing current state with history", async () => {
    observed.recordBehaviorRecommendationLifecycle("presented", 3);
    observed.recordBehaviorRecommendationLifecycle("dismissed");
    observed.recordBehaviorRecommendationLifecycle("accepted", 2);
    observed.recordBehaviorRecommendationLifecycle("saved");
    observed.recordBehaviorCarePlanChange("created", 2);
    observed.recordBehaviorCarePlanChange("updated");
    observed.recordBehaviorCarePlanChange("removed");
    observed.recordBehaviorCarePlanCompletion({ membership: "saved", duplicate: false });
    observed.recordBehaviorCarePlanCompletion({ membership: "unsaved", duplicate: true });
    observed.recordBehaviorCarePlanTriedRecently();
    observed.setBehaviorCarePlanItemsCurrent(4);

    const lifecycle = await points(reader, "behavior.recommendation.lifecycle");
    expect(valueFor(lifecycle, { stage: "presented" })).toBe(3);
    expect(valueFor(lifecycle, { stage: "dismissed" })).toBe(1);
    expect(valueFor(lifecycle, { stage: "accepted" })).toBe(2);
    expect(valueFor(lifecycle, { stage: "saved" })).toBe(1);

    const changes = await points(reader, "behavior.care_plan.changes");
    expect(valueFor(changes, { operation: "created" })).toBe(2);
    expect(valueFor(changes, { operation: "updated" })).toBe(1);
    expect(valueFor(changes, { operation: "removed" })).toBe(1);

    const completions = await points(reader, "behavior.care_plan.completions");
    expect(valueFor(completions, { membership: "saved", duplicate: "false" })).toBe(1);
    expect(valueFor(completions, { membership: "unsaved", duplicate: "true" })).toBe(1);
    expect((await points(reader, "behavior.care_plan.tried_recently"))[0]?.value).toBe(1);
    expect((await points(reader, "behavior.care_plan.items_current"))[0]?.value).toBe(4);
  });

  it("records cache hits, misses, fallback, successful runs, failures, validation failures and duration", async () => {
    await pipeline.runBehaviorPipelineCached(input, {
      readCache: async () => ({ result: validResult, degraded: false }),
      writeCache: async () => {},
      run: () => validResult,
    });

    await pipeline.runBehaviorPipelineCached(input, {
      readCache: async () => ({ result: null, degraded: true }),
      writeCache: async () => {},
      run: () => validResult,
    });

    await expect(
      pipeline.runBehaviorPipelineCached(input, {
        readCache: async () => ({ result: null, degraded: false }),
        writeCache: async () => {},
        run: () => ({ ...validResult, recommendations: [null] } as unknown as PipelineResult),
      }),
    ).rejects.toThrow("behavior_pipeline_output_validation_failed");

    await expect(
      pipeline.runBehaviorPipelineCached(input, {
        readCache: async () => ({ result: null, degraded: false }),
        writeCache: async () => {},
        run: () => {
          throw new Error("synthetic pipeline failure");
        },
      }),
    ).rejects.toThrow("synthetic pipeline failure");

    expect((await points(reader, "behavior.pipeline.cache_hit"))[0]?.value).toBe(1);
    expect((await points(reader, "behavior.pipeline.cache_miss"))[0]?.value).toBe(3);
    expect((await points(reader, "behavior.pipeline.runs"))[0]?.value).toBe(3);
    expect((await points(reader, "behavior.pipeline.errors"))[0]?.value).toBe(2);
    expect((await points(reader, "behavior.pipeline.output_validation_failures"))[0]?.value).toBe(1);
    const outcomes = await points(reader, "behavior.pipeline.outcomes");
    expect(valueFor(outcomes, { outcome: "success" })).toBe(1);
    expect(valueFor(outcomes, { outcome: "fallback" })).toBe(1);
    expect(valueFor(outcomes, { outcome: "failure" })).toBe(2);
    expect((await points(reader, "behavior.pipeline.duration_ms"))).toHaveLength(1);
  });
});
