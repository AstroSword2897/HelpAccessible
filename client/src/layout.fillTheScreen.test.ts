// V1-12 (docs/backlog/V1-12-fill-the-screen.md): every screen fills the device's visible screen. Full-height surfaces
// use the dynamic viewport height (100dvh), nothing uses 100vw, and page shells don't box content into a centre column.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const CLIENT_SRC = join(__dirname);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    if (!/\.(tsx?|css)$/.test(name) || /\.test\.tsx?$/.test(name)) return [];
    return [path];
  });
}

const read = (path: string) => readFileSync(join(CLIENT_SRC, path), "utf8");

describe("V1-12: every screen fills the device's screen", () => {
  it("uses no 100vh/100vw Tailwind screen classes (h-screen, min-h-screen, max-h-screen, w-screen)", () => {
    const offenders = sourceFiles(CLIENT_SRC).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/(?<![\w-])((?:min-|max-)?h-screen|w-screen)(?![\w-])/g)].map(
        (m) => `${relative(CLIENT_SRC, file)}: ${m[1]}`,
      ),
    );
    expect(offenders).toEqual([]);
  });

  it("follows every 100vh in CSS with a 100dvh line in the same rule", () => {
    const css = read("index.css");
    const rules = css.split("}").filter((rule) => rule.includes("100vh"));
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) {
      const vh = rule.match(/([\w-]+):\s*100vh;/);
      expect(vh, rule).not.toBeNull();
      expect(rule.indexOf(`${vh![1]}: 100dvh;`), rule).toBeGreaterThan(rule.indexOf(vh![0]));
    }
  });

  it("gives html, body and #root the full width and at least the visible height", () => {
    const css = read("index.css");
    const rule = css.match(/html,\s*body,\s*#root\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toMatch(/width:\s*100%;/);
    expect(rule![1]).toMatch(/min-height:\s*100dvh;/);
  });

  it("page shells don't box the page into a centre column", () => {
    const dashboard = read("components/layout/DashboardLayout.tsx");
    expect(dashboard).not.toMatch(/max-w-6xl/);
    expect(read("components/AuthShell.tsx")).not.toMatch(/mx-auto flex max-w-6xl/);
    expect(read("pages/Home.tsx")).not.toMatch(/mx-auto flex max-w-5xl/);
    expect(read("pages/Onboarding.tsx")).not.toMatch(/mx-auto max-w-lg/);
  });
});
