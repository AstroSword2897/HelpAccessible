import { describe, expect, it } from "vitest";
import { MemoryStorage } from "./storage";
import { getAdaptiveReadModel, applyAdaptiveEvent, reconcileAdaptiveBaseline } from "./adaptiveEngine";
import { ADAPTIVE_EVENT_SCHEMA_VERSION, ADAPTIVE_STATE_SCHEMA_VERSION } from "@shared/adaptive/constants";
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
    expect(model.uiContract.allowedActions).toContain("communicate");
    expect(model.uiContract.visibleModes).toContain("communicate");
    expect(model.uiContract.maxSimultaneousChoices).toBe(4); // complexity 1: choiceLimitCap 4
  });

  it("reconciles baseline after profile changes while keeping persisted sequence", async () => {
    const { storage, child } = await createChildFixture();

    await applyAdaptiveEvent(storage, {
      eventId: "adaptive-prompt-evt-01",
      childId: child.id,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "PROMPT_STARTED",
      payload: { promptKind: "lesson" },
    });

    const before = await getAdaptiveReadModel(storage, child.id);
    const sessionDemandBefore = before.snapshot.state.sessionDemand;

    await storage.updateChildProfile(child.id, { complexityLevel: 3 });
    await reconcileAdaptiveBaseline(storage, child.id, "caregiver");

    const after = await getAdaptiveReadModel(storage, child.id);
    expect(after.snapshot.lastEventType).toBe("BASELINE_RECONCILED");
    expect(after.snapshot.state.sessionDemand).toBe(sessionDemandBefore);
    expect(after.snapshot.sequenceNumber).toBeGreaterThan(before.snapshot.sequenceNumber);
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
    expect(model.uiContract.visibleModes).toContain("communicate");
    expect(model.uiContract.allowedActions).toContain("communicate");
    expect(model.uiContract.visibleModes).toContain("communicate");
    expect(model.uiContract.forbiddenActions).toContain("startPrompts");
    expect(model.uiContract.forbiddenActions).toContain("startGames");
    expect(model.uiContract.maxSimultaneousChoices).toBe(4); // complexity 1: choiceLimitCap 4

    const decisions = await storage.listInstructionalDecisions(child.id);
    expect(decisions.length).toBeGreaterThan(0);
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

  it("is idempotent on duplicate eventId (no second sequence bump)", async () => {
    const { storage, child } = await createChildFixture();
    const envelope = {
      eventId: "adaptive-idempotent-evt-01",
      childId: child.id,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui" as const,
      eventType: "PROMPT_STARTED" as const,
      payload: { promptKind: "lesson" as const },
    };

    const first = await applyAdaptiveEvent(storage, envelope);
    const second = await applyAdaptiveEvent(storage, envelope);
    expect(second.snapshot.sequenceNumber).toBe(first.snapshot.sequenceNumber);
    expect(second.audit.event.eventId).toBe(first.audit.event.eventId);

    const audits = await storage.listAdaptiveAuditEvents(child.id, { limit: 20 });
    expect(audits.filter((a) => a.event.eventId === envelope.eventId)).toHaveLength(1);
  });

  it("allocates strictly increasing sequences for sequential events", async () => {
    const { storage, child } = await createChildFixture();
    const a = await applyAdaptiveEvent(storage, {
      eventId: "adaptive-seq-a-0001",
      childId: child.id,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "PROMPT_STARTED",
      payload: { promptKind: "lesson" },
    });
    const b = await applyAdaptiveEvent(storage, {
      eventId: "adaptive-seq-b-0001",
      childId: child.id,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "PROMPT_COMPLETED",
      payload: { correct: true, responseTimeMs: 1000 },
    });
    expect(a.snapshot.sequenceNumber).toBe(1);
    expect(b.snapshot.sequenceNumber).toBe(2);
  });

  it("recomputes uiContract when latest audit sequence does not match snapshot", async () => {
    const { storage, child } = await createChildFixture();
    const first = await applyAdaptiveEvent(storage, {
      eventId: "adaptive-mismatch-evt-01",
      childId: child.id,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "PROMPT_STARTED",
      payload: { promptKind: "lesson" },
    });
    await applyAdaptiveEvent(storage, {
      eventId: "adaptive-mismatch-evt-02",
      childId: child.id,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "SENSORY_OVERLOAD_DETECTED",
      payload: { channel: "sound", intensity: 0.95 },
    });
    // Orphaned snapshot at seq 2: keep only the stale seq-1 audit.
    (storage as unknown as { adaptiveAuditEvents: typeof first.audit[] }).adaptiveAuditEvents = [
      first.audit,
    ];

    const model = await getAdaptiveReadModel(storage, child.id);
    expect(model.audit).toBeNull();
    expect(model.snapshot.sequenceNumber).toBe(2);
    expect(model.uiContract.landscape).toBe("MINIMAL_OVERLOAD");
    expect(model.uiContract.allowedActions).toContain("communicate");
    expect(model.uiContract.visibleModes).toContain("communicate");
  });

  it("MemoryStorage rejects duplicate (childId, sequenceNumber) snapshots", async () => {
    const { storage, child } = await createChildFixture();
    const first = await applyAdaptiveEvent(storage, {
      eventId: "adaptive-uniq-snap-01",
      childId: child.id,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "PROMPT_STARTED",
      payload: { promptKind: "lesson" },
    });
    await expect(
      storage.createAdaptiveStateSnapshot({
        childId: child.id,
        schemaVersion: ADAPTIVE_STATE_SCHEMA_VERSION,
        sequenceNumber: first.snapshot.sequenceNumber,
        snapshot: first.snapshot,
      }),
    ).rejects.toThrow(/duplicate adaptive snapshot/);
  });

  it("serializes concurrent applies for the same child into distinct sequences", async () => {
    const { storage, child } = await createChildFixture();
    const [a, b] = await Promise.all([
      applyAdaptiveEvent(storage, {
        eventId: "adaptive-race-a-0001",
        childId: child.id,
        schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
        origin: "ui",
        eventType: "PROMPT_STARTED",
        payload: { promptKind: "lesson" },
      }),
      applyAdaptiveEvent(storage, {
        eventId: "adaptive-race-b-0001",
        childId: child.id,
        schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
        origin: "ui",
        eventType: "SENSORY_OVERLOAD_DETECTED",
        payload: { channel: "sound", intensity: 0.5 },
      }),
    ]);
    const seqs = [a.snapshot.sequenceNumber, b.snapshot.sequenceNumber].sort((x, y) => x - y);
    expect(seqs).toEqual([1, 2]);
    const audits = await storage.listAdaptiveAuditEvents(child.id, { limit: 10 });
    expect(audits).toHaveLength(2);
  });
});
