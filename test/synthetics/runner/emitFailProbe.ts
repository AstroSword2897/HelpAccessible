/**
 * Emits synthetic FAIL metrics so Prometheus alert rules can be verified locally.
 * Usage:
 *   OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318 \
 *   OTEL_SERVICE_NAME=auxel-synthetics \
 *   SYNTHETICS_BASE_URL=https://localhost \
 *   SYNTHETICS_SHARED_SECRET=x \
 *   SYNTHETICS_PASSWORD=SyntheticPass12! \
 *   SYNTHETICS_CAREGIVER_PIN=<4-6 digits> \
 *   npx tsx test/synthetics/runner/emitFailProbe.ts
 */
import {
  loadSyntheticsRunnerEnv,
} from "../../../shared/synthetics/env";
import {
  recordSyntheticRun,
  startSyntheticsTelemetry,
  shutdownSyntheticsTelemetry,
} from "./telemetry";

async function main(): Promise<void> {
  const env = loadSyntheticsRunnerEnv();
  startSyntheticsTelemetry(env);
  // Two critical FAILs on the same workflow → SyntheticCriticalWorkflowFailing
  for (let i = 0; i < 2; i += 1) {
    recordSyntheticRun({
      workflow: "login",
      severity: "critical",
      verdict: "FAIL",
      durationMs: 1500,
    });
  }
  // Extra fails to push fail-rate above 10% vs existing pass series
  recordSyntheticRun({
    workflow: "login",
    severity: "critical",
    verdict: "FAIL",
    durationMs: 1200,
  });
  // Allow periodic exporter flush
  await new Promise((r) => setTimeout(r, 5_000));
  await shutdownSyntheticsTelemetry();
  console.log(JSON.stringify({ ok: true, emitted: 3, workflow: "login", verdict: "FAIL" }));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
