import { isDatabaseConfigured, checkDatabase, db } from "./db";
import { isMailgunConfigured } from "./mailgun";
import { getAppUrl } from "./appUrl";
import { log } from "./log";
import { describeTransportStatus } from "./security/transportPolicy";
import { sql } from "drizzle-orm";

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
  const url = process.env.VOICE_TTS_SERVICE_URL?.trim();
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

export async function logStartupDiagnostics(): Promise<void> {
  const dbStatus = await getDatabaseBootStatus();
  const mailStatus = describeMailgunStatus();
  const redisStatus = describeRedisStatus();
  const voiceStatus = describeVoiceStatus();
  const objectStoreStatus = describeObjectStoreStatus();
  const observabilityStatus = describeObservabilityStatus();
  const outboxStatus = dbStatus === "connected" ? await describeOutboxSchemaStatus() : "n/a";

  log(`Database: ${dbStatus}`);
  log(`Mailgun: ${mailStatus}`);
  log(`Redis / event bus: ${redisStatus}`);
  log(`Outbox schema: ${outboxStatus}`);
  log(`Voice TTS: ${voiceStatus}`);
  log(`Object store: ${objectStoreStatus}`);
  log(`Observability: ${observabilityStatus}`);
  log(`Transport: ${describeTransportStatus()}`);
  log(`PUBLIC_APP_URL: ${getAppUrl()}`);
  log("Crisis crons: sweep 6h, email retry 5m");
}
