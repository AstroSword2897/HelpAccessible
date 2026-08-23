import { describe, expect, it } from "vitest";
import {
  applyQuietMode,
  applyQuietModeAction,
  captureDefaultQuietBaseline,
  restoreQuietMode,
  quietModeCssVars,
} from "./quietMode";
import { SafetyPolicyViolation } from "./errors";

describe("quietMode", () => {
  it("applyQuietMode always sets moreWordsPathVisible true", () => {
    const delta = applyQuietMode("baseline-1");
    expect(delta.moreWordsPathVisible).toBe(true);
    expect(delta.visualDensity).toBe("reduced");
    expect(delta.animationsEnabled).toBe(false);
    expect(delta.nonessentialAudio).toBe("muted");
    expect(delta.touchTargetScale).toBe(1.25);
    expect(delta.symbolSetSize).toBe("top12");
    expect(delta.foregroundFunctionalSupport).toBe(true);
  });

  it("QUIET_MODE_EXACT_RESTORE: restoreQuietMode returns an exact copy of baseline", () => {
    const baseline = captureDefaultQuietBaseline("b1", "2026-08-22T00:00:00.000Z");
    const restored = restoreQuietMode(baseline);
    expect(restored).toEqual(baseline);
    expect(restored).not.toBe(baseline);
  });

  it("rejects non-allowlisted actions", () => {
    expect(() => applyQuietModeAction("hide_vocabulary", "b1")).toThrow(SafetyPolicyViolation);
  });

  it("restore_baseline action returns null for caller to restore", () => {
    expect(applyQuietModeAction("restore_baseline", "b1")).toBeNull();
  });

  it("quietModeCssVars scales touch targets", () => {
    const vars = quietModeCssVars(applyQuietMode("b1"));
    expect(vars["--touch-min"]).toBe("80px");
    expect(vars["--motion-duration"]).toBe("0ms");
  });
});
