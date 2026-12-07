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
import { AggregationType, PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace-node";
import { ParentBasedSampler, TraceIdRatioBasedSampler } from "@opentelemetry/sdk-trace-base";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  ATTR_SERVICE_INSTANCE_ID,
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION,
  SEMRESATTRS_DEPLOYMENT_ENVIRONMENT,
} from "@opentelemetry/semantic-conventions";
import { randomUUID } from "node:crypto";
import { releaseId } from "./release";

/**
 * The behavior alert budget is 2.5 seconds. Explicit edges around that budget keep p95 useful;
 * otherwise a coarse default bucket can only say that latency was somewhere between 2.5s and 5s.
 */
export const BEHAVIOR_PIPELINE_DURATION_BUCKETS_MS = [
  5, 10, 25, 50, 100, 250, 500, 750, 1_000, 1_500, 2_000, 2_500, 3_000, 4_000, 5_000, 10_000,
];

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

/**
 * Resource attributes for this process's telemetry.
 * `service.instance.id` tells instances of one service apart. Without it, every instance exports
 * identical series and the collector keeps whichever arrived last. A local repro showed one of two
 * processes vanishing from Prometheus: 1.0/s reported for a true 6.0/s, with no counter resets.
 * A deployment sets OTEL_SERVICE_INSTANCE_ID to a stable id; otherwise each process start gets a
 * new UUID.
 */
export function otelResourceAttributes(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  return {
    [ATTR_SERVICE_NAME]: env.OTEL_SERVICE_NAME?.trim() || "auxel",
    // The build's commit SHA (stamped by script/build.ts; "dev" from source), not the never-bumped
    // package.json version, so series can be told apart across deploys. SERVICE_VERSION overrides.
    [ATTR_SERVICE_VERSION]: env.SERVICE_VERSION?.trim() || releaseId(),
    // DEPLOYMENT_ENVIRONMENT first: staging runs with NODE_ENV=production, so NODE_ENV cannot name it.
    [SEMRESATTRS_DEPLOYMENT_ENVIRONMENT]: env.DEPLOYMENT_ENVIRONMENT?.trim() || env.NODE_ENV || "development",
    [ATTR_SERVICE_INSTANCE_ID]: env.OTEL_SERVICE_INSTANCE_ID?.trim() || randomUUID(),
  };
}

/**
 * One SDK per process. The production build bundles this module twice: dist/instrumentation.cjs (the
 * --import preload) and a copy inside dist/index.cjs, which the shutdown handler imports. Module-level
 * state would give each copy its own SDK, so the shutdown import started a second SDK and the preloaded
 * one was never flushed. The SDK lives on globalThis under a registry symbol that every copy shares.
 */
const SDK_KEY = Symbol.for("auxel.otel.sdk");
const sdkHolder = globalThis as typeof globalThis & { [SDK_KEY]?: NodeSDK };

export function startOpenTelemetry(): void {
  if (!isOtelEnabled()) return;
  if (sdkHolder[SDK_KEY]) return;

  const base = normalizeOtlpBase(process.env.OTEL_EXPORTER_OTLP_ENDPOINT!.trim());
  const resourceAttributes = otelResourceAttributes();
  const serviceName = resourceAttributes[ATTR_SERVICE_NAME];
  const environment = resourceAttributes[SEMRESATTRS_DEPLOYMENT_ENVIRONMENT];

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

  const sdk = new NodeSDK({
    resource: resourceFromAttributes(resourceAttributes),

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

    views: [
      {
        instrumentName: "behavior.pipeline.duration_ms",
        aggregation: {
          type: AggregationType.EXPLICIT_BUCKET_HISTOGRAM,
          options: { boundaries: BEHAVIOR_PIPELINE_DURATION_BUCKETS_MS, recordMinMax: true },
        },
      },
    ],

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

        // server/log.ts forwards Pino's redacted JSON itself. The package hook does not observe ESM
        // imports under tsx, and enabling both paths in production would duplicate every record.
        "@opentelemetry/instrumentation-pino": {
          enabled: false,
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
    sdkHolder[SDK_KEY] = sdk;
    console.log(
      `[otel] started → ${base} (service=${serviceName}, env=${environment}, sample=${getSampleRatio()})`
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[otel] failed to start (continuing without telemetry)", message);
  }
}

/** Flushes and stops this process's SDK, whichever bundled copy of this module started it. */
export async function shutdownOpenTelemetry(): Promise<void> {
  const sdk = sdkHolder[SDK_KEY];
  if (!sdk) return;
  try {
    await sdk.shutdown();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn("[otel] shutdown error", message);
  } finally {
    delete sdkHolder[SDK_KEY];
  }
}

startOpenTelemetry();
