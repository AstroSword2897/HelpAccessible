import type { EvaluatorInput } from "./evaluator";
import { evaluateMission } from "./evaluator";

export type MissionTrace = EvaluatorInput & {
  actorVerdict?: string;
};

/** Phase 8: reproduce verdict from saved trace without trusting actor conclusion. */
export function reproduceVerdict(trace: MissionTrace) {
  const independent = evaluateMission(trace);
  const actorAgrees =
    trace.actorVerdict == null || trace.actorVerdict === independent;
  return { independent, actorAgrees };
}
