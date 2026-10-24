/** @vitest-environment node */
/**
 * OBS-1 §2.2 (registry row 3): beside the depth gauge, the relay reports how old the oldest unpublished
 * (still retryable) outbox row is, in seconds; 0 when nothing is waiting. A backlog that is small but old is
 * the case the depth alone hides.
 */
import { randomUUID } from "crypto";
import { metrics } from "@opentelemetry/api";
import { MeterProvider, MetricReader } from "@opentelemetry/sdk-metrics";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../storage";
import { startOutboxRelay } from "./outboxRelay";

class CollectingReader extends MetricReader {
  protected async onForceFlush(): Promise<void> {}
  protected async onShutdown(): Promise<void> {}
}

async function gauge(reader: CollectingReader, name: string): Promise<{ unit: string; value: number | undefined }> {
  const { resourceMetrics } = await reader.collect();
  const metric = resourceMetrics.scopeMetrics.flatMap((s) => s.metrics).find((m) => m.descriptor.name === name);
  return { unit: metric?.descriptor.unit ?? "", value: metric?.dataPoints[0]?.value as number | undefined };
}

async function insertRow(storage: MemoryStorage, ageSeconds: number): Promise<void> {
  const eventId = randomUUID();
  await storage.insertOutboxEvent({
    eventId,
    aggregateType: "behavior_event",
    aggregateId: "1",
    eventType: "behavior_event.created.v1",
    payload: { eventId },
  });
  const row = storage.outboxEventsList.find((r) => r.eventId === eventId)!;
  row.createdAt = new Date(Date.now() - ageSeconds * 1000);
}

/** One relay tick against a Redis that refuses every publish, so the rows stay waiting. */
async function tickWithFailingRedis(storage: MemoryStorage): Promise<void> {
  const xadd = vi.fn().mockRejectedValue(new Error("redis down"));
  const redis = { xadd, ping: vi.fn().mockResolvedValue("PONG") } as unknown as import("ioredis").default;
  const relay = startOutboxRelay(storage, { redis, intervalMs: 60_000, batchSize: 10, maxAttempts: 100 });
  await vi.waitFor(async () => expect((await storage.countPendingOutboxEvents(100)) >= 0).toBe(true));
  await new Promise((resolve) => setTimeout(resolve, 50));
  await relay.stop();
}

describe("outbox.oldest_age (OBS-1 §2.2)", () => {
  const reader = new CollectingReader();
  beforeAll(() => metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] })));
  afterAll(() => metrics.disable());

  it("reads the age of the oldest waiting row, in seconds", async () => {
    const storage = new MemoryStorage();
    await insertRow(storage, 30);
    await insertRow(storage, 5);

    await tickWithFailingRedis(storage);

    const age = await gauge(reader, "outbox.oldest_age");
    expect(age.unit).toBe("s");
    expect(age.value).toBeGreaterThanOrEqual(30);
    expect(age.value).toBeLessThan(40);
  });

  it("reads 0 when nothing is waiting", async () => {
    await tickWithFailingRedis(new MemoryStorage());

    expect((await gauge(reader, "outbox.oldest_age")).value).toBe(0);
  });
});
