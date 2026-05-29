import { describe, expect, it } from "vitest";
import { applyAdaptiveEvent, getAdaptiveReadModel } from "./adaptiveEngine";
import { DatabaseStorage, MemoryStorage } from "./storage";
import { ADAPTIVE_EVENT_SCHEMA_VERSION } from "@shared/adaptive/constants";

function uniqueLabel(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function seedAdaptiveFixture(
  storage: DatabaseStorage | MemoryStorage,
  prefix: string,
) {
  const user = await storage.createUser({
    email: `${prefix}@example.com`,
    passwordHash: "hash",
    name: prefix,
    role: "caregiver",
  });
  const child = await storage.createChildProfile({
    userId: user.id,
    name: `${prefix}-child`,
    avatar: "child.png",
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
      social: 2,
      adaptive: 1,
      play: 2,
    },
    supportLevel: 2,
    recommendedComplexity: 1,
  });
  return { user, child };
}

function normalizeReadModel(readModel: Awaited<ReturnType<typeof getAdaptiveReadModel>>) {
  return {
    sequenceNumber: readModel.snapshot.sequenceNumber,
    lastEventType: readModel.snapshot.lastEventType,
    state: readModel.snapshot.state,
    landscape: readModel.uiContract.landscape,
    allowedActions: readModel.uiContract.allowedActions,
    visibleModes: readModel.uiContract.visibleModes,
    trace: readModel.audit?.evaluation.trace.map((step) => ({
      ruleId: step.ruleId,
      reason: step.reason,
      applied: step.applied,
    })) ?? [],
  };
}

const describeIfDb = process.env.DATABASE_URL ? describe : describe.skip;

describeIfDb("adaptive storage parity", () => {
  it("keeps DB and memory adaptive outputs aligned for the same event stream", async () => {
    const dbStorage = new DatabaseStorage();
    const memoryStorage = new MemoryStorage();
    const label = uniqueLabel("adaptive-parity");

    const [{ child: dbChild }, { child: memoryChild }] = await Promise.all([
      seedAdaptiveFixture(dbStorage, `${label}-db`),
      seedAdaptiveFixture(memoryStorage, `${label}-mem`),
    ]);

    const events = [
      {
        eventId: `${label}-evt-01`,
        schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
        origin: "ui" as const,
        eventType: "PROMPT_STARTED" as const,
        payload: { promptKind: "lesson" as const },
      },
      {
        eventId: `${label}-evt-02`,
        schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
        origin: "ui" as const,
        eventType: "PROMPT_COMPLETED" as const,
        payload: { correct: true, responseTimeMs: 7_500 },
      },
      {
        eventId: `${label}-evt-03`,
        schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
        origin: "ui" as const,
        eventType: "SENSORY_OVERLOAD_DETECTED" as const,
        payload: { channel: "sound" as const, intensity: 0.9 },
      },
    ];

    for (const event of events) {
      await applyAdaptiveEvent(dbStorage, { ...event, childId: dbChild.id });
      await applyAdaptiveEvent(memoryStorage, { ...event, childId: memoryChild.id });
    }

    const [dbReadModel, memoryReadModel, dbAudits, memoryAudits] = await Promise.all([
      getAdaptiveReadModel(dbStorage, dbChild.id),
      getAdaptiveReadModel(memoryStorage, memoryChild.id),
      dbStorage.listAdaptiveAuditEvents(dbChild.id, { limit: 20, offset: 0 }),
      memoryStorage.listAdaptiveAuditEvents(memoryChild.id, { limit: 20, offset: 0 }),
    ]);

    expect(normalizeReadModel(dbReadModel)).toEqual(normalizeReadModel(memoryReadModel));
    expect(dbAudits.map((audit) => audit.sequenceNumber)).toEqual(memoryAudits.map((audit) => audit.sequenceNumber));
    expect(dbAudits.map((audit) => audit.landscapeId)).toEqual(memoryAudits.map((audit) => audit.landscapeId));
  });
});
