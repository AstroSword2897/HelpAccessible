/**
 * Post-commit Rasch PCM shadow scoring.
 * Computes estimate + classification and returns a row payload for the caller to insert.
 * Never throws to the route — callers wrap; this function is try/catch friendly and
 * records metrics. Does not write to the DB itself (Invariant A: no client exposure).
 */
import {
  classifyShadowSupportLevel,
  computeTccCutpoints,
  CUTPOINT_VERSION,
  estimateRaschTheta,
  type EstimateRaschThetaResult,
  type StepThresholds,
} from "@shared/assessment/psychometrics";
import {
  recordAssessmentShadowError,
  recordAssessmentShadowRun,
  recordAssessmentShadowSupportDiff,
} from "../observability/metrics";

export type ShadowScoringResponseInput = {
  itemCode: string;
  response: number;
  difficultyB: number;
  stepThresholds: StepThresholds | number[];
  provisional?: boolean;
};

export type ShadowScoringInput = {
  skillAssessmentId: number;
  deterministicSupportLevel: number;
  responses: ShadowScoringResponseInput[];
  model?: "rasch_pcm" | "rasch_pcm_cat";
  /** Optional recomputed deterministic support for parity columns. */
  deterministicRecomputedSupportLevel?: number | null;
};

/** Insert payload matching assessment.shadow_scores columns (camelCase for drizzle). */
export type ShadowScoreInsertPayload = {
  skillAssessmentId: number;
  model: string;
  estimatorVersion: string;
  cutpointVersion: string;
  theta: number | null;
  standardError: number | null;
  itemsUsed: number;
  provisionalItemsUsed: number;
  estimatorStatus: string;
  shadowSupportLevel: number | null;
  deterministicSupportLevel: number | null;
  deterministicRecomputedSupportLevel: number | null;
};

export type ShadowScoringResult = {
  ok: true;
  payload: ShadowScoreInsertPayload;
  estimate: EstimateRaschThetaResult;
  cutLow: number;
  cutHigh: number;
};

export type ShadowScoringFailure = {
  ok: false;
  error: string;
};

/**
 * Pure-ish async wrapper: runs EAP + TCC classification.
 * Caller inserts `payload` into shadow_scores. Safe to fire-and-forget after commit.
 */
export async function runShadowScoringAfterCommit(
  input: ShadowScoringInput,
): Promise<ShadowScoringResult | ShadowScoringFailure> {
  try {
    recordAssessmentShadowRun();

    const estimate = estimateRaschTheta(
      input.responses.map((r) => ({
        difficultyB: r.difficultyB,
        stepThresholds: [r.stepThresholds[0]!, r.stepThresholds[1]!] as StepThresholds,
        response: r.response,
        provisional: r.provisional,
      })),
    );

    const bankParams = input.responses.map((r) => ({
      difficultyB: r.difficultyB,
      stepThresholds: [r.stepThresholds[0]!, r.stepThresholds[1]!] as StepThresholds,
    }));

    const { cutLow, cutHigh } = computeTccCutpoints(bankParams);
    const shadowSupportLevel =
      estimate.estimatorStatus === "no_items" || estimate.estimatorStatus === "insufficient_items"
        ? null
        : classifyShadowSupportLevel(estimate.theta, cutLow, cutHigh);

    if (
      shadowSupportLevel != null &&
      shadowSupportLevel !== input.deterministicSupportLevel
    ) {
      recordAssessmentShadowSupportDiff();
    }

    const model = input.model ?? "rasch_pcm";
    const payload: ShadowScoreInsertPayload = {
      skillAssessmentId: input.skillAssessmentId,
      model,
      estimatorVersion: estimate.estimatorVersion,
      cutpointVersion: CUTPOINT_VERSION,
      theta: Number.isFinite(estimate.theta) ? estimate.theta : null,
      standardError: Number.isFinite(estimate.standardError) ? estimate.standardError : null,
      itemsUsed: estimate.itemsUsed,
      provisionalItemsUsed: estimate.provisionalItemsUsed,
      estimatorStatus: estimate.estimatorStatus,
      shadowSupportLevel,
      deterministicSupportLevel: input.deterministicSupportLevel,
      deterministicRecomputedSupportLevel:
        input.deterministicRecomputedSupportLevel ?? null,
    };

    return { ok: true, payload, estimate, cutLow, cutHigh };
  } catch (err) {
    recordAssessmentShadowError();
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
