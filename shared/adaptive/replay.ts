import { adaptiveEventRecordSchema, type AdaptiveEventRecord } from "./events";
import { adaptiveStateSnapshotSchema, type AdaptiveStateSnapshot } from "./snapshots";
import {
  evaluateCompiledPolicies,
  type AdaptivePolicyEvaluation,
  type CompiledAdaptivePolicyEngine,
} from "./policies";
import { reduceAdaptiveState } from "./reducer";
import { type DerivedUiContract } from "./uiContract";
import { type AdaptiveLandscapeId, type AdaptiveStateVector } from "./model";
import { freezeAdaptiveValue } from "./guards";
import { defaultInstructionalSafetyFlags } from "@shared/instructional-safety/evaluate";
import { resolveGatedAdaptiveView } from "@shared/instructional-safety/gate";

export type ReplayResult = {
  finalSnapshot: AdaptiveStateSnapshot;
  evaluation: AdaptivePolicyEvaluation;
  landscapeId: AdaptiveLandscapeId;
  uiContract: DerivedUiContract;
};

export function replayAdaptiveEventStream(args: {
  initialSnapshot: AdaptiveStateSnapshot;
  events: AdaptiveEventRecord[];
  compiledPolicyEngine: CompiledAdaptivePolicyEngine;
}): ReplayResult {
  let snapshot = adaptiveStateSnapshotSchema.parse(args.initialSnapshot);

  for (const eventInput of args.events) {
    const event = adaptiveEventRecordSchema.parse(eventInput);
    const nextState = reduceAdaptiveState(snapshot.state as AdaptiveStateVector, event);
    snapshot = adaptiveStateSnapshotSchema.parse({
      childId: snapshot.childId,
      schemaVersion: snapshot.schemaVersion,
      sequenceNumber: event.sequenceNumber,
      state: nextState,
      lastEventId: event.eventId,
      lastEventType: event.eventType,
      createdAtMs: event.serverTimestampMs,
    });
  }

  const rawEvaluation = evaluateCompiledPolicies(args.compiledPolicyEngine, snapshot.state);
  const gated = resolveGatedAdaptiveView({
    childId: snapshot.childId,
    state: snapshot.state,
    evaluation: rawEvaluation,
    ctx: {
      childId: snapshot.childId,
      flags: defaultInstructionalSafetyFlags(),
      choiceLimitCap: snapshot.state.supports.choiceLimitCap,
      learnerOptIn: false,
    },
  });

  return freezeAdaptiveValue({
    finalSnapshot: snapshot,
    evaluation: gated.evaluation,
    landscapeId: gated.landscape.id,
    uiContract: gated.uiContract,
  });
}
