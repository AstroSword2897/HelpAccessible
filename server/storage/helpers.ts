import { db, isDatabaseConfigured } from "../db";
import type {
  VoiceSystemEvent,
  VoiceSystemSummary,
  VoiceUsageEvent,
  VoiceUsageSummary,
} from "@shared/schema";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { outboxEvents } from "@shared/schema";

export { isDatabaseConfigured };

export function requireDatabase() {
  if (!db) {
    throw new Error("Database is not configured.");
  }

  return db;
}

/** Soft-claim lease window for claimUnpublishedOutboxEvents (default 30s). */
export function outboxClaimLeaseMs(): number {
  const raw = process.env.OUTBOX_CLAIM_LEASE_MS?.trim();
  if (!raw) return 30_000;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 30_000;
}

export function outboxClaimEligibleWhere(maxAttempts: number) {
  const leaseCutoff = new Date(Date.now() - outboxClaimLeaseMs());
  return and(
    isNull(outboxEvents.publishedAt),
    lt(outboxEvents.attemptCount, maxAttempts),
    or(isNull(outboxEvents.claimedAt), lt(outboxEvents.claimedAt, leaseCutoff)),
  );
}

function percentile(values: number[], pct: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1));
  return sorted[idx] ?? null;
}

export function summarizeVoiceUsageEvents(
  events: VoiceUsageEvent[],
  sampleEnrolled: boolean,
): VoiceUsageSummary {
  const providerCounts: VoiceUsageSummary["providerCounts"] = {
    browser: 0,
    server: 0,
    unknown: 0,
  };
  let requestCount = 0;
  let successCount = 0;
  let failureCount = 0;
  let fallbackCount = 0;
  let lastEventAt: Date | null = null;
  const serverLatencies: number[] = [];

  for (const event of events) {
    providerCounts[event.provider] = (providerCounts[event.provider] ?? 0) + 1;
    if (event.eventType === "tts_requested") requestCount += 1;
    if (event.eventType === "tts_succeeded") successCount += 1;
    if (event.eventType === "tts_failed") failureCount += 1;
    if (event.eventType === "fallback_used") fallbackCount += 1;
    if (event.provider === "server" && event.latencyMs != null && event.eventType === "tts_succeeded") {
      serverLatencies.push(event.latencyMs);
    }
    if (!lastEventAt || new Date(event.createdAt) > lastEventAt) {
      lastEventAt = new Date(event.createdAt);
    }
  }

  return {
    sampleEnrolled,
    requestCount,
    successCount,
    failureCount,
    fallbackCount,
    providerCounts,
    serverLatencyP50Ms: percentile(serverLatencies, 50),
    serverLatencyP95Ms: percentile(serverLatencies, 95),
    lastEventAt,
  };
}

export function summarizeVoiceSystemEvents(events: VoiceSystemEvent[]): VoiceSystemSummary {
  let requestCompletedCount = 0;
  let providerUnavailableCount = 0;
  let upstreamFailureCount = 0;
  let consentBlockedCount = 0;
  let streamFailedCount = 0;
  let lastEventAt: Date | null = null;
  const serverLatencies: number[] = [];

  for (const event of events) {
    if (event.eventType === "request_completed") requestCompletedCount += 1;
    if (event.eventType === "provider_unavailable") providerUnavailableCount += 1;
    if (event.eventType === "upstream_failed") upstreamFailureCount += 1;
    if (event.eventType === "consent_blocked") consentBlockedCount += 1;
    if (event.eventType === "stream_failed") streamFailedCount += 1;
    if (event.eventType === "request_completed" && event.latencyMs != null) {
      serverLatencies.push(event.latencyMs);
    }
    if (!lastEventAt || new Date(event.createdAt) > lastEventAt) {
      lastEventAt = new Date(event.createdAt);
    }
  }

  return {
    requestCompletedCount,
    providerUnavailableCount,
    upstreamFailureCount,
    consentBlockedCount,
    streamFailedCount,
    serverLatencyP50Ms: percentile(serverLatencies, 50),
    serverLatencyP95Ms: percentile(serverLatencies, 95),
    lastEventAt,
  };
}

