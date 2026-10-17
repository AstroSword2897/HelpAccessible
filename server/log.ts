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
      err(error) {
        return {
          type: error.name,
          message: error.message,
          stack: error.stack,
        };
      },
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