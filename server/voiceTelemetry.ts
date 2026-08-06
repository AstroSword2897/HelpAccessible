import { z } from "zod";
import { normalizeCommunicationBoard } from "@shared/communicationBoard";
import type {
  CommunicationBoardSettings,
  InsertVoiceSystemEvent,
  InsertVoiceUsageEvent,
  VoiceSystemSummary,
  VoiceUsageSummary,
} from "@shared/schema";
import { voiceAnalyticsEventIngestSchema, voiceTelemetryProviderSchema, voiceUsageEventTypeSchema } from "@shared/routes";
import type { IStorage } from "./storage";
import { getVoiceApiClient, isVoiceApiEnabled } from "./voiceApi";
import { recordVoiceUsageEvent } from "./observability/metrics";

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

const behavioralEventSchema = voiceAnalyticsEventIngestSchema.extend({
  childId: z.number().int().positive(),
});

const systemEventSchema = z.object({
  component: systemComponentSchema,
  eventType: systemEventTypeSchema,
  provider: voiceTelemetryProviderSchema.default("unknown"),
  latencyMs: z.number().int().min(0).max(120_000).optional(),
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
  if (isVoiceApiEnabled()) {
    // voice-api checks consent itself against voice.enrollments.caregiver_consent_at
    // (migrated from this same board.voice.caregiverConsentAt field by ADR 003), so
    // the local canCollectChildVoiceTelemetry(args.board) check is skipped here.
    const parsed = behavioralEventSchema.parse(args);
    const result = await getVoiceApiClient().recordUsageEvent(parsed);
    if (result.ok) recordVoiceUsageEvent(parsed.eventType);
    return result;
  }
  if (!canCollectChildVoiceTelemetry(args.board)) {
    return { ok: false, reason: "consent_required" };
  }
  const payload = sanitizeBehavioralInsert(args);
  await storage.createVoiceUsageEvent(payload);
  recordVoiceUsageEvent(payload.eventType);
  return { ok: true };
}

export async function recordSystemVoiceEvent(
  storage: IStorage,
  args: z.input<typeof systemEventSchema>,
): Promise<void> {
  if (isVoiceApiEnabled()) {
    const parsed = systemEventSchema.parse(args);
    await getVoiceApiClient().recordSystemEvent(parsed);
    return;
  }
  const payload = sanitizeSystemInsert(args);
  await storage.createVoiceSystemEvent(payload);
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
