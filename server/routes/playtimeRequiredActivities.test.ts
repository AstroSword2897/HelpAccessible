/** @vitest-environment node */
/**
 * AU-PLAY-02 Epic 1b, R4/R5/R6: caregiver "required activities" for a Playtime session.
 *   R4 /session/start snapshots settings.requiredSubdomainIds; accepted trials (correct or not)
 *      while STARTING/ACTIVE whose subdomain is in the snapshot mark it completed.
 *   R5 /session/end reason "completion" with pending -> 409 REQUIRED_ACTIVITIES_PENDING, session
 *      unchanged; abandonment / predictable_ending still end, with requiredIncomplete.
 *   R6 /session/status exposes requiredPending: string[].
 */
import express from "express";
import http from "node:http";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { DEFAULT_PLAYTIME_SETTINGS } from "@shared/learn-and-play/playtimeSettings";
import { registerLearnAndPlayRoutes, __resetLearnAndPlayMemoryForTests } from "./registerLearnAndPlayRoutes";
import { registerPlaytimeSessionRoutes } from "./registerPlaytimeSessionRoutes";
import { registerPlaytimeSettingsRoutes } from "./registerPlaytimeSettingsRoutes";

type JsonResponse = { status: number; json: Record<string, unknown> };
type Request = (method: string, path: string, body?: unknown) => Promise<JsonResponse>;
type SessionUser = { id: number; email: string; name: string; role: "caregiver" | "therapist" };

/** Session + learn-and-play + settings routes in one app, with an injected session user. */
async function withApp(sessionUser: SessionUser | null, run: (request: Request) => Promise<void>) {
  const prevEnable = process.env.ENABLE_LEARN_AND_PLAY;
  const prevNode = process.env.NODE_ENV;
  process.env.ENABLE_LEARN_AND_PLAY = "1";
  process.env.NODE_ENV = "test";

  const app = express();
  app.use(express.json());
  if (sessionUser) {
    app.use((req, _res, next) => {
      (req as express.Request & { sessionUser: SessionUser }).sessionUser = sessionUser;
      next();
    });
  }
  registerPlaytimeSessionRoutes(app);
  registerLearnAndPlayRoutes(app);
  registerPlaytimeSettingsRoutes(app);

  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };

  const request: Request = (method, path, body) =>
    new Promise((resolve, reject) => {
      const payload = body !== undefined ? JSON.stringify(body) : undefined;
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path,
          method,
          headers: payload
            ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }
            : undefined,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            let json: Record<string, unknown> = {};
            if (text) {
              try {
                json = JSON.parse(text) as Record<string, unknown>;
              } catch {
                json = { raw: text.slice(0, 80) };
              }
            }
            resolve({ status: res.statusCode ?? 0, json });
          });
        },
      );
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });

  try {
    await run(request);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    process.env.NODE_ENV = prevNode;
    if (prevEnable === undefined) delete process.env.ENABLE_LEARN_AND_PLAY;
    else process.env.ENABLE_LEARN_AND_PLAY = prevEnable;
  }
}

async function makeCaregiver(tag: string) {
  return storage.createUser({
    email: `req-${tag}-${Date.now()}-${Math.random().toString(36).slice(2)}@ex.com`,
    passwordHash: "h",
    name: "Caregiver",
    role: "caregiver",
  });
}

async function makeCaregiverWithChild(tag = "cg") {
  const user = await makeCaregiver(tag);
  const child = await storage.createChildProfile({
    userId: user.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  });
  return { user, child, session: { id: user.id, email: user.email, name: user.name, role: "caregiver" as const } };
}

async function setRequired(childId: number, requiredSubdomainIds: string[]) {
  await storage.upsertPlaytimeSettings(childId, {
    ...DEFAULT_PLAYTIME_SETTINGS,
    requiredSubdomainIds,
  } as unknown as typeof DEFAULT_PLAYTIME_SETTINGS);
}

