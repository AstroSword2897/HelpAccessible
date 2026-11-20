#!/usr/bin/env tsx
/**
 * CLI: pnpm verify:blm --scenario golden-path [--json] [--keep-data] ...
 */
import { runBlmVerification } from "../server/blmVerification/runGoldenPath";
import type { BlmVerificationResult } from "@shared/behavior/blmVerification";

function parseArgs(argv: string[]) {
  const opts = {
    scenario: "golden-path" as "golden-path" | "single-event-support" | "insufficient-evidence",
    all: false,
    keepData: false,
    json: false,
    requireMetrics: false,
    requireWorker: false,
    allowProductionSynthetic: false,
    timeoutSeconds: 45,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--scenario") opts.scenario = argv[++i] as typeof opts.scenario;
    else if (a === "--all") opts.all = true;
    else if (a === "--keep-data") opts.keepData = true;
    else if (a === "--cleanup") opts.keepData = false;
    else if (a === "--json") opts.json = true;
    else if (a === "--require-metrics") opts.requireMetrics = true;
    else if (a === "--require-worker") opts.requireWorker = true;
    else if (a === "--allow-production-synthetic") opts.allowProductionSynthetic = true;
    else if (a === "--timeout-seconds") opts.timeoutSeconds = Number(argv[++i] ?? 45);
    else if (a === "--help" || a === "-h") {
      console.log(`Usage: pnpm verify:blm [options]
  --scenario golden-path|single-event-support|insufficient-evidence
  --all
  --cleanup (default) | --keep-data
  --json
  --require-metrics
  --require-worker
  --allow-production-synthetic
  --timeout-seconds <n>`);
      process.exit(0);
    }
  }
  return opts;
}

function printHuman(result: BlmVerificationResult): void {
  console.log(`BLM verification`);
  console.log(`  environment: ${result.environment}`);
  console.log(`  runId: ${result.runId}`);
  console.log(`  scenario: ${result.scenario}`);
  console.log(`  overall: ${result.overallStatus}`);
  console.log(`checks:`);
  for (const c of result.checks) {
    console.log(`  [${c.status}] ${c.name} (${c.durationMs}ms) — ${c.summary}`);
  }
  console.log(
    `cleanup: attempted=${result.cleanup.attempted} succeeded=${result.cleanup.succeeded} retained=${result.cleanup.retainedByRequest}`,
  );
  if (result.cleanup.retainedByRequest) {
    console.log(`artifacts: ${JSON.stringify(result.artifacts)}`);
  }
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const scenarios: Array<"golden-path" | "single-event-support" | "insufficient-evidence"> = opts.all
    ? ["golden-path", "single-event-support", "insufficient-evidence"]
    : [opts.scenario];

  let worst: BlmVerificationResult["overallStatus"] = "passed";
  for (const scenario of scenarios) {
    const result = await runBlmVerification({
      scenario,
      keepData: opts.keepData,
      requireMetrics: opts.requireMetrics,
      requireWorker: opts.requireWorker,
      allowProductionSyntheticCli: opts.allowProductionSynthetic,
    });
    if (opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      printHuman(result);
    }
    if (result.overallStatus === "failed") worst = "failed";
    else if (result.overallStatus === "inconclusive" && worst !== "failed") worst = "inconclusive";
    else if (result.overallStatus === "degraded" && worst === "passed") worst = "degraded";
  }

  if (worst === "failed" || worst === "inconclusive") process.exit(1);
  if (worst === "degraded") process.exit(2);
  process.exit(0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
