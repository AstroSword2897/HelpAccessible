/** @vitest-environment node */
/**
 * AU-PLAY-02 Epic 1b, R2: caregiver allowed-list enforcement over HTTP.
 *   null -> ALL allowed; [] -> NOTHING allowed; list -> only those.
 */
import express from "express";
import http from "node:http";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { DEFAULT_PLAYTIME_SETTINGS } from "@shared/learn-and-play/playtimeSettings";
import { LAP_THEME_IDS } from "@shared/learn-and-play/themeRegistry";
import { DOMAIN_IDS } from "@shared/learn-and-play/taxonomy";
import { registerLearnAndPlayRoutes, __resetLearnAndPlayMemoryForTests } from "./registerLearnAndPlayRoutes";
import { registerPlaytimeSettingsRoutes } from "./registerPlaytimeSettingsRoutes";
import { registerChildModeRoutes } from "./registerChildModeRoutes";
import { withRealSessionApp } from "./childModeTestHarness";
import { withPlaytimeOn } from "../../test/support/playtimeOn";

// PLAY-OFF-1: these tests exercise Playtime itself, so they turn it on.
withPlaytimeOn();

type JsonResponse = { status: number; json: Record<string, unknown> };
type Request = (method: string, path: string, body?: unknown) => Promise<JsonResponse>;
type SessionUser = { id: number; email: string; name: string; role: "caregiver" | "therapist" };

/** Learn-and-play + playtime settings routes in one app, with an injected session user. */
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
    email: `enf-${tag}-${Date.now()}-${Math.random().toString(36).slice(2)}@ex.com`,
    passwordHash: "h",
    name: "Caregiver",
    role: "caregiver",
  });
}

async function makeChild(userId: number) {
  return storage.createChildProfile({
    userId,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  });
}

async function makeCaregiverWithChild(tag = "cg") {
  const user = await makeCaregiver(tag);
  const child = await makeChild(user.id);
  return { user, child, session: { id: user.id, email: user.email, name: user.name, role: "caregiver" as const } };
}

/** Persist caregiver settings with the given allowed lists (null = all, [] = none). */
async function setAllowed(
  childId: number,
  lists: { allowedWorldIds?: string[] | null; allowedDomainIds?: string[] | null },
) {
  await storage.upsertPlaytimeSettings(childId, {
    ...DEFAULT_PLAYTIME_SETTINGS,
    allowedWorldIds: null,
    allowedDomainIds: null,
    ...lists,
  } as unknown as typeof DEFAULT_PLAYTIME_SETTINGS);
}

