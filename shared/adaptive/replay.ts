import { adaptiveEventRecordSchema, type AdaptiveEventRecord } from "./events";
import { adaptiveStateSnapshotSchema, type AdaptiveStateSnapshot } from "./snapshots";
import { mapStateToLandscape } from "./landscapes";
import {
  evaluateCompiledPolicies,
  type AdaptivePolicyEvaluation,
  type CompiledAdaptivePolicyEngine,
} from "./policies";
import { reduceAdaptiveState } from "./reducer";
import { deriveUiContract, type DerivedUiContract } from "./uiContract";
import { type AdaptiveLandscapeId, type AdaptiveStateVector } from "./model";
import { freezeAdaptiveValue } from "./guards";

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

  const evaluation = evaluateCompiledPolicies(args.compiledPolicyEngine, snapshot.state);
  const landscape = mapStateToLandscape(snapshot.state, evaluation);
  const uiContract = deriveUiContract({
    childId: snapshot.childId,
    state: snapshot.state,
    landscape,
    evaluation,
  });

  return freezeAdaptiveValue({
    finalSnapshot: snapshot,
    evaluation,
    landscapeId: landscape.id,
    uiContract,
  });
}
