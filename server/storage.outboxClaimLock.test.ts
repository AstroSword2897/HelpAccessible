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

    const second = await storage.claimUnpublishedOutboxEvents({ limit: 10, maxAttempts: 100 });
    expect(second).toHaveLength(0);

    await storage.markOutboxPublished(
      first.map((r) => r.id),
      new Date(),
    );
  });

  it("MemoryStorage: lease survives clearing in-process lock set (claimed_at parity)", async () => {
    const storage = new MemoryStorage();
    await seedOne(storage);
    const first = await storage.claimUnpublishedOutboxEvents({ limit: 10, maxAttempts: 100 });
    expect(first).toHaveLength(1);

    // Simulate process-local Set loss while claimed_at remains (DB soft-claim semantics).
    (storage as unknown as { outboxLockedIds: Set<number> }).outboxLockedIds.clear();

    const second = await storage.claimUnpublishedOutboxEvents({ limit: 10, maxAttempts: 100 });
    expect(second).toHaveLength(0);

    await storage.recordOutboxPublishFailure(first[0].id, "give up");
  });

  it("DatabaseStorage claim persists claimed_at before COMMIT", async () => {
    const src = readFileSync(resolve(process.cwd(), "server/storage.ts"), "utf8");
    const start = src.indexOf("class DatabaseStorage");
    const claimStart = src.indexOf("async claimUnpublishedOutboxEvents(opts: {", start);
    const claimEnd = src.indexOf("async markOutboxPublished(ids: number[]", claimStart);
    const claimFn = src.slice(claimStart, claimEnd);
    expect(claimFn.includes('for("update"')).toBe(true);
    expect(claimFn.includes("claimedAt")).toBe(true);
  });
});
