import { describe, expect, it } from "vitest";
import { syntheticEmail } from "../synthetics/email";
import {
  assertSyntheticMailbox,
  assertSyntheticRumSafe,
  buildSyntheticRum,
  chooseLikeKid,
  createRng,
  humanLatencyMs,
  scriptForPersona,
} from "./syntheticUsers";

describe("Playtime synthetic users", () => {
  it("maps each pool persona to a distinct human script", () => {
    const neu = scriptForPersona("new_caregiver", "SU-PLAY-001", 11);
    const ret = scriptForPersona("returning", "SU-PLAY-002", 11);
    const pwr = scriptForPersona("power_user", "SU-PLAY-003", 11);
    expect(neu.initialOverride).toBe("auto");
    expect(neu.kidStyle).toBe("hesitant");
    expect(ret.initialOverride).toBe("train_station");
    expect(ret.midSessionOverride).toBe("dino_dig");
    expect(pwr.iaWarmupLevel).toBe(2);
    expect(pwr.hideTab).toBe(true);
    expect(neu.caregiverThinkMs).toBeGreaterThanOrEqual(1500);
  });

  it("kids hesitate — latency is never an instant tap", () => {
    const rng = createRng(42);
    for (const style of ["hesitant", "steady", "exploratory"] as const) {
      for (let i = 0; i < 20; i++) {
        expect(humanLatencyMs(rng, style)).toBeGreaterThanOrEqual(700);
        expect(humanLatencyMs(rng, style)).toBeLessThan(5000);
      }
    }
  });

  it("exploratory kids miss often; steady kids usually hit", () => {
    const options = [
      { id: "cargo", label: "Train", correct: true },
      { id: "cloud", label: "Cloud", correct: false },
    ];
    const missRate = (style: "exploratory" | "steady") => {
      const rng = createRng(99);
      let wrong = 0;
      for (let i = 0; i < 80; i++) {
        if (!chooseLikeKid(options, style, rng).correct) wrong += 1;
      }
      return wrong / 80;
    };
    expect(missRate("exploratory")).toBeGreaterThan(0.35);
    expect(missRate("steady")).toBeLessThan(0.25);
  });

  it("RUM is always synthetic and never carries childId", () => {
    const script = scriptForPersona("returning", "SU-PLAY-002", 3);
    const rum = buildSyntheticRum({
      rumSessionId: "syn-rum-session-aa",
      themeId: "train_station",
      script,
      interactiveMs: 1900,
    });
    expect(rum.trafficType).toBe("synthetic");
    expect(rum).not.toHaveProperty("childId");
    expect(rum.interactiveMs).toBe(1900);
    assertSyntheticRumSafe(rum);
    assertSyntheticMailbox(syntheticEmail("SU-PLAY-002"));
    expect(() => assertSyntheticRumSafe({ ...rum, childId: 7 })).toThrow(/childId/);
    expect(() => assertSyntheticRumSafe({ ...rum, trafficType: "household" })).toThrow(/synthetic/);
  });

  it("tab-hide abandons FPS and omits a fake fps number", () => {
    const script = scriptForPersona("power_user", "SU-PLAY-003", 1);
    const rum = buildSyntheticRum({
      rumSessionId: "syn-rum-hidden-aa",
      themeId: "dino_dig",
      script,
      interactiveMs: 1400,
    });
    expect(rum.fpsStatus).toBe("abandoned");
    expect(rum.fps).toBeUndefined();
  });
});
