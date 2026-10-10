/** @vitest-environment node */
/**
 * V1-5: the app must not stop people zooming (WCAG 2.2 SC 1.4.4). Fails if the viewport meta in
 * client/index.html limits scaling again.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const html = fs.readFileSync(path.resolve(__dirname, "index.html"), "utf8");
const viewport = /<meta\s+name="viewport"\s+content="([^"]*)"/i.exec(html)?.[1] ?? null;

describe("client/index.html viewport (V1-5)", () => {
  it("is responsive", () => {
    expect(viewport).toMatch(/width=device-width/);
  });

  it("never limits zoom", () => {
    expect(viewport).not.toMatch(/maximum-scale/i);
    expect(viewport).not.toMatch(/minimum-scale/i);
    expect(viewport).not.toMatch(/user-scalable\s*=\s*(no|0)/i);
  });
});
