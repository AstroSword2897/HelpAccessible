/**
 * F-7 (docs/backlog/F-7-crisis-trigger-race.md). When another evaluation opened the same event first, the insert
 * raises unique_violation. That trigger is already open; the child's other triggers must still be recorded. Any other
 * insert error must still throw.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IStorage } from "./storage";
import { MemoryStorage, resetStorageForTests } from "./storage";
import { persistNewCrisisTriggers, type CrisisEvaluationResult } from "./crisisEngine";

const CHILD_ID = 42;
const UNIQUE_VIOLATION = "23505";

function uniqueViolation(): Error {
  // drizzle 0.44+ wraps the driver error; the SQLSTATE is on `cause`.
  return Object.assign(new Error("Failed query: insert into crisis_events ..."), {
    cause: Object.assign(new Error("duplicate key value violates unique constraint"), { code: UNIQUE_VIOLATION }),
  });
}

function twoTriggers(): CrisisEvaluationResult {
  return {
    triggered: [
      { triggerType: "pattern_threshold", severity: "warning", triggerPayload: { a: 1 } },
      { triggerType: "recommendation_neglect", severity: "warning", triggerPayload: { b: 2 } },
    ],
    suppressed: [],
    evaluated: [],
  };
}

function stubStorage(insert: (event: { triggerType: string }) => Promise<unknown>): IStorage {
  return {
    getOpenCrisisEvent: vi.fn().mockResolvedValue(undefined),
    insertCrisisEvent: vi.fn(insert),
  } as unknown as IStorage;
}

describe("persistNewCrisisTriggers when another evaluation won the insert (F-7)", () => {
  it("skips the duplicate and still records the next trigger", async () => {
    // Arrange
    const storage = stubStorage(async (event) => {
      if (event.triggerType === "pattern_threshold") throw uniqueViolation();
      return { id: 7, childId: CHILD_ID, triggerType: event.triggerType };
    });
    const onInserted = vi.fn().mockResolvedValue(undefined);

    // Act
    const fired = await persistNewCrisisTriggers(CHILD_ID, twoTriggers(), storage, onInserted);

    // Assert
    expect(fired).toBe(1);
    expect(onInserted).toHaveBeenCalledTimes(1);
    expect(onInserted).toHaveBeenCalledWith(expect.objectContaining({ triggerType: "recommendation_neglect" }));
  });

  it("still throws any other insert error", async () => {
    // Arrange
    const storage = stubStorage(async () => {
      throw Object.assign(new Error("connection terminated"), { code: "57P01" });
    });

    // Act + Assert
    await expect(persistNewCrisisTriggers(CHILD_ID, twoTriggers(), storage)).rejects.toThrow("connection terminated");
  });
});

describe("memory store enforces one open event per child and trigger, like idx_ce_one_open_per_trigger", () => {
  beforeEach(() => resetStorageForTests());

  const event = { childId: CHILD_ID, triggerType: "caregiver_sos" as const, severity: "warning" as const, triggerPayload: {} };

  it.each(["open", "acknowledged"] as const)("refuses a second event while one is %s", async (status) => {
    // Arrange
    const storage = new MemoryStorage();
    const first = await storage.insertCrisisEvent(event);
    first.status = status;

    // Act
    const second = storage.insertCrisisEvent(event);

    // Assert
    await expect(second).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
    expect((await storage.listCrisisEventsForChild(CHILD_ID)).length).toBe(1);
  });

  it.each(["escalated", "resolved"] as const)("allows a new event when the earlier one is %s", async (status) => {
    // Arrange
    const storage = new MemoryStorage();
    const first = await storage.insertCrisisEvent(event);
    first.status = status;

    // Act
    const second = await storage.insertCrisisEvent(event);

    // Assert
    expect(second.id).not.toBe(first.id);
  });

  it("allows the same trigger for a different child", async () => {
    // Arrange
    const storage = new MemoryStorage();
    await storage.insertCrisisEvent(event);

    // Act
    const other = await storage.insertCrisisEvent({ ...event, childId: CHILD_ID + 1 });

    // Assert
    expect(other.childId).toBe(CHILD_ID + 1);
  });
});
