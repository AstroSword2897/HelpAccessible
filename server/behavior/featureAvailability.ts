/**
 * A-13: no V1 path may need Learn. The BLM (walled, deterministic) still selects START_SHORT_LEARN_LESSON for
 * high prompt dependency; with Learn & Play off, a parent could not follow it ("Start Learn..." on a tablet with
 * no Learn). The gate refuses such an intervention with reason `feature_off`, so it is neither shown nor applied.
 * The BLM's selection is unchanged; when the feature is on, the decision passes through untouched.
 */
import type { InstructionalSafetyDecision } from "@shared/instructional-safety";
import type { InterventionId } from "@shared/behavior/interventionCatalog";
import { isLearnAndPlayEnabled } from "../learnAndPlayEnabled";

export const NEEDS_LEARN_AND_PLAY: ReadonlySet<InterventionId> = new Set<InterventionId>(["START_SHORT_LEARN_LESSON"]);

export function withFeatureAvailable(
  decision: InstructionalSafetyDecision,
  interventionId: InterventionId,
  learnAndPlayOn: boolean = isLearnAndPlayEnabled(),
): InstructionalSafetyDecision {
  if (learnAndPlayOn || !NEEDS_LEARN_AND_PLAY.has(interventionId)) return decision;
  return { ...decision, eligible: false, applied: false, reason: "feature_off" };
}
