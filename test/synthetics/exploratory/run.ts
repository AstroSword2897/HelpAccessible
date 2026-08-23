/**
 * Nightly exploratory pass. Records UNCERTAIN findings only — never PASS/FAIL.
 * Requires the same synthetics runner env as Playwright plus OPENAI_API_KEY.
 */
import { loadSyntheticsRunnerEnv } from "../../../shared/synthetics/env";
import { logSyntheticEvent, recordSyntheticRun, startSyntheticsTelemetry, shutdownSyntheticsTelemetry } from "../runner/telemetry";

function requireOpenAiKey(): string {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) {
    throw new Error("OPENAI_API_KEY is required for exploratory synthetics");
  }
  return key;
}

async function main(): Promise<void> {
  const env = loadSyntheticsRunnerEnv();
  requireOpenAiKey();
  startSyntheticsTelemetry(env);
  recordSyntheticRun({
    workflow: "exploratory",
    severity: "exploratory",
    verdict: "UNCERTAIN",
    durationMs: 0,
  });
  logSyntheticEvent({
    test_id: "exploratory.settings_discoverable",
    verdict: "UNCERTAIN",
    actual: "Stagehand overlay not wired; findings stay UNCERTAIN until implemented",
    expected: "AI findings only; pass rate unchanged",
  });
  await shutdownSyntheticsTelemetry();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
