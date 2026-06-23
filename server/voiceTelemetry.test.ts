import { describe, expect, it } from "vitest";
import { MemoryStorage } from "./storage";
import { recordBehavioralVoiceEvent, recordSystemVoiceEvent } from "./voiceTelemetry";

const consentedBoard = {
  icons: {},
  voice: {
    caregiverConsentAt: "2026-01-01T00:00:00.000Z",
  },
} as const;

describe("voice telemetry firewall", () => {
  it("drops child-scoped behavioral events when caregiver consent is absent", async () => {
    const storage = new MemoryStorage();

    const result = await recordBehavioralVoiceEvent(storage, {
      childId: 7,
      board: { icons: {} },
      eventType: "tts_requested",
      provider: "server",
      uiActionId: "aacSpeakButton",
    });

    expect(result).toEqual({ ok: false, reason: "consent_required" });
    await expect(storage.listVoiceUsageEvents(7)).resolves.toEqual([]);
  });

  it("stores consented behavioral events and summarizes latency in memory mode", async () => {
    const storage = new MemoryStorage();

    await recordBehavioralVoiceEvent(storage, {
      childId: 8,
      board: consentedBoard,
      eventType: "tts_requested",
      provider: "server",
      uiActionId: "aacSpeakButton",
    });
    await recordBehavioralVoiceEvent(storage, {
      childId: 8,
      board: consentedBoard,
      eventType: "tts_succeeded",
      provider: "server",
      uiActionId: "aacSpeakButton",
      latencyMs: 320,
    });
    await recordBehavioralVoiceEvent(storage, {
      childId: 8,
      board: consentedBoard,
      eventType: "fallback_used",
      provider: "server",
      uiActionId: "aacSpeakButton",
      failureCode: "stream_decode_failed",
    });

    const summary = await storage.getVoiceUsageSummary(8, true);
    expect(summary.sampleEnrolled).toBe(true);
    expect(summary.requestCount).toBe(1);
    expect(summary.successCount).toBe(1);
    expect(summary.fallbackCount).toBe(1);
    expect(summary.providerCounts.server).toBe(3);
    expect(summary.serverLatencyP50Ms).toBe(320);
    expect(summary.serverLatencyP95Ms).toBe(320);
  });

  it("keeps child summaries partitioned by explicit child id", async () => {
    const storage = new MemoryStorage();

    await recordBehavioralVoiceEvent(storage, {
      childId: 8,
      board: consentedBoard,
      eventType: "tts_requested",
      provider: "browser",
      uiActionId: "aacSpeakButton",
    });
    await recordBehavioralVoiceEvent(storage, {
      childId: 9,
      board: consentedBoard,
      eventType: "tts_requested",
      provider: "server",
      uiActionId: "aacSpeakButton",
    });
    await recordBehavioralVoiceEvent(storage, {
      childId: 9,
      board: consentedBoard,
      eventType: "tts_succeeded",
      provider: "server",
      uiActionId: "aacSpeakButton",
      latencyMs: 150,
    });

    const child8Summary = await storage.getVoiceUsageSummary(8, false);
    const child9Summary = await storage.getVoiceUsageSummary(9, true);

    expect(child8Summary.requestCount).toBe(1);
    expect(child8Summary.successCount).toBe(0);
    expect(child9Summary.requestCount).toBe(1);
    expect(child9Summary.successCount).toBe(1);
    expect(child9Summary.serverLatencyP50Ms).toBe(150);
  });

  it("accepts system events without child consent and aggregates health metrics", async () => {
    const storage = new MemoryStorage();

    await recordSystemVoiceEvent(storage, {
      component: "routes",
      eventType: "consent_blocked",
      provider: "server",
      failureCode: "voice_consent_required",
    });
    await recordSystemVoiceEvent(storage, {
      component: "node_proxy",
      eventType: "request_completed",
      provider: "server",
      latencyMs: 180,
      statusCode: 200,
    });
    await recordSystemVoiceEvent(storage, {
      component: "node_proxy",
      eventType: "stream_failed",
      provider: "server",
      failureCode: "empty_stream_body",
      statusCode: 502,
    });

    const summary = await storage.getVoiceSystemSummary();
    expect(summary.consentBlockedCount).toBe(1);
    expect(summary.requestCompletedCount).toBe(1);
    expect(summary.streamFailedCount).toBe(1);
    expect(summary.serverLatencyP50Ms).toBe(180);
    expect(summary.serverLatencyP95Ms).toBe(180);
  });
});
