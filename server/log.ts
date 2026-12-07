/**
 * Production-grade structured JSON logging.
 *
 * Architecture:
 *
 * Pino
 *   ↓ stdout
 * Redacted JSON tee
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
import { logs, SeverityNumber, type LogAttributes } from "@opentelemetry/api-logs";
import { Writable } from "node:stream";
import { getRequestLogContext } from "./requestContext";
import { shouldIncludeSessionCorrelationInLogs } from "./security/transportPolicy";

const serviceName = process.env.OTEL_SERVICE_NAME?.trim() || "auxel";

type SerializedLogRecord = Record<string, unknown> & {
  level?: string;
  msg?: string;
};

const severityNumbers: Record<string, SeverityNumber> = {
  trace: SeverityNumber.TRACE,
  debug: SeverityNumber.DEBUG,
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
  fatal: SeverityNumber.FATAL,
};

const otelAttributeKeys = [
  "service",
  "event_type",
  "request_id",
  "correlation_id",
  "synthetic_run_id",
  "trace_id",
  "span_id",
  "component",
] as const;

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

/** The app logger's options on a given destination (stdout by default); tests pass a capturing stream. */
export function createLogger(destination?: pino.DestinationStream): pino.Logger {
  if (destination) return pino(loggerOptions(), destination);
  return otelLogsEnabled() ? pino(loggerOptions(), createOtelLogDestination(process.stdout)) : pino(loggerOptions());
}

function otelLogsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.OTEL_SDK_DISABLED === "true" || env.OTEL_SDK_DISABLED === "1") return false;
  return Boolean(env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim());
}

/**
 * Pino's OpenTelemetry instrumentation does not see ESM imports under the tsx development runtime.
 * This destination receives Pino's already-redacted JSON, keeps stdout unchanged, and forwards the
 * same safe line through the OpenTelemetry Logs API. Parsing before redaction would bypass the logger's
 * privacy rules, so the bridge deliberately lives after Pino serialization.
 */
export function createOtelLogDestination(
  stdout: NodeJS.WritableStream,
  emitLine: (line: string) => void = emitOtelLogLine,
): Writable {
  let pending = "";

  const forwardCompleteLines = (text: string): void => {
    pending += text;
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) {
      if (line) emitLine(line);
    }
  };

  return new Writable({
    write(chunk, _encoding, done) {
      const text = Buffer.isBuffer(chunk) ? chunk.toString() : String(chunk);
      forwardCompleteLines(text);

      if (stdout.write(text)) done();
      else stdout.once("drain", done);
    },
    final(done) {
      if (pending) emitLine(pending);
      pending = "";
      done();
    },
  });
}

function emitOtelLogLine(line: string): void {
  let record: SerializedLogRecord;
  try {
    record = JSON.parse(line) as SerializedLogRecord;
  } catch {
    record = {};
  }

  const severityText = typeof record.level === "string" ? record.level : "info";
  const attributes: LogAttributes = { "log.source": "pino" };
  for (const key of otelAttributeKeys) {
    const value = record[key];
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      attributes[key] = value;
    }
  }

  logs.getLogger("auxel.pino").emit({
    body: line,
    severityNumber: severityNumbers[severityText] ?? SeverityNumber.INFO,
    severityText,
    attributes,
    context: context.active(),
  });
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
       * The explicit trace fields keep stdout and Loki searchable with the same identifiers.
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
