/**
 * OpenTelemetry preload entry.
 * Loaded via:
 *   Dev:  tsx --import ./server/instrumentation.ts ...
 *   Prod: node --import ./dist/instrumentation.cjs ...
 *
 * Enabled only when OTEL_EXPORTER_OTLP_ENDPOINT is set
 * and OTEL_SDK_DISABLED is not true.
 *
 * Design goals for a high-volume, ethics-first system:
 * - Failures in the collector never crash or hang the application
 * - Strict data minimization (no SQL text, no request bodies, no secrets)
 * - Hard limits on batch/queue sizes to protect process memory
 * - Configurable sampling so cost and volume stay under control
 */
import { NodeSDK } from "@opentelemetry/sdk-node";
import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { BatchLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace-node";
import { ParentBasedSampler, TraceIdRatioBasedSampler } from "@opentelemetry/sdk-trace-base";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION,
  SEMRESATTRS_DEPLOYMENT_ENVIRONMENT,
} from "@opentelemetry/semantic-conventions";

function isOtelEnabled(): boolean {
  if (process.env.OTEL_SDK_DISABLED === "true" || process.env.OTEL_SDK_DISABLED === "1") {
    return false;
  }
  return Boolean(process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim());
}

function normalizeOtlpBase(endpoint: string): string {
  return endpoint.replace(/\/$/, "");
}

function getSampleRatio(): number {
  const raw = process.env.OTEL_TRACES_SAMPLER_ARG?.trim();
  if (!raw) return 0.1; // default 10 % — safe starting point for high volume
  const ratio = Number(raw);
  if (Number.isNaN(ratio) || ratio < 0 || ratio > 1) return 0.1;
  return ratio;
}

let sdk: NodeSDK | null = null;

export function startOpenTelemetry(): void {
  if (!isOtelEnabled()) return;
  if (sdk) return;

  const base = normalizeOtlpBase(process.env.OTEL_EXPORTER_OTLP_ENDPOINT!.trim());
  const serviceName = process.env.OTEL_SERVICE_NAME?.trim() || "auxel";
  const serviceVersion = process.env.npm_package_version || process.env.SERVICE_VERSION || "unknown";
  const environment = process.env.NODE_ENV || process.env.DEPLOYMENT_ENVIRONMENT || "development";

  // Short timeout so an unreachable collector cannot hang startup or export ticks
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

  // Explicit BatchSpanProcessor with hard limits (important under high load)
  const spanProcessor = new BatchSpanProcessor(traceExporter, {
    scheduledDelayMillis: 5_000,
    exportTimeoutMillis: exporterTimeoutMillis,
    maxExportBatchSize: 512,
    maxQueueSize: 2048, // protects memory if collector is slow
  });

  sdk = new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: serviceName,
      [ATTR_SERVICE_VERSION]: serviceVersion,
      [SEMRESATTRS_DEPLOYMENT_ENVIRONMENT]: environment,
    }),

    // Explicit sampling — critical for cost & volume control
    sampler: new ParentBasedSampler({
      root: new TraceIdRatioBasedSampler(getSampleRatio()),
    }),

    spanProcessors: [spanProcessor],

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
        maxExportBatchSize: 512,
        maxQueueSize: 2048,
      }),
    ],

    instrumentations: [
      getNodeAutoInstrumentations({
        // High-noise / low-value
        "@opentelemetry/instrumentation-fs": { enabled: false },

        // Ethics + security: never capture SQL text or bind parameters
        "@opentelemetry/instrumentation-pg": {
          enhancedDatabaseReporting: false,
          requestHook: () => {
            // Intentionally empty — do not attach query strings or params
          },
        },

        // Useful runtime metrics
        "@opentelemetry/instrumentation-runtime-node": {
          enabled: true,
        },

        // Pino → OTEL bridge (matches the logger we finalized)
        "@opentelemetry/instrumentation-pino": {
          enabled: true,
          logKeys: {
            traceId: "trace_id",
            spanId: "span_id",
            traceFlags: "trace_flags",
          },
        },

        // Optional: disable HTTP body capture if the instrumentation ever adds it
        // "@opentelemetry/instrumentation-http": {
        //   headersToSpanAttributes: { /* only safe headers */ },
        // },
      }),
    ],
  });

  try {
    sdk.start();
    console.log(
      `[otel] started → ${base} (service=${serviceName}, env=${environment}, sample=${getSampleRatio()})`
    );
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