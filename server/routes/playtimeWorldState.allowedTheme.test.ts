/** @vitest-environment node */
/**
 * Review finding (AU-PLAY-02 1b): world-state must agree with /theme-resolution. When the
 * resolver's pick is a disallowed world, the world the child is actually placed in is the first
 * allowed one, and world-state must show that one as playable, never the disallowed pick.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { DEFAULT_PLAYTIME_SETTINGS, type PlaytimeSettings } from "@shared/learn-and-play/playtimeSettings";
import { __resetLearnAndPlayMemoryForTests } from "./registerLearnAndPlayRoutes";
import { withApp } from "./playtimeWorldStateTestHarness";
import { withPlaytimeOn } from "../../test/support/playtimeOn";

// PLAY-OFF-1: these tests exercise Playtime itself, so they turn it on.
withPlaytimeOn();

async function makeCaregiverWithChild() {
  const user = await storage.createUser({
    email: `ws-allowed-${Date.now()}-${Math.random()}@ex.com`,
    passwordHash: "h",
    name: "C",
    role: "caregiver",
  });
  const child = await storage.createChildProfile({
    userId: user.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  return { user, child };
}

describe("world-state respects allowed worlds for the active theme", () => {
  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => {
    resetStorageForTests();
    __resetLearnAndPlayMemoryForTests();
  });

  it("a disallowed override is never unlocked or playable; the first allowed world is", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await storage.putLapThemePreference({
      childId: child.id,
      override: "dino_dig",
      expectedVersion: 0,
      actorUserId: user.id,
      actorRole: "caregiver",
    });
    await storage.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      allowedWorldIds: ["train_station"],
    } as PlaytimeSettings);

    await withApp(user, async (request) => {
      const res = await request("GET", `/api/learn-and-play/world-state?childId=${child.id}`);
      expect(res.status).toBe(200);
      expect(res.json.unlockedLocationIds).not.toContain("dino_dig");
      expect(res.json.playableLocationIds).toEqual(["train_station"]);
      expect((res.json.locationStates as Record<string, string>).train_station).toBe("playable");
      expect((res.json.locationStates as Record<string, string>).dino_dig).toBe("unavailable");
    });
  });

  it("with no worlds allowed, nothing is playable", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await storage.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      allowedWorldIds: [],
    } as PlaytimeSettings);

    await withApp(user, async (request) => {
      const res = await request("GET", `/api/learn-and-play/world-state?childId=${child.id}`);
      expect(res.status).toBe(200);
      expect(res.json.playableLocationIds).toEqual([]);
      expect(Object.values(res.json.locationStates as Record<string, string>).every((s) => s === "unavailable")).toBe(true);
    });
  });
});
