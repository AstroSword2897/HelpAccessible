/**
 * Max expected posterior information item selection with optional domain coverage
 * and randomesque top-k = 3.
 */
import { categoryProbabilities, itemInformation, type StepThresholds } from "../pcm";
import type { PosteriorState } from "./posterior";

export type CatBankItem = {
  itemCode: string;
  domain: string;
  difficultyB: number;
  stepThresholds: StepThresholds;
  provisional?: boolean;
};

export type SelectItemOptions = {
  /** Prefer items whose domain has fewer than this many already administered. */
  minPerDomain?: number;
  /** Randomesque: choose uniformly among top-k by EPI (default 3). */
  topK?: number;
  /** Deterministic RNG in [0,1). Defaults to Math.random. */
  rng?: () => number;
};

/**
 * Expected posterior information: Σ_θ w(θ) I(θ; item).
 */
export function expectedPosteriorInformation(
  posterior: PosteriorState,
  item: Pick<CatBankItem, "difficultyB" | "stepThresholds">,
): number {
  let epi = 0;
  for (let i = 0; i < posterior.grid.length; i++) {
    const th = posterior.grid[i]!;
    const w = posterior.weights[i]!;
    epi += w * itemInformation(th, item.difficultyB, item.stepThresholds);
  }
  return epi;
}

/**
 * Select next item: not administered; optionally prefer under-covered domains;
 * among eligible, take randomesque among top-k by EPI.
 */
export function selectItem(
  posterior: PosteriorState,
  bank: readonly CatBankItem[],
  administeredCodes: ReadonlySet<string>,
  domainCounts: ReadonlyMap<string, number>,
  options: SelectItemOptions = {},
): CatBankItem | null {
  const topK = options.topK ?? 3;
  const rng = options.rng ?? Math.random;
  const minPerDomain = options.minPerDomain;

  const remaining = bank.filter((it) => !administeredCodes.has(it.itemCode));
  if (remaining.length === 0) return null;

  let pool = remaining;
  if (minPerDomain != null && minPerDomain > 0) {
    const under = remaining.filter((it) => (domainCounts.get(it.domain) ?? 0) < minPerDomain);
    if (under.length > 0) pool = under;
  }

  const scored = pool
    .map((it) => ({
      item: it,
      epi: expectedPosteriorInformation(posterior, it),
    }))
    .sort((a, b) => b.epi - a.epi || a.item.itemCode.localeCompare(b.item.itemCode));

  const k = Math.min(topK, scored.length);
  const idx = Math.min(k - 1, Math.floor(rng() * k));
  return scored[idx]!.item;
}

/** Expected category distribution under current posterior (for sims). */
export function expectedCategoryProbs(
  posterior: PosteriorState,
  item: Pick<CatBankItem, "difficultyB" | "stepThresholds">,
): [number, number, number] {
  let p1 = 0;
  let p2 = 0;
  let p3 = 0;
  for (let i = 0; i < posterior.grid.length; i++) {
    const th = posterior.grid[i]!;
    const w = posterior.weights[i]!;
    const [a, b, c] = categoryProbabilities(th, item.difficultyB, item.stepThresholds);
    p1 += w * a;
    p2 += w * b;
    p3 += w * c;
  }
  return [p1, p2, p3];
}
