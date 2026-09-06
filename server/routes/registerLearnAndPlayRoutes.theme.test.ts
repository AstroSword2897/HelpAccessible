/** @vitest-environment node */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { __resetLearnAndPlayMemoryForTests } from "./registerLearnAndPlayRoutes";
import { withApp } from "./learnAndPlayTestHarness";

describe("learn-and-play theme routes", () => {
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

  it("unauthenticated → 401", async () => {
    await withApp(null, async (request) => {
      const res = await request("GET", "/api/learn-and-play/theme-resolution?childId=1");
      expect(res.status).toBe(401);
    });
  });

  it("other caregiver child → 403", async () => {
    const owner = await storage.createUser({
      email: `owner-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "Owner",
      role: "caregiver",
    });
    const other = await storage.createUser({
      email: `other-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "Other",
      role: "caregiver",
    });
    const child = await storage.createChildProfile({
      userId: owner.id,
      name: "c",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
    await withApp(
      { id: other.id, email: other.email, name: other.name, role: "caregiver" },
      async (request) => {
        const res = await request(
          "GET",
          `/api/learn-and-play/theme-resolution?childId=${child.id}`,
        );
        expect(res.status).toBe(403);
      },
    );
  });

  it("no row → train + default + version 0; PUT dino then GET; no-op audit; conflict; auto resume", async () => {
    const user = await storage.createUser({
      email: `theme-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "Theme",
      role: "caregiver",
    });
    const child = await storage.createChildProfile({
      userId: user.id,
      name: "c",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
    const session = { id: user.id, email: user.email, name: user.name, role: "caregiver" };

    await withApp(session, async (request) => {
      const get0 = await request(
        "GET",
        `/api/learn-and-play/theme-resolution?childId=${child.id}`,
      );
      expect(get0.status).toBe(200);
      expect(get0.json).toMatchObject({
        themeId: "train_station",
        source: "default",
        version: 0,
        kidPreference: null,
      });

      const put = await request("PUT", "/api/learn-and-play/theme-preference", {
        childId: child.id,
        override: "dino_dig",
        version: 0,
      });
      expect(put.status).toBe(200);
      expect(put.json).toMatchObject({
        override: "dino_dig",
        version: 1,
        changed: true,
        resolved: { themeId: "dino_dig", source: "override" },
      });

      const get1 = await request(
        "GET",
        `/api/learn-and-play/theme-resolution?childId=${child.id}`,
      );
      expect(get1.json).toMatchObject({
        themeId: "dino_dig",
        source: "override",
        version: 1,
      });

      const auditsBefore = await storage.countLapThemePrefAudit(child.id);
      const noop = await request("PUT", "/api/learn-and-play/theme-preference", {
        childId: child.id,
        override: "dino_dig",
        version: 1,
      });
      expect(noop.json).toMatchObject({ changed: false, version: 1 });
      expect(await storage.countLapThemePrefAudit(child.id)).toBe(auditsBefore);

      const conflict = await request("PUT", "/api/learn-and-play/theme-preference", {
        childId: child.id,
        override: "train_station",
        version: 0,
      });
      expect(conflict.status).toBe(409);

      const auto = await request("PUT", "/api/learn-and-play/theme-preference", {
        childId: child.id,
        override: "auto",
        version: 1,
      });
      expect(auto.status).toBe(200);
      const get2 = await request(
        "GET",
        `/api/learn-and-play/theme-resolution?childId=${child.id}`,
      );
      expect(get2.json).toMatchObject({
        themeId: "train_station",
        source: "default",
        override: "auto",
      });
    });
  });

  it("kid POST path is not registered", async () => {
    const user = await storage.createUser({
      email: `kidpath-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "K",
      role: "caregiver",
    });
    await withApp(
      { id: user.id, email: user.email, name: user.name, role: "caregiver" },
      async (request) => {
        const res = await request("POST", "/api/learn-and-play/theme-preference/kid", {
          childId: 1,
          preference: "dino_dig",
        });
        expect(res.status).toBe(404);
      },
    );
  });

  it("synthetic theme contract: PUT dino → GET dino; activity themeId matches", async () => {
    const { resolveActivityDefinition, buildQuestMetadata } = await import(
      "@shared/learn-and-play"
    );
    const user = await storage.createUser({
      email: `contract-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "C",
      role: "caregiver",
    });
    const child = await storage.createChildProfile({
      userId: user.id,
      name: "c",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
    const session = { id: user.id, email: user.email, name: user.name, role: "caregiver" };

    await withApp(session, async (request) => {
      const put = await request("PUT", "/api/learn-and-play/theme-preference", {
        childId: child.id,
        override: "dino_dig",
        version: 0,
      });
      expect(put.status).toBe(200);
      const get = await request(
        "GET",
        `/api/learn-and-play/theme-resolution?childId=${child.id}`,
      );
      expect(get.json.themeId).toBe("dino_dig");
      const themeId = get.json.themeId as "dino_dig";
      const activity = resolveActivityDefinition({
        domainId: "communication",
        subdomainId: "comm_request",
        level: 1,
        themeId,
      });
      const quest = buildQuestMetadata({
        domainId: "communication",
        subdomainId: "comm_request",
        plannedLevel: 1,
        helpLevel: "INDEPENDENT",
        themeId,
      });
      expect(activity.interaction.prompt).toContain("dig");
      expect(activity.interaction.options.some((o) => o.image?.includes("dino_dig"))).toBe(
        true,
      );
      expect(quest.themeLabel).toBe("Dino Dig");
      expect(quest.title).toContain("Dino Dig");

      const rum = await request("POST", "/api/learn-and-play/rum", {
        rumSessionId: "rum-theme-contract-1",
        themeId: "dino_dig",
        visualVariant: "css_fallback",
        uaClass: "desktop",
        viewport: "1024x768",
        dpr: 2,
        trafficType: "synthetic",
        interactiveStatus: "ok",
        fpsStatus: "ok",
        interactiveMs: 120,
        fps: 45,
      });
      expect(rum.status).toBe(200);
      expect(rum.json).toMatchObject({ ok: true });

      const rejected = await request("POST", "/api/learn-and-play/rum", {
        childId: child.id,
        rumSessionId: "rum-theme-contract-bad",
        themeId: "dino_dig",
        visualVariant: "css_fallback",
        uaClass: "desktop",
        viewport: "1024x768",
        dpr: 2,
        trafficType: "synthetic",
        interactiveStatus: "ok",
        fpsStatus: "ok",
      });
      expect(rejected.status).toBe(400);
    });
  });
});
