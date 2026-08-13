import { afterEach, describe, expect, it, vi } from "vitest";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  vi.doUnmock("./voiceApi");
  vi.doUnmock("./voiceSamples");
  vi.doUnmock("./voiceTelemetry");
  vi.resetModules();
});

function mockVoiceApi(client: Record<string, unknown>) {
  vi.doMock("./voiceApi", () => ({
    isVoiceApiEnabled: () => true,
    getVoiceApiClient: () => client,
  }));
  vi.doMock("./voiceTelemetry", () => ({ recordSystemVoiceEvent: vi.fn() }));
}

describe("voiceTtsProxy with VOICE_API_ENABLED", () => {
  it("proxyVoiceEnroll delegates clips to the voice-api client", async () => {
    const enroll = vi.fn(async () => ({ enrollment_id: "enrollment-99" }));
    mockVoiceApi({ enroll });
    const { proxyVoiceEnroll } = await import("./voiceTtsProxy");

    const result = await proxyVoiceEnroll({
      childId: 1,
      clips: [
        {
          audioBase64: Buffer.from("clip-bytes").toString("base64"),
          mimeType: "audio/webm",
          text: "The quick brown fox jumps over the lazy dog.",
        },
      ],
    });

    expect(result).toEqual({ enrollmentId: "enrollment-99", clipCount: 1, finetuneJobId: null });
    expect(enroll).toHaveBeenCalledTimes(1);
    const clips = enroll.mock.calls[0]?.[0] as Array<{ audio: Blob; filename: string }>;
    expect(clips[0]?.filename).toBe("clip.webm");
  });

  it("proxyVoiceEnroll maps a VoiceServiceError to a bounded error result", async () => {
    // Imported dynamically (not at module top-level) so it comes from the same
    // module registry epoch as voiceTtsProxy's own import after vi.resetModules().
    const { VoiceServiceError } = await import("@shared/voiceServiceClient");
    mockVoiceApi({
      enroll: vi.fn(async () => {
        throw new VoiceServiceError("model unavailable", 503, "/enroll");
      }),
    });
    const { proxyVoiceEnroll } = await import("./voiceTtsProxy");

    await expect(
      proxyVoiceEnroll({
        childId: 1,
        clips: [
          {
            audioBase64: Buffer.from("x").toString("base64"),
            mimeType: "audio/wav",
            text: "Test enrollment phrase.",
          },
        ],
      }),
    ).resolves.toEqual({ error: "model unavailable", status: 503 });
  });

  it("proxyVoiceSynthesis uses the enrollment id without touching sample storage", async () => {
    const synthesize = vi.fn(async () => ({
      bytes: new Uint8Array([1, 2, 3]),
      contentType: "audio/wav",
    }));
    mockVoiceApi({ synthesize });
    const { proxyVoiceSynthesis } = await import("./voiceTtsProxy");

    const result = await proxyVoiceSynthesis({
      childId: 1,
      enrollmentId: "enrollment-1",
      text: "hello",
    });

    expect(result).toEqual({ buffer: Buffer.from([1, 2, 3]), contentType: "audio/wav" });
    expect(synthesize).toHaveBeenCalledWith(
      expect.objectContaining({ text: "hello", enrollmentId: "enrollment-1" }),
    );
  });

  it("proxyVoiceSynthesis rejects text over the length limit before calling voice-api", async () => {
    const synthesize = vi.fn();
    mockVoiceApi({ synthesize });
    const { proxyVoiceSynthesis } = await import("./voiceTtsProxy");

    const result = await proxyVoiceSynthesis({
      childId: 1,
      enrollmentId: "enrollment-1",
      text: "x".repeat(501),
    });

    expect(result).toEqual({ error: "Invalid text.", status: 400 });
    expect(synthesize).not.toHaveBeenCalled();
  });

  it("probeVoiceServiceHealth maps a healthy voice-api response", async () => {
    mockVoiceApi({
      health: vi.fn(async () => ({
        ok: true,
        service: "auxel-voice",
        version: "1.0.0",
        device: "cpu",
        cuda: false,
        mps: false,
        model_loaded: true,
        active_device: "cpu",
      })),
    });
    const { probeVoiceServiceHealth } = await import("./voiceTtsProxy");

    await expect(probeVoiceServiceHealth()).resolves.toEqual({
      configured: true,
      reachable: true,
      cuda: false,
      mps: false,
      device: "cpu",
      version: "1.0.0",
    });
  });

  it("warmVoiceService maps a voice-api warmup failure", async () => {
    const { VoiceServiceError } = await import("@shared/voiceServiceClient");
    mockVoiceApi({
      warmup: vi.fn(async () => {
        throw new VoiceServiceError("timed out", 504, "/warmup");
      }),
    });
    const { warmVoiceService } = await import("./voiceTtsProxy");

    await expect(warmVoiceService()).resolves.toEqual({ ok: false, message: "timed out" });
  });
});
