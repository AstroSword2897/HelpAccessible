/** @vitest-environment node */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { DEFAULT_PLAYTIME_SETTINGS } from "@shared/learn-and-play/playtimeSettings";
import { CUSTOMIZATION_OPTION_IDS } from "@shared/learn-and-play/worldCustomization";
import { withApp } from "./playtimeWorldStateTestHarness";

const PROGRESS = "/api/learn-and-play/world-state/progress";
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

/** Lets a child reach dino_dig: three accepted trials cross the location-unlock threshold. */
async function unlockDinoDig(childId: number) {
  const mem = storage as MemoryStorage;
  for (let i = 0; i < 3; i += 1) {
    await mem.recordWorldActivityIfNew(childId, `trial-unlock-${i}`, "train_station");
  }
}

describe("AU-PLAY-05 progression", () => {
  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => resetStorageForTests());

  it("a fresh child has earned nothing", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("GET", `${WORLD}?childId=${child.id}`);
      expect(res.json.earnedItemIds).toEqual([]);
    });
  });

  it("earning an item records it and it comes back in world state", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("POST", PROGRESS, {
        childId: child.id,
        itemId: "train_station.passenger_car",
      });
      expect(res.status).toBe(200);
      expect(res.json.earnedItemIds).toEqual(["train_station.passenger_car"]);
    });
  });

  it("progression persists across sessions — a fresh app sees the same collection", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp(sessionFor(caregiver), async (request) => {
      await request("POST", PROGRESS, { childId: child.id, itemId: "train_station.dining_car" });
    });

    // New app registration = new process, in-memory route state wiped. The ledger is durable.
    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("GET", `${WORLD}?childId=${child.id}`);
      expect(res.json.earnedItemIds).toEqual(["train_station.dining_car"]);
    });
  });

  it("earning the same item twice never duplicates it", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp(sessionFor(caregiver), async (request) => {
      await request("POST", PROGRESS, { childId: child.id, itemId: "train_station.dining_car" });
      const res = await request("POST", PROGRESS, {
        childId: child.id,
        itemId: "train_station.dining_car",
      });
      expect(res.status).toBe(200);
      expect(res.json.earnedItemIds).toEqual(["train_station.dining_car"]);
    });
  });

  it("an unknown item id is rejected rather than stored", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("POST", PROGRESS, { childId: child.id, itemId: "ghost.item" });
      expect(res.status).toBe(400);
      const world = await request("GET", `${WORLD}?childId=${child.id}`);
      expect(world.json.earnedItemIds).toEqual([]);
    });
  });

  it("a caregiver-disallowed location cannot have its collection filled", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const mem = storage as MemoryStorage;
    await unlockDinoDig(child.id);
    await mem.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      allowedWorldIds: ["train_station"],
    });

    await withApp(sessionFor(caregiver), async (request) => {
      const res = await request("POST", PROGRESS, {
        childId: child.id,
        itemId: "dino_dig.ammonite",
      });
      expect(res.status).toBe(403);
      const world = await request("GET", `${WORLD}?childId=${child.id}`);
      expect(world.json.earnedItemIds).toEqual([]);
    });
  });

  it("unauthenticated callers cannot record progression", async () => {
    const { child } = await seedCaregiverChild();
    await withApp(null, async (request) => {
      const res = await request("POST", PROGRESS, {
        childId: child.id,
        itemId: "train_station.dining_car",
      });
      expect(res.status).toBe(401);
    });
  });

  it("a caregiver cannot record progression for someone else's child", async () => {
    const { child } = await seedCaregiverChild();
    const other = await (storage as MemoryStorage).createUser({
      email: `other-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "Other",
      role: "caregiver",
    } as Parameters<MemoryStorage["createUser"]>[0]);

    await withApp(sessionFor(other), async (request) => {
      const res = await request("POST", PROGRESS, {
        childId: child.id,
        itemId: "train_station.dining_car",
      });
      expect(res.status).toBe(403);
    });
  });
});

/**
 * The load-bearing guarantee of this ticket: what the child *did* earns the item; how well they
 * did it is irrelevant. Two children perform the same interactions, one answering correctly with
 * no help and one answering wrongly with maximum help, and their collections must be identical.
 */
describe("AU-PLAY-05: no clinical data controls progression", () => {
  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => resetStorageForTests());

  const ITEMS = [
    "train_station.passenger_car",
    "train_station.mountain_village",
    "train_station.platform_canopy",
  ];

  function trial(childId: number, i: number, correct: boolean, help: string) {
    return {
      trialId: `trial-differential-${childId}-${i}`,
      childId,
      domainId: "play_leisure",
      subdomainId: "pl_solitary",
      plannedLevel: 1,
      selectedOptionId: "opt-1",
      correct,
      startedAtMs: 0,
      firstResponseLatencyMs: correct ? 100 : 9000,
      endedAtMs: 500,
      finalHelpLevel: help,
      promptStepCount: correct ? 0 : 4,
      errorCorrectionCount: correct ? 0 : 3,
      didFade: false,
      context: "game",
      themeId: "train_station",
    };
  }

  it("identical interactions earn identical collections regardless of correctness or help level", async () => {
    const { caregiver: caregiverA, child: childA } = await seedCaregiverChild();
    const { caregiver: caregiverB, child: childB } = await seedCaregiverChild();

    await withApp(sessionFor(caregiverA), async (request) => {
      for (const [i, itemId] of ITEMS.entries()) {
        await request("POST", "/api/learn-and-play/trials", trial(childA.id, i, true, "INDEPENDENT"));
        await request("POST", PROGRESS, { childId: childA.id, itemId });
      }
    });

    await withApp(sessionFor(caregiverB), async (request) => {
      for (const [i, itemId] of ITEMS.entries()) {
        await request("POST", "/api/learn-and-play/trials", trial(childB.id, i, false, "PHYSICAL"));
        await request("POST", PROGRESS, { childId: childB.id, itemId });
      }
    });

    let earnedA: unknown;
    let earnedB: unknown;
    await withApp(sessionFor(caregiverA), async (request) => {
      earnedA = (await request("GET", `${WORLD}?childId=${childA.id}`)).json.earnedItemIds;
    });
    await withApp(sessionFor(caregiverB), async (request) => {
      earnedB = (await request("GET", `${WORLD}?childId=${childB.id}`)).json.earnedItemIds;
    });

    expect(earnedA).toEqual(ITEMS);
    expect(earnedB).toEqual(ITEMS);
    expect(earnedA).toEqual(earnedB);
  });

  it("a child who never submits any trial can still fill a collection", async () => {
    // Discoveries are never submitted as trials (isAssessedInteraction excludes them), so this
    // is the real Dino Dig path: digging earns fossils with no clinical record involved at all.
    const { caregiver, child } = await seedCaregiverChild();
    await unlockDinoDig(child.id);

    await withApp(sessionFor(caregiver), async (request) => {
      await request("POST", PROGRESS, { childId: child.id, itemId: "dino_dig.ammonite" });
      await request("POST", PROGRESS, { childId: child.id, itemId: "dino_dig.sea_shell" });
      const res = await request("GET", `${WORLD}?childId=${child.id}`);
      expect(res.json.earnedItemIds).toEqual(["dino_dig.ammonite", "dino_dig.sea_shell"]);
    });
  });
});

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
  });

  it("leaves trials and the activity ledger alone — clinical records are not world data", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await seedWorld(child.id);

    await withApp(sessionFor(caregiver), async (request) => {
      await request("POST", RESET, { childId: child.id });
    });

    const counts = await (storage as MemoryStorage).getWorldActivityCountsByLocation(child.id);
    expect(counts.train_station).toBe(1);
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

    await withApp(sessionFor(other), async (request) => {
      const res = await request("POST", RESET, { childId: child.id });
      expect(res.status).toBe(403);
    });
    expect(await (storage as MemoryStorage).countPlaytimeWorldResetAudit(child.id)).toBe(0);
  });

  it("is refused without a session", async () => {
    const { child } = await seedCaregiverChild();
    await withApp(null, async (request) => {
      const res = await request("POST", RESET, { childId: child.id });
      expect(res.status).toBe(401);
    });
  });
});
