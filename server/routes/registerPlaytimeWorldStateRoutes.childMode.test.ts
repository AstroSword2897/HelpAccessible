/** @vitest-environment node */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { DEFAULT_PLAYTIME_SETTINGS } from "@shared/learn-and-play/playtimeSettings";
import { registerChildModeRoutes } from "./registerChildModeRoutes";
import { registerPlaytimeWorldStateRoutes } from "./registerPlaytimeWorldStateRoutes";
import { withRealSessionApp } from "./childModeTestHarness";
import { withPlaytimeOn } from "../../test/support/playtimeOn";

// PLAY-OFF-1: these tests exercise Playtime itself, so they turn it on.
withPlaytimeOn();

async function makeCaregiverWithChild() {
  const user = await storage.createUser({
    email: `world-childmode-${Date.now()}-${Math.random()}@ex.com`,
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

function register(app: Parameters<Parameters<typeof withRealSessionApp>[0]>[0]) {
  registerChildModeRoutes(app);
  registerPlaytimeWorldStateRoutes(app);
  // Stand-in for any caregiver-only route not on the childModeGate allowlist.
  app.patch("/api/caregiver-only-stub", (_req, res) => res.json({ ok: true }));
}

describe("registerPlaytimeWorldStateRoutes: child-mode allowlist", () => {
  beforeAll(() => {
    mswServer.close();
  });

  afterAll(() => {
    mswServer.listen({ onUnhandledRequest: "error" });
  });

  beforeEach(() => {
    resetStorageForTests();
  });

  it("a child-mode session can reach GET /world-state and POST /world-state/visit, but not a decoy caregiver-only route", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      await request("POST", "/api/child-mode/enter", { childId: child.id }, cookie);

      const get = await request("GET", `/api/learn-and-play/world-state?childId=${child.id}`, undefined, cookie);
      expect(get.status).toBe(200);

      const visit = await request(
        "POST",
        "/api/learn-and-play/world-state/visit",
        { childId: child.id, locationId: "train_station" },
        cookie,
      );
      expect(visit.status).toBe(200);

      const decoy = await request("PATCH", "/api/caregiver-only-stub", { childId: child.id }, cookie);
      expect(decoy.status).toBe(403);
      expect(decoy.json).toEqual({ error: { code: "CHILD_MODE_LOCKED", message: expect.any(String) } });
    });
  });

  it("a child-mode session cannot read or move a sibling's world (same caregiver)", async () => {
    const { user, child } = await makeCaregiverWithChild();
    const sibling = await storage.createChildProfile({
      userId: user.id,
      name: "Sibling",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
    const otherChildBody = {
      error: { code: "CHILD_MODE_LOCKED", message: "This device is locked to a different child." },
    };
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      await request("POST", "/api/child-mode/enter", { childId: child.id }, cookie);

      // AUTHZ-1 F-6: a read naming the sibling is pinned to the locked child; nothing of the sibling's comes back.
      const get = await request("GET", `/api/learn-and-play/world-state?childId=${sibling.id}`, undefined, cookie);
      expect(get.status).toBe(200);
      expect(JSON.stringify(get.json)).not.toContain(`"childId":${sibling.id}`);

      const visit = await request(
        "POST",
        "/api/learn-and-play/world-state/visit",
        { childId: sibling.id, locationId: "train_station" },
        cookie,
      );
      expect(visit.status).toBe(403);
      expect(visit.json).toEqual(otherChildBody);
    });
    expect(await storage.getPlaytimeWorldVisit(sibling.id)).toBeFalsy();
  });

  it("a child-mode session can earn a collectible and pick a cosmetic preset (AU-PLAY-05)", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await storage.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      customizationEnabled: true,
    });

    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      await request("POST", "/api/child-mode/enter", { childId: child.id }, cookie);

      const progress = await request(
        "POST",
        "/api/learn-and-play/world-state/progress",
        { childId: child.id, itemId: "train_station.passenger_car" },
        cookie,
      );
      expect(progress.status).toBe(200);
      expect(progress.json.earnedItemIds).toEqual(["train_station.passenger_car"]);

      const customization = await request(
        "POST",
        "/api/learn-and-play/world-state/customization",
        { childId: child.id, optionId: "train_station.banner", valueId: "teal" },
        cookie,
      );
      expect(customization.status).toBe(200);
    });
  });

  it("a child-mode session cannot earn or customize for a SIBLING (AU-PLAY-05)", async () => {
    // assertChildAccess cannot catch this: in child mode the session still carries the
    // caregiver's identity, and the caregiver owns both children.
    const { user, child } = await makeCaregiverWithChild();
    const sibling = await storage.createChildProfile({
      userId: user.id,
      name: "Sibling",
      avatar: "b.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
    await storage.upsertPlaytimeSettings(sibling.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      customizationEnabled: true,
    });

    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      // Tablet is pinned to `child`, but asks for `sibling`.
      await request("POST", "/api/child-mode/enter", { childId: child.id }, cookie);

      const progress = await request(
        "POST",
        "/api/learn-and-play/world-state/progress",
        { childId: sibling.id, itemId: "train_station.passenger_car" },
        cookie,
      );
      expect(progress.status).toBe(403);

      const customization = await request(
        "POST",
        "/api/learn-and-play/world-state/customization",
        { childId: sibling.id, optionId: "train_station.banner", valueId: "teal" },
        cookie,
      );
      expect(customization.status).toBe(403);
    });

    // Nothing was written to the sibling.
    expect(await storage.getEarnedWorldItemIds(sibling.id)).toEqual([]);
    expect(await storage.getPlaytimeWorldCustomization(sibling.id)).toBeNull();
  });

  it("a child-mode session can NOT reset the world — that stays caregiver-only", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await storage.recordWorldProgressIfNew(child.id, "train_station.passenger_car");
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      await request("POST", "/api/child-mode/enter", { childId: child.id }, cookie);

      const reset = await request(
        "POST",
        "/api/playtime/world-state/reset",
        { childId: child.id },
        cookie,
      );
      expect(reset.status).toBe(403);
      expect(reset.json).toEqual({ error: { code: "CHILD_MODE_LOCKED", message: expect.any(String) } });
    });

    // The gate blocked it before any deletion happened.
    expect(await storage.getEarnedWorldItemIds(child.id)).toEqual(["train_station.passenger_car"]);
    expect(await storage.countPlaytimeWorldResetAudit(child.id)).toBe(0);
  });
});
