/**
 * Expected a posteriori (EAP) ability estimate on a fixed quadrature grid.
 * Prior: N(0,1). Grid: θ = -4 .. 4 step 0.25.
 */
import {
  itemInformation,
  logLikelihood,
  type PcmScoredItem,
  type StepThresholds,
} from "./pcm";

export const ESTIMATOR_VERSION = "rasch-pcm-eap-v1" as const;
export const RASCH_PCM_MODEL = "rasch_pcm" as const;

export type EstimatorStatus =
  | "ok"
  | "extreme_low"
  | "extreme_high"
  | "insufficient_items"
  | "no_items";

export type EstimateRaschThetaResult = {
  theta: number;
  standardError: number;
  itemsUsed: number;
  provisionalItemsUsed: number;
  estimatorStatus: EstimatorStatus;
  model: typeof RASCH_PCM_MODEL;
  estimatorVersion: typeof ESTIMATOR_VERSION;
};

export type EstimateItemInput = {
  difficultyB: number;
  stepThresholds: StepThresholds;
  response: number;
  provisional?: boolean;
};

export const THETA_GRID_MIN = -4;
export const THETA_GRID_MAX = 4;
export const THETA_GRID_STEP = 0.25;

/** Fixed quadrature nodes θ=-4..4 step 0.25 (33 points). */
export function buildThetaGrid(
  min = THETA_GRID_MIN,
  max = THETA_GRID_MAX,
  step = THETA_GRID_STEP,
): number[] {
  const nodes: number[] = [];
  for (let t = min; t <= max + 1e-12; t += step) {
    nodes.push(Math.round(t * 1000) / 1000);
  }
  return nodes;
}

const DEFAULT_GRID = buildThetaGrid();

function normalLogPrior(theta: number): number {
  // log N(0,1) density up to additive constant: -θ²/2
  return -0.5 * theta * theta;
}

function isValidResponse(r: number): r is 1 | 2 | 3 {
  return r === 1 || r === 2 || r === 3;
}

/**
 * EAP estimate. Always returns finite theta/SE when items exist (prior regularizes extremes).
 * insufficient_items when 0 < itemsUsed < 3; no_items when empty.
 */
export function estimateRaschTheta(items: readonly EstimateItemInput[]): EstimateRaschThetaResult {
  const scored: PcmScoredItem[] = [];
  let provisionalItemsUsed = 0;

  for (const it of items) {
    if (!isValidResponse(it.response)) continue;
    if (!Array.isArray(it.stepThresholds) || it.stepThresholds.length < 2) continue;
    if (!Number.isFinite(it.difficultyB)) continue;
    scored.push({
      difficultyB: it.difficultyB,
      stepThresholds: [it.stepThresholds[0], it.stepThresholds[1]],
      response: it.response,
    });
    if (it.provisional) provisionalItemsUsed += 1;
  }

  const itemsUsed = scored.length;
  const base = {
    model: RASCH_PCM_MODEL,
    estimatorVersion: ESTIMATOR_VERSION,
    provisionalItemsUsed,
    itemsUsed,
  } as const;

  if (itemsUsed === 0) {
    return {
      ...base,
      theta: 0,
      standardError: Number.POSITIVE_INFINITY,
      estimatorStatus: "no_items",
    };
  }

  if (itemsUsed < 3) {
    // Still compute EAP for diagnostics; status flags insufficiency.
    const eap = eapOnGrid(scored, DEFAULT_GRID);
    return {
      ...base,
      ...eap,
      estimatorStatus: "insufficient_items",
    };
  }

  const eap = eapOnGrid(scored, DEFAULT_GRID);
  const allMin = scored.every((s) => s.response === 1);
  const allMax = scored.every((s) => s.response === 3);
  let estimatorStatus: EstimatorStatus = "ok";
  if (allMin) estimatorStatus = "extreme_low";
  else if (allMax) estimatorStatus = "extreme_high";

  return { ...base, ...eap, estimatorStatus };
}

function eapOnGrid(
  scored: readonly PcmScoredItem[],
  grid: readonly number[],
): { theta: number; standardError: number } {
  // Work in log-weight space relative to max for stability
  const logWeights: number[] = new Array(grid.length);
  let maxLw = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < grid.length; i++) {
    const th = grid[i]!;
    const lw = normalLogPrior(th) + logLikelihood(th, scored);
    logWeights[i] = lw;
    if (lw > maxLw) maxLw = lw;
  }

  let sumW = 0;
  let sumTW = 0;
  const weights: number[] = new Array(grid.length);
  for (let i = 0; i < grid.length; i++) {
    const w = Math.exp(logWeights[i]! - maxLw);
    weights[i] = w;
    sumW += w;
    sumTW += grid[i]! * w;
  }

  const theta = sumW > 0 ? sumTW / sumW : 0;
  let varSum = 0;
  for (let i = 0; i < grid.length; i++) {
    const d = grid[i]! - theta;
    varSum += d * d * weights[i]!;
  }
  const variance = sumW > 0 ? varSum / sumW : Number.POSITIVE_INFINITY;
  // Prefer posterior SD; fall back to 1/sqrt(I) if needed
  let standardError = Math.sqrt(Math.max(0, variance));
  if (!Number.isFinite(standardError) || standardError === 0) {
    let info = 0;
    for (const s of scored) {
      info += itemInformation(theta, s.difficultyB, s.stepThresholds);
    }
    // Prior information ≈ 1 for N(0,1)
    standardError = 1 / Math.sqrt(Math.max(info + 1, 1e-12));
  }
  return {
    theta: Number.isFinite(theta) ? theta : 0,
    standardError: Number.isFinite(standardError) ? standardError : Number.POSITIVE_INFINITY,
  };
}
