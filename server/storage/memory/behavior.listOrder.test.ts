import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../MemoryStorage";
import { sortByOccurredAtDescIdDesc } from "./behavior";

describe("MemoryStorage behavior event list ordering", () => {
  it("sortByOccurredAtDescIdDesc orders by occurredAt DESC then id DESC", () => {
    const t = new Date("2026-07-01T12:00:00.000Z");
    const rows = [
      { id: 1, occurredAt: t, behavior: "a" },
      { id: 3, occurredAt: t, behavior: "c" },
      { id: 2, occurredAt: new Date("2026-07-02T12:00:00.000Z"), behavior: "b" },
      { id: 4, occurredAt: new Date("2026-06-30T12:00:00.000Z"), behavior: "d" },
    ];
    const sorted = sortByOccurredAtDescIdDesc(rows);
    expect(sorted.map((r) => r.id)).toEqual([2, 3, 1, 4]);
  });

  it("listBehaviorEvents matches DB ordering semantics", async () => {
    const mem = new MemoryStorage();
    const user = await mem.createUser({
      email: "order@test.com",
      passwordHash: "hash",
      name: "Order",
      role: "caregiver",
    });
    const child = await mem.createChildProfile({
      userId: user.id,
      name: "Child",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });

    const shared = new Date("2026-07-15T10:00:00.000Z");
    await mem.createBehaviorEvent({
      childId: child.id,
      antecedent: "A1",
      behavior: "B1",
      consequence: "C1",
      severity: "low",
      occurredAt: new Date("2026-07-10T10:00:00.000Z"),
    });
    await mem.createBehaviorEvent({
      childId: child.id,
      antecedent: "A2",
      behavior: "B2",
      consequence: "C2",
      severity: "medium",
      occurredAt: shared,
    });
    await mem.createBehaviorEvent({
      childId: child.id,
      antecedent: "A3",
      behavior: "B3",
      consequence: "C3",
      severity: "high",
      occurredAt: shared,
    });
    await mem.createBehaviorEvent({
      childId: child.id,
      antecedent: "A4",
      behavior: "B4",
      consequence: "C4",
      severity: "medium",
      occurredAt: new Date("2026-07-20T10:00:00.000Z"),
    });

    const listed = await mem.listBehaviorEvents(child.id, { limit: 10 });
    expect(listed.map((e) => e.behavior)).toEqual(["B4", "B3", "B2", "B1"]);
  });
});
