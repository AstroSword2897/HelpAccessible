import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../MemoryStorage";

async function makeChild(store: MemoryStorage, suffix: string) {
  const user = await store.createUser({
    email: `progress-${suffix}-${Date.now()}-${Math.random()}@ex.com`,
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

describe("memory playtimeWorldProgress", () => {
  it("records a newly earned item and reads it back", async () => {
    const store = new MemoryStorage();
    const { child } = await makeChild(store, "a");

    expect(await store.recordWorldProgressIfNew(child.id, "dino_dig.ammonite")).toBe(true);
    expect(await store.getEarnedWorldItemIds(child.id)).toEqual(["dino_dig.ammonite"]);
  });

  it("earning the same item twice is a no-op, not an error or a duplicate", async () => {
    const store = new MemoryStorage();
    const { child } = await makeChild(store, "b");

    expect(await store.recordWorldProgressIfNew(child.id, "dino_dig.ammonite")).toBe(true);
    expect(await store.recordWorldProgressIfNew(child.id, "dino_dig.ammonite")).toBe(false);
    expect(await store.getEarnedWorldItemIds(child.id)).toEqual(["dino_dig.ammonite"]);
  });

  it("collections are isolated across children", async () => {
    const store = new MemoryStorage();
    const { child: a } = await makeChild(store, "c1");
    const { child: b } = await makeChild(store, "c2");

    await store.recordWorldProgressIfNew(a.id, "dino_dig.ammonite");
    await store.recordWorldProgressIfNew(b.id, "train_station.dining_car");

    expect(await store.getEarnedWorldItemIds(a.id)).toEqual(["dino_dig.ammonite"]);
    expect(await store.getEarnedWorldItemIds(b.id)).toEqual(["train_station.dining_car"]);
  });

  it("customization merges choices rather than replacing the whole map", async () => {
    const store = new MemoryStorage();
    const { child } = await makeChild(store, "d");

    await store.setPlaytimeWorldCustomizationChoice(child.id, "dino_dig.pennant", "blue");
    await store.setPlaytimeWorldCustomizationChoice(child.id, "train_station.banner", "teal");
    const row = await store.getPlaytimeWorldCustomization(child.id);

    expect(row?.choicesJson).toEqual({ "dino_dig.pennant": "blue", "train_station.banner": "teal" });
  });

  it("re-choosing the same option overwrites just that option", async () => {
    const store = new MemoryStorage();
    const { child } = await makeChild(store, "e");

    await store.setPlaytimeWorldCustomizationChoice(child.id, "dino_dig.pennant", "blue");
    await store.setPlaytimeWorldCustomizationChoice(child.id, "dino_dig.pennant", "yellow");
    const row = await store.getPlaytimeWorldCustomization(child.id);

    expect(row?.choicesJson).toEqual({ "dino_dig.pennant": "yellow" });
  });

  it("reset clears progression, customization and the visit pointer, and audits the actor", async () => {
    const store = new MemoryStorage();
    const { user, child } = await makeChild(store, "f");

    await store.recordWorldProgressIfNew(child.id, "dino_dig.ammonite");
    await store.recordWorldProgressIfNew(child.id, "dino_dig.sea_shell");
    await store.setPlaytimeWorldCustomizationChoice(child.id, "dino_dig.pennant", "blue");
    await store.setPlaytimeWorldVisit(child.id, "dino_dig");

    const result = await store.resetPlaytimeWorld(child.id, user.id);

    expect(result).toEqual({ priorItemCount: 2, priorCustomizationCount: 1 });
    expect(await store.getEarnedWorldItemIds(child.id)).toEqual([]);
    expect(await store.getPlaytimeWorldCustomization(child.id)).toBeNull();
    expect(await store.getPlaytimeWorldVisit(child.id)).toBeNull();
    expect(await store.countPlaytimeWorldResetAudit(child.id)).toBe(1);
    // The row itself names who reset and what was removed, not just that a reset happened.
    expect(store.playtimeWorldResetAudits.filter((r) => r.childId === child.id)).toEqual([
      expect.objectContaining({ actorUserId: user.id, priorItemCount: 2, priorCustomizationCount: 1 }),
    ]);
  });

  it("reset never touches another child's world", async () => {
    const store = new MemoryStorage();
    const { user, child: a } = await makeChild(store, "g1");
    const { child: b } = await makeChild(store, "g2");

    await store.recordWorldProgressIfNew(a.id, "dino_dig.ammonite");
    await store.recordWorldProgressIfNew(b.id, "dino_dig.ammonite");

    await store.resetPlaytimeWorld(a.id, user.id);

    expect(await store.getEarnedWorldItemIds(a.id)).toEqual([]);
    expect(await store.getEarnedWorldItemIds(b.id)).toEqual(["dino_dig.ammonite"]);
  });

  it("refuses a reset with no actor — a destructive write is never anonymous", async () => {
    const store = new MemoryStorage();
    const { child } = await makeChild(store, "h");

    await expect(store.resetPlaytimeWorld(child.id, 0)).rejects.toThrow(
      "playtime_world_reset_actor_required",
    );
    expect(await store.countPlaytimeWorldResetAudit(child.id)).toBe(0);
  });
});