function trial(
  childId: number,
  overrides: Partial<{ trialId: string; domainId: string; subdomainId: string; themeId: string; correct: boolean }> = {},
) {
  return {
    trialId: randomUUID(),
    childId,
    domainId: "motor",
    subdomainId: "mot_gross",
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

describe("R2: POST /api/learn-and-play/trials enforces allowed worlds/domains", () => {
  it("R2: with allowedWorldIds and allowedDomainIds null (all allowed) every world/domain is accepted", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setAllowed(child.id, { allowedWorldIds: null, allowedDomainIds: null });
    await withApp(session, async (request) => {
      for (const themeId of LAP_THEME_IDS) {
        expectAccepted(await request("POST", "/api/learn-and-play/trials", trial(child.id, { themeId })));
      }
      expectAccepted(
        await request(
          "POST",
          "/api/learn-and-play/trials",
          trial(child.id, { domainId: "communication", subdomainId: "comm_request" }),
        ),
      );
    });
  });

  it("R2: allowedWorldIds [] (nothing allowed) rejects every world with 403 WORLD_DISABLED", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setAllowed(child.id, { allowedWorldIds: [], allowedDomainIds: null });
    await withApp(session, async (request) => {
      for (const themeId of LAP_THEME_IDS) {
        const res = await request("POST", "/api/learn-and-play/trials", trial(child.id, { themeId }));
        expect(res.status).toBe(403);
        expect(res.json).toMatchObject({ error: { code: "WORLD_DISABLED" } });
      }
    });
  });

  it("R2: allowedDomainIds [] (nothing allowed) rejects every domain with 403 ACTIVITY_DISABLED", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setAllowed(child.id, { allowedWorldIds: null, allowedDomainIds: [] });
    await withApp(session, async (request) => {
      const res = await request("POST", "/api/learn-and-play/trials", trial(child.id));
      expect(res.status).toBe(403);
      expect(res.json).toMatchObject({ error: { code: "ACTIVITY_DISABLED" } });
    });
  });

  it("R2: a single-item world list accepts that world and rejects the other with WORLD_DISABLED", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setAllowed(child.id, { allowedWorldIds: ["dino_dig"], allowedDomainIds: null });
    await withApp(session, async (request) => {
      expectAccepted(await request("POST", "/api/learn-and-play/trials", trial(child.id, { themeId: "dino_dig" })));
      const res = await request("POST", "/api/learn-and-play/trials", trial(child.id, { themeId: "train_station" }));
      expect(res.status).toBe(403);
      expect(res.json).toMatchObject({ error: { code: "WORLD_DISABLED" } });
    });
  });

  it("R2: a single-item domain list accepts that domain and rejects others with ACTIVITY_DISABLED", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setAllowed(child.id, { allowedWorldIds: null, allowedDomainIds: ["motor"] });
    await withApp(session, async (request) => {
      expectAccepted(await request("POST", "/api/learn-and-play/trials", trial(child.id)));
      const res = await request(
        "POST",
        "/api/learn-and-play/trials",
        trial(child.id, { domainId: "communication", subdomainId: "comm_request" }),
      );
      expect(res.status).toBe(403);
      expect(res.json).toMatchObject({ error: { code: "ACTIVITY_DISABLED" } });
    });
  });

  it("R2: an explicit list of all worlds and domains accepts everything", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setAllowed(child.id, { allowedWorldIds: [...LAP_THEME_IDS], allowedDomainIds: [...DOMAIN_IDS] });
    await withApp(session, async (request) => {
      expectAccepted(await request("POST", "/api/learn-and-play/trials", trial(child.id, { themeId: "dino_dig" })));
      expectAccepted(
        await request(
          "POST",
          "/api/learn-and-play/trials",
          trial(child.id, { domainId: "learning", subdomainId: "lrn_attend" }),
        ),
      );
    });
  });

  it("R2: replaying a rejected trialId is rejected again (no error, no acceptance)", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setAllowed(child.id, { allowedWorldIds: null, allowedDomainIds: ["communication"] });
    await withApp(session, async (request) => {
      const body = trial(child.id);
      const first = await request("POST", "/api/learn-and-play/trials", body);
      const second = await request("POST", "/api/learn-and-play/trials", body);
      for (const res of [first, second]) {
        expect(res.status).toBe(403);
        expect(res.json).toMatchObject({ error: { code: "ACTIVITY_DISABLED" } });
      }
    });
  });

  it("R2: a trial rejected for a disabled domain is not recorded (absent from projection after re-enabling)", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setAllowed(child.id, { allowedWorldIds: null, allowedDomainIds: ["communication"] });
    await withApp(session, async (request) => {
      const rejected = await request("POST", "/api/learn-and-play/trials", trial(child.id));
      expect(rejected.status).toBe(403);
      await setAllowed(child.id, { allowedWorldIds: null, allowedDomainIds: null });
      const projection = await request("GET", `/api/learn-and-play/projection?childId=${child.id}`);
      expect(projection.status).toBe(200);
      expect(Object.keys((projection.json.highWaterByDomain ?? {}) as object)).not.toContain("motor");
    });
  });

  it("R2: settings PATCHed to null over HTTP are enforced as all-allowed for trials", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setAllowed(child.id, { allowedWorldIds: [], allowedDomainIds: [] });
    await withApp(session, async (request) => {
      const patch = await request("PATCH", "/api/playtime/settings", {
        childId: child.id,
        allowedWorldIds: null,
        allowedDomainIds: null,
      });
      expect(patch.status).toBe(200);
      expectAccepted(await request("POST", "/api/learn-and-play/trials", trial(child.id, { themeId: "dino_dig" })));
    });
  });

  it("R2: another family's caregiver gets 403 (authorization, not a settings code); no session gets 401", async () => {
    const { child } = await makeCaregiverWithChild("owner");
    await setAllowed(child.id, { allowedWorldIds: [], allowedDomainIds: [] });
    const other = await makeCaregiver("other");
    await withApp({ id: other.id, email: other.email, name: other.name, role: "caregiver" }, async (request) => {
      const res = await request("POST", "/api/learn-and-play/trials", trial(child.id));
      expect(res.status).toBe(403);
      const code = (res.json.error as { code?: string } | undefined)?.code;
      expect(code).not.toBe("WORLD_DISABLED");
      expect(code).not.toBe("ACTIVITY_DISABLED");
    });
    await withApp(null, async (request) => {
      const res = await request("POST", "/api/learn-and-play/trials", trial(child.id));
      expect(res.status).toBe(401);
    });
  });
});

