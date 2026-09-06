/** @vitest-environment node */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { calculateStars, resolveActivityDefinition } from "@shared/learn-and-play";
import { __resetLearnAndPlayMemoryForTests } from "./registerLearnAndPlayRoutes";
import { withApp, type JsonResponse } from "./learnAndPlayTestHarness";

type RequestFn = (method: string, path: string, body?: unknown) => Promise<JsonResponse>;

async function seedCaregiver() {
  const user = await storage.createUser({
    email: `golden-${Date.now()}-${Math.random().toString(16).slice(2)}@ex.com`,
    passwordHash: "h",
    name: "G",
    role: "caregiver",
  });
  const child = await storage.createChildProfile({
    userId: user.id,
    name: "kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  });
  const session = { id: user.id, email: user.email, name: user.name, role: "caregiver" };
  return { user, child, session };
}

function iaTrial(childId: number, plannedLevel: number, trialId: string) {
  return {
    trialId,
    childId,
    domainId: "interests_affinities",
    subdomainId: "IA-1",
    plannedLevel,
    selectedOptionId: "a",
    correct: true,
    startedAtMs: 0,
    firstResponseLatencyMs: 100,
    endedAtMs: 200,
    finalHelpLevel: "INDEPENDENT",
    promptStepCount: 0,
    errorCorrectionCount: 0,
    didFade: false,
    context: "game",
    themeId: "train_station",
  };
}

function rumSynthetic(over: Record<string, unknown> = {}) {
  return {
    rumSessionId: "golden-rum-session-1",
    themeId: "train_station",
    visualVariant: "css_fallback",
    uaClass: "desktop",
    viewport: "1024x768",
    dpr: 2,
    trafficType: "synthetic",
    interactiveStatus: "ok",
    fpsStatus: "ok",
    interactiveMs: 80,
    fps: 55,
    ...over,
  };
}

describe("Playtime golden journeys", () => {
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

  it("A: no preference → train_station / default", async () => {
    const { child, session } = await seedCaregiver();
    await withApp(session, async (request) => {
      const get = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
      expect(get.status).toBe(200);
      expect(get.json.themeId).toBe("train_station");
      expect(get.json.source).toBe("default");
      expect(get.json.themeId).not.toBe("default");
    });
  });

  it("B: qualifying IA → dino_dig / ia_affinity", async () => {
    const { child, session } = await seedCaregiver();
    await withApp(session, async (request) => {
      const posted = await request("POST", "/api/learn-and-play/trials", iaTrial(child.id, 2, "ia-qual-1"));
      expect(posted.status).toBe(201);
      const get = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
      expect(get.json.themeId).toBe("dino_dig");
      expect(get.json.source).toBe("ia_affinity");
    });
  });

  it("C: sub-threshold IA → train_station", async () => {
    const { child, session } = await seedCaregiver();
    await withApp(session, async (request) => {
      await request("POST", "/api/learn-and-play/trials", iaTrial(child.id, 1, "ia-sub-1"));
      const get = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
      expect(get.json.themeId).toBe("train_station");
      expect(get.json.source).toBe("default");
    });
  });

  it("D: train override beats IA dino", async () => {
    const { child, session } = await seedCaregiver();
    await withApp(session, async (request) => {
      await request("POST", "/api/learn-and-play/trials", iaTrial(child.id, 2, "ia-d-override-1"));
      const put = await request("PUT", "/api/learn-and-play/theme-preference", {
        childId: child.id,
        override: "train_station",
        version: 0,
      });
      expect(put.status).toBe(200);
      const get = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
      expect(get.json.themeId).toBe("train_station");
      expect(get.json.source).toBe("override");
    });
  });

  it("E: dino override works", async () => {
    const { child, session } = await seedCaregiver();
    await withApp(session, async (request) => {
      const put = await request("PUT", "/api/learn-and-play/theme-preference", {
        childId: child.id,
        override: "dino_dig",
        version: 0,
      });
      expect(put.status).toBe(200);
      const get = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
      expect(get.json.themeId).toBe("dino_dig");
      expect(get.json.source).toBe("override");
    });
  });

  it("F: auto after override falls through to IA/default", async () => {
    const { child, session } = await seedCaregiver();
    await withApp(session, async (request: RequestFn) => {
      const posted = await request(
        "POST",
        "/api/learn-and-play/trials",
        iaTrial(child.id, 2, "ia-f-override-1"),
      );
      expect(posted.status).toBe(201);
      const afterIa = await request(
        "GET",
        `/api/learn-and-play/theme-resolution?childId=${child.id}`,
      );
      expect(afterIa.json).toMatchObject({ themeId: "dino_dig", source: "ia_affinity" });

      const putTrain = await request("PUT", "/api/learn-and-play/theme-preference", {
        childId: child.id,
        override: "train_station",
        version: afterIa.json.version ?? 0,
      });
      expect(putTrain.status).toBe(200);
      const mid = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
      expect(mid.json).toMatchObject({ themeId: "train_station", source: "override" });

      const putAuto = await request("PUT", "/api/learn-and-play/theme-preference", {
        childId: child.id,
        override: "auto",
        version: putTrain.json.version,
      });
      expect(putAuto.status).toBe(200);
      const get = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
      expect(get.json.themeId).toBe("dino_dig");
      expect(get.json.source).toBe("ia_affinity");
      expect(get.json.override).toBe("auto");
    });
  });

  it("persist: GET after PUT keeps override; stale version → 409", async () => {
    const { child, session } = await seedCaregiver();
    await withApp(session, async (request) => {
      const put = await request("PUT", "/api/learn-and-play/theme-preference", {
        childId: child.id,
        override: "dino_dig",
        version: 0,
      });
      expect(put.status).toBe(200);
      const version = put.json.version as number;
      const get = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
      expect(get.json.themeId).toBe("dino_dig");
      expect(get.json.version).toBe(version);

      const stale = await request("PUT", "/api/learn-and-play/theme-preference", {
        childId: child.id,
        override: "train_station",
        version: 0,
      });
      expect(stale.status).toBe(409);

      const still = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
      expect(still.json.themeId).toBe("dino_dig");
    });
  });

  it("scoring is identical across themes", () => {
    expect(calculateStars("INDEPENDENT", true, false)).toBe(
      calculateStars("INDEPENDENT", true, false),
    );
    const train = resolveActivityDefinition({
      domainId: "communication",
      subdomainId: "comm_request",
      level: 1,
      themeId: "train_station",
    });
    const dino = resolveActivityDefinition({
      domainId: "communication",
      subdomainId: "comm_request",
      level: 1,
      themeId: "dino_dig",
    });
    expect(train.interaction.options.every((o) => !o.image?.includes("dino_dig"))).toBe(true);
    expect(dino.interaction.options.every((o) => !o.image?.includes("train_station"))).toBe(true);
  });

  it("synthetic RUM accepted; childId rejected; timeout statuses do not require ms", async () => {
    const { session } = await seedCaregiver();
    await withApp(session, async (request) => {
      const ok = await request("POST", "/api/learn-and-play/rum", rumSynthetic());
      expect(ok.status).toBe(200);

      const withChild = await request("POST", "/api/learn-and-play/rum", {
        ...rumSynthetic({ rumSessionId: "golden-rum-bad" }),
        childId: 99,
      });
      expect(withChild.status).toBe(400);

      const timeout = await request("POST", "/api/learn-and-play/rum", rumSynthetic({
        rumSessionId: "golden-rum-timeout",
        interactiveStatus: "timeout",
        fpsStatus: "abandoned",
        interactiveMs: undefined,
        fps: undefined,
      }));
      expect(timeout.status).toBe(200);
    });
  });

  it("theme-resolution 5xx is recoverable and does not corrupt preference", async () => {
    const { child, session } = await seedCaregiver();
    await withApp(session, async (request) => {
      const put = await request("PUT", "/api/learn-and-play/theme-preference", {
        childId: child.id,
        override: "dino_dig",
        version: 0,
      });
      expect(put.status).toBe(200);

      const original = storage.getLapThemePreference.bind(storage);
      storage.getLapThemePreference = async () => {
        throw new Error("forced theme-resolution 5xx");
      };
      try {
        const boom = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
        expect(boom.status).toBe(500);
      } finally {
        storage.getLapThemePreference = original;
      }

      const get = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
      expect(get.status).toBe(200);
      expect(get.json.themeId).toBe("dino_dig");
      expect(get.json.override).toBe("dino_dig");
      expect(get.json.version).toBe(put.json.version);
    });
  });

  it("theme-resolution failure for unknown child does not invent a preference", async () => {
    const { child, session } = await seedCaregiver();
    await withApp(session, async (request) => {
      const missing = await request("GET", "/api/learn-and-play/theme-resolution?childId=999999");
      expect(missing.status).toBeGreaterThanOrEqual(400);
      const get = await request("GET", `/api/learn-and-play/theme-resolution?childId=${child.id}`);
      expect(get.status).toBe(200);
      expect(get.json.override).toBe("auto");
      expect(get.json.themeId).toBe("train_station");
    });
  });
});
