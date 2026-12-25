/** @vitest-environment node */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { DEFAULT_PLAYTIME_SETTINGS } from "@shared/learn-and-play/playtimeSettings";
import { __resetLearnAndPlayMemoryForTests } from "./registerLearnAndPlayRoutes";
import { api } from "@shared/routes";
import { withApp } from "./playtimeWorldStateTestHarness";
import { withPlaytimeOn } from "../../test/support/playtimeOn";

// PLAY-OFF-1: these tests exercise Playtime itself, so they turn it on.
withPlaytimeOn();

async function seedCaregiverChild() {
  const mem = storage as MemoryStorage;
  const caregiver = await mem.createUser({
    email: `world-route-${Date.now()}-${Math.random()}@ex.com`,
    passwordHash: "h",
    name: "Caregiver",
    role: "caregiver",
  } as Parameters<MemoryStorage["createUser"]>[0]);
  const child = await mem.createChildProfile({
    userId: caregiver.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  });
  return { caregiver, child };
}

function sessionFor(user: { id: number; email: string; name: string }, role: "caregiver" | "therapist" = "caregiver") {
  return { id: user.id, email: user.email, name: user.name, role };
}

function trialPayload(opts: {
  trialId: string;
  themeId: "train_station" | "dino_dig";
  childId: number;
  domainId?: string;
  subdomainId?: string;
  correct?: boolean;
  finalHelpLevel?: "INDEPENDENT" | "VISUAL" | "VERBAL" | "MODEL" | "PHYSICAL";
}) {
  return {
    trialId: opts.trialId,
    childId: opts.childId,
    domainId: opts.domainId ?? "communication",
    subdomainId: opts.subdomainId ?? "comm_request",
    plannedLevel: 1,
    selectedOptionId: "opt-1",
    correct: opts.correct ?? true,
    startedAtMs: 0,
    firstResponseLatencyMs: 100,
    endedAtMs: 500,
    finalHelpLevel: opts.finalHelpLevel ?? "INDEPENDENT",
    promptStepCount: 0,
    errorCorrectionCount: 0,
    didFade: false,
    context: "game",
    themeId: opts.themeId,
  };
}

