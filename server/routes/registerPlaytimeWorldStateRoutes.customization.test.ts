/** @vitest-environment node */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { DEFAULT_PLAYTIME_SETTINGS } from "@shared/learn-and-play/playtimeSettings";
import { CUSTOMIZATION_OPTION_IDS } from "@shared/learn-and-play/worldCustomization";
import { withApp } from "./playtimeWorldStateTestHarness";
import { withPlaytimeOn } from "../../test/support/playtimeOn";

// PLAY-OFF-1: these tests exercise Playtime itself, so they turn it on.
withPlaytimeOn();

const CUSTOMIZE = "/api/learn-and-play/world-state/customization";
const RESET = "/api/playtime/world-state/reset";
const WORLD = "/api/learn-and-play/world-state";

async function seedCaregiverChild() {
  const mem = storage as MemoryStorage;
  const caregiver = await mem.createUser({
    email: `progression-${Date.now()}-${Math.random()}@ex.com`,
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

function sessionFor(user: { id: number; email: string; name: string }) {
  return { id: user.id, email: user.email, name: user.name, role: "caregiver" as const };
}

describe("AU-PLAY-05 customization", () => {
  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => resetStorageForTests());

  async function enableCustomization(childId: number, allowed: string[] | null = null) {
    await (storage as MemoryStorage).upsertPlaytimeSettings(childId, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      customizationEnabled: true,
      allowedCustomizationIds: allowed,
    });
  }

  it("is off by default — nothing a child picks is stored until a caregiver opts in", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp(sessionFor(caregiver), async (request) => {
      const world = await request("GET", `${WORLD}?childId=${child.id}`);
      expect(world.json.customizationEnabled).toBe(false);
      expect(world.json.allowedCustomizationOptionIds).toEqual([]);

      const res = await request("POST", CUSTOMIZE, {
        childId: child.id,
        optionId: "dino_dig.pennant",
        valueId: "blue",
      });
      expect(res.status).toBe(403);
      expect((res.json.error as { code: string }).code).toBe("CUSTOMIZATION_DISABLED");
    });
    // The refusal came before any write: nothing was stored.
    expect(await storage.getPlaytimeWorldCustomization(child.id)).toBeNull();
  });

  it("a caregiver turning customization off later does not let a child change what is stored", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await enableCustomization(child.id);
    await (storage as MemoryStorage).setPlaytimeWorldCustomizationChoice(child.id, "dino_dig.pennant", "red");
    await (storage as MemoryStorage).upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      customizationEnabled: false,
      allowedCustomizationIds: null,
    });

    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("POST", CUSTOMIZE, { childId: child.id, optionId: "dino_dig.pennant", valueId: "blue" });
      expect(res.status).toBe(403);
    });
    expect((await storage.getPlaytimeWorldCustomization(child.id))?.choicesJson).toEqual({ "dino_dig.pennant": "red" });
  });

  it("a caregiver-enabled option can be chosen and persists", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await enableCustomization(child.id);

    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("POST", CUSTOMIZE, {
        childId: child.id,
        optionId: "dino_dig.pennant",
        valueId: "blue",
      });
      expect(res.status).toBe(200);
      expect((res.json.customizationChoices as Record<string, string>)["dino_dig.pennant"]).toBe("blue");
    });

    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("GET", `${WORLD}?childId=${child.id}`);
      expect((res.json.customizationChoices as Record<string, string>)["dino_dig.pennant"]).toBe("blue");
      expect(res.json.allowedCustomizationOptionIds).toEqual(CUSTOMIZATION_OPTION_IDS);
    });
  });

  it("an option outside the caregiver's allowed list is refused", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await enableCustomization(child.id, ["train_station.banner"]);

    await withApp(sessionFor(caregiver), async (request) => {
      const allowed = await request("POST", CUSTOMIZE, {
        childId: child.id,
        optionId: "train_station.banner",
        valueId: "teal",
      });
      expect(allowed.status).toBe(200);

      const refused = await request("POST", CUSTOMIZE, {
        childId: child.id,
        optionId: "dino_dig.pennant",
        valueId: "blue",
      });
      expect(refused.status).toBe(403);

      const world = await request("GET", `${WORLD}?childId=${child.id}`);
      expect(world.json.allowedCustomizationOptionIds).toEqual(["train_station.banner"]);
    });
    // The refused choice never reached storage; the allowed one did.
    expect((await storage.getPlaytimeWorldCustomization(child.id))?.choicesJson).toEqual({ "train_station.banner": "teal" });
  });

  it("an unknown preset value is rejected — only catalog values can be stored", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await enableCustomization(child.id);

    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("POST", CUSTOMIZE, {
        childId: child.id,
        optionId: "dino_dig.pennant",
        valueId: "<script>alert(1)</script>",
      });
      expect(res.status).toBe(400);
    });
    expect(await storage.getPlaytimeWorldCustomization(child.id)).toBeNull();
  });

  it("an unknown preset value leaves an earlier valid choice exactly as it was (raw stored row)", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await enableCustomization(child.id);
    await (storage as MemoryStorage).setPlaytimeWorldCustomizationChoice(child.id, "dino_dig.pennant", "red");

    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("POST", CUSTOMIZE, { childId: child.id, optionId: "dino_dig.pennant", valueId: "not-a-colour" });
      expect(res.status).toBe(400);
    });
    // Read from storage, not from the response: the response fills in defaults and would hide a bad value.
    expect((await storage.getPlaytimeWorldCustomization(child.id))?.choicesJson).toEqual({ "dino_dig.pennant": "red" });
  });

  it("is refused without a session, and stores nothing", async () => {
    const { child } = await seedCaregiverChild();
    await enableCustomization(child.id);

    await withApp(null, async (request) => {
      const res = await request("POST", CUSTOMIZE, { childId: child.id, optionId: "dino_dig.pennant", valueId: "blue" });
      expect(res.status).toBe(401);
    });
    expect(await storage.getPlaytimeWorldCustomization(child.id)).toBeNull();
  });

  it("is refused for another family's caregiver, and changes nothing", async () => {
    const { child } = await seedCaregiverChild();
    await enableCustomization(child.id);
    await (storage as MemoryStorage).setPlaytimeWorldCustomizationChoice(child.id, "dino_dig.pennant", "red");
    const other = await (storage as MemoryStorage).createUser({
      email: `other-customize-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "Other",
      role: "caregiver",
    } as Parameters<MemoryStorage["createUser"]>[0]);

    await withApp(sessionFor(other), async (request) => {
      const res = await request("POST", CUSTOMIZE, { childId: child.id, optionId: "dino_dig.pennant", valueId: "blue" });
      expect(res.status).toBe(403);
    });
    expect((await storage.getPlaytimeWorldCustomization(child.id))?.choicesJson).toEqual({ "dino_dig.pennant": "red" });
  });

  it("world state always returns a complete choice map, even with nothing stored", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("GET", `${WORLD}?childId=${child.id}`);
      expect(Object.keys(res.json.customizationChoices as object).sort()).toEqual(
        [...CUSTOMIZATION_OPTION_IDS].sort(),
      );
    });
  });
});

describe("AU-PLAY-05 reset", () => {
  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => resetStorageForTests());

  async function seedWorld(childId: number) {
    const mem = storage as MemoryStorage;
    await mem.upsertPlaytimeSettings(childId, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      customizationEnabled: true,
    });
    await mem.recordWorldProgressIfNew(childId, "train_station.dining_car");
    await mem.recordWorldProgressIfNew(childId, "train_station.passenger_car");
    await mem.setPlaytimeWorldCustomizationChoice(childId, "train_station.banner", "teal");
    await mem.setPlaytimeWorldVisit(childId, "train_station");
    await mem.recordWorldActivityIfNew(childId, "trial-kept-1", "train_station");
  }

  it("clears progression, customization and the visit pointer", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await seedWorld(child.id);

    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("POST", RESET, { childId: child.id });
      expect(res.status).toBe(200);
      expect(res.json.earnedItemIds).toEqual([]);
      expect(res.json.lastVisitedLocationId).toBeNull();
      expect((res.json.customizationChoices as Record<string, string>)["train_station.banner"]).toBe(
        "cream",
      );
    });
  });

  it("writes exactly one audit row naming the caregiver who did it", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await seedWorld(child.id);

    await withApp(sessionFor(caregiver), async (request) => {
      await request("POST", RESET, { childId: child.id });
    });

    expect(await (storage as MemoryStorage).countPlaytimeWorldResetAudit(child.id)).toBe(1);
    expect((storage as MemoryStorage).playtimeWorldResetAudits.filter((r) => r.childId === child.id)).toEqual([
      expect.objectContaining({ actorUserId: caregiver.id, priorItemCount: 2, priorCustomizationCount: 1 }),
    ]);
  });

  it("leaves trials and the activity ledger alone — clinical records are not world data", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await seedWorld(child.id);
    const realTrial = {
      trialId: `trial-reset-kept-${child.id}`,
      childId: child.id,
      domainId: "communication",
      subdomainId: "comm_request",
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
    };

    await withApp(sessionFor(caregiver), async (request) => {
      // A real trial through the real endpoint, not only a seeded ledger row.
      const posted = await request("POST", "/api/learn-and-play/trials", realTrial);
      expect(posted.status, JSON.stringify(posted.json)).toBe(201);
      expect((await request("POST", RESET, { childId: child.id })).status).toBe(200);
      // The trial is still held: resubmitting it is a duplicate, not a new record.
      const again = await request("POST", "/api/learn-and-play/trials", realTrial);
      expect(again.json).toMatchObject({ accepted: 0, deduped: 1 });
    });

    const counts = await (storage as MemoryStorage).getWorldActivityCountsByLocation(child.id);
    expect(counts.train_station).toBe(2);
  });

  it("the active world still reads playable straight after a reset, with a zeroed count", async () => {
    // computeReconciledWorldState force-adds the currently-resolved theme so a child is never
    // locked out of the world they are standing in. That is correct, and asserted here so an
    // empty-but-playable world is not mistaken for a failed reset.
    const { caregiver, child } = await seedCaregiverChild();
    await seedWorld(child.id);

    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("POST", RESET, { childId: child.id });
      expect(res.json.playableLocationIds).toContain("train_station");
      expect(res.json.earnedItemIds).toEqual([]);
    });
  });

  it("a caregiver cannot reset someone else's child", async () => {
    const { child } = await seedCaregiverChild();
    const other = await (storage as MemoryStorage).createUser({
      email: `other-reset-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "Other",
      role: "caregiver",
    } as Parameters<MemoryStorage["createUser"]>[0]);

    await seedWorld(child.id);

    await withApp(sessionFor(other), async (request) => {
      const res = await request("POST", RESET, { childId: child.id });
      expect(res.status).toBe(403);
    });
    expect(await (storage as MemoryStorage).countPlaytimeWorldResetAudit(child.id)).toBe(0);
    expect(await storage.getEarnedWorldItemIds(child.id)).toHaveLength(2);
    expect(await storage.getPlaytimeWorldCustomization(child.id)).not.toBeNull();
  });

  it("is refused without a session, and changes nothing", async () => {
    const { child } = await seedCaregiverChild();
    await seedWorld(child.id);
    await withApp(null, async (request) => {
      const res = await request("POST", RESET, { childId: child.id });
      expect(res.status).toBe(401);
    });
    expect(await (storage as MemoryStorage).countPlaytimeWorldResetAudit(child.id)).toBe(0);
    expect(await storage.getEarnedWorldItemIds(child.id)).toHaveLength(2);
    expect(await storage.getPlaytimeWorldVisit(child.id)).not.toBeNull();
  });
});
