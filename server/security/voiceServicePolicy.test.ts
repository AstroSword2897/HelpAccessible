/** S3-4 audit (voice-service finding 1): the voice proxy fails closed in production without its token. */
import { afterEach, describe, expect, it } from "vitest";
import { assertVoiceServicePolicy } from "./voiceServicePolicy";

describe("assertVoiceServicePolicy", () => {
  const prev = { ...process.env };

  afterEach(() => {
    process.env = { ...prev };
  });

  it("no-ops outside production", () => {
    process.env.NODE_ENV = "test";
    process.env.VOICE_TTS_SERVICE_URL = "http://voice:8000";
    delete process.env.VOICE_SERVICE_TOKEN;
    expect(() => assertVoiceServicePolicy()).not.toThrow();
  });

  it("no-ops in production when no voice service is configured", () => {
    process.env.NODE_ENV = "production";
    delete process.env.VOICE_TTS_SERVICE_URL;
    delete process.env.VOICE_SERVICE_TOKEN;
    expect(() => assertVoiceServicePolicy()).not.toThrow();
  });

  it("requires VOICE_SERVICE_TOKEN in production when a voice service is configured", () => {
    process.env.NODE_ENV = "production";
    process.env.VOICE_TTS_SERVICE_URL = "http://voice:8000";
    delete process.env.VOICE_SERVICE_TOKEN;
    expect(() => assertVoiceServicePolicy()).toThrow(/VOICE_SERVICE_TOKEN/);
    process.env.VOICE_SERVICE_TOKEN = "   ";
    expect(() => assertVoiceServicePolicy()).toThrow(/VOICE_SERVICE_TOKEN/);
  });

  it("rejects a token shorter than voice-service accepts (16)", () => {
    process.env.NODE_ENV = "production";
    process.env.VOICE_TTS_SERVICE_URL = "http://voice:8000";
    process.env.VOICE_SERVICE_TOKEN = "short-token";
    expect(() => assertVoiceServicePolicy()).toThrow(/16/);
    process.env.VOICE_SERVICE_TOKEN = "a-long-enough-service-token";
    expect(() => assertVoiceServicePolicy()).not.toThrow();
  });
});
