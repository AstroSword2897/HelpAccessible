/** @vitest-environment node */
/**
 * VERIFY-1 audit: a tablet in child mode is locked to one child. Every allowlisted route that
 * takes a childId must refuse a sibling's id (same caregiver) instead of serving or changing the
 * sibling's data (.claude/review-rules.md: "child-mode routes must use the child pinned to the
 * session, never a client-supplied id").
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { withRealSessionApp } from "../routes/childModeTestHarness";
import { registerChildModeRoutes } from "../routes/registerChildModeRoutes";
import { registerChildProfileRoutes } from "../routes/registerChildProfileRoutes";
import { registerParentalControlsRoutes } from "../routes/registerParentalControlsRoutes";
import { registerVoiceRoutes } from "../routes/registerVoiceRoutes";
import { registerAdaptiveRoutes } from "../routes/registerAdaptiveRoutes";
import { registerSessionTabletRoutes } from "../routes/registerSessionTabletRoutes";
import { registerBehaviorRoutes } from "../routes/registerBehaviorRoutes";
import { registerPlaytimeSessionRoutes } from "../routes/registerPlaytimeSessionRoutes";
import { registerPlaytimeSettingsRoutes } from "../routes/registerPlaytimeSettingsRoutes";
import { registerLearnAndPlayRoutes } from "../routes/registerLearnAndPlayRoutes";
import { registerPlaytimeWorldStateRoutes } from "../routes/registerPlaytimeWorldStateRoutes";
import { registerPlayCommRoutes } from "../routes/registerPlayCommRoutes";
import { registerAacProxyRoutes } from "../routes/registerAacProxyRoutes";
import { storeVoiceSample } from "../voiceSamples";

type Probe = { method: string; path: (sib: number) => string; body?: (sib: number) => unknown };

/** Every child-mode-allowlisted route that accepts a childId, called with the sibling's id. */
const PROBES: Probe[] = [
  { method: "GET", path: (s) => `/api/communication/voice-sample?childId=${s}` },
  { method: "GET", path: (s) => `/api/child-profile?childId=${s}` },
  { method: "PUT", path: () => `/api/child-profile`, body: (s) => ({ childId: s, avatar: "b.png" }) },
  { method: "GET", path: (s) => `/api/prompts?childId=${s}` },
  { method: "POST", path: () => `/api/session-logs`, body: (s) => ({ childId: s, eventType: "communication", details: "x" }) },
  { method: "POST", path: () => `/api/tablet/events`, body: (s) => ({ childId: s, events: [{ clientEventId: "e1", eventType: "communication_tap", occurredAt: new Date().toISOString(), payload: { boardId: "b", tileId: "t", text: "x", kind: "phrase" } }] }) },
  { method: "POST", path: () => `/api/behavior-events`, body: (s) => ({ childId: s, antecedent: "a", behavior: "b", consequence: "c", severity: "low" }) },
  { method: "GET", path: (s) => `/api/adaptive/state?childId=${s}` },
  { method: "GET", path: (s) => `/api/adaptive/history?childId=${s}` },
  { method: "POST", path: () => `/api/adaptive/event`, body: (s) => ({ childId: s, eventType: "BREAK_REQUESTED", payload: {} }) },
  { method: "POST", path: () => `/api/voice/prepare-speakable`, body: (s) => ({ childId: s, text: "hello" }) },
  { method: "POST", path: () => `/api/voice/speak`, body: (s) => ({ childId: s, text: "hello" }) },
  { method: "GET", path: (s) => `/api/parental-controls/usage/status?childId=${s}` },
  { method: "POST", path: () => `/api/parental-controls/usage`, body: (s) => ({ childId: s, deltaMinutes: 1 }) },
  { method: "POST", path: () => `/api/parental-controls/usage/grant`, body: (s) => ({ childId: s, pin: "2468" }) },
  { method: "GET", path: (s) => `/api/playtime/session/status?childId=${s}` },
  { method: "POST", path: () => `/api/playtime/session/start`, body: (s) => ({ childId: s }) },
  { method: "GET", path: (s) => `/api/playtime/settings/child-view?childId=${s}` },
  { method: "GET", path: (s) => `/api/learn-and-play/stars?childId=${s}` },
  { method: "GET", path: (s) => `/api/learn-and-play/projection?childId=${s}` },
  { method: "GET", path: (s) => `/api/learn-and-play/theme-resolution?childId=${s}` },
  { method: "GET", path: (s) => `/api/learn-and-play/world-state?childId=${s}` },
  { method: "GET", path: (s) => `/api/play-comm/support-plans/${s}` },
  { method: "GET", path: (s) => `/api/play-comm/events/functional-support?childId=${s}` },
  { method: "GET", path: (s) => `/api/aac/v1/tablet-events?childId=${s}` },
];

