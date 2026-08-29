import { afterEach, describe, expect, it } from "vitest";
import {
  applyQuietMode,
  captureDefaultQuietBaseline,
  restoreQuietMode,
} from "@shared/learn-and-play/play-comm";
import {
  clearQuietModePersisted,
  loadQuietModePersisted,
  quietModeStorageKey,
  saveQuietModePersisted,
} from "./quietModePersist";

describe("quietModePersist", () => {
  afterEach(() => {
    clearQuietModePersisted(7);
  });

  it("QUIET_MODE_EXACT_RESTORE: persisted baseline restores exactly", () => {
    const baseline = captureDefaultQuietBaseline("b-restore", "2026-08-23T00:00:00.000Z");
    const delta = applyQuietMode(baseline.id);
    saveQuietModePersisted(7, { active: true, baseline, delta });
    const loaded = loadQuietModePersisted(7);
    expect(loaded?.active).toBe(true);
    expect(loaded?.delta).toEqual(delta);
    const restored = restoreQuietMode(loaded!.baseline);
    expect(restored).toEqual(baseline);
    expect(quietModeStorageKey(7)).toBe("auxel_lap_v1:7:quiet_delta");
  });

  it("still loads a baseline saved under the legacy quiet_mode suffix", () => {
    const baseline = captureDefaultQuietBaseline("b-legacy", "2026-08-23T00:00:00.000Z");
    const delta = applyQuietMode(baseline.id);
    localStorage.setItem(
      "auxel_lap_v1:7:quiet_mode",
      JSON.stringify({ active: true, baseline, delta }),
    );
    const loaded = loadQuietModePersisted(7);
    expect(loaded?.active).toBe(true);
    expect(loaded?.delta).toEqual(delta);
  });
});
