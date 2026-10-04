/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PLAYTIME_SETTINGS, type PlaytimeSettings } from "@shared/learn-and-play/playtimeSettings";
import { storage, resetStorageForTests } from "../storage";
import { recordPlaytimeEmptyAllowedList } from "../observability/metrics";
import { loadPlaytimeSettings } from "./loadPlaytimeSettings";

vi.mock("../observability/metrics", () => ({ recordPlaytimeEmptyAllowedList: vi.fn() }));

async function makeChild() {
  const user = await storage.createUser({
    email: `load-settings-${Date.now()}-${Math.random()}@ex.com`,
    passwordHash: "h",
    name: "C",
    role: "caregiver",
  });
  return storage.createChildProfile({
    userId: user.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
}

/** Persist a raw (possibly invalid) row, as an old schema or a manual edit could leave it. */
async function persistRaw(childId: number, over: Record<string, unknown>) {
  await storage.upsertPlaytimeSettings(childId, { ...DEFAULT_PLAYTIME_SETTINGS, ...over } as PlaytimeSettings);
}

describe("loadPlaytimeSettings (R3: unexpected empty allowed list is counted)", () => {
  beforeEach(() => {
    resetStorageForTests();
    vi.mocked(recordPlaytimeEmptyAllowedList).mockClear();
  });

  it("returns defaults (all allowed) and records nothing when no row exists", async () => {
    const child = await makeChild();
    const settings = await loadPlaytimeSettings(child.id);
    expect(settings.allowedWorldIds).toBeNull();
    expect(settings.allowedDomainIds).toBeNull();
    expect(recordPlaytimeEmptyAllowedList).not.toHaveBeenCalled();
  });

  it("does not count an intentional [] (the caregiver chose 'nothing allowed')", async () => {
    const child = await makeChild();
    await persistRaw(child.id, { allowedWorldIds: [], allowedDomainIds: [] });
    const settings = await loadPlaytimeSettings(child.id);
    expect(settings.allowedWorldIds).toEqual([]);
    expect(recordPlaytimeEmptyAllowedList).not.toHaveBeenCalled();
  });

  it("counts a non-empty list of only unknown ids that collapsed to [] (fail closed), per list", async () => {
    const child = await makeChild();
    await persistRaw(child.id, { allowedWorldIds: ["retired_world"], allowedDomainIds: ["no_such_domain"] });
    const settings = await loadPlaytimeSettings(child.id);
    expect(settings.allowedWorldIds).toEqual([]);
    expect(settings.allowedDomainIds).toEqual([]);
    expect(recordPlaytimeEmptyAllowedList).toHaveBeenCalledWith("worlds");
    expect(recordPlaytimeEmptyAllowedList).toHaveBeenCalledWith("domains");
  });

  it("does not count a list that keeps at least one known id", async () => {
    const child = await makeChild();
    await persistRaw(child.id, { allowedWorldIds: ["train_station", "retired_world"] });
    expect((await loadPlaytimeSettings(child.id)).allowedWorldIds).toEqual(["train_station"]);
    expect(recordPlaytimeEmptyAllowedList).not.toHaveBeenCalled();
  });
});
