/**
 * claimUnpublishedOutboxEvents lock lifetime + durable claimed_at lease.
 */
import { describe, expect, it } from "vitest";
import { randomUUID } from "crypto";
import { readFileSync } from "fs";
import { resolve } from "path";
import { MemoryStorage } from "./storage";

async function seedOne(storage: MemoryStorage) {
  const envelope = {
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
  return storage.insertOutboxEvent({
    eventId: envelope.eventId,
    aggregateType: "behavior_event",
    aggregateId: "1",
    eventType: envelope.type,
    payload: envelope as unknown as Record<string, unknown>,
  });
}

describe("outbox claim lock lifetime", () => {
  it("MemoryStorage: second claim excludes rows still leased by first claim", async () => {
    const storage = new MemoryStorage();
    await seedOne(storage);

    const first = await storage.claimUnpublishedOutboxEvents({ limit: 10, maxAttempts: 100 });
    expect(first).toHaveLength(1);
    expect(first[0].claimedAt).toBeTruthy();
