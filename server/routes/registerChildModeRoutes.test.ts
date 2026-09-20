/** @vitest-environment node */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { registerChildModeRoutes } from "./registerChildModeRoutes";
import { withRealSessionApp } from "./childModeTestHarness";
import { hashPassword } from "../security/password";

async function makeCaregiverWithChild() {
  const user = await storage.createUser({
    email: `cm-route-${Date.now()}-${Math.random()}@ex.com`,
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
  // Stand-in for any caregiver-only route not on the childModeGate allowlist — proves the
  // gate blocks by default rather than needing an opt-in check on every future route.
  app.patch("/api/caregiver-only-stub", (_req, res) => res.json({ ok: true }));
}

describe("registerChildModeRoutes", () => {
  beforeAll(() => {
    mswServer.close();
  });

  afterAll(() => {
    mswServer.listen({ onUnhandledRequest: "error" });
  });

  beforeEach(() => {
    resetStorageForTests();
  });

  it("unauthenticated -> 401 on enter/exit/status", async () => {
    await withRealSessionApp(register, async ({ request }) => {
      expect((await request("POST", "/api/child-mode/enter", { childId: 1 })).status).toBe(401);
      expect((await request("POST", "/api/child-mode/exit")).status).toBe(401);
      expect((await request("GET", "/api/child-mode/status")).status).toBe(401);
    });
  });

  it("status is inactive before entering child mode", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      const status = await request("GET", "/api/child-mode/status", undefined, cookie);
      expect(status.json).toEqual({ active: false, childId: null });
      void child;
    });
  });

  it("wrong-owner caregiver cannot enter child mode for a child they don't own", async () => {
    const { child } = await makeCaregiverWithChild();
    const other = await storage.createUser({
      email: `cm-other-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "Other",
      role: "caregiver",
    });
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(other);
      const res = await request("POST", "/api/child-mode/enter", { childId: child.id }, cookie);
      expect(res.status).toBe(403);
    });
  });

  it("enter activates the lock, and the gate then blocks a caregiver-only route", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);

      const enter = await request("POST", "/api/child-mode/enter", { childId: child.id }, cookie);
      expect(enter.status).toBe(200);
      expect(enter.json).toEqual({ active: true, childId: child.id });

      const status = await request("GET", "/api/child-mode/status", undefined, cookie);
      expect(status.json).toEqual({ active: true, childId: child.id });

      // A caregiver-only route (not on the child-mode allowlist) is now blocked, even though
      // this is otherwise a fully authenticated, owning-caregiver request.
      const settings = await request(
        "PATCH",
        "/api/caregiver-only-stub",
        { childId: child.id },
        cookie,
      );
      expect(settings.status).toBe(403);
      expect(settings.json).toEqual({
        error: { code: "CHILD_MODE_LOCKED", message: expect.any(String) },
      });
    });
  });

  it("entering twice without exiting is rejected — the gate blocks /enter once active", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      await request("POST", "/api/child-mode/enter", { childId: child.id }, cookie);
      const again = await request("POST", "/api/child-mode/enter", { childId: child.id }, cookie);
      expect(again.status).toBe(403);
      expect(again.json).toEqual({ error: { code: "CHILD_MODE_LOCKED", message: expect.any(String) } });
    });
  });

  it("exit clears the lock and caregiver-only routes work again", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      await request("POST", "/api/child-mode/enter", { childId: child.id }, cookie);

      const exit = await request("POST", "/api/child-mode/exit", undefined, cookie);
      expect(exit.status).toBe(200);
      expect(exit.json).toEqual({ active: false, childId: null });

      const settings = await request(
        "PATCH",
        "/api/caregiver-only-stub",
        { childId: child.id },
        cookie,
      );
      expect(settings.status).toBe(200);
    });
  });

  it("requires and verifies the caregiver PIN before exiting when the lock is enabled", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await storage.setParentalPin(user.id, await hashPassword("2468"));
    await storage.setParentalPinLockEnabled(user.id, true);

    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      await request("POST", "/api/child-mode/enter", { childId: child.id }, cookie);

      expect((await request("POST", "/api/child-mode/exit", {}, cookie)).status).toBe(400);
      const wrongPin = await request("POST", "/api/child-mode/exit", { pin: "0000" }, cookie);
      expect(wrongPin.status).toBe(401);
      expect(wrongPin.json).toEqual({ ok: false, remainingAttempts: 4 });

      const stillLocked = await request("PATCH", "/api/caregiver-only-stub", {}, cookie);
      expect(stillLocked.status).toBe(403);

      const exit = await request("POST", "/api/child-mode/exit", { pin: "2468" }, cookie);
      expect(exit.status).toBe(200);
      expect(exit.json).toEqual({ active: false, childId: null });
    });
  });
});
