/** @vitest-environment node */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { DEFAULT_PLAYTIME_SETTINGS } from "@shared/learn-and-play/playtimeSettings";
import { withApp } from "./learnAndPlayTestHarness";

async function seedCaregiverChild() {
  const mem = storage as MemoryStorage;
  const caregiver = await mem.createUser({
    email: `pg-caregiver-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`,
    passwordHash: "x",
    name: "Caregiver",
    role: "caregiver",
  } as Parameters<MemoryStorage["createUser"]>[0]);
  const child = await mem.createChildProfile({
    userId: caregiver.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  return { caregiver, child };
}

async function seedTherapist(childId: number, caregiverId: number, linked: boolean) {
  const mem = storage as MemoryStorage;
  const therapist = await mem.createUser({
    email: `pg-therapist-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`,
    passwordHash: "x",
    name: "Therapist",
    role: "therapist",
  } as Parameters<MemoryStorage["createUser"]>[0]);
  if (linked) {
    await mem.createTherapistChildLink({
      therapistId: therapist.id,
      childId,
      caregiverId,
      inviteId: 1,
    });
  }
  return therapist;
}

beforeAll(() => {
  mswServer.close();
});

afterAll(() => {
  mswServer.listen({ onUnhandledRequest: "error" });
});

beforeEach(() => {
  resetStorageForTests();
});

describe("registerLearnAndPlayRoutes: therapist telemetry + per-child playtime gate", () => {
  it("therapist with a valid TherapistChildLink can read /telemetry", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const therapist = await seedTherapist(child.id, caregiver.id, true);
    await withApp({ ...therapist, role: "therapist" }, async (request) => {
      const res = await request("GET", `/api/learn-and-play/telemetry?childId=${child.id}`);
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({ childId: child.id });
    });
  });

  it("therapist without a link is still 403 on /telemetry", async () => {
    const { child } = await seedCaregiverChild();
    const therapist = await seedTherapist(child.id, 0, false);
    await withApp({ ...therapist, role: "therapist" }, async (request) => {
      const res = await request("GET", `/api/learn-and-play/telemetry?childId=${child.id}`);
      expect(res.status).toBe(403);
    });
  });

  it("per-child playtimeEnabled=false → 403 PLAYTIME_DISABLED on /stars, /projection, /trials, /telemetry, /mismatch-override", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const mem = storage as MemoryStorage;
    await mem.updateChildProfile(child.id, { playtimeEnabled: false });

    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const stars = await request("GET", `/api/learn-and-play/stars?childId=${child.id}`);
      expect(stars.status).toBe(403);
      expect(stars.json).toMatchObject({ error: { code: "PLAYTIME_DISABLED" } });

      const projection = await request("GET", `/api/learn-and-play/projection?childId=${child.id}`);
      expect(projection.status).toBe(403);
      expect(projection.json).toMatchObject({ error: { code: "PLAYTIME_DISABLED" } });

      const trials = await request("POST", "/api/learn-and-play/trials", {
        trialId: "trial-gate-1",
        childId: child.id,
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
      });
      expect(trials.status).toBe(403);
      expect(trials.json).toMatchObject({ error: { code: "PLAYTIME_DISABLED" } });

      const telemetry = await request("GET", `/api/learn-and-play/telemetry?childId=${child.id}`);
      expect(telemetry.status).toBe(403);
      expect(telemetry.json).toMatchObject({ error: { code: "PLAYTIME_DISABLED" } });

      const mismatch = await request("POST", "/api/learn-and-play/mismatch-override", {
        childId: child.id,
        planned: 2,
        independent: 1,
        reason: "Clinical override for testing gate",
      });
      expect(mismatch.status).toBe(403);
      expect(mismatch.json).toMatchObject({ error: { code: "PLAYTIME_DISABLED" } });
    });
  });

  it("a trial for a world/domain the caregiver has disabled is rejected server-side", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const mem = storage as MemoryStorage;
    await mem.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      allowedWorldIds: ["dino_dig"],
      allowedDomainIds: ["motor"],
    });

    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const disabledWorld = await request("POST", "/api/learn-and-play/trials", {
        trialId: "trial-world-disabled",
        childId: child.id,
        domainId: "motor",
        subdomainId: "mot_gross",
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
      });
      expect(disabledWorld.status).toBe(403);
      expect(disabledWorld.json).toMatchObject({ error: { code: "WORLD_DISABLED" } });

      const disabledDomain = await request("POST", "/api/learn-and-play/trials", {
        trialId: "trial-domain-disabled",
        childId: child.id,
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
        themeId: "dino_dig",
      });
      expect(disabledDomain.status).toBe(403);
      expect(disabledDomain.json).toMatchObject({ error: { code: "ACTIVITY_DISABLED" } });
    });
  });
});
