import { randomUUID } from "crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "./storage";
import { recordBehavioralVoiceEvent, recordSystemVoiceEvent } from "./voiceTelemetry";

const voiceCounters = vi.hoisted(() => ({ recordVoiceTtsFailure: vi.fn(), recordVoiceTtsFallback: vi.fn() }));
vi.mock("./observability/metrics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./observability/metrics")>()),
  ...voiceCounters,
}));

beforeEach(() => {
  voiceCounters.recordVoiceTtsFailure.mockClear();
  voiceCounters.recordVoiceTtsFallback.mockClear();
});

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

describe("voice telemetry re-sends (AUX-60)", () => {
  type BehavioralEvent = Parameters<typeof recordBehavioralVoiceEvent>[1];

  /** A browser fallback as the client queue sends it: fresh clientEventId, device time a minute ago. */
  const browserFallback = (): BehavioralEvent => ({
    childId: 8,
    board: consentedBoard,
    eventType: "fallback_used",
    provider: "browser",
    uiActionId: "boardTileTap",
    latencyMs: 1500,
    failureCode: "speak_failed",
    clientEventId: randomUUID(),
    occurredAt: new Date(Date.now() - 60_000).toISOString(),
  });

  it("stores a re-sent (childId, clientEventId) once and counts its fallback once, labelled browser", async () => {
    const storage = new MemoryStorage();
    const event = browserFallback();

    await expect(recordBehavioralVoiceEvent(storage, event)).resolves.toEqual({ ok: true });
    await expect(recordBehavioralVoiceEvent(storage, event)).resolves.toEqual({ ok: true });

    await expect(storage.listVoiceUsageEvents(8)).resolves.toHaveLength(1);
    expect(voiceCounters.recordVoiceTtsFallback).toHaveBeenCalledTimes(1);
    expect(voiceCounters.recordVoiceTtsFallback).toHaveBeenCalledWith("browser");
  });

  it("counts a re-sent tts_failed once", async () => {
    const storage = new MemoryStorage();
    const event: BehavioralEvent = { ...browserFallback(), eventType: "tts_failed", failureCode: "browser_tts_failed" };

    await recordBehavioralVoiceEvent(storage, event);
    await recordBehavioralVoiceEvent(storage, event);

    expect(voiceCounters.recordVoiceTtsFailure).toHaveBeenCalledTimes(1);
    expect(voiceCounters.recordVoiceTtsFailure).toHaveBeenCalledWith("browser_tts_failed", "device");
  });

  it("treats the same clientEventId for two children as two events", async () => {
    const storage = new MemoryStorage();
    const event = browserFallback();

    await recordBehavioralVoiceEvent(storage, event);
    await recordBehavioralVoiceEvent(storage, { ...event, childId: 9 });

    expect(voiceCounters.recordVoiceTtsFallback).toHaveBeenCalledTimes(2);
  });

  it("still stores and counts every event sent without a clientEventId", async () => {
    const storage = new MemoryStorage();
    const event: BehavioralEvent = { ...browserFallback(), clientEventId: undefined };

    await recordBehavioralVoiceEvent(storage, event);
    await recordBehavioralVoiceEvent(storage, event);

    await expect(storage.listVoiceUsageEvents(8)).resolves.toHaveLength(2);
    expect(voiceCounters.recordVoiceTtsFallback).toHaveBeenCalledTimes(2);
  });

  it("keeps the device time in occurredAt apart from the receive time in createdAt", async () => {
    const storage = new MemoryStorage();
    const event = browserFallback();

    await recordBehavioralVoiceEvent(storage, event);

    const [row] = await storage.listVoiceUsageEvents(8);
    expect(row.clientEventId).toBe(event.clientEventId);
    expect(row.occurredAt?.toISOString()).toBe(event.occurredAt);
    expect(row.createdAt.getTime()).toBeGreaterThan(row.occurredAt!.getTime());
  });

  it("applies the ingest latency rules to server-side producers too", async () => {
    const storage = new MemoryStorage();

    await expect(
      recordBehavioralVoiceEvent(storage, {
        childId: 8,
        board: consentedBoard,
        eventType: "voice_sample_enrolled",
        provider: "server",
        latencyMs: 40,
      }),
    ).rejects.toThrow(/latencyMs is not measured/);
    await expect(storage.listVoiceUsageEvents(8)).resolves.toEqual([]);
  });
});

describe("voice failure counter sources (AUX-60)", () => {
  it("labels a server-side failure with the component that reported it", async () => {
    const storage = new MemoryStorage();

    await recordSystemVoiceEvent(storage, {
      component: "node_proxy",
      eventType: "stream_failed",
      provider: "server",
      failureCode: "stream_fetch_failed",
    });

    expect(voiceCounters.recordVoiceTtsFailure).toHaveBeenCalledWith("stream_fetch_failed", "node_proxy");
  });

  it("does not count a consent block as a TTS failure, but still stores it", async () => {
    const storage = new MemoryStorage();

    await recordSystemVoiceEvent(storage, {
      component: "routes",
      eventType: "consent_blocked",
      provider: "server",
      failureCode: "voice_consent_required",
    });

    expect(voiceCounters.recordVoiceTtsFailure).not.toHaveBeenCalled();
    expect((await storage.getVoiceSystemSummary()).consentBlockedCount).toBe(1);
  });
});
