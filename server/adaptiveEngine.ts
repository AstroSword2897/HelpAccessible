import type { ChildProfile, SkillAssessment } from "@shared/schema";
import type { IStorage } from "./storage";
import {
  ADAPTIVE_EVENT_SCHEMA_VERSION,
  ADAPTIVE_STATE_SCHEMA_VERSION,
} from "@shared/adaptive/constants";
import {
  ADAPTIVE_POLICY_RULES,
  compileAdaptivePolicies,
  evaluateCompiledPolicies,
} from "@shared/adaptive/policies";
import {
  type AdaptiveBaselineInput,
} from "@shared/adaptive/model";
import {
  adaptiveEventEnvelopeSchema,
  type AdaptiveEventEnvelope,
} from "@shared/adaptive/events";
import { mapStateToLandscape } from "@shared/adaptive/landscapes";
import { deriveUiContract } from "@shared/adaptive/uiContract";
import {
  adaptiveAuditEntrySchema,
  adaptiveStateSnapshotSchema,
  type AdaptiveAuditEntry,
  type AdaptiveStateSnapshot,
} from "@shared/adaptive/snapshots";
import { createAdaptiveStateVector, reduceAdaptiveState } from "@shared/adaptive/reducer";
import {
  isAdaptiveSnapshotConflictError,
  recordAdaptiveSnapshotConflict,
} from "./observability/metrics";

const compiledAdaptivePolicyEngine = compileAdaptivePolicies(ADAPTIVE_POLICY_RULES);

function buildAdaptiveBaselineInput(args: {
  childProfile: ChildProfile;
  assessment?: SkillAssessment;
}): AdaptiveBaselineInput {
  const sensory = args.childProfile.sensoryPreferences ?? {
    sound: true,
    vibration: true,
    visualFeedback: true,
  };

  return {
    soundEnabled: sensory.sound,
    vibrationEnabled: sensory.vibration,
    visualFeedbackEnabled: sensory.visualFeedback,
    complexityLevel: args.childProfile.complexityLevel ?? 1,
    recommendedComplexity: args.assessment?.recommendedComplexity,
    assessmentSupportLevel: args.assessment?.supportLevel,
    domainScores: args.assessment?.domainScores,
  };
}

async function loadBaselineInput(storage: IStorage, childId: number): Promise<AdaptiveBaselineInput> {
  const childProfile = await storage.getChildProfile(childId);
  if (!childProfile) throw new Error("Child profile not found");
  const assessment = await storage.getLatestSkillAssessment(childId);
  return buildAdaptiveBaselineInput({ childProfile, assessment });
}

function uiContractFromSnapshot(
  childId: number,
  parsedSnapshot: AdaptiveStateSnapshot,
): AdaptiveAuditEntry["uiContract"] {
  const evaluation = evaluateCompiledPolicies(compiledAdaptivePolicyEngine, parsedSnapshot.state);
  const landscape = mapStateToLandscape(parsedSnapshot.state, evaluation);
  return deriveUiContract({
    childId,
    state: parsedSnapshot.state,
    landscape,
    evaluation,
  });
}

export async function getAdaptiveReadModel(storage: IStorage, childId: number): Promise<{
  snapshot: AdaptiveStateSnapshot;
  uiContract: AdaptiveAuditEntry["uiContract"];
  audit: AdaptiveAuditEntry | null;
}> {
  const latestSnapshot = await storage.getLatestAdaptiveStateSnapshot(childId);
  const latestAudit = (await storage.listAdaptiveAuditEvents(childId, { limit: 1, offset: 0 }))[0] ?? null;
  if (latestSnapshot) {
    const parsedSnapshot = adaptiveStateSnapshotSchema.parse(latestSnapshot);
    if (latestAudit && latestAudit.sequenceNumber === parsedSnapshot.sequenceNumber) {
      const parsedAudit = adaptiveAuditEntrySchema.parse(latestAudit);
      return {
        snapshot: parsedSnapshot,
        uiContract: parsedAudit.uiContract,
        audit: parsedAudit,
      };
    }
    // Snapshot without a matching-sequence audit (or any audit): recompute UI from state.
    return {
      snapshot: parsedSnapshot,
      uiContract: uiContractFromSnapshot(childId, parsedSnapshot),
      audit: null,
    };
  }

  const baseline = await loadBaselineInput(storage, childId);
  const state = createAdaptiveStateVector(baseline);
  const evaluation = evaluateCompiledPolicies(compiledAdaptivePolicyEngine, state);
  const landscape = mapStateToLandscape(state, evaluation);
  const uiContract = deriveUiContract({
    childId,
    state,
    landscape,
    evaluation,
  });
  const now = Date.now();
  return {
    snapshot: adaptiveStateSnapshotSchema.parse({
      childId,
      schemaVersion: ADAPTIVE_STATE_SCHEMA_VERSION,
      sequenceNumber: 0,
      state,
      lastEventId: `baseline-${childId}`,
      lastEventType: "BASELINE_INITIALIZED",
      createdAtMs: now,
    }),
    uiContract,
    audit: adaptiveAuditEntrySchema.parse({
      childId,
      schemaVersion: ADAPTIVE_STATE_SCHEMA_VERSION,
      sequenceNumber: 0,
      event: {
        eventId: `baseline-${childId}`,
        childId,
        schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
        origin: "system",
        eventType: "BASELINE_INITIALIZED",
        payload: {},
        sequenceNumber: 0,
        serverTimestampMs: now,
      },
      evaluation,
      landscapeId: landscape.id,
      uiContract,
      createdAtMs: now,
    }),
  };
}

