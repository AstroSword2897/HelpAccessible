import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "crypto";
import { MemoryStorage } from "../storage";
import { startOutboxRelay } from "./outboxRelay";
import type { AuxelEvent } from "@shared/events/schemas";

function sampleEnvelope(): AuxelEvent {
  return {
    type: "behavior_event.created.v1",
    eventId: randomUUID(),
    occurredAt: "2026-07-22T20:00:00.000Z",
    childId: 1,
    payload: {
      behaviorEventId: 1,
      severity: "low",
      antecedent: "a",
      observedBehavior: "b",
      consequence: "c",
    },
  };
}

describe("startOutboxRelay", () => {
  it("marks published on successful XADD", async () => {
    const storage = new MemoryStorage();
    const envelope = sampleEnvelope();
    await storage.insertOutboxEvent({
      eventId: envelope.eventId,
      aggregateType: "behavior_event",
      aggregateId: "1",
      eventType: envelope.type,
      payload: envelope as unknown as Record<string, unknown>,
    });

    const xadd = vi.fn().mockResolvedValue("1-0");
    const redis = { xadd } as unknown as import("ioredis").default;
    const relay = startOutboxRelay(storage, {
      redis,
      intervalMs: 60_000,
      batchSize: 10,
      maxAttempts: 100,
    });

    await vi.waitFor(() => expect(xadd).toHaveBeenCalled());
    await vi.waitFor(async () => {
      const again = await storage.processUnpublishedOutboxBatch(
        { limit: 10, maxAttempts: 100 },
        async () => "published",
      );
      expect(again.published + again.failed).toBe(0);
    });

    expect(xadd.mock.calls[0]?.[0]).toBe("auxel:events");
    expect(xadd.mock.calls[0]?.[2]).toBe("json");
    await relay.stop();
  });

  it("increments attempt_count and last_error when Redis throws", async () => {
    const storage = new MemoryStorage();
    const envelope = sampleEnvelope();
    await storage.insertOutboxEvent({
      eventId: envelope.eventId,
      aggregateType: "behavior_event",
      aggregateId: "1",
      eventType: envelope.type,
      payload: envelope as unknown as Record<string, unknown>,
    });

    const xadd = vi.fn().mockRejectedValue(new Error("redis down"));
    const redis = { xadd } as unknown as import("ioredis").default;
    const relay = startOutboxRelay(storage, {
      redis,
      intervalMs: 60_000,
      maxAttempts: 100,
      batchSize: 10,
    });

    await vi.waitFor(() => expect(xadd).toHaveBeenCalled());
    await relay.stop();

