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
  nextAdaptiveSequence,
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

export async function getAdaptiveReadModel(storage: IStorage, childId: number): Promise<{
  snapshot: AdaptiveStateSnapshot;
  uiContract: AdaptiveAuditEntry["uiContract"];
  audit: AdaptiveAuditEntry | null;
}> {
  const latestSnapshot = await storage.getLatestAdaptiveStateSnapshot(childId);
  const latestAudit = (await storage.listAdaptiveAuditEvents(childId, { limit: 1, offset: 0 }))[0] ?? null;
  if (latestSnapshot) {
    const parsedSnapshot = adaptiveStateSnapshotSchema.parse(latestSnapshot);
    if (latestAudit) {
      const parsedAudit = adaptiveAuditEntrySchema.parse(latestAudit);
      return {
        snapshot: parsedSnapshot,
        uiContract: parsedAudit.uiContract,
        audit: parsedAudit,
      };
    }
    const evaluation = evaluateCompiledPolicies(compiledAdaptivePolicyEngine, parsedSnapshot.state);
    const landscape = mapStateToLandscape(parsedSnapshot.state, evaluation);
    const uiContract = deriveUiContract({
      childId,
      state: parsedSnapshot.state,
      landscape,
      evaluation,
    });
    return {
      snapshot: parsedSnapshot,
      uiContract,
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

export async function applyAdaptiveEvent(storage: IStorage, eventInput: AdaptiveEventEnvelope): Promise<{
  snapshot: AdaptiveStateSnapshot;
  audit: AdaptiveAuditEntry;
}> {
  const event = adaptiveEventEnvelopeSchema.parse(eventInput);
  const { snapshot: previousSnapshot } = await getAdaptiveReadModel(storage, event.childId);
  const sequenceNumber = nextAdaptiveSequence(previousSnapshot.sequenceNumber);
  const serverTimestampMs = Date.now();
  const eventRecord = {
    ...event,
    sequenceNumber,
    serverTimestampMs,
  };

  const nextState = reduceAdaptiveState(previousSnapshot.state, eventRecord);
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
    sequenceNumber,
    state: nextState,
    lastEventId: event.eventId,
    lastEventType: event.eventType,
    createdAtMs: serverTimestampMs,
  });
  const audit = adaptiveAuditEntrySchema.parse({
    childId: event.childId,
    schemaVersion: ADAPTIVE_STATE_SCHEMA_VERSION,
    sequenceNumber,
    event: eventRecord,
    evaluation,
    landscapeId: landscape.id,
    uiContract,
    createdAtMs: serverTimestampMs,
  });

  await storage.createAdaptiveStateSnapshot({
    childId: event.childId,
    schemaVersion: ADAPTIVE_STATE_SCHEMA_VERSION,
    sequenceNumber,
    snapshot,
  });
  await storage.createAdaptiveAuditEvent({
    childId: event.childId,
    schemaVersion: ADAPTIVE_STATE_SCHEMA_VERSION,
    sequenceNumber,
    eventId: event.eventId,
    eventType: event.eventType,
    audit,
  });

  return { snapshot, audit };
}
