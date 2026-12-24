/**
 * D-19 (docs/backlog/D19-crisis-delivery-remainder.md §2.3): every crisis background job run is counted, ok or
 * error, so an alert can tell "no crises" from "the job stopped". A run never rejects: these jobs run on timers,
 * and an unhandled rejection would stop the whole server (Talk included).
 */
import { logger } from "./log";
import { recordCrisisJobRun, type CrisisJobName } from "./observability/metrics";

export async function runCrisisJob(job: CrisisJobName, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
    recordCrisisJobRun({ job, outcome: "ok" });
  } catch (err) {
    recordCrisisJobRun({ job, outcome: "error" });
    logger.error(
      { err: err instanceof Error ? err.message : String(err), job, event_type: "crisis_job_failed" },
      "crisis job failed",
    );
  }
}
