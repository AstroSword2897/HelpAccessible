import { describe, expect, it } from "vitest";
import { themeLabel } from "@shared/learn-and-play";
import { fallbackThemeResolution, normalizeThemeResolution } from "./useResolvedLapTheme";

describe("normalizeThemeResolution", () => {
  it("passes through a well-formed payload", () => {
    const payload = normalizeThemeResolution({
      themeId: "dino_dig",
      source: "override",
      themeLabel: "Dino Dig",
      override: "dino_dig",
      kidPreference: null,
      version: 3,
      illustratedWorld: true,
      worldsAvailable: true,
    });

    expect(payload).toEqual({
      themeId: "dino_dig",
      source: "override",
      themeLabel: "Dino Dig",
      override: "dino_dig",
      kidPreference: null,
      version: 3,
      illustratedWorld: true,
      worldsAvailable: true,
    });
  });

  it("keeps worldsAvailable:false and the allowed_worlds source; an older server without the field means available", () => {
    expect(normalizeThemeResolution({ themeId: "train_station", source: "allowed_worlds", worldsAvailable: false })).toMatchObject({
      source: "allowed_worlds",
      worldsAvailable: false,
    });
    expect(normalizeThemeResolution({ themeId: "train_station", source: "default" }).worldsAvailable).toBe(true);
  });

  it("coerces a legacy 'default' themeId to the fallback theme", () => {
    const payload = normalizeThemeResolution({ themeId: "default", source: "default" });
    expect(payload.themeId).toBe("train_station");
    expect(payload.themeLabel).toBe("Train Station");
  });

  it("derives the label from themeId so surfaces cannot disagree", () => {
    // Server echoes a mismatched label; the client must ignore it.
    const payload = normalizeThemeResolution({ themeId: "dino_dig", themeLabel: "Train Station" });
    expect(payload.themeLabel).toBe(themeLabel("dino_dig"));
  });

  it("falls back safely on garbage", () => {
    for (const raw of [null, undefined, {}, "nope", 7, { themeId: {} }]) {
      const payload = normalizeThemeResolution(raw);
      expect(payload.themeId).toBe("train_station");
      expect(payload.source).toBe("default");
      expect(payload.override).toBe("auto");
      expect(payload.version).toBe(0);
      expect(payload.illustratedWorld).toBe(false);
      expect(payload.kidPreference).toBeNull();
    }
  });

  it("rejects an invalid override and an unknown source", () => {
    const payload = normalizeThemeResolution({
      themeId: "train_station",
      source: "vibes",
      override: "spaceship",
    });
    expect(payload.source).toBe("default");
    expect(payload.override).toBe("auto");
  });

  it("drops a kidPreference the legal gate has not approved", () => {
    // Even if a server starts sending it, an invalid value must not leak through.
    expect(normalizeThemeResolution({ kidPreference: "spaceship" }).kidPreference).toBeNull();
    expect(normalizeThemeResolution({ kidPreference: "" }).kidPreference).toBeNull();
  });

  it("negative or fractional versions become 0 so PUT cannot send junk", () => {
    expect(normalizeThemeResolution({ version: -4 }).version).toBe(0);
    expect(normalizeThemeResolution({ version: 1.5 }).version).toBe(0);
    expect(normalizeThemeResolution({ version: "3" }).version).toBe(0);
  });

  it("illustratedWorld only true for a literal true", () => {
    expect(normalizeThemeResolution({ illustratedWorld: "true" }).illustratedWorld).toBe(false);
    expect(normalizeThemeResolution({ illustratedWorld: 1 }).illustratedWorld).toBe(false);
    expect(normalizeThemeResolution({ illustratedWorld: true }).illustratedWorld).toBe(true);
  });
});

describe("fallbackThemeResolution", () => {
  it("is a valid normalized payload with the illustrated world off", () => {
    const fb = fallbackThemeResolution();
    expect(normalizeThemeResolution(fb)).toEqual(fb);
    expect(fb.themeId).toBe("train_station");
    expect(fb.illustratedWorld).toBe(false);
    expect(fb.kidPreference).toBeNull();
  });
});
