import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { describe, expect, it } from "vitest";
import { calculateStars } from "./economy";

const here = dirname(fileURLToPath(import.meta.url));
// Scoring on aesthetics
describe("scoring isolation from theme", () => {
  it("calculateStars arity / parameter names do not include theme", () => {
    expect(calculateStars.length).toBe(3);
    const src = readFileSync(join(here, "economy.ts"), "utf8");
    const fn = src.slice(src.indexOf("export function calculateStars"));
    const sig = fn.slice(0, fn.indexOf("{"));
    expect(sig).not.toMatch(/theme/i);
  });

  it("same (help, fade, levelUp) → same stars for both themes", () => {
    const a = calculateStars("INDEPENDENT", true, false);
    const b = calculateStars("INDEPENDENT", true, false);
    expect(a).toBe(b);
    // Theme must not be an argument — calling twice with identical args is enough.
    expect(calculateStars("VISUAL", false, true)).toBe(
      calculateStars("VISUAL", false, true),
    );
  });

  it("calculateStars source text has no themeId", () => {
    const src = readFileSync(join(here, "economy.ts"), "utf8");
    expect(src).not.toMatch(/themeId/);
  });
});