function synthesizeBaselineSnapshot(
  childId: number,
  baseline: AdaptiveBaselineInput,
): AdaptiveStateSnapshot {
  const state = createAdaptiveStateVector(baseline);
  const now = Date.now();
  return adaptiveStateSnapshotSchema.parse({
    childId,
    schemaVersion: ADAPTIVE_STATE_SCHEMA_VERSION,
    sequenceNumber: 0,
    state,
    lastEventId: `baseline-${childId}`,
    lastEventType: "BASELINE_INITIALIZED",
    createdAtMs: now,
  });
}

export async function applyAdaptiveEvent(storage: IStorage, eventInput: AdaptiveEventEnvelope): Promise<{
  snapshot: AdaptiveStateSnapshot;
  audit: AdaptiveAuditEntry;
}> {
  const event = adaptiveEventEnvelopeSchema.parse(eventInput);
  // Precompute baseline outside the lock so the locked section only does storage I/O + reduce.
  const baselineInput = await loadBaselineInput(storage, event.childId);
  const baselineSnapshot = synthesizeBaselineSnapshot(event.childId, baselineInput);

  try {
    const result = await storage.createAdaptiveStateTransition({
      childId: event.childId,
      eventId: event.eventId,
      build: ({ previousSnapshot, nextSequenceNumber }) => {
        const previous = previousSnapshot ?? baselineSnapshot;
        const serverTimestampMs = Date.now();
        const eventRecord = {
          ...event,
          sequenceNumber: nextSequenceNumber,
          serverTimestampMs,
        };

        const nextState = reduceAdaptiveState(previous.state, eventRecord);
        const evaluation = evaluateCompiledPolicies(compiledAdaptivePolicyEngine, nextState);
        const landscape = mapStateToLandscape(nextState, evaluation);
        const uiContract = deriveUiContract({
          childId: event.childId,
          state: nextState,
          landscape,
          evaluation,
        });

        const snapshot = adaptiveStateSnapshotSchema.parse({
          childId: event.childId,
          schemaVersion: ADAPTIVE_STATE_SCHEMA_VERSION,
          sequenceNumber: nextSequenceNumber,
          state: nextState,
          lastEventId: event.eventId,
          lastEventType: event.eventType,
          createdAtMs: serverTimestampMs,
        });
        const audit = adaptiveAuditEntrySchema.parse({
          childId: event.childId,
          schemaVersion: ADAPTIVE_STATE_SCHEMA_VERSION,
          sequenceNumber: nextSequenceNumber,
          event: eventRecord,
          evaluation,
          landscapeId: landscape.id,
          uiContract,
          createdAtMs: serverTimestampMs,
        });

        return {
          schemaVersion: ADAPTIVE_STATE_SCHEMA_VERSION,
          eventType: event.eventType,
          snapshot,
          audit,
        };
      },
    });

    return { snapshot: result.snapshot, audit: result.audit };
  } catch (err) {
    if (isAdaptiveSnapshotConflictError(err)) {
      console.error("[adaptive] snapshot conflict", err);
      recordAdaptiveSnapshotConflict();
    }
    throw err;
  }
}
