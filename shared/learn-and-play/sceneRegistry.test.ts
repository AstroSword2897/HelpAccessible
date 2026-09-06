import { describe, expect, it } from "vitest";
import { resolveSceneLayers, PRIORITY_DOMAINS } from "./sceneRegistry";
import { LAP_THEME_IDS } from "./themeRegistry";

describe("sceneRegistry", () => {
  it("maps priority domains to distinct midgrounds", () => {
    for (const themeId of LAP_THEME_IDS) {
      const mids = new Set(
        PRIORITY_DOMAINS.map((d) => resolveSceneLayers(themeId, d).mid),
      );
      expect(mids.size).toBe(PRIORITY_DOMAINS.length);
      for (const d of PRIORITY_DOMAINS) {
        expect(resolveSceneLayers(themeId, d).mid).toContain(`/scenes/${d}/mid.svg`);
      }
    }
  });

  it("falls back to theme background mid for other domains", () => {
    const layers = resolveSceneLayers("train_station", "daily_living");
    expect(layers.mid).toBe("/assets/themes/train_station/layers/mid.svg");
  });
});
