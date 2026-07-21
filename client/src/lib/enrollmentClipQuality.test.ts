import { describe, expect, it } from "vitest";
import { assessEnrollmentClip } from "./enrollmentClipQuality";

describe("assessEnrollmentClip", () => {
  it("rejects tiny blobs without decoding", async () => {
    const result = await assessEnrollmentClip(new Blob([new Uint8Array(50)], { type: "audio/webm" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/No audio/i);
  });
});
