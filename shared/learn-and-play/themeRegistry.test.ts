import { describe, expect, it } from "vitest";
import {
  coerceLapThemeId,
  FALLBACK_THEME_ID,
  isLapThemeId,
  LAP_THEME_IDS,
  themeLabel,
} from "./themeRegistry";

describe("themeRegistry", () => {
  it("has exactly two theme IDs", () => {
    expect(LAP_THEME_IDS.length).toBe(2);
    expect(LAP_THEME_IDS).toEqual(["train_station", "dino_dig"]);
  });

  it("isLapThemeId and themeLabel", () => {
    expect(isLapThemeId("train_station")).toBe(true);
    expect(isLapThemeId("default")).toBe(false);
    expect(themeLabel("train_station")).toBe("Train Station");
    expect(themeLabel("dino_dig")).toBe("Dino Dig");
  });

  it("isLapThemeId rejects non-string input", () => {
    expect(isLapThemeId(undefined)).toBe(false);
    expect(isLapThemeId(null)).toBe(false);
    expect(isLapThemeId(7)).toBe(false);
    expect(isLapThemeId({ themeId: "dino_dig" })).toBe(false);
  });

  it("coerceLapThemeId keeps valid IDs and falls back for everything else", () => {
    expect(coerceLapThemeId("dino_dig")).toBe("dino_dig");
    expect(coerceLapThemeId("train_station")).toBe("train_station");
    // "default" is a resolution source, never a theme ID.
    expect(coerceLapThemeId("default")).toBe(FALLBACK_THEME_ID);
    expect(coerceLapThemeId("")).toBe(FALLBACK_THEME_ID);
    expect(coerceLapThemeId(undefined)).toBe(FALLBACK_THEME_ID);
    expect(coerceLapThemeId({})).toBe(FALLBACK_THEME_ID);
  });
});
