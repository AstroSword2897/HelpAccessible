/** @vitest-environment node */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { withApp } from "./playtimeSettingsTestHarness";
import { withPlaytimeOn } from "../../test/support/playtimeOn";

// PLAY-OFF-1: these tests exercise Playtime itself, so they turn it on.
withPlaytimeOn();

async function makeCaregiverWithChild() {
  const user = await storage.createUser({
    email: `pts-settings-route-${Date.now()}-${Math.random()}@ex.com`,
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
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  });
  return { user, child };
}

function sessionFor(user: { id: number; email: string; name: string }, role: "caregiver" | "therapist" = "caregiver") {
  return { id: user.id, email: user.email, name: user.name, role };
}

describe("playtime settings routes", () => {
  beforeAll(() => {
    mswServer.close();
  });

  afterAll(() => {
    mswServer.listen({ onUnhandledRequest: "error" });
  });

  beforeEach(() => {
    resetStorageForTests();
  });

  it("unauthenticated -> 401 on GET and PATCH", async () => {
    await withApp(null, async (request) => {
      expect((await request("GET", "/api/playtime/settings?childId=1")).status).toBe(401);
      expect((await request("PATCH", "/api/playtime/settings", { childId: 1 })).status).toBe(401);
    });
  });

  it("wrong-owner caregiver -> 403 on GET and PATCH", async () => {
    const { child } = await makeCaregiverWithChild();
    const other = await storage.createUser({
      email: `pts-settings-other-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "Other",
      role: "caregiver",
    });
    await withApp(sessionFor(other), async (request) => {
      expect((await request("GET", `/api/playtime/settings?childId=${child.id}`)).status).toBe(403);
      expect(
        (await request("PATCH", "/api/playtime/settings", { childId: child.id, soundEnabled: false }))
          .status,
      ).toBe(403);
    });
  });

  it("GET with no prior row returns defaults (null = all worlds/domains, AAC always present)", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withApp(sessionFor(user), async (request) => {
      const res = await request("GET", `/api/playtime/settings?childId=${child.id}`);
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({
        childId: child.id,
        playtimeEnabled: true,
        // Allowed-list contract (AU-PLAY-02 1b): null = all allowed.
        allowedWorldIds: null,
        allowedDomainIds: null,
        sessionDurationMinutes: null,
        sensoryIntensity: "standard",
      });
      expect(res.json.allowedCommunicationModalities as string[]).toContain("aac_symbol");
    });
  });

  it("PATCH persists a partial update, reflected on a subsequent GET", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withApp(sessionFor(user), async (request) => {
      const patch = await request("PATCH", "/api/playtime/settings", {
        childId: child.id,
        allowedWorldIds: ["train_station"],
        sessionDurationMinutes: 20,
        reducedMotion: true,
      });
      expect(patch.status).toBe(200);
      expect(patch.json).toMatchObject({
        allowedWorldIds: ["train_station"],
        sessionDurationMinutes: 20,
        reducedMotion: true,
        // untouched fields keep their defaults (null = all allowed)
        allowedDomainIds: null,
      });

      const get = await request("GET", `/api/playtime/settings?childId=${child.id}`);
      expect(get.json).toMatchObject({
        allowedWorldIds: ["train_station"],
        sessionDurationMinutes: 20,
        reducedMotion: true,
      });
    });
  });

  it("PATCH's playtimeEnabled writes through to the child profile flag from AU-PLAY-01", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withApp(sessionFor(user), async (request) => {
      const patch = await request("PATCH", "/api/playtime/settings", {
        childId: child.id,
        playtimeEnabled: false,
      });
      expect(patch.status).toBe(200);
      expect(patch.json.playtimeEnabled).toBe(false);

      const profile = await storage.getChildProfile(child.id);
      expect(profile?.playtimeEnabled).toBe(false);
    });
  });

  it("PATCH rejects removing aac_symbol from allowedCommunicationModalities", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withApp(sessionFor(user), async (request) => {
      const res = await request("PATCH", "/api/playtime/settings", {
        childId: child.id,
        allowedCommunicationModalities: ["spoken", "typed"],
      });
      expect(res.status).toBe(400);
    });
  });

  it("PATCH rejects an unknown customization option id and stores nothing", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withApp(sessionFor(user), async (request) => {
      const res = await request("PATCH", "/api/playtime/settings", {
        childId: child.id,
        customizationEnabled: true,
        allowedCustomizationIds: ["dino_dig.pennant", "not.a.real.option"],
      });
      expect(res.status).toBe(400);
    });
    expect(await storage.getPlaytimeSettings(child.id)).toBeNull();
  });

  it("PATCH accepts known customization option ids and returns them", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withApp(sessionFor(user), async (request) => {
      const res = await request("PATCH", "/api/playtime/settings", {
        childId: child.id,
        customizationEnabled: true,
        allowedCustomizationIds: ["dino_dig.pennant"],
      });
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({ customizationEnabled: true, allowedCustomizationIds: ["dino_dig.pennant"] });
    });
  });

  it("a linked therapist can GET but not PATCH (read-only)", async () => {
    const { user, child } = await makeCaregiverWithChild();
    const therapist = await storage.createUser({
      email: `pts-settings-therapist-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "Therapist",
      role: "therapist",
    });
    await storage.createTherapistChildLink({
      therapistId: therapist.id,
      childId: child.id,
      caregiverId: user.id,
      inviteId: 1,
    });
    await withApp(sessionFor(therapist, "therapist"), async (request) => {
      const get = await request("GET", `/api/playtime/settings?childId=${child.id}`);
      expect(get.status).toBe(200);
      const patch = await request("PATCH", "/api/playtime/settings", {
        childId: child.id,
        soundEnabled: false,
      });
      expect(patch.status).toBe(403);
    });
  });
});

describe("playtime settings with Learn & Play off (3.10, AUDIT-029)", () => {
  const DISABLED = { error: { code: "FEATURE_DISABLED", message: "Playtime is not enabled" } };

  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => resetStorageForTests());
  afterEach(() => vi.unstubAllEnvs());

  it("every settings route answers 404 FEATURE_DISABLED, even for the child's own caregiver", async () => {
    vi.stubEnv("ENABLE_LEARN_AND_PLAY", "0");
    const { user, child } = await makeCaregiverWithChild();
    await withApp(sessionFor(user), async (request) => {
      for (const [method, path, body] of [
        ["GET", `/api/playtime/settings?childId=${child.id}`, undefined],
        ["GET", `/api/playtime/settings/child-view?childId=${child.id}`, undefined],
        ["PATCH", "/api/playtime/settings", { childId: child.id, sensoryIntensity: "low" }],
      ] as const) {
        const res = await request(method, path, body);
        expect(res.status, `${method} ${path}`).toBe(404);
        expect(res.json, `${method} ${path}`).toEqual(DISABLED);
      }
    });
  });

  it("control: with Learn & Play on, the same caregiver reads the settings", async () => {
    vi.stubEnv("ENABLE_LEARN_AND_PLAY", "1");
    const { user, child } = await makeCaregiverWithChild();
    await withApp(sessionFor(user), async (request) => {
      const res = await request("GET", `/api/playtime/settings?childId=${child.id}`);
      expect(res.status).toBe(200);
      expect(res.json).not.toEqual(DISABLED);
    });
  });
});