const SUBDOMAIN_DOMAIN: Record<string, string> = {
  comm_request: "communication",
  comm_reject: "communication",
  mot_gross: "motor",
  mot_fine: "motor",
  lrn_attend: "learning",
};

function trial(childId: number, subdomainId: string, overrides: Partial<{ trialId: string; correct: boolean }> = {}) {
  return {
    trialId: randomUUID(),
    childId,
    domainId: SUBDOMAIN_DOMAIN[subdomainId],
    subdomainId,
    plannedLevel: 1,
    selectedOptionId: "opt-1",
    correct: true,
    startedAtMs: 0,
    firstResponseLatencyMs: 100,
    endedAtMs: 500,
    finalHelpLevel: "INDEPENDENT",
    promptStepCount: 0,
    errorCorrectionCount: 0,
    didFade: false,
    context: "game",
    themeId: "train_station",
    ...overrides,
  };
}

function expectAccepted(res: JsonResponse) {
  expect(res.status, JSON.stringify(res.json)).toBeGreaterThanOrEqual(200);
  expect(res.status, JSON.stringify(res.json)).toBeLessThan(300);
}

async function postTrial(request: Request, body: ReturnType<typeof trial>) {
  const res = await request("POST", "/api/learn-and-play/trials", body);
  expectAccepted(res);
  return res;
}

async function status(request: Request, childId: number) {
  const res = await request("GET", `/api/playtime/session/status?childId=${childId}`);
  expect(res.status).toBe(200);
  return res;
}

async function pending(request: Request, childId: number): Promise<string[]> {
  const res = await status(request, childId);
  expect(Array.isArray(res.json.requiredPending), JSON.stringify(res.json)).toBe(true);
  return [...(res.json.requiredPending as string[])].sort();
}

async function startActive(request: Request, childId: number) {
  const start = await request("POST", "/api/playtime/session/start", { childId });
  expect(start.status).toBe(200);
  const activate = await request("POST", "/api/playtime/session/activate", { childId });
  expect(activate.status).toBe(200);
  expect(activate.json.state).toBe("ACTIVE");
}

beforeAll(() => {
  mswServer.close();
});
afterAll(() => {
  mswServer.listen({ onUnhandledRequest: "error" });
});
beforeEach(() => {
  resetStorageForTests();
  __resetLearnAndPlayMemoryForTests();
});
afterEach(() => {
  __resetLearnAndPlayMemoryForTests();
});

describe("R6: GET /api/playtime/session/status exposes requiredPending", () => {
  it("R6: requiredPending is [] when no session has ever started", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, ["comm_request"]);
    await withApp(session, async (request) => {
      const res = await status(request, child.id);
      expect(res.json.requiredPending).toEqual([]);
    });
  });

  it("R6: requiredPending is [] for a running session with no required activities", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, []);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      expect(await pending(request, child.id)).toEqual([]);
    });
  });

  it("R4/R6: /session/start snapshots the caregiver's required list into requiredPending", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, ["comm_request", "mot_gross"]);
    await withApp(session, async (request) => {
      const start = await request("POST", "/api/playtime/session/start", { childId: child.id });
      expect(start.status).toBe(200);
      expect(start.json.state).toBe("STARTING");
      expect(await pending(request, child.id)).toEqual(["comm_request", "mot_gross"]);
    });
  });

  it("R6: another family's caregiver gets 403 on status; no session gets 401", async () => {
    const { child } = await makeCaregiverWithChild("owner");
    await setRequired(child.id, ["comm_request"]);
    const other = await makeCaregiver("other");
    await withApp({ id: other.id, email: other.email, name: other.name, role: "caregiver" }, async (request) => {
      const res = await request("GET", `/api/playtime/session/status?childId=${child.id}`);
      expect(res.status).toBe(403);
      expect(res.json).not.toHaveProperty("requiredPending");
    });
    await withApp(null, async (request) => {
      const res = await request("GET", `/api/playtime/session/status?childId=${child.id}`);
      expect(res.status).toBe(401);
    });
  });
});

