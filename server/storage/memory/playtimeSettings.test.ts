import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../MemoryStorage";
import { DEFAULT_PLAYTIME_SETTINGS } from "@shared/learn-and-play/playtimeSettings";

async function makeChild(store: MemoryStorage, suffix: string) {
  const user = await store.createUser({
    email: `pts-settings-${suffix}-${Date.now()}-${Math.random()}@ex.com`,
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

describe("memory playtimeSettings", () => {
  it("starts null, creates then updates a singleton row per child", async () => {
    const store = new MemoryStorage();
    const { child } = await makeChild(store, "a");

    expect(await store.getPlaytimeSettings(child.id)).toBeNull();

    const created = await store.upsertPlaytimeSettings(child.id, DEFAULT_PLAYTIME_SETTINGS);
    expect(created.allowedWorldIds).toEqual(DEFAULT_PLAYTIME_SETTINGS.allowedWorldIds);
    expect(created.childId).toBe(child.id);

    const updated = await store.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      allowedWorldIds: ["train_station"],
      sessionDurationMinutes: 20,
    });
    expect(updated.id).toBe(created.id);
    expect(updated.allowedWorldIds).toEqual(["train_station"]);
    expect(updated.sessionDurationMinutes).toBe(20);

    const fetched = await store.getPlaytimeSettings(child.id);
    expect(fetched?.sessionDurationMinutes).toBe(20);
  });

  it("rows for different children never bleed into each other", async () => {
    const store = new MemoryStorage();
    const { child: childA } = await makeChild(store, "b1");
    const { child: childB } = await makeChild(store, "b2");

    await store.upsertPlaytimeSettings(childA.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      allowedWorldIds: ["dino_dig"],
    });

    expect(await store.getPlaytimeSettings(childB.id)).toBeNull();
    expect((await store.getPlaytimeSettings(childA.id))?.allowedWorldIds).toEqual(["dino_dig"]);
  });
});
