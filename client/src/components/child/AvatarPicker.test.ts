import { describe, expect, it } from "vitest";
import { TABLET_AVATAR_PRESETS, avatarSrcForProfile } from "./AvatarPicker";

describe("TABLET_AVATAR_PRESETS", () => {
  it("has exactly 10 curated presets", () => {
    expect(TABLET_AVATAR_PRESETS).toHaveLength(10);
  });

  it("uses unique style:seed ids with kid-friendly labels", () => {
    const ids = TABLET_AVATAR_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const preset of TABLET_AVATAR_PRESETS) {
      expect(preset.id).toMatch(/^[a-z0-9-]+:[a-z0-9-]+$/i);
      expect(preset.label.trim().length).toBeGreaterThan(0);
      expect(preset.src).toContain(`https://api.dicebear.com/7.x/`);
      const [style, seed] = preset.id.split(":");
      expect(preset.src).toContain(`/${style}/svg?seed=${seed}`);
    }
  });

  it("covers distinct silhouette families from the curated mix", () => {
    const styles = new Set(TABLET_AVATAR_PRESETS.map((p) => p.id.split(":")[0]));
    for (const style of [
      "avataaars",
      "lorelei",
      "micah",
      "fun-emoji",
      "big-ears",
      "adventurer",
      "pixel-art",
      "bottts",
      "shapes",
    ]) {
      expect(styles.has(style)).toBe(true);
    }
  });
});

describe("avatarSrcForProfile", () => {
  it("resolves preset ids to their curated src", () => {
    const kai = TABLET_AVATAR_PRESETS.find((p) => p.id === "avataaars:kai");
    expect(kai).toBeDefined();
    expect(avatarSrcForProfile("avataaars:kai", "Alex")).toBe(kai!.src);
  });

  it("resolves unknown style:seed strings (legacy picks still render)", () => {
    expect(avatarSrcForProfile("thumbs:star", "Alex")).toBe(
      "https://api.dicebear.com/7.x/thumbs/svg?seed=star",
    );
    expect(avatarSrcForProfile("bottts:rio", "Alex")).toBe(
      "https://api.dicebear.com/7.x/bottts/svg?seed=rio",
    );
  });

  it("passes through absolute http(s) urls", () => {
    const url = "https://example.com/custom.svg";
    expect(avatarSrcForProfile(url, "Alex")).toBe(url);
  });

  it("falls back to bottts seeded by name when avatar is empty", () => {
    expect(avatarSrcForProfile(null, "Alex")).toBe(
      "https://api.dicebear.com/7.x/bottts/svg?seed=Alex",
    );
    expect(avatarSrcForProfile(undefined, "")).toBe(
      "https://api.dicebear.com/7.x/bottts/svg?seed=Child",
    );
  });
});
