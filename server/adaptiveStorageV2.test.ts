import { describe, expect, it, afterEach } from "vitest";
import { MemoryStorage } from "./storage";
import { applyAdaptiveEvent } from "./adaptiveEngine";
import { ADAPTIVE_EVENT_SCHEMA_VERSION } from "@shared/adaptive/constants";
import { randomUUID } from "crypto";

async function createChildFixture() {
  const storage = new MemoryStorage();
  const user = await storage.createUser({
    email: `adaptive-v2-${randomUUID()}@example.com`,
    passwordHash: "hash",
    name: "Adaptive Caregiver",
  });
  const child = await storage.createChildProfile({
    userId: user.id,
    name: "Ari",
    avatar: "ari.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
    sensoryPreferences: {
      sound: true,
      vibration: true,
      visualFeedback: true,
    },
  });
  await storage.createSkillAssessment({
    childId: child.id,
    domainScores: {
      communication: 1,
      social: 1,
      adaptive: 1,
      play: 2,
    },
    supportLevel: 3,
    recommendedComplexity: 1,
  });
  return { storage, child };
}

describe("adaptive storage V2 dual-write", () => {
  const prevWrite = process.env.ADAPTIVE_STORAGE_V2_WRITE;
  const prevRead = process.env.ADAPTIVE_STORAGE_V2;

  afterEach(() => {
    if (prevWrite === undefined) delete process.env.ADAPTIVE_STORAGE_V2_WRITE;
    else process.env.ADAPTIVE_STORAGE_V2_WRITE = prevWrite;
    if (prevRead === undefined) delete process.env.ADAPTIVE_STORAGE_V2;
    else process.env.ADAPTIVE_STORAGE_V2 = prevRead;
  });

  it("dual-writes narrow events + current when V2 write is on", async () => {
    process.env.ADAPTIVE_STORAGE_V2_WRITE = "1";
    process.env.ADAPTIVE_STORAGE_V2 = "0";

    const { storage, child } = await createChildFixture();

    await applyAdaptiveEvent(storage, {
      eventId: `adaptive-v2-write-${randomUUID()}`,
      childId: child.id,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "SESSION_STARTED",
      payload: {},
    });

    expect(storage.adaptiveEvents.filter((e) => e.childId === child.id)).toHaveLength(1);
    expect(storage.adaptiveStateCurrent.get(child.id)?.sequenceNumber).toBe(1);
    expect(storage.adaptiveStateSnapshots.filter((s) => s.childId === child.id)).toHaveLength(1);
  });

  it("prefers adaptive_state_current for latest when V2 read is on", async () => {
    process.env.ADAPTIVE_STORAGE_V2_WRITE = "1";
    process.env.ADAPTIVE_STORAGE_V2 = "1";

    const { storage, child } = await createChildFixture();

    await applyAdaptiveEvent(storage, {
      eventId: `adaptive-v2-read-${randomUUID()}`,
      childId: child.id,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "SESSION_STARTED",
      payload: {},
    });

    const latest = await storage.getLatestAdaptiveStateSnapshot(child.id);
    expect(latest?.sequenceNumber).toBe(1);
    expect(latest?.lastEventId).toBe(storage.adaptiveStateCurrent.get(child.id)?.lastEventId);

    const history = await storage.listAdaptiveHistoryEntries(child.id, { limit: 10 });
    expect(history).toHaveLength(1);
    expect(history[0]?.event.eventType).toBe("SESSION_STARTED");
  });

  it("skips V2 tables when write flag is off", async () => {
    process.env.ADAPTIVE_STORAGE_V2_WRITE = "0";
    process.env.ADAPTIVE_STORAGE_V2 = "0";

    const { storage, child } = await createChildFixture();

    await applyAdaptiveEvent(storage, {
      eventId: `adaptive-v2-off-${randomUUID()}`,
      childId: child.id,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "SESSION_STARTED",
      payload: {},
    });

    expect(storage.adaptiveEvents).toHaveLength(0);
    expect(storage.adaptiveStateCurrent.size).toBe(0);
  });
});
