import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../MemoryStorage";

async function makeChild(store: MemoryStorage, suffix: string) {
  const user = await store.createUser({
    email: `world-${suffix}-${Date.now()}-${Math.random()}@ex.com`,
    passwordHash: "h",
    name: "Caregiver",
    role: "caregiver",
  });
  const child = await store.createChildProfile({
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

describe("memory playtimeWorldActivityLedger", () => {
  it("records a new (childId, trialId) pair and counts it by location", async () => {
    const store = new MemoryStorage();
    const { child } = await makeChild(store, "a");

    const inserted = await store.recordWorldActivityIfNew(child.id, "trial-1", "train_station");
    expect(inserted).toBe(true);

    const counts = await store.getWorldActivityCountsByLocation(child.id);
    expect(counts.train_station).toBe(1);
  });

  it("a duplicate (childId, trialId) is a true no-op, not an error, and does not double-count", async () => {
    const store = new MemoryStorage();
    const { child } = await makeChild(store, "b");

    const first = await store.recordWorldActivityIfNew(child.id, "trial-dup", "dino_dig");
    const second = await store.recordWorldActivityIfNew(child.id, "trial-dup", "dino_dig");
    expect(first).toBe(true);
    expect(second).toBe(false);

    const counts = await store.getWorldActivityCountsByLocation(child.id);
    expect(counts.dino_dig).toBe(1);
  });

  it("counts are isolated across children", async () => {
    const store = new MemoryStorage();
    const { child: childA } = await makeChild(store, "c1");
    const { child: childB } = await makeChild(store, "c2");

    await store.recordWorldActivityIfNew(childA.id, "a-1", "train_station");
    await store.recordWorldActivityIfNew(childA.id, "a-2", "train_station");
    await store.recordWorldActivityIfNew(childB.id, "b-1", "dino_dig");

    expect((await store.getWorldActivityCountsByLocation(childA.id)).train_station).toBe(2);
    expect((await store.getWorldActivityCountsByLocation(childB.id)).dino_dig).toBe(1);
    expect((await store.getWorldActivityCountsByLocation(childB.id)).train_station).toBeUndefined();
  });

  it("the same trialId string for two different children counts independently (uniqueness is per-child)", async () => {
    const store = new MemoryStorage();
    const { child: childA } = await makeChild(store, "d1");
    const { child: childB } = await makeChild(store, "d2");

    const forA = await store.recordWorldActivityIfNew(childA.id, "shared-trial-id", "train_station");
    const forB = await store.recordWorldActivityIfNew(childB.id, "shared-trial-id", "train_station");
    expect(forA).toBe(true);
    expect(forB).toBe(true);
  });

  it("playtime world visit: starts null, sets, and updates a singleton row per child", async () => {
    const store = new MemoryStorage();
    const { child } = await makeChild(store, "e");

    expect(await store.getPlaytimeWorldVisit(child.id)).toBeNull();

    const set = await store.setPlaytimeWorldVisit(child.id, "train_station");
    expect(set.lastVisitedLocationId).toBe("train_station");

    const updated = await store.setPlaytimeWorldVisit(child.id, "dino_dig");
    expect(updated.lastVisitedLocationId).toBe("dino_dig");

    const cleared = await store.setPlaytimeWorldVisit(child.id, null);
    expect(cleared.lastVisitedLocationId).toBeNull();
  });
});
