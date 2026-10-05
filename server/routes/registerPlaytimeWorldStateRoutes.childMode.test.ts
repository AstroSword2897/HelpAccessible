/** @vitest-environment node */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { registerChildModeRoutes } from "./registerChildModeRoutes";
import { registerPlaytimeWorldStateRoutes } from "./registerPlaytimeWorldStateRoutes";
import { withRealSessionApp } from "./childModeTestHarness";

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

      const get = await request("GET", `/api/learn-and-play/world-state?childId=${sibling.id}`, undefined, cookie);
      expect(get.status).toBe(403);
      expect(get.json).toEqual(otherChildBody);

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
});
