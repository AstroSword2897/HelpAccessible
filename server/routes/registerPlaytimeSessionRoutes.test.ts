/** @vitest-environment node */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { PLAYTIME_HEARTBEAT_TIMEOUT_MS } from "@shared/learn-and-play/playtimeSession";
import { DEFAULT_PLAYTIME_SETTINGS } from "@shared/learn-and-play/playtimeSettings";
import { withApp } from "./playtimeSessionTestHarness";
import { withPlaytimeOn } from "../../test/support/playtimeOn";

// PLAY-OFF-1: these tests exercise Playtime itself, so they turn it on.
withPlaytimeOn();

async function makeCaregiverWithChild() {
  const user = await storage.createUser({
    email: `pts-route-${Date.now()}-${Math.random()}@ex.com`,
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

describe("playtime session routes", () => {
  beforeAll(() => {
    mswServer.close();
  });

  afterAll(() => {
    mswServer.listen({ onUnhandledRequest: "error" });
  });

  beforeEach(() => {
    resetStorageForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Makes the next session read for this child return the row as it is, then lands `concurrent`
   *  (another request's write) before the handler gets to write — the window a stale write hits. */
  function concurrentWriteAfterRead(childId: number, concurrent: () => Promise<unknown>) {
    const read = storage.getPlaytimeSession.bind(storage);
    let fired = false;
    vi.spyOn(storage, "getPlaytimeSession").mockImplementation(async (id: number) => {
      const row = await read(id);
      if (fired || id !== childId) return row;
      fired = true;
      const stale = row ? { ...row } : row; // copy: MemoryStorage returns its live row
      await concurrent();
      return stale;
    });
  }

  it("unauthenticated → 401", async () => {
    await withApp(null, async (request) => {
      const res = await request("POST", "/api/playtime/session/start", { childId: 1 });
      expect(res.status).toBe(401);
    });
  });

  it("wrong-owner caregiver → 403 (never reaches the flag/FSM check)", async () => {
    const { child } = await makeCaregiverWithChild();
    const other = await storage.createUser({
      email: `pts-other-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "Other",
      role: "caregiver",
    });
    await withApp(sessionFor(other), async (request) => {
      const res = await request("POST", "/api/playtime/session/start", { childId: child.id });
      expect(res.status).toBe(403);
    });
  });

  it("global flag on + per-child playtimeEnabled=false → 403 PLAYTIME_DISABLED", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await storage.updateChildProfile(child.id, { playtimeEnabled: false });
    await withApp(sessionFor(user), async (request) => {
      const res = await request("POST", "/api/playtime/session/start", { childId: child.id });
      expect(res.status).toBe(403);
      expect(res.json).toEqual({
        error: { code: "PLAYTIME_DISABLED", message: "Playtime is disabled for this child." },
      });
    });
  });

  it("happy path: LOCKED -> AVAILABLE -> STARTING -> ACTIVE -> ENDING -> COMPLETED -> LOCKED", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withApp(sessionFor(user), async (request) => {
      // Fresh child has no row yet (implicit LOCKED) — /start chains LOCKED->AVAILABLE->STARTING.
      const start = await request("POST", "/api/playtime/session/start", { childId: child.id });
      expect(start.status).toBe(200);
      expect(start.json.state).toBe("STARTING");

      const activate = await request("POST", "/api/playtime/session/activate", { childId: child.id });
      expect(activate.status).toBe(200);
      expect(activate.json.state).toBe("ACTIVE");

      const heartbeat = await request("POST", "/api/playtime/session/heartbeat", { childId: child.id });
      expect(heartbeat.status).toBe(200);
      expect(heartbeat.json.state).toBe("ACTIVE");

      const end = await request("POST", "/api/playtime/session/end", {
        childId: child.id,
        reason: "completion",
      });
      expect(end.status).toBe(200);
      // ENDING auto-finalizes to COMPLETED within the same call.
      expect(end.json.state).toBe("COMPLETED");
      expect(end.json.endReason).toBe("completion");

      // A second /start closes COMPLETED->LOCKED->AVAILABLE->STARTING in one call.
      const restart = await request("POST", "/api/playtime/session/start", { childId: child.id });
      expect(restart.status).toBe(200);
      expect(restart.json.state).toBe("STARTING");
    });
  });

  it("rejects an impossible transition (activate with no session started) with 409", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withApp(sessionFor(user), async (request) => {
      const res = await request("POST", "/api/playtime/session/activate", { childId: child.id });
      expect(res.status).toBe(409);
      expect(res.json.state).toBe("LOCKED");
    });
  });

  it("heartbeat timeout is lazily detected and reported via GET /status without a client-sent end", async () => {
    const { user, child } = await makeCaregiverWithChild();
    const staleTime = new Date(Date.now() - PLAYTIME_HEARTBEAT_TIMEOUT_MS - 1000);
    await storage.upsertPlaytimeSessionState(child.id, {
      state: "ACTIVE",
      endReason: null,
      startedAt: staleTime,
      lastHeartbeatAt: staleTime,
      endedAt: null,
    });
    await withApp(sessionFor(user), async (request) => {
      const status = await request("GET", `/api/playtime/session/status?childId=${child.id}`);
      expect(status.status).toBe(200);
      expect(status.json.state).toBe("ENDING");
      expect(status.json.endReason).toBe("timeout");
    });
  });

  it("a caregiver-configured sessionDurationMinutes ends an ACTIVE session predictably, even with a fresh heartbeat", async () => {
    const { user, child } = await makeCaregiverWithChild();
    const startedAt = new Date(Date.now() - 21 * 60 * 1000); // started 21 minutes ago
    await storage.upsertPlaytimeSessionState(child.id, {
      state: "ACTIVE",
      endReason: null,
      startedAt,
      lastHeartbeatAt: new Date(), // heartbeat is fresh — heartbeat-timeout alone would not fire
      endedAt: null,
    });
    await storage.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      sessionDurationMinutes: 20,
    });
    await withApp(sessionFor(user), async (request) => {
      const status = await request("GET", `/api/playtime/session/status?childId=${child.id}`);
      expect(status.status).toBe(200);
      expect(status.json.state).toBe("ENDING");
      expect(status.json.endReason).toBe("predictable_ending");
    });
  });

  it("global kill switch off (ENABLE_LEARN_AND_PLAY=0) → 404 FEATURE_DISABLED even with the per-child flag on", async () => {
    const { user, child } = await makeCaregiverWithChild();
    const prev = process.env.ENABLE_LEARN_AND_PLAY;
    process.env.ENABLE_LEARN_AND_PLAY = "0";
    try {
      await withApp(sessionFor(user), async (request) => {
        const start = await request("POST", "/api/playtime/session/start", { childId: child.id });
        expect(start.status).toBe(404);
        expect(start.json).toEqual({
          error: { code: "FEATURE_DISABLED", message: "Playtime is not enabled" },
        });
        const status = await request("GET", `/api/playtime/session/status?childId=${child.id}`);
        expect(status.status).toBe(404);
      });
    } finally {
      if (prev === undefined) delete process.env.ENABLE_LEARN_AND_PLAY;
      else process.env.ENABLE_LEARN_AND_PLAY = prev;
    }
    expect(await storage.getPlaytimeSession(child.id)).toBeNull();
  });

  it("a STARTING session (never activated) can be abandoned", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withApp(sessionFor(user), async (request) => {
      const start = await request("POST", "/api/playtime/session/start", { childId: child.id });
      expect(start.json.state).toBe("STARTING");

      const end = await request("POST", "/api/playtime/session/end", {
        childId: child.id,
        reason: "abandonment",
      });
      expect(end.status).toBe(200);
      expect(end.json.state).toBe("COMPLETED");
      expect(end.json.endReason).toBe("abandonment");
    });
  });

  it("the caregiver's session cap ends a STARTING session that keeps heartbeating", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await storage.upsertPlaytimeSessionState(child.id, {
      state: "STARTING",
      endReason: null,
      startedAt: new Date(Date.now() - 21 * 60 * 1000),
      lastHeartbeatAt: new Date(), // fresh heartbeat: only the cap can end it
      endedAt: null,
    });
    await storage.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      sessionDurationMinutes: 20,
    });
    await withApp(sessionFor(user), async (request) => {
      const heartbeat = await request("POST", "/api/playtime/session/heartbeat", { childId: child.id });
      expect(heartbeat.status).toBe(409);
      expect(heartbeat.json.state).toBe("ENDING");
      expect(heartbeat.json.endReason).toBe("predictable_ending");
    });
  });

  it("a capped STARTING session persisted as ENDING can be restarted (not stuck)", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await storage.upsertPlaytimeSessionState(child.id, {
      state: "STARTING",
      endReason: null,
      startedAt: new Date(Date.now() - 21 * 60 * 1000),
      lastHeartbeatAt: new Date(),
      endedAt: null,
    });
    await storage.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      sessionDurationMinutes: 20,
    });
    await withApp(sessionFor(user), async (request) => {
      // The heartbeat persists the lazily-computed ENDING state.
      const heartbeat = await request("POST", "/api/playtime/session/heartbeat", { childId: child.id });
      expect(heartbeat.json.state).toBe("ENDING");
      expect((await storage.getPlaytimeSession(child.id))?.state).toBe("ENDING");

      const restart = await request("POST", "/api/playtime/session/start", { childId: child.id });
      expect(restart.status).toBe(200);
      expect(restart.json.state).toBe("STARTING");
      expect(restart.json.endReason).toBeNull();
    });
  });

  it("ending a session already persisted as ENDING finalizes it with its recorded reason", async () => {
    const { user, child } = await makeCaregiverWithChild();
    const stale = new Date(Date.now() - PLAYTIME_HEARTBEAT_TIMEOUT_MS - 1000);
    await storage.upsertPlaytimeSessionState(child.id, {
      state: "ACTIVE",
      endReason: null,
      startedAt: stale,
      lastHeartbeatAt: stale,
      endedAt: null,
    });
    await withApp(sessionFor(user), async (request) => {
      const heartbeat = await request("POST", "/api/playtime/session/heartbeat", { childId: child.id });
      expect(heartbeat.json.state).toBe("ENDING");

      const end = await request("POST", "/api/playtime/session/end", {
        childId: child.id,
        reason: "abandonment",
      });
      expect(end.status).toBe(200);
      expect(end.json.state).toBe("COMPLETED");
      expect(end.json.endReason).toBe("timeout");
    });
    expect((await storage.getPlaytimeSession(child.id))?.state).toBe("COMPLETED");
  });

  it("a delayed /end cannot end a session /start restarted after /end read it (Greptile P1)", async () => {
    const { user, child } = await makeCaregiverWithChild();
    const endedLazily = new Date(Date.now() - 60_000);
    await storage.upsertPlaytimeSessionState(child.id, {
      state: "ENDING",
      endReason: "timeout",
      startedAt: new Date(Date.now() - 10 * 60_000),
      lastHeartbeatAt: endedLazily,
      endedAt: endedLazily,
    });
    const restartedAt = new Date();
    // /start lands between /end's read (ENDING) and its write.
    concurrentWriteAfterRead(child.id, () =>
      storage.upsertPlaytimeSessionState(child.id, {
        state: "STARTING",
        endReason: null,
        startedAt: restartedAt,
        lastHeartbeatAt: restartedAt,
        endedAt: null,
      }),
    );
    await withApp(sessionFor(user), async (request) => {
      const end = await request("POST", "/api/playtime/session/end", {
        childId: child.id,
        reason: "abandonment",
      });
      expect(end.status).toBe(409);
      expect(end.json.state).toBe("STARTING");
    });
    const persisted = await storage.getPlaytimeSession(child.id);
    expect(persisted?.state).toBe("STARTING");
    expect(persisted?.startedAt?.getTime()).toBe(restartedAt.getTime());
  });

  it("a heartbeat in flight cannot reopen a session /end completed meanwhile", async () => {
    const { user, child } = await makeCaregiverWithChild();
    const startedAt = new Date(Date.now() - 60_000);
    await storage.upsertPlaytimeSessionState(child.id, {
      state: "ACTIVE",
      endReason: null,
      startedAt,
      lastHeartbeatAt: new Date(),
      endedAt: null,
    });
    concurrentWriteAfterRead(child.id, () =>
      storage.upsertPlaytimeSessionState(child.id, {
        state: "COMPLETED",
        endReason: "abandonment",
        startedAt,
        lastHeartbeatAt: new Date(),
        endedAt: new Date(),
      }),
    );
    await withApp(sessionFor(user), async (request) => {
      const heartbeat = await request("POST", "/api/playtime/session/heartbeat", { childId: child.id });
      expect(heartbeat.status).toBe(409);
      expect(heartbeat.json.state).toBe("COMPLETED");
    });
    expect((await storage.getPlaytimeSession(child.id))?.state).toBe("COMPLETED");
  });

  it("ending a lazily-ended session drops requirements that became unplayable (Greptile P2)", async () => {
    const { user, child } = await makeCaregiverWithChild();
    const endedLazily = new Date(Date.now() - 60_000);
    await storage.upsertPlaytimeSessionState(child.id, {
      state: "ENDING",
      endReason: "timeout",
      startedAt: new Date(Date.now() - 10 * 60_000),
      lastHeartbeatAt: endedLazily,
      endedAt: endedLazily,
      requiredSubdomainIds: ["comm_request", "mot_gross"],
      completedRequiredSubdomainIds: [],
    });
    // The caregiver then disallows the communication activities: comm_request is no longer playable.
    await storage.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      allowedDomainIds: ["motor"],
      requiredSubdomainIds: [],
    });
    await withApp(sessionFor(user), async (request) => {
      const end = await request("POST", "/api/playtime/session/end", {
        childId: child.id,
        reason: "abandonment",
      });
      expect(end.status).toBe(200);
      expect(end.json.state).toBe("COMPLETED");
      expect(end.json.requiredPending).toEqual(["mot_gross"]);
      expect(end.json.requiredIncomplete).toBe(true);

      // Frozen: re-allowing communication later does not bring comm_request back.
      await storage.upsertPlaytimeSettings(child.id, { ...DEFAULT_PLAYTIME_SETTINGS, requiredSubdomainIds: [] });
      const status = await request("GET", `/api/playtime/session/status?childId=${child.id}`);
      expect(status.json.requiredPending).toEqual(["mot_gross"]);
    });
    expect((await storage.getPlaytimeSession(child.id))?.requiredSubdomainIds).toEqual(["mot_gross"]);
  });

  it("flipping playtimeEnabled off mid-ACTIVE-session force-locks on the next touch", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await storage.upsertPlaytimeSessionState(child.id, {
      state: "ACTIVE",
      endReason: null,
      startedAt: new Date(),
      lastHeartbeatAt: new Date(),
      endedAt: null,
    });
    await storage.updateChildProfile(child.id, { playtimeEnabled: false });

    await withApp(sessionFor(user), async (request) => {
      const res = await request("POST", "/api/playtime/session/heartbeat", { childId: child.id });
      expect(res.status).toBe(403);
    });

    const persisted = await storage.getPlaytimeSession(child.id);
    expect(persisted?.state).toBe("LOCKED");
    expect(persisted?.endReason).toBe("flag_disabled");
  });
});
