import { describe, expect, it } from "vitest";
import { normalizeTag, normalizeTagsForStorage, toMs } from "./normalize";

describe("normalizeTag", () => {
  it("collapses internal whitespace so multi-space tags match", () => {
    expect(normalizeTag("School   Transition")).toBe("school transition");
    expect(normalizeTag("school transition")).toBe("school transition");
  });

  it("trims and lowercases", () => {
    expect(normalizeTag("  Noise  ")).toBe("noise");
  });
});

describe("normalizeTagsForStorage", () => {
  it("dedupes normalized tags", () => {
    expect(normalizeTagsForStorage(["noise", "  NOISE  ", "transition"])).toEqual([
      "noise",
      "transition",
    ]);
  });
});

describe("toMs", () => {
  it("returns null for garbage dates", () => {
    expect(toMs("not-a-date")).toBeNull();
    expect(toMs(null)).toBeNull();
    expect(toMs("")).toBeNull();
  });

  it("returns ms for valid dates", () => {
    const d = new Date("2026-05-28T12:00:00.000Z");
    expect(toMs(d)).toBe(d.getTime());
  });
});
