import { describe, expect, it } from "vitest";
import { voiceAnalyticsEventIngestSchema, voiceAnalyticsSummarySchema } from "./routes";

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
