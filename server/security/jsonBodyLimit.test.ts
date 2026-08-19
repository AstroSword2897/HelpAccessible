/** @vitest-environment node */
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_JSON_BODY_LIMIT, jsonBodyLimitForPath } from "./jsonBodyLimit";

describe("jsonBodyLimitForPath", () => {
  const prev = process.env.JSON_BODY_LIMIT;
  const prevVoice = process.env.VOICE_JSON_BODY_LIMIT;

  afterEach(() => {
    if (prev === undefined) delete process.env.JSON_BODY_LIMIT;
    else process.env.JSON_BODY_LIMIT = prev;
    if (prevVoice === undefined) delete process.env.VOICE_JSON_BODY_LIMIT;
    else process.env.VOICE_JSON_BODY_LIMIT = prevVoice;
  });

  it("uses a small default for ordinary API paths", () => {
    delete process.env.JSON_BODY_LIMIT;
    expect(jsonBodyLimitForPath("/api/session-logs")).toBe(DEFAULT_JSON_BODY_LIMIT);
    expect(jsonBodyLimitForPath("/api/auth/login")).toBe(DEFAULT_JSON_BODY_LIMIT);
  });

  it("raises only on voice enroll and voice sample", () => {
    process.env.VOICE_JSON_BODY_LIMIT = "32mb";
    expect(jsonBodyLimitForPath("/api/communication/voice-enroll")).toBe("32mb");
    expect(jsonBodyLimitForPath("/api/communication/voice-sample")).toBe("32mb");
    expect(jsonBodyLimitForPath("/api/session-logs")).toBe(DEFAULT_JSON_BODY_LIMIT);
  });
});
