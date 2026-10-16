/** @vitest-environment node */
/**
 * AU-PLAY-05: the caregiver's customization boundaries survive a round trip through Postgres
 * (DatabaseStorage). The memory store kept them while the database writer dropped both fields, so
 * a caregiver who switched customization on read back "off" (review of PR #214).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";
import { DEFAULT_PLAYTIME_SETTINGS, normalizePlaytimeSettings } from "../../shared/learn-and-play/playtimeSettings";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

async function makeChild() {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const user = await storage.createUser({ email: `cust-${stamp}@example.com`, passwordHash: "h", name: "C", role: "caregiver" });
  return storage.createChildProfile({
    userId: user.id,
    name: `cust-${stamp}`,
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
}

describeSystem("playtime customization settings (Postgres)", () => {
  beforeAll(() => {
    process.env.NODE_ENV = "test";
    setStorageForTests(new DatabaseStorage());
  });
  afterAll(() => resetStorageForTests());

  it("a first save stores customizationEnabled and the allowed list", async () => {
    const child = await makeChild();
    await storage.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      customizationEnabled: true,
      allowedCustomizationIds: ["dino_dig.pennant"],
    });

    const read = normalizePlaytimeSettings(await storage.getPlaytimeSettings(child.id));
    expect(read.customizationEnabled).toBe(true);
    expect(read.allowedCustomizationIds).toEqual(["dino_dig.pennant"]);
  });

  it("an update overwrites both fields, including back to off and to 'all allowed' (null)", async () => {
    const child = await makeChild();
    await storage.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      customizationEnabled: true,
      allowedCustomizationIds: [],
    });
    expect(normalizePlaytimeSettings(await storage.getPlaytimeSettings(child.id)).allowedCustomizationIds).toEqual([]);

    await storage.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      customizationEnabled: false,
      allowedCustomizationIds: null,
    });
    const read = normalizePlaytimeSettings(await storage.getPlaytimeSettings(child.id));
    expect(read.customizationEnabled).toBe(false);
    expect(read.allowedCustomizationIds).toBeNull();
  });

  it("a row written before migration 073 reads as customization off", async () => {
    const child = await makeChild();
    await storage.upsertPlaytimeSettings(child.id, DEFAULT_PLAYTIME_SETTINGS);
    const row = await storage.getPlaytimeSettings(child.id);
    expect(row?.customizationEnabled).toBe(false);
    expect(normalizePlaytimeSettings(row).customizationEnabled).toBe(false);
  });
});