describe("playtime world-state routes", () => {
  beforeAll(() => {
    mswServer.close();
  });

  afterAll(() => {
    mswServer.listen({ onUnhandledRequest: "error" });
  });

  beforeEach(() => {
    resetStorageForTests();
  });

  it("unauthenticated -> 401 on GET and POST /visit", async () => {
    await withApp(null, async (request) => {
      expect((await request("GET", "/api/learn-and-play/world-state?childId=1")).status).toBe(401);
      expect(
        (await request("POST", "/api/learn-and-play/world-state/visit", { childId: 1, locationId: null }))
          .status,
      ).toBe(401);
    });
  });

  it("wrong-owner caregiver -> 403", async () => {
    const { child } = await seedCaregiverChild();
    const other = (await (storage as MemoryStorage).createUser({
      email: `world-other-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "Other",
      role: "caregiver",
    } as Parameters<MemoryStorage["createUser"]>[0]));
    await withApp(sessionFor(other), async (request) => {
      const res = await request("GET", `/api/learn-and-play/world-state?childId=${child.id}`);
      expect(res.status).toBe(403);
    });
  });

  it("fresh child: only train_station unlocked, zero activity", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("GET", `/api/learn-and-play/world-state?childId=${child.id}`);
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({
        completedActivityCount: 0,
        unlockedLocationIds: ["train_station"],
        unlockedObjectIds: [],
        lastVisitedLocationId: null,
      });
    });
  });

  it("response has exactly the documented twelve keys", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("GET", `/api/learn-and-play/world-state?childId=${child.id}`);
      expect(Object.keys(res.json).sort()).toEqual(
        [
          "completedActivityCount",
          "countsByLocation",
          "lastVisitedLocationId",
          "locationStates",
          "playableLocationIds",
          "sensoryControls",
          "unlockedLocationIds",
          "unlockedObjectIds",
          "earnedItemIds",
          "customizationChoices",
          "customizationEnabled",
          "allowedCustomizationOptionIds",
        ].sort(),
      );
    });
  });

  it("sensoryControls reflects the caregiver's PlaytimeSettings", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp(sessionFor(caregiver), async (request) => {
      const fresh = await request("GET", `/api/learn-and-play/world-state?childId=${child.id}`);
      expect(fresh.json.sensoryControls).toEqual({
        sensoryIntensity: "standard",
        reducedMotion: false,
        soundEnabled: true,
      });
    });

    const mem = storage as MemoryStorage;
    await mem.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      sensoryIntensity: "calm",
      reducedMotion: true,
      soundEnabled: false,
    });

    await withApp(sessionFor(caregiver), async (request) => {
      const updated = await request("GET", `/api/learn-and-play/world-state?childId=${child.id}`);
      expect(updated.json.sensoryControls).toEqual({
        sensoryIntensity: "calm",
        reducedMotion: true,
        soundEnabled: false,
      });
    });
  });

  it("locationStates distinguishes locked-with-progress (allowed, not yet earned) from unavailable (disallowed)", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp(sessionFor(caregiver), async (request) => {
      // Fresh child, default settings: dino_dig is allowed but not yet earned.
      const fresh = await request("GET", `/api/learn-and-play/world-state?childId=${child.id}`);
      expect(fresh.json.locationStates).toMatchObject({
        train_station: "playable",
        dino_dig: "locked-with-progress",
      });
    });

    const mem = storage as MemoryStorage;
    await mem.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      allowedWorldIds: ["train_station"],
    });

    await withApp(sessionFor(caregiver), async (request) => {
      const restricted = await request("GET", `/api/learn-and-play/world-state?childId=${child.id}`);
      expect(restricted.json.locationStates).toMatchObject({
        train_station: "playable",
        dino_dig: "unavailable",
      });
    });
  });

  it("after 3 accepted trials, dino_dig unlocks and counts are correct", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp(sessionFor(caregiver), async (request) => {
      for (let i = 0; i < 3; i += 1) {
        const res = await request("POST", "/api/learn-and-play/trials", {
          ...trialPayload({ trialId: `trial-t-${i}`, themeId: "train_station", childId: child.id }),
        });
        expect(res.status).toBe(201);
      }
      const world = await request("GET", `/api/learn-and-play/world-state?childId=${child.id}`);
      expect(world.json.completedActivityCount).toBe(3);
      expect(world.json.unlockedLocationIds).toEqual(
        expect.arrayContaining(["train_station", "dino_dig"]),
      );
      expect((world.json.countsByLocation as Record<string, number>).train_station).toBe(3);
    });
  });

  it("resubmitting the same trialId does not double-count", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp(sessionFor(caregiver), async (request) => {
      const payload = trialPayload({ trialId: "trial-dup-0001", themeId: "train_station", childId: child.id });
      await request("POST", "/api/learn-and-play/trials", payload);
      await request("POST", "/api/learn-and-play/trials", payload);
      const world = await request("GET", `/api/learn-and-play/world-state?childId=${child.id}`);
      expect(world.json.completedActivityCount).toBe(1);
    });
  });

  it("simulated restart: clearing the in-memory trial map and replaying an old trialId still does not double-count", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp(sessionFor(caregiver), async (request) => {
      const payload = trialPayload({ trialId: "trial-replay-01", themeId: "train_station", childId: child.id });
      await request("POST", "/api/learn-and-play/trials", payload);

      // Simulate a process restart: the in-memory trialById/trialsByChild dedup maps are wiped,
      // but the durable world-activity ledger (backed by MemoryStorage here, Postgres in prod)
      // is untouched — this is exactly what makes the ledger, not trialById, the real guarantee.
      __resetLearnAndPlayMemoryForTests();

      const replay = await request("POST", "/api/learn-and-play/trials", payload);
      expect(replay.status).toBe(201); // trialById sees it as "new" again — that's expected/fine

      const world = await request("GET", `/api/learn-and-play/world-state?childId=${child.id}`);
      expect(world.json.completedActivityCount).toBe(1);
    });
  });

  it("route-level differential test: wildly different clinical trial fields never change world state", async () => {
    const { caregiver: caregiverA, child: childA } = await seedCaregiverChild();
    const { caregiver: caregiverB, child: childB } = await seedCaregiverChild();

    await withApp(sessionFor(caregiverA), async (request) => {
      await request("POST", "/api/learn-and-play/trials", {
        ...trialPayload({ trialId: "trial-boring-01", themeId: "train_station", childId: childA.id }),
        correct: true,
        finalHelpLevel: "INDEPENDENT",
      });
      await request("POST", "/api/learn-and-play/trials", {
        ...trialPayload({ trialId: "trial-boring-02", themeId: "dino_dig", childId: childA.id }),
        correct: true,
        finalHelpLevel: "INDEPENDENT",
      });
    });
    await withApp(sessionFor(caregiverB), async (request) => {
      await request("POST", "/api/learn-and-play/trials", {
        ...trialPayload({ trialId: "trial-wild-0001", themeId: "train_station", childId: childB.id }),
        correct: false,
        finalHelpLevel: "PHYSICAL",
      });
      await request("POST", "/api/learn-and-play/trials", {
        ...trialPayload({ trialId: "trial-wild-0002", themeId: "dino_dig", childId: childB.id }),
        correct: false,
        finalHelpLevel: "PHYSICAL",
      });
    });

    await withApp(sessionFor(caregiverA), async (request) => {
      const worldA = await request("GET", `/api/learn-and-play/world-state?childId=${childA.id}`);
      expect(worldA.json.countsByLocation).toEqual({ train_station: 1, dino_dig: 1 });
      expect(worldA.json.unlockedObjectIds).toBeDefined();
    });
    await withApp(sessionFor(caregiverB), async (request) => {
      const worldB = await request("GET", `/api/learn-and-play/world-state?childId=${childB.id}`);
      expect(worldB.json.countsByLocation).toEqual({ train_station: 1, dino_dig: 1 });
    });
  });

  it("playableLocationIds excludes a location disallowed by the caregiver even though it's child-unlocked", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const mem = storage as MemoryStorage;
    for (let i = 0; i < 3; i += 1) {
      await mem.recordWorldActivityIfNew(child.id, `trial-t-${i}`, "train_station");
    }
    await mem.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      allowedWorldIds: ["train_station"],
    });
    await withApp(sessionFor(caregiver), async (request) => {
      const world = await request("GET", `/api/learn-and-play/world-state?childId=${child.id}`);
      expect(world.json.unlockedLocationIds).toEqual(
        expect.arrayContaining(["train_station", "dino_dig"]),
      );
      expect(world.json.playableLocationIds).not.toContain("dino_dig");
    });
  });

  it("lastVisitedLocationId returns null after the caregiver revokes a previously-visited world", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const mem = storage as MemoryStorage;
    for (let i = 0; i < 3; i += 1) {
      await mem.recordWorldActivityIfNew(child.id, `trial-v-${i}`, "train_station");
    }
    await withApp(sessionFor(caregiver), async (request) => {
      const visit = await request("POST", "/api/learn-and-play/world-state/visit", {
        childId: child.id,
        locationId: "dino_dig",
      });
      expect(visit.status).toBe(200);
      expect(visit.json.lastVisitedLocationId).toBe("dino_dig");
    });

    await mem.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      allowedWorldIds: ["train_station"],
    });

    await withApp(sessionFor(caregiver), async (request) => {
      const world = await request("GET", `/api/learn-and-play/world-state?childId=${child.id}`);
      expect(world.json.lastVisitedLocationId).toBeNull();
    });
  });

  it("POST /visit rejects a non-playable, non-null location and accepts null unconditionally", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp(sessionFor(caregiver), async (request) => {
      const rejected = await request("POST", "/api/learn-and-play/world-state/visit", {
        childId: child.id,
        locationId: "dino_dig",
      });
      expect(rejected.status).toBe(403);

      const cleared = await request("POST", "/api/learn-and-play/world-state/visit", {
        childId: child.id,
        locationId: null,
      });
      expect(cleared.status).toBe(200);
      expect(cleared.json.lastVisitedLocationId).toBeNull();
    });
  });

  it("POST /visit accepts a playable location and persists it", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("POST", "/api/learn-and-play/world-state/visit", {
        childId: child.id,
        locationId: "train_station",
      });
      expect(res.status).toBe(200);
      expect(res.json.lastVisitedLocationId).toBe("train_station");
    });
  });

  it("with Learn & Play switched off, every world-state route, reset included, is 404 FEATURE_DISABLED", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const prev = process.env.ENABLE_LEARN_AND_PLAY;
    process.env.ENABLE_LEARN_AND_PLAY = "0";
    try {
      await withApp(sessionFor(caregiver), async (request) => {
        const calls: Array<[string, string, unknown?]> = [
          ["GET", `/api/learn-and-play/world-state?childId=${child.id}`],
          ["POST", "/api/learn-and-play/world-state/visit", { childId: child.id, locationId: null }],
          ["POST", "/api/learn-and-play/world-state/progress", { childId: child.id, itemId: "train_station.dining_car" }],
          ["POST", "/api/learn-and-play/world-state/customization", { childId: child.id, optionId: "dino_dig.pennant", valueId: "red" }],
          ["POST", "/api/playtime/world-state/reset", { childId: child.id }],
        ];
        for (const [method, path, body] of calls) {
          const res = await request(method, path, body);
          expect(res.status, path).toBe(404);
          expect((res.json.error as { code?: string } | undefined)?.code, path).toBe("FEATURE_DISABLED");
        }
      });
    } finally {
      if (prev === undefined) delete process.env.ENABLE_LEARN_AND_PLAY;
      else process.env.ENABLE_LEARN_AND_PLAY = prev;
    }
    expect(await storage.countPlaytimeWorldResetAudit(child.id)).toBe(0);
  });

  it("every 403 body matches the documented 403 schema (plain and coded errors)", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const other = await (storage as MemoryStorage).createUser({
      email: `world-403-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "Other",
      role: "caregiver",
    } as Parameters<MemoryStorage["createUser"]>[0]);
    const routes = api.learnAndPlayWorldState;

    // Coded: customization is off by default (CUSTOMIZATION_DISABLED).
    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("POST", routes.customization.path, { childId: child.id, optionId: "dino_dig.pennant", valueId: "red" });
      expect(res.status).toBe(403);
      expect(routes.customization.responses[403].safeParse(res.json).success, JSON.stringify(res.json)).toBe(true);
    });
    // Plain: a location the child can't play yet.
    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("POST", routes.visit.path, { childId: child.id, locationId: "dino_dig" });
      expect(res.status).toBe(403);
      expect(routes.visit.responses[403].safeParse(res.json).success, JSON.stringify(res.json)).toBe(true);
    });
    // Another family's caregiver, on every write route.
    await withApp(sessionFor(other), async (request) => {
      for (const [route, body] of [
        [routes.visit, { childId: child.id, locationId: null }],
        [routes.progress, { childId: child.id, itemId: "train_station.dining_car" }],
        [routes.customization, { childId: child.id, optionId: "dino_dig.pennant", valueId: "red" }],
        [routes.reset, { childId: child.id }],
      ] as const) {
        const res = await request("POST", route.path, body);
        expect(res.status, route.path).toBe(403);
        expect(route.responses[403].safeParse(res.json).success, `${route.path} ${JSON.stringify(res.json)}`).toBe(true);
      }
    });
    // Coded: Playtime switched off for this child (PLAYTIME_DISABLED).
    await storage.updateChildProfile(child.id, { playtimeEnabled: false });
    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("POST", routes.progress.path, { childId: child.id, itemId: "train_station.dining_car" });
      expect(res.status).toBe(403);
      expect(routes.progress.responses[403].safeParse(res.json).success, JSON.stringify(res.json)).toBe(true);
    });
  });
});
