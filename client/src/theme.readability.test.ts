/** @vitest-environment node */
/**
 * docs/design/READABLE_TEXT.md (owner request 2026-12-08): every text colour in every theme reaches 4.6:1 on the
 * surfaces it sits on; small text is at least 13 px; grey text is never faded with opacity; nothing is under 12 px.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import tailwindConfig from "../../tailwind.config";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CSS = readFileSync(path.join(HERE, "index.css"), "utf8");
const MIN_RATIO = 4.6;

type Tokens = Record<string, string>;

function themeBlock(selector: string): Tokens {
  const start = CSS.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`theme block ${selector} not found`);
  const body = CSS.slice(start, CSS.indexOf("\n  }", start));
  return Object.fromEntries([...body.matchAll(/--([a-z-]+):\s*([\d.]+ [\d.]+% [\d.]+%)/g)].map((m) => [m[1], m[2]]));
}

function luminance(hsl: string): number {
  const [h, s, l] = hsl.split(" ").map((p) => parseFloat(p) / (p.endsWith("%") ? 100 : 360));
  const hue = (t: number) => {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const x = ((t % 1) + 1) % 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [hue(h + 1 / 3), hue(h), hue(h - 1 / 3)].map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const root = themeBlock(":root");
const THEMES: Record<string, Tokens> = {
  default: root,
  dark: { ...root, ...themeBlock(".dark") },
  calm: { ...root, ...themeBlock(".theme-calm") },
  playful: { ...root, ...themeBlock(".theme-playful") },
};

/** [text token, surface token]: every place a theme text colour is drawn on a theme surface. */
const TEXT_PAIRS: readonly [string, string][] = [
  ["foreground", "background"],
  ["foreground", "muted"],
  ["foreground", "card"],
  ["card-foreground", "card"],
  ["muted-foreground", "background"],
  ["muted-foreground", "muted"],
  ["muted-foreground", "card"],
  ["primary-foreground", "primary"],
  ["secondary-foreground", "secondary"],
  ["destructive-foreground", "destructive"],
  ["accent-foreground", "accent"],
  // Used as text colours too: links and labels (text-primary), warnings (text-destructive).
  ["primary", "background"],
  ["primary", "card"],
  ["destructive", "background"],
  ["destructive", "card"],
];

describe("theme contrast (WCAG AA with margin)", () => {
  for (const [theme, tokens] of Object.entries(THEMES)) {
    it.each(TEXT_PAIRS)(`${theme}: %s on %s reaches ${MIN_RATIO}:1`, (fg, bg) => {
      expect(tokens[fg], `${theme} --${fg}`).toBeDefined();
      expect(tokens[bg], `${theme} --${bg}`).toBeDefined();
      expect(contrast(tokens[fg], tokens[bg])).toBeGreaterThanOrEqual(MIN_RATIO);
    });
  }

  it("the playful theme mirrors the default exactly (ThemeSync switches between them)", () => {
    for (const [name, value] of Object.entries(themeBlock(".theme-playful"))) expect(root[name], name).toBe(value);
  });

  it("the contrast helper matches known WCAG values", () => {
    expect(contrast("0 0% 0%", "0 0% 100%")).toBeCloseTo(21, 5);
    expect(contrast("0 0% 46.3%", "0 0% 100%")).toBeCloseTo(4.54, 1);
  });
});

describe("type scale", () => {
  const sizes = (tailwindConfig.theme?.extend as { fontSize?: Record<string, [string, { lineHeight: string }]> }).fontSize ?? {};

  it("text-xs is 13 px and text-sm is 15 px, each with comfortable line spacing", () => {
    expect(sizes.xs?.[0]).toBe("0.8125rem");
    expect(sizes.sm?.[0]).toBe("0.9375rem");
    expect(parseFloat(sizes.xs![1].lineHeight) / parseFloat(sizes.xs![0])).toBeGreaterThanOrEqual(1.4);
    expect(parseFloat(sizes.sm![1].lineHeight) / parseFloat(sizes.sm![0])).toBeGreaterThanOrEqual(1.4);
  });

  it("headings keep normal letter spacing", () => {
    const headings = CSS.slice(CSS.indexOf("h1, h2, h3, h4, h5, h6 {"));
    expect(headings.slice(0, headings.indexOf("}"))).not.toMatch(/tracking-tight/);
  });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("no faded or tiny text in client/src", () => {
  const files = sourceFiles(HERE).map((file) => ({ file: path.relative(HERE, file), text: readFileSync(file, "utf8") }));

  it("never fades grey text further with opacity", () => {
    const hits = files.flatMap(({ file, text }) => [...text.matchAll(/text-(?:muted-)?foreground\/\d+/g)].map((m) => `${file}: ${m[0]}`));
    expect(hits).toEqual([]);
  });

  it("sets no text below 12 px", () => {
    const hits = files.flatMap(({ file, text }) =>
      [...text.matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g)].filter((m) => parseFloat(m[1]) < 12).map((m) => `${file}: ${m[0]}`),
    );
    expect(hits).toEqual([]);
  });
});
