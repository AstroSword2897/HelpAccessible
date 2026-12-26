/** @vitest-environment node */
import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "tokens.css"), "utf8");
const block = (selector: string) => {
  const start = css.indexOf(`${selector} {`);
  return start < 0 ? "" : css.slice(start, css.indexOf("}", start));
};

describe("UI refresh tokens (docs/UI_REFRESH.md)", () => {
  it("defines the area colours, press depth, radii and type scale", () => {
    for (const token of ["--area-talk", "--area-play", "--area-care", "--area-guidance", "--press-depth", "--radius-card", "--radius-hero", "--type-display-1", "--type-body"]) {
      expect(css).toContain(`${token}:`);
    }
  });

  it("Calm has no press depth, and pressables never move under Calm or reduced motion", () => {
    expect(block(".tier-calm")).toMatch(/--press-depth:\s*0(px)?;/);
    expect(css).toMatch(/\.tier-calm \.ui-pressable[^{]*\{[^}]*transform:\s*none/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*\.ui-pressable[^{]*\{[^}]*transform:\s*none/);
  });

  it("has no keyframe animation or infinite loop (no flashing)", () => {
    expect(css).not.toMatch(/@keyframes|infinite/);
  });
});
