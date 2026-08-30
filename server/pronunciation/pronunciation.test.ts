import { vi } from "vitest";

// Unit tests must not hit Postgres when DATABASE_URL is set locally or in CI.
vi.mock("../db", () => ({ db: null, pool: null, isDatabaseConfigured: false }));

import { describe, expect, it, beforeEach } from "vitest";
import { prepareSpeakableTextAsync } from "@shared/pronunciation/prepareSpeakableText";
import {
  __resetPronunciationStoreForTests,
  listPronunciationOverrides,
  upsertPronunciationOverride,
} from "../pronunciation/store";
import { prepareSpeakableForChild } from "../pronunciation/prepareForChild";

describe("layered pronunciation", () => {
  beforeEach(() => {
    __resetPronunciationStoreForTests();
  });

  it("loads seed exceptions and applies them", async () => {
    const rows = await listPronunciationOverrides(null);
    expect(rows.some((r) => r.term === "epinephrine" && r.source === "seed")).toBe(true);
    const prepared = await prepareSpeakableForChild("Need epinephrine now", 1);
    expect(prepared.speakable).toContain("eh pi nef rin");
  });

  it("lets caregiver overrides win over seed", async () => {
    await upsertPronunciationOverride({
      childId: 1,
      term: "epinephrine",
      spoken: "epp ih nef rin",
      category: "medication",
      source: "caregiver",
      verified: true,
    });
    const prepared = await prepareSpeakableForChild("epinephrine", 1);
    expect(prepared.speakable).toBe("epp ih nef rin");
  });

  it("runs G2P for long unknown words without storing them", async () => {
    const result = await prepareSpeakableTextAsync("supercalifragilistic", {
      overrides: {},
      g2p: async (w) => (w.length > 10 ? "soo per cal i fraj" : null),
    });
    expect(result.speakable).toContain("soo per cal i fraj");
    expect(result.g2pTokens).toContain("supercalifragilistic");
  });
});
