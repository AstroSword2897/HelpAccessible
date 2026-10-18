/** @vitest-environment node */
/**
 * AUTHZ-1 §3.2 (F-1): a locked tablet (child mode) must be able to raise the safety signal for its pinned child,
 * never for a sibling, and must never acknowledge, resolve or mark crisis events viewed. Real session + the real
 * child-mode gate.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { registerChildModeRoutes } from "./registerChildModeRoutes";
import { registerPhase4Routes } from "../registerPhase4Routes";
import { withRealSessionApp } from "./childModeTestHarness";

const SAFETY_TILE = { boardId: "mental-health", tileId: "not-safe" };

async function caregiverWithTwoChildren() {
  const user = await storage.createUser({
    email: `cs-${Date.now()}-${Math.random()}@ex.com`,
    passwordHash: "h",
    name: "Caregiver",
    role: "caregiver",
  });
  const child = (name: string) =>
    storage.createChildProfile({
      userId: user.id,
      name,
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
  return { user, pinned: await child("Pinned"), sibling: await child("Sibling") };
}

function register(app: Parameters<Parameters<typeof withRealSessionApp>[0]>[0]) {
  registerChildModeRoutes(app);
  registerPhase4Routes(app, storage);
}

describe("crisis safety signal from a locked tablet (AUTHZ-1 F-1)", () => {
  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => resetStorageForTests());

  it("raises the safety signal for the pinned child", async () => {
    const { user, pinned } = await caregiverWithTwoChildren();
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      expect((await request("POST", "/api/child-mode/enter", { childId: pinned.id }, cookie)).status).toBe(200);

      const res = await request("POST", "/api/crisis/child-signal", { childId: pinned.id, ...SAFETY_TILE }, cookie);

      expect(res.status, JSON.stringify(res.json)).toBe(201);
      expect(await storage.getOpenCrisisEvent(pinned.id, "child_safety_signal")).toBeTruthy();
    });
  });

  it("a sibling's id is pinned to the locked child: the alert is for the child holding the tablet, none for the sibling", async () => {
    const { user, pinned, sibling } = await caregiverWithTwoChildren();
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      await request("POST", "/api/child-mode/enter", { childId: pinned.id }, cookie);

      const res = await request("POST", "/api/crisis/child-signal", { childId: sibling.id, ...SAFETY_TILE }, cookie);

      expect(res.status).toBe(201);
      expect(await storage.getOpenCrisisEvent(pinned.id, "child_safety_signal")).toBeTruthy();
      expect(await storage.getOpenCrisisEvent(sibling.id, "child_safety_signal")).toBeFalsy();
    });
  });

  it("never lets the tablet acknowledge, resolve or mark a crisis event viewed", async () => {
    const { user, pinned } = await caregiverWithTwoChildren();
    const event = await storage.insertCrisisEvent({
      childId: pinned.id,
      triggerType: "child_safety_signal",
      severity: "critical",
      triggerPayload: {},
    } as Parameters<typeof storage.insertCrisisEvent>[0]);
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      await request("POST", "/api/child-mode/enter", { childId: pinned.id }, cookie);

      for (const action of ["acknowledge", "resolve", "escalate", "viewed"]) {
        const res = await request("POST", `/api/crisis/events/${event.id}/${action}`, {}, cookie);
        expect(res.status, action).toBe(403);
        expect(JSON.stringify(res.json), action).toContain("CHILD_MODE_LOCKED");
      }
      expect((await storage.getCrisisEvent(event.id))?.status).toBe(event.status);
    });
  });

  it("control: outside child mode the caregiver can still raise and acknowledge", async () => {
    const { user, pinned } = await caregiverWithTwoChildren();
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      const raised = await request("POST", "/api/crisis/child-signal", { childId: pinned.id, ...SAFETY_TILE }, cookie);
      expect(raised.status).toBe(201);
      const ack = await request("POST", `/api/crisis/events/${raised.json.eventId}/acknowledge`, {}, cookie);
      expect(ack.status).toBe(200);
    });
  });
});
