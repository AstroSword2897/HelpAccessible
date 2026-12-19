import { describe, expect, it } from "vitest";
import { RELEASE_FEATURES, parseFlagValue, resolveFeature } from "./featureRegistry";

describe("parseFlagValue (S3-1)", () => {
  it.each([
    ["1", "on"], ["true", "on"], [" YES ", "on"],
    ["0", "off"], ["false", "off"], ["No", "off"],
    [undefined, "unset"], ["", "unset"], ["  ", "unset"],
    ["maybe", "invalid"], ["2", "invalid"], ["enabled", "invalid"],
  ])("%j → %s", (raw, expected) => {
    expect(parseFlagValue(raw)).toBe(expected);
  });
});

describe("resolveFeature (S3-1)", () => {
  const prod = (env: Record<string, string | undefined>) => ({ ...env, NODE_ENV: "production" });
  const dev = (env: Record<string, string | undefined>) => ({ ...env, NODE_ENV: "development" });

  it("production: only an explicit on enables; unset and invalid are off", () => {
    expect(resolveFeature("learnAndPlay", prod({ ENABLE_LEARN_AND_PLAY: "1" }))).toEqual({ enabled: true, source: "env" });
    expect(resolveFeature("learnAndPlay", prod({}))).toEqual({ enabled: false, source: "default" });
    expect(resolveFeature("learnAndPlay", prod({ ENABLE_LEARN_AND_PLAY: "maybe" }))).toEqual({ enabled: false, source: "invalid" });
  });

  // D-12 (3.10 audit F2): the registry used NODE_ENV only, while storage, TLS and sign-off also treat
  // AUXEL_ENV=production as production. A deployment marked production either way keeps unreleased features off.
  it.each([
    { AUXEL_ENV: "production" },
    { AUXEL_ENV: " Production " },
    { NODE_ENV: "Production" },
  ])("production by %o: unset features are off, as with NODE_ENV=production", (env) => {
    expect(resolveFeature("learnAndPlay", env)).toEqual({ enabled: false, source: "default" });
    expect(resolveFeature("lapThemeResolver", env).enabled).toBe(false);
    expect(resolveFeature("lapCaregiverOverride", env).enabled).toBe(false);
  });

  it("outside production: unset keeps the development default; invalid is off", () => {
    expect(resolveFeature("learnAndPlay", dev({}))).toEqual({ enabled: true, source: "default" });
    expect(resolveFeature("learnAndPlay", dev({ ENABLE_LEARN_AND_PLAY: "0" }))).toEqual({ enabled: false, source: "env" });
    expect(resolveFeature("learnAndPlay", dev({ ENABLE_LEARN_AND_PLAY: "maybe" }))).toEqual({ enabled: false, source: "invalid" });
    expect(resolveFeature("lapKidOnboarding", dev({}))).toEqual({ enabled: false, source: "default" });
  });

  it("a feature whose parent is off is off", () => {
    expect(
      resolveFeature("lapThemeResolver", prod({ ENABLE_LEARN_AND_PLAY: "0", LAP_THEME_RESOLVER: "1" })),
    ).toEqual({ enabled: false, source: "parent_off" });
    expect(
      resolveFeature("lapThemeResolver", prod({ ENABLE_LEARN_AND_PLAY: "1", LAP_THEME_RESOLVER: "1" })),
    ).toEqual({ enabled: true, source: "env" });
  });

  it("client side reads the Vite variable and the PROD build flag", () => {
    expect(resolveFeature("learnAndPlay", { PROD: true }, "client")).toEqual({ enabled: false, source: "default" });
    expect(resolveFeature("learnAndPlay", { PROD: true, VITE_ENABLE_LEARN_AND_PLAY: "true" }, "client")).toEqual({
      enabled: true,
      source: "env",
    });
    expect(resolveFeature("learnAndPlay", { PROD: false, VITE_ENABLE_LEARN_AND_PLAY: "maybe" }, "client")).toEqual({
      enabled: false,
      source: "invalid",
    });
  });

  it("every feature names its env var and a V1.0 decision; only the two required features are on for V1.0 (A-16, A-17)", () => {
    for (const f of RELEASE_FEATURES) {
      expect(f.serverEnv).toMatch(/^[A-Z][A-Z0-9_]+$/);
      expect(typeof f.v1_0).toBe("boolean");
    }
    expect(RELEASE_FEATURES.filter((f) => f.v1_0).map((f) => f.id).sort()).toEqual(["assessmentAiAnalysis", "ragEvidence"]);
  });

  it("a V1.0-on feature still needs its flag in production: nothing set means off (A missing value never turns a feature on)", () => {
    expect(resolveFeature("assessmentAiAnalysis", { NODE_ENV: "production" })).toEqual({ enabled: false, source: "default" });
    expect(resolveFeature("ragEvidence", { NODE_ENV: "production" })).toEqual({ enabled: false, source: "default" });
  });
});
