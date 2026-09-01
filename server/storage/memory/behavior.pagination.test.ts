import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../MemoryStorage";

describe("cursor pagination (occurredAt DESC, id DESC)", () => {
  it("returns every event exactly once when timestamps collide", async () => {
    const mem = new MemoryStorage();
    const user = await mem.createUser({
      email: "page@test.com",
      passwordHash: "h",
      name: "P",
      role: "caregiver",
    });
    const child = await mem.createChildProfile({
      userId: user.id,
      name: "C",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });

    const shared = new Date("2026-07-15T10:00:00.000Z");
    const times = [
      new Date("2026-07-20T10:00:00.000Z"),
      shared,
      shared,
      shared,
      shared,
      shared,
      new Date("2026-07-10T10:00:00.000Z"),
      new Date("2026-07-09T10:00:00.000Z"),
      new Date("2026-07-08T10:00:00.000Z"),
      new Date("2026-07-07T10:00:00.000Z"),
    ];
    for (let i = 0; i < times.length; i++) {
      await mem.createBehaviorEvent({
        childId: child.id,
        antecedent: `A${i}`,
        behavior: `B${i}`,
        consequence: "C",
        severity: "medium",
        occurredAt: times[i],
      });
    }

    const seen = new Set<number>();
    let cursorOccurredAt: Date | undefined;
    let cursorId: number | undefined;
    const pageSize = 3;
    for (let page = 0; page < 10; page++) {
      const batch = await mem.listBehaviorEvents(child.id, {
        forPipeline: true,
        limit: pageSize,
        cursorOccurredAt,
        cursorId,
      });
      if (batch.length === 0) break;
      for (const row of batch) {
        expect(seen.has(row.id)).toBe(false);
        seen.add(row.id);
      }
      const last = batch[batch.length - 1];
      cursorOccurredAt = last.occurredAt as Date;
      cursorId = last.id;
    }
    expect(seen.size).toBe(10);
  });
});
