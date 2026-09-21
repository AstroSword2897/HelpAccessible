import { describe, expect, it } from "vitest";
import {
  BLM_VERIFY_TAG,
  blmVerifyRunTag,
  filterOutBlmVerificationEvents,
  isBlmVerificationEvent,
  newBlmVerifyRunId,
} from "./blmVerification";

describe("blmVerification isolation helpers", () => {
  it("detects reserved tags", () => {
    expect(isBlmVerificationEvent({ contextTags: [BLM_VERIFY_TAG] })).toBe(true);
    expect(isBlmVerificationEvent({ contextTags: [blmVerifyRunTag("run-1")] })).toBe(true);
    expect(isBlmVerificationEvent({ contextTags: ["transition"] })).toBe(false);
  });

  it("filters verification events from ordinary feeds", () => {
    const rows = [
      { id: 1, contextTags: ["transition"] },
      { id: 2, contextTags: [BLM_VERIFY_TAG, blmVerifyRunTag("x")] },
    ];
    expect(filterOutBlmVerificationEvents(rows).map((r) => r.id)).toEqual([1]);
  });

  it("generates run ids with prefix", () => {
    expect(newBlmVerifyRunId(new Date("2026-01-01T00:00:00.000Z"))).toMatch(/^blm-verify-/);
  });
});
