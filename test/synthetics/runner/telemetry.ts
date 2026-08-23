import { metrics, type Counter, type Histogram } from "@opentelemetry/api";
import {
  AggregationTemporalityPreference,
  OTLPMetricExporter,
} from "@opentelemetry/exporter-metrics-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { MeterProvider, PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { ATTR_SERVICE_NAME } from "@opentelemetry/semantic-conventions";
import type { SyntheticsRunnerEnv } from "../../../shared/synthetics/env";
import { loadSyntheticsRunnerEnv } from "../../../shared/synthetics/env";
import type { SyntheticVerdict } from "./verdict";

const METER = "auxel";
let provider: MeterProvider | null = null;
let runs: Counter | null = null;
let pass: Counter | null = null;
let fail: Counter | null = null;
let duration: Histogram | null = null;
let leases: Counter | null = null;

export function startSyntheticsTelemetry(env: SyntheticsRunnerEnv = loadSyntheticsRunnerEnv()): void {
  if (provider) return;
  provider = new MeterProvider({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: env.otelServiceName,
    }),
    readers: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({
          url: `${env.otelEndpoint}/v1/metrics`,
          // Ephemeral Playwright processes must export deltas so the collector
          // accumulates across runs (cumulative resets look flat in Prometheus).
          temporalityPreference: AggregationTemporalityPreference.DELTA,
        }),
        exportIntervalMillis: 2_000,
      }),
    ],
  });
  metrics.setGlobalMeterProvider(provider);
}

export async function shutdownSyntheticsTelemetry(): Promise<void> {
  if (!provider) return;
  await provider.shutdown();
  provider = null;
}

function instruments() {
  const meter = metrics.getMeter(METER);
  runs ??= meter.createCounter("synthetic.runs", { description: "Synthetic browser journeys executed" });
  pass ??= meter.createCounter("synthetic.pass", { description: "Synthetic journeys that passed" });
  fail ??= meter.createCounter("synthetic.fail", { description: "Synthetic journeys that failed" });
  duration ??= meter.createHistogram("synthetic.duration_ms", {
    description: "Synthetic journey duration in milliseconds",
    unit: "ms",
  });
  leases ??= meter.createCounter("synthetic.leases_held", {
    description: "Synthetic account leases acquired by the runner",
  });
}

export function recordSyntheticRun(args: {
  workflow: string;
  severity: string;
  verdict: SyntheticVerdict;
  durationMs: number;
}): void {
  instruments();
  runs?.add(1, { workflow: args.workflow, severity: args.severity, verdict: args.verdict });
  if (args.verdict === "PASS") pass?.add(1, { workflow: args.workflow });
  if (
    args.verdict === "FAIL"
    || args.verdict === "TIMEOUT"
    || args.verdict === "ERROR"
    || args.verdict === "BLOCKED"
  ) {
    fail?.add(1, {
      workflow: args.workflow,
      severity: args.severity,
      verdict: args.verdict,
    });
  }
  duration?.record(args.durationMs, { workflow: args.workflow, verdict: args.verdict });
}

export function setSyntheticLeasesActive(count: number): void {
  instruments();
  leases?.add(count);
}

export function logSyntheticEvent(payload: Record<string, unknown>): void {
  console.log(JSON.stringify({
    service: "auxel-synthetics",
    event_type: "synthetic_run",
    timestamp: new Date().toISOString(),
    ...payload,
  }));
}
