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

/* ---------- docs/design/READABLE_TEXT.md §5: room to breathe (owner request 2026-12-10) ---------- */

function styleRule(name: string): Record<string, string> {
  const match = CSS.match(new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`));
  if (!match) throw new Error(`text style .${name} not found in index.css`);
  return Object.fromEntries([...match[1].matchAll(/([a-z-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

const rem = (value: string) => parseFloat(value) * (value.endsWith("rem") ? 16 : 1);

describe("text styles", () => {
  const EXPECTED: Record<string, { px: number; minLeading: number }> = {
    "type-page-title": { px: 24, minLeading: 1.25 },
    "type-section-title": { px: 18, minLeading: 1.4 },
    "type-body": { px: 16, minLeading: 1.6 },
    "type-support": { px: 15, minLeading: 1.5 },
    "type-detail": { px: 13, minLeading: 1.5 },
    "type-label": { px: 15, minLeading: 1.4 },
  };

  it.each(Object.entries(EXPECTED))("%s has its size and line height", (name, { px, minLeading }) => {
    const rule = styleRule(name);
    expect(rem(rule["font-size"])).toBe(px);
    expect(parseFloat(rule["line-height"])).toBeGreaterThanOrEqual(minLeading);
  });

  it("body text is at least 16 px with line height of at least 1.5", () => {
    const body = styleRule("type-body");
    expect(rem(body["font-size"])).toBeGreaterThanOrEqual(16);
    expect(parseFloat(body["line-height"])).toBeGreaterThanOrEqual(1.5);
  });

  it("support and detail text use the muted colour, which the contrast tests cover", () => {
    expect(styleRule("type-support").color).toBe("hsl(var(--muted-foreground))");
    expect(styleRule("type-detail").color).toBe("hsl(var(--muted-foreground))");
  });

  it("card titles have room between lines and normal letter spacing", () => {
    const card = readFileSync(path.join(HERE, "components/ui/card.tsx"), "utf8");
    const title = card.slice(card.indexOf("const CardTitle"), card.indexOf('CardTitle.displayName'));
    expect(title).not.toMatch(/leading-none|tracking-tight/);
    expect(title).toMatch(/leading-snug/);
  });
});

/** Opening <p> tags whose classes set small text (text-xs or text-sm). */
export function smallTextParagraphs(source: string): string[] {
  return [...source.matchAll(/<p(?=[\s>])[^>]*>/g)].map((m) => m[0]).filter((tag) => /\btext-(?:xs|sm)\b/.test(tag));
}

/**
 * Ratchet: the number of paragraphs in small text may only go down. Lower it in the same commit that moves
 * paragraphs to type-body / type-support; never raise it.
 */
const SMALL_TEXT_PARAGRAPH_LIMIT = 57; // 243 at baseline 2026-12-10; lowered per batch

/** Pages finished in a batch: no paragraph in small text at all. */
const FINISHED_FILES: readonly string[] = [
  "pages/dashboard/Configuration.tsx",
  "pages/dashboard/VisitPacket.tsx",
  "pages/dashboard/AbcLog.tsx",
  "pages/dashboard/VoiceAnalytics.tsx",
  "components/dashboard/PlaytimeSettingsCard.tsx",
  "pages/ForgotPassword.tsx",
  // Spacing and size only: crisis wording never changes for style (docs/CAREGIVER_WORDING.md §5).
  "components/CrisisBanner.tsx",
  // Batch 6: Overview.
  "pages/dashboard/Overview.tsx",
  "components/guidance/PlanParts.tsx",
  "components/guidance/ObservedPart.tsx",
  "components/guidance/NextPart.tsx",
  "components/behavior/RecommendationCard.tsx",
  "components/review/ReviewCard.tsx",
  "components/instructional/ReviewQueueCard.tsx",
  // Batch 7: account and sign-in. DeleteAccountSection, the signup acknowledgement and the medical notice: class only.
  "pages/dashboard/Account.tsx",
  "components/account/DeleteAccountSection.tsx",
  "pages/Signup.tsx",
  "pages/Login.tsx",
  "pages/ResetPassword.tsx",
  "components/AuthShell.tsx",
  "pages/Onboarding.tsx",
  "pages/Home.tsx",
  "pages/not-found.tsx",
  // Batch 8: therapist and reports. The Diagnose medical disclaimer: class only.
  "pages/dashboard/TherapistAccept.tsx",
  "pages/dashboard/TherapistDashboard.tsx",
  "components/review/TherapistReviewPanel.tsx",
  "pages/dashboard/Logs.tsx",
  "pages/dashboard/Diagnose.tsx",
  "pages/dashboard/AdaptiveExplainability.tsx",
  "pages/dashboard/Progress.tsx",
  "pages/dashboard/RoutineEditorPage.tsx",
  "components/metrics/MetricSource.tsx",
  // Batch 9: settings panels and caregiver Learn & Play. Voice privacy note, MedicalNotice, PreValidationDisclaimer: class only.
  "components/voice/VoiceEnrollmentWizard.tsx",
  "components/voice/PronunciationOverridesPanel.tsx",
  "components/behavior/LearnerProfilePanel.tsx",
  "pages/dashboard/CaregiverLearnPlay.tsx",
  "pages/dashboard/LearnPlayTherapistPanel.tsx",
  "components/learn-and-play/WhyThisDrawer.tsx",
  "components/learn-and-play/MissionCard.tsx",
  "components/learn-and-play/ThemePreferenceToggle.tsx",
  "components/learn-and-play/play-comm/SaidWhatTheyMeantPanel.tsx",
  "components/learn-and-play/play-comm/PartnerMirror.tsx",
  "components/learn-and-play/ClinicalTelemetryPanel.tsx",
  "components/learn-and-play/PreValidationDisclaimer.tsx",
  "components/legal/MedicalNotice.tsx",
  "components/ui/form.tsx",
];

describe("small-text paragraphs (ratchet)", () => {
  const files = sourceFiles(HERE).map((file) => ({ file: path.relative(HERE, file), text: readFileSync(file, "utf8") }));

  it("finds small-text paragraphs and ignores other tags", () => {
    const sample = `<p className="text-sm">a</p><path className="text-sm" /><pre className="text-xs" /><p className="type-body">b</p>`;
    expect(smallTextParagraphs(sample)).toEqual(['<p className="text-sm">']);
  });

  it(`stays at or under ${SMALL_TEXT_PARAGRAPH_LIMIT}`, () => {
    const total = files.reduce((sum, { text }) => sum + smallTextParagraphs(text).length, 0);
    expect(total).toBeLessThanOrEqual(SMALL_TEXT_PARAGRAPH_LIMIT);
  });

  it.each(FINISHED_FILES.length ? FINISHED_FILES : ["(none yet)"])("%s has no small-text paragraphs", (file) => {
    if (file === "(none yet)") return;
    const entry = files.find((f) => f.file === file);
    expect(entry, file).toBeDefined();
    expect(smallTextParagraphs(entry!.text)).toEqual([]);
  });
});

/**
 * docs/CAREGIVER_WORDING.md §5: finished pages talk to a parent, not to the system. Each phrase here was on a finished
 * page before its batch and must not come back.
 */
const JARGON = [
  "spectrum placement",
  "adaptive contract",
  "baseline inputs",
  "reconciles the live",
  "calibration phrases",
  "explainability",
  "behavior inference",
  "comma-separated",
  "activity stream",
  "assessment-driven",
  "deterministic trend",
  "(structured)",
  "telemetry",
  "upstream",
  "proxy requests",
  "time-to-first-audio",
  "enumeration",
  "time-bounded",
  "verification expires",
  "utilize",
  "functionality",
  "novel settings",
  "prompt rate",
  "adaptive landscape",
  "emerging strategies",
  "rate-limit",
  "child-scoped",
  "verification-code path",
  "tune configuration",
  "add the page to the router",
  "ui contract",
  "policy trace",
  "ephemeral",
  "raw vectors",
  "local storage",
  "caregiver-visible",
  "comfort-zone",
  "prep packet",
  "g2p",
  "tts gets wrong",
  "function hypotheses",
  "inference engine",
  "tablet contract",
  "mdc-sized",
  "exceeded mdc",
  "seed exceptions",
];

describe("plain words on finished pages", () => {
  it.each(FINISHED_FILES)("%s uses none of the old system words", (file) => {
    // Comments and import lines are not read by anyone (a file path such as ClinicalTelemetryPanel is not copy).
    const text = readFileSync(path.join(HERE, file), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$|^import .*$|\bfrom\s+"[^"]*"/gm, "");
    const strings = [...text.matchAll(/>([^<>{}]+)</g), ...text.matchAll(/"([^"\n]{12,})"/g)].map((m) => m[1].toLowerCase());
    const hits = JARGON.filter((phrase) => strings.some((s) => s.includes(phrase)));
    expect(hits).toEqual([]);
  });
});
