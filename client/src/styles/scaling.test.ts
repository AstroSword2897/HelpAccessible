/**
 * docs/UI_REFRESH.md "Scaling to the window size": with uiRefresh on (a tier-* class on <html>), the root font size
 * follows the window. This reads the rule from tokens.css and evaluates it, so the test checks the shipped CSS.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(__dirname, "tokens.css"), "utf8");
const BASE_PX = 16;

function fluidRule(): string {
  const block = css.match(/html\[class\*="tier-"\]\s*\{([^}]*)\}/);
  if (!block) throw new Error('no html[class*="tier-"] rule in tokens.css');
  const size = block[1]!.match(/font-size:\s*([^;]+);/);
  if (!size) throw new Error("the rule sets no font-size");
  return size[1]!.trim();
}

/** Evaluates clamp(Arem, min(Brem + Cvw, Drem + Evh), Frem) for a window size. */
function rootPx(width: number, height: number): number {
  const m = fluidRule().match(
    /^clamp\(([\d.]+)rem,\s*min\(([\d.]+)rem \+ ([\d.]+)vw,\s*([\d.]+)rem \+ ([\d.]+)vh\),\s*([\d.]+)rem\)$/,
  );
  if (!m) throw new Error(`unexpected font-size form: ${fluidRule()}`);
  const [lo, a, vw, b, vh, hi] = m.slice(1).map(Number) as [number, number, number, number, number, number];
  const byWidth = a * BASE_PX + (vw * width) / 100;
  const byHeight = b * BASE_PX + (vh * height) / 100;
  return Math.min(Math.max(lo * BASE_PX, Math.min(byWidth, byHeight)), hi * BASE_PX);
}

describe("fluid root size (uiRefresh only)", () => {
  it("applies only under a tier class, which exists only when uiRefresh is on", () => {
    expect(css).toMatch(/html\[class\*="tier-"\]\s*\{[^}]*font-size/);
    expect(css).not.toMatch(/(^|\n)\s*(html|:root)\s*\{[^}]*font-size/);
  });

  it.each([
    [390, 844, 16],
    [820, 1180, 16],
    [1180, 820, 16],
    [1280, 900, 16],
  ])("%ix%i stays at %ipx, so phones and tablets are unchanged", (w, h, px) => {
    expect(rootPx(w, h)).toBeCloseTo(px, 1);
  });

  it.each([
    [1920, 1080, 17.3],
    [2560, 1440, 20],
  ])("%ix%i grows to about %ipx", (w, h, px) => {
    expect(rootPx(w, h)).toBeCloseTo(px, 1);
  });

  it("uses the more limiting side: a wide but short window does not grow", () => {
    expect(rootPx(2560, 900)).toBeCloseTo(16, 1);
  });

  it("never goes below 16px (64px targets) or above 20px, at any size", () => {
    for (let w = 320; w <= 3840; w += 160) {
      for (let h = 480; h <= 2160; h += 120) {
        const px = rootPx(w, h);
        expect(px).toBeGreaterThanOrEqual(16);
        expect(px).toBeLessThanOrEqual(20);
      }
    }
  });
});

describe("child tablet stays put (uiRefresh only)", () => {
  it("clips the polka layers while the tablet is open, so the page is no taller than the window", () => {
    expect(css).toMatch(/html\[class\*="tier-"\] \.polka-root:has\(\.child-tablet-surface\)\s*\{[^}]*overflow-y:\s*clip/);
  });
});
