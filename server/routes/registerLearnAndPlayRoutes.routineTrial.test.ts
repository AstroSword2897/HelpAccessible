/** @vitest-environment node */
/**
 * OBS-1 §2.3: a trial produced by a routine is fabricated skill evidence ("completing a routine never creates
 * trials"). The server refuses it before recording anything, says why, and counts the attempt on
 * quarantine.prohibited_use{consumer="trials"}, which must stay 0. An ordinary trial is the control.
 */
import { randomUUID } from "node:crypto";
import { metrics } from "@opentelemetry/api";
import { MeterProvider, MetricReader } from "@opentelemetry/sdk-metrics";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { __resetLearnAndPlayMemoryForTests } from "./registerLearnAndPlayRoutes";
import { withApp } from "./learnAndPlayTestHarness";

class CollectingReader extends MetricReader {
  protected async onForceFlush(): Promise<void> {}
  protected async onShutdown(): Promise<void> {}
}

async function prohibitedUse(reader: CollectingReader): Promise<{ attributes: Record<string, unknown>; value: number }[]> {
  const { resourceMetrics } = await reader.collect();
  return resourceMetrics.scopeMetrics
    .flatMap((scope) => scope.metrics)
    .filter((metric) => metric.descriptor.name === "quarantine.prohibited_use")
    .flatMap((metric) => metric.dataPoints.map((p) => ({ attributes: p.attributes, value: Number(p.value) })));
}

async function caregiverWithChild() {
  const user = await storage.createUser({
    email: `rt-${randomUUID()}@example.com`,
    passwordHash: "h",
    name: "Caregiver",
    role: "caregiver",
  });
  const child = await storage.createChildProfile({
    userId: user.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  return { session: { id: user.id, email: user.email, name: user.name, role: "caregiver" as const }, childId: child.id };
}

function trial(childId: number, extra: Record<string, unknown> = {}) {
  return {
    trialId: randomUUID(),
    childId,
    domainId: "communication",
    subdomainId: "comm_request",
    plannedLevel: 1,
    selectedOptionId: "opt-1",
    correct: true,
    startedAtMs: 0,
    firstResponseLatencyMs: 100,
    endedAtMs: 500,
    finalHelpLevel: "INDEPENDENT",
    promptStepCount: 0,
    errorCorrectionCount: 0,
    didFade: false,
    context: "game",
    themeId: "train_station",
    ...extra,
  };
}

describe("routine trials are refused before anything is recorded (OBS-1 §2.3)", () => {
  const reader = new CollectingReader();

  beforeAll(() => {
    mswServer.close();
    metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
  });
  afterAll(() => {
    metrics.disable();
    mswServer.listen({ onUnhandledRequest: "error" });
  });
  beforeEach(() => {
    resetStorageForTests();
    __resetLearnAndPlayMemoryForTests();
  });

  it("answers 422 ROUTINE_TRIAL_REFUSED, records nothing, and counts one prohibited use", async () => {
    const { session, childId } = await caregiverWithChild();
    const routineTrial = trial(childId, { routineSessionId: "routine-session-0001" });

    await withApp(session, async (request) => {
      const refused = await request("POST", "/api/learn-and-play/trials", routineTrial);
      expect(refused.status).toBe(422);
      expect(refused.json).toMatchObject({ code: "ROUTINE_TRIAL_REFUSED" });

      // Nothing reached the world ledger.
      expect((await storage.getWorldActivityCountsByLocation(childId)).train_station ?? 0).toBe(0);
      // Nothing reached the trial store: the same trial id without the routine marker is new, not a duplicate.
      const { routineSessionId: _dropped, ...plain } = routineTrial;
      const later = await request("POST", "/api/learn-and-play/trials", plain);
      expect(later.status).toBe(201);
      expect(later.json).toMatchObject({ accepted: 1 });
    });

    expect(await prohibitedUse(reader)).toEqual([{ attributes: { consumer: "trials" }, value: 1 }]);
  });

  it("control: an ordinary trial is accepted and credited to the world", async () => {
    const { session, childId } = await caregiverWithChild();

    await withApp(session, async (request) => {
      const res = await request("POST", "/api/learn-and-play/trials", trial(childId));
      expect(res.status).toBe(201);
    });

    expect((await storage.getWorldActivityCountsByLocation(childId)).train_station).toBe(1);
  });
});
