import { afterEach, describe, expect, it } from "vitest";
import { VoiceApiClient } from "@shared/voiceApiClient";
import { __resetVoiceApiClientForTests, getVoiceApiClient, isVoiceApiEnabled } from "./voiceApi";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  __resetVoiceApiClientForTests();
});

describe("isVoiceApiEnabled", () => {
  it("defaults to false when unset", () => {
    delete process.env.VOICE_API_ENABLED;
    expect(isVoiceApiEnabled()).toBe(false);
  });

  it.each(["1", "true", "yes", "on", "TRUE"])("treats %s as enabled", (value) => {
    process.env.VOICE_API_ENABLED = value;
    expect(isVoiceApiEnabled()).toBe(true);
  });

  it("treats unrecognized values as disabled", () => {
    process.env.VOICE_API_ENABLED = "nope";
    expect(isVoiceApiEnabled()).toBe(false);
  });
});

describe("getVoiceApiClient", () => {
  it("throws when VOICE_API_URL or VOICE_API_TOKEN is missing", () => {
    delete process.env.VOICE_API_URL;
    delete process.env.VOICE_API_TOKEN;
    expect(() => getVoiceApiClient()).toThrow(/VOICE_API_URL/);
  });

  it("builds a client once configured and reuses the same instance", () => {
    process.env.VOICE_API_URL = "http://voice-api:8090";
    process.env.VOICE_API_TOKEN = "token";
    const first = getVoiceApiClient();
    const second = getVoiceApiClient();
    expect(first).toBeInstanceOf(VoiceApiClient);
    expect(first).toBe(second);
  });
});
