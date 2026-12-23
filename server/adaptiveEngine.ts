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
import { type AdaptiveBaselineInput } from "@shared/adaptive/model";
import { scoredDomainScores } from "@shared/assessment/deterministicScoring";
import {
  adaptiveEventEnvelopeSchema,
  type AdaptiveEventEnvelope,
} from "@shared/adaptive/events";
import {
  adaptiveAuditEntrySchema,
  adaptiveStateSnapshotSchema,
  type AdaptiveAuditEntry,
  type AdaptiveStateSnapshot,
} from "@shared/adaptive/snapshots";
import { createAdaptiveStateVector, reduceAdaptiveState } from "@shared/adaptive/reducer";
import { reconcileAdaptiveStateWithBaseline } from "@shared/adaptive/model";
import { commit } from "@shared/instructional-safety/commit";
import type { InstructionalSafetyContext } from "@shared/instructional-safety/context";
import { resolveGatedAdaptiveView } from "@shared/instructional-safety/gate";
import {
  isAdaptiveSnapshotConflictError,
  recordAdaptiveSnapshotConflict,
  recordInstructionalDecisionMetrics,
} from "./observability/metrics";
import { readInstructionalSafetyFlags } from "./storage/instructionalSafetyFlags";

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
    // Only scored areas (1–3): a null area is unknown, not "most support" (skill check v2).
    domainScores: args.assessment ? scoredDomainScores(args.assessment.domainScores) : undefined,
  };
}

async function loadChildAndBaseline(
  storage: IStorage,
  childId: number,
): Promise<{ childProfile: ChildProfile; baseline: AdaptiveBaselineInput }> {
  const childProfile = await storage.getChildProfile(childId);
  if (!childProfile) throw new Error("Child profile not found");
  const assessment = await storage.getLatestSkillAssessment(childId);
  return {
    childProfile,
    baseline: buildAdaptiveBaselineInput({ childProfile, assessment }),
  };
}

function safetyContextFor(
  childId: number,
  choiceLimitCap: number,
  learnerOptIn: boolean,
): InstructionalSafetyContext {
  return {
    childId,
    flags: readInstructionalSafetyFlags(),
    choiceLimitCap,
    learnerOptIn,
  };
}

function gatedView(
  childId: number,
  snapshot: AdaptiveStateSnapshot,
  ctx: InstructionalSafetyContext,
) {
  const evaluation = evaluateCompiledPolicies(compiledAdaptivePolicyEngine, snapshot.state);
  return resolveGatedAdaptiveView({
    childId,
    state: snapshot.state,
    evaluation,
    ctx,
  });
}

async function persistInstructionalDecisions(
  storage: IStorage,
  childId: number,
  decisions: ReturnType<typeof resolveGatedAdaptiveView>["decisions"],
): Promise<void> {
  for (const decision of decisions) {
    await commit(
      { ...decision, applied: false },
      {
        childId,
        storage,
        onCommitted: recordInstructionalDecisionMetrics,
      },
    );
  }
}

