/** @vitest-environment node */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests } from "../storage";
import { __resetLearnAndPlayMemoryForTests } from "./registerLearnAndPlayRoutes";
import { withApp } from "./learnAndPlayTestHarness";
import { runSyntheticJourney, seedSyntheticHousehold } from "./playtimeSyntheticActor";

describe("Playtime synthetic households (human-like)", () => {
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

  it("new caregiver onboards a child, leaves auto, and the kid hesitates", async () => {
    const household = await seedSyntheticHousehold("new_caregiver", false, 4);
    await withApp(household.session, async (request) => {
      const log = await runSyntheticJourney(request, household);
      expect(household.email).toMatch(/@synthetic\.auxel\.test$/);
      expect(log.kidRouteStatus).toBe(404);
      expect(household.child).not.toBeNull();
      expect(log.resolutions.some((r) => r.themeId === "train_station")).toBe(true);
      expect(log.taps.length).toBe(2);
      expect(log.taps.every((t) => t.firstResponseLatencyMs >= 700)).toBe(true);
      expect(log.taps[0]?.promptStepCount).toBeGreaterThanOrEqual(1);
      expect(log.rum.every((r) => r.trafficType === "synthetic")).toBe(true);
      expect(log.rum.every((r) => !("childId" in r))).toBe(true);
    });
  });

  it("returning caregiver pins Train, kid explores, then Dino is next activity only", async () => {
    const household = await seedSyntheticHousehold("returning", true, 8);
    await withApp(household.session, async (request) => {
      const log = await runSyntheticJourney(request, household);
      expect(log.pinnedTheme).toBe("train_station");
      expect(log.nextActivityTheme).toBe("dino_dig");
      expect(log.pinnedTheme).not.toBe(log.nextActivityTheme);
      expect(log.conflict409).toBe(true);
      expect(log.taps.some((t) => !t.correct)).toBe(true);
      expect(log.rum[0]?.themeId).toBe("train_station");
      expect(log.rum[1]?.themeId).toBe("dino_dig");
      expect(log.kidRouteStatus).toBe(404);
    });
  });

  it("power user IA affinity + auto fallthrough, tab-hide RUM stays synthetic", async () => {
    const household = await seedSyntheticHousehold("power_user", true, 2);
    await withApp(household.session, async (request) => {
      const log = await runSyntheticJourney(request, household);
      expect(log.resolutions[0]).toMatchObject({ themeId: "dino_dig", source: "ia_affinity" });
      expect(log.pinnedTheme).toBe("dino_dig");
      expect(log.rum.every((r) => r.fpsStatus === "abandoned")).toBe(true);
      expect(log.rum.every((r) => r.fps === undefined)).toBe(true);
      expect(log.rum.every((r) => r.trafficType === "synthetic")).toBe(true);

      const sneak = await request("POST", "/api/learn-and-play/rum", {
        ...log.rum[0],
        rumSessionId: "syn-rum-childid-forbidden",
        childId: household.child!.id,
      });
      expect(sneak.status).toBe(400);
    });
  });

  it("synthetic journeys never write household enrollment into STATUS", () => {
    const status = readFileSync(resolve("docs/PLAYTIME_STATUS.md"), "utf8");
    const enrollment = status.split("## Household caregiver-path enrollment")[1]?.split("## ")[0] ?? "";
    expect(enrollment).not.toMatch(/synthetic\.auxel\.test/);
    expect(enrollment).not.toMatch(/SU-PLAY-/);
    expect(enrollment).toMatch(/_none enrolled yet_/);
  });
});
