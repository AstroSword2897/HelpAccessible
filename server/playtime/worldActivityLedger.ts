import { storage } from "../storage";
import type { LapThemeId } from "@shared/learn-and-play/themeRegistry";
import { logger } from "../log";

/**
 * The one place a completed trial is allowed to touch Playtime's non-clinical "world state."
 * Exactly three scalar parameters — never a TrialResult — so a future refactor cannot
 * "helpfully" thread correctness/help-level/latency through here. See
 * worldActivityLedger.isolation.test.ts, which asserts this exact signature.
 *
 * Swallows storage errors: a world-state write failure must never turn a trial submission
 * into a 500. The trial itself (already persisted by the caller) is the source of truth;
 * world state is a best-effort side effect.
 */
export async function recordWorldActivityCompletion(
  childId: number,
  trialId: string,
  locationId: LapThemeId,
): Promise<void> {
  try {
    await storage.recordWorldActivityIfNew(childId, trialId, locationId);
  } catch (err) {
    logger.error({ err }, "[world-state] failed to record activity completion (non-fatal)");
  }
}
