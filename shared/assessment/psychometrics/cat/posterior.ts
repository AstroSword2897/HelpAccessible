/**
 * Sequential grid posterior for CAT (Rasch PCM + N(0,1) prior on fixed θ grid).
 */
import { logLikelihood, type PcmScoredItem } from "../pcm";
import { buildThetaGrid } from "../estimateRaschTheta";

export type PosteriorState = {
  /** Quadrature nodes (fixed). */
  grid: readonly number[];
  /** Normalized posterior weights (sum = 1). */
  weights: number[];
  theta: number;
  standardError: number;
};

function normalLogPrior(theta: number): number {
  return -0.5 * theta * theta;
}

export function createPriorPosterior(grid: readonly number[] = buildThetaGrid()): PosteriorState {
  const logW = grid.map((th) => normalLogPrior(th));
  return normalizeFromLogWeights(grid, logW);
}

/** Multiply current posterior by item likelihood and renormalize. */
export function updatePosterior(state: PosteriorState, item: PcmScoredItem): PosteriorState {
  const logW: number[] = new Array(state.grid.length);
  for (let i = 0; i < state.grid.length; i++) {
    const th = state.grid[i]!;
    const w = state.weights[i]!;
    const ll = logLikelihood(th, [item]);
    logW[i] = (w > 0 ? Math.log(w) : Number.NEGATIVE_INFINITY) + ll;
  }
  return normalizeFromLogWeights(state.grid, logW);
}

export function posteriorMoments(
  grid: readonly number[],
  weights: readonly number[],
): { theta: number; standardError: number } {
  let sumTW = 0;
  for (let i = 0; i < grid.length; i++) sumTW += grid[i]! * weights[i]!;
  const theta = sumTW;
  let varSum = 0;
  for (let i = 0; i < grid.length; i++) {
    const d = grid[i]! - theta;
    varSum += d * d * weights[i]!;
  }
  return { theta, standardError: Math.sqrt(Math.max(0, varSum)) };
}

function normalizeFromLogWeights(
  grid: readonly number[],
  logW: readonly number[],
): PosteriorState {
  let maxLw = Number.NEGATIVE_INFINITY;
  for (const lw of logW) if (lw > maxLw) maxLw = lw;
  const raw: number[] = new Array(grid.length);
  let sum = 0;
  for (let i = 0; i < grid.length; i++) {
    const w = Number.isFinite(logW[i]) ? Math.exp(logW[i]! - maxLw) : 0;
    raw[i] = w;
    sum += w;
  }
  const weights = raw.map((w) => (sum > 0 ? w / sum : 1 / grid.length));
  const { theta, standardError } = posteriorMoments(grid, weights);
  return { grid: [...grid], weights, theta, standardError };
}
