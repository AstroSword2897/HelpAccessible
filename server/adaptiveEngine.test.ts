import { describe, expect, it } from "vitest";
import { MemoryStorage } from "./storage";
import { getAdaptiveReadModel, applyAdaptiveEvent } from "./adaptiveEngine";
import { ADAPTIVE_EVENT_SCHEMA_VERSION } from "@shared/adaptive/constants";
import { ADAPTIVE_POLICY_RULES, compileAdaptivePolicies } from "@shared/adaptive/policies";
import { replayAdaptiveEventStream } from "@shared/adaptive/replay";

async function createChildFixture() {
  const storage = new MemoryStorage();
  const user = await storage.createUser({
    email: "adaptive@example.com",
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

describe("adaptive engine", () => {
  it("builds a deterministic baseline read model before the first persisted event", async () => {
    const { storage, child } = await createChildFixture();

    const model = await getAdaptiveReadModel(storage, child.id);

    expect(model.snapshot.sequenceNumber).toBe(0);
    expect(model.snapshot.lastEventType).toBe("BASELINE_INITIALIZED");
    expect(model.uiContract.communicationAlwaysAvailable).toBe(true);
    expect(model.uiContract.maxSimultaneousChoices).toBeLessThanOrEqual(4);
  });

  it("enforces minimal overload invariants under critical sensory load", async () => {
    const { storage, child } = await createChildFixture();

    await applyAdaptiveEvent(storage, {
      eventId: "adaptive-overload-evt-01",
      childId: child.id,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "SENSORY_OVERLOAD_DETECTED",
      payload: {
        channel: "sound",
        intensity: 0.95,
      },
    });

    const model = await getAdaptiveReadModel(storage, child.id);

    expect(model.uiContract.landscape).toBe("MINIMAL_OVERLOAD");
    expect(model.uiContract.visibleModes).toEqual(["communicate"]);
    expect(model.uiContract.forbiddenActions).toContain("startPrompts");
    expect(model.uiContract.forbiddenActions).toContain("startGames");
    expect(model.uiContract.maxSimultaneousChoices).toBeLessThanOrEqual(4);
  });

  it("replays the same event stream to the same state and UI contract", async () => {
    const { storage, child } = await createChildFixture();
    const baseline = await getAdaptiveReadModel(storage, child.id);

    await applyAdaptiveEvent(storage, {
      eventId: "adaptive-sequence-evt-01",
      childId: child.id,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "PROMPT_STARTED",
      payload: { promptKind: "lesson" },
    });
    await applyAdaptiveEvent(storage, {
      eventId: "adaptive-sequence-evt-02",
      childId: child.id,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "PROMPT_COMPLETED",
      payload: { correct: true, responseTimeMs: 9000 },
    });

    const latest = await getAdaptiveReadModel(storage, child.id);
    const audits = await storage.listAdaptiveAuditEvents(child.id, { limit: 20, offset: 0 });
    const replay = replayAdaptiveEventStream({
      initialSnapshot: baseline.snapshot,
      events: [...audits].sort((a, b) => a.sequenceNumber - b.sequenceNumber).map((audit) => audit.event),
      compiledPolicyEngine: compileAdaptivePolicies(ADAPTIVE_POLICY_RULES),
    });

    expect(replay.finalSnapshot.sequenceNumber).toBe(latest.snapshot.sequenceNumber);
    expect(replay.finalSnapshot.state).toEqual(latest.snapshot.state);
    expect(replay.uiContract).toEqual(latest.uiContract);
  });
});