export async function getAdaptiveReadModel(storage: IStorage, childId: number): Promise<{
  snapshot: AdaptiveStateSnapshot;
  uiContract: AdaptiveAuditEntry["uiContract"];
  audit: AdaptiveAuditEntry | null;
}> {
  const { childProfile, baseline } = await loadChildAndBaseline(storage, childId);
  const latestSnapshot = await storage.getLatestAdaptiveStateSnapshot(childId);
  const latestAudit = (await storage.listAdaptiveAuditEvents(childId, { limit: 1, offset: 0 }))[0] ?? null;
  const ctx = safetyContextFor(
    childId,
    (latestSnapshot?.state?.supports?.choiceLimitCap ?? createAdaptiveStateVector(baseline).supports.choiceLimitCap),
    childProfile.instructionalPilotOptIn ?? false,
  );

  if (latestSnapshot) {
    const parsedSnapshot = adaptiveStateSnapshotSchema.parse(latestSnapshot);
    const gated = gatedView(childId, parsedSnapshot, ctx);
    if (latestAudit && latestAudit.sequenceNumber === parsedSnapshot.sequenceNumber) {
      const parsedAudit = adaptiveAuditEntrySchema.parse({
        ...latestAudit,
        evaluation: gated.evaluation,
        landscapeId: gated.landscape.id,
        uiContract: gated.uiContract,
      });
      return {
        snapshot: parsedSnapshot,
        uiContract: gated.uiContract,
        audit: parsedAudit,
      };
    }
    return {
      snapshot: parsedSnapshot,
      uiContract: gated.uiContract,
      audit: null,
    };
  }

  const state = createAdaptiveStateVector(baseline);
  const now = Date.now();
  const snapshot = adaptiveStateSnapshotSchema.parse({
    childId,
    schemaVersion: ADAPTIVE_STATE_SCHEMA_VERSION,
    sequenceNumber: 0,
    state,
    lastEventId: `baseline-${childId}`,
    lastEventType: "BASELINE_INITIALIZED",
    createdAtMs: now,
  });
  const gated = gatedView(childId, snapshot, {
    ...ctx,
    choiceLimitCap: state.supports.choiceLimitCap,
  });
  return {
    snapshot,
    uiContract: gated.uiContract,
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
      evaluation: gated.evaluation,
      landscapeId: gated.landscape.id,
      uiContract: gated.uiContract,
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
  const { childProfile, baseline } = await loadChildAndBaseline(storage, event.childId);
  const baselineSnapshot = synthesizeBaselineSnapshot(event.childId, baseline);
  const learnerOptIn = childProfile.instructionalPilotOptIn ?? false;

  try {
    const result = await storage.createAdaptiveStateTransition({
      childId: event.childId,
      eventId: event.eventId,
      build: ({ previousSnapshot, nextSequenceNumber }) => {
        const previous = previousSnapshot
          ? adaptiveStateSnapshotSchema.parse(previousSnapshot)
          : baselineSnapshot;
        const serverTimestampMs = Date.now();
        const eventRecord = {
          ...event,
          sequenceNumber: nextSequenceNumber,
          serverTimestampMs,
        };

        const nextState =
          event.eventType === "BASELINE_RECONCILED"
            ? reconcileAdaptiveStateWithBaseline(previous.state, baseline)
            : reduceAdaptiveState(previous.state, eventRecord);
        const ctx = safetyContextFor(event.childId, nextState.supports.choiceLimitCap, learnerOptIn);
        const rawEvaluation = evaluateCompiledPolicies(compiledAdaptivePolicyEngine, nextState);
        const gated = resolveGatedAdaptiveView({
          childId: event.childId,
          state: nextState,
          evaluation: rawEvaluation,
          ctx,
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
          evaluation: gated.evaluation,
          landscapeId: gated.landscape.id,
          uiContract: gated.uiContract,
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

    const ctx = safetyContextFor(
      event.childId,
      result.snapshot.state.supports.choiceLimitCap,
      learnerOptIn,
    );
    const rawEvaluation = evaluateCompiledPolicies(compiledAdaptivePolicyEngine, result.snapshot.state);
    const gated = resolveGatedAdaptiveView({
      childId: event.childId,
      state: result.snapshot.state,
      evaluation: rawEvaluation,
      ctx,
    });
    await persistInstructionalDecisions(storage, event.childId, gated.decisions);

    return { snapshot: result.snapshot, audit: result.audit };
  } catch (err) {
    if (isAdaptiveSnapshotConflictError(err)) {
      console.error("[adaptive] snapshot conflict", err);
      recordAdaptiveSnapshotConflict();
    }
    throw err;
  }
}

/** Refresh config/assessment-driven adaptive dimensions while preserving live session signals. */
export async function reconcileAdaptiveBaseline(
  storage: IStorage,
  childId: number,
  origin: AdaptiveEventEnvelope["origin"] = "caregiver",
): Promise<ReturnType<typeof applyAdaptiveEvent>> {
  return applyAdaptiveEvent(storage, {
    eventId: `baseline-reconcile-${childId}-${Date.now()}`,
    childId,
    schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
    origin,
    eventType: "BASELINE_RECONCILED",
    payload: {},
  });
}