describe("R4: accepted trials during the session complete required subdomains", () => {
  it("R4: a correct trial during STARTING marks its required subdomain completed", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, ["comm_request", "mot_gross"]);
    await withApp(session, async (request) => {
      const start = await request("POST", "/api/playtime/session/start", { childId: child.id });
      expect(start.json.state).toBe("STARTING");
      await postTrial(request, trial(child.id, "comm_request", { correct: true }));
      expect(await pending(request, child.id)).toEqual(["mot_gross"]);
    });
  });

  it("R4: an incorrect trial (correct:false) during ACTIVE also counts as completed", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, ["mot_gross"]);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      await postTrial(request, trial(child.id, "mot_gross", { correct: false }));
      expect(await pending(request, child.id)).toEqual([]);
    });
  });

  it("R4: a trial for a non-required subdomain does not change requiredPending", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, ["comm_request"]);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      await postTrial(request, trial(child.id, "comm_reject"));
      await postTrial(request, trial(child.id, "mot_gross"));
      expect(await pending(request, child.id)).toEqual(["comm_request"]);
    });
  });

  it("R4: a trial posted before the session started does not count toward the new session", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, ["comm_request"]);
    await withApp(session, async (request) => {
      await postTrial(request, trial(child.id, "comm_request"));
      await startActive(request, child.id);
      expect(await pending(request, child.id)).toEqual(["comm_request"]);
    });
  });

  it("R4: replaying the same trialId does not error or double-count", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, ["comm_request", "mot_gross"]);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      const body = trial(child.id, "comm_request");
      await postTrial(request, body);
      await postTrial(request, body);
      expect(await pending(request, child.id)).toEqual(["mot_gross"]);
      const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason: "completion" });
      expect(end.status).toBe(409);
      expect([...((end.json.error as { pending: string[] }).pending)].sort()).toEqual(["mot_gross"]);
    });
  });

  // Originally set up with comm_request required while only "motor" was allowed. That configuration
  // makes the requirement impossible, which the review found blocks "I'm done" forever; it is now
  // rejected by PATCH and dropped at session start (see "review findings" below). The invariant under
  // test is unchanged: a trial rejected by caregiver controls completes nothing.
  it("R4: a trial rejected by caregiver controls (disallowed world) does not complete a required subdomain", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await storage.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      allowedWorldIds: ["train_station"],
      allowedDomainIds: null,
      requiredSubdomainIds: ["comm_request", "mot_gross"],
    } as unknown as typeof DEFAULT_PLAYTIME_SETTINGS);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      const rejected = await request("POST", "/api/learn-and-play/trials", {
        ...trial(child.id, "comm_request"),
        themeId: "dino_dig",
      });
      expect(rejected.status).toBe(403);
      expect(rejected.json).toMatchObject({ error: { code: "WORLD_DISABLED" } });
      expect(await pending(request, child.id)).toEqual(["comm_request", "mot_gross"]);
    });
  });

  it("R4: changing requiredSubdomainIds mid-session does not change that session's snapshot", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, ["comm_request"]);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      const patch = await request("PATCH", "/api/playtime/settings", {
        childId: child.id,
        requiredSubdomainIds: ["mot_gross", "lrn_attend"],
      });
      expect(patch.status).toBe(200);
      expect(await pending(request, child.id)).toEqual(["comm_request"]);

      // A trial for a newly-required (post-snapshot) subdomain doesn't satisfy the snapshot.
      await postTrial(request, trial(child.id, "mot_gross"));
      const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason: "completion" });
      expect(end.status).toBe(409);
      expect((end.json.error as { pending: string[] }).pending).toEqual(["comm_request"]);
    });
  });

  it("R4: clearing requiredSubdomainIds mid-session still requires the snapshot", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, ["comm_request"]);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      await request("PATCH", "/api/playtime/settings", { childId: child.id, requiredSubdomainIds: [] });
      const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason: "completion" });
      expect(end.status).toBe(409);
      expect(end.json).toMatchObject({ error: { code: "REQUIRED_ACTIVITIES_PENDING", pending: ["comm_request"] } });
    });
  });

  it("R4: a new session re-snapshots the current settings and starts with nothing completed", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, ["comm_request"]);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      await postTrial(request, trial(child.id, "comm_request"));
      const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason: "completion" });
      expect(end.status).toBe(200);

      await request("PATCH", "/api/playtime/settings", {
        childId: child.id,
        requiredSubdomainIds: ["comm_request", "lrn_attend"],
      });
      const restart = await request("POST", "/api/playtime/session/start", { childId: child.id });
      expect(restart.status).toBe(200);
      expect(await pending(request, child.id)).toEqual(["comm_request", "lrn_attend"]);
    });
  });
});

