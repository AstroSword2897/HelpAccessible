/** @vitest-environment node */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { registerChildModeRoutes } from "./registerChildModeRoutes";
import { registerPlaytimeSessionRoutes } from "./registerPlaytimeSessionRoutes";
import { withRealSessionApp } from "./childModeTestHarness";
import { withPlaytimeOn } from "../../test/support/playtimeOn";

// PLAY-OFF-1: these tests exercise Playtime itself, so they turn it on.
withPlaytimeOn();

const OTHER_CHILD_BODY = {
  error: { code: "CHILD_MODE_LOCKED", message: "This device is locked to a different child." },
};

async function makeCaregiverWithTwoChildren() {
  const user = await storage.createUser({
    email: `pts-childmode-${Date.now()}-${Math.random()}@ex.com`,
    passwordHash: "h",
    name: "Caregiver",
    role: "caregiver",
  });
  const makeChild = (name: string) =>
    storage.createChildProfile({
      userId: user.id,
      name,
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
  return { user, pinned: await makeChild("Pinned"), sibling: await makeChild("Sibling") };
}

function register(app: Parameters<Parameters<typeof withRealSessionApp>[0]>[0]) {
  registerChildModeRoutes(app);
  registerPlaytimeSessionRoutes(app);
}

describe("registerPlaytimeSessionRoutes: child mode is bound to the pinned child", () => {
  beforeAll(() => {
    mswServer.close();
  });

  afterAll(() => {
    mswServer.listen({ onUnhandledRequest: "error" });
  });

  beforeEach(() => {
    resetStorageForTests();
  });

  it("a child-mode tablet cannot start, end or read a sibling's session (same caregiver)", async () => {
    const { user, pinned, sibling } = await makeCaregiverWithTwoChildren();
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      const enter = await request("POST", "/api/child-mode/enter", { childId: pinned.id }, cookie);
      expect(enter.status).toBe(200);

      for (const path of ["start", "activate", "heartbeat"]) {
        const res = await request("POST", `/api/playtime/session/${path}`, { childId: sibling.id }, cookie);
        expect(res.status).toBe(403);
        expect(res.json).toEqual(OTHER_CHILD_BODY);
      }
      const end = await request(
        "POST",
        "/api/playtime/session/end",
        { childId: sibling.id, reason: "abandonment" },
        cookie,
      );
      expect(end.status).toBe(403);
      // AUTHZ-1 F-6: a read naming the sibling is pinned to the locked child; the sibling's session is not read.
      const status = await request("GET", `/api/playtime/session/status?childId=${sibling.id}`, undefined, cookie);
      expect(status.status).toBe(200);
      expect(JSON.stringify(status.json)).not.toContain(`"childId":${sibling.id}`);

      // The pinned child's own session still works.
      const own = await request("POST", "/api/playtime/session/start", { childId: pinned.id }, cookie);
      expect(own.status).toBe(200);
      expect(own.json.state).toBe("STARTING");
    });
    expect(await storage.getPlaytimeSession(sibling.id)).toBeNull();
  });

  it("outside child mode the caregiver can still manage either child's session", async () => {
    const { user, pinned, sibling } = await makeCaregiverWithTwoChildren();
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      for (const child of [pinned, sibling]) {
        const res = await request("POST", "/api/playtime/session/start", { childId: child.id }, cookie);
        expect(res.status).toBe(200);
      }
    });
  });
});
