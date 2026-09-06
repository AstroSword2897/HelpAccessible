/**
 * Rasch Partial Credit Model (Masters PCM) for 3 ordered categories (responses 1..3).
 * Discrimination fixed at 1; location = difficultyB; steps = [δ1, δ2].
 */

export type StepThresholds = readonly [number, number];

export type PcmItemParams = {
  difficultyB: number;
  stepThresholds: StepThresholds;
};

export type PcmScoredItem = PcmItemParams & {
  response: 1 | 2 | 3;
};

/** Category probabilities P(X=1), P(X=2), P(X=3). Numerically stable via log-sum-exp. */
export function categoryProbabilities(
  theta: number,
  difficultyB: number,
  stepThresholds: StepThresholds,
): [number, number, number] {
  const [d1, d2] = stepThresholds;
  // Cumulative logits for categories 0,1,2 (mapped to responses 1,2,3)
  const z1 = 0;
  const z2 = theta - difficultyB - d1;
  const z3 = z2 + (theta - difficultyB - d2);
  const maxZ = Math.max(z1, z2, z3);
  const e1 = Math.exp(z1 - maxZ);
  const e2 = Math.exp(z2 - maxZ);
  const e3 = Math.exp(z3 - maxZ);
  const sum = e1 + e2 + e3;
  return [e1 / sum, e2 / sum, e3 / sum];
}

/** Expected category score in {1,2,3}. */
export function expectedScore(
  theta: number,
  difficultyB: number,
  stepThresholds: StepThresholds,
): number {
  const [p1, p2, p3] = categoryProbabilities(theta, difficultyB, stepThresholds);
  return 1 * p1 + 2 * p2 + 3 * p3;
}

/**
 * Fisher item information for PCM with integer category scores.
 * Equals Var(X) under the Masters PCM with a=1.
 */
export function itemInformation(
  theta: number,
  difficultyB: number,
  stepThresholds: StepThresholds,
): number {
  const [p1, p2, p3] = categoryProbabilities(theta, difficultyB, stepThresholds);
  const mean = 1 * p1 + 2 * p2 + 3 * p3;
  const second = 1 * p1 + 4 * p2 + 9 * p3;
  const v = second - mean * mean;
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/** Sum of log P(X_i = x_i | θ). Returns -Infinity if any response is invalid. */
export function logLikelihood(theta: number, items: readonly PcmScoredItem[]): number {
  let ll = 0;
  for (const item of items) {
    const r = item.response;
    if (r !== 1 && r !== 2 && r !== 3) return Number.NEGATIVE_INFINITY;
    const probs = categoryProbabilities(theta, item.difficultyB, item.stepThresholds);
    const p = probs[r - 1];
    if (!(p > 0) || !Number.isFinite(p)) return Number.NEGATIVE_INFINITY;
    ll += Math.log(p);
  }
  return ll;
}