describe("R2: GET /api/learn-and-play/projection omits disallowed domains", () => {
  async function seedTwoDomains(request: Request, childId: number) {
    expectAccepted(await request("POST", "/api/learn-and-play/trials", trial(childId)));
    expectAccepted(
      await request(
        "POST",
        "/api/learn-and-play/trials",
        trial(childId, { domainId: "communication", subdomainId: "comm_request" }),
      ),
    );
  }

  function domainIdsIn(json: Record<string, unknown>): string[] {
    const fromHighWater = Object.keys((json.highWaterByDomain ?? {}) as object);
    const fromItems = ((json.projections ?? []) as Array<{ domainId?: string }>)
      .map((p) => p.domainId)
      .filter((d): d is string => typeof d === "string");
    return [...new Set([...fromHighWater, ...fromItems])].sort();
  }

  it("R2: null allowedDomainIds shows projections for every domain with data", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setAllowed(child.id, { allowedWorldIds: null, allowedDomainIds: null });
    await withApp(session, async (request) => {
      await seedTwoDomains(request, child.id);
      const res = await request("GET", `/api/learn-and-play/projection?childId=${child.id}`);
      expect(res.status).toBe(200);
      expect((res.json.projections as unknown[]).length).toBe(2);
      expect(domainIdsIn(res.json)).toEqual(["communication", "motor"]);
    });
  });

  it("R2: a single-item allowedDomainIds list shows only that domain's projection", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setAllowed(child.id, { allowedWorldIds: null, allowedDomainIds: null });
    await withApp(session, async (request) => {
      await seedTwoDomains(request, child.id);
      await setAllowed(child.id, { allowedWorldIds: null, allowedDomainIds: ["motor"] });
      const res = await request("GET", `/api/learn-and-play/projection?childId=${child.id}`);
      expect(res.status).toBe(200);
      expect((res.json.projections as unknown[]).length).toBe(1);
      expect(domainIdsIn(res.json)).toEqual(["motor"]);
    });
  });

  it("R2: allowedDomainIds [] omits every projection", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setAllowed(child.id, { allowedWorldIds: null, allowedDomainIds: null });
    await withApp(session, async (request) => {
      await seedTwoDomains(request, child.id);
      await setAllowed(child.id, { allowedWorldIds: null, allowedDomainIds: [] });
      const res = await request("GET", `/api/learn-and-play/projection?childId=${child.id}`);
      expect(res.status).toBe(200);
      expect(res.json.projections).toEqual([]);
      expect(domainIdsIn(res.json)).toEqual([]);
    });
  });
});

describe("R2: GET /api/learn-and-play/theme-resolution never returns a disallowed world", () => {
  async function putOverride(request: Request, childId: number, override: "dino_dig" | "train_station") {
    const put = await request("PUT", "/api/learn-and-play/theme-preference", { childId, override, version: 0 });
    expect(put.status).toBe(200);
  }

  it("R2: null allowedWorldIds → worldsAvailable true and the resolver's pick is unchanged", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setAllowed(child.id, { allowedWorldIds: null });
    await withApp(session, async (request) => {
      const res = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({ themeId: "train_station", source: "default", worldsAvailable: true });
    });
  });

  it("R2: an override for a disallowed world falls back to the first allowed world with source allowed_worlds", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await withApp(session, async (request) => {
      await putOverride(request, child.id, "dino_dig");
      await setAllowed(child.id, { allowedWorldIds: ["train_station"] });
      const res = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({ themeId: "train_station", source: "allowed_worlds", worldsAvailable: true });
    });
  });

  it("R2: a default pick for a disallowed world falls back to the allowed world with source allowed_worlds", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setAllowed(child.id, { allowedWorldIds: ["dino_dig"] });
    await withApp(session, async (request) => {
      const res = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({ themeId: "dino_dig", source: "allowed_worlds", worldsAvailable: true });
    });
  });

  it("R2: an allowed resolver pick keeps its original source", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await withApp(session, async (request) => {
      await putOverride(request, child.id, "dino_dig");
      await setAllowed(child.id, { allowedWorldIds: ["dino_dig"] });
      const res = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({ themeId: "dino_dig", source: "override", worldsAvailable: true });
    });
  });

  it("R2: allowedWorldIds [] → worldsAvailable false with a still-renderable themeId", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await setAllowed(child.id, { allowedWorldIds: [] });
    await withApp(session, async (request) => {
      const res = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
      expect(res.status).toBe(200);
      expect(res.json.worldsAvailable).toBe(false);
      expect(LAP_THEME_IDS as readonly unknown[]).toContain(res.json.themeId);
    });
  });
});

