/** @vitest-environment node */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { matchesAllowedRoute } from "../security/childModeGate";
import { registerChildModeRoutes } from "./registerChildModeRoutes";
import { registerLearnAndPlayRoutes } from "./registerLearnAndPlayRoutes";
import { registerParentalControlsRoutes } from "./registerParentalControlsRoutes";
import { registerPlaytimeSettingsRoutes } from "./registerPlaytimeSettingsRoutes";
import { withRealSessionApp } from "./childModeTestHarness";

/**
 * AU-PLAY-02 slice 1a: every caregiver settings route must be unreachable from a child-mode
 * session. Table-driven so a new caregiver control is one row, not a new test.
 */
type Row = { method: "GET" | "PUT" | "PATCH" | "POST"; path: (childId: number) => string; body?: (childId: number) => unknown };

const CAREGIVER_SETTINGS_ROUTES: Row[] = [
  { method: "GET", path: (c) => `/api/playtime/settings?childId=${c}` },
  { method: "PATCH", path: () => "/api/playtime/settings", body: (c) => ({ childId: c, soundEnabled: false }) },
  {
    method: "PUT",
    path: () => "/api/learn-and-play/theme-preference",
    body: (c) => ({ childId: c, override: "dino_dig", version: 0 }),
  },
  { method: "PATCH", path: () => "/api/parental-controls", body: () => ({ pinLockEnabled: false }) },
  { method: "PUT", path: () => "/api/parental-controls/pin", body: () => ({ pin: "1234" }) },
  { method: "POST", path: () => "/api/learn-and-play/mismatch-override", body: (c) => ({ childId: c }) },
  { method: "POST", path: () => "/api/child-mode/enter", body: (c) => ({ childId: c }) },
];

async function makeCaregiverWithChild() {
  const user = await storage.createUser({
    email: `settings-childmode-${Date.now()}-${Math.random()}@ex.com`,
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
  registerPlaytimeSettingsRoutes(app);
  registerLearnAndPlayRoutes(app);
  registerParentalControlsRoutes(app);
}

describe("caregiver settings routes are unreachable in child mode (AU-PLAY-02 1a)", () => {
  const prevEnable = process.env.ENABLE_LEARN_AND_PLAY;

  beforeAll(() => {
    mswServer.close();
    process.env.ENABLE_LEARN_AND_PLAY = "1";
  });

  afterAll(() => {
    mswServer.listen({ onUnhandledRequest: "error" });
    if (prevEnable === undefined) delete process.env.ENABLE_LEARN_AND_PLAY;
    else process.env.ENABLE_LEARN_AND_PLAY = prevEnable;
  });

  beforeEach(() => {
    resetStorageForTests();
  });

  it.each(CAREGIVER_SETTINGS_ROUTES.map((r) => [`${r.method} ${r.path(1).split("?")[0]}`, r] as const))(
    "%s is not on the child-mode allowlist",
    (_name, row) => {
      expect(matchesAllowedRoute(row.method, row.path(1).split("?")[0])).toBe(false);
    },
  );

  it.each(CAREGIVER_SETTINGS_ROUTES.map((r) => [`${r.method} ${r.path(1).split("?")[0]}`, r] as const))(
    "%s returns 403 CHILD_MODE_LOCKED for a child-mode session",
    async (_name, row) => {
      const { user, child } = await makeCaregiverWithChild();
      await withRealSessionApp(register, async ({ request, loginAs }) => {
        const cookie = await loginAs(user);
        const entered = await request("POST", "/api/child-mode/enter", { childId: child.id }, cookie);
        expect(entered.status).toBe(200);

        const res = await request(row.method, row.path(child.id), row.body?.(child.id), cookie);
        expect(res.status).toBe(403);
        expect(res.json).toEqual({ error: { code: "CHILD_MODE_LOCKED", message: expect.any(String) } });
      });
    },
  );

  it("control: the same caregiver can change playtime settings when child mode is off", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      const res = await request("PATCH", "/api/playtime/settings", { childId: child.id, soundEnabled: false }, cookie);
      expect(res.status).toBe(200);
    });
  });
});
