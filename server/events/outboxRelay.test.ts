import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "crypto";
import { MemoryStorage } from "../storage";
import { startOutboxRelay } from "./outboxRelay";
import type { AuxelEvent } from "@shared/events/schemas";

// TEST-1: this file uses a fake Redis and checks the default "auxel" keys, so it pins that prefix for itself only.
beforeAll(() => {
  vi.stubEnv("REDIS_PREFIX", "auxel");
});
afterAll(() => {
  vi.unstubAllEnvs();
});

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
    const redis = { xadd, ping: vi.fn().mockResolvedValue("PONG") } as unknown as import("ioredis").default;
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
    // S3-4: capped write (MAXLEN ~ <cap>), then the single json field.
    expect(xadd.mock.calls[0]?.slice(1, 3)).toEqual(["MAXLEN", "~"]);
    expect(xadd.mock.calls[0]?.[5]).toBe("json");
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
    const redis = { xadd, ping: vi.fn().mockResolvedValue("PONG") } as unknown as import("ioredis").default;
    const relay = startOutboxRelay(storage, {
      redis,
      intervalMs: 60_000,
      maxAttempts: 100,
      batchSize: 10,
    });

    await vi.waitFor(() => expect(xadd).toHaveBeenCalled());
    await relay.stop();

    const claimed = await storage.claimUnpublishedOutboxEvents({ limit: 10, maxAttempts: 100 });
    expect(claimed).toHaveLength(1);
    expect(claimed[0].attemptCount).toBeGreaterThanOrEqual(1);
    expect(claimed[0].lastError).toMatch(/redis down/);
    await storage.markOutboxPublished([claimed[0].id], new Date());
  });

  it("does not claim rows at max attempts", async () => {
    const storage = new MemoryStorage();
    const envelope = sampleEnvelope();
    await storage.insertOutboxEvent({
      eventId: envelope.eventId,
      aggregateType: "behavior_event",
      aggregateId: "1",
      eventType: envelope.type,
      payload: envelope as unknown as Record<string, unknown>,
      attemptCount: 100,
    });

    const xadd = vi.fn();
    const redis = { xadd, ping: vi.fn().mockResolvedValue("PONG") } as unknown as import("ioredis").default;
    const relay = startOutboxRelay(storage, {
      redis,
      intervalMs: 60_000,
      maxAttempts: 100,
      batchSize: 10,
    });

    await new Promise((r) => setTimeout(r, 40));
    expect(xadd).not.toHaveBeenCalled();
    await relay.stop();
  });

  it("stop awaits in-flight batch", async () => {
    const storage = new MemoryStorage();
    const envelope = sampleEnvelope();
    await storage.insertOutboxEvent({
      eventId: envelope.eventId,
      aggregateType: "behavior_event",
      aggregateId: "1",
      eventType: envelope.type,
      payload: envelope as unknown as Record<string, unknown>,
    });

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const xadd = vi.fn().mockImplementation(async () => {
      await gate;
      return "1-0";
    });
    const redis = { xadd, ping: vi.fn().mockResolvedValue("PONG") } as unknown as import("ioredis").default;
    const relay = startOutboxRelay(storage, {
      redis,
      intervalMs: 60_000,
      maxAttempts: 100,
      batchSize: 10,
      shutdownMs: 5000,
    });

    await vi.waitFor(() => expect(xadd).toHaveBeenCalled());
    const stopPromise = relay.stop();
    release();
    await stopPromise;
  });

  it("no-ops without redis", async () => {
    const storage = new MemoryStorage();
    const relay = startOutboxRelay(storage, { redis: null });
    await expect(relay.stop()).resolves.toBeUndefined();
  });
});
