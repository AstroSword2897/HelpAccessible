import { describe, expect, it } from "vitest";
import { catalogVersionFromPayload, isAacDualWriteEnabled, withAacShadow } from "./aacDualWrite";

describe("aacDualWrite", () => {
  it("extracts catalogVersion from a tap payload", () => {
    expect(catalogVersionFromPayload({ catalogVersion: "abc" })).toBe("abc");
    expect(catalogVersionFromPayload({})).toBeNull();
    expect(catalogVersionFromPayload(null)).toBeNull();
  });

  it("is a no-op when the dual-write flag is off", async () => {
    const prev = process.env.AAC_SCHEMA_DUAL_WRITE;
    delete process.env.AAC_SCHEMA_DUAL_WRITE;
    try {
      expect(isAacDualWriteEnabled()).toBe(false);
      let ran = false;
      await withAacShadow("tablet_events", "insert", async () => {
        ran = true;
      });
      expect(ran).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.AAC_SCHEMA_DUAL_WRITE;
      else process.env.AAC_SCHEMA_DUAL_WRITE = prev;
    }
  });
});
