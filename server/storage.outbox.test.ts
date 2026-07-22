import { describe, expect, it } from "vitest";
import { randomUUID } from "crypto";
import { MemoryStorage } from "./storage";

describe("MemoryStorage transactional outbox", () => {
  it("createBehaviorEvent inserts unpublished outbox with observedBehavior", async () => {
    const storage = new MemoryStorage();
    const row = await storage.createBehaviorEvent({
      childId: 1,
      antecedent: "Transition",
      behavior: "Crying",
      consequence: "Break",
      severity: "medium",
      contextTags: [],
      occurredAt: new Date("2026-07-22T20:00:00.000Z"),
    });

    const claimed = await storage.claimUnpublishedOutboxEvents({ limit: 10, maxAttempts: 100 });
    expect(claimed).toHaveLength(1);
    expect(claimed[0].eventType).toBe("behavior_event.created.v1");
    expect(claimed[0].publishedAt).toBeNull();
    expect(claimed[0].aggregateId).toBe(String(row.id));
    const payload = claimed[0].payload as { payload?: { observedBehavior?: string } };
    expect(payload.payload?.observedBehavior).toBe("Crying");
    await storage.markOutboxPublished([claimed[0].id], new Date());
  });

  it("rejects duplicate outbox event_id", async () => {
    const storage = new MemoryStorage();
    const eventId = randomUUID();
    await storage.insertOutboxEvent({
      eventId,
      aggregateType: "behavior_event",
      aggregateId: "1",
      eventType: "behavior_event.created.v1",
      payload: { eventId },
    });
    await expect(
      storage.insertOutboxEvent({
        eventId,