describe("R5: ending a session with required activities", () => {
  it("R5: completion with pending required activities returns 409 and leaves the session running (ACTIVE)", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, ["comm_request", "mot_gross", "lrn_attend"]);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      await postTrial(request, trial(child.id, "mot_gross"));

      const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason: "completion" });
      expect(end.status).toBe(409);
      const error = end.json.error as { code: string; pending: string[] };
      expect(error.code).toBe("REQUIRED_ACTIVITIES_PENDING");
      expect([...error.pending].sort()).toEqual(["comm_request", "lrn_attend"]);

      const after = await status(request, child.id);
      expect(after.json.state).toBe("ACTIVE");
      expect(after.json.endReason).toBeNull();
      expect([...(after.json.requiredPending as string[])].sort()).toEqual(["comm_request", "lrn_attend"]);
    });
    const persisted = await storage.getPlaytimeSession(child.id);
    expect(persisted?.state).toBe("ACTIVE");
    expect(persisted?.endedAt ?? null).toBeNull();
  });

  it("R5: completion with pending required activities from STARTING returns 409 and stays STARTING", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, ["comm_request"]);
    await withApp(session, async (request) => {
      await request("POST", "/api/playtime/session/start", { childId: child.id });
      const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason: "completion" });
      expect(end.status).toBe(409);
      expect(end.json).toMatchObject({ error: { code: "REQUIRED_ACTIVITIES_PENDING", pending: ["comm_request"] } });
      expect((await status(request, child.id)).json.state).toBe("STARTING");
    });
  });

  it("R5: after a 409 the child can finish the required activity and then complete normally", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, ["comm_request"]);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      expect(
        (await request("POST", "/api/playtime/session/end", { childId: child.id, reason: "completion" })).status,
      ).toBe(409);
      await postTrial(request, trial(child.id, "comm_request", { correct: false }));
      const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason: "completion" });
      expect(end.status).toBe(200);
      expect(end.json.state).toBe("COMPLETED");
      expect(end.json.endReason).toBe("completion");
      expect(end.json.requiredIncomplete).toBe(false);
    });
  });

  it("R5: completion when every required activity is done ends normally with requiredIncomplete false", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, ["comm_request", "mot_gross"]);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      await postTrial(request, trial(child.id, "comm_request"));
      await postTrial(request, trial(child.id, "mot_gross", { correct: false }));
      const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason: "completion" });
      expect(end.status).toBe(200);
      expect(end.json).toMatchObject({ state: "COMPLETED", endReason: "completion", requiredIncomplete: false });
    });
  });

  it("R5: with no required activities completion is always allowed", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, []);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason: "completion" });
      expect(end.status).toBe(200);
      expect(end.json.state).toBe("COMPLETED");
      expect(end.json.requiredIncomplete).toBe(false);
    });
  });

  it.each(["abandonment", "predictable_ending"] as const)(
    "R5: %s with pending required activities still ends the session and reports requiredIncomplete true",
    async (reason) => {
      const { child, session } = await makeCaregiverWithChild();
      await setRequired(child.id, ["comm_request", "mot_gross"]);
      await withApp(session, async (request) => {
        await startActive(request, child.id);
        await postTrial(request, trial(child.id, "mot_gross"));
        const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason });
        expect(end.status).toBe(200);
        expect(end.json).toMatchObject({ state: "COMPLETED", endReason: reason, requiredIncomplete: true });
        expect((await status(request, child.id)).json.state).toBe("COMPLETED");
      });
    },
  );

  it.each(["abandonment", "predictable_ending"] as const)(
    "R5: %s with nothing pending reports requiredIncomplete false",
    async (reason) => {
      const { child, session } = await makeCaregiverWithChild();
      await setRequired(child.id, ["comm_request"]);
      await withApp(session, async (request) => {
        await startActive(request, child.id);
        await postTrial(request, trial(child.id, "comm_request"));
        const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason });
        expect(end.status).toBe(200);
        expect(end.json.requiredIncomplete).toBe(false);
      });
    },
  );

  it("R5: an invalid end reason is rejected with 400 and leaves the session running", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setRequired(child.id, ["comm_request"]);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason: "timeout" });
      expect(end.status).toBe(400);
      expect((await status(request, child.id)).json.state).toBe("ACTIVE");
    });
  });

  it("R5: another family's caregiver cannot end the session (403) and it stays running", async () => {
    const { child, session } = await makeCaregiverWithChild("owner");
    await setRequired(child.id, []);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
    });
    const other = await makeCaregiver("other");
    await withApp({ id: other.id, email: other.email, name: other.name, role: "caregiver" }, async (request) => {
      const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason: "abandonment" });
      expect(end.status).toBe(403);
    });
    expect((await storage.getPlaytimeSession(child.id))?.state).toBe("ACTIVE");
  });
});