const kid = (userId: number, name: string) =>
  storage.createChildProfile({
    userId,
    name,
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  });

function register(app: Parameters<Parameters<typeof withRealSessionApp>[0]>[0]) {
  registerChildModeRoutes(app);
  registerChildProfileRoutes(app);
  registerParentalControlsRoutes(app);
  registerVoiceRoutes(app);
  registerAdaptiveRoutes(app);
  registerAacProxyRoutes(app);
  registerSessionTabletRoutes(app);
  registerBehaviorRoutes(app);
  registerPlaytimeSessionRoutes(app);
  registerPlaytimeSettingsRoutes(app);
  registerLearnAndPlayRoutes(app);
  registerPlaytimeWorldStateRoutes(app);
  registerPlayCommRoutes(app);
}

describe("child mode: sibling isolation across allowlisted routes (VERIFY-1)", () => {
  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => resetStorageForTests());

  const OTHER_CHILD = { error: { code: "CHILD_MODE_LOCKED", message: "This device is locked to a different child." } };

  /** B is created first, so B is the caregiver's default child; the tablet is locked to A. */
  async function familyLockedToA() {
    const user = await storage.createUser({ email: `iso-${Date.now()}-${Math.random()}@ex.com`, passwordHash: "h", name: "C", role: "caregiver" });
    const b = await kid(user.id, "B");
    const a = await kid(user.id, "A");
    await storeVoiceSample(b.id, Buffer.from("".padEnd(900, "x")), "audio/wav");
    return { user, a, b };
  }

  it("refuses every allowlisted route when it names the sibling", async () => {
    const { user, a, b } = await familyLockedToA();
    const leaks: string[] = [];
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      expect((await request("POST", "/api/child-mode/enter", { childId: a.id }, cookie)).status).toBe(200);
      for (const p of PROBES) {
        const res = await request(p.method, p.path(b.id), p.body?.(b.id), cookie);
        if (res.status !== 403 || JSON.stringify(res.json) !== JSON.stringify(OTHER_CHILD)) {
          leaks.push(`${res.status} ${p.method} ${p.path(b.id)} ${JSON.stringify(res.json).slice(0, 60)}`);
        }
      }
    });
    expect(leaks).toEqual([]);
  });

  it("does not refuse the pinned child's own id", async () => {
    const { user, a } = await familyLockedToA();
    const overBlocked: string[] = [];
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      await request("POST", "/api/child-mode/enter", { childId: a.id }, cookie);
      for (const p of PROBES) {
        const res = await request(p.method, p.path(a.id), p.body?.(a.id), cookie);
        if (JSON.stringify(res.json) === JSON.stringify(OTHER_CHILD)) overBlocked.push(`${p.method} ${p.path(a.id)}`);
      }
    });
    expect(overBlocked).toEqual([]);
  });

  it("resolves a missing childId to the pinned child, not the caregiver's first child", async () => {
    const { user, a } = await familyLockedToA();
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      await request("POST", "/api/child-mode/enter", { childId: a.id }, cookie);
      const res = await request("GET", "/api/child-profile", undefined, cookie);
      expect(res.status).toBe(200);
      expect((res.json as { id: number }).id).toBe(a.id);
    });
  });
});
