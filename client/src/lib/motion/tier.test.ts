import { describe, expect, it } from "vitest";
import { resolveMotionTier, type MotionTierInputs } from "./tier";

const base: MotionTierInputs = {
  prefersReducedMotion: false,
  quietMode: false,
  profileTheme: "playful",
  sensoryIntensity: null,
};
const tier = (over: Partial<MotionTierInputs>) => resolveMotionTier({ ...base, ...over });

describe("resolveMotionTier: the most restrictive signal wins (docs/UI_REFRESH.md)", () => {
  it("is Standard with no signals, and when Playtime settings are unavailable", () => {
    expect(tier({})).toBe("standard");
    expect(tier({ sensoryIntensity: "standard" })).toBe("standard");
    expect(tier({ profileTheme: undefined })).toBe("standard");
  });

  it("is Lively only for sensoryIntensity high", () => {
    expect(tier({ sensoryIntensity: "high" })).toBe("lively");
  });

  it.each([
    ["reduced motion", { prefersReducedMotion: true }],
    ["Quiet Mode", { quietMode: true }],
    ["calm profile theme", { profileTheme: "calm" }],
    ["calm sensory intensity", { sensoryIntensity: "calm" as const }],
  ])("%s forces Calm, even when the caregiver chose high", (_label, signal) => {
    expect(tier(signal)).toBe("calm");
    expect(tier({ ...signal, sensoryIntensity: (signal as Partial<MotionTierInputs>).sensoryIntensity ?? "high" })).toBe("calm");
  });

  it("an unknown intensity value is treated as Standard, never Lively", () => {
    expect(tier({ sensoryIntensity: "loud" as never })).toBe("standard");
  });
});