describe("R2: PATCH/GET /api/playtime/settings round-trips the null / [] sentinel", () => {
  it("R2: PATCH allowedWorldIds/allowedDomainIds null → GET returns null for both", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await withApp(session, async (request) => {
      const patch = await request("PATCH", "/api/playtime/settings", {
        childId: child.id,
        allowedWorldIds: null,
        allowedDomainIds: null,
      });
      expect(patch.status).toBe(200);
      expect(patch.json).toMatchObject({ allowedWorldIds: null, allowedDomainIds: null });
      const get = await request("GET", `/api/playtime/settings?childId=${child.id}`);
      expect(get.status).toBe(200);
      expect(get.json.allowedWorldIds).toBeNull();
      expect(get.json.allowedDomainIds).toBeNull();
    });
  });

  it("R2: PATCH allowedWorldIds/allowedDomainIds [] → GET returns [] for both (not widened to all)", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await withApp(session, async (request) => {
      const patch = await request("PATCH", "/api/playtime/settings", {
        childId: child.id,
        allowedWorldIds: [],
        allowedDomainIds: [],
      });
      expect(patch.status).toBe(200);
      const get = await request("GET", `/api/playtime/settings?childId=${child.id}`);
      expect(get.status).toBe(200);
      expect(get.json.allowedWorldIds).toEqual([]);
      expect(get.json.allowedDomainIds).toEqual([]);
    });
  });

  it("R2: a later partial PATCH of an unrelated field keeps the null sentinel", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await withApp(session, async (request) => {
      await request("PATCH", "/api/playtime/settings", { childId: child.id, allowedWorldIds: null, allowedDomainIds: [] });
      const patch = await request("PATCH", "/api/playtime/settings", { childId: child.id, soundEnabled: false });
      expect(patch.status).toBe(200);
      const get = await request("GET", `/api/playtime/settings?childId=${child.id}`);
      expect(get.json).toMatchObject({ allowedWorldIds: null, allowedDomainIds: [], soundEnabled: false });
    });
  });

  it("R2: switching from null back to a single-item list round-trips the list", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await withApp(session, async (request) => {
      await request("PATCH", "/api/playtime/settings", { childId: child.id, allowedWorldIds: null, allowedDomainIds: null });
      await request("PATCH", "/api/playtime/settings", {
        childId: child.id,
        allowedWorldIds: ["dino_dig"],
        allowedDomainIds: ["motor"],
      });
      const get = await request("GET", `/api/playtime/settings?childId=${child.id}`);
      expect(get.json).toMatchObject({ allowedWorldIds: ["dino_dig"], allowedDomainIds: ["motor"] });
    });
  });

  it("R2: PATCH with a non-array, non-null allowedWorldIds is rejected with 400", async () => {
    const { child, session } = await makeCaregiverWithChild();
    await withApp(session, async (request) => {
      const res = await request("PATCH", "/api/playtime/settings", { childId: child.id, allowedWorldIds: "all" });
      expect(res.status).toBe(400);
    });
  });

  it("R2: another family's caregiver cannot PATCH null (403) and the owner's settings are unchanged", async () => {
    const { child } = await makeCaregiverWithChild("owner");
    await setAllowed(child.id, { allowedWorldIds: [], allowedDomainIds: [] });
    const other = await makeCaregiver("other");
    await withApp({ id: other.id, email: other.email, name: other.name, role: "caregiver" }, async (request) => {
      const res = await request("PATCH", "/api/playtime/settings", {
        childId: child.id,
        allowedWorldIds: null,
        allowedDomainIds: null,
      });
      expect(res.status).toBe(403);
    });
    const row = await storage.getPlaytimeSettings(child.id);
    expect(row?.allowedWorldIds).toEqual([]);
    expect(row?.allowedDomainIds).toEqual([]);
  });
});

describe("R2: GET /api/playtime/settings/child-view exposes allowedDomainIds as null or the list", () => {
  function register(app: express.Express) {
    registerChildModeRoutes(app);
    registerPlaytimeSettingsRoutes(app);
  }

  it.each([
    ["null (all allowed)", null],
    ["[] (nothing allowed)", []],
    ["a single-item list", ["motor"]],
  ])("R2: child-view allowedDomainIds reflects %s", async (_label, allowedDomainIds) => {
    const user = await makeCaregiver("child-view");
    const child = await makeChild(user.id);
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      const patch = await request("PATCH", "/api/playtime/settings", { childId: child.id, allowedDomainIds }, cookie);
      expect(patch.status).toBe(200);
      const res = await request("GET", `/api/playtime/settings/child-view?childId=${child.id}`, undefined, cookie);
      expect(res.status).toBe(200);
      expect(res.json.allowedDomainIds).toEqual(allowedDomainIds);
    });
  });
});
