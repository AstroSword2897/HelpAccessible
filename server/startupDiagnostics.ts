import { isDatabaseConfigured, checkDatabase, db } from "./db";
import { isMailgunConfigured } from "./mailgun";
import { getAppUrl } from "./appUrl";
import { log } from "./log";
import { describeTransportStatus } from "./security/transportPolicy";
import { isSyntheticsEnabled } from "./synthetics/guard";
import { sql } from "drizzle-orm";
import { voiceServiceBaseUrl } from "./voiceServiceRuntimeConfig";

export type DatabaseBootStatus = "connected" | "in-memory" | "failed";

export async function getDatabaseBootStatus(): Promise<DatabaseBootStatus> {
  if (!isDatabaseConfigured) return "in-memory";
  const ok = await checkDatabase();
  return ok ? "connected" : "failed";
}

export function describeMailgunStatus(): string {
  if (!process.env.EMAIL_FROM?.trim()) return "missing EMAIL_FROM";
  if (!isMailgunConfigured()) return "missing MAILGUN_API_KEY or MAILGUN_DOMAIN";
  return "configured";
}

/** Redis is optional: code for sessions + outbox→Streams exists; an instance is not shipped with the repo. */
export function describeRedisStatus(): string {
  if (!process.env.REDIS_URL?.trim()) {
    return "off (no REDIS_URL) — sessions: DB; event bus relay: off; outbox rows stay in Postgres if table exists";
  }
  return "on (REDIS_URL set) — sessions + outbox relay → Redis Streams";
}

export function describeVoiceStatus(): string {
  const url = voiceServiceBaseUrl();
  if (!url) return "off (no VOICE_TTS_SERVICE_URL) — browser Web Speech fallback";
  return `URL set (${url}) — cloned TTS only if that process is listening`;
}

export function describeObjectStoreStatus(): string {
  if (process.env.OBJECT_STORE_BUCKET?.trim()) return "S3/R2 (OBJECT_STORE_BUCKET set)";
  return "local filesystem (uploads/object-store/)";
}

/** Opt-in OpenTelemetry; off unless OTEL_EXPORTER_OTLP_ENDPOINT is set. */
export function describeObservabilityStatus(): string {
  if (process.env.OTEL_SDK_DISABLED === "true" || process.env.OTEL_SDK_DISABLED === "1") {
    return "off (OTEL_SDK_DISABLED)";
  }
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim();
  if (!endpoint) return "off (no OTEL_EXPORTER_OTLP_ENDPOINT)";
  const service = process.env.OTEL_SERVICE_NAME?.trim() || "auxel";
  return `on → ${endpoint} (service=${service})`;
}

export async function describeOutboxSchemaStatus(): Promise<string> {
  if (!db) return "n/a (in-memory storage)";
  try {
    const result = await db.execute(sql`SELECT to_regclass('public.outbox_events') IS NOT NULL AS present`);
    const row = (result as unknown as { rows?: Array<{ present: boolean | null }> }).rows?.[0]
      ?? (result as unknown as Array<{ present: boolean | null }>)[0];
    const present = Boolean(row?.present);
    return present
      ? "table present (relay publishes only when REDIS_URL is set)"
      : "MISSING table — apply migrations/031_outbox_events.sql (+ 032); producers may fail on outbox co-commit";
  } catch (e) {
    return `check failed (${e instanceof Error ? e.message : String(e)})`;
  }
}

export function describeSyntheticsStatus(): string {
  if (!isSyntheticsEnabled()) return "off (SYNTHETICS_ENABLED unset)";
  const secret = process.env.SYNTHETICS_SHARED_SECRET?.trim();
  if (!secret || secret.length < 16) {
    return "ENABLED but misconfigured (SYNTHETICS_SHARED_SECRET missing or too short)";
  }
  const env = process.env.SYNTHETICS_ENVIRONMENT?.trim() || "staging";
  return `on (environment=${env}; lease API at /internal/synthetics/*)`;
}

export async function describeInstructionalSchemaStatus(): Promise<string> {
  if (!db) return "n/a (in-memory storage)";
  try {
    const result = await db.execute(sql`
      SELECT
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'child_profiles'
            AND column_name = 'instructional_support'
        ) AS has_instructional_support,
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'child_profiles'
            AND column_name = 'instructional_pilot_opt_in'
        ) AS has_pilot_opt_in,
        to_regclass('public.instructional_decisions') IS NOT NULL AS has_decisions,
        to_regclass('public.instructional_review_queue') IS NOT NULL AS has_review_queue
    `);
    const row = (result as unknown as {
      rows?: Array<{
        has_instructional_support: boolean | null;
        has_pilot_opt_in: boolean | null;
        has_decisions: boolean | null;
        has_review_queue: boolean | null;
      }>;
    }).rows?.[0]
      ?? (result as unknown as Array<{
        has_instructional_support: boolean | null;
        has_pilot_opt_in: boolean | null;
        has_decisions: boolean | null;
        has_review_queue: boolean | null;
      }>)[0];
    const hasSupport = Boolean(row?.has_instructional_support);
    const hasPilot = Boolean(row?.has_pilot_opt_in);
    const hasDecisions = Boolean(row?.has_decisions);
    const hasReview = Boolean(row?.has_review_queue);
    return hasSupport && hasPilot && hasDecisions && hasReview
      ? "columns + tables present (043–046)"
      : `MISSING — apply migrations/042–046 (support=${hasSupport} pilot=${hasPilot} decisions=${hasDecisions} review=${hasReview})`;
  } catch (e) {
    return `check failed (${e instanceof Error ? e.message : String(e)})`;
  }
}

export async function logStartupDiagnostics(): Promise<void> {
  const dbStatus = await getDatabaseBootStatus();
  const mailStatus = describeMailgunStatus();
  const redisStatus = describeRedisStatus();
  const voiceStatus = describeVoiceStatus();
  const objectStoreStatus = describeObjectStoreStatus();
  const observabilityStatus = describeObservabilityStatus();
  const outboxStatus = dbStatus === "connected" ? await describeOutboxSchemaStatus() : "n/a";
  const instructionalStatus =
    dbStatus === "connected" ? await describeInstructionalSchemaStatus() : "n/a";

  log(`Database: ${dbStatus}`);
  log(`Mailgun: ${mailStatus}`);
  log(`Redis / event bus: ${redisStatus}`);
  log(`Outbox schema: ${outboxStatus}`);
  log(`Instructional schema: ${instructionalStatus}`);
  log(`Voice TTS: ${voiceStatus}`);
  log(`Object store: ${objectStoreStatus}`);
  log(`Observability: ${observabilityStatus}`);
  log(`Synthetics: ${describeSyntheticsStatus()}`);
  log(`Transport: ${describeTransportStatus()}`);
  log(`PUBLIC_APP_URL: ${getAppUrl()}`);
  log("Crisis crons: sweep 6h, email retry 5m");
}
