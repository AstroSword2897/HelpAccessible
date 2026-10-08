import { z } from "zod";
import { normalizeCommunicationBoard } from "@shared/communicationBoard";
import type {
  CommunicationBoardSettings,
  InsertVoiceSystemEvent,
  InsertVoiceUsageEvent,
  VoiceSystemSummary,
  VoiceUsageSummary,
} from "@shared/schema";
import {
  checkVoiceAnalyticsEvent,
  VOICE_TELEMETRY_MAX_LATENCY_MS,
  voiceAnalyticsEventFieldsSchema,
  voiceTelemetryProviderSchema,
  voiceUsageEventTypeSchema,
} from "@shared/routes";
import type { IStorage } from "./storage";
import { recordVoiceTtsFailure, recordVoiceTtsFallback } from "./observability/metrics";

const uiActionIdSchema = z.string().min(1).max(64).regex(/^[A-Za-z][A-Za-z0-9_-]*$/);
const failureCodeSchema = z.string().min(1).max(64).regex(/^[a-z0-9._-]+$/);
const systemComponentSchema = z.enum(["client", "routes", "node_proxy", "voice_service"]);
const systemEventTypeSchema = z.enum([
  "request_completed",
  "service_error",
  "provider_unavailable",
  "upstream_failed",
  "consent_blocked",
  "stream_failed",
]);

/** Same cross-field rules as the ingest route, so server-side producers can't bypass them. */
const behavioralEventSchema = voiceAnalyticsEventFieldsSchema
  .extend({ childId: z.number().int().positive() })
  .superRefine(checkVoiceAnalyticsEvent);

const systemEventSchema = z.object({
  component: systemComponentSchema,
  eventType: systemEventTypeSchema,
  provider: voiceTelemetryProviderSchema.default("unknown"),
  latencyMs: z.number().int().min(0).max(VOICE_TELEMETRY_MAX_LATENCY_MS).optional(),
  statusCode: z.number().int().min(100).max(599).optional(),
  failureCode: failureCodeSchema.optional(),
});

function sanitizeBehavioralInsert(input: z.input<typeof behavioralEventSchema>): InsertVoiceUsageEvent {
  const parsed = behavioralEventSchema.parse(input);
  return {
    childId: parsed.childId,
    privacyClass: "behavioral",
    eventType: parsed.eventType,
    provider: parsed.provider,
    uiActionId: parsed.uiActionId,
    latencyMs: parsed.latencyMs,
    failureCode: parsed.failureCode,
    clientEventId: parsed.clientEventId,
    occurredAt: parsed.occurredAt === undefined ? undefined : new Date(parsed.occurredAt),
  };
}

function sanitizeSystemInsert(input: z.input<typeof systemEventSchema>): InsertVoiceSystemEvent {
  const parsed = systemEventSchema.parse(input);
  return {
    privacyClass: "system",
    component: parsed.component,
    eventType: parsed.eventType,
    provider: parsed.provider,
    latencyMs: parsed.latencyMs,
    statusCode: parsed.statusCode,
    failureCode: parsed.failureCode,
  };
}

export function canCollectChildVoiceTelemetry(board: CommunicationBoardSettings | null | undefined): boolean {
  const normalized = normalizeCommunicationBoard(board ?? {});
  return Boolean(normalized.voice?.caregiverConsentAt);
}

export async function recordBehavioralVoiceEvent(
  storage: IStorage,
  args: z.input<typeof behavioralEventSchema> & { board: CommunicationBoardSettings | null | undefined },
): Promise<{ ok: true } | { ok: false; reason: "consent_required" }> {
  if (!canCollectChildVoiceTelemetry(args.board)) {
    return { ok: false, reason: "consent_required" };
  }
  const payload = sanitizeBehavioralInsert(args);
  const row = await storage.createVoiceUsageEvent(payload);
  // Null means this (childId, clientEventId) was already recorded: a re-send counts once.
  if (!row) return { ok: true };
  if (payload.eventType === "tts_failed" && payload.failureCode) {
    recordVoiceTtsFailure(payload.failureCode, "device");
  }
  if (payload.eventType === "fallback_used") {
    recordVoiceTtsFallback(payload.provider ?? "unknown");
  }
  return { ok: true };
}

export async function recordSystemVoiceEvent(
  storage: IStorage,
  args: z.input<typeof systemEventSchema>,
): Promise<void> {
  const payload = sanitizeSystemInsert(args);
  await storage.createVoiceSystemEvent(payload);
  // A consent block is a refusal to record, not a TTS failure: it stays a voice_system_events row only.
  if (payload.failureCode && payload.eventType !== "consent_blocked") {
    recordVoiceTtsFailure(payload.failureCode, payload.component);
  }
}

export function serializeVoiceUsageSummary(summary: VoiceUsageSummary) {
  return {
    ...summary,
    lastEventAt: summary.lastEventAt ? new Date(summary.lastEventAt).toISOString() : null,
  };
}

export function serializeVoiceSystemSummary(summary: VoiceSystemSummary) {
  return {
    ...summary,
    lastEventAt: summary.lastEventAt ? new Date(summary.lastEventAt).toISOString() : null,
  };
}

export const voiceTelemetrySchemas = {
  behavioralEvent: behavioralEventSchema,
  systemEvent: systemEventSchema,
  uiActionId: uiActionIdSchema,
  failureCode: failureCodeSchema,
  behavioralEventType: voiceUsageEventTypeSchema,
};
