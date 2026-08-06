/**
 * Voice-owned usage/system telemetry. Consent is checked against
 * voice.enrollments directly (no dependency on the monolith's child-profile
 * JSON) since caregiver_consent_at was migrated into this schema in ADR 003.
 */
import { z } from "zod";
import { eq } from "drizzle-orm";
import {
  voiceEnrollments,
  voiceSystemEventsShadow,
  voiceUsageEventsShadow,
} from "@shared/voiceSchema";
import { voiceDb, VoiceDatabaseUnavailableError } from "./db";

const uiActionIdSchema = z.string().min(1).max(64).regex(/^[A-Za-z][A-Za-z0-9_-]*$/);
const failureCodeSchema = z.string().min(1).max(64).regex(/^[a-z0-9._-]+$/);
const providerSchema = z.enum(["browser", "server", "unknown"]).default("unknown");

export const usageEventSchema = z.object({
  childId: z.number().int().positive(),
  eventType: z.enum([
    "voice_sample_enrolled",
    "voice_sample_removed",
    "tts_requested",
    "tts_succeeded",
    "tts_failed",
    "fallback_used",
  ]),
  provider: providerSchema,
  uiActionId: uiActionIdSchema.optional(),
  latencyMs: z.number().int().min(0).max(120_000).optional(),
  failureCode: failureCodeSchema.optional(),
});

export const systemEventSchema = z.object({
  component: z.enum(["client", "routes", "node_proxy", "voice_service"]),
  eventType: z.enum([
    "request_completed",
    "service_error",
    "provider_unavailable",
    "upstream_failed",
    "consent_blocked",
    "stream_failed",
  ]),
  provider: providerSchema,
  latencyMs: z.number().int().min(0).max(120_000).optional(),
  statusCode: z.number().int().min(100).max(599).optional(),
  failureCode: failureCodeSchema.optional(),
});

export type UsageEventInput = z.input<typeof usageEventSchema>;
export type SystemEventInput = z.input<typeof systemEventSchema>;

async function hasCaregiverConsent(childId: number): Promise<boolean> {
  if (!voiceDb) throw new VoiceDatabaseUnavailableError();
  const [row] = await voiceDb
    .select({ caregiverConsentAt: voiceEnrollments.caregiverConsentAt })
    .from(voiceEnrollments)
    .where(eq(voiceEnrollments.childId, childId))
    .limit(1);
  return Boolean(row?.caregiverConsentAt);
}

export async function recordUsageEvent(
  input: UsageEventInput,
): Promise<{ ok: true } | { ok: false; reason: "consent_required" }> {
  if (!voiceDb) throw new VoiceDatabaseUnavailableError();
  const parsed = usageEventSchema.parse(input);
  if (!(await hasCaregiverConsent(parsed.childId))) {
    return { ok: false, reason: "consent_required" };
  }
  await voiceDb.insert(voiceUsageEventsShadow).values({
    childId: parsed.childId,
    privacyClass: "behavioral",
    eventType: parsed.eventType,
    provider: parsed.provider,
    uiActionId: parsed.uiActionId,
    latencyMs: parsed.latencyMs,
    failureCode: parsed.failureCode,
  });
  return { ok: true };
}

export async function recordSystemEvent(input: SystemEventInput): Promise<void> {
  if (!voiceDb) throw new VoiceDatabaseUnavailableError();
  const parsed = systemEventSchema.parse(input);
  await voiceDb.insert(voiceSystemEventsShadow).values({
    privacyClass: "system",
    component: parsed.component,
    eventType: parsed.eventType,
    provider: parsed.provider,
    latencyMs: parsed.latencyMs,
    statusCode: parsed.statusCode,
    failureCode: parsed.failureCode,
  });
}
