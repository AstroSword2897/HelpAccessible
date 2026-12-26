/**
 * Production-grade structured JSON logging.
 *
 * Architecture:
 *
 * Pino
 *   ↓ stdout
 * @opentelemetry/instrumentation-pino
 *   ↓
 * OpenTelemetry Collector
 *   ↓
 * Loki
 *
 * Features:
 * - Stable object shapes for V8 optimization
 * - Request correlation context
 * - OTEL trace fallback support
 * - Structured error serialization
 * - Defensive message handling
 */

import pino from "pino";
import { context, trace } from "@opentelemetry/api";
import { getRequestLogContext } from "./requestContext";
import { shouldIncludeSessionCorrelationInLogs } from "./security/transportPolicy";

const serviceName = process.env.OTEL_SERVICE_NAME?.trim() || "auxel";

type LogContext = {
  request_id?: string;
  correlation_id?: string;
  user_id?: string | number;
  session_id?: string;
  event_type?: string;
  trace_id?: string;
  span_id?: string;
  synthetic_run_id?: string;
};

/**
 * OBS-1 §2.4: secrets a log call might carry, at the top level and one level down (pino wildcards match one
 * level). Response bodies are kept out of logs separately (server/http/responseLogPreview.ts).
 */
const SECRET_FIELDS = ["password", "token", "secret"] as const;
export const LOG_REDACT_PATHS: readonly string[] = [
  "req.headers.authorization",
  "req.headers.cookie",
  "headers.authorization",
  "headers.cookie",
  ...SECRET_FIELDS,
  ...SECRET_FIELDS.map((field) => `*.${field}`),
];

/**
 * The `err` field as structured JSON. Most call sites log `err: e instanceof Error ? e.message : String(e)`, a
 * string: treating every value as an Error turned those into `{}`, and the logs lost the cause of every failure.
 */
export function serializeLogError(value: unknown): { type?: string; message: string; stack?: string } {
  if (value instanceof Error) return { type: value.name, message: value.message, stack: value.stack };
  if (value && typeof value === "object" && "message" in value) {
    const v = value as { name?: unknown; message?: unknown; stack?: unknown };
    return {
      type: typeof v.name === "string" ? v.name : undefined,
      message: String(v.message),
      stack: typeof v.stack === "string" ? v.stack : undefined,
    };
  }
  return { message: typeof value === "string" ? value : JSON.stringify(value) ?? String(value) };
}

const EMAIL_ADDRESS = /[^\s<>"'@,;:()[\]]+@[^\s<>"'@,;:()[\]]+\.[^\s<>"'@,;:()[\]]+/g;

/**
 * F-5 / SEC-07: provider error text (SMTP replies, API bodies) can name the recipient. Each address becomes "[email]"
 * before the text is logged.
 */
export function withoutEmailAddresses(text: string): string {
  return text.replace(EMAIL_ADDRESS, "[email]");
}

/** The app logger's options on a given destination (stdout by default); tests pass a capturing stream. */
export function createLogger(destination?: pino.DestinationStream): pino.Logger {
  return destination ? pino(loggerOptions(), destination) : pino(loggerOptions());
}

function loggerOptions(): pino.LoggerOptions {
  return {
    level: process.env.LOG_LEVEL?.trim() || "info",

    base: {
      service: serviceName,
    },

    timestamp: pino.stdTimeFunctions.isoTime,

    redact: { paths: [...LOG_REDACT_PATHS], censor: "[Redacted]" },

    /**
     * Stable object shape:
     *
     * Every log record receives the same fields.
     * Missing values remain undefined instead of changing
     * the object structure dynamically.
     *
     * This improves V8 hidden-class optimization.
     */
    mixin(): LogContext {
      const reqCtx = getRequestLogContext();
      const includeSession = shouldIncludeSessionCorrelationInLogs();

      /**
       * Normally injected automatically by:
       *
       * @opentelemetry/instrumentation-pino
       *
       * This fallback protects against deployments where
       * instrumentation is unavailable or misconfigured.
       */
      const activeSpan = trace.getSpan(context.active());
      const spanContext = activeSpan?.spanContext();

      return {
        request_id: reqCtx.request_id ?? undefined,
        correlation_id: reqCtx.correlation_id ?? undefined,
        user_id: includeSession ? (reqCtx.user_id ?? undefined) : undefined,
        session_id: includeSession ? (reqCtx.session_id ?? undefined) : undefined,
        event_type: reqCtx.event_type ?? undefined,
        trace_id: spanContext?.traceId ?? undefined,
        span_id: spanContext?.spanId ?? undefined,
        synthetic_run_id: reqCtx.synthetic_run_id ?? undefined,
      };
    },

    formatters: {
      level(label) {
        return {
          level: label,
        };
      },
    },

    /**
     * Normalize errors into structured JSON.
     */
    serializers: {
      err: serializeLogError,
    },
  };
}

export const logger = createLogger();


/**
 * Backward-compatible application logger.
 *
 * Converts legacy string logs into structured events
 * while preserving Pino's native msg field.
 */
export function log(
  message: string,
  source = "express"
): void {
  const maxLength = 1024;

  const safeMessage =
    message.length > maxLength
      ? `${message.slice(0, maxLength)}...[truncated]`
      : message;

  logger.info(
    {
      event_type: "app_log",
      source,
      message_length: message.length,
    },
    safeMessage
  );
}