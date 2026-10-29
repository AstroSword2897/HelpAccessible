import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TABLET_AVATAR_PRESETS, avatarSrcForProfile } from "./AvatarPicker";

// D-2: avatars are bundled with the app. No request leaves for an outside host, the child's name is never in a URL,
// and Talk looks the same offline.
const PUBLIC_DIR = path.resolve(__dirname, "../../../public");

describe("TABLET_AVATAR_PRESETS", () => {
  it("has exactly 10 curated presets", () => {
    expect(TABLET_AVATAR_PRESETS).toHaveLength(10);
  });

  it("keeps unique style:seed ids (stored on profiles) with kid-friendly labels", () => {
    const ids = TABLET_AVATAR_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const preset of TABLET_AVATAR_PRESETS) {
      expect(preset.id).toMatch(/^[a-z0-9-]+:[a-z0-9-]+$/i);
      expect(preset.label.trim().length).toBeGreaterThan(0);
    }
  });

  it("every preset is a bundled file served by the app, never a remote URL", () => {
    for (const preset of TABLET_AVATAR_PRESETS) {
      expect(preset.src).toMatch(/^\/avatars\/[a-z0-9-]+\.svg$/);
      expect(existsSync(path.join(PUBLIC_DIR, preset.src)), preset.src).toBe(true);
    }
  });
});

describe("avatarSrcForProfile", () => {
  it("resolves preset ids to their bundled file", () => {
    const kai = TABLET_AVATAR_PRESETS.find((p) => p.id === "avataaars:kai");
    expect(kai).toBeDefined();
    expect(avatarSrcForProfile("avataaars:kai", "Alex")).toBe(kai!.src);
  });

  it.each([
    ["an empty avatar", null],
    ["the default value", "default-avatar.png"],
    ["a legacy style:seed pick", "thumbs:star"],
    ["a stored remote URL", "https://api.dicebear.com/7.x/bottts/svg?seed=Alex"],
  ])("%s falls back to a local initial, with no network URL and without the full name", (_label, avatar) => {
    const src = avatarSrcForProfile(avatar, "Alex");
    expect(src.startsWith("data:image/svg+xml")).toBe(true);
    expect(src).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
    expect(decodeURIComponent(src)).not.toContain("Alex");
    expect(decodeURIComponent(src)).toContain(">A<");
  });

  it("an empty name still gives a local avatar", () => {
    expect(avatarSrcForProfile(undefined, "").startsWith("data:image/svg+xml")).toBe(true);
  });
});
