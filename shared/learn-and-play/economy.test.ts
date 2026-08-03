import { describe, expect, it } from "vitest";
import { STAR_ECONOMY, calculateStars } from "./economy";
import { HELP_BASE_STARS, HELP_LEVELS } from "./mapping";
import { LAP_THEME_IDS } from "./interestThemeMap";

describe("calculateStars", () => {
  it("covers help × didFade × isLevelUp grid", () => {
    for (const help of HELP_LEVELS) {
      for (const didFade of [false, true]) {
        for (const isLevelUp of [false, true]) {
          const expected =
            HELP_BASE_STARS[help] +
            (didFade ? STAR_ECONOMY.promptFadeBonus : 0) +
            (isLevelUp ? STAR_ECONOMY.levelUpBonus : 0);
          expect(calculateStars(help, didFade, isLevelUp)).toBe(expected);
        }
      }
    }
  });

  it("awards VISUAL + fade + level-up as 4+1+25", () => {
    expect(calculateStars("VISUAL", true, true)).toBe(30);
  });

  it("is theme-neutral (theme cannot alter scoring)", () => {
    const expected = calculateStars("VERBAL", true, false);
    for (const _theme of LAP_THEME_IDS) {
      // Theme is intentionally not a calculateStars argument.
      expect(calculateStars("VERBAL", true, false)).toBe(expected);
    }
  });
});
