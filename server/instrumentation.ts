/**
 * OpenTelemetry preload entry. Loaded via:
 *   Dev:  tsx --import ./server/instrumentation.ts ...
 *   Prod: node --import ./dist/instrumentation.cjs ...
 *
 * Enabled only when OTEL_EXPORTER_OTLP_ENDPOINT is set and OTEL_SDK_DISABLED is not true.
 * Exporter failures must never crash the process or hang request handling.
 */
import { NodeSDK } from "@opentelemetry/sdk-node";
import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { BatchLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { ATTR_SERVICE_NAME } from "@opentelemetry/semantic-conventions";

function isOtelEnabled(): boolean {
  if (process.env.OTEL_SDK_DISABLED === "true" || process.env.OTEL_SDK_DISABLED === "1") {
    return false;
  }
  return Boolean(process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim());
}

function normalizeOtlpBase(endpoint: string): string {
  return endpoint.replace(/\/$/, "");
}

let sdk: NodeSDK | null = null;

export function startOpenTelemetry(): void {
  if (!isOtelEnabled()) return;
  if (sdk) return;

  const base = normalizeOtlpBase(process.env.OTEL_EXPORTER_OTLP_ENDPOINT!.trim());
  const serviceName = process.env.OTEL_SERVICE_NAME?.trim() || "auxel";

  // Short export timeout so an unreachable collector cannot hang startup or ticks.
  const exporterTimeoutMillis = 5_000;

  const traceExporter = new OTLPTraceExporter({
    url: `${base}/v1/traces`,
    timeoutMillis: exporterTimeoutMillis,
  });
  const metricExporter = new OTLPMetricExporter({
    url: `${base}/v1/metrics`,
    timeoutMillis: exporterTimeoutMillis,
  });
  const logExporter = new OTLPLogExporter({
    url: `${base}/v1/logs`,
    timeoutMillis: exporterTimeoutMillis,
  });

  sdk = new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: serviceName,
    }),
    traceExporter,
    metricReader: new PeriodicExportingMetricReader({
      exporter: metricExporter,
      exportIntervalMillis: 15_000,
      exportTimeoutMillis: exporterTimeoutMillis,
    }),
    logRecordProcessors: [
      new BatchLogRecordProcessor({
        exporter: logExporter,
        scheduledDelayMillis: 5_000,
        exportTimeoutMillis: exporterTimeoutMillis,
      }),
    ],
    instrumentations: [
      getNodeAutoInstrumentations({
        "@opentelemetry/instrumentation-fs": { enabled: false },
        "@opentelemetry/instrumentation-pg": {
          // Do not capture SQL text / bind parameters (OTP hashes, tokens, auth data).
          enhancedDatabaseReporting: false,
          requestHook: (_span, _queryInfo) => {
            // Intentionally empty: avoid attaching query strings or params as attributes.
          },
        },
        "@opentelemetry/instrumentation-runtime-node": {
          enabled: true,
        },
        "@opentelemetry/instrumentation-pino": {
          enabled: true,
          logKeys: {
            traceId: "trace_id",
            spanId: "span_id",
            traceFlags: "trace_flags",
          },
        },
      }),
    ],
  });

  try {
    sdk.start();
    console.log(`[otel] started → ${base} (service=${serviceName}; traces+metrics+logs)`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[otel] failed to start (continuing without telemetry)", message);
    sdk = null;
  }
}

export async function shutdownOpenTelemetry(): Promise<void> {
  if (!sdk) return;
  try {
    await sdk.shutdown();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn("[otel] shutdown error", message);
  } finally {
    sdk = null;
  }
}

startOpenTelemetry();