// Regression tests for findings from the independent review of the first 1b commit.
describe("review findings: required activities can't be bypassed or made impossible", () => {
  // Re-review: rejecting mismatched trials with 400 jammed routine pages, which always send
  // subdomainId "dl_chores" whatever the routine's domain (the offline queue retries 400s forever).
  // Mismatched trials are accepted as before; they just can't credit a requirement.
  it("a trial whose subdomain doesn't belong to its domain is accepted but completes no requirement", async () => {
    const { child, session } = await makeCaregiverWithChild("mismatch");
    await setRequired(child.id, ["dl_chores", "comm_request"]);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      // Routine-style payload: communication routine labelled with a daily-living subdomain.
      await postTrial(request, { ...trial(child.id, "comm_request"), subdomainId: "dl_chores" } as ReturnType<typeof trial>);
      // And the reverse: a motor-labelled trial claiming a communication subdomain.
      await postTrial(request, { ...trial(child.id, "comm_request"), domainId: "motor" } as ReturnType<typeof trial>);
      expect(await pending(request, child.id)).toEqual(["comm_request", "dl_chores"]);
    });
  });

  it("a requirement made impossible mid-session no longer blocks 'I'm done'", async () => {
    const { child, session } = await makeCaregiverWithChild("mid-session");
    await setRequired(child.id, ["comm_request"]);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      expect(await pending(request, child.id)).toEqual(["comm_request"]);
      // Valid PATCH: removes the requirement and disallows its domain in one go.
      const patch = await request("PATCH", "/api/playtime/settings", {
        childId: child.id,
        allowedDomainIds: ["motor"],
        requiredSubdomainIds: [],
      });
      expect(patch.status).toBe(200);
      expect(await pending(request, child.id)).toEqual([]);
      const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason: "completion" });
      expect(end.status).toBe(200);
      expect(end.json.requiredIncomplete).toBe(false);
    });
  });

  it("settings PATCH rejects required activities outside the allowed activity types (400 REQUIRED_NOT_ALLOWED)", async () => {
    const { child, session } = await makeCaregiverWithChild("patch-required");
    await withApp(session, async (request) => {
      const res = await request("PATCH", "/api/playtime/settings", {
        childId: child.id,
        allowedDomainIds: ["motor"],
        requiredSubdomainIds: ["comm_request"],
      });
      expect(res.status).toBe(400);
      expect(res.json).toMatchObject({ error: { code: "REQUIRED_NOT_ALLOWED", subdomainIds: ["comm_request"] } });
      // Disallowing a domain later must also be rejected while one of its subdomains is required.
      expect((await request("PATCH", "/api/playtime/settings", { childId: child.id, requiredSubdomainIds: ["comm_request"] })).status).toBe(200);
      const later = await request("PATCH", "/api/playtime/settings", { childId: child.id, allowedDomainIds: ["motor"] });
      expect(later.status).toBe(400);
      expect(later.json).toMatchObject({ error: { code: "REQUIRED_NOT_ALLOWED" } });
    });
  });

  it("session start drops required activities that can't be played, so 'I'm done' is never blocked forever", async () => {
    const { child, session } = await makeCaregiverWithChild("unplayable");
    // Inconsistent row written directly (e.g. predates the PATCH check).
    await storage.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      allowedDomainIds: ["motor"],
      requiredSubdomainIds: ["comm_request", "mot_gross"],
    } as unknown as typeof DEFAULT_PLAYTIME_SETTINGS);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      expect(await pending(request, child.id)).toEqual(["mot_gross"]);
      await postTrial(request, trial(child.id, "mot_gross"));
      const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason: "completion" });
      expect(end.status).toBe(200);
    });
  });

  it("with no worlds allowed, nothing is required for the session", async () => {
    const { child, session } = await makeCaregiverWithChild("no-worlds");
    await storage.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      allowedWorldIds: [],
      requiredSubdomainIds: ["comm_request"],
    } as unknown as typeof DEFAULT_PLAYTIME_SETTINGS);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      expect(await pending(request, child.id)).toEqual([]);
    });
  });

  it("only Playtime game trials complete required activities (in_person / caregiver_report do not)", async () => {
    const { child, session } = await makeCaregiverWithChild("context");
    await setRequired(child.id, ["comm_request"]);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      await postTrial(request, { ...trial(child.id, "comm_request"), context: "in_person" } as ReturnType<typeof trial>);
      await postTrial(request, { ...trial(child.id, "comm_request"), context: "caregiver_report" } as ReturnType<typeof trial>);
      expect(await pending(request, child.id)).toEqual(["comm_request"]);
      await postTrial(request, trial(child.id, "comm_request"));
      expect(await pending(request, child.id)).toEqual([]);
    });
  });

  // Re-review round 3: a finished session's outcome is a record and must not change later.
  it("requiredIncomplete is frozen when the session ends; later settings changes don't flip it", async () => {
    const { child, session } = await makeCaregiverWithChild("frozen");
    await setRequired(child.id, ["comm_request"]);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason: "abandonment" });
      expect(end.status).toBe(200);
      expect(end.json.requiredIncomplete).toBe(true);

      const patch = await request("PATCH", "/api/playtime/settings", {
        childId: child.id,
        allowedDomainIds: ["motor"],
        requiredSubdomainIds: [],
      });
      expect(patch.status).toBe(200);
      const after = await status(request, child.id);
      expect(after.json.requiredIncomplete).toBe(true);
      expect(after.json.requiredPending).toEqual(["comm_request"]);
    });
  });

  it("a requirement that was unplayable when the session ended stays not-incomplete after it is re-allowed", async () => {
    const { child, session } = await makeCaregiverWithChild("frozen-reverse");
    await setRequired(child.id, ["comm_request"]);
    await withApp(session, async (request) => {
      await startActive(request, child.id);
      expect(
        (await request("PATCH", "/api/playtime/settings", { childId: child.id, allowedDomainIds: ["motor"], requiredSubdomainIds: [] })).status,
      ).toBe(200);
      const end = await request("POST", "/api/playtime/session/end", { childId: child.id, reason: "abandonment" });
      expect(end.json.requiredIncomplete).toBe(false);

      expect((await request("PATCH", "/api/playtime/settings", { childId: child.id, allowedDomainIds: null })).status).toBe(200);
      expect((await status(request, child.id)).json.requiredIncomplete).toBe(false);
    });
  });
});
