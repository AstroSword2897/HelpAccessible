/**
 * Simple reliability helpers (Cronbach alpha, item-total, alpha-if-deleted).
 * Engineering tools only — not a substitute for calibrated psychometrics review.
 */

/** Person × item score matrix; rows = persons, cols = items. */
export type ScoreMatrix = readonly (readonly number[])[];

function variance(xs: number[]): number {
  if (xs.length < 2) return 0;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  let ss = 0;
  for (const x of xs) ss += (x - mean) ** 2;
  return ss / (xs.length - 1);
}

/** Cronbach alpha (sample). Returns null if undefined (k<2 or zero total var). */
export function cronbachAlpha(matrix: ScoreMatrix): number | null {
  const n = matrix.length;
  const k = matrix[0]?.length ?? 0;
  if (n < 2 || k < 2) return null;

  const itemVars: number[] = [];
  for (let j = 0; j < k; j++) {
    const col = matrix.map((row) => row[j] ?? 0);
    itemVars.push(variance(col));
  }
  const totals = matrix.map((row) => row.reduce((a, b) => a + b, 0));
  const totalVar = variance(totals);
  if (totalVar <= 0) return null;
  const sumItemVar = itemVars.reduce((a, b) => a + b, 0);
  return (k / (k - 1)) * (1 - sumItemVar / totalVar);
}

/** Pearson correlation of each item with total-minus-item. */
export function itemTotalCorrelations(matrix: ScoreMatrix): (number | null)[] {
  const n = matrix.length;
  const k = matrix[0]?.length ?? 0;
  if (n < 2 || k < 1) return [];

  const out: (number | null)[] = [];
  for (let j = 0; j < k; j++) {
    const item = matrix.map((row) => row[j] ?? 0);
    const rest = matrix.map((row) =>
      row.reduce((a, b, idx) => (idx === j ? a : a + b), 0),
    );
    out.push(pearson(item, rest));
  }
  return out;
}

/** Alpha if each item were deleted. */
export function alphaIfDeleted(matrix: ScoreMatrix): (number | null)[] {
  const k = matrix[0]?.length ?? 0;
  const out: (number | null)[] = [];
  for (let j = 0; j < k; j++) {
    const sub = matrix.map((row) => row.filter((_, idx) => idx !== j));
    out.push(cronbachAlpha(sub));
  }
  return out;
}

function pearson(xs: number[], ys: number[]): number | null {
  if (xs.length !== ys.length || xs.length < 2) return null;
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i]! - mx;
    const b = ys[i]! - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  if (dx <= 0 || dy <= 0) return null;
  return num / Math.sqrt(dx * dy);
}
