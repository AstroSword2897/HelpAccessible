import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  VOICE_TELEMETRY_MAX_DELAY_MS,
  VOICE_TELEMETRY_MAX_FUTURE_SKEW_MS,
  voiceAnalyticsEventIngestSchema,
  voiceAnalyticsSummarySchema,
} from "./routes";

describe("voice analytics ingest schema", () => {
  it("accepts bounded privacy-safe telemetry fields", () => {
    const parsed = voiceAnalyticsEventIngestSchema.parse({
      childId: 12,
      eventType: "tts_succeeded",
      provider: "server",
      uiActionId: "aacSpeakButton",
      latencyMs: 245,
      failureCode: "stream_decode_failed",
    });

    expect(parsed.childId).toBe(12);
    expect(parsed.uiActionId).toBe("aacSpeakButton");
    expect(parsed.failureCode).toBe("stream_decode_failed");
  });

  it("rejects semantic-looking or malformed action ids", () => {
    const parsed = voiceAnalyticsEventIngestSchema.safeParse({
      eventType: "tts_requested",
      provider: "browser",
      uiActionId: "I want water",
    });

    expect(parsed.success).toBe(false);
  });

  it("requires partitioned summary shape with explicit child context", () => {
    const parsed = voiceAnalyticsSummarySchema.parse({
      childVoiceSummary: {
        childId: 3,
        sampleEnrolled: true,
        requestCount: 4,
        successCount: 3,
        failureCount: 1,
        fallbackCount: 1,
        providerCounts: {
          browser: 1,
          server: 3,
          unknown: 0,
        },
        serverLatencyP50Ms: 240,
        serverLatencyP95Ms: 400,
        lastEventAt: "2026-05-25T06:10:12.254Z",
      },
      systemHealthSummary: {
        requestCompletedCount: 5,
        providerUnavailableCount: 1,
        upstreamFailureCount: 0,
        consentBlockedCount: 2,
        streamFailedCount: 1,
        serverLatencyP50Ms: 240,
        serverLatencyP95Ms: 400,
        lastEventAt: "2026-05-25T06:10:12.263Z",
      },
    });

    expect(parsed.childVoiceSummary.childId).toBe(3);
    expect(parsed.systemHealthSummary.providerUnavailableCount).toBe(1);
  });
});

describe("voice analytics latency rules (AUX-60)", () => {
  const issuePaths = (input: Record<string, unknown>) => {
    const parsed = voiceAnalyticsEventIngestSchema.safeParse(input);
    return parsed.success ? [] : parsed.error.issues.map((issue) => issue.path.join("."));
  };

  it.each([
    ["tts_succeeded", "server"],
    ["tts_succeeded", "browser"],
    ["tts_failed", "server"],
    ["tts_failed", "browser"],
    ["fallback_used", "browser"],
  ])("requires latencyMs on %s from %s", (eventType, provider) => {
    expect(issuePaths({ eventType, provider })).toEqual(["latencyMs"]);
    expect(issuePaths({ eventType, provider, latencyMs: 300 })).toEqual([]);
  });

  it.each(["tts_requested", "voice_sample_enrolled", "voice_sample_removed"])(
    "refuses latencyMs on %s, where nothing is timed",
    (eventType) => {
      expect(issuePaths({ eventType, provider: "server", latencyMs: 300 })).toEqual(["latencyMs"]);
      expect(issuePaths({ eventType, provider: "server" })).toEqual([]);
    },
  );

  it.each(["server", "unknown"])("leaves latencyMs optional on fallback_used from %s (untimed retry)", (provider) => {
    expect(issuePaths({ eventType: "fallback_used", provider })).toEqual([]);
    expect(issuePaths({ eventType: "fallback_used", provider, latencyMs: 300 })).toEqual([]);
  });

  it("applies the default provider before the rule: fallback_used without provider is optional", () => {
    expect(issuePaths({ eventType: "fallback_used" })).toEqual([]);
  });

  it("bounds latencyMs to 0..120000", () => {
    expect(issuePaths({ eventType: "tts_succeeded", provider: "server", latencyMs: 120_000 })).toEqual([]);
    expect(issuePaths({ eventType: "tts_succeeded", provider: "server", latencyMs: 120_001 })).toEqual(["latencyMs"]);
    expect(issuePaths({ eventType: "tts_succeeded", provider: "server", latencyMs: -1 })).toEqual(["latencyMs"]);
  });
});

describe("voice analytics delivery window (AUX-60)", () => {
  const NOW = Date.parse("2026-10-06T12:00:00.000Z");
  const at = (offsetMs: number) => ({
    eventType: "tts_requested",
    provider: "browser",
    clientEventId: randomUUID(),
    occurredAt: new Date(NOW + offsetMs).toISOString(),
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("accepts occurredAt from MAX_DELAY ago up to MAX_FUTURE_SKEW ahead, and nothing outside", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);

    expect(voiceAnalyticsEventIngestSchema.safeParse(at(-VOICE_TELEMETRY_MAX_DELAY_MS)).success).toBe(true);
    expect(voiceAnalyticsEventIngestSchema.safeParse(at(-VOICE_TELEMETRY_MAX_DELAY_MS - 1)).success).toBe(false);
    expect(voiceAnalyticsEventIngestSchema.safeParse(at(VOICE_TELEMETRY_MAX_FUTURE_SKEW_MS)).success).toBe(true);
    expect(voiceAnalyticsEventIngestSchema.safeParse(at(VOICE_TELEMETRY_MAX_FUTURE_SKEW_MS + 1)).success).toBe(false);
  });

  it("accepts an occurredAt with a non-UTC offset and refuses one without an offset", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);

    expect(voiceAnalyticsEventIngestSchema.safeParse({ ...at(0), occurredAt: "2026-10-06T14:00:00+02:00" }).success).toBe(true);
    expect(voiceAnalyticsEventIngestSchema.safeParse({ ...at(0), occurredAt: "2026-10-06 12:00" }).success).toBe(false);
  });

  it("refuses a clientEventId that is too long or not [A-Za-z0-9-]", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);

    const generated = `${randomUUID()}${randomUUID()}`;

    expect(voiceAnalyticsEventIngestSchema.safeParse({ ...at(0), clientEventId: generated.slice(0, 64) }).success).toBe(true);
    expect(voiceAnalyticsEventIngestSchema.safeParse({ ...at(0), clientEventId: generated.slice(0, 65) }).success).toBe(false);
    expect(voiceAnalyticsEventIngestSchema.safeParse({ ...at(0), clientEventId: `${randomUUID()} ${randomUUID()}` }).success).toBe(false);
  });
});
