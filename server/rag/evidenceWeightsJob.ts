/**
 * Plan 5.F F-3: the daily passage-weights batch. Reads caregiver marks from the window, computes smoothed weights
 * (shared/rag/evidenceWeights.ts) and stores them as the next version. In shadow: nothing reads them for ordering
 * until the owner switches them on. A weight that swings sharply is marked for clinician review.
 */
import { computeEvidenceWeights, EvidenceWeighting, weightKey } from "@shared/rag/evidenceWeights";
import { isoWeekStartOf } from "./weeks";
import type { IStorage } from "../storage/types";
import { isRagEvidenceEnabled } from "./ragEnabled";
import { logger } from "../log";

const DAY_MS = 24 * 60 * 60 * 1000;
// Aggregates caregivers' evidence marks into local evidence weights (EVD-09). Nothing is sent outside the server,
// and the weights never feed BLM eligibility, priority or order (ADR-015).
export async function runEvidenceWeightsJob(storage: IStorage, now: Date = new Date()) {
  const windowStart = isoWeekStartOf(new Date(now.getTime() - EvidenceWeighting.windowWeeks * 7 * DAY_MS));
  const [marks, previous] = await Promise.all([storage.listEvidenceMarksSince(windowStart), storage.latestEvidenceWeights()]);
  const prevScores = new Map(previous.weights.map((w) => [weightKey(w.interventionId, w.evidenceId), w.score]));
  const weights = computeEvidenceWeights(marks, prevScores, windowStart);
  const version = previous.version + 1;
  await storage.insertEvidenceWeights(version, weights);
  return { version, weights: weights.length, swingReview: weights.filter((w) => w.swingReview).length };
}

/**
 * D-21: schedule the daily job only while source evidence is on; with it off no passage is shown, so there is nothing
 * to weigh. Returns the timer, or null when nothing was scheduled.
 */
export function scheduleEvidenceWeightsJob(
  storage: IStorage,
  options: { enabled?: boolean; every?: typeof setInterval } = {},
): ReturnType<typeof setInterval> | null {
  if (!(options.enabled ?? isRagEvidenceEnabled())) return null;
  const every = options.every ?? setInterval;
  return every(() => {
    runEvidenceWeightsJob(storage).catch((err: unknown) =>
      logger.error(
        { err: err instanceof Error ? err.message : String(err), event_type: "evidence_weights_job_failed" },
        "evidence weights job failed",
      ),
    );
  }, DAY_MS);
}
