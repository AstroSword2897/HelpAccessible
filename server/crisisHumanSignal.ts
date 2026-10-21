/**
 * Plan 2.5 (docs/crisis/CRISIS_BANNER_V1.md): an SOS or a child safety tile is a person asking for help now.
 *
 * - It is never suppressed. Suppression after resolution (crisisEngine.ts) exists to stop the engine's own
 *   pattern alerts from re-firing on the same data; applied to a person, it silenced a child's safety tile for
 *   12 hours and a caregiver's SOS for 24 after any earlier alert was resolved.
 * - A repeat press is the same request only while the earlier alert is unacknowledged and recent. Otherwise the
 *   earlier alert is closed as superseded and a new one goes out, so an old acknowledged alert that nobody
 *   resolved can never swallow a new call for help.
 */
import type { CrisisEvent, CrisisTriggerType } from "@shared/schema";
import { SUPPRESSION_AFTER_RESOLUTION } from "./crisisEngine";
import type { IStorage } from "./storage";

export const HUMAN_INITIATED_TRIGGERS: ReadonlySet<CrisisTriggerType> = new Set<CrisisTriggerType>([
  "caregiver_sos",
  "child_safety_signal",
]);

/** Within this time an unacknowledged alert is still going out, so a repeat press joins it instead of re-sending. */
export const REPEAT_PRESS_WINDOW_MS = 10 * 60 * 1000;

export const SUPERSEDED_NOTE = "Closed by AuXel: a new request for help replaced this alert.";

/** Hours to suppress the trigger after a person resolves it; null for human-initiated triggers (never suppressed). */
export function suppressionHoursAfterResolve(triggerType: CrisisTriggerType): number | null {
  return HUMAN_INITIATED_TRIGGERS.has(triggerType) ? null : SUPPRESSION_AFTER_RESOLUTION[triggerType];
}

export type HumanAlertSlot =
  | { kind: "duplicate"; existing: CrisisEvent }
  | { kind: "new"; superseded: CrisisEvent | null };

/** Decides whether a new press joins the current alert or replaces it (closing the old one first). */
export async function claimHumanAlertSlot(
  storage: IStorage,
  childId: number,
  triggerType: CrisisTriggerType,
  now: Date = new Date(),
): Promise<HumanAlertSlot> {
  const existing = await storage.getOpenCrisisEvent(childId, triggerType);
  if (!existing) return { kind: "new", superseded: null };

  const ageMs = now.getTime() - new Date(existing.firedAt as Date).getTime();
  if (existing.status === "open" && ageMs < REPEAT_PRESS_WINDOW_MS) return { kind: "duplicate", existing };

  await storage.updateCrisisEventStatus(existing.id, {
    status: "resolved",
    resolvedAt: now,
    resolvedBy: null,
    resolutionNote: SUPERSEDED_NOTE,
  });
  return { kind: "new", superseded: existing };
}
