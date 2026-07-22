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
        aggregateType: "behavior_event",
        aggregateId: "2",
        eventType: "behavior_event.created.v1",
        payload: { eventId },
      }),
    ).rejects.toThrow(/duplicate outbox event_id/);
  });

  it("ingestTabletEvents writes outbox only for communication_tap", async () => {
    const storage = new MemoryStorage();
    await storage.ingestTabletEvents(3, [
      {
        childId: 3,
        clientEventId: randomUUID(),
        eventType: "mode_switch",
        payload: { mode: "aac" },
        occurredAt: new Date(),
      },
      {
        childId: 3,
        clientEventId: randomUUID(),
        eventType: "communication_tap",
        payload: {
          boardId: "feelings",
          tileId: "happy",
          text: "I feel happy",
          kind: "phrase",
        },
        occurredAt: new Date("2026-07-22T21:00:00.000Z"),
      },
    ]);

    const claimed = await storage.claimUnpublishedOutboxEvents({ limit: 10, maxAttempts: 100 });
    expect(claimed).toHaveLength(1);
    expect(claimed[0].eventType).toBe("communication_tap.logged.v1");
    const envelope = claimed[0].payload as {
      payload?: { speakText?: string; tileKind?: string };
    };
    expect(envelope.payload?.speakText).toBe("I feel happy");
    expect(envelope.payload?.tileKind).toBe("phrase");
    await storage.markOutboxPublished([claimed[0].id], new Date());
  });

  it("insertCrisisEvent writes crisis.fired.v1 outbox", async () => {
    const storage = new MemoryStorage();
    const crisis = await storage.insertCrisisEvent({
      childId: 9,
      triggerType: "caregiver_sos",
      severity: "urgent",
      triggerPayload: { note: "help" },
    });
    const claimed = await storage.claimUnpublishedOutboxEvents({ limit: 5, maxAttempts: 100 });
    expect(claimed).toHaveLength(1);
    expect(claimed[0].eventType).toBe("crisis.fired.v1");
    expect(claimed[0].aggregateId).toBe(String(crisis.id));
    await storage.markOutboxPublished([claimed[0].id], new Date());
  });

  it("rolls back outbox when throw happens after domain write", async () => {
    const storage = new MemoryStorage();
    const proto = Object.getPrototypeOf(storage) as {
      toOutboxRow: (insert: unknown) => unknown;
    };
    const original = proto.toOutboxRow;
    proto.toOutboxRow = () => {
      throw new Error("simulated outbox failure");
    };
    try {
      await expect(
        storage.createBehaviorEvent({
          childId: 1,
          antecedent: "a",
          behavior: "b",
          consequence: "c",
          severity: "low",
          contextTags: [],
          occurredAt: new Date(),
        }),
      ).rejects.toThrow(/simulated outbox failure/);
      expect(await storage.listBehaviorEvents(1)).toHaveLength(0);
      expect(await storage.claimUnpublishedOutboxEvents({ limit: 10, maxAttempts: 100 })).toHaveLength(0);
    } finally {
      proto.toOutboxRow = original;
    }
  });

  it("skips rows at max attempts when claiming", async () => {
    const storage = new MemoryStorage();
    const row = await storage.insertOutboxEvent({
      eventId: randomUUID(),
      aggregateType: "x",
      aggregateId: "1",
      eventType: "behavior_event.created.v1",
      payload: {},
      attemptCount: 100,
    });
    expect(row.attemptCount).toBe(100);
    const claimed = await storage.claimUnpublishedOutboxEvents({ limit: 10, maxAttempts: 100 });
    expect(claimed).toHaveLength(0);
  });
});
