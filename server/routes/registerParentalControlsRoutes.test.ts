/** @vitest-environment node */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { withApp } from "./parentalControlsTestHarness";

async function makeCaregiverWithChild() {
  const user = await storage.createUser({
    email: `pc-${Date.now()}-${Math.random()}@ex.com`,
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

function sessionFor(user: { id: number; email: string; name: string }) {
  return { id: user.id, email: user.email, name: user.name, role: "caregiver" as const };
}

describe("parental controls routes", () => {
  beforeAll(() => {
    mswServer.close();
  });

  afterAll(() => {
    mswServer.listen({ onUnhandledRequest: "error" });
  });

  beforeEach(() => {
    resetStorageForTests();
  });

  it("unauthenticated → 401", async () => {
    await withApp(null, async (request) => {
      const res = await request("GET", "/api/parental-controls");
      expect(res.status).toBe(401);
    });
  });

  it("no PIN set by default; set PIN; enabling lock without a PIN is rejected", async () => {
    const { user } = await makeCaregiverWithChild();
    await withApp(sessionFor(user), async (request) => {
      const initial = await request("GET", "/api/parental-controls");
      expect(initial.json).toEqual({ pinIsSet: false, pinLockEnabled: false });

      const rejected = await request("PATCH", "/api/parental-controls", { pinLockEnabled: true });
      expect(rejected.status).toBe(400);

      const setPin = await request("PUT", "/api/parental-controls/pin", { pin: "1234" });
      expect(setPin.status).toBe(200);
      expect(setPin.json).toEqual({ pinIsSet: true, pinLockEnabled: false });

      const enabled = await request("PATCH", "/api/parental-controls", { pinLockEnabled: true });
      expect(enabled.status).toBe(200);
      expect(enabled.json).toEqual({ pinIsSet: true, pinLockEnabled: true });
    });
  });

  it("verify: correct PIN succeeds; wrong PIN decrements remaining attempts then locks out", async () => {
    const { user } = await makeCaregiverWithChild();
    await withApp(sessionFor(user), async (request) => {
      await request("PUT", "/api/parental-controls/pin", { pin: "4242" });

      const ok = await request("POST", "/api/parental-controls/pin/verify", { pin: "4242" });
      expect(ok.status).toBe(200);
      expect(ok.json).toEqual({ ok: true });

      let last;
      for (let i = 0; i < 4; i++) {
        last = await request("POST", "/api/parental-controls/pin/verify", { pin: "0000" });
        expect(last.status).toBe(401);
      }
      expect(last!.json.remainingAttempts).toBe(1);

      const lockedOut = await request("POST", "/api/parental-controls/pin/verify", { pin: "0000" });
      expect(lockedOut.status).toBe(423);
      expect(lockedOut.json.lockedUntil).toBeTruthy();

      // Even the correct PIN is rejected while locked out.
      const stillLocked = await request("POST", "/api/parental-controls/pin/verify", { pin: "4242" });
      expect(stillLocked.status).toBe(423);
    });
  });

  it("usage: wrong-owner 403, tick increments, daily limit locks, grant extra unlocks", async () => {
    const { user, child } = await makeCaregiverWithChild();
    const other = await storage.createUser({
      email: `pc-other-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "Other",
      role: "caregiver",
    });

    await withApp(sessionFor(other), async (request) => {
      const res = await request("POST", "/api/parental-controls/usage", { childId: child.id, deltaMinutes: 1 });
      expect(res.status).toBe(403);
    });

    await withApp(sessionFor(user), async (request) => {
      await request("PUT", "/api/parental-controls/pin", { pin: "9999" });
      await storage.updateChildProfile(child.id, {
        screenTimeSettings: { enabled: true, dailyLimitMinutes: 2, windowStart: null, windowEnd: null },
      });

      const tick1 = await request("POST", "/api/parental-controls/usage", { childId: child.id, deltaMinutes: 1 });
      expect(tick1.json).toEqual({ locked: false, reason: null, remainingMinutesToday: 1 });

      const tick2 = await request("POST", "/api/parental-controls/usage", { childId: child.id, deltaMinutes: 1 });
      expect(tick2.json).toEqual({ locked: true, reason: "daily_limit", remainingMinutesToday: 0 });

      const status = await request("GET", `/api/parental-controls/usage/status?childId=${child.id}`);
      expect(status.json).toEqual({ locked: true, reason: "daily_limit", remainingMinutesToday: 0 });

      const badGrant = await request("POST", "/api/parental-controls/usage/grant", {
        childId: child.id,
        pin: "0000",
      });
      expect(badGrant.status).toBe(401);

      const grant = await request("POST", "/api/parental-controls/usage/grant", {
        childId: child.id,
        pin: "9999",
      });
      expect(grant.status).toBe(200);
      expect(grant.json).toEqual({ locked: false, reason: null, remainingMinutesToday: 15 });
    });
  });

  it("curfew: outside the allowed window locks regardless of usage", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withApp(sessionFor(user), async (request) => {
      // A window that excludes the current instant (1 minute, ending 1 minute ago) — any
      // "now" that isn't within that tiny slice will be locked; retry is not needed because
      // the check is comparing against server wall-clock time consistently within the request.
      const now = new Date();
      const soon = new Date(now.getTime() + 2 * 60_000);
      const pad = (n: number) => String(n).padStart(2, "0");
      const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

      await storage.updateChildProfile(child.id, {
        screenTimeSettings: {
          enabled: true,
          dailyLimitMinutes: null,
          windowStart: hhmm(soon),
          windowEnd: hhmm(soon),
        },
      });
      // windowStart === windowEnd is treated as "no restriction" by design (degenerate window);
      // use a window that starts now+2min and ends now+3min so "now" is definitely outside it.
      const later = new Date(now.getTime() + 3 * 60_000);
      await storage.updateChildProfile(child.id, {
        screenTimeSettings: {
          enabled: true,
          dailyLimitMinutes: null,
          windowStart: hhmm(soon),
          windowEnd: hhmm(later),
        },
      });

      const status = await request("GET", `/api/parental-controls/usage/status?childId=${child.id}`);
      expect(status.json).toEqual({ locked: true, reason: "outside_window", remainingMinutesToday: null });
    });
  });
});
